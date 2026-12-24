#!/usr/bin/env node
/**
 * External Auditor Framework startup helper.
 *
 * Pre-flight checks Node/Python/openpyxl, seeds workspace.json on first run,
 * ensures single instance per port, starts server.mjs, waits for /api/health,
 * and opens the browser.
 *
 * Usage:
 *   node tools/startup.mjs [--data <dir>] [--port <n>] [--check] [--no-open]
 *                          [--install <dir>] [--json]
 */
import { spawn } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import net from "node:net";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

import { DEFAULT_PORT, formatStamp, resolveWorkspace } from "./cli-workspace.mjs";
import { resolvePython } from "./cli-engine.mjs";

const HEALTH_TIMEOUT_MS = 25000;

const argv = process.argv.slice(2);
const opt = { install: "", data: "", port: 0, check: false, open: true, json: false };
for (let i = 0; i < argv.length; i += 1) {
  const a = argv[i];
  const next = () => {
    const v = argv[i + 1];
    if (v === undefined) fail(1, `${a} needs a value`);
    i += 1;
    return v;
  };
  if (a === "--check") opt.check = true;
  else if (a === "--no-open") opt.open = false;
  else if (a === "--json") opt.json = true;
  else if (a === "--install") opt.install = next();
  else if (a.startsWith("--install=")) opt.install = a.slice(10);
  else if (a === "--data" || a === "--root") opt.data = next();
  else if (a.startsWith("--data=")) opt.data = a.slice(7);
  else if (a.startsWith("--root=")) opt.data = a.slice(7);
  else if (a === "--port") opt.port = Number(next());
  else if (a.startsWith("--port=")) opt.port = Number(a.slice(7));
  else if (a === "--help" || a === "-h") usage(0);
  else fail(1, `unknown option ${a}`);
}
if (opt.port && (!Number.isInteger(opt.port) || opt.port < 0 || opt.port > 65535)) {
  fail(1, `--port must be an integer 0-65535, got ${opt.port}`);
}

const installDir = resolve(opt.install || dirname(dirname(fileURLToPath(import.meta.url))));
const log = (line = "") => { if (!opt.json) console.log(line); };

