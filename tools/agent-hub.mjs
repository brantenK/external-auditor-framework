/**
 * tools/agent-hub.mjs - real-time agent telemetry, HITL checkpoints, and SSE hub.
 *
 * Manages:
 *   1. <dataRoot>/_engine/agent-events.ndjson  (append-only run lifecycle & tool stream)
 *   2. <engagementDir>/checkpoints.json        (delegates to engine when supported,
 *                                               with atomic locked fallback)
 *   3. fs.watch + polling fallback on live.ndjson and agent-events.ndjson,
 *      powering GET /api/events SSE streams.
 *
 * Node 22, zero npm dependencies.
 */
import { randomUUID } from "node:crypto";
import { EventEmitter } from "node:events";
import fs from "node:fs";
import path from "node:path";

import {
  appendAudit,
  parseEngineJson,
  readJsonSafe,
  readLive,
  revisionOf,
  runEngine,
  withFileLock,
  writeAtomic,
} from "./command.mjs";

export const CHECKPOINT_TYPES = Object.freeze([
  "materiality_proposal",
  "sampling_plan",
  "working_paper_review",
  "exception_disposition",
  "journal_proposal",
  "senior_review_submission",
]);

export const CHECKPOINT_STATUSES = Object.freeze([
  "pending",
  "approved",
  "approved_with_edits",
  "rejected",
]);

export const DECIDE_ROLES = Object.freeze(["reviewer", "partner"]);

function eventsFileFor(paths) {
  return paths.agentEventsFile || path.join(paths.dataRoot, "_engine", "agent-events.ndjson");
}


export function inferPhaseFromEvent(payload = {}, fallbackPhase = "00_setup") {
  const explicit = String(payload.phase || "").trim();
  if (explicit && explicit !== "00_setup") return explicit;
  const hay = [payload.tool, payload.eventType, payload.summary, payload.targetRef].filter(Boolean).join(" ").toLowerCase();
  if (!hay) return explicit || fallbackPhase || "00_setup";
  if (/\b(seal|unseal|closeout|signoff|sign_off|senior_review|review_point|review_checklist|complete_agent_run|verify_archive)/.test(hay)) return "09_review_seal";
  if (/\b(completion|subsequent_events|going_concern|representation|audit_opinion|reporting)/.test(hay)) return "08_completion";
  if (/\b(export_working_paper|export_wp|working_paper|workbook|lead_sheet|leadsheet|wp_export)/.test(hay)) return "07_working_papers";
  if (/\b(journal|exception|misstatement|finding|aje|pje|rcl)/.test(hay)) return "06_findings_journals";
  if (/\b(save_section|substantive|vouch|assertion|procedure|test_sample|evidence|analytical|calculator)/.test(hay)) return "05_substantive_testing";
  if (/\b(sample|sampling|isa_530|select_sample|save_samples|stratum)/.test(hay)) return "04_sampling";
  if (/\b(reconcil|tb_gl|tie_out|tieout|subledger_recon)/.test(hay)) return "03_reconciliation";
  if (/\b(materiality|planning|risk|acceptance|independence|scope|allocation)/.test(hay)) return "02_planning_materiality";
  if (/\b(import_tb|import_gl|import_py|import_subledger|age_analysis|ingest|upload_source|stage_import)/.test(hay)) return "01_data_ingestion";
  return explicit || fallbackPhase || "00_setup";
}

function appendEventRecord(paths, event) {
  const file = eventsFileFor(paths);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const record = {
    id: event.id || `EVT-${randomUUID().slice(0, 12)}`,
    at: event.at || new Date().toISOString(),
    runId: String(event.runId || ""),
    agentName: String(event.agentName || "agent"),
    model: String(event.model || ""),
    engagementId: event.engagementId ?? null,
    phase: String(event.phase || "00_setup"),
    status: String(event.status || "running"),
    heartbeatAt: event.heartbeatAt || new Date().toISOString(),
    pauseRequested: Boolean(event.pauseRequested),
    tool: event.tool ?? null,
    summary: String(event.summary || ""),
    targetRef: event.targetRef ?? null,
    beforeSummary: event.beforeSummary ?? null,
    afterSummary: event.afterSummary ?? null,
    evidenceRefs: Array.isArray(event.evidenceRefs) ? event.evidenceRefs.map(String) : [],
    durationMs: Number.isFinite(Number(event.durationMs)) ? Number(event.durationMs) : null,
    ...(event.eventType ? { eventType: String(event.eventType) } : {}),
    ...(event.meta && typeof event.meta === "object" ? { meta: event.meta } : {}),
  };
  fs.appendFileSync(file, `${JSON.stringify(record)}\n`, "utf8");
  return record;
}

