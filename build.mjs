/**
 * External Auditor Framework release build.
 *
 *   node build.mjs                       build the release folder -> ./release
 *   node build.mjs --out <dir>           build it somewhere else
 *   node build.mjs --allow-incomplete    build what exists, stamp it INCOMPLETE
 *
 * Code only. Engagement data, live.ndjson, agent-events.ndjson, audit.log,
 * __pycache__, tests, and BYO PDFs never enter the release.
 *
 * Exit codes: 0 ok, 1 usage, 2 required file missing, 3 scan failed.
 */
import {
  copyFileSync, existsSync, lstatSync, mkdirSync, readFileSync, readdirSync, renameSync, statSync, writeFileSync,
} from "node:fs";
import { createHash } from "node:crypto";
import { dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { execFileSync } from "node:child_process";

import { formatStamp } from "./tools/cli-workspace.mjs";
import { resolvePython } from "./tools/cli-engine.mjs";

const dir = dirname(fileURLToPath(import.meta.url));
const argv = process.argv.slice(2);
const opts = { out: "", allowIncomplete: false, noCsp: false, quarantineStale: false };

for (let i = 0; i < argv.length; i += 1) {
  const a = argv[i];
  if (a === "--help" || a === "-h") {
    console.log("Usage: node build.mjs [--out <dir>] [--allow-incomplete] [--quarantine-stale] [--no-csp]");
    process.exit(0);
  } else if (a === "--allow-incomplete") opts.allowIncomplete = true;
  else if (a === "--quarantine-stale") opts.quarantineStale = true;
  else if (a === "--no-csp") opts.noCsp = true;
  else if (a === "--out") {
    opts.out = argv[i + 1] || "";
    if (!opts.out) usage("--out needs a directory");
    i += 1;
  } else if (a.startsWith("--out=")) opts.out = a.slice(6);
  else usage(`unknown option ${a}`);
}

function usage(message) {
  console.error(`build: ${message}`);
  process.exit(1);
}

const outDir = resolve(dir, opts.out || "release");
const DEMO_FIXTURE_DIR = "examples/apex-widgets-fy2026";
const DEMO_SKIP_DIRS = new Set(["__pycache__", ".pytest_cache", ".mypy_cache", ".ruff_cache", "node_modules"]);
const DEMO_SKIP_FILES = [/^~\$/, /\.tmp$/i, /\.bak$/i, /\.bak-/i, /\.swp$/i, /^\.DS_Store$/i, /^Thumbs\.db$/i];

function walkDemoFixture(abs, base = abs, out = []) {
  let names;
  try {
    names = readdirSync(abs);
  } catch {
    return out;
  }
  for (const name of names) {
    if (DEMO_SKIP_FILES.some((rx) => rx.test(name))) continue;
    const full = join(abs, name);
    let st;
    try {
      st = lstatSync(full);
    } catch {
      continue;
    }
    if (st.isSymbolicLink()) continue;
    if (st.isDirectory()) {
      if (DEMO_SKIP_DIRS.has(name)) continue;
      walkDemoFixture(full, base, out);
    } else if (st.isFile()) {
      out.push(relative(base, full).split(sep).join("/"));
    }
  }
  return out;
}

const REQUIRED = [
  ["index.html", "the app shell"],
  ["app.js", "the UI"],
  ["boot.js", "the boot loader"],
  ["catalog.js", "the section catalogue"],
  ["catalog-sections.js", "the extended section catalogue"],
  ["wp-templates.js", "working-paper templates"],
  ["area-calculators.js", "audit area calculators"],
  ["ui-routes.js", "the UI route map"],
  ["ui-kit.js", "the shared interface behaviour"],
  ["file-records.js", "the whole-file records and letters"],
  ["workbook.js", "the working papers on screen"],
  ["styles.css", "the layout"],
  ["theme.css", "the look"],
  ["fonts/stix-two-text.woff2", "the paper typeface"],
  ["fonts/stix-two-text-italic.woff2", "the paper typeface, italic"],
  ["fonts/sofia-sans-semi-condensed.woff2", "the control typeface"],
  ["fonts/stix-two-text-OFL.txt", "the paper typeface licence"],
  ["fonts/sofia-sans-semi-condensed-OFL.txt", "the control typeface licence"],
  ["eaf-logo.png", "the brand mark"],
  ["server.mjs", "the local API server"],
  ["tools/startup.mjs", "the start-up helper"],
  ["tools/find-python.mjs", "the search for Python"],
  ["tools/agent-hub.mjs", "the live agent hub"],
  ["tools/mcp-server.mjs", "the MCP server"],
  ["tools/area-bridge.mjs", "the Node area bridge"],
  ["tools/eaf-cli.mjs", "the CLI"],
  ["engine/audit_engine.py", "the audit engine"],
  ["engine/amounts.py", "the amount reader"],
  ["engine/wp_export.py", "the working-paper exporter"],
  ["engine/wp_layout.py", "the working-paper layout"],
  ["engine/wp_schedules.py", "the schedule exporter"],
  ["engine/standards.py", "the standards and country rules"],
  ["engine/file_records.py", "the whole-file record checks"],
  ["engine/file_papers.py", "the planning and completion papers"],
  ["engine/letters.py", "the letter and report drafts"],
  ["engine/docx_writer.py", "the Word writer"],
  ["engine/workflow.py", "the 10-phase workflow state machine"],
  ["README.md", "the README"],
  ["LICENSE", "the license"],
  ["COMMERCIAL-LICENSE.md", "the commercial licensing notice"],
  ["package.json", "package metadata"],
  ["pyproject.toml", "Python project metadata"],
  ["requirements.txt", "Python dependencies"],
  ["CHANGELOG.md", "the release notes"],
  ["SECURITY.md", "the security policy"],
  ["CONTRIBUTING.md", "the contribution guide"],
  ["CODE_OF_CONDUCT.md", "the code of conduct"],
  [".mcp.json.example", "the MCP client example"],
  ["AGENTS.md", "the agent playbook"],
  ["CLAUDE.md", "the Claude playbook"],
  ["workspace.example.json", "the workspace example"],
  ["Start-External-Auditor-Framework.cmd", "the Windows launcher"],
  ["eaf.cmd", "the Windows CLI launcher"],
  ["start.sh", "the POSIX launcher"],
  ["eaf", "the POSIX CLI launcher"],
  ["docs/agent-setup.md", "the agent setup guide"],
  ["docs/standards.md", "the sources for the audit content"],
  ["docs/assets/home.png", "the Home screenshot"],
  ["docs/assets/workpapers.png", "the Workpapers screenshot"],
  ["examples/apex-widgets-fy2026", "the synthetic demo fixture"],
  ["examples/apex-widgets-fy2026/fixture-manifest.json", "the synthetic demo fixture manifest"],
  ["examples/apex-widgets-fy2026/trial-balance.csv", "the synthetic demo trial balance"],
  ["examples/apex-widgets-fy2026/general-ledger.csv", "the synthetic demo general ledger"],
  ["examples/apex-widgets-fy2026/prior-trial-balance.csv", "the synthetic demo prior trial balance"],
  ["examples/apex-widgets-fy2026/fixed-asset-register.csv", "the synthetic demo fixed asset register"],
  ["examples/apex-widgets-fy2026/evidence/bank-statement-summary-2026-12.txt", "the synthetic demo bank statement evidence"],
  ["examples/apex-widgets-fy2026/evidence/GL-802-delivery-note.txt", "the synthetic demo delivery note evidence"],
  ["examples/apex-widgets-fy2026/evidence/GL-802-invoice.txt", "the synthetic demo invoice evidence"],
  ["examples/apex-widgets-fy2026/evidence/GL-806-invoice.txt", "the synthetic demo invoice evidence"],
  ["examples/apex-widgets-fy2026/evidence/INV-2026-1042-sales-invoice.txt", "the synthetic demo sales invoice evidence"],
];

if (existsSync(join(dir, "server.mjs"))) {
  const serverSource = readFileSync(join(dir, "server.mjs"), "utf8");
  for (const match of serverSource.matchAll(/from\s+["'](\.\/[^"']+)["']/g)) {
    const rel = match[1].replace(/^\.\//, "").split(sep).join("/");
    if (!REQUIRED.some(([r]) => r === rel)) REQUIRED.push([rel, "imported by server.mjs"]);
  }
}
for (const rel of walkDemoFixture(join(dir, DEMO_FIXTURE_DIR))) {
  const fixturePath = `${DEMO_FIXTURE_DIR}/${rel}`;
  if (!REQUIRED.some(([r]) => r === fixturePath)) REQUIRED.push([fixturePath, "the synthetic demo fixture"]);
}

const missing = REQUIRED.filter(([rel]) => !existsSync(join(dir, rel)));

const DATA_ARTEFACTS = [
  "engine/live.ndjson",
  "engine/agent-events.ndjson",
  "engine/release-history.jsonl",
  "engine/workspace.lock",
  "engine/engagement-ids.json",
  "data",
  "demo-data",
  "release",
  "tests",
  "audit.log",
  "standards",
];
const ENGINE_SKIP_DIRS = new Set(["__pycache__", ".pytest_cache", ".mypy_cache", ".ruff_cache"]);
const ENGINE_SKIP_PATTERNS = [/\.bak$/i, /\.bak-/i, /\.pyc$/i];

const REMOTE_ASSET = /(?:src|href)\s*=\s*["']https?:\/\//i;
const sha256 = (buf) => createHash("sha256").update(buf).digest("hex");

function fmt(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(2)} MB`;
}

function walk(abs, base = abs, out = []) {
  for (const name of readdirSync(abs)) {
    const full = join(abs, name);
    const st = statSync(full);
    if (st.isDirectory()) walk(full, base, out);
    else out.push(relative(base, full).split(sep).join("/"));
  }
  return out;
}

function pythonVersion() {
  try {
    return execFileSync(resolvePython(), ["-c", "import sys;print(sys.version.split()[0])"], {
      encoding: "utf8",
      windowsHide: true,
      timeout: 10000,
    }).trim();
  } catch {
    return "not found";
  }
}

const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  "connect-src 'self'",
  "worker-src 'self' blob:",
  "frame-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'self'",
].join("; ");

function injectCsp(html) {
  if (opts.noCsp) return { html, reason: "--no-csp" };
  if (/http-equiv=["']Content-Security-Policy["']/i.test(html)) {
    return { html, reason: "already present" };
  }
  const match = html.match(/<meta\s+charset=[^>]*>/i) || html.match(/<head[^>]*>/i);
  if (!match) return { html, reason: "no anchor tag found" };
  const tag = `<meta http-equiv="Content-Security-Policy" content="${CSP}" />`;
  return { html: html.replace(match[0], `${match[0]}\n  ${tag}`), reason: "injected" };
}

function neutralSnapshot() {
  const body = {
    syncedAt: null,
    syncedIso: null,
    workspaceRoot: "",
    preferences: {},
    engagements: [],
    syncIssues: [],
    buildNote: "Neutral placeholder written by build.mjs. No client data ships in the release.",
  };
  return `/* External Auditor Framework - offline snapshot placeholder (no client data). */\nwindow.EAF_DISK_SNAPSHOT = ${JSON.stringify(body, null, 2)};\n`;
}

const written = [];
const notes = {
  standards: "optional BYO PDFs live in <dataRoot>/_standards/ and never ship in the release",
};

function emit(relPath, data) {
  const dest = join(outDir, relPath);
  mkdirSync(dirname(dest), { recursive: true });
  const buf = Buffer.isBuffer(data) ? data : Buffer.from(String(data), "utf8");
  writeFileSync(dest, buf);
  written.push({ path: relPath, bytes: buf.length, sha256: sha256(buf) });
  return buf.length;
}

function emitCopy(relPath) {
  const src = join(dir, relPath);
  const dest = join(outDir, relPath);
  mkdirSync(dirname(dest), { recursive: true });
  copyFileSync(src, dest);
  const buf = readFileSync(dest);
  written.push({ path: relPath, bytes: buf.length, sha256: sha256(buf) });
  return buf.length;
}

function buildRelease() {
  const html = readFileSync(join(dir, "index.html"), "utf8").replace(/^\uFEFF/, "");
  const csp = injectCsp(html);
  notes.csp = csp.reason;
  emit("index.html", csp.html);
  emitCopy("app.js");
  emitCopy("boot.js");
  emitCopy("catalog.js");
  emitCopy("catalog-sections.js");
  emitCopy("wp-templates.js");
  emitCopy("area-calculators.js");
  emitCopy("ui-routes.js");
  emitCopy("ui-kit.js");
  emitCopy("file-records.js");
  emitCopy("workbook.js");
  emitCopy("styles.css");
  emitCopy("theme.css");
  for (const [file] of REQUIRED) if (file.startsWith("fonts/")) emitCopy(file);
  emitCopy("eaf-logo.png");
  emit("disk-snapshot.js", neutralSnapshot());
  emitCopy("server.mjs");

  for (const name of readdirSync(join(dir, "tools"))) {
    if (name === "scan-rules.json") continue;
    if (!/\.(mjs|js|json)$/i.test(name)) continue;
    emitCopy(`tools/${name}`);
  }
  for (const file of [
    "Start-External-Auditor-Framework.cmd",
    "eaf.cmd",
    "start.sh",
    "eaf",
    "workspace.example.json",
    "README.md",
    "LICENSE",
    "COMMERCIAL-LICENSE.md",
    "package.json",
    "pyproject.toml",
    "requirements.txt",
    "CHANGELOG.md",
    "SECURITY.md",
    "CONTRIBUTING.md",
    "CODE_OF_CONDUCT.md",
    ".mcp.json.example",
    "AGENTS.md",
    "CLAUDE.md",
    "docs/agent-setup.md",
    "docs/standards.md",
    "docs/assets/home.png",
    "docs/assets/workpapers.png",
  ]) {
    emitCopy(file);
  }
  for (const rel of walkDemoFixture(join(dir, DEMO_FIXTURE_DIR))) {
    emitCopy(`${DEMO_FIXTURE_DIR}/${rel}`);
  }
  emitCopy("build.mjs");

  const engineRoot = join(dir, "engine");
  if (existsSync(engineRoot)) {
    for (const rel of walk(engineRoot, dir)) {
      const parts = rel.split("/");
      if (parts.some((p) => ENGINE_SKIP_DIRS.has(p))) continue;
      if (ENGINE_SKIP_PATTERNS.some((rx) => rx.test(rel))) continue;
      if (DATA_ARTEFACTS.includes(rel)) continue;
      if (/^engine\/test_.*\.py$/.test(rel)) continue;
      if (!/\.(py|json|txt|md)$/i.test(rel)) continue;
      emitCopy(rel);
    }
  }
}

const complete = missing.length === 0;
if (!complete && !opts.allowIncomplete) {
  console.error("build: the release is missing required files:\n");
  for (const [rel, why] of missing) console.error(`    ${rel}   (${why})`);
  process.exit(2);
}

buildRelease();

const expected = new Set(written.map((w) => w.path).concat(["manifest.json"]));
let existing = existsSync(outDir) ? walk(outDir, outDir) : [];
const stale = existing.filter((rel) => !expected.has(rel));

if (opts.quarantineStale && stale.length) {
  const archive = join(dir, "_build-archive", new Date().toISOString().replace(/[:.]/g, "-").slice(0, 19));
  for (const rel of stale) {
    const from = join(outDir, rel);
    const to = join(archive, rel);
    mkdirSync(dirname(to), { recursive: true });
    renameSync(from, to);
  }
  existing = walk(outDir, outDir);
}

const violations = [];
const remoteRefs = [];
for (const rel of existing.length ? existing : written.map((w) => w.path)) {
  if (rel === "manifest.json" || /\.(png|jpe?g|gif|ico|woff2?)$/i.test(rel)) continue;
  const text = readFileSync(join(outDir, rel), "latin1");
  if (/\.(html|css)$/i.test(rel) && REMOTE_ASSET.test(text)) remoteRefs.push(rel);
  if (/^(data|release|tests|standards)\//i.test(rel) || /^audit\.log$/i.test(rel)) {
    violations.push(`${rel} :: non-shippable artefact inside release folder`);
  }
  if (/\.pdf$/i.test(rel)) {
    violations.push(`${rel} :: PDF binary must not ship inside release folder`);
  }
}

const buildId = sha256(written.map((w) => `${w.path}:${w.sha256}`).sort().join("\n")).slice(0, 16);
const totalBytes = written.reduce((n, w) => n + w.bytes, 0);

const manifest = {
  app: "external-auditor-framework",
  version: "2.0.0",
  schema: 1,
  buildId,
  builtAt: formatStamp(),
  complete,
  missing: missing.map(([rel]) => rel),
  node: process.version,
  python: pythonVersion(),
  transforms: notes,
  totals: { files: written.length, bytes: totalBytes },
  excluded: DATA_ARTEFACTS,
  scan: { pass: violations.length === 0 && remoteRefs.length === 0, failed: violations, remoteAssetRefs: remoteRefs },
  files: written.slice().sort((a, b) => a.path.localeCompare(b.path)),
};
writeFileSync(join(outDir, "manifest.json"), `${JSON.stringify(manifest, null, 2)}\n`, "utf8");

console.log(`External Auditor Framework 2.0.0 release -> ${outDir}`);
console.log(`  build ${buildId}${complete ? "" : "   *** INCOMPLETE BUILD ***"}`);
console.log(`  files: ${written.length} (${fmt(totalBytes)}), manifest.json written`);
if (remoteRefs.length || violations.length) {
  for (const r of remoteRefs) console.error(`  remote asset ref: ${r}`);
  for (const v of violations) console.error(`  violation: ${v}`);
  process.exit(3);
}
process.exit(0);
