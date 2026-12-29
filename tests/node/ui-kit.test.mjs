import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const window = {};
vm.runInNewContext(fs.readFileSync(path.join(ROOT, "ui-kit.js"), "utf8"), { window });
const { merge3 } = window.EAF_UI_KIT;
const plain = (value) => JSON.parse(JSON.stringify(value));

test("edits to different fields of the same record are both kept", () => {
  const base = { mandate: "", users: "", risks: [] };
  const merged = plain(merge3(base, { ...base, mandate: "Companies Act" }, { ...base, users: "The bank" }));
  assert.deepEqual(merged, { value: { mandate: "Companies Act", users: "The bank", risks: [] }, conflicts: [] });
});

test("edits to different rows of the same list are both kept", () => {
  const base = [{ id: "R1", text: "a" }, { id: "R2", text: "b" }];
  const mine = [{ id: "R1", text: "mine" }, { id: "R2", text: "b" }, { id: "R3", text: "added here" }];
  const theirs = [{ id: "R1", text: "a" }, { id: "R2", text: "theirs" }, { id: "R4", text: "added there" }];
  const merged = plain(merge3(base, mine, theirs));
  assert.deepEqual(merged.conflicts, []);
  assert.deepEqual(merged.value.map((row) => row.text).sort(), ["added here", "added there", "mine", "theirs"]);
});

test("a row deleted on one side and left alone on the other stays deleted", () => {
  const base = [{ id: "R1", text: "a" }, { id: "R2", text: "b" }];
  assert.deepEqual(plain(merge3(base, [base[0]], base).value), [base[0]]);
  assert.deepEqual(plain(merge3(base, base, [base[1]]).value), [base[1]]);
});

test("the same field changed differently on both sides is reported, never picked silently", () => {
  const merged = plain(merge3({ om: "100" }, { om: "200" }, { om: "300" }));
  assert.deepEqual(merged.conflicts, ["om"]);
  const deleted = plain(merge3([{ id: "R1", t: "a" }], [{ id: "R1", t: "edited" }], []));
  assert.equal(deleted.conflicts.length, 1);
});

test("a list whose rows have no unique name is reported instead of being mixed", () => {
  assert.equal(merge3(["a"], ["a", "b"], ["a", "c"]).conflicts.length, 1);
});
