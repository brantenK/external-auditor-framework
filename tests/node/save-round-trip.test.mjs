// Amounts go from the engine to the app and back. Python writes 11400.0 and JavaScript sends it back as 11400.
import test from "node:test";
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { fullEngagement, handleCommand, readLive } from "../../tools/command.mjs";
import { runEngine } from "../../tools/cli-engine.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");

test("a lead sheet the engine adjusted is sent back by the app, then typed on, and every save is taken", async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "eaf-round-trip-"));
  t.after(() => fs.rmSync(root, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }));
  const made = runEngine(root, ["init-engagement", "--client-name", "Karoo Supplies Ltd", "--short-name", "Karoo", "--fy", "2026", "--year-end", "2026-12-31"]);
  assert.ok(made.ok, made.message);
  const at = (...parts) => path.join(root, ...parts);
  const paths = { engineDir: path.join(ROOT, "engine"), dataRoot: root, appDir: at("_app"), syncDir: at("_sync"),
    liveFile: at("_engine", "live.ndjson"), auditLog: at("_engine", "audit.log") };
  assert.ok(runEngine(root, ["sync-all"]).ok);
  const id = [...readLive(paths.liveFile).engagements.keys()][0];
  const now = () => fullEngagement(readLive(paths.liveFile), id);
  const save = async (changes) => {
    const outcome = await handleCommand(paths, id, { role: "preparer", actor: "Test preparer", expectedRev: now().revision,
      command: { id: `CMD-${randomUUID()}`, action: "sync", changes: JSON.parse(JSON.stringify(changes)) } });
    assert.equal(outcome.status, 200, JSON.stringify(outcome.error));
  };
  const procedures = Array.from({ length: 12 }, (_, n) => ({ id: `P${n}`, description: "Agree the balance to the document. ".repeat(6), result: "" }));
  await save({
    sections: ["700", "750", "200"].map((code, n) => ({ code, name: `Section ${code}`, procedures,
      leadSheet: { totalCy: [10000, 5000, -15000][n], accounts: [{ code: `${n + 1}000`, name: `Account ${n + 1}`, cy: [10000, 5000, -15000][n] }] } })),
    journals: [{ id: "JNL-0001", type: "AUD", status: "Posted", amount: 1400, description: "Accrue the fee", assertion: "Completeness", owner: "Test preparer", drStmt: "P&L", crStmt: "BS", drAccount: "1000", crAccount: "3000", drAmount: 1400, crAmount: 1400, basis: "Accrue the fee", postingEvidenceRef: "Client posting 12" }],
  });
  const recorded = () => JSON.parse(fs.readFileSync(at(now().folderName, "ai-work-history.jsonl"), "utf8").trim().split("\n").at(-1)).appUpdate.sections;
  assert.match(fs.readFileSync(at(now().folderName, "ai-work-history.jsonl"), "utf8"), /"cy": 11400\.0/, "the engine wrote a whole amount as 11400.0");

  await save({ sections: now().sections });
  assert.equal(now().sections[0].leadSheet.accounts[0].cy, 11400);

  const typed = structuredClone(now().sections);
  typed[1].procedures[3].result = "Agreed to the invoice";
  await save({ sections: typed });
  assert.deepEqual(now().sections, typed);
  assert.deepEqual(Object.keys(recorded().changed), ["750"], "only the paper typed on is recorded");
  assert.equal(now().sections[0].leadSheet.accounts[0].cy, 11400);
});
