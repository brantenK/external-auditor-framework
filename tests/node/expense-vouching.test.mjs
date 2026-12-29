import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const appSource = fs.readFileSync(path.join(REPO_ROOT, "app.js"), "utf8");

function extractFn(source, fnName) {
  const re = new RegExp("function " + fnName + "\\([^)]*\\)\\s*\\{");
  const match = re.exec(source);
  assert.ok(match, "Expected function " + fnName + " in app.js");
  let depth = 0;
  let end = match.index;
  const bodyStart = match.index + match[0].length - 1;
  for (let i = bodyStart; i < source.length; i += 1) {
    const ch = source[i];
    if (ch === "{") depth += 1;
    else if (ch === "}") {
      depth -= 1;
      if (depth === 0) {
        end = i + 1;
        break;
      }
    }
  }
  return source.slice(match.index, end);
}

const FUNCTIONS = [
  "esc", "wpTemplatesLib", "plainAmountText", "parseMoney", "currencySymbolFor",
  "taxRateFor", "wpAccountField", "normalizeLeadAccount", "normalizeLeadSheetBlock",
  "wpNum", "figure", "wpMoney", "wpPct", "wpTick", "wpDatList", "vouchingCfg",
  "wpRecalcVat", "wpRowVerified", "wpAccountList", "wpClassTotals", "wpTotals",
  "wpIsExpenseLead", "wpAccountCode", "wpAccountName", "wpGlLines", "wpMonthsHtml", "currencyCodeFor", "wpF", "wpSourceRowKey", "wpFindGlLine",
  "wpRound2", "wpGlAmount", "wpGlVat", "wpLedgerRowFromGl", "wpSectionSamples", "wpSampleAccountCode",
  "wpHasCaptured", "wpSampleLedgerRow", "wpGlLedgerRow", "wpRowKeys", "wpClassLetter", "wpClassAccountCodes",
  "wpSyncExpenseClasses", "wpClassGlLines", "wpClassStatus", "wpPerformanceMateriality",
  "wpLedgerForAccount", "wpCompletenessTb", "wpLedgerMonths", "bringInMonths", "yearEndEntries", "bringInYearEndEntries", "wpCutoffEntriesHtml",
  "docShare", "yearLabel", "renderWpAnalytical", "renderWpCompleteness", "renderWpOccurrence", "wpScheduleHtml", "renderWpConclusion",
];

function load() {
  const curMapMatch = /const CURRENCY_SYMBOLS = \{[\s\S]*?\};/.exec(appSource);
  const code = [
    curMapMatch ? curMapMatch[0] : "const CURRENCY_SYMBOLS = {};",
    "let activeLeadSheet = '750'; let activeLeadSheetClass = '';",
    /const TICK_WORDS = \{.*?\};/s.exec(appSource)[0],
    "function wpHeader() { return ''; }",
    /const WP_MONTHS = \[[\s\S]*?\];/.exec(appSource)[0], /const YEAR_END_ENTRIES = \d+;/.exec(appSource)[0], /const CUTOFF_ENTRY_FIELDS = \[.*?\]\];/s.exec(appSource)[0],
    "const leadSheetSection = (eng, code) => eng.sections.find((one) => one.code === code);",
    "const said = []; const toast = (words) => said.push(words);",
    "function effectiveInitials() { return 'AUD'; }",
    "const CAT = catalog.EAF_CATALOG || catalog;",
    "const clone = (v) => JSON.parse(JSON.stringify(v === undefined ? null : v));",
    ...FUNCTIONS.map((f) => extractFn(appSource, f)),
    "this.api = { " + FUNCTIONS.join(", ") + ", said, setLead: (c) => { activeLeadSheet = c; }, setClass: (c) => { activeLeadSheetClass = c; } };",
  ].join("\n\n");
  const catalog = {};
  vm.runInNewContext(fs.readFileSync(path.join(REPO_ROOT, "catalog.js"), "utf8"), { window: catalog }, { filename: "catalog.js" });
  const templates = {};
  vm.runInNewContext(fs.readFileSync(path.join(REPO_ROOT, "wp-templates.js"), "utf8"), { window: templates }, { filename: "wp-templates.js" });
  const sandbox = { window: templates, catalog, state: { preferences: { currency: "ZAR", currencySymbol: "R" } }, getActiveEngagement: () => null };
  vm.runInNewContext(code, sandbox, { filename: "app-expense.js" });
  return sandbox.api;
}

