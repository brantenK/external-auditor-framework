/**
 * External Auditor Framework — write seam and read model (transport only).
 *
 * Every audit rule lives in engine/audit_engine.py. This module checks the
 * revision a caller claims to have seen, enforces role/confirmation metadata
 * on privileged commands, pre-checks Excel lock files, spawns the engine,
 * and maps engine outcomes to HTTP status codes.
 *
 * Used by server.mjs (HTTP), tools/mcp-server.mjs (MCP), and shared helpers.
 * Node 22, zero npm dependencies.
 */
import { spawn, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

export const DEFAULT_PORT = 4175;
export const PREFS_FILENAME = "firm-preferences.json";

/** All supported audit roles. */
export const ALL_ROLES = Object.freeze(["preparer", "reviewer", "partner"]);
/** Roles permitted in MCP / autonomous agent contexts. */
export const AGENT_ROLES = Object.freeze(["preparer"]);
/** Actions requiring explicit reviewer/partner sign-off & confirmation. */
export const PRIVILEGED_ACTIONS = Object.freeze(new Set(["reviewed", "final", "reopen", "seal", "unseal"]));

/** Fields a command may forward to the engine beyond changes/history. */
const COMMAND_PASSTHROUGH = Object.freeze([
  "reference", "item", "result", "title", "severity", "checkRef", "checkpoint", "replacementFor",
  "requests", "request", "actor", "requestedBy", "reviewEventId", "reviewGeneration",
]);

/** Engine messages that mean "this role may not do this". */
const ROLE_REFUSAL = /requires a verified approval|independently verified authorization|Signed approvals are required/i;
/** Engine messages that mean the revision moved under us. */
const STALE_REVISION = /engagement changed|Review changed|changed during preparation|Refresh and review/i;
/** Engine messages that mean a workbook is open / sealed. */
const LOCKED = /Close Excel|sealed|owner file|lock/i;

let cachedPython = null;

function defaultProbePython(candidate) {
  try {
    const res = spawnSync(candidate, ["-c", "import sys; print(sys.version_info[0])"], {
      encoding: "utf8",
      timeout: 8000,
      windowsHide: true,
    });
    return !res.error && res.status === 0;
  } catch {
    return false;
  }
}

/**
 * Resolve Python executable in priority order:
 *   EAF_TEST_PYTHON -> EAF_PYTHON -> python3 -> python
 */
export function resolvePython({ env = process.env, probeFn = defaultProbePython, useCache = true } = {}) {
  if (env.EAF_TEST_PYTHON && String(env.EAF_TEST_PYTHON).trim()) {
    return String(env.EAF_TEST_PYTHON).trim();
  }
  if (env.EAF_PYTHON && String(env.EAF_PYTHON).trim()) {
    return String(env.EAF_PYTHON).trim();
  }
  if (useCache && cachedPython) return cachedPython;
  for (const candidate of ["python3", "python"]) {
    if (probeFn(candidate)) {
      if (useCache) cachedPython = candidate;
      return candidate;
    }
  }
  return process.platform === "win32" ? "python" : "python3";
}

export function resolveTimezone(preferred = "", env = process.env) {
  const candidate = String(preferred || env.EAF_TIMEZONE || "").trim();
  if (candidate) {
    try {
      new Intl.DateTimeFormat("en-US", { timeZone: candidate });
      return candidate;
    } catch {
      // fall through
    }
  }
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  } catch {
    return "UTC";
  }
}

/** Format timestamp using configured timezone (no hardcoded timezone). */
export function formatStamp(value = Date.now(), tz = "") {
  const timeZone = resolveTimezone(tz);
  const date = value instanceof Date ? value : new Date(value);
  try {
    const parts = new Intl.DateTimeFormat("sv-SE", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hour12: false,
      timeZoneName: "short",
    }).formatToParts(date);
    const get = (t) => (parts.find((p) => p.type === t)?.value || "");
    return `${get("year")}-${get("month")}-${get("day")} ${get("hour")}:${get("minute")} ${get("timeZoneName") || timeZone}`.trim();
  } catch {
    return date.toISOString();
  }
}

