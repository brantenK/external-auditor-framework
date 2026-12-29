import test from "node:test";
import assert from "node:assert/strict";
import { evaluateAreaSchedule, sectionLib, wpTemplates } from "../../tools/area-bridge.mjs";

const SCHEDULES = sectionLib.AREAS.flatMap((area) => area.schedules);
const CONTEXT = { currency: "ZAR", currencySymbol: "R", yearEnd: "2026-12-31" };
const evaluate = (ref, rows, extra = {}) => evaluateAreaSchedule(ref, { ...extra, rows }, CONTEXT);

test("no schedule agrees on blank, unrecognised or meaningless rows", () => {
  assert.equal(SCHEDULES.length, 131);
  for (const { ref, fields } of SCHEDULES) {
    const text = Object.fromEntries(fields.map((f) => [f, "zzz"]));
    const name = { [fields[0]]: "Item A" };
    for (const [kind, rows] of Object.entries({
      empty: [], blank: [{}], template: [Object.fromEntries(fields.map((f) => [f, ""]))],
      unrecognised: [{ foo: "bar", nonsense: 12 }], text: [text], name: [name],
    })) {
      const { status } = evaluate(ref, rows);
      assert.notEqual(status, "Agreed", `${ref} agreed on ${kind} rows`);
      if (kind !== "text" && kind !== "name") assert.notEqual(status, "Recorded", `${ref} recorded ${kind} rows`);
    }
  }
});

test("no schedule agrees when every amount contradicts the others", () => {
  for (const { ref, fields } of SCHEDULES) {
    for (let k = 3; k < 9; k += 1) {
      const row = Object.fromEntries(fields.map((f, i) => [f, String((((i + 1) * k * 7919) % 9973) + 0.37)]));
      assert.notEqual(evaluate(ref, [row]).status, "Agreed", `${ref} agreed on contradictory amounts`);
    }
  }
});

test("schedules still agree when the amounts do", () => {
  const cases = {
    "65.20": { Month: "Jan", "Payroll total": "1 000,50", GL: "1,000.50" },
    "305.10": { "Asset class": "Plant", "Cost opening": 360000, Additions: 60000, "Cost closing": 420000, "Accumulated depreciation": 20000, "Carrying value": 400000, TB: 400000 },
    "430.10": { "Debtor code": "D1", Current: 700, "30 days": 300, Total: 1000, "Control account": 1000 },
    "420.10": { "Bank account": "Main", "CY TB": 500, "PY TB": 400, Statement: 500, Confirmation: 500 },
    "347.40": { Facility: "F1", Opening: 100, Advances: 50, Interest: 10, Repayments: 60, Closing: 100, Maturity: "2028", Approval: "MIN-4" },
    "395.30": { Category: "PPE", Opening: 100, "Income statement": 20, Equity: 0, "Other changes": 0, Closing: 120 },
    "795.20": { Component: "Current tax", "Current year": 100, "Prior adjustment": 5, Ledger: 105 },
    "OB.10": { Account: "1000", "Final prior TB": 100, "Opening GL": 100 },
    "OB.30": { "Prior retained income": 100, "Prior profit": 20, Dividends: 10, Transfers: 0, "GL opening": 110 },
    "AR.20": { Account: "1000", Opening: 0, Debits: 50, Credits: 20, "TB balance": 30 },
    "AR.30": { Subledger: "Debtors", "Source amount": 50, "GL amount": 50 },
    "FA.20": { Instrument: "Units", Opening: 100, Acquisitions: 20, Disposals: 5, "Value change": 5, Closing: 120 },
  };
  for (const [ref, row] of Object.entries(cases)) {
    const result = evaluate(ref, [row]);
    assert.equal(result.status, "Agreed", `${ref}: ${JSON.stringify(result.alerts)} ${JSON.stringify(result.variances)}`);
    const blankRow = Object.fromEntries(Object.keys(row).map((k) => [k, ""]));
    assert.equal(evaluate(ref, [row, blankRow]).status, "Agreed", `${ref} with an unused row`);
  }
});

test("a one-sided comparison stays open and says what is missing", () => {
  const tax = evaluate("795.20", [{ Component: "Current tax", "Current year": 100, "Prior adjustment": 5 }]);
  assert.equal(tax.status, "Open");
  assert.match(tax.alerts.join(" "), /Enter Ledger to compare/);
  const opening = evaluate("OB.10", [{ Account: "1000" }]);
  assert.equal(opening.status, "Open");
  assert.match(opening.alerts.join(" "), /Enter Final prior TB and Opening GL/);
  const rolled = evaluate("OB.10", [{ accountCode: "1000", priorClosing: 100, cyOpening: 90 }]);
  assert.equal(rolled.status, "Exception");
});

test("current tax compares the client's charge with the calculation", () => {
  const row = { "Profit before tax": 120830, "Permanent items": 0, "Timing adjustments": 0, Losses: 0, "Applicable rate": "27%" };
  const wrong = evaluate("795.10", [{ ...row, "Current tax": 92400 }]);
  assert.equal(wrong.status, "Exception");
  assert.equal(wrong.rows[0].currentTax, 32624.1);
  assert.equal(wrong.variances[0].amount, 59775.9);
  for (const rate of ["27%", "27", 0.27, "0,27"]) {
    assert.equal(evaluate("795.10", [{ ...row, "Applicable rate": rate, "Current tax": 32624.1 }]).status, "Agreed", String(rate));
  }
  assert.equal(evaluate("795.10", [row]).status, "Open");
});

test("a recorded difference and an unreadable amount are never ignored", () => {
  const recorded = evaluate("65.20", [{ Component: "Pay", "Payroll total": 100, GL: 100, Difference: 40 }]);
  assert.equal(recorded.status, "Exception");
  const unreadable = evaluate("65.20", [{ Component: "Pay", "Payroll total": "about 100", GL: "0" }]);
  assert.equal(unreadable.status, "Open");
  assert.match(unreadable.alerts.join(" "), /Payroll total: "about 100" is not an amount/);
});

test("a completed register reads Recorded", () => {
  const { status } = evaluate("RP.10", [{
    Party: "Sister Co", Relationship: "Common control", "Control basis": "100% holding", "Effective dates": "2020", Declaration: "D1", "Independent source": "CIPC",
  }]);
  assert.equal(status, "Recorded");
});

test("sales on the tax returns agree to revenue carried as a credit", () => {
  const fields = { "vat.March/April.sales": "60000", "vat.May/June.sales": "30000", "vat.May/June.exempt": "10000" };
  for (const totalCy of [-100000, 100000]) {
    const summary = wpTemplates.summarizeTurnoverRecon({ totalCy, fields });
    assert.equal(summary.afsRevenue, 100000);
    assert.equal(summary.vatVariance, 0);
    assert.equal(summary.reconciled, true);
  }
  assert.equal(wpTemplates.summarizeTurnoverRecon({ totalCy: -120000, fields }).unexplainedVariance, -20000);
});