// Karoo-style fixture: engine-shaped lead sheet accounts, imported GL lines and selected 750 samples.
function glLine(sourceRow, date, accountCode, accountName, reference, debit, credit = 0) {
  return {
    sourceRow: String(sourceRow), sourceKey: `general-ledger.csv:${sourceRow}`, sourceName: "general-ledger.csv",
    date, accountCode, accountName, reference, description: `Monthly operating expense invoices (${date.slice(0, 7)})`,
    debit, credit, rowType: "transaction",
  };
}

const ACCOUNTS = [
  ["5200", "Warehouse Rates, Utilities & Security", 465000, 510000, 0, 510000],
  ["5250", "Freight, Courier & Logistics", 412000, 419500, 68500, 488000],
  ["5300", "Repairs, Maintenance & Insurance", 298000, 306000, 0, 306000],
  ["5350", "Professional, Audit & IT Fees", 245000, 282000, 0, 282000],
  ["5400", "Depreciation & Amortisation Expense", 392000, 454500, 0, 454500],
  ["5450", "Expected Credit Loss Expense", 22000, 8000, 0, 8000],
];

function fixture() {
  const glLines = [];
  const monthly = { 5200: 42500, 5250: 36500, 5300: 27000, 5350: 23500 };
  let row = 46;
  for (let m = 3; m <= 14; m += 1) {
    const year = m <= 12 ? 2025 : 2026;
    const mm = String(((m - 1) % 12) + 1).padStart(2, "0");
    for (const code of Object.keys(monthly)) {
      const acct = ACCOUNTS.find((a) => a[0] === code);
      const debit = code === "5250" && m === 14 ? 18000 : monthly[code];
      glLines.push(glLine(row, `${year}-${mm}-28`, code, acct[1], `OPX-${year}-${mm}-01`, debit));
      row += 1;
    }
  }
  glLines.push(glLine(457, "2026-02-28", "5300", ACCOUNTS[2][1], "ACC-2026-001", 0, 18000));
  glLines.push(glLine(447, "2026-02-28", "5400", ACCOUNTS[4][1], "DEP-2026-001", 454500));
  glLines.push(glLine(452, "2026-02-28", "5450", ACCOUNTS[5][1], "ECL-2026-001", 8000));
  glLines.push(glLine(2, "2025-03-01", "1000", "Cash", "OPN", 100));
  const byRow = new Map(glLines.map((l) => [l.sourceRow, l]));
  const sampleSpec = [["001", "46"], ["002", "250"], ["003", "47"], ["004", "251"], ["005", "81"], ["006", "285"], ["007", "82"], ["008", "286"]];
  // sourceRow numbers above follow the fixture's own ordering; map by account instead for robustness.
  const pick = (code, nth) => glLines.filter((l) => l.accountCode === code)[nth];
  const chosen = [pick("5200", 0), pick("5200", 6), pick("5250", 0), pick("5250", 6), pick("5300", 1), pick("5300", 7), pick("5350", 1), pick("5350", 7)];
  const samples = chosen.map((l, i) => ({
    section: "750", paper: "750.1", sampleId: `S-750.1-${sampleSpec[i][0]}`, date: l.date, reference: l.reference,
    description: l.description, amount: l.debit, sourceRow: l.sourceKey, stage: "Selected", doc: {}, work: {},
  }));
  samples.push({ section: "700", paper: "700.1", sampleId: "S-700.1-001", amount: 5, sourceRow: "general-ledger.csv:2", doc: {}, work: {} });
  const block = {
    accounts: ACCOUNTS.map(([accountCode, accountName, priorYear, unadjusted, adjustments, final]) => ({
      accountCode, accountName, priorYear, unadjusted, adjustments, final, variance: final - priorYear,
    })),
    schedules: {},
    conclusion: "",
  };
  const eng = {
    clientName: "Fixture Supplies", currency: "ZAR", currencySymbol: "R", yearEnd: "2026-02-28",
    materiality: { om: "96000", pm: "72000", ct: "4800" },
    materialityConfirmedBy: "Partner", materialityConfirmedAt: "2026-03-10",
    samples, glLines, tbRecons: [],
  };
  void byRow;
  return { eng, block };
}

function render(api, fn, eng, block) {
  api.normalizeLeadSheetBlock(block);
  api.wpSyncExpenseClasses(eng, block, "750");
  const container = { innerHTML: "" };
  const def = { workingPapers: [
    { ref: "750.30", key: "analytical" }, { ref: "750.40", key: "schedules" },
    { ref: "750.50", key: "completeness" }, { ref: "750.90", key: "conclusion" },
  ] };
  api.setLead("750");
  fn(container, eng, block, def);
  return container.innerHTML;
}

