import test from "node:test";
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { choosePython } from "../../tools/find-python.mjs";

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const WINDOWS = process.platform === "win32";
const LAUNCHER = "Start-External-Auditor-Framework.cmd";

const freePort = () => new Promise((done) => {
  const server = net.createServer().listen(0, "127.0.0.1", () => { const { port } = server.address(); server.close(() => done(port)); });
});
const temp = (name) => fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), `eaf-${name}-`)));
const clean = (dir) => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 250 });
function environment(extra) {
  const env = { ...process.env, ...extra };
  for (const key of ["EAF_DATA", "EAF_ROOT", "EAF_WORKSPACE", "EAF_PORT"]) delete env[key];
  return env;
}
function build(dir) {
  const res = spawnSync(process.execPath, ["build.mjs", "--out", dir], { cwd: REPO, encoding: "utf8", timeout: 120000 });
  assert.equal(res.status, 0, res.stdout + res.stderr);
}

const pythons = (known) => (candidate) => known[candidate.join(" ")] || null;
const ready = { version: "3.12.4", executable: "C:\\Python312\\python.exe", openpyxl: "3.1.5" };

test("Python is chosen by running it, not by finding its name", () => {
  const windows = (known, env = {}) => choosePython({ env, platform: "win32", probe: pythons(known) });
  assert.equal(windows({ python: ready }).executable, ready.executable, "a python3 that only prints a message is passed over");
  assert.equal(windows({ "py -3": ready }).openpyxl, "3.1.5", "the py launcher is tried");
  assert.equal(windows({ python3: { ...ready, version: "3.9.1" }, "py -3": ready }).version, "3.12.4", "an old one does not hide a newer one");
  assert.equal(windows({ python3: { ...ready, openpyxl: "" }, python: ready }).openpyxl, "3.1.5");
  assert.equal(windows({ python: { ...ready, version: "3.10.0" } }).tooOld, true);
  assert.equal(windows({}).version, "");
  assert.equal(windows({ python: ready, mine: { ...ready, version: "3.13.0" } }, { EAF_PYTHON: "mine" }).version, "3.13.0", "the one that was named is used");
  assert.equal(choosePython({ env: {}, platform: "linux", probe: pythons({ "py -3": ready }) }).version, "");
});

test("a missing or unusable Python is explained", () => {
  const dir = temp("nopython");
  try {
    const run = (python) => spawnSync(process.execPath, ["tools/startup.mjs", "--check"], { cwd: REPO, encoding: "utf8", env: environment({ EAF_PYTHON: python, EAF_STATE_DIR: dir }) });
    const missing = run(path.join(dir, "no-such-python"));
    assert.equal(missing.status, 3);
    assert.match(missing.stderr, /Python is not installed/);
    assert.match(missing.stderr, /python\.org\/downloads/);
    if (!WINDOWS) {
      const old = path.join(dir, "old");
      fs.writeFileSync(old, "#!/bin/sh\nprintf '3.8.2\\n/usr/bin/python3.8\\n3.1.5\\n'\n", { mode: 0o755 });
      assert.match(run(old).stderr, /3\.8\.2 is too old.*3\.11/s);
      const bare = path.join(dir, "bare");
      fs.writeFileSync(bare, "#!/bin/sh\nprintf '3.12.1\\n/usr/bin/python3\\n\\n'\n", { mode: 0o755 });
      const lacking = run(bare);
      assert.equal(lacking.status, 4);
      assert.match(lacking.stderr, /openpyxl is missing.*-m pip install -r/s);
    }
  } finally { clean(dir); }
});

