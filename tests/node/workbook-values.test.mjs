// What somebody types in a cell, and a paper that is opened while a save is under way.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import { sameVersion } from "../../tools/command.mjs";

const window = {};
vm.runInNewContext(fs.readFileSync(new URL("../../workbook.js", import.meta.url), "utf8"), { window, globalThis: window });
const { readAmount } = window.EAF_WORKBOOK;

test("a cell takes an amount the way it is written here and elsewhere", () => {
  for (const [typed, value] of [["1234.56", 1234.56], ["1,234.56", 1234.56], ["1 234,56", 1234.56], ["1.234,56", 1234.56], ["12.345.678,90", 12345678.9],
    ["R 1.234,56", 1234.56], ["(1.234,56)", -1234.56], ["-1.234,56", -1234.56], ["1234,5", 1234.5], ["1,234", 1234], ["1,234,567", 1234567], ["11400", 11400], ["", ""]]) {
    assert.equal(readAmount(typed), value, typed);
  }
  for (const typed of ["12.34,56", "1.23,456.7", "1,23,4", "abc", "1.2.3"]) assert.equal(readAmount(typed), null, typed);
});

test("a paper opened during a save is made again, so it never mixes two versions", async () => {
  let saved = "r1";
  const built = [];
  const paper = await sameVersion(() => ({ revision: saved }), async (eng) => {
    built.push(eng.revision);
    saved = "r2"; // the save lands after the first reading
    return { revision: saved, from: eng.revision };
  });
  assert.deepEqual(built, ["r1", "r2"]);
  assert.equal(paper.from, "r2");
  let tries = 0;
  await sameVersion(() => ({ revision: "a" }), async () => { tries += 1; return { revision: "b" }; });
  assert.equal(tries, 4, "it doesn't go on for ever");
  assert.equal((await sameVersion(() => ({ revision: "a" }), async () => ({ error: "no such section" }))).error, "no such section");
});
