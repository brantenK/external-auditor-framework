#!/usr/bin/env node
/**
 * eaf-cli.mjs - headless CLI front door for External Auditor Framework.
 *
 *   eaf [global flags] <verb> [subverb] [args]
 *
 * The CLI transports requests to engine/audit_engine.py, tools/agent-hub.mjs,
 * tools/area-bridge.mjs, and tools/mcp-server.mjs. It holds no audit rules of
 * its own and uses no module-global output buffers so concurrent/in-process
 * calls are safe.
 *
 * Exit codes: 0 ok, 1 usage, 2 validation, 3 revision conflict, 4 locked,
 * 5 not found, 6 refused by role, 7 engine failure.
 *
 * Node 22, zero npm dependencies.
 */

import { randomUUID } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync } from "node:fs";
import { basename, extname, join, relative, resolve } from "node:path";
import { isInvokedDirectly } from "./entrypoint.mjs";

import {
  ENGINE_ENTRY,
  INSTALL_DIR,
  PREFS_FILENAME,
  appendAudit,
  engagementIndex,
  findOfficeLocks,
  formatStamp,
  isDirectory,
  isFile,
  newestSnapshot,
  readAudit,
  readJson,
  resolveFolder,
  resolveWorkspace,
  scanEngagements,
  sha256File,
} from "./cli-workspace.mjs";
import { CliError, EXIT, probePython, runEngine } from "./cli-engine.mjs";
import {
  decideCheckpoint,
  getAgentRun,
  listAgentRuns,
  listCheckpoints,
  logAgentEvent,
  pauseAgentRun,
  requestCheckpoint,
  resumeAgentRun,
  startAgentRun,
} from "./agent-hub.mjs";
import { startStdioMcpServer } from "./mcp-server.mjs";

const VERSION = "2.0.0";

const BOOLEAN_FLAGS = new Set([
  "json", "dry-run", "help", "quiet", "scan", "save", "apply", "launch", "strict",
  "fast", "preview", "all", "revs", "replace-all", "reverse", "acknowledge-divergence",
  "commit", "final", "template", "use-pm-threshold", "separate-credits", "include-credits",
  "escalated", "include-dormant", "include-events",
]);

const GLOBAL_FLAGS = [
  "root", "data", "json", "dry-run", "by", "role", "rev", "approval-source", "engagement",
  "help", "quiet", "command-id",
];

const ROLE_VALUES = new Set(["preparer", "reviewer", "partner"]);
const SETTABLE_FIELDS = [
  "clientName", "yearEnd", "framework", "reviewer", "caseWarePath", "pyNotes",
  "referenceScheme", "jurisdictionProfile",
];
const SETTABLE_FIELD_LABEL = SETTABLE_FIELDS.join(", ");

/* ------------------------------------------------------------------ helpers */

async function loadAreaBridge() {
  try {
    return await import("./area-bridge.mjs");
  } catch (err) {
    throw new CliError(
      EXIT.engine,
      `area-bridge.mjs is unavailable: ${err && err.message ? err.message : String(err)}`,
    );
  }
}

