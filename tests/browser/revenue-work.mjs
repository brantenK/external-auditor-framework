// A made-up auditor's work on the revenue of a made-up client: each invoice and credit note chosen, what was agreed and what was found.
// No person, business or number here is real.
import { books, cellsOf } from "./expenses-work.mjs";

// Revenue and cost of sales keep their own accounts. The rest is grouped, so the file has few other sections to finish.
export const { TB, PRIOR_TB, GL } = books((code) => (/^[45]/.test(code) ? null : /^6/.test(code) ? ["6100", "Operating Expenses"]
  : code === "1100" ? null : code === "3000" ? ["3000", "Share Capital"] : /^3/.test(code) ? ["3100", "Retained Earnings"] : ["1000", "Cash at Bank - Current Account"]));

const lines = GL.trim().split("\n").slice(1).map(cellsOf).map(([date, reference, account, , details, debit, credit]) => ({ date, reference, account, details, amount: Number(credit) - Number(debit) }));
// Interest and dividends have a section of their own.
const revenue = lines.filter((line) => /^4[0-2]/.test(line.account));
const interest = lines.filter((line) => line.account === "4300" && !line.reference.startsWith("INV-DIV"));
const cents = (value) => Math.round(value * 100) / 100;
const say = (value) => Math.abs(value).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const total = (rows) => cents(rows.reduce((sum, line) => sum + line.amount, 0));
const named = (...starts) => revenue.filter((line) => starts.some((start) => line.reference.startsWith(start)));

export const DOCUMENTS = [
  "Sales invoices 2025", "Delivery notes and bills of lading 2025", "Customer orders and price list 2025", "Service contracts and job cards 2025", "Credit notes 2025",
  "January 2026 invoices and credit notes", "VAT returns 2025", "Receivables ledger 2025", "Bank statements 2025", "Property valuation 31 December 2025", "Loan agreements",
  "Fixed asset register 2025", "Prior year signed financial statements 2024", "Draft financial statements 2025", "Adjusted trial balance 2025", "Monthly sales report 2024", "Purchase invoices and stock count 2025",
  "Meeting with the finance manager 12 February 2026", "Expense invoices 2025", "Share register", "Client documents",
];

// Invoices are numbered in date order. The last one of 2024 was 2200, and 2217 was cancelled before it was sent.
const VOID = 2217;
const numbers = new Map();
named("INV-DOM", "INV-SVC", "INV-EXP", "INV-KEY", "OI-SCRAP").sort((a, b) => a.date.localeCompare(b.date)).forEach((line, at) => numbers.set(line.reference, 2201 + at + (2201 + at >= VOID ? 1 : 0)));
const notes = new Map(named("CRN").sort((a, b) => a.date.localeCompare(b.date)).map((line, at) => [line.reference, `CN-${301 + at}`]));
const LAST = Math.max(...numbers.values());
const vat = (amount) => cents(amount * 0.15);
const month = (reference) => reference.match(/-(\d\d)-\d\d$/)[1];
const day = (reference, at) => `2025-${month(reference)}-${at}`;