export function readJsonSafe(file, fallback = null) {
  try {
    return JSON.parse(fs.readFileSync(file, "utf8").replace(/^\uFEFF/, ""));
  } catch {
    return fallback;
  }
}

export function writeAtomic(file, text) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const temp = `${file}.${process.pid}.${Date.now()}.${Math.random().toString(16).slice(2, 8)}.tmp`;
  fs.writeFileSync(temp, text, "utf8");
  fs.renameSync(temp, file);
}

/**
 * In-process + cross-process advisory file lock for non-engine writes
 * (e.g., preferences fallback, evidence upload staging).
 */
const inProcessLocks = new Map();

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function withFileLock(lockFile, fn, { timeoutMs = 15000, staleMs = 60000 } = {}) {
  fs.mkdirSync(path.dirname(lockFile), { recursive: true });
  const previous = inProcessLocks.get(lockFile) || Promise.resolve();
  let releaseInProcess;
  const current = new Promise((resolve) => {
    releaseInProcess = resolve;
  });
  inProcessLocks.set(lockFile, previous.then(() => current));

  await previous;
  let fd = null;
  const deadline = Date.now() + timeoutMs;
  try {
    while (true) {
      try {
        fd = fs.openSync(lockFile, "wx");
        fs.writeFileSync(fd, JSON.stringify({ pid: process.pid, at: new Date().toISOString() }), "utf8");
        break;
      } catch (error) {
        if (error && error.code === "EEXIST") {
          try {
            const stat = fs.statSync(lockFile);
            if (Date.now() - stat.mtimeMs > staleMs) {
              fs.unlinkSync(lockFile);
              continue;
            }
          } catch {
            continue;
          }
          if (Date.now() >= deadline) {
            const lockErr = new Error("Workspace is busy; retry in a moment.");
            lockErr.statusCode = 423;
            lockErr.code = "ELOCK";
            throw lockErr;
          }
          await sleep(40);
          continue;
        }
        throw error;
      }
    }
    return await fn();
  } finally {
    if (fd !== null) {
      try {
        fs.closeSync(fd);
      } catch {
        /* ignore */
      }
      try {
        fs.unlinkSync(lockFile);
      } catch {
        /* ignore */
      }
    }
    releaseInProcess();
    if (inProcessLocks.get(lockFile) === current) {
      inProcessLocks.delete(lockFile);
    }
  }
}

/**
 * Resolve the release folder and the data folder.
 * Unified precedence:
 *   EAF_DATA -> EAF_ROOT -> workspace.json -> <release>/data
 */
export function resolveWorkspace(releaseDir, env = process.env) {
  const candidates = [
    env.EAF_WORKSPACE,
    path.join(releaseDir, "workspace.json"),
    path.join(releaseDir, "data", "workspace.json"),
  ].filter(Boolean);
  let workspacePath = null;
  let workspace = null;
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      workspacePath = path.resolve(candidate);
      workspace = readJsonSafe(candidate, {}) || {};
      break;
    }
  }
  const baseDir = workspacePath ? path.dirname(workspacePath) : releaseDir;
  const rawRoot = env.EAF_DATA || env.EAF_ROOT || workspace?.dataRoot || path.join(releaseDir, "data");
  const dataRoot = path.isAbsolute(rawRoot) ? path.resolve(rawRoot) : path.resolve(baseDir, rawRoot);

  return {
    releaseDir,
    workspacePath,
    workspace: workspace || {},
    dataRoot,
    engineDir: path.resolve(env.EAF_ENGINE_DIR || workspace?.engineDir || path.join(releaseDir, "engine")),
    appDir: path.resolve(env.EAF_APP_DIR || path.join(dataRoot, "_app")),
    syncDir: path.resolve(env.EAF_SYNC_DIR || path.join(dataRoot, "_sync")),
    liveFile: path.resolve(env.EAF_LIVE_FILE || path.join(dataRoot, "_engine", "live.ndjson")),
    agentEventsFile: path.resolve(env.EAF_AGENT_EVENTS_FILE || path.join(dataRoot, "_engine", "agent-events.ndjson")),
    prefsFile: path.resolve(path.join(dataRoot, "_preferences", PREFS_FILENAME)),
    standardsDir: path.resolve(path.join(dataRoot, "_standards")),
    writeLockFile: path.resolve(path.join(dataRoot, "_engine", "node-write.lock")),
    auditLog: path.resolve(env.EAF_AUDIT_LOG || path.join(dataRoot, "audit.log")),
    port: Number(env.EAF_PORT || workspace?.port || DEFAULT_PORT),
    host: env.EAF_HOST || workspace?.host || "127.0.0.1",
    timezone: resolveTimezone(workspace?.timezone || "", env),
  };
}

