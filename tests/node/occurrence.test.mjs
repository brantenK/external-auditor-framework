import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";

const read = (name) => fs.readFileSync(new URL(`../../${name}`, import.meta.url), "utf8");
const cases = JSON.parse(read("tests/fixtures/occurrence-cases.json"));

function library() {
  const window = {};
  vm.runInNewContext(read("wp-templates.js"), { window });
  return Object.values(window).find((value) => value && value.occurrenceItems);
}

// test_complete_papers.py reads the same file, so the screen and the workbook cannot come to say different things.
test("the occurrence sheet marks each item and asks about what does not fit", () => {
  const lib = library();
  const items = lib.occurrenceItems(cases.lead, { taxRate: cases.taxRate, yearEnd: cases.yearEnd });
  const found = items.map((item) => ({
    id: item.row.id, marks: item.marks,
    gap: item.gap, open: item.open, proven: item.proven, difference: item.difference, result: item.result, queries: [...item.queries], tests: lib.occurrenceTests(item, { taxRate: cases.taxRate, company: cases.company }).map((row) => [row.test, row.file, row.document, row.result]),
  }));
  assert.deepEqual(JSON.parse(JSON.stringify(found)), cases.expected);
});

test("an answer or an exception settles a query, and a clean item is shown to have happened", () => {
  const lib = library();
  const lead = structuredClone(cases.lead);
  lead.classes[1].rows[3].work.answer = "Delivered in January and invoiced late.";
  const item = lib.occurrenceItems(lead, { taxRate: 0.15, yearEnd: cases.yearEnd }).find((one) => one.row.id === "r6");
  assert.equal(item.open, false);
  assert.equal(item.proven, true);
});

// test_complete_papers.py reads the same dates.
test("the year starts on the right day, also for a February year-end", () => {
  const lib = library();
  for (const [end, start] of Object.entries(JSON.parse(read("tests/fixtures/year-starts.json")))) {
    assert.deepEqual([...lib.occurrenceYear(end)], [start, end]);
  }
});