/** What the auditor saw for one sale chosen, found by its ledger reference. */
export function saleFor(reference) {
  const line = revenue.find((one) => one.reference === reference);
  const docNumber = String(numbers.get(reference) || "");
  const ticks = { delivery: "Y", order: "Y", quantities: "Y", prices: "Y", discount: "N/A", casts: "Y", tax: "Y", receivables: "Y", period: "Y", stream: "Y" };
  const base = { date: line?.date, docNumber, excl: line?.amount, evidenceRef: "Sales invoices 2025" };
  if (reference.startsWith("INV-DOM")) {
    const own = Number(month(reference)) % 2 ? ["Highveld Fasteners (Pty) Ltd", "HF"] : ["Umhlanga Engineering CC", "UE"];
    const doc = { ...base, counterparty: own[0], vat: vat(line.amount), deliveryNo: `DN-${docNumber}`, deliveryDate: day(reference, "14"), orderNo: `${own[1]}-${month(reference)}25` };
    if (month(reference) !== "04") return { doc, ticks, notes: "Agreed to the signed delivery note, the order and the 2025 price list. No discount was given." };
    return { doc: { ...doc, excl: line.amount - 1200, vat: vat(line.amount - 1200) }, ticks: { ...ticks, discount: "Y", receivables: "N" }, exception: "1200",
      notes: "The invoice gives an early-order discount of 1,200.00, approved by the sales manager. The ledger was posted without it. All twelve domestic invoices were tested, and no other has a discount." };
  }
  if (reference.startsWith("INV-EXP")) {
    const doc = { ...base, counterparty: "Kalahari Supply (Botswana)", vat: 0, deliveryNo: `BL-${docNumber}`, deliveryDate: day(reference, "24"), orderNo: `KS-${month(reference)}25` };
    const answers = { ...ticks, tax: "N/A" };
    if (month(reference) !== "12") return { doc, ticks: answers, notes: "Export at 0% VAT. Agreed to the bill of lading and the customs form, both dated the 24th." };
    return { doc: { ...doc, deliveryDate: "2026-01-04" }, ticks: { ...answers, delivery: "N", period: "N" }, exception: "53760", notes: "The bill of lading is dated 4 January 2026, so the sale belongs to 2026. The client corrected it with journal AUD01." };
  }
  if (reference.startsWith("INV-SVC")) return { doc: { ...base, counterparty: "Rand Press Works (Pty) Ltd", vat: vat(line.amount), deliveryNo: `JC-${month(reference)}25`, deliveryDate: line.date, orderNo: "Contract SC-14" },
    ticks, notes: "Agreed to the job card signed by the customer and to the monthly fee in contract SC-14." };
  if (reference.startsWith("INV-KEY")) return { doc: { ...base, counterparty: "North Atlantic Tooling Ltd", vat: 0, deliveryNo: `BL-${docNumber}`, deliveryDate: "2025-11-18", orderNo: "NAT-4410" },
    ticks: { ...ticks, prices: "N/A", tax: "N/A" }, notes: "A single tooling order at a quoted price, agreed to the signed quote NAT-4410. Export at 0% VAT, agreed to the customs form. Paid on 16 December." };
  throw new Error(`Nothing is written for the sale ${reference}.`);
}

/** The same for one credit note. Every credit note was for goods returned from the domestic invoice of its own month. */
export function creditFor(reference) {
  const line = revenue.find((one) => one.reference === reference), amount = -line.amount;
  const sale = [...numbers].find(([one]) => one === `INV-DOM-2025-${month(reference)}-02`);
  return { doc: { date: line.date, docNumber: notes.get(reference), counterparty: Number(month(reference)) % 2 ? "Highveld Fasteners (Pty) Ltd" : "Umhlanga Engineering CC", excl: amount, vat: vat(amount),
    origInvoiceNo: String(sale[1]), origInvoiceDate: day(reference, "15"), reason: "Goods returned damaged", evidenceRef: "Credit notes 2025" },
  ticks: { original: "Y", authorised: "Y", reason: "Y", casts: "Y", tax: "Y", receivables: "Y", period: "Y", stream: "Y" },
  notes: "Agreed to the goods-returned note signed in the store. K. Jacobs, sales manager, approved it." };
}

export const EXCEPTIONS = {
  53760: { source: `INV-EXP-2025-12-02, invoice ${numbers.get("INV-EXP-2025-12-02")}`, assertion: "Cut-off", expected: "Recorded in January 2026, when the goods were shipped", actual: "53,760.00 recorded on 25 December 2025",
    evidence: "Delivery notes and bills of lading 2025", outcome: "Corrected", note: "The client posted journal AUD01 on 16 February 2026, seen in the adjusted trial balance. The goods were in the year-end stock count, so cost of sales was already right. All other December and January sales were tested and are in the right year." },
  1200: { evidence: "Sales invoices 2025", outcome: "Clearly trivial", note: "All twelve domestic invoices were tested. This is the only discount, and it is below clearly trivial." },
};

