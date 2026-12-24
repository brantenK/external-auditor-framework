#!/usr/bin/env node
/**
 * External Auditor Framework backup, restore and verify.
 *
 *   node tools/backup.mjs backup <id|folder>            copy the engagement folder
 *   node tools/backup.mjs list                          list backups for the data root
 *   node tools/backup.mjs verify <backup-folder>        re-hash and compare
 *   node tools/backup.mjs restore <backup-folder> --to <new folder>
 *
 * Node 22, zero npm dependencies.
 */
import {
  copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync,
} from "node:fs";
import { createHash } from "node:crypto";
import { basename, dirname, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

import { formatStamp, resolveWorkspace } from "./cli-workspace.mjs";

const installDir = dirname(dirname(fileURLToPath(import.meta.url)));
const argv = process.argv.slice(2);

function usage(code = 1) {
  console.log(`Usage:
  node tools/backup.mjs backup <id|folder> [--data <dir>] [--json]
  node tools/backup.mjs list [--data <dir>] [--json]
  node tools/backup.mjs verify <backup-folder> [--json]
  node tools/backup.mjs restore <backup-folder> --to <new folder> [--data <dir>] [--dry-run] [--json]`);
  process.exit(code);
}
function takeFlag(name) {
  const i = argv.indexOf(name);
  if (i < 0) return null;
  const value = argv[i + 1];
  if (!value || value.startsWith("--")) fail(1, `${name} needs a value`);
  argv.splice(i, 2);
  return value;
}
function fail(code, message) {
  console.error(`backup: ${message}`);
  process.exit(code);
}
function stampFolder(date = new Date()) {
  return date.toISOString().replace("T", "-").replace(/[:.]/g, "").slice(0, 15);
}
function sha256(file) {
  return createHash("sha256").update(readFileSync(file)).digest("hex");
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

const dataFlag = takeFlag("--data") || takeFlag("--root");
const asJson = argv.includes("--json");
if (asJson) argv.splice(argv.indexOf("--json"), 1);
const dryRun = argv.includes("--dry-run");
if (dryRun) argv.splice(argv.indexOf("--dry-run"), 1);

const workspace = resolveWorkspace({ root: dataFlag || undefined, installDir });
const dataRoot = workspace.dataRoot;
const backupsRoot = join(dataRoot, "_archived", "backups");

function findEngagement(token) {
  if (!token) fail(1, "name an engagement id or folder");
  const direct = resolve(dataRoot, token);
  if (existsSync(direct) && statSync(direct).isDirectory() && basename(direct) === token) return direct;
  const indexFile = join(dataRoot, "engagements-index.json");
  if (existsSync(indexFile)) {
    try {
      const index = JSON.parse(readFileSync(indexFile, "utf8").replace(/^\uFEFF/, ""));
      const hit = (index.engagements || []).find((e) => e.id === token || e.folderName === token);
      if (hit && hit.folderName) {
        const folder = join(dataRoot, hit.folderName);
        if (existsSync(folder)) return folder;
      }
    } catch {
      /* handled by doctor */
    }
  }
  return null;
}

const [command, ...rest] = argv;
if (!command || command === "--help" || command === "-h") usage(command ? 0 : 1);

if (command === "backup") {
  const folder = findEngagement(rest[0]);
  if (!folder) fail(5, `no engagement folder named "${rest[0] || ""}" under ${dataRoot}`);
  const folderName = basename(folder);
  const all = walk(folder);
  const skipped = all.filter((rel) => basename(rel).startsWith("~$"));
  const files = all.filter((rel) => !skipped.includes(rel));

  const stampBase = stampFolder();
  let target = join(backupsRoot, stampBase, folderName);
  let n = 2;
  while (existsSync(dirname(target))) {
    target = join(backupsRoot, `${stampBase}-${n}`, folderName);
    n += 1;
  }
  const manifest = {
    app: "external-auditor-framework",
    kind: "engagement-backup",
    folderName,
    engagementId: "",
    revision: "",
    createdAt: formatStamp(),
    source: folder,
    dataRoot,
    files: [],
    skipped,
    totalBytes: 0,
    tool: "tools/backup.mjs",
  };
  const engFile = join(folder, "engagement.json");
  if (existsSync(engFile)) {
    try {
      const eng = JSON.parse(readFileSync(engFile, "utf8").replace(/^\uFEFF/, ""));
      manifest.engagementId = eng.id || "";
      manifest.revision = eng.revision || "";
    } catch {
      /* continue */
    }
  }
  for (const rel of files) {
    const dest = join(target, rel);
    mkdirSync(dirname(dest), { recursive: true });
    copyFileSync(join(folder, rel), dest);
    manifest.files.push({ path: rel, bytes: statSync(dest).size, sha256: sha256(dest) });
  }
  manifest.totalBytes = manifest.files.reduce((sum, f) => sum + f.bytes, 0);
  writeFileSync(join(dirname(target), "backup.json"), `${JSON.stringify(manifest, null, 2)}\n`, "utf8");

  if (asJson) {
    process.stdout.write(`${JSON.stringify({ ok: true, backup: dirname(target), files: manifest.files.length, bytes: manifest.totalBytes, skipped })}\n`);
  } else {
    console.log(`Backup complete: ${folderName} -> ${dirname(target)} (${manifest.files.length} files, ${manifest.totalBytes} bytes)`);
  }
  process.exit(0);
}

if (command === "list") {
  if (!existsSync(backupsRoot)) {
    if (asJson) process.stdout.write(`${JSON.stringify({ ok: true, backupsRoot, backups: [] })}\n`);
    else console.log(`No backups yet under ${backupsRoot}`);
    process.exit(0);
  }
  const entries = [];
  for (const stamp of readdirSync(backupsRoot).sort().reverse()) {
    const manifestFile = join(backupsRoot, stamp, "backup.json");
    if (!existsSync(manifestFile)) continue;
    try {
      const m = JSON.parse(readFileSync(manifestFile, "utf8").replace(/^\uFEFF/, ""));
      entries.push({
        backup: join(backupsRoot, stamp),
        folderName: m.folderName,
        revision: m.revision,
        createdAt: m.createdAt,
        files: (m.files || []).length,
        bytes: m.totalBytes,
        skipped: (m.skipped || []).length,
      });
    } catch {
      /* skip unreadable */
    }
  }
  if (asJson) process.stdout.write(`${JSON.stringify({ ok: true, backupsRoot, backups: entries })}\n`);
  else if (!entries.length) console.log(`No readable backups under ${backupsRoot}`);
  else {
    for (const e of entries) {
      console.log(`${e.createdAt}  ${e.folderName}  ${e.files} files  ${e.bytes} bytes  ${e.backup}`);
    }
  }
  process.exit(0);
}

if (command === "verify") {
  const folder = rest[0] ? resolve(rest[0]) : "";
  const manifestFile = existsSync(join(folder, "backup.json"))
    ? join(folder, "backup.json")
    : join(dirname(folder), "backup.json");
  if (!existsSync(manifestFile)) fail(5, `no backup.json in ${folder} or its parent`);
  const m = JSON.parse(readFileSync(manifestFile, "utf8").replace(/^\uFEFF/, ""));
  const base = dirname(manifestFile);
  const problems = [];
  for (const f of m.files || []) {
    const abs = join(base, m.folderName, f.path);
    if (!existsSync(abs)) { problems.push(`missing: ${f.path}`); continue; }
    if (sha256(abs) !== f.sha256) problems.push(`changed: ${f.path}`);
  }
  const extra = walk(join(base, m.folderName)).filter((rel) => !(m.files || []).some((f) => f.path === rel));
  for (const rel of extra) problems.push(`unexpected: ${rel}`);
  if (asJson) process.stdout.write(`${JSON.stringify({ ok: problems.length === 0, manifest: manifestFile, checked: (m.files || []).length, problems })}\n`);
  else {
    console.log(`Verify ${problems.length ? "FAILED" : "passed"} — ${(m.files || []).length} file(s)`);
    for (const p of problems) console.log(`  ${p}`);
  }
  process.exit(problems.length ? 3 : 0);
}

if (command === "restore") {
  const backupFolder = rest[0] ? resolve(rest[0]) : "";
  const to = takeFlag("--to");
  if (!backupFolder) fail(1, "name the backup folder to restore");
  const manifestFile = existsSync(join(backupFolder, "backup.json"))
    ? join(backupFolder, "backup.json")
    : join(dirname(backupFolder), "backup.json");
  if (!existsSync(manifestFile)) fail(5, `no backup.json in ${backupFolder} or its parent`);
  const m = JSON.parse(readFileSync(manifestFile, "utf8").replace(/^\uFEFF/, ""));
  const source = join(dirname(manifestFile), m.folderName);
  if (!existsSync(source)) fail(5, `backup files missing: ${source}`);
  if (!to) fail(1, "restore needs --to <new folder name>");
  const targetName = basename(String(to).replace(/[\\/]+$/, ""));
  const target = resolve(dataRoot, targetName);
  if (existsSync(target)) fail(2, `"${targetName}" already exists under ${dataRoot}.`);
  if (dryRun) {
    console.log(`Dry run — would copy ${(m.files || []).length} file(s) from ${source} to ${target}`);
    process.exit(0);
  }
  for (const f of m.files || []) {
    const dest = join(target, f.path);
    mkdirSync(dirname(dest), { recursive: true });
    copyFileSync(join(source, f.path), dest);
  }
  writeFileSync(join(target, "restore.json"), `${JSON.stringify({
    app: "external-auditor-framework",
    kind: "engagement-restore",
    restoredAt: formatStamp(),
    backup: dirname(manifestFile),
    folderName: m.folderName,
    restoredTo: targetName,
    files: (m.files || []).length,
  }, null, 2)}\n`, "utf8");
  console.log(`Restore complete: ${targetName} (${(m.files || []).length} files)`);
  process.exit(0);
}

usage();