export function readAgentEvents(paths, { runId = null, engagementId = null, limit = 500 } = {}) {
  const file = eventsFileFor(paths);
  if (!fs.existsSync(file)) return [];
  const rows = [];
  for (const line of fs.readFileSync(file, "utf8").split(/\r?\n/)) {
    if (!line.trim()) continue;
    try {
      const row = JSON.parse(line);
      if (runId && row.runId !== runId) continue;
      if (engagementId && row.engagementId !== engagementId) continue;
      rows.push(row);
    } catch {
      /* ignore corrupt trailing line */
    }
  }
  return limit > 0 ? rows.slice(-limit) : rows;
}

function foldRuns(events) {
  const byRun = new Map();
  for (const evt of events) {
    if (!evt.runId) continue;
    const existing = byRun.get(evt.runId) || {
      runId: evt.runId,
      agentName: evt.agentName || "agent",
      model: evt.model || "",
      engagementId: evt.engagementId ?? null,
      phase: evt.phase || "00_setup",
      status: "running",
      startedAt: evt.at,
      heartbeatAt: evt.heartbeatAt || evt.at,
      completedAt: null,
      pauseRequested: false,
      summary: "",
      eventCount: 0,
      lastTool: null,
      events: [],
    };
    existing.agentName = evt.agentName || existing.agentName;
    existing.model = evt.model || existing.model;
    existing.engagementId = evt.engagementId ?? existing.engagementId;
    existing.phase = evt.phase || existing.phase;
    const isTerminalRunEvt = ["run_completed", "run_failed", "run_stopped"].includes(evt.eventType)
      || evt.tool === "complete_agent_run";
    const isRunLifecycleEvt = isTerminalRunEvt
      || ["run_started", "pause_requested", "resumed", "awaiting_human"].includes(evt.eventType)
      || evt.tool === "start_agent_run";
    if (isTerminalRunEvt) {
      existing.status = evt.status || "completed";
      existing.completedAt = evt.at;
    } else if (isRunLifecycleEvt) {
      existing.status = evt.status || existing.status;
    } else if (evt.status === "awaiting_human" || evt.status === "paused") {
      existing.status = evt.status;
    } else if (!existing.completedAt && !["paused", "awaiting_human"].includes(existing.status)) {
      existing.status = "running";
    }
    existing.heartbeatAt = evt.heartbeatAt || evt.at;
    existing.summary = evt.summary || existing.summary;
    existing.eventCount += 1;
    if (evt.tool) existing.lastTool = evt.tool;
    if (evt.eventType === "pause_requested") existing.pauseRequested = true;
    else if (evt.eventType === "resumed") existing.pauseRequested = false;
    else if (typeof evt.pauseRequested === "boolean") existing.pauseRequested = evt.pauseRequested;
    existing.events.push(evt);
    byRun.set(evt.runId, existing);
  }
  return [...byRun.values()].sort((a, b) => String(b.heartbeatAt).localeCompare(String(a.heartbeatAt)));
}

export function listAgentRuns(paths, { engagementId = null, status = null, includeEvents = false, limit = 50 } = {}) {
  const events = readAgentEvents(paths, { engagementId, limit: 5000 });
  let runs = foldRuns(events);
  if (status) runs = runs.filter((r) => r.status === status);
  runs = runs.slice(0, limit);
  if (!includeEvents) {
    return runs.map(({ events: _events, ...rest }) => rest);
  }
  return runs.map((r) => ({ ...r, events: r.events.slice(-100) }));
}

