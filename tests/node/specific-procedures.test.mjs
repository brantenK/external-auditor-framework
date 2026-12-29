import assert from "node:assert/strict";
import { test } from "node:test";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { buildExportContext, catalog, sectionLib } from "../../tools/area-bridge.mjs";
import { runEngine } from "../../tools/cli-engine.mjs";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");

const plain = (value) => JSON.parse(JSON.stringify(value));
const assertionsFor = (sec) => catalog.ASSERTIONS_BY_TYPE[sec.type].map((a) => a.id);
const papersOf = (sec) => {
  const area = sectionLib.AREAS.find((a) => a.areaId === sec.areaId);
  return new Set(area ? area.schedules.map((s) => s.ref) : catalog.LEAD_SHEETS[sec.code].workingPapers.map((w) => w.ref));
};

test("every area has procedures of its own for each assertion, recorded on a schedule that exists", () => {
  for (const sec of catalog.SECTIONS) {
    const list = plain(catalog.getProceduresForSection(sec.code, assertionsFor(sec), { yearEnd: "2026-12-31" }));
    for (const id of assertionsFor(sec)) assert.ok(list.some((p) => p.assertionId === id), `${sec.code} ${id}`);
    for (const p of list.filter((row) => row.assertionId !== "_lead")) {
      assert.doesNotMatch(p.text, /^Perform substantive audit procedures/, `${sec.code} ${p.ref} is generic`);
      assert.ok(papersOf(sec).has(p.schedule), `${sec.code} ${p.ref} names ${p.schedule}`);
    }
    assert.equal(new Set(list.map((p) => p.id)).size, list.length, `${sec.code} ids`);
    assert.equal(new Set(list.map((p) => p.text)).size, list.length, `${sec.code} wording`);
  }
});

test("each rewritten area answers every risk listed for it", () => {
  assert.equal(Object.keys(catalog.AREA_RISKS).length, 21);
  for (const [code, risks] of Object.entries(plain(catalog.AREA_RISKS))) {
    const sec = catalog.SECTIONS.find((s) => s.code === code);
    const used = new Set(catalog.getProceduresForSection(code, assertionsFor(sec), { yearEnd: "2027-12-31" }).map((p) => p.risk));
    for (const risk of Object.values(risks)) assert.ok(used.has(risk), `${code}: ${risk}`);
    for (const p of catalog.getProceduresForSection(code, assertionsFor(sec))) if (p.assertionId !== "_lead") assert.ok(p.risk, `${code} ${p.ref}`);
  }
});

