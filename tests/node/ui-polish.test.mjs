import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

import {
  inferPhaseFromEvent,
  startAgentRun,
  logAgentEvent,
  completeAgentRun,
  getAgentRun,
  readAgentEvents,
} from "../../tools/agent-hub.mjs";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const appSource = fs.readFileSync(path.join(REPO_ROOT, "app.js"), "utf8");

function extractFn(source, fnName) {
  const re = new RegExp("function " + fnName + "\\([^)]*\\)\\s*\\{");
  const match = re.exec(source);
  assert.ok(match, "Expected function " + fnName + " in app.js");
  let depth = 0;
  let started = false;
  let end = match.index;
  const bodyStart = match.index + match[0].length - 1;
  for (let i = bodyStart; i < source.length; i += 1) {
    const ch = source[i];
    if (ch === "{") {
      depth += 1;
      started = true;
    } else if (ch === "}") {
      depth -= 1;
      if (started && depth === 0) {
        end = i + 1;
        break;
      }
    }
  }
  return source.slice(match.index, end);
}

function loadAppHelpers(extraGlobals = {}) {
  const curMapMatch = /const CURRENCY_SYMBOLS = \{[\s\S]*?\};/.exec(appSource);
  assert.ok(curMapMatch, "Expected CURRENCY_SYMBOLS in app.js");
  const code = [
    curMapMatch[0],
    extractFn(appSource, "currencySymbolFor"),
    extractFn(appSource, "formatMoney"),
    extractFn(appSource, "formatMoney2"),
    extractFn(appSource, "wpTemplatesLib"),
    extractFn(appSource, "plainAmountText"),
    extractFn(appSource, "parseMoney"),
    extractFn(appSource, "misstatements"),
    extractFn(appSource, "wpNum"),
    extractFn(appSource, "figure"),
    extractFn(appSource, "wpMoney"),
    extractFn(appSource, "exceptionOutcome"),
    extractFn(appSource, "inferTimelinePhase"),
    extractFn(appSource, "resolveTimelineStepStatus"),
    extractFn(appSource, "sampleStratumLabel"),
    extractFn(appSource, "sampleReferenceLabel"),
    extractFn(appSource, "sampleSourceRowLabel"),
    extractFn(appSource, "sampleEvidenceLabel"),
    "this.helpers = { currencySymbolFor, formatMoney, formatMoney2, parseMoney, misstatements, exceptionOutcome, inferTimelinePhase, resolveTimelineStepStatus, sampleStratumLabel, sampleReferenceLabel, sampleSourceRowLabel, sampleEvidenceLabel };",
  ].join("\n\n");
  const templates = {};
  vm.runInNewContext(fs.readFileSync(path.join(REPO_ROOT, "wp-templates.js"), "utf8"), { window: templates }, { filename: "wp-templates.js" });
  const sandbox = {
    window: templates,
    state: { preferences: { currency: "USD", currencySymbol: "$" } },
    getActiveEngagement: () => null,
    ...extraGlobals,
  };
  vm.runInNewContext(code, sandbox, { filename: "app-helpers.js" });
  return sandbox.helpers;
}

test("negative amounts are shown in brackets, as accountants write them, and respects engagement currency", () => {
  const { currencySymbolFor, formatMoney, formatMoney2 } = loadAppHelpers();
  assert.equal(currencySymbolFor({ currency: "ZAR" }), "R");
  assert.equal(currencySymbolFor({ currency: "ZAR", currencySymbol: "$" }), "R");
  assert.equal(currencySymbolFor({ currency: "USD" }), "$");
  assert.equal(currencySymbolFor({ currency: "EUR" }), "€");
  assert.equal(currencySymbolFor({ currency: "GBP" }), "£");
  assert.equal(currencySymbolFor({ currency: "CHF" }), "CHF");

  assert.equal(formatMoney2(-42000, { currency: "USD" }), "($42,000.00)");
  assert.equal(formatMoney2(-42000, { currency: "ZAR" }), "(R42,000.00)");
  assert.equal(formatMoney(42000, { currency: "ZAR" }), "R42,000");
  assert.equal(formatMoney2(-42000, { currency: "EUR" }), "(€42,000.00)");
  assert.equal(formatMoney2(-42000, { currency: "GBP" }), "(£42,000.00)");
  assert.equal(formatMoney2(-42000, { currency: "CHF" }), "(CHF 42,000.00)");
  assert.equal(formatMoney2(-0.0, { currency: "ZAR" }), "R0.00");
});