export function getAgentRun(paths, runId, { includeEvents = true } = {}) {
  if (!runId) return null;
  const events = readAgentEvents(paths, { runId, limit: 2000 });
  if (!events.length) return null;
  const run = foldRuns(events)[0];
  if (!includeEvents) {
    const { events: _events, ...rest } = run;
    return rest;
  }
  return run;
}

export function isPauseRequested(paths, runId) {
  const run = getAgentRun(paths, runId, { includeEvents: false });
  return Boolean(run && run.pauseRequested);
}

export function startAgentRun(paths, payload = {}, hub = null) {
  const runId = String(payload.runId || `RUN-${randomUUID().slice(0, 12)}`);
  const event = appendEventRecord(paths, {
    runId,
    eventType: "run_started",
    agentName: payload.agentName || payload.agent || "agent",
    model: payload.model || "",
    engagementId: payload.engagementId ?? null,
    phase: payload.phase || "00_setup",
    status: "running",
    pauseRequested: false,
    tool: "start_agent_run",
    summary: payload.summary || `Started ${payload.agentName || "agent"} run`,
    targetRef: payload.targetRef ?? null,
    evidenceRefs: payload.evidenceRefs || [],
    durationMs: 0,
  });
  hub?.emit("agent_event", event);
  return { run: getAgentRun(paths, runId, { includeEvents: false }), event };
}

export function logAgentEvent(paths, runId, payload = {}, hub = null) {
  const existing = getAgentRun(paths, runId, { includeEvents: false });
  const event = appendEventRecord(paths, {
    runId: String(runId || `RUN-${randomUUID().slice(0, 12)}`),
    eventType: payload.eventType || "step",
    agentName: payload.agentName || existing?.agentName || "agent",
    model: payload.model || existing?.model || "",
    engagementId: payload.engagementId ?? existing?.engagementId ?? null,
    phase: inferPhaseFromEvent(payload, existing?.phase || "00_setup"),
    status: payload.status || (existing?.pauseRequested ? "paused" : (["step", "tool_call"].includes(payload.eventType || "step") ? "completed" : (existing?.status || "running"))),
    pauseRequested: payload.pauseRequested !== undefined ? Boolean(payload.pauseRequested) : Boolean(existing?.pauseRequested),
    tool: payload.tool ?? null,
    summary: payload.summary || "",
    targetRef: payload.targetRef ?? null,
    beforeSummary: payload.beforeSummary ?? null,
    afterSummary: payload.afterSummary ?? null,
    evidenceRefs: payload.evidenceRefs || [],
    durationMs: payload.durationMs ?? null,
    meta: payload.meta,
  });
  hub?.emit("agent_event", event);
  return { event, pauseRequested: Boolean(event.pauseRequested) };
}

export function completeAgentRun(paths, runId, payload = {}, hub = null) {
  const existing = getAgentRun(paths, runId, { includeEvents: false });
  const finalStatus = payload.status || "completed";
  const event = appendEventRecord(paths, {
    runId: String(runId),
    eventType: "run_completed",
    agentName: payload.agentName || existing?.agentName || "agent",
    model: payload.model || existing?.model || "",
    engagementId: payload.engagementId ?? existing?.engagementId ?? null,
    phase: payload.phase || "09_review_seal",
    status: finalStatus,
    pauseRequested: false,
    tool: "complete_agent_run",
    summary: payload.summary || `Run ${finalStatus}`,
    targetRef: payload.targetRef ?? null,
    evidenceRefs: payload.evidenceRefs || [],
    durationMs: payload.durationMs ?? null,
  });
  hub?.emit("agent_event", event);
  return { run: getAgentRun(paths, runId, { includeEvents: false }), event };
}

