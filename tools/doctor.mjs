#!/usr/bin/env node
/**
 * External Auditor Framework — doctor.
 *
 * One read-only check of everything the local app needs to run:
 *
 *   node tools/doctor.mjs                 # human-readable table
 *   node tools/doctor.mjs --json          # machine-readable report
 *   node tools/doctor.mjs --root <path>   # check another data root
 *
 * Zero npm dependencies. Node 22 built-ins only.
 */
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import net from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { isInvokedDirectly } from "./entrypoint.mjs";

import {
  excelLocks,
  formatStamp,
  readJsonSafe,
  readLive,
  resolvePython,
  resolveWorkspace,
  runEngine,
} from "./command.mjs";

const RELEASE_DIR = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const PACKAGE_VERSION = "2.0.0";
const DAY_MS = 24 * 60 * 60 * 1000;

const REQUIRED_BUILD_FILES = [
  "index.html",
  "app.js",
  "boot.js",
  "catalog.js",
  "catalog-sections.js",
  "wp-templates.js",
  "area-calculators.js",
  "ui-routes.js",
  "ui-kit.js",
  "file-records.js",
  "workbook.js",
  "styles.css",
  "theme.css",
  "fonts/stix-two-text.woff2",
  "fonts/stix-two-text-italic.woff2",
  "fonts/sofia-sans-semi-condensed.woff2",
  "disk-snapshot.js",
  "eaf-logo.png",
];

const REQUIRED_ENGINE_FILES = [
  "audit_engine.py",
  "allocation_xlsx.py",
  "opex_pack.py",
  "xlstyle.py",
  "approval_receipts.py",
  "group_registry.py",
  "group_workflow.py",
  "consolidation.py",
  "senior-checklist.json",
  "workflow.py",
  "standards.py",
  "file_records.py",
  "file_papers.py",
  "letters.py",
  "docx_writer.py",
];

function parseArgs(argv) {
  const options = { json: false, probe: false, help: false, root: null, workspace: null, engineDir: null, port: null };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--json") options.json = true;
    else if (arg === "--probe") options.probe = true;
    else if (arg === "--help" || arg === "-h") options.help = true;
    else if (arg === "--root" || arg === "--data") options.root = argv[++i] || null;
    else if (arg === "--workspace") options.workspace = argv[++i] || null;
    else if (arg === "--engine-dir") options.engineDir = argv[++i] || null;
    else if (arg === "--port") options.port = Number(argv[++i]);
    else if (arg.startsWith("--root=")) options.root = arg.slice("--root=".length);
    else if (arg.startsWith("--data=")) options.root = arg.slice("--data=".length);
    else if (arg.startsWith("--workspace=")) options.workspace = arg.slice("--workspace=".length);
    else if (arg.startsWith("--engine-dir=")) options.engineDir = arg.slice("--engine-dir=".length);
    else if (arg.startsWith("--port=")) options.port = Number(arg.slice("--port=".length));
  }
  return options;
}

function sha256File(file) {
  const hash = createHash("sha256");
  const fd = fs.openSync(file, "r");
  try {
    const buffer = Buffer.allocUnsafe(1024 * 256);
    let read = 0;
    while ((read = fs.readSync(fd, buffer, 0, buffer.length, null)) > 0) {
      hash.update(buffer.subarray(0, read));
    }
  } finally {
    fs.closeSync(fd);
  }
  return hash.digest("hex");
}

function stampAge(isoish) {
  const ms = Date.parse(isoish || "");
  return Number.isFinite(ms) ? Date.now() - ms : null;
}

function readJsonTolerant(file, fallback = null) {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8").replace(/^\uFEFF/, ""));
  } catch {
    return fallback;
  }
}