/** What was seen for each December line on the invoice cut-off sheet. */
export function cutoffBefore(reference) {
  if (/^INV-(DOM|EXP|SVC)/.test(reference)) {
    const { doc } = saleFor(reference), late = doc.deliveryDate > "2025-12-31";
    return { docDate: doc.date, deliveryDate: doc.deliveryDate, correctPeriod: late ? "N" : "Y", evidenceRef: "Delivery notes and bills of lading 2025",
      comments: late ? `Invoice ${doc.docNumber}. Shipped on 4 January 2026, so it is a 2026 sale. See EXC-0002 and journal AUD01.` : `Invoice ${doc.docNumber}. ${doc.deliveryNo} is signed in December.` };
  }
  if (!reference.startsWith("FV-IP")) throw new Error(`Nothing is written for the entry ${reference}.`);
  const [date, evidenceRef, comments] = ["2025-12-31", "Property valuation 31 December 2025", "The valuer's report is at 31 December 2025."];
  return { docDate: date, deliveryDate: date, correctPeriod: "Y", evidenceRef, comments };
}

const JANUARY = "January 2026 invoices and credit notes";
export const INVOICES_AFTER = [
  { docNo: String(LAST + 1), details: "Highveld Fasteners, January order", docDate: "2026-01-15", amount: 174080, deliveryDate: "2026-01-14", glDate: "2026-01-15", correctPeriod: "Y", evidenceRef: JANUARY, comments: "The delivery note is signed on 14 January." },
  { docNo: String(LAST + 2), details: "Kalahari Supply, January export", docDate: "2026-01-26", amount: 43520, deliveryDate: "2026-01-23", glDate: "2026-01-26", correctPeriod: "Y", evidenceRef: JANUARY, comments: "The bill of lading is dated 23 January." },
  { docNo: String(LAST + 3), details: "Rand Press Works, January service", docDate: "2026-01-31", amount: 32800, deliveryDate: "2026-01-30", glDate: "2026-01-31", correctPeriod: "Y", evidenceRef: JANUARY, comments: "The job card is signed on 30 January." },
];
export const CREDITS_BEFORE = { docDate: "2025-12-25", origInvoiceDate: "2025-12-15", correctPeriod: "Y", evidenceRef: "Credit notes 2025", comments: "Goods from the December invoice came back on 22 December." };
export const CREDITS_AFTER = [
  { docNo: "CN-313", details: "Highveld Fasteners, January returns", docDate: "2026-01-26", amount: 3480, origInvoiceDate: "2026-01-15", glDate: "2026-01-26", correctPeriod: "Y", evidenceRef: JANUARY, comments: "Credits a January invoice." },
  { docNo: "CN-314", details: "Umhlanga Engineering, December returns", docDate: "2026-01-28", amount: 2150, origInvoiceDate: "2025-12-15", glDate: "2026-01-28", correctPeriod: "N", evidenceRef: JANUARY,
    comments: "Credits a December invoice, so a provision of 2,150.00 was due at year end. It is below clearly trivial of 3,400, and no other 2025 sale was credited by 12 February 2026." },
];

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
const inMonth = (rows, at) => rows.filter((line) => Number(line.date.slice(5, 7)) === at + 1);
const usual = named("INV-", "CRN").filter((line) => !line.reference.startsWith("INV-KEY"));
const oneOff = { 7: "a gain of 6,500.00 on the old lathe", 10: "the special export order of 95,000.00 and scrap of 9,400.00", 11: "the property's rise in value of 35,000.00" };
/** Last year by month, from the client's 2024 sales report, and why each month moved. */
export const PRIOR_MONTHS = (() => {
  const all = 3024000, base = total(usual), values = MONTHS.map((_, at) => Math.round((total(inMonth(usual, at)) / base) * all));
  values[11] += all - values.reduce((sum, value) => sum + value, 0);
  return Object.fromEntries(MONTHS.map((name, at) => {
    const rise = Math.round((total(inMonth(revenue, at)) / values[at] - 1) * 1000) / 10;
    return [name, { py: values[at], note: oneOff[at] ? `Up ${rise}%. It includes ${oneOff[at]}, which last year did not have. The rest is the price rise and volume.`
      : `Up ${rise}%: prices rose 4% on 1 January and the rest is volume, agreed to the units on the sales report.` }];
  }));
})();
export const MARGIN = {
  June: "Aerospace alloy of 120,000.00 was bought in June for stock and for the November export order. Without it the margin is 41.0%. What was left is in the year-end count.",
  November: "The export order of 95,000.00 used alloy that was expensed in June. Without the order and the scrap the margin is 40.8%.",
  December: "Includes the property's rise in value of 35,000.00 and the year-end stock increase of 47,500.00. Without them the margin is 41.2%.",
};
/** The one correction the client made, outside the ledger that was brought in. */
export const JOURNAL = { amount: 53760, debit: "4020 Revenue - Export Widget Sales", credit: "1100 Trade Receivables Control", evidence: "Adjusted trial balance 2025",
  why: "Export of 25 December shipped on 4 January 2026, EXC-0002", margin: "AUD01, the export shipped in January 2026. Its goods, at a cost of 31,200.00, are in the year-end stock, so cost of sales needs no correction." };