test("every section keeps the three lead steps, and papers that cover the whole file gain three of their own", () => {
  const lead = (code) => catalog.getProceduresForSection(code, []).map((p) => p.text).join(" ");
  for (const sec of catalog.SECTIONS) {
    assert.match(lead(sec.code), /^Obtain the CY Trial Balance and General Ledger; .* Perform analytical review \(CY vs PY movement .* Cast and cross-cast all client schedules/, sec.code);
    assert.equal(/List the reports, registers, minutes/.test(lead(sec.code)), sec.mode === "file-wide", sec.code);
  }
});

test("the procedures an area always had stay in it, ahead of the ones added since", () => {
  for (const [code, byAssertion] of Object.entries(plain(catalog.PROCEDURES_LIBRARY))) {
    const sec = catalog.SECTIONS.find((s) => s.code === code || s.casewareRef === code || s.areaId === code);
    if (!sec) continue;
    const list = plain(catalog.getProceduresForSection(sec.code, assertionsFor(sec), { yearEnd: "2026-12-31" }));
    for (const [id, texts] of Object.entries(byAssertion)) {
      assert.deepEqual(list.filter((p) => p.assertionId === id).slice(0, texts.length).map((p) => p.text), texts, `${code} ${id}`);
    }
  }
});

test("the period decides which edition of the fraud and going concern standards applies", () => {
  const cases = [
    [{ yearEnd: "2026-12-31" }, "2026-01-01", false],
    [{ yearEnd: "2027-11-30" }, "2026-12-01", false],
    [{ yearEnd: "2027-12-14" }, "2026-12-15", true],
    [{ yearEnd: "2027-12-31" }, "2027-01-01", true],
    [{ yearEnd: "2027-02-28" }, "2026-03-01", false],
    [{ yearEnd: "2028-02-29" }, "2027-03-01", true],
    [{ yearEnd: "2027/12/31" }, "2027-01-01", true],
    [{ yearEnd: "2027-06-30", planning: { periodStart: "2027-01-01" } }, "2027-01-01", true],
    [{ yearEnd: "2026-12-31", planning: { revisedStandardsAdoptedEarly: true } }, "2026-01-01", true],
    [{ yearEnd: "" }, "", false],
  ];
  for (const [eng, start, revised] of cases) {
    assert.equal(catalog.periodStart(eng), start, JSON.stringify(eng));
    assert.equal(catalog.revisedStandardsApply(eng), revised, JSON.stringify(eng));
  }
  assert.deepEqual(plain(catalog.standardsForEngagement(["ISA 560", "ISA 570", "ISA 240"], { yearEnd: "2026-12-31" })), ["ISA 560", "ISA 570 (Revised)", "ISA 240"]);
  assert.deepEqual(plain(catalog.standardsForEngagement(["ISA 570", "ISA 240"], { yearEnd: "2027-12-31" })), ["ISA 570 (Revised 2024)", "ISA 240 (Revised)"]);

  const text = (yearEnd) => catalog.getProceduresForSection("A22", ["occurrence", "presentation"], { yearEnd }).map((p) => p.text).join(" ");
  assert.match(text("2026-12-31"), /twelve months from the date of the financial statements/);
  assert.doesNotMatch(text("2026-12-31"), /are approved/);
  assert.match(text("2027-12-31"), /twelve months from the date the financial statements are approved/);
  assert.match(text("2027-12-31"), /every report now carries/);
  assert.equal(catalog.getProceduresForSection("A20", ["occurrence"], { yearEnd: "2027-12-31" }).length, catalog.getProceduresForSection("A20", ["occurrence"], { yearEnd: "2026-12-31" }).length + 2);
});

const generic = (code, name, id, label, ref, extra = {}) => ({
  id: `${code}-${id}-1`, ref, assertionId: id, assertionLabel: label, active: true, status: "Planned", naReason: "", custom: false,
  text: `Perform substantive audit procedures to test ${label} for ${name}, documenting source row references and verifiable evidence.`, ...extra,
});

test("a section in progress gains the new procedures and keeps all its work", () => {
  const section = {
    code: "A23", assertions: ["existence", "rights", "valuation"],
    procedures: [
      generic("A23", "Inventory", "existence", "Existence", "E1", { status: "Tested", evidenceRef: "EV-9", result: "Counted 40 lines" }),
      generic("A23", "Inventory", "rights", "Rights & Obligations", "R&O2"),
      generic("A23", "Inventory", "valuation", "Accuracy, Valuation & Allocation", "AVA3"),
      { id: "c1", ref: "C1", assertionId: "existence", text: "Look at the cold store.", status: "Planned", active: true, custom: true },
      { id: "e1", ref: "X1", assertionId: "rights", text: "My own wording for consignment stock.", status: "Planned", active: true, custom: false },
    ],
  };
  const before = plain(section);
  const engagement = { yearEnd: "2026-12-31", planning: { risks: [{ section: "A23", procedureRef: "AVA3" }] } };
  const { procedures, added, replaced } = plain(catalog.updateProcedures(section, engagement));
  assert.deepEqual(plain(section), before, "the section passed in is not changed");
  assert.deepEqual(procedures[0], before.procedures[0], "tested work is untouched, even on old wording");
  assert.deepEqual(procedures.slice(2, 5), before.procedures.slice(2), "a procedure named in the risk register, and the auditor's own, stay");
  assert.deepEqual(replaced, ["R&O2"]);
  assert.equal(procedures[1].active, false);
  assert.match(procedures[1].naReason, /Replaced/);
  assert.ok(added.length >= 6);
  for (const key of ["id", "ref"]) assert.equal(new Set(procedures.map((p) => p[key])).size, procedures.length, key);
  const again = plain(catalog.updateProcedures({ ...section, procedures }, engagement));
  assert.deepEqual([again.added, again.replaced], [[], []], "running it twice adds nothing");
  assert.deepEqual(again.procedures, procedures);
});

test("a lead step reworded for a while goes back to its own wording, and one already done isn't asked for twice", () => {
  const assertions = ["existence"];
  const current = plain(catalog.getProceduresForSection("420", assertions, { yearEnd: "2026-12-31" }));
  const old = current.map((p) => (p.ref === "L3"
    ? { ...p, text: "Add up the client's schedules and this section's papers, down and across. Agree their totals to the lead sheet and follow up any difference." } : p));
  const done = old.map((p) => (p.ref === "L3" ? { ...p, status: "Tested", evidenceRef: "EV-1" } : p));
  const untouched = plain(catalog.updateProcedures({ code: "420", assertions, procedures: old }, { yearEnd: "2026-12-31" }));
  assert.deepEqual(untouched.replaced, ["L3"]);
  assert.equal(untouched.added.length, 1);
  const kept = plain(catalog.updateProcedures({ code: "420", assertions, procedures: done }, { yearEnd: "2026-12-31" }));
  assert.deepEqual([kept.added, kept.replaced], [[], []]);
  assert.deepEqual(kept.procedures, done);
});

test("next year's file moves to the wording for its own period", () => {
  const assertions = ["occurrence", "presentation"];
  const old = plain(catalog.getProceduresForSection("A22", assertions, { yearEnd: "2026-12-31" })).map((p) => ({ ...p, status: "Pending" }));
  const { procedures, added, replaced } = plain(catalog.updateProcedures({ code: "A22", assertions, procedures: old }, { yearEnd: "2027-12-31" }));
  assert.equal(replaced.length, 2);
  assert.equal(added.length, 3);
  assert.equal(procedures.filter((p) => p.active && /date of the financial statements/.test(p.text)).length, 0);
});

test("changing the assertions in the section wizard never drops or duplicates a procedure", () => {
  const procedures = [generic("A23", "Inventory", "existence", "Existence", "E1", { status: "Tested", evidenceRef: "EV-9" })];
  const result = plain(catalog.updateProcedures({ code: "A23", assertions: ["existence", "rights"], procedures }, {}, { addOnly: true })).procedures;
  assert.deepEqual(result[0], plain(procedures[0]));
  assert.equal(result.filter((p) => p.assertionId === "existence").length, 1, "an assertion that has a procedure is left alone");
  assert.equal(result.filter((p) => p.assertionId === "rights").length, 1);
});

test("the exported paper names the edition of the standard for the period", () => {
  const refs = (yearEnd) => buildExportContext({ yearEnd, sections: [{ code: "A22", areaId: "A22" }] }, "A22").isaRefs;
  assert.deepEqual(refs("2026-12-31"), ["ISA 560", "ISA 570 (Revised)"]);
  assert.deepEqual(refs("2027-12-31"), ["ISA 560", "ISA 570 (Revised 2024)"]);
});

test("eaf section procedures updates a saved file", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "eaf-procedures-"));
  try {
    const cli = (...args) => {
      const res = spawnSync(process.execPath, [path.join(REPO_ROOT, "tools", "eaf-cli.mjs"), "--data", root, "--json", ...args], { encoding: "utf8", cwd: REPO_ROOT, timeout: 60000 });
      assert.equal(res.status, 0, res.stdout + res.stderr);
      return JSON.parse(res.stdout);
    };
    cli("new", "--client", "Synthetic Stock Ltd", "--short", "Stock", "--fy", "2026", "--year-end", "2026-12-31");
    const folder = fs.readdirSync(root).find((name) => fs.existsSync(path.join(root, name, "ENGAGEMENT.md")));
    const read = () => runEngine(root, ["read-engagement", "--folder", folder]).data;
    const engagement = read();
    const sections = [{ code: "A23", areaId: "A23", name: "Inventory", mode: "template", scoped: true, assertions: ["existence"], procedures: [generic("A23", "Inventory", "existence", "Existence", "E1")], leadSheet: { accounts: [], schedules: {} } }];
    const saved = runEngine(root, ["apply-app-command"], { input: { id: "CMD-procedures-1", action: "sync", folder, engagementId: engagement.id, revision: engagement.revision, changes: { sections } } });
    assert.ok(saved.ok, saved.message);
    assert.equal(cli("--engagement", folder, "section", "procedures").sections[0].replaced, 1);
    const after = read().sections[0].procedures;
    assert.equal(after.filter((p) => p.active && p.assertionId === "existence").length, 3);
    assert.deepEqual(cli("--engagement", folder, "section", "procedures").sections, []);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
