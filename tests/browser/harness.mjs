// Development-only harness: starts the real server on a throwaway workspace, drives it with the
// installed Chrome, and saves a picture of each step. Nothing here ships in the release bundle.
import { spawn } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
export const OUT = path.resolve(process.env.EAF_SCREENS_OUT || path.join(ROOT, "tests", "browser", "output"));

const freePort = () => new Promise((resolve, reject) => {
  const probe = net.createServer();
  probe.on("error", reject);
  probe.listen(0, "127.0.0.1", () => {
    const { port } = probe.address();
    probe.close(() => resolve(port));
  });
});

export async function startApp() {
  const data = fs.mkdtempSync(path.join(os.tmpdir(), "eaf-screens-"));
  const port = await freePort();
  const url = `http://127.0.0.1:${port}`;
  const child = spawn(process.execPath, [path.join(ROOT, "server.mjs")], {
    cwd: ROOT,
    env: { ...process.env, EAF_DATA: data, EAF_ROOT: data, EAF_PORT: String(port), EAF_HOST: "127.0.0.1" },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let log = "";
  child.stdout.on("data", (chunk) => { log += chunk; });
  child.stderr.on("data", (chunk) => { log += chunk; });
  const deadline = Date.now() + 30000;
  for (;;) {
    try {
      if ((await fetch(`${url}/api/health`)).ok) break;
    } catch { /* not up yet */ }
    if (Date.now() > deadline) {
      child.kill();
      throw new Error(`The app did not start.\n${log}`);
    }
    await new Promise((resolve) => setTimeout(resolve, 150));
  }
  return {
    url, data,
    log: () => log,
    async api(route, body, method = body ? "POST" : "GET", headers = {}) {
      const res = await fetch(url + route, {
        method,
        headers: { ...(body ? { "Content-Type": "application/json" } : {}), ...headers },
        body: body ? JSON.stringify(body) : undefined,
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(`${method} ${route}: ${res.status} ${json?.error?.message || ""}`);
      return json;
    },
    async stop() {
      const gone = new Promise((resolve) => child.once("exit", resolve));
      child.kill();
      await gone;
      fs.rmSync(data, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    },
  };
}

/** `papers` is how working papers open: "form" for the flows that fill in the forms, "sheet" for the workbook. */
export async function openBrowser(name, { width = 1366, height = 768, papers = "form" } = {}) {
  const browser = await chromium.launch({ channel: process.env.EAF_BROWSER_CHANNEL || "chrome", headless: true });
  const context = await browser.newContext({ viewport: { width, height }, reducedMotion: "reduce" });
  await context.addInitScript((view) => { try { if (!localStorage.getItem("eaf_paper_view")) localStorage.setItem("eaf_paper_view", view); } catch { /* a blank page has no storage */ } }, papers);
  const page = await context.newPage();
  page.setDefaultTimeout(10000);
  const dir = path.join(OUT, name);
  fs.mkdirSync(dir, { recursive: true });
  const run = { name, steps: [], problems: [], timings: {} };
  page.on("pageerror", (error) => run.problems.push(`page error: ${error.message}`));
  // Refusals the flow causes on purpose. Anything else in the console fails the run.
  const expected = [/standards\/ifrs-for-smes\.pdf/];
  // Gives back a function that ends the allowance.
  const expect = (pattern) => { expected.push(pattern); return () => expected.splice(expected.indexOf(pattern), 1); };
  page.on("console", (msg) => {
    if (msg.type() !== "error") return;
    const said = `${msg.text()} ${msg.location().url || ""}`;
    if (!expected.some((pattern) => pattern.test(said))) run.problems.push(`console: ${said}`);
  });
  // What the server said when it refused something, beside the bare status in the console.
  page.on("response", async (res) => {
    if (res.status() < 400 || !res.url().includes("/api/") || expected.some((pattern) => pattern.test(`${res.status()} ${res.url()}`))) return;
    const said = await res.json().then((body) => body?.error?.message, () => "");
    if (said) console.log(`${name}: ${res.status()} ${new URL(res.url()).pathname}: ${said}`);
  });
  let shots = 0;
  const shot = async (label, options = {}) => {
    shots += 1;
    const file = `${String(shots).padStart(3, "0")}-${label.replace(/[^\w]+/g, "-").slice(0, 60)}.jpg`;
    await page.screenshot({ path: path.join(dir, file), type: "jpeg", quality: 75, ...options });
    return file;
  };
  const step = async (label, fn) => {
    const started = Date.now();
    const entry = { label, ok: true };
    try {
      await fn();
    } catch (error) {
      entry.ok = false;
      entry.error = String(error.message || error).slice(0, 1500);
    }
    entry.ms = Date.now() - started;
    entry.shot = await shot(label).catch(() => "");
    run.steps.push(entry);
    console.log(`${entry.ok ? "ok  " : "FAIL"} ${name} · ${label} (${entry.ms} ms)${entry.ok ? "" : `\n     ${entry.error.split("\n").slice(0, 6).join("\n     ")}`}`);
    return entry.ok;
  };
  const time = async (label, fn) => {
    const started = Date.now();
    await fn();
    run.timings[label] = Date.now() - started;
  };
  return {
    browser, context, page, step, shot, time, expect, run, dir,
    async close() {
      fs.writeFileSync(path.join(dir, "run.json"), JSON.stringify(run, null, 2));
      await browser.close();
      return run;
    },
  };
}