export function pauseAgentRun(paths, runId, payload = {}, hub = null) {
  const existing = getAgentRun(paths, runId, { includeEvents: false });
  if (!existing) return null;
  const event = appendEventRecord(paths, {
    runId,
    eventType: "pause_requested",
    agentName: existing.agentName,
    model: existing.model,
    engagementId: existing.engagementId,
    phase: existing.phase,
    status: "paused",
    pauseRequested: true,
    tool: "pause",
    summary: payload.reason || `Pause requested by ${payload.by || "human reviewer"}`,
    targetRef: payload.targetRef ?? null,
  });
  hub?.emit("agent_event", event);
  return { run: getAgentRun(paths, runId, { includeEvents: false }), event };
}

export function resumeAgentRun(paths, runId, payload = {}, hub = null) {
  const existing = getAgentRun(paths, runId, { includeEvents: false });
  if (!existing) return null;
  const event = appendEventRecord(paths, {
    runId,
    eventType: "resumed",
    agentName: existing.agentName,
    model: existing.model,
    engagementId: existing.engagementId,
    phase: existing.phase,
    status: "running",
    pauseRequested: false,
    tool: "resume",
    summary: payload.reason || `Resumed by ${payload.by || "human reviewer"}`,
    targetRef: payload.targetRef ?? null,
  });
  hub?.emit("agent_event", event);
  return { run: getAgentRun(paths, runId, { includeEvents: false }), event };
}

/* ----------------------------------------------------------- checkpoints */

function checkpointsPath(paths, folderName) {
  return path.join(paths.dataRoot, folderName, "checkpoints.json");
}

function readLocalCheckpoints(paths, folderName) {
  const file = checkpointsPath(paths, folderName);
  const raw = readJsonSafe(file, null);
  if (Array.isArray(raw)) return raw;
  if (raw && Array.isArray(raw.checkpoints)) return raw.checkpoints;
  return [];
}

export function listPendingCheckpoints(paths, folderName) {
  return readLocalCheckpoints(paths, folderName).filter((c) => c && c.status === "pending");
}

function writeLocalCheckpoints(paths, folderName, checkpoints) {
  const file = checkpointsPath(paths, folderName);
  writeAtomic(
    file,
    `${JSON.stringify({ schema: 1, updatedAt: new Date().toISOString(), checkpoints }, null, 2)}\n`,
  );
  return file;
}

function shouldFallback(result) {
  if (!result || result.code === 0) return false;
  const text = `${result.stderr || ""}\n${result.stdout || ""}`;
  return /invalid choice|unrecognized|unknown command|no such|not implemented/i.test(text);
}

export async function listCheckpoints(paths, meta, { status = null } = {}) {
  const result = await runEngine(paths, ["--error-format", "json", "list-checkpoints", "--folder", meta.folderName]);
  let checkpoints = null;
  if (result.code === 0) {
    const parsed = parseEngineJson(result.stdout);
    if (Array.isArray(parsed)) checkpoints = parsed;
    else if (parsed && Array.isArray(parsed.checkpoints)) checkpoints = parsed.checkpoints;
    else if (parsed && Array.isArray(parsed.items)) checkpoints = parsed.items;
  } else if (!shouldFallback(result)) {
    throw Object.assign(new Error(String(result.stderr || "Failed to list checkpoints.").trim()), { statusCode: 422 });
  }
  if (checkpoints === null) {
    checkpoints = readLocalCheckpoints(paths, meta.folderName);
  }
  if (status) checkpoints = checkpoints.filter((c) => c.status === status);
  return checkpoints;
}