export const USUAL_MARGIN = "In line with the year. Nothing further was needed.";
export const TOTAL = total(revenue);

/** Tax returns, two months at a time: sales at 15% and 0%, exempt interest, and the output tax. */
export const RETURNS = Object.fromEntries([0, 2, 4, 6, 8, 10].map((at) => {
  const both = (...starts) => total(named(...starts).filter((line) => [at + 1, at + 2].includes(Number(line.date.slice(5, 7)))));
  const standard = cents(both("INV-DOM", "INV-SVC", "OI-SCRAP", "CRN") + (at === 6 ? 14000 : 0));
  return [`${MONTHS[at]}/${MONTHS[at + 1]}`, { sales: cents(standard + both("INV-EXP", "INV-KEY")), exempt: total(interest.filter((line) => [at + 1, at + 2].includes(Number(line.date.slice(5, 7))))), outputVat: vat(standard), tick: "Return and payment seen" }];
}));
export const RECONCILING = [
  { item: "Export declared in December, shipped in January 2026", amount: 53760, treatment: "Timing difference", ref: "Delivery notes and bills of lading 2025" },
  { item: "Rise in value of the investment property, not a supply", amount: -35000, treatment: "Other income / recoveries", ref: "Property valuation 31 December 2025" },
  { item: "Interest, exempt and shown in investment income (IS-60)", amount: 21600, treatment: "Exempt / zero-rated supply", ref: "Bank statements 2025" },
  { item: "Gain on the old lathe, declared at its price instead", amount: -6500, treatment: "Proceeds on asset disposal", ref: "Fixed asset register 2025" },
  { item: "Price of the old lathe, declared for VAT", amount: 14000, treatment: "Proceeds on asset disposal", ref: "Fixed asset register 2025" },
];

export const SEQUENCE = {
  invoice_sequence: { startNo: "2201", startDate: "2025-01-15", endNo: String(LAST), endDate: "2025-12-31", count: String(LAST - 2200) },
  credit_sequence: { startNo: "CN-301", startDate: "2025-01-25", endNo: "CN-312", endDate: "2025-12-25", count: "12" },
};
export const VOIDED = { condition: "Void", docNo: String(VOID), date: "2025-06-20", details: "Cancelled before it was sent", explanation: `Wrong customer. The cancelled copy is on file, and ${VOID + 1} replaced it.` };

export const RISK = { description: "Sales recorded before the goods are delivered, or that never happened, to show higher revenue", response: "Agree every large sale and a sample of the rest to a signed delivery note, the order and the price list. Test all December and January sales for the right year" };

