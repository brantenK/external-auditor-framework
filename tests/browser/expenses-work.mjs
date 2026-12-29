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

export const cellsOf = cells;
/** The example client's books, with its accounts grouped the way a test needs them. */
export function books(place) {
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

  const gl = `date,reference,accountCode,accountName,description,debit,credit\n${rows("general-ledger.csv").map((row) => {
    const [code, title] = place(row.accountCode) || [row.accountCode, row.accountName];
    return [row.date, row.reference, code, title, row.description, row.debit, row.credit].map(cell).join(",");
  }).join("\n")}\n`;
  return { TB: trialBalance("trial-balance.csv"), PRIOR_TB: trialBalance("prior-trial-balance.csv"), GL: gl };
}
export const { TB, PRIOR_TB, GL } = books(place);
export const debits = (text) => text.trim().split("\n").slice(1).reduce((sum, line) => sum + Number(cells(line)[2]), 0);

export const DOCUMENTS = [
  "Rent and utility invoices 2025", "Insurance policy and premium invoice", "Audit and legal invoices 2025", "Marketing invoices and reports 2025",
  "Repair invoices and job cards 2025", "IT hosting invoices 2025", "Attorney letter 14 January 2026", "Invoices received January 2026",
  "Payroll summary 2025", "Loan and lease schedules", "Fixed asset register 2025", "Meeting with the finance manager 12 February 2026",
  "Draft financial statements 2025", "Bank statements 2025", "Prior year signed financial statements 2024", "Sales invoices and timesheets 2025", "Share register", "Client documents",
];

const vat = (amount) => Math.round(amount * 15) / 100;
const paid = (date, invoiceNumber, supplier, description, excl, evidenceRef, { portion, ...work }) => ({
  doc: { date, invoiceNumber, supplier, description, excl, vat: vat(excl), evidenceRef, ...(portion ? { portion } : {}) },
  work: { period: "This year", companyName: "Yes", vatCorrect: "Tax shown", casts: "Totals agree", capital: "No", classification: "Yes", ...work },
});