/** Read the engine-published live model (atomic file, one JSON row per line). */
const liveReads = new Map();

/**
 * The published workspace. Reading it is quick to repeat: the file is replaced as a whole on every save, so
 * until then the last reading stands. What it returns is shared, so callers read it and never change it.
 */
export function readLive(file) {
  let info;
  try {
    info = fs.statSync(file, { bigint: true });
  } catch {
    return parseLive(file, new Map());
  }
  const stamp = `${info.ino}:${info.mtimeNs}:${info.size}`;
  const held = liveReads.get(file);
  if (held?.stamp === stamp) return held.model;
  const ledgers = new Map();
  const model = parseLive(file, ledgers, held?.ledgers);
  liveReads.set(file, { stamp, model, ledgers });
  return model;
}

const LEDGER_LINE = /^\{"kind": "ledger", "engagement_id": "([^"\\]+)", "ledgerKey": "([0-9a-f]{64})"/;

function parseLive(file, ledgers, heldLedgers) {
  const model = {
    preferences: {},
    engagements: new Map(),
    rows: new Map(),
    issues: [],
    groups: [],
    consolidations: new Map(),
    groupIssues: [],
    consolidationIssues: [],
    syncedAt: "",
    sourcePath: path.dirname(path.dirname(file)),
    present: false,
  };
  if (!fs.existsSync(file)) return model;
  model.present = true;
  model.syncedAt = formatStamp(fs.statSync(file).mtimeMs);
  for (const line of fs.readFileSync(file, "utf8").split(/\r?\n/)) {
    if (!line.trim()) continue;
    const ledger = LEDGER_LINE.exec(line.slice(0, 400));
    if (ledger && heldLedgers?.has(ledger[2])) {
      ledgers.set(ledger[2], heldLedgers.get(ledger[2]));
      const eng = model.engagements.get(ledger[1]);
      if (eng) eng.glLines = heldLedgers.get(ledger[2]);
      continue;
    }
    let record;
    try {
      record = JSON.parse(line);
    } catch {
      continue;
    }
    let payload;
    try {
      payload = JSON.parse(record.payload);
    } catch {
      continue;
    }
    if (record.kind === "preferences") model.preferences = payload;
    else if (record.kind === "engagement") model.engagements.set(record.engagement_id, payload);
    else if (record.kind === "ledger") {
      ledgers.set(record.ledgerKey, payload);
      const eng = model.engagements.get(record.engagement_id);
      if (eng) eng.glLines = payload;
    } else if (record.kind === "history" || record.kind === "tbRecons" || record.kind === "samples") {
      if (!model.rows.has(record.engagement_id)) {
        model.rows.set(record.engagement_id, { history: [], tbRecons: [], samples: [] });
      }
      model.rows.get(record.engagement_id)[record.kind].push(payload);
    } else if (record.kind === "sync_issue") model.issues.push(payload);
    else if (record.kind === "group") model.groups.push(payload);
    else if (record.kind === "group_issue") model.groupIssues.push({ id: record.engagement_id, ...payload });
    else if (record.kind === "consolidation") model.consolidations.set(record.engagement_id, payload);
    else if (record.kind === "consolidation_issue") model.consolidationIssues.push({ id: record.engagement_id, ...payload });
  }
  return model;
}

/** Cheap global revision for /api/revision and SSE updates. */
export function revisionOf(model) {
  const parts = [...model.engagements.values()]
    .map((eng) => `${eng.id}:${eng.revision || ""}:${eng.reviewEventId || ""}`)
    .sort();
  const groupParts = {
    groups: model.groups,
    consolidations: [...model.consolidations],
    groupIssues: model.groupIssues,
    consolidationIssues: model.consolidationIssues,
  };
  return createHash("sha256").update(parts.join("\n")).update(JSON.stringify(groupParts)).digest("hex").slice(0, 20);
}

