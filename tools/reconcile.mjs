#!/usr/bin/env node
/**
 * External Auditor Framework — reconciliation and fidelity gate.
 *
 *   node tools/reconcile.mjs [--root <data-root>] [--base <server-url>]
 *        [--from-card <state.json>] [--from-snapshot [disk-snapshot.js]]
 *        [--apply] [--by <actor>] [--json]
 *
 *   node tools/reconcile.mjs --fidelity [--root <data-root>] [--base <server-url>]
 *        [--payload-dir <dir>] [--report <file>] [--json]
 *
 * Report mode writes nothing. --apply writes only through
 * POST /api/engagements/:id/command so audit_engine.py remains authoritative.
 *
 * Node 22, zero npm dependencies.
 */

import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath, pathToFileURL } from "node:url";

import { DEFAULT_PORT, formatStamp } from "./cli-workspace.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const RELEASE_ROOT = path.resolve(HERE, "..");

const EXIT = { ok: 0, drift: 1, error: 2, rev: 3, locked: 4, notFound: 5, refused: 6, engine: 7 };

export const WRITABLE_FIELDS = [
  "clientName", "yearEnd", "framework", "reviewer", "caseWarePath", "pyNotes",
  "referenceScheme", "jurisdictionProfile",
  "materiality", "materialityConfirmedBy", "materialityConfirmedAt",
  "planning", "completion", "allocation",
  "sections", "exceptions", "journals",
];

/** Only a partner may confirm materiality; a migration never supplies it. */
const CONFIRMATION_FIELDS = new Set(["materialityConfirmedBy", "materialityConfirmedAt"]);

const HISTORY_ID = /^APP-[a-zA-Z0-9-]{8,80}$/;
const MAX_HISTORY_PER_COMMAND = 100;
const DEFAULT_BASE = `http://127.0.0.1:${DEFAULT_PORT}`;

const DERIVED_FIELDS = new Set([
  "rev", "revision", "syncedAt", "sourcePath",
  "folderName", "folderPath",
  "history", "historyCount", "lastAppCommand", "lastUpdate",
  "sealed", "sealedAt", "sealManifest", "sealedWorkingCopyChanged",
  "archiveVerifiedAt", "archiveFormat", "archiveGeneration", "archiveEvents",
  "review", "reviewStale", "reviewEventId",
  "evidence", "opexPack",
  "readiness", "closeout", "closeoutReadiness", "files", "engineVersion", "appVersion",
  "checklistDefinition", "reviewGate", "tbReconCount", "sampleCount", "approvalIdentities", "projectionToken",
]);

const ENGINE_IDENTITY_FIELDS = new Set(["legacyId", "legacyCollision"]);

export class ReconcileError extends Error {
  constructor(message, code = "ERECONCILE", details = undefined) {
    super(message);
    this.name = "ReconcileError";
    this.code = code;
    if (details !== undefined) this.details = details;
  }
}

export function isoNow(date = new Date()) {
  return formatStamp(date);
}

export function sha256Hex(value) {
  return crypto.createHash("sha256").update(value).digest("hex");
}

export function canonicalJson(value) {
  if (value === null) return "null";
  if (Array.isArray(value)) return `[${value.map((item) => canonicalJson(item)).join(",")}]`;
  if (typeof value === "object") {
    return `{${Object.keys(value).sort().map((key) => `${JSON.stringify(key)}:${canonicalJson(value[key])}`).join(",")}}`;
  }
  return JSON.stringify(value);
}

export function sameJson(left, right) {
  return canonicalJson(left) === canonicalJson(right);
}

function readText(file) {
  let text = fs.readFileSync(file, "utf8");
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
  return text;
}

function readJsonFile(file, label = file) {
  const text = readText(file);
  try {
    return { text, doc: JSON.parse(text) };
  } catch (err) {
    throw new ReconcileError(`${label} is not valid JSON: ${err.message}`, "EJSON");
  }
}

function exists(file) {
  try { return fs.statSync(file).isFile(); } catch { return false; }
}

function isDir(dir) {
  try { return fs.statSync(dir).isDirectory(); } catch { return false; }
}