test("typed amounts read a decimal comma as a decimal, never as thousands", () => {
  const { parseMoney, formatMoney } = loadAppHelpers();
  assert.equal(parseMoney("R 1 000,50"), 1000.5);
  assert.equal(parseMoney("1.234,56"), 1234.56);
  assert.equal(parseMoney("1,234.56"), 1234.56);
  assert.equal(parseMoney("400,000"), 400000);
  assert.equal(parseMoney("(250.00)"), -250);
  assert.equal(parseMoney("1,2m"), null);
  assert.equal(formatMoney("1 000,50", { currency: "ZAR" }), "R1,000.5");
});

test("misstatements summary deduplicates linked adjusted exceptions and excludes cleared non-misstatements", () => {
  const { misstatements } = loadAppHelpers();
  const eng = {
    materiality: { om: 100000, pm: 75000, ct: 5000 },
    materialityConfirmedBy: "Partner",
    materialityConfirmedAt: "2026-12-26",
    journals: [
      { id: "JNL-0001", type: "AUD", status: "Posted", amount: 68500, section: "Inventory", exceptionRef: "EXC-0001", drAccount: "5000", crAccount: "1200" },
    ],
    exceptions: [
      { id: "EXC-0001", status: "Adjusted", variance: 68500, section: "Inventory", sourceRef: "INV-01", disposition: "Adjusted via JNL-0001", clearedEvidence: "JNL-0001" },
      { id: "EXC-0002", status: "Cleared", variance: 68250, section: "Revenue", sourceRef: "REV-01", disposition: "Cleared with signed delivery note", clearedEvidence: "EV-01" },
      { id: "EXC-0003", status: "Cleared", variance: 68250, section: "Payables", sourceRef: "AP-01", disposition: "Timing difference confirmed", clearedEvidence: "EV-02" },
    ],
  };
  const mis = misstatements(eng);
  assert.equal(mis.correctedRows.length, 1);
  assert.equal(mis.corrected, 68500);
  assert.equal(mis.uncorrectedRows.length, 0);
  assert.equal(mis.uncorrected, 0);
});

