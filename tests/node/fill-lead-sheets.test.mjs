import test from "node:test";
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { catalog } from "../../tools/area-bridge.mjs";
import { runEngine } from "../../tools/cli-engine.mjs";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const FIXTURE = path.join(REPO_ROOT, "examples", "apex-widgets-full-fy2026");
const place = (accountName, unadjustedBalance) => catalog.suggestSectionForAccount({ accountName, unadjustedBalance })?.section || null;

test("an account goes to the section its name and side point to", () => {
  for (const [name, balance, section] of [
    ["Trade debtors", 9, "430"], ["Allowance for expected credit losses", -9, "430"], ["Provision for bad debts", -9, "430"],
    ["Bank charges", 9, "750"], ["Bank overdraft", -9, "620"], ["Accrued salaries", -9, "630"], ["Salaries", 9, "750"],
    ["Current Income Tax Payable", -9, "695"], ["Sales tax payable", -9, "430"], ["Income Tax Expense - Deferred", -9, "795"],
    ["Cost of Sales - Inventory Movement", -9, "720"], ["Accumulated depreciation - vehicles", -9, "305"], ["Sales returns", 9, "700"],
    ["Inventory - Raw Materials", 9, "A23"], ["Interest received", -9, "A26"], ["Share premium reserve", -9, "805"],
  ]) assert.equal(place(name, balance), section, name);
});

test("a name that doesn't settle it is not guessed", () => {
  for (const [name, balance] of [["Suspense account", 9], ["Sundry", 9], ["Loan - Director", 9], ["Bank - current", -9], ["Customer deposits", -9],
    ["Equipment hire", 9], ["Sales commission paid", 9], ["", 9]]) assert.equal(place(name, balance), null, name);
});

test("filling keeps what the auditor recorded and only adds what is missing", () => {
  const eng = {
    planning: { accountExclusions: [{ accountCode: "7000", reason: "Our own fee" }] },
    sections: [
      { code: "430", leadSheet: { accounts: [{ code: "1100", cy: 0, py: 40 }, { code: "1110", cy: 5, unadjusted: 5 }], totalCy: 5, totalPy: 40 } },
      { code: "305", scoped: false, leadSheet: { accounts: [] } },
    ],
    adjustedTb: {
      accounts: [{ accountCode: "1100", unadjustedBalance: 100, priorBalance: 41 }, { accountCode: "1110", unadjustedBalance: 7, priorBalance: 3 }],
      unmappedAccounts: [{ accountCode: "7000", accountName: "Audit fee", unadjustedBalance: 9, balance: 9 }, { accountCode: "1500", accountName: "Vehicles", unadjustedBalance: 50, balance: 50 },
        { accountCode: "2000", accountName: "Trade creditors", unadjustedBalance: -30, balance: -30, priorBalance: -20 }],
    },
  };
  const before = JSON.stringify(eng);
  const filled = catalog.fillLeadSheets(eng);
  assert.equal(JSON.stringify(eng), before, "the engagement passed in must not change");
  const lead = (code) => filled.sections.find((s) => s.code === code).leadSheet;
  assert.equal(lead("430").accounts[0].cy, 100, "a rolled-forward row gets this year's balance");
  assert.equal(lead("430").accounts[0].py, 40, "a recorded comparative stays");
  assert.equal(lead("430").accounts[1].cy, 5, "a recorded balance stays, even when it differs");
  assert.equal(lead("430").totalCy, 105);
  assert.equal(lead("630").accounts[0].cy, -30);
  assert.equal(lead("630").accounts[0].py, -20);
  assert.match(lead("630").accounts[0].mappingBasis, /Placed by its name: "creditors"/);
  assert.equal(filled.unplaced.map((row) => row.accountCode).join(), "1500", "a section taken out of scope is not filled quietly");
});

test("a replaced trial balance updates only the balances it names, and keeps the journals", () => {
  const eng = {
    sections: [{ code: "430", leadSheet: { totalCy: 175, accounts: [
      { code: "1100", unadjusted: 100, adjustments: 10, cy: 110, py: 40 }, { code: "1110", cy: 5 }, { code: "1120", cy: 60 }] } }],
    adjustedTb: { accounts: [{ accountCode: "1100", unadjustedBalance: 130, priorBalance: 41 }, { accountCode: "1110", unadjustedBalance: 7 }] },
  };
  const filled = catalog.fillLeadSheets(eng, { replaceBalances: [{ section: "430", accounts: ["1100", "1120"] }] });
  const lead = filled.sections[0].leadSheet;
  assert.deepEqual([lead.accounts[0].unadjusted, lead.accounts[0].adjustments, lead.accounts[0].cy, lead.accounts[0].py], [130, 10, 140, 40]);
  assert.equal(lead.accounts[1].cy, 5, "an account that was not named stays");
  assert.equal(lead.accounts[2].cy, 0, "an account the client removed goes to nil");
  assert.equal(lead.totalCy, 145);
  const credits = catalog.fillLeadSheets({ sections: [{ code: "630", leadSheet: { accounts: [{ code: "2000", cy: 100 }] } }],
    adjustedTb: { accounts: [{ accountCode: "2000", unadjustedBalance: -130 }] } }, { replaceBalances: [{ section: "630", accounts: ["2000"], sign: -1 }] });
  assert.equal(credits.sections[0].leadSheet.accounts[0].cy, 130, "a lead sheet that shows credits as positive keeps doing so");
});

