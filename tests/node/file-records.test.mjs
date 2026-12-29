import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { catalog, changedDecisions, buildFileContext, LETTER_KINDS, fileRecords } from "../../tools/area-bridge.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const python = (code, input) => JSON.parse(execFileSync(process.platform === "win32" ? "python" : "python3", ["-c", `import sys, json; sys.path.insert(0, "engine")\n${code}`],
  { cwd: ROOT, encoding: "utf8", input: JSON.stringify(input ?? null) }));
const plain = (value) => JSON.parse(JSON.stringify(value));

test("the app and the engine offer the same choices and letters", () => {
  const engine = python(`import file_records as f, letters, standards as s
print(json.dumps({"SIGNIFICANCE": f.SIGNIFICANCE, "REPORT_TYPES": f.REPORT_TYPES, "OTHER_INFORMATION_RESULTS": f.OTHER_INFORMATION_RESULTS, "TEST_RESULTS": f.TEST_RESULTS,
  "RI_CONCLUSIONS": f.RI_CONCLUSIONS, "RI_DECISIONS": s.RI_DECISIONS, "limbs": f.RI_LIMBS, "outcomes": list(s.RI_OUTCOMES), "letters": list(letters.KINDS), "za": sorted(letters.SOUTH_AFRICA_ONLY)}))`);
  for (const key of ["SIGNIFICANCE", "REPORT_TYPES", "OTHER_INFORMATION_RESULTS", "TEST_RESULTS", "RI_CONCLUSIONS", "RI_DECISIONS"]) assert.deepEqual(plain(fileRecords[key]), engine[key], key);
  assert.deepEqual(Object.keys(fileRecords.RI_LIMBS), engine.limbs);
  assert.deepEqual(Object.keys(fileRecords.RI_OUTCOMES), engine.outcomes);
  assert.deepEqual([...LETTER_KINDS].sort(), engine.letters.sort());
  assert.deepEqual(plain(fileRecords.LETTERS.filter((l) => l.perMatter).map((l) => l.kind)).sort(), engine.za);
});

test("the app and the engine agree on the period, the standards and the section 45 dates", () => {
  const engagements = ["2026-02-28", "2027-02-28", "2028-02-29", "2027-12-14", "2027-12-13", "2027-12-15", "2027-12-31", "2026-12-31", "2027-06-30", "", "bad"].flatMap((yearEnd) => [
    { yearEnd }, { yearEnd, planning: { periodStart: "2026-12-15" } }, { yearEnd, planning: { revisedStandardsAdoptedEarly: true } }]);
  const engine = python(`import standards as s
rows = json.load(sys.stdin)
print(json.dumps([[str(s.period_start(r) or ""), s.revised_standards_apply(r)] for r in rows]))`, engagements);
  engagements.forEach((eng, i) => {
    assert.equal(String(catalog.periodStart(eng) || ""), engine[i][0], JSON.stringify(eng));
    assert.equal(catalog.revisedStandardsApply(eng), engine[i][1], JSON.stringify(eng));
  });
  const days = ["2026-12-31", "2028-02-27", "2027-01-30"];
  assert.deepEqual(days.map((d) => [fileRecords.daysAfter(d, 3), fileRecords.daysAfter(d, 30)]), python(`import standards as s
print(json.dumps([[str(v) for v in s.ri_deadlines({"firstReportDate": d}).values()] for d in json.load(sys.stdin)]))`, days));
});

test("agents can prepare the facts but not the auditor's decisions", () => {
  const item = { id: "1", title: "Loan to a director", description: "x", decision: "Under consideration" };
  const before = { controlDeficiencies: [{ id: "D", title: "a", significance: "Significant", decidedBy: "P" }], reportableIrregularities: { items: [item] } };
  const change = (edit) => { const after = structuredClone(before); edit(after); return plain(changedDecisions("completion", before, after)); };
  assert.deepEqual(change((c) => { c.reportableIrregularities.items[0].description = "more facts"; c.controlDeficiencies[0].effect = "y"; }), []);
  assert.deepEqual(change((c) => { c.controlDeficiencies.push({ id: "E", title: "new", significance: "Undecided" }); }), []);
  assert.equal(change((c) => { c.reportableIrregularities.items[0].decision = "Not reportable"; }).length, 1);
  assert.equal(change((c) => { c.reportableIrregularities.conclusion = "No matter came to our attention"; }).length, 1);
  assert.equal(change((c) => { c.controlDeficiencies = []; }).length, 1, "removing a decided weakness removes the decision");
  assert.equal(change((c) => { c.otherInformation = { result: "Nothing to report" }; }).length, 1);
  assert.equal(changedDecisions("planning", {}, { walkthroughs: [{ id: "W", testResult: "Worked as designed" }] }).length, 1);
  assert.equal(changedDecisions("planning", {}, { walkthroughs: [{ id: "W", testPerformed: "Reperformed" }] }).length, 0);
});

test("the forms escape what was typed and show section 45 only for South Africa", () => {
  const nasty = '"><img src=x onerror=alert(1)>';
  const completion = { controlDeficiencies: [{ title: nasty }], reportableIrregularities: { items: [{ id: nasty, title: nasty, decision: "Reportable", firstReportDate: "2027-02-01" }] } };
  const za = fileRecords.completionCards({ jurisdictionProfile: "za" }, completion);
  assert.ok(!za.includes("<img"));
  assert.match(za, /irregularitiesCard/);
  assert.match(za, /2027-02-04/);
  assert.match(za, /2027-03-03/);
  assert.doesNotMatch(fileRecords.completionCards({ jurisdictionProfile: "uk" }, completion), /irregularitiesCard|section 45/i);
  assert.ok(!fileRecords.planningCards({}, { serviceOrganisations: [{ name: nasty }] }).includes("<img"));
  assert.ok(Array.isArray(buildFileContext().acceptance));
});