export function findEngagement(model, idOrFolder) {
  if (model.engagements.has(idOrFolder)) return model.engagements.get(idOrFolder);
  const needle = String(idOrFolder || "").toLowerCase();
  for (const eng of model.engagements.values()) {
    if (String(eng.folderName || "").toLowerCase() === needle) return eng;
  }
  return null;
}

/** Full record: published metadata plus its append-only row sets. */
export function fullEngagement(model, idOrFolder) {
  const meta = findEngagement(model, idOrFolder);
  if (!meta) return null;
  const rows = model.rows.get(meta.id) || { history: [], tbRecons: [], samples: [] };
  return {
    ...meta,
    history: rows.history,
    tbRecons: rows.tbRecons,
    samples: rows.samples,
  };
}

export function summaries(model) {
  return [...model.engagements.values()];
}

/**
 * The same record without its ledger lines, which can be most of a large file. The key says which lines
 * they are, so a screen that already holds them doesn't have to read them again.
 */
export function withoutLedger(engagement, heldKey = null) {
  const lines = engagement?.glLines;
  if (!Array.isArray(lines) || !lines.length) return engagement;
  const ledgerKey = engagement.ledgerKey || createHash("sha256").update(JSON.stringify(lines)).digest("hex").slice(0, 24);
  if (heldKey !== null && heldKey !== ledgerKey) return { ...engagement, ledgerKey };
  const { glLines: _held, ...rest } = engagement;
  return { ...rest, ledgerKey, ledgerHeld: true };
}

/** Runs one thing after another, and passes over what nobody is waiting for any more when its turn comes. */
export function inTurn() {
  let last = Promise.resolve();
  return (work, gone = () => false) => {
    const turn = last.then(() => (gone() ? null : work()));
    last = turn.catch(() => {});
    return turn;
  };
}

/**
 * A paper is made of schedules worked out from the published file and of what the engine reads itself. A save in
 * between would mix two versions on one paper, so it is made again until both are of the same one.
 */
export async function sameVersion(read, build, tries = 4) {
  for (let attempt = 1; ; attempt += 1) {
    const engagement = read();
    const built = await build(engagement);
    if (!built.revision || built.revision === engagement.revision || attempt >= tries) return built;
  }
}

/** Shapes every read payload must carry. */
export function stamp(model) {
  return { rev: revisionOf(model), syncedAt: model.syncedAt, sourcePath: model.sourcePath };
}

function engineEnv(paths) {
  return {
    ...process.env,
    PYTHONDONTWRITEBYTECODE: "1",
    EAF_ROOT: paths.dataRoot,
    EAF_DATA: paths.dataRoot,
    EAF_APP_DIR: paths.appDir,
    EAF_SYNC_DIR: paths.syncDir,
    EAF_LIVE_FILE: paths.liveFile,
    PYTHONIOENCODING: "utf-8",
  };
}

/** Removes what an interrupted run left behind. No run lasts an hour. */
function clearOldInputs(engineFolder) {
  for (const name of fs.readdirSync(engineFolder)) {
    if (!/^input-[A-Za-z0-9]{6}$/.test(name)) continue;
    const left = path.join(engineFolder, name);
    try {
      if (Date.now() - fs.statSync(left).mtimeMs > 3_600_000) fs.rmSync(left, { recursive: true, force: true });
    } catch {
      /* another run is removing it */
    }
  }
}

/**
 * What the engine reads, as an open file. macOS can lose the signal that a pipe has room again, and a large save
 * through a pipe then waits until it times out. The file stays in the workspace, only this user can read it, and
 * close() removes it.
 */
export function engineInput(root, input) {
  const engineFolder = path.join(root, "_engine");
  let dir;
  try {
    if (!fs.existsSync(engineFolder)) throw new Error("not there yet");
    clearOldInputs(engineFolder);
    dir = fs.mkdtempSync(path.join(engineFolder, "input-"));
  } catch {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), "eaf-input-"));
  }
  const file = path.join(dir, "input.json");
  let fd;
  const close = () => {
    if (fd !== undefined) fs.closeSync(fd);
    fd = undefined;
    try {
      fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 20 });
    } catch {
      /* a virus scanner may still hold it: clearOldInputs removes it later */
    }
  };
  try {
    fs.writeFileSync(file, input, { encoding: "utf8", mode: 0o600 });
    fd = fs.openSync(file, "r");
  } catch (error) {
    close();
    throw error;
  }
  return { fd, close };
}

