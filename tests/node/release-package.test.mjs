import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");

function parseJsonOutput(text) {
  const trimmed = String(text || "").trim();
  if (!trimmed) return null;
  try {
    return JSON.parse(trimmed);
  } catch {
    /* scan for a JSON block */
  }
  const lines = trimmed.split(/\r?\n/);
  for (let i = 0; i < lines.length; i += 1) {
    if (!lines[i].trim().startsWith("{")) continue;
    try {
      return JSON.parse(lines.slice(i).join("\n"));
    } catch {
      /* keep scanning */
    }
  }
  return null;
}

test("release build is self-contained and its bundled doctor and demo work", () => {
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), "eaf-release-build-"));
  const dataRoot = fs.mkdtempSync(path.join(os.tmpdir(), "eaf-release-data-"));
  try {
    const build = spawnSync(process.execPath, ["build.mjs", "--out", outDir], {
      cwd: REPO_ROOT,
      encoding: "utf8",
      timeout: 120000,
      windowsHide: true,
    });
    assert.equal(build.status, 0, `build failed:\n${build.stdout}\n${build.stderr}`);

    const manifestPath = path.join(outDir, "manifest.json");
    assert.ok(fs.existsSync(manifestPath), "manifest.json was not written");
    const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8"));
    assert.equal(manifest.complete, true, `manifest incomplete: ${JSON.stringify(manifest.missing)}`);
    assert.equal(manifest.scan?.pass, true, `manifest scan failed: ${JSON.stringify(manifest.scan)}`);
    assert.ok(typeof manifest.buildId === "string" && manifest.buildId.length > 0, "manifest buildId missing");

    const files = new Set((manifest.files || []).map((entry) => entry.path));
    const required = [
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
      "README.md",
      "LICENSE",
      "COMMERCIAL-LICENSE.md",
      "Start-External-Auditor-Framework.cmd",
      "eaf.cmd",
      "start.sh",
      "eaf",
      "eaf-logo.png",
      "docs/agent-setup.md",
      "docs/standards.md",
      "file-records.js",
      "workbook.js",
      "engine/letters.py",
      "engine/docx_writer.py",
      "engine/file_papers.py",
      "engine/file_records.py",
      "engine/standards.py",
      "docs/assets/home.png",
      "docs/assets/workpapers.png",
      "examples/apex-widgets-fy2026/fixture-manifest.json",
      "examples/apex-widgets-fy2026/trial-balance.csv",
      "examples/apex-widgets-fy2026/general-ledger.csv",
      "examples/apex-widgets-fy2026/prior-trial-balance.csv",
      "examples/apex-widgets-fy2026/fixed-asset-register.csv",
      "examples/apex-widgets-fy2026/evidence/bank-statement-summary-2026-12.txt",
      "examples/apex-widgets-fy2026/evidence/GL-802-delivery-note.txt",
      "examples/apex-widgets-fy2026/evidence/GL-802-invoice.txt",
      "examples/apex-widgets-fy2026/evidence/GL-806-invoice.txt",
      "examples/apex-widgets-fy2026/evidence/INV-2026-1042-sales-invoice.txt",
    ];
    for (const rel of required) {
      assert.ok(files.has(rel), `manifest missing bundle file: ${rel}`);
      assert.ok(fs.existsSync(path.join(outDir, rel)), `bundle is missing file on disk: ${rel}`);
    }

    for (const rel of files) {
      assert.doesNotMatch(rel, /^(tests|\.github|docs\/superpowers|data|demo-data|release|standards)\//, `non-shippable path shipped: ${rel}`);
      assert.doesNotMatch(rel, /\.pdf$/i, `PDF binary shipped: ${rel}`);
      assert.doesNotMatch(rel, /(^|\/)(__pycache__|\.pytest_cache)(\/|$)/, `cache shipped: ${rel}`);
      assert.doesNotMatch(rel, /^(engine\/)?(live\.ndjson|agent-events\.ndjson|audit\.log)$/, `runtime data shipped: ${rel}`);
    }

    const npmCommand = process.platform === "win32" ? "npm.cmd" : "npm";
    const doctor = spawnSync(npmCommand, ["run", "--silent", "doctor", "--", "--json", "--root", dataRoot], {
      cwd: outDir,
      encoding: "utf8",
      timeout: 120000,
      windowsHide: true,
      shell: process.platform === "win32",
    });
    assert.equal(doctor.status, 0, `npm run doctor failed from bundle:\n${doctor.stdout}\n${doctor.stderr}`);
    const doctorReport = parseJsonOutput(doctor.stdout);
    assert.ok(doctorReport, `doctor did not return JSON:\n${doctor.stdout}\n${doctor.stderr}`);
    assert.equal(doctorReport.ok, true, `doctor reported not ready: ${JSON.stringify(doctorReport.checks)}`);
    const releaseCheck = (doctorReport.checks || []).find((check) => check.id === "release.files");
    assert.equal(releaseCheck?.status, "pass", `doctor release.files failed: ${JSON.stringify(releaseCheck)}`);
    const normalise = (value) => {
      const resolved = fs.realpathSync(path.resolve(value));
      return process.platform === "win32" ? resolved.toLowerCase() : resolved;
    };
    assert.equal(normalise(doctorReport.releaseDir), normalise(outDir), "doctor did not resolve the bundle as its release directory");

    const cli = path.join(outDir, "tools", "eaf-cli.mjs");
    const demo = spawnSync(process.execPath, [cli, "demo", "init", "--root", dataRoot, "--json"], {
      cwd: outDir,
      encoding: "utf8",
      timeout: 180000,
      windowsHide: true,
    });
    assert.equal(demo.status, 0, `bundled demo init failed:\n${demo.stdout}\n${demo.stderr}`);
    const demoJson = parseJsonOutput(demo.stdout);
    assert.ok(demoJson && demoJson.ok === true, `demo init did not report ok:\n${demo.stdout}\n${demo.stderr}`);
    assert.ok(demoJson.folder, `demo init did not return an engagement folder: ${demo.stdout}`);
    const engagementFile = path.join(dataRoot, demoJson.folder, "engagement.json");
    assert.ok(fs.existsSync(engagementFile), `engagement.json missing under temp data root: ${engagementFile}`);
    const engagement = JSON.parse(fs.readFileSync(engagementFile, "utf8"));
    assert.match(String(engagement.clientName || ""), /Apex Widgets/i, "bundled demo did not create the fictional engagement");
    for (const kind of ["tb", "gl", "py"]) {
      assert.ok((demoJson.imported || []).includes(kind), `demo did not import bundled ${kind} fixture: ${JSON.stringify(demoJson.imported)}`);
    }
    assert.ok((demoJson.evidence || []).length >= 4, `demo did not copy bundled evidence: ${JSON.stringify(demoJson.evidence)}`);
  } finally {
    fs.rmSync(outDir, { recursive: true, force: true });
    fs.rmSync(dataRoot, { recursive: true, force: true });
  }
});