/** What the auditor saw for one ledger entry, found by its reference. */
export function invoiceFor(reference) {
  const [kind, , month = "", line = ""] = reference.split("-");
  const day = (at) => `2025-${month}-${at}`;
  if (reference.startsWith("ACC-YE")) return paid("2025-12-30", "NGA-0912", "Northgate Auditors Inc.", "Interim visit for the 2025 audit", 29500, "Audit and legal invoices 2025",
    { received: "Timesheets for the interim visit, 6 October to 12 December", approvedBy: "L. Pillay, finance director" });
  if (reference === "PRO-2025-01-01") return paid("2025-03-20", "NGA-0688", "Northgate Auditors Inc.", "Final account for the 2024 audit", 28000, "Audit and legal invoices 2025",
    { received: "Timesheets, all dated November and December 2024", approvedBy: "L. Pillay, finance director", period: "Last year", exception: "28000",
      answer: "The work was done before the end of 2024 and was not accrued then. The client agrees and chose not to correct it, because it is below materiality." });
  if (kind === "PRO") return paid("2025-10-27", "MSA-1174", "Mabena Steyn Attorneys", "Review of the distributor contracts", 18500, "Audit and legal invoices 2025",
    { received: "Signed advice and the four reviewed contracts", approvedBy: "L. Pillay, finance director" });
  if (kind === "JNL") return { alternative: true, doc: { evidenceRef: "Attorney letter 14 January 2026" }, work: { period: "This year", capital: "No", classification: "Yes", received: "Attorney's letter of 14 January 2026", approvedBy: "L. Pillay, finance director" },
    reason: "A provision, so there is no invoice. The attorney's letter says a payout to a former distributor is probable, between 8,000 and 12,000." };
  if (kind === "RNT") return paid(day("01"), `KIP-25${month}`, "Kopanong Industrial Park (Pty) Ltd", "Rent, rates and metered utilities, Unit 4", 11400, "Rent and utility invoices 2025",
    { received: "Lease, and the month's meter reading signed on site", approvedBy: "T. Naidoo, operations manager" });
  if (kind === "INS") return paid("2025-01-06", "HCI-2218", "Halden Commercial Insurers Ltd", "Premium for the year, January to December 2025", 37200, "Insurance policy and premium invoice",
    { received: "Policy schedule, cover 1 January to 31 December 2025", approvedBy: "L. Pillay, finance director", portion: 3100,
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
  28000: { source: "PRO-2025-01-01, invoice NGA-0688", expected: "Expensed in 2024, when the work was done", actual: "28,000.00 expensed in March 2025", assertion: "Cut-off", outcome: "Not corrected",
    evidence: "Meeting with the finance manager 12 February 2026", note: "Timesheets confirm the work was done in 2024. The client agrees that it is an error." },
  300: { source: "MKT-2025-04-02, invoice VPS-0425", expected: "3,450.00 as on the invoice", actual: "3,750.00 posted from the quote", assertion: "Accuracy", outcome: "Clearly trivial",
    evidence: "Repair invoices and job cards 2025", note: "All twelve repair invoices for the year checked. This is the only difference, and it is below clearly trivial." },
};

export const OCCURRENCE = "The expenses tested happened and belong to the client, and all but one belong to this year. Thirteen of the fourteen entries were agreed to an invoice in the client's name and to something that shows the goods or services arrived. The fourteenth is a provision, supported by the attorney's letter. "
  + "Two errors were found. Last year's audit fee of 28,000.00 was expensed this year. The client did not correct it, so it is on the list of uncorrected misstatements. One repair was posted 300.00 too high; all twelve repair invoices were checked and it is the only one. "
  + "Payroll, depreciation, amortisation, bank charges and finance costs were not sampled here. The table above says what covers each of them.";

/** What covers the accounts that had no item in the sample. */
export const COVER = {
  6000: "Recalculated in full: twelve payroll runs of 32,500.00 agreed to the payroll summary and to four employment contracts.",
  6010: "Recalculated in full: twelve payroll runs of 13,500.00 agreed to the payroll summary and to clock cards for March and October.",
  6020: "Payroll tax recalculated for the year. The bonus of 25,000.00 agreed to the board minute, and leave pay of 6,400.00 to days owed times daily pay.",
  6150: "Recalculated on the asset register, asset by asset: 97,200.00.",
  6160: "Recalculated on the asset register: licences of 117,000.00 over five years is 23,400.00.",
  6170: "Bank charges agreed to twelve bank statements. The loss allowance of 15,000.00 was recalculated from the customer ageing.",
  6500: "Interest recalculated on the loan and lease schedules: four payments of 10,200.00 and twelve of 850.00.",
  6510: "Both revaluations recalculated at the central bank's closing rates for 30 June and 31 December.",
};

export const COMMENTARY = {
  6000: "12 runs of 32,500, up from 30,000: a 6% increase, and one post filled for the whole year. Agreed to the payroll summary.",
  6010: "12 runs of 13,500, up from about 12,333: a 6% increase and more overtime in October. Agreed to clock cards.",
  6020: "86,400 payroll tax and benefits, 25,000 bonus and 6,400 leave pay. The bonus was 24,000 last year.",
  6100: "12 months at 11,400, up about 7% as the lease allows, and 4,200 of December electricity accrued at year end.",
  6110: "The yearly premium went from 34,000 to 37,200 when the new press was insured. Agreed to the policy schedule.",
  6120: "Above performance materiality. 28,000 is last year's audit fee (EXC-0001) and 10,000 is a new legal provision. Without them the account falls by 4,000.",
  6130: "12 months at 4,200. One more regional trade show than last year, agreed to the campaign reports.",
  6140: "12 months at 3,750. The service contract went up in January, agreed to the new rate card.",
  6150: "8,100 a month. The press bought in October 2024 has its first full year. Recalculated on the asset register.",
  6160: "1,950 a month. The design licences bought in 2024 have their first full year. Recalculated on the asset register.",
  6170: "Bank charges of 8,160 and a loss allowance of 15,000, against 11,000 last year. The allowance was recalculated from the customer ageing.",
  6180: "Hosting 49,800 and petty cash 5,040. Four more users from January, agreed to the user list.",
  6500: "Interest falls as the loan is paid off. Recalculated on the loan and lease schedules.",
  6510: "4,600 at 30 June and 5,100 at 31 December. Recalculated at the closing rates.",
};

export const CUTOFF = {
  6000: "December payroll is for December work.", 6010: "December payroll is for December work.", 6020: "Bonus and leave pay are for 2025 service.",
  6100: "January's electricity invoice is for December and is accrued, 4,200.00.", 6110: "The policy ends on 31 December, so nothing is prepaid.",
  6120: "Last year's fee of 28,000.00 is in this year, see EXC-0001. The 2025 interim fee is accrued.", 6130: "December show took place on 11 December.",
  6140: "December job card is signed on 22 December.", 6150: "Twelve months charged.", 6160: "Twelve months charged.", 6170: "December bank statement ends on 31 December.",
  6180: "January's hosting invoice is for January and is not in 2025.", 6500: "Interest runs to 31 December.", 6510: "Revalued at the 31 December rate.",
};

/** Each December entry by its ledger reference: document number, its date, when it was received or used, the evidence, and what was found. */
export const BEFORE_YEAR_END = {
  "PAY-2025-12-02": ["Run 12", "2025-12-23", "Work done 1 to 31 December", "Payroll summary 2025", "The run holds the same ten people as November. All of it is December work."],
  "PAY-2025-12-03": ["Run 12", "2025-12-23", "Work done 1 to 31 December", "Payroll summary 2025", "Hours agreed to December clock cards."],
  "PAY-2025-12-04": ["Run 12", "2025-12-23", "Work done 1 to 31 December", "Payroll summary 2025", "Payroll tax recalculated on the December run."],
  "JNL-MAN-2025-01-01": ["Minute 14", "2025-12-12", "Service during 2025", "Client documents", "The board approved the bonus on 12 December for 2025. It was paid in January 2026."],
  "ACC-YE-2025-01-01": ["Leave list", "2025-12-31", "Days owed at 31 December", "Payroll summary 2025", "Days owed times daily pay recalculated for all staff: 6,400.00."],
  "RNT-2025-12-01": ["KIP-2512", "2025-12-01", "December 2025", "Rent and utility invoices 2025", "Agreed to the lease and the December meter reading."],
  "ACC-YE-2025-02-02": ["KIP-2601-E", "2026-01-09", "Electricity used 1 to 31 December", "Invoices received January 2026", "Invoiced in January for December, so the accrual is right."],
  "INS-2025-12-01": ["HCI-2218", "2025-01-06", "Cover 1 January to 31 December", "Insurance policy and premium invoice", "The last twelfth of the premium. Cover ends on 31 December, so nothing is prepaid."],
  "JNL-MAN-2025-03-01": ["No invoice", "2026-01-14", "Claim from a contract that ended in 2025", "Attorney letter 14 January 2026", "The event was in 2025 and a payout is probable, so the provision belongs to 2025."],
  "ACC-YE-2025-02-01": ["NGA-0912", "2025-12-30", "Interim visit, 6 October to 12 December", "Audit and legal invoices 2025", "Agreed to the timesheets of the interim visit."],
  "MKT-2025-12-01": ["BFM-127", "2025-12-23", "Trade show on 11 December", "Marketing invoices and reports 2025", "Agreed to the dated photos of the stand."],
  "MKT-2025-12-02": ["118", "2025-12-22", "Repair finished on 22 December", "Repair invoices and job cards 2025", "The foreman signed the job card on 22 December."],
  "DEP-2025-12-01": ["Register", "2025-12-31", "December 2025", "Fixed asset register 2025", "One twelfth of the yearly charge of 97,200.00."],
  "AMR-2025-12-01": ["Register", "2025-12-31", "December 2025", "Fixed asset register 2025", "One twelfth of the yearly charge of 23,400.00."],
  "IT-2025-12-02": ["Statement 12", "2025-12-31", "December 2025", "Bank statements 2025", "Agreed to the charges on the December statement."],
  "JNL-MAN-2025-02-01": ["Ageing", "2025-12-31", "Customers owing at 31 December", "Client documents", "Recalculated from the customer ageing at 31 December."],
  "IT-2025-12-01": ["CCH-1225", "2025-12-14", "December 2025", "IT hosting invoices 2025", "Agreed to the December hosting report."],
  "PET-2025-12-01": ["Slips 88 to 93", "2025-12-30", "2 to 30 December", "Client documents", "Six slips, all dated December."],
  "LON-PMT-2025-Q4-02": ["Schedule, line 12", "2025-12-31", "1 October to 31 December", "Loan and lease schedules", "Interest for the quarter recalculated."],
  "LSE-2025-12-02": ["Schedule, line 24", "2025-12-31", "December 2025", "Loan and lease schedules", "Interest for the month recalculated."],
  "FX-2025-Q4-01": ["Rates", "2025-12-31", "Balances at 31 December", "Bank statements 2025", "Recalculated at the central bank's closing rate for 31 December."],
};

/** The invoices received in January: account, details, ledger date, amount, number, its date, what it covers, and what was found. */
export const AFTER_YEAR_END = [
  ["6100", "Kopanong Industrial Park, rent", "2026-01-08", 12200, "KIP-2601", "2026-01-01", "January 2026", "January rent. Not a 2025 cost."],
  ["6100", "Kopanong Industrial Park, electricity", "2026-01-12", 4200, "KIP-2601-E", "2026-01-09", "Used 1 to 31 December 2025", "A 2025 cost. It is accrued in 2025, see ACC-YE-2025-02-02."],
  ["6180", "Cedar Cloud Hosting", "2026-01-15", 4150, "CCH-0126", "2026-01-14", "January 2026", "The report covers January. Not a 2025 cost."],
  ["6130", "Brightline Field Marketing", "2026-01-26", 4200, "BFM-017", "2026-01-23", "Show on 20 January 2026", "The stand was used in January."],
  ["6140", "Vukani Plant Services", "2026-01-26", 3750, "VPS-0126", "2026-01-24", "Service on 22 January 2026", "The job card is dated 22 January."],
  ["6110", "Halden Commercial Insurers", "2026-01-07", 39600, "HCI-2397", "2026-01-06", "Cover January to December 2026", "The new policy starts on 1 January 2026."],
  ["6120", "Mabena Steyn Attorneys", "2026-01-30", 6500, "MSA-1201", "2026-01-28", "Advice given 19 to 27 January 2026", "All time on the bill is in January."],
  ["6120", "Northgate Auditors, first bill for the year-end visit", "2026-01-30", 15000, "NGA-0940", "2026-01-29", "Visit from 19 January 2026", "The timesheets start on 19 January."],
  ["6180", "Lowveld Office Supplies", "2026-01-19", 1180, "LOS-4471", "2026-01-16", "Delivered 16 January 2026", "The delivery note is dated 16 January."],
  ["6140", "J. Moyo Welding", "2026-01-22", 2900, "121", "2026-01-20", "Repair on 19 January 2026", "The job card is dated 19 January."],
  ["6130", "Veld Travel", "2026-01-28", 3350, "VT-7702", "2026-01-27", "Flights on 20 and 21 January 2026", "The travel was in January."],
];

/** What the work on each sheet shows. */
export const SHEET_CONCLUSIONS = {
  disclosure: "Each class of expense agrees to its note in the draft financial statements. Audit fees are shown separately.",
  analytical: "One movement is above performance materiality, audit and legal fees, and it is explained by EXC-0001 and the new provision. The other thirteen are smaller, and each reason was agreed to a document.",
  completeness: "The ledger agrees to the trial balance on all 14 accounts. No monthly charge is missing or doubled.",
  cutoff: "All 21 December entries belong to 2025. Of the eleven January invoices one is for 2025, and it is accrued. The only cut-off error on this section is last year's audit fee, EXC-0001.",
  journals: "All six year-end journals agree to support. No related party was found among the suppliers.",
  presentation: "None of the items tested is in the wrong class of expense.",
};

export const PROCEDURES = {
  L1: ["Agreed all 14 accounts to the trial balance and the ledger, one at a time. No differences. Last year's column agreed to the signed 2024 financial statements.", "Prior year signed financial statements 2024"],
  L2: ["Compared all 14 accounts with last year. Only audit, legal and professional moved by more than performance materiality of 33,750: up 34,000. Of this 28,000 is last year's audit fee (EXC-0001) and 10,000 is a new legal provision. Each reason is on the Analytical sheet and was agreed to a document.", "Meeting with the finance manager 12 February 2026"],
  L3: ["Added the lead sheet, the class totals and the ledger listing down and across. All come to 1,288,700.00.", "Client documents"],
  O1: ["The sample was chosen from the six accounts made up of supplier invoices: 77 entries worth 414,440.00. No entry is above performance materiality. 14 were chosen by value, worth 154,700.00 or 37.3%.", "Client documents"],
  O2: ["Agreed 13 entries to the supplier's invoice, the approval and proof of receipt. Two errors: last year's audit fee of 28,000.00 (EXC-0001), and a repair posted 300.00 too high (EXC-0002).", "Audit and legal invoices 2025"],
  O3: ["One entry has no invoice: the legal provision of 10,000.00. Its invoice columns are left blank and it is not counted as agreed to an invoice. The attorney's letter supports it: a payout of 8,000 to 12,000 is probable.", "Attorney letter 14 January 2026"],
  C4: ["Read the ledger month by month on the Completeness sheet. Rent, insurance, marketing, repairs, hosting, bank charges, payroll, depreciation and lease interest each have twelve charges. None is missing or doubled.", "Rent and utility invoices 2025"],
  C5: ["Read the eleven invoices received and the payments made in January 2026. One belongs to 2025, December electricity of 4,200.00, and it is accrued. Read the asset additions for repairs treated as assets: none.", "Invoices received January 2026"],
  A6: ["Added the ledger amounts and the invoice amounts separately: 154,700.00 and 144,400.00. The difference is the 10,000.00 provision, which has no invoice, and the 300.00 in EXC-0002.", "Repair invoices and job cards 2025"],
  A7: ["Recalculated VAT at 15% on the 12 invoices that show it: all agree. One supplier is not registered and charged none. All 13 invoices add up.", "Repair invoices and job cards 2025"],
  CO8: ["Agreed all 21 entries posted in December and the eleven invoices received in January 2026, each to its document. All are in the right year. Last year's audit fee, found in the sample, is not, and is recorded as EXC-0001.", "Invoices received January 2026"],
  CL9: ["Read what each of the 14 items was for. The press guard was repaired and not improved, so it is an expense. No item is payroll, an asset or another company's cost.", "Repair invoices and job cards 2025"],
  "P&D10": ["Agreed depreciation, amortisation, audit fees, lease interest and employee costs in notes 4, 9 and 14 to this lead sheet. The audit fee note shows 57,500.00 and says that 28,000.00 is for 2024.", "Draft financial statements 2025"],
  "P&D11": ["Read the VAT number and the words 'Tax invoice' on the 12 invoices with VAT. All are valid. No VAT was claimed on the welder's invoice or on the provision.", "Repair invoices and job cards 2025"],
};

export const CLASSES = {
  6100: "Four of twelve monthly invoices agreed to the lease and meter readings. No errors.",
  6110: "The one invoice for the year agreed to the policy. The monthly charge is one twelfth of it.",
  6120: "All four entries were tested. Last year's audit fee of 28,000.00 is in the wrong year (EXC-0001). The rest is supported.",
  6130: "One of twelve agreed to the invoice and the campaign report. No errors.",
  6140: "Two agreed to job cards, then all twelve after a posting error of 300.00 (EXC-0002). No other error.",
  6180: "Two hosting invoices agreed to the hosting report and user list. No errors.",
};

export const JOURNALS = {
  "jnl.gl.lines": "6", "jnl.gl.value": "90100", "jnl.gl.treatment": "All six year-end journals read and agreed to support",
  "jnl.sub.lines": "164", "jnl.sub.value": "1198600", "jnl.sub.treatment": "Sampled or recalculated, see Occurrence testing",
  "jnl.pres.lead.agreedTo": "Statement of comprehensive income", "jnl.pres.lead.ref": "Page 6", "jnl.pres.lead.status": "Agreed",
  "jnl.pres.classes.agreedTo": "Note 14, expenses by nature", "jnl.pres.classes.ref": "Page 19", "jnl.pres.classes.status": "Agreed",
  "jnl.pres.rp.agreedTo": "None found: owners and directors compared with all suppliers", "jnl.pres.rp.ref": "Page 21", "jnl.pres.rp.status": "Agreed",
};

export const MATTERS = [
  { matter: "Last year's audit fee, EXC-0001", amount: "28000", why: "Expensed in the wrong year and not corrected", to: "List of uncorrected misstatements", status: "Reported" },
  { matter: "Legal claim by a former distributor", amount: "10000", why: "Provision depends on the outcome", to: "Note 11, provisions", status: "Cleared" },
];

export const DISCLOSURE = { 6000: "Note 9, employee costs", 6010: "Note 9, employee costs", 6020: "Note 9, employee costs", 6120: "Note 14, with audit fees shown separately", 6150: "Note 4, equipment",
  6160: "Note 5, intangible assets", 6500: "Note 13, finance costs", 6510: "Note 13, finance costs" };

export const CONCLUSION = "Other expenses of 1,288,700.00 are fairly stated in all material respects. The work found two errors. Last year's audit fee of 28,000.00 is in this year and the client did not correct it. "
  + "It is below materiality of 45,000 and performance materiality of 33,750, and is carried to the list of uncorrected misstatements. The other, 300.00, is below clearly trivial and is the only one of its kind. "
  + "Expenses with no item in the sample were recalculated or agreed in full. No related-party cost and no unrecorded invoice was found.";

/** The December entries on an account, for the cut-off sheet. */
export function december(code) {
  const dates = GL.trim().split("\n").slice(1).map(cells).filter((row) => row[2] === String(code) && row[0] >= "2025-12-01").map((row) => row[0]).sort();
  return { linesTested: String(dates.length), earliestDate: dates[0], latestDate: dates[dates.length - 1], afterYeCount: "0" };
}

export const MONTHS = "Payroll, rent, insurance, marketing, repairs, depreciation, amortisation, bank charges, hosting and lease interest have a charge in all twelve months, at the same amount. Loan interest is added every quarter. "
  + "December is higher on four accounts because of the six year-end journals. Audit and legal fees are billed three times a year, and exchange differences are worked out in June and December.";

export const RISK = { section: "750", description: "Expenses are posted without an invoice, in the wrong year or at the wrong amount, because one clerk captures and pays suppliers",
  response: "Agree a sample chosen by value to invoices, approval and proof of receipt. Read the January 2026 invoices for costs of 2025" };
