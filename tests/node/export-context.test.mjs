import test from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";
import { buildExportContext, sectionLib } from "../../tools/area-bridge.mjs";
import { resolvePython, runEngine } from "../../tools/cli-engine.mjs";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const appSource = fs.readFileSync(path.join(REPO_ROOT, "app.js"), "utf8");

test("the exporter gets a title, a reference and the work asked for on every catalogue schedule", () => {
  let count = 0;
  for (const area of sectionLib.AREAS) {
    const schedules = Object.fromEntries(area.schedules.map((s) => [s.ref, { ref: s.ref }]));
    const context = buildExportContext({ sections: [{ code: area.leadRef || area.areaId, areaId: area.areaId, leadSheet: { schedules } }] }, area.leadRef || area.areaId);
    assert.equal(context.title, area.title);
    for (const ref of Object.keys(schedules)) {
      const info = context.schedules[ref];
      assert.ok(info && info.title && info.prompt && info.internationalRef, `${ref} has no catalogue entry in the export`);
      count += 1;
    }
  }
  assert.equal(count, 131);
});

test("the calculator result is worked out from the figures on file and not read from an old save", () => {
  const schedule = { rows: [{ bank: "Main", "TB balance": 100, "Bank statement": 90 }], calculatorResult: { status: "Agreed" } };
  const context = buildExportContext({ sections: [{ code: "420", areaId: "A07", leadSheet: { schedules: { "420.20": schedule } } }] }, "420");
  assert.notEqual(context.schedules["420.20"].result.status, "Agreed");
});

test("the file's own indirect tax rate is used for vouching, and the catalogue's when none is set", () => {
  assert.equal(buildExportContext({ indirectTaxRate: 20, sections: [] }, "750").taxRate, 0.2);
  assert.equal(buildExportContext({ indirectTaxRate: 0, sections: [] }, "750").taxRate, 0);
  assert.equal(buildExportContext({ sections: [] }, "750").taxRate, 0.15);
});

test("eaf export wp-xlsx writes the schedules with their catalogue titles", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "eaf-export-context-"));
  try {
    const cli = (...args) => {
      const res = spawnSync(process.execPath, [path.join(REPO_ROOT, "tools", "eaf-cli.mjs"), "--data", root, "--json", ...args], { encoding: "utf8", cwd: REPO_ROOT, timeout: 60000 });
      assert.equal(res.status, 0, res.stdout + res.stderr);
      return JSON.parse(res.stdout);
    };
    cli("demo", "init");
    const folder = fs.readdirSync(root).find((name) => fs.existsSync(path.join(root, name, "ENGAGEMENT.md")));
    const engagement = runEngine(root, ["read-engagement", "--folder", folder]).data;
    const sections = [...(engagement.sections || []), {
      code: "430", areaId: "A05", name: "Trade and other receivables", mode: "lead", scoped: true, assertions: [], procedures: [],
      leadSheet: { accounts: [], schedules: { "430.20": { ref: "430.20", status: "Complete", rows: [{ customer: "Fictional Retail Ltd", total: 4321.5 }], conclusion: "Ageing agreed." } } },
    }];
    const saved = runEngine(root, ["apply-app-command"], { input: { id: "CMD-export-context-1", action: "sync", folder, engagementId: engagement.id, revision: engagement.revision, changes: { sections } } });
    assert.ok(saved.ok, saved.message);
    const out = path.join(root, "430.xlsx");
    cli("--engagement", folder, "export", "wp-xlsx", "--section", "430", "--out", out);
    const dump = spawnSync(resolvePython(), ["-c", "import sys,openpyxl;b=openpyxl.load_workbook(sys.argv[1]);print(b.sheetnames);[print(c.value) for w in b for r in w.iter_rows() for c in r if c.value is not None]", out], { encoding: "utf8", env: { ...process.env, PYTHONIOENCODING: "utf-8" } });
    const title = sectionLib.AREAS.find((a) => a.areaId === "A05").schedules.find((s) => s.ref === "430.20").title;
    for (const text of ["430.20", title, "Fictional Retail Ltd", "4321.5", "Ageing agreed.", "BS-30"]) assert.ok(dump.stdout.includes(text), `${text} missing from the workbook`);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("the lead sheet on screen shows a recorded sign-off and never one that no longer stands", () => {
  const start = appSource.indexOf("function wpSignoffText(");
  const sandbox = {};
  vm.runInNewContext(`${appSource.slice(start, appSource.indexOf("function wpHeader(", start))}; this.text = wpSignoffText;`, sandbox);
  const reviewed = { requestedBy: "Sipho Senior", actor: "Senior reviewer", date: "2027-02-03 10:00 SAST", revision: "r1" };
  assert.equal(sandbox.text({ revision: "r1", review: { reviewed } }, "reviewed"), "Sipho Senior, 2027-02-03");
  assert.equal(sandbox.text({ revision: "r1", review: { reviewed } }, "final"), "");
  assert.equal(sandbox.text({ revision: "r2", review: { reviewed } }, "reviewed"), "");
  assert.equal(sandbox.text({ revision: "r1", reviewStale: true, review: { reviewed } }, "reviewed"), "");
});