export function procedures(sales, credits) {
  const value = (list) => say(list.reduce((sum, reference) => sum + revenue.find((line) => line.reference === reference).amount, 0));
  return {
    L1: ["Agreed all five accounts to the trial balance and the ledger, one at a time. No differences. Last year's column agreed to the signed 2024 financial statements.", "Prior year signed financial statements 2024"],
    L2: ["Compared the five accounts and all twelve months with last year. After the correction revenue rose 10.3%. The reasons are on the Sales analysis sheet and each was agreed to a document.", "Monthly sales report 2024"],
    L3: ["Added the lead sheet, the monthly totals and the ledger listing down and across. All come to 3,388,870.00, and to 3,335,110.00 after journal AUD01.", "Client documents"],
    O1: [`Chose ${sales.length} sales worth ${value(sales)} from 37 entries on the three sales accounts: every one of 51,000 or more, and others by value. Agreed each to its invoice, a signed delivery note, bill of lading or job card, and the order or contract.`, "Delivery notes and bills of lading 2025"],
    O2: ["Agreed quantities, prices and discounts to the order and the 2025 price list, added each invoice, recalculated VAT and traced it to the receivables ledger. One invoice has a discount of 1,200.00 that the ledger leaves out (EXC-0001).", "Customer orders and price list 2025"],
    O3: ["Every sale chosen has signed proof of delivery or service. None is recorded as unsupported.", "Delivery notes and bills of lading 2025"],
    C4: [`Followed invoices 2201 to ${LAST} and credit notes CN-301 to CN-312 from last year's last numbers. One invoice, ${VOID}, was cancelled and the copy is on file. None is missing or used twice.`, "Sales invoices 2025"],
    C5: ["Agreed the six VAT returns to revenue. They declare 47,860.00 more, made up of five items that are each explained. Nothing is left unexplained.", "VAT returns 2025"],
    A6: ["Added the sales and gross profit sheets by month and agreed both to the ledger. Every month's movement is explained on the sheet.", "Monthly sales report 2024"],
    A7: ["Recalculated the margin by month. June, November and December are unusual, and each is explained by a purchase, an order or a year-end entry that was agreed to its document.", "Purchase invoices and stock count 2025"],
    CO8: ["Agreed all four income entries of December and the first three invoices of January to delivery. One export of 53,760.00 left on 4 January 2026 and is a 2026 sale (EXC-0002). The client corrected it. No other error was found.", "Delivery notes and bills of lading 2025"],
    CO9: [`Agreed the December credit note and both credit notes of January 2026 to the invoice each one credits. ${credits.length} more from the rest of the year are on the credit note sheet. One of 2,150.00 credits a December sale. It is below clearly trivial.`, JANUARY],
    CL10: ["Read what each sale was for. Goods, service and export sales are in their own accounts, and returns are shown as a deduction from revenue.", "Sales invoices 2025"],
    CL11: ["Scrap, the lathe and the property's rise in value are in other income and not in sales. Interest and dividends have their own section, IS-60. The client sells nothing as an agent.", "Bank statements 2025"],
    "P&D12": ["Agreed the lead sheet total and each kind of revenue to the statement of comprehensive income and note 12.", "Draft financial statements 2025"],
    "P&D13": ["Read the revenue policy against the contracts. Goods are recorded on delivery and service monthly. No customer had paid for work still to be done at year end.", "Service contracts and job cards 2025"],
  };
}

export const SHEET_CONCLUSIONS = {
  sales_analysis: "Monthly sales agree to the ledger and the lead sheet. Each month's movement is explained by the price rise, volume or an item that was agreed to its document.",
  gross_profit: "The margin for the year is 40.0% after the correction, against 41.9% last year. Without the November export order and the alloy bought for it the margin is 42.0%, in line with last year. The three unusual months are explained, and nothing points to sales that are missing or made up.",
  invoice_sequence: "Every invoice number is accounted for. The one that was cancelled is on file.",
  invoice_cutoff: "One December export of 53,760.00 belongs to 2026. The client corrected it with journal AUD01. All other entries tested are in the right year.",
  credit_sequence: "Every credit note number is accounted for.",
  credit_cutoff: "One January credit note of 2,150.00 belongs to a December sale. It is below clearly trivial.",
  invoice_testing: "The sales tested happened, are at the right price and went to the customers named. One discount of 1,200.00 was left out of the ledger (EXC-0001).",
  credit_testing: "The credit notes tested were approved, had a good reason and credit a real invoice of the same year.",
  turnover_recon: "Revenue agrees to the VAT returns after five items, all explained. The client will correct the export in its next return.",
};
export const CONCLUSION = "Revenue and other income of 3,335,110.00 are fairly stated in all material respects. The work found one sale in the wrong year. An export of 53,760.00 was shipped on 4 January 2026 but recorded in December. "
  + "It is above performance materiality of 51,000, so every other December and January sale was tested. The client corrected it with journal AUD01. "
  + "Two smaller errors, a discount of 1,200.00 and a credit note of 2,150.00, are below clearly trivial. No sale was found without proof of delivery.";
