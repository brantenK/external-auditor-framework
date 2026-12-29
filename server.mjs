/**
 * External Auditor Framework — local loopback server (Node 22, zero npm dependencies).
 *
 * Loopback only (127.0.0.1:4175). Serves the browser UI, REST API, SSE live
 * event hub (GET /api/events), Agent Hub / HITL checkpoints, and HTTP MCP
 * endpoint (POST /mcp).
 *
 * Every audit rule lives in engine/audit_engine.py. There is no DELETE route,
 * no directory listing, and no shell.
 */
import http from "node:http";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createHash, randomUUID } from "node:crypto";
import { spawn } from "node:child_process";

import {
  appendAudit,
  excelLocks,
  findEngagement,
  fullEngagement,
  handleCommand,
  inTurn,
  sameVersion,
  parseEngineJson,
  readJsonSafe,
  readLive,
  resolvePython,
  resolveWorkspace,
  revisionOf,
  runEngine,
  stamp,
  summaries,
  withoutLedger,
  syncAll,
  withFileLock,
  writeAtomic,
} from "./tools/command.mjs";
import {
  createEventHub,
  decideCheckpoint,
  getAgentRun,
  listAgentRuns,
  listCheckpoints,
  logAgentEvent,
  pauseAgentRun,
  readAgentEvents,
  requestCheckpoint,
  resumeAgentRun,
  startAgentRun,
} from "./tools/agent-hub.mjs";
import { handleHttpMcp } from "./tools/mcp-server.mjs";
import { isInvokedDirectly } from "./tools/entrypoint.mjs";

function parseServerArgs(argv) {
  const options = {};
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--port") {
      const raw = argv[i + 1];
      const port = Number(raw);
      if (!raw || raw.startsWith("--") || !Number.isInteger(port) || port < 1 || port > 65535) {
        throw new Error(`Invalid --port: ${raw ?? "(missing)"} (expected an integer from 1 to 65535).`);
      }
      options.port = port;
      i += 1;
    } else if (arg === "--data") {
      const raw = argv[i + 1];
      if (!raw || raw.startsWith("--")) throw new Error("Missing value for --data <path>.");
      options.data = path.resolve(raw);
      i += 1;
    } else if (arg === "--help" || arg === "-h") {
      options.help = true;
    } else {
      throw new Error(`Unknown server option: ${arg}. Usage: node server.mjs [--port 4175] [--data ./data]`);
    }
  }
  return options;
}

const RELEASE_DIR = path.dirname(fileURLToPath(import.meta.url));
const INVOKED_DIRECTLY = isInvokedDirectly(import.meta.url);
let CLI_OPTIONS = {};
if (INVOKED_DIRECTLY) {
  try {
    CLI_OPTIONS = parseServerArgs(process.argv.slice(2));
  } catch (error) {
    console.error(`External Auditor Framework: ${error.message}`);
    process.exit(1);
  }
  if (CLI_OPTIONS.help) {
    console.log("Usage: node server.mjs [--port 4175] [--data <path>]");
    console.log("Binds to loopback only. EAF_HOST may narrow the loopback address but cannot expose the server.");
    process.exit(0);
  }
}
const SERVER_ENV = {
  ...process.env,
  ...(CLI_OPTIONS.data ? { EAF_DATA: CLI_OPTIONS.data } : {}),
  ...(CLI_OPTIONS.port ? { EAF_PORT: String(CLI_OPTIONS.port) } : {}),
};
const PATHS = resolveWorkspace(RELEASE_DIR, SERVER_ENV);
const VERSION = "1.2.0";
const JSON_LIMIT = 2 * 1024 * 1024;
const FILE_LIMIT = 25 * 1024 * 1024;

const EVENT_HUB = createEventHub(PATHS);

const STATIC_ALLOWLIST = new Map([
  ["/", "index.html"],
  ["/index.html", "index.html"],
  ["/app.js", "app.js"],
  ["/boot.js", "boot.js"],
  ["/catalog.js", "catalog.js"],
  ["/catalog-sections.js", "catalog-sections.js"],
  ["/wp-templates.js", "wp-templates.js"],
  ["/workbook.js", "workbook.js"],
  ["/area-calculators.js", "area-calculators.js"],
  ["/ui-routes.js", "ui-routes.js"],
  ["/ui-kit.js", "ui-kit.js"],
  ["/file-records.js", "file-records.js"],
  ["/styles.css", "styles.css"],
  ...["theme.css", "fonts/stix-two-text.woff2", "fonts/stix-two-text-italic.woff2", "fonts/sofia-sans-semi-condensed.woff2"].map((name) => [`/${name}`, name]),
  ["/disk-snapshot.js", "disk-snapshot.js"],
  ["/eaf-logo.png", "eaf-logo.png"],
]);

const LOOPBACK_HOSTS = new Set(["127.0.0.1", "::1", "localhost"]);

function isLoopbackHost(value) {
  return LOOPBACK_HOSTS.has(String(value || "").trim().toLowerCase());
}

const MUTATING_METHODS = new Set(["POST", "PUT", "PATCH", "DELETE"]);

function hostHeaderAllowed(header) {
  const raw = String(header || "").trim();
  if (!raw) return false;
  const name = raw.startsWith("[")
    ? raw.slice(1, raw.indexOf("]"))
    : raw.split(":")[0];
  return LOOPBACK_HOSTS.has(name.toLowerCase());
}

function originHeaderAllowed(header) {
  if (header === undefined || header === null || String(header).trim() === "") {
    return true;
  }
  let parsed;
  try {
    parsed = new URL(String(header).trim());
  } catch {
    return false;
  }
  if (parsed.protocol !== "http:") return false;
  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, "");
  return LOOPBACK_HOSTS.has(host);
}

const CONTENT_TYPES = new Map([
  [".html", "text/html; charset=utf-8"],
  [".js", "text/javascript; charset=utf-8"],
  [".css", "text/css; charset=utf-8"],
  [".png", "image/png"],
  [".woff2", "font/woff2"],
  [".pdf", "application/pdf"],
  [".json", "application/json; charset=utf-8"],
]);

const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  "connect-src 'self'",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
  "frame-ancestors 'none'",
].join("; ");

const pythonStatus = { checked: false, executable: null, version: null, openpyxl: null, error: null };

function detectPython() {
  const pythonExe = resolvePython();
  return new Promise((resolve) => {
    const child = spawn(
      pythonExe,
      ["-c", "import sys, openpyxl; print(sys.version.split()[0]); print(openpyxl.__version__)"],
      { windowsHide: true },
    );
    let out = "";
    let err = "";
    child.stdout.on("data", (c) => (out += c));
    child.stderr.on("data", (c) => (err += c));
    child.on("error", (error) => {
      pythonStatus.checked = true;
      pythonStatus.executable = pythonExe;
      pythonStatus.error = String(error && error.message);
      resolve(pythonStatus);
    });
    child.on("close", (code) => {
      pythonStatus.checked = true;
      pythonStatus.executable = pythonExe;
      if (code === 0) {
        const [version, openpyxl] = out.trim().split(/\r?\n/);
        pythonStatus.version = version || null;
        pythonStatus.openpyxl = openpyxl || null;
        pythonStatus.error = null;
      } else {
        pythonStatus.error = err.trim() || "python not available";
      }
      resolve(pythonStatus);
    });
  });
}

async function loadAreaBridge() {
  try {
    return await import("./tools/area-bridge.mjs");
  } catch (err) {
    return {
      __error: `area-bridge.mjs is not available yet: ${err && err.message ? err.message : String(err)}`,
    };
  }
}

/** Catalogue titles and calculator results for a working-paper export. Without the bridge the paper still exports. */
const papers = inTurn();

async function exportContext(engagement, section, live = false) {
  const bridge = await loadAreaBridge();
  return bridge.__error ? {} : bridge.buildExportContext(engagement, section, live);
}

// ---------------------------------------------------------------- helpers

function sendJson(res, status, payload, extraHeaders = {}) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Content-Length": Buffer.byteLength(body),
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
    ...extraHeaders,
  });
  res.end(body);
}

function fail(res, status, code, message, extra = {}) {
  sendJson(res, status, { error: { code, message, ...extra } }, status === 409 ? { "X-EAF-Stale": "1" } : {});
}

