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
    extractFn(appSource, "parseMoney"),
    extractFn(appSource, "misstatements"),
    extractFn(appSource, "inferTimelinePhase"),
    extractFn(appSource, "resolveTimelineStepStatus"),
    extractFn(appSource, "sampleStratumLabel"),
    extractFn(appSource, "sampleReferenceLabel"),
    extractFn(appSource, "sampleSourceRowLabel"),
    extractFn(appSource, "sampleEvidenceLabel"),
    "this.helpers = { currencySymbolFor, formatMoney, formatMoney2, parseMoney, misstatements, inferTimelinePhase, resolveTimelineStepStatus, sampleStratumLabel, sampleReferenceLabel, sampleSourceRowLabel, sampleEvidenceLabel };",
  ].join("\n\n");
  const sandbox = {
    state: { preferences: { currency: "USD", currencySymbol: "$" } },
    getActiveEngagement: () => null,
    ...extraGlobals,
  };
  vm.runInNewContext(code, sandbox, { filename: "app-helpers.js" });
  return sandbox.helpers;
}

test("currency formatting puts minus sign before symbol and respects engagement currency", () => {
  const { currencySymbolFor, formatMoney, formatMoney2 } = loadAppHelpers();
  assert.equal(currencySymbolFor({ currency: "ZAR" }), "R");
  assert.equal(currencySymbolFor({ currency: "ZAR", currencySymbol: "$" }), "R");
  assert.equal(currencySymbolFor({ currency: "USD" }), "$");
  assert.equal(currencySymbolFor({ currency: "EUR" }), "€");
  assert.equal(currencySymbolFor({ currency: "GBP" }), "£");
  assert.equal(currencySymbolFor({ currency: "CHF" }), "CHF");

  assert.equal(formatMoney2(-42000, { currency: "USD" }), "-$42,000.00");
  assert.equal(formatMoney2(-42000, { currency: "ZAR" }), "-R42,000.00");
  assert.equal(formatMoney(42000, { currency: "ZAR" }), "R42,000");
  assert.equal(formatMoney2(-42000, { currency: "EUR" }), "-€42,000.00");
  assert.equal(formatMoney2(-42000, { currency: "GBP" }), "-£42,000.00");
  assert.equal(formatMoney2(-42000, { currency: "CHF" }), "-CHF 42,000.00");
  assert.equal(formatMoney2(-0.0, { currency: "ZAR" }), "R0.00");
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
  assert.match(appSource, /Senior Review Checklist \(SR-01–SR-/);
});