test("agent-hub infers ISA phases and records completed step status without prematurely completing the run", () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "eaf-hub-test-"));
  try {
    const paths = { dataRoot: tmpDir };
    const started = startAgentRun(paths, { agentName: "AuditAgent", engagementId: "eng-1", phase: "00_setup" });
    const runId = started.run.runId;

    const s1 = logAgentEvent(paths, runId, { tool: "import_tb", summary: "Imported trial balance" });
    const s2 = logAgentEvent(paths, runId, { tool: "reconcile_tb_gl", summary: "Reconciled TB to GL" });
    const s3 = logAgentEvent(paths, runId, { tool: "seal_engagement", summary: "Sealed engagement archive" });

    assert.equal(s1.event.phase, "01_data_ingestion");
    assert.equal(s1.event.status, "completed");
    assert.equal(s2.event.phase, "03_reconciliation");
    assert.equal(s3.event.phase, "09_review_seal");

    const midRun = getAgentRun(paths, runId);
    assert.equal(midRun.status, "running");

    const done = completeAgentRun(paths, runId, { summary: "Finished audit" });
    assert.equal(done.run.status, "completed");
    assert.equal(done.event.phase, "09_review_seal");

    const events = readAgentEvents(paths, { runId });
    assert.equal(events.length, 5);
    assert.equal(inferPhaseFromEvent({ tool: "select_sample" }), "04_sampling");
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test("frontend timeline helpers resolve completed status and infer phase for legacy events", () => {
  const { inferTimelinePhase, resolveTimelineStepStatus } = loadAppHelpers();
  assert.equal(inferTimelinePhase({ phase: "00_setup", tool: "export_working_paper" }), "07_working_papers");
  assert.equal(inferTimelinePhase({ phase: "00_setup", summary: "Closeout sign-off verified" }), "09_review_seal");
  assert.equal(resolveTimelineStepStatus({ status: "running", tool: "import_tb" }, { status: "completed" }, true), "completed");
  assert.equal(resolveTimelineStepStatus({ status: "running", durationMs: 42 }, { status: "running" }, true), "completed");
  assert.equal(resolveTimelineStepStatus({ status: "running" }, { status: "running" }, false), "completed");
  assert.equal(resolveTimelineStepStatus({ status: "running" }, { status: "running" }, true), "running");
});

test("sample fallback helpers and review/switcher UI invariants are present in app.js", () => {
  const { sampleStratumLabel, sampleReferenceLabel, sampleSourceRowLabel, sampleEvidenceLabel } = loadAppHelpers();
  assert.equal(sampleStratumLabel({ stratum: "", docType: "GL Transaction" }), "GL Transaction");
  assert.equal(sampleReferenceLabel({ reference: "", doc: { invoiceNo: "INV-99" } }), "INV-99");
  assert.equal(sampleSourceRowLabel({ sourceRow: "", doc: { sourceRow: "row-12" } }), "row-12");
  assert.equal(sampleEvidenceLabel({ evidenceRefs: ["EV-001", "EV-002"] }), "EV-001, EV-002");

  // Engagement switcher triggers refreshDisk(true) before renderAll()
  assert.match(appSource, /refreshSeq \+= 1;\s*saveState\(\);\s*refreshDisk\(true\);\s*renderAll\(\);/);
  // Review landing tab surfaces SR-01..SR-14 summary card
  assert.match(appSource, /id="srChecklistSummaryCard"/);
  assert.match(appSource, /id="srChecklistSummaryCard"[^`]*\$\{srDone\} of \$\{srItems\.length\} review checks recorded/);
});

function extractConst(source, name) {
  const re = new RegExp("const " + name + " = [\\[{]");
  const match = re.exec(source);
  assert.ok(match, "Expected const " + name + " in app.js");
  const open = source[match.index + match[0].length - 1];
  const close = open === "[" ? "]" : "}";
  let depth = 0;
  for (let i = match.index + match[0].length - 1; i < source.length; i += 1) {
    if (source[i] === open) depth += 1;
    else if (source[i] === close) {
      depth -= 1;
      if (depth === 0) return source.slice(match.index, i + 1) + ";";
    }
  }
  throw new Error("Unterminated const " + name);
}

function loadLeadSheetHelpers(scheme = "caseware") {
  const catalogSource = fs.readFileSync(path.join(REPO_ROOT, "catalog.js"), "utf8");
  const names = [
    "schemeRefForArea", "wpSectionLibrary", "wpSectionLibraryAreas", "wpFindAreaDef", "wpLegacyLeadAreaDef",
    "wpSchemeAreaDef", "wpIsExistingLegacyLead", "wpSectionHasRecordedWork", "wpIsDormantSection",
    "wpActiveScopedSections", "leadSheetDef", "wpSectionKeyAliases", "wpSectionMatchesKey", "leadSheetSection",
    "wpAccountField", "normalizeLeadAccount", "normalizeLeadSheetBlock", "wpLeadHasAdjustmentColumns",
    "leadSheetBlock", "leadSheetCodes", "wpNum", "wpNormalizeAccountKey", "wpReconSectionLabel",
    "inferReconSection", "wpLeadAdjustmentTotals",
  ];
  const sandbox = { window: {}, activeScheme: scheme, console };
  vm.createContext(sandbox);
  vm.runInContext(catalogSource, sandbox);
  sandbox.CAT = sandbox.window.EAF_CATALOG;
  vm.runInContext(names.map((n) => extractFn(appSource, n)).join("\n") + "\nthis.out = {" + names.join(",") + "};", sandbox);
  return sandbox.out;
}

function karooLikeEngagement() {
  const acct = (accountCode, accountName, priorYear, unadjusted, adjustments = 0) => ({
    accountCode, accountName, priorYear, unadjusted, adjustments,
    final: unadjusted + adjustments, variance: unadjusted + adjustments - priorYear,
  });
  const sec = (code, areaId, name, accounts, extra = {}) => ({
    code, areaId, name, status: "COMPLETED", assertions: [], procedures: [{ ref: code + ".1", status: "Completed" }],
    schedules: { [code + ".1"]: { status: "COMPLETED", conclusion: name + " concluded" } },
    leadSheet: { accounts, schedules: {}, conclusion: name + " concluded" }, ...extra,
  });
  return {
    id: "eng-karoo", currency: "ZAR",
    sections: [
      sec("OB", "A01", "Opening balances", []),
      sec("420", "A07", "Cash and cash equivalents", [acct("1000", "Cash at Bank", 842500, 1099914.99)]),
      sec("430", "A05", "Trade and other receivables", [acct("1100", "Trade Receivables Control", 1285000, 1579000), acct("1120", "Prepayments", 96000, 114000)]),
      sec("INV", "A23", "Inventory", [acct("1200", "Inventory - Valves", 1420000, 1600000)]),
      sec("305", "A04", "Property, plant and equipment", [acct("1500", "PPE - Land (Cost)", 3200000, 3200000)]),
      sec("INT", "A27", "Intangible assets", [acct("1600", "Intangibles - Software (Cost)", 280000, 355000)]),
      sec("630", "A06", "Trade and other payables", [acct("2000", "Trade Payables Control", -985000, -1155400)]),
      sec("805", "A12", "Share capital and statutory records", [acct("3000", "Share Capital", -500000, -500000)]),
      sec("750", "750", "Other expenses", [acct("5250", "Freight, Courier & Logistics", 412000, 419500, 68500)]),
      sec("JM", "A20", "Journals and management override", []),
      sec("GC", "A22", "Subsequent events and going concern", []),
    ],
  };
}

test("lead sheets read engine account fields (accountCode/priorYear/unadjusted/final) as code/name/cy/py", () => {
  const h = loadLeadSheetHelpers();
  const eng = karooLikeEngagement();
  const cash = h.leadSheetBlock(eng, "420");
  assert.equal(cash.accounts[0].code, "1000");
  assert.equal(cash.accounts[0].name, "Cash at Bank");
  assert.equal(cash.accounts[0].cy, 1099914.99);
  assert.equal(cash.accounts[0].py, 842500);
  assert.equal(h.wpLeadHasAdjustmentColumns(cash), true);

  const opex = h.leadSheetBlock(eng, "750").accounts[0];
  assert.equal(opex.cy, 488000, "current year uses the final balance after adjustments");
  assert.equal(opex.adjustments, 68500);
  const totals = h.wpLeadAdjustmentTotals(h.leadSheetBlock(eng, "750"));
  assert.equal(totals.unadjusted, 419500);
  assert.equal(totals.adjustments, 68500);
  assert.equal(totals.final, 488000);

  // update_schedule account shape { code, name, balance }
  const simple = h.normalizeLeadAccount({ code: "1200", name: "Trade Receivables", balance: 10000 });
  assert.equal(simple.cy, 10000);
  // Existing renderer fields are not overwritten
  const native = h.normalizeLeadAccount({ code: "1", cy: 5, py: 4, final: 9, priorYear: 8 });
  assert.equal(native.cy, 5);
  assert.equal(native.py, 4);
});

test("workpapers resolve OB/JM/GC/INV/INT by section code and show worked optional sections", () => {
  const h = loadLeadSheetHelpers();
  const eng = karooLikeEngagement();
  const codes = h.leadSheetCodes(eng);
  for (const code of ["OB", "420", "INV", "INT", "JM", "GC"]) assert.ok(codes.includes(code), code + " missing from lead sheet codes");
  assert.equal(h.wpActiveScopedSections(eng).length, eng.sections.length, "worked INV/INT are in scope");
  for (const key of ["OB", "A01", "JM", "GC"]) {
    const block = h.leadSheetBlock(eng, key);
    assert.ok(block, key + " should resolve to a lead sheet block");
    assert.ok(block.schedules[h.leadSheetSection(eng, key).code + ".1"], key + " schedules merged");
  }
  assert.equal(h.leadSheetSection(eng, "A23").code, "INV");
  assert.ok(h.wpFindAreaDef("OB"), "OB resolves to its catalogue area");
  assert.equal(h.wpFindAreaDef("GC").areaId, "A22");

  // An untouched optional template stays dormant; explicit scoped:false always hides.
  const untouched = { code: "INV", areaId: "A23", status: "DRAFT", leadSheet: { accounts: [], schedules: {} }, schedules: {}, procedures: [] };
  assert.equal(h.wpIsDormantSection(untouched), true);
  assert.equal(h.wpIsDormantSection({ ...eng.sections[3], scoped: false }), true);
});

test("TB/GL section column maps accounts to the engagement lead sheets and CaseWare fallbacks", () => {
  const h = loadLeadSheetHelpers();
  const eng = karooLikeEngagement();
  const label = (accountCode, accountName = "", e = eng) => h.inferReconSection({ section: "", accountCode, accountName }, e);
  assert.match(label("1000", "Cash at Bank - FNB Business Current Account"), /^420 · /);
  assert.match(label("1100", "Trade Receivables Control"), /^430 · /);
  assert.match(label("1200", "Inventory - Industrial Valves"), /^INV · /);
  assert.match(label("1500", "PPE - Warehouse Land & Buildings (Cost)"), /^305 · /);
  assert.match(label("3000", "Share Capital (1,000 Ordinary Shares)"), /^805 · /);
  assert.match(label("01000", ""), /^420 · /, "leading zeros normalise");
  assert.match(label(1000, ""), /^420 · /, "numeric account codes normalise");

  const bare = { sections: [] };
  assert.match(label("1000", "Cash at Bank", bare), /^420 · /);
  assert.match(label("1100", "Trade Receivables Control", bare), /^430 · /);
  assert.match(label("1200", "Inventory - Valves", bare), /^INV · /);
  assert.match(label("1500", "PPE - Equipment (Cost)", bare), /^305 · /);
  assert.match(label("1600", "Intangibles - Software (Cost)", bare), /^INT · /);
  assert.match(label("2500", "Long-Term Borrowings - WesBank Facility", bare), /^550 · /);
  assert.match(label("3000", "Share Capital", bare), /^805 · /);
  assert.match(label("4200", "Interest Received - Call Deposit", bare), /^OI · /);
  assert.match(label("5000", "Cost of Sales - Hardware", bare), /^720 · /);
  assert.match(label("5800", "Finance Costs - WesBank Facility Interest", bare), /^FC · /);

  const intl = loadLeadSheetHelpers("international");
  assert.match(intl.inferReconSection({ section: "", accountCode: "1000", accountName: "Cash at Bank" }, eng), /^BS-40 · /);
});

test("amounts saved in an exception are plain text, not page markup", () => {
  const drafted = /openAddExceptionModal\(\{\n {10}fields: \{[\s\S]*?exVar: /.exec(appSource);
  assert.ok(drafted, "the drafted exception was not found");
  assert.match(drafted[0], /formatMoney2\(ledgerAmt, eng\)[\s\S]*formatMoney2\(docAmt, eng\)/);
  assert.doesNotMatch(drafted[0], /wpMoney|moneyCell|figure\(/);
});

test("an error the client did not correct is counted once, with its effect on profit", () => {
  const { misstatements, exceptionOutcome } = loadAppHelpers();
  const { outcomes, uncorrected, ...eng } = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, "tests", "fixtures", "exception-outcomes.json"), "utf8"));
  assert.deepEqual(eng.exceptions.map((row) => exceptionOutcome(eng, row)), outcomes);
  assert.equal(misstatements(eng).uncorrectedPlusProjected, uncorrected);
});