function isPlainObject(value) {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function text(value) {
  return String(value ?? "").trim();
}

function list(value) {
  if (Array.isArray(value)) return value.map((item) => text(item)).filter(Boolean);
  return text(value).split(",").map((item) => item.trim()).filter(Boolean);
}

function money(value, currency = "") {
  const number = Number(value);
  if (!Number.isFinite(number)) return text(value);
  const formatted = number.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return currency ? `${currency} ${formatted}` : formatted;
}

/** Minimal RFC-4180 CSV reader: quotes, embedded commas and CRLF. */
function parseCsv(source) {
  const rows = [];
  let row = [];
  let field = "";
  let quoted = false;
  for (let index = 0; index < source.length; index += 1) {
    const char = source[index];
    if (quoted) {
      if (char === '"' && source[index + 1] === '"') {
        field += '"';
        index += 1;
      } else if (char === '"') {
        quoted = false;
      } else {
        field += char;
      }
      continue;
    }
    if (char === '"') quoted = true;
    else if (char === ",") {
      row.push(field);
      field = "";
    } else if (char === "\n") {
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else if (char !== "\r") field += char;
  }
  if (field.length || row.length) {
    row.push(field);
    rows.push(row);
  }
  return rows.filter((cells) => cells.some((cell) => String(cell).trim() !== ""));
}

function readRowsFile(file) {
  const full = resolve(file);
  if (!isFile(full)) throw new CliError(EXIT.validation, `File not found: ${full}`);
  const raw = readFileSync(full, "utf8").replace(/^\uFEFF/, "");
  if (extname(full).toLowerCase() === ".json") {
    const parsed = JSON.parse(raw);
    const rows = Array.isArray(parsed) ? parsed : parsed.rows;
    if (!Array.isArray(rows)) throw new CliError(EXIT.validation, "The JSON file needs an array of rows.");
    return rows;
  }
  const table = parseCsv(raw);
  if (!table.length) throw new CliError(EXIT.validation, "The file is empty.");
  const header = table[0].map((cell) => text(cell));
  return table.slice(1).map((cells) => {
    const row = {};
    header.forEach((key, index) => {
      row[key] = cells[index] === undefined ? "" : cells[index];
    });
    return row;
  });
}

function readJsonInput(raw, label = "JSON") {
  if (!raw) throw new CliError(EXIT.usage, `${label} value is required.`);
  if (isFile(resolve(raw))) {
    return JSON.parse(readFileSync(resolve(raw), "utf8").replace(/^\uFEFF/, ""));
  }
  try {
    return JSON.parse(raw);
  } catch (err) {
    throw new CliError(EXIT.validation, `Invalid ${label}: ${err.message}`);
  }
}

/* -------------------------------------------------------------- arg parsing */

export function parseArgs(argv) {
  const positional = [];
  const flags = Object.create(null);
  for (let index = 0; index < argv.length; index += 1) {
    const arg = argv[index];
    if (arg === "--") {
      positional.push(...argv.slice(index + 1));
      break;
    }
    if (arg.startsWith("--") && arg.length > 2) {
      const equals = arg.indexOf("=");
      if (equals !== -1) {
        flags[arg.slice(2, equals)] = arg.slice(equals + 1);
        continue;
      }
      const name = arg.slice(2);
      if (BOOLEAN_FLAGS.has(name)) {
        flags[name] = true;
        continue;
      }
      const next = argv[index + 1];
      if (next !== undefined && !next.startsWith("--")) {
        flags[name] = next;
        index += 1;
      } else {
        flags[name] = true;
      }
    } else {
      positional.push(arg);
    }
  }
  return { positional, flags };
}

function stringFlag(flags, name) {
  const value = flags[name];
  if (value === undefined) return null;
  if (value === true) throw new CliError(EXIT.usage, `--${name} needs a value`);
  return String(value);
}

function requiredFlag(flags, name) {
  const value = stringFlag(flags, name);
  if (value === null || !value.trim()) throw new CliError(EXIT.usage, `--${name} is required`);
  return value.trim();
}

function boolFlag(flags, name) {
  const value = flags[name];
  if (value === undefined) return false;
  if (value === true) return true;
  const lowered = String(value).toLowerCase();
  if (["true", "yes", "1"].includes(lowered)) return true;
  if (["false", "no", "0"].includes(lowered)) return false;
  throw new CliError(EXIT.usage, `--${name} takes no value`);
}

function assertKnownFlags(flags, allowed, where) {
  const known = new Set([...GLOBAL_FLAGS, ...allowed]);
  const unknown = Object.keys(flags).find((name) => !known.has(name));
  if (unknown) {
    throw new CliError(EXIT.usage, `Unknown option --${unknown} for ${where}. Run eaf --help.`);
  }
}

/* ----------------------------------------------------------------- context */

function makeContext(positional, flags) {
  const rootOverride = stringFlag(flags, "root") || stringFlag(flags, "data") || undefined;
  const workspace = resolveWorkspace({ root: rootOverride });
  const roleFlag = stringFlag(flags, "role");
  if (roleFlag && !ROLE_VALUES.has(roleFlag.toLowerCase())) {
    throw new CliError(EXIT.usage, "--role must be preparer, reviewer, or partner");
  }
  const by = text(stringFlag(flags, "by") || process.env.EAF_ACTOR || "External Auditor Framework CLI");
  let role = roleFlag ? roleFlag.toLowerCase() : "";
  if (!role) {
    const lowered = by.toLowerCase();
    if (lowered.includes("partner")) role = "partner";
    else if (lowered.includes("reviewer")) role = "reviewer";
    else role = "preparer";
  }
  const revFlag = stringFlag(flags, "rev");
  return {
    positional,
    flags,
    workspace,
    root: workspace.dataRoot,
    json: boolFlag(flags, "json"),
    dryRun: boolFlag(flags, "dry-run"),
    quiet: boolFlag(flags, "quiet"),
    by,
    role,
    rev: revFlag === null ? null : String(revFlag),
    approvalSource: text(stringFlag(flags, "approval-source")),
    commandId: text(stringFlag(flags, "command-id")),
    folderFlag: text(stringFlag(flags, "engagement")),
  };
}

function requireRoot(ctx) {
  if (!isDirectory(ctx.root)) {
    throw new CliError(
      EXIT.notfound,
      `The data root does not exist: ${ctx.root}. Create it, run eaf demo init, or pass --root.`,
    );
  }
}

function target(ctx, value) {
  requireRoot(ctx);
  const named = text(value) || ctx.folderFlag;
  const entry = resolveFolder(ctx.root, named);
  if (!entry) {
    const entries = scanEngagements(ctx.root);
    const known = entries.map((item) => `${item.folder} (${item.record?.id || "no id"})`).join(", ");
    throw new CliError(
      EXIT.notfound,
      named ? `No engagement matches ${named}. Known: ${known || "none"}`
        : `Name an engagement: --engagement, or one of ${known || "none"}`,
    );
  }
  return entry;
}

function readEngagement(ctx, entry) {
  const result = runEngine(ctx.root, ["read-engagement", "--folder", entry.folder]);
  if (!result.ok) throw engineFailure(result);
  return result.data;
}

function engineFailure(result) {
  if (result.missing) {
    return new CliError(EXIT.engine, `Python could not be started (${result.message}). Install Python 3.11+ with openpyxl.`);
  }
  return new CliError(result.exit, result.message || "The engine refused the request.", result.code);
}

function expectedRevision(ctx, engagement) {
  if (ctx.rev === null) return engagement.revision;
  if (ctx.rev !== engagement.revision) {
    throw new CliError(
      EXIT.revision,
      `The engagement changed: expected revision ${ctx.rev} but the file is at ${engagement.revision}. Refresh and review the latest version.`,
      "revision",
    );
  }
  return engagement.revision;
}

/**
 * Send one command through the engine.
 * Fixed: reads opts._engagement instead of ctx._engagement.
 */
function mutate(ctx, entry, opts = {}) {
  const { action = "sync", changes = null, extra = {}, summary = "", _engagement = null } = opts;
  requireRoot(ctx);
  const engagement = _engagement || readEngagement(ctx, entry);
  const revision = expectedRevision(ctx, engagement);
  const command = {
    folder: entry.folder,
    engagementId: engagement.id,
    id: ctx.commandId || `CMD-${randomUUID()}`,
    action,
    revision,
    ...extra,
  };
  if (changes !== null) command.changes = changes;
  if (action === "sync") command.history = [];

  if (ctx.dryRun) {
    return {
      ok: true,
      dryRun: true,
      engagement: { id: engagement.id, folder: entry.folder },
      action,
      command,
      note: "Dry run: nothing was written.",
    };
  }

  const argv = ["apply-app-command"];
  if (ROLE_VALUES.has(ctx.role) && action !== "sync") {
    argv.push("--approved-role", ctx.role);
  } else if (ctx.approvalSource && ROLE_VALUES.has(ctx.role)) {
    argv.push("--approved-role", ctx.role);
  }
  if (ctx.approvalSource) argv.push("--approval-source", ctx.approvalSource);

  const result = runEngine(ctx.root, argv, { input: command });
  if (!result.ok) throw engineFailure(result);

  appendAudit(ctx.root, {
    actor: ctx.by,
    role: ctx.role,
    source: "cli",
    approvalSource: ctx.approvalSource || null,
    engagementId: engagement.id,
    folder: entry.folder,
    commandId: command.id,
    action: summary || `applied ${action}`,
    fields: changes ? Object.keys(changes) : [],
    revBefore: revision,
    revAfter: result.data?.revision || "",
    outcome: "applied",
  });

  return {
    ok: true,
    engagement: { id: engagement.id, folder: entry.folder },
    commandId: command.id,
    action,
    rev: result.data?.revision || null,
    status: result.data?.status || null,
  };
}

function formatResult(ctx, result) {
  if (ctx.json) return `${JSON.stringify(result, null, 2)}\n`;
  if (Array.isArray(result.lines) && result.lines.length) return `${result.lines.join("\n")}\n`;
  const skip = new Set(["ok", "lines", "data"]);
  const rows = Object.entries(result)
    .filter(([key]) => !skip.has(key))
    .map(([key, value]) => `  ${key.padEnd(16)} ${isPlainObject(value) || Array.isArray(value) ? JSON.stringify(value) : value}`);
  return rows.length ? `${rows.join("\n")}\n` : "";
}

function nextId(prefix, rows, field = "id") {
  const highest = (Array.isArray(rows) ? rows : []).reduce((max, row) => {
    const match = new RegExp(`^${prefix}-(\\d+)$`).exec(text(row[field]));
    return match ? Math.max(max, Number(match[1])) : max;
  }, 0);
  return `${prefix}-${String(highest + 1).padStart(4, "0")}`;
}

function pathsForHub(ctx) {
  return {
    dataRoot: ctx.root,
    engineDir: join(INSTALL_DIR, "engine"),
    appDir: join(ctx.root, "_app"),
    syncDir: join(ctx.root, "_sync"),
    liveFile: ctx.workspace.liveFile,
    agentEventsFile: ctx.workspace.agentEventsFile,
    prefsFile: ctx.workspace.prefsFile,
    writeLockFile: join(ctx.root, "_engine", "node-write.lock"),
    auditLog: ctx.workspace.auditLog,
  };
}

/* ------------------------------------------------------------------- verbs */

function verbDoctor(ctx) {
  assertKnownFlags(ctx.flags, ["strict"], "doctor");
  requireRoot(ctx);
  const issues = [];
  const nodeMajor = Number(process.versions.node.split(".")[0]);
  if (nodeMajor < 22) issues.push(`Node ${process.versions.node} is below 22.`);
  const python = probePython();
  if (!python.ok) issues.push(`Python/openpyxl unavailable: ${python.message}`);

  const entries = scanEngagements(ctx.root);
  const orphans = entries.filter((entry) => !entry.hasProfile).map((entry) => entry.folder);
  if (orphans.length) issues.push(`Folder without engagement.json: ${orphans.join(", ")}`);

  const index = engagementIndex(ctx.root);
  const knownFolders = new Set(entries.map((entry) => entry.folder));
  const indexed = new Set(index.rows.map((row) => row.folderName));
  const driftIndex = index.rows.filter((row) => !knownFolders.has(row.folderName)).map((row) => row.folderName);
  const driftDisk = entries.filter((entry) => entry.hasProfile && !indexed.has(entry.folder)).map((entry) => entry.folder);
  if (driftIndex.length) issues.push(`Index names a missing folder: ${driftIndex.join(", ")}`);
  if (driftDisk.length) issues.push(`Folder missing from the index: ${driftDisk.join(", ")}`);

  const locks = findOfficeLocks(ctx.root);
  if (locks.length) issues.push(`Office lock file present (close Excel before exporting): ${locks.slice(0, 3).join(", ")}`);

  const snapshot = newestSnapshot(ctx.root);
  if (!snapshot) issues.push("No read-model snapshot yet; run eaf sync to generate one.");

  const engagementRows = entries.filter((entry) => entry.hasProfile).map((entry) => {
    const record = entry.record || {};
    return {
      folder: entry.folder,
      id: record.id || "",
      client: record.clientName || "",
      fy: record.fy || "",
      status: record.status || "",
      sections: Array.isArray(record.sections) ? record.sections.length : 0,
    };
  });

  return {
    ok: issues.length === 0,
    cli: VERSION,
    node: process.versions.node,
    python: python.version,
    openpyxl: python.openpyxl,
    dataRoot: ctx.root,
    dataRootSource: ctx.workspace.source,
    workspaceFile: ctx.workspace.configPath,
    workspacePresent: isFile(ctx.workspace.configPath),
    engine: isFile(ENGINE_ENTRY) ? "present" : "missing",
    auditLog: isFile(ctx.workspace.auditLog) ? "present" : "not yet created",
    snapshot: snapshot ? { file: relative(ctx.root, snapshot.file), ageMinutes: snapshot.ageMinutes } : null,
    locks,
    issues,
    engagements: engagementRows,
    lines: [
      `External Auditor Framework CLI ${VERSION} · Node ${process.versions.node} · Python ${python.version || "?"} · openpyxl ${python.openpyxl || "?"}`,
      `Data root: ${ctx.root} (${ctx.workspace.source})`,
      `Engagements: ${engagementRows.length} · locks: ${locks.length} · issues: ${issues.length}`,
      ...issues.map((issue) => `  ! ${issue}`),
    ],
  };
}

function verbSync(ctx) {
  assertKnownFlags(ctx.flags, [], "sync");
  requireRoot(ctx);
  if (ctx.dryRun) {
    return { ok: true, dryRun: true, note: "Dry run: sync-all was not executed." };
  }
  const result = runEngine(ctx.root, [
    "sync-all",
    "--app-dir", join(ctx.root, "_app"),
    "--sync-dir", join(ctx.root, "_sync"),
  ]);
  if (!result.ok) throw engineFailure(result);
  appendAudit(ctx.root, { actor: ctx.by, role: ctx.role, source: "cli", action: "sync-all", outcome: "applied" });
  return {
    ok: true,
    ...(isPlainObject(result.data) ? result.data : {}),
    liveFile: ctx.workspace.liveFile,
    lines: [`Synced workspace -> ${ctx.workspace.liveFile}`],
  };
}

function verbWorkflow(ctx) {
  assertKnownFlags(ctx.flags, [], "workflow");
  const entry = target(ctx, ctx.positional[1]);
  const result = runEngine(ctx.root, ["workflow-status", "--folder", entry.folder]);
  if (!result.ok) throw engineFailure(result);
  const wf = result.data || {};
  return {
    ok: true,
    ...wf,
    lines: [
      `Workflow ${entry.folder}: phase ${wf.currentPhase || "?"} · progress ${wf.overallProgressPct ?? 0}%`
      + `${wf.mustPauseForHuman ? " · PAUSED FOR HUMAN" : ""}`,
      ...(Array.isArray(wf.nextActions) ? wf.nextActions.slice(0, 5).map((a) => `  [${a.priority}] ${a.action} — ${a.reason}`) : []),
    ],
  };
}

function verbReadiness(ctx) {
  assertKnownFlags(ctx.flags, [], "readiness");
  const entry = target(ctx, ctx.positional[1]);
  const result = runEngine(ctx.root, ["closeout-readiness", "--folder", entry.folder]);
  if (!result.ok) throw engineFailure(result);
  const r = result.data || {};
  const blockers = Array.isArray(r.blockers) ? r.blockers : [];
  return {
    ok: true,
    ...r,
    lines: [
      `Close-out readiness (${entry.folder}): ${r.ready ? "READY" : "BLOCKED"} (${blockers.length} blocker(s))`,
      ...blockers.slice(0, 15).map((b) => `  - ${typeof b === "string" ? b : JSON.stringify(b)}`),
    ],
  };
}

async function verbArea(ctx) {
  const action = text(ctx.positional[1]) || "list";
  assertKnownFlags(ctx.flags, ["scheme", "include-dormant", "payload", "context", "file"], `area ${action}`);
  const bridge = await loadAreaBridge();
  const scheme = stringFlag(ctx.flags, "scheme") || "international";

  if (action === "list") {
    const areas = bridge.listAuditAreas({ scheme, includeDormant: ctx.flags["include-dormant"] !== false });
    return {
      ok: true,
      scheme,
      count: areas.length,
      areas,
      lines: areas.map((a) => `${a.areaId} · ${a.displayRef || a.internationalRef || a.casewareRef || ""} · ${a.title || a.name || ""}`),
    };
  }
  if (action === "show") {
    const ref = text(ctx.positional[2]);
    if (!ref) throw new CliError(EXIT.usage, "Usage: eaf area show <areaId|ref> [--scheme international|caseware]");
    const detail = bridge.getAreaDetail(ref, { scheme });
    if (!detail) throw new CliError(EXIT.notfound, `Audit area not found: ${ref}`);
    return { ok: true, scheme, area: detail, lines: [`${detail.areaId} · ${detail.title || detail.name || ""}`] };
  }
  if (action === "schema") {
    const ref = text(ctx.positional[2]);
    if (!ref) throw new CliError(EXIT.usage, "Usage: eaf area schema <scheduleRef> [--scheme international|caseware]");
    const schema = bridge.getScheduleSchema(ref, { scheme });
    if (!schema) throw new CliError(EXIT.notfound, `Schedule schema not found: ${ref}`);
    return { ok: true, scheme, schema, lines: [`Schema ${ref}: ${schema.title || schema.name || ""}`] };
  }
  if (action === "calc") {
    const ref = text(ctx.positional[2]);
    if (!ref) throw new CliError(EXIT.usage, "Usage: eaf area calc <scheduleRef> --payload <json|file> [--context <json|file>]");
    const rawPayload = stringFlag(ctx.flags, "payload") || stringFlag(ctx.flags, "file");
    const payloadObj = readJsonInput(rawPayload, "--payload");
    const rawContext = stringFlag(ctx.flags, "context");
    const contextObj = rawContext ? readJsonInput(rawContext, "--context") : {};
    const calcResult = bridge.evaluateAreaSchedule(ref, payloadObj, contextObj);
    return {
      ok: true,
      scheduleRef: ref,
      calculatorResult: calcResult,
      lines: [`Calculator ${ref}: status=${calcResult?.status || "ok"} · blockers=${(calcResult?.blockers || []).length}`],
    };
  }
  throw new CliError(EXIT.usage, "Usage: eaf area list|show|schema|calc");
}

async function verbWp(ctx) {
  const action = text(ctx.positional[1]) || "get";
  assertKnownFlags(ctx.flags, ["area", "schedule", "payload", "file", "status", "conclusion"], `wp ${action}`);
  const entry = target(ctx, ctx.folderFlag);
  const engagement = readEngagement(ctx, entry);
  const areaId = requiredFlag(ctx.flags, "area");
  const scheduleRef = requiredFlag(ctx.flags, "schedule");
  const sections = Array.isArray(engagement.sections) ? engagement.sections.map((s) => ({ ...s })) : [];
  const idx = sections.findIndex((s) => String(s.areaId || s.code || s.id).toLowerCase() === areaId.toLowerCase());

  if (action === "get") {
    const schedule = idx >= 0 ? (sections[idx].schedules?.[scheduleRef] || null) : null;
    if (!schedule) throw new CliError(EXIT.notfound, `No schedule ${areaId}/${scheduleRef} saved.`);
    return { ok: true, areaId, scheduleRef, schedule, lines: [`${areaId}/${scheduleRef} (${schedule.status || "saved"})`] };
  }
  if (action === "set") {
    const payloadObj = readJsonInput(stringFlag(ctx.flags, "payload") || stringFlag(ctx.flags, "file"), "--payload");
    let calculatorResult = null;
    try {
      const bridge = await loadAreaBridge();
      calculatorResult = bridge.evaluateAreaSchedule(scheduleRef, payloadObj, {
        engagement,
        materiality: engagement.materiality,
        currencySymbol: engagement.currencySymbol || "$",
      });
    } catch {
      calculatorResult = null;
    }
    let targetIdx = idx;
    if (targetIdx === -1) {
      sections.push({
        id: `sec-${areaId}-${randomUUID().slice(0, 6)}`,
        code: areaId,
        areaId,
        name: areaId,
        status: stringFlag(ctx.flags, "status") || "IN PROGRESS",
        schedules: {},
        procedures: [],
      });
      targetIdx = sections.length - 1;
    }
    const schedules = { ...(sections[targetIdx].schedules || {}) };
    schedules[scheduleRef] = {
      ...payloadObj,
      updatedAt: new Date().toISOString(),
      updatedBy: ctx.by,
      ...(stringFlag(ctx.flags, "status") ? { status: stringFlag(ctx.flags, "status") } : {}),
      ...(stringFlag(ctx.flags, "conclusion") ? { conclusion: stringFlag(ctx.flags, "conclusion") } : {}),
      ...(calculatorResult ? { calculatorResult } : {}),
    };
    sections[targetIdx] = { ...sections[targetIdx], schedules, updatedAt: new Date().toISOString() };
    const result = mutate(ctx, entry, {
      _engagement: engagement,
      changes: { sections },
      summary: `updated wp ${areaId}/${scheduleRef}`,
    });
    return {
      ...result,
      areaId,
      scheduleRef,
      calculatorResult,
      lines: result.dryRun ? [`Would save ${areaId}/${scheduleRef}`] : [`Saved ${areaId}/${scheduleRef}`, `Revision ${result.rev}`],
    };
  }
  throw new CliError(EXIT.usage, "Usage: eaf wp get|set --area <id> --schedule <ref> [--payload <json|file>]");
}

function verbPlanning(ctx) {
  const action = text(ctx.positional[1]) || "show";
  assertKnownFlags(ctx.flags, ["payload", "file", "field"], `planning ${action}`);
  const entry = target(ctx, ctx.folderFlag);
  const engagement = readEngagement(ctx, entry);
  const planning = isPlainObject(engagement.planning) ? engagement.planning : {};
  if (action === "show") {
    return { ok: true, planning, lines: [`Planning keys: ${Object.keys(planning).join(", ") || "none"}`] };
  }
  if (action === "set") {
    const patch = readJsonInput(stringFlag(ctx.flags, "payload") || stringFlag(ctx.flags, "file"), "--payload");
    const field = stringFlag(ctx.flags, "field");
    const next = field ? { ...planning, [field]: patch } : { ...planning, ...patch };
    const result = mutate(ctx, entry, {
      _engagement: engagement,
      changes: { planning: next },
      summary: field ? `updated planning.${field}` : "updated planning",
    });
    return {
      ...result,
      planning: next,
      lines: result.dryRun ? ["Would update planning"] : [`Updated planning`, `Revision ${result.rev}`],
    };
  }
  throw new CliError(EXIT.usage, "Usage: eaf planning show | set [--field <name>] --payload <json|file>");
}

function verbCompletion(ctx) {
  const action = text(ctx.positional[1]) || "show";
  assertKnownFlags(ctx.flags, ["payload", "file", "field"], `completion ${action}`);
  const entry = target(ctx, ctx.folderFlag);
  const engagement = readEngagement(ctx, entry);
  const completion = isPlainObject(engagement.completion) ? engagement.completion : {};
  if (action === "show") {
    return { ok: true, completion, lines: [`Completion keys: ${Object.keys(completion).join(", ") || "none"}`] };
  }
  if (action === "set") {
    const patch = readJsonInput(stringFlag(ctx.flags, "payload") || stringFlag(ctx.flags, "file"), "--payload");
    const field = stringFlag(ctx.flags, "field");
    const next = field ? { ...completion, [field]: patch } : { ...completion, ...patch };
    const result = mutate(ctx, entry, {
      _engagement: engagement,
      changes: { completion: next },
      summary: field ? `updated completion.${field}` : "updated completion",
    });
    return {
      ...result,
      completion: next,
      lines: result.dryRun ? ["Would update completion"] : [`Updated completion`, `Revision ${result.rev}`],
    };
  }
  throw new CliError(EXIT.usage, "Usage: eaf completion show | set [--field <name>] --payload <json|file>");
}

async function verbCheckpoint(ctx) {
  const action = text(ctx.positional[1]) || "list";
  assertKnownFlags(ctx.flags, ["id", "type", "phase", "title", "summary", "proposal", "evidence", "status", "decision", "note", "edits", "approval-receipt", "command-id"], `checkpoint ${action}`);
  const entry = target(ctx, ctx.folderFlag);
  const engagement = readEngagement(ctx, entry);
  const hubPaths = pathsForHub(ctx);
  const meta = { id: engagement.id, folderName: entry.folder };

  if (action === "list") {
    const checkpoints = await listCheckpoints(hubPaths, meta, { status: stringFlag(ctx.flags, "status") || null });
    return {
      ok: true,
      count: checkpoints.length,
      checkpoints,
      lines: checkpoints.length
        ? checkpoints.map((c) => `${c.id} · ${c.type} · ${c.status} · ${c.title}`)
        : ["No checkpoints recorded."],
    };
  }
  if (action === "request") {
    const proposalRaw = stringFlag(ctx.flags, "proposal");
    const checkpoint = await requestCheckpoint(hubPaths, meta, {
      type: requiredFlag(ctx.flags, "type"),
      phase: stringFlag(ctx.flags, "phase") || "02_planning_materiality",
      title: stringFlag(ctx.flags, "title") || "",
      summary: requiredFlag(ctx.flags, "summary"),
      proposal: proposalRaw ? readJsonInput(proposalRaw, "--proposal") : {},
      evidenceRefs: list(stringFlag(ctx.flags, "evidence")),
      requestedBy: ctx.by,
      source: "cli",
    });
    return {
      ok: true,
      checkpoint,
      lines: [`Requested checkpoint ${checkpoint.id} (${checkpoint.type}) — pending human decision`],
    };
  }
  if (action === "decide") {
    const cpId = text(ctx.positional[2]) || requiredFlag(ctx.flags, "id");
    const editsRaw = stringFlag(ctx.flags, "edits");
    const receiptRaw = stringFlag(ctx.flags, "approval-receipt");
    const commandId = stringFlag(ctx.flags, "command-id") || undefined;
    if (!ctx.approvalSource) {
      throw new CliError(EXIT.role, "checkpoint decide requires --approval-source.", "role");
    }
    const decided = await decideCheckpoint(hubPaths, meta, cpId, {
      decision: requiredFlag(ctx.flags, "decision"),
      role: ctx.role,
      actor: ctx.by,
      approvalSource: ctx.approvalSource,
      note: stringFlag(ctx.flags, "note") || "",
      edits: editsRaw ? readJsonInput(editsRaw, "--edits") : null,
      approvalReceipt: receiptRaw ? readJsonInput(receiptRaw, "--approval-receipt") : undefined,
      commandId,
      source: "cli",
    });
    return {
      ok: true,
      ...decided,
      lines: [`Decided checkpoint ${cpId}: ${decided.checkpoint.status}`],
    };
  }
  throw new CliError(EXIT.usage, "Usage: eaf checkpoint list|request|decide");
}

function verbAgent(ctx) {
  const action = text(ctx.positional[1]) || "status";
  assertKnownFlags(ctx.flags, ["run-id", "name", "model", "phase", "tool", "summary", "target-ref", "reason", "status", "include-events"], `agent ${action}`);
  requireRoot(ctx);
  const hubPaths = pathsForHub(ctx);

  if (action === "start") {
    const started = startAgentRun(hubPaths, {
      runId: stringFlag(ctx.flags, "run-id") || undefined,
      agentName: stringFlag(ctx.flags, "name") || ctx.by,
      model: stringFlag(ctx.flags, "model") || "",
      engagementId: ctx.folderFlag || null,
      phase: stringFlag(ctx.flags, "phase") || "00_setup",
      summary: stringFlag(ctx.flags, "summary") || "Started CLI agent run",
    });
    return { ok: true, ...started, lines: [`Started run ${started.run.runId} (${started.run.agentName})`] };
  }
  if (action === "log") {
    const runId = text(ctx.positional[2]) || requiredFlag(ctx.flags, "run-id");
    const logged = logAgentEvent(hubPaths, runId, {
      phase: stringFlag(ctx.flags, "phase") || undefined,
      tool: stringFlag(ctx.flags, "tool") || undefined,
      summary: requiredFlag(ctx.flags, "summary"),
      targetRef: stringFlag(ctx.flags, "target-ref") || null,
    });
    return { ok: true, ...logged, lines: [`Logged event ${logged.event.id} on ${runId}${logged.pauseRequested ? " (PAUSE REQUESTED)" : ""}`] };
  }
  if (action === "status") {
    const runId = text(ctx.positional[2]) || stringFlag(ctx.flags, "run-id");
    if (runId) {
      const run = getAgentRun(hubPaths, runId, { includeEvents: boolFlag(ctx.flags, "include-events") });
      if (!run) throw new CliError(EXIT.notfound, `Agent run not found: ${runId}`);
      return { ok: true, run, lines: [`${run.runId} · ${run.agentName} · ${run.phase} · ${run.status}${run.pauseRequested ? " · PAUSE REQUESTED" : ""}`] };
    }
    const runs = listAgentRuns(hubPaths, {
      engagementId: ctx.folderFlag || null,
      status: stringFlag(ctx.flags, "status") || null,
      includeEvents: boolFlag(ctx.flags, "include-events"),
    });
    return {
      ok: true,
      count: runs.length,
      runs,
      lines: runs.length
        ? runs.map((r) => `${r.runId} · ${r.agentName} · ${r.phase} · ${r.status} (${r.eventCount} events)`)
        : ["No agent runs recorded."],
    };
  }
  if (action === "pause") {
    const runId = text(ctx.positional[2]) || requiredFlag(ctx.flags, "run-id");
    const paused = pauseAgentRun(hubPaths, runId, { by: ctx.by, reason: stringFlag(ctx.flags, "reason") || "" });
    if (!paused) throw new CliError(EXIT.notfound, `Agent run not found: ${runId}`);
    return { ok: true, ...paused, lines: [`Pause requested for ${runId}`] };
  }
  if (action === "resume") {
    const runId = text(ctx.positional[2]) || requiredFlag(ctx.flags, "run-id");
    const resumed = resumeAgentRun(hubPaths, runId, { by: ctx.by, reason: stringFlag(ctx.flags, "reason") || "" });
    if (!resumed) throw new CliError(EXIT.notfound, `Agent run not found: ${runId}`);
    return { ok: true, ...resumed, lines: [`Resumed ${runId}`] };
  }
  throw new CliError(EXIT.usage, "Usage: eaf agent start|log|status|pause|resume");
}

function verbDemo(ctx) {
  const action = text(ctx.positional[1]) || "init";
  assertKnownFlags(ctx.flags, ["scheme"], `demo ${action}`);
  if (action !== "init") throw new CliError(EXIT.usage, "Usage: eaf demo init [--scheme international|caseware]");
  const demoDir = join(INSTALL_DIR, "examples", "apex-widgets-fy2026");
  if (!isDirectory(demoDir)) {
    throw new CliError(EXIT.notfound, `Synthetic demo fixtures not found at ${demoDir}.`);
  }
  if (ctx.dryRun) {
    return { ok: true, dryRun: true, demoDir, dataRoot: ctx.root, note: "Dry run: demo engagement was not created." };
  }
  mkdirSync(ctx.root, { recursive: true });
  const scheme = stringFlag(ctx.flags, "scheme") || "international";
  const created = runEngine(ctx.root, [
    "init-engagement",
    "--client-name", "Apex Widgets Ltd",
    "--short-name", "Apex",
    "--fy", "2026",
    "--year-end", "2026-12-31",
    "--framework", "IFRS for SMEs",
    "--reference-scheme", scheme,
    "--om", "25000",
    "--pm", "18750",
    "--ct", "1250",
  ]);
  if (!created.ok) throw engineFailure(created);
  const folder = created.data.folderName;
  const engId = created.data.id;

  const tbFile = join(demoDir, "trial-balance.csv");
  const glFile = join(demoDir, "general-ledger.csv");
  const pyFile = join(demoDir, "prior-trial-balance.csv");
  const faFile = join(demoDir, "fixed-asset-register.csv");

  const imported = [];
  for (const [kind, file] of [["tb", tbFile], ["gl", glFile], ["py", pyFile], ["subledger", faFile]]) {
    if (!isFile(file)) continue;
    const res = runEngine(ctx.root, ["stage-import"], {
      input: { folder, source: file, kind, period: "FY2026", currency: "USD", mappingVersion: "v1", commit: true },
    });
    if (res.ok) imported.push(kind);
  }

  const evidenceSrc = join(demoDir, "evidence");
  const copiedEvidence = [];
  if (isDirectory(evidenceSrc)) {
    const destRoot = join(ctx.root, folder, "05_Evidence");
    mkdirSync(destRoot, { recursive: true });
    for (const file of readdirSync(evidenceSrc)) {
      const src = join(evidenceSrc, file);
      if (!isFile(src)) continue;
      copyFileSync(src, join(destRoot, file));
      copiedEvidence.push(file);
    }
    runEngine(ctx.root, ["index-evidence"], { input: { folder, actor: ctx.by, scan: true } });
  }

  runEngine(ctx.root, ["sync-all", "--app-dir", join(ctx.root, "_app"), "--sync-dir", join(ctx.root, "_sync")]);
  appendAudit(ctx.root, {
    actor: ctx.by,
    role: ctx.role,
    source: "cli",
    engagementId: engId,
    folder,
    action: "demo.init",
    fields: [...imported, ...copiedEvidence],
    revAfter: created.data.revision || null,
    outcome: "applied",
  });
  return {
    ok: true,
    id: engId,
    folder,
    dataRoot: ctx.root,
    imported,
    evidence: copiedEvidence,
    lines: [
      `Initialized demo engagement ${folder} (Apex Widgets Ltd FY2026)`,
      `  data root : ${ctx.root}`,
      `  imported  : ${imported.join(", ") || "none"}`,
      `  evidence  : ${copiedEvidence.length} file(s)`,
    ],
  };
}

function verbList(ctx) {
  assertKnownFlags(ctx.flags, ["revs"], "list");
  requireRoot(ctx);
  const entries = scanEngagements(ctx.root).filter((entry) => entry.hasProfile);
  const rows = entries.map((entry) => {
    const record = entry.record || {};
    const item = {
      folder: entry.folder,
      id: record.id || "",
      client: record.clientName || "",
      shortName: record.shortName || "",
      fy: record.fy || "",
      yearEnd: record.yearEnd || "",
      status: record.status || "",
      referenceScheme: record.referenceScheme || "international",
      materiality: record.materiality || {},
      sections: Array.isArray(record.sections) ? record.sections.length : 0,
    };
    if (boolFlag(ctx.flags, "revs")) {
      const result = runEngine(ctx.root, ["read-engagement", "--folder", entry.folder]);
      if (result.ok && result.data) {
        item.rev = result.data.revision;
        item.status = result.data.status;
        item.sealed = Boolean(result.data.sealed);
      }
    }
    return item;
  });
  return {
    ok: true,
    dataRoot: ctx.root,
    count: rows.length,
    engagements: rows,
    lines: rows.length
      ? rows.map((row) => `${row.folder} · ${row.client} FY${row.fy} · ${row.status} · ${row.sections} sections`)
      : ["No engagements in this data root."],
  };
}

function verbShow(ctx) {
  assertKnownFlags(ctx.flags, [], "show");
  const entry = target(ctx, ctx.positional[1]);
  const engagement = readEngagement(ctx, entry);
  const sections = (engagement.sections || []).map((section) => {
    const procedures = (section.procedures || []).filter((proc) => proc.active === true);
    return {
      code: section.code, name: section.name, status: section.status,
      assertions: section.assertions || [],
      procedures: procedures.length,
      tested: procedures.filter((proc) => proc.status === "Tested" && proc.evidenceRef).length,
    };
  });
  return {
    ok: true,
    id: engagement.id,
    folder: entry.folder,
    folderName: engagement.folderName,
    client: engagement.clientName,
    clientName: engagement.clientName,
    shortName: engagement.shortName,
    fy: engagement.fy,
    yearEnd: engagement.yearEnd,
    framework: engagement.framework,
    referenceScheme: engagement.referenceScheme || "international",
    currency: engagement.currency,
    status: engagement.status,
    preparer: engagement.preparer,
    reviewer: engagement.reviewer,
    caseWarePath: engagement.caseWarePath,
    pyNotes: engagement.pyNotes,
    materiality: engagement.materiality,
    materialityConfirmedBy: engagement.materialityConfirmedBy || "",
    materialityConfirmedAt: engagement.materialityConfirmedAt || "",
    sealed: Boolean(engagement.sealed),
    sealedAt: engagement.sealedAt || "",
    rev: engagement.revision,
    sections,
    counts: {
      sections: (engagement.sections || []).length,
      exceptions: (engagement.exceptions || []).length,
      journals: (engagement.journals || []).length,
      tbRecons: (engagement.tbRecons || []).length,
      samples: (engagement.samples || []).length,
      evidence: (engagement.evidence || []).length,
      history: (engagement.history || []).length,
    },
    review: engagement.review || {},
    history: engagement.history || [],
    engagement,
    lines: [
      `${engagement.clientName} FY${engagement.fy} · ${engagement.status} · ${engagement.sealed ? "sealed" : "not sealed"}`,
      `Revision ${engagement.revision}`,
      `Materiality OM ${money(engagement.materiality?.om)} · PM ${money(engagement.materiality?.pm)} · CT ${money(engagement.materiality?.ct)} (confirmed by ${engagement.materialityConfirmedBy || "nobody yet"})`,
      `${(engagement.sections || []).length} sections · ${(engagement.exceptions || []).length} exceptions · ${(engagement.journals || []).length} journals · ${(engagement.evidence || []).length} evidence files`,
    ],
  };
}

function verbNew(ctx) {
  assertKnownFlags(
    ctx.flags,
    ["client", "short", "fy", "year-end", "framework", "reviewer", "om", "pm", "ct", "caseware-path", "py-notes", "reference-scheme", "jurisdiction-profile"],
    "new",
  );
  requireRoot(ctx);
  const client = requiredFlag(ctx.flags, "client");
  const short = requiredFlag(ctx.flags, "short");
  const fy = requiredFlag(ctx.flags, "fy");
  const argv = [
    "init-engagement", "--client-name", client, "--short-name", short, "--fy", fy,
    "--year-end", stringFlag(ctx.flags, "year-end") || "",
    "--framework", stringFlag(ctx.flags, "framework") || "IFRS for SMEs",
    "--reviewer", stringFlag(ctx.flags, "reviewer") || "",
    "--caseware-path", stringFlag(ctx.flags, "caseware-path") || "",
    "--om", stringFlag(ctx.flags, "om") || "",
    "--pm", stringFlag(ctx.flags, "pm") || "",
    "--ct", stringFlag(ctx.flags, "ct") || "",
    "--py-notes", stringFlag(ctx.flags, "py-notes") || "",
  ];
  const scheme = stringFlag(ctx.flags, "reference-scheme");
  if (scheme) argv.push("--reference-scheme", scheme);
  const jp = stringFlag(ctx.flags, "jurisdiction-profile");
  if (jp) argv.push("--jurisdiction-profile", jp);
  if (ctx.dryRun) {
    return { ok: true, dryRun: true, note: "Dry run: the engagement folder was not created.", would: { client, short, fy } };
  }
  const result = runEngine(ctx.root, argv);
  if (!result.ok) throw engineFailure(result);
  appendAudit(ctx.root, {
    actor: ctx.by,
    role: ctx.role,
    source: "cli",
    engagementId: result.data.id,
    folder: result.data.folderName,
    action: `created engagement ${result.data.folderName}`,
    revAfter: result.data.revision || "",
    outcome: "applied",
  });
  return {
    ok: true,
    id: result.data.id,
    folder: result.data.folderName,
    path: result.data.folderPath,
    rev: result.data.revision,
    lines: [`Created ${result.data.folderName}`, `  id ${result.data.id}`, `  ${result.data.folderPath}`],
  };
}

function verbPref(ctx) {
  const action = text(ctx.positional[1]) || "get";
  assertKnownFlags(ctx.flags, ["value"], `pref ${action}`);
  requireRoot(ctx);
  const file = join(ctx.root, "_preferences", PREFS_FILENAME);
  const preferences = readJson(file, {});
  if (action === "get") {
    const key = text(ctx.positional[2]);
    if (key) {
      if (!(key in preferences)) throw new CliError(EXIT.notfound, `No preference called ${key}.`);
      return { ok: true, key, value: preferences[key], lines: [`${key} = ${JSON.stringify(preferences[key])}`] };
    }
    return { ok: true, preferences, lines: Object.keys(preferences).sort().map((name) => `${name}: ${JSON.stringify(preferences[name])}`) };
  }
  if (action === "set") {
    const key = text(ctx.positional[2]);
    if (!key) throw new CliError(EXIT.usage, "Usage: eaf pref set <key> <value>");
    const raw = stringFlag(ctx.flags, "value") ?? ctx.positional[3];
    if (raw === undefined) throw new CliError(EXIT.usage, "Give the new value as the third argument or --value.");
    let value = String(raw);
    if (/^(true|false)$/i.test(value)) value = value.toLowerCase() === "true";
    else if (/^-?\d+(\.\d+)?$/.test(value)) value = Number(value);
    else if (/^[\[{]/.test(value)) {
      try {
        value = JSON.parse(value);
      } catch {
        throw new CliError(EXIT.validation, "That looks like JSON but it does not parse.");
      }
    }
    if (ctx.dryRun) {
      return { ok: true, dryRun: true, note: "Dry run: the preference file was not changed.", would: { [key]: value } };
    }
    const result = runEngine(ctx.root, ["set-preferences"], { input: { patch: { [key]: value }, actor: ctx.by } });
    if (!result.ok) throw engineFailure(result);
    appendAudit(ctx.root, { actor: ctx.by, role: ctx.role, source: "cli", action: `set preference ${key}`, fields: [key], outcome: "applied" });
    return {
      ok: true,
      changed: result.data.changed,
      value: result.data.preferences[key],
      lines: [`${key} = ${JSON.stringify(result.data.preferences[key])}`],
    };
  }
  throw new CliError(EXIT.usage, "Usage: eaf pref get [key] | pref set <key> <value>");
}

function verbSet(ctx) {
  const field = text(ctx.positional[1]);
  assertKnownFlags(ctx.flags, ["value"], "set");
  if (!field) throw new CliError(EXIT.usage, `Usage: eaf set <${SETTABLE_FIELD_LABEL}> --value ...`);
  if (!SETTABLE_FIELDS.includes(field)) {
    throw new CliError(EXIT.usage, `Choose one of: ${SETTABLE_FIELD_LABEL}. Materiality has its own verb.`);
  }
  const raw = stringFlag(ctx.flags, "value") ?? ctx.positional[2];
  if (raw === undefined) throw new CliError(EXIT.usage, "--value is required");
  const entry = target(ctx, ctx.folderFlag);
  const result = mutate(ctx, entry, { changes: { [field]: String(raw) }, summary: `set ${field}` });
  return {
    ...result,
    field,
    value: String(raw),
    lines: result.dryRun ? [`Would set ${field} = ${raw}`] : [`${field} = ${raw}`, `Revision ${result.rev}`],
  };
}

function verbMateriality(ctx) {
  const action = text(ctx.positional[1]) || "set";
  assertKnownFlags(ctx.flags, ["om", "pm", "ct", "confirmed-by"], "materiality");
  if (action !== "set") throw new CliError(EXIT.usage, "Usage: eaf materiality set --om --pm --ct [--confirmed-by]");
  const om = requiredFlag(ctx.flags, "om");
  const pm = requiredFlag(ctx.flags, "pm");
  const ct = requiredFlag(ctx.flags, "ct");
  const confirmedBy = stringFlag(ctx.flags, "confirmed-by") ?? "";
  const changes = { materiality: { om, pm, ct } };
  if (confirmedBy) changes.materialityConfirmedBy = confirmedBy;
  const entry = target(ctx, ctx.folderFlag);
  const result = mutate(ctx, entry, { changes, summary: "set materiality" });
  return {
    ...result,
    materiality: { om, pm, ct },
    confirmedBy,
    lines: result.dryRun
      ? [`Would save materiality OM ${om}, PM ${pm}, CT ${ct}`]
      : [`Materiality saved: OM ${om}, PM ${pm}, CT ${ct}${confirmedBy ? ` confirmed by ${confirmedBy}` : ""}`, `Revision ${result.rev}`],
  };
}

function sectionsOf(engagement) {
  return Array.isArray(engagement.sections) ? engagement.sections.map((section) => ({ ...section })) : [];
}

function findSection(sections, code) {
  const wanted = text(code).toLowerCase();
  const section = sections.find((item) => text(item.code).toLowerCase() === wanted || text(item.id).toLowerCase() === wanted);
  if (!section) {
    throw new CliError(EXIT.notfound, `No section ${code}. Known: ${sections.map((item) => item.code).join(", ") || "none"}`);
  }
  return section;
}

async function verbSection(ctx) {
  const action = text(ctx.positional[1]) || "list";
  assertKnownFlags(
    ctx.flags,
    ["code", "name", "type", "phase", "assertions", "status", "sheet-layout", "delivery-mode",
      "workbook", "procedure", "evidence-ref", "result", "na-reason"],
    `section ${action}`,
  );
  const entry = target(ctx, ctx.folderFlag);
  const engagement = readEngagement(ctx, entry);
  const sections = sectionsOf(engagement);

  if (action === "list") {
    const rows = sections.map((section) => {
      const procedures = (section.procedures || []).filter((proc) => proc.active === true);
      return {
        code: section.code, name: section.name, status: section.status,
        assertions: section.assertions || [],
        procedures: procedures.length,
        tested: procedures.filter((proc) => proc.status === "Tested" && proc.evidenceRef).length,
      };
    });
    return {
      ok: true,
      count: rows.length,
      sections: rows,
      lines: rows.length
        ? rows.map((row) => `${row.code} ${row.name} · ${row.status} · ${row.assertions.length} assertions · ${row.tested}/${row.procedures} procedures tested`)
        : ["No sections configured."],
    };
  }

  if (action === "fill") {
    const { catalog } = await loadAreaBridge();
    const filled = catalog.fillLeadSheets(engagement, { now: new Date().toISOString(), idSuffix: randomUUID().slice(0, 4) });
    const lines = [
      ...filled.placed.map((row) => `${row.accountCode} ${row.accountName} -> ${row.section} (${row.basis})`),
      ...filled.unplaced.map((row) => `${row.accountCode} ${row.accountName} -> not placed${row.note ? `: ${row.note}` : ", its name doesn't settle it"}`),
    ];
    const report = { placed: filled.placed, unplaced: filled.unplaced, updated: filled.updated, created: filled.created };
    if (!filled.changed) return { ok: true, ...report, lines: [...lines, "No lead sheet changed."] };
    const outcome = mutate(ctx, entry, { changes: { sections: filled.sections }, summary: "Filled the lead sheets from the trial balance", _engagement: engagement });
    return { ...outcome, ...report, lines };
  }

  if (action === "procedures") {
    const { catalog } = await loadAreaBridge();
    const code = stringFlag(ctx.flags, "code");
    if (code && !sections.some((section) => text(section.code) === code)) throw new CliError(EXIT.validation, `No section ${code} in this engagement.`);
    const changed = [];
    const next = sections.map((section) => {
      if ((code && text(section.code) !== code) || section.scoped === false) return section;
      const { procedures, added, replaced } = catalog.updateProcedures(section, engagement);
      if (!added.length && !replaced.length) return section;
      changed.push({ code: section.code, name: section.name, added: added.length, replaced: replaced.length });
      return { ...section, procedures, updatedAt: formatStamp() };
    });
    const lines = changed.map((row) => `${row.code} ${row.name}: ${row.added} added, ${row.replaced} older one${row.replaced === 1 ? "" : "s"} replaced`);
    if (!changed.length) return { ok: true, sections: [], lines: ["Every section already has the standard procedures."] };
    const outcome = mutate(ctx, entry, { changes: { sections: next }, summary: "Added the standard procedures for the sections", _engagement: engagement });
    return { ...outcome, sections: changed, lines };
  }

  if (action === "add") {
    const code = requiredFlag(ctx.flags, "code");
    const name = requiredFlag(ctx.flags, "name");
    if (sections.some((section) => text(section.code).toLowerCase() === code.toLowerCase())) {
      throw new CliError(EXIT.validation, `Section ${code} already exists. Use section set to change it.`);
    }
    const section = {
      id: `sec-${code}-${randomUUID().slice(0, 6)}`,
      code,
      name,
      type: stringFlag(ctx.flags, "type") || "Substantive",
      custom: true,
      phase: stringFlag(ctx.flags, "phase") || "05 - Execution",
      status: stringFlag(ctx.flags, "status") || "DRAFT",
      assertions: list(stringFlag(ctx.flags, "assertions")),
      sheetLayout: stringFlag(ctx.flags, "sheet-layout") || "combined",
      deliveryMode: stringFlag(ctx.flags, "delivery-mode") || "standalone_xlsx",
      workbookName: stringFlag(ctx.flags, "workbook") || `${engagement.fy} ${code} ${name} - Testing.xlsx`,
      sampling: {},
      procedures: [],
      updatedAt: formatStamp(),
    };
    const result = mutate(ctx, entry, {
      _engagement: engagement,
      changes: { sections: [...sections, section] },
      summary: `added section ${code}`,
    });
    return {
      ...result,
      section: { code, name, assertions: section.assertions },
      lines: result.dryRun ? [`Would add section ${code} ${name}`] : [`Added section ${code} ${name}`, `Revision ${result.rev}`],
    };
  }

  if (action === "set") {
    const code = text(ctx.positional[2]) || requiredFlag(ctx.flags, "code");
    const section = findSection(sections, code);
    const procedureRef = stringFlag(ctx.flags, "procedure");
    if (procedureRef) {
      const procedures = Array.isArray(section.procedures) ? section.procedures : [];
      const wanted = procedureRef.toLowerCase();
      const procedure = procedures.find((item) => text(item.ref).toLowerCase() === wanted || text(item.id).toLowerCase() === wanted);
      if (!procedure) {
        throw new CliError(EXIT.notfound, `No procedure ${procedureRef} in ${section.code}. Known: ${procedures.map((item) => item.ref).join(", ") || "none"}`);
      }
      const status = stringFlag(ctx.flags, "status") || procedure.status;
      procedure.status = status;
      if (stringFlag(ctx.flags, "evidence-ref") !== null) procedure.evidenceRef = stringFlag(ctx.flags, "evidence-ref");
      if (stringFlag(ctx.flags, "result") !== null) procedure.result = stringFlag(ctx.flags, "result");
      if (stringFlag(ctx.flags, "na-reason") !== null) procedure.naReason = stringFlag(ctx.flags, "na-reason");
      if (status === "Tested" && !text(procedure.evidenceRef)) {
        throw new CliError(EXIT.validation, `Procedure ${procedure.ref} cannot be Tested without --evidence-ref.`);
      }
    } else {
      if (stringFlag(ctx.flags, "name") !== null) section.name = stringFlag(ctx.flags, "name");
      if (stringFlag(ctx.flags, "status") !== null) section.status = stringFlag(ctx.flags, "status");
      if (stringFlag(ctx.flags, "phase") !== null) section.phase = stringFlag(ctx.flags, "phase");
      if (stringFlag(ctx.flags, "assertions") !== null) section.assertions = list(stringFlag(ctx.flags, "assertions"));
      if (stringFlag(ctx.flags, "workbook") !== null) section.workbookName = stringFlag(ctx.flags, "workbook");
    }
    section.updatedAt = formatStamp();
    const result = mutate(ctx, entry, {
      _engagement: engagement,
      changes: { sections },
      summary: `updated section ${section.code}`,
    });
    return {
      ...result,
      section: { code: section.code, name: section.name, status: section.status },
      lines: result.dryRun ? [`Would update section ${section.code}`] : [`Updated section ${section.code}`, `Revision ${result.rev}`],
    };
  }
  throw new CliError(EXIT.usage, "Usage: eaf section add|set|list");
}

function verbRecon(ctx) {
  const action = text(ctx.positional[1]) || "list";
  assertKnownFlags(ctx.flags, ["file", "source-ref", "tb", "gl", "coverage-type", "coverage-note", "save"], `recon ${action}`);
  const entry = target(ctx, ctx.folderFlag);
  if (action === "list") {
    const engagement = readEngagement(ctx, entry);
    const rows = Array.isArray(engagement.tbRecons) ? engagement.tbRecons : [];
    const tb = rows.reduce((sum, row) => sum + Number(row.tbBalance || 0), 0);
    const gl = rows.reduce((sum, row) => sum + Number(row.glClosing || 0), 0);
    return {
      ok: true,
      count: rows.length,
      tbTotal: tb,
      glTotal: gl,
      variance: tb - gl,
      rows,
      lines: rows.length
        ? rows.map((row) => `${row.accountCode} ${row.accountName} · TB ${money(row.tbBalance)} · GL ${money(row.glClosing)} · variance ${money(row.variance)} · ${row.status}`)
        : ["No reconciliation rows saved."],
    };
  }
  if (action === "sync") {
    const file = requiredFlag(ctx.flags, "file");
    const rows = readRowsFile(file);
    if (ctx.dryRun) {
      return { ok: true, dryRun: true, note: "Dry run: nothing was written.", would: { rows: rows.length, file } };
    }
    const result = runEngine(ctx.root, ["save-recons"], {
      input: {
        folder: entry.folder,
        revision: ctx.rev || undefined,
        rows,
        actor: ctx.by,
        sourceRef: stringFlag(ctx.flags, "source-ref") || basename(file),
        ...(stringFlag(ctx.flags, "coverage-type") ? { coverageType: stringFlag(ctx.flags, "coverage-type") } : {}),
        ...(stringFlag(ctx.flags, "coverage-note") ? { coverageNote: stringFlag(ctx.flags, "coverage-note") } : {}),
      },
    });
    if (!result.ok) throw engineFailure(result);
    appendAudit(ctx.root, {
      actor: ctx.by, role: ctx.role, source: "cli", folder: entry.folder,
      action: `saved ${rows.length} reconciliation rows`, revAfter: result.data.revision, outcome: "applied",
    });
    return {
      ok: true, ...result.data, rev: result.data.revision,
      lines: [`Reconciliation saved: ${result.data.rows} rows · TB ${money(result.data.tbTotal)} · GL ${money(result.data.glTotal)} · variance ${money(result.data.variance)} · balanced ${result.data.balanced}`],
    };
  }
  if (action === "accounts") {
    const tbFile = stringFlag(ctx.flags, "tb");
    const glFile = stringFlag(ctx.flags, "gl");
    const save = !ctx.dryRun && boolFlag(ctx.flags, "save");
    const payload = {
      folder: entry.folder,
      revision: ctx.rev || undefined,
      actor: ctx.by,
      coverageType: stringFlag(ctx.flags, "coverage-type") || "Full GL",
      coverageNote: stringFlag(ctx.flags, "coverage-note") || "",
      save,
      ...(tbFile ? { tbRows: readRowsFile(tbFile) } : {}),
      ...(glFile ? { glRows: readRowsFile(glFile) } : {}),
    };
    const result = runEngine(ctx.root, ["reconcile-accounts"], { input: payload });
    if (!result.ok) throw engineFailure(result);
    if (result.data.saved) {
      appendAudit(ctx.root, {
        actor: ctx.by, role: ctx.role, source: "cli", folder: entry.folder,
        action: `reconciled ${result.data.rows} accounts`, revAfter: result.data.revision, outcome: "applied",
      });
    }
    return {
      ok: true,
      ...result.data,
      rev: result.data.revision || null,
      lines: [
        `Reconciled ${result.data.rows} account(s) · TB ${money(result.data.tbTotal)} · GL ${money(result.data.glTotal)} · variance ${money(result.data.variance)} · balanced ${result.data.balanced}`,
      ],
    };
  }
  throw new CliError(EXIT.usage, "Usage: eaf recon sync --file <csv|json> | recon accounts [--tb <file> --gl <file> --save] | recon list");
}

function verbSample(ctx) {
  const action = text(ctx.positional[1]) || "list";
  assertKnownFlags(
    ctx.flags,
    ["file", "size", "section", "stratum", "prefix", "save", "final", "paper", "doc-type",
      "population-version", "selection-version", "source-ref", "replace-all", "reverse",
      "design-id", "method", "seed", "start", "interval", "key-item-threshold", "use-pm-threshold",
      "separate-credits", "include-credits", "replacement-reason", "full-section-total",
      "proposed-size", "exclusions-file"],
    `sample ${action}`,
  );
  const entry = target(ctx, ctx.folderFlag);
  if (action === "list") {
    const engagement = readEngagement(ctx, entry);
    const rows = Array.isArray(engagement.samples) ? engagement.samples : [];
    return {
      ok: true,
      count: rows.length,
      rows,
      lines: rows.length
        ? rows.map((row) => `${row.sampleId} ${row.reference} · ${money(row.amount)} · ${row.stage}`)
        : ["No sample rows saved."],
    };
  }
  if (action === "select") {
    const file = requiredFlag(ctx.flags, "file");
    const approvedMethod = stringFlag(ctx.flags, "method") || "";
    const proposedSizeRaw = stringFlag(ctx.flags, "proposed-size");
    const sizeRaw = stringFlag(ctx.flags, "size");
    const size = sizeRaw
      ? Number(sizeRaw)
      : (proposedSizeRaw ? Number(proposedSizeRaw) : (approvedMethod === "full_population" ? undefined : Number(requiredFlag(ctx.flags, "size"))));
    const population = readRowsFile(file);
    const exclusionsFile = stringFlag(ctx.flags, "exclusions-file");
    const payload = {
      folder: entry.folder,
      revision: ctx.rev || undefined,
      section: stringFlag(ctx.flags, "section") || "",
      paper: stringFlag(ctx.flags, "paper") || "",
      docType: stringFlag(ctx.flags, "doc-type") || "",
      stratum: stringFlag(ctx.flags, "stratum") || "",
      populationVersion: stringFlag(ctx.flags, "population-version") || "",
      selectionVersion: stringFlag(ctx.flags, "selection-version") || "",
      prefix: stringFlag(ctx.flags, "prefix") || "S",
      sourceRef: stringFlag(ctx.flags, "source-ref") || basename(file),
      replaceAll: boolFlag(ctx.flags, "replace-all"),
      commandId: ctx.commandId || undefined,
      ...(size !== undefined ? { size } : {}),
      ...(proposedSizeRaw ? { proposedSize: Number(proposedSizeRaw) } : {}),
      ...(approvedMethod ? { approvedMethod } : {}),
      ...(stringFlag(ctx.flags, "design-id") ? { designId: stringFlag(ctx.flags, "design-id") } : {}),
      ...(stringFlag(ctx.flags, "seed") ? { seed: stringFlag(ctx.flags, "seed") } : {}),
      ...(stringFlag(ctx.flags, "start") ? { start: Number(stringFlag(ctx.flags, "start")) } : {}),
      ...(stringFlag(ctx.flags, "interval") ? { interval: Number(stringFlag(ctx.flags, "interval")) } : {}),
      ...(stringFlag(ctx.flags, "key-item-threshold") ? { keyItemThreshold: Number(stringFlag(ctx.flags, "key-item-threshold")) } : {}),
      ...(boolFlag(ctx.flags, "use-pm-threshold") ? { usePmThreshold: true } : {}),
      ...(boolFlag(ctx.flags, "separate-credits") ? { separateCredits: true } : {}),
      ...(boolFlag(ctx.flags, "include-credits") ? { includeCredits: true } : {}),
      ...(stringFlag(ctx.flags, "replacement-reason") ? { replacementReason: stringFlag(ctx.flags, "replacement-reason") } : {}),
      ...(stringFlag(ctx.flags, "full-section-total") ? { fullSectionTotal: Number(stringFlag(ctx.flags, "full-section-total")) } : {}),
      ...(exclusionsFile ? { exclusions: readRowsFile(exclusionsFile) } : {}),
      population,
      save: !ctx.dryRun && boolFlag(ctx.flags, "save"),
      final: boolFlag(ctx.flags, "final"),
      actor: ctx.by,
    };
    const result = runEngine(ctx.root, ["select-sample"], { input: payload });
    if (!result.ok) throw engineFailure(result);
    if (!ctx.dryRun && boolFlag(ctx.flags, "save")) {
      appendAudit(ctx.root, {
        actor: ctx.by, role: ctx.role, source: "cli", folder: entry.folder,
        action: `selected and saved ${result.data.size} samples`, revAfter: result.data.revision, outcome: "applied",
      });
    }
    return {
      ok: true,
      ...result.data,
      rev: result.data.revision || null,
      lines: [`Selected ${result.data.size} of ${result.data.population} rows (interval ${result.data.interval}) totalling ${money(result.data.selectedTotal)}${result.data.saved ? " — saved" : " — not saved"}`],
    };
  }
  if (action === "reperform") {
    const designId = requiredFlag(ctx.flags, "design-id");
    const file = requiredFlag(ctx.flags, "file");
    const result = runEngine(ctx.root, ["reperform-sample"], {
      input: { folder: entry.folder, designId, population: readRowsFile(file) },
    });
    if (!result.ok) throw engineFailure(result);
    return {
      ok: true,
      ...result.data,
      lines: [`Design ${designId} reperformance: ${result.data.matches ? "MATCHES" : "MISMATCH"}`],
    };
  }
  if (action === "migrate") {
    const reverse = boolFlag(ctx.flags, "reverse");
    const argv = ["migrate-samples", "--folder", entry.folder];
    if (ctx.dryRun) argv.push("--dry-run");
    if (reverse) argv.push("--reverse");
    const result = runEngine(ctx.root, argv);
    if (!result.ok) throw engineFailure(result);
    return { ok: true, ...result.data, lines: [`Sample migration ${reverse ? "reversed" : "complete"}.`] };
  }
  throw new CliError(EXIT.usage, "Usage: eaf sample select|reperform|migrate|list");
}

function verbException(ctx) {
  const action = text(ctx.positional[1]) || "list";
  // Fixed: added "id" to allowlist.
  assertKnownFlags(
    ctx.flags,
    ["id", "section", "assertion", "source-ref", "expected", "actual", "variance", "disposition", "evidence", "note", "actor"],
    `exception ${action}`,
  );
  const entry = target(ctx, ctx.folderFlag);
  const engagement = readEngagement(ctx, entry);
  const exceptions = Array.isArray(engagement.exceptions) ? engagement.exceptions.map((row) => ({ ...row })) : [];

  if (action === "list") {
    return {
      ok: true,
      count: exceptions.length,
      exceptions,
      lines: exceptions.length
        ? exceptions.map((row) => `${row.id} · ${row.section} · ${row.sourceRef} · ${row.status}`)
        : ["No exceptions recorded."],
    };
  }
  if (action === "raise") {
    const row = {
      id: nextId("EXC", exceptions),
      section: requiredFlag(ctx.flags, "section"),
      assertion: stringFlag(ctx.flags, "assertion") || "General",
      sourceRef: requiredFlag(ctx.flags, "source-ref"),
      expected: requiredFlag(ctx.flags, "expected"),
      actual: requiredFlag(ctx.flags, "actual"),
      variance: stringFlag(ctx.flags, "variance") || "0",
      disposition: stringFlag(ctx.flags, "disposition") || "Not yet concluded",
      status: "Open",
      createdAt: formatStamp(),
    };
    const result = mutate(ctx, entry, {
      _engagement: engagement,
      changes: { exceptions: [row, ...exceptions] },
      summary: `raised exception ${row.id}`,
    });
    return { ...result, exception: row, lines: result.dryRun ? [`Would raise ${row.id}`] : [`Raised ${row.id}`, `Revision ${result.rev}`] };
  }
  if (action === "clear") {
    const id = text(ctx.positional[2]) || requiredFlag(ctx.flags, "id");
    const evidence = requiredFlag(ctx.flags, "evidence");
    const index = exceptions.findIndex((row) => text(row.id).toLowerCase() === id.toLowerCase());
    if (index === -1) throw new CliError(EXIT.notfound, `No exception ${id}.`);
    const row = exceptions[index];
    if (text(row.status) !== "Open") {
      throw new CliError(EXIT.validation, `Exception ${row.id} is ${row.status}; only an open exception can be cleared.`);
    }
    exceptions[index] = {
      ...row,
      status: "Cleared",
      clearedEvidence: evidence,
      clearedAt: formatStamp(),
      clearedBy: stringFlag(ctx.flags, "actor") || ctx.by,
      clearedNote: stringFlag(ctx.flags, "note") || "",
    };
    const result = mutate(ctx, entry, {
      _engagement: engagement,
      changes: { exceptions },
      summary: `cleared exception ${row.id}`,
    });
    return { ...result, exception: exceptions[index], lines: result.dryRun ? [`Would clear ${row.id}`] : [`Cleared ${row.id}`, `Revision ${result.rev}`] };
  }
  throw new CliError(EXIT.usage, "Usage: eaf exception raise|clear|list");
}

function verbJournal(ctx) {
  const action = text(ctx.positional[1]) || "list";
  assertKnownFlags(ctx.flags, ["type", "dr", "dr-stmt", "cr", "cr-stmt", "amount", "description", "status"], `journal ${action}`);
  const entry = target(ctx, ctx.folderFlag);
  const engagement = readEngagement(ctx, entry);
  const journals = Array.isArray(engagement.journals) ? engagement.journals.map((row) => ({ ...row })) : [];
  if (action === "list") {
    return {
      ok: true,
      count: journals.length,
      journals,
      lines: journals.length
        ? journals.map((row) => `${row.id} ${row.type} · Dr ${row.drAccount} / Cr ${row.crAccount} · ${money(row.amount)} · ${row.status}`)
        : ["No journals proposed."],
    };
  }
  if (action === "propose") {
    const type = (stringFlag(ctx.flags, "type") || "AUD").toUpperCase();
    if (!["OVR", "RCL", "AUD"].includes(type)) throw new CliError(EXIT.usage, "Journal type must be OVR, RCL, or AUD.");
    const row = {
      id: nextId("JNL", journals),
      type,
      drAccount: requiredFlag(ctx.flags, "dr"),
      drStmt: stringFlag(ctx.flags, "dr-stmt") || "",
      crAccount: requiredFlag(ctx.flags, "cr"),
      crStmt: stringFlag(ctx.flags, "cr-stmt") || "",
      amount: requiredFlag(ctx.flags, "amount"),
      description: requiredFlag(ctx.flags, "description"),
      status: stringFlag(ctx.flags, "status") || "Proposed",
    };
    const result = mutate(ctx, entry, {
      _engagement: engagement,
      changes: { journals: [row, ...journals] },
      summary: `proposed journal ${row.id}`,
    });
    return { ...result, journal: row, lines: result.dryRun ? [`Would propose ${row.id}`] : [`Proposed ${row.id}`, `Revision ${result.rev}`] };
  }
  throw new CliError(EXIT.usage, "Usage: eaf journal propose|list");
}

function verbAlloc(ctx) {
  const action = text(ctx.positional[1]) || "show";
  assertKnownFlags(ctx.flags, ["file"], `alloc ${action}`);
  const entry = target(ctx, ctx.folderFlag);
  const engagement = readEngagement(ctx, entry);
  const allocation = engagement.allocation || null;
  const items = Array.isArray(allocation?.items) ? allocation.items : [];

  if (action === "show") {
    const hours = items.reduce((sum, row) => sum + Number(row.budgetHours || 0), 0);
    return {
      ok: true,
      count: items.length,
      totalHours: hours,
      allocation,
      lines: items.length
        ? items.map((row) => `${row.section} · ${row.budgetHours || 0} h · ${row.assignedTo || "unassigned"}`)
        : ["No allocation saved."],
    };
  }
  if (action === "preview" || action === "import") {
    const file = text(ctx.positional[2]) || requiredFlag(ctx.flags, "file");
    const preview = runEngine(ctx.root, ["preview-allocation"], {
      input: { folder: entry.folder, engagementId: engagement.id, revision: ctx.rev || engagement.revision, file: resolve(file) },
    });
    if (!preview.ok) throw engineFailure(preview);
    if (action === "preview" || ctx.dryRun) {
      return { ok: true, preview: true, ...preview.data, lines: [`Previewed ${preview.data.sourceName}: ${preview.data.items} sections`] };
    }
    const stored = runEngine(ctx.root, ["read-engagement", "--folder", entry.folder]);
    if (!stored.ok) throw engineFailure(stored);
    const staged = JSON.parse(readFileSync(join(ctx.root, "_allocation_previews", `${engagement.id}.json`), "utf8"));
    const result = mutate(ctx, entry, {
      _engagement: stored.data,
      changes: { allocation: staged.allocation },
      summary: `imported allocation from ${preview.data.sourceName}`,
    });
    return { ...result, sourceName: preview.data.sourceName, items: preview.data.items, lines: [`Imported ${preview.data.sourceName}`, `Revision ${result.rev}`] };
  }
  if (action === "export") {
    if (ctx.dryRun) return { ok: true, dryRun: true, note: "Dry run: no workbook was written." };
    const result = runEngine(ctx.root, ["export-allocation", "--folder", entry.folder, ...(ctx.rev ? ["--expected-revision", ctx.rev] : [])]);
    if (!result.ok) throw engineFailure(result);
    appendAudit(ctx.root, { actor: ctx.by, role: ctx.role, source: "cli", folder: entry.folder, action: "exported allocation workbook", outcome: "applied" });
    return { ok: true, ...result.data, lines: [`Wrote ${result.data.xlsx}`] };
  }
  throw new CliError(EXIT.usage, "Usage: eaf alloc show|preview <xlsx>|import <xlsx>|export");
}

function verbGroup(ctx) {
  const action = text(ctx.positional[1]) || "show";
  assertKnownFlags(ctx.flags, ["file", "id"], `group ${action}`);
  requireRoot(ctx);
  const listed = runEngine(ctx.root, ["list-groups"]);
  if (!listed.ok) throw engineFailure(listed);
  const groups = Array.isArray(listed.data) ? listed.data : [];
  if (action === "show") {
    const id = text(ctx.positional[2]) || stringFlag(ctx.flags, "id");
    const chosen = id ? groups.filter((g) => g.id === id) : groups;
    if (id && !chosen.length) throw new CliError(EXIT.notfound, `No group ${id}.`);
    return { ok: true, count: chosen.length, groups: chosen, lines: chosen.map((g) => `${g.id} · ${g.name}`) };
  }
  if (action === "save") {
    const parsed = JSON.parse(readFileSync(resolve(requiredFlag(ctx.flags, "file")), "utf8"));
    const record = isPlainObject(parsed.record) ? parsed.record : parsed;
    if (ctx.dryRun) return { ok: true, dryRun: true, would: { id: record.id } };
    const result = runEngine(ctx.root, ["save-group"], { input: { record, actor: ctx.by, expectedRevision: ctx.rev || parsed.expectedRevision || null } });
    if (!result.ok) throw engineFailure(result);
    return { ok: true, ...result.data, lines: [`Saved group ${result.data.id || record.id}`] };
  }
  if (action === "consolidate") {
    const payload = JSON.parse(readFileSync(resolve(requiredFlag(ctx.flags, "file")), "utf8"));
    if (ctx.dryRun) return { ok: true, dryRun: true };
    const result = runEngine(ctx.root, ["consolidate-group"], { input: payload });
    if (!result.ok) throw engineFailure(result);
    return { ok: true, ...result.data, lines: [`Consolidation prepared: ${result.data.lines} lines · balanced ${result.data.balanced}`] };
  }
  throw new CliError(EXIT.usage, "Usage: eaf group show|save --file|consolidate --file");
}

function verbHistory(ctx) {
  const action = text(ctx.positional[1]) || "list";
  // Fixed: added "actor" to allowlist.
  assertKnownFlags(
    ctx.flags,
    ["actor", "action", "summary", "phase", "section", "decisions", "sources", "checks", "output", "evidence-status", "notes", "limit"],
    `history ${action}`,
  );
  const entry = target(ctx, ctx.folderFlag);
  if (action === "log") {
    const argv = [
      "log-history", "--folder", entry.folder,
      "--actor", stringFlag(ctx.flags, "actor") || ctx.by,
      "--action", requiredFlag(ctx.flags, "action"),
      "--summary", requiredFlag(ctx.flags, "summary"),
      "--phase", stringFlag(ctx.flags, "phase") || "00 - Governance & Setup",
      "--section", stringFlag(ctx.flags, "section") || "Engagement",
      "--evidence-status", stringFlag(ctx.flags, "evidence-status") || "Attempted",
      "--output", stringFlag(ctx.flags, "output") || "",
      "--notes", stringFlag(ctx.flags, "notes") || "",
    ];
    for (const name of ["decisions", "sources", "checks"]) {
      const values = list(stringFlag(ctx.flags, name));
      if (values.length) argv.push(`--${name}`, ...values);
    }
    if (ctx.dryRun) return { ok: true, dryRun: true, would: argv };
    const result = runEngine(ctx.root, argv);
    if (!result.ok) throw engineFailure(result);
    return { ok: true, entry: result.data, lines: [`Logged ${result.data.id} · ${result.data.action}`] };
  }
  if (action === "list") {
    const engagement = readEngagement(ctx, entry);
    const limit = Number(stringFlag(ctx.flags, "limit") || 20);
    const rows = (engagement.history || []).slice(-Math.max(1, limit)).reverse();
    return { ok: true, count: (engagement.history || []).length, rows, lines: rows.map((r) => `${r.id} · ${r.timestamp} · ${r.actor} · ${r.action}`) };
  }
  if (action === "export") {
    if (ctx.dryRun) return { ok: true, dryRun: true };
    const result = runEngine(ctx.root, ["export-history", "--folder", entry.folder]);
    if (!result.ok) throw engineFailure(result);
    return { ok: true, ...result.data, lines: [`Wrote ${result.data.md}`, `Wrote ${result.data.csv}`] };
  }
  throw new CliError(EXIT.usage, "Usage: eaf history log|list|export");
}

const REVIEW_ACTIONS = {
  prepare: "prepared", raise: "raise", check: "check", clear: "clear",
  reviewed: "reviewed", final: "final", reopen: "reopen",
};

function verbReview(ctx) {
  const action = text(ctx.positional[1]) || "list";
  assertKnownFlags(ctx.flags, ["reference", "item", "result", "check-ref", "title", "severity", "point"], `review ${action}`);
  const entry = target(ctx, ctx.folderFlag);
  const engagement = readEngagement(ctx, entry);
  if (action === "list") {
    const review = engagement.review || {};
    return {
      ok: true,
      status: engagement.status,
      stale: Boolean(engagement.reviewStale),
      review,
      lines: [`Review: ${review.prepared ? "prepared" : "not prepared"} · ${review.reviewed ? "reviewed" : "not reviewed"} · ${review.final ? "signed off" : "not signed off"}`],
    };
  }
  const engineAction = REVIEW_ACTIONS[action];
  if (!engineAction) throw new CliError(EXIT.usage, "Usage: eaf review prepare|raise|check|clear|reviewed|final|reopen|list");
  const extra = { reference: requiredFlag(ctx.flags, "reference"), reviewEventId: engagement.reviewEventId || "" };
  if (engagement.reviewGeneration !== undefined) extra.reviewGeneration = engagement.reviewGeneration;
  const explicitBy = stringFlag(ctx.flags, "by");
  if (explicitBy) extra.requestedBy = explicitBy;
  if (engineAction === "raise") {
    extra.title = requiredFlag(ctx.flags, "title");
    extra.severity = stringFlag(ctx.flags, "severity") || "Advisory";
  }
  if (engineAction === "check") {
    extra.item = requiredFlag(ctx.flags, "item");
    extra.result = requiredFlag(ctx.flags, "result");
    if (stringFlag(ctx.flags, "check-ref")) extra.checkRef = stringFlag(ctx.flags, "check-ref");
  }
  if (engineAction === "clear") {
    extra.item = text(ctx.positional[2]) || stringFlag(ctx.flags, "point") || stringFlag(ctx.flags, "item");
    if (!extra.item) throw new CliError(EXIT.usage, "Name the review point to clear: review clear <RP-id>");
  }
  if (["reviewed", "final", "reopen"].includes(engineAction) && !ctx.approvalSource) {
    throw new CliError(EXIT.role, `${action} needs --approval-source.`, "role");
  }
  const result = mutate(ctx, entry, { _engagement: engagement, action: engineAction, extra, summary: `review ${action}` });
  return { ...result, lines: result.dryRun ? [`Would record review ${action}`] : [`Recorded review ${action}`, `Revision ${result.rev}`] };
}

/**
 * Fixed: reads action from ctx.positional[0] when invoked as `eaf seal|unseal|verify`,
 * and permits read-only `eaf verify` WITHOUT --approval-source.
 */
function verbSeal(ctx) {
  const topVerb = text(ctx.positional[0]).toLowerCase();
  const action = (topVerb === "unseal" || topVerb === "verify")
    ? topVerb
    : (text(ctx.positional[1]).toLowerCase() || (topVerb === "seal" ? "seal" : "status"));
  assertKnownFlags(ctx.flags, ["reason", "folder", "acknowledge-divergence"], `seal ${action}`);
  const entry = target(ctx, ctx.folderFlag);

  if (action === "status") {
    const engagement = readEngagement(ctx, entry);
    return {
      ok: true,
      sealed: Boolean(engagement.sealed),
      sealedAt: engagement.sealedAt || "",
      manifest: engagement.sealManifest || "",
      verifiedAt: engagement.archiveVerifiedAt || "",
      rev: engagement.revision,
      lines: [`${engagement.sealed ? "Sealed" : "Not sealed"}${engagement.sealedAt ? ` · ${engagement.sealedAt}` : ""}`],
    };
  }
  if (action === "verify") {
    const result = runEngine(ctx.root, ["verify-archive", "--folder", entry.folder]);
    if (!result.ok) throw engineFailure(result);
    return {
      ok: true,
      ...result.data,
      lines: [`Archive ${result.data.status}: ${result.data.files} files at revision ${result.data.revision}`],
    };
  }
  if (action !== "seal" && action !== "unseal") {
    throw new CliError(EXIT.usage, "Usage: eaf seal|unseal --approval-source <ref> | verify | seal status");
  }
  if (!ctx.approvalSource) {
    throw new CliError(EXIT.role, `${action} needs --approval-source; the approval must be recorded outside the app.`, "role");
  }
  if (ctx.dryRun) {
    return { ok: true, dryRun: true, note: `Dry run: the engagement was not ${action}ed.` };
  }
  const argv = action === "seal"
    ? ["seal", "--folder", entry.folder, "--reason", stringFlag(ctx.flags, "reason") || "Final sign-off", "--approval-source", ctx.approvalSource]
    : ["unseal", "--folder", entry.folder, "--reason", requiredFlag(ctx.flags, "reason"), "--approval-source", ctx.approvalSource,
      ...(boolFlag(ctx.flags, "acknowledge-divergence") ? ["--acknowledge-divergence"] : [])];
  const result = runEngine(ctx.root, argv);
  if (!result.ok) throw engineFailure(result);
  appendAudit(ctx.root, {
    actor: ctx.by, role: ctx.role, source: "cli", approvalSource: ctx.approvalSource,
    folder: entry.folder, commandId: result.data.id || "", action: `${action}ed the engagement`,
    revAfter: result.data.revision || "", outcome: "applied",
  });
  return { ok: true, action, commandId: result.data.id, rev: result.data.revision || null, lines: [`${action === "seal" ? "Sealed" : "Unsealed"} ${entry.folder}`] };
}

function verbRequest(ctx) {
  const action = text(ctx.positional[1]) || "list";
  assertKnownFlags(
    ctx.flags,
    ["id", "section", "risk-id", "title", "kind", "owner", "due-date", "version", "status",
      "outstanding", "alternative-work", "alternative-evidence-ref", "escalated", "file",
      "received-file-ref", "received-file-sha256", "received-file-name", "received-at"],
    `request ${action}`,
  );
  const entry = target(ctx, ctx.folderFlag);
  const engagement = readEngagement(ctx, entry);
  const existing = Array.isArray(engagement.evidenceRequests) ? engagement.evidenceRequests : [];
  if (action === "list") {
    return { ok: true, count: existing.length, requests: existing, lines: existing.map((r) => `${r.id} · ${r.status} · ${r.title}`) };
  }
  if (action === "sync") {
    const rows = readRowsFile(requiredFlag(ctx.flags, "file"));
    const result = mutate(ctx, entry, { _engagement: engagement, action: "requests", extra: { requests: rows, actor: ctx.by }, summary: `saved ${rows.length} requests` });
    return { ...result, count: rows.length, lines: [`Saved ${rows.length} evidence request(s)`] };
  }
  if (action === "add" || action === "update") {
    const id = stringFlag(ctx.flags, "id") || (action === "add" ? nextId("REQ", existing) : "");
    if (!id) throw new CliError(EXIT.usage, "Provide --id for eaf request update.");
    const prior = existing.find((item) => item.id === id) || {};
    if (action === "update" && !prior.id) throw new CliError(EXIT.notfound, `No evidence request ${id}.`);
    const reqObj = {
      ...prior,
      id,
      section: stringFlag(ctx.flags, "section") ?? prior.section ?? "",
      riskId: stringFlag(ctx.flags, "risk-id") ?? prior.riskId ?? "",
      title: stringFlag(ctx.flags, "title") ?? prior.title ?? "",
      kind: stringFlag(ctx.flags, "kind") ?? prior.kind ?? "Request",
      owner: stringFlag(ctx.flags, "owner") ?? prior.owner ?? "",
      dueDate: stringFlag(ctx.flags, "due-date") ?? prior.dueDate ?? "",
      version: ctx.flags.version !== undefined ? Number(ctx.flags.version) : (prior.version || 1),
      status: stringFlag(ctx.flags, "status") ?? prior.status ?? "Open",
      escalated: ctx.flags.escalated !== undefined ? boolFlag(ctx.flags, "escalated") : Boolean(prior.escalated),
    };
    if (!reqObj.title) throw new CliError(EXIT.usage, "Provide --title for the evidence request.");
    const result = mutate(ctx, entry, { _engagement: engagement, action: "requests", extra: { request: reqObj, actor: ctx.by }, summary: `${action} request ${id}` });
    return { ...result, request: reqObj, lines: [`Saved evidence request ${id}`] };
  }
  throw new CliError(EXIT.usage, "Usage: eaf request list|add|update|sync");
}

function verbEvidence(ctx) {
  const action = text(ctx.positional[1]) || "list";
  assertKnownFlags(ctx.flags, ["scan", "ref", "file", "section", "type", "note"], `evidence ${action}`);
  const entry = target(ctx, ctx.folderFlag);
  if (action === "list") {
    const engagement = readEngagement(ctx, entry);
    const rows = Array.isArray(engagement.evidence) ? engagement.evidence : [];
    return { ok: true, count: rows.length, entries: rows, lines: rows.map((r) => `${r.ref} · ${r.file}`) };
  }
  if (action === "index") {
    const explicit = stringFlag(ctx.flags, "file");
    const payload = { folder: entry.folder, actor: ctx.by, section: stringFlag(ctx.flags, "section") || "", scan: !explicit };
    if (explicit) {
      payload.entries = [{
        ref: stringFlag(ctx.flags, "ref") || basename(explicit, extname(explicit)),
        file: relative(join(ctx.root, entry.folder), resolve(explicit)).replace(/\\/g, "/"),
        section: payload.section,
        type: stringFlag(ctx.flags, "type") || "",
        note: stringFlag(ctx.flags, "note") || "",
      }];
    }
    if (ctx.dryRun) return { ok: true, dryRun: true, would: payload };
    const result = runEngine(ctx.root, ["index-evidence"], { input: payload });
    if (!result.ok) throw engineFailure(result);
    return { ok: true, ...result.data, lines: [`Indexed ${result.data.indexed}, skipped ${result.data.skipped}, total ${result.data.total}`,
      ...(result.data.refused || []).map((row) => `Not listed: ${row.file}. ${row.reason}`)] };
  }
  throw new CliError(EXIT.usage, "Usage: eaf evidence index [--scan|--file] | list");
}

function verbFile(ctx) {
  const action = text(ctx.positional[1]) || "list";
  assertKnownFlags(ctx.flags, ["section", "type", "out"], `file ${action}`);
  const entry = target(ctx, ctx.folderFlag);
  const engagement = readEngagement(ctx, entry);
  const rows = Array.isArray(engagement.evidence) ? engagement.evidence : [];
  if (action === "list") {
    return { ok: true, count: rows.length, entries: rows, lines: rows.map((r) => `${r.ref} · ${r.file} · ${r.bytes} bytes`) };
  }
  if (action === "put") {
    const ref = text(ctx.positional[2]);
    const file = text(ctx.positional[3]);
    if (!ref || !file) throw new CliError(EXIT.usage, "Usage: eaf file put <ref> <path>");
    if (ctx.dryRun) return { ok: true, dryRun: true, would: { ref, file: resolve(file) } };
    const result = runEngine(ctx.root, [
      "put-file", "--folder", entry.folder, "--source", resolve(file), "--ref", ref,
      "--section", stringFlag(ctx.flags, "section") || "", "--type", stringFlag(ctx.flags, "type") || "", "--actor", ctx.by,
    ]);
    if (!result.ok) throw engineFailure(result);
    return { ok: true, entry: result.data.entry, rev: result.data.revision, lines: [`Added ${result.data.entry.ref}`] };
  }
  if (action === "get") {
    const ref = text(ctx.positional[2]);
    const row = rows.find((item) => item.ref === ref);
    if (!row) throw new CliError(EXIT.notfound, `No evidence ${ref}.`);
    const absolute = join(ctx.root, entry.folder, row.file);
    if (!isFile(absolute)) throw new CliError(EXIT.notfound, `Missing file: ${absolute}`);
    const actual = sha256File(absolute);
    const outDir = stringFlag(ctx.flags, "out");
    let copied = null;
    if (outDir) {
      mkdirSync(resolve(outDir), { recursive: true });
      copied = join(resolve(outDir), basename(absolute));
      copyFileSync(absolute, copied);
    }
    return { ok: actual === row.sha256, path: absolute, bytes: statSync(absolute).size, sha256: actual, indexedSha256: row.sha256, copied, lines: [`${row.ref} · ${absolute}`] };
  }
  throw new CliError(EXIT.usage, "Usage: eaf file put|get|list");
}

async function verbExport(ctx) {
  const what = text(ctx.positional[1]);
  const allowedFlags = what === "wp-xlsx" ? ["section", "out", "template"] : (what === "letter" ? ["kind", "item", "out"] : ["client-request", "file-papers"].includes(what) ? ["out"] : []);
  assertKnownFlags(ctx.flags, allowedFlags, `export ${what}`);
  const entry = target(ctx, ctx.folderFlag);
  if (ctx.dryRun) return { ok: true, dryRun: true };
  if (what === "history-md" || what === "history-csv") {
    const result = runEngine(ctx.root, ["export-history", "--folder", entry.folder]);
    if (!result.ok) throw engineFailure(result);
    return { ok: true, ...result.data, lines: [`Wrote ${what === "history-md" ? result.data.md : result.data.csv}`] };
  }
  if (what === "alloc-xlsx") return verbAlloc({ ...ctx, positional: ["alloc", "export"] });
  if (what === "closeout-pack") {
    const result = runEngine(ctx.root, ["export-closeout", "--folder", entry.folder]);
    if (!result.ok) throw engineFailure(result);
    return { ok: true, ...result.data, lines: [`Wrote ${result.data.path}`] };
  }
  if (what === "wp-xlsx") {
    const args = ["export-wp", "--folder", entry.folder, "--section", requiredFlag(ctx.flags, "section"), "--context", "-"];
    if (stringFlag(ctx.flags, "out")) args.push("--out", resolve(stringFlag(ctx.flags, "out")));
    if (boolFlag(ctx.flags, "template")) args.push("--template");
    const bridge = await loadAreaBridge();
    const input = bridge.buildExportContext(readEngagement(ctx, entry), requiredFlag(ctx.flags, "section"));
    const result = runEngine(ctx.root, args, { input });
    if (!result.ok) throw engineFailure(result);
    return { ok: true, ...result.data, lines: [`Wrote ${result.data.path}`] };
  }
  if (what === "client-request") {
    const args = ["export-client-request", "--folder", entry.folder];
    if (stringFlag(ctx.flags, "out")) args.push("--out", resolve(stringFlag(ctx.flags, "out")));
    const result = runEngine(ctx.root, args);
    if (!result.ok) throw engineFailure(result);
    return { ok: true, ...result.data, lines: [`Wrote ${result.data.path}`] };
  }
  if (what === "letter" || what === "file-papers") {
    const letter = what === "letter";
    const args = [letter ? "export-letter" : "export-file-papers", "--folder", entry.folder];
    if (letter) args.push("--kind", requiredFlag(ctx.flags, "kind"), "--item", stringFlag(ctx.flags, "item") || "");
    else args.push("--context", "-");
    if (stringFlag(ctx.flags, "out")) args.push("--out", resolve(stringFlag(ctx.flags, "out")));
    const result = runEngine(ctx.root, args, letter ? {} : { input: (await loadAreaBridge()).buildFileContext() });
    if (!result.ok) throw engineFailure(result);
    return { ok: true, ...result.data, lines: [`Wrote ${result.data.path}`, ...(letter ? [`Draft only: ${result.data.toComplete.length} item(s) left to complete, and a person has to read and sign it`] : [])] };
  }
  throw new CliError(EXIT.usage, "Usage: eaf export history-md|history-csv|alloc-xlsx|closeout-pack|wp-xlsx|client-request|file-papers|letter --kind <kind> [--item <matter>]");
}

function verbImport(ctx) {
  const what = text(ctx.positional[1]);
  assertKnownFlags(ctx.flags, ["engagement", "file", "period", "currency", "mapping-version", "amount-format", "commit", "preview"], "import");
  if (!["tb", "gl", "py", "subledger"].includes(what)) {
    throw new CliError(EXIT.usage, "Usage: eaf import <tb|gl|py|subledger> <file> [--period ...] [--amount-format auto|decimal-point|decimal-comma] [--commit]");
  }
  const file = text(ctx.positional[2]) || requiredFlag(ctx.flags, "file");
  requireRoot(ctx);
  const folder = ctx.folderFlag ? target(ctx, ctx.folderFlag).folder : "";
  const commit = !ctx.dryRun && boolFlag(ctx.flags, "commit");
  const result = runEngine(ctx.root, ["stage-import"], {
    input: {
      folder,
      source: resolve(file),
      kind: what,
      period: stringFlag(ctx.flags, "period") || "",
      currency: stringFlag(ctx.flags, "currency") || "USD",
      mappingVersion: stringFlag(ctx.flags, "mapping-version") || "v1",
      amountFormat: stringFlag(ctx.flags, "amount-format") || "auto",
      commit,
    },
  });
  if (!result.ok) throw engineFailure(result);
  return {
    ...result.data,
    lines: [`${result.data.committed ? "Committed" : "Validated"} ${what.toUpperCase()} import: ${result.data.rowCount} row(s)`, ...(result.data.warnings || [])],
  };
}

function verbAuditLog(ctx) {
  assertKnownFlags(ctx.flags, ["since", "actor", "limit"], "audit");
  requireRoot(ctx);
  const rows = readAudit(ctx.root, {
    since: stringFlag(ctx.flags, "since") || undefined,
    actor: stringFlag(ctx.flags, "actor") || undefined,
    limit: Number(stringFlag(ctx.flags, "limit") || 200),
  });
  return {
    ok: true,
    count: rows.length,
    rows,
    lines: rows.map((r) => `${r.at} · ${r.actor} · ${r.role || ""} · ${r.source || ""} · ${r.action}`),
  };
}

async function verbHealth(ctx) {
  assertKnownFlags(ctx.flags, [], "health");
  const python = probePython();
  const rootPresent = isDirectory(ctx.root);
  const entries = rootPresent ? scanEngagements(ctx.root) : [];
  let server = { running: false, url: `http://127.0.0.1:${ctx.workspace.port}/`, version: null };
  try {
    const response = await fetch(`${server.url}api/health`, { signal: AbortSignal.timeout(900) });
    if (response.ok) {
      const payload = await response.json();
      server = { running: true, url: server.url, version: payload.version || null };
    }
  } catch {
    server.running = false;
  }
  const ok = Number(process.versions.node.split(".")[0]) >= 22 && python.ok && rootPresent;
  return {
    ok,
    cli: VERSION,
    node: process.versions.node,
    python: python.version,
    openpyxl: python.openpyxl,
    dataRoot: ctx.root,
    dataRootSource: ctx.workspace.source,
    engagements: entries.filter((e) => e.hasProfile).length,
    server,
    lines: [
      `CLI ${VERSION} · Node ${process.versions.node} · Python ${python.version || "?"} · openpyxl ${python.openpyxl || "?"}`,
      `Data root ${ctx.root} (${ctx.workspace.source}) · Server ${server.running ? `running at ${server.url}` : "not running"}`,
    ],
  };
}

function verbRollForward(ctx) {
  assertKnownFlags(ctx.flags, ["fy", "new-fy", "year-end", "new-year-end"], "roll-forward");
  const entry = target(ctx, ctx.positional[1]);
  const newFy = stringFlag(ctx.flags, "new-fy") || stringFlag(ctx.flags, "fy") || text(ctx.positional[2]);
  if (!newFy) throw new CliError(EXIT.usage, "--new-fy <YYYY> is required for roll-forward.");
  const newYearEnd = stringFlag(ctx.flags, "new-year-end") || stringFlag(ctx.flags, "year-end") || "";
  if (ctx.dryRun) return { ok: true, dryRun: true, would: { source: entry.folder, newFy, newYearEnd } };
  const argv = ["roll-forward", "--folder", entry.folder, "--new-fy", newFy];
  if (newYearEnd) argv.push("--new-year-end", newYearEnd);
  const result = runEngine(ctx.root, argv);
  if (!result.ok) throw engineFailure(result);
  return { ok: true, ...result.data, lines: [`Rolled forward ${entry.folder} -> ${result.data.folderName}`] };
}

function verbOpen(ctx) {
  assertKnownFlags(ctx.flags, ["launch"], "open");
  const entry = target(ctx, ctx.positional[1]);
  const url = `http://127.0.0.1:${ctx.workspace.port}/`;
  return { ok: true, folder: entry.folder, path: entry.path, url, lines: [`${entry.folder}`, `  ${entry.path}`, `  open ${url}`] };
}

/* ----------------------------------------------------------------- dispatch */

const EXIT_CODE_NAME = {
  1: "usage", 2: "validation", 3: "revision", 4: "locked", 5: "notfound", 6: "role", 7: "engine",
};

const VERBS = {
  doctor: () => verbDoctor,
  sync: () => verbSync,
  workflow: () => verbWorkflow,
  readiness: () => verbReadiness,
  area: () => verbArea,
  areas: () => verbArea,
  wp: () => verbWp,
  planning: () => verbPlanning,
  completion: () => verbCompletion,
  checkpoint: () => verbCheckpoint,
  checkpoints: () => verbCheckpoint,
  agent: () => verbAgent,
  demo: () => verbDemo,
  list: () => verbList,
  ls: () => verbList,
  show: () => verbShow,
  new: () => verbNew,
  "roll-forward": () => verbRollForward,
  open: () => verbOpen,
  pref: () => verbPref,
  preferences: () => verbPref,
  set: () => verbSet,
  materiality: () => verbMateriality,
  section: () => verbSection,
  sections: () => verbSection,
  recon: () => verbRecon,
  sample: () => verbSample,
  exception: () => verbException,
  exceptions: () => verbException,
  journal: () => verbJournal,
  journals: () => verbJournal,
  alloc: () => verbAlloc,
  allocation: () => verbAlloc,
  group: () => verbGroup,
  history: () => verbHistory,
  review: () => verbReview,
  seal: () => verbSeal,
  unseal: () => verbSeal,
  verify: () => verbSeal,
  evidence: () => verbEvidence,
  request: () => verbRequest,
  requests: () => verbRequest,
  file: () => verbFile,
  export: () => verbExport,
  import: () => verbImport,
  audit: () => verbAuditLog,
  health: () => verbHealth,
};

function helpText() {
  return `usage: eaf [global flags] <command> [subcommand] [options]

External Auditor Framework CLI ${VERSION} — headless front door for External Auditor Framework.

global flags:
  --root|--data <dir>     data root (default: $EAF_DATA, $EAF_ROOT, workspace.json, ./data)
  --engagement <id|folder>  target engagement
  --json                  JSON output on stdout
  --dry-run               preview without writing
  --by <actor>            acting user/agent name
  --role <role>           preparer | reviewer | partner
  --rev <revision>        expected revision (stale exits 3)
  --approval-source <ref> approval reference for reviewer/partner actions
  --help                  this help text

commands:
  doctor | health | sync | demo init
  list | show | new | roll-forward | open | pref get|set | set <field>
  workflow | readiness
  area list|show|schema|calc | wp get|set
  planning show|set | completion show|set | materiality set
  section add|set|list|fill | recon sync|accounts|list | sample select|reperform|migrate|list
  exception raise|clear|list | journal propose|list | alloc show|preview|import|export
  group show|save|consolidate | history log|list|export
  review prepare|raise|check|clear|reviewed|final|reopen|list
  seal|unseal --approval-source <ref> | verify | seal status
  checkpoint list|request|decide | agent start|log|status|pause|resume
  evidence index|list | request list|add|update|sync | file put|get|list
  export history-md|history-csv|alloc-xlsx|closeout-pack|wp-xlsx|client-request|file-papers
  export letter --kind <kind> [--item <matter>]   Draft a letter or report in Word
  import <tb|gl|py|subledger> <file> [--commit]
  audit --since <iso> --actor <name>
  mcp [--root <dir>]      launch stdio MCP JSON-RPC 2.0 server
`;
}

export async function runCli(argv) {
  let ctx = null;
  try {
    const { positional, flags } = parseArgs(argv);
    const command = positional[0];
    if (boolFlag(flags, "help") || !command || command === "help") {
      return {
        code: command || boolFlag(flags, "help") ? EXIT.ok : EXIT.usage,
        stdout: helpText(),
        stderr: "",
      };
    }
    if (command === "mcp") {
      const rootOverride = stringFlag(flags, "root") || stringFlag(flags, "data") || null;
      startStdioMcpServer({ root: rootOverride, installDir: INSTALL_DIR });
      return { code: EXIT.ok, stdout: "", stderr: "" };
    }
    const factory = VERBS[command];
    if (!factory) {
      throw new CliError(EXIT.usage, `Unknown command "${command}". Run eaf --help.`);
    }
    ctx = makeContext(positional, flags);
    const result = await factory()(ctx);
    if (!result) throw new CliError(EXIT.usage, `${command} did nothing. Run eaf --help.`);
    return { code: EXIT.ok, stdout: formatResult(ctx, result), stderr: "" };
  } catch (error) {
    const failure = error instanceof CliError ? error : null;
    if (ctx && ctx.json) {
      return {
        code: failure ? failure.exit : EXIT.engine,
        stdout: "",
        stderr: `${JSON.stringify({
          ok: false,
          exit: failure ? failure.exit : EXIT.engine,
          code: failure ? failure.code || EXIT_CODE_NAME[failure.exit] || "" : "engine",
          error: failure ? failure.message : String(error && error.message ? error.message : error),
        })}\n`,
      };
    }
    const message = failure ? failure.message : `unexpected error: ${error && error.stack ? error.stack : error}`;
    return { code: failure ? failure.exit : EXIT.engine, stdout: "", stderr: `eaf: ${message}\n` };
  }
}

export async function main(argv) {
  const { positional, flags } = parseArgs(argv);
  if (positional[0] === "mcp" && !boolFlag(flags, "help")) {
    const rootOverride = stringFlag(flags, "root") || stringFlag(flags, "data") || null;
    startStdioMcpServer({ root: rootOverride, installDir: INSTALL_DIR });
    return EXIT.ok;
  }
  const result = await runCli(argv);
  if (result.stdout) process.stdout.write(result.stdout);
  if (result.stderr) process.stderr.write(result.stderr);
  return result.code;
}

const invokedDirectly = isInvokedDirectly(import.meta.url);

if (invokedDirectly) {
  main(process.argv.slice(2)).then((code) => {
    process.exitCode = code;
  }).catch((error) => {
    process.stderr.write(`eaf: ${error && error.stack ? error.stack : error}\n`);
    process.exitCode = EXIT.engine;
  });
}
