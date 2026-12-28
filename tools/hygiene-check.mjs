#!/usr/bin/env node
/**
 * Zero-tolerance repository hygiene scanner for External Auditor Framework.
 *
 * Scans a directory (default: repo root) for forbidden firm/client/personal
 * references, training provenance markers, copyrighted PDF binaries/blobs,
 * local filesystem paths, private keys, and API tokens.
 *
 * Usage:
 *   node tools/hygiene-check.mjs
 *   node tools/hygiene-check.mjs --dir <path>
 *   node tools/hygiene-check.mjs --dir <path> --json
 */

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const SELF_PATH = path.resolve(fileURLToPath(import.meta.url));
const DEFAULT_ROOT = path.resolve(path.dirname(SELF_PATH), "..");

function samePath(a, b) {
  const ra = path.resolve(a);
  const rb = path.resolve(b);
  return process.platform === "win32" ? ra.toLowerCase() === rb.toLowerCase() : ra === rb;
}

const SKIP_DIRS = new Set([".git", "node_modules", "__pycache__", ".superpowers"]);

// The public GitHub handle is a permitted identity reference. Replace
// the exact case-sensitive handle token before rules run so repository URLs
// pass, while a personal email using the handle (handle@domain) still fails.
const PUBLIC_HANDLE_TOKEN = /\bbrantenK\b(?!@)/g;

// The official company and commercial-licensing contact strings are also
// permitted. Only these exact phrases/domains are neutralised (the company
// name optionally followed by "(Pty) Ltd", and the company domain, optionally
// prefixed with "info@"), so any other personal reference still fails.
const PUBLIC_COMPANY_TOKENS = [
  /\bBranten Solutions(?: \(Pty\) Ltd)?(?![\w-])/gi,
  /(?<![\w.-])(?:info@)?brantensolutions\.co\.za(?![\w-]|\.\w)/gi,
];