async function start(dir, state) {
  const port = await freePort();
  const child = spawn(process.execPath, [path.join(dir, "tools", "startup.mjs"), "--no-open", "--port", String(port)], { cwd: dir, env: environment({ EAF_STATE_DIR: state }), stdio: ["ignore", "pipe", "pipe"] });
  let out = "";
  for (const stream of [child.stdout, child.stderr]) stream.on("data", (chunk) => { out += chunk; });
  const closed = new Promise((done) => child.on("close", done));
  const deadline = Date.now() + 60000;
  while (!/Ready: http/.test(out)) {
    if (Date.now() > deadline || child.exitCode !== null) throw new Error(`The app did not start:\n${out}`);
    await new Promise((done) => setTimeout(done, 100));
  }
  await new Promise((done) => setTimeout(done, 300)); // the note of the folder is written just after
  return {
    url: `http://127.0.0.1:${port}`, output: () => out,
    async stop() {
      if (WINDOWS) spawnSync("taskkill", ["/pid", String(child.pid), "/T", "/F"]); else child.kill("SIGTERM");
      await closed;
    },
  };
}
const clients = async (url) => (await (await fetch(`${url}/api/engagements`)).json()).engagements.map((eng) => eng.clientName);

test("a newer copy in a new folder keeps using the earlier copy's clients", async () => {
  const root = temp("update");
  const state = path.join(root, "state");
  const [first, second] = ["app 1", "app 2"].map((name) => path.join(root, name));
  let app;
  try {
    build(first);
    fs.cpSync(first, second, { recursive: true });
    app = await start(first, state);
    const made = await fetch(`${app.url}/api/engagements`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ clientName: "Harbour Foods", shortName: "Harbour", fy: "2026" }) });
    assert.ok(made.ok, `create answered ${made.status}`);
    await app.stop();
    app = await start(first, state); // the same copy again
    assert.deepEqual(await clients(app.url), ["Harbour Foods"]);
    await app.stop();

    app = await start(second, state);
    assert.match(app.output(), /Found the client files from the copy you used before/);
    assert.deepEqual(await clients(app.url), ["Harbour Foods"]);
    await app.stop();
    const data = path.join(first, "data");
    assert.equal(JSON.parse(fs.readFileSync(path.join(second, "workspace.json"), "utf8")).dataRoot, data, "agents and the command line are pointed at the same folder");
    assert.ok(fs.existsSync(data), "nothing is moved");
    app = null;
  } finally {
    if (app) await app.stop();
    clean(root);
  }
});

test("the Windows launcher starts, and says so when Node.js is missing or the ZIP was not extracted", { skip: !WINDOWS && "Windows only" }, () => {
  const root = temp("launcher");
  try {
    const app = path.join(root, "External Auditor (new)");
    build(app);
    const run = (dir, args, env) => spawnSync("cmd.exe", ["/d", "/c", LAUNCHER, ...args], { cwd: dir, encoding: "utf8", input: "\r\n", timeout: 60000, env: environment({ EAF_STATE_DIR: root, ...env }) });
    const ok = run(app, ["--check"]);
    assert.equal(ok.status, 0, ok.stdout + ok.stderr);
    assert.match(ok.stdout, /Check only/);
    const env = environment({ EAF_STATE_DIR: root });
    for (const key of Object.keys(env)) if (key.toLowerCase() === "path") delete env[key];
    const bare = spawnSync(path.join(process.env.SystemRoot, "System32", "cmd.exe"), ["/d", "/c", LAUNCHER, "--check"], {
      cwd: app, encoding: "utf8", input: "\r\n", timeout: 60000, env: { ...env, PATH: path.join(process.env.SystemRoot, "System32") } });
    assert.equal(bare.status, 2, bare.stdout + bare.stderr);
    assert.match(bare.stdout, /Node\.js is not installed[\s\S]*nodejs\.org/);
    const alone = path.join(root, "alone");
    fs.mkdirSync(alone);
    fs.copyFileSync(path.join(app, LAUNCHER), path.join(alone, LAUNCHER));
    const zipped = run(alone, []);
    assert.equal(zipped.status, 2, zipped.stdout + zipped.stderr);
    assert.match(zipped.stdout, /extract the whole ZIP first/);
  } finally { clean(root); }
});
