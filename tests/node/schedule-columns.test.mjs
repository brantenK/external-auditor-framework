import test from "node:test";
import assert from "node:assert/strict";
import { evaluateAreaSchedule, getScheduleSchema } from "../../tools/area-bridge.mjs";

const CONTEXT = { currency: "ZAR", currencySymbol: "R", yearEnd: "2026-12-31" };
// Rows are keyed by the columns the app offers, so a test fails if the calculator needs one it doesn't show.
function evaluate(ref, ...rows) {
  const { fields } = getScheduleSchema(ref);
  for (const row of rows) for (const label of Object.keys(row)) assert.ok(fields.includes(label), `${ref} has no ${label} column`);
  return evaluateAreaSchedule(ref, { rows }, CONTEXT);
}
const amounts = (result) => Array.from(result.variances, (v) => v.amount);

test("420.30 counts the outstanding items in the adjusted balance", () => {
  const row = { Account: "Main", Statement: 100000, "Outstanding items": -5000, "Adjusted balance": 95000, GL: 95000, Difference: 0 };
  const open = evaluate("420.30", row);
  assert.equal(open.status, "Open");
  assert.deepEqual(amounts(open), []);
  assert.equal(open.metrics.openReconcilingItemCount, 1);
  assert.equal(open.rows[0].adjustedBalance, 95000);
  assert.equal(evaluate("420.30", { ...row, "Clearing date": "2027-01-06" }).status, "Agreed");
  assert.equal(evaluate("420.30", { ...row, "Outstanding items": "5 000,00", GL: 105000, "Adjusted balance": 105000, "Clearing date": "2027-01-06" }).status, "Agreed");
  assert.deepEqual(amounts(evaluate("420.30", { ...row, "Adjusted balance": 100000, "Clearing date": "2027-01-06" })), [5000]);
});

test("420.30 says how to enter outstanding payments when the sign is the reason", () => {
  const result = evaluate("420.30", { Account: "Main", Statement: 100000, "Outstanding items": 5000, GL: 95000 });
  assert.equal(result.status, "Exception");
  assert.deepEqual(amounts(result), [10000]);
  assert.match(result.alerts.join(" "), /minus/);
});

test("420.30 still reads deposits and payments given separately", () => {
  const { status, rows } = evaluateAreaSchedule("420.30", { rows: [{ account: "Main", statementBalance: 100, depositsInTransit: 20, outstandingPayments: 30, ledgerBalance: 90, clearingDate: "2027-01-04" }] }, CONTEXT);
  assert.equal(status, "Agreed");
  assert.equal(rows[0].adjustedBalance, 90);
});

test("FC.20 compares the recalculated interest with the ledger", () => {
  const row = { Facility: "Term loan", Start: "2026-01-01", End: "2026-12-31", Principal: 420000, Rate: 0.0925, "Day basis": 365, Expected: 38850, "Ledger interest": 38850, "GL difference": 0 };
  for (const rate of [0.0925, "9.25", 9.25, "9.25%", "9,25", "9,25%"]) assert.equal(evaluate("FC.20", { ...row, Rate: rate }).status, "Agreed", String(rate));
  assert.deepEqual(amounts(evaluate("FC.20", { ...row, "Ledger interest": 40000, "GL difference": 1150 })), [1150]);
  assert.deepEqual(amounts(evaluate("FC.20", { ...row, Expected: 38000 })), [-850]);
  const { "Ledger interest": _, ...unposted } = row;
  const open = evaluate("FC.20", unposted);
  assert.equal(open.status, "Open");
  assert.deepEqual(amounts(open), []);
  assert.match(open.alerts.join(" "), /Ledger interest/);
  assert.equal(evaluate("FC.20", { ...unposted, "GL difference": 700 }).status, "Exception");
  assert.equal(evaluate("FC.20", { ...row, "Day basis": 0 }).status, "Exception");
});

test("a rate typed as a percentage means the same on every interest and tax schedule", () => {
  for (const rate of [0.1, 10, "10%"]) {
    assert.equal(evaluate("550.40", { Facility: "F", Principal: 1000, Rate: rate, Days: 365, Interest: 100 }).status, "Agreed", `550.40 ${rate}`);
    assert.equal(evaluate("II.20", { Loan: "L", "Average balance": 1000, Rate: rate, Period: 365, Recognised: 100 }).status, "Agreed", `II.20 ${rate}`);
    assert.equal(evaluate("395.10", { "Asset or liability": "A", "Carrying value": 100, "Tax base": 0, Difference: 100, Rate: rate, Source: "TAX" }).rows[0].taxEffect, 10, `395.10 ${rate}`);
  }
});

test("65.50 adds up the deductions in the columns shown", () => {
  const row = { "Employee code": "E1", "Tax basis": "Monthly table", "IRP5 ref": "I-1", "Income tax withheld": 100, "Social security": 10, "Employer payroll levy": 5, Payslip: 115 };
  assert.equal(evaluate("65.50", row).status, "Agreed");
  assert.deepEqual(amounts(evaluate("65.50", { ...row, Payslip: 120 })), [5]);
});

test("347.20 compares the closing value with the trial balance", () => {
  const row = { Entity: "Sub", "Opening cost": 100, Additions: 50, Disposals: 20, Impairment: 0, "Closing value": 130, TB: 130, "TB difference": 0 };
  assert.equal(evaluate("347.20", row).status, "Agreed");
  assert.deepEqual(amounts(evaluate("347.20", { ...row, TB: 100 })), [30]);
  assert.deepEqual(amounts(evaluate("347.20", { ...row, "Closing value": 140 })), [10]);
  const { TB: _, ...uncompared } = row;
  assert.equal(evaluate("347.20", uncompared).status, "Open");
  assert.deepEqual(amounts(evaluate("347.20", { ...uncompared, "TB difference": 30 })), [30]);
});

test("795.20 compares every component with its own ledger amount", () => {
  const current = { Component: "Current tax", "Current year": 100, "Prior adjustment": 5, Ledger: 105 };
  const deferred = { Component: "Deferred tax", "Current year": 20, Ledger: 20 };
  assert.equal(evaluate("795.20", current, deferred).status, "Agreed");
  assert.deepEqual(amounts(evaluate("795.20", current, { ...deferred, Ledger: 25 })), [-5]);
  const offsetting = evaluate("795.20", { ...current, Ledger: 90 }, { ...deferred, Ledger: 35 });
  assert.equal(offsetting.status, "Exception");
  assert.deepEqual(amounts(offsetting), [15, -15]);
  assert.deepEqual(amounts(evaluate("795.20", { ...current, Ledger: 125 }, { ...deferred, Ledger: "" })), []);
});

test("INV.60 and IA.20 offer the columns their checks need", () => {
  const stock = { "Stock code": "S1", "Unit cost": 10, Quantity: 100, "Selling price": 9, "Completion costs": 0, "Selling costs": 1, "Write-down": 200 };
  assert.equal(evaluate("INV.60", stock).status, "Agreed");
  const { Quantity: _, ...noQuantity } = stock;
  assert.match(evaluate("INV.60", noQuantity).alerts.join(" "), /Quantity is blank/);
  const licence = { Asset: "Software", "Licence agreement": "LIC-1", Opening: 100, "Available for use": "2025-01-01", Life: 5, Amortisation: 20, Closing: 80, TB: 80 };
  assert.equal(evaluate("IA.20", licence).status, "Agreed");
  assert.equal(evaluate("IA.20", { ...licence, "Licence agreement": "" }).status, "Open");
});