// Permit only the exact public M8ven listing URLs used by the README badge.
const PUBLIC_M8VEN_URLS = [
  /(?<![\w./:@%?=&-])https:\/\/m8ven\.ai\/badge\/mcp\/brantenk-external-auditor-framework-f68d7w\?v=68131847ab71c00817e72d5cef6c45f4(?![\w/?#&=%.@:-])/g,
  /(?<![\w./:@%?=&-])https:\/\/m8ven\.ai\/mcp\/brantenk-external-auditor-framework-f68d7w\?s=readme(?![\w/?#&=%.@:-])/g,
];

function neutralizePublicIdentity(line, rel) {
  let scanLine = line;
  if (rel === "README.md") {
    for (const url of PUBLIC_M8VEN_URLS) {
      scanLine = scanLine.replace(url, "https://m8ven.ai/public-listing");
    }
  }
  scanLine = scanLine.replace(PUBLIC_HANDLE_TOKEN, "public-handle");
  for (const token of PUBLIC_COMPANY_TOKENS) {
    scanLine = scanLine.replace(token, "public-company");
  }
  return scanLine;
}

const BINARY_EXTS = new Set([
  ".png", ".jpg", ".jpeg", ".gif", ".webp", ".ico", ".bmp", ".svgz",
  ".zip", ".gz", ".tar", ".7z", ".rar",
  ".xlsx", ".xlsm", ".xls", ".docx", ".doc", ".pptx", ".ppt",
  ".woff", ".woff2", ".ttf", ".otf", ".eot",
  ".exe", ".dll", ".so", ".dylib", ".pyc", ".pyo", ".sqlite", ".db",
]);

const CODE_OR_DATA_EXTS = new Set([".js", ".mjs", ".cjs", ".json"]);

const TEXT_RULES = [
  { id: "legacy-brand-zano", regex: /zano/i, label: "Forbidden legacy brand reference (zano)" },
  { id: "firm-ref-genesis", regex: /genesis/i, label: "Forbidden firm reference (genesis)" },
  { id: "loc-roodepoort", regex: /roodepoort/i, label: "Forbidden location reference (roodepoort)" },
  { id: "person-branten", regex: /branten/i, label: "Forbidden personal reference (branten)" },
  { id: "person-gundo", regex: /gundo/i, label: "Forbidden personal reference (gundo)" },
  { id: "person-konyana", regex: /konyana/i, label: "Forbidden personal reference (konyana)" },
  { id: "initials-bk", regex: /\bbk\b/i, label: "Forbidden personal initials (BK)" },
  { id: "legacy-bot-openmausbot", regex: /openmausbot/i, label: "Forbidden legacy bot reference (openmausbot)" },
  { id: "legacy-bot-mausbot", regex: /mausbot/i, label: "Forbidden legacy bot reference (mausbot)" },
  { id: "client-saimm", regex: /saimm/i, label: "Forbidden client reference (SAIMM)" },
  { id: "client-sai", regex: /southern african institute/i, label: "Forbidden client reference (Southern African Institute)" },
  { id: "client-aop", regex: /advance on point/i, label: "Forbidden client reference (Advance On Point)" },
  { id: "client-herrmann", regex: /herrmann/i, label: "Forbidden client reference (Herrmann)" },
  { id: "client-twg", regex: /\btwg\b/i, label: "Forbidden client reference (TWG)" },
  { id: "client-workshop-garage", regex: /workshop garage/i, label: "Forbidden client reference (Workshop Garage)" },
  { id: "client-cream-magenta", regex: /cream magenta/i, label: "Forbidden client reference (Cream Magenta)" },
  { id: "training-ref", regex: /trainingRef/i, label: "Forbidden training marker (trainingRef)" },
  { id: "training-code", regex: /trainingCode/i, label: "Forbidden training marker (trainingCode)" },
  { id: "training-sep-fn", regex: /separateCatalogueAndTrainingRefs/i, label: "Forbidden training helper (separateCatalogueAndTrainingRefs)" },
  { id: "sampling-legacy", regex: /key_plus_genesis/i, label: "Forbidden legacy sampling method (key_plus_genesis)" },
  { id: "annexure-c", regex: /annexure\s+c/i, label: "Forbidden training schedule label (Annexure C)" },
  { id: "ifrs-pdf-b64-const", regex: /IFRS_SMES_PDF_BASE64/i, label: "Forbidden embedded PDF constant (IFRS_SMES_PDF_BASE64)" },
  { id: "win-user-path", regex: /[A-Za-z]:\\{1,2}Users\\{1,2}/i, label: "Hardcoded Windows user path" },
  { id: "mac-user-path", regex: /\/Users\//, label: "Hardcoded macOS user path" },
  { id: "private-key", regex: /-----BEGIN (?:[A-Z0-9 ]+ )?PRIVATE KEY-----/, label: "Private key material detected" },
  { id: "api-key-openai", regex: /\bsk-[A-Za-z0-9_-]{20,}\b/, label: "Possible API key (sk-*)" },
  { id: "api-key-google", regex: /\bAIza[0-9A-Za-z_-]{30,}\b/, label: "Possible Google API key (AIza*)" },
  { id: "api-key-github", regex: /\b(?:ghp|gho|ghu|ghs|ghr)_[0-9A-Za-z]{30,}\b/, label: "Possible GitHub token" },
  { id: "api-key-aws", regex: /\bAKIA[0-9A-Z]{16}\b/, label: "Possible AWS access key ID" },
  { id: "api-key-slack", regex: /\bxox[baprs]-[0-9A-Za-z-]{10,}\b/, label: "Possible Slack token" },
];

const PDF_BASE64_REGEX = /JVBERi0x/;

function parseArgs(argv) {
  let rootDir = DEFAULT_ROOT;
  let jsonOut = false;
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--dir" && argv[i + 1]) {
      rootDir = path.resolve(argv[i + 1]);
      i += 1;
    } else if (arg.startsWith("--dir=")) {
      rootDir = path.resolve(arg.slice("--dir=".length));
    } else if (arg === "--json") {
      jsonOut = true;
    } else if (arg === "--help" || arg === "-h") {
      console.log("Usage: node tools/hygiene-check.mjs [--dir <path>] [--json]");
      process.exit(0);
    }
  }
  return { rootDir, jsonOut };
}

function walkFiles(dir, out = []) {
  let entries;
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return out;
  }
  for (const entry of entries) {
    if (SKIP_DIRS.has(entry.name)) continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      walkFiles(full, out);
    } else if (entry.isFile()) {
      out.push(full);
    }
  }
  return out;
}

function looksBinary(buf) {
  const sampleLen = Math.min(buf.length, 4096);
  for (let i = 0; i < sampleLen; i += 1) {
    if (buf[i] === 0) return true;
  }
  return false;
}

function scanDirectory(rootDir) {
  const violations = [];
  const files = walkFiles(rootDir);
  let scannedCount = 0;

  for (const filePath of files) {
    const resolved = path.resolve(filePath);
    if (samePath(resolved, SELF_PATH)) continue;

    const rel = path.relative(rootDir, resolved).replace(/\\/g, "/");
    const lowerRel = rel.toLowerCase();
    const baseName = path.basename(lowerRel);
    const ext = path.extname(lowerRel);
    const pathSegments = lowerRel.split("/");
    scannedCount += 1;

    // 1. Forbidden PDF files (any ifrs-for-smes.pdf anywhere, or any .pdf inside standards/)
    if (baseName === "ifrs-for-smes.pdf") {
      violations.push({ file: rel, line: 0, rule: "forbidden-ifrs-pdf", label: "Forbidden copyrighted PDF binary (ifrs-for-smes.pdf)" });
      continue;
    }
    if (ext === ".pdf" && (pathSegments.includes("standards") || pathSegments.includes("_standards"))) {
      violations.push({ file: rel, line: 0, rule: "forbidden-standards-pdf", label: "Forbidden PDF binary inside standards directory" });
      continue;
    }
    if (ext === ".pdf" || BINARY_EXTS.has(ext)) {
      continue;
    }

    let buf;
    try {
      buf = fs.readFileSync(resolved);
    } catch (err) {
      violations.push({ file: rel, line: 0, rule: "read-error", label: `Unable to read file: ${err.message}` });
      continue;
    }
    if (looksBinary(buf)) continue;

    const content = buf.toString("utf8");
    const lines = content.split(/\r?\n/);

    for (let i = 0; i < lines.length; i += 1) {
      const line = lines[i];
      const scanLine = neutralizePublicIdentity(line, rel);
      for (const rule of TEXT_RULES) {
        if (rule.regex.test(scanLine)) {
          violations.push({
            file: rel,
            line: i + 1,
            rule: rule.id,
            label: rule.label,
            snippet: line.trim().slice(0, 120),
          });
        }
      }
      if (CODE_OR_DATA_EXTS.has(ext) && PDF_BASE64_REGEX.test(line)) {
        violations.push({
          file: rel,
          line: i + 1,
          rule: "embedded-pdf-base64",
          label: "Embedded Base64 PDF blob (JVBERi0x) detected in code/data file",
          snippet: line.trim().slice(0, 120),
        });
      }
    }
  }

  return { rootDir, scannedCount, violations };
}

const { rootDir, jsonOut } = parseArgs(process.argv.slice(2));
if (!fs.existsSync(rootDir)) {
  console.error(`Directory not found: ${rootDir}`);
  process.exit(1);
}

const result = scanDirectory(rootDir);

if (jsonOut) {
  console.log(JSON.stringify(result, null, 2));
} else if (result.violations.length === 0) {
  console.log(`HYGIENE PASS: scanned ${result.scannedCount} files in ${result.rootDir} — 0 violations.`);
} else {
  console.error(`HYGIENE FAIL: ${result.violations.length} violation(s) found across ${result.scannedCount} files in ${result.rootDir}:`);
  for (const v of result.violations) {
    const loc = v.line > 0 ? `${v.file}:${v.line}` : v.file;
    console.error(`  - [${v.rule}] ${loc} — ${v.label}`);
  }
}

process.exit(result.violations.length === 0 ? 0 : 1);