test("750.40 derives one expense class per imported TB account and loads the selected samples by GL account", () => {
  const api = load();
  const { eng, block } = fixture();
  api.normalizeLeadSheetBlock(block);
  assert.equal(block.classes, undefined);
  const changed = api.wpSyncExpenseClasses(eng, block, "750");
  assert.equal(changed, true);
  assert.equal(block.classes.map((c) => c.ref).join(","), "750.40-A,750.40-B,750.40-C,750.40-D,750.40-E,750.40-F");
  assert.equal(block.classes.map((c) => c.accountCodes[0]).join(","), "5200,5250,5300,5350,5400,5450");
  assert.equal(block.classes.map((c) => c.class).join("|"), ACCOUNTS.map((a) => a[1]).join("|"));
  const [a, b, c, d, e, f] = block.classes;
  for (const cls of [a, b, c, d]) {
    assert.equal(cls.rows.length, 2, cls.ref);
    assert.ok(cls.rows.every((r) => r.origin === "sample" && r.allocation === cls.accountCodes[0]));
    assert.match(cls.basis, /Selected sample \(2 items\)/);
  }
  assert.equal(a.rows.map((r) => r.sampleId).join(","), "S-750.1-001,S-750.1-002");
  assert.equal(a.rows[0].excl, 42500);
  assert.equal(a.rows[0].glRef, a.rows[0].glRef && a.rows[0].glRef);
  assert.match(a.rows[0].glRef, /^OPX-/);
  assert.match(a.rows[0].description, /Monthly operating expense invoices/);
  assert.match(a.rows[0].date, /^\d{4}-\d{2}-28$/);
  assert.equal(b.rows[0].excl, 36500);
  // Accounts without a selected sample fall back to the imported GL lines.
  assert.equal(e.rows.length, 1);
  assert.equal(e.rows[0].origin, "gl");
  assert.equal(e.rows[0].excl, 454500);
  assert.equal(e.rows[0].glRef, "DEP-2026-001");
  assert.equal(f.rows.length, 1);
  assert.equal(f.rows[0].excl, 8000);
  // Idempotent: a second sync adds nothing.
  const snapshot = JSON.stringify(block.classes);
  api.wpSyncExpenseClasses(eng, block, "750");
  assert.equal(JSON.stringify(block.classes), snapshot);
});

test("750.40 sync preserves user-defined classes and captured document / work-done fields", () => {
  const api = load();
  const { eng, block } = fixture();
  api.normalizeLeadSheetBlock(block);
  block.classes = [{
    ref: "750.40-A", class: "Custom rates class", accountCodes: ["5200"], basis: "Judgemental",
    rows: [{
      id: "S-S-750.1-001", sampleId: "S-750.1-001", sourceRow: eng.samples[0].sourceRow, date: "2025-03-28",
      excl: 42500, doc: { invoiceNumber: "INV-77", supplier: "Supplier A", excl: 42500 }, work: { vatCorrect: "Tax shown", capital: "No" },
    }],
  }];
  api.wpSyncExpenseClasses(eng, block, "750");
  assert.equal(block.classes.length, 6);
  const custom = block.classes[0];
  assert.equal(custom.class, "Custom rates class");
  assert.equal(custom.basis, "Judgemental");
  assert.equal(custom.rows.length, 2, "second selected sample appended, captured row kept");
  assert.equal(custom.rows[0].doc.invoiceNumber, "INV-77");
  assert.equal(custom.rows[0].work.capital, "No");
  assert.equal(block.classes.filter((c) => c.accountCodes[0] === "5200").length, 1);
  // Other lead sheets are untouched.
  const other = { ref: "720", accounts: [{ code: "5000", name: "Purchases", cy: 1 }] };
  assert.equal(api.wpSyncExpenseClasses(eng, other, "720"), false);
  assert.equal(other.classes, undefined);
});