export async function requestCheckpoint(paths, meta, payload = {}, hub = null) {
  const cpType = String(payload.type || "").trim();
  if (!CHECKPOINT_TYPES.includes(cpType)) {
    throw Object.assign(
      new Error(`Invalid checkpoint type "${cpType}". Allowed: ${CHECKPOINT_TYPES.join(", ")}`),
      { statusCode: 422, code: "EVALIDATION" },
    );
  }
  const requestBody = {
    folder: meta.folderName,
    engagementId: meta.id,
    type: cpType,
    phase: String(payload.phase || "02_planning_materiality"),
    title: String(payload.title || cpType.replace(/_/g, " ")),
    summary: String(payload.summary || ""),
    proposal: payload.proposal && typeof payload.proposal === "object" ? payload.proposal : {},
    evidenceRefs: Array.isArray(payload.evidenceRefs) ? payload.evidenceRefs.map(String) : [],
    targetRef: payload.targetRef ?? null,
    calculatorBadge: payload.calculatorBadge ?? null,
    requestedBy: String(payload.requestedBy || payload.actor || "agent"),
    agentRunId: payload.agentRunId ?? null,
  };

  const result = await runEngine(paths, ["--error-format", "json", "request-checkpoint"], {
    input: JSON.stringify(requestBody),
  });
  let checkpoint = null;
  if (result.code === 0) {
    const parsed = parseEngineJson(result.stdout);
    checkpoint = parsed?.checkpoint || parsed || null;
  } else if (!shouldFallback(result)) {
    const msg = String(result.stderr || result.stdout || "Checkpoint request refused.").trim().split(/\r?\n/)[0];
    throw Object.assign(new Error(msg), { statusCode: 422, code: "EVALIDATION" });
  }

  if (!checkpoint) {
    checkpoint = await withFileLock(paths.writeLockFile, async () => {
      const list = readLocalCheckpoints(paths, meta.folderName);
      const item = {
        id: `CP-${randomUUID().slice(0, 8).toUpperCase()}`,
        engagementId: meta.id,
        folderName: meta.folderName,
        type: requestBody.type,
        phase: requestBody.phase,
        title: requestBody.title,
        summary: requestBody.summary,
        proposal: requestBody.proposal,
        evidenceRefs: requestBody.evidenceRefs,
        targetRef: requestBody.targetRef,
        calculatorBadge: requestBody.calculatorBadge,
        status: "pending",
        requestedBy: requestBody.requestedBy,
        agentRunId: requestBody.agentRunId,
        requestedAt: new Date().toISOString(),
        decidedBy: null,
        decidedRole: null,
        decidedAt: null,
        approvalSource: null,
        decisionNote: "",
        editedProposal: null,
      };
      list.unshift(item);
      writeLocalCheckpoints(paths, meta.folderName, list);
      return item;
    });
  }

  appendAudit(paths, {
    actor: requestBody.requestedBy,
    role: "preparer",
    source: payload.source || (requestBody.agentRunId ? "mcp" : "http"),
    agentRunId: requestBody.agentRunId,
    engagementId: meta.id,
    folder: meta.folderName,
    action: `checkpoint.request.${cpType}`,
    fields: [checkpoint.id],
    outcome: "applied",
  });

  hub?.emit("checkpoint_updated", { engagementId: meta.id, checkpoint });
  return checkpoint;
}

