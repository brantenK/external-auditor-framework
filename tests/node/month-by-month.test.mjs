import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";

const source = fs.readFileSync(new URL("../../app.js", import.meta.url), "utf8").replace(/\r\n/g, "\n");
function take(name) {
  const start = source.indexOf(`  function ${name}(`);
  assert.ok(start > 0, name);
  return source.slice(start, source.indexOf("\n  }\n", start) + 5);
}
const api = {};
vm.runInNewContext(`let monthlyAccount = "5000";
  const wpNum = (value) => Number(value) || 0;
  const CAT = { SECTIONS: [{ code: "700", areaId: "A18", type: "IS" }, { code: "720", areaId: "A19", type: "IS" }, { code: "750", areaId: "A20", type: "IS" }, { code: "420", areaId: "A07", type: "BS" }] };
  ${["wpNormalizeAccountKey", "monthsFromLedger", "yearLabel"].map(take).join("\n")}
  Object.assign(api, { monthsFromLedger, yearLabel });`, { api });

const section = (code, ...accounts) => ({ code, leadSheet: { accounts: accounts.map((account) => ({ code: account })) } });
const line = (date, accountCode, debit, credit) => ({ date, accountCode, debit, credit });

test("the ledger is spread over the file's own twelve months, with income and costs both positive", () => {
  const eng = {
    yearEnd: "2027-02-28",
    sections: [section("700", "4000"), section("720", "5000"), section("750", "6000"), section("420", "1000")],
    glLines: [line("2026-03-01", "4000", 0, 100), line("2027-02-28", "4000", 10, 60), line("2026-03-15", "5000", 40, 0), line("2026-12-01", "6000", 7, 0),
      line("2026-03-01", "1000", 100, 0), line("2027-03-01", "4000", 0, 999)],
  };
  const { months, accounts, outside } = api.monthsFromLedger(eng);
  assert.equal(months.length, 12);
  assert.equal(months[0].key, "2026-03");
  assert.equal(months[11].key, "2027-02");
  assert.deepEqual([months[0].revenue, months[0].cost, months[0].chosen], [100, 40, 40]);
  assert.equal(months[11].revenue, 50);
  assert.equal(months[9].expense, 7);
  assert.equal(outside, 1, "a posting after the year end is counted, not hidden");
  assert.equal(accounts.map((account) => account.code).join(), "4000,5000,6000");
});

test("column headings follow the file's own year", () => {
  assert.equal(api.yearLabel({ fy: "2027" }), "FY2027");
  assert.equal(api.yearLabel({ yearEnd: "2027-02-28" }, -1), "FY2026");
  assert.equal(api.yearLabel({}, -1), "Prior year");
  assert.doesNotMatch(source, />FY20\d\d</, "no heading names a fixed year");
});
