import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const read = (name) => fs.readFileSync(path.join(REPO_ROOT, name), "utf8");
const appSource = read("app.js");

function extractFn(name) {
  const match = new RegExp("function " + name + "\\([^)]*\\)\\s*\\{").exec(appSource);
  assert.ok(match, "Expected function " + name + " in app.js");
  let depth = 0;
  for (let i = match.index + match[0].length - 1; i < appSource.length; i += 1) {
    if (appSource[i] === "{") depth += 1;
    else if (appSource[i] === "}" && --depth === 0) return appSource.slice(match.index, i + 1);
  }
  throw new Error("Unclosed function " + name);
}

const FUNCTIONS = [
  "esc", "wpTemplatesLib", "plainAmountText", "parseMoney", "currencySymbolFor", "formatMoney", "formatMoney2", "wpNum",
  "wpNormalizeAccountKey", "tbAccountExclusions", "tbUnmappedAccounts", "tbCoverageHtml", "tbMapAccount",
  "tbExcludeAccount", "afsTrialBalanceTotal", "computeAfsTieOutVariance", "afsTieOutState",
];

function load() {
  const templates = {};
  vm.runInNewContext(read("wp-templates.js"), { window: templates });
  const sandbox = { window: templates, state: { preferences: { currency: "ZAR" } }, getActiveEngagement: () => null };
  vm.runInNewContext([
    /const CURRENCY_SYMBOLS = \{[\s\S]*?\};/.exec(appSource)[0],
    "function effectiveInitials() { return 'JD'; } function nowLocal() { return '2026-12-29 10:00'; }",
    "function wpActiveScopedSections(eng) { return eng.sections; } function wpReconSectionLabel(s) { return s.code; }",
    ...FUNCTIONS.map(extractFn),
    `this.api = { ${FUNCTIONS.join(", ")} };`,
  ].join("\n"), sandbox);
  return sandbox.api;
}

const engagement = () => ({
  currency: "ZAR",
  sections: [
    { code: "550", mode: "lead", leadSheet: { accounts: [{ code: "2400", cy: -10 }], totalCy: -10 } },
    { code: "GC", mode: "file-wide" },
  ],
  adjustedTb: {
    totalDebits: 1000, sectionTotals: { 305: 700, 630: -300 }, accounts: [{ accountCode: "2300", balance: -548000 }],
    unmappedAccounts: [
      { accountCode: "2300", accountName: "Bank <loan>", balance: -548000, unadjustedBalance: -540000 },
      { accountCode: "7600", accountName: "Audit fee", balance: 48000, unadjustedBalance: 48000 },
    ],
  },
});

test("accounts in no section can be added to a lead sheet or left out with a reason", () => {
  const ui = load();
  const eng = engagement();
  const html = ui.tbCoverageHtml(eng);
  assert.match(html, /2300 · Bank &lt;loan&gt;/);
  assert.match(html, /-R548,000/);
  assert.match(html, /<option value="550">/);
  assert.doesNotMatch(html, /<option value="GC">/);

  assert.equal(ui.tbMapAccount(eng, "2300", "550"), true);
  assert.equal(eng.sections[0].leadSheet.accounts[1].cy, -540000);
  assert.equal(eng.sections[0].leadSheet.totalCy, -540010);
  assert.equal(ui.tbExcludeAccount(eng, "7600", "  "), false);
  assert.equal(ui.tbExcludeAccount(eng, "7600", "Our own fee"), true);
  assert.equal(eng.planning.accountExclusions[0].recordedBy, "JD");
  assert.equal(ui.tbUnmappedAccounts(eng).length, 0);
  assert.match(ui.tbCoverageHtml(eng), /7600 · Audit fee: Our own fee/);
  assert.equal(ui.tbCoverageHtml({ ...eng, sealed: true }), "");
});

test("the tie-out badge checks the trial balance before it says tied out", () => {
  const ui = load();
  const eng = engagement();
  const state = (tie) => ui.afsTieOutState(eng, tie);
  assert.equal(state({ adjustedTbTotal: "100", statementTotal: "100" }).text, "Trial balance says R1,000");
  assert.equal(state({ adjustedTbTotal: "1 000,00", statementTotal: "1,000.00" }).cls, "badge-verified");
  assert.equal(state({ adjustedTbTotal: 400, statementTotal: 400, tbSections: ["305", "630"] }).cls, "badge-verified");
  assert.equal(state({}).text, "Pending totals");
});
