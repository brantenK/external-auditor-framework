#!/usr/bin/env node
/**
 * tools/mcp-server.mjs - Zero-dependency MCP (JSON-RPC 2.0) server for External Auditor Framework.
 *
 * Supports:
 *   - stdio transport: node tools/mcp-server.mjs [--root <dir>]
 *   - HTTP transport:  export handleHttpMcp(req, res, ctx) mounted at POST /mcp
 *
 * Security / Audit Guardrails:
 *   - STRICTLY enforces the "preparer" role on all agent mutations.
 *   - Refuses reviewer/partner sign-off, checkpoint decision, seal, and unseal.
 *   - Logs tool activity to tools/agent-hub.mjs and surfaces pauseRequested: true
 *     whenever a human clicks Pause in the live UI.
 *
 * Node 22, zero npm dependencies.
 */
import { randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import readline from "node:readline";
import { fileURLToPath } from "node:url";

import { isInvokedDirectly } from "./entrypoint.mjs";

import {
  CHECKPOINT_TYPES,
  completeAgentRun,
  getAgentRun,
  isPauseRequested,
  listCheckpoints,
  listPendingCheckpoints,
  logAgentEvent,
  requestCheckpoint,
  startAgentRun,
} from "./agent-hub.mjs";
import {
  appendAudit,
  excelLocks,
  findEngagement,
  fullEngagement,
  handleCommand,
  parseEngineJson,
  readJsonSafe,
  readLive,
  resolveWorkspace,
  runEngine,
  summaries,
  syncAll,
  withFileLock,
} from "./command.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const RELEASE_DIR = path.resolve(HERE, "..");
// 750.40 expense-class vouching support for AI agents.
//
// Mirrors the browser derivation in app.js (wpSyncExpenseClasses): one class per
// 750 lead-sheet account (750.40-A, -B, ...), selected 750 samples loaded into
// the class of their GL account (matched through sourceRow), imported GL lines
// as the fallback for an account without a selected sample. Existing classes,
// captured document fields and work-done checks are preserved.

const MCP_DOC_FIELDS = ["date", "invoiceNumber", "supplier", "description", "excl", "vat", "incl", "portion", "evidenceRef"];
const MCP_WORK_FIELDS = ["vatCorrect", "casts", "capital", "companyName", "classification", "received", "approvedBy", "period", "answer"];

function mcpNum(value) {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

function mcpRound2(n) {
  return Math.round(n * 100) / 100;
}

function mcpAccountCode(a) {
  if (!a || typeof a !== "object") return "";
  for (const k of ["code", "accountCode", "account", "acct", "accountNumber"]) {
    if (a[k] !== undefined && a[k] !== null && a[k] !== "") return String(a[k]).trim();
  }
  return "";
}

function mcpAccountName(a) {
  if (!a || typeof a !== "object") return "";
  for (const k of ["name", "accountName", "description", "label"]) {
    if (a[k] !== undefined && a[k] !== null && a[k] !== "") return String(a[k]).trim();
  }
  return "";
}

function mcpReadGlLines(folderPath) {
  if (!folderPath) return [];
  const file = path.join(folderPath, "01_Source_Data", "_imports", "gl-batches.json");
  const data = readJsonSafe(file, {});
  const batches = data && Array.isArray(data.batches) ? data.batches : [];
  const lines = [];
  for (const batch of batches) {
    const sourceName = String((batch && batch.sourceName) || "").trim();
    for (const row of (batch && batch.rows) || []) {
      if (!row || typeof row !== "object") continue;
      const sourceRow = String(row.sourceRow || "").trim();
      lines.push({ ...row, sourceRow, sourceName, sourceKey: sourceName ? `${sourceName}:${sourceRow}` : sourceRow });
    }
  }
  return lines;
}

function mcpSourceRowKey(value) {
  const text = String(value == null ? "" : value).trim();
  const idx = text.lastIndexOf(":");
  return idx >= 0 ? text.slice(idx + 1).trim() : text;
}

function mcpFindGlLine(lines, sourceRow) {
  const raw = String(sourceRow == null ? "" : sourceRow).trim();
  if (!raw) return null;
  const exact = lines.find((l) => l.sourceKey === raw);
  if (exact) return exact;
  const key = mcpSourceRowKey(raw);
  const hits = lines.filter((l) => String(l.sourceRow || "") === key);
  if (!hits.length) return null;
  return hits.find((l) => l.sourceName && raw.startsWith(l.sourceName)) || hits[0];
}

function mcpGlAmount(line) {
  if (line.debit !== undefined || line.credit !== undefined) return mcpRound2(mcpNum(line.debit) - mcpNum(line.credit));
  return mcpRound2(mcpNum(line.amount));
}

function mcpLedgerRow(line, extra) {
  const excl = mcpGlAmount(line);
  const vatRaw = [line.vat, line.vatAmount, line.tax].find((v) => v !== undefined && v !== null && v !== "");
  const vat = vatRaw === undefined ? "" : mcpRound2(mcpNum(vatRaw));
  return {
    date: line.date || "",
    glRef: line.reference || "",
    description: line.description || "",
    allocation: String(line.accountCode || ""),
    excl,
    vat,
    incl: vat === "" ? excl : mcpRound2(excl + vat),
    sourceRow: line.sourceKey || line.sourceRow || "",
    ...extra,
  };
}

function mcpClassCodes(cls) {
  if (Array.isArray(cls.accountCodes) && cls.accountCodes.length) return cls.accountCodes.map((c) => String(c).trim());
  if (cls.accountCode) return [String(cls.accountCode).trim()];
  return [];
}

function mcpRowKeys(row) {
  const keys = [];
  if (!row) return keys;
  if (row.id) keys.push(`id:${row.id}`);
  if (row.sampleId) keys.push(`sample:${row.sampleId}`);
  if (row.sourceRow) keys.push(`src:${row.sourceRow}`, `srckey:${mcpSourceRowKey(row.sourceRow)}`);
  return keys;
}

function mcpLetter(index) {
  let n = index;
  let out = "";
  do {
    out = String.fromCharCode(65 + (n % 26)) + out;
    n = Math.floor(n / 26) - 1;
  } while (n >= 0);
  return out;
}

function mcpCaptured(obj) {
  return Boolean(obj) && typeof obj === "object" && Object.values(obj).some((v) => v !== "" && v != null);
}

function mcpSyncExpenseClasses(lead, eng, lines) {
  const accounts = [];
  const seen = new Set();
  for (const a of lead.accounts || []) {
    const c = mcpAccountCode(a);
    if (!c || seen.has(c)) continue;
    seen.add(c);
    accounts.push(a);
  }
  if (!Array.isArray(lead.classes)) lead.classes = [];
  const classes = lead.classes;
  const covered = new Set();
  classes.forEach((cls) => mcpClassCodes(cls).forEach((c) => covered.add(c)));
  classes.forEach((cls) => {
    if (mcpClassCodes(cls).length) return;
    const label = String(cls.class || cls.name || "").trim().toLowerCase();
    accounts.forEach((a) => {
      if (label && mcpAccountName(a).toLowerCase() === label) covered.add(mcpAccountCode(a));
    });
  });
  const used = new Set(classes.map((c) => String(c.ref || "")));
  let letter = 0;
  for (const a of accounts) {
    const c = mcpAccountCode(a);
    if (covered.has(c)) continue;
    let ref = `750.40-${mcpLetter(letter)}`;
    while (used.has(ref)) ref = `750.40-${mcpLetter(++letter)}`;
    letter += 1;
    used.add(ref);
    classes.push({ ref, class: mcpAccountName(a) || c, accountCodes: [c], basis: "", rows: [], autoDerived: true });
    covered.add(c);
  }
  const accountSet = new Set(accounts.map(mcpAccountCode));
  const byAccount = new Map();
  for (const sample of eng.samples || []) {
    if (!sample || typeof sample !== "object") continue;
    const sec = String(sample.section || "").trim().toUpperCase();
    const paper = String(sample.paper || "").trim().toUpperCase();
    if (sec !== "750" && !paper.startsWith("750.")) continue;
    let code = "";
    const direct = [sample.accountCode, sample.account, sample.allocation].find((v) => v !== undefined && v !== null && v !== "");
    if (direct !== undefined && accountSet.has(String(direct).trim())) code = String(direct).trim();
    if (!code) {
      const line = mcpFindGlLine(lines, sample.sourceRow);
      if (line && accountSet.has(String(line.accountCode || "").trim())) code = String(line.accountCode).trim();
    }
    if (!code) continue;
    if (!byAccount.has(code)) byAccount.set(code, []);
    byAccount.get(code).push(sample);
  }
  for (const cls of classes) {
    if (!Array.isArray(cls.rows)) cls.rows = [];
    let codes = mcpClassCodes(cls);
    if (!codes.length) {
      const label = String(cls.class || cls.name || "").trim().toLowerCase();
      codes = accounts.filter((a) => label && mcpAccountName(a).toLowerCase() === label).map(mcpAccountCode);
      if (!codes.length) continue;
    }
    const present = new Set();
    cls.rows.forEach((row) => mcpRowKeys(row).forEach((k) => present.add(k)));
    const add = (row) => {
      if (mcpRowKeys(row).some((k) => present.has(k))) return;
      cls.rows.push(row);
      mcpRowKeys(row).forEach((k) => present.add(k));
    };
    const samples = codes.flatMap((c) => byAccount.get(c) || []);
    for (const sample of samples) {
      const line = mcpFindGlLine(lines, sample.sourceRow);
      const extra = { id: `S-${sample.sampleId || sample.sourceRow || ""}`, sampleId: sample.sampleId || "", origin: "sample" };
      let row;
      if (line) {
        row = mcpLedgerRow(line, extra);
      } else {
        const excl = mcpRound2(mcpNum(sample.amount));
        row = { ...extra, date: sample.date || "", glRef: sample.reference || "", description: sample.description || "", allocation: String(sample.accountCode || ""), excl, vat: "", incl: excl, sourceRow: sample.sourceRow || "" };
      }
      if (mcpCaptured(sample.doc)) row.doc = structuredClone(sample.doc);
      if (mcpCaptured(sample.work)) row.work = structuredClone(sample.work);
      add(row);
    }
    const sampleRows = cls.rows.filter((r) => r && r.origin === "sample").length;
    if (!samples.length && !sampleRows && !cls.rows.length) {
      lines.filter((l) => codes.includes(String(l.accountCode || "").trim()))
        .forEach((l) => add(mcpLedgerRow(l, { id: `GL-${l.sourceKey || l.sourceRow || ""}`, origin: "gl" })));
      if (cls.rows.length) cls.rowSource = "gl";
    } else if (samples.length || sampleRows) {
      cls.rowSource = "sample";
    }
    if (cls.autoDerived || !cls.basis) {
      if (cls.rowSource === "sample") {
        const n = samples.length || sampleRows;
        cls.basis = `Selected sample (${n} item${n === 1 ? "" : "s"}) from 03_Sampling`;
      } else if (cls.rowSource === "gl") {
        cls.basis = "Imported general ledger lines for the account";
      }
    }
  }
  return classes;
}

function mcpApplyVouching(lead, eng, updates) {
  const lines = mcpReadGlLines(eng.folderPath);
  mcpSyncExpenseClasses(lead, eng, lines);
  const results = [];
  for (const upd of updates) {
    if (!upd || typeof upd !== "object") throw new Error("Each vouching entry must be an object.");
    const wanted = {
      rowId: String(upd.rowId || "").trim(),
      sampleId: String(upd.sampleId || "").trim(),
      sourceRow: String(upd.sourceRow || "").trim(),
    };
    if (!wanted.rowId && !wanted.sampleId && !wanted.sourceRow) {
      throw new Error("Each vouching entry needs rowId, sampleId or sourceRow to identify the ledger line.");
    }
    let found = null;
    for (const cls of lead.classes || []) {
      if (upd.classRef && String(cls.ref) !== String(upd.classRef)) continue;
      for (const row of cls.rows || []) {
        const hit = (wanted.rowId && String(row.id) === wanted.rowId)
          || (wanted.sampleId && String(row.sampleId || "") === wanted.sampleId)
          || (wanted.sourceRow && (String(row.sourceRow || "") === wanted.sourceRow
            || mcpSourceRowKey(row.sourceRow) === mcpSourceRowKey(wanted.sourceRow)));
        if (hit) {
          found = { cls, row };
          break;
        }
      }
      if (found) break;
    }
    if (!found) {
      throw new Error(`No 750.40 vouching row matches ${JSON.stringify(wanted)}.`);
    }
    const { cls, row } = found;
    if (upd.doc && typeof upd.doc === "object") {
      row.doc = { date: "", invoiceNumber: "", supplier: "", description: "", excl: "", vat: "", incl: "", ...(row.doc || {}) };
      for (const f of MCP_DOC_FIELDS) {
        if (upd.doc[f] === undefined) continue;
        const v = upd.doc[f];
        row.doc[f] = ["excl", "vat", "incl", "portion"].includes(f) ? (v === "" || v === null ? "" : mcpNum(v)) : String(v == null ? "" : v).trim();
      }
      if ((upd.doc.excl !== undefined || upd.doc.vat !== undefined) && upd.doc.incl === undefined
        && row.doc.excl !== "" && row.doc.vat !== "") {
        row.doc.incl = mcpRound2(mcpNum(row.doc.excl) + mcpNum(row.doc.vat));
      }
    }
    if (upd.work && typeof upd.work === "object") {
      row.work = { ...(row.work || {}) };
      for (const f of MCP_WORK_FIELDS) {
        if (upd.work[f] === undefined) continue;
        row.work[f] = String(upd.work[f] == null ? "" : upd.work[f]).trim();
      }
    }
    results.push({ classRef: cls.ref, rowId: row.id, sampleId: row.sampleId || "", doc: row.doc || {}, work: row.work || {} });
  }
  return results;
}

const SERVER_INFO = { name: "external-auditor-mcp", version: "1.2.0" };
/** Latest MCP protocol revision this server implements. */
const PROTOCOL_VERSION = "2025-06-18";
/** Protocol revisions accepted during `initialize` (newest first). */
const SUPPORTED_PROTOCOL_VERSIONS = Object.freeze(["2025-06-18", "2025-03-26", "2024-11-05"]);

/**
 * MCP lifecycle negotiation: echo the client's requested revision when supported,
 * otherwise respond with the latest revision this server supports.
 */
export function negotiateProtocolVersion(requested) {
  const version = typeof requested === "string" ? requested.trim() : "";
  return SUPPORTED_PROTOCOL_VERSIONS.includes(version) ? version : PROTOCOL_VERSION;
}

async function loadAreaBridge() {
  try {
    return await import("./area-bridge.mjs");
  } catch (err) {
    return {
      __error: `area-bridge.mjs is unavailable: ${err && err.message ? err.message : String(err)}`,
    };
  }
}

/** Agents prepare. An opinion on a control, a weakness or a possible irregularity has to be recorded by a person in the app. */
async function refuseAuditorDecisions(kind, before, after) {
  const bridge = await loadAreaBridge();
  if (bridge.__error) throw new Error("The record definitions could not be loaded, so nothing was changed.");
  const changed = bridge.changedDecisions(kind, before, after);
  if (changed.length) {
    throw new Error(`These are the auditor's decisions and can't be set by an agent: ${changed.join(", ")}. Leave them as they are, prepare the facts, and ask the auditor to decide in the app.`);
  }
}

function safeEngagement(paths, idOrFolder) {
  const model = readLive(paths.liveFile);
  const meta = findEngagement(model, idOrFolder);
  if (!meta) {
    throw new Error(`Engagement "${idOrFolder}" not found in workspace.`);
  }
  return { model, meta };
}

function rejectNonPreparerRole(args) {
  if (args && args.role && String(args.role).trim().toLowerCase() !== "preparer") {
    throw Object.assign(
      new Error(`MCP strictly enforces the "preparer" role. Agents cannot execute actions as "${args.role}".`),
      { code: "EROLE" },
    );
  }
}

export function isMutatingToolCall(toolName, args = {}) {
  switch (toolName) {
    case "create_engagement":
    case "rollforward_engagement":
    case "import_dataset":
    case "upload_and_index_evidence":
    case "update_planning":
    case "propose_materiality":
    case "update_schedule":
    case "propose_journal":
    case "update_completion":
      return true;
    case "reconcile_tb_gl":
    case "select_sample":
      return Boolean(args && args.save);
    case "manage_allocation":
      return String(args?.action || "") === "export";
    case "manage_exception":
      return String(args?.action || "") !== "list";
    case "export_and_verify_workbook":
      return String(args?.kind || "") !== "verify-archive";
    default:
      return false;
  }
}

function enforcePauseAndCheckpointGuardrails(paths, toolName, args, agentRunId) {
  if (!isMutatingToolCall(toolName, args)) return;

  if (agentRunId && isPauseRequested(paths, agentRunId)) {
    throw Object.assign(
      new Error(
        `Agent run "${agentRunId}" is paused by a human reviewer. Refusing mutating tool "${toolName}" until resumed.`,
      ),
      {
        code: "EPAUSED",
        details: { pauseRequested: true, agentRunId, tool: toolName },
      },
    );
  }

  if (args && args.engagementId) {
    const model = readLive(paths.liveFile);
    const meta = findEngagement(model, args.engagementId);
    if (meta) {
      const pending = listPendingCheckpoints(paths, meta.folderName);
      if (pending.length > 0) {
        const ids = pending.map((c) => c.id).join(", ");
        throw Object.assign(
          new Error(
            `Engagement "${meta.id}" has ${pending.length} pending human checkpoint(s) (${ids}). Refusing mutating tool "${toolName}" until a human reviewer or partner decides.`,
          ),
          {
            code: "ECHECKPOINT_PENDING",
            details: {
              mustPauseForHuman: true,
              engagementId: meta.id,
              tool: toolName,
              pendingCheckpoints: pending.map((c) => ({
                id: c.id,
                type: c.type,
                title: c.title,
                phase: c.phase,
              })),
            },
          },
        );
      }
    }
  }
}

function throwCommandError(outcome) {
  const err = outcome?.error || {};
  const details = {};
  if (err.rev !== undefined) details.rev = err.rev;
  if (err.syncedAt !== undefined) details.syncedAt = err.syncedAt;
  throw Object.assign(new Error(err.message || "Command refused."), {
    code: err.code || "ECOMMAND",
    ...(Object.keys(details).length ? { details } : {}),
  });
}

function throwEngineError(res, fallbackMsg, meta = null) {
  const parsedErr = parseEngineJson(res.stderr) || parseEngineJson(res.stdout);
  const msg = parsedErr?.message || String(res.stderr || res.stdout || fallbackMsg).trim().split(/\r?\n/)[0];
  const isRevConflict = res.code === 3 || parsedErr?.code === "revision" || /engagement changed|revision/i.test(msg);
  throw Object.assign(new Error(msg), {
    code: isRevConflict ? "EREV" : (parsedErr?.code || "EENGINE"),
    ...(isRevConflict && meta ? { details: { rev: meta.revision } } : {}),
  });
}

async function computeWorkflow(paths, meta) {
  const result = await runEngine(paths, ["--error-format", "json", "workflow-status", "--folder", meta.folderName]);
  if (result.code === 0) {
    const parsed = parseEngineJson(result.stdout);
    if (parsed) return parsed;
  }
  const checkpoints = await listCheckpoints(paths, meta);
  const pendingCheckpoints = checkpoints.filter((c) => c.status === "pending");
  return {
    engagementId: meta.id,
    referenceScheme: meta.referenceScheme || "international",
    currentPhase: "00_setup",
    overallProgressPct: 0,
    phases: [],
    mustPauseForHuman: pendingCheckpoints.length > 0,
    pendingCheckpoints,
    nextActions: [],
    guardrails: [
      "Never fabricate audit evidence.",
      "Never self-approve reviewer or partner gates.",
      "Pause cleanly when pauseRequested is true or a checkpoint is pending.",
    ],
    fallback: true,
    note: String(result.stderr || "").trim().split(/\r?\n/)[0] || "workflow-status engine subcommand unavailable",
  };
}

async function computeReadiness(paths, meta) {
  const result = await runEngine(paths, ["--error-format", "json", "closeout-readiness", "--folder", meta.folderName]);
  if (result.code === 0) {
    const parsed = parseEngineJson(result.stdout);
    if (parsed) return parsed;
  }
  const model = readLive(paths.liveFile);
  const eng = fullEngagement(model, meta.id) || meta;
  const openExceptions = (eng.exceptions || []).filter((e) => e.status === "Open").length;
  return {
    engagementId: meta.id,
    ready: false,
    openExceptions,
    fallback: true,
    blockers: [String(result.stderr || "").trim().split(/\r?\n/)[0] || "closeout-readiness unavailable"],
  };
}

function inside(base, target) {
  const nb = path.resolve(base) + path.sep;
  const nt = path.resolve(target);
  return nt === path.resolve(base) || nt.startsWith(nb);
}

/* ---------------------------------------------------------- 29 MCP Tools */

export const MCP_TOOLS = [
  // ---- Harness & Coordination (7) ----
  {
    name: "start_agent_run",
    description: "Register a new autonomous audit agent run in the live telemetry stream.",
    inputSchema: {
      type: "object",
      properties: {
        agentName: { type: "string", description: "Agent identifier (e.g., Claude Code, Codex, Gemini CLI)." },
        model: { type: "string", description: "Optional model identifier." },
        engagementId: { type: "string", description: "Target engagement ID or folder name." },
        phase: { type: "string", description: "Starting workflow phase (e.g., 00_setup)." },
        summary: { type: "string", description: "Brief description of the planned run." },
        runId: { type: "string", description: "Optional caller-provided run ID." },
      },
      required: ["agentName"],
    },
  },
  {
    name: "log_agent_step",
    description: "Log a live progress step, diff summary, and evidence links to the Agent Live activity stream.",
    inputSchema: {
      type: "object",
      properties: {
        agentRunId: { type: "string" },
        phase: { type: "string" },
        tool: { type: "string" },
        summary: { type: "string" },
        targetRef: { type: "string" },
        beforeSummary: { type: "string" },
        afterSummary: { type: "string" },
        evidenceRefs: { type: "array", items: { type: "string" } },
        durationMs: { type: "number" },
      },
      required: ["agentRunId", "summary"],
    },
  },
  {
    name: "complete_agent_run",
    description: "Mark an active agent run as completed, paused, or failed.",
    inputSchema: {
      type: "object",
      properties: {
        agentRunId: { type: "string" },
        status: { type: "string", enum: ["completed", "paused", "failed", "stopped"] },
        phase: { type: "string" },
        summary: { type: "string" },
      },
      required: ["agentRunId"],
    },
  },
  {
    name: "get_workflow_status",
    description: "Return the deterministic 10-phase ISA audit workflow state machine (00_setup..09_review_seal).",
    inputSchema: {
      type: "object",
      properties: {
        engagementId: { type: "string" },
        agentRunId: { type: "string" },
      },
      required: ["engagementId"],
    },
  },
  {
    name: "get_next_actions",
    description: "Return prioritized next actions, pending HITL checkpoints, and active guardrails for an engagement.",
    inputSchema: {
      type: "object",
      properties: {
        engagementId: { type: "string" },
        agentRunId: { type: "string" },
      },
      required: ["engagementId"],
    },
  },
  {
    name: "request_human_approval",
    description: "Submit a human-in-the-loop (HITL) checkpoint proposal to the Approval Inbox and pause for reviewer/partner decision.",
    inputSchema: {
      type: "object",
      properties: {
        engagementId: { type: "string" },
        type: { type: "string", enum: [...CHECKPOINT_TYPES] },
        phase: { type: "string" },
        title: { type: "string" },
        summary: { type: "string" },
        proposal: { type: "object" },
        evidenceRefs: { type: "array", items: { type: "string" } },
        targetRef: { type: "string" },
        calculatorBadge: { type: "string" },
        agentRunId: { type: "string" },
        actor: { type: "string" },
      },
      required: ["engagementId", "type", "title", "summary"],
    },
  },
  {
    name: "get_checkpoint_status",
    description: "Inspect HITL checkpoint approval statuses for an engagement.",
    inputSchema: {
      type: "object",
      properties: {
        engagementId: { type: "string" },
        checkpointId: { type: "string" },
        status: { type: "string", enum: ["pending", "approved", "approved_with_edits", "rejected"] },
        agentRunId: { type: "string" },
      },
      required: ["engagementId"],
    },
  },

  // ---- Workspace & Data (7) ----
  {
    name: "list_engagements",
    description: "List all audit engagements in the active data root.",
    inputSchema: {
      type: "object",
      properties: { agentRunId: { type: "string" } },
    },
  },
  {
    name: "create_engagement",
    description: "Create a new audit engagement folder with dual reference scheme and jurisdiction profile.",
    inputSchema: {
      type: "object",
      properties: {
        clientName: { type: "string" },
        shortName: { type: "string" },
        fy: { type: "string", description: "4-digit financial year (e.g. 2026 or FY2026)" },
        yearEnd: { type: "string" },
        framework: { type: "string" },
        referenceScheme: { type: "string", enum: ["caseware", "international"] },
        jurisdictionProfile: { type: "string" },
        reviewer: { type: "string" },
        om: { type: ["number", "string"] },
        pm: { type: ["number", "string"] },
        ct: { type: ["number", "string"] },
        agentRunId: { type: "string" },
        actor: { type: "string" },
      },
      required: ["clientName", "shortName", "fy"],
    },
  },
  {
    name: "rollforward_engagement",
    description:
      "Roll forward a prior-year engagement into a brand-new isolated next-year engagement. Preserves client profile, lead-sheet account mappings, scoped sections, and seeds the prior-year final adjusted TB as the PY comparative batch and OB (ISA 510) baseline without modifying the source engagement.",
    inputSchema: {
      type: "object",
      properties: {
        engagementId: { type: "string", description: "Source engagement ID or folder name" },
        newFy: { type: "string", description: "Optional 4-digit financial year (defaults to source FY + 1)" },
        newYearEnd: { type: "string", description: "Optional ISO YYYY-MM-DD year-end (defaults to source year-end + 1 year)" },
        newFolder: { type: "string", description: "Optional target folder name" },
        agentRunId: { type: "string" },
        actor: { type: "string" },
      },
      required: ["engagementId"],
    },
  },
  {
    name: "get_engagement",
    description: "Read the full authoritative engagement record including revision, sections, planning, completion, samples, and exceptions.",
    inputSchema: {
      type: "object",
      properties: {
        engagementId: { type: "string" },
        agentRunId: { type: "string" },
      },
      required: ["engagementId"],
    },
  },
  {
    name: "import_dataset",
    description: "Stage, validate, and optionally commit a TB, GL, PY, or subledger dataset file into an engagement.",
    inputSchema: {
      type: "object",
      properties: {
        engagementId: { type: "string" },
        kind: { type: "string", enum: ["tb", "gl", "py", "subledger"] },
        filePath: { type: "string" },
        period: { type: "string" },
        currency: { type: "string" },
        mappingVersion: { type: "string" },
        amountFormat: {
          type: "string",
          enum: ["auto", "decimal-point", "decimal-comma"],
          description: "How the file writes amounts. Leave out to work it out from the file; the import is refused when it can't tell.",
        },
        commit: { type: "boolean" },
        fillLeadSheets: {
          type: "boolean",
          description: "After a committed TB or PY import, put each trial balance account on a lead sheet by its name and create the sections needed. Accounts whose name doesn't settle it come back as unplaced for you to map with update_schedule.",
        },
        agentRunId: { type: "string" },
      },
      required: ["engagementId", "kind", "filePath"],
    },
  },
  {
    name: "upload_and_index_evidence",
    description: "Copy/write an evidence file into 05_Evidence safely (locked, non-destructive) and auto-index it.",
    inputSchema: {
      type: "object",
      properties: {
        engagementId: { type: "string" },
        ref: { type: "string", description: "Relative file name inside 05_Evidence." },
        sourcePath: { type: "string", description: "Optional local file path to copy." },
        contentBase64: { type: "string", description: "Optional base64 file content." },
        contentText: { type: "string", description: "Optional UTF-8 text content." },
        section: { type: "string" },
        type: { type: "string" },
        note: { type: "string" },
        agentRunId: { type: "string" },
        actor: { type: "string" },
      },
      required: ["engagementId", "ref"],
    },
  },
  {
    name: "list_evidence",
    description: "List indexed evidence files and SHA-256 hashes for an engagement.",
    inputSchema: {
      type: "object",
      properties: {
        engagementId: { type: "string" },
        agentRunId: { type: "string" },
      },
      required: ["engagementId"],
    },
  },

  // ---- Planning, Risk & Recon (4) ----
  {
    name: "update_planning",
    description: "Update engagement planning fields (engagementProfile, riskAssessment, walkthroughs, strategy, etc.) as preparer. planning.accountExclusions records trial balance accounts deliberately left out of every section: [{accountCode, reason}]. " +
      "planning.serviceOrganisations and the test fields on walkthroughs (testPerformed, testPeriod, population, sampleSize, itemsTested, testEvidenceRef) can be prepared; the conclusion and testResult are the auditor's to record.",
    inputSchema: {
      type: "object",
      properties: {
        engagementId: { type: "string" },
        expectedRev: { type: "string" },
        planning: { type: "object" },
        actor: { type: "string" },
        agentRunId: { type: "string" },
      },
      required: ["engagementId", "expectedRev", "planning"],
    },
  },
  {
    name: "propose_materiality",
    description: "Save draft materiality figures and submit a materiality_proposal HITL checkpoint for human confirmation.",
    inputSchema: {
      type: "object",
      properties: {
        engagementId: { type: "string" },
        om: { type: ["number", "string"] },
        pm: { type: ["number", "string"] },
        ct: { type: ["number", "string"] },
        benchmark: { type: "string", description: "Materiality benchmark label, e.g. Profit before tax or Revenue." },
        basis: { type: "string", description: "Alias for benchmark." },
        benchmarkAmount: { type: ["number", "string"] },
        pct: { type: ["number", "string"] },
        preliminary: { type: "boolean" },
        rationale: { type: "string" },
        expectedRev: { type: "string" },
        createCheckpoint: { type: "boolean" },
        actor: { type: "string" },
        agentRunId: { type: "string" },
      },
      required: ["engagementId", "expectedRev", "om", "pm", "ct"],
    },
  },
  {
    name: "reconcile_tb_gl",
    description: "Run TB-to-GL account reconciliation and optionally persist results.",
    inputSchema: {
      type: "object",
      properties: {
        engagementId: { type: "string" },
        tbRows: { type: "array", items: { type: "object" } },
        glRows: { type: "array", items: { type: "object" } },
        coverageType: { type: "string" },
        coverageNote: { type: "string" },
        save: { type: "boolean" },
        expectedRev: { type: "string", description: "Required when save is true: current engagement revision." },
        actor: { type: "string" },
        agentRunId: { type: "string" },
      },
      required: ["engagementId"],
    },
  },
  {
    name: "manage_allocation",
    description: "Show, preview, or export engagement section/budget allocation.",
    inputSchema: {
      type: "object",
      properties: {
        engagementId: { type: "string" },
        action: { type: "string", enum: ["show", "preview", "export"] },
        filePath: { type: "string" },
        actor: { type: "string" },
        agentRunId: { type: "string" },
      },
      required: ["engagementId", "action"],
    },
  },

  // ---- Sampling & Fieldwork (6) ----
  {
    name: "select_sample",
    description: "Run deterministic audit sampling (systematic, MUS, key_plus_residual, stratified, full_population).",
    inputSchema: {
      type: "object",
      properties: {
        engagementId: { type: "string" },
        population: { type: "array", items: { type: "object" } },
        size: { type: "number" },
        section: { type: "string" },
        paper: { type: "string" },
        docType: { type: "string" },
        stratum: { type: "string" },
        method: { type: "string" },
        seed: { type: "string" },
        start: { type: "number" },
        interval: { type: "number" },
        prefix: { type: "string" },
        save: { type: "boolean" },
        expectedRev: { type: "string", description: "Required when save is true: current engagement revision." },
        sourceRef: { type: "string" },
        actor: { type: "string" },
        agentRunId: { type: "string" },
      },
      required: ["engagementId", "population"],
    },
  },
  {
    name: "reperform_sample",
    description: "Independently reperform a saved sample design against a population to verify determinism.",
    inputSchema: {
      type: "object",
      properties: {
        engagementId: { type: "string" },
        designId: { type: "string" },
        population: { type: "array", items: { type: "object" } },
        agentRunId: { type: "string" },
      },
      required: ["engagementId", "designId", "population"],
    },
  },
  {
    name: "list_audit_areas",
    description: "List canonical audit areas (A01-A27) and schedules using the active reference scheme (international or caseware).",
    inputSchema: {
      type: "object",
      properties: {
        scheme: { type: "string", enum: ["international", "caseware"] },
        includeDormant: { type: "boolean" },
        agentRunId: { type: "string" },
      },
    },
  },
  {
    name: "get_schedule_schema",
    description: "Retrieve columns, prompts, required documents, ISA refs, and negative-test rules for a specific schedule.",
    inputSchema: {
      type: "object",
      properties: {
        scheduleRef: { type: "string" },
        scheme: { type: "string", enum: ["international", "caseware"] },
        agentRunId: { type: "string" },
      },
      required: ["scheduleRef"],
    },
  },
  {
    name: "update_schedule",
    description:
      "Save working-paper schedule rows/notes and/or section coverage (assertions, procedures, leadSheet accounts/conclusion) into an engagement section and evaluate its calculator.",
    inputSchema: {
      type: "object",
      properties: {
        engagementId: { type: "string" },
        areaId: { type: "string" },
        code: { type: "string", description: "Optional section code (defaults to areaId; e.g. 430 or A03)" },
        name: { type: "string" },
        scheduleRef: { type: "string" },
        payload: { type: "object" },
        status: { type: "string" },
        conclusion: { type: "string" },
        mode: { type: "string", enum: ["lead", "linked", "file-wide"] },
        scoped: { type: "boolean" },
        linkedTo: { type: "string" },
        assertions: { type: "array", items: { type: "string" } },
        procedures: { type: "array", items: { type: "object" } },
        leadSheet: { type: "object" },
        vouching: {
          type: "array",
          description: "750.40 substantive vouching entries. Each identifies a ledger line by rowId, sampleId or sourceRow and records doc { date, invoiceNumber, supplier, description, excl, vat, incl, portion (the part of the invoice for this entry before tax, when it covers several), evidenceRef } and/or work { vatCorrect, casts, capital, companyName, classification, received (what shows the goods or services were received), approvedBy, answer (what the client said to a query on the item) }. Expense classes are derived from the lead sheet accounts first when missing.",
          items: { type: "object" },
        },
        accounts: { type: "array", items: { type: "object" } },
        leadSheetConclusion: { type: "string" },
        notes: { type: "string" },
        scopeNote: { type: "string" },
        rationale: { type: "string" },
        dormantTemplate: { type: "boolean" },
        documentedZeroScope: { type: "boolean" },
        standardProcedures: { type: "boolean", description: "Add the catalogue's procedures the section doesn't have yet. Work already done, reworded or added by the auditor is kept" },
        expectedRev: { type: "string" },
        actor: { type: "string" },
        agentRunId: { type: "string" },
      },
      required: ["engagementId", "areaId", "expectedRev"],
    },
  },
  {
    name: "evaluate_area_calculator",
    description: "Run an area schedule calculator in Node with zero DOM dependencies to check blockers, warnings, and variances.",
    inputSchema: {
      type: "object",
      properties: {
        scheduleRef: { type: "string" },
        payload: { type: "object" },
        context: { type: "object" },
        agentRunId: { type: "string" },
      },
      required: ["scheduleRef", "payload"],
    },
  },

  // ---- Findings, Completion & Exports (5) ----
  {
    name: "manage_exception",
    description: "List, raise, or clear an audit exception (with mandatory evidence reference when clearing).",
    inputSchema: {
      type: "object",
      properties: {
        engagementId: { type: "string" },
        action: { type: "string", enum: ["list", "raise", "clear"] },
        id: { type: "string" },
        section: { type: "string" },
        assertion: { type: "string" },
        sourceRef: { type: "string" },
        expected: { type: ["string", "number"] },
        actual: { type: ["string", "number"] },
        variance: { type: ["string", "number"] },
        disposition: { type: "string" },
        evidence: { type: "string" },
        note: { type: "string" },
        expectedRev: { type: "string" },
        actor: { type: "string" },
        agentRunId: { type: "string" },
      },
      required: ["engagementId", "action"],
    },
  },
  {
    name: "propose_journal",
    description: "Propose an OVR, RCL, or AUD adjusting journal entry (never posts/approves as partner).",
    inputSchema: {
      type: "object",
      properties: {
        engagementId: { type: "string" },
        type: { type: "string", enum: ["OVR", "RCL", "AUD"] },
        drAccount: { type: "string" },
        drStmt: { type: "string", description: "Debit statement (e.g. BS or IS/P&L)" },
        crAccount: { type: "string" },
        crStmt: { type: "string", description: "Credit statement (e.g. BS or IS/P&L)" },
        amount: { type: ["number", "string"] },
        drAmount: { type: ["number", "string"] },
        crAmount: { type: ["number", "string"] },
        assertion: { type: "string", description: "Audit assertion (e.g. Completeness, Valuation, Accuracy)" },
        owner: { type: "string", description: "Preparer/owner responsible for the journal proposal" },
        basis: { type: "string", description: "Audit basis or working-paper reference supporting the entry" },
        description: { type: "string" },
        expectedRev: { type: "string" },
        actor: { type: "string" },
        agentRunId: { type: "string" },
      },
      required: ["engagementId", "drAccount", "crAccount", "amount", "description", "expectedRev"],
    },
  },
  {
    name: "update_completion",
    description: "Update completion section records (finalAnalytics, estimates, subsequentEvents, goingConcern, representations, controlDeficiencies, otherInformation, reportableIrregularities, representationMatters) as preparer. " +
      "Describe control weaknesses and possible irregularities, but leave how much they matter, whether they are reportable, the outcome and the conclusions for the auditor: changes to those are refused.",
    inputSchema: {
      type: "object",
      properties: {
        engagementId: { type: "string" },
        completion: { type: "object" },
        expectedRev: { type: "string" },
        actor: { type: "string" },
        agentRunId: { type: "string" },
      },
      required: ["engagementId", "expectedRev", "completion"],
    },
  },
  {
    name: "get_closeout_readiness",
    description: "Run close-out readiness checks covering open exceptions, calculator blockers, walkthroughs, analytics, and checklist gates.",
    inputSchema: {
      type: "object",
      properties: {
        engagementId: { type: "string" },
        agentRunId: { type: "string" },
      },
      required: ["engagementId"],
    },
  },
  {
    name: "export_and_verify_workbook",
    description: "Export a working paper, the planning and completion papers, a draft letter or report, allocation, close-out pack, client request, or history file and verify archive integrity.",
    inputSchema: {
      type: "object",
      properties: {
        engagementId: { type: "string" },
        kind: { type: "string", enum: ["wp-xlsx", "allocation-xlsx", "closeout-pack", "client-request", "history-md", "history-csv", "verify-archive", "file-papers", "letter"] },
        section: { type: "string" },
        letter: { type: "string", description: "For kind letter: engagement-letter, representation-letter, governance-letter, management-letter, audit-report, or with the South Africa profile ri-first-report, ri-notice, ri-second-report. Always an unsigned draft." },
        item: { type: "string", description: "For the ri- letters: the id of the matter." },
        templateMode: { type: "boolean" },
        agentRunId: { type: "string" },
      },
      required: ["engagementId", "kind"],
    },
  },
];

/*
 * MCP tool annotations (spec: ToolAnnotations).
 *
 * readOnlyHint mirrors isMutatingToolCall(): false when the tool always mutates the
 * engagement, or can mutate it depending on its arguments (reconcile_tb_gl / select_sample
 * with save: true, manage_allocation action "export", manage_exception raise/clear,
 * export_and_verify_workbook kinds other than "verify-archive"). Harness telemetry tools
 * (start_agent_run, log_agent_step, complete_agent_run, request_human_approval) also have
 * readOnlyHint: false because they write to the agent activity log or create checkpoint
 * records. They remain outside isMutatingToolCall(), so the pause / checkpoint guardrails
 * still allow this coordination activity.
 *
 * destructiveHint: no tool deletes records or files. Only update_schedule replaces a whole
 * stored schedule payload (and the lead-sheet accounts list) rather than merging fields.
 *
 * openWorldHint: every tool operates on the local workspace only; none makes network calls.
 */
export const MCP_TOOL_ANNOTATIONS = Object.freeze({
  // Harness & Coordination
  start_agent_run: { title: "Start Agent Run", readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
  log_agent_step: { title: "Log Agent Step", readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
  complete_agent_run: { title: "Complete Agent Run", readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  get_workflow_status: { title: "Get Workflow Status", readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  get_next_actions: { title: "Get Next Actions", readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  request_human_approval: { title: "Request Human Approval", readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
  get_checkpoint_status: { title: "Get Checkpoint Status", readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  // Workspace & Data
  list_engagements: { title: "List Engagements", readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  create_engagement: { title: "Create Engagement", readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
  rollforward_engagement: { title: "Roll Forward Engagement", readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
  get_engagement: { title: "Get Engagement", readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  import_dataset: { title: "Import Dataset", readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  upload_and_index_evidence: { title: "Upload and Index Evidence", readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
  list_evidence: { title: "List Evidence", readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  // Planning, Risk & Reconciliation
  update_planning: { title: "Update Planning", readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  propose_materiality: { title: "Propose Materiality", readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
  reconcile_tb_gl: { title: "Reconcile TB to GL", readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  manage_allocation: { title: "Manage Allocation", readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
  // Sampling & Fieldwork
  select_sample: { title: "Select Sample", readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  reperform_sample: { title: "Reperform Sample", readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  list_audit_areas: { title: "List Audit Areas", readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  get_schedule_schema: { title: "Get Schedule Schema", readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  update_schedule: { title: "Update Schedule", readOnlyHint: false, destructiveHint: true, idempotentHint: true, openWorldHint: false },
  evaluate_area_calculator: { title: "Evaluate Area Calculator", readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  // Findings, Completion & Exports
  manage_exception: { title: "Manage Exception", readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
  propose_journal: { title: "Propose Journal", readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
  update_completion: { title: "Update Completion", readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  get_closeout_readiness: { title: "Get Close-out Readiness", readOnlyHint: true, destructiveHint: false, idempotentHint: true, openWorldHint: false },
  export_and_verify_workbook: { title: "Export and Verify Workbook", readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
});

for (const tool of MCP_TOOLS) {
  const annotations = MCP_TOOL_ANNOTATIONS[tool.name];
  if (!annotations) throw new Error(`Missing MCP tool annotations for "${tool.name}".`);
  tool.annotations = { ...annotations };
}


/* ----------------------------------------------------------- 5 Resources */

export const MCP_RESOURCES = [
  {
    uri: "eaf://engagements",
    name: "Engagements Index",
    description: "All audit engagements in the active External Auditor Framework workspace.",
    mimeType: "application/json",
  },
  {
    uri: "eaf://engagement/{id}/brief",
    name: "Engagement Brief",
    description: "Summary profile, materiality, section counts, open exceptions, and status.",
    mimeType: "application/json",
  },
  {
    uri: "eaf://engagement/{id}/workflow",
    name: "Engagement Workflow",
    description: "10-phase ISA audit state machine, pending checkpoints, and next actions.",
    mimeType: "application/json",
  },
  {
    uri: "eaf://engagement/{id}/areas/{areaId}",
    name: "Engagement Area Detail",
    description: "Audit area metadata, schedules, ISA refs, and saved working paper data.",
    mimeType: "application/json",
  },
  {
    uri: "eaf://standards/senior-checklist",
    name: "Senior Review Checklist",
    description: "Generic ISA 220 / ISQM 1 14-item senior review checklist definition.",
    mimeType: "application/json",
  },
];

/* ------------------------------------------------------------- 5 Prompts */

export const MCP_PROMPTS = [
  {
    name: "run-full-audit",
    description: "Orchestrate an end-to-end 10-phase ISA audit loop with mandatory HITL checkpoints.",
    arguments: [{ name: "engagementId", description: "Target engagement ID or folder name", required: true }],
  },
  {
    name: "run-planning-phase",
    description: "Execute planning, risk assessment, materiality proposal, and walkthroughs (02-03).",
    arguments: [{ name: "engagementId", description: "Target engagement ID or folder name", required: true }],
  },
  {
    name: "run-substantive-area",
    description: "Perform substantive testing, vouching, and calculator verification for one audit area.",
    arguments: [
      { name: "engagementId", description: "Target engagement ID or folder name", required: true },
      { name: "areaId", description: "Audit area ID or ref (e.g., A05, IS-20, 720)", required: true },
    ],
  },
  {
    name: "run-completion-phase",
    description: "Execute final analytical review, estimates review, subsequent events, going concern, and close-out readiness.",
    arguments: [{ name: "engagementId", description: "Target engagement ID or folder name", required: true }],
  },
  {
    name: "address-review-notes",
    description: "Inspect open exceptions and reviewer notes, prepare updates, and resubmit for human review.",
    arguments: [{ name: "engagementId", description: "Target engagement ID or folder name", required: true }],
  },
];

/* --------------------------------------------------------- Tool Executor */

function nextId(prefix, rows, field = "id") {
  const highest = (Array.isArray(rows) ? rows : []).reduce((max, row) => {
    const match = new RegExp(`^${prefix}-(\\d+)$`).exec(String(row?.[field] || ""));
    return match ? Math.max(max, Number(match[1])) : max;
  }, 0);
  return `${prefix}-${String(highest + 1).padStart(4, "0")}`;
}

async function executeTool(paths, toolName, rawArgs = {}, hub = null) {
  const started = Date.now();
  const args = rawArgs && typeof rawArgs === "object" ? rawArgs : {};
  rejectNonPreparerRole(args);

  const actor = String(args.actor || "External Auditor MCP Agent");
  const agentRunId = args.agentRunId ? String(args.agentRunId) : null;
  enforcePauseAndCheckpointGuardrails(paths, toolName, args, agentRunId);
  let targetRef = args.scheduleRef || args.areaId || args.ref || args.checkpointId || null;
  let engagementId = args.engagementId || null;
  let summary = `Executed ${toolName}`;
  let payload;

  switch (toolName) {
    case "start_agent_run": {
      const startedRun = startAgentRun(
        paths,
        {
          runId: args.runId,
          agentName: args.agentName || "MCP Agent",
          model: args.model || "",
          engagementId: args.engagementId || null,
          phase: args.phase || "00_setup",
          summary: args.summary || `Started ${args.agentName || "MCP Agent"} run`,
        },
        hub,
      );
      return {
        ...startedRun,
        pauseRequested: false,
      };
    }

    case "log_agent_step": {
      const logged = logAgentEvent(
        paths,
        args.agentRunId,
        {
          phase: args.phase,
          tool: args.tool || "log_agent_step",
          summary: args.summary || "",
          targetRef: args.targetRef,
          beforeSummary: args.beforeSummary,
          afterSummary: args.afterSummary,
          evidenceRefs: args.evidenceRefs || [],
          durationMs: args.durationMs,
        },
        hub,
      );
      return logged;
    }

    case "complete_agent_run": {
      const completed = completeAgentRun(
        paths,
        args.agentRunId,
        {
          status: args.status || "completed",
          phase: args.phase,
          summary: args.summary || `Completed run (${args.status || "completed"})`,
        },
        hub,
      );
      return { ...completed, pauseRequested: false };
    }

    case "get_workflow_status": {
      const { meta } = safeEngagement(paths, args.engagementId);
      engagementId = meta.id;
      payload = await computeWorkflow(paths, meta);
      summary = `Workflow status: ${payload.currentPhase} (${payload.overallProgressPct || 0}%)`;
      break;
    }

    case "get_next_actions": {
      const { meta } = safeEngagement(paths, args.engagementId);
      engagementId = meta.id;
      const wf = await computeWorkflow(paths, meta);
      payload = {
        engagementId: meta.id,
        currentPhase: wf.currentPhase,
        mustPauseForHuman: Boolean(wf.mustPauseForHuman),
        pendingCheckpoints: wf.pendingCheckpoints || [],
        nextActions: wf.nextActions || [],
        guardrails: wf.guardrails || [],
      };
      summary = `Fetched ${(payload.nextActions || []).length} next action(s)`;
      break;
    }

    case "request_human_approval": {
      const { meta } = safeEngagement(paths, args.engagementId);
      engagementId = meta.id;
      const cp = await requestCheckpoint(
        paths,
        meta,
        {
          type: args.type,
          phase: args.phase,
          title: args.title,
          summary: args.summary,
          proposal: args.proposal,
          evidenceRefs: args.evidenceRefs,
          targetRef: args.targetRef,
          calculatorBadge: args.calculatorBadge,
          requestedBy: actor,
          agentRunId,
          source: "mcp",
        },
        hub,
      );
      payload = { checkpoint: cp, mustPauseForHuman: true };
      targetRef = cp.id;
      summary = `Requested human approval (${args.type}): ${cp.id}`;
      break;
    }

    case "get_checkpoint_status": {
      const { meta } = safeEngagement(paths, args.engagementId);
      engagementId = meta.id;
      let checkpoints = await listCheckpoints(paths, meta, { status: args.status || null });
      if (args.checkpointId) {
        checkpoints = checkpoints.filter((c) => c.id === args.checkpointId);
      }
      payload = { engagementId: meta.id, count: checkpoints.length, checkpoints };
      summary = `Retrieved ${checkpoints.length} checkpoint(s)`;
      break;
    }

    case "list_engagements": {
      const model = readLive(paths.liveFile);
      const list = summaries(model).map((e) => ({
        id: e.id,
        folderName: e.folderName,
        clientName: e.clientName,
        fy: e.fy,
        yearEnd: e.yearEnd,
        status: e.status,
        referenceScheme: e.referenceScheme || "international",
        revision: e.revision,
        sealed: Boolean(e.sealed),
      }));
      payload = { count: list.length, engagements: list };
      summary = `Listed ${list.length} engagement(s)`;
      break;
    }

    case "create_engagement": {
      const argv = [
        "--error-format", "json", "init-engagement",
        "--client-name", String(args.clientName),
        "--short-name", String(args.shortName),
        "--fy", String(args.fy),
        "--year-end", String(args.yearEnd || ""),
        "--framework", String(args.framework || "IFRS for SMEs"),
        "--reviewer", String(args.reviewer || ""),
        "--om", String(args.om ?? ""),
        "--pm", String(args.pm ?? ""),
        "--ct", String(args.ct ?? ""),
      ];
      if (args.referenceScheme) argv.push("--reference-scheme", String(args.referenceScheme));
      if (args.jurisdictionProfile) argv.push("--jurisdiction-profile", String(args.jurisdictionProfile));
      const res = await runEngine(paths, argv);
      if (res.code !== 0) {
        throw new Error(String(res.stderr || res.stdout || "init-engagement failed").trim().split(/\r?\n/)[0]);
      }
      const created = parseEngineJson(res.stdout) || {};
      await syncAll(paths);
      engagementId = created.id || null;
      appendAudit(paths, {
        actor,
        role: "preparer",
        source: "mcp",
        agentRunId,
        engagementId: created.id || null,
        folder: created.folderName || null,
        action: "engagement.create",
        fields: ["clientName", "shortName", "fy", "referenceScheme"],
        revAfter: created.revision || null,
        outcome: "applied",
      });
      hub?.emit("engagement_updated", { engagementId: created.id, folderName: created.folderName });
      payload = created;
      summary = `Created engagement ${created.folderName || args.shortName}`;
      break;
    }

    case "rollforward_engagement": {
      const { meta } = safeEngagement(paths, args.engagementId);
      const argv = ["--error-format", "json", "roll-forward", "--folder", meta.folderName];
      if (args.newFy) argv.push("--new-fy", String(args.newFy));
      if (args.newYearEnd) argv.push("--new-year-end", String(args.newYearEnd));
      if (args.newFolder) argv.push("--new-folder", String(args.newFolder));
      const res = await runEngine(paths, argv);
      if (res.code !== 0) {
        throw new Error(String(res.stderr || res.stdout || "roll-forward failed").trim().split(/\r?\n/)[0]);
      }
      const created = parseEngineJson(res.stdout) || {};
      await syncAll(paths);
      engagementId = created.id || null;
      appendAudit(paths, {
        actor,
        role: "preparer",
        source: "mcp",
        agentRunId,
        engagementId: created.id || null,
        folder: created.folderName || null,
        action: "engagement.rollforward",
        fields: ["rolledForwardFrom", "fy", "yearEnd", "pyBalances", "sections"],
        revAfter: created.revision || null,
        outcome: "applied",
      });
      hub?.emit("engagement_updated", {
        engagementId: created.id,
        folderName: created.folderName,
        rolledForwardFrom: meta.id,
      });
      const carriedSections = (created.sections || []).map((s) => s.code || s.areaId).filter(Boolean);
      const pyRowCount = Number(created.pyBalances?.pyRowCount ?? (created.pyBalances?.accounts?.length || 0));
      payload = {
        id: created.id,
        folder: created.folderName,
        folderName: created.folderName,
        fy: created.fy,
        yearEnd: created.yearEnd,
        pyRowCount,
        carriedSections,
        engagement: created,
      };
      summary = `Rolled forward ${meta.folderName} to ${created.folderName || ("FY" + created.fy)} (${pyRowCount} PY accounts, ${carriedSections.length} sections)`;
      break;
    }

    case "get_engagement": {
      const { model, meta } = safeEngagement(paths, args.engagementId);
      engagementId = meta.id;
      payload = fullEngagement(model, meta.id);
      summary = `Read engagement ${meta.folderName} (rev ${String(meta.revision || "").slice(0, 8)})`;
      break;
    }

    case "import_dataset": {
      const { meta } = safeEngagement(paths, args.engagementId);
      engagementId = meta.id;
      const input = {
        folder: meta.folderName,
        source: path.resolve(String(args.filePath)),
        kind: String(args.kind),
        period: String(args.period || ""),
        currency: String(args.currency || meta.currency || "USD"),
        mappingVersion: String(args.mappingVersion || "v1"),
        amountFormat: String(args.amountFormat || "auto"),
        commit: Boolean(args.commit),
      };
      const res = await runEngine(paths, ["--error-format", "json", "stage-import"], { input: JSON.stringify(input) });
      if (res.code !== 0) {
        throw new Error(String(res.stderr || res.stdout || "stage-import failed").trim().split(/\r?\n/)[0]);
      }
      payload = parseEngineJson(res.stdout) || {};
      if (input.commit && payload.committed) {
        await syncAll(paths);
        appendAudit(paths, {
          actor,
          role: "preparer",
          source: "mcp",
          agentRunId,
          engagementId: meta.id,
          folder: meta.folderName,
          action: `import.${input.kind}`,
          revBefore: meta.revision,
          revAfter: payload.revision || null,
          outcome: "applied",
        });
        hub?.emit("engagement_updated", { engagementId: meta.id, folderName: meta.folderName });
      }
      summary = `${input.commit ? "Committed" : "Validated"} ${input.kind.toUpperCase()} import`;
      if (args.fillLeadSheets && input.commit && payload.committed && ["tb", "py"].includes(input.kind)) {
        const bridge = await loadAreaBridge();
        if (bridge.__error) throw new Error(bridge.__error);
        const current = fullEngagement(readLive(paths.liveFile), meta.id);
        const filled = bridge.catalog.fillLeadSheets(current, { now: new Date().toISOString(), idSuffix: randomUUID().slice(0, 4) });
        payload.leadSheets = { placed: filled.placed, unplaced: filled.unplaced, updated: filled.updated, created: filled.created };
        if (filled.changed) {
          const outcome = await handleCommand(paths, meta.id, {
            role: "preparer", by: actor, agentRunId, expectedRev: current.revision,
            command: { id: `CMD-${randomUUID()}`, action: "sync", actor, changes: { sections: filled.sections }, history: [] },
          }, { source: "mcp", enforcePreparerOnly: true, agentRunId });
          if (outcome.error) throwCommandError(outcome);
          payload.revision = outcome.body?.revision || outcome.body?.rev || payload.revision;
        }
        summary += `, ${filled.placed.length} account(s) placed on lead sheets, ${filled.unplaced.length} left to place`;
      }
      break;
    }

    case "upload_and_index_evidence": {
      const { meta } = safeEngagement(paths, args.engagementId);
      engagementId = meta.id;
      const locks = excelLocks(paths, meta.folderName);
      if (locks.length) throw new Error(`Close open Excel workbooks before uploading evidence: ${locks.join(", ")}`);
      if (meta.sealed) throw new Error("Engagement is sealed; unseal before adding evidence.");

      const safeRef = String(args.ref || "").replace(/[\\/]+/g, "/").replace(/^\/+/, "");
      if (!safeRef || safeRef.includes("..") || safeRef.includes("\0")) {
        throw new Error("Invalid evidence ref.");
      }

      const evRoot = path.join(paths.dataRoot, meta.folderName, "05_Evidence");
      const target = await withFileLock(paths.writeLockFile, async () => {
        fs.mkdirSync(evRoot, { recursive: true });
        let dest = path.join(evRoot, ...safeRef.split("/"));
        if (!inside(evRoot, dest)) throw new Error("Evidence ref leaves 05_Evidence.");
        let n = 2;
        while (fs.existsSync(dest)) {
          const parsed = path.parse(path.join(evRoot, ...safeRef.split("/")));
          dest = path.join(parsed.dir, `${parsed.name}-${n}${parsed.ext}`);
          n += 1;
        }
        fs.mkdirSync(path.dirname(dest), { recursive: true });
        if (args.sourcePath) {
          fs.copyFileSync(path.resolve(String(args.sourcePath)), dest);
        } else if (args.contentBase64) {
          fs.writeFileSync(dest, Buffer.from(String(args.contentBase64), "base64"));
        } else if (args.contentText !== undefined) {
          fs.writeFileSync(dest, String(args.contentText), "utf8");
        } else {
          throw new Error("Provide sourcePath, contentBase64, or contentText.");
        }
        return dest;
      });

      const relFile = path.relative(path.join(paths.dataRoot, meta.folderName), target).split(path.sep).join("/");
      const idxRes = await runEngine(paths, ["--error-format", "json", "index-evidence"], {
        input: JSON.stringify({
          folder: meta.folderName,
          actor,
          scan: false,
          entries: [{
            ref: path.basename(safeRef, path.extname(safeRef)),
            file: relFile,
            section: String(args.section || ""),
            type: String(args.type || ""),
            note: String(args.note || ""),
          }],
        }),
      });
      await syncAll(paths);
      const indexed = parseEngineJson(idxRes.stdout) || {};
      appendAudit(paths, {
        actor,
        role: "preparer",
        source: "mcp",
        agentRunId,
        engagementId: meta.id,
        folder: meta.folderName,
        action: "evidence.upload_and_index",
        fields: [relFile],
        outcome: idxRes.code === 0 ? "applied" : "refused",
      });
      hub?.emit("engagement_updated", { engagementId: meta.id, folderName: meta.folderName });
      payload = { ok: idxRes.code === 0, file: relFile, indexed };
      summary = `Uploaded and indexed evidence ${relFile}`;
      break;
    }

    case "list_evidence": {
      const { model, meta } = safeEngagement(paths, args.engagementId);
      engagementId = meta.id;
      const eng = fullEngagement(model, meta.id);
      const entries = Array.isArray(eng?.evidence) ? eng.evidence : [];
      payload = { engagementId: meta.id, count: entries.length, entries };
      summary = `Listed ${entries.length} evidence item(s)`;
      break;
    }

    case "update_planning": {
      const { model, meta } = safeEngagement(paths, args.engagementId);
      engagementId = meta.id;
      const eng = fullEngagement(model, meta.id);
      const merged = { ...(eng?.planning || {}), ...(args.planning || {}) };
      await refuseAuditorDecisions("planning", eng?.planning, merged);
      const outcome = await handleCommand(
        paths,
        meta.id,
        {
          role: "preparer",
          by: actor,
          agentRunId,
          expectedRev: args.expectedRev,
          command: { id: `CMD-${randomUUID()}`, action: "sync", actor, changes: { planning: merged }, history: [] },
        },
        { source: "mcp", enforcePreparerOnly: true, agentRunId },
      );
      if (outcome.error) throwCommandError(outcome);
      payload = outcome.body;
      summary = `Updated planning (${Object.keys(args.planning || {}).join(", ")})`;
      break;
    }

    case "propose_materiality": {
      const blankMateriality = (value) => value === undefined || value === null || String(value).trim() === "";
      if (blankMateriality(args.om) || blankMateriality(args.pm) || blankMateriality(args.ct)) {
        throw new Error("Enter overall materiality, performance materiality and clearly trivial together.");
      }
      if (args.pct !== undefined && args.pct !== null && String(args.pct).trim() !== "") {
        const pctValue = Number(args.pct);
        if (!Number.isFinite(pctValue) || pctValue < 0 || pctValue > 100) {
          throw new Error("pct must be a number between 0 and 100.");
        }
      }
      const { meta } = safeEngagement(paths, args.engagementId);
      engagementId = meta.id;
      const materiality = {
        om: args.om,
        pm: args.pm,
        ct: args.ct,
      };
      const benchmark = (args.benchmark !== undefined && args.benchmark !== null && String(args.benchmark).trim())
        ? args.benchmark
        : args.basis;
      if (benchmark !== undefined && benchmark !== null && String(benchmark).trim()) {
        materiality.benchmark = String(benchmark).trim();
      }
      if (args.benchmarkAmount !== undefined && args.benchmarkAmount !== null && String(args.benchmarkAmount).trim()) {
        materiality.benchmarkAmount = typeof args.benchmarkAmount === "number" ? args.benchmarkAmount : String(args.benchmarkAmount);
      }
      if (args.pct !== undefined && args.pct !== null && String(args.pct).trim()) {
        materiality.pct = Number(args.pct);
      }
      if (typeof args.preliminary === "boolean") materiality.preliminary = args.preliminary;
      if (args.rationale) materiality.rationale = String(args.rationale);
      const outcome = await handleCommand(
        paths,
        meta.id,
        {
          role: "preparer",
          by: actor,
          agentRunId,
          expectedRev: args.expectedRev,
          command: { id: `CMD-${randomUUID()}`, action: "sync", actor, changes: { materiality }, history: [] },
        },
        { source: "mcp", enforcePreparerOnly: true, agentRunId },
      );
      if (outcome.error) throwCommandError(outcome);
      let checkpoint = null;
      if (args.createCheckpoint !== false) {
        checkpoint = await requestCheckpoint(
          paths,
          meta,
          {
            type: "materiality_proposal",
            phase: "02_planning_materiality",
            title: "Confirm Materiality (OM / PM / CT)",
            summary: args.rationale || `Proposed OM ${args.om}, PM ${args.pm}, CT ${args.ct}.`,
            proposal: materiality,
            requestedBy: actor,
            agentRunId,
            source: "mcp",
          },
          hub,
        );
      }
      payload = { ...outcome.body, materiality, checkpoint, mustPauseForHuman: Boolean(checkpoint) };
      summary = `Proposed materiality OM ${args.om} / PM ${args.pm} / CT ${args.ct}`;
      break;
    }

    case "reconcile_tb_gl": {
      const { meta } = safeEngagement(paths, args.engagementId);
      engagementId = meta.id;
      const expectedRev = args.expectedRev !== undefined && args.expectedRev !== null ? String(args.expectedRev).trim() : "";
      if (Boolean(args.save) && !expectedRev) {
        throw Object.assign(
          new Error("expectedRev is required when save is true. Call get_engagement to read the current revision."),
          { code: "EREVREQUIRED" },
        );
      }
      const input = {
        folder: meta.folderName,
        actor,
        save: Boolean(args.save),
        ...(expectedRev ? { revision: expectedRev } : {}),
        coverageType: args.coverageType || "Full GL",
        coverageNote: args.coverageNote || "",
        ...(args.tbRows ? { tbRows: args.tbRows } : {}),
        ...(args.glRows ? { glRows: args.glRows } : {}),
      };
      const res = await runEngine(paths, ["--error-format", "json", "reconcile-accounts"], { input: JSON.stringify(input) });
      if (res.code !== 0) {
        throwEngineError(res, "reconcile-accounts failed", meta);
      }
      payload = parseEngineJson(res.stdout) || {};
      if (input.save) {
        await syncAll(paths);
        hub?.emit("engagement_updated", { engagementId: meta.id, folderName: meta.folderName });
      }
      summary = `Reconciled TB/GL (balanced: ${payload.balanced}, variance: ${payload.variance})`;
      break;
    }

    case "manage_allocation": {
      const { meta } = safeEngagement(paths, args.engagementId);
      engagementId = meta.id;
      if (args.action === "show") {
        payload = { engagementId: meta.id, allocation: meta.allocation || null };
      } else if (args.action === "preview") {
        const res = await runEngine(paths, ["--error-format", "json", "preview-allocation"], {
          input: JSON.stringify({
            folder: meta.folderName,
            engagementId: meta.id,
            revision: meta.revision,
            file: path.resolve(String(args.filePath || "")),
          }),
        });
        if (res.code !== 0) throw new Error(String(res.stderr || "preview-allocation failed").trim());
        payload = parseEngineJson(res.stdout) || {};
      } else {
        const res = await runEngine(paths, ["--error-format", "json", "export-allocation", "--folder", meta.folderName]);
        if (res.code !== 0) throw new Error(String(res.stderr || "export-allocation failed").trim());
        await syncAll(paths);
        payload = parseEngineJson(res.stdout) || {};
      }
      summary = `Allocation ${args.action} completed`;
      break;
    }

    case "select_sample": {
      const { meta } = safeEngagement(paths, args.engagementId);
      engagementId = meta.id;
      const expectedRev = args.expectedRev !== undefined && args.expectedRev !== null ? String(args.expectedRev).trim() : "";
      if (Boolean(args.save) && !expectedRev) {
        throw Object.assign(
          new Error("expectedRev is required when save is true. Call get_engagement to read the current revision."),
          { code: "EREVREQUIRED" },
        );
      }
      const input = {
        folder: meta.folderName,
        actor,
        population: args.population,
        ...(args.size !== undefined ? { size: args.size } : {}),
        section: args.section || "",
        paper: args.paper || "",
        docType: args.docType || "",
        stratum: args.stratum || "",
        ...(args.method ? { approvedMethod: args.method } : {}),
        ...(args.seed !== undefined ? { seed: args.seed } : {}),
        ...(args.start !== undefined ? { start: args.start } : {}),
        ...(args.interval !== undefined ? { interval: args.interval } : {}),
        prefix: args.prefix || "S",
        save: Boolean(args.save),
        ...(expectedRev ? { revision: expectedRev } : {}),
        sourceRef: args.sourceRef || "mcp",
      };
      const res = await runEngine(paths, ["--error-format", "json", "select-sample"], { input: JSON.stringify(input) });
      if (res.code !== 0) {
        throwEngineError(res, "select-sample failed", meta);
      }
      payload = parseEngineJson(res.stdout) || {};
      if (input.save) {
        await syncAll(paths);
        hub?.emit("engagement_updated", { engagementId: meta.id, folderName: meta.folderName });
      }
      summary = `Selected ${payload.size} of ${payload.population} items`;
      break;
    }

    case "reperform_sample": {
      const { meta } = safeEngagement(paths, args.engagementId);
      engagementId = meta.id;
      const res = await runEngine(paths, ["--error-format", "json", "reperform-sample"], {
        input: JSON.stringify({ folder: meta.folderName, designId: args.designId, population: args.population }),
      });
      if (res.code !== 0) throw new Error(String(res.stderr || "reperform-sample failed").trim());
      payload = parseEngineJson(res.stdout) || {};
      summary = `Reperformed sample ${args.designId}: matches=${payload.matches}`;
      break;
    }

    case "list_audit_areas": {
      const bridge = await loadAreaBridge();
      if (bridge.__error) throw new Error(bridge.__error);
      const areas = bridge.listAuditAreas({
        scheme: args.scheme || "international",
        includeDormant: args.includeDormant !== false,
      });
      payload = { scheme: args.scheme || "international", count: areas.length, areas };
      summary = `Listed ${areas.length} audit areas`;
      break;
    }

    case "get_schedule_schema": {
      const bridge = await loadAreaBridge();
      if (bridge.__error) throw new Error(bridge.__error);
      const schema = bridge.getScheduleSchema(args.scheduleRef, { scheme: args.scheme || "international" });
      if (!schema) throw new Error(`Schedule "${args.scheduleRef}" not found.`);
      payload = schema;
      summary = `Loaded schema for ${args.scheduleRef}`;
      break;
    }

    case "update_schedule": {
      const { model, meta } = safeEngagement(paths, args.engagementId);
      engagementId = meta.id;
      const eng = fullEngagement(model, meta.id);
      const hasScheduleUpdate = Boolean(args.scheduleRef && String(args.scheduleRef).trim());
      const hasSectionCoverageUpdate = [
        "code", "name", "mode", "scoped", "linkedTo", "assertions", "procedures",
        "leadSheet", "accounts", "leadSheetConclusion", "notes", "scopeNote", "vouching",
        "rationale", "dormantTemplate", "documentedZeroScope", "status", "conclusion", "standardProcedures",
      ].some((k) => args[k] !== undefined);
      if (!hasScheduleUpdate && !hasSectionCoverageUpdate) {
        throw new Error("Provide scheduleRef/payload or section coverage fields (assertions, procedures, leadSheet, etc.).");
      }
      let calcResult = null;
      if (hasScheduleUpdate) {
        const bridge = await loadAreaBridge();
        if (!bridge.__error && typeof bridge.evaluateAreaSchedule === "function") {
          try {
            calcResult = bridge.evaluateAreaSchedule(args.scheduleRef, args.payload || {}, {
              engagement: eng,
              materiality: eng.materiality,
              currencySymbol: eng.currencySymbol || "$",
            });
          } catch (err) {
            calcResult = { status: "error", blockers: [String(err.message || err)], warnings: [] };
          }
        }
      }
      const sections = Array.isArray(eng.sections) ? eng.sections.map((s) => ({ ...s })) : [];
      const targetKeys = new Set(
        [args.areaId, args.code]
          .filter((v) => v !== undefined && String(v).trim() !== "")
          .map((v) => String(v).trim().toLowerCase()),
      );
      let idx = sections.findIndex((s) =>
        [s.code, s.areaId, s.id].some((v) => v !== undefined && targetKeys.has(String(v).trim().toLowerCase())),
      );
      const resolvedCode = String(args.code || args.areaId).trim();
      if (idx === -1) {
        sections.push({
          id: `sec-${resolvedCode}-${randomUUID().slice(0, 6)}`,
          code: resolvedCode,
          areaId: String(args.areaId),
          name: String(args.name || args.areaId),
          status: args.status || "IN PROGRESS",
          assertions: [],
          schedules: {},
          procedures: [],
          leadSheet: { accounts: [], schedules: {}, conclusion: "" },
        });
        idx = sections.length - 1;
      }
      const currentSection = sections[idx];
      const nowIso = new Date().toISOString();
      const existingSchedules = currentSection.schedules && typeof currentSection.schedules === "object"
        ? { ...currentSection.schedules }
        : {};
      const existingLeadSheet = currentSection.leadSheet && typeof currentSection.leadSheet === "object"
        ? { ...currentSection.leadSheet }
        : {};
      const incomingLeadSheet = args.leadSheet && typeof args.leadSheet === "object" ? args.leadSheet : {};
      const mergedLeadSchedules = {
        ...(existingLeadSheet.schedules && typeof existingLeadSheet.schedules === "object" ? existingLeadSheet.schedules : {}),
        ...(incomingLeadSheet.schedules && typeof incomingLeadSheet.schedules === "object" ? incomingLeadSheet.schedules : {}),
      };
      if (hasScheduleUpdate) {
        const scheduleRecord = {
          ...(args.payload && typeof args.payload === "object" ? args.payload : {}),
          updatedAt: nowIso,
          updatedBy: actor,
          ...(args.status ? { status: args.status } : {}),
          ...(args.conclusion ? { conclusion: args.conclusion } : {}),
          ...(calcResult ? { calculatorResult: calcResult } : {}),
        };
        existingSchedules[args.scheduleRef] = scheduleRecord;
        mergedLeadSchedules[args.scheduleRef] = scheduleRecord;
      }
      const mergedLeadSheet = {
        ...existingLeadSheet,
        ...incomingLeadSheet,
        schedules: mergedLeadSchedules,
      };
      let vouchingResults = null;
      if (args.vouching !== undefined) {
        if (!Array.isArray(args.vouching)) throw new Error("vouching must be an array of entries.");
        const sectionCode = String(currentSection.code || args.code || args.areaId || "").trim();
        if (sectionCode !== "750" && String(currentSection.areaId || "").trim() !== "750") {
          throw new Error("vouching entries are recorded on the 750 expense-class schedules (750.40).");
        }
        vouchingResults = mcpApplyVouching(mergedLeadSheet, eng, args.vouching);
      }
      if (Array.isArray(args.accounts)) mergedLeadSheet.accounts = args.accounts;
      if (typeof args.leadSheetConclusion === "string") {
        mergedLeadSheet.conclusion = args.leadSheetConclusion;
      } else if (
        typeof args.conclusion === "string" &&
        args.conclusion.trim() &&
        !String(mergedLeadSheet.conclusion || "").trim()
      ) {
        mergedLeadSheet.conclusion = args.conclusion;
      }
      if (typeof args.mode === "string") mergedLeadSheet.mode = args.mode;
      if (typeof args.linkedTo === "string") mergedLeadSheet.linkedTo = args.linkedTo;
      if (typeof args.scopeNote === "string") mergedLeadSheet.scopeNote = args.scopeNote;

      sections[idx] = {
        ...currentSection,
        ...(args.code !== undefined ? { code: String(args.code) } : {}),
        ...(args.name !== undefined ? { name: String(args.name) } : {}),
        ...(args.mode !== undefined ? { mode: String(args.mode) } : {}),
        ...(typeof args.scoped === "boolean" ? { scoped: args.scoped } : {}),
        ...(args.linkedTo !== undefined ? { linkedTo: String(args.linkedTo) } : {}),
        ...(Array.isArray(args.assertions) ? { assertions: args.assertions } : {}),
        ...(Array.isArray(args.procedures) ? { procedures: args.procedures } : {}),
        ...(typeof args.notes === "string" ? { notes: args.notes } : {}),
        ...(typeof args.scopeNote === "string" ? { scopeNote: args.scopeNote } : {}),
        ...(typeof args.rationale === "string" ? { rationale: args.rationale } : {}),
        ...(typeof args.dormantTemplate === "boolean" ? { dormantTemplate: args.dormantTemplate } : {}),
        ...(typeof args.documentedZeroScope === "boolean" ? { documentedZeroScope: args.documentedZeroScope } : {}),
        schedules: existingSchedules,
        leadSheet: mergedLeadSheet,
        ...(args.status ? { status: args.status } : {}),
        updatedAt: nowIso,
      };
      let procedureChanges = null;
      if (args.standardProcedures === true) {
        const { catalog } = await loadAreaBridge();
        const { procedures, added, replaced } = catalog.updateProcedures(sections[idx], eng);
        sections[idx].procedures = procedures;
        procedureChanges = { added, replaced };
      }
      const outcome = await handleCommand(
        paths,
        meta.id,
        {
          role: "preparer",
          by: actor,
          agentRunId,
          expectedRev: args.expectedRev,
          command: { id: `CMD-${randomUUID()}`, action: "sync", actor, changes: { sections }, history: [] },
        },
        { source: "mcp", enforcePreparerOnly: true, agentRunId },
      );
      if (outcome.error) throwCommandError(outcome);
      payload = {
        ...outcome.body,
        areaId: args.areaId,
        code: sections[idx].code,
        scheduleRef: args.scheduleRef || null,
        calculatorResult: calcResult,
        ...(vouchingResults ? { vouching: vouchingResults } : {}),
        ...(procedureChanges ? { standardProcedures: procedureChanges } : {}),
      };
      summary = hasScheduleUpdate
        ? `Updated schedule ${args.areaId}/${args.scheduleRef}`
        : `Updated section ${sections[idx].code}`;
      break;
    }

    case "evaluate_area_calculator": {
      const bridge = await loadAreaBridge();
      if (bridge.__error) throw new Error(bridge.__error);
      payload = bridge.evaluateAreaSchedule(args.scheduleRef, args.payload, args.context || {});
      summary = `Evaluated calculator for ${args.scheduleRef}: ${payload?.status || "ok"}`;
      break;
    }

    case "manage_exception": {
      const { model, meta } = safeEngagement(paths, args.engagementId);
      engagementId = meta.id;
      const eng = fullEngagement(model, meta.id);
      const exceptions = Array.isArray(eng.exceptions) ? eng.exceptions.map((e) => ({ ...e })) : [];
      if (args.action === "list") {
        payload = { engagementId: meta.id, count: exceptions.length, exceptions };
        summary = `Listed ${exceptions.length} exception(s)`;
        break;
      }
      if (args.action === "raise") {
        const row = {
          id: nextId("EXC", exceptions),
          section: String(args.section || "General"),
          assertion: String(args.assertion || "General"),
          sourceRef: String(args.sourceRef || ""),
          expected: String(args.expected ?? ""),
          actual: String(args.actual ?? ""),
          variance: String(args.variance ?? "0"),
          disposition: String(args.disposition || "Not yet concluded"),
          status: "Open",
          createdAt: new Date().toISOString(),
        };
        const outcome = await handleCommand(
          paths,
          meta.id,
          {
            role: "preparer",
            by: actor,
            agentRunId,
            expectedRev: args.expectedRev,
            command: { id: `CMD-${randomUUID()}`, action: "sync", actor, changes: { exceptions: [row, ...exceptions] }, history: [] },
          },
          { source: "mcp", enforcePreparerOnly: true, agentRunId },
        );
        if (outcome.error) throwCommandError(outcome);
        payload = { ...outcome.body, exception: row };
        summary = `Raised exception ${row.id}`;
        break;
      }
      if (args.action === "clear") {
        if (!args.id || !args.evidence) throw new Error("Clearing an exception requires id and evidence.");
        const idx = exceptions.findIndex((e) => String(e.id).toLowerCase() === String(args.id).toLowerCase());
        if (idx === -1) throw new Error(`Exception "${args.id}" not found.`);
        exceptions[idx] = {
          ...exceptions[idx],
          status: "Cleared",
          clearedEvidence: String(args.evidence),
          clearedAt: new Date().toISOString(),
          clearedBy: actor,
          clearedNote: String(args.note || ""),
        };
        const outcome = await handleCommand(
          paths,
          meta.id,
          {
            role: "preparer",
            by: actor,
            agentRunId,
            expectedRev: args.expectedRev,
            command: { id: `CMD-${randomUUID()}`, action: "sync", actor, changes: { exceptions }, history: [] },
          },
          { source: "mcp", enforcePreparerOnly: true, agentRunId },
        );
        if (outcome.error) throwCommandError(outcome);
        payload = { ...outcome.body, exception: exceptions[idx] };
        summary = `Cleared exception ${args.id}`;
        break;
      }
      throw new Error(`Unsupported exception action "${args.action}".`);
    }

    case "propose_journal": {
      const { model, meta } = safeEngagement(paths, args.engagementId);
      engagementId = meta.id;
      const eng = fullEngagement(model, meta.id);
      const journals = Array.isArray(eng.journals) ? eng.journals.map((j) => ({ ...j })) : [];
      const description = String(args.description || "").trim();
      const row = {
        id: nextId("JNL", journals),
        type: String(args.type || "AUD").toUpperCase(),
        drAccount: String(args.drAccount),
        drStmt: String(args.drStmt || "BS").trim() || "BS",
        crAccount: String(args.crAccount),
        crStmt: String(args.crStmt || "BS").trim() || "BS",
        amount: args.amount,
        ...(args.drAmount !== undefined ? { drAmount: args.drAmount } : {}),
        ...(args.crAmount !== undefined ? { crAmount: args.crAmount } : {}),
        assertion: String(args.assertion || "Accuracy").trim() || "Accuracy",
        owner: String(args.owner || actor || "Preparer").trim() || "Preparer",
        basis: String(args.basis || description || "Proposed via MCP").trim(),
        description,
        status: "Proposed",
      };
      const outcome = await handleCommand(
        paths,
        meta.id,
        {
          role: "preparer",
          by: actor,
          agentRunId,
          expectedRev: args.expectedRev,
          command: { id: `CMD-${randomUUID()}`, action: "sync", actor, changes: { journals: [row, ...journals] }, history: [] },
        },
        { source: "mcp", enforcePreparerOnly: true, agentRunId },
      );
      if (outcome.error) throwCommandError(outcome);
      payload = { ...outcome.body, journal: row };
      summary = `Proposed ${row.type} journal ${row.id}`;
      break;
    }

    case "update_completion": {
      const { model, meta } = safeEngagement(paths, args.engagementId);
      engagementId = meta.id;
      const eng = fullEngagement(model, meta.id);
      const merged = { ...(eng?.completion || {}), ...(args.completion || {}) };
      await refuseAuditorDecisions("completion", eng?.completion, merged);
      const outcome = await handleCommand(
        paths,
        meta.id,
        {
          role: "preparer",
          by: actor,
          agentRunId,
          expectedRev: args.expectedRev,
          command: { id: `CMD-${randomUUID()}`, action: "sync", actor, changes: { completion: merged }, history: [] },
        },
        { source: "mcp", enforcePreparerOnly: true, agentRunId },
      );
      if (outcome.error) throwCommandError(outcome);
      payload = outcome.body;
      summary = `Updated completion (${Object.keys(args.completion || {}).join(", ")})`;
      break;
    }

    case "get_closeout_readiness": {
      const { meta } = safeEngagement(paths, args.engagementId);
      engagementId = meta.id;
      payload = await computeReadiness(paths, meta);
      summary = `Close-out readiness: ready=${Boolean(payload.ready)}`;
      break;
    }

    case "export_and_verify_workbook": {
      const { model, meta } = safeEngagement(paths, args.engagementId);
      engagementId = meta.id;
      const kind = String(args.kind);
      let engArgs = [];
      let input = null;
      if (kind === "wp-xlsx") {
        if (!args.section) throw new Error("section is required for wp-xlsx export.");
        engArgs = ["export-wp", "--folder", meta.folderName, "--section", String(args.section), "--context", "-"];
        if (args.templateMode) engArgs.push("--template");
        const bridge = await loadAreaBridge();
        input = JSON.stringify(bridge.__error ? {} : bridge.buildExportContext(fullEngagement(model, meta.id), args.section));
      } else if (kind === "allocation-xlsx") {
        engArgs = ["export-allocation", "--folder", meta.folderName];
      } else if (kind === "closeout-pack") {
        engArgs = ["export-closeout", "--folder", meta.folderName];
      } else if (kind === "client-request") {
        engArgs = ["export-client-request", "--folder", meta.folderName];
      } else if (kind === "history-md" || kind === "history-csv") {
        engArgs = ["export-history", "--folder", meta.folderName];
      } else if (kind === "verify-archive") {
        engArgs = ["verify-archive", "--folder", meta.folderName];
      } else if (kind === "letter") {
        if (!args.letter) throw new Error("letter is required: name the letter or report to draft.");
        engArgs = ["export-letter", "--folder", meta.folderName, "--kind", String(args.letter), "--item", String(args.item || "")];
      } else if (kind === "file-papers") {
        engArgs = ["export-file-papers", "--folder", meta.folderName, "--context", "-"];
        const bridge = await loadAreaBridge();
        input = JSON.stringify(bridge.__error ? {} : bridge.buildFileContext());
      } else {
        throw new Error(`Unsupported export kind "${kind}".`);
      }
      const res = await runEngine(paths, ["--error-format", "json", ...engArgs], { input });
      if (res.code !== 0) throw new Error(String(res.stderr || res.stdout || `${kind} failed`).trim().split(/\r?\n/)[0]);
      if (kind !== "verify-archive") await syncAll(paths);
      payload = parseEngineJson(res.stdout) || {};
      summary = `Completed ${kind}`;
      break;
    }

    default:
      throw new Error(`Unknown MCP tool: "${toolName}"`);
  }

  const durationMs = Date.now() - started;
  const pauseRequested = agentRunId ? isPauseRequested(paths, agentRunId) : false;
  if (agentRunId || toolName.startsWith("update_") || toolName.startsWith("propose_") || toolName === "upload_and_index_evidence") {
    logAgentEvent(
      paths,
      agentRunId || `RUN-MCP-${randomUUID().slice(0, 8)}`,
      {
        agentName: actor,
        engagementId,
        tool: toolName,
        summary,
        targetRef,
        durationMs,
        status: pauseRequested ? "paused" : "running",
      },
      hub,
    );
  }
  return {
    ...payload,
    ...(pauseRequested ? { pauseRequested: true } : {}),
  };
}

/* --------------------------------------------------------- Resource Reader */

async function readResource(paths, uri) {
  const cleanUri = String(uri || "").trim();
  if (cleanUri === "eaf://engagements") {
    const model = readLive(paths.liveFile);
    return { uri: cleanUri, mimeType: "application/json", text: JSON.stringify(summaries(model), null, 2) };
  }
  if (cleanUri === "eaf://standards/senior-checklist") {
    const file = path.join(paths.engineDir, "senior-checklist.json");
    const checklist = readJsonSafe(file, []);
    return { uri: cleanUri, mimeType: "application/json", text: JSON.stringify(checklist, null, 2) };
  }
  const briefMatch = cleanUri.match(/^eaf:\/\/engagement\/([^/]+)\/brief$/);
  if (briefMatch) {
    const { model, meta } = safeEngagement(paths, decodeURIComponent(briefMatch[1]));
    const eng = fullEngagement(model, meta.id);
    const brief = {
      id: eng.id,
      folderName: eng.folderName,
      clientName: eng.clientName,
      fy: eng.fy,
      yearEnd: eng.yearEnd,
      framework: eng.framework,
      referenceScheme: eng.referenceScheme || "international",
      status: eng.status,
      sealed: Boolean(eng.sealed),
      revision: eng.revision,
      materiality: eng.materiality,
      counts: {
        sections: (eng.sections || []).length,
        exceptions: (eng.exceptions || []).length,
        openExceptions: (eng.exceptions || []).filter((e) => e.status === "Open").length,
        journals: (eng.journals || []).length,
        samples: (eng.samples || []).length,
        evidence: (eng.evidence || []).length,
      },
    };
    return { uri: cleanUri, mimeType: "application/json", text: JSON.stringify(brief, null, 2) };
  }
  const wfMatch = cleanUri.match(/^eaf:\/\/engagement\/([^/]+)\/workflow$/);
  if (wfMatch) {
    const { meta } = safeEngagement(paths, decodeURIComponent(wfMatch[1]));
    const wf = await computeWorkflow(paths, meta);
    return { uri: cleanUri, mimeType: "application/json", text: JSON.stringify(wf, null, 2) };
  }
  const areaMatch = cleanUri.match(/^eaf:\/\/engagement\/([^/]+)\/areas\/([^/]+)$/);
  if (areaMatch) {
    const { model, meta } = safeEngagement(paths, decodeURIComponent(areaMatch[1]));
    const areaId = decodeURIComponent(areaMatch[2]);
    const bridge = await loadAreaBridge();
    const detail = !bridge.__error && bridge.getAreaDetail
      ? bridge.getAreaDetail(areaId, { scheme: meta.referenceScheme || "international" })
      : null;
    const eng = fullEngagement(model, meta.id);
    const saved = (eng.sections || []).find(
      (s) => String(s.areaId || s.code || s.id).toLowerCase() === areaId.toLowerCase(),
    ) || null;
    return {
      uri: cleanUri,
      mimeType: "application/json",
      text: JSON.stringify({ areaId, catalog: detail, saved }, null, 2),
    };
  }
  throw new Error(`Unknown resource URI: ${cleanUri}`);
}

/* ---------------------------------------------------------- Prompt Builder */

function getPrompt(name, args = {}) {
  const engId = args.engagementId || "<engagementId>";
  const areaId = args.areaId || "<areaId>";
  const prompts = {
    "run-full-audit": {
      description: "Orchestrate an end-to-end 10-phase ISA audit loop with mandatory HITL checkpoints.",
      messages: [{
        role: "user",
        content: {
          type: "text",
          text:
            `Start an agent run for engagement ${engId} via start_agent_run. ` +
            `Repeatedly call get_workflow_status and get_next_actions across phases 00_setup..09_review_seal. ` +
            `Log each step with log_agent_step. Never fabricate evidence, never self-approve reviewer/partner gates, ` +
            `and pause cleanly via request_human_approval or whenever pauseRequested is true.`,
        },
      }],
    },
    "run-planning-phase": {
      description: "Execute planning, materiality proposal, risk assessment, and walkthroughs.",
      messages: [{
        role: "user",
        content: {
          type: "text",
          text:
            `For engagement ${engId}, read eaf://engagement/${engId}/brief, update planning via update_planning ` +
            `(continuanceOrAcceptance, risks, walkthroughs using designImplemented/relianceDecision), ` +
            `propose materiality via propose_materiality (which opens a HITL checkpoint), and pause for confirmation.`,
        },
      }],
    },
    "run-substantive-area": {
      description: "Perform substantive testing and calculator validation for one audit area.",
      messages: [{
        role: "user",
        content: {
          type: "text",
          text:
            `For engagement ${engId} and area ${areaId}, read eaf://engagement/${engId}/areas/${areaId} and ` +
            `get_schedule_schema. Perform sampling/vouching, verify evidence via list_evidence, save schedules via ` +
            `update_schedule, verify zero blockers with evaluate_area_calculator, and raise exceptions for variances.`,
        },
      }],
    },
    "run-completion-phase": {
      description: "Complete final analytics, estimates, going concern, and close-out readiness checks.",
      messages: [{
        role: "user",
        content: {
          type: "text",
          text:
            `For engagement ${engId}, update finalAnalytics, estimates, subsequentEvents, and goingConcern via ` +
            `update_completion. Run get_closeout_readiness and fix or escalate every blocker. When ready, call ` +
            `request_human_approval with type "senior_review_submission".`,
        },
      }],
    },
    "address-review-notes": {
      description: "Resolve open exceptions and review notes, then resubmit for human review.",
      messages: [{
        role: "user",
        content: {
          type: "text",
          text:
            `For engagement ${engId}, inspect open exceptions via manage_exception(action="list") and review status ` +
            `via get_engagement. Gather supporting evidence, clear resolved exceptions with evidence references, ` +
            `log each update with log_agent_step, and submit a working_paper_review checkpoint when complete.`,
        },
      }],
    },
  };
  const prompt = prompts[name];
  if (!prompt) throw new Error(`Unknown prompt: "${name}"`);
  return prompt;
}

/* ----------------------------------------------------- JSON-RPC Dispatcher */

export async function dispatchMcpMessage(msg, { paths, hub = null }) {
  if (!msg || typeof msg !== "object") {
    return { jsonrpc: "2.0", id: null, error: { code: -32600, message: "Invalid JSON-RPC request." } };
  }
  const { id, method, params } = msg;

  // Notifications require no response.
  if (method === "notifications/initialized" || method === "notifications/cancelled") {
    return null;
  }

  try {
    if (method === "initialize") {
      return {
        jsonrpc: "2.0",
        id,
        result: {
          protocolVersion: negotiateProtocolVersion(params?.protocolVersion),
          capabilities: {
            tools: { listChanged: false },
            resources: { subscribe: false, listChanged: false },
            prompts: { listChanged: false },
          },
          serverInfo: SERVER_INFO,
        },
      };
    }
    if (method === "ping") {
      return { jsonrpc: "2.0", id, result: {} };
    }
    if (method === "tools/list") {
      return { jsonrpc: "2.0", id, result: { tools: MCP_TOOLS } };
    }
    if (method === "tools/call") {
      const toolName = String(params?.name || "");
      const toolArgs = params?.arguments || {};
      const result = await executeTool(paths, toolName, toolArgs, hub);
      return {
        jsonrpc: "2.0",
        id,
        result: {
          content: [{ type: "text", text: JSON.stringify(result, null, 2) }],
          structuredContent: result,
          isError: false,
        },
      };
    }
    if (method === "resources/list") {
      return { jsonrpc: "2.0", id, result: { resources: MCP_RESOURCES } };
    }
    if (method === "resources/read") {
      const resource = await readResource(paths, params?.uri);
      return {
        jsonrpc: "2.0",
        id,
        result: { contents: [resource] },
      };
    }
    if (method === "prompts/list") {
      return { jsonrpc: "2.0", id, result: { prompts: MCP_PROMPTS } };
    }
    if (method === "prompts/get") {
      const prompt = getPrompt(String(params?.name || ""), params?.arguments || {});
      return { jsonrpc: "2.0", id, result: prompt };
    }
    return {
      jsonrpc: "2.0",
      id: id ?? null,
      error: { code: -32601, message: `Method not found: ${method}` },
    };
  } catch (err) {
    const message = err && err.message ? err.message : String(err);
    if (method === "tools/call") {
      const structuredError = {
        error: message,
        ...(err && err.code ? { code: err.code } : {}),
        ...(err && err.details && typeof err.details === "object" ? err.details : {}),
      };
      return {
        jsonrpc: "2.0",
        id,
        result: {
          content: [{ type: "text", text: JSON.stringify(structuredError) }],
          structuredContent: structuredError,
          isError: true,
        },
      };
    }
    return {
      jsonrpc: "2.0",
      id: id ?? null,
      error: { code: -32000, message },
    };
  }
}

/* ---------------------------------------------------------- HTTP Transport */

export async function handleHttpMcp(req, res, ctx = {}) {
  const paths = ctx.paths || resolveWorkspace(RELEASE_DIR);
  const hub = ctx.hub || null;
  let body = ctx.body;
  if (body === undefined) {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const raw = Buffer.concat(chunks).toString("utf8");
    try {
      body = raw.trim() ? JSON.parse(raw) : {};
    } catch {
      res.writeHead(400, { "Content-Type": "application/json; charset=utf-8" });
      res.end(JSON.stringify({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } }));
      return;
    }
  }

  if (Array.isArray(body)) {
    const responses = [];
    for (const msg of body) {
      const resp = await dispatchMcpMessage(msg, { paths, hub });
      if (resp !== null) responses.push(resp);
    }
    res.writeHead(200, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
    res.end(JSON.stringify(responses));
    return;
  }

  const resp = await dispatchMcpMessage(body, { paths, hub });
  if (resp === null) {
    res.writeHead(202, { "Cache-Control": "no-store" });
    res.end();
    return;
  }
  res.writeHead(200, { "Content-Type": "application/json; charset=utf-8", "Cache-Control": "no-store" });
  res.end(JSON.stringify(resp));
}

/* --------------------------------------------------------- Stdio Transport */

export function startStdioMcpServer({ root = null, installDir = RELEASE_DIR } = {}) {
  const env = { ...process.env };
  if (root) {
    env.EAF_DATA = root;
    env.EAF_ROOT = root;
  }
  const paths = resolveWorkspace(installDir, env);
  const rl = readline.createInterface({ input: process.stdin, terminal: false });

  rl.on("line", async (line) => {
    const trimmed = line.trim();
    if (!trimmed) return;
    let msg;
    try {
      msg = JSON.parse(trimmed);
    } catch {
      process.stdout.write(
        `${JSON.stringify({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } })}\n`,
      );
      return;
    }
    const resp = await dispatchMcpMessage(msg, { paths, hub: null });
    if (resp !== null) {
      process.stdout.write(`${JSON.stringify(resp)}\n`);
    }
  });

  rl.on("close", () => {
    process.exit(0);
  });
}

const invokedDirectly = isInvokedDirectly(import.meta.url);

if (invokedDirectly) {
  const argv = process.argv.slice(2);
  let root = null;
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === "--root" || argv[i] === "--data") {
      root = argv[i + 1] || null;
      i += 1;
    } else if (argv[i].startsWith("--root=")) {
      root = argv[i].slice("--root=".length);
    } else if (argv[i].startsWith("--data=")) {
      root = argv[i].slice("--data=".length);
    }
  }
  startStdioMcpServer({ root });
}
