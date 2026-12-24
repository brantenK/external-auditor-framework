/**
 * cli-workspace.mjs - where the External Auditor Framework CLI reads and writes.
 *
 * Resolution precedence (unified across CLI, Server, Doctor, Backup, Startup):
 *   1. --data / --root flag
 *   2. EAF_DATA
 *   3. EAF_ROOT
 *   4. workspace.json -> .dataRoot (relative paths resolve from installDir)
 *   5. <installDir>/data
 *
 * Node 22, zero npm dependencies.
 */

import { createHash } from "node:crypto";
import {
  appendFileSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  renameSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { dirname, isAbsolute, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
/** The install (release) folder that holds index.html and server.mjs. */
export const INSTALL_DIR = resolve(HERE, "..");
export const CLI_ENTRY = join(HERE, "eaf-cli.mjs");
export const ENGINE_ENTRY = join(INSTALL_DIR, "engine", "audit_engine.py");
export const DEFAULT_PORT = 4175;
export const PREFS_FILENAME = "firm-preferences.json";

export function readJson(file, fallback = null) {
  try {
    return JSON.parse(readFileSync(file, "utf8").replace(/^\uFEFF/, ""));
  } catch {
    return fallback;
  }
}

export function writeJson(file, value) {
  mkdirSync(dirname(file), { recursive: true });
  const temporary = `${file}.${process.pid}.${Date.now()}.tmp`;
  writeFileSync(temporary, `${JSON.stringify(value, null, 2)}\n`, "utf8");
  renameSync(temporary, file);
  return file;
}

export function sha256File(file) {
  return createHash("sha256").update(readFileSync(file)).digest("hex");
}

export function isDirectory(target) {
  try {
    return statSync(target).isDirectory();
  } catch {
    return false;
  }
}

export function isFile(target) {
  try {
    return statSync(target).isFile();
  } catch {
    return false;
  }
}

/** Resolve timezone from explicit value, env, prefs, or system local. */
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

/** Configurable local/configured timestamp string (no hardcoded timezone). */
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

/** Data root, port and config provenance for this invocation. */
export function resolveWorkspace({ root, data, installDir = INSTALL_DIR, env = process.env } = {}) {
  const workspaceCandidates = [
    env.EAF_WORKSPACE,
    join(installDir, "workspace.json"),
    join(installDir, "data", "workspace.json"),
  ].filter(Boolean);

  let configPath = join(installDir, "workspace.json");
  let config = {};
  for (const candidate of workspaceCandidates) {
    if (isFile(candidate)) {
      configPath = resolve(candidate);
      config = readJson(candidate, {}) || {};
      break;
    }
  }

  let dataRoot = "";
  let source = "";
  const explicit = root || data;

  if (explicit && String(explicit).trim()) {
    dataRoot = resolve(String(explicit).trim());
    source = root ? "--root" : "--data";
  } else if (env.EAF_DATA && env.EAF_DATA.trim()) {
    dataRoot = resolve(env.EAF_DATA.trim());
    source = "EAF_DATA";
  } else if (env.EAF_ROOT && env.EAF_ROOT.trim()) {
    dataRoot = resolve(env.EAF_ROOT.trim());
    source = "EAF_ROOT";
  } else if (typeof config.dataRoot === "string" && config.dataRoot.trim()) {
    const baseDir = dirname(configPath);
    dataRoot = isAbsolute(config.dataRoot) ? resolve(config.dataRoot) : resolve(baseDir, config.dataRoot.trim());
    source = "workspace.json";
  } else {
    dataRoot = join(installDir, "data");
    source = "default";
  }

  const port = Number(env.EAF_PORT)
    || (Number.isInteger(config.port) && config.port > 0 ? config.port : DEFAULT_PORT);

  return {
    installDir,
    dataRoot,
    source,
    configPath,
    config,
    port,
    host: env.EAF_HOST || config.host || "127.0.0.1",
    liveFile: resolve(env.EAF_LIVE_FILE || join(dataRoot, "_engine", "live.ndjson")),
    agentEventsFile: resolve(env.EAF_AGENT_EVENTS_FILE || join(dataRoot, "_engine", "agent-events.ndjson")),
    prefsFile: join(dataRoot, "_preferences", PREFS_FILENAME),
    auditLog: resolve(env.EAF_AUDIT_LOG || join(dataRoot, "audit.log")),
    runtimeFile: join(dataRoot, "runtime.json"),
    exists: isDirectory(dataRoot),
  };
}

/** Every engagement folder under the root, with its profile presence. */
export function scanEngagements(root) {
  if (!isDirectory(root)) return [];
  const out = [];
  for (const name of readdirSync(root)) {
    if (name.startsWith("_") || name.startsWith(".")) continue;
    const folder = join(root, name);
    if (!isDirectory(folder)) continue;
    const profile = join(folder, "engagement.json");
    const record = isFile(profile) ? readJson(profile, null) : null;
    out.push({
      folder: name,
      path: folder,
      hasProfile: Boolean(record),
      record,
    });
  }
  return out.sort((a, b) => a.folder.localeCompare(b.folder));
}

export function engagementIndex(root) {
  const index = readJson(join(root, "engagements-index.json"), {});
  const rows = Array.isArray(index?.engagements) ? index.engagements : [];
  return { activeEngagementId: index?.activeEngagementId || "", rows };
}

/** Resolve "--engagement", an id, a folder name, or the only engagement. */
export function resolveFolder(root, value) {
  const entries = scanEngagements(root);
  const named = String(value || "").trim();
  if (named) {
    const direct = entries.find((entry) => entry.folder.toLowerCase() === named.toLowerCase());
    if (direct) return direct;
    const byId = entries.find((entry) => String(entry.record?.id || "") === named);
    if (byId) return byId;
    const index = engagementIndex(root);
    const row = index.rows.find((item) => String(item.id || "") === named);
    if (row?.folderName) {
      const found = entries.find((entry) => entry.folder === row.folderName);
      if (found) return found;
    }
    return null;
  }
  const active = engagementIndex(root).activeEngagementId;
  if (active) {
    const match = entries.find((entry) => entry.record?.id === active);
    if (match) return match;
  }
  if (entries.length === 1) return entries[0];
  return null;
}

/** Office owner files (~$foo.xlsx) anywhere under the root. */
export function findOfficeLocks(root) {
  const locks = [];
  const walk = (current, depth) => {
    if (depth > 6 || !isDirectory(current)) return;
    for (const name of readdirSync(current)) {
      if (locks.length >= 50) return;
      const full = join(current, name);
      if (isDirectory(full)) {
        if (name.startsWith(".")) continue;
        walk(full, depth + 1);
      } else if (name.startsWith("~$")) {
        locks.push(full.slice(root.length + 1).replace(/\\/g, "/"));
      }
    }
  };
  walk(root, 0);
  return locks.sort();
}

/**
 * Append one JSON line to the data root's audit log using the unified schema
 * shared by HTTP, CLI, and MCP.
 */
export function appendAudit(root, row = {}) {
  const entry = {
    at: new Date().toISOString(),
    actor: String(row.actor || "External Auditor Framework CLI"),
    role: String(row.role || "preparer"),
    source: String(row.source || "cli"),
    agentRunId: row.agentRunId ?? null,
    approvalSource: row.approvalSource ?? null,
    engagementId: row.engagementId ?? row.engagement ?? null,
    commandId: row.commandId ?? null,
    action: String(row.action || ""),
    fields: Array.isArray(row.fields) ? row.fields : [],
    revBefore: row.revBefore ?? null,
    revAfter: row.revAfter ?? row.revision ?? null,
    outcome: String(row.outcome || "applied"),
    ...(row.folder ? { folder: String(row.folder) } : {}),
    ...(row.message ? { message: String(row.message) } : {}),
  };
  try {
    mkdirSync(root, { recursive: true });
    appendFileSync(join(root, "audit.log"), `${JSON.stringify(entry)}\n`, "utf8");
  } catch {
    // An unwritable audit log must not lose the committed write; the engine has
    // already recorded the change in the engagement history.
  }
  return entry;
}

export function readAudit(root, { since, actor, limit = 200 } = {}) {
  const file = join(root, "audit.log");
  if (!isFile(file)) return [];
  const sinceTime = since ? Date.parse(String(since)) : NaN;
  const rows = [];
  for (const line of readFileSync(file, "utf8").split(/\r?\n/)) {
    if (!line.trim()) continue;
    let row = null;
    try {
      row = JSON.parse(line);
    } catch {
      continue;
    }
    if (Number.isFinite(sinceTime) && Date.parse(row.at) < sinceTime) continue;
    if (actor && String(row.actor).toLowerCase() !== String(actor).toLowerCase()) continue;
    rows.push(row);
  }
  return rows.slice(-limit);
}

export function newestSnapshot(root) {
  const candidates = [
    join(root, "_app", "disk-snapshot.js"),
    join(root, "_sync", "audit_engagements.json"),
  ];
  let best = null;
  for (const file of candidates) {
    if (!isFile(file)) continue;
    const at = statSync(file).mtimeMs;
    if (!best || at > best.at) best = { file, at, ageMinutes: Math.round((Date.now() - at) / 60000) };
  }
  return best;
}
