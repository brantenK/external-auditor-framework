// The published workspace is read again only when it was written since, and the ledger only when it changed.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { readLive, fullEngagement, withoutLedger } from "../../tools/command.mjs";

const py = (value) => JSON.stringify(value).replace(/^\{"kind":"(\w+)","engagement_id":"([^"]*)",/, '{"kind": "$1", "engagement_id": "$2", ')
  .replace(/"ledgerKey":"/, '"ledgerKey": "');
const row = (kind, id, payload, extra = {}) => py({ kind, engagement_id: id, ...extra, payload: JSON.stringify(payload) });

test("a ledger line joins its engagement and is kept until it changes", (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "eaf-live-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, "live.ndjson");
  const publish = (revision, key, debit) => {
    const next = path.join(dir, `next-${revision}.tmp`);
    fs.writeFileSync(next, [row("engagement", "ENG-1", { id: "ENG-1", folderName: "Karoo FY2026", revision, ledgerKey: key }),
      row("ledger", "ENG-1", [{ accountCode: "5000", debit }], { ledgerKey: key }), ""].join("\n"));
    fs.renameSync(next, file);
  };
  const [one, two] = ["a".repeat(64), "b".repeat(64)];
  assert.equal(readLive(file).present, false);
  publish("r1", one, 10);
  const first = readLive(file);
  assert.equal(first.engagements.get("ENG-1").glLines[0].debit, 10);
  assert.equal(readLive(file), first, "an unchanged file is not read twice");
  publish("r2", one, 10);
  const second = readLive(file);
  assert.equal(second.engagements.get("ENG-1").revision, "r2");
  assert.equal(second.engagements.get("ENG-1").glLines, first.engagements.get("ENG-1").glLines, "the same ledger is kept");
  publish("r3", two, 12);
  const third = fullEngagement(readLive(file), "ENG-1");
  assert.equal(third.glLines[0].debit, 12);
  assert.equal(withoutLedger(third, two).glLines, undefined);
  assert.equal(withoutLedger(third, one).glLines.length, 1);
  assert.equal(withoutLedger(third, two).ledgerKey, two);
});

test("a workspace published by an earlier version still opens", (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "eaf-live-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const file = path.join(dir, "live.ndjson");
  fs.writeFileSync(file, row("engagement", "ENG-1", { id: "ENG-1", revision: "r1", glLines: [{ debit: 5 }] }) + "\n");
  assert.equal(readLive(file).engagements.get("ENG-1").glLines[0].debit, 5);
  assert.match(withoutLedger(readLive(file).engagements.get("ENG-1")).ledgerKey, /^[0-9a-f]{24}$/);
});