test("750.40 vouching rows render the three-block table and verified documents roll up to the index, header totals and 750.90", () => {
  const api = load();
  const { eng, block } = fixture();
  let html = render(api, api.renderWpOccurrence, eng, block);
  assert.match(html, /1 &middot; Transactions as per general ledger/);
  assert.match(html, /2 &middot; As per supporting document/);
  assert.match(html, /3 &middot; Work done/);
  for (const label of ["VAT treated correctly", "Recalculate VAT", "Invoice casts", "Capital in nature", "In name of company", "Classification correct"]) {
    assert.ok(html.includes(label), label);
  }
  assert.match(html, /S-750\.1-001/);
  assert.match(html, /Load remaining ledger lines/);
  assert.equal(api.wpTotals(block).documents, 0);
  assert.equal(api.wpTotals(block).pct, 0);

  const cls = block.classes[0];
  cls.rows[0].doc = { date: "2025-03-28", invoiceNumber: "INV-1", supplier: "Supplier A", description: "Rates", excl: 42500, vat: 6375, incl: 48875 };
  cls.rows[0].work = { vatCorrect: "Tax shown", casts: "Totals agree", capital: "No", companyName: "Yes", classification: "Yes" };
  assert.equal(api.wpClassStatus(cls), "In progress (1/2 verified)");
  html = render(api, api.renderWpOccurrence, eng, block);
  assert.match(html, /In progress \(1\/2 verified\)/);
  const totals = api.wpTotals(block);
  assert.equal(totals.documents, 1);
  assert.equal(totals.verified, 42500);
  assert.equal(totals.total, 2048500);
  const conclusion = render(api, api.renderWpConclusion, eng, block);
  assert.match(conclusion, /42,500\.00/);
  assert.match(conclusion, new RegExp(api.wpPct((42500 / 2048500) * 100).replace(".", "\\.")));
  assert.match(conclusion, /1 document captured/);

  // A document without the VAT check is captured but not verified.
  cls.rows[1].doc = { invoiceNumber: "INV-2", supplier: "Supplier A", excl: 42500 };
  assert.equal(api.wpTotals(block).documents, 1);
  assert.equal(api.wpClassStatus(cls), "In progress (1/2 verified)");
  cls.rows[1].work = { vatCorrect: "No tax shown" };
  assert.equal(api.wpClassStatus(cls), "Verified");
  assert.equal(api.wpTotals(block).documents, 2);
});

test("750.40 class index footer totals the classes' current-year balances to the lead sheet", () => {
  const api = load();
  const { eng, block } = fixture();
  assert.equal(block.totalCy, undefined);
  const html = render(api, api.renderWpOccurrence, eng, block);
  const footer = /Classes carrying a schedule<\/td><td class="num">([^<]*)<\/td>/.exec(html);
  assert.ok(footer, "Expected the 750.40 index footer");
  assert.equal(footer[1], "2,048,500.00");
  const leadTotal = block.accounts.reduce((s, a) => s + api.wpNum(a.cy), 0);
  assert.equal(leadTotal, 2048500);
  // With no classes the footer falls back to the stored lead sheet total.
  const empty = { accounts: [], classes: [], totalCy: 1234 };
  const emptyHtml = render(api, api.renderWpOccurrence, eng, empty);
  const emptyFooter = /Classes carrying a schedule<\/td><td class="num">([^<]*)<\/td>/.exec(emptyHtml);
  assert.equal(emptyFooter[1], "1,234.00");
});

test("750.30 analytical review uses the engagement confirmed PM (R72,000) and flags only account 5250", () => {
  const api = load();
  const { eng, block } = fixture();
  assert.equal(block.materiality, undefined);
  assert.equal(api.wpPerformanceMateriality(eng, block), 72000);
  assert.equal(api.wpPerformanceMateriality({ materiality: { pm: "R 72,000.00" } }, { materiality: { pm: 0 } }), 72000);
  assert.equal(api.wpPerformanceMateriality({ materiality: {} }, { materiality: { pm: "72,000" } }), 72000);
  const html = render(api, api.renderWpAnalytical, eng, block);
  assert.match(html, /performance materiality of R 72,000\.00 is highlighted/);
  const flags = {};
  for (const m of html.matchAll(/<td class="wp750-mono">(\d{4})<\/td>[\s\S]*?<td>(Yes|No)<\/td>/g)) flags[m[1]] = m[2];
  assert.equal(JSON.stringify(flags), JSON.stringify({ 5200: "No", 5250: "Yes", 5300: "No", 5350: "No", 5400: "No", 5450: "No" }));
  // No PM anywhere: nothing is flagged rather than everything.
  const none = render(api, api.renderWpAnalytical, { ...eng, materiality: {} }, { ...block, materiality: {} });
  assert.doesNotMatch(none, /<td>Yes<\/td>/);
  assert.match(none, /Performance materiality is not set/);
});