function humanAge(ms) {
  if (!Number.isFinite(ms)) return "unknown age";
  const minutes = Math.round(ms / 60000);
  if (minutes < 1) return "just now";
  if (minutes < 90) return `${minutes} min ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 48) return `${hours} h ago`;
  return `${Math.round(hours / 24)} days ago`;
}

function listEngagementFolders(root) {
  let entries = [];
  try {
    entries = fs.readdirSync(root, { withFileTypes: true });
  } catch {
    return [];
  }
  return entries
    .filter((entry) => entry.isDirectory() && !entry.name.startsWith("_") && !entry.name.startsWith("."))
    .map((entry) => entry.name)
    .filter((name) => fs.existsSync(path.join(root, name, "engagement.json")))
    .sort();
}

function portIsOpen(host, port, timeoutMs = 400) {
  return new Promise((resolve) => {
    const socket = net.connect({ host, port });
    let settled = false;
    const finish = (open) => {
      if (settled) return;
      settled = true;
      socket.destroy();
      resolve(open);
    };
    socket.setTimeout(timeoutMs);
    socket.once("connect", () => finish(true));
    socket.once("timeout", () => finish(false));
    socket.once("error", () => finish(false));
  });
}

function checkRuntime(report) {
  const [major, minor, patch] = process.versions.node.split(".").map(Number);
  report.add(
    "runtime.node",
    major > 22 || (major === 22 && minor >= 0) ? "pass" : "fail",
    `Node ${process.versions.node}${major >= 22 ? "" : " — Node 22 or newer is required"}`,
    { version: process.versions.node, executable: process.execPath, major, minor, patch },
  );

  const python = resolvePython();
  const probe = spawnSync(
    python,
    [
      "-c",
      "import sys, json\n"
        + "info = {'version': '.'.join(map(str, sys.version_info[:3])), 'executable': sys.executable}\n"
        + "try:\n"
        + "    import openpyxl\n"
        + "    info['openpyxl'] = openpyxl.__version__\n"
        + "except Exception as error:\n"
        + "    info['openpyxl'] = None\n"
        + "    info['openpyxlError'] = type(error).__name__ + ': ' + str(error)\n"
        + "print(json.dumps(info))",
    ],
    { encoding: "utf8", timeout: 20000, windowsHide: true },
  );

  if (probe.error || probe.status !== 0) {
    const message = String((probe.error && probe.error.message) || probe.stderr || "python did not run").trim();
    report.add("runtime.python", "fail", `${python} — ${message.split(/\r?\n/)[0]}`, { command: python });
    report.add("runtime.openpyxl", "skip", "not checked — Python is unavailable", {});
    return;
  }

  let info = {};
  try {
    info = JSON.parse(probe.stdout.trim());
  } catch {
    info = { version: probe.stdout.trim() };
  }
  const version = String(info.version || "");
  const numeric = version.split(".").map(Number);
  const supported = numeric[0] > 3 || (numeric[0] === 3 && numeric[1] >= 11);
  report.add(
    "runtime.python",
    supported ? "pass" : "fail",
    `Python ${version || "?"} (${info.executable || python})${supported ? "" : " — 3.11 or newer is required"}`,
    info,
  );
  if (info.openpyxl) {
    report.add("runtime.openpyxl", "pass", `openpyxl ${info.openpyxl}`, { version: info.openpyxl });
  } else {
    report.add(
      "runtime.openpyxl",
      "fail",
      `openpyxl is missing — allocation import/export and working-paper packs cannot run (${info.openpyxlError || "import failed"})`,
      {},
    );
  }
}

function checkWorkspace(report, paths) {
  const overridden = Boolean(report.options.root);
  const workspace = paths.workspacePath ? readJsonTolerant(paths.workspacePath, null) : null;
  if (!paths.workspacePath) {
    report.add("workspace.config", "warn", "workspace.json was not found; using default data root", { dataRoot: paths.dataRoot });
  } else {
    const schema = workspace && workspace.schema;
    const problems = [];
    if (!workspace || typeof workspace !== "object") problems.push("not readable JSON");
    else if (schema === undefined) problems.push("no schema field");
    else if (![1, "1", "external-auditor-framework-workspace/1"].includes(schema)) problems.push(`unknown schema ${JSON.stringify(schema)}`);
    const baseDir = path.dirname(paths.workspacePath);
    const configuredRoot = workspace && workspace.dataRoot ? path.resolve(baseDir, workspace.dataRoot) : null;
    const namesAnotherRoot = configuredRoot && configuredRoot !== path.resolve(paths.dataRoot);
    report.add(
      "workspace.config",
      problems.length ? "fail" : namesAnotherRoot ? (overridden ? "info" : "warn") : "pass",
      problems.length
        ? `workspace.json is invalid: ${problems.join("; ")}`
        : namesAnotherRoot
          ? `${paths.workspacePath} names ${workspace.dataRoot}; override wins`
          : `${paths.workspacePath}`,
      { path: paths.workspacePath, schema, dataRoot: paths.dataRoot, namesAnotherRoot: Boolean(namesAnotherRoot) },
    );
  }

  let stat = null;
  try {
    stat = fs.statSync(paths.dataRoot);
  } catch {
    stat = null;
  }
  if (!stat || !stat.isDirectory()) {
    report.add("workspace.dataRoot", "fail", `data root not found: ${paths.dataRoot}`, { dataRoot: paths.dataRoot });
    return;
  }
  let writable = true;
  try {
    fs.accessSync(paths.dataRoot, fs.constants.W_OK);
  } catch {
    writable = false;
  }
  report.add(
    "workspace.dataRoot",
    writable ? "pass" : "fail",
    writable ? paths.dataRoot : `data root is not writable: ${paths.dataRoot}`,
    { dataRoot: paths.dataRoot, writable, mtime: stat.mtime.toISOString() },
  );
}

function checkIndex(report, paths, model) {
  const index = readJsonSafe(path.join(paths.dataRoot, "engagements-index.json"), null);
  const folders = listEngagementFolders(paths.dataRoot);
  if (index === null) {
    report.add("workspace.index", "warn", "engagements-index.json is missing; sync-all will rebuild it", { folders: folders.length });
  } else {
    const rows = Array.isArray(index.engagements) ? index.engagements : [];
    const indexed = new Set(rows.map((row) => row && row.folderName).filter(Boolean));
    const onDisk = new Set(folders);
    const missingFolders = [...indexed].filter((name) => !onDisk.has(name));
    const orphanFolders = folders.filter((name) => !indexed.has(name));
    const status = missingFolders.length || orphanFolders.length ? "warn" : "pass";
    report.add(
      "workspace.index",
      status,
      status === "pass"
        ? `${rows.length} engagement${rows.length === 1 ? "" : "s"} indexed`
        : [orphanFolders.length ? `not indexed: ${orphanFolders.join(", ")}` : "", missingFolders.length ? `missing: ${missingFolders.join(", ")}` : ""].filter(Boolean).join("; "),
      { indexed: rows.length, onDisk: folders.length, orphanFolders, missingFolders },
    );
  }

  const liveFolders = new Set([...model.engagements.values()].map((eng) => eng.folderName));
  const unserved = folders.filter((name) => !liveFolders.has(name));
  report.add(
    "workspace.coverage",
    model.present && unserved.length ? "warn" : model.present ? "pass" : "skip",
    model.present
      ? unserved.length ? `folders not in live model: ${unserved.join(", ")}` : `${model.engagements.size} engagement(s) in live model`
      : "live model missing — run sync-all",
    { foldersOnDisk: folders.length, inLiveModel: liveFolders.size, unserved },
  );
}

async function checkEngine(report, paths, model) {
  const entry = path.join(paths.engineDir, "audit_engine.py");
  if (!fs.existsSync(entry)) {
    report.add("engine.files", "fail", `audit_engine.py not found in ${paths.engineDir}`, { engineDir: paths.engineDir });
    return;
  }
  const missing = REQUIRED_ENGINE_FILES.filter((name) => !fs.existsSync(path.join(paths.engineDir, name)));
  const stat = fs.statSync(entry);
  report.add(
    "engine.files",
    missing.length ? "fail" : "pass",
    missing.length ? `missing engine files: ${missing.join(", ")}` : `engine files present (${stat.size} bytes)`,
    { engineDir: paths.engineDir, missing, bytes: stat.size },
  );

  const sha256 = sha256File(entry);
  report.add("engine.hash", "pass", `audit_engine.py sha256 ${sha256.slice(0, 16)}…`, { sha256 });

  const python = resolvePython();
  const probe = spawnSync(
    python,
    ["-c", `import sys; sys.path.insert(0, ${JSON.stringify(paths.engineDir)}); import audit_engine; print(audit_engine.ROOT)`],
    {
      cwd: paths.engineDir,
      encoding: "utf8",
      timeout: 30000,
      windowsHide: true,
      env: {
        ...process.env,
        EAF_ROOT: paths.dataRoot,
        EAF_DATA: paths.dataRoot,
        EAF_APP_DIR: paths.appDir,
        EAF_SYNC_DIR: paths.syncDir,
        EAF_LIVE_FILE: paths.liveFile,
        PYTHONIOENCODING: "utf-8",
      },
    },
  );
  if (probe.status === 0) {
    report.add("engine.import", "pass", "audit_engine imports cleanly", { root: probe.stdout.trim() });
  } else {
    report.add("engine.import", "fail", String(probe.stderr || probe.error || "import failed").trim().split(/\r?\n/)[0], {});
  }

  if (report.options.probe) {
    const result = await runEngine(paths, ["describe-all"], { timeoutMs: 120000 });
    let parsed = null;
    try { parsed = JSON.parse(String(result.stdout || "").trim()); } catch { parsed = null; }
    report.add(
      "engine.probe",
      result.code === 0 && parsed ? "pass" : "fail",
      result.code === 0 && parsed ? `describe-all returned ${(parsed.engagements || []).length} engagement(s)` : String(result.stderr || "describe-all failed").trim().split(/\r?\n/)[0],
      { code: result.code },
    );
  } else {
    report.add("engine.probe", "skip", "not requested (pass --probe)", {});
  }
}

function checkLocks(report, paths, model) {
  const excel = [];
  const folders = new Set([...model.engagements.values()].map((eng) => eng.folderName));
  for (const folder of folders) {
    for (const ref of excelLocks(paths, folder)) excel.push(`${folder}/${ref}`);
  }
  report.add(
    "locks.excel",
    excel.length ? "warn" : "pass",
    excel.length ? `owner files present: ${excel.join(", ")}` : "no Excel owner files in engagement folders",
    { locks: excel },
  );
}

function checkStandardsByo(report, paths) {
  const byoPath = path.join(paths.standardsDir, "ifrs-for-smes.pdf");
  if (fs.existsSync(byoPath)) {
    report.add("standards.byoPdf", "pass", `optional BYO PDF present: ${byoPath}`, { path: byoPath });
  } else {
    report.add(
      "standards.byoPdf",
      "info",
      `optional BYO PDF not configured (${byoPath}); standards viewer falls back to official IFRS/IAASB links`,
      { path: byoPath, optional: true },
    );
  }
}

function checkLiveAndSnapshot(report, paths, model) {
  if (!model.present) {
    report.add("live.model", "warn", `live model not published yet — ${paths.liveFile}`, { path: paths.liveFile });
  } else {
    const stat = fs.statSync(paths.liveFile);
    const age = Date.now() - stat.mtimeMs;
    report.add(
      "live.model",
      age > 7 * DAY_MS ? "warn" : "pass",
      `${model.engagements.size} engagement(s), ${humanAge(age)}`,
      { path: paths.liveFile, ageMs: age, engagements: model.engagements.size },
    );
  }

  const snapshot = path.join(paths.appDir, "disk-snapshot.js");
  if (!fs.existsSync(snapshot)) {
    report.add("snapshot", "info", `offline snapshot not generated yet — ${snapshot}`, { path: snapshot });
    return;
  }
  const text = fs.readFileSync(snapshot, "utf8");
  const synced = text.match(/"syncedIso"\s*:\s*"([^"]+)"/);
  const stat = fs.statSync(snapshot);
  const age = (synced && stampAge(synced[1])) ?? Date.now() - stat.mtimeMs;
  report.add("snapshot", age > 7 * DAY_MS ? "warn" : "pass", `snapshot ${humanAge(age)}`, { path: snapshot, ageMs: age });
}

async function checkPort(report, paths) {
  const open = await portIsOpen(paths.host, paths.port);
  if (!open) {
    report.add("server.port", "pass", `${paths.host}:${paths.port} is free`, { port: paths.port, host: paths.host });
    return;
  }
  let description = "another program is listening";
  try {
    const response = await fetch(`http://${paths.host}:${paths.port}/api/health`, { signal: AbortSignal.timeout(2000) });
    const body = await response.json();
    description = body && body.service === "external-auditor-framework"
      ? `External Auditor Framework ${body.version || ""} is running (data root ${body.dataRoot || "?"})`
      : `port answered HTTP ${response.status} (not External Auditor Framework)`;
  } catch {
    description = "port in use (did not answer /api/health)";
  }
  report.add("server.port", "info", `${paths.host}:${paths.port} — ${description}`, { port: paths.port, host: paths.host, open: true });
}