export async function decideCheckpoint(paths, meta, cpId, payload = {}, hub = null) {
  const decision = String(payload.decision || payload.status || "").trim();
  if (!["approved", "approved_with_edits", "rejected"].includes(decision)) {
    throw Object.assign(
      new Error("decision must be approved, approved_with_edits, or rejected."),
      { statusCode: 422, code: "EVALIDATION" },
    );
  }
  const role = String(payload.role || "").trim().toLowerCase();
  if (!DECIDE_ROLES.includes(role)) {
    throw Object.assign(
      new Error("Only a human reviewer or partner may decide a checkpoint."),
      { statusCode: 403, code: "EROLE" },
    );
  }
  const actor = String(payload.actor || payload.by || "").trim();
  if (!actor) {
    throw Object.assign(new Error("actor name is required to decide a checkpoint."), { statusCode: 422, code: "EACTOR" });
  }
  const approvalSource = String(payload.approvalSource || "").trim();
  if (!approvalSource) {
    throw Object.assign(
      new Error("approvalSource reference is required to decide a checkpoint."),
      { statusCode: 403, code: "EAPPROVAL" },
    );
  }

  const body = {
    folder: meta.folderName,
    engagementId: meta.id,
    checkpointId: cpId,
    decision,
    status: decision,
    role,
    actor,
    approvalSource,
    note: String(payload.note || payload.decisionNote || ""),
    edits: payload.edits && typeof payload.edits === "object" ? payload.edits : null,
    ...(payload.approvalReceipt && typeof payload.approvalReceipt === "object" ? { approvalReceipt: payload.approvalReceipt } : {}),
    ...(payload.commandId ? { commandId: String(payload.commandId) } : {}),
  };

  const result = await runEngine(
    paths,
    ["--error-format", "json", "decide-checkpoint", "--role", role, "--approval-source", approvalSource],
    { input: JSON.stringify(body) },
  );
  let checkpoint = null;
  let applied = null;
  if (result.code === 0) {
    const parsed = parseEngineJson(result.stdout);
    checkpoint = parsed?.checkpoint || parsed || null;
    applied = parsed?.applied || null;
  } else if (!shouldFallback(result)) {
    const msg = String(result.stderr || result.stdout || "Checkpoint decision refused.").trim().split(/\r?\n/)[0];
    const status = /not found/i.test(msg) ? 404 : /role|approval|receipt|signed/i.test(msg) ? 403 : 422;
    throw Object.assign(new Error(msg), { statusCode: status, code: "ECHECKPOINT" });
  }

  if (!checkpoint) {
    checkpoint = await withFileLock(paths.writeLockFile, async () => {
      const list = readLocalCheckpoints(paths, meta.folderName);
      const idx = list.findIndex((c) => c.id === cpId);
      if (idx === -1) {
        throw Object.assign(new Error(`Checkpoint ${cpId} not found.`), { statusCode: 404, code: "ENOTFOUND" });
      }
      const next = {
        ...list[idx],
        status: decision,
        decidedBy: actor,
        decidedRole: role,
        decidedAt: new Date().toISOString(),
        approvalSource,
        decisionNote: body.note,
        editedProposal: body.edits,
      };
      list[idx] = next;
      writeLocalCheckpoints(paths, meta.folderName, list);
      return next;
    });
  }

  appendAudit(paths, {
    actor,
    role,
    source: payload.source || "http",
    approvalSource,
    engagementId: meta.id,
    folder: meta.folderName,
    action: `checkpoint.decide.${decision}`,
    fields: [cpId],
    outcome: "applied",
  });

  hub?.emit("checkpoint_updated", { engagementId: meta.id, checkpoint, applied });
  return { checkpoint, applied };
}

/* ----------------------------------------------------------- SSE event hub */

function statSignature(file) {
  try {
    const st = fs.statSync(file);
    return `${st.size}:${st.mtimeMs}`;
  } catch {
    return "";
  }
}

