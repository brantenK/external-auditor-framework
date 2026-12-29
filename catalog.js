/* External Auditor Framework — Dual-Scheme Audit Catalog (browser + Node dual-export)
 * Clean-room open catalog: zero embedded copyrighted PDFs, zero client data,
 * zero hardcoded firm identity or materiality.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module !== "undefined" && module && module.exports) {
    module.exports = api;
  }
  if (root && typeof root === "object") {
    root.EAF_CATALOG = api;
    root.EAF_CATALOG = api;
  }
  if (typeof window !== "undefined" && window && typeof window === "object") {
    window.EAF_CATALOG = api;
    window.EAF_CATALOG = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  const WORKSPACE_ROOT =
    typeof window !== "undefined" && typeof window.EAF_WORKSPACE_ROOT === "string"
      ? window.EAF_WORKSPACE_ROOT
      : "";

  const SUBFOLDERS = [
    { name: "01_Source_Data", desc: "Original TB, GL, PY WPs & AFS (read-only originals preserved)" },
    { name: "02_Reconciliations", desc: "Account-by-account TB-to-GL tie-outs & lead extracts" },
    { name: "03_Sampling", desc: "Sampling parameters, selections, coverage & client request lists" },
    { name: "04_Working_Papers", desc: "Draft & updated .xlsx working papers (CaseWare-safe)" },
    { name: "05_Evidence", desc: "Supplier invoices, bank statements, confirmations, indexed PDFs" },
    { name: "06_Journals_Exceptions", desc: "OVR/RCL/AUD journal schedules & exception register" },
    { name: "07_Review_Closeout", desc: "Senior Review Checklist, verification passes & audit trail exports" },
  ];

  // Authoritative public standards metadata only — no copyrighted PDFs are bundled.
  // Users who hold a licensed copy may place it locally at <dataRoot>/_standards/ifrs-for-smes.pdf
  // to serve it from /api/standards/ifrs-for-smes.pdf.
  const STANDARDS_REFERENCES = {
    ifrsForSmes: {
      id: "ifrs-for-smes",
      title: "IFRS for SMEs Accounting Standard",
      edition: "Third Edition, February 2025",
      issued: "February 2025",
      effective: "Annual periods beginning on or after 1 January 2027. Earlier application is permitted with disclosure.",
      officialUrl: "https://www.ifrs.org/issued-standards/ifrs-for-smes/",
      localApiUrl: "/api/standards/ifrs-for-smes.pdf",
      note: "Bring your own licensed copy by placing it at <dataRoot>/_standards/ifrs-for-smes.pdf.",
    },
    ifrsFull: {
      id: "ifrs-accounting",
      title: "IFRS Accounting Standards",
      officialUrl: "https://www.ifrs.org/issued-standards/list-of-standards/",
      note: "Public summary listing published by the IFRS Foundation.",
    },
    isa: {
      id: "isa",
      title: "International Standards on Auditing (ISA)",
      officialUrl: "https://www.iaasb.org/standards-pronouncements",
      note: "Public standards index published by the IAASB.",
    },
    isqm: {
      id: "isqm-1",
      title: "International Standard on Quality Management (ISQM 1)",
      officialUrl: "https://www.iaasb.org/publications/international-standard-quality-management-isqm-1",
      note: "Quality management framework for firms performing audits or reviews.",
    },
  };

  const IFRS_SMES = {
    title: "IFRS for SMEs Accounting Standard",
    edition: "Third Edition, February 2025",
    issued: "February 2025",
    effective: "Annual periods beginning on or after 1 January 2027. Earlier application is permitted with disclosure.",
    localApiUrl: "/api/standards/ifrs-for-smes.pdf",
    source: "https://www.ifrs.org/issued-standards/ifrs-for-smes/",
    byoNotice: "No PDF is bundled. Place a locally obtained copy at <dataRoot>/_standards/ifrs-for-smes.pdf to enable in-app viewing.",
    sections: [
      { n: "1", title: "Small and Medium-sized Entities" },
      { n: "2", title: "Concepts and Pervasive Principles" },
      { n: "3", title: "Financial Statement Presentation" },
      { n: "4", title: "Statement of Financial Position" },
      { n: "5", title: "Statement of Comprehensive Income and Income Statement" },
      { n: "6", title: "Statement of Changes in Equity and Statement of Income and Retained Earnings" },
      { n: "7", title: "Statement of Cash Flows" },
      { n: "8", title: "Notes to the Financial Statements" },
      { n: "9", title: "Consolidated and Separate Financial Statements" },
      { n: "10", title: "Accounting Policies, Estimates and Errors" },
      { n: "11", title: "Financial Instruments" },
      { n: "12", title: "Fair Value Measurement" },
      { n: "13", title: "Inventories" },
      { n: "14", title: "Investments in Associates" },
      { n: "15", title: "Joint Arrangements" },
      { n: "16", title: "Investment Property" },
      { n: "17", title: "Property, Plant and Equipment" },
      { n: "18", title: "Intangible Assets other than Goodwill" },
      { n: "19", title: "Business Combinations and Goodwill" },
      { n: "20", title: "Leases" },
      { n: "21", title: "Provisions and Contingencies" },
      { n: "22", title: "Liabilities and Equity" },
      { n: "23", title: "Revenue from Contracts with Customers" },
      { n: "24", title: "Government Grants" },
      { n: "25", title: "Borrowing Costs" },
      { n: "26", title: "Share-based Payment" },
      { n: "27", title: "Impairment of Assets" },
      { n: "28", title: "Employee Benefits" },
      { n: "29", title: "Income Tax" },
      { n: "30", title: "Foreign Currency Translation" },
      { n: "31", title: "Hyperinflation" },
      { n: "32", title: "Events after the End of the Reporting Period" },
      { n: "33", title: "Related Party Disclosures" },
      { n: "34", title: "Specialised Activities" },
      { n: "35", title: "Transition to the IFRS for SMEs Accounting Standard" },
      { n: "A", title: "Appendix A — Effective date and transition" },
      { n: "B", title: "Appendix B — Glossary of terms" },
    ],
  };

  const REFERENCE_SCHEMES = {
    international: {
      id: "international",
      label: "International (ISA)",
      shortLabel: "ISA",
      description: "Vendor-neutral ISA audit area numbering (CC-xx, IS-xx, BS-xx, TX-xx).",
    },
    caseware: {
      id: "caseware",
      label: "CaseWare Lead Sheet",
      shortLabel: "CW",
      description: "CaseWare working-paper and lead-sheet numbering (700/720/750, 305, 420, 430, 630, etc.).",
    },
  };

  const JURISDICTION_PRESETS = {
    international: {
      id: "international",
      label: "International (USD · VAT/GST 15% · IFRS for SMEs)",
      currency: "USD",
      currencySymbol: "$",
      indirectTaxLabel: "VAT/GST",
      indirectTaxRate: 15,
      reportingFramework: "IFRS for SMEs",
      taxAuthorityLabel: "Tax authority",
      corporateRegistryLabel: "Corporate registry",
      payrollTaxFormLabel: "Payroll tax return",
      indirectTaxFormLabel: "Indirect tax return",
      defaultReferenceScheme: "international",
    },
    za: {
      id: "za",
      label: "South Africa (ZAR · VAT 15% · IFRS for SMEs)",
      currency: "ZAR",
      currencySymbol: "R",
      indirectTaxLabel: "VAT",
      indirectTaxRate: 15,
      reportingFramework: "IFRS for SMEs",
      taxAuthorityLabel: "Tax authority (SARS)",
      corporateRegistryLabel: "Corporate registry (CIPC)",
      payrollTaxFormLabel: "Payroll tax return (EMP201/EMP501)",
      indirectTaxFormLabel: "VAT return (VAT201)",
      defaultReferenceScheme: "caseware",
    },
    uk: {
      id: "uk",
      label: "United Kingdom (GBP · VAT 20% · FRS 102 / IFRS for SMEs)",
      currency: "GBP",
      currencySymbol: "£",
      indirectTaxLabel: "VAT",
      indirectTaxRate: 20,
      reportingFramework: "FRS 102 / IFRS for SMEs",
      taxAuthorityLabel: "Tax authority (HMRC)",
      corporateRegistryLabel: "Companies House",
      payrollTaxFormLabel: "PAYE RTI return",
      indirectTaxFormLabel: "VAT return",
      defaultReferenceScheme: "international",
    },
    eu: {
      id: "eu",
      label: "European Union (EUR · VAT 21% · IFRS / IFRS for SMEs)",
      currency: "EUR",
      currencySymbol: "€",
      indirectTaxLabel: "VAT",
      indirectTaxRate: 21,
      reportingFramework: "IFRS / IFRS for SMEs",
      taxAuthorityLabel: "Tax authority",
      corporateRegistryLabel: "Business registry",
      payrollTaxFormLabel: "Payroll tax filing",
      indirectTaxFormLabel: "VAT return",
      defaultReferenceScheme: "international",
    },
  };

  const PHASES = [
    "00 - Governance & Setup",
    "01 - GL Transform & Extract",
    "02 - Prior Year Analysis",
    "03 - Load Section Knowledge",
    "04 - Current Year Data",
    "05 - Sampling",
    "06 - Build CY Working Papers",
    "07 - Evidence & Vouching",
    "08 - Verification (6-Layer)",
    "09 - Engagement Close-out",
  ];

  const ASSERTIONS_BY_TYPE = {
    BS: [
      { id: "existence", code: "E", label: "Existence", tabName: "Existence", desc: "Assets, liabilities and equity interests exist at year-end." },
      { id: "rights", code: "R&O", label: "Rights & Obligations", tabName: "Rights", desc: "Entity holds/controls rights to assets and liabilities are obligations of the entity." },
      { id: "completeness", code: "C", label: "Completeness", tabName: "Completeness", desc: "All assets, liabilities and equity interests that should be recorded have been recorded." },
      { id: "valuation", code: "AVA", label: "Accuracy, Valuation & Allocation", tabName: "Valuation", desc: "Balances are included at appropriate amounts; valuation/allocation adjustments are properly recorded." },
      { id: "classification", code: "CL", label: "Classification", tabName: "Classification", desc: "Balances are recorded in the proper accounts (e.g. current vs non-current)." },
      { id: "presentation", code: "P&D", label: "Presentation & Disclosure", tabName: "Presentation", desc: "Appropriately aggregated, clearly described and disclosed per IFRS / IFRS for SMEs." },
    ],
    IS: [
      { id: "occurrence", code: "O", label: "Occurrence", tabName: "Occurrence", desc: "Recorded transactions and events occurred and pertain to the entity." },
      { id: "completeness", code: "C", label: "Completeness", tabName: "Completeness", desc: "All transactions and events that should have been recorded have been recorded." },
      { id: "accuracy", code: "A", label: "Accuracy", tabName: "Accuracy", desc: "Amounts and data relating to recorded transactions have been recorded appropriately." },
      { id: "cutoff", code: "CO", label: "Cut-off", tabName: "Cutoff", desc: "Transactions and events have been recorded in the correct accounting period." },
      { id: "classification", code: "CL", label: "Classification", tabName: "Classification", desc: "Transactions and events have been recorded in the proper accounts." },
      { id: "presentation", code: "P&D", label: "Presentation & Disclosure", tabName: "Presentation", desc: "Appropriately aggregated, described and disclosed in the AFS." },
    ],
    CC: [
      { id: "completeness", code: "C", label: "Completeness", tabName: "Completeness", desc: "Full population captured without omission or unexplained exclusion." },
      { id: "accuracy", code: "A", label: "Accuracy & Integrity", tabName: "Accuracy", desc: "Amounts reconcile account-by-account without hidden offsetting variances." },
      { id: "occurrence", code: "O", label: "Occurrence / Validity", tabName: "Occurrence", desc: "Manual journals, events and related-party entries are valid and authorised." },
      { id: "cutoff", code: "CO", label: "Cut-off & Subsequent Events", tabName: "Cutoff", desc: "Adjusting vs non-adjusting post-year-end events properly identified." },
      { id: "presentation", code: "P&D", label: "Presentation & Disclosure", tabName: "Presentation", desc: "Disclosures, going concern and related parties complete per framework." },
    ],
  };

  const SECTIONS = [
    // Lead-sheet overview sections (3 primary P&L lead sheets)
    {
      code: "700",
      casewareRef: "700",
      internationalRef: "IS-10",
      name: "Revenue & Other Income",
      category: "Income Statement",
      type: "IS",
      isaRefs: ["ISA 240", "ISA 500", "ISA 520"],
      accountingRefs: ["IFRS 15", "IFRS for SMEs Sec. 23"],
      desc: "Lead sheet for revenue: monthly sales analysis, gross profit analysis, invoice and credit note sequence, testing and cut-off, and the indirect tax turnover reconciliation (working papers 700.10 to 700.90).",
    },
    {
      code: "720",
      casewareRef: "720",
      internationalRef: "IS-20",
      name: "Cost of Sales",
      category: "Income Statement",
      type: "IS",
      isaRefs: ["ISA 500", "ISA 520", "ISA 530"],
      accountingRefs: ["IAS 2", "IFRS for SMEs Sec. 13"],
      desc: "Lead sheet for cost of sales and direct costs: analytical review, occurrence and accuracy vouching, intercompany charge verification, completeness and cut-off, and journals (working papers 720.10 to 720.80).",
    },
    {
      code: "750",
      casewareRef: "750",
      internationalRef: "IS-70",
      name: "Other Expenses",
      category: "Income Statement",
      type: "IS",
      isaRefs: ["ISA 500", "ISA 520", "ISA 530"],
      accountingRefs: ["IAS 1", "IFRS for SMEs Sec. 5"],
      desc: "Operating and administrative expense-class schedules using the 3-block ISA 500 vouching structure (Ledger → Supporting Document → Verification), with analytical review, completeness, cut-off, and disclosure summary.",
    },
    // Canonical audit areas A01–A27
    { code: "A01", areaId: "A01", casewareRef: "OB", internationalRef: "CC-01", name: "Opening balances", category: "Cross-Cutting", type: "CC", stage: "P3", mode: "file-wide", leadRef: null, linkedTo: null, dormantByDefault: false, isaRefs: ["ISA 510"], accountingRefs: ["IAS 8", "IFRS for SMEs Sec. 10"], desc: "File-wide opening balance verification (3 schedules: OB.10–OB.30)." },
    { code: "A02", areaId: "A02", casewareRef: "AR", internationalRef: "CC-02", name: "Accounting records", category: "Cross-Cutting", type: "CC", stage: "P3", mode: "file-wide", leadRef: null, linkedTo: null, dormantByDefault: false, isaRefs: ["ISA 230", "ISA 500"], accountingRefs: ["IFRS for SMEs Sec. 3"], desc: "File-wide TB-to-GL tie-out and accounting records integrity (6 schedules: AR.10–AR.60)." },
    { code: "A03", areaId: "A03", casewareRef: "65", internationalRef: "IS-40", name: "Employee costs", category: "Income Statement", type: "IS", stage: "P4", mode: "linked", leadRef: null, linkedTo: "750.40-D", dormantByDefault: false, isaRefs: ["ISA 500", "ISA 520", "ISA 530"], accountingRefs: ["IAS 19", "IFRS for SMEs Sec. 28"], desc: "Linked payroll and employee benefits testing (9 schedules: 65.10–65.90)." },
    { code: "305", areaId: "A04", casewareRef: "305", internationalRef: "BS-10", name: "Property, plant and equipment", category: "Balance Sheet", type: "BS", stage: "P4", mode: "lead", leadRef: "305", linkedTo: null, dormantByDefault: false, isaRefs: ["ISA 500", "ISA 501", "ISA 540"], accountingRefs: ["IAS 16", "IAS 36", "IFRS for SMEs Sec. 17", "IFRS for SMEs Sec. 27"], desc: "Lead area for PPE movements, additions, existence, depreciation, and impairment (8 schedules: 305.10–305.80)." },
    { code: "430", areaId: "A05", casewareRef: "430", internationalRef: "BS-30", name: "Trade and other receivables", category: "Balance Sheet", type: "BS", stage: "P4", mode: "lead", leadRef: "430", linkedTo: null, dormantByDefault: false, isaRefs: ["ISA 500", "ISA 505", "ISA 540"], accountingRefs: ["IFRS 9", "IFRS for SMEs Sec. 11"], desc: "Lead area for receivables ageing, confirmations, credit loss allowance, and cut-off (9 schedules: 430.10–430.90)." },
    { code: "630", areaId: "A06", casewareRef: "630", internationalRef: "BS-60", name: "Trade and other payables", category: "Balance Sheet", type: "BS", stage: "P4", mode: "lead", leadRef: "630", linkedTo: null, dormantByDefault: false, isaRefs: ["ISA 500", "ISA 505", "ISA 540"], accountingRefs: ["IFRS 9", "IAS 37", "IFRS for SMEs Sec. 11", "IFRS for SMEs Sec. 21"], desc: "Lead area for payables ageing, supplier reconciliations, and unrecorded liabilities (8 schedules: 630.10–630.80)." },
    { code: "420", areaId: "A07", casewareRef: "420", internationalRef: "BS-40", name: "Cash and cash equivalents", category: "Balance Sheet", type: "BS", stage: "P4", mode: "lead", leadRef: "420", linkedTo: null, dormantByDefault: false, isaRefs: ["ISA 500", "ISA 505"], accountingRefs: ["IAS 7", "IFRS for SMEs Sec. 7", "IFRS for SMEs Sec. 11"], desc: "Lead area for bank confirmations, reconciliations, transfers, and FX translation (7 schedules: 420.10–420.70)." },
    { code: "347", areaId: "A08", casewareRef: "347", internationalRef: "BS-50", name: "Group loans and investments", category: "Balance Sheet", type: "BS", stage: "P5", mode: "lead", leadRef: "347", linkedTo: null, dormantByDefault: false, isaRefs: ["ISA 505", "ISA 550", "ISA 540"], accountingRefs: ["IAS 24", "IAS 27", "IFRS 9", "IFRS for SMEs Sec. 9", "IFRS for SMEs Sec. 11", "IFRS for SMEs Sec. 33"], desc: "Lead area for group structure, holdings, and reciprocal intercompany loans (5 schedules: 347.10–347.50)." },
    { code: "348", areaId: "A09", casewareRef: "348", internationalRef: "BS-51", name: "Counterparty loan", category: "Balance Sheet", type: "BS", stage: "P5", mode: "lead", leadRef: "348", linkedTo: null, dormantByDefault: false, isaRefs: ["ISA 505", "ISA 550", "ISA 540"], accountingRefs: ["IFRS 9", "IAS 24", "IFRS for SMEs Sec. 11", "IFRS for SMEs Sec. 33"], desc: "Lead area for single-counterparty loan direction, recoverability, and terms (3 schedules: 348.10–348.30)." },
    { code: "550", areaId: "A10", casewareRef: "550", internationalRef: "BS-70", name: "Other financial liabilities and leases", category: "Balance Sheet", type: "BS", stage: "P5", mode: "lead", leadRef: "550", linkedTo: null, dormantByDefault: false, isaRefs: ["ISA 500", "ISA 505", "ISA 540"], accountingRefs: ["IFRS 9", "IFRS 16", "IFRS for SMEs Sec. 11", "IFRS for SMEs Sec. 20"], desc: "Lead area for borrowings, instalment sales, leases, maturities, and covenants (6 schedules: 550.10–550.60)." },
    { code: "620", areaId: "A11", casewareRef: "620", internationalRef: "BS-71", name: "Bank facility and classification", category: "Balance Sheet", type: "BS", stage: "P5", mode: "lead", leadRef: "620", linkedTo: null, dormantByDefault: false, isaRefs: ["ISA 505", "ISA 500"], accountingRefs: ["IAS 1", "IFRS 9", "IFRS for SMEs Sec. 4", "IFRS for SMEs Sec. 11"], desc: "Lead area for bank facility limits, interest, and overdraft presentation (3 schedules: 620.10–620.30)." },
    { code: "805", areaId: "A12", casewareRef: "805", internationalRef: "BS-80", name: "Share capital and statutory records", category: "Balance Sheet", type: "BS", stage: "P5", mode: "lead", leadRef: "805", linkedTo: null, dormantByDefault: false, isaRefs: ["ISA 500", "ISA 250"], accountingRefs: ["IAS 32", "IAS 1", "IFRS for SMEs Sec. 22"], desc: "Lead area for share capital, ownership registers, officers, and annual filings (5 schedules: 805.10–805.50)." },
    { code: "810", areaId: "A13", casewareRef: "810", internationalRef: "BS-81", name: "Retained income and reserves", category: "Balance Sheet", type: "BS", stage: "P5", mode: "lead", leadRef: "810", linkedTo: null, dormantByDefault: false, isaRefs: ["ISA 500", "ISA 510"], accountingRefs: ["IAS 1", "IFRS for SMEs Sec. 6"], desc: "Lead area for retained earnings roll-forward, distributions, and reserves (4 schedules: 810.10–810.40)." },
    { code: "695", areaId: "A14", casewareRef: "695", internationalRef: "TX-10", name: "Current tax control", category: "Balance Sheet", type: "BS", stage: "P5", mode: "lead", leadRef: "695", linkedTo: null, dormantByDefault: false, isaRefs: ["ISA 500", "ISA 505", "ISA 250"], accountingRefs: ["IAS 12", "IFRS for SMEs Sec. 29"], desc: "Lead area for tax authority statements, provisional tax payments, and presentation (3 schedules: 695.10–695.30)." },
    { code: "395", areaId: "A15", casewareRef: "395", internationalRef: "TX-20", name: "Deferred tax", category: "Balance Sheet", type: "BS", stage: "P5", mode: "lead", leadRef: "395", linkedTo: null, dormantByDefault: false, isaRefs: ["ISA 500", "ISA 540"], accountingRefs: ["IAS 12", "IFRS for SMEs Sec. 29"], desc: "Lead area for temporary differences, deferred tax asset recoverability, and movement (3 schedules: 395.10–395.30)." },
    { code: "795", areaId: "A16", casewareRef: "795", internationalRef: "TX-30", name: "Income tax expense", category: "Income Statement", type: "IS", stage: "P5", mode: "lead", leadRef: "795", linkedTo: null, dormantByDefault: false, isaRefs: ["ISA 500", "ISA 520", "ISA 540"], accountingRefs: ["IAS 12", "IFRS for SMEs Sec. 29"], desc: "Lead area for current tax computation, components, and effective tax rate recon (3 schedules: 795.10–795.30)." },
    { code: "A17", areaId: "A17", casewareRef: "VAT", internationalRef: "TX-40", name: "Indirect tax (VAT/GST) control", category: "Balance Sheet", type: "BS", stage: "P5", mode: "linked", leadRef: null, linkedTo: "430", dormantByDefault: false, isaRefs: ["ISA 500", "ISA 250"], accountingRefs: ["IAS 1", "IFRS for SMEs Sec. 4"], desc: "Linked indirect tax return-to-GL bridge and turnover reconciliation (4 schedules: VAT.10–VAT.40)." },
    { code: "A18", areaId: "A18", casewareRef: "FC", internationalRef: "IS-50", name: "Finance costs", category: "Income Statement", type: "IS", stage: "P5", mode: "linked", leadRef: null, linkedTo: "750.40-G", dormantByDefault: false, isaRefs: ["ISA 500", "ISA 520"], accountingRefs: ["IFRS 9", "IFRS for SMEs Sec. 11", "IFRS for SMEs Sec. 25"], desc: "Linked borrowing interest recalculation, accruals, and presentation (3 schedules: FC.10–FC.30)." },
    { code: "A19", areaId: "A19", casewareRef: "OI", internationalRef: "IS-30", name: "Other income", category: "Income Statement", type: "IS", stage: "P5", mode: "linked", leadRef: null, linkedTo: "700", dormantByDefault: false, isaRefs: ["ISA 500", "ISA 520"], accountingRefs: ["IFRS 15", "IFRS for SMEs Sec. 23"], desc: "Linked other income classification, receipt testing, and cut-off (3 schedules: OI.10–OI.30)." },
    { code: "A20", areaId: "A20", casewareRef: "JM", internationalRef: "CC-03", name: "Journals and management override", category: "Cross-Cutting", type: "CC", stage: "P6", mode: "file-wide", leadRef: null, linkedTo: null, dormantByDefault: false, isaRefs: ["ISA 240", "ISA 330"], accountingRefs: ["IAS 8", "IFRS for SMEs Sec. 10"], desc: "File-wide manual journal population testing and audit adjustments (4 schedules: JM.10–JM.40)." },
    { code: "A21", areaId: "A21", casewareRef: "RP", internationalRef: "CC-04", name: "Related parties", category: "Cross-Cutting", type: "CC", stage: "P6", mode: "file-wide", leadRef: null, linkedTo: null, dormantByDefault: false, isaRefs: ["ISA 550"], accountingRefs: ["IAS 24", "IFRS for SMEs Sec. 33"], desc: "File-wide related-party register, terms, balances, and disclosures (4 schedules: RP.10–RP.40)." },
    { code: "A22", areaId: "A22", casewareRef: "GC", internationalRef: "CC-05", name: "Subsequent events and going concern", category: "Cross-Cutting", type: "CC", stage: "P6", mode: "file-wide", leadRef: null, linkedTo: null, dormantByDefault: false, isaRefs: ["ISA 560", "ISA 570"], accountingRefs: ["IAS 10", "IAS 1", "IFRS for SMEs Sec. 32", "IFRS for SMEs Sec. 3"], desc: "File-wide post-balance-sheet events and going concern evaluation (4 schedules: SE.10–SE.40)." },
    { code: "A23", areaId: "A23", casewareRef: "INV", internationalRef: "BS-20", name: "Inventory", category: "Balance Sheet", type: "BS", stage: "P6", mode: "template", leadRef: null, linkedTo: null, dormantByDefault: true, isaRefs: ["ISA 501", "ISA 500", "ISA 540"], accountingRefs: ["IAS 2", "IFRS for SMEs Sec. 13"], desc: "Dormant template until activated: count attendance, costing, NRV, and cut-off (8 schedules: INV.10–INV.80)." },
    { code: "A24", areaId: "A24", casewareRef: "IP", internationalRef: "BS-12", name: "Investment property", category: "Balance Sheet", type: "BS", stage: "P6", mode: "template", leadRef: null, linkedTo: null, dormantByDefault: true, isaRefs: ["ISA 500", "ISA 540", "ISA 620"], accountingRefs: ["IAS 40", "IFRS for SMEs Sec. 16"], desc: "Dormant template until activated: ownership, movements, and fair value evidence (5 schedules: IP.10–IP.50)." },
    { code: "A25", areaId: "A25", casewareRef: "OFA", internationalRef: "BS-52", name: "Other financial assets", category: "Balance Sheet", type: "BS", stage: "P6", mode: "template", leadRef: null, linkedTo: null, dormantByDefault: true, isaRefs: ["ISA 500", "ISA 505", "ISA 540"], accountingRefs: ["IFRS 9", "IFRS 13", "IFRS for SMEs Sec. 11", "IFRS for SMEs Sec. 12"], desc: "Dormant template until activated: non-group holdings, valuation, and income (5 schedules: FA.10–FA.50)." },
    { code: "A26", areaId: "A26", casewareRef: "II", internationalRef: "IS-60", name: "Investment income", category: "Income Statement", type: "IS", stage: "P6", mode: "template", leadRef: null, linkedTo: null, dormantByDefault: true, isaRefs: ["ISA 500", "ISA 505"], accountingRefs: ["IFRS 9", "IFRS 15", "IFRS for SMEs Sec. 11", "IFRS for SMEs Sec. 23"], desc: "Dormant template until activated: interest by source, loan interest, and dividends (3 schedules: II.10–II.30)." },
    { code: "A27", areaId: "A27", casewareRef: "INT", internationalRef: "BS-11", name: "Intangible assets", category: "Balance Sheet", type: "BS", stage: "P6", mode: "template", leadRef: null, linkedTo: null, dormantByDefault: true, isaRefs: ["ISA 500", "ISA 540"], accountingRefs: ["IAS 38", "IAS 36", "IFRS for SMEs Sec. 18", "IFRS for SMEs Sec. 27"], desc: "Dormant template until activated: recognition, amortisation, and impairment (3 schedules: IA.10–IA.30)." },
  ];

  // Lead-sheet index supporting both CaseWare and International references.
  const LEAD_SHEETS = {
    "700": {
      name: "Revenue & other income",
      casewareRef: "700",
      internationalRef: "IS-10",
      isaRefs: ["ISA 240", "ISA 500", "ISA 520"],
      accountingRefs: ["IFRS 15", "IFRS for SMEs Sec. 23"],
      branchAnalytical: false,
      workingPapers: [
        { ref: "700.10", internationalRef: "IS-10.1", key: "procedures", name: "Procedures & risk" },
        { ref: "700.40", internationalRef: "IS-10.2", key: "sales_analysis", name: "Sales analysis" },
        { ref: "700.45", internationalRef: "IS-10.3", key: "gross_profit", name: "Gross profit analysis" },
        { ref: "700.50", internationalRef: "IS-10.4", key: "invoice_sequence", name: "Sales invoice sequence" },
        { ref: "700.55", internationalRef: "IS-10.5", key: "invoice_cutoff", name: "Sales invoice cut-off" },
        { ref: "700.60", internationalRef: "IS-10.6", key: "credit_sequence", name: "Credit note sequence" },
        { ref: "700.65", internationalRef: "IS-10.7", key: "credit_cutoff", name: "Credit note cut-off" },
        { ref: "700.70", internationalRef: "IS-10.8", key: "invoice_testing", name: "Sales invoice testing" },
        { ref: "700.75", internationalRef: "IS-10.9", key: "credit_testing", name: "Credit note testing" },
        { ref: "700.80", internationalRef: "IS-10.10", key: "turnover_recon", name: "Turnover reconciliation" },
        { ref: "700.90", internationalRef: "IS-10.11", key: "conclusion", name: "Conclusion" },
      ],
    },
    "720": {
      name: "Cost of sales",
      casewareRef: "720",
      internationalRef: "IS-20",
      isaRefs: ["ISA 500", "ISA 520", "ISA 530"],
      accountingRefs: ["IAS 2", "IFRS for SMEs Sec. 13"],
      branchAnalytical: true,
      workingPapers: [
        { ref: "720.10", internationalRef: "IS-20.1", key: "procedures", name: "Procedures & risk" },
        { ref: "720.30", internationalRef: "IS-20.2", key: "analytical", name: "Analytical" },
        { ref: "720.40", internationalRef: "IS-20.3", key: "occurrence", name: "Occurrence & accuracy" },
        { ref: "720.50", internationalRef: "IS-20.4", key: "intercompany", name: "Intercompany charges" },
        { ref: "720.60", internationalRef: "IS-20.5", key: "completeness", name: "Completeness & cut-off" },
        { ref: "720.70", internationalRef: "IS-20.6", key: "journals", name: "Journals & presentation" },
        { ref: "720.80", internationalRef: "IS-20.7", key: "conclusion", name: "Conclusion" },
      ],
    },
    "750": {
      name: "Other expenses",
      casewareRef: "750",
      internationalRef: "IS-70",
      isaRefs: ["ISA 500", "ISA 520", "ISA 530"],
      accountingRefs: ["IAS 1", "IFRS for SMEs Sec. 5"],
      branchAnalytical: false,
      workingPapers: [
        { ref: "750.10", internationalRef: "IS-70.1", key: "procedures", name: "Procedures & risk" },
        { ref: "750.20", internationalRef: "IS-70.2", key: "disclosure", name: "Disclosure summary" },
        { ref: "750.30", internationalRef: "IS-70.3", key: "analytical", name: "Analytical" },
        { ref: "750.40", internationalRef: "IS-70.4", key: "schedules", name: "Expense-class schedules" },
        { ref: "750.50", internationalRef: "IS-70.5", key: "completeness", name: "Completeness" },
        { ref: "750.60", internationalRef: "IS-70.6", key: "cutoff", name: "Cut-off" },
        { ref: "750.70", internationalRef: "IS-70.7", key: "journals", name: "Journals & related parties" },
        { ref: "750.80", internationalRef: "IS-70.8", key: "presentation", name: "Presentation & disclosure" },
        { ref: "750.90", internationalRef: "IS-70.9", key: "conclusion", name: "Conclusion" },
      ],
    },
    "A01": { name: "Opening balances", areaId: "A01", casewareRef: "OB", internationalRef: "CC-01", stage: "P3", mode: "file-wide", leadRef: null, linkedTo: null, dormantByDefault: false, isaRefs: ["ISA 510"], accountingRefs: ["IAS 8", "IFRS for SMEs Sec. 10"], branchAnalytical: false, workingPapers: [{ ref: "OB.10", internationalRef: "CC-01.1", key: "A01.01", name: "Opening balance reconciliation" }, { ref: "OB.20", internationalRef: "CC-01.2", key: "A01.02", name: "First-day postings" }, { ref: "OB.30", internationalRef: "CC-01.3", key: "A01.03", name: "Retained income check" }] },
    "A02": { name: "Accounting records", areaId: "A02", casewareRef: "AR", internationalRef: "CC-02", stage: "P3", mode: "file-wide", leadRef: null, linkedTo: null, dormantByDefault: false, isaRefs: ["ISA 230", "ISA 500"], accountingRefs: ["IFRS for SMEs Sec. 3"], branchAnalytical: false, workingPapers: [{ ref: "AR.10", internationalRef: "CC-02.1", key: "A02.01", name: "Record maintenance" }, { ref: "AR.20", internationalRef: "CC-02.2", key: "A02.02", name: "TB to GL reconciliation" }, { ref: "AR.30", internationalRef: "CC-02.3", key: "A02.03", name: "Subsidiary records" }, { ref: "AR.40", internationalRef: "CC-02.4", key: "A02.04", name: "Asset and liability registers" }, { ref: "AR.50", internationalRef: "CC-02.5", key: "A02.05", name: "Unusual and closing entries" }, { ref: "AR.60", internationalRef: "CC-02.6", key: "A02.06", name: "Reporting map" }] },
    "A03": { name: "Employee costs", areaId: "A03", casewareRef: "65", internationalRef: "IS-40", stage: "P4", mode: "linked", leadRef: null, linkedTo: "750.40-D", dormantByDefault: false, isaRefs: ["ISA 500", "ISA 520", "ISA 530"], accountingRefs: ["IAS 19", "IFRS for SMEs Sec. 28"], branchAnalytical: false, workingPapers: [{ ref: "65.10", internationalRef: "IS-40.1", key: "A03.01", name: "Monthly payroll analysis" }, { ref: "65.20", internationalRef: "IS-40.2", key: "A03.02", name: "Payroll reconciliation" }, { ref: "65.30", internationalRef: "IS-40.3", key: "A03.03", name: "Payroll tax returns and annual recon" }, { ref: "65.40", internationalRef: "IS-40.4", key: "A03.04", name: "Employee verification" }, { ref: "65.50", internationalRef: "IS-40.5", key: "A03.05", name: "Statutory deductions" }, { ref: "65.60", internationalRef: "IS-40.6", key: "A03.06", name: "Directors' remuneration" }, { ref: "65.70", internationalRef: "IS-40.7", key: "A03.07", name: "Leave, bonuses and cut-off" }, { ref: "65.80", internationalRef: "IS-40.8", key: "A03.08", name: "Payroll journals" }, { ref: "65.90", internationalRef: "IS-40.9", key: "A03.09", name: "Presentation and disclosure" }] },
    "305": { name: "Property, plant and equipment", areaId: "A04", casewareRef: "305", internationalRef: "BS-10", stage: "P4", mode: "lead", leadRef: "305", linkedTo: null, dormantByDefault: false, isaRefs: ["ISA 500", "ISA 501", "ISA 540"], accountingRefs: ["IAS 16", "IAS 36", "IFRS for SMEs Sec. 17", "IFRS for SMEs Sec. 27"], branchAnalytical: false, workingPapers: [{ ref: "305.10", internationalRef: "BS-10.1", key: "A04.01", name: "Class movements and TB tie-out" }, { ref: "305.20", internationalRef: "BS-10.2", key: "A04.02", name: "Additions and capitalisation" }, { ref: "305.30", internationalRef: "BS-10.3", key: "A04.03", name: "Repairs and improvements" }, { ref: "305.40", internationalRef: "BS-10.4", key: "A04.04", name: "Existence and completeness" }, { ref: "305.50", internationalRef: "BS-10.5", key: "A04.05", name: "Ownership, security and insurance" }, { ref: "305.60", internationalRef: "BS-10.6", key: "A04.06", name: "Depreciation and impairment" }, { ref: "305.70", internationalRef: "BS-10.7", key: "A04.07", name: "Disposals and scrapping" }, { ref: "305.80", internationalRef: "BS-10.8", key: "A04.08", name: "Journals and disclosure" }] },
    "430": { name: "Trade and other receivables", areaId: "A05", casewareRef: "430", internationalRef: "BS-30", stage: "P4", mode: "lead", leadRef: "430", linkedTo: null, dormantByDefault: false, isaRefs: ["ISA 500", "ISA 505", "ISA 540"], accountingRefs: ["IFRS 9", "IFRS for SMEs Sec. 11"], branchAnalytical: false, workingPapers: [{ ref: "430.10", internationalRef: "BS-30.1", key: "A05.01", name: "Age analysis and selections" }, { ref: "430.20", internationalRef: "BS-30.2", key: "A05.02", name: "Debtor days and trends" }, { ref: "430.30", internationalRef: "BS-30.3", key: "A05.03", name: "Confirmations and receipts" }, { ref: "430.40", internationalRef: "BS-30.4", key: "A05.04", name: "Overdue debts and allowance" }, { ref: "430.50", internationalRef: "BS-30.5", key: "A05.05", name: "Credits and related parties" }, { ref: "430.60", internationalRef: "BS-30.6", key: "A05.06", name: "Completeness and cut-off" }, { ref: "430.70", internationalRef: "BS-30.7", key: "A05.07", name: "Rights and security" }, { ref: "430.80", internationalRef: "BS-30.8", key: "A05.08", name: "Prepayments and other balances" }, { ref: "430.90", internationalRef: "BS-30.9", key: "A05.09", name: "Journals and presentation" }] },
    "630": { name: "Trade and other payables", areaId: "A06", casewareRef: "630", internationalRef: "BS-60", stage: "P4", mode: "lead", leadRef: "630", linkedTo: null, dormantByDefault: false, isaRefs: ["ISA 500", "ISA 505", "ISA 540"], accountingRefs: ["IFRS 9", "IAS 37", "IFRS for SMEs Sec. 11", "IFRS for SMEs Sec. 21"], branchAnalytical: false, workingPapers: [{ ref: "630.10", internationalRef: "BS-60.1", key: "A06.01", name: "Creditor ageing" }, { ref: "630.20", internationalRef: "BS-60.2", key: "A06.02", name: "Local supplier reconciliations" }, { ref: "630.30", internationalRef: "BS-60.3", key: "A06.03", name: "Foreign suppliers" }, { ref: "630.40", internationalRef: "BS-60.4", key: "A06.04", name: "Related-party balances" }, { ref: "630.50", internationalRef: "BS-60.5", key: "A06.05", name: "Unrecorded liabilities" }, { ref: "630.60", internationalRef: "BS-60.6", key: "A06.06", name: "Purchases and cut-off" }, { ref: "630.70", internationalRef: "BS-60.7", key: "A06.07", name: "Accruals and advances" }, { ref: "630.80", internationalRef: "BS-60.8", key: "A06.08", name: "Journals and disclosure" }] },
    "420": { name: "Cash and cash equivalents", areaId: "A07", casewareRef: "420", internationalRef: "BS-40", stage: "P4", mode: "lead", leadRef: "420", linkedTo: null, dormantByDefault: false, isaRefs: ["ISA 500", "ISA 505"], accountingRefs: ["IAS 7", "IFRS for SMEs Sec. 7", "IFRS for SMEs Sec. 11"], branchAnalytical: false, workingPapers: [{ ref: "420.10", internationalRef: "BS-40.1", key: "A07.01", name: "Bank analysis" }, { ref: "420.20", internationalRef: "BS-40.2", key: "A07.02", name: "Completeness and transfers" }, { ref: "420.30", internationalRef: "BS-40.3", key: "A07.03", name: "Existence and reconciliation" }, { ref: "420.40", internationalRef: "BS-40.4", key: "A07.04", name: "Rights and restrictions" }, { ref: "420.50", internationalRef: "BS-40.5", key: "A07.05", name: "Valuation" }, { ref: "420.60", internationalRef: "BS-40.6", key: "A07.06", name: "Cash journals" }, { ref: "420.70", internationalRef: "BS-40.7", key: "A07.07", name: "Presentation" }] },
    "347": { name: "Group loans and investments", areaId: "A08", casewareRef: "347", internationalRef: "BS-50", stage: "P5", mode: "lead", leadRef: "347", linkedTo: null, dormantByDefault: false, isaRefs: ["ISA 505", "ISA 550", "ISA 540"], accountingRefs: ["IAS 24", "IAS 27", "IFRS 9", "IFRS for SMEs Sec. 9", "IFRS for SMEs Sec. 11", "IFRS for SMEs Sec. 33"], branchAnalytical: false, workingPapers: [{ ref: "347.10", internationalRef: "BS-50.1", key: "A08.01", name: "Group structure" }, { ref: "347.20", internationalRef: "BS-50.2", key: "A08.02", name: "Investment holdings" }, { ref: "347.30", internationalRef: "BS-50.3", key: "A08.03", name: "Reciprocal loan balances" }, { ref: "347.40", internationalRef: "BS-50.4", key: "A08.04", name: "Loan movement and terms" }, { ref: "347.50", internationalRef: "BS-50.5", key: "A08.05", name: "Intercompany transactions" }] },
    "348": { name: "Counterparty loan", areaId: "A09", casewareRef: "348", internationalRef: "BS-51", stage: "P5", mode: "lead", leadRef: "348", linkedTo: null, dormantByDefault: false, isaRefs: ["ISA 505", "ISA 550", "ISA 540"], accountingRefs: ["IFRS 9", "IAS 24", "IFRS for SMEs Sec. 11", "IFRS for SMEs Sec. 33"], branchAnalytical: false, workingPapers: [{ ref: "348.10", internationalRef: "BS-51.1", key: "A09.01", name: "Counterparty and direction" }, { ref: "348.20", internationalRef: "BS-51.2", key: "A09.02", name: "Movement and recoverability" }, { ref: "348.30", internationalRef: "BS-51.3", key: "A09.03", name: "Terms and classification" }] },
    "550": { name: "Other financial liabilities and leases", areaId: "A10", casewareRef: "550", internationalRef: "BS-70", stage: "P5", mode: "lead", leadRef: "550", linkedTo: null, dormantByDefault: false, isaRefs: ["ISA 500", "ISA 505", "ISA 540"], accountingRefs: ["IFRS 9", "IFRS 16", "IFRS for SMEs Sec. 11", "IFRS for SMEs Sec. 20"], branchAnalytical: false, workingPapers: [{ ref: "550.10", internationalRef: "BS-70.1", key: "A10.01", name: "Facilities and rights" }, { ref: "550.20", internationalRef: "BS-70.2", key: "A10.02", name: "Completeness of borrowings" }, { ref: "550.30", internationalRef: "BS-70.3", key: "A10.03", name: "Instalment sale movement" }, { ref: "550.40", internationalRef: "BS-70.4", key: "A10.04", name: "Interest and fees" }, { ref: "550.50", internationalRef: "BS-70.5", key: "A10.05", name: "Lease assessment" }, { ref: "550.60", internationalRef: "BS-70.6", key: "A10.06", name: "Maturities and covenants" }] },
    "620": { name: "Bank facility and classification", areaId: "A11", casewareRef: "620", internationalRef: "BS-71", stage: "P5", mode: "lead", leadRef: "620", linkedTo: null, dormantByDefault: false, isaRefs: ["ISA 505", "ISA 500"], accountingRefs: ["IAS 1", "IFRS 9", "IFRS for SMEs Sec. 4", "IFRS for SMEs Sec. 11"], branchAnalytical: false, workingPapers: [{ ref: "620.10", internationalRef: "BS-71.1", key: "A11.01", name: "Facility confirmation" }, { ref: "620.20", internationalRef: "BS-71.2", key: "A11.02", name: "Limit and interest" }, { ref: "620.30", internationalRef: "BS-71.3", key: "A11.03", name: "Presentation review" }] },
    "805": { name: "Share capital and statutory records", areaId: "A12", casewareRef: "805", internationalRef: "BS-80", stage: "P5", mode: "lead", leadRef: "805", linkedTo: null, dormantByDefault: false, isaRefs: ["ISA 500", "ISA 250"], accountingRefs: ["IAS 32", "IAS 1", "IFRS for SMEs Sec. 22"], branchAnalytical: false, workingPapers: [{ ref: "805.10", internationalRef: "BS-80.1", key: "A12.01", name: "Capital by class" }, { ref: "805.20", internationalRef: "BS-80.2", key: "A12.02", name: "Ownership register" }, { ref: "805.30", internationalRef: "BS-80.3", key: "A12.03", name: "Changes in capital" }, { ref: "805.40", internationalRef: "BS-80.4", key: "A12.04", name: "Officers and annual returns" }, { ref: "805.50", internationalRef: "BS-80.5", key: "A12.05", name: "Equity disclosures" }] },
    "810": { name: "Retained income and reserves", areaId: "A13", casewareRef: "810", internationalRef: "BS-81", stage: "P5", mode: "lead", leadRef: "810", linkedTo: null, dormantByDefault: false, isaRefs: ["ISA 500", "ISA 510"], accountingRefs: ["IAS 1", "IFRS for SMEs Sec. 6"], branchAnalytical: false, workingPapers: [{ ref: "810.10", internationalRef: "BS-81.1", key: "A13.01", name: "Retained income movement" }, { ref: "810.20", internationalRef: "BS-81.2", key: "A13.02", name: "Distributions" }, { ref: "810.30", internationalRef: "BS-81.3", key: "A13.03", name: "Reserve transfers" }, { ref: "810.40", internationalRef: "BS-81.4", key: "A13.04", name: "Direct entries and disclosures" }] },
    "695": { name: "Current tax control", areaId: "A14", casewareRef: "695", internationalRef: "TX-10", stage: "P5", mode: "lead", leadRef: "695", linkedTo: null, dormantByDefault: false, isaRefs: ["ISA 500", "ISA 505", "ISA 250"], accountingRefs: ["IAS 12", "IFRS for SMEs Sec. 29"], branchAnalytical: false, workingPapers: [{ ref: "695.10", internationalRef: "TX-10.1", key: "A14.01", name: "Tax authority statement" }, { ref: "695.20", internationalRef: "TX-10.2", key: "A14.02", name: "Provisional payments" }, { ref: "695.30", internationalRef: "TX-10.3", key: "A14.03", name: "Current tax presentation" }] },
    "395": { name: "Deferred tax", areaId: "A15", casewareRef: "395", internationalRef: "TX-20", stage: "P5", mode: "lead", leadRef: "395", linkedTo: null, dormantByDefault: false, isaRefs: ["ISA 500", "ISA 540"], accountingRefs: ["IAS 12", "IFRS for SMEs Sec. 29"], branchAnalytical: false, workingPapers: [{ ref: "395.10", internationalRef: "TX-20.1", key: "A15.01", name: "Temporary differences" }, { ref: "395.20", internationalRef: "TX-20.2", key: "A15.02", name: "Asset recoverability" }, { ref: "395.30", internationalRef: "TX-20.3", key: "A15.03", name: "Deferred tax movement" }] },
    "795": { name: "Income tax expense", areaId: "A16", casewareRef: "795", internationalRef: "TX-30", stage: "P5", mode: "lead", leadRef: "795", linkedTo: null, dormantByDefault: false, isaRefs: ["ISA 500", "ISA 520", "ISA 540"], accountingRefs: ["IAS 12", "IFRS for SMEs Sec. 29"], branchAnalytical: false, workingPapers: [{ ref: "795.10", internationalRef: "TX-30.1", key: "A16.01", name: "Current tax calculation" }, { ref: "795.20", internationalRef: "TX-30.2", key: "A16.02", name: "Tax expense components" }, { ref: "795.30", internationalRef: "TX-30.3", key: "A16.03", name: "Effective tax reconciliation" }] },
    "A17": { name: "Indirect tax (VAT/GST) control", areaId: "A17", casewareRef: "VAT", internationalRef: "TX-40", stage: "P5", mode: "linked", leadRef: null, linkedTo: "430", dormantByDefault: false, isaRefs: ["ISA 500", "ISA 250"], accountingRefs: ["IAS 1", "IFRS for SMEs Sec. 4"], branchAnalytical: false, workingPapers: [{ ref: "VAT.10", internationalRef: "TX-40.1", key: "A17.01", name: "Indirect tax returns by period" }, { ref: "VAT.20", internationalRef: "TX-40.2", key: "A17.02", name: "Control account bridge" }, { ref: "VAT.30", internationalRef: "TX-40.3", key: "A17.03", name: "Output tax and turnover" }, { ref: "VAT.40", internationalRef: "TX-40.4", key: "A17.04", name: "Year-end and presentation" }] },
    "A18": { name: "Finance costs", areaId: "A18", casewareRef: "FC", internationalRef: "IS-50", stage: "P5", mode: "linked", leadRef: null, linkedTo: "750.40-G", dormantByDefault: false, isaRefs: ["ISA 500", "ISA 520"], accountingRefs: ["IFRS 9", "IFRS for SMEs Sec. 11", "IFRS for SMEs Sec. 25"], branchAnalytical: false, workingPapers: [{ ref: "FC.10", internationalRef: "IS-50.1", key: "A18.01", name: "Interest-bearing facilities" }, { ref: "FC.20", internationalRef: "IS-50.2", key: "A18.02", name: "Interest recalculation" }, { ref: "FC.30", internationalRef: "IS-50.3", key: "A18.03", name: "Accrual and presentation" }] },
    "A19": { name: "Other income", areaId: "A19", casewareRef: "OI", internationalRef: "IS-30", stage: "P5", mode: "linked", leadRef: null, linkedTo: "700", dormantByDefault: false, isaRefs: ["ISA 500", "ISA 520"], accountingRefs: ["IFRS 15", "IFRS for SMEs Sec. 23"], branchAnalytical: false, workingPapers: [{ ref: "OI.10", internationalRef: "IS-30.1", key: "A19.01", name: "Income classification" }, { ref: "OI.20", internationalRef: "IS-30.2", key: "A19.02", name: "Receipt verification" }, { ref: "OI.30", internationalRef: "IS-30.3", key: "A19.03", name: "Completeness and cut-off" }] },
    "A20": { name: "Journals and management override", areaId: "A20", casewareRef: "JM", internationalRef: "CC-03", stage: "P6", mode: "file-wide", leadRef: null, linkedTo: null, dormantByDefault: false, isaRefs: ["ISA 240", "ISA 330"], accountingRefs: ["IAS 8", "IFRS for SMEs Sec. 10"], branchAnalytical: false, workingPapers: [{ ref: "JM.10", internationalRef: "CC-03.1", key: "A20.01", name: "Population control" }, { ref: "JM.20", internationalRef: "CC-03.2", key: "A20.02", name: "Selection criteria" }, { ref: "JM.30", internationalRef: "CC-03.3", key: "A20.03", name: "Journal evidence" }, { ref: "JM.40", internationalRef: "CC-03.4", key: "A20.04", name: "Audit adjustments" }] },
    "A21": { name: "Related parties", areaId: "A21", casewareRef: "RP", internationalRef: "CC-04", stage: "P6", mode: "file-wide", leadRef: null, linkedTo: null, dormantByDefault: false, isaRefs: ["ISA 550"], accountingRefs: ["IAS 24", "IFRS for SMEs Sec. 33"], branchAnalytical: false, workingPapers: [{ ref: "RP.10", internationalRef: "CC-04.1", key: "A21.01", name: "Relationship register" }, { ref: "RP.20", internationalRef: "CC-04.2", key: "A21.02", name: "Transaction terms" }, { ref: "RP.30", internationalRef: "CC-04.3", key: "A21.03", name: "Outstanding balances" }, { ref: "RP.40", internationalRef: "CC-04.4", key: "A21.04", name: "Remuneration and disclosure" }] },
    "A22": { name: "Subsequent events and going concern", areaId: "A22", casewareRef: "GC", internationalRef: "CC-05", stage: "P6", mode: "file-wide", leadRef: null, linkedTo: null, dormantByDefault: false, isaRefs: ["ISA 560", "ISA 570"], accountingRefs: ["IAS 10", "IAS 1", "IFRS for SMEs Sec. 32", "IFRS for SMEs Sec. 3"], branchAnalytical: false, workingPapers: [{ ref: "SE.10", internationalRef: "CC-05.1", key: "A22.01", name: "Events register" }, { ref: "SE.20", internationalRef: "CC-05.2", key: "A22.02", name: "Adjustment or disclosure" }, { ref: "SE.30", internationalRef: "CC-05.3", key: "A22.03", name: "Cash flow and sensitivities" }, { ref: "SE.40", internationalRef: "CC-05.4", key: "A22.04", name: "Funding and commitments" }] },
    "A23": { name: "Inventory", areaId: "A23", casewareRef: "INV", internationalRef: "BS-20", stage: "P6", mode: "template", leadRef: null, linkedTo: null, dormantByDefault: true, isaRefs: ["ISA 501", "ISA 500", "ISA 540"], accountingRefs: ["IAS 2", "IFRS for SMEs Sec. 13"], branchAnalytical: false, workingPapers: [{ ref: "INV.10", internationalRef: "BS-20.1", key: "A23.01", name: "Inventory analysis" }, { ref: "INV.20", internationalRef: "BS-20.2", key: "A23.02", name: "Count attendance" }, { ref: "INV.30", internationalRef: "BS-20.3", key: "A23.03", name: "Existence and completeness" }, { ref: "INV.40", internationalRef: "BS-20.4", key: "A23.04", name: "Cut-off and count roll-forward" }, { ref: "INV.50", internationalRef: "BS-20.5", key: "A23.05", name: "Cost and conversion" }, { ref: "INV.60", internationalRef: "BS-20.6", key: "A23.06", name: "Net realisable value" }, { ref: "INV.70", internationalRef: "BS-20.7", key: "A23.07", name: "Ownership and goods in transit" }, { ref: "INV.80", internationalRef: "BS-20.8", key: "A23.08", name: "Journals and presentation" }] },
    "A24": { name: "Investment property", areaId: "A24", casewareRef: "IP", internationalRef: "BS-12", stage: "P6", mode: "template", leadRef: null, linkedTo: null, dormantByDefault: true, isaRefs: ["ISA 500", "ISA 540", "ISA 620"], accountingRefs: ["IAS 40", "IFRS for SMEs Sec. 16"], branchAnalytical: false, workingPapers: [{ ref: "IP.10", internationalRef: "BS-12.1", key: "A24.01", name: "Ownership and use" }, { ref: "IP.20", internationalRef: "BS-12.2", key: "A24.02", name: "Property movement without depreciation" }, { ref: "IP.30", internationalRef: "BS-12.3", key: "A24.03", name: "Property movement with depreciation" }, { ref: "IP.40", internationalRef: "BS-12.4", key: "A24.04", name: "Valuation evidence" }, { ref: "IP.50", internationalRef: "BS-12.5", key: "A24.05", name: "Transfers and disposals" }] },
    "A25": { name: "Other financial assets", areaId: "A25", casewareRef: "OFA", internationalRef: "BS-52", stage: "P6", mode: "template", leadRef: null, linkedTo: null, dormantByDefault: true, isaRefs: ["ISA 500", "ISA 505", "ISA 540"], accountingRefs: ["IFRS 9", "IFRS 13", "IFRS for SMEs Sec. 11", "IFRS for SMEs Sec. 12"], branchAnalytical: false, workingPapers: [{ ref: "FA.10", internationalRef: "BS-52.1", key: "A25.01", name: "Non-group holdings" }, { ref: "FA.20", internationalRef: "BS-52.2", key: "A25.02", name: "Holding movements" }, { ref: "FA.30", internationalRef: "BS-52.3", key: "A25.03", name: "Valuation and recoverability" }, { ref: "FA.40", internationalRef: "BS-52.4", key: "A25.04", name: "Shareholder and third-party loans" }, { ref: "FA.50", internationalRef: "BS-52.5", key: "A25.05", name: "Presentation and income" }] },
    "A26": { name: "Investment income", areaId: "A26", casewareRef: "II", internationalRef: "IS-60", stage: "P6", mode: "template", leadRef: null, linkedTo: null, dormantByDefault: true, isaRefs: ["ISA 500", "ISA 505"], accountingRefs: ["IFRS 9", "IFRS 15", "IFRS for SMEs Sec. 11", "IFRS for SMEs Sec. 23"], branchAnalytical: false, workingPapers: [{ ref: "II.10", internationalRef: "IS-60.1", key: "A26.01", name: "Interest by source" }, { ref: "II.20", internationalRef: "IS-60.2", key: "A26.02", name: "Loan interest" }, { ref: "II.30", internationalRef: "IS-60.3", key: "A26.03", name: "Dividend income" }] },
    "A27": { name: "Intangible assets", areaId: "A27", casewareRef: "INT", internationalRef: "BS-11", stage: "P6", mode: "template", leadRef: null, linkedTo: null, dormantByDefault: true, isaRefs: ["ISA 500", "ISA 540"], accountingRefs: ["IAS 38", "IAS 36", "IFRS for SMEs Sec. 18", "IFRS for SMEs Sec. 27"], branchAnalytical: false, workingPapers: [{ ref: "IA.10", internationalRef: "BS-11.1", key: "A27.01", name: "Rights and recognition" }, { ref: "IA.20", internationalRef: "BS-11.2", key: "A27.02", name: "Movement and amortisation" }, { ref: "IA.30", internationalRef: "BS-11.3", key: "A27.03", name: "Impairment and disclosure" }] },
  };

  // Three-block ISA 500 substantive vouching component (Ledger -> Supporting Doc -> Verification),
  // shared by 720.40 (IS-20.3) and 750.40 (IS-70.4). Tax rate is configurable per jurisdiction preset.
  const SUBSTANTIVE_VOUCHING_SCHEDULE = {
    sheets: [
      "1 · Transactions as per general ledger",
      "2 · As per supporting document",
      "3 · Verification & work done",
    ],
    taxCorrect: ["Tax shown", "No tax shown", "Proforma only", "Check counterparty tax ID", "Invoice required"],
    vatCorrect: ["Tax shown", "No tax shown", "Proforma only", "Check counterparty tax ID", "Invoice required"],
    casts: ["Totals agree", "Differs"],
    yesNo: ["Yes", "No"],
    classification: [
      "Yes",
      "Source date differs",
      "GL amount differs",
      "GL allocation open",
      "Posting date open",
      "Post-year-end invoice",
    ],
    verifiedTax: ["Tax shown", "No tax shown"],
    verifiedVat: ["Tax shown", "No tax shown"],
    taxRate: 0.15,
    taxRatePercent: 15,
    vatRate: 0.15,
    documentThreshold: 5000,
  };

  // Universal Lead / Control Procedures included at the top of every section
  const UNIVERSAL_LEAD_PROCEDURES = [
    { ref: "L1", assertion: "_lead", text: "Obtain the CY Trial Balance and General Ledger; reconcile the section population to the TB account-by-account (verifying zero hidden offsetting variances) and tie opening balances to PY signed AFS." },
    { ref: "L2", assertion: "_lead", text: "Perform analytical review (CY vs PY movement in amount and %), identify fluctuations exceeding Performance Materiality or unusual trends, and corroborate management explanations with supporting evidence." },
    { ref: "L3", assertion: "_lead", text: "Cast and cross-cast all client schedules and working paper tables, verify formula integrity, and protect CaseWare CWDoc/CWLINK/CWEval links where applicable." },
  ];

  // Vendor-neutral ISA procedures library keyed by primary area / lead-sheet reference.
  const PROCEDURES_LIBRARY = {
    "700": {
      occurrence: [
        "Select the revenue population from the trial balance and general ledger (key items above performance materiality plus a systematic residual sample), and vouch each selected sale to the sales invoice, signed delivery note or proof of service, and originating order or contract.",
        "Agree quantities, prices and discount authorisation on the originating documents to the sales invoice, reperform casts and indirect tax, and trace the invoice through to the receivables ledger.",
        "Where no delivery evidence is held, record the line as unsupported and exclude the amount from the value verified.",
      ],
      completeness: [
        "Reconcile the revenue population to the trial balance and sales journal, and test the sequence of sales invoices and credit notes from the prior year's last number forward, listing any missing, duplicated or backdated numbers.",
        "Reconcile turnover to the indirect tax returns for every period, list each reconciling item, and agree the total to the annual financial statements.",
      ],
      accuracy: [
        "Recast the monthly sales analysis and gross profit analysis with current and prior year by month, and explain every material movement.",
        "Recalculate gross profit percentage by month and investigate any negative or abnormal month, including timing mismatches between revenue and cost of sales.",
      ],
      cutoff: [
        "Select the last invoices before year-end and the first invoices after it, and compare the invoice date to the delivery note date and general ledger posting date, extending the sample if errors are found.",
        "Test credit notes raised after year-end against the original invoice date; where a prior-period sale is reversed, evaluate a provision for credit notes and the related cost of sales / inventory effect.",
      ],
      classification: [
        "Confirm revenue is recorded in the correct stream and account, and that discounts, rebates and credit notes are presented as deductions from revenue rather than expenses.",
        "Confirm other income is separately identified and that revenue is not overstated by grossing up pass-through or agency amounts.",
      ],
      presentation: [
        "Agree the lead sheet total to the statement of comprehensive income and revenue note, and confirm disclosed revenue streams match accounting records.",
        "Confirm the revenue recognition assessment (e.g. IFRS 15 / IFRS for SMEs Section 23) is documented and contract liabilities are properly disclosed.",
      ],
    },
    "720": {
      occurrence: [
        "Select the cost of sales population from the trial balance and general ledger (key items above performance materiality plus a residual sample), and vouch each selected charge to the supplier or intercompany invoice, delivery/service evidence, and work order or goods receipt.",
        "For intercompany charges, agree the amount to the executed agreement, the counterparty's recorded income, and management authority; document any discrepancy explicitly.",
        "Where no supporting document is held, leave the document table empty, mark verification status 'Invoice required', and exclude the amount from verified coverage.",
      ],
      accuracy: [
        "Recalculate direct and intercompany charges on the contractual basis (unit rate, hours, volume, or agreed margin) and compare to the invoiced and recorded amounts.",
        "Recast every class schedule separately for ledger columns and supporting document columns, explaining any variance line by line.",
        "Recalculate indirect tax at the applicable statutory rate where taxable, comparing to the ledger and supporting document; note exempt or non-taxable group charges.",
      ],
      completeness: [
        "Reconcile the cost of sales population account by account to the trial balance and confirm the general ledger carries every posting.",
        "Perform reverse completeness checks where applicable (e.g. comparing counterparty income schedules or goods receipts to recorded costs) and investigate unrecorded items.",
        "Scan accounts outside cost of sales (operating expenses, PPE, inventory) for misclassified direct costs.",
      ],
      cutoff: [
        "Compare transaction dates and posting dates around year-end, testing charges recorded after year-end for goods/services delivered before year-end.",
        "Review billing cycles straddling year-end to verify proper accrual or deferral.",
      ],
      classification: [
        "Confirm each charge is allocated to the appropriate cost category, department, or branch.",
        "Identify capital items (asset purchases or major improvements) and reclassify to PPE where appropriate.",
        "Agree overhead allocations to approved recovery schedules and confirm totals reconcile to the lead sheet.",
      ],
      presentation: [
        "Agree the lead sheet total to the annual financial statements and cost of sales note.",
        "Identify related-party cost charges and cross-reference counterparties and amounts to the related-party disclosure note.",
      ],
    },
    "750": {
      occurrence: [
        "Select the expense population from the trial balance and general ledger for each expense class (key items above performance materiality plus a systematic residual sample), documenting population N, sample n, interval, and exclusions.",
        "For each selected item, capture general ledger fields and supporting invoice fields separately (never copying GL text into document columns) and evaluate agreement objectively.",
        "Where no valid document is held (proforma only or missing), leave document fields blank, mark 'Invoice required' or 'Proforma only', and exclude the amount from verified value.",
      ],
      completeness: [
        "Reconcile each expense class to the trial balance account by account and confirm recurring monthly expenses (rent, insurance, utilities, retainers) reflect the expected number of periods.",
        "Scan accounts outside operating expenses for misclassified expenses and cross-reference the search for unrecorded liabilities in payables.",
      ],
      accuracy: [
        "Recast each class schedule: ledger totals and supporting document totals must cast independently with differences explained line by line.",
        "Recalculate indirect tax at the applicable engagement tax rate where claimable and confirm each invoice casts (net + tax = gross).",
      ],
      cutoff: [
        "Inspect invoices posted immediately before and after year-end, comparing service/consumption period dates against posting dates to verify accruals and prepayments.",
      ],
      classification: [
        "Confirm each line sits in the correct expense class, flagging capital items, employee costs, revenue deductions, or third-party entity expenses for reclassification.",
      ],
      presentation: [
        "Agree expense totals and statutory note disclosures (auditor's remuneration, depreciation, lease expense, impairments, related-party fees) to the financial statements.",
        "Confirm indirect tax was not claimed on invalid or proforma documents.",
      ],
    },
    "305": {
      existence: [
        "Select a sample of assets from the Fixed Asset Register (FAR), physically inspect items to confirm existence and working condition, and match unique asset tags/serial numbers.",
        "Inspect disposals and scrappings during the year; agree proceeds to bank statements/sales invoices and verify derecognition from the FAR.",
      ],
      rights: [
        "Inspect title deeds, vehicle registration certificates, and purchase invoices for additions and high-value assets to confirm legal ownership and identify encumbrances or pledges.",
        "Review loan agreements, bank confirmations, and minutes for assets pledged as security.",
      ],
      completeness: [
        "Reconcile FAR Cost and Accumulated Depreciation separately by asset class (Opening + Additions - Disposals +/- Transfers = Closing) and tie totals to the GL and TB.",
        "Scan repairs and maintenance and general expenses above threshold for capital expenditure that should be capitalised.",
        "Perform floor-to-sheet physical observation of major assets and trace back to the FAR.",
      ],
      valuation: [
        "Vouch additions (key items above threshold + residual sample) to supplier invoices; verify cost excludes recoverable indirect tax and includes directly attributable costs.",
        "Recalculate annual depreciation per class using entity accounting policies (useful lives, residual values, pro-rata dates) and investigate variances above Clearly Trivial.",
        "Assess assets for impairment indicators (idle, damaged, obsolete) and review management's useful life / residual value reassessment.",
      ],
      classification: [
        "Verify assets are allocated to the correct class (land & buildings, machinery, vehicles, equipment, right-of-use assets) and that land is not depreciated.",
      ],
      presentation: [
        "Verify the PPE note reconciles opening-to-closing Cost, Accumulated Depreciation, and Carrying Amount per class, disclosing depreciation methods, useful lives, and pledged assets.",
      ],
    },
    "430": {
      existence: [
        "Agree Trade Receivables age analysis totals to the GL and TB; vouch sampled balances to subsequent cash receipts or signed invoices and proof of delivery.",
        "Send direct positive confirmations for material or uncollected balances where appropriate and reconcile differences.",
      ],
      rights: [
        "Review factoring, cession, or credit facility agreements and bank confirmations for receivables pledged as security.",
      ],
      completeness: [
        "Reconcile sub-ledger ageing totals to the GL control account; review credit balances for reclassification to payables or contract liabilities.",
        "Test pre- and post-year-end credit notes for unrecorded returns or revenue reversals.",
      ],
      valuation: [
        "Evaluate the credit loss / doubtful debt allowance against overdue ageing buckets, disputed accounts, and subsequent cash collections; recalculate the provision.",
        "Recalculate material prepayments against underlying invoices/contracts and verify period apportionment.",
      ],
      classification: [
        "Separate trade receivables from staff loans, deposits, tax refunds, and related-party balances, confirming current vs non-current split.",
      ],
      presentation: [
        "Verify disclosures for carrying amounts, allowance movement, credit risk concentration, and pledged receivables.",
      ],
    },
    "630": {
      existence: [
        "Agree Trade Payables ageing to the GL and TB; vouch sampled balances and accruals to supplier statements, invoices, and subsequent payments.",
      ],
      rights: [
        "Confirm recorded liabilities and accruals represent present legal or constructive obligations at year-end.",
      ],
      completeness: [
        "Reconcile key supplier year-end statements (including zero/small-balance active suppliers) directly to the payables ageing and investigate reconciling items.",
        "Perform a search for unrecorded liabilities by inspecting post-year-end bank payments and unpaid invoice files above threshold.",
        "Recalculate deferred income / customer deposits against underlying service periods.",
      ],
      valuation: [
        "Recalculate material accruals and provisions (audit fee, leave pay, bonus, utilities) against contracts, payroll records, or subsequent invoices; verify FX creditors at closing spot rate.",
      ],
      classification: [
        "Investigate debit balances in payables for reclassification to prepayments/receivables, and separate trade payables from accruals, tax, payroll, and deferred income.",
      ],
      presentation: [
        "Verify disclosures for trade and other payables, provision roll-forwards, and contingent liabilities.",
      ],
    },
    "420": {
      existence: [
        "Obtain independent bank confirmation certificates directly from each financial institution confirming year-end balances, facilities, signatories, and guarantees.",
        "Agree closing bank statement balances to bank reconciliations and independent confirmations; perform petty cash count or roll-back if material.",
      ],
      rights: [
        "Confirm all bank accounts are held in the entity's legal name and inspect for restricted cash, pledged deposits, or legal right of set-off.",
      ],
      completeness: [
        "Obtain a list of all bank accounts opened, active, or closed during the year and confirm inclusion in the TB.",
        "Test inter-bank transfers around year-end (5 days before and after) to confirm both legs sit in the same period.",
        "Inspect post-year-end bank statements to confirm reconciling items cleared promptly.",
      ],
      valuation: [
        "Reperform mathematical accuracy of year-end bank reconciliations and vouch reconciling items above threshold.",
        "For foreign currency accounts, recalculate closing translation using independent spot exchange rates and tie FX differences to P&L.",
      ],
      classification: [
        "Present bank overdrafts under current liabilities (unless legally enforceable right of set-off exists) and assess term deposits over 3 months.",
      ],
      presentation: [
        "Verify the cash and cash equivalents note reconciles to the statement of cash flows and discloses restricted cash, undrawn facilities, and security.",
      ],
    },
    "65": {
      occurrence: [
        "Select employees across payroll months; vouch net pay to bank EFT batches, gross earnings/deductions to signed contracts and approved payslips, and verify employee existence.",
      ],
      completeness: [
        "Build a month-by-component payroll-to-GL bridge reconciling monthly payroll summaries to the GL across all 12 months.",
        "Reconcile annual payroll totals to periodic payroll tax returns and annual reconciliations; trace manual payroll journals.",
      ],
      accuracy: [
        "Recalculate gross-to-net pay, tax withholdings, and employer contributions on sampled payslips; tie directors'/executive remuneration to approved minutes and contracts.",
      ],
      cutoff: [
        "Verify year-end payroll accruals (leave pay, bonus/13th-cheque, unpaid payroll tax liabilities) against supporting calculations and post-year-end settlement.",
      ],
      classification: [
        "Confirm employee costs are split appropriately between cost of sales (direct labour), operating expenses, and key management remuneration.",
      ],
      presentation: [
        "Verify AFS disclosure of directors'/key management compensation and retirement benefit contributions as required by the reporting framework.",
      ],
    },
    "A01": {
      completeness: [
        "Compare prior-year closing balance sheet accounts line-by-line to current-year opening GL balances, confirming P&L accounts closed to retained earnings.",
      ],
      accuracy: [
        "Trace any opening-balance adjustments to documented prior-period restatement journals and approved management explanations.",
      ],
      occurrence: [
        "Inspect first-day postings and reversals to confirm opening balances were not inappropriately altered.",
      ],
    },
    "A02": {
      completeness: [
        "Extract every GL posting preserving source row references and reconcile every account individually (Opening + Net Movement = Closing) to the Trial Balance.",
      ],
      accuracy: [
        "Verify opening balances agree to prior-year signed AFS and run deterministic cast and stale-name checks before releasing schedules.",
      ],
      presentation: [
        "Map every TB account cleanly to its AFS line item and active working-paper reference without orphaned accounts.",
      ],
    },
    "A20": {
      completeness: [
        "Obtain the complete journal population, verify total debits equal total credits, and reconcile net movement to the Trial Balance account by account.",
      ],
      accuracy: [
        "Verify manual and adjusting journals balance (DR = CR) and carry full narrative, user, and date metadata.",
      ],
      occurrence: [
        "Apply ISA 240 high-risk criteria (round amounts, weekend/after-hours postings, rare account pairs, post-closing entries, senior management entries) and vouch selected journals.",
      ],
      cutoff: [
        "Inspect all post-closing and year-end adjusting journals posted after year-end.",
      ],
      presentation: [
        "Summarise AUD, RCL, and OVR journals and uncorrected misstatements for management representation and partner sign-off.",
      ],
    },
    "A21": {
      completeness: [
        "Obtain management's related-party register and cross-check against corporate registry filings, shareholder registers, payroll, and major counterparty listings.",
      ],
      accuracy: [
        "Reconcile related-party balances and transactions to executed agreements and GL accounts.",
      ],
      occurrence: [
        "Evaluate authorisation and arm's-length terms of significant related-party transactions.",
      ],
      presentation: [
        "Confirm complete disclosure of relationships, nature of transactions, outstanding balances, and key management compensation.",
      ],
    },
    "A22": {
      completeness: [
        "Inspect board/management minutes from year-end to report date, post-year-end management accounts, and bank statements for subsequent events and commitments.",
      ],
      cutoff: [
        "Classify identified subsequent events into adjusting (conditions existed at year-end) versus non-adjusting (conditions arose after year-end).",
      ],
      presentation: [
        "Evaluate going concern for at least 12 months from AFS approval date (budgets, cash flow forecasts, covenants, liquidity) and verify required disclosures.",
      ],
    },
  };

  const SAMPLING_APPROACHES = [
    { id: "key_plus_residual", label: "Key Items Above Threshold + Residual Sample", desc: "Test 100% of items >= threshold, then sample the residual pool using a documented risk-based sample size." },
    { id: "full_100", label: "100% Population Testing", desc: "Test every item in the eligible population (best for small populations, cash, loans, leases, equity)." },
    { id: "mus", label: "Monetary Unit Sampling (MUS)", desc: "Value-weighted systematic selection using engagement PM and confidence factor." },
    { id: "systematic", label: "Systematic Interval Selection", desc: "Fixed interval with documented N, n, sort order, random start, and end-point rule." },
    { id: "haphazard", label: "Haphazard Selection", desc: "Non-statistical selection across the full year without conscious bias, documenting coverage denominator." },
    { id: "targeted_only", label: "Targeted / High-Risk Key Items Only", desc: "Non-representative targeted selection (explicitly document limited projection scope)." },
    { id: "analytical_recalc", label: "Substantive Analytical / Full Recalculation", desc: "Full independent recalculation or disaggregated monthly analytical expectation (e.g. depreciation, interest, payroll bridge)." },
  ];

  const DEFAULT_PREFERENCES = {
    firmId: "default",
    firmName: "",
    preparerInitials: "",
    preparerName: "",
    defaultReferenceScheme: "international",
    jurisdiction: "international",
    currency: "USD",
    currencySymbol: "$",
    indirectTaxLabel: "VAT/GST",
    indirectTaxRate: 15,
    reportingFramework: "IFRS for SMEs",
    timezone: "",
    workingDraftPolicy: true,
    caseWareProtection: true,
    noDeletePolicy: true,
    autoRunStaleNameScan: true,
    autoRunCastCheck: true,
    tickmarkStyle: "Standard — Bold Green Arial #008000 superscript V/B/O, Red refs, Blue Lucida m",
    journalPrefix: "",
    defaultSheetLayout: "ask",
    defaultDeliveryMode: "ask",
    defaultSamplingApproach: "ask",
    localKbPath: "",
    priorClientTerms: [],
  };

  const ACCEPTANCE_ITEMS = [
    { id: "AC-01", label: "Client identity and ownership verified (corporate registry / constitution / register)" },
    { id: "AC-02", label: "Acceptance or continuance decision approved by the engagement partner" },
    { id: "AC-03", label: "Independence confirmed for the firm, the engagement team and any network firm used" },
    { id: "AC-04", label: "Engagement letter signed and on file, scope and responsibilities agreed" },
    { id: "AC-05", label: "Prior-year matters, litigation and integrity concerns considered" },
    { id: "AC-06", label: "Fees, budget and resourcing agreed, including any specialist or EQCR need" },
  ];

  const INDEPENDENCE_THREATS = [
    "Self-interest (fee dependence, loans, financial interest)",
    "Self-review (bookkeeping, AFS preparation or other services provided)",
    "Advocacy (promoting the client's position)",
    "Familiarity (long association, close personal relationship)",
    "Intimidation (pressure, threats, litigation)",
  ];

  const RISK_RATINGS = ["Low", "Moderate", "High", "Significant"];

  const REPRESENTATION_ITEMS = [
    { id: "RP-01", label: "Management acknowledges responsibility for the financial statements" },
    { id: "RP-02", label: "All transactions recorded and reflected; no undisclosed side agreements" },
    { id: "RP-03", label: "Related parties and related-party transactions disclosed completely" },
    { id: "RP-04", label: "All known fraud, errors and instances of non-compliance disclosed" },
    { id: "RP-05", label: "Subsequent events requiring adjustment or disclosure identified" },
    { id: "RP-06", label: "Going concern assessment and supporting cash-flow forecast provided" },
  ];

  const GOING_CONCERN_INDICATORS = [
    "Net liability or net current liability position",
    "Fixed-term borrowings approaching maturity without realistic renewal",
    "Indicators of withdrawal of financial support by creditors",
    "Negative operating cash flows",
    "Adverse key financial ratios",
    "Loss of key management, market or licence",
  ];

  const OPINION_TYPES = ["Unmodified", "Qualified", "Adverse", "Disclaimer"];

  const AFS_CHECKLIST = [
    "Statement of financial position, comprehensive income, changes in equity and cash flows cast and cross-cast",
    "Accounting policies consistent with the framework (IFRS for SMEs unless confirmed otherwise)",
    "Prior-year comparatives agree to the signed prior-year AFS or the restated note",
    "Every note reference in the face statements exists and every note is referenced",
    "Related parties, subsequent events and going concern disclosures complete",
    "Directors' report and approval date consistent with the audit report date",
  ];

  const ALLOCATION_COLORS = [
    { hex: "#FFF200", label: "Yellow" },
    { hex: "#92D050", label: "Green" },
    { hex: "#7DD3FC", label: "Sky" },
    { hex: "#FDBA74", label: "Peach" },
    { hex: "#C4B5FD", label: "Lavender" },
    { hex: "#FCA5A5", label: "Coral" },
    { hex: "#6EE7B7", label: "Mint" },
    { hex: "#E2E8F0", label: "Slate" },
  ];

  const ALLOCATION_GROUPS = [
    { id: "top", label: "Top / Admin" },
    { id: "planning", label: "Planning" },
    { id: "tb", label: "TB Section" },
  ];

  const ALLOCATION_STATUSES = ["Not started", "In progress", "In review", "Completed"];

  const ALLOCATION_TEMPLATE_ITEMS = [
    { section: "File setup", sectionType: "", group: "top", linkedSectionCode: "" },
    { section: "2", sectionType: "Engagement setup & administration", group: "top", linkedSectionCode: "" },
    { section: "AFS", sectionType: "Annual financial statements", group: "top", linkedSectionCode: "" },
    { section: "RTM", sectionType: "Report to management", group: "top", linkedSectionCode: "" },
    { section: "Tax Return", sectionType: "Income tax return", group: "top", linkedSectionCode: "" },
    { section: "Statutory Filing", sectionType: "Public interest / statutory score", group: "top", linkedSectionCode: "" },
    { section: "Review time", sectionType: "Senior / manager review", group: "top", linkedSectionCode: "" },
    { section: "Review queries", sectionType: "Clearing review queries", group: "top", linkedSectionCode: "" },
    { section: "Assistance", sectionType: "Team assistance", group: "top", linkedSectionCode: "" },
    { section: "10-12", sectionType: "Planning", group: "planning", linkedSectionCode: "" },
    { section: "Client engagement", sectionType: "Client liaison & meetings", group: "top", linkedSectionCode: "" },
    { section: "17", sectionType: "Opening balance adjustments", group: "top", linkedSectionCode: "" },
    { section: "880", sectionType: "Cashflow", group: "top", linkedSectionCode: "" },
    { section: "Revenue & Other Income", sectionType: "Revenue + Other Income", group: "tb", linkedSectionCode: "700" },
    { section: "Other Expense", sectionType: "Other Expense", group: "tb", linkedSectionCode: "750" },
    { section: "Tax", sectionType: "Tax expense, deferred tax and taxation liability", group: "tb", linkedSectionCode: "695" },
    { section: "Cost of Sales", sectionType: "Cost of Sales", group: "tb", linkedSectionCode: "720" },
    { section: "Property, Plant and Equipment", sectionType: "Property, Plant and Equipment", group: "tb", linkedSectionCode: "305" },
    { section: "Cash and Cash Equivalents", sectionType: "Cash and Cash Equivalents", group: "tb", linkedSectionCode: "420" },
    { section: "Other Current Asset", sectionType: "Other Current Asset", group: "tb", linkedSectionCode: "430" },
    { section: "Other Current Liability", sectionType: "Other Current Liability", group: "tb", linkedSectionCode: "630" },
    { section: "Non Current Liability", sectionType: "Non Current Liability", group: "tb", linkedSectionCode: "550" },
    { section: "Retained Earnings", sectionType: "Retained Earnings", group: "tb", linkedSectionCode: "810" },
    { section: "Share Capital", sectionType: "Share Capital", group: "tb", linkedSectionCode: "805" },
  ];

  function createAllocationTemplate() {
    return {
      team: [],
      budget: {
        teamMembers: 0,
        workingWeeks: 0,
        daysPerWeek: 0,
        hoursPerDay: 0,
        planningHours: 0,
        sectionWorkHours: 0,
      },
      items: [],
      notes: "",
    };
  }

  function getProceduresForSection(sectionCode, assertionIds) {
    const sec = SECTIONS.find(
      (s) =>
        s.code === sectionCode ||
        s.areaId === sectionCode ||
        s.casewareRef === sectionCode ||
        s.internationalRef === sectionCode
    );
    const lib =
      PROCEDURES_LIBRARY[sectionCode] ||
      (sec && (PROCEDURES_LIBRARY[sec.code] || PROCEDURES_LIBRARY[sec.casewareRef] || PROCEDURES_LIBRARY[sec.areaId])) ||
      {};
    const list = [];
    UNIVERSAL_LEAD_PROCEDURES.forEach((p) => {
      list.push({
        id: `${sectionCode}-${p.ref}`,
        ref: p.ref,
        assertionId: "_lead",
        assertionLabel: "Lead Schedule & Controls (All Assertions)",
        text: p.text,
        active: true,
        status: "Planned",
        naReason: "",
        custom: false,
      });
    });

    const allAssertions = ASSERTIONS_BY_TYPE[sec ? sec.type : "BS"] || [];
    let counter = 1;
    (assertionIds || []).forEach((aid) => {
      const aMeta = allAssertions.find((a) => a.id === aid);
      const procs = lib[aid] || [
        `Perform substantive audit procedures to test ${aMeta ? aMeta.label : aid} for ${sec ? sec.name : sectionCode}, documenting source row references and verifiable evidence.`,
      ];
      procs.forEach((txt) => {
        const refCode = `${aMeta ? aMeta.code : "P"}${counter}`;
        list.push({
          id: `${sectionCode}-${aid}-${counter}`,
          ref: refCode,
          assertionId: aid,
          assertionLabel: aMeta ? aMeta.label : aid,
          text: txt,
          active: true,
          status: "Planned",
          naReason: "",
          custom: false,
        });
        counter += 1;
      });
    });
    return list;
  }

  const SENIOR_REVIEW_CHECKLIST = [
    { id: "SR-01", code: "BLK-01", severity: "Blocking", title: "Engagement materiality confirmed (never hardcoded)", detail: "OM, PM and Clearly Trivial confirmed for this specific engagement in ENGAGEMENT.md and not copied from PY or another client." },
    { id: "SR-02", code: "BLK-02", severity: "Blocking", title: "Account-by-account TB-to-GL tie-out reconciled", detail: "Every GL account reconciled to TB individually (zero hidden offsetting variances; missing accounts and sign conventions explained)." },
    { id: "SR-03", code: "BLK-03", severity: "Blocking", requiresCheck: "cast", title: "Deterministic Cast & Cross-Cast Check passed", detail: "verify_workbook_casts passed on all exported schedules; Excel formulas link to source ranges rather than hardcoded totals." },
    { id: "SR-04", code: "BLK-04", severity: "Blocking", requiresCheck: "stale_name", title: "Deterministic Stale-Name Scan passed", detail: "scan_workbook_stale_names verified zero carried-over client names, prior-year dates, figures, or sign-off initials." },
    { id: "SR-05", allowNA: true, code: "BLK-05", severity: "Blocking", title: "CaseWare formula safety verified", detail: "Verify CaseWare formula safety (=CWDoc/=CWLINK/=CWEval) for linked engagements. Record N/A and a reason for standalone engagements." },
    { id: "SR-06", code: "BLK-06", severity: "Blocking", title: "Procedures match tested assertions (no false completions)", detail: "Procedures fit the assertion (e.g. reverse-direction completeness where required); no unperformed boilerplate marked Tested." },
    { id: "SR-07", code: "BLK-07", severity: "Blocking", title: "Sampling eligibility, denominators & client request verified", detail: "N, n, key items, credits/reversals, eligible-pool % vs full-section % reperformed; client request pack stripped of internal PM/notes." },
    { id: "SR-08", code: "BLK-08", severity: "Blocking", title: "No false corroboration on evidence (ISA 500)", detail: "Supplier-side fields left blank until invoice/source inspected; GL descriptions never copied into evidence columns; unresolved items marked Open." },
    { id: "SR-09", code: "BLK-09", severity: "Blocking", title: "Exceptions documented with source ref & disposition", detail: "Every exception records source sheet/row/doc, expected vs actual, quantified variance, owner, status, and OVR/RCL/AUD disposition." },
    { id: "SR-10", code: "BLK-10", severity: "Blocking", title: "Standard OVR / RCL / AUD journal rules verified", detail: "RCL is strictly same-statement (never P&L to BS); OVR below Clearly Trivial; journal descriptions use configured preparer initials (<INITIALS> - Being entry to ...)." },
    { id: "SR-11", allowNA: true, code: "ADV-01", severity: "Advisory", title: "Reviewer closeout reperformance spot-check", detail: "Reviewer reperformed 1 debit, 1 reversal, 1 high-value item, and 1 boundary/missing-account item from raw source and inspected saved Excel presentation." },
    { id: "SR-12", allowNA: true, code: "ADV-02", severity: "Advisory", title: "Working paper presentation, cross-referencing & tickmark standards", detail: "Header block, preparer/reviewer dates, objective, risk, sample grid, procedures, testing table, conclusion, Legends sheet, and standard tickmarks applied consistently." },
    { id: "SR-13", allowNA: true, code: "ADV-03", severity: "Advisory", title: "Assertion-specific conclusions supported by work done", detail: "Concise conclusion reflects actual tested work and surfaces any unresolved material matters (never settled by math alone)." },
    { id: "SR-14", allowNA: true, code: "ADV-04", severity: "Advisory", title: "Human-readable Audit History complete & archived", detail: "Append-only audit history reflects all prompts, decisions, sources, checks, and exports cleanly to 07_Review_Closeout/." },
  ];

  // --- Placing trial balance accounts on lead sheets -----------------------------------

  // Read top to bottom: the first rule that fits the account name decides. `side` limits a rule to
  // debit or credit balances. A rule without a section means the name can't settle where the account
  // belongs. Account numbers are not used, because every client numbers its accounts differently.
  // Linked areas keep their balances on the lead sheet they link to.
  const ACCOUNT_RULES = [
    { section: null, words: /suspense|clearing|unallocated|to be allocated|difference|opening balance (control|equity)/ },
    { section: "795", words: /(income|current|deferred|normal|corporate) tax(ation)?\b.*\b(expense|charge)|tax(ation)? expense/ },
    { section: "720", words: /cost of (sales|goods)|purchases|direct (labour|labor|cost)s?/ },
    { section: "630", words: /accru\w+|leave pay|payroll tax\w*.*(payable|liabilit|control)|\bpaye\b|\buif\b|\bsdl\b|(salar\w+|wages|bonus\w*).*(payable|provision|control)|deferred (revenue|income)|(revenue|income|deposits?) received in advance|contract liabilit/, side: "credit" },
    { section: "750", words: /salar(y|ies)|\bwages\b|bonus(es)?\b|(staff|employee|payroll) costs?|(employer|staff) contribution/, side: "debit" },
    { section: "750", words: /finance costs?|interest (paid|expense)|foreign exchange loss|bank charges/, side: "debit" },
    { section: "A26", words: /investment income|interest (received|income)|dividends? (received|income)|finance income/, side: "credit" },
    { section: "700", words: /other income|sundry income|\brent(al)? (received|income)|\b(profit|gain) on\b|scrap (sales|income)/, side: "credit" },
    { section: "430", words: /prepaid|prepayment/, side: "debit" },
    { section: "750", words: /\bexpenses?\b|expenditure/, side: "debit" },
    { section: "305", words: /accum\w*\.? dep\w*|dep\w*\.? accum\w*/ },
    { section: "A27", words: /intangible|goodwill|accum\w*\.? amort\w*|software.*\bcost\b/ },
    { section: "750", words: /^(audit|accounting|legal|consulting|professional) fees?|^rent( paid)?$|^repairs|^insurance|^depreciation|^amorti[sz]ation|^bad debts?|^(advertising|marketing|travel|telephone|electricity|stationery|fuel|subscriptions|security|cleaning|donations|training)\b/, side: "debit" },
    { section: "430", words: /\bvat\b|\bgst\b|value.added tax|(indirect|sales|output|input) tax/ },
    { section: "700", words: /\brevenue\b|\bsales\b|turnover|fee income|fees received/, side: "credit" },
    { section: "700", words: /(sales|customer)\b.*\b(returns?|rebates?|discounts?|credit notes?)|discounts? allowed/, side: "debit" },
    { section: "A24", words: /investment propert/ },
    { section: "A23", words: /inventor(y|ies)|\bstock\b|work in progress|finished goods|raw materials?/ },
    { section: "395", words: /deferred tax/ },
    { section: "695", words: /(income|current|provisional|normal|corporate) tax/ },
    { section: "347", words: /subsidiar|inter-?company|group (loan|compan)|associated? compan|joint venture/ },
    { section: "620", words: /overdraft|revolving|bank facility/ },
    { section: "550", words: /\bloans?\b|borrowing|lease liabilit|mortgage|instalment sale|hire purchase|debenture/, side: "credit" },
    { section: "348", words: /loans? (receivable|to\b)|loan debtor/, side: "debit" },
    { section: null, words: /\bloans?\b|borrowing/ },
    { section: "A25", words: /financial assets?|listed (bond|share|invest)|unit trust|bond portfolio/ },
    { section: "430", words: /credit loss|doubtful|(provision|allowance)\b.*\bbad debt/ },
    { section: "420", words: /\bcash\b|\bbank\b|savings account|call (account|deposit)|money market/, side: "debit" },
    { section: null, words: /\bbank\b/ },
    { section: "430", words: /receivables?|\bdebtors?\b|\bdeposits?\b/, side: "debit" },
    { section: "630", words: /payables?|\bcreditors?\b|provision/, side: "credit" },
    { section: null, words: /\bhire\b|\brentals?\b|\btax(es)?\b/ },
    { section: "305", words: /\bppe\b|property, plant|\bland\b|buildings?|\bplant\b|machinery|vehicles?|furniture|equipment|computers?|right-of-use/, side: "debit" },
    { section: "805", words: /(share|stated) capital|share premium/ },
    { section: "810", words: /retained|\breserves?\b|accumulated (loss|profit)|dividends? (paid|declared)/ },
  ];

  const sectionByRef = (ref) => SECTIONS.find((s) => s.code === ref || s.areaId === ref) || null;

  /**
   * Where an account most likely belongs, with the words that say so, or null when its name doesn't settle it.
   * This is a suggestion for the auditor to check, never a conclusion.
   */
  function suggestSectionForAccount(account) {
    const name = String((account && (account.accountName || account.name)) || "").trim().toLowerCase();
    const balance = Number(account && (account.unadjustedBalance || account.balance || account.priorBalance)) || 0;
    if (!name) return null;
    for (const rule of ACCOUNT_RULES) {
      const found = rule.words.exec(name);
      if (!found || (rule.side && (rule.side === "debit" ? balance < 0 : balance > 0))) continue;
      const meta = rule.section && sectionByRef(rule.section);
      return meta ? { section: meta.code, name: meta.name, basis: `Placed by its name: "${found[0].trim()}"` } : null;
    }
    return null;
  }

  /** The section already in a file for a catalogue reference, whichever scheme its code was written in. */
  function findSection(sections, ref) {
    const list = (sections || []).filter((s) => s && typeof s === "object");
    const meta = sectionByRef(ref);
    const known = meta ? [meta.areaId, meta.casewareRef, meta.internationalRef].filter(Boolean) : [];
    return list.find((s) => s.code === ref)
      || list.find((s) => meta && ((meta.areaId && s.areaId === meta.areaId) || known.includes(s.code))) || null;
  }

  /** A new section for a catalogue area, with its assertions and planned procedures. */
  function createSection(ref, options = {}) {
    const meta = sectionByRef(ref);
    if (!meta) return null;
    const { fy = "", yearEnd = "", materiality = {}, now = "", scopeNote = "", idSuffix = "new" } = options;
    const mode = meta.mode || "lead";
    const assertions = (ASSERTIONS_BY_TYPE[meta.type] || ASSERTIONS_BY_TYPE.BS).map((a) => a.id);
    return {
      id: `sec-${meta.code}-${idSuffix}`, code: meta.code, areaId: meta.areaId || meta.code, name: meta.name, type: meta.type,
      phase: meta.stage || "P4", stage: meta.stage || "P4", mode, linkedTo: meta.linkedTo || null, scoped: true, dormantTemplate: false,
      scopeNote, status: "DRAFT", assertions, sheetLayout: "combined", deliveryMode: "standalone_xlsx",
      workbookName: `${fy} ${meta.code} ${meta.name} - Testing.xlsx`.trim(),
      sampling: { risk: "Moderate", approach: "key_plus_residual", threshold: "", creditsHandling: "Separate pool & reconcile", unit: "Item / Document", clientRequestWorkbook: true },
      procedures: getProceduresForSection(meta.code, assertions),
      leadSheet: {
        ref: meta.code, areaId: meta.areaId || meta.code, name: meta.name, mode, linkedTo: meta.linkedTo || null, yearEnd,
        accounts: [], classes: [], totalCy: 0, totalPy: 0, fields: {}, schedules: {},
        materiality: JSON.parse(JSON.stringify(materiality || {})), openItems: [], conclusion: "", dormantTemplate: false, scoped: true,
      },
      updatedAt: now,
    };
  }

  const accountKey = (value) => {
    const text = String(value == null ? "" : value).trim();
    return /^\d+$/.test(text) ? text.replace(/^0+(?=\d)/, "") : text.toLowerCase();
  };
  const given = (value) => value !== undefined && value !== null && value !== "";
  const cents = (value) => Math.round((Number(value) || 0) * 100) / 100;

  /** Add one trial balance account to a lead sheet. The engine adds any posted journals when the file is saved. */
  function addAccountToLeadSheet(section, row, basis = "") {
    const lead = section.leadSheet = section.leadSheet || { accounts: [], schedules: {}, conclusion: "" };
    if (!Array.isArray(lead.accounts)) lead.accounts = [];
    const account = { code: row.accountCode, name: row.accountName || "", cy: cents(row.unadjustedBalance) };
    if (given(row.priorBalance)) account.py = cents(row.priorBalance);
    if (basis) account.mappingBasis = basis;
    lead.accounts.push(account);
    if (given(lead.totalCy)) lead.totalCy = cents(Number(lead.totalCy) + account.cy);
    if (given(lead.totalPy)) lead.totalPy = cents(Number(lead.totalPy) + (account.py || 0));
    return account;
  }

  /**
   * Fill the lead sheets from the imported trial balance.
   *
   * Accounts already on a lead sheet stay where they are, and get their balance if none is recorded yet, as after a
   * roll-forward. Others go to the section their name points to, marked with the reason. An account whose name doesn't
   * settle it is returned in `unplaced` and changes nothing. Returns new sections; the engagement passed in is not changed.
   */
  function fillLeadSheets(engagement, options = {}) {
    const eng = engagement || {};
    const tb = eng.adjustedTb || {};
    const sections = JSON.parse(JSON.stringify(eng.sections || []));
    const imported = new Map((tb.accounts || []).map((row) => [accountKey(row.accountCode), row]));
    const placed = [], unplaced = [], updated = [], created = [];
    sections.forEach((section) => {
      const lead = section && section.leadSheet;
      ((lead && lead.accounts) || []).forEach((account) => {
        const row = account && imported.get(accountKey(account.code || account.accountCode));
        if (!row) return;
        let changed = false;
        if (!given(account.unadjusted) && !Number(account.cy) && !given(account.final) && Number(row.unadjustedBalance)) {
          account.cy = cents(row.unadjustedBalance);
          if (given(lead.totalCy)) lead.totalCy = cents(Number(lead.totalCy) + account.cy);
          changed = true;
        }
        if (![account.py, account.priorYear, account.pyBalance].some(given) && given(row.priorBalance)) {
          account.py = cents(row.priorBalance);
          if (given(lead.totalPy)) lead.totalPy = cents(Number(lead.totalPy) + account.py);
          changed = true;
        }
        if (changed) updated.push({ accountCode: row.accountCode, section: section.code });
      });
    });
    const settled = new Set(((eng.planning && eng.planning.accountExclusions) || []).map((item) => item && accountKey(item.accountCode)));
    sections.filter((s) => s && s.scoped !== false).forEach((s) => ((s.leadSheet && s.leadSheet.accounts) || [])
      .forEach((account) => account && settled.add(accountKey(account.code || account.accountCode))));
    (tb.unmappedAccounts || []).filter((row) => !settled.has(accountKey(row.accountCode))).forEach((row) => {
      const suggestion = suggestSectionForAccount(row);
      if (!suggestion) {
        unplaced.push({ accountCode: row.accountCode, accountName: row.accountName || "", balance: row.balance });
        return;
      }
      let section = findSection(sections, suggestion.section);
      if (section && (section.scoped === false || (section.dormantTemplate === true && section.scoped !== true))) {
        unplaced.push({ accountCode: row.accountCode, accountName: row.accountName || "", balance: row.balance, note: `Suggested section ${section.code} is out of scope` });
        return;
      }
      if (!section) {
        section = createSection(suggestion.section, { ...eng, ...options, idSuffix: `${options.idSuffix || "tb"}${created.length + 1}` });
        sections.push(section);
        created.push(section.code);
      }
      addAccountToLeadSheet(section, row, suggestion.basis);
      placed.push({ accountCode: row.accountCode, accountName: row.accountName || "", section: section.code, basis: suggestion.basis });
    });
    return { sections, placed, unplaced, updated, created, changed: placed.length + updated.length > 0 };
  }

  function createDefaultChecklist() {
    return SENIOR_REVIEW_CHECKLIST.map((item) =>
      Object.assign({}, item, {
        status: "Pending",
        note: "",
        updatedBy: "",
        updatedAt: "",
      })
    );
  }

  function createInitialState() {
    return {
      version: 2,
      preferences: Object.assign({}, DEFAULT_PREFERENCES),
      activeEngagementId: "",
      engagements: [],
    };
  }

  return {
    WORKSPACE_ROOT,
    SUBFOLDERS,
    STANDARDS_REFERENCES,
    REFERENCE_SCHEMES,
    JURISDICTION_PRESETS,
    PHASES,
    ASSERTIONS_BY_TYPE,
    SECTIONS,
    LEAD_SHEETS,
    SUBSTANTIVE_VOUCHING_SCHEDULE,
    EXPENSE_VOUCHING_SHEETS: LEAD_SHEETS["750"].workingPapers,
    EXPENSE_VOUCHING_WORK_DONE: SUBSTANTIVE_VOUCHING_SCHEDULE,
    EXPENSE_VOUCHING_VERIFIED_TAX: SUBSTANTIVE_VOUCHING_SCHEDULE.verifiedTax,
    EXPENSE_VOUCHING_TAX_RATE: SUBSTANTIVE_VOUCHING_SCHEDULE.taxRate,
    EXPENSE_VOUCHING_DOCUMENT_THRESHOLD: SUBSTANTIVE_VOUCHING_SCHEDULE.documentThreshold,
    OPEX750_SHEETS: LEAD_SHEETS["750"].workingPapers,
    OPEX750_WORK_DONE: SUBSTANTIVE_VOUCHING_SCHEDULE,
    OPEX750_VERIFIED_VAT: SUBSTANTIVE_VOUCHING_SCHEDULE.verifiedVat,
    OPEX750_VAT_RATE: SUBSTANTIVE_VOUCHING_SCHEDULE.vatRate,
    OPEX750_DOCUMENT_THRESHOLD: SUBSTANTIVE_VOUCHING_SCHEDULE.documentThreshold,
    UNIVERSAL_LEAD_PROCEDURES,
    PROCEDURES_LIBRARY,
    SAMPLING_APPROACHES,
    DEFAULT_PREFERENCES,
    ACCEPTANCE_ITEMS,
    INDEPENDENCE_THREATS,
    RISK_RATINGS,
    REPRESENTATION_ITEMS,
    GOING_CONCERN_INDICATORS,
    OPINION_TYPES,
    AFS_CHECKLIST,
    ALLOCATION_COLORS,
    ALLOCATION_GROUPS,
    ALLOCATION_STATUSES,
    ALLOCATION_TEMPLATE_ITEMS,
    IFRS_SMES,
    createAllocationTemplate,
    SENIOR_REVIEW_CHECKLIST,
    createDefaultChecklist,
    getProceduresForSection,
    suggestSectionForAccount,
    findSection,
    createSection,
    addAccountToLeadSheet,
    fillLeadSheets,
    createInitialState,
  };
});