test("a section already in the file under another reference is used and not added twice", () => {
  for (const existing of [{ code: "INV", areaId: "A23" }, { code: "INV" }, { code: "BS-20" }, { code: "STOCK", areaId: "A23" }]) {
    const eng = { sections: [{ ...existing, leadSheet: { accounts: [] } }], adjustedTb: { unmappedAccounts: [{ accountCode: "1200", accountName: "Inventory", unadjustedBalance: 9, balance: 9 }] } };
    const filled = catalog.fillLeadSheets(eng);
    assert.equal(filled.sections.length, 1, JSON.stringify(existing));
    assert.equal(filled.sections[0].leadSheet.accounts[0].code, "1200");
    assert.equal(filled.placed[0].section, existing.code);
  }
});

test("importing the demo trial balance and filling puts every account on one lead sheet", () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "eaf-fill-"));
  try {
    const cli = (...args) => {
      const res = spawnSync(process.execPath, [path.join(REPO_ROOT, "tools", "eaf-cli.mjs"), "--data", root, "--json", ...args], { encoding: "utf8", cwd: REPO_ROOT, timeout: 60000 });
      assert.equal(res.status, 0, res.stdout + res.stderr);
      return JSON.parse(res.stdout);
    };
    cli("new", "--client", "Apex Widgets Ltd", "--short", "ApexFill", "--fy", "2026", "--year-end", "2026-12-31");
    const folder = fs.readdirSync(root).find((name) => fs.existsSync(path.join(root, name, "ENGAGEMENT.md")));
    for (const [kind, file, period] of [["tb", "trial-balance.csv", "FY2026"], ["py", "prior-trial-balance.csv", "FY2025"]]) {
      cli("--engagement", folder, "import", kind, path.join(FIXTURE, file), "--period", period, "--commit");
    }
    const report = cli("--engagement", folder, "section", "fill");
    assert.equal(report.placed.length, 65);
    assert.deepEqual(report.unplaced, []);
    const eng = runEngine(root, ["read-engagement", "--folder", folder]).data;
    const accounts = eng.sections.flatMap((s) => s.leadSheet.accounts);
    assert.equal(accounts.length, 65);
    assert.equal(new Set(accounts.map((a) => a.code)).size, 65);
    assert.ok(Math.abs(accounts.reduce((sum, a) => sum + a.cy, 0)) < 0.005, "the lead sheets add up to a balanced trial balance");
    assert.ok(Math.abs(accounts.reduce((sum, a) => sum + (a.py || 0), 0)) < 0.005);
    assert.equal(eng.adjustedTb.unmappedAccounts.length, 0);
    for (const section of eng.sections) assert.equal(Math.round(section.leadSheet.totalCy * 100), Math.round(section.leadSheet.accounts.reduce((sum, a) => sum + a.cy, 0) * 100), section.code);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("an agent can fill the lead sheets with the import, and gets back what it must place itself", async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "eaf-fill-mcp-"));
  const server = spawn(process.execPath, [path.join(REPO_ROOT, "tools", "mcp-server.mjs"), "--root", root], { cwd: REPO_ROOT, env: { ...process.env, EAF_DATA: root }, stdio: ["pipe", "pipe", "ignore"] });
  try {
    const waiting = new Map();
    let buffer = "", id = 0;
    server.stdout.on("data", (chunk) => {
      buffer += chunk;
      const lines = buffer.split("\n");
      buffer = lines.pop();
      for (const line of lines.filter((text) => text.trim())) {
        const message = JSON.parse(line);
        waiting.get(message.id)?.(message.result);
      }
    });
    const call = async (name, args) => {
      id += 1;
      const answer = new Promise((resolve) => waiting.set(id, resolve));
      server.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", id, method: "tools/call", params: { name, arguments: args } })}\n`);
      const result = await answer;
      assert.ok(!result.isError, JSON.stringify(result));
      return JSON.parse(result.content[0].text);
    };
    const file = path.join(root, "tb.csv");
    fs.writeFileSync(file, "accountCode,accountName,debit,credit\n1000,Cash at bank,100,\n2000,Trade creditors,,60\n9000,Suspense account,,40\n");
    const created = await call("create_engagement", { clientName: "Synthetic Fill Ltd", shortName: "Fill", fy: "2026", yearEnd: "2026-12-31", currency: "USD" });
    const engagementId = created.engagement?.id || created.id;
    const imported = await call("import_dataset", { engagementId, kind: "tb", filePath: file, period: "FY2026", currency: "USD", commit: true, fillLeadSheets: true });
    assert.deepEqual(imported.leadSheets.placed.map((row) => row.section), ["420", "630"]);
    assert.deepEqual(imported.leadSheets.unplaced.map((row) => row.accountCode), ["9000"]);
    const readiness = await call("get_closeout_readiness", { engagementId });
    assert.match(readiness.coverage.join("\n"), /1 trial balance account totalling 40\.00 in no section: 9000 Suspense account/);
  } finally {
    server.kill();
    fs.rmSync(root, { recursive: true, force: true });
  }
});