export function runEngine(paths, args, { input = null, timeoutMs = 120000 } = {}) {
  const script = path.join(paths.engineDir, "audit_engine.py");
  const pythonExe = resolvePython();
  return new Promise((resolve) => {
    let stdout = "";
    let stderr = "";
    let settled = false;
    let timer = null;
    let child;
    let source = null;
    const finish = (result) => {
      if (settled) return;
      settled = true;
      source?.close();
      if (timer) clearTimeout(timer);
      resolve(result);
    };
    try {
      if (input != null) source = engineInput(paths.dataRoot, input);
      child = spawn(pythonExe, ["-B", script, ...args], {
        stdio: [source ? source.fd : "ignore", "pipe", "pipe"],
        cwd: paths.engineDir,
        env: engineEnv(paths),
        windowsHide: true,
      });
    } catch (error) {
      finish({ code: -1, stdout: "", stderr: String(error && error.message), error });
      return;
    }
    timer = setTimeout(() => {
      try {
        child.kill();
      } catch {
        /* ignore */
      }
      finish({ code: -2, stdout, stderr: `The engine did not finish within ${Math.round(timeoutMs / 1000)}s.` });
    }, timeoutMs);
    // A letter such as é can arrive split over two chunks.
    child.stdout.setEncoding("utf8");
    child.stderr.setEncoding("utf8");
    child.stdout.on("data", (chunk) => {
      stdout += chunk;
    });
    child.stderr.on("data", (chunk) => {
      stderr += chunk;
    });
    child.on("error", (error) => finish({ code: -1, stdout, stderr: String(error && error.message), error }));
    child.on("close", (code) => finish({ code, stdout, stderr }));
  });
}

export async function syncAll(paths) {
  return runEngine(paths, ["sync-all", "--app-dir", paths.appDir, "--sync-dir", paths.syncDir], { timeoutMs: 180000 });
}

/** Run sync-all once if the live model has never been published. */
export async function ensureLive(paths) {
  if (fs.existsSync(paths.liveFile)) return { ran: false };
  const result = await syncAll(paths);
  return { ran: true, result };
}

/** Owner/lock files (~$...) inside the folder areas that hold workbooks. */
export function excelLocks(paths, folderName, maxDepth = 4) {
  const root = path.join(paths.dataRoot, folderName);
  const areas = ["01_Source_Data", "02_Reconciliations", "03_Sampling", "04_Working_Papers", "06_Journals_Exceptions"];
  const found = [];
  const walk = (dir, depth) => {
    if (depth > maxDepth || !fs.existsSync(dir)) return;
    let entries;
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      const full = path.join(dir, entry.name);
      if (entry.name.startsWith("~$")) {
        found.push(path.relative(root, full).split(path.sep).join("/"));
      } else if (entry.isDirectory() && !entry.name.startsWith("_")) {
        walk(full, depth + 1);
      }
    }
  };
  for (const area of areas) walk(path.join(root, area), 0);
  return found;
}

/**
 * Unified audit.log entry schema across HTTP, CLI, and MCP:
 *   at, actor, role, source, agentRunId, approvalSource, engagementId,
 *   commandId, action, fields, revBefore, revAfter, outcome
 */
