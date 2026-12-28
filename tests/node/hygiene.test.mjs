import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const HYGIENE = path.join(REPO_ROOT, "tools", "hygiene-check.mjs");

function runHygiene(targetDir, extraArgs = []) {
  return spawnSync(process.execPath, [HYGIENE, "--dir", targetDir, ...extraArgs], {
    encoding: "utf8",
    cwd: REPO_ROOT,
  });
}

test("hygiene-check passes cleanly on external-auditor-framework", () => {
  const res = runHygiene(REPO_ROOT, ["--json"]);
  assert.equal(res.status, 0, `expected exit 0, got ${res.status}: ${res.stdout}\n${res.stderr}`);
  const payload = JSON.parse(res.stdout);
  assert.equal(payload.violations.length, 0, `unexpected violations: ${JSON.stringify(payload.violations)}`);
  assert.ok(payload.scannedCount > 40, `expected >40 scanned files, got ${payload.scannedCount}`);
});

test("hygiene-check fails on planted forbidden tokens and standards PDF", () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "eaf-hygiene-test-"));
  try {
    const firm = ["Gen", "esis"].join("");
    const tr = ["train", "ingRef"].join("");
    const cli = ["SAI", "MM"].join("");
    const person = ["bran", "ten"].join("");
    const winPath = ["C:\\", "Us", "ers\\alice\\secret.txt"].join("");
    const pdfB64 = ["JVBE", "Ri0xLjQK"].join("");

    fs.writeFileSync(path.join(tmp, "a.js"), `const firm = '${firm} Advisory';\n`, "utf8");
    fs.writeFileSync(path.join(tmp, "b.js"), `const x = { ${tr}: '66.1' };\n`, "utf8");
    fs.writeFileSync(path.join(tmp, "c.txt"), `Client: ${cli} annual review\n`, "utf8");
    fs.writeFileSync(path.join(tmp, "d.txt"), `Owner: ${person}\n`, "utf8");
    fs.writeFileSync(path.join(tmp, "e.txt"), `Path: ${winPath}\n`, "utf8");
    fs.mkdirSync(path.join(tmp, "standards"), { recursive: true });
    fs.writeFileSync(path.join(tmp, "standards", "dummy.pdf"), "%PDF-1.4\n", "utf8");
    fs.writeFileSync(path.join(tmp, "f.json"), JSON.stringify({ blob: pdfB64 }), "utf8");

    const res = runHygiene(tmp, ["--json"]);
    assert.equal(res.status, 1, `expected exit 1, got ${res.status}: ${res.stdout}`);
    const payload = JSON.parse(res.stdout);
    const rules = new Set(payload.violations.map((v) => v.rule));
    assert.ok(rules.has("firm-ref-" + firm.toLowerCase()), "missed firm rule");
    assert.ok(rules.has("training-ref"), "missed training rule");
    assert.ok(rules.has("client-" + cli.toLowerCase()), "missed client rule");
    assert.ok(rules.has("person-" + person), "missed person rule");
    assert.ok(rules.has("win-user-path"), "missed win user path rule");
    assert.ok(rules.has("forbidden-standards-pdf"), "missed standards/*.pdf");
    assert.ok(rules.has("embedded-pdf-base64"), "missed embedded base64 PDF");
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("hygiene-check allows the public GitHub handle while rejecting personal identity variants", () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "eaf-hygiene-handle-"));
  try {
    const handle = ["bran", "ten", "K"].join("");
    const first = ["bran", "ten"].join("");
    const surname = ["kon", "yana"].join("");
    fs.writeFileSync(
      path.join(tmp, "README.md"),
      `Repository: https://github.com/${handle}/external-auditor-framework\nOwner: ${handle}\n`,
      "utf8",
    );
    const okRes = runHygiene(tmp, ["--json"]);
    assert.equal(okRes.status, 0, `public handle should be allowed: ${okRes.stdout}\n${okRes.stderr}`);
    const okPayload = JSON.parse(okRes.stdout);
    assert.equal(okPayload.violations.length, 0, `unexpected violations: ${JSON.stringify(okPayload.violations)}`);

    fs.writeFileSync(
      path.join(tmp, "personal.txt"),
      `Owner: ${first} ${surname}\nEmail: ${first.toLowerCase()}.${surname.toLowerCase()}@example.com\n`,
      "utf8",
    );
    const badRes = runHygiene(tmp, ["--json"]);
    assert.equal(badRes.status, 1, "personal full name/email must fail");
    const badRules = new Set(JSON.parse(badRes.stdout).violations.map((v) => v.rule));
    assert.ok(badRules.has("person-" + first), "missed first-name rule");
    assert.ok(badRules.has("person-" + surname.toLowerCase()), "missed surname rule");

    fs.rmSync(path.join(tmp, "personal.txt"));
    fs.writeFileSync(path.join(tmp, "email.txt"), `Email: ${handle}@example.com\n`, "utf8");
    const emailRes = runHygiene(tmp, ["--json"]);
    assert.equal(emailRes.status, 1, "personal email using the handle must fail");
    const emailRules = new Set(JSON.parse(emailRes.stdout).violations.map((v) => v.rule));
    assert.ok(emailRules.has("person-" + first), "missed personal email rule");
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("hygiene-check skips the local .superpowers workspace but still scans other files", () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "eaf-hygiene-superpowers-"));
  try {
    const person = ["bran", "ten"].join("");
    const scratch = path.join(tmp, ".superpowers", "sdd", "scratch.md");
    fs.mkdirSync(path.dirname(scratch), { recursive: true });
    fs.writeFileSync(scratch, `Owner: ${person}\n`, "utf8");
    const okRes = runHygiene(tmp, ["--json"]);
    assert.equal(okRes.status, 0, `ignored scratch directory should pass: ${okRes.stdout}\n${okRes.stderr}`);
    const okPayload = JSON.parse(okRes.stdout);
    assert.equal(okPayload.violations.length, 0, `unexpected violations: ${JSON.stringify(okPayload.violations)}`);

    fs.writeFileSync(path.join(tmp, "tracked.txt"), `Owner: ${person}\n`, "utf8");
    const badRes = runHygiene(tmp, ["--json"]);
    assert.equal(badRes.status, 1, "tracked files outside .superpowers must still be scanned");
    const violations = JSON.parse(badRes.stdout).violations;
    assert.ok(violations.some((v) => v.file === "tracked.txt"), "missed forbidden token in tracked file");
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("hygiene-check catches ifrs-for-smes.pdf anywhere but allows docs mention", () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "eaf-hygiene-pdf-"));
  try {
    fs.writeFileSync(path.join(tmp, "README.md"), "Place your own copy of ifrs-for-smes.pdf in data/_standards/.\n", "utf8");
    const okRes = runHygiene(tmp, ["--json"]);
    assert.equal(okRes.status, 0, `docs text mention should be allowed: ${okRes.stdout}`);

    fs.writeFileSync(path.join(tmp, "ifrs-for-smes.pdf"), "%PDF-1.7\n", "utf8");
    const badRes = runHygiene(tmp, ["--json"]);
    assert.equal(badRes.status, 1, "actual ifrs-for-smes.pdf binary must fail");
    const payload = JSON.parse(badRes.stdout);
    assert.ok(payload.violations.some((v) => v.rule === "forbidden-ifrs-pdf"));
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("hygiene-check allows official Branten Solutions company and contact strings only", () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "eaf-hygiene-company-"));
  try {
    const first = ["bran", "ten"].join("");
    const cap = first[0].toUpperCase() + first.slice(1);
    fs.writeFileSync(
      path.join(tmp, "COMMERCIAL-LICENSE.md"),
      [
        `Licensor: ${cap} Solutions (Pty) Ltd`,
        `Contact ${cap} Solutions at info@${first}solutions.co.za`,
        `Website: https://${first}solutions.co.za`,
        `Domain: ${first}solutions.co.za.`,
        "",
      ].join("\n"),
      "utf8",
    );
    const okRes = runHygiene(tmp, ["--json"]);
    assert.equal(okRes.status, 0, `official company/contact strings should be allowed: ${okRes.stdout}\n${okRes.stderr}`);
    assert.equal(JSON.parse(okRes.stdout).violations.length, 0);

    const leaks = [
      `Owner: ${cap}`,
      `${cap} Solutionsperson`,
      `mail: ${first}@${first}solutions.co.za`,
      `site: not${first}solutions.co.za`,
      `site: ${first}solutions.co.za.example.com`,
    ];
    leaks.forEach((text, idx) => {
      const file = path.join(tmp, `leak${idx}.txt`);
      fs.writeFileSync(file, text + "\n", "utf8");
      const res = runHygiene(tmp, ["--json"]);
      assert.equal(res.status, 1, `personal reference must still fail: ${text}`);
      const hit = JSON.parse(res.stdout).violations.some((v) => v.file === `leak${idx}.txt` && v.rule === "person-" + first);
      assert.ok(hit, `missed personal reference: ${text}`);
      fs.rmSync(file);
    });
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("hygiene-check allows only the exact M8ven badge URLs in README.md", () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "eaf-hygiene-m8ven-"));
  try {
    const first = ["bran", "ten"].join("");
    const slug = first + "k-external-auditor-framework-f68d7w";
    const badge = "https://m8ven.ai/badge/mcp/" + slug + "?v=68131847ab71c00817e72d5cef6c45f4";
    const listing = "https://m8ven.ai/mcp/" + slug + "?s=readme";
    const markdown = "[![M8ven Score](" + badge + ")](" + listing + ")";
    const check = (file, text, expected) => {
      const target = path.join(tmp, file);
      fs.writeFileSync(target, text + "\n", "utf8");
      const res = runHygiene(tmp, ["--json"]);
      fs.rmSync(target);
      assert.equal(res.status, expected, text + "\n" + res.stdout + res.stderr);
    };
    check("README.md", markdown, 0);
    check("README.md", '<a href="' + listing + '"><img src="' + badge + '"></a>', 0);
    check("other.md", markdown, 1);
    for (const leak of [
      markdown + " " + first,
      badge + "0",
      listing + "&extra=1",
      "https://example.com/?redirect=" + listing,
      "https://m8ven.ai/mcp/" + slug,
      badge.replace("68131847ab71c00817e72d5cef6c45f4", "00000000000000000000000000000000"),
    ]) {
      check("README.md", leak, 1);
    }
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