test("750.50 completeness pulls imported GL totals and line counts and agrees to the trial balance", () => {
  const api = load();
  const { eng, block } = fixture();
  const html = render(api, api.renderWpCompleteness, eng, block);
  const rows = [...html.matchAll(/<tr>\s*<td class="wp750-mono">(\d{4})<\/td>[\s\S]*?<td class="num">([^<]*)<\/td>\s*<td class="num">[^<]*<\/td>\s*<td class="num"><input[^>]*value="([^"]*)"[\s\S]*?<td class="num">([^<]*)<\/td>\s*<td class="num[^"]*">([^<]*)<\/td>[\s\S]*?selected>([^<]*)<\/option>/g)];
  assert.equal(rows.length, 6);
  const got = Object.fromEntries(rows.map((m) => [m[1], { tb: m[2], ledger: m[3], lines: m[4], diff: m[5], status: m[6] }]));
  assert.deepEqual(got["5200"], { tb: "510,000.00", ledger: "510000.00", lines: "12", diff: "0.00", status: "Agreed" });
  assert.deepEqual(got["5250"], { tb: "419,500.00", ledger: "419500.00", lines: "12", diff: "0.00", status: "Agreed" });
  assert.deepEqual(got["5300"], { tb: "306,000.00", ledger: "306000.00", lines: "13", diff: "0.00", status: "Agreed" });
  assert.equal(got["5400"].status, "Agreed");
  assert.equal(got["5450"].lines, "1");
  assert.doesNotMatch(html, /<option value="Not started" selected>/);

  // Manual override is preserved and drives the difference.
  block.accounts[0].ledger = 500000;
  block.accounts[1].status = "Exception";
  const manual = render(api, api.renderWpCompleteness, eng, block);
  assert.match(manual, /value="500000"/);
  assert.match(manual, /10,000\.00/);
  assert.match(manual, /selected>Exception<\/option>/);

  // Without GL line detail, the TB-GL reconciliation supplies the ledger total.
  const reconEng = { ...eng, glLines: [], tbRecons: [{ accountCode: "5200", glMovement: 510000, glOpening: 0, glClosing: 510000, inGl: true }] };
  assert.deepEqual(JSON.parse(JSON.stringify(api.wpLedgerForAccount(reconEng, "5200"))), { total: 510000, count: null, source: "recon" });
  assert.equal(api.wpLedgerForAccount(reconEng, "5300"), null);
});

test("the entries around year end are listed once, and what was typed on them stays", () => {
  const api = load();
  const line = (row, date, amount, reference = `INV-${row}`) => glLine(row, date, "5300", "Repairs", reference, amount);
  const eng = { yearEnd: "2027-02-28", glLines: [line(1, "2027-01-28", 10), line(2, "2027-01-29", 20), line(3, "2027-02-28", 30), line(4, "2027-03-31", 40), line(5, "2027-04-01", 50),
    line(6, "2027-02-10", 60, "SAME"), line(7, "2027-02-10", 60, "SAME"), { ...line(8, "2027-02-11", 70), accountCode: "1000" }] };
  const block = { accounts: [{ code: "5300" }], cutoffRows: { invoice: { before: [{ docNo: "S1" }], after: [] } } };
  const amounts = (side) => [...block.cutoffRows.entries[side]].map((row) => row.amount);
  assert.equal(api.bringInYearEndEntries(eng, block), true);
  assert.deepEqual(amounts("before"), [20, 60, 60, 30]);
  assert.deepEqual(amounts("after"), [40]);
  block.cutoffRows.entries.before[0].comments = "Agreed to the delivery note";
  block.cutoffRows.entries.after.push({ account: "5300", amount: 99 }, {});
  assert.equal(api.bringInYearEndEntries(eng, block), false);
  assert.deepEqual(amounts("after"), [40, 99]);
  assert.equal(block.cutoffRows.entries.before[0].comments, "Agreed to the delivery note");
  assert.equal(block.cutoffRows.invoice.before[0].docNo, "S1");
  assert.match(api.wpCutoffEntriesHtml(eng, block), /Agreed to the delivery note/);

  // A corrected line is not listed again. A line brought in from a new copy of the ledger is known by what it says.
  Object.assign(block.cutoffRows.entries.before[3], { amount: 31, glRef: "INV-3A" });
  assert.equal(api.bringInYearEndEntries(eng, block), false);
  assert.deepEqual(amounts("before"), [20, 60, 60, 31]);
  block.cutoffRows.entries.before[3].amount = 30; block.cutoffRows.entries.before[3].glRef = "INV-3";
  eng.glLines = eng.glLines.map((one) => ({ ...one, batchId: "second", sourceKey: `${one.sourceKey}0` }));
  assert.equal(api.bringInYearEndEntries(eng, block), false);
  // One cleared by hand is listed afresh.
  block.cutoffRows.entries.before[3] = { account: "", amount: "", source: block.cutoffRows.entries.before[3].source };
  assert.equal(api.bringInYearEndEntries(eng, block), true);
  assert.deepEqual(amounts("before"), [20, 60, 60, 30]);

  const busy = { yearEnd: "2026-12-31", glLines: Array.from({ length: 90 }, (_, at) => line(at, "2026-12-15", at + 1)) };
  const other = { accounts: [{ code: "5300" }] };
  api.bringInYearEndEntries(busy, other);
  assert.equal(other.cutoffRows.entries.before.length, 40);
  assert.equal(Math.min(...other.cutoffRows.entries.before.map((row) => row.amount)), 51);
  assert.match(api.said.at(-1), /40 largest of 90 before year end/);
});