function checkRelease(report) {
  const missing = REQUIRED_BUILD_FILES.filter((name) => !fs.existsSync(path.join(RELEASE_DIR, name)));
  report.add(
    "release.files",
    missing.length ? "fail" : "pass",
    missing.length ? `missing build files: ${missing.join(", ")}` : "build files present",
    { releaseDir: RELEASE_DIR, missing },
  );
}

export async function runDoctor(options = {}) {
  const report = {
    options: { json: false, probe: false, ...options },
    checks: [],
    add(id, status, detail, data = {}) {
      this.checks.push({ id, status, detail, ...data });
    },
  };

  const env = { ...process.env };
  if (options.root) {
    env.EAF_DATA = options.root;
    env.EAF_ROOT = options.root;
  }
  if (options.workspace) env.EAF_WORKSPACE = options.workspace;
  if (options.engineDir) env.EAF_ENGINE_DIR = options.engineDir;
  if (Number.isFinite(options.port) && options.port > 0) env.EAF_PORT = String(options.port);
  const paths = resolveWorkspace(RELEASE_DIR, env);
  const model = readLive(paths.liveFile);

  checkRuntime(report);
  checkWorkspace(report, paths);
  checkIndex(report, paths, model);
  await checkEngine(report, paths, model);
  checkLocks(report, paths, model);
  checkStandardsByo(report, paths);
  checkLiveAndSnapshot(report, paths, model);
  await checkPort(report, paths);
  checkRelease(report);

  const counts = report.checks.reduce((acc, check) => {
    acc[check.status] = (acc[check.status] || 0) + 1;
    return acc;
  }, {});
  return {
    ok: !counts.fail,
    product: "external-auditor-framework",
    version: PACKAGE_VERSION,
    generatedAt: formatStamp(Date.now(), paths.timezone),
    releaseDir: RELEASE_DIR,
    paths: {
      dataRoot: paths.dataRoot,
      engineDir: paths.engineDir,
      liveFile: paths.liveFile,
      port: paths.port,
      host: paths.host,
    },
    counts,
    checks: report.checks,
  };
}

