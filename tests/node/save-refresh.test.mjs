// Saving while the app is already reading the file: what was typed since must not look like somebody else's change.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const source = fs.readFileSync(path.join(root, "app.js"), "utf8").replace(/\r\n/g, "\n"); // Git on Windows gives the file its own line ends.
const cut = (name) => {
  const from = source.search(new RegExp(`\\n  (async )?function ${name}\\(`));
  assert.ok(from > 0, name);
  return source.slice(from, source.indexOf("\n  }\n", from) + 5);
};

test("a save that lands while the file is being read starts the next edit from what was saved", async () => {
  const slow = [];
  const file = { sections: "first", revision: "1", lastAppCommand: "" };
  const eng = { id: "E", sections: "second", draft: { changes: { sections: "second" }, base: { sections: "empty" }, history: [], sent: null } };
  const disk = new Map([["E", { id: "E", sections: "empty", revision: "0", lastAppCommand: "" }]]);
  const box = {
    adapter: { mode: "server" }, disk, state: { engagements: [eng], activeEngagementId: "E" }, clone: (value) => structuredClone(value),
    same: (a, b) => JSON.stringify(a) === JSON.stringify(b), ensureDraft: () => eng.draft, getActiveEngagement: () => null, mergeGroupFeed: () => false,
    holdLedger() {}, mergeDisk() {}, renderAll() {}, renderTopChrome() {}, syncContext() {}, updateSyncPill() {}, toast() {}, toastProblem() {}, editingForm: () => false,
    effectiveActor: () => "A", console, encodeURIComponent, Date,
    apiFetch: async (address) => {
      if (address.includes("/command")) { Object.assign(file, { sections: "first", revision: "1", lastAppCommand: "C1" }); return { res: { ok: true }, payload: { commandId: "C1" } }; }
      const seen = slow.length ? { id: "E", ...file } : { id: "E", sections: "empty", revision: "0", lastAppCommand: "" }; // the first read began before the save
      await new Promise((resolve) => { slow.push(resolve); if (slow.length > 1) resolve(); });
      return { res: { ok: true }, payload: { engagements: [seen] } };
    },
  };
  vm.runInNewContext(`let refreshing = false, refreshQueued = false, refreshSeq = 0, refreshWaiters = [], connected = true, feedChecked = false, lastServerCommandError = "", savedAt = 0, activeTab = "", groupFormDirty = false;
    ${cut("serverRefresh")} ${cut("refreshDisk")} ${cut("submitServerCommand")} this.api = { serverRefresh, submitServerCommand };`, box);
  const reading = box.api.serverRefresh(false);
  eng.draft.sent = { id: "C1", changes: { sections: "first" }, history: [] };
  const saving = box.api.submitServerCommand(eng, "sync", { id: "C1", changes: { sections: "first" }, history: [] }, { quiet: true });
  await new Promise((resolve) => setTimeout(resolve, 20));
  slow[0]();
  await Promise.all([reading, saving]);
  assert.equal(disk.get("E").sections, "first");
  assert.equal(eng.draft.base.sections, "first");
  assert.equal(eng.draft.changes.sections, "second");
});