function writeTextAtomic(file, text) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const temp = path.join(path.dirname(file), `.${path.basename(file)}.${crypto.randomBytes(6).toString("hex")}.tmp`);
  fs.writeFileSync(temp, text, { encoding: "utf8", flag: "wx" });
  fs.renameSync(temp, file);
}

export function resolveDataRoot(opts = {}) {
  const candidates = [];
  if (opts.root) candidates.push({ from: "--root", dir: path.resolve(opts.root) });
  if (process.env.EAF_DATA) candidates.push({ from: "EAF_DATA", dir: path.resolve(process.env.EAF_DATA) });
  if (process.env.EAF_ROOT) candidates.push({ from: "EAF_ROOT", dir: path.resolve(process.env.EAF_ROOT) });
  for (const configPath of [opts.config, path.join(RELEASE_ROOT, "workspace.json"), path.join(RELEASE_ROOT, "data", "workspace.json")].filter(Boolean)) {
    const file = path.resolve(configPath);
    if (!exists(file)) continue;
    try {
      const doc = JSON.parse(readText(file));
      const dir = doc && (doc.dataRoot || doc.root);
      if (dir) candidates.push({ from: file, dir: path.resolve(path.dirname(file), dir) });
    } catch (err) {
      throw new ReconcileError(`${file} is not readable JSON: ${err.message}`, "ECONFIG");
    }
  }
  candidates.push({ from: "default", dir: path.join(RELEASE_ROOT, "data") });
  for (const candidate of candidates) {
    if (isDir(candidate.dir)) return { dir: candidate.dir, from: candidate.from };
  }
  throw new ReconcileError("The External Auditor Framework data folder was not found. Pass --root <dir>.", "ENOROOT");
}

export function listEngagements(root) {
  const rows = [];
  for (const entry of fs.readdirSync(root, { withFileTypes: true })) {
    if (!entry.isDirectory() || entry.name.startsWith("_") || entry.name.startsWith(".")) continue;
    const folder = path.join(root, entry.name);
    const file = path.join(folder, "engagement.json");
    if (!exists(file)) continue;
    let doc = null;
    let problem = "";
    try { doc = JSON.parse(readText(file)); } catch (err) { problem = err.message; }
    rows.push({
      folderName: entry.name,
      folder,
      file,
      id: doc && doc.id ? String(doc.id) : "",
      doc,
      problem,
      sha256: sha256Hex(fs.readFileSync(file)),
    });
  }
  rows.sort((a, b) => a.folderName.localeCompare(b.folderName));
  return rows;
}

export function normaliseCardState(doc, where = "exported state") {
  let state = doc;
  if (state && typeof state === "object" && state.state && typeof state.state === "object") state = state.state;
  if (!state || typeof state !== "object" || Array.isArray(state)) {
    throw new ReconcileError(`${where} is not an object`, "ECARD");
  }
  if (!Array.isArray(state.engagements)) {
    throw new ReconcileError(`${where} has no engagements[] array`, "ECARD");
  }
  return {
    version: state.version,
    legacy: state.version !== 2,
    activeEngagementId: String(state.activeEngagementId || ""),
    preferences: state.preferences && typeof state.preferences === "object" ? state.preferences : {},
    engagements: state.engagements.filter((row) => row && typeof row === "object"),
    raw: state,
  };
}

export function readCardState(file) {
  if (!exists(file)) throw new ReconcileError(`state file not found: ${file}`, "ECARD");
  return normaliseCardState(readJsonFile(file, file).doc, file);
}

export function readSnapshot(file) {
  if (!exists(file)) throw new ReconcileError(`snapshot not found: ${file}`, "ESNAPSHOT");
  const text = readText(file).trim();
  const match = text.match(/^window\.EAF_DISK_SNAPSHOT\s*=\s*([\s\S]*?);?\s*$/);
  const body = match ? match[1] : text;
  const doc = JSON.parse(body);
  if (!Array.isArray(doc.engagements)) throw new ReconcileError(`${file} has no engagements[] array`, "ESNAPSHOT");
  return doc;
}

function readHistory(folder) {
  const file = path.join(folder, "ai-work-history.jsonl");
  if (!exists(file)) return [];
  return readText(file).split(/\r?\n/).filter((line) => line.trim())
    .map((line) => { try { return JSON.parse(line); } catch { return null; } })
    .filter(Boolean);
}