test("the months of revenue and its cost fill in from the ledger, and a typed month stays", () => {
  const api = load();
  const line = (at, date, accountCode, debit, credit = 0) => ({ ...glLine(at, date, accountCode, "", `R-${at}`, debit, credit) });
  const eng = { yearEnd: "2026-02-28", glLines: [line(1, "2025-02-28", "4000", 0, 5), line(2, "2025-03-01", "4000", 0, 100), line(3, "2025-03-09", "4000", 10), line(4, "2026-02-28", "4000", 0, 70), line(5, "2026-02-01", "5000", 30)],
    sections: [{ code: "720", leadSheet: { accounts: [{ code: "5000" }] } }] };
  const block = { accounts: [{ code: "4000" }], fields: { "sa.February.cy": "65" } };
  assert.equal(api.bringInMonths(eng, block, "sales_analysis"), true);
  assert.equal(block.fields["sa.March.cy"], "90");
  assert.equal(block.fields["sa.February.cy"], "65");
  assert.match(api.said.at(-1), /1 typed month differs from the ledger and was left as typed/);
  assert.equal(api.bringInMonths(eng, block, "gross_profit"), true);
  assert.equal(block.fields["gp.February.turnover"], "70");
  assert.equal(block.fields["gp.February.cost"], "30");
});

test("the invoices and credit notes around year end go to their own sheets", () => {
  const api = load();
  const eng = { yearEnd: "2026-12-31", glLines: [glLine(1, "2026-12-20", "4000", "", "INV-1", 0, 80), glLine(2, "2026-12-21", "4000", "", "CRN-1", 8), glLine(3, "2027-01-04", "4000", "", "INV-2", 0, 90)] };
  const block = { accounts: [{ code: "4000" }] };
  assert.equal(api.bringInYearEndEntries(eng, block, "invoice"), true);
  assert.equal(api.bringInYearEndEntries(eng, block, "credit"), true);
  const kept = (kind, side) => [...block.cutoffRows[kind][side]].map((row) => `${row.docNo} ${row.amount}`);
  assert.deepEqual([kept("invoice", "before"), kept("invoice", "after"), kept("credit", "before"), kept("credit", "after")], [["INV-1 80"], ["INV-2 90"], ["CRN-1 8"], []]);
  assert.equal(api.bringInYearEndEntries(eng, block, "invoice"), false);
});

test("engine exposes imported GL lines to the engagement without changing its revision inputs", () => {
  const engine = fs.readFileSync(path.join(REPO_ROOT, "engine", "audit_engine.py"), "utf8");
  assert.match(engine, /def imported_gl_lines\(/);
  assert.match(engine, /eng\["glLines"\] = imported_gl_lines\(child\)/);
  const revIdx = engine.indexOf("revision = digest(substantive)");
  const glIdx = engine.indexOf('eng["glLines"] = imported_gl_lines(child)');
  assert.ok(revIdx > 0 && glIdx > revIdx, "glLines attached after the revision digest");
});

test("MCP update_schedule accepts 750.40 vouching entries", () => {
  const mcp = fs.readFileSync(path.join(REPO_ROOT, "tools", "mcp-server.mjs"), "utf8");
  assert.match(mcp, /function mcpApplyVouching\(/);
  assert.match(mcp, /vouchingResults = mcpApplyVouching\(mergedLeadSheet, eng, args\.vouching\)/);
  assert.match(mcp, /vouching: \{\s*type: "array"/);
});
