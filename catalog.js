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
        { ref: "750.40", internationalRef: "IS-70.4", key: "occurrence", name: "Occurrence testing" },
        { ref: "750.40-A", internationalRef: "IS-70.4-A", key: "schedules", name: "Invoices by class" },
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
    { ref: "L1", assertion: "_lead", text: "Agree each account on the lead sheet to the trial balance and the general ledger, one account at a time, so that opposite differences can't hide each other. Agree the opening balances to last year's signed financial statements." },
    { ref: "L2", assertion: "_lead", text: "Compare each balance with last year. Explain every movement above performance materiality and any that looks unusual, and agree the client's explanations to evidence." },
    { ref: "L3", assertion: "_lead", text: "Add up the client's schedules and this section's papers, down and across. Agree their totals to the lead sheet and follow up any difference." },
  ];

  // The wording these steps had before, in the same order.
  const FORMER_LEAD_PROCEDURES = [
    "Obtain the CY Trial Balance and General Ledger; reconcile the section population to the TB account-by-account (verifying zero hidden offsetting variances) and tie opening balances to PY signed AFS.",
    "Perform analytical review (CY vs PY movement in amount and %), identify fluctuations exceeding Performance Materiality or unusual trends, and corroborate management explanations with supporting evidence.",
    "Cast and cross-cast all client schedules and working paper tables, verify formula integrity, and protect CaseWare CWDoc/CWLINK/CWEval links where applicable.",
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
  };

  /*
   * Specific procedures for the areas that used to get one generic line per assertion.
   *
   * Written for this project in its own words. They follow the topics of the standards named on each area and copy no
   * standard, guide or firm template. They help a registered auditor plan. The auditor decides what the engagement
   * needs, changes the wording and removes what doesn't apply.
   *
   * Each entry is [what to do, schedule the work is recorded on, risk it answers, period]. The risk is a key of the
   * area's list in AREA_RISKS. The optional period is "revised" for periods that begin on or after 15 December 2026,
   * or "earlier" for the ones before.
   */
  const AREA_RISKS = {
    "347": {
      exist: "A group loan or investment is recorded that isn't there, or isn't the entity's",
      omit: "A group balance, guarantee or transaction is left out or differs from the other party's records",
      recover: "A group loan or investment is carried above what can be recovered",
      terms: "Loans without fixed terms are shown in the wrong maturity band, or related parties aren't disclosed",
    },
    "348": {
      direction: "The balance is owed the other way round, or to a different party",
      omit: "Advances, repayments or interest are missing from the loan account",
      recover: "An amount due to the entity can't be collected",
      terms: "Maturity, security or the relationship is misdescribed in the financial statements",
    },
    "550": {
      omit: "A borrowing, lease or guarantee isn't recorded",
      measure: "Interest, the lease liability or the closing balance is calculated wrongly",
      covenant: "A covenant was breached or a facility falls due, and the debt is still shown as non-current",
      rights: "An asset is pledged or restricted and nothing says so",
    },
    "620": {
      omit: "A facility, overdraft or guarantee at a bank isn't recorded",
      measure: "Interest and bank charges are wrong or in the wrong period",
      offset: "Overdrafts are set off against cash with no right to do so",
      liquidity: "The facility expires or is over its limit, which bears on going concern",
    },
    "805": {
      valid: "Shares were issued, bought back or transferred without authority",
      records: "The share register, the registry's records and the ledger don't agree",
      class: "An instrument with debt terms is shown as equity, or the reverse",
      comply: "A statutory record or filing is missing, which may be non-compliance",
    },
    "810": {
      opening: "Opening retained income doesn't agree with last year's signed financial statements",
      dividend: "A distribution was paid without authority, or recorded in the wrong period or amount",
      direct: "Income, expenses or errors are taken straight to equity",
      restrict: "A restricted reserve is used or described wrongly",
    },
    "695": {
      omit: "An assessment, penalty or interest charge isn't recorded",
      agree: "The control account doesn't agree with the tax authority's statement",
      uncertain: "A disputed amount is recognised or left out on weak grounds",
      show: "Tax due and tax refundable are netted off or shown in the wrong place",
    },
    "395": {
      omit: "A temporary difference has no deferred tax",
      recover: "A deferred tax asset is recognised with no convincing evidence of future taxable profit",
      measure: "The tax base or the rate used is wrong",
      show: "Deferred tax is recognised in the wrong statement or netted off without a right to do so",
    },
    "795": {
      compute: "Taxable income is wrong because an adjustment is missing, unsupported or treated wrongly",
      rate: "The tax rate or the use of losses doesn't follow the law for the period",
      period: "Last year's under or over provision isn't recorded",
      explain: "The tax note doesn't explain why the charge differs from the standard rate",
    },
    "A01": {
      carry: "Opening balances weren't brought forward correctly from the closing balances",
      policy: "Accounting policies changed, or weren't applied the same way in both years",
      prior: "A misstatement from last year still affects this year's figures",
      alter: "First-day entries change balances that were already signed off",
    },
    "A02": {
      complete: "The ledger given to the auditor isn't the whole ledger",
      access: "Records can be changed without trace, or by people who shouldn't be able to",
      support: "Subsidiary records don't agree with the control accounts",
      map: "Accounts are left out of the financial statements or counted twice",
    },
    "A17": {
      return: "Returns don't agree with the ledger, so tax is over or under declared",
      input: "Input tax is claimed on documents or expenses that don't qualify",
      cutoff: "Tax on transactions near year-end is in the wrong period",
      comply: "Late or missing returns lead to penalties that aren't recorded",
    },
    "A18": {
      omit: "Interest on a loan, lease or overdraft isn't recorded",
      measure: "Interest is calculated on the wrong rate, days or balance",
      cutoff: "Interest accrued at year-end is missing",
      class: "Capital, fees or exchange differences are shown as interest, or borrowing costs are capitalised wrongly",
    },
    "A19": {
      valid: "Income is recorded that wasn't earned or received",
      omit: "Receipts outside normal trading aren't recorded",
      cutoff: "Income is recognised in the wrong period",
      class: "Trading revenue, recoveries or gains are mixed up with other income",
    },
    "A21": {
      unknown: "A related party or transaction exists that management hasn't told the auditor about",
      business: "A transaction outside normal business has no real business reason and may hide fraud",
      terms: "The financial statements say terms were at arm's length and nothing supports that",
      disclose: "Related party balances, transactions or management pay aren't fully disclosed",
    },
    "A22": {
      missed: "An event after year-end that changes the figures or needs disclosure is missed",
      viability: "The entity may not be able to carry on, and the assessment doesn't say so",
      forecast: "The cash-flow forecast rests on assumptions the evidence doesn't support",
      disclose: "A material uncertainty isn't disclosed, or isn't disclosed clearly",
    },
    "A23": {
      exist: "Inventory on the listing isn't there, or belongs to someone else",
      omit: "Inventory on hand or in transit isn't on the listing",
      cost: "Cost is wrong because prices, quantities or overheads are wrong",
      nrv: "Damaged, old or slow-moving inventory is carried above what it will sell for",
      cutoff: "Goods moving around year-end are counted twice or not at all",
    },
    "A24": {
      exist: "A property on the register doesn't exist or isn't owned by the entity",
      omit: "A purchase, improvement or change in use isn't recorded",
      value: "Fair value rests on unsuitable assumptions, or impairment is missed where cost is used",
      class: "Property used by the owner or held for sale in trading is shown as investment property",
    },
    "A25": {
      exist: "An investment isn't held by the entity, or is pledged",
      omit: "Purchases, sales or income on investments aren't recorded",
      value: "The price or model used for the value is out of date or unsupported",
      class: "The measurement category or the current and non-current split is wrong",
    },
    "A26": {
      valid: "Investment income is recorded without a right to receive it",
      omit: "Interest or dividends earned aren't recorded",
      measure: "The rate, period or withholding tax is wrong",
      cutoff: "Income accrued at year-end is missing or recognised early",
    },
    "A27": {
      recognise: "Costs are capitalised that don't qualify, such as research, training or marketing",
      rights: "The entity doesn't control the asset, or the licence has ended",
      amortise: "The useful life or start date is wrong, so amortisation is wrong",
      impair: "An asset is carried above what can be recovered",
    },
  };

  const SPECIFIC_PROCEDURES = {
    "347": {
      existence: [
        ["Get the share certificate, securities register or custodian statement for each investment and agree the holder's name, the number held and the percentage to the group structure.", "347.10", "exist"],
        ["Ask each group company for written confirmation of the loan balance at year-end, sent straight to the auditor, and agree it to the ledger. Where the same firm audits the other company, inspect that company's ledger account instead.", "347.30", "exist"],
      ],
      rights: [
        ["Read the loan and shareholder agreements. Record who may call for repayment, what security is held, and any pledge, subordination or guarantee given for another group company.", "347.40", "terms"],
      ],
      completeness: [
        ["Compare the list of group companies with the registry search, the directors' interests, the minutes and last year's file, and follow up any company with no balance or transactions recorded.", "347.10", "omit"],
        ["Match management fees, rent, interest and recharges in this ledger with the other company's ledger for the same months, and record every item found on one side only.", "347.50", "omit"],
      ],
      valuation: [
        ["For each loan due to the entity, inspect the borrower's latest financial statements and cash position and compare its net assets with the debt. Assess whether management's loss allowance reflects what that shows.", "347.40", "recover"],
        ["Recalculate interest from the agreed rate and the dates of the advances and repayments. Where a loan is interest-free, check how the framework has it measured and whether that was done.", "347.40", "recover"],
        ["Look for signs that an investment is worth less than its carrying amount, such as losses, negative equity or a closed business, and test management's estimate of the recoverable amount.", "347.20", "recover"],
      ],
      classification: [
        ["Check whether each relationship is a subsidiary, associate, joint arrangement or simple investment by looking at voting rights and board appointments, not only the percentage held.", "347.10", "terms"],
        ["Classify each loan as current or non-current from the terms in force at year-end. A promise made after year-end doesn't change the position at year-end.", "347.40", "terms"],
      ],
      presentation: [
        ["Agree each balance, transaction, guarantee and term in the related party note to these schedules, and check whether consolidated financial statements are needed or an exemption is properly claimed.", "347.50", "terms"],
      ],
    },
    "348": {
      existence: [
        ["Get the signed loan agreement and a balance confirmation from the counterparty, sent straight to the auditor. Agree the parties, the direction of the debt and the amount.", "348.10", "direction"],
        ["Trace the original advance, and each large movement this year, to the bank statement and the approval.", "348.20", "direction"],
      ],
      rights: [
        ["Establish from the agreement who owes whom, whether the debt was ceded or subordinated, and whether security was given or received.", "348.30", "terms"],
      ],
      completeness: [
        ["Read bank statements and minutes for receipts from, and payments to, the counterparty after the last recorded movement and into the new year, and check that each one is in the loan account.", "348.20", "omit"],
      ],
      valuation: [
        ["Rebuild the loan from opening balance to closing balance and recalculate interest on the dated movements at the agreed rate.", "348.20", "omit"],
        ["Where the amount is due to the entity, assess collection from repayments since year-end, the counterparty's finances and the value of any security, and compare the result with the loss allowance.", "348.20", "recover"],
      ],
      classification: [
        ["Split the balance between amounts due within twelve months and later, using the repayment terms in force at year-end.", "348.30", "terms"],
      ],
      presentation: [
        ["Establish whether the counterparty is a related party, and agree the terms, security, interest and balance in the notes to the agreement.", "348.30", "terms"],
      ],
    },
    "550": {
      existence: [
        ["Get a statement or confirmation from every lender at year-end, sent straight to the auditor, and agree the capital, interest and arrears to the ledger.", "550.30", "measure"],
        ["For loans taken up this year, trace the money received to the bank and the approval to the minutes.", "550.10", "omit"],
      ],
      rights: [
        ["Read each agreement for the borrower's name, the security, and any cession, bond or guarantee. Trace the pledged assets to the asset registers and the notes.", "550.10", "rights"],
      ],
      completeness: [
        ["Look for borrowings that aren't recorded: compare the bank confirmations, finance costs, minutes, legal letters, regular debit orders and credit bureau or security register searches with the facility list.", "550.20", "omit"],
        ["Read rental, equipment and service contracts, and scan rent and hire expenses, for arrangements that give the entity the right to use an asset. Trace each one to the lease assessment.", "550.50", "omit"],
      ],
      valuation: [
        ["Recalculate the interest for each period at the contract rate and separate it from capital and fees. Follow up any difference from the lender's statement.", "550.40", "measure"],
        ["For each lease, recalculate the opening liability from the payments, term and discount rate, or test the straight-line charge where the framework allows it. Test management's reasons for the term, renewal options and rate.", "550.50", "measure"],
      ],
      classification: [
        ["Work out the part repayable within twelve months from the amortisation schedule and compare it with the current portion.", "550.60", "covenant"],
        ["Recalculate every covenant at year-end from the audited figures. Where one was breached, establish whether the lender could demand payment at that date and whether any waiver was given before it.", "550.60", "covenant"],
      ],
      presentation: [
        ["Agree the maturity table, rates, security, covenant and lease disclosures to the schedules. Refer facilities that expire within the going concern period to the going concern work.", "550.60", "covenant"],
      ],
    },
    "620": {
      existence: [
        ["Get a bank confirmation straight from each bank covering every account, facility, limit, security and guarantee. Agree the drawn balance to the bank reconciliation.", "620.10", "omit"],
      ],
      rights: [
        ["Read the facility letter for the borrower's name, the security and any guarantee or cross-default clause, and trace each security to the asset or note it affects.", "620.10", "omit"],
      ],
      completeness: [
        ["Compare the accounts and facilities on the bank confirmation with the trial balance and last year's list. Follow up any that appear in one place only, including cards and dormant accounts.", "620.10", "omit"],
      ],
      valuation: [
        ["Recalculate interest for at least two months from the daily or average balance and the facility rate. Follow up differences and test whether they repeat in other months.", "620.20", "measure"],
        ["Check that interest and charges up to year-end were posted before the close, using the first statement after year-end.", "620.20", "measure"],
      ],
      classification: [
        ["Where an overdraft is shown net of cash, inspect the agreement that gives the right of set-off and ask whether the entity means to settle net. Otherwise propose separate presentation.", "620.30", "offset"],
      ],
      presentation: [
        ["Compare the highest use of the facility during the year and after year-end with its limit and its review date. Pass any excess or expiry to the going concern work, and agree the facility note to the letter.", "620.30", "liquidity"],
      ],
    },
    "805": {
      existence: [
        ["Agree issued shares by class to the securities register, the share certificates and the registry's own record.", "805.20", "records"],
        ["For each issue, buy-back or transfer this year, inspect the resolution, the filing and the bank entry for the consideration.", "805.30", "valid"],
      ],
      rights: [
        ["Read the constitution and any shareholder agreement for rights, preferences and restrictions on each class, and compare them with the note.", "805.10", "class"],
      ],
      completeness: [
        ["Read all shareholder and board minutes from the start of the year to now for share issues, options, buy-backs and changes of director, and trace each one to the registers.", "805.30", "records"],
        ["Compare officers and annual returns on the registry with the entity's records. Consider any missing filing as possible non-compliance with law, and record what was done about it.", "805.40", "comply"],
      ],
      valuation: [
        ["Recalculate share capital and any premium from the number of shares and the issue price, net of issue costs where the framework needs it, and check that authorised shares weren't exceeded.", "805.10", "valid"],
      ],
      classification: [
        ["Assess any instrument with compulsory redemption, fixed dividends or a holder's right to be repaid against the framework's definition of a liability.", "805.10", "class"],
      ],
      presentation: [
        ["Agree the share capital note and the statement of changes in equity to the movement by class, including authorised shares, rights and shares held by directors where that disclosure is required.", "805.50", "records"],
      ],
    },
    "810": {
      existence: [
        ["Agree opening retained income and each reserve to last year's signed financial statements, and explain any difference before testing movements.", "810.10", "opening"],
        ["Agree the profit or loss for the year to the statement of profit or loss after audit adjustments.", "810.10", "opening"],
      ],
      rights: [
        ["Read the constitution, loan agreements and law for limits on distributions or on the use of each reserve, and check that this year's movements stayed within them.", "810.30", "restrict"],
      ],
      completeness: [
        ["Read minutes and bank statements for dividends or other payments to shareholders, up to the date of this work. Include private expenses the entity paid for them, and trace each one to equity or to the shareholder's account.", "810.20", "dividend"],
      ],
      valuation: [
        ["For each distribution, inspect the board resolution and the solvency and liquidity assessment that the law asks for. Recalculate the split between shareholders and any withholding tax, and trace payment to the bank.", "810.20", "dividend"],
        ["Recalculate movements on revaluation and other reserves from the underlying asset schedules, with the related deferred tax.", "810.30", "restrict"],
      ],
      classification: [
        ["List every entry posted straight to equity and inspect its support. Decide with the engagement lead whether it belongs in profit or loss, other comprehensive income or a prior-period correction.", "810.40", "direct"],
      ],
      presentation: [
        ["Agree every column of the statement of changes in equity to these schedules. Where a prior-period error was corrected, check that the comparatives were restated and the note explains it.", "810.40", "direct"],
      ],
    },
    "695": {
      existence: [
        ["Get the tax authority's statement of account from its own portal, with the auditor watching, or as a confirmed copy. Agree the balance for each tax year to the control account.", "695.10", "agree"],
      ],
      rights: [
        ["Agree the taxpayer's name and number on the statement and assessments to the entity, and inspect support for any refund shown as an asset, including whether the authority has disputed or held it back.", "695.30", "uncertain"],
      ],
      completeness: [
        ["Compare assessments, letters of audit or query, penalties and interest on the statement with the ledger. Ask management and the tax adviser about open disputes.", "695.10", "omit"],
      ],
      valuation: [
        ["Rebuild the control account for each tax year from opening balance, charge, payments, refunds, penalties and interest to closing balance.", "695.10", "agree"],
        ["Trace each provisional or instalment payment to the bank and to the year it was credited to. Recalculate interest or penalties where the estimate was too low or the payment late.", "695.20", "omit"],
        ["For each disputed or uncertain treatment, read the correspondence and advice, and assess whether the amount recognised is the one the framework calls for.", "695.30", "uncertain"],
      ],
      classification: [
        ["Check that amounts payable and refundable are set off only for the same authority and with a legal right to do so, and that other taxes aren't included in the income tax balance.", "695.30", "show"],
      ],
      presentation: [
        ["Agree the balance to the statement of financial position and tax paid to the cash flow statement, and check that tax contingencies are disclosed.", "695.30", "show"],
      ],
    },
    "395": {
      existence: [
        ["Agree the carrying amount of each item in the deferred tax calculation to its audited lead sheet, and the tax base to the tax computation or the tax asset register.", "395.10", "measure"],
        ["Agree tax losses carried forward to the latest assessments and to this year's computation.", "395.20", "recover"],
      ],
      rights: [
        ["Check that losses and allowances are still available to this entity, looking at changes in ownership or trade, time limits and any restriction on how much can be used in one year.", "395.20", "recover"],
      ],
      completeness: [
        ["Go through every line of the statement of financial position and record whether a temporary difference exists. Pay attention to leases, provisions, prepayments, income received in advance, revaluations and fair value changes.", "395.10", "omit"],
      ],
      valuation: [
        ["Recalculate deferred tax on each difference at the rate enacted, or as good as enacted, at year-end for the period and way it will reverse.", "395.10", "measure"],
        ["Where an asset is recognised, compare the forecast of taxable profit with the going concern forecast, with past results against budget, and with the timing of reversing differences. Record why recovery is or isn't supported.", "395.20", "recover"],
      ],
      classification: [
        ["Trace each movement to profit or loss, other comprehensive income or equity according to where the underlying item was recognised.", "395.30", "show"],
      ],
      presentation: [
        ["Agree the movement by type of difference to the tax note, and check that unrecognised losses, their expiry and the basis for recognising an asset are disclosed.", "395.30", "show"],
      ],
    },
    "795": {
      occurrence: [
        ["Agree profit before tax in the computation to the audited statement of profit or loss, and trace each adjustment to the lead sheet or document it comes from.", "795.10", "compute"],
      ],
      completeness: [
        ["Read the expense, provision, donation, penalty, legal and capital accounts for items that aren't deductible or are deductible at another time, and check that each one was adjusted.", "795.10", "compute"],
        ["Check that every income stream, capital gain and allowance from the other sections is in the computation.", "795.10", "compute"],
      ],
      accuracy: [
        ["Confirm the rate, small business rules, allowances and limits on losses from the law or the tax authority's own publication for this tax year. Record the source and the date read, then recalculate the charge.", "795.10", "rate"],
        ["Add current tax, deferred tax and prior-year adjustments, and agree each one to its ledger account and working paper.", "795.20", "compute"],
      ],
      cutoff: [
        ["Compare last year's provision with the assessment issued since. Check that the difference was recorded this year, and consider whether it points to an error last year.", "795.20", "period"],
      ],
      classification: [
        ["Check that penalties, interest, withholding taxes and other taxes aren't inside income tax expense unless the framework puts them there, and that tax on equity items went to equity.", "795.20", "explain"],
      ],
      presentation: [
        ["Recalculate the reconciliation from the standard rate to the effective rate. Every line needs a cause that can be traced to the computation, and none should be a balancing figure.", "795.30", "explain"],
      ],
    },
    "A01": {
      completeness: [
        ["Compare every closing balance in last year's signed financial statements and final trial balance with this year's opening balance, account by account. Check that income and expense accounts started at nil.", "OB.10", "carry"],
        ["Where another auditor signed last year, or it wasn't audited, read their report and file where access is given. Decide what further work each material opening balance needs, such as later receipts, rolled-back counts or confirmations.", "OB.10", "prior"],
      ],
      accuracy: [
        ["Recalculate opening retained income from last year's closing figure, result and dividends, and explain any difference.", "OB.30", "carry"],
        ["Bring forward last year's uncorrected misstatements, and work out what each one does to this year's profit and closing balances.", "OB.30", "prior"],
      ],
      occurrence: [
        ["Inspect every manual entry dated on the first day of the year. Agree reversals to the closing entries they reverse, and get support for the rest.", "OB.20", "alter"],
      ],
      cutoff: [
        ["Test whether last year's accruals, prepayments and stock were released or used in the right period, using the first invoices and payments of this year.", "OB.20", "prior"],
      ],
      presentation: [
        ["Compare this year's accounting policies with last year's. For any change or restatement, inspect the reason and recalculate the effect, and check that the comparatives and the note show it.", "OB.10", "policy"],
        ["If enough evidence on opening balances can't be obtained, or they contain a misstatement that matters, refer the effect on the report to the engagement partner.", "OB.30", "prior"],
      ],
    },
    "A02": {
      completeness: [
        ["Get the full ledger straight from the accounting system, record the report settings used, and agree opening balance plus movement to closing balance for every account in the trial balance.", "AR.20", "complete"],
        ["Check that document and journal numbers run without gaps for the year and that all periods are included. Follow up breaks, deleted entries and postings after the close.", "AR.50", "complete"],
      ],
      accuracy: [
        ["Agree the debtors, creditors, payroll, stock and asset records to their control accounts at year-end, and at one other month-end.", "AR.30", "support"],
        ["Check that loan, asset and guarantee registers carry the details the other sections rely on, and agree their totals to the ledger.", "AR.40", "support"],
      ],
      occurrence: [
        ["Inspect who can post, change and approve entries in the accounting system, whether a log of changes is kept, and whether anyone can both process and approve. Pass weaknesses to the control deficiencies list.", "AR.10", "access"],
        ["Scan suspense, clearing and rarely used accounts, and get an explanation and support for balances still open at year-end.", "AR.50", "access"],
      ],
      cutoff: [
        ["Check when each period was closed, and list entries posted to a period after its close. Pass unusual ones to the journal testing.", "AR.50", "access"],
      ],
      presentation: [
        ["Trace every trial balance account to one lead sheet and one line of the financial statements, and clear accounts that map to none or to two.", "AR.60", "map"],
        ["Assess whether accounting records are good enough to audit and meet the law on keeping them. Refer serious gaps to the engagement partner, because they can affect the report.", "AR.10", "access"],
      ],
    },
    "A17": {
      existence: [
        ["Agree the balance for each tax period to the return filed and the tax authority's statement, and trace settlement after year-end to the bank.", "VAT.10", "return"],
      ],
      rights: [
        ["Agree the registration number and tax periods on the returns to the entity's registration, and inspect support for refunds still due, including any the authority is reviewing.", "VAT.10", "comply"],
      ],
      completeness: [
        ["Get every return for the year. Follow up missing or late returns, and compare penalties and interest on the statement with the ledger.", "VAT.10", "comply"],
        ["Reconcile sales in the ledger with sales on the returns for the year, by rate, and explain exempt and zero-rated supplies, credit notes and sales of assets.", "VAT.30", "return"],
      ],
      valuation: [
        ["Recalculate output and input tax for two or more periods from the ledger at the rate in force, and follow up differences from the return.", "VAT.10", "return"],
        ["Test input tax on the largest purchases to valid tax invoices in the entity's name. Look for claims the law doesn't allow, such as entertainment or passenger vehicles where those rules apply.", "VAT.10", "input"],
        ["Bridge the control account from the opening balance to the returns still unpaid at year-end, and trace each reconciling item to the next return.", "VAT.20", "return"],
      ],
      classification: [
        ["Check that amounts due and refundable are shown separately from trade balances where they are material, and that penalties are treated as expenses.", "VAT.40", "comply"],
      ],
      presentation: [
        ["Inspect tax invoices and credit notes either side of year-end for the right tax period, and agree the closing balance to the payables or receivables note.", "VAT.40", "cutoff"],
      ],
    },
    "A18": {
      occurrence: [
        ["Agree interest charged this year to lender statements for each facility and trace a sample of payments to the bank.", "FC.10", "measure"],
      ],
      completeness: [
        ["Match every loan, lease, overdraft and supplier account that bears interest to an interest charge in the ledger. Investigate each one with none, or with fewer months than expected.", "FC.10", "omit"],
      ],
      accuracy: [
        ["Recalculate interest for each period between rate changes, from the balance, rate and days in the agreement, and follow up differences above the clearly trivial amount.", "FC.20", "measure"],
        ["Compare the year's average rate for each facility with the contract rate and last year's, and explain anything out of line.", "FC.20", "measure"],
      ],
      cutoff: [
        ["Recalculate interest from the last payment to year-end, and agree the accrual to the first statement of the new year.", "FC.30", "cutoff"],
      ],
      classification: [
        ["Separate capital repayments, fees, exchange differences and penalties from interest. Where borrowing costs are capitalised, test that the asset qualifies and the start and stop dates are right.", "FC.30", "class"],
      ],
      presentation: [
        ["Agree finance costs by type to the note, and interest paid to the cash flow statement.", "FC.30", "class"],
      ],
    },
    "A19": {
      occurrence: [
        ["Select the largest and most unusual entries in other income, and trace each one to the agreement or document that gives the right to it and to the money received.", "OI.20", "valid"],
      ],
      completeness: [
        ["Read bank statements, contracts and minutes for rent, insurance claims, grants, recoveries, scrap sales and sales of assets, and trace what is found to the ledger.", "OI.30", "omit"],
        ["Compare each type of income with last year and with what the contracts say should have come in, and follow up missing months.", "OI.30", "omit"],
      ],
      accuracy: [
        ["Recalculate amounts from the contract, claim or disposal papers, without indirect tax, and agree them to the ledger.", "OI.20", "valid"],
      ],
      cutoff: [
        ["Inspect receipts in the last month of the year and the first two months after it for the period each belongs to. Pay attention to grants with conditions and claims not yet accepted.", "OI.30", "cutoff"],
      ],
      classification: [
        ["Decide from its source whether each stream is trading revenue, other income, a gain or a recovery of an expense, and check that interest and dividends are shown where the framework puts them.", "OI.10", "class"],
      ],
      presentation: [
        ["Agree other income by type to the note, and check that single items large enough to matter are named.", "OI.10", "class"],
      ],
    },
    "A21": {
      completeness: [
        ["Get management's signed list of related parties. Compare it with registry searches on the directors and shareholders, last year's file, the minutes, declarations of interest and the bank and legal confirmations.", "RP.10", "unknown"],
        ["Search the ledger, debtors, creditors and payroll for the names on the list, shared addresses or bank accounts, and for dealings at no charge or on unusual terms. Tell the whole team about any new name found.", "RP.10", "unknown"],
      ],
      accuracy: [
        ["Confirm each closing balance with the other party or its records, and agree the year's transactions to agreements and the ledger.", "RP.30", "disclose"],
        ["Agree pay, benefits and fees of key management to payroll, minutes and contracts.", "RP.40", "disclose"],
      ],
      occurrence: [
        ["For each significant transaction outside normal business, read the contract, establish the business reason, check who approved it and consider whether it suggests fraud or hidden debt.", "RP.20", "business"],
      ],
      cutoff: [
        ["Review related party transactions in the last month of the year and after it for reversals, round amounts and settlements that undo a year-end balance.", "RP.30", "business"],
      ],
      presentation: [
        ["Agree every relationship, transaction, balance, guarantee, term and loss allowance in the note to these schedules.", "RP.40", "disclose"],
        ["Where the financial statements say that terms were at arm's length, get evidence such as prices charged to others. If there is none, ask management to remove the statement.", "RP.20", "terms"],
      ],
    },
    "A22": {
      completeness: [
        ["Read minutes, management accounts, bank statements, legal letters and large invoices from year-end to as close as possible to the report date, and ask management about new borrowing, claims, losses, sales of assets and changes in law.", "SE.10", "missed"],
        ["Ask how management looks for later events, and repeat the enquiry and the reading on the day the report is ready to be signed.", "SE.10", "missed"],
      ],
      accuracy: [
        ["Test the forecast: agree the opening cash to the bank, check the arithmetic, compare last year's forecast with what happened, and trace the main assumptions to orders, contracts and facility letters.", "SE.30", "forecast"],
        ["Recalculate the lowest cash balance if sales fall, customers pay late or a facility isn't renewed, and record how much room is left.", "SE.30", "forecast"],
      ],
      occurrence: [
        ["Get evidence for each plan management relies on. For a promise of support, get it in writing for the whole period and test whether the supporter can pay.", "SE.40", "viability"],
        ["Get management's own going concern assessment. It has to cover at least twelve months from the date of the financial statements, and longer where the framework asks for it. Ask about events known beyond that date.", "SE.30", "viability", "earlier"],
        ["Get management's own going concern assessment and evaluate its method, main assumptions and data, whether or not any doubt was found. It has to cover at least twelve months from the date the financial statements are approved. If it is shorter, ask for it to be extended and record the answer.", "SE.30", "viability", "revised"],
        ["Consider whether management's judgements lean one way, and evaluate evidence that contradicts the assessment as well as evidence that supports it.", "SE.30", "forecast", "revised"],
      ],
      cutoff: [
        ["For each event, decide from the evidence whether the condition was there at year-end, which changes the figures, or arose later, which may need a note. Recalculate the amount.", "SE.20", "missed"],
      ],
      presentation: [
        ["Read the going concern and later events notes against this work. If a material uncertainty exists, check that the note names the events, management's plans and the uncertainty itself, in plain terms.", "SE.40", "disclose"],
        ["Give the engagement partner the facts needed to decide whether the report needs a section on material uncertainty, or whether the opinion is affected.", "SE.40", "disclose", "earlier"],
        ["Give the engagement partner the facts needed for the going concern section, which every report now carries, and tell those charged with governance about significant doubt and how it was dealt with.", "SE.40", "disclose", "revised"],
      ],
    },
    "A23": {
      existence: [
        ["Before the count, read the instructions, list the sites and choose which to attend by value and risk. At the count, watch whether the instructions are followed and record condition, movements and sheet numbers.", "INV.20", "exist"],
        ["Count a selection from the sheets to the shelf and from the shelf to the sheets, clear differences on the day, and keep copies of the last sheets, receipts and dispatch notes.", "INV.30", "exist"],
        ["If the count was on another date, reconcile purchases, sales and production between the two dates and test the entries. If attendance wasn't possible, record why, and what other evidence was obtained.", "INV.40", "cutoff"],
      ],
      rights: [
        ["Identify goods held for others, on consignment or pledged. Get written confirmation for stock held by third parties, and visit or get further evidence where it is material.", "INV.70", "exist"],
      ],
      completeness: [
        ["Trace auditor and client test counts, and the full run of count sheet numbers, to the final priced listing. Explain sheets that are missing, added or changed.", "INV.30", "omit"],
        ["Inspect supplier invoices and shipping terms either side of year-end for goods in transit that belong to the entity.", "INV.70", "omit"],
      ],
      valuation: [
        ["For a sample of items, agree unit cost to recent supplier invoices with freight and discounts, recalculate the cost formula, and extend quantity by price to the listing.", "INV.50", "cost"],
        ["For goods the entity makes, test material, labour and overhead rates to payroll and production records. Check that overhead is spread on normal output and that idle time and selling costs are left out.", "INV.50", "cost"],
        ["Compare cost with selling prices after year-end less costs to finish and sell. Test the ageing and usage reports, and recalculate the write-down for old, damaged or slow items.", "INV.60", "nrv"],
      ],
      classification: [
        ["Agree the listing to the ledger by class, compare days in stock and gross margin with last year, and explain changes that don't fit what is known about the business.", "INV.10", "cost"],
      ],
      presentation: [
        ["Test the last receipts and dispatches before year-end, and the first after it, to the ledger and to cost of sales and revenue in the same period.", "INV.40", "cutoff"],
        ["Agree the note to the schedules: classes, cost formula, write-downs, reversals and inventory pledged as security.", "INV.80", "nrv"],
      ],
    },
    "A24": {
      existence: [
        ["Search the deeds or land registry for every property and agree the owner, description and any bond to the register.", "IP.10", "exist"],
        ["Visit or view the main properties and record their condition, who occupies them and any building work.", "IP.10", "exist"],
      ],
      rights: [
        ["Read bank confirmations, bonds and leases for security, restrictions on sale and rights held by tenants, and trace each to the note.", "IP.10", "exist"],
      ],
      completeness: [
        ["Read capital spending, repairs, legal fees and minutes for purchases, improvements and disposals missing from the movement schedule, and trace each one to its agreement and to the bank.", "IP.20", "omit"],
      ],
      valuation: [
        ["Where fair value is used, assess the valuer's qualifications, experience and independence, agree the instructions given, and test the rents, vacancy, rates and comparable sales used against independent sources.", "IP.40", "value"],
        ["Compare the value with last year's and with sales since then. Work out how far the main assumption would have to move to cause a material change.", "IP.40", "value"],
        ["Where the property is carried at cost, recalculate depreciation from the date it was ready for use, and assess signs of impairment.", "IP.30", "value"],
      ],
      classification: [
        ["Compare each property's use with leases and the visit. Identify property used by the entity, let to group companies or being developed for sale, and test the date and value of any transfer.", "IP.50", "class"],
      ],
      presentation: [
        ["Agree the reconciliation, valuation basis, rental income, direct costs, restrictions and commitments in the note to the schedules.", "IP.50", "class"],
      ],
    },
    "A25": {
      existence: [
        ["Get statements or confirmations straight from the custodian, broker, fund or borrower at year-end, and agree the holder, number of units and balance.", "FA.10", "exist"],
      ],
      rights: [
        ["Inspect certificates, agreements and bank confirmations for investments pledged, lent or registered in another name.", "FA.10", "exist"],
      ],
      completeness: [
        ["Rebuild the holdings from opening units, purchases, sales and reinvestments to closing units. Trace movements to broker notes and the bank, including the weeks after year-end.", "FA.20", "omit"],
        ["Compare investment income received with the holdings to find an investment that isn't recorded.", "FA.50", "omit"],
      ],
      valuation: [
        ["Agree quoted prices at year-end to an independent source and recalculate the value and the gain or loss.", "FA.30", "value"],
        ["For unlisted investments, test the method, inputs and data in management's valuation, and compare with recent transactions or the investee's financial statements.", "FA.30", "value"],
        ["For loans and deposits at amortised cost, recalculate the balance and assess the loss allowance from the borrower's ability to pay.", "FA.40", "value"],
      ],
      classification: [
        ["Agree the measurement category to the terms of each instrument and how it is managed, and split current from non-current by maturity and intention.", "FA.50", "class"],
      ],
      presentation: [
        ["Agree the categories, fair value basis, risks, pledges and related party holdings in the notes to the schedules.", "FA.50", "class"],
      ],
    },
    "A26": {
      occurrence: [
        ["Trace interest and dividends recorded to bank receipts and to statements from the bank, fund or company paying them.", "II.10", "valid"],
      ],
      completeness: [
        ["For every deposit, loan and investment held during the year, including those sold, work out the income expected and compare it with what was recorded.", "II.10", "omit"],
        ["Check dividends declared against published announcements or the investee's minutes, and trace each one to the ledger.", "II.30", "omit"],
      ],
      accuracy: [
        ["Recalculate loan interest from the balance, rate and dates in the agreement, and follow up differences.", "II.20", "measure"],
        ["Recalculate dividends from the units held on the record date, and agree the gross amount and withholding tax to the certificate.", "II.30", "measure"],
      ],
      cutoff: [
        ["Recalculate interest earned but not received at year-end, and check that dividends were recognised when the right to them arose, not when paid.", "II.10", "cutoff"],
      ],
      classification: [
        ["Separate interest, dividends and gains on value or sale, and check that income from group companies goes to the related party schedules.", "II.20", "measure"],
      ],
      presentation: [
        ["Agree income by type to the notes, and interest and dividends received to the cash flow statement.", "II.30", "valid"],
      ],
    },
    "A27": {
      existence: [
        ["For the main assets, inspect proof that each one is there and in use, such as the licence, registration, working software or product, and trace additions to invoices or time records.", "IA.10", "recognise"],
      ],
      rights: [
        ["Read licences, purchase agreements and registrations for the owner, term, territory, renewal and restrictions.", "IA.20", "rights"],
      ],
      completeness: [
        ["Read software, legal, consulting and development expenses for costs that should be capitalised. Read contracts and minutes for rights bought or granted that aren't on the register.", "IA.20", "recognise"],
      ],
      valuation: [
        ["For development costs capitalised, test the date the framework's conditions were met, and remove research, training, marketing and general overhead. Where the framework makes such costs an expense, check that none were capitalised.", "IA.10", "recognise"],
        ["Recalculate amortisation from the date each asset was ready for use, and compare its life with the contract term, plans to replace it and past experience.", "IA.20", "amortise"],
        ["Look for signs of impairment, such as a lost contract, an abandoned project or falling income, and test the recoverable amount, including goodwill and assets not amortised.", "IA.30", "impair"],
      ],
      classification: [
        ["Check that software forming part of equipment, prepaid subscriptions and hosted services aren't shown as intangible assets unless the framework allows it.", "IA.10", "rights"],
      ],
      presentation: [
        ["Agree the movement by class, useful lives, method, impairment and assets pledged or restricted in the note to the schedules.", "IA.30", "amortise"],
      ],
    },
  };

  // Where the work of each procedure in PROCEDURES_LIBRARY is recorded, in the order of its procedures.
  const PROCEDURE_PAPERS = {
    "700": { occurrence: ["700.70", "700.70", "700.70"], completeness: ["700.50", "700.80"], accuracy: ["700.40", "700.45"], cutoff: ["700.55", "700.65"], classification: ["700.40", "700.40"], presentation: ["700.90", "700.90"] },
    "720": { occurrence: ["720.40", "720.50", "720.40"], accuracy: ["720.50", "720.40", "720.40"], completeness: ["720.60", "720.60", "720.60"], cutoff: ["720.60", "720.60"], classification: ["720.40", "720.40", "720.70"], presentation: ["720.70", "720.50"] },
    "750": { occurrence: ["750.40", "750.40", "750.40"], completeness: ["750.50", "750.50"], accuracy: ["750.40", "750.40"], cutoff: ["750.60"], classification: ["750.40"], presentation: ["750.70", "750.40"] },
    "305": { existence: ["305.40", "305.70"], rights: ["305.50", "305.50"], completeness: ["305.10", "305.30", "305.40"], valuation: ["305.20", "305.60", "305.60"], classification: ["305.10"], presentation: ["305.80"] },
    "430": { existence: ["430.10", "430.30"], rights: ["430.70"], completeness: ["430.10", "430.60"], valuation: ["430.40", "430.80"], classification: ["430.50"], presentation: ["430.90"] },
    "630": { existence: ["630.10"], rights: ["630.70"], completeness: ["630.20", "630.50", "630.70"], valuation: ["630.70"], classification: ["630.80"], presentation: ["630.80"] },
    "420": { existence: ["420.30", "420.30"], rights: ["420.40"], completeness: ["420.20", "420.20", "420.30"], valuation: ["420.30", "420.50"], classification: ["420.70"], presentation: ["420.70"] },
    "65": { occurrence: ["65.40"], completeness: ["65.20", "65.30"], accuracy: ["65.50"], cutoff: ["65.70"], classification: ["65.90"], presentation: ["65.90"] },
    "A20": { completeness: ["JM.10"], accuracy: ["JM.30"], occurrence: ["JM.20"], cutoff: ["JM.30"], presentation: ["JM.40"] },
  };

  // Work that the revised fraud standard, ISA 240 (Revised), adds to the journals paper for periods it applies to.
  const ADDED_PROCEDURES = {
    "A20": {
      completeness: [
        ["Show that the list of journals is complete, including adjustments made outside the ledger such as consolidation and disclosure entries, before selecting from it.", "JM.10", "", "revised"],
      ],
      occurrence: [
        ["Ask people who process entries about unusual requests. If the entity has a way to report fraud, read what was reported this year and how it was dealt with, and pass anything relevant to the engagement partner.", "JM.20", "", "revised"],
        ["Compare last year's significant estimates with what happened since, look for a pattern that favours one result, and use it when testing this year's estimates.", "JM.30", "", "revised"],
      ],
    },
  };

  // Used in place of L1 to L3 on papers that cover the whole file and have no accounts of their own.
  const FILE_WIDE_LEAD_PROCEDURES = [
    { ref: "L1", assertion: "_lead", text: "List the reports, registers, minutes and statements this paper relies on, who prepared them, and how each was checked to be complete and accurate." },
    { ref: "L2", assertion: "_lead", text: "Name the section and schedule that each matter found here affects, and check that the work there has dealt with it." },
    { ref: "L3", assertion: "_lead", text: "Recalculate the totals on each schedule, follow every open point to an outcome, and carry what stays unresolved to the exceptions register." },
  ];

  // Wording the app used to give these areas. A copy nobody has worked on is replaced when a section takes the new procedures.
  const SUPERSEDED_PROCEDURES = [
    "Compare prior-year closing balance sheet accounts line-by-line to current-year opening GL balances, confirming P&L accounts closed to retained earnings.",
    "Trace any opening-balance adjustments to documented prior-period restatement journals and approved management explanations.",
    "Inspect first-day postings and reversals to confirm opening balances were not inappropriately altered.",
    "Extract every GL posting preserving source row references and reconcile every account individually (Opening + Net Movement = Closing) to the Trial Balance.",
    "Verify opening balances agree to prior-year signed AFS and run deterministic cast and stale-name checks before releasing schedules.",
    "Map every TB account cleanly to its AFS line item and active working-paper reference without orphaned accounts.",
    "Obtain management's related-party register and cross-check against corporate registry filings, shareholder registers, payroll, and major counterparty listings.",
    "Reconcile related-party balances and transactions to executed agreements and GL accounts.",
    "Evaluate authorisation and arm's-length terms of significant related-party transactions.",
    "Confirm complete disclosure of relationships, nature of transactions, outstanding balances, and key management compensation.",
    "Inspect board/management minutes from year-end to report date, post-year-end management accounts, and bank statements for subsequent events and commitments.",
    "Classify identified subsequent events into adjusting (conditions existed at year-end) versus non-adjusting (conditions arose after year-end).",
    "Evaluate going concern for at least 12 months from AFS approval date (budgets, cash flow forecasts, covenants, liquidity) and verify required disclosures.",
  ];
  const PLACEHOLDER_PROCEDURE = /^Perform substantive audit procedures to test .+, documenting source row references and verifiable evidence\.$/;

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

  /*
   * Which edition of the standards an engagement falls under.
   *
   * ISA 240 (Revised) and ISA 570 (Revised 2024) apply to periods beginning on or after 15 December 2026. Source: IAASB
   * Handbook 2026 edition, volume 1, read on 29 December 2026. South Africa adopts the ISAs through IRBA board notices.
   * engine/standards.py holds the same rule for the exporter, and a test keeps the two the same.
   */
  const REVISED_STANDARDS_FROM = "2026-12-15";

  /** The first day of the engagement's period: the one recorded in planning, or twelve months back from year-end. */
  function periodStart(engagement) {
    const eng = engagement || {};
    const isDay = (value) => /^\d{4}-\d{2}-\d{2}$/.test(value);
    const recorded = String((eng.planning && eng.planning.periodStart) || "").trim().replace(/\//g, "-");
    if (isDay(recorded)) return recorded;
    const yearEnd = String(eng.yearEnd || "").trim().replace(/\//g, "-");
    if (!isDay(yearEnd)) return "";
    const [year, month, day] = yearEnd.split("-").map(Number);
    const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
    // The day after the same date a year earlier. A month-end stays a month-end, so 28 February gives 1 March.
    const start = day >= lastDay ? new Date(Date.UTC(year - 1, month, 1)) : new Date(Date.UTC(year - 1, month - 1, day + 1));
    return start.toISOString().slice(0, 10);
  }

  /** True when the revised fraud and going concern standards apply, by date or because the firm adopted both early. */
  function revisedStandardsApply(engagement) {
    if (engagement && engagement.planning && engagement.planning.revisedStandardsAdoptedEarly === true) return true;
    const start = periodStart(engagement);
    return Boolean(start) && start >= REVISED_STANDARDS_FROM;
  }

  /** ISA references with the edition that applies to the engagement's period. */
  function standardsForEngagement(refs, engagement) {
    const revised = revisedStandardsApply(engagement);
    const editions = { "ISA 240": revised ? "ISA 240 (Revised)" : "ISA 240", "ISA 570": revised ? "ISA 570 (Revised 2024)" : "ISA 570 (Revised)" };
    return (refs || []).map((ref) => editions[ref] || ref);
  }

  /** The catalogue's own wording for an area and assertion, as [text, paper, risk key, period]. */
  function catalogueProcedures(sec, sectionCode, assertionId) {
    const keys = [sectionCode, ...(sec ? [sec.code, sec.casewareRef, sec.areaId] : [])];
    const find = (library) => library[keys.find((key) => library[key])] || {};
    const papers = find(PROCEDURE_PAPERS)[assertionId] || [];
    return [
      ...(find(SPECIFIC_PROCEDURES)[assertionId] || (find(PROCEDURES_LIBRARY)[assertionId] || []).map((text, i) => [text, papers[i] || ""])),
      ...(find(ADDED_PROCEDURES)[assertionId] || []),
    ];
  }

  function areaRisks(sec, sectionCode) {
    return AREA_RISKS[sectionCode] || (sec && (AREA_RISKS[sec.code] || AREA_RISKS[sec.areaId])) || {};
  }

  /**
   * The planned procedures for a section. `engagement` picks the wording for its period; without one, the wording for
   * periods before the revised standards is used.
   */
  function getProceduresForSection(sectionCode, assertionIds, engagement) {
    const sec = sectionByAnyRef(sectionCode);
    const revised = revisedStandardsApply(engagement);
    const list = [];
    const planned = { active: true, status: "Planned", naReason: "", custom: false };
    (sec && sec.mode === "file-wide" ? FILE_WIDE_LEAD_PROCEDURES : UNIVERSAL_LEAD_PROCEDURES).forEach((p) => {
      list.push({
        id: `${sectionCode}-${p.ref}`,
        ref: p.ref,
        assertionId: "_lead",
        assertionLabel: "Lead Schedule & Controls (All Assertions)",
        text: p.text,
        ...planned,
      });
    });

    const allAssertions = ASSERTIONS_BY_TYPE[sec ? sec.type : "BS"] || [];
    const risks = areaRisks(sec, sectionCode);
    const specific = Object.keys(risks).length > 0;
    let counter = 1;
    (assertionIds || []).forEach((aid) => {
      const aMeta = allAssertions.find((a) => a.id === aid);
      const known = catalogueProcedures(sec, sectionCode, aid).filter(([, , , period]) => !period || (period === "revised") === revised);
      const procs = known.length ? known : [[
        `Perform substantive audit procedures to test ${aMeta ? aMeta.label : aid} for ${sec ? sec.name : sectionCode}, documenting source row references and verifiable evidence.`,
      ]];
      procs.forEach(([text, paper, risk]) => {
        list.push({
          // The areas rewritten with specific procedures get ids of their own, so work saved under an old id is never shown against new wording.
          id: `${sectionCode}-${aid}-${specific ? "s" : ""}${counter}`,
          ref: `${aMeta ? aMeta.code : "P"}${counter}`,
          assertionId: aid,
          assertionLabel: aMeta ? aMeta.label : aid,
          text,
          ...(paper ? { schedule: paper } : {}),
          ...(risk && risks[risk] ? { risk: risks[risk] } : {}),
          ...planned,
        });
        counter += 1;
      });
    });
    return list;
  }

  /** Every wording the catalogue has given a section in any period, to tell its own text from an auditor's. */
  function isCatalogueText(text, sec, sectionCode, assertionId) {
    return PLACEHOLDER_PROCEDURE.test(text) || SUPERSEDED_PROCEDURES.includes(text)
      || [...UNIVERSAL_LEAD_PROCEDURES, ...FILE_WIDE_LEAD_PROCEDURES].some((p) => p.text === text)
      || FORMER_LEAD_PROCEDURES.includes(text)
      || catalogueProcedures(sec, sectionCode, assertionId).some(([known]) => known === text);
  }

  /**
   * Bring a section's procedures up to date with the catalogue without losing work.
   *
   * New procedures are added as Planned. A procedure that was worked on, reworded, added by the auditor or named in the
   * risk register stays exactly as it is. The app's own older wording that nobody has touched is marked not applicable,
   * with the reason, and stays visible. With `addOnly` nothing is replaced, and only assertions with no procedure at all
   * gain any.
   */
  function updateProcedures(section, engagement, { addOnly = false } = {}) {
    const code = section && section.code;
    const sec = sectionByAnyRef(code);
    const current = ((section && section.procedures) || []).filter((p) => p && typeof p === "object");
    if (!sec) return { procedures: current, added: [], replaced: [] };
    const covered = new Set(addOnly ? current.map((p) => p.assertionId) : []);
    const wanted = getProceduresForSection(code, (section.assertions || []).filter((id) => id !== "_lead" && !covered.has(id)), engagement)
      .filter((p) => !covered.has(p.assertionId));
    const risks = ((engagement && engagement.planning && engagement.planning.risks) || []).filter((r) => r && [code, sec.code, sec.areaId].includes(r.section));
    const inRisks = (p) => risks.some((r) => r.procedureRef && (r.procedureRef === p.ref || r.procedureRef === `${code}.${p.ref}`));
    const untouched = (p) => !p.custom && p.active !== false && ["Planned", "Pending", "Not started", "", undefined].includes(p.status)
      && !["evidenceRef", "notes", "result", "conclusion", "naReason", "riskId", "alternativeReason"].some((key) => p[key]);
    const byText = new Map(wanted.map((p) => [p.text, p]));
    const replaced = [];
    const kept = current.map((p) => {
      const match = byText.get(p.text);
      if (match) return { ...(match.schedule ? { schedule: match.schedule } : {}), ...(match.risk ? { risk: match.risk } : {}), ...p };
      if (addOnly || !untouched(p) || inRisks(p) || !isCatalogueText(p.text, sec, code, p.assertionId)) return p;
      replaced.push(p.ref || p.id);
      return { ...p, active: false, status: "N/A", replaced: true, naReason: "Replaced by the specific procedures for this section." };
    });
    const have = new Set(kept.filter((p) => !p.replaced).map((p) => p.text));
    // The shared lead sheet steps were only reworded, so one already worked on isn't asked for again.
    FORMER_LEAD_PROCEDURES.forEach((text, index) => { if (have.has(text)) have.add(UNIVERSAL_LEAD_PROCEDURES[index].text); });
    const refs = new Set(kept.map((p) => p.ref)), ids = new Set(kept.map((p) => p.id));
    const next = (value, taken) => {
      if (!taken.has(value)) { taken.add(value); return value; }
      const [, stem, number] = /^(.*?)(\d+)$/.exec(value) || [null, `${value}-`, "1"];
      let n = Number(number);
      while (taken.has(`${stem}${n}`)) n += 1;
      taken.add(`${stem}${n}`);
      return `${stem}${n}`;
    };
    const added = wanted.filter((p) => !have.has(p.text)).map((p) => ({ ...p, id: next(p.id, ids), ref: next(p.ref, refs) }));
    return { procedures: [...kept, ...added], added: added.map((p) => p.ref), replaced };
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
  const sectionByAnyRef = (ref) => sectionByRef(ref) || SECTIONS.find((s) => s.casewareRef === ref || s.internationalRef === ref) || null;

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
      procedures: getProceduresForSection(meta.code, assertions, options),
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

  /** Put a new trial balance figure on a lead sheet account, keeping the journals already added to it. */
  function setLeadSheetBalance(lead, account, balance) {
    const before = given(account.cy) ? account.cy : account.final;
    const unadjusted = cents(balance);
    const now = cents(unadjusted + (Number(account.adjustments) || 0));
    if (given(account.unadjusted)) account.unadjusted = unadjusted;
    if (given(account.final)) account.final = now;
    account.cy = now;
    if (given(lead.totalCy)) lead.totalCy = cents(Number(lead.totalCy) + now - (Number(before) || 0));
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
        const key = account && accountKey(account.code || account.accountCode);
        const row = account && imported.get(key);
        if (!row && key && (options.replaceBalances || []).some((item) => item.section === section.code && item.accounts.map(accountKey).includes(key))) {
          setLeadSheetBalance(lead, account, 0); // no longer in the client's trial balance
          updated.push({ accountCode: account.code || account.accountCode, section: section.code });
        }
        if (!row) return;
        let changed = false;
        const replacing = (options.replaceBalances || []).find((item) => item.section === section.code && item.accounts.map(accountKey).includes(key));
        if (replacing) {
          setLeadSheetBalance(lead, account, row.unadjustedBalance * (replacing.sign || 1));
          changed = true;
        }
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
    AREA_RISKS,
    FILE_WIDE_LEAD_PROCEDURES,
    REVISED_STANDARDS_FROM,
    periodStart,
    revisedStandardsApply,
    standardsForEngagement,
    getProceduresForSection,
    updateProcedures,
    suggestSectionForAccount,
    findSection,
    createSection,
    addAccountToLeadSheet,
    fillLeadSheets,
    createInitialState,
  };
});