export function appendAudit(paths, record = {}) {
  const entry = {
    at: new Date().toISOString(),
    actor: String(record.actor || record.by || record.role || "unknown"),
    role: String(record.role || "preparer"),
    source: String(record.source || "http"),
    agentRunId: record.agentRunId ?? null,
    approvalSource: record.approvalSource ?? null,
    engagementId: record.engagementId ?? null,
    commandId: record.commandId ?? null,
    action: String(record.action || ""),
    fields: Array.isArray(record.fields) ? record.fields : [],
    revBefore: record.revBefore ?? null,
    revAfter: record.revAfter ?? null,
    outcome: String(record.outcome || "applied"),
    ...(record.folder ? { folder: String(record.folder) } : {}),
    ...(record.message ? { message: String(record.message) } : {}),
    ...(record.sha256 ? { sha256: String(record.sha256) } : {}),
    ...(record.historyRows !== undefined ? { historyRows: Number(record.historyRows) } : {}),
  };
  try {
    fs.mkdirSync(path.dirname(paths.auditLog), { recursive: true });
    fs.appendFileSync(paths.auditLog, `${JSON.stringify(entry)}\n`, "utf8");
  } catch (error) {
    console.error("audit.log append failed:", error && error.message);
  }
  return entry;
}

export function parseEngineJson(stdout) {
  const text = String(stdout || "").trim();
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    /* fall through */
  }
  const start = text.lastIndexOf("\n{");
  if (start >= 0) {
    try {
      return JSON.parse(text.slice(start + 1));
    } catch {
      /* ignore */
    }
  }
  return null;
}

function cleanMessage(text) {
  return String(text || "").trim().split(/\r?\n/)[0].slice(0, 500);
}

/**
 * Apply one command for one engagement.
 *
 * Server mode allows "preparer", "reviewer", and "partner" when explicitly
 * submitted with actor + approvalSource (+ confirmation flag/header for
 * reviewer/partner sign-off actions).
 *
 * MCP mode passes `{ source: "mcp", enforcePreparerOnly: true }`, which
 * strictly refuses reviewer/partner roles and privileged sign-off actions.
 */
