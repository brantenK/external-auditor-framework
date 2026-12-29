// A made-up auditor's work on the expenses of a made-up client: what each invoice said, what was asked and what was found.
// No person, business or number here is real.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const FULL = path.join(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "examples", "apex-widgets-full-fy2026");
// The example client's figures, moved back a year so that the work falls after the year end.
const lastYear = (text) => text.replace(/2025/g, "2024").replace(/2026/g, "2025");
const cells = (line) => [...line.matchAll(/(?:^|,)(?:"([^"]*)"|([^,]*))/g)].map((found) => found[1] ?? found[2]);
const cell = (value) => (/,/.test(value) ? `"${value}"` : value);
const rows = (name) => {
  const [head, ...lines] = lastYear(fs.readFileSync(path.join(FULL, name), "utf8")).trim().split(/\r?\n/);
  const keys = cells(head);
  return lines.map((line) => Object.fromEntries(cells(line).map((value, at) => [keys[at], value])));
};
// Every account that is not income, an expense or equity is put in the bank account, so the file has five sections to finish and not twenty-one.
const place = (code) => (/^6/.test(code) ? null : /^4/.test(code) ? ["4000", "Revenue - Widget Sales"]
  : code === "3000" ? ["3000", "Share Capital"] : /^3/.test(code) ? ["3100", "Retained Earnings"] : ["1000", "Cash at Bank - Current Account"]);
const money = (value) => value.toFixed(2);

function trialBalance(name) {
  const sums = new Map();
  for (const row of rows(name)) {
    const [code, title] = place(row.accountCode) || [row.accountCode, row.accountName];
    const at = sums.get(code) || [title, 0];
    at[1] += Number(row.debit) - Number(row.credit);
    sums.set(code, at);
  }
  return `accountCode,accountName,debit,credit\n${[...sums].sort().map(([code, [title, net]]) => `${code},${cell(title)},${money(Math.max(net, 0))},${money(Math.max(-net, 0))}`).join("\n")}\n`;
}

export const TB = trialBalance("trial-balance.csv");
export const PRIOR_TB = trialBalance("prior-trial-balance.csv");
export const GL = `date,reference,accountCode,accountName,description,debit,credit\n${rows("general-ledger.csv").map((row) => {
  const [code, title] = place(row.accountCode) || [row.accountCode, row.accountName];
  return [row.date, row.reference, code, title, row.description, row.debit, row.credit].map(cell).join(",");
}).join("\n")}\n`;
export const debits = (text) => text.trim().split("\n").slice(1).reduce((sum, line) => sum + Number(cells(line)[2]), 0);

export const DOCUMENTS = [
  "Rent and utility invoices 2025", "Insurance policy and premium invoice", "Audit and legal invoices 2025", "Marketing invoices and reports 2025",
  "Repair invoices and job cards 2025", "IT hosting invoices 2025", "Attorney letter 14 January 2026", "Invoices received January 2026",
  "Payroll summary 2025", "Loan and lease schedules", "Fixed asset register 2025", "Meeting with the finance manager 12 February 2026",
  "Draft financial statements 2025", "Corrected trial balance 20 February 2026", "Client documents",
];

const vat = (amount) => Math.round(amount * 15) / 100;
const paid = (date, invoiceNumber, supplier, description, excl, evidenceRef, work) => ({
  doc: { date, invoiceNumber, supplier, description, excl, vat: vat(excl), evidenceRef },
  work: { companyName: "Yes", vatCorrect: "Tax shown", casts: "Totals agree", capital: "No", classification: "Yes", ...work },
});

/** What the auditor saw for one ledger entry, found by its reference. */
export function invoiceFor(reference) {
  const [kind, , month = "", line = ""] = reference.split("-");
  const day = (at) => `2025-${month}-${at}`;
  if (reference.startsWith("ACC-YE")) return paid("2025-12-30", "NGA-0912", "Northgate Auditors Inc.", "Interim visit for the 2025 audit", 29500, "Audit and legal invoices 2025",
    { received: "Timesheets for the interim visit, 6 October to 12 December", approvedBy: "L. Pillay, finance director" });
  if (reference === "PRO-2025-01-01") return paid("2025-03-20", "NGA-0688", "Northgate Auditors Inc.", "Final account for the 2024 audit", 28000, "Audit and legal invoices 2025",
    { received: "Timesheets, all dated November and December 2024", approvedBy: "L. Pillay, finance director", classification: "Belongs to last year", exception: "28000",
      answer: "The work was done before the end of 2024 and was not accrued then. The client agreed on 18 February and posted the correction." });
  if (kind === "PRO") return paid("2025-10-27", "MSA-1174", "Mabena Steyn Attorneys", "Review of the distributor contracts", 18500, "Audit and legal invoices 2025",
    { received: "Signed advice and the four reviewed contracts", approvedBy: "L. Pillay, finance director" });
  if (kind === "JNL") return { alternative: true, doc: {}, work: { received: "Attorney's letter of 14 January 2026", approvedBy: "L. Pillay, finance director" },
    reason: "A provision, so there is no invoice. The attorney's letter says a payout to a former distributor is probable, between 8,000 and 12,000." };
  if (kind === "RNT") return paid(day("01"), `KIP-25${month}`, "Kopanong Industrial Park (Pty) Ltd", "Rent, rates and metered utilities, Unit 4", 11400, "Rent and utility invoices 2025",
    { received: "Lease, and the month's meter reading signed on site", approvedBy: "T. Naidoo, operations manager" });
  if (kind === "INS") return paid("2025-01-06", "HCI-2218", "Halden Commercial Insurers Ltd", "One twelfth of the yearly premium of 37,200", 3100, "Insurance policy and premium invoice",
    { received: "Policy schedule, cover 1 January to 31 December 2025", approvedBy: "L. Pillay, finance director",
      answer: "One invoice for the year, spread over twelve months. Recalculated: 37,200 divided by 12 is 3,100." });
  if (kind === "IT") return paid(day("14"), `CCH-${month}25`, "Cedar Cloud Hosting (Pty) Ltd", "ERP hosting and licences for the month", 4150, "IT hosting invoices 2025",
    { received: "Hosting report and the user list for the month", approvedBy: "R. Adams, IT manager" });
  if (line === "01") return paid(day("23"), `BFM-${month}7`, "Brightline Field Marketing CC", "Trade stand and travel to the regional show", 4200, "Marketing invoices and reports 2025",
    { received: "Campaign report with dated photos of the stand", approvedBy: "K. Jacobs, sales manager" });
  if (month === "12") {
    const own = paid(day("22"), "118", "J. Moyo Welding", "Repair of the press guard", 3750, "Repair invoices and job cards 2025",
      { received: "Job card signed by the plant foreman", approvedBy: "T. Naidoo, operations manager", vatCorrect: "Supplier not registered" });
    own.doc.vat = 0;
    return own;
  }
  return paid(day("24"), `VPS-${month}25`, "Vukani Plant Services (Pty) Ltd", "Monthly service of the packing line", month === "04" ? 3450 : 3750, "Repair invoices and job cards 2025",
    { received: "Job card signed by the plant foreman", approvedBy: "T. Naidoo, operations manager",
      ...(month === "04" ? { exception: "300", answer: "The clerk posted the quote and not the invoice. The other eleven repair invoices for the year were then checked and all agree, so this is the only one." } : {}) });
}

export const EXCEPTIONS = {
  28000: { source: "PRO-2025-01-01, invoice NGA-0688", expected: "Expensed in 2024, when the work was done", actual: "28,000.00 expensed in March 2025", assertion: "Cut-off", next: "AUD",
    evidence: "Corrected trial balance 20 February 2026", note: "Client moved 28,000.00 to opening retained earnings. Agreed to the corrected trial balance." },
  300: { source: "MKT-2025-04-02, invoice VPS-0425", expected: "3,450.00 as on the invoice", actual: "3,750.00 posted from the quote", assertion: "Accuracy", next: "OVR",
    evidence: "Repair invoices and job cards 2025", note: "All twelve repair invoices for the year checked. This is the only difference, and it is below clearly trivial." },
};

export const OCCURRENCE = "The expenses tested happened and belong to the client. Thirteen of the fourteen entries were agreed to an invoice in the client's name and to something that shows the goods or services arrived. The fourteenth is a provision, supported by the attorney's letter. "
  + "Two errors were found. Last year's audit fee of 28,000.00 was expensed this year, and the client has corrected it. One repair was posted 300.00 too high; all twelve repair invoices were checked and it is the only one. "
  + "Payroll, depreciation, amortisation, bank charges and finance costs were not sampled here. They are covered by the calculations described under Analytical and Completeness.";