function readBody(req, limit) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on("data", (chunk) => {
      size += chunk.length;
      if (size > limit) {
        reject(Object.assign(new Error("Request body is too large."), { statusCode: 413 }));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => resolve(Buffer.concat(chunks)));
    req.on("error", reject);
  });
}

function assertJsonContentType(req) {
  const mediaType = String(req.headers["content-type"] || "").split(";")[0].trim().toLowerCase();
  if (mediaType !== "application/json") {
    throw Object.assign(new Error("Content-Type must be application/json."), {
      statusCode: 415,
      code: "ECONTENTTYPE",
    });
  }
}

async function readJsonBody(req, limit = JSON_LIMIT) {
  assertJsonContentType(req);
  const raw = await readBody(req, limit);
  if (!raw.length) return {};
  try {
    return JSON.parse(raw.toString("utf8"));
  } catch {
    throw Object.assign(new Error("The request body is not valid JSON."), { statusCode: 400 });
  }
}

function inside(base, target) {
  const normalBase = path.resolve(base) + path.sep;
  const normalTarget = path.resolve(target);
  return normalTarget === path.resolve(base) || normalTarget.startsWith(normalBase);
}

/** The reference of a stored document: its name, in the letters a reference can hold. */
function evidenceRef(rel, withKind = false) {
  const kind = path.extname(rel);
  const name = path.basename(rel, kind).normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[^A-Za-z0-9 ._-]+/g, " ").replace(/\s+/g, " ").replace(/^[^A-Za-z0-9]+/, "").trim() || "Document";
  const tail = withKind && kind ? ` ${kind.slice(1).replace(/[^A-Za-z0-9]/g, "")}` : "";
  return name.slice(0, 80 - tail.length).trim() + tail;
}

/** Puts stored documents on the evidence list in one go. One that is refused is tried by itself, so it can't keep the others off. */
async function indexDocuments(paths, meta, actor, rows) {
  const root = path.join(paths.dataRoot, meta.folderName);
  const entry = (row, withKind) => ({
    ref: evidenceRef(row.file, withKind), file: path.relative(root, path.join(evidenceRoot(paths, meta), ...row.file.split("/"))).split(path.sep).join("/"),
    section: String(row.section || ""), type: String(row.type || ""), note: String(row.note || ""),
  });
  const run = (entries) => runEngine(paths, ["--error-format", "json", "index-evidence"], { input: JSON.stringify({ folder: meta.folderName, actor, scan: false, entries }) });
  if ((await run(rows.map((row) => entry(row)))).code === 0) return { refused: [], refs: rows.map((row) => evidenceRef(row.file)) };
  const refused = [], refs = [];
  for (const row of rows) {
    // Two documents can share a name and differ in kind, such as a letter kept as Word and as PDF.
    if (rows.length > 1 && (await run([entry(row)])).code === 0) { refs.push(evidenceRef(row.file)); continue; }
    const again = await run([entry(row, true)]);
    if (again.code === 0) refs.push(evidenceRef(row.file, true));
    else refused.push({ file: row.file, reason: parseEngineJson(again.stderr)?.message || String(again.stderr || "It could not be added.").trim().split(/\r?\n/)[0] });
  }
  return { refused, refs };
}

function evidenceRoot(paths, meta) {
  return path.join(paths.dataRoot, meta.folderName, "05_Evidence");
}

const hashCache = new Map();
function sha256Cached(full, stat) {
  const key = `${full}:${stat.size}:${stat.mtimeMs}`;
  if (hashCache.has(key)) return hashCache.get(key);
  const hash = createHash("sha256").update(fs.readFileSync(full)).digest("hex");
  hashCache.set(key, hash);
  return hash;
}

function listEvidence(paths, meta) {
  const root = evidenceRoot(paths, meta);
  const items = [];
  if (!fs.existsSync(root)) return items;
  const walk = (dir, depth) => {
    if (depth > 6) return;
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(full, depth + 1);
        continue;
      }
      const rel = path.relative(root, full).split(path.sep).join("/");
      const stat = fs.statSync(full);
      items.push({
        ref: rel,
        file: rel,
        bytes: stat.size,
        modifiedAt: stat.mtime.toISOString(),
        sha256: sha256Cached(full, stat),
      });
    }
  };
  walk(root, 0);
  return items.sort((a, b) => a.ref.localeCompare(b.ref));
}

function streamFile(req, res, file, contentType) {
  const stat = fs.statSync(file);
  const range = req.headers.range;
  if (range && /^bytes=\d*-\d*$/.test(range)) {
    const [startText, endText] = range.replace("bytes=", "").split("-");
    const start = startText ? Number(startText) : 0;
    const end = endText ? Number(endText) : stat.size - 1;
    if (start >= stat.size || end >= stat.size || start > end) {
      res.writeHead(416, { "Content-Range": `bytes */${stat.size}` });
      res.end();
      return;
    }
    res.writeHead(206, {
      "Content-Type": contentType,
      "Content-Length": end - start + 1,
      "Content-Range": `bytes ${start}-${end}/${stat.size}`,
      "Accept-Ranges": "bytes",
      "Cache-Control": "no-store",
      "X-Content-Type-Options": "nosniff",
    });
    fs.createReadStream(file, { start, end }).pipe(res);
    return;
  }
  res.writeHead(200, {
    "Content-Type": contentType,
    "Content-Length": stat.size,
    "Accept-Ranges": "bytes",
    "Cache-Control": "no-store",
    "X-Content-Type-Options": "nosniff",
  });
  fs.createReadStream(file).pipe(res);
}

function safeFile(base, relative) {
  const decoded = decodeURIComponent(String(relative || ""));
  if (!decoded || decoded.includes("\0")) return null;
  const full = path.join(base, decoded);
  if (!inside(base, full)) return null;
  if (!fs.existsSync(full) || !fs.statSync(full).isFile()) return null;
  return full;
}

function isRoleConfirmed(req, body) {
  const headerVal = String(req.headers["x-eaf-confirm-role"] || "").trim().toLowerCase();
  if (headerVal === "1" || headerVal === "true" || headerVal === "yes") return true;
  return Boolean(body && (body.confirmed === true || body.confirmRole === true));
}

// ---------------------------------------------------------------- routes