function usage(code) {
  console.log("Usage: node tools/startup.mjs [--data <dir>] [--port <n>] [--check] [--no-open] [--install <dir>] [--json]");
  process.exit(code);
}
function fail(code, message) {
  if (opt.json) process.stdout.write(`${JSON.stringify({ ok: false, code, error: message })}\n`);
  else console.error(`\n  ${message}\n`);
  process.exit(code);
}
function readJson(file) {
  try {
    return JSON.parse(readFileSync(file, "utf8").replace(/^\uFEFF/, ""));
  } catch {
    return null;
  }
}
function writeJson(file, value) {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`, "utf8");
}
function pidAlive(pid) {
  if (!pid || !Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return err.code === "EPERM";
  }
}
function pythonProbe() {
  const pythonExe = resolvePython();
  return new Promise((done) => {
    let out = "";
    let err = "";
    let child;
    try {
      child = spawn(pythonExe, ["-c", "import sys,openpyxl;print(sys.version.split()[0]);print(openpyxl.__version__)"], {
        windowsHide: true,
        stdio: ["ignore", "pipe", "pipe"],
      });
    } catch {
      return done({ ok: false, executable: pythonExe, version: "", openpyxl: "", error: `${pythonExe} not found on PATH` });
    }
    child.stdout.on("data", (d) => { out += d; });
    child.stderr.on("data", (d) => { err += d; });
    child.on("error", () => done({ ok: false, executable: pythonExe, version: "", openpyxl: "", error: `${pythonExe} not found on PATH` }));
    child.on("close", (code) => {
      const lines = out.trim().split(/\r?\n/);
      done({
        ok: code === 0 && Boolean(lines[0]) && Boolean(lines[1]),
        executable: pythonExe,
        version: lines[0] || "",
        openpyxl: lines[1] || "",
        error: code === 0 ? "" : (err.trim().split(/\r?\n/).pop() || "python check failed"),
      });
    });
  });
}
function probePort(port) {
  return new Promise((done) => {
    const socket = net.connect({ host: "127.0.0.1", port });
    const end = (inUse) => {
      socket.removeAllListeners();
      socket.destroy();
      done(inUse);
    };
    socket.setTimeout(600);
    socket.once("connect", () => end(true));
    socket.once("timeout", () => end(false));
    socket.once("error", () => end(false));
  });
}
async function health(port) {
  try {
    const res = await fetch(`http://127.0.0.1:${port}/api/health`, { signal: AbortSignal.timeout(1200) });
    if (!res.ok) return null;
    const body = await res.json();
    return body && (body.service === "external-auditor-framework" || body.ok === true) ? body : null;
  } catch {
    return null;
  }
}
function openBrowser(url) {
  if (process.platform === "win32") {
    spawn("cmd", ["/c", "start", "", url], { detached: true, stdio: "ignore", windowsHide: true }).unref();
  } else if (process.platform === "darwin") {
    spawn("open", [url], { detached: true, stdio: "ignore" }).unref();
  } else {
    spawn("xdg-open", [url], { detached: true, stdio: "ignore" }).unref();
  }
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const workspace = resolveWorkspace({ root: opt.data || undefined, installDir });
const dataRoot = workspace.dataRoot;
const dataSource = workspace.source;
const configPath = join(installDir, "workspace.json");
const port = opt.port || workspace.port || DEFAULT_PORT;
const serverFile = join(installDir, "server.mjs");
const engineFile = join(installDir, "engine", "audit_engine.py");
const runtimeFile = join(dataRoot, "runtime.json");
const url = `http://127.0.0.1:${port}/`;

const py = await pythonProbe();
const serverPresent = existsSync(serverFile);
const enginePresent = existsSync(engineFile);
const dataPresent = existsSync(dataRoot);
const configPresent = existsSync(configPath);

const report = {
  ok: serverPresent && enginePresent && py.ok,
  install: installDir,
  dataRoot,
  dataSource,
  dataPresent,
  port,
  config: configPath,
  configPresent,
  server: serverPresent,
  engine: enginePresent,
  python: py.ok ? py.version : "",
  pythonExecutable: py.executable,
  openpyxl: py.ok ? py.openpyxl : "",
  pythonError: py.error,
  url,
};

log("");
log("  External Auditor Framework — pre-flight");
log(`  Install folder : ${installDir}`);
log(`  Data root      : ${dataRoot} (${dataSource})`);
log(`  Port           : ${port}`);
log(`  Node           : ${process.version}`);
log(`  Python         : ${py.ok ? `${py.version} (${py.executable})` : `NOT READY — ${py.error}`}`);
log(`  openpyxl       : ${py.ok ? py.openpyxl : "MISSING"}`);
log("");

if (!py.ok) fail(4, "Python 3.11+ with openpyxl is required. Run: python -m pip install openpyxl");
if (!serverPresent) fail(2, `server.mjs not found: ${serverFile}`);
if (!enginePresent) fail(2, `engine/audit_engine.py not found: ${engineFile}`);

if (opt.check) {
  if (opt.json) process.stdout.write(`${JSON.stringify(report)}\n`);
  else log("  Check only — nothing was started or written.");
  process.exit(0);
}

const runtime = dataPresent ? readJson(runtimeFile) : null;
if (runtime && pidAlive(runtime.pid)) {
  const live = await health(port);
  if (live) {
    log(`  External Auditor Framework is already running (pid ${runtime.pid}) at ${url}`);
    if (opt.open) openBrowser(url);
    process.exit(0);
  }
  fail(6, `External Auditor Framework process (pid ${runtime.pid}) is using ${dataRoot} but not answering on port ${port}.`);
}

if (await probePort(port)) {
  const live = await health(port);
  if (live) {
    log(`  Another External Auditor Framework server is already answering at ${url}`);
    if (opt.open) openBrowser(url);
    process.exit(0);
  }
  fail(6, `Port ${port} is in use. Start with --port <other-port>.`);
}

if (!dataPresent) mkdirSync(dataRoot, { recursive: true });
if (!configPresent) {
  const relativeRoot = dataRoot.toLowerCase().startsWith(installDir.toLowerCase())
    ? dataRoot.slice(installDir.length).replace(/^[\\/]/, "") || "."
    : dataRoot;
  writeJson(configPath, {
    schema: 1,
    app: "external-auditor-framework",
    dataRoot: relativeRoot,
    port,
    firmId: "default",
    firmName: "",
    defaultReferenceScheme: "international",
    currency: "USD",
    currencySymbol: "$",
    createdAt: formatStamp(),
  });
}

const startedAt = formatStamp();
const child = spawn(process.execPath, [serverFile], {
  cwd: installDir,
  stdio: "inherit",
  windowsHide: false,
  env: {
    ...process.env,
    EAF_WORKSPACE: configPath,
    EAF_ROOT: dataRoot,
    EAF_DATA: dataRoot,
    EAF_PORT: String(port),
    EAF_ENGINE_DIR: join(installDir, "engine"),
  },
});

writeJson(runtimeFile, {
  pid: child.pid,
  port,
  dataRoot,
  startedAt,
  heartbeatAt: startedAt,
  node: process.version,
  python: py.version,
  openpyxl: py.openpyxl,
  app: "external-auditor-framework",
});

const waitHealthy = async () => {
  const deadline = Date.now() + HEALTH_TIMEOUT_MS;
  while (Date.now() < deadline) {
    if (child.exitCode !== null) return;
    if (await health(port)) {
      log(`  Ready: ${url}`);
      if (opt.open) openBrowser(url);
      return;
    }
    await sleep(400);
  }
};
waitHealthy();

const shutdown = (code) => {
  writeJson(runtimeFile, {
    pid: null,
    port,
    dataRoot,
    startedAt,
    stoppedAt: formatStamp(),
    lastExit: code,
    app: "external-auditor-framework",
  });
  process.exit(code);
};

child.on("close", (code) => shutdown(Number.isInteger(code) ? code : 1));
child.on("error", (err) => {
  console.error(`Could not start server.mjs: ${err.message}`);
  shutdown(2);
});
for (const sig of ["SIGINT", "SIGTERM", "SIGHUP"]) {
  process.on(sig, () => {
    try { child.kill(sig); } catch { /* ignore */ }
  });
}