function historyIdsFor(remote, disk) {
  const ids = new Set();
  if (remote && Array.isArray(remote.history)) {
    for (const row of remote.history) if (row && row.id) ids.add(String(row.id));
    return ids;
  }
  if (disk) {
    for (const event of readHistory(disk.folder)) {
      if (event.id) ids.add(String(event.id));
      for (const row of event.importedHistory || []) if (row && row.id) ids.add(String(row.id));
    }
  }
  return ids;
}

function draftOf(engagement) {
  const draft = engagement && engagement.draft;
  if (!draft || typeof draft !== "object") return { changes: {}, base: {}, history: [], sent: null };
  return {
    changes: draft.changes && typeof draft.changes === "object" ? draft.changes : {},
    base: draft.base && typeof draft.base === "object" ? draft.base : {},
    history: Array.isArray(draft.history) ? draft.history : [],
    sent: draft.sent || null,
  };
}

export function planFromCard(input) {
  const byId = new Map();
  const byFolder = new Map();
  for (const row of input.engagements || []) {
    if (row.id) byId.set(String(row.id), row);
    byFolder.set(row.folderName.toLowerCase(), row);
  }
  const remoteOf = (engagementId) => {
    if (typeof input.remote === "function") return input.remote(engagementId);
    const hit = byId.get(String(engagementId || ""));
    return hit ? hit.doc : null;
  };

  const plans = [];
  for (const cardEng of input.card.engagements) {
    const draft = draftOf(cardEng);
    const folderName = String(cardEng.folderName || "").trim();
    const disk = folderName ? byFolder.get(folderName.toLowerCase()) : null;
    const remote = remoteOf(cardEng.id, folderName);
    const changes = {};
    const fields = [];
    for (const key of Object.keys(draft.changes)) {
      const base = Object.prototype.hasOwnProperty.call(draft.base, key) ? draft.base[key] : undefined;
      const value = draft.changes[key];
      const remoteValue = remote ? remote[key] : undefined;
      const writable = WRITABLE_FIELDS.includes(key) && !CONFIRMATION_FIELDS.has(key);
      let verdict;
      if (!writable) verdict = CONFIRMATION_FIELDS.has(key) ? "needs-partner" : "not-writable";
      else if (!remote) verdict = "unavailable";
      else if (sameJson(value, remoteValue)) verdict = "already-applied";
      else if (Object.prototype.hasOwnProperty.call(draft.base, key) && !sameJson(base, remoteValue)) verdict = "conflict";
      else verdict = "pending";
      if (verdict === "pending") changes[key] = value;
      fields.push({ key, base, draft: value, remote: remoteValue, writable, verdict });
    }
    const existing = historyIdsFor(remote, disk);
    const seen = new Set();
    const history = draft.history.map((row) => {
      const id = row && typeof row.id === "string" ? row.id : "";
      if (!HISTORY_ID.test(id) || seen.has(id)) return { id: id || "(no id)", row, verdict: "invalid" };
      seen.add(id);
      return { id, row, verdict: existing.has(id) ? "already-applied" : "pending" };
    });
    const blockers = [];
    if (!disk) blockers.push(`No engagement folder named ${folderName || "(blank)"}.`);
    if (remote && remote.sealed) blockers.push("The engagement is sealed.");
    if (fields.some((f) => f.verdict === "conflict")) blockers.push("Conflict detected against current file.");
    plans.push({
      engagementId: String(cardEng.id || ""),
      folderName: folderName || "(legacy draft)",
      exists: Boolean(disk),
      revision: remote && (remote.revision || remote.rev) ? String(remote.revision || remote.rev) : "",
      fields,
      history,
      changes,
      historyRows: draft.history,
      blockers,
      adoptable: Boolean(disk) && blockers.length === 0 && (Object.keys(changes).length > 0 || history.some((r) => r.verdict === "pending")),
      legacy: Boolean(input.card.legacy),
    });
  }
  return plans;
}

async function requestJson(base, method, route, body) {
  const url = `${String(base || DEFAULT_BASE).replace(/\/+$/, "")}${route}`;
  const response = await fetch(url, {
    method,
    headers: body === undefined ? { Accept: "application/json" } : { Accept: "application/json", "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(30000),
  });
  const text = await response.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = null; }
  if (!response.ok) {
    const err = new ReconcileError(data?.error?.message || `HTTP ${response.status}`, "EHTTP", data);
    err.status = response.status;
    throw err;
  }
  return data;
}