export function createEventHub(paths, { pollMs = 2000, heartbeatMs = 25000 } = {}) {
  const emitter = new EventEmitter();
  emitter.setMaxListeners(200);
  const clients = new Set();
  const watchers = [];
  let pollTimer = null;
  let heartbeatTimer = null;
  let started = false;
  let lastLiveSig = statSignature(paths.liveFile);
  let lastGlobalRev = "";
  let lastEventsSize = 0;

  try {
    const model = readLive(paths.liveFile);
    if (model.present) lastGlobalRev = revisionOf(model);
  } catch {
    lastGlobalRev = "";
  }
  try {
    const ef = eventsFileFor(paths);
    if (fs.existsSync(ef)) lastEventsSize = fs.statSync(ef).size;
  } catch {
    lastEventsSize = 0;
  }

  function broadcast(eventName, data) {
    const frame = `event: ${eventName}\ndata: ${JSON.stringify(data)}\n\n`;
    for (const res of clients) {
      try {
        res.write(frame);
      } catch {
        clients.delete(res);
      }
    }
    emitter.emit(eventName, data);
  }

  function checkLive() {
    const sig = statSignature(paths.liveFile);
    if (!sig || sig === lastLiveSig) return;
    lastLiveSig = sig;
    try {
      const model = readLive(paths.liveFile);
      const rev = revisionOf(model);
      if (rev !== lastGlobalRev) {
        lastGlobalRev = rev;
        broadcast("revision", {
          rev,
          syncedAt: model.syncedAt,
          engagements: [...model.engagements.values()].map((e) => ({
            id: e.id,
            folderName: e.folderName,
            revision: e.revision,
            status: e.status,
            updatedAt: e.updatedAt || "",
          })),
        });
      }
    } catch {
      /* ignore transient read while replacing */
    }
  }

  function checkAgentEvents() {
    const ef = eventsFileFor(paths);
    let size = 0;
    try {
      size = fs.existsSync(ef) ? fs.statSync(ef).size : 0;
    } catch {
      return;
    }
    if (size < lastEventsSize) lastEventsSize = 0;
    if (size === lastEventsSize) return;
    try {
      const fd = fs.openSync(ef, "r");
      const length = size - lastEventsSize;
      const buf = Buffer.allocUnsafe(length);
      fs.readSync(fd, buf, 0, length, lastEventsSize);
      fs.closeSync(fd);
      lastEventsSize = size;
      const chunk = buf.toString("utf8");
      for (const line of chunk.split(/\r?\n/)) {
        if (!line.trim()) continue;
        try {
          const evt = JSON.parse(line);
          broadcast("agent_event", evt);
        } catch {
          /* ignore partial line */
        }
      }
    } catch {
      /* retry on next tick */
    }
  }

  function watchDir(dir) {
    try {
      fs.mkdirSync(dir, { recursive: true });
      const watcher = fs.watch(dir, { persistent: false }, (_eventType, filename) => {
        const name = String(filename || "");
        if (!name || name === path.basename(paths.liveFile)) checkLive();
        if (!name || name === path.basename(eventsFileFor(paths))) checkAgentEvents();
      });
      watcher.on("error", () => {
        /* polling fallback handles reliability */
      });
      watchers.push(watcher);
    } catch {
      /* rely on polling fallback */
    }
  }

  function start() {
    if (started) return;
    started = true;
    watchDir(path.dirname(paths.liveFile));
    const eventsDir = path.dirname(eventsFileFor(paths));
    if (eventsDir !== path.dirname(paths.liveFile)) watchDir(eventsDir);

    pollTimer = setInterval(() => {
      checkLive();
      checkAgentEvents();
    }, pollMs);
    if (pollTimer.unref) pollTimer.unref();

    heartbeatTimer = setInterval(() => {
      broadcast("heartbeat", { at: new Date().toISOString(), clients: clients.size });
    }, heartbeatMs);
    if (heartbeatTimer.unref) heartbeatTimer.unref();
  }

  function stop() {
    started = false;
    while (watchers.length) {
      const w = watchers.pop();
      try {
        w.close();
      } catch {
        /* ignore */
      }
    }
    if (pollTimer) {
      clearInterval(pollTimer);
      pollTimer = null;
    }
    if (heartbeatTimer) {
      clearInterval(heartbeatTimer);
      heartbeatTimer = null;
    }
    for (const res of clients) {
      try {
        res.end();
      } catch {
        /* ignore */
      }
    }
    clients.clear();
  }

  function emit(eventName, data) {
    if (eventName === "agent_event") {
      try {
        const ef = eventsFileFor(paths);
        if (fs.existsSync(ef)) lastEventsSize = fs.statSync(ef).size;
      } catch {
        /* ignore */
      }
    }
    broadcast(eventName, data);
  }

  function sseHandler(req, res) {
    start();
    res.writeHead(200, {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-store, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    });
    res.write(`retry: 3000\n`);
    const model = readLive(paths.liveFile);
    const initialRev = revisionOf(model);
    res.write(`event: revision\ndata: ${JSON.stringify({ rev: initialRev, syncedAt: model.syncedAt, initial: true })}\n\n`);
    res.write(`event: heartbeat\ndata: ${JSON.stringify({ at: new Date().toISOString(), clients: clients.size + 1 })}\n\n`);
    clients.add(res);
    req.on("close", () => {
      clients.delete(res);
    });
  }

  return {
    start,
    stop,
    emit,
    sseHandler,
    on: (...args) => emitter.on(...args),
    off: (...args) => emitter.off(...args),
    get clientCount() {
      return clients.size;
    },
  };
}