export async function handleCommand(paths, engagementId, payload = {}, options = {}) {
  const model = readLive(paths.liveFile);
  const meta = findEngagement(model, engagementId);
  if (!meta) {
    return { status: 404, error: { code: "ENOTFOUND", message: "Engagement not found in the workspace." } };
  }

  const source = String(options.source || payload.source || "http");
  const agentRunId = payload.agentRunId || options.agentRunId || null;
  const role = String(payload.role || "").trim().toLowerCase();
  const command = payload.command && typeof payload.command === "object" ? payload.command : {};
  const action = String(command.action || "sync");
  const actor = String(payload.actor || payload.by || command.actor || "").trim();
  const approvalSource = String(payload.approvalSource || "").trim();
  const confirmed = Boolean(options.confirmed || payload.confirmed === true || payload.confirmRole === true);

  if (options.enforcePreparerOnly) {
    if (role && role !== "preparer") {
      return {
        status: 403,
        error: {
          code: "EAGENTROLE",
          message: "MCP agents are restricted to the preparer role. Reviewer and partner sign-off must be performed by a human.",
        },
      };
    }
    if (PRIVILEGED_ACTIONS.has(action)) {
      return {
        status: 403,
        error: {
          code: "EAGENTROLE",
          message: `Action "${action}" requires human reviewer or partner approval and cannot be executed via MCP.`,
        },
      };
    }
  }

  if (!ALL_ROLES.includes(role)) {
    return { status: 403, error: { code: "EROLE", message: "Role must be preparer, reviewer, or partner." } };
  }

  const isPrivileged = role === "partner" || PRIVILEGED_ACTIONS.has(action);
  if (isPrivileged && !options.enforcePreparerOnly) {
    if (!actor) {
      return {
        status: 403,
        error: { code: "EACTOR", message: `An explicit actor name is required for role "${role}" / action "${action}".` },
      };
    }
    if (!approvalSource) {
      return {
        status: 403,
        error: {
          code: "EAPPROVAL",
          message: `An approvalSource reference is required for role "${role}" / action "${action}".`,
        },
      };
    }
    if (!confirmed) {
      return {
        status: 403,
        error: {
          code: "ECONFIRM",
          message: `Explicit confirmation (confirmed: true or X-EAF-Confirm-Role header) is required for role "${role}" / action "${action}".`,
        },
      };
    }
  }

  const expectedRev = String(payload.expectedRev || "");
  if (!expectedRev) {
    return { status: 422, error: { code: "EREVREQUIRED", message: "expectedRev is required on every write." } };
  }
  if (expectedRev !== meta.revision) {
    return {
      status: 409,
      error: {
        code: "EREV",
        message: "This engagement changed since you loaded it. Reload before saving.",
        rev: meta.revision,
        syncedAt: model.syncedAt,
        sourcePath: model.sourcePath,
      },
    };
  }
  if (!/^CMD-[A-Za-z0-9-]{8,80}$/.test(String(command.id || ""))) {
    return { status: 422, error: { code: "ECOMMAND", message: "A valid command id (CMD-...) is required." } };
  }
  const changes = command.changes === undefined ? {} : command.changes;
  if (changes === null || typeof changes !== "object" || Array.isArray(changes)) {
    return { status: 422, error: { code: "ECHANGES", message: "changes must be an object of engagement fields." } };
  }
  const history = command.history === undefined ? [] : command.history;
  if (!Array.isArray(history) || history.length > 100) {
    return { status: 422, error: { code: "EHISTORY", message: "Send at most 100 pending history entries." } };
  }
  if (!/^[a-z][a-z-]{1,30}$/.test(action)) {
    return { status: 422, error: { code: "EACTION", message: "Unknown app action." } };
  }

  const locks = excelLocks(paths, meta.folderName);
  if (locks.length) {
    return {
      status: 423,
      error: {
        code: "ELOCK",
        message: `Close the open workbook and retry. Locked: ${locks.join(", ")}`,
        locks,
      },
    };
  }

  const effectiveActor = actor || role;
  const engineCommand = {
    id: command.id,
    engagementId: meta.id,
    folder: meta.folderName,
    revision: meta.revision,
    action,
    changes,
    history,
    actor: effectiveActor,
  };
  if (meta.reviewEventId !== undefined) engineCommand.reviewEventId = meta.reviewEventId;
  for (const key of COMMAND_PASSTHROUGH) {
    if (command[key] !== undefined) engineCommand[key] = command[key];
  }

  const args = ["apply-app-command", "--approved-role", role];
  if (approvalSource) args.push("--approval-source", approvalSource.slice(0, 400));

  const result = await runEngine(paths, args, { input: JSON.stringify(engineCommand) });
  const after = readLive(paths.liveFile);
  const next = after.engagements.get(meta.id) || meta;

  if (result.code === 0) {
    const record = parseEngineJson(result.stdout) || {};
    appendAudit(paths, {
      actor: effectiveActor,
      role,
      source,
      agentRunId,
      approvalSource: approvalSource || null,
      engagementId: meta.id,
      folder: meta.folderName,
      commandId: record.id || command.id,
      action,
      fields: Object.keys(changes),
      historyRows: history.length,
      revBefore: meta.revision,
      revAfter: next.revision,
      outcome: "applied",
    });
    return {
      status: 200,
      body: {
        rev: next.revision || meta.revision,
        commandId: record.id || command.id,
        changed: Object.keys(changes),
        historyRows: history.length,
        syncedAt: after.syncedAt,
        sourcePath: after.sourcePath,
        globalRev: revisionOf(after),
        status: next.status || meta.status,
      },
    };
  }

  const message = cleanMessage(result.stderr || result.stdout) || "The engine refused the change.";
  appendAudit(paths, {
    actor: effectiveActor,
    role,
    source,
    agentRunId,
    approvalSource: approvalSource || null,
    engagementId: meta.id,
    folder: meta.folderName,
    commandId: command.id,
    action,
    fields: Object.keys(changes),
    historyRows: history.length,
    revBefore: meta.revision,
    revAfter: null,
    outcome: "refused",
    message,
  });

  if (ROLE_REFUSAL.test(message)) {
    return { status: 403, error: { code: "EAPPROVAL", message } };
  }
  if (STALE_REVISION.test(message)) {
    return { status: 409, error: { code: "EREV", message, rev: next.revision, syncedAt: after.syncedAt, sourcePath: after.sourcePath } };
  }
  if (LOCKED.test(message) && /sealed|Excel|lock/i.test(message)) {
    return { status: 423, error: { code: "ELOCK", message } };
  }
  if (result.code === -2) {
    return { status: 503, error: { code: "ETIMEOUT", message } };
  }
  return { status: 422, error: { code: "EVALIDATION", message } };
}