export function buildCommandBody(plan, opts = {}) {
  const history = plan.historyRows
    .filter((row) => row && HISTORY_ID.test(String(row.id || "")))
    .slice(0, MAX_HISTORY_PER_COMMAND);
  return {
    command: { id: `CMD-${crypto.randomBytes(12).toString("hex")}`, changes: plan.changes, history },
    expectedRev: plan.revision,
    by: String(opts.by || "Partner"),
    role: String(opts.role || "preparer"),
    approvalSource: String(opts.approvalSource || `EAF-RECONCILE ${isoNow()}`),
  };
}

export async function applyPlan(plan, opts = {}) {
  const base = opts.base || DEFAULT_BASE;
  const body = buildCommandBody(plan, opts);
  try {
    const result = await requestJson(base, "POST", `/api/engagements/${encodeURIComponent(plan.engagementId)}/command`, body);
    return {
      ok: true,
      commandId: result?.commandId || body.command.id,
      rev: result?.rev || "",
      status: 200,
    };
  } catch (err) {
    return { ok: false, status: err.status || 0, code: err.code, error: err.message };
  }
}

export function compareEngagement(entry, payload, root, envelope = null) {
  const fileDoc = JSON.parse(JSON.stringify(entry.doc || {}));
  const differences = [];
  const derivedChecked = [];
  const extra = [];
  let matched = 0;

  for (const key of Object.keys(fileDoc)) {
    if (DERIVED_FIELDS.has(key)) continue;
    if (!Object.prototype.hasOwnProperty.call(payload, key)) {
      differences.push({ kind: "missing", field: key });
    } else if (sameJson(payload[key], fileDoc[key])) {
      matched += 1;
    }
  }
  for (const key of Object.keys(payload || {})) {
    if (!(key in fileDoc) && !DERIVED_FIELDS.has(key) && !ENGINE_IDENTITY_FIELDS.has(key)) extra.push(key);
  }
  const rev = envelope?.rev ?? payload?.rev ?? payload?.revision;
  derivedChecked.push({ field: "rev", ok: typeof rev === "string" && /^[0-9a-f]{8,64}$/.test(rev) });
  return { differences, derivedChecked, extra, overlaid: [], matched };
}

export async function fidelityGate(opts) {
  const root = path.resolve(opts.root);
  const entries = listEngagements(root);
  const base = opts.base ? String(opts.base).replace(/\/+$/, "") : "";
  const rows = [];
  for (const entry of entries) {
    const payload = base
      ? (await requestJson(base, "GET", `/api/engagements/${encodeURIComponent(entry.id)}`))?.engagement
      : JSON.parse(readText(path.join(path.resolve(opts.payloadDir), `${entry.id}.json`)));
    const result = compareEngagement(entry, payload, root);
    rows.push({ id: entry.id, folderName: entry.folderName, ok: result.differences.length === 0, ...result });
  }
  return {
    ok: rows.every((r) => r.ok),
    cutover: rows.every((r) => r.ok) ? "allowed" : "refused",
    root,
    base: base || null,
    checkedAt: isoNow(),
    rows,
  };
}

export async function reconcile(opts = {}) {
  const root = path.resolve(opts.root);
  const entries = listEngagements(root);
  const report = {
    ok: true,
    mode: opts.apply ? "apply" : "report",
    root,
    base: opts.base || (opts.apply ? DEFAULT_BASE : null),
    checkedAt: opts.now || isoNow(),
    plans: [],
    applied: [],
    notAdopted: [],
    inSync: true,
  };
  if (opts.card) {
    const plans = planFromCard({ card: opts.card, engagements: entries });
    for (const plan of plans) {
      if (opts.apply && plan.adoptable) {
        const res = await applyPlan(plan, opts);
        plan.result = res;
        report.applied.push({ engagementId: plan.engagementId, folderName: plan.folderName, ...res });
        if (!res.ok) report.ok = false;
      }
      report.plans.push(plan);
    }
    report.notAdopted = report.plans.flatMap((plan) =>
      plan.fields.filter((f) => ["needs-partner", "not-writable", "unavailable"].includes(f.verdict))
        .map((f) => ({ engagementId: plan.engagementId, folderName: plan.folderName, field: f.key, verdict: f.verdict })),
    );
    report.inSync = report.plans.every((p) => !p.blockers.length && !p.fields.some((f) => f.verdict === "pending"));
  }
  return report;
}