async function route(req, res) {
  const url = new URL(req.url, `http://${req.headers.host || "127.0.0.1"}`);
  const pathname = url.pathname;

  if (!hostHeaderAllowed(req.headers.host)) {
    return fail(res, 421, "EHOST", "This app answers only to 127.0.0.1 or localhost.");
  }

  if (MUTATING_METHODS.has(req.method) && !originHeaderAllowed(req.headers.origin)) {
    return fail(res, 403, "EORIGIN", "Cross-site Origin header is not allowed.");
  }

  if (req.method === "DELETE") {
    return fail(res, 405, "ENODELETE", "External Auditor Framework has no delete route. Records are archived, not removed.");
  }

  // ---- SSE event stream ----
  if (pathname === "/api/events" && req.method === "GET") {
    EVENT_HUB.sseHandler(req, res);
    return;
  }

  // ---- MCP HTTP endpoint ----
  if (pathname === "/mcp" && req.method === "POST") {
    const body = await readJsonBody(req);
    await handleHttpMcp(req, res, { paths: PATHS, hub: EVENT_HUB, body });
    return;
  }

  if (pathname === "/api/health" && req.method === "GET") {
    if (!pythonStatus.checked) await detectPython();
    const model = readLive(PATHS.liveFile);
    return sendJson(res, 200, {
      ...stamp(model),
      ok: true,
      service: "external-auditor-framework",
      version: VERSION,
      flavour: "open",
      node: process.version,
      python: pythonStatus.version,
      pythonExecutable: pythonStatus.executable,
      openpyxl: pythonStatus.openpyxl,
      pythonError: pythonStatus.error,
      dataRoot: PATHS.dataRoot,
      engineDir: PATHS.engineDir,
      live: { present: model.present, syncedAt: model.syncedAt },
      sseClients: EVENT_HUB.clientCount,
      modes: ["server", "host", "local"],
    });
  }

  if (pathname === "/api/revision" && req.method === "GET") {
    const model = readLive(PATHS.liveFile);
    return sendJson(res, 200, {
      ...stamp(model),
      engagements: [...model.engagements.values()].map((eng) => ({
        id: eng.id,
        folderName: eng.folderName,
        revision: eng.revision,
        status: eng.status,
        updatedAt: eng.updatedAt || "",
      })),
    });
  }

  if (pathname === "/api/workspace" && req.method === "GET") {
    const model = readLive(PATHS.liveFile);
    const index = readJsonSafe(path.join(PATHS.dataRoot, "engagements-index.json"), {}) || {};
    return sendJson(res, 200, {
      ...stamp(model),
      preferences: model.preferences || readJsonSafe(PATHS.prefsFile, {}) || {},
      activeEngagementId: index.activeEngagementId || "",
      engagements: summaries(model),
      counts: {
        engagements: model.engagements.size,
        syncIssues: model.issues.length,
        groups: model.groups.length,
      },
      syncIssues: model.issues,
    });
  }

  if (pathname === "/api/engagements" && req.method === "GET") {
    const model = readLive(PATHS.liveFile);
    return sendJson(res, 200, {
      ...stamp(model),
      engagements: url.searchParams.has("ledger") ? summaries(model).map((eng) => withoutLedger(eng)) : summaries(model),
      groups: model.groups,
      consolidations: [...model.consolidations],
      groupIssues: model.groupIssues,
      consolidationIssues: model.consolidationIssues,
    });
  }

  if (pathname === "/api/engagements" && req.method === "POST") {
    const body = await readJsonBody(req);
    const clientName = String(body.clientName || "").trim();
    const shortName = String(body.shortName || "").trim();
    const fy = String(body.fy || "").trim();
    if (!clientName || !shortName || !fy) {
      return fail(res, 422, "EVALIDATION", "clientName, shortName, and fy are required.");
    }
    const args = [
      "--error-format", "json", "init-engagement",
      "--client-name", clientName,
      "--short-name", shortName,
      "--fy", fy,
      "--year-end", String(body.yearEnd || ""),
      "--framework", String(body.framework || "IFRS for SMEs"),
      "--reviewer", String(body.reviewer || ""),
      "--caseware-path", String(body.caseWarePath || ""),
      "--om", String(body.om ?? ""),
      "--pm", String(body.pm ?? ""),
      "--ct", String(body.ct ?? ""),
      "--py-notes", String(body.pyNotes || ""),
    ];
    if (body.currency) args.push("--currency", String(body.currency));
    if (body.referenceScheme) args.push("--reference-scheme", String(body.referenceScheme));
    if (body.jurisdictionProfile) args.push("--jurisdiction-profile", String(body.jurisdictionProfile));
    const result = await withFileLock(PATHS.writeLockFile, () => runEngine(PATHS, args));
    if (result.code !== 0) {
      const msg = String(result.stderr || result.stdout || "Could not create engagement.").trim().split(/\r?\n/)[0];
      return fail(res, 422, "ECREATE", msg);
    }
    const created = parseEngineJson(result.stdout) || {};
    await syncAll(PATHS);
    const actor = String(body.by || body.actor || "App user");
    appendAudit(PATHS, {
      actor,
      role: String(body.role || "preparer"),
      source: "http",
      engagementId: created.id || null,
      folder: created.folderName || null,
      action: "engagement.create",
      fields: ["clientName", "shortName", "fy", "referenceScheme", "jurisdictionProfile"],
      revAfter: created.revision || null,
      outcome: "applied",
    });
    const refreshed = readLive(PATHS.liveFile);
    EVENT_HUB.emit("engagement_updated", { engagementId: created.id, folderName: created.folderName });
    return sendJson(res, 201, { ...stamp(refreshed), ok: true, engagement: created });
  }

  // ---- Locked firm preferences ----
  if (pathname === "/api/preferences") {
    const model = readLive(PATHS.liveFile);
    const file = PATHS.prefsFile;
    if (req.method === "GET") {
      return sendJson(res, 200, {
        ...stamp(model),
        preferences: readJsonSafe(file, model.preferences || {}) || {},
      });
    }
    if (req.method === "PUT") {
      const body = await readJsonBody(req);
      if (!body || typeof body.preferences !== "object" || Array.isArray(body.preferences)) {
        return fail(res, 422, "EVALIDATION", "Send {preferences: {...}}.");
      }
      const actor = String(body.by || body.actor || "App user");
      const role = String(body.role || "preparer");
      let savedPrefs;
      try {
        savedPrefs = await withFileLock(PATHS.writeLockFile, async () => {
          const resEngine = await runEngine(PATHS, ["--error-format", "json", "set-preferences"], {
            input: JSON.stringify({ patch: body.preferences, actor }),
          });
          if (resEngine.code !== 0) {
            const parsedErr = parseEngineJson(resEngine.stderr) || parseEngineJson(resEngine.stdout);
            const msg = parsedErr?.message
              || String(resEngine.stderr || resEngine.stdout || "Failed to save firm preferences.").trim().split(/\r?\n/)[0];
            throw Object.assign(new Error(msg), { statusCode: 422, code: "EPREFERENCES" });
          }
          const parsed = parseEngineJson(resEngine.stdout);
          if (!parsed || !parsed.preferences) {
            throw Object.assign(new Error("Engine did not return updated firm preferences."), {
              statusCode: 500,
              code: "EPREFERENCES",
            });
          }
          return parsed.preferences;
        });
      } catch (err) {
        appendAudit(PATHS, {
          actor,
          role,
          source: "http",
          action: "preferences.put",
          fields: Object.keys(body.preferences),
          outcome: "refused",
          message: err?.message || "Failed to save firm preferences.",
        });
        return fail(
          res,
          err?.statusCode || 422,
          err?.code || "EPREFERENCES",
          err?.message || "Failed to save firm preferences.",
        );
      }
      appendAudit(PATHS, {
        actor,
        role,
        source: "http",
        action: "preferences.put",
        fields: Object.keys(body.preferences),
        outcome: "applied",
      });
      const refreshed = readLive(PATHS.liveFile);
      EVENT_HUB.emit("revision", { rev: revisionOf(refreshed), syncedAt: refreshed.syncedAt, reason: "preferences" });
      return sendJson(res, 200, { ...stamp(refreshed), ok: true, preferences: savedPrefs });
    }
    return fail(res, 405, "EMETHOD", "Use GET or PUT.");
  }

  // ---- Optional BYO IFRS for SMEs PDF ----
  if (pathname === "/api/standards/ifrs-for-smes.pdf" && req.method === "GET") {
    const file = path.join(PATHS.standardsDir, "ifrs-for-smes.pdf");
    if (!fs.existsSync(file)) {
      return sendJson(res, 404, {
        error: {
          code: "ENOTFOUND",
          message:
            `Save your own copy of the IFRS for SMEs standard as ${file}, then press Look again to read it here.`,
          byoPath: file,
          officialLinks: {
            ifrsFoundation: "https://www.ifrs.org/issued-standards/ifrs-for-smes/",
            iaasb: "https://www.iaasb.org/standards-pronouncements",
          },
        },
      });
    }
    return streamFile(req, res, file, CONTENT_TYPES.get(".pdf"));
  }

  // ---- Agent Hub REST routes ----
  if (pathname === "/api/agent/runs" && req.method === "GET") {
    const engagementId = url.searchParams.get("engagementId") || null;
    const status = url.searchParams.get("status") || null;
    const includeEvents = url.searchParams.get("includeEvents") === "1" || url.searchParams.get("includeEvents") === "true";
    const runs = listAgentRuns(PATHS, { engagementId, status, includeEvents });
    const recentEvents = readAgentEvents(PATHS, { engagementId, limit: Number(url.searchParams.get("limit") || 100) });
    return sendJson(res, 200, { ok: true, runs, events: recentEvents });
  }

  if (pathname === "/api/agent/runs" && req.method === "POST") {
    const body = await readJsonBody(req);
    const result = startAgentRun(PATHS, body, EVENT_HUB);
    return sendJson(res, 201, { ok: true, ...result });
  }

  const runMatch = pathname.match(/^\/api\/agent\/runs\/([^/]+)(\/(events|pause|resume|complete))?$/);
  if (runMatch) {
    const runId = decodeURIComponent(runMatch[1]);
    const sub = runMatch[3] || "";
    if (!sub && req.method === "GET") {
      const run = getAgentRun(PATHS, runId, { includeEvents: true });
      if (!run) return fail(res, 404, "ENOTFOUND", `Agent run ${runId} not found.`);
      return sendJson(res, 200, { ok: true, run });
    }
    if (sub === "events" && req.method === "POST") {
      const body = await readJsonBody(req);
      const result = logAgentEvent(PATHS, runId, body, EVENT_HUB);
      return sendJson(res, 201, { ok: true, ...result });
    }
    if (sub === "pause" && req.method === "POST") {
      const body = await readJsonBody(req);
      const result = pauseAgentRun(PATHS, runId, body, EVENT_HUB);
      if (!result) return fail(res, 404, "ENOTFOUND", `Agent run ${runId} not found.`);
      return sendJson(res, 200, { ok: true, ...result });
    }
    if (sub === "resume" && req.method === "POST") {
      const body = await readJsonBody(req);
      const result = resumeAgentRun(PATHS, runId, body, EVENT_HUB);
      if (!result) return fail(res, 404, "ENOTFOUND", `Agent run ${runId} not found.`);
      return sendJson(res, 200, { ok: true, ...result });
    }
    if (sub === "complete" && req.method === "POST") {
      const body = await readJsonBody(req);
      const result = logAgentEvent(PATHS, runId, { ...body, status: body.status || "completed", eventType: "run_completed" }, EVENT_HUB);
      return sendJson(res, 200, { ok: true, ...result });
    }
  }

  // ---- Generic allowlisted engine operations ----
  if (pathname === "/api/op" && req.method === "POST") {
    // A sample population can hold tens of thousands of ledger lines.
    const body = await readJsonBody(req, FILE_LIMIT);
    const allowed = new Set([
      "sync-all", "export-history", "export-allocation", "verify-archive", "log-history", "preview-allocation",
      "save-recons", "reconcile-accounts", "select-sample", "save-samples", "index-evidence",
      "save-requests", "stage-import", "migrate-samples", "save-group", "consolidate-group",
      "export-wp", "export-client-request", "reperform-sample", "roll-forward",
      "workflow-status", "closeout-readiness", "run-review-checks",
    ]);
    const op = String(body.op || "");
    if (!allowed.has(op)) return fail(res, 422, "EOP", "That operation is not allowlisted.");

    const args = Array.isArray(body.args) ? body.args.map(String) : [];
    const inputObj = body.input && typeof body.input === "object" && !Array.isArray(body.input)
      ? { ...body.input }
      : null;

    const folderArgIndex = args.indexOf("--folder");
    const folderFromArgs = folderArgIndex >= 0 && folderArgIndex + 1 < args.length ? args[folderArgIndex + 1] : "";
    const targetRef = String(
      body.folder || body.engagementId || inputObj?.folder || inputObj?.engagementId || folderFromArgs || "",
    ).trim();
    const model = readLive(PATHS.liveFile);
    const meta = targetRef ? findEngagement(model, targetRef) : null;
    if (meta && inputObj && !inputObj.folder) {
      inputObj.folder = meta.folderName;
    }
    if ((op === "verify-archive" || op === "workflow-status" || op === "closeout-readiness" || op === "run-review-checks") && meta && folderArgIndex === -1) {
      args.unshift("--folder", meta.folderName);
    }
    if (op === "migrate-samples" && meta && folderArgIndex === -1) {
      args.unshift("--folder", meta.folderName);
      if (inputObj?.dryRun && !args.includes("--dry-run")) args.push("--dry-run");
      if (inputObj?.reverse && !args.includes("--reverse")) args.push("--reverse");
    }
    if (op === "export-wp" && meta && folderArgIndex === -1) {
      args.unshift("--folder", meta.folderName);
      if (inputObj?.section && !args.includes("--section")) args.push("--section", String(inputObj.section));
      if (inputObj?.out && !args.includes("--out")) args.push("--out", String(inputObj.out));
      if ((inputObj?.templateMode === true || inputObj?.template === true) && !args.includes("--template")) args.push("--template");
    }
    if (op === "export-client-request" && meta && folderArgIndex === -1) {
      args.unshift("--folder", meta.folderName);
      if (inputObj?.out && !args.includes("--out")) args.push("--out", String(inputObj.out));
    }
    if (op === "roll-forward" && meta && folderArgIndex === -1) {
      args.unshift("--folder", meta.folderName);
      const rfFy = inputObj?.newFy ?? inputObj?.new_fy ?? inputObj?.fy ?? body.newFy ?? body.fy;
      const rfYe = inputObj?.newYearEnd ?? inputObj?.new_year_end ?? inputObj?.yearEnd ?? body.newYearEnd ?? body.yearEnd;
      if (rfFy && !args.includes("--new-fy")) args.push("--new-fy", String(rfFy));
      if (rfYe && !args.includes("--new-year-end")) args.push("--new-year-end", String(rfYe));
    }

    const alwaysMutating = new Set([
      "export-history", "export-allocation", "log-history", "preview-allocation",
      "save-recons", "save-samples", "index-evidence", "save-requests",
      "export-wp", "export-client-request", "run-review-checks", "save-group", "consolidate-group",
    ]);
    const isMutating = alwaysMutating.has(op)
      || (op === "select-sample" && inputObj?.save === true)
      || (op === "reconcile-accounts" && inputObj?.save === true)
      || (op === "stage-import" && (inputObj?.commit === true || args.includes("--commit")))
      || (op === "migrate-samples" && !args.includes("--dry-run") && inputObj?.dryRun !== true);

    if (meta && isMutating) {
      const locks = excelLocks(PATHS, meta.folderName);
      if (locks.length) {
        appendAudit(PATHS, {
          actor: String(body.actor || inputObj?.actor || "App user"),
          role: String(body.role || "preparer"),
          source: "http",
          engagementId: meta.id,
          folder: meta.folderName,
          action: `op.${op}`,
          outcome: "refused",
          message: `Locked: ${locks.join(", ")}`,
        });
        return fail(res, 423, "ELOCK", `Close the open workbook and retry. Locked: ${locks.join(", ")}`, { locks });
      }
      if (meta.sealed) {
        const msg = "The engagement is sealed. Record an unseal before changing it.";
        appendAudit(PATHS, {
          actor: String(body.actor || inputObj?.actor || "App user"),
          role: String(body.role || "preparer"),
          source: "http",
          engagementId: meta.id,
          folder: meta.folderName,
          action: `op.${op}`,
          outcome: "refused",
          message: msg,
        });
        return fail(res, 423, "ELOCK", msg);
      }
    }

    let input = inputObj ? JSON.stringify(inputObj) : null;
    const sectionAt = args.indexOf("--section");
    if (op === "export-wp" && meta && sectionAt >= 0) {
      if (!args.includes("--context")) args.push("--context", "-");
      input = JSON.stringify(await exportContext(fullEngagement(model, meta.id), args[sectionAt + 1]));
    }
    if (op === "run-review-checks" && meta) {
      const eng = fullEngagement(model, meta.id);
      const contexts = {};
      for (const section of eng.sections || []) contexts[section.code] = await exportContext(eng, section.code);
      input = JSON.stringify(contexts);
    }
    const result = await runEngine(PATHS, ["--error-format", "json", op, ...args], { input });
    const parsed = parseEngineJson(result.stdout);
    if (result.code === 0) {
      if (parsed === null) return fail(res, 502, "EOPRESULT", "The engine did not return an operation result.");
      const didMutate = (isMutating || op === "roll-forward") && parsed?.ok !== false;
      if (didMutate) {
        const projection = await syncAll(PATHS);
        appendAudit(PATHS, {
          actor: String(body.actor || inputObj?.actor || "App user"),
          role: String(body.role || "preparer"),
          source: "http",
          engagementId: meta?.id || null,
          folder: meta?.folderName || targetRef || null,
          action: `op.${op}`,
          outcome: "applied",
          revBefore: meta?.revision || null,
          revAfter: parsed?.revision || null,
          ...(projection.code === 0 ? {} : { message: "Saved, but the workspace refresh failed." }),
        });
        EVENT_HUB.emit("engagement_updated", { engagementId: meta?.id || null, op });
        if (projection.code !== 0) {
          return fail(res, 503, "ESYNC", "Saved, but workspace refresh failed.", { result: parsed });
        }
      }
      return sendJson(res, 200, {
        op,
        ok: parsed?.ok ?? true,
        result: parsed,
        ...stamp(readLive(PATHS.liveFile)),
      });
    }

    const errPayload = parseEngineJson(result.stderr);
    const errMsg = errPayload?.message || String(result.stderr || "The operation failed.").trim().split(/\r?\n/)[0];
    const errCode = errPayload?.code || "";
    const status = (errCode === "sealed" || errCode === "locked" || /sealed|lock/i.test(errMsg)) ? 423
      : errCode === "revision" ? 409
      : errCode === "role" ? 403
      : errCode === "notfound" ? 404
      : 422;
    const httpCode = status === 423 ? "ELOCK" : status === 409 ? "EREV" : status === 403 ? "EAPPROVAL" : "EOPFAILED";
    if (isMutating) {
      appendAudit(PATHS, {
        actor: String(body.actor || inputObj?.actor || "App user"),
        role: String(body.role || "preparer"),
        source: "http",
        engagementId: meta?.id || null,
        folder: meta?.folderName || targetRef || null,
        action: `op.${op}`,
        outcome: "refused",
        message: errMsg,
      });
    }
    return fail(res, status, httpCode, errMsg);
  }

  // ---- Engagement-scoped routes ----
  const apiMatch = pathname.match(/^\/api\/engagements\/([^/]+)(\/.*)?$/);
  if (apiMatch) {
    const id = decodeURIComponent(apiMatch[1]);
    const rest = apiMatch[2] || "";
    const model = readLive(PATHS.liveFile);
    const meta = findEngagement(model, id);
    if (!meta) return fail(res, 404, "ENOTFOUND", "Engagement not found in the workspace.");

    if (rest === "" && req.method === "GET") {
      return sendJson(res, 200, { ...stamp(model), engagement: url.searchParams.has("ledger")
        ? withoutLedger(fullEngagement(model, meta.id), url.searchParams.get("ledger")) : fullEngagement(model, meta.id) });
    }

    // One section's workbook as data for the screen, with work that is typed but not saved yet. Nothing is written.
    if (rest === "/paper" && req.method === "POST") {
      const body = await readJsonBody(req, FILE_LIMIT);
      const section = String(body.section || "").trim();
      if (!section) return fail(res, 422, "ESECTION", "Say which section to open.");
      const changes = body.changes && typeof body.changes === "object" && !Array.isArray(body.changes) ? body.changes : {};
      const read = () => sameVersion(() => fullEngagement(readLive(PATHS.liveFile), meta.id) || fullEngagement(model, meta.id), async (eng) => {
        const context = await exportContext({ ...eng, ...(eng.sealed ? {} : changes) }, section, true);
        const result = await runEngine(PATHS, ["--error-format", "json", "paper-model", "--folder", meta.folderName, "--section", section], { input: JSON.stringify({ context, changes }) });
        const paper = result.code === 0 ? parseEngineJson(result.stdout) : null;
        return { result, paper, revision: paper?.revision };
      });
      // One at a time, so a row of papers being opened never holds up a save.
      const made = await papers(read, () => res.destroyed);
      if (!made) return;
      const { result, paper } = made;
      if (!paper) return fail(res, 422, "EPAPER", parseEngineJson(result.stderr)?.message || "The paper could not be opened.");
      return sendJson(res, 200, { ok: true, paper });
    }

    if (rest === "/rollforward" && req.method === "POST") {
      const ct = String(req.headers["content-type"] || "").toLowerCase();
      if (ct && !ct.includes("application/json")) {
        return fail(res, 415, "ECONTENTTYPE", "Content-Type must be application/json.");
      }
      const body = await readJsonBody(req);
      const newFy = String(body.newFy || body.new_fy || body.fy || "").trim();
      const newYearEnd = String(body.newYearEnd || body.new_year_end || body.yearEnd || "").trim();
      const newFolder = String(body.newFolder || body.new_folder || body.folder || "").trim();
      const args = ["--error-format", "json", "roll-forward", "--folder", meta.folderName];
      if (newFy) args.push("--new-fy", newFy);
      if (newYearEnd) args.push("--new-year-end", newYearEnd);
      if (newFolder) args.push("--new-folder", newFolder);
      const result = await withFileLock(PATHS.writeLockFile, () => runEngine(PATHS, args));
      if (result.code !== 0) {
        const msg = String(result.stderr || result.stdout || "Could not roll forward engagement.").trim().split(/\r?\n/)[0];
        const statusCode = /already exists/i.test(msg) ? 409 : /not found/i.test(msg) ? 404 : 422;
        return fail(res, statusCode, statusCode === 409 ? "ECONFLICT" : "EROLLFORWARD", msg);
      }
      const created = parseEngineJson(result.stdout) || {};
      await syncAll(PATHS);
      const actor = String(body.by || body.actor || "App user");
      appendAudit(PATHS, {
        actor,
        role: String(body.role || "preparer"),
        source: "http",
        engagementId: created.id || null,
        folder: created.folderName || null,
        action: "engagement.rollforward",
        fields: ["rolledForwardFrom", "fy", "yearEnd", "pyBalances", "sections"],
        revAfter: created.revision || null,
        outcome: "applied",
      });
      const refreshed = readLive(PATHS.liveFile);
      EVENT_HUB.emit("engagement_updated", {
        engagementId: created.id,
        folderName: created.folderName,
        rolledForwardFrom: meta.id,
      });
      const carriedSections = (created.sections || []).map((s) => s.code || s.areaId).filter(Boolean);
      const pyRowCount = Number(created.pyBalances?.pyRowCount ?? (created.pyBalances?.accounts?.length || 0));
      return sendJson(res, 201, {
        ...stamp(refreshed),
        ok: true,
        id: created.id,
        folder: created.folderName,
        folderName: created.folderName,
        fy: created.fy,
        yearEnd: created.yearEnd,
        pyRowCount,
        carriedSections,
        engagement: created,
      });
    }

    if (rest === "/readiness" && req.method === "GET") {
      const result = await runEngine(PATHS, ["--error-format", "json", "closeout-readiness", "--folder", meta.folderName]);
      const parsed = parseEngineJson(result.stdout);
      if (result.code === 0 && parsed) {
        return sendJson(res, 200, { ...stamp(model), engagementId: meta.id, ...parsed });
      }
      const eng = fullEngagement(model, meta.id) || meta;
      const openExceptions = (eng.exceptions || []).filter((e) => e.status === "Open").length;
      return sendJson(res, 200, {
        ...stamp(model),
        engagementId: meta.id,
        ready: false,
        openExceptions,
        fallback: true,
        blockers: [String(result.stderr || "closeout-readiness unavailable").trim().split(/\r?\n/)[0]],
      });
    }

    if (rest === "/workflow" && req.method === "GET") {
      const result = await runEngine(PATHS, ["--error-format", "json", "workflow-status", "--folder", meta.folderName]);
      const parsed = parseEngineJson(result.stdout);
      if (result.code === 0 && parsed) {
        return sendJson(res, 200, { ...stamp(model), ...parsed });
      }
      const checkpoints = await listCheckpoints(PATHS, meta);
      const pendingCheckpoints = checkpoints.filter((c) => c.status === "pending");
      return sendJson(res, 200, {
        ...stamp(model),
        engagementId: meta.id,
        referenceScheme: meta.referenceScheme || "international",
        currentPhase: "00_setup",
        overallProgressPct: 0,
        phases: [],
        mustPauseForHuman: pendingCheckpoints.length > 0,
        pendingCheckpoints,
        nextActions: [],
        guardrails: [],
        fallback: true,
      });
    }

    if (rest === "/areas" && req.method === "GET") {
      const bridge = await loadAreaBridge();
      if (bridge.__error) return fail(res, 503, "EBRIDGE", bridge.__error);
      const scheme = url.searchParams.get("scheme") || meta.referenceScheme || "international";
      const includeDormant = url.searchParams.get("includeDormant") !== "false";
      const areas = bridge.listAuditAreas({ scheme, includeDormant });
      return sendJson(res, 200, { ...stamp(model), engagementId: meta.id, scheme, areas });
    }

    const schedMatch = rest.match(/^\/areas\/([^/]+)\/schedules\/([^/]+)(\/calculate)?$/);
    if (schedMatch) {
      const areaId = decodeURIComponent(schedMatch[1]);
      const scheduleRef = decodeURIComponent(schedMatch[2]);
      const isCalculate = Boolean(schedMatch[3]);
      const eng = fullEngagement(model, meta.id);
      const section = (eng.sections || []).find(
        (s) => String(s.areaId || s.code || s.id).toLowerCase() === areaId.toLowerCase(),
      );
      const savedSchedule = section?.schedules?.[scheduleRef] || null;

      if (isCalculate && req.method === "POST") {
        const body = await readJsonBody(req);
        const bridge = await loadAreaBridge();
        if (bridge.__error) return fail(res, 503, "EBRIDGE", bridge.__error);
        const calcInput = body.payload || savedSchedule || {};
        const result = bridge.evaluateAreaSchedule(scheduleRef, calcInput, {
          engagement: eng,
          materiality: eng.materiality,
          currencySymbol: eng.currencySymbol || "$",
          ...(body.context || {}),
        });
        return sendJson(res, 200, {
          ...stamp(model),
          engagementId: meta.id,
          areaId,
          scheduleRef,
          calculatorResult: result,
        });
      }

      if (!isCalculate && req.method === "GET") {
        const bridge = await loadAreaBridge();
        const schema = !bridge.__error && bridge.getScheduleSchema
          ? bridge.getScheduleSchema(scheduleRef, { scheme: url.searchParams.get("scheme") || meta.referenceScheme || "international" })
          : null;
        return sendJson(res, 200, {
          ...stamp(model),
          engagementId: meta.id,
          areaId,
          scheduleRef,
          schema,
          schedule: savedSchedule,
        });
      }

      if (!isCalculate && req.method === "PUT") {
        const body = await readJsonBody(req);
        const payloadData = body.payload && typeof body.payload === "object" ? body.payload : body;
        const bridge = await loadAreaBridge();
        let calculatorResult = null;
        if (!bridge.__error && bridge.evaluateAreaSchedule) {
          try {
            calculatorResult = bridge.evaluateAreaSchedule(scheduleRef, payloadData, {
              engagement: eng,
              materiality: eng.materiality,
              currencySymbol: eng.currencySymbol || "$",
            });
          } catch (err) {
            calculatorResult = { status: "error", blockers: [String(err.message || err)], warnings: [] };
          }
        }
        const sections = Array.isArray(eng.sections) ? eng.sections.map((s) => ({ ...s })) : [];
        let idx = sections.findIndex(
          (s) => String(s.areaId || s.code || s.id).toLowerCase() === areaId.toLowerCase(),
        );
        if (idx === -1) {
          sections.push({
            id: `sec-${areaId}-${randomUUID().slice(0, 6)}`,
            code: areaId,
            areaId,
            name: areaId,
            status: body.status || "IN PROGRESS",
            schedules: {},
            procedures: [],
          });
          idx = sections.length - 1;
        }
        const nextSchedules = { ...(sections[idx].schedules || {}) };
        nextSchedules[scheduleRef] = {
          ...payloadData,
          updatedAt: new Date().toISOString(),
          ...(calculatorResult ? { calculatorResult } : {}),
        };
        sections[idx] = { ...sections[idx], schedules: nextSchedules, updatedAt: new Date().toISOString() };
        const outcome = await handleCommand(
          PATHS,
          meta.id,
          {
            role: body.role || "preparer",
            by: body.by || body.actor || "App user",
            approvalSource: body.approvalSource,
            confirmed: isRoleConfirmed(req, body),
            expectedRev: body.expectedRev || meta.revision,
            command: {
              id: body.commandId || `CMD-${randomUUID()}`,
              action: "sync",
              actor: body.by || body.actor || "App user",
              changes: { sections },
              history: [],
            },
          },
          { source: "http", confirmed: isRoleConfirmed(req, body) },
        );
        if (outcome.error) return fail(res, outcome.status, outcome.error.code, outcome.error.message, outcome.error);
        EVENT_HUB.emit("engagement_updated", { engagementId: meta.id, areaId, scheduleRef });
        return sendJson(res, 200, { ...outcome.body, areaId, scheduleRef, calculatorResult });
      }
    }

    // ---- HITL Checkpoints ----
    if (rest === "/checkpoints" && req.method === "GET") {
      const status = url.searchParams.get("status") || null;
      const checkpoints = await listCheckpoints(PATHS, meta, { status });
      return sendJson(res, 200, {
        ...stamp(model),
        engagementId: meta.id,
        count: checkpoints.length,
        checkpoints,
      });
    }

    if (rest === "/checkpoints" && req.method === "POST") {
      const body = await readJsonBody(req);
      const checkpoint = await requestCheckpoint(PATHS, meta, { ...body, source: "http" }, EVENT_HUB);
      return sendJson(res, 201, { ...stamp(readLive(PATHS.liveFile)), ok: true, checkpoint });
    }

    const cpDecideMatch = rest.match(/^\/checkpoints\/([^/]+)\/decide$/);
    if (cpDecideMatch && req.method === "POST") {
      const cpId = decodeURIComponent(cpDecideMatch[1]);
      const body = await readJsonBody(req);
      const result = await decideCheckpoint(PATHS, meta, cpId, { ...body, source: "http" }, EVENT_HUB);
      return sendJson(res, 200, { ...stamp(readLive(PATHS.liveFile)), ok: true, ...result });
    }

    if (rest === "/history" && req.method === "GET") {
      const offset = Math.max(0, Number(url.searchParams.get("offset") || 0));
      const limit = Math.min(500, Math.max(1, Number(url.searchParams.get("limit") || 150)));
      const rows = (model.rows.get(meta.id) || { history: [] }).history;
      return sendJson(res, 200, {
        ...stamp(model),
        engagementId: meta.id,
        total: rows.length,
        offset,
        limit,
        items: rows.slice(offset, offset + limit),
      });
    }

    if (rest === "/command" && req.method === "POST") {
      const body = await readJsonBody(req);
      const outcome = await handleCommand(PATHS, meta.id, body, {
        source: "http",
        confirmed: isRoleConfirmed(req, body),
      });
      if (outcome.error) return fail(res, outcome.status, outcome.error.code, outcome.error.message, outcome.error);
      EVENT_HUB.emit("engagement_updated", { engagementId: meta.id, rev: outcome.body.rev });
      return sendJson(res, outcome.status, outcome.body);
    }

    if (rest === "/requests" && req.method === "GET") {
      return sendJson(res, 200, {
        ...stamp(model),
        engagementId: meta.id,
        requests: Array.isArray(meta.evidenceRequests) ? meta.evidenceRequests : [],
      });
    }

    if (rest === "/requests" && (req.method === "POST" || req.method === "PUT")) {
      const body = await readJsonBody(req);
      const commandPayload = {
        role: body.role || "preparer",
        expectedRev: body.expectedRev || body.revision || "",
        by: body.by || body.actor || "App user",
        approvalSource: body.approvalSource,
        confirmed: isRoleConfirmed(req, body),
        command: {
          id: body.commandId || `CMD-${randomUUID()}`,
          action: "requests",
          actor: body.by || body.actor || "App user",
          ...(body.requests !== undefined ? { requests: body.requests } : {}),
          ...(body.request !== undefined ? { request: body.request } : {}),
        },
      };
      const outcome = await handleCommand(PATHS, meta.id, commandPayload, {
        source: "http",
        confirmed: isRoleConfirmed(req, body),
      });
      if (outcome.error) return fail(res, outcome.status, outcome.error.code, outcome.error.message, outcome.error);
      return sendJson(res, outcome.status, outcome.body);
    }

    // Reads a client file and shows what is in it (commit=0), or brings it in and keeps the original.
    if (rest === "/import" && req.method === "POST") {
      const q = (key) => String(url.searchParams.get(key) || "").trim();
      const commit = q("commit") === "1";
      const name = path.basename(q("name").replace(/\\/g, "/")).replace(/[<>:"|?*\0-\x1f]/g, "_");
      const ext = path.extname(name).toLowerCase();
      if (ext === ".xls") {
        return fail(res, 422, "EFORMAT", "This is an old Excel format. Open the file in Excel, save it as .xlsx or .csv, and choose it again.");
      }
      if (![".csv", ".txt", ".xlsx"].includes(ext)) {
        return fail(res, 422, "EFORMAT", "Choose an Excel (.xlsx) or CSV file. Other kinds of file can't be read as figures.");
      }
      const bytes = await readBody(req, FILE_LIMIT);
      if (!bytes.length) return fail(res, 422, "EEMPTY", "The file is empty.");
      if (ext === ".xlsx" && bytes.subarray(0, 2).toString("latin1") !== "PK") {
        return fail(res, 422, "EFORMAT", "This file is named .xlsx but isn't an Excel workbook. Open it in Excel and save it again.");
      }
      const locks = commit ? excelLocks(PATHS, meta.folderName) : [];
      if (locks.length) {
        return fail(res, 423, "ELOCK", `Close the open workbook and retry. Locked: ${locks.join(", ")}`, { locks });
      }
      if (commit && meta.sealed) return fail(res, 423, "ELOCK", "This file is sealed, so nothing can be added to it.");
      const input = {
        folder: meta.folderName, kind: q("kind") || "tb", period: q("period"), amountFormat: q("amountFormat"),
        coverageType: q("coverageType"), coverageNote: q("coverageNote"), currency: meta.currency || undefined,
        replace: q("replace") === "1", replaceReason: q("replaceReason"), commit,
      };
      const stem = path.basename(name, path.extname(name)) || "import";
      const readAs = ext === ".txt" ? ".csv" : ext;
      const run = async (source) => runEngine(PATHS, ["--error-format", "json", "stage-import"], { input: JSON.stringify({ ...input, source }) });
      let result;
      let keptAs = "";
      if (!commit) {
        const temp = fs.mkdtempSync(path.join(os.tmpdir(), "eaf-import-"));
        try {
          const file = path.join(temp, stem + readAs);
          fs.writeFileSync(file, bytes);
          result = await run(file);
        } finally {
          fs.rmSync(temp, { recursive: true, force: true });
        }
      } else {
        result = await withFileLock(PATHS.writeLockFile, async () => {
          const now = findEngagement(readLive(PATHS.liveFile), meta.id);
          if (q("rev") && now?.revision !== q("rev")) {
            throw Object.assign(new Error("The file changed while you were working. Look at the preview again, then bring it in."), { statusCode: 409, code: "EREV" });
          }
          const root = path.join(PATHS.dataRoot, meta.folderName, "01_Source_Data");
          fs.mkdirSync(root, { recursive: true });
          let target = path.join(root, stem + readAs);
          for (let n = 2; fs.existsSync(target) && !fs.readFileSync(target).equals(bytes); n += 1) {
            target = path.join(root, `${stem}-${n}${readAs}`);
          }
          const isNew = !fs.existsSync(target);
          if (isNew) fs.writeFileSync(target, bytes, { flag: "wx" });
          const outcome = await run(target);
          if (outcome.code !== 0 && isNew) fs.rmSync(target, { force: true });
          else keptAs = path.basename(target);
          return outcome;
        });
      }
      const parsed = parseEngineJson(result.stdout);
      if (result.code !== 0 || !parsed) {
        const problem = parseEngineJson(result.stderr);
        const message = problem?.message || "The file could not be read.";
        const status = problem?.code === "revision" ? 409 : ["sealed", "locked"].includes(problem?.code) ? 423 : 422;
        return fail(res, status, "EIMPORT", message);
      }
      const { rows = [], path: _path, ...summary } = parsed;
      if (commit) {
        const projection = await syncAll(PATHS);
        appendAudit(PATHS, {
          actor: q("by") || "App user", role: "preparer", source: "http", engagementId: meta.id, folder: meta.folderName,
          action: "import.put", fields: [input.kind, keptAs], outcome: "applied", sha256: parsed.fileSha256,
        });
        EVENT_HUB.emit("engagement_updated", { engagementId: meta.id, op: "import" });
        if (projection.code !== 0) return fail(res, 503, "ESYNC", "The file was brought in, but the screen could not refresh. Reload the page.");
      }
      return sendJson(res, 200, {
        ok: parsed.ok !== false, ...stamp(readLive(PATHS.liveFile)),
        result: { ...summary, keptAs, sample: rows.slice(0, 14) },
      });
    }

    if (rest === "/files" && req.method === "GET") {
      return sendJson(res, 200, { ...stamp(model), engagementId: meta.id, items: listEvidence(PATHS, meta) });
    }

    // Puts documents that are already stored on the evidence list, all in one change to the file.
    if (rest === "/files/index" && req.method === "POST") {
      const { by, documents } = await readJsonBody(req);
      if (!Array.isArray(documents) || !documents.length || documents.length > 500) return fail(res, 422, "EREF", "Send the documents to put on the list, up to 500 at a time.");
      const rows = documents.map((row) => ({ ...row, file: String(row?.file || "") }));
      if (rows.some((row) => !safeFile(evidenceRoot(PATHS, meta), encodeURIComponent(row.file)))) return fail(res, 422, "EREF", "One of the documents is not in the evidence folder.");
      if (meta.sealed) return fail(res, 423, "ELOCK", "The engagement is sealed. Record an unseal before adding evidence.");
      const actor = String(by || "App user");
      const { refused } = await withFileLock(PATHS.writeLockFile, () => indexDocuments(PATHS, meta, actor, rows));
      const synced = await syncAll(PATHS);
      const added = rows.map((row) => row.file).filter((file) => !refused.some((row) => row.file === file));
      appendAudit(PATHS, { actor, role: "preparer", source: "http", engagementId: meta.id, folder: meta.folderName, action: "evidence.put", fields: added, outcome: added.length ? "applied" : "refused" });
      const refreshed = readLive(PATHS.liveFile);
      EVENT_HUB.emit("engagement_updated", { engagementId: meta.id, refs: added });
      return sendJson(res, 200, { ok: true, ...stamp(refreshed), indexed: added.length, refused, projected: synced.code === 0 });
    }

    if (rest === "/files" && req.method === "POST") {
      const ref = String(url.searchParams.get("ref") || "").trim();
      if (!ref || ref.includes("..") || ref.includes("\0")) {
        return fail(res, 422, "EREF", "Pass ?ref=<file name> for the evidence file.");
      }
      const bytes = await readBody(req, FILE_LIMIT);
      if (!bytes.length) return fail(res, 422, "EEMPTY", "The uploaded file is empty.");
      const locks = excelLocks(PATHS, meta.folderName);
      if (locks.length) {
        return fail(res, 423, "ELOCK", `Close the open workbook and retry. Locked: ${locks.join(", ")}`, { locks });
      }
      if (meta.sealed) {
        return fail(res, 423, "ELOCK", "The engagement is sealed. Record an unseal before uploading evidence.");
      }
      const actor = String(url.searchParams.get("by") || "App user");
      const root = evidenceRoot(PATHS, meta);

      const later = url.searchParams.get("index") === "later";

      const { savedRel, sha256, refused, refs } = await withFileLock(PATHS.writeLockFile, async () => {
        fs.mkdirSync(root, { recursive: true });
        const safeRef = ref.replace(/[\\/]+/g, "/").replace(/^\/+/, "");
        let target = path.join(root, ...safeRef.split("/"));
        if (!inside(root, target)) {
          throw Object.assign(new Error("That evidence reference leaves the evidence folder."), { statusCode: 422 });
        }
        let counter = 2;
        while (fs.existsSync(target)) {
          const parsed = path.parse(path.join(root, ...safeRef.split("/")));
          target = path.join(parsed.dir, `${parsed.name}-${counter}${parsed.ext}`);
          counter += 1;
        }
        fs.mkdirSync(path.dirname(target), { recursive: true });
        fs.writeFileSync(target, bytes, { flag: "wx" });
        const digest = createHash("sha256").update(bytes).digest("hex");
        const rel = path.relative(root, target).split(path.sep).join("/");
        if (later) return { savedRel: rel, sha256: digest, refused: [], refs: [] };
        const { refused, refs } = await indexDocuments(PATHS, meta, actor, [{ file: rel, section: url.searchParams.get("section"), type: url.searchParams.get("type"), note: url.searchParams.get("note") }]);
        return { savedRel: rel, sha256: digest, refused, refs };
      });
      // One of several: the page puts them all on the list together once they are stored.
      if (later) return sendJson(res, 201, { ok: true, ref: savedRel, sha256, bytes: bytes.length, indexed: false });

      const synced = await syncAll(PATHS);
      appendAudit(PATHS, {
        actor,
        role: "preparer",
        source: "http",
        engagementId: meta.id,
        folder: meta.folderName,
        action: "evidence.put",
        fields: [savedRel],
        outcome: "applied",
        sha256,
      });
      const refreshed = readLive(PATHS.liveFile);
      EVENT_HUB.emit("engagement_updated", { engagementId: meta.id, ref: savedRel });
      return sendJson(res, 201, {
        ok: true,
        ...stamp(refreshed),
        ref: savedRel,
        sha256,
        bytes: bytes.length,
        indexed: !refused.length,
        evidenceRef: refs[0] || "",
        refused,
        projected: synced.code === 0,
        ...(synced.code === 0 ? {} : { projectionError: String(synced.stderr || "").trim() }),
      });
    }

    if (rest.startsWith("/files/") && req.method === "GET") {
      const ref = decodeURIComponent(rest.slice("/files/".length));
      const file = safeFile(evidenceRoot(PATHS, meta), ref);
      if (!file) return fail(res, 404, "ENOTFOUND", "Evidence file not found.");
      const type = CONTENT_TYPES.get(path.extname(file).toLowerCase()) || "application/octet-stream";
      return streamFile(req, res, file, type);
    }

    // A copy of a document the app wrote. Records the engine keeps, such as the engagement itself, are not served.
    if (rest.startsWith("/documents/") && req.method === "GET") {
      const ref = decodeURIComponent(rest.slice("/documents/".length));
      const allowed = /^0\d_[A-Za-z_]+\/[^\0]+\.(xlsx|docx|pdf|csv|md)$/i.test(ref) && !ref.split("/").includes("..");
      const file = allowed && safeFile(path.join(PATHS.dataRoot, meta.folderName), encodeURIComponent(ref));
      if (!file) return fail(res, 404, "ENOTFOUND", "That document is not in this client's folder.");
      res.setHeader("Content-Disposition", `attachment; filename*=UTF-8''${encodeURIComponent(path.basename(file))}`);
      return streamFile(req, res, file, CONTENT_TYPES.get(path.extname(file).toLowerCase()) || "application/octet-stream");
    }

    if (rest === "/export" && req.method === "POST") {
      const body = await readJsonBody(req);
      const kind = String(body.kind || "");
      if (kind === "history-md" || kind === "history-csv") {
        const result = await runEngine(PATHS, ["export-history", "--folder", meta.folderName]);
        if (result.code !== 0) return fail(res, 422, "EEXPORT", String(result.stderr || "Export failed.").trim());
        return sendJson(res, 200, { ok: true, kind, result: parseEngineJson(result.stdout) });
      }
      if (kind === "allocation-xlsx") {
        const args = ["export-allocation", "--folder", meta.folderName];
        if (body.expectedRevision) args.push("--expected-revision", String(body.expectedRevision));
        const result = await runEngine(PATHS, args);
        if (result.code !== 0) return fail(res, 422, "EEXPORT", String(result.stderr || "Export failed.").trim());
        return sendJson(res, 200, { ok: true, kind, result: parseEngineJson(result.stdout) });
      }
      if (kind === "closeout-pack") {
        const result = await runEngine(PATHS, ["export-closeout", "--folder", meta.folderName]);
        if (result.code !== 0) return fail(res, 422, "EEXPORT", String(result.stderr || "Export failed.").trim());
        return sendJson(res, 200, { ok: true, kind, result: parseEngineJson(result.stdout) });
      }
      if (kind === "wp-xlsx") {
        const section = String(body.section || "").trim();
        if (!section) return fail(res, 422, "ESECTION", "Specify section for wp-xlsx export.");
        if (!body.out) {
          const locks = excelLocks(PATHS, meta.folderName);
          if (locks.length) return fail(res, 423, "ELOCK", `Close the open workbook and retry. Locked: ${locks.join(", ")}`, { locks });
          if (meta.sealed) return fail(res, 423, "ELOCK", "The engagement is sealed. Record an unseal before changing it.");
        }
        const args = ["export-wp", "--folder", meta.folderName, "--section", section, "--context", "-"];
        if (body.out) args.push("--out", String(body.out));
        if (body.templateMode === true || body.template === true) args.push("--template");
        const result = await runEngine(PATHS, args, { input: JSON.stringify(await exportContext(fullEngagement(readLive(PATHS.liveFile), meta.id), section)) });
        if (result.code !== 0) return fail(res, 422, "EEXPORT", String(result.stderr || "Export failed.").trim());
        return sendJson(res, 200, { ok: true, kind, result: parseEngineJson(result.stdout) });
      }
      if (kind === "client-request") {
        if (!body.out) {
          const locks = excelLocks(PATHS, meta.folderName);
          if (locks.length) return fail(res, 423, "ELOCK", `Close the open workbook and retry. Locked: ${locks.join(", ")}`, { locks });
          if (meta.sealed) return fail(res, 423, "ELOCK", "The engagement is sealed. Record an unseal before changing it.");
        }
        const args = ["export-client-request", "--folder", meta.folderName];
        if (body.out) args.push("--out", String(body.out));
        const result = await runEngine(PATHS, args);
        if (result.code !== 0) return fail(res, 422, "EEXPORT", String(result.stderr || "Export failed.").trim());
        return sendJson(res, 200, { ok: true, kind, result: parseEngineJson(result.stdout) });
      }
      if (kind === "letter" || kind === "file-papers") {
        if (!body.out && meta.sealed) return fail(res, 423, "ELOCK", "The engagement is sealed. Choose a place outside its folder to save this.");
        const letter = kind === "letter";
        const args = [letter ? "export-letter" : "export-file-papers", "--folder", meta.folderName];
        if (letter) args.push("--kind", String(body.letter || ""), "--item", String(body.item || ""));
        else args.push("--context", "-");
        if (body.out) args.push("--out", String(body.out));
        const bridge = letter ? null : await loadAreaBridge();
        const input = letter ? null : JSON.stringify(bridge.__error ? {} : bridge.buildFileContext());
        const result = await runEngine(PATHS, args, { input });
        if (result.code !== 0) return fail(res, 422, "EEXPORT", String(result.stderr || "Export failed.").trim());
        return sendJson(res, 200, { ok: true, kind, result: parseEngineJson(result.stdout) });
      }
      return fail(res, 422, "EKIND", "Supported exports: history-md, history-csv, allocation-xlsx, closeout-pack, wp-xlsx, client-request, letter, file-papers.");
    }
  }

  if (pathname.startsWith("/api/")) {
    return fail(res, 404, "ENOROUTE", "No such API route.");
  }

  // ------------------------------------------------------------- static
  if (req.method === "GET" || req.method === "HEAD") {
    const entry = STATIC_ALLOWLIST.get(pathname === "/" ? "/" : decodeURIComponent(pathname));
    if (entry) {
      const file = path.join(RELEASE_DIR, entry);
      if (!fs.existsSync(file)) return fail(res, 404, "ENOTFOUND", "Build file missing.");
      const type = CONTENT_TYPES.get(path.extname(file).toLowerCase()) || "application/octet-stream";
      res.setHeader("Content-Security-Policy", CSP);
      res.setHeader("Referrer-Policy", "no-referrer");
      res.setHeader("X-Frame-Options", "DENY");
      return streamFile(req, res, file, type);
    }
  }

  return fail(res, 404, "ENOTFOUND", "Not found.");
}

const server = http.createServer((req, res) => {
  route(req, res).catch((error) => {
    const status = error && error.statusCode ? error.statusCode : 500;
    if (!res.headersSent) {
      fail(res, status, status === 413 ? "ETOOLARGE" : (error && error.code) || "ESERVER", String(error && error.message) || "Server error.");
    } else {
      res.end();
    }
  });
});

async function main() {
  if (!isLoopbackHost(PATHS.host)) {
    console.error(`Refusing to start: External Auditor Framework binds to loopback only, not "${PATHS.host}".`);
    process.exitCode = 3;
    return;
  }
  await detectPython();
  if (!fs.existsSync(PATHS.liveFile)) {
    const result = await syncAll(PATHS);
    if (result.code !== 0) {
      console.error("First-run sync failed:", result.stderr.trim());
    }
  }
  EVENT_HUB.start();
  server.listen(PATHS.port, PATHS.host, () => {
    console.log(`External Auditor Framework ${VERSION} — http://${PATHS.host}:${PATHS.port}`);
    console.log(`  data root : ${PATHS.dataRoot}`);
    console.log(`  engine    : ${PATHS.engineDir}`);
    console.log(`  python    : ${pythonStatus.executable} ${pythonStatus.version || "unavailable"} · openpyxl ${pythonStatus.openpyxl || "missing"}`);
  });
  server.on("error", (error) => {
    console.error("Could not start External Auditor Framework:", error.message);
    process.exitCode = 1;
  });
}

if (INVOKED_DIRECTLY) {
  main();
}

export { server, PATHS, EVENT_HUB, route };
