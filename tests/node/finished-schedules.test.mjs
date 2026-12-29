import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { evaluateAreaSchedule, getScheduleSchema, listAuditAreas } from "../../tools/area-bridge.mjs";

const finished = JSON.parse(readFileSync(new URL("../fixtures/finished-schedules.json", import.meta.url), "utf8"));
const CONTEXT = { currency: "ZAR", currencySymbol: "R", yearEnd: "2026-12-31", engagement: { yearEnd: "2026-12-31", currency: "ZAR", materiality: { om: "160000", pm: "120000", ct: "8000" } } };
// Nothing in the fictional entity's year belongs on these.
const NOT_FILLED = ["305.70", "420.50", "IP.30", "FA.40"];

test("every standard schedule can be finished from the columns it offers", () => {
  const unfinished = [];
  for (const [ref, rows] of Object.entries(finished)) {
    const { fields } = getScheduleSchema(ref);
    const typed = rows.map((row) => {
      assert.equal(row.length, fields.length, `${ref} offers ${fields.join(", ")}`);
      return Object.fromEntries(fields.map((label, index) => [label, row[index]]));
    });
    const result = evaluateAreaSchedule(ref, { rows: typed, status: "COMPLETE", conclusion: "Done." }, CONTEXT);
    if (!["Agreed", "Recorded"].includes(result.status)) unfinished.push(`${ref} is ${result.status}: ${result.alerts.join(" ")}`);
  }
  assert.deepEqual(unfinished, []);
});

test("no schedule is left out of that check", () => {
  const refs = listAuditAreas().flatMap((area) => area.schedules.map((schedule) => schedule.ref));
  assert.deepEqual(Array.from(refs.filter((ref) => !finished[ref])).sort(), [...NOT_FILLED].sort());
});