export function formatReconcile(report) {
  const lines = [`External Auditor Framework reconcile (${report.mode}) — ${report.root}`];
  for (const row of report.notAdopted || []) {
    lines.push(`  not adopted: ${row.folderName} ${row.field} (${row.verdict === "needs-partner" ? "Partner must confirm in the app" : row.verdict})`);
  }
  lines.push(`  result: ${report.ok && report.inSync ? "in sync" : "drift or blocked"}`);
  return lines.join("\n");
}

const USAGE = `Usage: node tools/reconcile.mjs [options]
  --root <dir>            data root
  --base <url>            External Auditor Framework server (default http://127.0.0.1:${DEFAULT_PORT})
  --from-card <file>      exported browser state JSON
  --from-snapshot [file]  disk-snapshot.js
  --apply                 adopt pending changes via /api/engagements/:id/command
  --fidelity              run API-vs-file fidelity gate
  --by <actor>            actor name (default Partner)
  --role <role>           preparer | reviewer (default preparer)
  --json                  print JSON`;

export async function main(argv = process.argv.slice(2)) {
  const opts = { apply: false, json: false, fidelity: false, by: "Partner", role: "preparer" };
  let snapshotFlag = false;
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--apply") opts.apply = true;
    else if (arg === "--json") opts.json = true;
    else if (arg === "--fidelity") opts.fidelity = true;
    else if (arg === "--help" || arg === "-h") { console.log(USAGE); return EXIT.ok; }
    else if (arg === "--from-snapshot") {
      snapshotFlag = true;
      if (argv[i + 1] && !argv[i + 1].startsWith("--")) { opts.snapshotFile = argv[++i]; }
    } else if (["--root", "--config", "--base", "--from-card", "--payload-dir", "--report", "--by", "--role", "--approval-source"].includes(arg)) {
      const value = argv[++i];
      const key = { "--root": "root", "--config": "config", "--base": "base", "--from-card": "cardFile", "--payload-dir": "payloadDir", "--report": "reportFile", "--by": "by", "--role": "role", "--approval-source": "approvalSource" }[arg];
      opts[key] = value;
    }
  }
  if (opts.role && !["preparer", "reviewer"].includes(opts.role)) {
    console.error("reconcile: only preparer or reviewer may adopt changes; final sign-off stays with the partner.");
    return EXIT.error;
  }
  try {
    const root = resolveDataRoot(opts).dir;
    if (opts.fidelity) {
      const report = await fidelityGate({ root, base: opts.base || (opts.payloadDir ? "" : DEFAULT_BASE), payloadDir: opts.payloadDir });
      if (opts.reportFile) writeTextAtomic(path.resolve(opts.reportFile), `${JSON.stringify(report, null, 2)}\n`);
      console.log(JSON.stringify(report, null, 2));
      return report.ok ? EXIT.ok : EXIT.drift;
    }
    const card = opts.cardFile ? readCardState(path.resolve(opts.cardFile)) : null;
    const snapshot = snapshotFlag ? readSnapshot(opts.snapshotFile ? path.resolve(opts.snapshotFile) : path.join(RELEASE_ROOT, "disk-snapshot.js")) : null;
    const report = await reconcile({ ...opts, root, card, snapshot });
    if (opts.reportFile) writeTextAtomic(path.resolve(opts.reportFile), `${JSON.stringify(report, null, 2)}\n`);
    console.log(opts.json ? JSON.stringify(report, null, 2) : formatReconcile(report));
    return report.inSync ? EXIT.ok : EXIT.drift;
  } catch (err) {
    console.error(`reconcile failed: ${err.message}`);
    return EXIT.error;
  }
}

const invokedDirectly = process.argv[1] !== undefined && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url;
if (invokedDirectly) {
  main().then((code) => { process.exitCode = code; });
}