function printReport(result) {
  const label = { pass: "PASS", warn: "WARN", fail: "FAIL", skip: "SKIP", info: "INFO" };
  console.log(`External Auditor Framework doctor — ${result.generatedAt}`);
  console.log(`release : ${result.releaseDir}`);
  console.log(`data    : ${result.paths.dataRoot}`);
  console.log("");
  for (const check of result.checks) {
    console.log(`[${label[check.status] || check.status}] ${check.id.padEnd(18)} ${check.detail}`);
  }
  console.log("");
  const summary = ["pass", "warn", "fail", "skip", "info"]
    .filter((key) => result.counts[key])
    .map((key) => `${result.counts[key]} ${label[key].toLowerCase()}`)
    .join(", ");
  console.log(`${result.ok ? "Ready." : "Not ready."} ${summary}.`);
}

const isMain = isInvokedDirectly(import.meta.url);
if (isMain) {
  const options = parseArgs(process.argv.slice(2));
  if (options.help) {
    console.log("Usage: node tools/doctor.mjs [--json] [--probe] [--root <path>] [--workspace <file>] [--engine-dir <path>] [--port <n>]");
    process.exit(0);
  }
  runDoctor(options)
    .then((result) => {
      if (options.json) console.log(JSON.stringify(result, null, 2));
      else printReport(result);
      process.exitCode = result.ok ? 0 : 2;
    })
    .catch((error) => {
      console.error("doctor failed:", error && error.message);
      process.exitCode = 2;
    });
}
