/* External Auditor Framework — Modular P3-P6 Section & Schedule Catalogue
 * Dual browser + Node export. Clean-room: zero client data, zero hardcoded materiality,
 * dual CaseWare + International (ISA) references.
 */
(function (root, factory) {
  const api = factory();
  if (typeof module !== "undefined" && module && module.exports) {
    module.exports = api;
  }
  if (root && typeof root === "object") {
    root.EAF_SECTION_LIBRARY = api;
  }
  if (typeof window !== "undefined" && window && typeof window === "object") {
    window.EAF_SECTION_LIBRARY = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  const GOVERNANCE = {
  "noClientValues": true,
  "dualReferenceSchemes": [
    "international",
    "caseware"
  ],
  "blankOpinionDefault": true,
  "noHardcodedMateriality": true,
  "journalRules": {
    "OVR": "Below Clearly Trivial threshold; non-adjusting summary of unadjusted differences.",
    "RCL": "Strictly same-statement reclassification only (never P&L to Balance Sheet).",
    "AUD": "Material or cross-statement audit adjustment.",
    "descriptionPrefixPattern": "<INITIALS> - Being entry to ..."
  },
  "tickmarkStandard": {
    "font": "Arial",
    "superscript": true,
    "tickColorHex": "#008000",
    "tickBold": true,
    "tickPrefixes": [
      "V^",
      "B^",
      "O^"
    ],
    "crossRefColorName": "red"
  },
  "exportVerification": [
    "verify_workbook_casts",
    "scan_workbook_stale_names",
    "client_safe_request_stripping"
  ]
};

  const SUMMARY = {
  "stages": [
    "P3",
    "P4",
    "P5",
    "P6"
  ],
  "totalAreas": 27,
  "totalSchedules": 131,
  "totalExistingLeadSheets": 3,
  "totalExistingPapers": 27,
  "modeBreakdown": {
    "file-wide": 5,
    "lead": 13,
    "linked": 4,
    "template": 5
  },
  "stageScheduleBreakdown": {
    "P3": 9,
    "P4": 41,
    "P5": 45,
    "P6": 36
  },
  "existingLeadBreakdown": {
    "700": 11,
    "720": 7,
    "750": 9
  }
};

  const AREAS = [
  {
    "areaId": "A01",
    "areaKey": "opening",
    "casewareRef": "OB",
    "internationalRef": "CC-01",
    "isaRefs": [
      "ISA 510"
    ],
    "accountingRefs": [
      "IAS 8",
      "IFRS for SMEs Sec. 10"
    ],
    "stage": "P3",
    "task": "T25",
    "title": "Opening balances",
    "mode": "file-wide",
    "leadRef": null,
    "linkedTo": null,
    "dormantByDefault": false,
    "scheduleCount": 3,
    "schedules": [
      {
        "planKey": "A01.01",
        "ref": "OB.10",
        "casewareRef": "OB.10",
        "internationalRef": "CC-01.1",
        "isaRefs": [
          "ISA 510"
        ],
        "accountingRefs": [
          "IAS 8",
          "IFRS for SMEs Sec. 10"
        ],
        "title": "Opening balance reconciliation",
        "stage": "P3",
        "task": "T25",
        "paperType": "reconciliation",
        "intendedUsers": [
          "preparer",
          "reviewer"
        ],
        "requiredDocuments": [
          "Signed PY AFS & closing TB",
          "CY opening GL balances"
        ],
        "prompt": "Compare balance sheet accounts only and check that prior-year income and expenses were closed to equity.",
        "fields": [
          "Account",
          "Description",
          "Final prior TB",
          "Opening GL",
          "Difference",
          "Source ref"
        ],
        "formulaRules": [
          "Difference = Opening GL - Final prior TB (calculated per balance sheet account individually; zero net-off masking)",
          "Filter scope = Balance sheet accounts only; verify sum(PY Income + Expenses closed to Retained Income) matches equity opening",
          "Totals row = SUM(column) over active balance sheet lines; Difference total must not mask opposite account variances"
        ],
        "negativeTestRule": "Import a prior closing balance sheet account with a differing CY opening GL balance and an unclosed PY P&L account; assert the difference stays visible per account and P&L accounts are rejected from opening balance sheet tie-out."
      },
      {
        "planKey": "A01.02",
        "ref": "OB.20",
        "casewareRef": "OB.20",
        "internationalRef": "CC-01.2",
        "isaRefs": [
          "ISA 510"
        ],
        "accountingRefs": [
          "IAS 8",
          "IFRS for SMEs Sec. 10"
        ],
        "title": "First-day postings",
        "stage": "P3",
        "task": "T25",
        "paperType": "completeness-cutoff",
        "intendedUsers": [
          "preparer",
          "reviewer"
        ],
        "requiredDocuments": [
          "First-day CY journals",
          "PY closing adjustment schedule"
        ],
        "prompt": "Trace adjustments posted on the first day of the year and isolate any remaining difference without duplication.",
        "fields": [
          "Prior adjustment",
          "Prior amount",
          "Opening difference",
          "New-year journal",
          "Date",
          "Residual",
          "Explanation"
        ],
        "formulaRules": [
          "Residual = Opening difference - New-year journal (per prior adjustment item)",
          "Filter postings where Date == fiscalYearStartDate (first day of CY) to prevent duplicate allocation against current-year activity"
        ],
        "negativeTestRule": "Link a first-day journal equal to the opening difference without attaching a documented explanation or duplicate-check; assert Residual clears mathematically only while the clearance gate remains blocked until explanation is saved."
      },
      {
        "planKey": "A01.03",
        "ref": "OB.30",
        "casewareRef": "OB.30",
        "internationalRef": "CC-01.3",
        "isaRefs": [
          "ISA 510"
        ],
        "accountingRefs": [
          "IAS 8",
          "IFRS for SMEs Sec. 10"
        ],
        "title": "Retained income check",
        "stage": "P3",
        "task": "T25",
        "paperType": "reconciliation",
        "intendedUsers": [
          "preparer",
          "reviewer"
        ],
        "requiredDocuments": [
          "Signed PY AFS SOCE",
          "Dividend resolutions & reserve transfers",
          "Opening retained earnings GL"
        ],
        "prompt": "Reconcile the prior-year result and dividends to opening retained income before proposing any correction.",
        "fields": [
          "Prior retained income",
          "Prior profit",
          "Dividends",
          "Transfers",
          "Expected opening",
          "GL opening",
          "Difference"
        ],
        "formulaRules": [
          "Expected opening = Prior retained income + Prior profit - Dividends + Transfers",
          "Difference = GL opening - Expected opening",
          "Do not auto-generate balancing entries when Difference != 0"
        ],
        "negativeTestRule": "Supply GL opening differing from Expected opening by a non-zero amount; assert Difference remains visible and no automatic balancing entry is posted."
      }
    ]
  },
  {
    "areaId": "A02",
    "areaKey": "records",
    "casewareRef": "AR",
    "internationalRef": "CC-02",
    "isaRefs": [
      "ISA 230",
      "ISA 500"
    ],
    "accountingRefs": [
      "IFRS for SMEs Sec. 3"
    ],
    "stage": "P3",
    "task": "T25",
    "title": "Accounting records",
    "mode": "file-wide",
    "leadRef": null,
    "linkedTo": null,
    "dormantByDefault": false,
    "scheduleCount": 6,
    "schedules": [
      {
        "planKey": "A02.01",
        "ref": "AR.10",
        "casewareRef": "AR.10",
        "internationalRef": "CC-02.1",
        "isaRefs": [
          "ISA 230",
          "ISA 500"
        ],
        "accountingRefs": [
          "IFRS for SMEs Sec. 3"
        ],
        "title": "Record maintenance",
        "stage": "P3",
        "task": "T25",
        "paperType": "governance-and-evaluation",
        "intendedUsers": [
          "preparer",
          "reviewer"
        ],
        "requiredDocuments": [
          "Accounting system & access control summary",
          "Routine reconciliation log & retention policy"
        ],
        "prompt": "Inspect the update process, access controls, retention arrangements and evidence of routine reconciliations.",
        "fields": [
          "System",
          "Register",
          "Update frequency",
          "Last reconciliation",
          "Access",
          "Retention evidence"
        ],
        "formulaRules": [
          "Completeness check = COUNT(registers with blank Last reconciliation or missing Retention evidence)",
          "Age of reconciliation = reportingPeriodEnd - Last reconciliation (flag if stale beyond reporting cycle)"
        ],
        "negativeTestRule": "Leave Last reconciliation or Retention evidence blank for an active register; assert the record maintenance evaluation flags the gap and blocks full clearance."
      },
      {
        "planKey": "A02.02",
        "ref": "AR.20",
        "casewareRef": "AR.20",
        "internationalRef": "CC-02.2",
        "isaRefs": [
          "ISA 230",
          "ISA 500"
        ],
        "accountingRefs": [
          "IFRS for SMEs Sec. 3"
        ],
        "title": "TB to GL reconciliation",
        "stage": "P3",
        "task": "T25",
        "paperType": "reconciliation",
        "intendedUsers": [
          "preparer",
          "reviewer"
        ],
        "requiredDocuments": [
          "Complete CY General Ledger by account",
          "CY Trial Balance"
        ],
        "prompt": "Reconcile each ledger account separately and identify unmatched accounts even where variances offset.",
        "fields": [
          "Account",
          "Opening",
          "Debits",
          "Credits",
          "Computed close",
          "TB balance",
          "Difference",
          "Source row"
        ],
        "formulaRules": [
          "Computed close = Opening + Debits - Credits (per GL account)",
          "Difference = Computed close - TB balance (per account, never netted across accounts)",
          "Exception count = COUNT(accounts where ABS(Difference) > 0 OR account missing in TB OR account missing in GL)"
        ],
        "negativeTestRule": "Import two accounts with equal and opposite TB-to-GL variances plus one GL account absent from the TB; assert all three exceptions remain individually visible and a zero net variance cannot pass the tie-out."
      },
      {
        "planKey": "A02.03",
        "ref": "AR.30",
        "casewareRef": "AR.30",
        "internationalRef": "CC-02.3",
        "isaRefs": [
          "ISA 230",
          "ISA 500"
        ],
        "accountingRefs": [
          "IFRS for SMEs Sec. 3"
        ],
        "title": "Subsidiary records",
        "stage": "P3",
        "task": "T25",
        "paperType": "reconciliation",
        "intendedUsers": [
          "preparer",
          "reviewer"
        ],
        "requiredDocuments": [
          "Debtors, creditors, sales & cashbook sub-ledgers",
          "GL control account listings"
        ],
        "prompt": "Trace debtors, suppliers, sales and cashbook records to the corresponding control accounts.",
        "fields": [
          "Subledger",
          "Period",
          "Source document",
          "Source amount",
          "Control account",
          "GL amount",
          "Difference"
        ],
        "formulaRules": [
          "Difference = Source amount - GL amount (per subledger and control account pair)",
          "Reconcile Debtors, Creditors, Sales and Cashbook subledgers separately without cross-control netting"
        ],
        "negativeTestRule": "Import a subledger total that differs from its GL control account while another subledger has an equal opposite difference; assert both differences remain open."
      },
      {
        "planKey": "A02.04",
        "ref": "AR.40",
        "casewareRef": "AR.40",
        "internationalRef": "CC-02.4",
        "isaRefs": [
          "ISA 230",
          "ISA 500"
        ],
        "accountingRefs": [
          "IFRS for SMEs Sec. 3"
        ],
        "title": "Asset and liability registers",
        "stage": "P3",
        "task": "T25",
        "paperType": "governance-and-evaluation",
        "intendedUsers": [
          "preparer",
          "reviewer"
        ],
        "requiredDocuments": [
          "Fixed asset register",
          "Loan & lease registers",
          "Guarantees & security schedule"
        ],
        "prompt": "Inspect the completeness of asset histories, loan records, guarantees and security details.",
        "fields": [
          "Register",
          "Item",
          "Acquisition or loan",
          "Terms",
          "Valuation",
          "Disposal",
          "Security",
          "WP link"
        ],
        "formulaRules": [
          "Completeness flag = IF(missing Terms OR missing Valuation OR missing WP link, 'Open', 'Linked')",
          "Total register items = COUNT(unique Item rows linked to primary working papers)"
        ],
        "negativeTestRule": "Include an active loan or fixed asset item with a blank WP link or missing security/terms field; assert the register completeness check flags the item as Open."
      },
      {
        "planKey": "A02.05",
        "ref": "AR.50",
        "casewareRef": "AR.50",
        "internationalRef": "CC-02.5",
        "isaRefs": [
          "ISA 230",
          "ISA 500"
        ],
        "accountingRefs": [
          "IFRS for SMEs Sec. 3"
        ],
        "title": "Unusual and closing entries",
        "stage": "P3",
        "task": "T25",
        "paperType": "journals-and-override",
        "intendedUsers": [
          "preparer",
          "reviewer"
        ],
        "requiredDocuments": [
          "Complete GL posting & period-13 closing journal export",
          "Suspense account reconciliations"
        ],
        "prompt": "Review suspense balances, unusual entries and closing periods and link selections to the journal schedule.",
        "fields": [
          "Posting",
          "Source row",
          "Date",
          "Account",
          "Amount",
          "Reason",
          "Journal link"
        ],
        "formulaRules": [
          "Selection total = SUM(Amount) for flagged suspense, unusual, or closing-period postings",
          "Traceability check = COUNT(selected rows where Journal link is blank)"
        ],
        "negativeTestRule": "Flag a non-zero suspense or closing-period entry without a Journal link; assert the item stays open and cannot be cleared."
      },
      {
        "planKey": "A02.06",
        "ref": "AR.60",
        "casewareRef": "AR.60",
        "internationalRef": "CC-02.6",
        "isaRefs": [
          "ISA 230",
          "ISA 500"
        ],
        "accountingRefs": [
          "IFRS for SMEs Sec. 3"
        ],
        "title": "Reporting map",
        "stage": "P3",
        "task": "T25",
        "paperType": "governance-and-evaluation",
        "intendedUsers": [
          "preparer",
          "reviewer"
        ],
        "requiredDocuments": [
          "Trial Balance account-to-lead & AFS line mapping"
        ],
        "prompt": "Trace every account to a primary lead and reporting line and identify missing or duplicate assignments.",
        "fields": [
          "TB code",
          "Description",
          "Lead",
          "AFS line",
          "Amount",
          "Mapping issue"
        ],
        "formulaRules": [
          "Total mapped TB = SUM(Amount) across unique TB code rows",
          "Mapping issue flag = COUNT(TB codes with blank Lead OR blank AFS line OR duplicate Lead assignment)"
        ],
        "negativeTestRule": "Map one TB code to two leads or leave one non-zero TB code unmapped; assert Mapping issue flags the duplicate or missing assignment immediately."
      }
    ]
  },
  {
    "areaId": "A03",
    "areaKey": "payroll",
    "casewareRef": "65",
    "internationalRef": "IS-40",
    "isaRefs": [
      "ISA 500",
      "ISA 520",
      "ISA 530"
    ],
    "accountingRefs": [
      "IAS 19",
      "IFRS for SMEs Sec. 28"
    ],
    "stage": "P4",
    "task": "T28",
    "title": "Employee costs",
    "mode": "linked",
    "leadRef": null,
    "linkedTo": "750.40-D",
    "dormantByDefault": false,
    "scheduleCount": 9,
    "schedules": [
      {
        "planKey": "A03.01",
        "ref": "65.10",
        "casewareRef": "65.10",
        "internationalRef": "IS-40.1",
        "isaRefs": [
          "ISA 500",
          "ISA 520",
          "ISA 530"
        ],
        "accountingRefs": [
          "IAS 19",
          "IFRS for SMEs Sec. 28"
        ],
        "title": "Monthly payroll analysis",
        "stage": "P4",
        "task": "T28",
        "paperType": "analytical-review",
        "intendedUsers": [
          "preparer",
          "reviewer"
        ],
        "requiredDocuments": [
          "12-month payroll summaries (CY & PY)",
          "Headcount & pay-rate movement summary"
        ],
        "prompt": "Chart monthly costs against last year and explain changes in headcount, pay rates, overtime and bonuses.",
        "fields": [
          "Month",
          "Headcount",
          "Basic pay",
          "Overtime",
          "Bonuses",
          "Employer costs",
          "CY total",
          "PY total",
          "Movement",
          "Explanation"
        ],
        "formulaRules": [
          "CY total = Basic pay + Overtime + Bonuses + Employer costs (per month)",
          "Movement = CY total - PY total",
          "Movement % = IF(PY total == 0, null, (CY total - PY total) / ABS(PY total)) (denominator guard against zero PY)",
          "Linked display rule: totals reconcile to 750.40-D without adding duplicate expense to parent lead"
        ],
        "negativeTestRule": "Enter a month with PY total = 0 and non-zero CY total, and exceed threshold variance without an Explanation; assert Movement % renders null/N/A (no #DIV/0!) and missing explanation blocks analytical sign-off."
      },
      {
        "planKey": "A03.02",
        "ref": "65.20",
        "casewareRef": "65.20",
        "internationalRef": "IS-40.2",
        "isaRefs": [
          "ISA 500",
          "ISA 520",
          "ISA 530"
        ],
        "accountingRefs": [
          "IAS 19",
          "IFRS for SMEs Sec. 28"
        ],
        "title": "Payroll reconciliation",
        "stage": "P4",
        "task": "T28",
        "paperType": "reconciliation",
        "intendedUsers": [
          "preparer",
          "reviewer"
        ],
        "requiredDocuments": [
          "12-month payroll report",
          "Payroll GL accounts",
          "Draft AFS employee cost disclosure"
        ],
        "prompt": "Start with the 12-month payroll report. Bridge taxable pay to employee costs by component, explain reconciling items and tie to the GL and financial statements.",
        "fields": [
          "Month",
          "Component",
          "Taxable pay",
          "Adjustments",
          "Employer costs",
          "Payroll total",
          "GL",
          "Difference",
          "AFS line",
          "Support"
        ],
        "formulaRules": [
          "Payroll total = Taxable pay + Adjustments + Employer costs (per month/component)",
          "Difference = Payroll total - GL",
          "Linked tie-out: SUM(GL salary accounts) == parent 750.40-D total while 630 payroll control accounts remain linked without double-counting"
        ],
        "negativeTestRule": "Link salary accounts to 750.40-D and alter a reconciling adjustment without Support; assert the parent expense total stays unchanged and the unsupported Difference blocks reconciliation clearance."
      },
      {
        "planKey": "A03.03",
        "ref": "65.30",
        "casewareRef": "65.30",
        "internationalRef": "IS-40.3",
        "isaRefs": [
          "ISA 500",
          "ISA 520",
          "ISA 530"
        ],
        "accountingRefs": [
          "IAS 19",
          "IFRS for SMEs Sec. 28"
        ],
        "title": "Payroll tax returns and annual recon",
        "stage": "P4",
        "task": "T28",
        "paperType": "reconciliation",
        "intendedUsers": [
          "preparer",
          "reviewer"
        ],
        "requiredDocuments": [
          "Monthly payroll tax declarations",
          "Annual/bi-annual payroll tax reconciliations",
          "Bank payment proofs for tax authority remittances"
        ],
        "prompt": "Compare monthly payroll tax declarations to payroll, trace payment dates and amounts to the bank and reconcile the annual totals to the annual payroll reconciliation.",
        "fields": [
          "Period",
          "Income tax withheld",
          "Social security",
          "Employer payroll levy",
          "Declaration total",
          "Payroll total",
          "Annual recon ref",
          "Due date",
          "Paid date",
          "Bank amount",
          "Difference"
        ],
        "formulaRules": [
          "Declaration total = Income tax withheld + Social security + Employer payroll levy (per declaration period)",
          "Difference = Declaration total - Bank amount (and separately check Declaration total vs Payroll total)",
          "Annual recon tie = SUM(12 monthly declaration totals) - Annual recon total"
        ],
        "negativeTestRule": "Record a monthly payroll tax declaration where Paid date is after Due date or Bank amount is lower than Declaration total; assert Difference stays visible and late/short payment is flagged."
      },
      {
        "planKey": "A03.04",
        "ref": "65.40",
        "casewareRef": "65.40",
        "internationalRef": "IS-40.4",
        "isaRefs": [
          "ISA 500",
          "ISA 520",
          "ISA 530"
        ],
        "accountingRefs": [
          "IAS 19",
          "IFRS for SMEs Sec. 28"
        ],
        "title": "Employee verification",
        "stage": "P4",
        "task": "T28",
        "paperType": "substantive-testing",
        "intendedUsers": [
          "preparer",
          "reviewer"
        ],
        "requiredDocuments": [
          "Employee HR files & ID copies",
          "Signed employment contracts & increase approvals",
          "Selected payslips & bank EFT batch proofs"
        ],
        "prompt": "Include payroll staff and directors. Check identity, contracts, increases and written approval. Match gross pay and deductions to the payslip and net pay to the bank.",
        "fields": [
          "Employee code",
          "Selection reason",
          "Period",
          "HR file",
          "Contract",
          "Approved rate",
          "Overtime",
          "Payslip gross",
          "Deductions",
          "Net pay",
          "Bank EFT",
          "Difference"
        ],
        "formulaRules": [
          "Net pay = Payslip gross - Deductions",
          "Difference = Net pay - Bank EFT (per employee and period)",
          "Evidence rule: Bank EFT and Payslip gross must come from independent source documents, never prefilled from GL"
        ],
        "negativeTestRule": "Load a payroll period where Bank EFT is less than Net pay or HR file/Contract approval is missing; assert Difference is flagged for that month and employee cannot be marked verified."
      },
      {
        "planKey": "A03.05",
        "ref": "65.50",
        "casewareRef": "65.50",
        "internationalRef": "IS-40.5",
        "isaRefs": [
          "ISA 500",
          "ISA 520",
          "ISA 530"
        ],
        "accountingRefs": [
          "IAS 19",
          "IFRS for SMEs Sec. 28"
        ],
        "title": "Statutory deductions",
        "stage": "P4",
        "task": "T28",
        "paperType": "recalculation",
        "intendedUsers": [
          "preparer",
          "reviewer"
        ],
        "requiredDocuments": [
          "IRP5 certificates / payroll period tax tables",
          "Selected payslips",
          "Statutory payroll tax and social contribution rate schedules"
        ],
        "prompt": "Recalculate deductions and employer contributions using the applicable period and approved rates. Use the IRP5 or document the periods selected.",
        "fields": [
          "Employee code",
          "Tax period",
          "Taxable pay",
          "Tax basis",
          "Income tax withheld",
          "Social security",
          "Employer payroll levy",
          "Recalculated",
          "Payslip",
          "Difference",
          "IRP5 ref"
        ],
        "formulaRules": [
          "Statutory deductions total = Income tax withheld + Social security + Employer payroll levy",
          "Difference = Payslip - Recalculated (per statutory deduction component)",
          "Rate/period guard: require approved tax period and tax basis before recalculation"
        ],
        "negativeTestRule": "Omit Tax basis or IRP5 ref, or produce a non-zero Difference between Recalculated and Payslip statutory deductions; assert the item stays open for follow-up."
      },
      {
        "planKey": "A03.06",
        "ref": "65.60",
        "casewareRef": "65.60",
        "internationalRef": "IS-40.6",
        "isaRefs": [
          "ISA 500",
          "ISA 520",
          "ISA 530"
        ],
        "accountingRefs": [
          "IAS 19",
          "IFRS for SMEs Sec. 28"
        ],
        "title": "Directors’ remuneration",
        "stage": "P4",
        "task": "T28",
        "paperType": "substantive-testing",
        "intendedUsers": [
          "preparer",
          "reviewer",
          "engagement_leader"
        ],
        "requiredDocuments": [
          "Statutory directors register",
          "Board/shareholder remuneration approvals",
          "Directors payroll/fee records & AFS note"
        ],
        "prompt": "Start from the statutory register, include all directors and reconcile gross remuneration and benefits to authorisations and disclosure.",
        "fields": [
          "Director ref",
          "Register ref",
          "Salary",
          "Bonus",
          "Benefits",
          "Employer contributions",
          "Gross total",
          "Approval",
          "AFS amount",
          "Difference"
        ],
        "formulaRules": [
          "Gross total = Salary + Bonus + Benefits + Employer contributions (per director)",
          "Difference = Gross total - AFS amount",
          "Cross-link check: director count and gross totals tie to statutory register (805) and related-party disclosures (RP.40)"
        ],
        "negativeTestRule": "Omit an active director from the statutory register or leave written Approval blank; assert the omission/missing approval blocks remuneration clearance."
      },
      {
        "planKey": "A03.07",
        "ref": "65.70",
        "casewareRef": "65.70",
        "internationalRef": "IS-40.7",
        "isaRefs": [
          "ISA 500",
          "ISA 520",
          "ISA 530"
        ],
        "accountingRefs": [
          "IAS 19",
          "IFRS for SMEs Sec. 28"
        ],
        "title": "Leave, bonuses and cut-off",
        "stage": "P4",
        "task": "T28",
        "paperType": "completeness-cutoff",
        "intendedUsers": [
          "preparer",
          "reviewer"
        ],
        "requiredDocuments": [
          "Year-end leave entitlement & bonus schedule",
          "First post-year-end payroll run & bank EFTs"
        ],
        "prompt": "Recalculate unused leave and bonus accruals at year-end. Inspect the first later payroll and trace settlement of unpaid balances.",
        "fields": [
          "Employee group",
          "Entitlement",
          "Rate",
          "Accrual",
          "Recalculated",
          "GL period",
          "Subsequent payment",
          "Difference"
        ],
        "formulaRules": [
          "Recalculated accrual = Entitlement * Rate (with denominator/rate guard if Rate <= 0)",
          "Difference = Accrual - Recalculated (and check Subsequent payment settlement for bonus cut-off)"
        ],
        "negativeTestRule": "Enter an unpaid year-end leave/bonus accrual with no Subsequent payment or supporting Entitlement calculation; assert Difference/cut-off query stays open."
      },
      {
        "planKey": "A03.08",
        "ref": "65.80",
        "casewareRef": "65.80",
        "internationalRef": "IS-40.8",
        "isaRefs": [
          "ISA 500",
          "ISA 520",
          "ISA 530"
        ],
        "accountingRefs": [
          "IAS 19",
          "IFRS for SMEs Sec. 28"
        ],
        "title": "Payroll journals",
        "stage": "P4",
        "task": "T28",
        "paperType": "journals-and-override",
        "intendedUsers": [
          "preparer",
          "reviewer"
        ],
        "requiredDocuments": [
          "Manual payroll journals",
          "Payroll summary support & written authorisations"
        ],
        "prompt": "Trace payroll and manual adjustments to payroll summaries, supporting calculations and written approval. Check period and cost allocation.",
        "fields": [
          "Journal ref",
          "Date",
          "Component",
          "Amount",
          "Payroll support",
          "Approval",
          "GL account",
          "Period",
          "Follow-up"
        ],
        "formulaRules": [
          "Total manual adjustments = SUM(Amount) across payroll journals",
          "Approval gate: COUNT(journals where Approval is blank OR Payroll support is blank)"
        ],
        "negativeTestRule": "Record a manual payroll journal with matching GL account and Period but no Approval or Payroll support; assert Follow-up remains open and cannot be cleared."
      },
      {
        "planKey": "A03.09",
        "ref": "65.90",
        "casewareRef": "65.90",
        "internationalRef": "IS-40.9",
        "isaRefs": [
          "ISA 500",
          "ISA 520",
          "ISA 530"
        ],
        "accountingRefs": [
          "IAS 19",
          "IFRS for SMEs Sec. 28"
        ],
        "title": "Presentation and disclosure",
        "stage": "P4",
        "task": "T28",
        "paperType": "presentation-and-disclosure",
        "intendedUsers": [
          "preparer",
          "reviewer",
          "engagement_leader"
        ],
        "requiredDocuments": [
          "Cost classification split (COS / Opex / Directors)",
          "Draft AFS notes & cross-references"
        ],
        "prompt": "Separate direct labour, operating costs and directors’ remuneration. Cross-reference the other sections and compare each category to the financial statements.",
        "fields": [
          "Cost component",
          "GL account",
          "Cost classification",
          "AFS line",
          "Payroll amount",
          "AFS amount",
          "Difference",
          "Note ref"
        ],
        "formulaRules": [
          "Difference = Payroll amount - AFS amount (grouped by Cost classification: Direct labour / Opex / Directors)",
          "Cross-section guard: SUM(Employee costs linked to 750.40-D) + COS direct labour must reconcile without duplicating 750.40-D in AFS total"
        ],
        "negativeTestRule": "Include the same salary GL account in both Operating costs and Direct labour disclosures; assert duplicate classification is flagged and AFS total variance stays visible."
      }
    ]
  },
  {
    "areaId": "A04",
    "areaKey": "ppe",
    "casewareRef": "305",
    "internationalRef": "BS-10",
    "isaRefs": [
      "ISA 500",
      "ISA 501",
      "ISA 540"
    ],
    "accountingRefs": [
      "IAS 16",
      "IAS 36",
      "IFRS for SMEs Sec. 17",
      "IFRS for SMEs Sec. 27"
    ],
    "stage": "P4",
    "task": "T29",
    "title": "Property, plant and equipment",
    "mode": "lead",
    "leadRef": "305",
    "linkedTo": null,
    "dormantByDefault": false,
    "scheduleCount": 8,
    "schedules": [
      {
        "planKey": "A04.01",
        "ref": "305.10",
        "casewareRef": "305.10",
        "internationalRef": "BS-10.1",
        "isaRefs": [
          "ISA 500",
          "ISA 501",
          "ISA 540"
        ],
        "accountingRefs": [
          "IAS 16",
          "IAS 36",
          "IFRS for SMEs Sec. 17",
          "IFRS for SMEs Sec. 27"
        ],
        "title": "Class movements and TB tie-out",
        "stage": "P4",
        "task": "T29",
        "paperType": "roll-forward",
        "intendedUsers": [
          "preparer",
          "reviewer"
        ],
        "requiredDocuments": [
          "Fixed Asset Register (FAR) by class",
          "Signed PY AFS PPE note",
          "CY Trial Balance"
        ],
        "prompt": "Agree opening balances to the prior year. Roll cost and accumulated depreciation separately by class and reconcile carrying values to the TB.",
        "fields": [
          "Asset class",
          "Cost opening",
          "Additions",
          "Disposals",
          "Transfers",
          "Cost closing",
          "Accumulated depreciation",
          "Impairment",
          "Carrying value",
          "TB",
          "Difference"
        ],
        "formulaRules": [
          "Cost closing = Cost opening + Additions - Disposals + Transfers (per Asset class)",
          "Carrying value = Cost closing - Accumulated depreciation - Impairment",
          "Difference = Carrying value - TB"
        ],
        "negativeTestRule": "Supply a TB balance that differs from Carrying value (Cost closing - Accumulated depreciation - Impairment); assert Difference remains visibly open and cannot auto-balance."
      },
      {
        "planKey": "A04.02",
        "ref": "305.20",
        "casewareRef": "305.20",
        "internationalRef": "BS-10.2",
        "isaRefs": [
          "ISA 500",
          "ISA 501",
          "ISA 540"
        ],
        "accountingRefs": [
          "IAS 16",
          "IAS 36",
          "IFRS for SMEs Sec. 17",
          "IFRS for SMEs Sec. 27"
        ],
        "title": "Additions and capitalisation",
        "stage": "P4",
        "task": "T29",
        "paperType": "substantive-testing",
        "intendedUsers": [
          "preparer",
          "reviewer"
        ],
        "requiredDocuments": [
          "Approved capital supplier tax invoices",
          "Delivery/installation cost invoices",
          "Asset ready-for-use commissioning records"
        ],
        "prompt": "Trace additions to approved invoices, delivery and installation costs. Check VAT, capitalisation and the date each asset became available for use.",
        "fields": [
          "Asset ID",
          "GL date",
          "GL cost",
          "Supplier invoice",
          "Invoice amount",
          "VAT",
          "Direct costs",
          "Approval",
          "Ready for use",
          "Capitalised cost",
          "Difference"
        ],
        "formulaRules": [
          "Capitalised cost = Invoice amount (excl. claimable VAT) + Direct costs",
          "Difference = GL cost - Capitalised cost",
          "Ready-for-use guard: Ready for use date must be present and <= reporting period end before depreciation starts"
        ],
        "negativeTestRule": "Include VAT in GL cost for a VAT-registered addition or leave Approval/Ready for use date blank; assert Difference or missing date blocks verification."
      },
      {
        "planKey": "A04.03",
        "ref": "305.30",
        "casewareRef": "305.30",
        "internationalRef": "BS-10.3",
        "isaRefs": [
          "ISA 500",
          "ISA 501",
          "ISA 540"
        ],
        "accountingRefs": [
          "IAS 16",
          "IAS 36",
          "IFRS for SMEs Sec. 17",
          "IFRS for SMEs Sec. 27"
        ],
        "title": "Repairs and improvements",
        "stage": "P4",
        "task": "T29",
        "paperType": "substantive-testing",
        "intendedUsers": [
          "preparer",
          "reviewer"
        ],
        "requiredDocuments": [
          "Repairs & maintenance GL detail",
          "Supplier invoices above capitalisation threshold"
        ],
        "prompt": "Scan repairs and other expenses for improvements or replacements missing from the register. Check whether capital additions include routine repairs.",
        "fields": [
          "GL account",
          "Date",
          "Supplier",
          "Amount",
          "Invoice ref",
          "Work performed",
          "Asset link",
          "Capital or expense",
          "Reason"
        ],
        "formulaRules": [
          "Scanned repairs total = SUM(Amount) across sampled repair/maintenance expenses",
          "Reclassification/adjustment flag: items classified as Capital require Asset link and proposed AUD/RCL disposition"
        ],
        "negativeTestRule": "Classify a material repair item as Capital without an Asset link or Reason; assert validation blocks saving as resolved."
      },
      {
        "planKey": "A04.04",
        "ref": "305.40",
        "casewareRef": "305.40",
        "internationalRef": "BS-10.4",
        "isaRefs": [
          "ISA 500",
          "ISA 501",
          "ISA 540"
        ],
        "accountingRefs": [
          "IAS 16",
          "IAS 36",
          "IFRS for SMEs Sec. 17",
          "IFRS for SMEs Sec. 27"
        ],
        "title": "Existence and completeness",
        "stage": "P4",
        "task": "T29",
        "paperType": "existence-and-rights",
        "intendedUsers": [
          "preparer",
          "reviewer"
        ],
        "requiredDocuments": [
          "Fixed Asset Register with serial/tag numbers & locations",
          "Physical inspection log"
        ],
        "prompt": "Select from the register to the floor and separately from the floor to the register. Record serials, condition and unresolved matches, including older assets.",
        "fields": [
          "Direction",
          "Asset ID",
          "Serial or tag",
          "Location",
          "FAR description",
          "Observed asset",
          "Condition",
          "Inspection ref",
          "Match status"
        ],
        "formulaRules": [
          "Bidirectional sample counts: COUNT(Direction == 'FAR-to-Floor') and COUNT(Direction == 'Floor-to-FAR') tracked separately",
          "Unresolved exception count = COUNT(rows where Match status != 'Matched')"
        ],
        "negativeTestRule": "Include an observed floor asset absent from the FAR and a FAR asset not located on the floor; assert both directions retain separate counts and unresolved Match status."
      },
      {
        "planKey": "A04.05",
        "ref": "305.50",
        "casewareRef": "305.50",
        "internationalRef": "BS-10.5",
        "isaRefs": [
          "ISA 500",
          "ISA 501",
          "ISA 540"
        ],
        "accountingRefs": [
          "IAS 16",
          "IAS 36",
          "IFRS for SMEs Sec. 17",
          "IFRS for SMEs Sec. 27"
        ],
        "title": "Ownership, security and insurance",
        "stage": "P4",
        "task": "T29",
        "paperType": "existence-and-rights",
        "intendedUsers": [
          "preparer",
          "reviewer"
        ],
        "requiredDocuments": [
          "Title deeds & vehicle registration certificates",
          "Loan/bank confirmations for pledges",
          "Insurance policy schedules"
        ],
        "prompt": "Check title, registration and lease documents. Compare pledged assets to bank confirmations and inspect insurance coverage.",
        "fields": [
          "Asset ID",
          "Title or registration",
          "Owner",
          "Agreement",
          "Pledge",
          "Bank confirmation",
          "Insurance cover",
          "Disclosure ref"
        ],
        "formulaRules": [
          "Pledged carrying value = SUM(carrying value of assets where Pledge == 'Yes')",
          "Completeness check: every pledged asset must cross-reference Bank confirmation and Disclosure ref"
        ],
        "negativeTestRule": "Mark an asset as pledged on the Bank confirmation with blank Pledge/Disclosure ref on the PPE schedule; assert the ownership/security mismatch stays open."
      },
      {
        "planKey": "A04.06",
        "ref": "305.60",
        "casewareRef": "305.60",
        "internationalRef": "BS-10.6",
        "isaRefs": [
          "ISA 500",
          "ISA 501",
          "ISA 540"
        ],
        "accountingRefs": [
          "IAS 16",
          "IAS 36",
          "IFRS for SMEs Sec. 17",
          "IFRS for SMEs Sec. 27"
        ],
        "title": "Depreciation and impairment",
        "stage": "P4",
        "task": "T29",
        "paperType": "recalculation",
        "intendedUsers": [
          "preparer",
          "reviewer"
        ],
        "requiredDocuments": [
          "FAR useful lives, residual values & depreciation policy",
          "Impairment review documentation"
        ],
        "prompt": "Recalculate depreciation from the ready-for-use date to disposal or year-end. Review useful lives, fully depreciated assets still in use and impairment indicators.",
        "fields": [
          "Asset ID",
          "Cost",
          "Residual value",
          "Useful life",
          "Method",
          "Ready for use",
          "Months",
          "Client charge",
          "Recalculated",
          "Difference",
          "Impairment indicator"
        ],
        "formulaRules": [
          "Depreciable amount = MAX(0, Cost - Residual value)",
          "Recalculated (straight-line) = IF(Useful life <= 0, null, (Depreciable amount / Useful life) * (Months / 12)) (zero useful-life denominator guard)",
          "Difference = Client charge - Recalculated; depreciating months start from Ready for use date and cap at Cost - Residual value"
        ],
        "negativeTestRule": "Set Useful life = 0 or Ready for use date after disposal/year-end, or produce non-zero Difference vs Client charge; assert no division error occurs and Difference stays open."
      },
      {
        "planKey": "A04.07",
        "ref": "305.70",
        "casewareRef": "305.70",
        "internationalRef": "BS-10.7",
        "isaRefs": [
          "ISA 500",
          "ISA 501",
          "ISA 540"
        ],
        "accountingRefs": [
          "IAS 16",
          "IAS 36",
          "IFRS for SMEs Sec. 17",
          "IFRS for SMEs Sec. 27"
        ],
        "title": "Disposals and scrapping",
        "stage": "P4",
        "task": "T29",
        "paperType": "substantive-testing",
        "intendedUsers": [
          "preparer",
          "reviewer"
        ],
        "requiredDocuments": [
          "Disposal approvals & sales tax invoices",
          "Bank receipts for proceeds",
          "FAR removal & tax computation links"
        ],
        "prompt": "Check approval, removal from the register, sale proceeds and VAT treatment. Recalculate the gain or loss and refer tax differences to the tax section.",
        "fields": [
          "Asset ID",
          "Disposal date",
          "Cost removed",
          "Depreciation removed",
          "Carrying amount",
          "Sale invoice",
          "VAT",
          "Bank proceeds",
          "Gain or loss",
          "GL",
          "Difference"
        ],
        "formulaRules": [
          "Carrying amount = Cost removed - Depreciation removed",
          "Gain or loss = (Bank proceeds - VAT) - Carrying amount (or Sale invoice excl. VAT - Carrying amount)",
          "Difference = Gain or loss - GL"
        ],
        "negativeTestRule": "Record a disposal where Cost removed or Depreciation removed is omitted or GL gain/loss differs from recalculated Gain or loss; assert Difference stays visible and tax referral stays open."
      },
      {
        "planKey": "A04.08",
        "ref": "305.80",
        "casewareRef": "305.80",
        "internationalRef": "BS-10.8",
        "isaRefs": [
          "ISA 500",
          "ISA 501",
          "ISA 540"
        ],
        "accountingRefs": [
          "IAS 16",
          "IAS 36",
          "IFRS for SMEs Sec. 17",
          "IFRS for SMEs Sec. 27"
        ],
        "title": "Journals and disclosure",
        "stage": "P4",
        "task": "T29",
        "paperType": "presentation-and-disclosure",
        "intendedUsers": [
          "preparer",
          "reviewer",
          "engagement_leader"
        ],
        "requiredDocuments": [
          "PPE manual journals & approvals",
          "Draft AFS PPE note"
        ],
        "prompt": "Review unusual entries and reconcile the financial statement note by class, including depreciation, disposals and pledged assets.",
        "fields": [
          "Class",
          "Journal ref",
          "Amount",
          "Support",
          "Approval",
          "AFS note",
          "Cost",
          "Depreciation",
          "Carrying amount",
          "Difference"
        ],
        "formulaRules": [
          "Carrying amount (note) = Cost - Depreciation (per Class in AFS note)",
          "Difference = AFS note Carrying amount - Lead sheet Carrying value (from 305.10)"
        ],
        "negativeTestRule": "Leave a PPE manual journal without Approval or omit pledged-asset disclosure while Difference != 0; assert disclosure tie-out cannot be cleared."
      }
    ]
  },
  {
    "areaId": "A05",
    "areaKey": "receivables",
    "casewareRef": "430",
    "internationalRef": "BS-30",
    "isaRefs": [
      "ISA 500",
      "ISA 505",
      "ISA 540"
    ],
    "accountingRefs": [
      "IFRS 9",
      "IFRS for SMEs Sec. 11"
    ],
    "stage": "P4",
    "task": "T30",
    "title": "Trade and other receivables",
    "mode": "lead",
    "leadRef": "430",
    "linkedTo": null,
    "dormantByDefault": false,
    "scheduleCount": 9,
    "schedules": [
      {
        "planKey": "A05.01",
        "ref": "430.10",
        "casewareRef": "430.10",
        "internationalRef": "BS-30.1",
        "isaRefs": [
          "ISA 500",
          "ISA 505",
          "ISA 540"
        ],
        "accountingRefs": [
          "IFRS 9",
          "IFRS for SMEs Sec. 11"
        ],
        "title": "Age analysis and selections",
        "stage": "P4",
        "task": "T30",
        "paperType": "ageing-and-selection",
        "intendedUsers": [
          "preparer",
          "reviewer"
        ],
        "requiredDocuments": [
          "Year-end Debtors age analysis",
          "Debtors control GL & TB"
        ],
        "prompt": "Cast and cross-cast the ageing to the GL and TB. Test invoice dates and payment allocation. Mark material, random, overdue, credit and related-party selections.",
        "fields": [
          "Debtor code",
          "Current",
          "30 days",
          "60 days",
          "90 days",
          "120+ days",
          "Total",
          "Control account",
          "Difference",
          "Selection reason"
        ],
        "formulaRules": [
          "Total (per debtor) = Current + 30 days + 60 days + 90 days + 120+ days",
          "Difference = SUM(Total) - Control account (and reconcile Control account to TB)",
          "Non-trade separation: VAT, creditor reclassifications and non-trade balances reconciled outside trade ageing total"
        ],
        "negativeTestRule": "Import an ageing schedule whose cross-cast differs from the row Total or whose sum differs from Control account; assert Difference stays visible and blocks ageing clearance."
      },
      {
        "planKey": "A05.02",
        "ref": "430.20",
        "casewareRef": "430.20",
        "internationalRef": "BS-30.2",
        "isaRefs": [
          "ISA 500",
          "ISA 505",
          "ISA 540"
        ],
        "accountingRefs": [
          "IFRS 9",
          "IFRS for SMEs Sec. 11"
        ],
        "title": "Debtor days and trends",
        "stage": "P4",
        "task": "T30",
        "paperType": "analytical-review",
        "intendedUsers": [
          "preparer",
          "reviewer"
        ],
        "requiredDocuments": [
          "Trade debtors & credit sales (CY & PY, consistent VAT basis)",
          "Bad debt write-off & allowance history"
        ],
        "prompt": "Put receivables and credit sales on the same VAT basis. Compare days, age bands, write-offs and allowance ratios with the prior year.",
        "fields": [
          "Period",
          "Average trade balance",
          "Credit sales",
          "VAT basis",
          "Debtor days",
          "Prior days",
          "Bad debts to sales",
          "Allowance to sales",
          "Explanation"
        ],
        "formulaRules": [
          "Debtor days = IF(Credit sales == 0, null, (Average trade balance / Credit sales) * 365) (zero sales guard)",
          "Bad debts to sales % = IF(Credit sales == 0, null, Bad debts / Credit sales)",
          "Allowance to sales % = IF(Credit sales == 0, null, Allowance / Credit sales)",
          "VAT basis parity: Average trade balance and Credit sales must share the same VAT basis (both incl. or both excl. VAT)"
        ],
        "negativeTestRule": "Set Credit sales = 0 or mix VAT-inclusive debtors with VAT-exclusive sales; assert zero denominator returns null/N/A (no #DIV/0!) and mixed VAT basis triggers a validation warning."
      },
      {
        "planKey": "A05.03",
        "ref": "430.30",
        "casewareRef": "430.30",
        "internationalRef": "BS-30.3",
        "isaRefs": [
          "ISA 500",
          "ISA 505",
          "ISA 540"
        ],
        "accountingRefs": [
          "IFRS 9",
          "IFRS for SMEs Sec. 11"
        ],
        "title": "Confirmations and receipts",
        "stage": "P4",
        "task": "T30",
        "paperType": "substantive-testing",
        "intendedUsers": [
          "preparer",
          "reviewer"
        ],
        "requiredDocuments": [
          "Signed customer confirmations / control log",
          "Post-year-end bank receipts & remittance advices",
          "Sales invoices, PODs & post-YE credit notes"
        ],
        "prompt": "Track replies. For non-replies inspect invoices and delivery evidence. Allocate later cash to year-end invoices and check subsequent credit notes.",
        "fields": [
          "Debtor",
          "Invoice",
          "Balance",
          "Confirmation",
          "Reply",
          "Subsequent receipt",
          "Invoice allocation",
          "Credit note",
          "Unresolved",
          "Evidence"
        ],
        "formulaRules": [
          "Unresolved = Balance - Invoice allocation (where Invoice allocation <= Subsequent receipt and excludes post-YE invoices)",
          "Receipt allocation guard: SUM(Invoice allocation for a single Subsequent receipt) <= Subsequent receipt amount (no double-counting one receipt)"
        ],
        "negativeTestRule": "Allocate a subsequent receipt to an invoice dated after year-end or allocate the same receipt twice so total allocated exceeds the receipt; assert post-YE invoice is excluded from YE balance and duplicate over-allocation is rejected."
      },
      {
        "planKey": "A05.04",
        "ref": "430.40",
        "casewareRef": "430.40",
        "internationalRef": "BS-30.4",
        "isaRefs": [
          "ISA 500",
          "ISA 505",
          "ISA 540"
        ],
        "accountingRefs": [
          "IFRS 9",
          "IFRS for SMEs Sec. 11"
        ],
        "title": "Overdue debts and allowance",
        "stage": "P4",
        "task": "T30",
        "paperType": "substantive-testing",
        "intendedUsers": [
          "preparer",
          "reviewer"
        ],
        "requiredDocuments": [
          "Overdue debtor correspondence & legal/collection files",
          "Allowance / ECL calculation & methodology"
        ],
        "prompt": "Ask why balances remain unpaid. Inspect correspondence and collections, assess impairment evidence and reconcile the allowance movement and assumptions.",
        "fields": [
          "Debtor",
          "Age",
          "Balance",
          "VAT component",
          "Later receipts",
          "Dispute evidence",
          "Recoverable amount",
          "Client allowance",
          "Recalculated",
          "Difference"
        ],
        "formulaRules": [
          "Impairment exposure = MAX(0, Balance - VAT component - Recoverable amount - Later receipts)",
          "Difference = Client allowance - Recalculated"
        ],
        "negativeTestRule": "Leave Recoverable amount or Dispute evidence blank on an overdue balance (90+ / 120+ days) with zero Client allowance; assert Difference/allowance inadequacy remains open."
      },
      {
        "planKey": "A05.05",
        "ref": "430.50",
        "casewareRef": "430.50",
        "internationalRef": "BS-30.5",
        "isaRefs": [
          "ISA 500",
          "ISA 505",
          "ISA 540"
        ],
        "accountingRefs": [
          "IFRS 9",
          "IFRS for SMEs Sec. 11"
        ],
        "title": "Credits and related parties",
        "stage": "P4",
        "task": "T30",
        "paperType": "governance-and-evaluation",
        "intendedUsers": [
          "preparer",
          "reviewer"
        ],
        "requiredDocuments": [
          "Debtors credit-balance listing",
          "Customer deposit / unbilled work support",
          "Related-party counterparty balances"
        ],
        "prompt": "Investigate advances, overpayments and missing invoices. Match group balances to counterparties and consider separate presentation and tax follow-up.",
        "fields": [
          "Debtor",
          "Balance",
          "Credit reason",
          "Deposit or overpayment",
          "Unbilled work",
          "Related party",
          "Counterparty balance",
          "Proposed classification",
          "Note ref"
        ],
        "formulaRules": [
          "Credit balance total = SUM(ABS(Balance)) where Balance < 0",
          "Counterparty variance = Balance + Counterparty balance (for Related party rows; expects opposite signs)"
        ],
        "negativeTestRule": "Net material customer credit balances against debit trade receivables without a Proposed classification / Note ref; assert credit total remains flagged for gross presentation."
      },
      {
        "planKey": "A05.06",
        "ref": "430.60",
        "casewareRef": "430.60",
        "internationalRef": "BS-30.6",
        "isaRefs": [
          "ISA 500",
          "ISA 505",
          "ISA 540"
        ],
        "accountingRefs": [
          "IFRS 9",
          "IFRS for SMEs Sec. 11"
        ],
        "title": "Completeness and cut-off",
        "stage": "P4",
        "task": "T30",
        "paperType": "completeness-cutoff",
        "intendedUsers": [
          "preparer",
          "reviewer"
        ],
        "requiredDocuments": [
          "Pre- and post-year-end delivery notes, invoices & credit notes",
          "Debtor ledger & bank receipt cut-off dates"
        ],
        "prompt": "Trace sales and receipts into the debtor ledger. Review deliveries and credit notes on both sides of year-end for unrecorded returns and period errors.",
        "fields": [
          "Source ref",
          "Delivery date",
          "Invoice date",
          "Credit note",
          "Receipt date",
          "Amount",
          "GL period",
          "Expected period",
          "Difference"
        ],
        "formulaRules": [
          "Difference = Amount recorded in GL period vs Expected period (0 if GL period == Expected period, else Amount)",
          "Cut-off boundary check: compare Delivery date and Invoice date against reporting period end date"
        ],
        "negativeTestRule": "Place Delivery date in CY and Invoice date in PY/post-YE (or vice versa) with mismatched GL period; assert Difference flags the cut-off period error and retains both dates."
      },
      {
        "planKey": "A05.07",
        "ref": "430.70",
        "casewareRef": "430.70",
        "internationalRef": "BS-30.7",
        "isaRefs": [
          "ISA 500",
          "ISA 505",
          "ISA 540"
        ],
        "accountingRefs": [
          "IFRS 9",
          "IFRS for SMEs Sec. 11"
        ],
        "title": "Rights and security",
        "stage": "P4",
        "task": "T30",
        "paperType": "existence-and-rights",
        "intendedUsers": [
          "preparer",
          "reviewer"
        ],
        "requiredDocuments": [
          "Factoring / cession / credit facility agreements",
          "Bank confirmations"
        ],
        "prompt": "Inspect facility agreements and bank confirmations for assigned, discounted or pledged debts and assess the related disclosures.",
        "fields": [
          "Debtor group",
          "Agreement",
          "Bank confirmation",
          "Cession",
          "Security held",
          "Restriction",
          "Disclosure ref"
        ],
        "formulaRules": [
          "Ceded/pledged total = SUM(Balance) for debtor groups where Cession == 'Yes'",
          "Disclosure tie: every Cession/Restriction must reference Bank confirmation and Disclosure ref"
        ],
        "negativeTestRule": "Record a debtor cession in Bank confirmation with blank Disclosure ref or mismatched Agreement; assert rights/security check stays open."
      },
      {
        "planKey": "A05.08",
        "ref": "430.80",
        "casewareRef": "430.80",
        "internationalRef": "BS-30.8",
        "isaRefs": [
          "ISA 500",
          "ISA 505",
          "ISA 540"
        ],
        "accountingRefs": [
          "IFRS 9",
          "IFRS for SMEs Sec. 11"
        ],
        "title": "Prepayments and other balances",
        "stage": "P4",
        "task": "T30",
        "paperType": "recalculation",
        "intendedUsers": [
          "preparer",
          "reviewer"
        ],
        "requiredDocuments": [
          "Prepayment schedule",
          "Underlying supplier invoices & service contracts",
          "Non-trade receivable / VAT refund support"
        ],
        "prompt": "Recalculate the unexpired portion of payments, separate non-trade amounts and cross-reference VAT refunds to the tax reconciliation.",
        "fields": [
          "Item",
          "Invoice or contract",
          "Service start",
          "Service end",
          "Amount",
          "Unexpired portion",
          "Recalculated",
          "GL",
          "Difference",
          "AFS line"
        ],
        "formulaRules": [
          "Service days = (Service end - Service start) + 1. Post-YE days = MIN(Service days, MAX(0, Service end - reportingPeriodEnd)).",
          "Recalculated = Amount * (Post-YE days / Service days) when all dates are valid.",
          "Difference = GL - Recalculated"
        ],
        "negativeTestRule": "Enter Service end before Service start or omit Invoice/contract while leaving non-zero Difference vs GL; assert date inversion is flagged and Difference stays open."
      },
      {
        "planKey": "A05.09",
        "ref": "430.90",
        "casewareRef": "430.90",
        "internationalRef": "BS-30.9",
        "isaRefs": [
          "ISA 500",
          "ISA 505",
          "ISA 540"
        ],
        "accountingRefs": [
          "IFRS 9",
          "IFRS for SMEs Sec. 11"
        ],
        "title": "Journals and presentation",
        "stage": "P4",
        "task": "T30",
        "paperType": "presentation-and-disclosure",
        "intendedUsers": [
          "preparer",
          "reviewer",
          "engagement_leader"
        ],
        "requiredDocuments": [
          "Manual debtor journals & discount approvals",
          "Draft AFS Trade & Other Receivables note"
        ],
        "prompt": "Inspect manual adjustments and discounts for approval. Review current and non-current presentation, offsetting, credit balances and allowance disclosure.",
        "fields": [
          "Journal ref",
          "Debtor",
          "Date",
          "Adjustment",
          "Support",
          "Approval",
          "AFS note",
          "Classification",
          "Follow-up"
        ],
        "formulaRules": [
          "Net adjustment total = SUM(Adjustment) across reviewed debtor journals",
          "Classification rule: RCL entries must remain Balance Sheet to Balance Sheet (never P&L to BS)"
        ],
        "negativeTestRule": "Propose a debtor reclassification between Balance Sheet receivables and P&L bad debts as RCL, or leave Approval blank; assert RCL cross-statement rule rejects it."
      }
    ]
  },
  {
    "areaId": "A06",
    "areaKey": "payables",
    "casewareRef": "630",
    "internationalRef": "BS-60",
    "isaRefs": [
      "ISA 500",
      "ISA 505",
      "ISA 540"
    ],
    "accountingRefs": [
      "IFRS 9",
      "IAS 37",
      "IFRS for SMEs Sec. 11",
      "IFRS for SMEs Sec. 21"
    ],
    "stage": "P4",
    "task": "T31",
    "title": "Trade and other payables",
    "mode": "lead",
    "leadRef": "630",
    "linkedTo": null,
    "dormantByDefault": false,
    "scheduleCount": 8,
    "schedules": [
      {
        "planKey": "A06.01",
        "ref": "630.10",
        "casewareRef": "630.10",
        "internationalRef": "BS-60.1",
        "isaRefs": [
          "ISA 500",
          "ISA 505",
          "ISA 540"
        ],
        "accountingRefs": [
          "IFRS 9",
          "IAS 37",
          "IFRS for SMEs Sec. 11",
          "IFRS for SMEs Sec. 21"
        ],
        "title": "Creditor ageing",
        "stage": "P4",
        "task": "T31",
        "paperType": "ageing-and-selection",
        "intendedUsers": [
          "preparer",
          "reviewer"
        ],
        "requiredDocuments": [
          "Year-end Creditors age analysis",
          "Creditors control GL & TB"
        ],
        "prompt": "Cast the ageing to the control account and TB. Test invoice dates and investigate unusual changes, debit balances and missing suppliers.",
        "fields": [
          "Supplier",
          "Age band",
          "CY",
          "PY",
          "Ledger",
          "TB",
          "Difference",
          "Debit balance",
          "Explanation"
        ],
        "formulaRules": [
          "Difference = Ledger - TB (per supplier/control bucket); Movement = CY - PY",
          "Debit balance total = SUM(ABS(CY)) where CY < 0 (isolated from net creditor total for reclassification review)",
          "Payroll control separation: five payroll control balances link to A03 without double-counting"
        ],
        "negativeTestRule": "Include a supplier debit balance inside net trade payables without flagging Debit balance or Explanation, or produce Ledger != TB; assert both remain visibly open."
      },
      {
        "planKey": "A06.02",
        "ref": "630.20",
        "casewareRef": "630.20",
        "internationalRef": "BS-60.2",
        "isaRefs": [
          "ISA 500",
          "ISA 505",
          "ISA 540"
        ],
        "accountingRefs": [
          "IFRS 9",
          "IAS 37",
          "IFRS for SMEs Sec. 11",
          "IFRS for SMEs Sec. 21"
        ],
        "title": "Local supplier reconciliations",
        "stage": "P4",
        "task": "T31",
        "paperType": "substantive-testing",
        "intendedUsers": [
          "preparer",
          "reviewer"
        ],
        "requiredDocuments": [
          "Local supplier year-end statements (incl. nil/small active balances)",
          "Reconciling invoices, payments & credit notes"
        ],
        "prompt": "Reconcile statements to supplier accounts, including active suppliers with small or zero balances. Inspect support for each reconciling item.",
        "fields": [
          "Supplier",
          "Statement date",
          "Statement balance",
          "Invoices",
          "Payments",
          "Credits",
          "Adjusted balance",
          "Ledger",
          "Difference"
        ],
        "formulaRules": [
          "Adjusted balance = Statement balance + Invoices - Payments - Credits (signed reconciling bridge)",
          "Difference = Adjusted balance - Ledger",
          "Nil/small-balance rule: active suppliers with zero/small Ledger balance remain eligible for statement selection"
        ],
        "negativeTestRule": "Select an active nil-balance supplier whose statement shows unrecorded invoices; assert the supplier is selectable and non-zero Difference remains open until resolved."
      },
      {
        "planKey": "A06.03",
        "ref": "630.30",
        "casewareRef": "630.30",
        "internationalRef": "BS-60.3",
        "isaRefs": [
          "ISA 500",
          "ISA 505",
          "ISA 540"
        ],
        "accountingRefs": [
          "IFRS 9",
          "IAS 37",
          "IFRS for SMEs Sec. 11",
          "IFRS for SMEs Sec. 21"
        ],
        "title": "Foreign suppliers",
        "stage": "P4",
        "task": "T31",
        "paperType": "substantive-testing",
        "intendedUsers": [
          "preparer",
          "reviewer"
        ],
        "requiredDocuments": [
          "Foreign supplier statements / confirmations",
          "Independent closing spot FX rates"
        ],
        "prompt": "Compare foreign balances to statements or confirmations and retranslate using the supported closing rate.",
        "fields": [
          "Supplier",
          "Currency",
          "Statement",
          "Confirmation",
          "Rate source",
          "Closing rate",
          "Base currency value",
          "TB",
          "Difference"
        ],
        "formulaRules": [
          "Base currency value = Statement_or_Confirmation_foreign * Closing rate",
          "Difference = Base currency value - TB",
          "Rate guard: Closing rate > 0 and Rate source must be an independent closing spot source"
        ],
        "negativeTestRule": "Leave Rate source blank or supply Closing rate <= 0 or non-zero Difference vs TB; assert retranslation cannot clear."
      },
      {
        "planKey": "A06.04",
        "ref": "630.40",
        "casewareRef": "630.40",
        "internationalRef": "BS-60.4",
        "isaRefs": [
          "ISA 500",
          "ISA 505",
          "ISA 540"
        ],
        "accountingRefs": [
          "IFRS 9",
          "IAS 37",
          "IFRS for SMEs Sec. 11",
          "IFRS for SMEs Sec. 21"
        ],
        "title": "Related-party balances",
        "stage": "P4",
        "task": "T31",
        "paperType": "confirmation-and-facility",
        "intendedUsers": [
          "preparer",
          "reviewer"
        ],
        "requiredDocuments": [
          "Intercompany / related-party creditor confirmations",
          "FX translation rates & counterparty ledgers"
        ],
        "prompt": "Match group balances to counterparty records and reconcile timing differences before considering separate disclosure.",
        "fields": [
          "Counterparty",
          "Confirmation",
          "Currency",
          "Exchange rate",
          "Base currency value",
          "Ledger",
          "Difference",
          "Disclosure"
        ],
        "formulaRules": [
          "Base currency value = Confirmation_foreign * Exchange rate (1 if functional currency)",
          "Difference = Base currency value + Ledger (when opposite signs) or Base currency value - ABS(Ledger) per counterparty direction"
        ],
        "negativeTestRule": "Allow an unmatched difference with one group counterparty to offset against another counterparty; assert each counterparty Difference stays separate."
      },
      {
        "planKey": "A06.05",
        "ref": "630.50",
        "casewareRef": "630.50",
        "internationalRef": "BS-60.5",
        "isaRefs": [
          "ISA 500",
          "ISA 505",
          "ISA 540"
        ],
        "accountingRefs": [
          "IFRS 9",
          "IAS 37",
          "IFRS for SMEs Sec. 11",
          "IFRS for SMEs Sec. 21"
        ],
        "title": "Unrecorded liabilities",
        "stage": "P4",
        "task": "T31",
        "paperType": "completeness-cutoff",
        "intendedUsers": [
          "preparer",
          "reviewer"
        ],
        "requiredDocuments": [
          "Post-year-end bank payments (1-2 months)",
          "Unpaid supplier invoices & GRNs/service evidence"
        ],
        "prompt": "Trace later payments and unpaid invoices back to the delivery or service date. Identify pre-year-end obligations missing from the ledger.",
        "fields": [
          "Bank date",
          "Supplier",
          "Payment",
          "Invoice ref",
          "Service date",
          "Receipt date",
          "GL period",
          "Accrual",
          "Potential omission",
          "Disposition ref"
        ],
        "formulaRules": [
          "For post-year-end payments for pre-year-end receipts absent from the year-end ledger, potential omission = MAX(0, Payment - positive Accrual).",
          "Total potential omissions = SUM(Potential omission). Keep unresolved differences open until the disposition is documented."
        ],
        "negativeTestRule": "Compare a post-year-end payment for pre-year-end goods or services with the recorded accrual. A partial accrual must leave the uncovered amount open until its disposition is documented."
      },
      {
        "planKey": "A06.06",
        "ref": "630.60",
        "casewareRef": "630.60",
        "internationalRef": "BS-60.6",
        "isaRefs": [
          "ISA 500",
          "ISA 505",
          "ISA 540"
        ],
        "accountingRefs": [
          "IFRS 9",
          "IAS 37",
          "IFRS for SMEs Sec. 11",
          "IFRS for SMEs Sec. 21"
        ],
        "title": "Purchases and cut-off",
        "stage": "P4",
        "task": "T31",
        "paperType": "completeness-cutoff",
        "intendedUsers": [
          "preparer",
          "reviewer"
        ],
        "requiredDocuments": [
          "Pre- and post-year-end purchase invoices, GRNs & payment dates"
        ],
        "prompt": "Test purchases, credits and payments on both sides of year-end. Link purchase testing to cost of sales where relevant.",
        "fields": [
          "Supplier",
          "Receipt ref",
          "Invoice date",
          "Receipt date",
          "GL date",
          "Amount",
          "Expected period",
          "Difference"
        ],
        "formulaRules": [
          "Difference = IF(GL date period == Expected period, 0, Amount)",
          "Cross-check: purchase cut-off exceptions link to Cost of sales completeness (720.60) where applicable"
        ],
        "negativeTestRule": "Record a purchase invoice with Receipt date before year-end and GL date after year-end (with no accrual); assert Difference flags the cut-off error."
      },
      {
        "planKey": "A06.07",
        "ref": "630.70",
        "casewareRef": "630.70",
        "internationalRef": "BS-60.7",
        "isaRefs": [
          "ISA 500",
          "ISA 505",
          "ISA 540"
        ],
        "accountingRefs": [
          "IFRS 9",
          "IAS 37",
          "IFRS for SMEs Sec. 11",
          "IFRS for SMEs Sec. 21"
        ],
        "title": "Accruals and advances",
        "stage": "P4",
        "task": "T31",
        "paperType": "recalculation",
        "intendedUsers": [
          "preparer",
          "reviewer"
        ],
        "requiredDocuments": [
          "Accruals & deferred income schedules",
          "Underlying contracts, utility/audit fee support & post-YE settlements"
        ],
        "prompt": "Recalculate accruals and deferred income. Investigate debit balances and refer genuine prepayments to receivables.",
        "fields": [
          "Item",
          "Contract",
          "Service period",
          "Amount",
          "Recalculated",
          "GL",
          "Settlement",
          "Difference",
          "Classification"
        ],
        "formulaRules": [
          "Difference = GL - Recalculated (per accrual or advance item)",
          "Classification rule: genuine prepayments (debit balances) flagged for referral to A05 Receivables (430)"
        ],
        "negativeTestRule": "Record a debit balance in accruals without referral Classification or leave Contract/Service period blank; assert Difference/classification query stays open."
      },
      {
        "planKey": "A06.08",
        "ref": "630.80",
        "casewareRef": "630.80",
        "internationalRef": "BS-60.8",
        "isaRefs": [
          "ISA 500",
          "ISA 505",
          "ISA 540"
        ],
        "accountingRefs": [
          "IFRS 9",
          "IAS 37",
          "IFRS for SMEs Sec. 11",
          "IFRS for SMEs Sec. 21"
        ],
        "title": "Journals and disclosure",
        "stage": "P4",
        "task": "T31",
        "paperType": "presentation-and-disclosure",
        "intendedUsers": [
          "preparer",
          "reviewer",
          "engagement_leader"
        ],
        "requiredDocuments": [
          "Manual payable journals & approvals",
          "Draft AFS Trade & Other Payables note"
        ],
        "prompt": "Inspect unusual adjustments and review maturity, offsetting, separate statutory balances and the financial statement note.",
        "fields": [
          "Journal",
          "Rationale",
          "Support",
          "Approval",
          "Due date",
          "AFS line",
          "Amount",
          "Difference"
        ],
        "formulaRules": [
          "Difference = Amount (schedule total) - AFS line",
          "Journal rule: manual payable adjustments require Rationale, Support and Approval; RCL strictly same-statement"
        ],
        "negativeTestRule": "Attempt to reclassify a supplier accrual to P&L expenses using RCL or leave Approval blank; assert RCL guard rejects cross-statement move."
      }
    ]
  },
  {
    "areaId": "A07",
    "areaKey": "cash",
    "casewareRef": "420",
    "internationalRef": "BS-40",
    "isaRefs": [
      "ISA 500",
      "ISA 505"
    ],
    "accountingRefs": [
      "IAS 7",
      "IFRS for SMEs Sec. 7",
      "IFRS for SMEs Sec. 11"
    ],
    "stage": "P4",
    "task": "T32",
    "title": "Cash and cash equivalents",
    "mode": "lead",
    "leadRef": "420",
    "linkedTo": null,
    "dormantByDefault": false,
    "scheduleCount": 7,
    "schedules": [
      {
        "planKey": "A07.01",
        "ref": "420.10",
        "casewareRef": "420.10",
        "internationalRef": "BS-40.1",
        "isaRefs": [
          "ISA 500",
          "ISA 505"
        ],
        "accountingRefs": [
          "IAS 7",
          "IFRS for SMEs Sec. 7",
          "IFRS for SMEs Sec. 11"
        ],
        "title": "Bank analysis",
        "stage": "P4",
        "task": "T32",
        "paperType": "analytical-review",
        "intendedUsers": [
          "preparer",
          "reviewer"
        ],
        "requiredDocuments": [
          "Bank & petty cash TB (CY & PY)",
          "Year-end bank statements & confirmations"
        ],
        "prompt": "Compare bank and petty cash balances with prior figures and investigate movements against the cash book and independent evidence.",
        "fields": [
          "Bank account",
          "CY TB",
          "PY TB",
          "Movement",
          "Statement",
          "Confirmation",
          "Difference",
          "Explanation"
        ],
        "formulaRules": [
          "Movement = CY TB - PY TB",
          "Difference = CY TB - Confirmation (or Statement where confirmation pending)",
          "Cross-link guard: linked facility account from 620 displays on reconciliation without inflating 420 TB total"
        ],
        "negativeTestRule": "Add a linked 620 account balance into 420 CY TB total; assert duplicate addition is blocked and 420 TB total stays unchanged."
      },
      {
        "planKey": "A07.02",
        "ref": "420.20",
        "casewareRef": "420.20",
        "internationalRef": "BS-40.2",
        "isaRefs": [
          "ISA 500",
          "ISA 505"
        ],
        "accountingRefs": [
          "IAS 7",
          "IFRS for SMEs Sec. 7",
          "IFRS for SMEs Sec. 11"
        ],
        "title": "Completeness and transfers",
        "stage": "P4",
        "task": "T32",
        "paperType": "completeness-cutoff",
        "intendedUsers": [
          "preparer",
          "reviewer"
        ],
        "requiredDocuments": [
          "List of opened/active/closed bank accounts",
          "Interbank transfer schedule (5 days pre/post YE) & bank statements"
        ],
        "prompt": "Trace active and closed accounts into the ledger. Match both legs of transfers around year-end and identify missing accounts.",
        "fields": [
          "Account",
          "Status",
          "Opened or closed",
          "Confirmation",
          "Cash book",
          "Transfer ref",
          "Debit date",
          "Credit date",
          "Amount"
        ],
        "formulaRules": [
          "Interbank transfer check: Debit date period == Credit date period (both legs pre-YE or both post-YE); flag period straddling",
          "Unmatched leg count = COUNT(transfers missing either debit or credit leg)"
        ],
        "negativeTestRule": "Record an interbank transfer with Debit date after year-end and Credit date on or before year-end (or vice versa); assert the transfer straddle is flagged so cash is not double-counted."
      },
      {
        "planKey": "A07.03",
        "ref": "420.30",
        "casewareRef": "420.30",
        "internationalRef": "BS-40.3",
        "isaRefs": [
          "ISA 500",
          "ISA 505"
        ],
        "accountingRefs": [
          "IAS 7",
          "IFRS for SMEs Sec. 7",
          "IFRS for SMEs Sec. 11"
        ],
        "title": "Existence and reconciliation",
        "stage": "P4",
        "task": "T32",
        "paperType": "substantive-testing",
        "intendedUsers": [
          "preparer",
          "reviewer"
        ],
        "requiredDocuments": [
          "Direct independent bank confirmations",
          "Year-end bank reconciliations & statements",
          "Post-YE bank statements & petty cash count sheets"
        ],
        "prompt": "Obtain bank confirmations independently, reperform reconciliations and inspect subsequent clearing. Enter deposits in transit as a plus and outstanding payments as a minus. Record petty cash count evidence separately.",
        "fields": [
          "Account",
          "Confirmation",
          "Statement",
          "Outstanding items",
          "Adjusted balance",
          "GL",
          "Difference",
          "Clearing date"
        ],
        "formulaRules": [
          "Adjusted balance = Statement + Outstanding items (deposits in transit as a plus, outstanding payments as a minus)",
          "Difference = Adjusted balance - GL",
          "Evidence rule: zero Difference does not auto-clear Outstanding items; each item requires Clearing date / subsequent bank proof"
        ],
        "negativeTestRule": "Reconcile Statement + deposits in transit - outstanding payments = GL (Difference = 0) while leaving Clearing date blank on outstanding items; assert Difference is 0 yet reconciling items remain open for clearance evidence."
      },
      {
        "planKey": "A07.04",
        "ref": "420.40",
        "casewareRef": "420.40",
        "internationalRef": "BS-40.4",
        "isaRefs": [
          "ISA 500",
          "ISA 505"
        ],
        "accountingRefs": [
          "IAS 7",
          "IFRS for SMEs Sec. 7",
          "IFRS for SMEs Sec. 11"
        ],
        "title": "Rights and restrictions",
        "stage": "P4",
        "task": "T32",
        "paperType": "existence-and-rights",
        "intendedUsers": [
          "preparer",
          "reviewer"
        ],
        "requiredDocuments": [
          "Bank confirmations",
          "Facility, guarantee & pledge agreements"
        ],
        "prompt": "Compare account ownership and restrictions to bank confirmations and agreements. Review pledged deposits and rights of set-off.",
        "fields": [
          "Account",
          "Legal holder",
          "Facility",
          "Guarantee",
          "Security",
          "Restricted amount",
          "Agreement",
          "Disclosure"
        ],
        "formulaRules": [
          "Unrestricted cash = Total cash - SUM(Restricted amount)",
          "Completeness check: Legal holder != entity name OR Security/Guarantee present requires Agreement and Disclosure ref"
        ],
        "negativeTestRule": "Mark an account as restricted or pledged on bank confirmation without populating Restricted amount and Disclosure; assert rights check stays open."
      },
      {
        "planKey": "A07.05",
        "ref": "420.50",
        "casewareRef": "420.50",
        "internationalRef": "BS-40.5",
        "isaRefs": [
          "ISA 500",
          "ISA 505"
        ],
        "accountingRefs": [
          "IAS 7",
          "IFRS for SMEs Sec. 7",
          "IFRS for SMEs Sec. 11"
        ],
        "title": "Valuation",
        "stage": "P4",
        "task": "T32",
        "paperType": "recalculation",
        "intendedUsers": [
          "preparer",
          "reviewer"
        ],
        "requiredDocuments": [
          "Foreign currency bank statements",
          "Independent closing spot FX rates (central bank / market feed)"
        ],
        "prompt": "Recalculate foreign balances using a supported closing rate and trace exchange differences to the ledger.",
        "fields": [
          "Account",
          "Currency",
          "Foreign balance",
          "Rate source",
          "Closing rate",
          "Recalculated base currency",
          "TB",
          "Difference"
        ],
        "formulaRules": [
          "Recalculated base currency = Foreign balance * Closing rate",
          "Difference = TB - Recalculated base currency",
          "Rate guard: Closing rate > 0 and independent Rate source required"
        ],
        "negativeTestRule": "Enter Foreign balance with Closing rate = 0 or missing Rate source; assert recalculation fails safely and Difference remains open."
      },
      {
        "planKey": "A07.06",
        "ref": "420.60",
        "casewareRef": "420.60",
        "internationalRef": "BS-40.6",
        "isaRefs": [
          "ISA 500",
          "ISA 505"
        ],
        "accountingRefs": [
          "IAS 7",
          "IFRS for SMEs Sec. 7",
          "IFRS for SMEs Sec. 11"
        ],
        "title": "Cash journals",
        "stage": "P4",
        "task": "T32",
        "paperType": "journals-and-override",
        "intendedUsers": [
          "preparer",
          "reviewer"
        ],
        "requiredDocuments": [
          "Manual cash book / bank journals",
          "Independent bank statements & written approvals"
        ],
        "prompt": "Trace unusual manual entries to independent bank evidence and approval. Check dates and the corresponding ledger account.",
        "fields": [
          "Journal ref",
          "Date",
          "GL amount",
          "Bank ref",
          "Bank amount",
          "Approval",
          "Rationale",
          "Difference"
        ],
        "formulaRules": [
          "Difference = GL amount - Bank amount",
          "Approval check: manual cash journals require both Bank ref and Approval"
        ],
        "negativeTestRule": "Enter a manual cash journal with Approval present but Bank amount != GL amount (or Bank ref missing); assert Difference/missing bank proof blocks clearance."
      },
      {
        "planKey": "A07.07",
        "ref": "420.70",
        "casewareRef": "420.70",
        "internationalRef": "BS-40.7",
        "isaRefs": [
          "ISA 500",
          "ISA 505"
        ],
        "accountingRefs": [
          "IAS 7",
          "IFRS for SMEs Sec. 7",
          "IFRS for SMEs Sec. 11"
        ],
        "title": "Presentation",
        "stage": "P4",
        "task": "T32",
        "paperType": "presentation-and-disclosure",
        "intendedUsers": [
          "preparer",
          "reviewer",
          "engagement_leader"
        ],
        "requiredDocuments": [
          "Deposit maturity & overdraft terms",
          "Draft AFS Cash & Cash Equivalents note & Cash Flow Statement"
        ],
        "prompt": "Assess cash equivalents, restricted deposits, overdrafts and offsetting. Reconcile the financial statement note and cash flow balances.",
        "fields": [
          "Account",
          "Maturity",
          "Withdrawal terms",
          "Overdraft",
          "Restriction",
          "AFS line",
          "Amount",
          "Difference"
        ],
        "formulaRules": [
          "Difference = Amount (classified per AFS line) - TB/reconciled cash total",
          "Set-off guard: Overdrafts cannot offset positive bank balances unless legally enforceable right of set-off is evidenced"
        ],
        "negativeTestRule": "Offset a bank overdraft against a positive cash account without Restriction/set-off evidence; assert unauthorized netting is blocked."
      }
    ]
  },
  {
    "areaId": "A08",
    "areaKey": "group",
    "casewareRef": "347",
    "internationalRef": "BS-50",
    "isaRefs": [
      "ISA 505",
      "ISA 550",
      "ISA 540"
    ],
    "accountingRefs": [
      "IAS 24",
      "IAS 27",
      "IFRS 9",
      "IFRS for SMEs Sec. 9",
      "IFRS for SMEs Sec. 11",
      "IFRS for SMEs Sec. 33"
    ],
    "stage": "P5",
    "task": "T33",
    "title": "Group loans and investments",
    "mode": "lead",
    "leadRef": "347",
    "linkedTo": null,
    "dormantByDefault": false,
    "scheduleCount": 5,
    "schedules": [
      {
        "planKey": "A08.01",
        "ref": "347.10",
        "casewareRef": "347.10",
        "internationalRef": "BS-50.1",
        "isaRefs": [
          "ISA 505",
          "ISA 550",
          "ISA 540"
        ],
        "accountingRefs": [
          "IAS 24",
          "IAS 27",
          "IFRS 9",
          "IFRS for SMEs Sec. 9",
          "IFRS for SMEs Sec. 11",
          "IFRS for SMEs Sec. 33"
        ],
        "title": "Group structure",
        "stage": "P5",
        "task": "T33",
        "paperType": "governance-and-evaluation",
        "intendedUsers": [
          "preparer",
          "reviewer"
        ],
        "requiredDocuments": [
          "Share registers & constitutional documents",
          "Shareholder & voting agreements"
        ],
        "prompt": "Inspect shareholder agreements, voting arrangements and ownership records to classify the relationship.",
        "fields": [
          "Entity",
          "Share class",
          "Ownership %",
          "Votes %",
          "Agreement",
          "Control indicators",
          "Classification"
        ],
        "formulaRules": [
          "Ownership % = IF(Total issued shares == 0, null, Held shares / Total issued shares * 100) (zero denominator guard)",
          "Classification check: compare Ownership % and Votes % plus Agreement control indicators against IFRS for SMEs relationship definitions"
        ],
        "negativeTestRule": "Enter Ownership % <= 50% with Votes % > 50% (or Agreement control indicators) while classifying as unrelated; assert classification mismatch is flagged."
      },
      {
        "planKey": "A08.02",
        "ref": "347.20",
        "casewareRef": "347.20",
        "internationalRef": "BS-50.2",
        "isaRefs": [
          "ISA 505",
          "ISA 550",
          "ISA 540"
        ],
        "accountingRefs": [
          "IAS 24",
          "IAS 27",
          "IFRS 9",
          "IFRS for SMEs Sec. 9",
          "IFRS for SMEs Sec. 11",
          "IFRS for SMEs Sec. 33"
        ],
        "title": "Investment holdings",
        "stage": "P5",
        "task": "T33",
        "paperType": "roll-forward",
        "intendedUsers": [
          "preparer",
          "reviewer"
        ],
        "requiredDocuments": [
          "Share certificates & investment agreements",
          "PY AFS & CY investment movements / impairment support"
        ],
        "prompt": "Trace investments to certificates and agreements. Reconcile movements and assess recoverability.",
        "fields": [
          "Entity",
          "Certificate",
          "Opening cost",
          "Additions",
          "Disposals",
          "Impairment",
          "Closing value",
          "TB",
          "TB difference"
        ],
        "formulaRules": [
          "Closing value = Opening cost + Additions - Disposals - Impairment",
          "TB difference = Closing value - TB"
        ],
        "negativeTestRule": "Enter Closing value differing from TB balance or omit Certificate/Impairment support; assert TB difference remains visibly open."
      },
      {
        "planKey": "A08.03",
        "ref": "347.30",
        "casewareRef": "347.30",
        "internationalRef": "BS-50.3",
        "isaRefs": [
          "ISA 505",
          "ISA 550",
          "ISA 540"
        ],
        "accountingRefs": [
          "IAS 24",
          "IAS 27",
          "IFRS 9",
          "IFRS for SMEs Sec. 9",
          "IFRS for SMEs Sec. 11",
          "IFRS for SMEs Sec. 33"
        ],
        "title": "Reciprocal loan balances",
        "stage": "P5",
        "task": "T33",
        "paperType": "confirmation-and-facility",
        "intendedUsers": [
          "preparer",
          "reviewer"
        ],
        "requiredDocuments": [
          "Counterparty loan confirmations / intercompany ledgers",
          "Reconciling timing schedules"
        ],
        "prompt": "Obtain the counterparty’s ledger or confirmation independently. Match opposite signs and investigate differences.",
        "fields": [
          "Counterparty",
          "Facility",
          "Our balance",
          "Their balance",
          "Confirmation",
          "Timing items",
          "Residual"
        ],
        "formulaRules": [
          "Residual = Our balance + Their balance - Timing items (where reciprocal asset/liability carry opposite signs; calculated per Counterparty pair)",
          "No cross-party netting: unrelated counterparty balances cannot offset Residual of another pair"
        ],
        "negativeTestRule": "Enter a pair with an unresolved R-variance alongside an unrelated counterparty loan of equal opposite variance; assert Residual stays open per counterparty pair and never nets across parties."
      },
      {
        "planKey": "A08.04",
        "ref": "347.40",
        "casewareRef": "347.40",
        "internationalRef": "BS-50.4",
        "isaRefs": [
          "ISA 505",
          "ISA 550",
          "ISA 540"
        ],
        "accountingRefs": [
          "IAS 24",
          "IAS 27",
          "IFRS 9",
          "IFRS for SMEs Sec. 9",
          "IFRS for SMEs Sec. 11",
          "IFRS for SMEs Sec. 33"
        ],
        "title": "Loan movement and terms",
        "stage": "P5",
        "task": "T33",
        "paperType": "roll-forward",
        "intendedUsers": [
          "preparer",
          "reviewer"
        ],
        "requiredDocuments": [
          "Signed group loan agreements",
          "Bank proofs for advances/repayments",
          "Interest calculation support"
        ],
        "prompt": "Trace advances and settlements to bank entries and recalculate interest under the approved agreement.",
        "fields": [
          "Facility",
          "Opening",
          "Advances",
          "Interest",
          "Repayments",
          "Closing",
          "Maturity",
          "Approval"
        ],
        "formulaRules": [
          "Closing = Opening + Advances + Interest - Repayments",
          "Current vs non-current check: split by Maturity and approved Agreement terms"
        ],
        "negativeTestRule": "Record Advances or Interest without Approval or mismatch Closing vs 347.30 reciprocal balance; assert variance stays open."
      },
      {
        "planKey": "A08.05",
        "ref": "347.50",
        "casewareRef": "347.50",
        "internationalRef": "BS-50.5",
        "isaRefs": [
          "ISA 505",
          "ISA 550",
          "ISA 540"
        ],
        "accountingRefs": [
          "IAS 24",
          "IAS 27",
          "IFRS 9",
          "IFRS for SMEs Sec. 9",
          "IFRS for SMEs Sec. 11",
          "IFRS for SMEs Sec. 33"
        ],
        "title": "Intercompany transactions",
        "stage": "P5",
        "task": "T33",
        "paperType": "substantive-testing",
        "intendedUsers": [
          "preparer",
          "reviewer"
        ],
        "requiredDocuments": [
          "Intercompany charge agreements & pricing basis",
          "Board/management approvals & counterparty entries"
        ],
        "prompt": "Match both sides of each charge and inspect the pricing basis and approval before assessing the terms.",
        "fields": [
          "Party",
          "Charge",
          "Agreement",
          "Counter-entry",
          "Authority",
          "Market basis",
          "Disclosure ref"
        ],
        "formulaRules": [
          "Reciprocal check: Charge amount == Counter-entry amount (matched by Party)",
          "Terms guard: any claim of Market basis requires documented comparable support"
        ],
        "negativeTestRule": "Assert Market basis without supporting evidence or leave Counter-entry unmatched; assert transaction test remains open."
      }
    ]
  },
  {
    "areaId": "A09",
    "areaKey": "counterparty",
    "casewareRef": "348",
    "internationalRef": "BS-51",
    "isaRefs": [
      "ISA 505",
      "ISA 550",
      "ISA 540"
    ],
    "accountingRefs": [
      "IFRS 9",
      "IAS 24",
      "IFRS for SMEs Sec. 11",
      "IFRS for SMEs Sec. 33"
    ],
    "stage": "P5",
    "task": "T33",
    "title": "Counterparty loan",
    "mode": "lead",
    "leadRef": "348",
    "linkedTo": null,
    "dormantByDefault": false,
    "scheduleCount": 3,
    "schedules": [
      {
        "planKey": "A09.01",
        "ref": "348.10",
        "casewareRef": "348.10",
        "internationalRef": "BS-51.1",
        "isaRefs": [
          "ISA 505",
          "ISA 550",
          "ISA 540"
        ],
        "accountingRefs": [
          "IFRS 9",
          "IAS 24",
          "IFRS for SMEs Sec. 11",
          "IFRS for SMEs Sec. 33"
        ],
        "title": "Counterparty and direction",
        "stage": "P5",
        "task": "T33",
        "paperType": "confirmation-and-facility",
        "intendedUsers": [
          "preparer",
          "reviewer"
        ],
        "requiredDocuments": [
          "Signed counterparty loan agreement",
          "Counterparty statement / confirmation"
        ],
        "prompt": "Obtain the agreement and counterparty statement. Establish which party owes the balance before deciding where to present it.",
        "fields": [
          "Party",
          "Relationship",
          "Agreement",
          "Debit or credit",
          "Confirmation",
          "Difference"
        ],
        "formulaRules": [
          "Difference = Ledger balance (signed) - Confirmation (signed per entity role)",
          "Sign/role consistency check: debit balance requires borrower=counterparty (asset); credit balance requires lender=counterparty (liability)"
        ],
        "negativeTestRule": "Upload a confirmation naming the entity as borrower while selecting lender as entity role (or vice versa); assert conflicting roles flag an error, preserve original ledger sign, and block classification."
      },
      {
        "planKey": "A09.02",
        "ref": "348.20",
        "casewareRef": "348.20",
        "internationalRef": "BS-51.2",
        "isaRefs": [
          "ISA 505",
          "ISA 550",
          "ISA 540"
        ],
        "accountingRefs": [
          "IFRS 9",
          "IAS 24",
          "IFRS for SMEs Sec. 11",
          "IFRS for SMEs Sec. 33"
        ],
        "title": "Movement and recoverability",
        "stage": "P5",
        "task": "T33",
        "paperType": "roll-forward",
        "intendedUsers": [
          "preparer",
          "reviewer"
        ],
        "requiredDocuments": [
          "Loan GL ledger",
          "Bank proofs for advances/repayments",
          "Recoverability evidence (if asset)"
        ],
        "prompt": "Reconcile the movement to the ledger and trace repayments. Assess recoverability where an amount is due to the entity.",
        "fields": [
          "Opening",
          "Advances",
          "Repayments",
          "Interest",
          "Other",
          "Closing",
          "Ledger",
          "Variance"
        ],
        "formulaRules": [
          "Closing = Opening + Advances - Repayments + Interest + Other",
          "Variance = Closing - Ledger"
        ],
        "negativeTestRule": "Produce non-zero Variance between Closing and Ledger or omit recoverability evidence on a debit loan; assert Variance and recoverability stay open."
      },
      {
        "planKey": "A09.03",
        "ref": "348.30",
        "casewareRef": "348.30",
        "internationalRef": "BS-51.3",
        "isaRefs": [
          "ISA 505",
          "ISA 550",
          "ISA 540"
        ],
        "accountingRefs": [
          "IFRS 9",
          "IAS 24",
          "IFRS for SMEs Sec. 11",
          "IFRS for SMEs Sec. 33"
        ],
        "title": "Terms and classification",
        "stage": "P5",
        "task": "T33",
        "paperType": "presentation-and-disclosure",
        "intendedUsers": [
          "preparer",
          "reviewer",
          "engagement_leader"
        ],
        "requiredDocuments": [
          "Loan terms, maturity & security clauses",
          "TB mapping & draft AFS related-party note"
        ],
        "prompt": "Trace terms, maturity and security to the agreement. Check the trial balance mapping and related-party note.",
        "fields": [
          "Maturity",
          "Security",
          "Rate",
          "Terms",
          "Current portion",
          "AFS note",
          "Evidence"
        ],
        "formulaRules": [
          "Non-current portion = Closing - Current portion",
          "Cross-reference check: tie Current portion + Non-current portion == Closing and link to AFS note (RP.40)"
        ],
        "negativeTestRule": "Leave Maturity or Terms blank while assigning Current portion, or fail to link to related-party note; assert classification stays incomplete."
      }
    ]
  },
  {
    "areaId": "A10",
    "areaKey": "liabilities",
    "casewareRef": "550",
    "internationalRef": "BS-70",
    "isaRefs": [
      "ISA 500",
      "ISA 505",
      "ISA 540"
    ],
    "accountingRefs": [
      "IFRS 9",
      "IFRS 16",
      "IFRS for SMEs Sec. 11",
      "IFRS for SMEs Sec. 20"
    ],
    "stage": "P5",
    "task": "T33",
    "title": "Other financial liabilities and leases",
    "mode": "lead",
    "leadRef": "550",
    "linkedTo": null,
    "dormantByDefault": false,
    "scheduleCount": 6,
    "schedules": [
      {
        "planKey": "A10.01",
        "ref": "550.10",
        "casewareRef": "550.10",
        "internationalRef": "BS-70.1",
        "isaRefs": [
          "ISA 500",
          "ISA 505",
          "ISA 540"
        ],
        "accountingRefs": [
          "IFRS 9",
          "IFRS 16",
          "IFRS for SMEs Sec. 11",
          "IFRS for SMEs Sec. 20"
        ],
        "title": "Facilities and rights",
        "stage": "P5",
        "task": "T33",
        "paperType": "existence-and-rights",
        "intendedUsers": [
          "preparer",
          "reviewer"
        ],
        "requiredDocuments": [
          "Signed loan, instalment-sale & lease contracts",
          "Security & cession agreements"
        ],
        "prompt": "Inspect signed agreements and confirm the borrower, asset, security, repayment terms and any restrictions.",
        "fields": [
          "Lender",
          "Agreement",
          "Asset",
          "Principal",
          "Deposit",
          "Rate",
          "Term",
          "Security"
        ],
        "formulaRules": [
          "Facility count = COUNT(unique signed Agreement rows)",
          "Completeness check: Principal, Rate, Term and Security populated from signed Agreement"
        ],
        "negativeTestRule": "Leave Agreement or Security blank for an active facility; assert facilities/rights check remains open."
      },
      {
        "planKey": "A10.02",
        "ref": "550.20",
        "casewareRef": "550.20",
        "internationalRef": "BS-70.2",
        "isaRefs": [
          "ISA 500",
          "ISA 505",
          "ISA 540"
        ],
        "accountingRefs": [
          "IFRS 9",
          "IFRS 16",
          "IFRS for SMEs Sec. 11",
          "IFRS for SMEs Sec. 20"
        ],
        "title": "Completeness of borrowings",
        "stage": "P5",
        "task": "T33",
        "paperType": "completeness-cutoff",
        "intendedUsers": [
          "preparer",
          "reviewer"
        ],
        "requiredDocuments": [
          "Bank confirmations",
          "Finance cost GL & board minutes",
          "Post-year-end debt payment proofs"
        ],
        "prompt": "Trace bank confirmations, finance costs, minutes and subsequent payments to the facility register.",
        "fields": [
          "Source",
          "Date",
          "Lender",
          "Payment",
          "Interest entry",
          "Facility link",
          "Follow-up"
        ],
        "formulaRules": [
          "Unlinked borrowing indicator = COUNT(payments/interest entries/minutes items where Facility link is blank)"
        ],
        "negativeTestRule": "Record a subsequent loan payment or finance cost entry with no Facility link; assert completeness check flags the potential unrecorded borrowing."
      },
      {
        "planKey": "A10.03",
        "ref": "550.30",
        "casewareRef": "550.30",
        "internationalRef": "BS-70.3",
        "isaRefs": [
          "ISA 500",
          "ISA 505",
          "ISA 540"
        ],
        "accountingRefs": [
          "IFRS 9",
          "IFRS 16",
          "IFRS for SMEs Sec. 11",
          "IFRS for SMEs Sec. 20"
        ],
        "title": "Instalment sale movement",
        "stage": "P5",
        "task": "T33",
        "paperType": "roll-forward",
        "intendedUsers": [
          "preparer",
          "reviewer"
        ],
        "requiredDocuments": [
          "Lender / instalment-sale statements",
          "Amortisation schedules & TB balances"
        ],
        "prompt": "Separate charges from capital repayments. Reconcile each facility to the lender statement and trial balance.",
        "fields": [
          "Agreement",
          "Opening",
          "Advances",
          "Charges",
          "Payments",
          "Closing",
          "Lender balance",
          "Variance"
        ],
        "formulaRules": [
          "Closing = Opening + Advances + Charges - Payments (capital + charges separated)",
          "Variance = Closing - Lender balance (and reconcile Closing to TB)"
        ],
        "negativeTestRule": "Bundle finance charges into capital repayments or produce non-zero Variance vs Lender balance; assert Variance remains open."
      },
      {
        "planKey": "A10.04",
        "ref": "550.40",
        "casewareRef": "550.40",
        "internationalRef": "BS-70.4",
        "isaRefs": [
          "ISA 500",
          "ISA 505",
          "ISA 540"
        ],
        "accountingRefs": [
          "IFRS 9",
          "IFRS 16",
          "IFRS for SMEs Sec. 11",
          "IFRS for SMEs Sec. 20"
        ],
        "title": "Interest and fees",
        "stage": "P5",
        "task": "T33",
        "paperType": "recalculation",
        "intendedUsers": [
          "preparer",
          "reviewer"
        ],
        "requiredDocuments": [
          "Contractual interest rate & reset notices",
          "Day-count recalculation & fee invoices"
        ],
        "prompt": "Recalculate interest for each rate period, separating fees from contractual interest.",
        "fields": [
          "Facility",
          "Rate period",
          "Principal",
          "Rate",
          "Days",
          "Interest",
          "Fees",
          "Difference"
        ],
        "formulaRules": [
          "Expected interest = Principal * Rate * (Days / DayBasis) (guard DayBasis > 0)",
          "Difference = Recorded interest - Expected interest (separate Fees from contractual Interest)"
        ],
        "negativeTestRule": "Set Days = 0 or DayBasis = 0, or omit Fee separation resulting in non-zero Difference; assert no division error and Difference stays open."
      },
      {
        "planKey": "A10.05",
        "ref": "550.50",
        "casewareRef": "550.50",
        "internationalRef": "BS-70.5",
        "isaRefs": [
          "ISA 500",
          "ISA 505",
          "ISA 540"
        ],
        "accountingRefs": [
          "IFRS 9",
          "IFRS 16",
          "IFRS for SMEs Sec. 11",
          "IFRS for SMEs Sec. 20"
        ],
        "title": "Lease assessment",
        "stage": "P5",
        "task": "T33",
        "paperType": "governance-and-evaluation",
        "intendedUsers": [
          "preparer",
          "reviewer"
        ],
        "requiredDocuments": [
          "Signed lease agreements",
          "IFRS 16 / IFRS for SMEs Sec. 20 lease classification & amortisation schedule"
        ],
        "prompt": "Inspect the contract, assess classification under the applicable framework and compare the amortisation to recorded balances.",
        "fields": [
          "Lease",
          "Asset",
          "Start date",
          "Term",
          "Payments",
          "Classification",
          "Liability",
          "Asset ref"
        ],
        "formulaRules": [
          "Lease term = contract end - Start date; Amortised Liability = PV(Payments) + Interest - Payments made",
          "Framework check: Classification (finance vs operating) evaluated under IFRS for SMEs Section 20"
        ],
        "negativeTestRule": "Classify a lease transferring ownership or covering major economic life as operating without justification, or leave Liability vs Asset ref unreconciled; assert lease assessment stays open."
      },
      {
        "planKey": "A10.06",
        "ref": "550.60",
        "casewareRef": "550.60",
        "internationalRef": "BS-70.6",
        "isaRefs": [
          "ISA 500",
          "ISA 505",
          "ISA 540"
        ],
        "accountingRefs": [
          "IFRS 9",
          "IFRS 16",
          "IFRS for SMEs Sec. 11",
          "IFRS for SMEs Sec. 20"
        ],
        "title": "Maturities and covenants",
        "stage": "P5",
        "task": "T33",
        "paperType": "governance-and-evaluation",
        "intendedUsers": [
          "preparer",
          "reviewer",
          "engagement_leader"
        ],
        "requiredDocuments": [
          "Amortisation maturity split (<12m vs >12m)",
          "Covenant compliance evidence & AFS disclosures"
        ],
        "prompt": "Reconcile short and long portions and assess breaches, repayment terms and security disclosures.",
        "fields": [
          "Facility",
          "Due within year",
          "Long-term",
          "Total",
          "Covenant condition",
          "Headroom",
          "Disclosure"
        ],
        "formulaRules": [
          "Total = Due within year + Long-term",
          "Split variance = Confirmed closing principal - Total (must equal 0)"
        ],
        "negativeTestRule": "Enter Due within year + Long-term != confirmed closing principal; assert the unallocated difference stays visible and the facility remains unreconciled."
      }
    ]
  },
  {
    "areaId": "A11",
    "areaKey": "overdraft",
    "casewareRef": "620",
    "internationalRef": "BS-71",
    "isaRefs": [
      "ISA 505",
      "ISA 500"
    ],
    "accountingRefs": [
      "IAS 1",
      "IFRS 9",
      "IFRS for SMEs Sec. 4",
      "IFRS for SMEs Sec. 11"
    ],
    "stage": "P5",
    "task": "T33",
    "title": "Bank facility and classification",
    "mode": "lead",
    "leadRef": "620",
    "linkedTo": null,
    "dormantByDefault": false,
    "scheduleCount": 3,
    "schedules": [
      {
        "planKey": "A11.01",
        "ref": "620.10",
        "casewareRef": "620.10",
        "internationalRef": "BS-71.1",
        "isaRefs": [
          "ISA 505",
          "ISA 500"
        ],
        "accountingRefs": [
          "IAS 1",
          "IFRS 9",
          "IFRS for SMEs Sec. 4",
          "IFRS for SMEs Sec. 11"
        ],
        "title": "Facility confirmation",
        "stage": "P5",
        "task": "T33",
        "paperType": "confirmation-and-facility",
        "intendedUsers": [
          "preparer",
          "reviewer"
        ],
        "requiredDocuments": [
          "Direct bank facility confirmations",
          "Bank reconciliation link (420)"
        ],
        "prompt": "Obtain direct confirmation of each facility and trace the balance to the bank reconciliation.",
        "fields": [
          "Bank",
          "Facility",
          "Limit",
          "Drawn",
          "Available",
          "Security",
          "Confirmation ref"
        ],
        "formulaRules": [
          "Available = Limit - Drawn (if Drawn > Limit, flag excess/breach)",
          "Cross-link: Confirmation ref links to 420.30 bank reconciliation without duplicating cash totals"
        ],
        "negativeTestRule": "Record Drawn > Limit or omit Confirmation ref; assert limit breach or missing confirmation remains flagged."
      },
      {
        "planKey": "A11.02",
        "ref": "620.20",
        "casewareRef": "620.20",
        "internationalRef": "BS-71.2",
        "isaRefs": [
          "ISA 505",
          "ISA 500"
        ],
        "accountingRefs": [
          "IAS 1",
          "IFRS 9",
          "IFRS for SMEs Sec. 4",
          "IFRS for SMEs Sec. 11"
        ],
        "title": "Limit and interest",
        "stage": "P5",
        "task": "T33",
        "paperType": "recalculation",
        "intendedUsers": [
          "preparer",
          "reviewer"
        ],
        "requiredDocuments": [
          "Overdraft facility terms & rate schedules",
          "Bank statements showing interest & fees"
        ],
        "prompt": "Compare rates with facility terms and separate interest, bank fees and repayments.",
        "fields": [
          "Facility",
          "Period",
          "Daily basis",
          "Rate",
          "Interest",
          "Fees",
          "Statement ref"
        ],
        "formulaRules": [
          "Expected interest = SUM(Daily balance * Rate / Daily basis) across Period",
          "Separate Interest from Fees and compare to Statement ref"
        ],
        "negativeTestRule": "Set Daily basis <= 0 or merge bank Fees into Interest; assert denominator guard triggers and fee separation stays open."
      },
      {
        "planKey": "A11.03",
        "ref": "620.30",
        "casewareRef": "620.30",
        "internationalRef": "BS-71.3",
        "isaRefs": [
          "ISA 505",
          "ISA 500"
        ],
        "accountingRefs": [
          "IAS 1",
          "IFRS 9",
          "IFRS for SMEs Sec. 4",
          "IFRS for SMEs Sec. 11"
        ],
        "title": "Presentation review",
        "stage": "P5",
        "task": "T33",
        "paperType": "presentation-and-disclosure",
        "intendedUsers": [
          "preparer",
          "reviewer",
          "engagement_leader"
        ],
        "requiredDocuments": [
          "Book vs bank balances & reconciling items",
          "Legal right-of-set-off evidence & draft AFS line"
        ],
        "prompt": "Investigate debit balances, compare with the cash lead and assess the basis for any net presentation.",
        "fields": [
          "Account",
          "Book balance",
          "Bank balance",
          "Reconciling items",
          "Set-off evidence",
          "AFS line"
        ],
        "formulaRules": [
          "Adjusted bank = Bank balance + Reconciling items; compare Book balance to 420 cash lead",
          "Presentation guard: debit balance on facility requires explicit Set-off evidence before netting against cash"
        ],
        "negativeTestRule": "Link a facility with a debit Book balance to 420 cash lead without Set-off evidence; assert debit balance is flagged for presentation review and cash total stays unchanged."
      }
    ]
  },
  {
    "areaId": "A12",
    "areaKey": "equity",
    "casewareRef": "805",
    "internationalRef": "BS-80",
    "isaRefs": [
      "ISA 500",
      "ISA 250"
    ],
    "accountingRefs": [
      "IAS 32",
      "IAS 1",
      "IFRS for SMEs Sec. 22"
    ],
    "stage": "P5",
    "task": "T34",
    "title": "Share capital and statutory records",
    "mode": "lead",
    "leadRef": "805",
    "linkedTo": null,
    "dormantByDefault": false,
    "scheduleCount": 5,
    "schedules": [
      {
        "planKey": "A12.01",
        "ref": "805.10",
        "casewareRef": "805.10",
        "internationalRef": "BS-80.1",
        "isaRefs": [
          "ISA 500",
          "ISA 250"
        ],
        "accountingRefs": [
          "IAS 32",
          "IAS 1",
          "IFRS for SMEs Sec. 22"
        ],
        "title": "Capital by class",
        "stage": "P5",
        "task": "T34",
        "paperType": "existence-and-rights",
        "intendedUsers": [
          "preparer",
          "reviewer"
        ],
        "requiredDocuments": [
          "Constitutional documents (Charter / MOI / Articles)",
          "Share register & Trial Balance"
        ],
        "prompt": "Compare the memorandum of incorporation with the share register and investigate any excess of issued over authorised shares.",
        "fields": [
          "Class",
          "Constitution ref",
          "Authorised",
          "Issued",
          "Available",
          "Share value",
          "TB balance"
        ],
        "formulaRules": [
          "Available = Authorised - Issued (per share Class; flag error if Issued > Authorised)",
          "Tie-out: Issued * Par_or_Stated_Value == TB balance"
        ],
        "negativeTestRule": "Record Issued > Authorised shares for any Class or mismatch Share value vs TB balance; assert excess issue / TB difference stays flagged."
      },
      {
        "planKey": "A12.02",
        "ref": "805.20",
        "casewareRef": "805.20",
        "internationalRef": "BS-80.2",
        "isaRefs": [
          "ISA 500",
          "ISA 250"
        ],
        "accountingRefs": [
          "IAS 32",
          "IAS 1",
          "IFRS for SMEs Sec. 22"
        ],
        "title": "Ownership register",
        "stage": "P5",
        "task": "T34",
        "paperType": "existence-and-rights",
        "intendedUsers": [
          "preparer",
          "reviewer"
        ],
        "requiredDocuments": [
          "Share certificates",
          "Shareholder register"
        ],
        "prompt": "Inspect certificates and reconcile ownership percentages and restrictions to the register.",
        "fields": [
          "Shareholder",
          "Certificate",
          "Class",
          "Shares",
          "Ownership %",
          "Voting rights",
          "Register ref"
        ],
        "formulaRules": [
          "Class issued total = SUM(Shares) across shareholders per Class",
          "Ownership % = IF(Class_Issued == 0, null, Shares / Class_Issued * 100) (denominator guard; sum per class must equal 100%)"
        ],
        "negativeTestRule": "Leave Shareholder register Shares != Class Issued (e.g. after a share issue) or Class_Issued = 0; assert missing share quantity is flagged and Ownership % avoids division by zero."
      },
      {
        "planKey": "A12.03",
        "ref": "805.30",
        "casewareRef": "805.30",
        "internationalRef": "BS-80.3",
        "isaRefs": [
          "ISA 500",
          "ISA 250"
        ],
        "accountingRefs": [
          "IAS 32",
          "IAS 1",
          "IFRS for SMEs Sec. 22"
        ],
        "title": "Changes in capital",
        "stage": "P5",
        "task": "T34",
        "paperType": "substantive-testing",
        "intendedUsers": [
          "preparer",
          "reviewer"
        ],
        "requiredDocuments": [
          "Board/shareholder resolutions",
          "Corporate registry share filings & bank receipts"
        ],
        "prompt": "Trace changes from resolutions to filings, supporting cash movements and the share register.",
        "fields": [
          "Date",
          "Issue or buyback",
          "Resolution",
          "Shares",
          "Consideration",
          "Bank ref",
          "Posting ref"
        ],
        "formulaRules": [
          "Net share change = SUM(Issues) - SUM(Buybacks); Consideration ties to Bank ref and Posting ref"
        ],
        "negativeTestRule": "Record a share issue in Changes in capital without updating Ownership register or attaching Resolution/Bank ref; assert the register discrepancy and missing evidence stay open."
      },
      {
        "planKey": "A12.04",
        "ref": "805.40",
        "casewareRef": "805.40",
        "internationalRef": "BS-80.4",
        "isaRefs": [
          "ISA 500",
          "ISA 250"
        ],
        "accountingRefs": [
          "IAS 32",
          "IAS 1",
          "IFRS for SMEs Sec. 22"
        ],
        "title": "Officers and annual returns",
        "stage": "P5",
        "task": "T34",
        "paperType": "existence-and-rights",
        "intendedUsers": [
          "preparer",
          "reviewer"
        ],
        "requiredDocuments": [
          "Corporate registry officer register / statutory filings",
          "Annual return filings & payment receipts"
        ],
        "prompt": "Compare appointments and changes with applicable filings and inspect annual return and payment evidence.",
        "fields": [
          "Officer",
          "Role",
          "Appointment",
          "Removal",
          "Corporate registry ref",
          "Return period",
          "Receipt"
        ],
        "formulaRules": [
          "Active officers = COUNT(officers with Appointment populated and Removal blank); verify Corporate registry ref and annual Return period Receipt"
        ],
        "negativeTestRule": "Leave Corporate registry ref or annual return Receipt blank for an appointed officer/return period; assert statutory check stays open."
      },
      {
        "planKey": "A12.05",
        "ref": "805.50",
        "casewareRef": "805.50",
        "internationalRef": "BS-80.5",
        "isaRefs": [
          "ISA 500",
          "ISA 250"
        ],
        "accountingRefs": [
          "IAS 32",
          "IAS 1",
          "IFRS for SMEs Sec. 22"
        ],
        "title": "Equity disclosures",
        "stage": "P5",
        "task": "T34",
        "paperType": "presentation-and-disclosure",
        "intendedUsers": [
          "preparer",
          "reviewer",
          "engagement_leader"
        ],
        "requiredDocuments": [
          "Draft AFS Statement of Changes in Equity & Share Capital note"
        ],
        "prompt": "Cross-cast share capital by class to the statement of changes in equity and financial position.",
        "fields": [
          "Class",
          "Opening",
          "Movements",
          "Closing",
          "AFS note",
          "Difference"
        ],
        "formulaRules": [
          "Closing = Opening + Movements (per Class)",
          "Difference = Closing - AFS note (and cross-cast to SOCE and SFP)"
        ],
        "negativeTestRule": "Produce Closing != AFS note or fail to cross-cast Class totals to SOCE; assert Difference stays visible."
      }
    ]
  },
  {
    "areaId": "A13",
    "areaKey": "retained",
    "casewareRef": "810",
    "internationalRef": "BS-81",
    "isaRefs": [
      "ISA 500",
      "ISA 510"
    ],
    "accountingRefs": [
      "IAS 1",
      "IFRS for SMEs Sec. 6"
    ],
    "stage": "P5",
    "task": "T34",
    "title": "Retained income and reserves",
    "mode": "lead",
    "leadRef": "810",
    "linkedTo": null,
    "dormantByDefault": false,
    "scheduleCount": 4,
    "schedules": [
      {
        "planKey": "A13.01",
        "ref": "810.10",
        "casewareRef": "810.10",
        "internationalRef": "BS-81.1",
        "isaRefs": [
          "ISA 500",
          "ISA 510"
        ],
        "accountingRefs": [
          "IAS 1",
          "IFRS for SMEs Sec. 6"
        ],
        "title": "Retained income movement",
        "stage": "P5",
        "task": "T34",
        "paperType": "roll-forward",
        "intendedUsers": [
          "preparer",
          "reviewer"
        ],
        "requiredDocuments": [
          "Signed PY AFS",
          "Opening equity GL",
          "CY profit/loss & dividend resolutions"
        ],
        "prompt": "Check the opening amount against the final prior-year balance and trace profit and dividend closing entries separately.",
        "fields": [
          "Prior close",
          "Opening corrections",
          "Profit or loss",
          "Dividends",
          "Transfers",
          "Closing",
          "TB difference"
        ],
        "formulaRules": [
          "Computed closing = Prior close + Opening corrections + Profit or loss - Dividends + Transfers",
          "TB difference = Closing (TB) - Computed closing (preserve entered TB Closing; never post auto-balancing entry)"
        ],
        "negativeTestRule": "Enter Prior close, Profit or loss and Dividends whose computed closing differs from entered TB Closing; assert TB difference stays visible and no balancing entry is generated."
      },
      {
        "planKey": "A13.02",
        "ref": "810.20",
        "casewareRef": "810.20",
        "internationalRef": "BS-81.2",
        "isaRefs": [
          "ISA 500",
          "ISA 510"
        ],
        "accountingRefs": [
          "IAS 1",
          "IFRS for SMEs Sec. 6"
        ],
        "title": "Distributions",
        "stage": "P5",
        "task": "T34",
        "paperType": "substantive-testing",
        "intendedUsers": [
          "preparer",
          "reviewer"
        ],
        "requiredDocuments": [
          "Dividend declarations & board resolutions",
          "Shareholder split calculation, withholding tax filings & bank proofs"
        ],
        "prompt": "Inspect authorisation and recalculate the shareholder split, deductions and payments from supporting records.",
        "fields": [
          "Declaration",
          "Resolution",
          "Shareholder",
          "Gross",
          "Withholding",
          "Net",
          "Bank ref"
        ],
        "formulaRules": [
          "Net = Gross - Withholding (per Shareholder)",
          "Tie-out: SUM(Gross) == declared distribution per Resolution; SUM(Net) == Bank ref cash outflow"
        ],
        "negativeTestRule": "Record a distribution where SUM(Gross) != Resolution or Withholding/Bank ref is missing; assert distribution check remains open."
      },
      {
        "planKey": "A13.03",
        "ref": "810.30",
        "casewareRef": "810.30",
        "internationalRef": "BS-81.3",
        "isaRefs": [
          "ISA 500",
          "ISA 510"
        ],
        "accountingRefs": [
          "IAS 1",
          "IFRS for SMEs Sec. 6"
        ],
        "title": "Reserve transfers",
        "stage": "P5",
        "task": "T34",
        "paperType": "roll-forward",
        "intendedUsers": [
          "preparer",
          "reviewer"
        ],
        "requiredDocuments": [
          "Reserve transfer resolutions",
          "Constitutional / statutory restrictions & linked asset/DT schedules"
        ],
        "prompt": "Check transfer authority and restrictions and link any underlying revaluation to the asset and deferred tax schedules.",
        "fields": [
          "Reserve",
          "Restriction",
          "Opening",
          "Transfer",
          "Tax effect",
          "Closing",
          "Approval"
        ],
        "formulaRules": [
          "Closing = Opening + Transfer + Tax effect (per Reserve)",
          "Authority check: Approval and Restriction must be documented; revaluation tax effect links to 395 Deferred tax"
        ],
        "negativeTestRule": "Enter a Reserve transfer without Approval or without matching Tax effect link to Deferred tax; assert reserve check stays open."
      },
      {
        "planKey": "A13.04",
        "ref": "810.40",
        "casewareRef": "810.40",
        "internationalRef": "BS-81.4",
        "isaRefs": [
          "ISA 500",
          "ISA 510"
        ],
        "accountingRefs": [
          "IAS 1",
          "IFRS for SMEs Sec. 6"
        ],
        "title": "Direct entries and disclosures",
        "stage": "P5",
        "task": "T34",
        "paperType": "journals-and-override",
        "intendedUsers": [
          "preparer",
          "reviewer",
          "engagement_leader"
        ],
        "requiredDocuments": [
          "Direct equity journals & approvals",
          "Prior-period restatement evidence & AFS note"
        ],
        "prompt": "Investigate direct entries to equity and trace any prior-period correction to the corresponding disclosure.",
        "fields": [
          "Journal",
          "Account",
          "Reason",
          "Source",
          "Equity line",
          "Restatement ref"
        ],
        "formulaRules": [
          "Direct equity entry count = COUNT(Journal rows posted directly to equity accounts outside P&L close)",
          "Restatement check: prior-period errors require Restatement ref and Equity line disclosure"
        ],
        "negativeTestRule": "Post a direct entry to retained earnings without a Source/Reason or prior-period Restatement ref; assert direct entry review blocks closure."
      }
    ]
  },
  {
    "areaId": "A14",
    "areaKey": "taxpayable",
    "casewareRef": "695",
    "internationalRef": "TX-10",
    "isaRefs": [
      "ISA 500",
      "ISA 505",
      "ISA 250"
    ],
    "accountingRefs": [
      "IAS 12",
      "IFRS for SMEs Sec. 29"
    ],
    "stage": "P5",
    "task": "T35",
    "title": "Current tax control",
    "mode": "lead",
    "leadRef": "695",
    "linkedTo": null,
    "dormantByDefault": false,
    "scheduleCount": 3,
    "schedules": [
      {
        "planKey": "A14.01",
        "ref": "695.10",
        "casewareRef": "695.10",
        "internationalRef": "TX-10.1",
        "isaRefs": [
          "ISA 500",
          "ISA 505",
          "ISA 250"
        ],
        "accountingRefs": [
          "IAS 12",
          "IFRS for SMEs Sec. 29"
        ],
        "title": "Tax authority statement",
        "stage": "P5",
        "task": "T35",
        "paperType": "reconciliation",
        "intendedUsers": [
          "preparer",
          "reviewer"
        ],
        "requiredDocuments": [
          "Official tax authority Income Tax Statement of Account (SOA)",
          "Tax assessments & tax control GL"
        ],
        "prompt": "Compare the tax authority statement of account with the tax control account and investigate unmatched amounts.",
        "fields": [
          "Tax year",
          "Opening",
          "Assessment",
          "Payment",
          "Payment ref",
          "Refund",
          "Interest",
          "Closing",
          "GL control balance",
          "GL control ref",
          "GL difference"
        ],
        "formulaRules": [
          "Closing = Opening + Assessment - Payment - Refund + Interest (per Tax year on Tax authority SOA)",
          "GL difference = Closing - independent GL control balance. Agreement requires the GL balance and its source reference."
        ],
        "negativeTestRule": "Import the same tax payment twice from bank and Tax authority statement with identical reference; assert duplicate payment is detected, counted once, and GL difference remains accurate."
      },
      {
        "planKey": "A14.02",
        "ref": "695.20",
        "casewareRef": "695.20",
        "internationalRef": "TX-10.2",
        "isaRefs": [
          "ISA 500",
          "ISA 505",
          "ISA 250"
        ],
        "accountingRefs": [
          "IAS 12",
          "IFRS for SMEs Sec. 29"
        ],
        "title": "Provisional payments",
        "stage": "P5",
        "task": "T35",
        "paperType": "substantive-testing",
        "intendedUsers": [
          "preparer",
          "reviewer"
        ],
        "requiredDocuments": [
          "Provisional / estimated tax returns (installments)",
          "Bank payment proofs & tax authority allocations"
        ],
        "prompt": "Trace payments to returns and the bank and check the assessment year credited.",
        "fields": [
          "Period",
          "Return ref",
          "Amount due",
          "Value date",
          "Bank ref",
          "Amount paid",
          "Allocation"
        ],
        "formulaRules": [
          "Payment variance = Amount due - Amount paid (per Period)",
          "Allocation check: verify Bank ref Value date and Tax year credited"
        ],
        "negativeTestRule": "Record a provisional tax payment without Bank ref or allocated to the wrong assessment year; assert provisional payment check stays open."
      },
      {
        "planKey": "A14.03",
        "ref": "695.30",
        "casewareRef": "695.30",
        "internationalRef": "TX-10.3",
        "isaRefs": [
          "ISA 500",
          "ISA 505",
          "ISA 250"
        ],
        "accountingRefs": [
          "IAS 12",
          "IFRS for SMEs Sec. 29"
        ],
        "title": "Current tax presentation",
        "stage": "P5",
        "task": "T35",
        "paperType": "presentation-and-disclosure",
        "intendedUsers": [
          "preparer",
          "reviewer",
          "engagement_leader"
        ],
        "requiredDocuments": [
          "Tax authority SOA & disputed/unallocated item support",
          "Draft AFS current tax & Cash Flow tax paid note"
        ],
        "prompt": "Investigate debit or disputed balances and reconcile cash tax to the financial statements.",
        "fields": [
          "Tax year",
          "Control balance",
          "Assessment ref",
          "Unallocated",
          "Receivable",
          "Payable",
          "AFS note"
        ],
        "formulaRules": [
          "Net control = Payable - Receivable + Unallocated (per Tax year)",
          "Presentation check: Receivable vs Payable split matches Tax authority SOA before any AFS note reclassification"
        ],
        "negativeTestRule": "Reclassify a debit tax control balance as Payable or omit Unallocated/disputed Assessment ref; assert presentation check flags the conflict."
      }
    ]
  },
  {
    "areaId": "A15",
    "areaKey": "deferred",
    "casewareRef": "395",
    "internationalRef": "TX-20",
    "isaRefs": [
      "ISA 500",
      "ISA 540"
    ],
    "accountingRefs": [
      "IAS 12",
      "IFRS for SMEs Sec. 29"
    ],
    "stage": "P5",
    "task": "T35",
    "title": "Deferred tax",
    "mode": "lead",
    "leadRef": "395",
    "linkedTo": null,
    "dormantByDefault": false,
    "scheduleCount": 3,
    "schedules": [
      {
        "planKey": "A15.01",
        "ref": "395.10",
        "casewareRef": "395.10",
        "internationalRef": "TX-20.1",
        "isaRefs": [
          "ISA 500",
          "ISA 540"
        ],
        "accountingRefs": [
          "IAS 12",
          "IFRS for SMEs Sec. 29"
        ],
        "title": "Temporary differences",
        "stage": "P5",
        "task": "T35",
        "paperType": "recalculation",
        "intendedUsers": [
          "preparer",
          "reviewer"
        ],
        "requiredDocuments": [
          "Carrying value vs tax base schedule by asset/liability",
          "Approved statutory tax rate evidence"
        ],
        "prompt": "Compare each carrying amount with its tax base and support the rate expected on reversal.",
        "fields": [
          "Asset or liability",
          "Carrying value",
          "Tax base",
          "Difference",
          "Rate",
          "Tax effect",
          "Source"
        ],
        "formulaRules": [
          "Difference = Carrying value - Tax base (per Asset or liability)",
          "Tax effect = Difference * Rate (Rate is engagement-confirmed input, never hardcoded)"
        ],
        "negativeTestRule": "Leave Rate or Tax base Source blank or attempt to hardcode a static rate without engagement confirmation; assert temporary difference schedule remains incomplete."
      },
      {
        "planKey": "A15.02",
        "ref": "395.20",
        "casewareRef": "395.20",
        "internationalRef": "TX-20.2",
        "isaRefs": [
          "ISA 500",
          "ISA 540"
        ],
        "accountingRefs": [
          "IAS 12",
          "IFRS for SMEs Sec. 29"
        ],
        "title": "Asset recoverability",
        "stage": "P5",
        "task": "T35",
        "paperType": "governance-and-evaluation",
        "intendedUsers": [
          "preparer",
          "reviewer"
        ],
        "requiredDocuments": [
          "Assessed loss / deductible temporary difference schedule",
          "Taxable profit forecasts supporting DTA recognition"
        ],
        "prompt": "Evaluate expected utilisation against forecasts and evidence supporting recognition.",
        "fields": [
          "Loss or deduction",
          "Expiry",
          "Forecast evidence",
          "Expected use",
          "Recognised",
          "Unrecognised"
        ],
        "formulaRules": [
          "Total deductible/loss = Recognised + Unrecognised",
          "Recognition cap: Recognised <= Expected use supported by Forecast evidence"
        ],
        "negativeTestRule": "Recognise a deferred tax asset exceeding Expected use or with blank Forecast evidence; assert recoverability check flags excess DTA."
      },
      {
        "planKey": "A15.03",
        "ref": "395.30",
        "casewareRef": "395.30",
        "internationalRef": "TX-20.3",
        "isaRefs": [
          "ISA 500",
          "ISA 540"
        ],
        "accountingRefs": [
          "IAS 12",
          "IFRS for SMEs Sec. 29"
        ],
        "title": "Deferred tax movement",
        "stage": "P5",
        "task": "T35",
        "paperType": "roll-forward",
        "intendedUsers": [
          "preparer",
          "reviewer",
          "engagement_leader"
        ],
        "requiredDocuments": [
          "Opening & closing deferred tax schedule",
          "P&L vs equity movement split & draft AFS tax note"
        ],
        "prompt": "Trace movements by origin and reconcile closing assets and liabilities to the tax note.",
        "fields": [
          "Category",
          "Opening",
          "Income statement",
          "Equity",
          "Other changes",
          "Closing",
          "TB difference"
        ],
        "formulaRules": [
          "Closing = Opening + Income statement + Equity + Other changes (per Category)",
          "TB difference = Closing - TB; Unallocated movement = Total movement - (Income statement + Equity + Other changes)"
        ],
        "negativeTestRule": "Enter a total deferred tax movement where Income statement + Equity + Other changes does not equal Total movement; assert the unallocated gap is flagged without netting origins."
      }
    ]
  },
  {
    "areaId": "A16",
    "areaKey": "tax",
    "casewareRef": "795",
    "internationalRef": "TX-30",
    "isaRefs": [
      "ISA 500",
      "ISA 520",
      "ISA 540"
    ],
    "accountingRefs": [
      "IAS 12",
      "IFRS for SMEs Sec. 29"
    ],
    "stage": "P5",
    "task": "T35",
    "title": "Income tax expense",
    "mode": "lead",
    "leadRef": "795",
    "linkedTo": null,
    "dormantByDefault": false,
    "scheduleCount": 3,
    "schedules": [
      {
        "planKey": "A16.01",
        "ref": "795.10",
        "casewareRef": "795.10",
        "internationalRef": "TX-30.1",
        "isaRefs": [
          "ISA 500",
          "ISA 520",
          "ISA 540"
        ],
        "accountingRefs": [
          "IAS 12",
          "IFRS for SMEs Sec. 29"
        ],
        "title": "Current tax calculation",
        "stage": "P5",
        "task": "T35",
        "paperType": "recalculation",
        "intendedUsers": [
          "preparer",
          "reviewer"
        ],
        "requiredDocuments": [
          "Profit before tax & tax computation schedule",
          "Permanent & temporary difference support",
          "Independently verified statutory tax rate"
        ],
        "prompt": "Trace each adjustment to its source and independently verify the rate applicable to the period.",
        "fields": [
          "Profit before tax",
          "Permanent items",
          "Timing adjustments",
          "Losses",
          "Taxable profit",
          "Applicable rate",
          "Current tax"
        ],
        "formulaRules": [
          "Taxable profit = Profit before tax + Permanent items + Timing adjustments - Losses",
          "Current tax = MAX(0, Taxable profit) * Applicable rate (Applicable rate is engagement input, never hardcoded)"
        ],
        "negativeTestRule": "Leave Applicable rate unconfirmed/blank or compute negative Current tax on a tax loss without loss-utilisation support; assert computation stays open."
      },
      {
        "planKey": "A16.02",
        "ref": "795.20",
        "casewareRef": "795.20",
        "internationalRef": "TX-30.2",
        "isaRefs": [
          "ISA 500",
          "ISA 520",
          "ISA 540"
        ],
        "accountingRefs": [
          "IAS 12",
          "IFRS for SMEs Sec. 29"
        ],
        "title": "Tax expense components",
        "stage": "P5",
        "task": "T35",
        "paperType": "presentation-and-disclosure",
        "intendedUsers": [
          "preparer",
          "reviewer"
        ],
        "requiredDocuments": [
          "Current & deferred tax computations",
          "Prior-year tax assessment adjustments"
        ],
        "prompt": "Split current and deferred tax and trace prior-year overprovisions or underprovisions to assessments.",
        "fields": [
          "Component",
          "Current year",
          "Prior adjustment",
          "Computation",
          "Ledger",
          "Difference",
          "Source ref"
        ],
        "formulaRules": [
          "Computation = Current year + Prior adjustment (per Component: Current tax, Deferred tax)",
          "Difference = Computation - Ledger (preserve PY comparatives even when CY == 0)"
        ],
        "negativeTestRule": "Clear PY comparative values when CY is zero, or leave Difference != 0 between Computation and Ledger; assert PY preservation and Difference visibility."
      },
      {
        "planKey": "A16.03",
        "ref": "795.30",
        "casewareRef": "795.30",
        "internationalRef": "TX-30.3",
        "isaRefs": [
          "ISA 500",
          "ISA 520",
          "ISA 540"
        ],
        "accountingRefs": [
          "IAS 12",
          "IFRS for SMEs Sec. 29"
        ],
        "title": "Effective tax reconciliation",
        "stage": "P5",
        "task": "T35",
        "paperType": "recalculation",
        "intendedUsers": [
          "preparer",
          "reviewer",
          "engagement_leader"
        ],
        "requiredDocuments": [
          "Statutory-to-effective tax rate reconciliation",
          "Draft AFS income tax note"
        ],
        "prompt": "Reconcile tax on accounting profit to the expense components and compare both totals in the tax note.",
        "fields": [
          "Item",
          "Accounting base",
          "Tax effect",
          "Rate effect",
          "Note value",
          "Variance"
        ],
        "formulaRules": [
          "Expected tax = Profit before tax * Statutory rate; Reconciled tax = Expected tax + SUM(Rate effect)",
          "Variance = Reconciled tax - Note value",
          "Effective tax rate = IF(Profit before tax == 0, null, Note value / Profit before tax) (zero accounting profit guard)"
        ],
        "negativeTestRule": "Enter Profit before tax = 0 with non-zero tax expense; assert expense bridge agrees while Effective tax rate displays null/Unavailable with zero division errors."
      }
    ]
  },
  {
    "areaId": "A17",
    "areaKey": "vat",
    "casewareRef": "VAT",
    "internationalRef": "TX-40",
    "isaRefs": [
      "ISA 500",
      "ISA 250"
    ],
    "accountingRefs": [
      "IAS 1",
      "IFRS for SMEs Sec. 4"
    ],
    "stage": "P5",
    "task": "T36",
    "title": "Indirect tax (VAT/GST) control",
    "mode": "linked",
    "leadRef": null,
    "linkedTo": "430",
    "dormantByDefault": false,
    "scheduleCount": 4,
    "schedules": [
      {
        "planKey": "A17.01",
        "ref": "VAT.10",
        "casewareRef": "VAT.10",
        "internationalRef": "TX-40.1",
        "isaRefs": [
          "ISA 500",
          "ISA 250"
        ],
        "accountingRefs": [
          "IAS 1",
          "IFRS for SMEs Sec. 4"
        ],
        "title": "Indirect tax (VAT/GST) returns by period",
        "stage": "P5",
        "task": "T36",
        "paperType": "reconciliation",
        "intendedUsers": [
          "preparer",
          "reviewer"
        ],
        "requiredDocuments": [
          "All Tax authority Indirect tax return returns for the period",
          "Tax authority indirect tax SOA & bank payment/refund proofs"
        ],
        "prompt": "Obtain all indirect tax returns. Recalculate each return and match payments and refunds to bank entries and the tax authority statement.",
        "fields": [
          "Period",
          "Output tax",
          "Input tax",
          "Adjustments",
          "Net return",
          "Paid or refunded",
          "Date",
          "Outstanding",
          "Evidence"
        ],
        "formulaRules": [
          "Net return = Output tax - Input tax + Adjustments (per return Period)",
          "Outstanding = Net return - Paid or refunded (matches bank & Tax authority SOA)"
        ],
        "negativeTestRule": "Match a VAT return to a payment dated after year-end; assert return remains Outstanding at year-end while subsequent settlement is linked separately."
      },
      {
        "planKey": "A17.02",
        "ref": "VAT.20",
        "casewareRef": "VAT.20",
        "internationalRef": "TX-40.2",
        "isaRefs": [
          "ISA 500",
          "ISA 250"
        ],
        "accountingRefs": [
          "IAS 1",
          "IFRS for SMEs Sec. 4"
        ],
        "title": "Control account bridge",
        "stage": "P5",
        "task": "T36",
        "paperType": "reconciliation",
        "intendedUsers": [
          "preparer",
          "reviewer"
        ],
        "requiredDocuments": [
          "Indirect tax (VAT/GST) control GL (opening, movements, payments, adjustments)",
          "Outstanding period indirect tax returns"
        ],
        "prompt": "Reconcile the control account to the outstanding returns. Identify timing items and trace reversals.",
        "fields": [
          "Opening",
          "Movement",
          "Payments",
          "Adjustments",
          "Closing",
          "Return",
          "Difference",
          "Explanation"
        ],
        "formulaRules": [
          "Closing = Opening + Movement - Payments + Adjustments",
          "Difference = Closing - Return (outstanding indirect tax returns); linked from primary lead without changing TB total"
        ],
        "negativeTestRule": "Open Indirect tax (VAT/GST) control from both 430 receivables and VAT schedules with an unresolved return timing difference; assert control balance counts once in TB totals and Difference remains open."
      },
      {
        "planKey": "A17.03",
        "ref": "VAT.30",
        "casewareRef": "VAT.30",
        "internationalRef": "TX-40.3",
        "isaRefs": [
          "ISA 500",
          "ISA 250"
        ],
        "accountingRefs": [
          "IAS 1",
          "IFRS for SMEs Sec. 4"
        ],
        "title": "Output tax and turnover",
        "stage": "P5",
        "task": "T36",
        "paperType": "reconciliation",
        "intendedUsers": [
          "preparer",
          "reviewer"
        ],
        "requiredDocuments": [
          "Indirect tax output turnover schedules",
          "Turnover reconciliation (700.80) & non-revenue supply support"
        ],
        "prompt": "Link to 700.80. Explain sales differences and account for non-revenue supplies separately.",
        "fields": [
          "Period",
          "Taxable sales",
          "Other supplies",
          "Revenue",
          "Output tax",
          "Difference",
          "Reference"
        ],
        "formulaRules": [
          "Total supplies = Taxable sales + Other supplies; Expected Output tax = Taxable sales * Applicable VAT rate",
          "Difference = (Taxable sales + Other supplies - Revenue) and Output tax vs GL Output tax; linked to 700.80"
        ],
        "negativeTestRule": "Include non-revenue supplies (e.g. asset disposals) in Revenue without separating Other supplies; assert Difference flags the unexplained turnover-to-VAT variance."
      },
      {
        "planKey": "A17.04",
        "ref": "VAT.40",
        "casewareRef": "VAT.40",
        "internationalRef": "TX-40.4",
        "isaRefs": [
          "ISA 500",
          "ISA 250"
        ],
        "accountingRefs": [
          "IAS 1",
          "IFRS for SMEs Sec. 4"
        ],
        "title": "Year-end and presentation",
        "stage": "P5",
        "task": "T36",
        "paperType": "presentation-and-disclosure",
        "intendedUsers": [
          "preparer",
          "reviewer",
          "engagement_leader"
        ],
        "requiredDocuments": [
          "Year-end cut-off tax invoices/credit notes",
          "Post-YE VAT settlement & draft AFS classification"
        ],
        "prompt": "Check the period of tax invoices and credit notes around year-end and reconcile the balance to the financial statements.",
        "fields": [
          "Item",
          "Period",
          "Subsequent payment",
          "Balance",
          "Classification",
          "Note"
        ],
        "formulaRules": [
          "Year-end balance = SUM(Balance) across open VAT periods/items",
          "Presentation check: debit (receivable) vs credit (payable) Classification verified against Tax authority SOA and post-YE settlement"
        ],
        "negativeTestRule": "Classify a net VAT payable/receivable without checking post-YE cut-off invoices/credit notes; assert presentation check stays open."
      }
    ]
  },
  {
    "areaId": "A18",
    "areaKey": "finance",
    "casewareRef": "FC",
    "internationalRef": "IS-50",
    "isaRefs": [
      "ISA 500",
      "ISA 520"
    ],
    "accountingRefs": [
      "IFRS 9",
      "IFRS for SMEs Sec. 11",
      "IFRS for SMEs Sec. 25"
    ],
    "stage": "P5",
    "task": "T36",
    "title": "Finance costs",
    "mode": "linked",
    "leadRef": null,
    "linkedTo": "750.40-G",
    "dormantByDefault": false,
    "scheduleCount": 3,
    "schedules": [
      {
        "planKey": "A18.01",
        "ref": "FC.10",
        "casewareRef": "FC.10",
        "internationalRef": "IS-50.1",
        "isaRefs": [
          "ISA 500",
          "ISA 520"
        ],
        "accountingRefs": [
          "IFRS 9",
          "IFRS for SMEs Sec. 11",
          "IFRS for SMEs Sec. 25"
        ],
        "title": "Interest-bearing facilities",
        "stage": "P5",
        "task": "T36",
        "paperType": "reconciliation",
        "intendedUsers": [
          "preparer",
          "reviewer"
        ],
        "requiredDocuments": [
          "Lender, bank & lease statements (linked to A10/A11)",
          "Finance costs GL"
        ],
        "prompt": "Trace all interest-bearing facilities to lender statements and finance costs, identifying omissions.",
        "fields": [
          "Facility",
          "Loan ref",
          "Statement cost",
          "Ledger interest",
          "Fees",
          "Unmatched amount"
        ],
        "formulaRules": [
          "Unmatched amount = Statement cost - Ledger interest - Fees (per Facility)",
          "Linked view guard: interest accounts remain in 750.40-G without double-counting in P&L totals"
        ],
        "negativeTestRule": "Include a lender statement interest amount exceeding Ledger interest with blank Closing accrual; assert Unmatched amount flags the missing accrual while 750.40-G total stays unchanged."
      },
      {
        "planKey": "A18.02",
        "ref": "FC.20",
        "casewareRef": "FC.20",
        "internationalRef": "IS-50.2",
        "isaRefs": [
          "ISA 500",
          "ISA 520"
        ],
        "accountingRefs": [
          "IFRS 9",
          "IFRS for SMEs Sec. 11",
          "IFRS for SMEs Sec. 25"
        ],
        "title": "Interest recalculation",
        "stage": "P5",
        "task": "T36",
        "paperType": "recalculation",
        "intendedUsers": [
          "preparer",
          "reviewer"
        ],
        "requiredDocuments": [
          "Loan/facility rate & principal schedules",
          "Independent day-count interest recalculation"
        ],
        "prompt": "Recalculate interest by rate interval and compare it with ledger charges and related loan movements.",
        "fields": [
          "Facility",
          "Start",
          "End",
          "Principal",
          "Rate",
          "Day basis",
          "Expected",
          "Ledger interest",
          "GL difference"
        ],
        "formulaRules": [
          "Days = (End - Start) + 1; Expected = IF(Day basis <= 0, null, Principal * Rate * (Days / Day basis)) (denominator guard)",
          "GL difference = Ledger interest - Expected"
        ],
        "negativeTestRule": "Set Day basis = 0 or End < Start, or leave GL difference unexplained; assert zero denominator guard triggers cleanly and variance stays open."
      },
      {
        "planKey": "A18.03",
        "ref": "FC.30",
        "casewareRef": "FC.30",
        "internationalRef": "IS-50.3",
        "isaRefs": [
          "ISA 500",
          "ISA 520"
        ],
        "accountingRefs": [
          "IFRS 9",
          "IFRS for SMEs Sec. 11",
          "IFRS for SMEs Sec. 25"
        ],
        "title": "Accrual and presentation",
        "stage": "P5",
        "task": "T36",
        "paperType": "presentation-and-disclosure",
        "intendedUsers": [
          "preparer",
          "reviewer",
          "engagement_leader"
        ],
        "requiredDocuments": [
          "Year-end interest accrual & post-YE settlement proofs",
          "Draft AFS Finance Costs & Cash Flow interest paid lines"
        ],
        "prompt": "Check cut-off and separate interest, fees and foreign exchange movements. Trace cash interest to payments.",
        "fields": [
          "Facility",
          "Last payment",
          "Opening accrual",
          "Interest incurred",
          "Cash interest",
          "Year-end accrual",
          "Subsequent settlement",
          "AFS line"
        ],
        "formulaRules": [
          "Cash interest = Total interest incurred + Opening accrual - Closing accrual (reconciled to Subsequent settlement)",
          "Separation rule: Interest, bank Fees and FX differences mapped to distinct AFS lines"
        ],
        "negativeTestRule": "Merge FX losses or bank fees into contractual finance costs AFS line, or leave Year-end accrual unverified against Subsequent settlement; assert presentation check stays open."
      }
    ]
  },
  {
    "areaId": "A19",
    "areaKey": "otherincome",
    "casewareRef": "OI",
    "internationalRef": "IS-30",
    "isaRefs": [
      "ISA 500",
      "ISA 520"
    ],
    "accountingRefs": [
      "IFRS 15",
      "IFRS for SMEs Sec. 23"
    ],
    "stage": "P5",
    "task": "T36",
    "title": "Other income",
    "mode": "linked",
    "leadRef": null,
    "linkedTo": "700",
    "dormantByDefault": false,
    "scheduleCount": 3,
    "schedules": [
      {
        "planKey": "A19.01",
        "ref": "OI.10",
        "casewareRef": "OI.10",
        "internationalRef": "IS-30.1",
        "isaRefs": [
          "ISA 500",
          "ISA 520"
        ],
        "accountingRefs": [
          "IFRS 15",
          "IFRS for SMEs Sec. 23"
        ],
        "title": "Income classification",
        "stage": "P5",
        "task": "T36",
        "paperType": "presentation-and-disclosure",
        "intendedUsers": [
          "preparer",
          "reviewer"
        ],
        "requiredDocuments": [
          "Other income GL accounts",
          "Underlying contracts / recovery agreements"
        ],
        "prompt": "Distinguish trading income, recoveries, investment income and other receipts using source documents.",
        "fields": [
          "Source",
          "Account",
          "Description",
          "Agreement",
          "Income type",
          "Statement line"
        ],
        "formulaRules": [
          "Total by Income type = SUM(Amount) grouped by Income type (Trading / Recoveries / Investment / Other)",
          "Linked view guard: accounts tagged as Other Income remain inside 700 without inflating combined income"
        ],
        "negativeTestRule": "Link an account from 700 to Other income and attempt to add it again to combined revenue/other income; assert combined income total remains unchanged."
      },
      {
        "planKey": "A19.02",
        "ref": "OI.20",
        "casewareRef": "OI.20",
        "internationalRef": "IS-30.2",
        "isaRefs": [
          "ISA 500",
          "ISA 520"
        ],
        "accountingRefs": [
          "IFRS 15",
          "IFRS for SMEs Sec. 23"
        ],
        "title": "Receipt verification",
        "stage": "P5",
        "task": "T36",
        "paperType": "substantive-testing",
        "intendedUsers": [
          "preparer",
          "reviewer"
        ],
        "requiredDocuments": [
          "Source agreements / invoices / notices",
          "Bank receipt proofs"
        ],
        "prompt": "Inspect the agreement or source document and compare the amount and period with the posting.",
        "fields": [
          "Ledger ref",
          "Ledger amount",
          "Underlying document",
          "Entitlement date",
          "Bank ref",
          "Document amount",
          "Difference"
        ],
        "formulaRules": [
          "Difference = Ledger amount - Document amount",
          "Independent evidence rule: Underlying document amount and Entitlement date must come from source proof, never copied from GL"
        ],
        "negativeTestRule": "Copy Ledger amount into Document amount without attaching Underlying document or Bank ref; assert receipt verification cannot be marked Tested."
      },
      {
        "planKey": "A19.03",
        "ref": "OI.30",
        "casewareRef": "OI.30",
        "internationalRef": "IS-30.3",
        "isaRefs": [
          "ISA 500",
          "ISA 520"
        ],
        "accountingRefs": [
          "IFRS 15",
          "IFRS for SMEs Sec. 23"
        ],
        "title": "Completeness and cut-off",
        "stage": "P5",
        "task": "T36",
        "paperType": "completeness-cutoff",
        "intendedUsers": [
          "preparer",
          "reviewer",
          "engagement_leader"
        ],
        "requiredDocuments": [
          "Independent source entitlement records around YE",
          "Post-YE bank receipts & accrual support"
        ],
        "prompt": "Trace independent receipts and accruals into the ledger around year-end and investigate missing postings.",
        "fields": [
          "Independent source",
          "Source date",
          "Receipt",
          "Accrued amount",
          "GL date",
          "Period",
          "Difference"
        ],
        "formulaRules": [
          "Difference = GL amount - (Receipt + Accrued amount)",
          "Cut-off check: compare Entitlement/Source date against GL date and reporting Period"
        ],
        "negativeTestRule": "Link a receipt in 700 to Other income whose supporting document is dated in the next period; assert the linked schedule flags a cut-off query while parent 700 and combined totals stay unchanged."
      }
    ]
  },
  {
    "areaId": "A20",
    "areaKey": "journals",
    "casewareRef": "JM",
    "internationalRef": "CC-03",
    "isaRefs": [
      "ISA 240",
      "ISA 330"
    ],
    "accountingRefs": [
      "IAS 8",
      "IFRS for SMEs Sec. 10"
    ],
    "stage": "P6",
    "task": "T37",
    "title": "Journals and management override",
    "mode": "file-wide",
    "leadRef": null,
    "linkedTo": null,
    "dormantByDefault": false,
    "scheduleCount": 4,
    "schedules": [
      {
        "planKey": "A20.01",
        "ref": "JM.10",
        "casewareRef": "JM.10",
        "internationalRef": "CC-03.1",
        "isaRefs": [
          "ISA 240",
          "ISA 330"
        ],
        "accountingRefs": [
          "IAS 8",
          "IFRS for SMEs Sec. 10"
        ],
        "title": "Population control",
        "stage": "P6",
        "task": "T37",
        "paperType": "journals-and-override",
        "intendedUsers": [
          "preparer",
          "reviewer"
        ],
        "requiredDocuments": [
          "Complete CY General Ledger & journal listing (incl. period 13)",
          "CY Trial Balance"
        ],
        "prompt": "Reconcile posting identifiers, totals and movements account by account, including post-closing entries.",
        "fields": [
          "Source",
          "Period",
          "Posting count",
          "Debits",
          "Credits",
          "TB movement",
          "Unmatched accounts"
        ],
        "formulaRules": [
          "Net movement check (per account) = Opening + Debits - Credits - Closing == TB movement",
          "Total Debits == Total Credits across entire journal population (including post-closing entries)",
          "Unmatched accounts = COUNT(accounts where journal movement != TB movement)"
        ],
        "negativeTestRule": "Import a journal population with Total Debits != Total Credits or omitting post-closing entries causing TB movement mismatch; assert Unmatched accounts/imbalance blocks population completeness."
      },
      {
        "planKey": "A20.02",
        "ref": "JM.20",
        "casewareRef": "JM.20",
        "internationalRef": "CC-03.2",
        "isaRefs": [
          "ISA 240",
          "ISA 330"
        ],
        "accountingRefs": [
          "IAS 8",
          "IFRS for SMEs Sec. 10"
        ],
        "title": "Selection criteria",
        "stage": "P6",
        "task": "T37",
        "paperType": "journals-and-override",
        "intendedUsers": [
          "preparer",
          "reviewer"
        ],
        "requiredDocuments": [
          "Full journal population with user, timestamp & account metadata",
          "ISA 240 high-risk filter parameters"
        ],
        "prompt": "Identify unusual and material entries and provide for a separate random selection from the remaining population.",
        "fields": [
          "Journal ID",
          "User",
          "Posting time",
          "Accounts",
          "Amount",
          "Risk indicator",
          "Selection basis"
        ],
        "formulaRules": [
          "Population split = Targeted high-risk selections + Random sample from remaining population (disjoint sets)",
          "Coverage % = IF(Total_Population_Value == 0, null, Selected_Value / ABS(Total_Population_Value) * 100) (zero population guard)"
        ],
        "negativeTestRule": "Test a zero-value or negative-only journal population and duplicate a journal ID across targeted and random sets; assert denominator guard avoids #DIV/0! and duplicates are rejected."
      },
      {
        "planKey": "A20.03",
        "ref": "JM.30",
        "casewareRef": "JM.30",
        "internationalRef": "CC-03.3",
        "isaRefs": [
          "ISA 240",
          "ISA 330"
        ],
        "accountingRefs": [
          "IAS 8",
          "IFRS for SMEs Sec. 10"
        ],
        "title": "Journal evidence",
        "stage": "P6",
        "task": "T37",
        "paperType": "journals-and-override",
        "intendedUsers": [
          "preparer",
          "reviewer"
        ],
        "requiredDocuments": [
          "Selected manual journals",
          "Written management approvals & supporting source documents"
        ],
        "prompt": "Examine approvals and evidence, check both sides of the entry and assess measurement and timing.",
        "fields": [
          "Journal ID",
          "Rationale",
          "Approver",
          "Support ref",
          "Recognition",
          "Recalculated amount",
          "Correct period"
        ],
        "formulaRules": [
          "Variance = Posted Amount - Recalculated amount",
          "ISA 240 gate: Journal cannot be marked Tested unless Rationale, Approver, Support ref and Correct period are all verified"
        ],
        "negativeTestRule": "Select a balanced manual journal with Support ref attached but blank Approver; assert approval check stays open and status cannot advance to Tested."
      },
      {
        "planKey": "A20.04",
        "ref": "JM.40",
        "casewareRef": "JM.40",
        "internationalRef": "CC-03.4",
        "isaRefs": [
          "ISA 240",
          "ISA 330"
        ],
        "accountingRefs": [
          "IAS 8",
          "IFRS for SMEs Sec. 10"
        ],
        "title": "Audit adjustments",
        "stage": "P6",
        "task": "T37",
        "paperType": "journals-and-override",
        "intendedUsers": [
          "preparer",
          "reviewer",
          "engagement_leader"
        ],
        "requiredDocuments": [
          "OVR, RCL and AUD journal schedule",
          "Supporting evidence & partner/reviewer approvals"
        ],
        "prompt": "Distinguish OVR, RCL and AUD. Reserve RCL for movements within one statement and tie both legs to the source.",
        "fields": [
          "Reference",
          "Type",
          "Description",
          "Debit",
          "Credit",
          "Source",
          "Approval",
          "Posting status"
        ],
        "formulaRules": [
          "Entry balance check: Debit == Credit (per Reference)",
          "Classification enforcement: OVR (< CT, non-adjusting), RCL (strictly same-statement only, never P&L to BS), AUD (material or cross-statement)",
          "Description prefix enforcement: Description must begin with preparer initials prefix ('<INITIALS> - Being entry to ...')"
        ],
        "negativeTestRule": "Submit an unbalanced journal (Debit != Credit), a P&L-to-BS entry tagged as RCL, an OVR >= CT, or a description missing preparer prefix; assert each invalid case is rejected."
      }
    ]
  },
  {
    "areaId": "A21",
    "areaKey": "related",
    "casewareRef": "RP",
    "internationalRef": "CC-04",
    "isaRefs": [
      "ISA 550"
    ],
    "accountingRefs": [
      "IAS 24",
      "IFRS for SMEs Sec. 33"
    ],
    "stage": "P6",
    "task": "T37",
    "title": "Related parties",
    "mode": "file-wide",
    "leadRef": null,
    "linkedTo": null,
    "dormantByDefault": false,
    "scheduleCount": 4,
    "schedules": [
      {
        "planKey": "A21.01",
        "ref": "RP.10",
        "casewareRef": "RP.10",
        "internationalRef": "CC-04.1",
        "isaRefs": [
          "ISA 550"
        ],
        "accountingRefs": [
          "IAS 24",
          "IFRS for SMEs Sec. 33"
        ],
        "title": "Relationship register",
        "stage": "P6",
        "task": "T37",
        "paperType": "governance-and-evaluation",
        "intendedUsers": [
          "preparer",
          "reviewer"
        ],
        "requiredDocuments": [
          "Management related-party declarations",
          "Corporate registry directorship & shareholder registers",
          "Board minutes"
        ],
        "prompt": "Compare declarations with directorships, shareholder registers, minutes and significant ledger counterparties.",
        "fields": [
          "Party",
          "Relationship",
          "Control basis",
          "Effective dates",
          "Declaration",
          "Independent source"
        ],
        "formulaRules": [
          "Unique entity count = COUNT(distinct canonical Party identifiers)",
          "Duplicate alias check: flag matching legal/registration/tax identifiers across different Party names"
        ],
        "negativeTestRule": "Enter a related party under both a legal name and a trading alias with the same identifier; assert the register flags the duplicate identity before allowing disclosure aggregation."
      },
      {
        "planKey": "A21.02",
        "ref": "RP.20",
        "casewareRef": "RP.20",
        "internationalRef": "CC-04.2",
        "isaRefs": [
          "ISA 550"
        ],
        "accountingRefs": [
          "IAS 24",
          "IFRS for SMEs Sec. 33"
        ],
        "title": "Transaction terms",
        "stage": "P6",
        "task": "T37",
        "paperType": "governance-and-evaluation",
        "intendedUsers": [
          "preparer",
          "reviewer"
        ],
        "requiredDocuments": [
          "Related-party transaction agreements & board approvals",
          "Arm's-length comparable evidence (if claimed)"
        ],
        "prompt": "Inspect terms and approvals, including transfers without consideration. Require evidence for any claim of market terms.",
        "fields": [
          "Party",
          "Type",
          "Agreement",
          "Amount",
          "Authorisation",
          "Comparable terms",
          "Support"
        ],
        "formulaRules": [
          "Transaction total = SUM(Amount) per canonical Party and Type (including transfers at nil consideration flagged separately)",
          "Arm's-length guard: Comparable terms == 'Market' requires non-blank Support"
        ],
        "negativeTestRule": "Record a related-party transaction asserting Comparable terms with blank Support or missing Authorisation; assert transaction terms check stays open."
      },
      {
        "planKey": "A21.03",
        "ref": "RP.30",
        "casewareRef": "RP.30",
        "internationalRef": "CC-04.3",
        "isaRefs": [
          "ISA 550"
        ],
        "accountingRefs": [
          "IAS 24",
          "IFRS for SMEs Sec. 33"
        ],
        "title": "Outstanding balances",
        "stage": "P6",
        "task": "T37",
        "paperType": "governance-and-evaluation",
        "intendedUsers": [
          "preparer",
          "reviewer"
        ],
        "requiredDocuments": [
          "Counterparty balance confirmations",
          "Security/guarantee agreements & linked loan leads"
        ],
        "prompt": "Reconcile balances to counterparties, flag guarantees and link outstanding group loans to their primary lead.",
        "fields": [
          "Party",
          "Opening",
          "Transactions",
          "Settlements",
          "Closing",
          "Confirmation",
          "Security"
        ],
        "formulaRules": [
          "Closing = Opening + Transactions - Settlements (per Party)",
          "Confirmation variance = Closing - Confirmation; Guarantees/Security flagged separately from balances"
        ],
        "negativeTestRule": "Link two transactions under legal vs trading alias for the same party; assert after confirmation both link to one party and each transaction counts once in disclosure total."
      },
      {
        "planKey": "A21.04",
        "ref": "RP.40",
        "casewareRef": "RP.40",
        "internationalRef": "CC-04.4",
        "isaRefs": [
          "ISA 550"
        ],
        "accountingRefs": [
          "IAS 24",
          "IFRS for SMEs Sec. 33"
        ],
        "title": "Remuneration and disclosure",
        "stage": "P6",
        "task": "T37",
        "paperType": "presentation-and-disclosure",
        "intendedUsers": [
          "preparer",
          "reviewer",
          "engagement_leader"
        ],
        "requiredDocuments": [
          "Directors remuneration schedule (A03.06)",
          "Draft AFS related-party disclosure note"
        ],
        "prompt": "Link management compensation to payroll and compare relationships, transactions and balances with the notes.",
        "fields": [
          "Party",
          "Role",
          "Compensation",
          "Other dealings",
          "Outstanding amount",
          "AFS note"
        ],
        "formulaRules": [
          "Total compensation = SUM(Compensation) reconciled to 65.60 Directors' remuneration",
          "Disclosure tie: Party Relationships + Transactions + Outstanding balances == AFS note totals"
        ],
        "negativeTestRule": "Include directors' remuneration in RP.40 that differs from A03 (65.60) or omit an active Party from AFS note; assert variance blocks disclosure clearance."
      }
    ]
  },
  {
    "areaId": "A22",
    "areaKey": "subsequent",
    "casewareRef": "GC",
    "internationalRef": "CC-05",
    "isaRefs": [
      "ISA 560",
      "ISA 570"
    ],
    "accountingRefs": [
      "IAS 10",
      "IAS 1",
      "IFRS for SMEs Sec. 32",
      "IFRS for SMEs Sec. 3"
    ],
    "stage": "P6",
    "task": "T37",
    "title": "Subsequent events and going concern",
    "mode": "file-wide",
    "leadRef": null,
    "linkedTo": null,
    "dormantByDefault": false,
    "scheduleCount": 4,
    "schedules": [
      {
        "planKey": "A22.01",
        "ref": "SE.10",
        "casewareRef": "SE.10",
        "internationalRef": "CC-05.1",
        "isaRefs": [
          "ISA 560",
          "ISA 570"
        ],
        "accountingRefs": [
          "IAS 10",
          "IAS 1",
          "IFRS for SMEs Sec. 32",
          "IFRS for SMEs Sec. 3"
        ],
        "title": "Events register",
        "stage": "P6",
        "task": "T37",
        "paperType": "governance-and-evaluation",
        "intendedUsers": [
          "preparer",
          "reviewer"
        ],
        "requiredDocuments": [
          "Post-year-end board/management minutes",
          "Post-YE management accounts & bank statements",
          "Legal/correspondence files"
        ],
        "prompt": "Review minutes, bank statements, management accounts and correspondence from year-end to the report date.",
        "fields": [
          "Source",
          "Date reviewed",
          "Event date",
          "Event",
          "Year-end condition",
          "Amount",
          "Evidence"
        ],
        "formulaRules": [
          "Review window check: Event date >= reportingPeriodEnd AND Date reviewed >= Event date (covering through report date)",
          "Open event count = COUNT(events with blank Assessment or Evidence)"
        ],
        "negativeTestRule": "Log a post-year-end event with Date reviewed earlier than report date or blank Year-end condition; assert review completeness stays open."
      },
      {
        "planKey": "A22.02",
        "ref": "SE.20",
        "casewareRef": "SE.20",
        "internationalRef": "CC-05.2",
        "isaRefs": [
          "ISA 560",
          "ISA 570"
        ],
        "accountingRefs": [
          "IAS 10",
          "IAS 1",
          "IFRS for SMEs Sec. 32",
          "IFRS for SMEs Sec. 3"
        ],
        "title": "Adjustment or disclosure",
        "stage": "P6",
        "task": "T37",
        "paperType": "governance-and-evaluation",
        "intendedUsers": [
          "preparer",
          "reviewer",
          "engagement_leader"
        ],
        "requiredDocuments": [
          "Identified post-YE event evidence",
          "Year-end condition assessment & proposed journal/note ref"
        ],
        "prompt": "Determine whether each event provides evidence of a year-end condition or requires separate disclosure.",
        "fields": [
          "Event",
          "Conditions at year-end",
          "Assessment",
          "Financial effect",
          "Journal ref",
          "Note ref"
        ],
        "formulaRules": [
          "Adjusting total = SUM(Financial effect) where Assessment == 'Adjusting' (requires Journal ref)",
          "Non-adjusting disclosure count = COUNT(events where Assessment == 'Non-adjusting' with required Note ref)"
        ],
        "negativeTestRule": "Record a subsequent event without selecting Adjusting vs Non-adjusting Assessment (or Adjusting without Journal ref); assert event stays open and blocks completion."
      },
      {
        "planKey": "A22.03",
        "ref": "SE.30",
        "casewareRef": "SE.30",
        "internationalRef": "CC-05.3",
        "isaRefs": [
          "ISA 560",
          "ISA 570"
        ],
        "accountingRefs": [
          "IAS 10",
          "IAS 1",
          "IFRS for SMEs Sec. 32",
          "IFRS for SMEs Sec. 3"
        ],
        "title": "Cash flow and sensitivities",
        "stage": "P6",
        "task": "T37",
        "paperType": "governance-and-evaluation",
        "intendedUsers": [
          "preparer",
          "reviewer"
        ],
        "requiredDocuments": [
          "12-month cash flow forecast from AFS approval date",
          "Post-YE actuals & downside sensitivity inputs"
        ],
        "prompt": "Challenge forecast assumptions using actual results, funding terms and sensitivity to plausible adverse changes.",
        "fields": [
          "Period",
          "Opening cash",
          "Inflows",
          "Outflows",
          "Funding",
          "Headroom",
          "Downside case"
        ],
        "formulaRules": [
          "Closing cash (Headroom) = Opening cash + Inflows - Outflows + Funding (per Period)",
          "Minimum headroom = MIN(Headroom) across forecast horizon; Downside case preserved separately from base case"
        ],
        "negativeTestRule": "Delay an expected funding receipt past a cash outflow period in Downside case; assert negative Headroom / funding shortfall is flagged in that period while base forecast remains intact."
      },
      {
        "planKey": "A22.04",
        "ref": "SE.40",
        "casewareRef": "SE.40",
        "internationalRef": "CC-05.4",
        "isaRefs": [
          "ISA 560",
          "ISA 570"
        ],
        "accountingRefs": [
          "IAS 10",
          "IAS 1",
          "IFRS for SMEs Sec. 32",
          "IFRS for SMEs Sec. 3"
        ],
        "title": "Funding and commitments",
        "stage": "P6",
        "task": "T37",
        "paperType": "governance-and-evaluation",
        "intendedUsers": [
          "preparer",
          "reviewer",
          "engagement_leader"
        ],
        "requiredDocuments": [
          "Financing facility renewals, covenants & letters of support",
          "Draft AFS going concern disclosure"
        ],
        "prompt": "Inspect financing commitments, renewals and support arrangements and evaluate their effect on liquidity.",
        "fields": [
          "Facility",
          "Expiry",
          "Covenant",
          "Available funding",
          "Support evidence",
          "Management response"
        ],
        "formulaRules": [
          "Net available funding = SUM(Available funding) for facilities with Expiry > forecastHorizon and zero Covenant breaches",
          "Support check: letters of support / renewals require Support evidence before reliance"
        ],
        "negativeTestRule": "Rely on a facility expiring within 12 months or a letter of support with blank Support evidence; assert liquidity reliance is blocked."
      }
    ]
  },
  {
    "areaId": "A23",
    "areaKey": "inventory",
    "casewareRef": "INV",
    "internationalRef": "BS-20",
    "isaRefs": [
      "ISA 501",
      "ISA 500",
      "ISA 540"
    ],
    "accountingRefs": [
      "IAS 2",
      "IFRS for SMEs Sec. 13"
    ],
    "stage": "P6",
    "task": "T38",
    "title": "Inventory",
    "mode": "template",
    "leadRef": null,
    "linkedTo": null,
    "dormantByDefault": true,
    "scheduleCount": 8,
    "schedules": [
      {
        "planKey": "A23.01",
        "ref": "INV.10",
        "casewareRef": "INV.10",
        "internationalRef": "BS-20.1",
        "isaRefs": [
          "ISA 501",
          "ISA 500",
          "ISA 540"
        ],
        "accountingRefs": [
          "IAS 2",
          "IFRS for SMEs Sec. 13"
        ],
        "title": "Inventory analysis",
        "stage": "P6",
        "task": "T38",
        "paperType": "analytical-review",
        "intendedUsers": [
          "preparer",
          "reviewer"
        ],
        "requiredDocuments": [
          "Priced year-end inventory valuation listing",
          "Inventory & Cost of Sales GL/TB (CY & PY)"
        ],
        "prompt": "Tie the priced inventory listing to the GL and TB. Compare inventory days by class with the prior year and explain changes.",
        "fields": [
          "Class",
          "Opening",
          "Closing",
          "Cost of sales",
          "Inventory days",
          "PY days",
          "Listing",
          "TB",
          "Difference"
        ],
        "formulaRules": [
          "TB tie-out: Difference = Listing - TB (by inventory Class)",
          "Inventory days = IF(Cost of sales == 0, null, (Closing / Cost of sales) * 365) (zero Cost of sales denominator guard)",
          "Dormant guard: while template inactive, creates zero-value leads = false and zero completion blockers"
        ],
        "negativeTestRule": "Test with Cost of sales = 0 or Listing != TB when active, and verify when dormant that zero completion blockers are raised; assert no #DIV/0! and Difference stays visible."
      },
      {
        "planKey": "A23.02",
        "ref": "INV.20",
        "casewareRef": "INV.20",
        "internationalRef": "BS-20.2",
        "isaRefs": [
          "ISA 501",
          "ISA 500",
          "ISA 540"
        ],
        "accountingRefs": [
          "IAS 2",
          "IFRS for SMEs Sec. 13"
        ],
        "title": "Count attendance",
        "stage": "P6",
        "task": "T38",
        "paperType": "existence-and-rights",
        "intendedUsers": [
          "preparer",
          "reviewer"
        ],
        "requiredDocuments": [
          "Written stocktake instructions & count sheet sequence log",
          "Stocktake attendance notes & last GRN/dispatch refs"
        ],
        "prompt": "Record locations, count controls, sheet sequence and movements. Identify off-site stock, goods held for others and damaged items.",
        "fields": [
          "Site",
          "Date",
          "Count team",
          "Instructions",
          "Sheet sequence",
          "Last receipt",
          "Last dispatch",
          "Movements",
          "Condition"
        ],
        "formulaRules": [
          "Sheet sequence check: missing or duplicate Sheet sequence numbers flagged separately",
          "Third-party / damaged stock excluded from owned salable count until adjusted"
        ],
        "negativeTestRule": "Record a gap in Sheet sequence or fail to segregate third-party stock held on site; assert count attendance flags the control deficiency."
      },
      {
        "planKey": "A23.03",
        "ref": "INV.30",
        "casewareRef": "INV.30",
        "internationalRef": "BS-20.3",
        "isaRefs": [
          "ISA 501",
          "ISA 500",
          "ISA 540"
        ],
        "accountingRefs": [
          "IAS 2",
          "IFRS for SMEs Sec. 13"
        ],
        "title": "Existence and completeness",
        "stage": "P6",
        "task": "T38",
        "paperType": "existence-and-rights",
        "intendedUsers": [
          "preparer",
          "reviewer"
        ],
        "requiredDocuments": [
          "Independent floor-to-sheet & sheet-to-floor test counts",
          "Final priced inventory listing"
        ],
        "prompt": "Test both floor to sheet and sheet to floor. Resolve count differences on the day and trace selections to the final valuation listing.",
        "fields": [
          "Direction",
          "Site",
          "Stock code",
          "Unit",
          "Client count",
          "Auditor count",
          "Variance",
          "Recount",
          "Explanation",
          "Final listing"
        ],
        "formulaRules": [
          "Variance = Auditor count - Client count (per Stock code)",
          "Bidirectional tracking: Floor-to-Sheet and Sheet-to-Floor directions tracked independently"
        ],
        "negativeTestRule": "Enter a counted floor item absent from Final listing and a listed item absent from count records; assert both directions report their separate missing item and follow-up status."
      },
      {
        "planKey": "A23.04",
        "ref": "INV.40",
        "casewareRef": "INV.40",
        "internationalRef": "BS-20.4",
        "isaRefs": [
          "ISA 501",
          "ISA 500",
          "ISA 540"
        ],
        "accountingRefs": [
          "IAS 2",
          "IFRS for SMEs Sec. 13"
        ],
        "title": "Cut-off and count roll-forward",
        "stage": "P6",
        "task": "T38",
        "paperType": "completeness-cutoff",
        "intendedUsers": [
          "preparer",
          "reviewer"
        ],
        "requiredDocuments": [
          "Pre- and post-year-end GRNs & dispatch notes",
          "Count-date to year-end roll-forward records (if applicable)"
        ],
        "prompt": "Test receipts and dispatches around year-end. Reconcile intervening purchases and sales if the count date differs from year-end.",
        "fields": [
          "Stock code",
          "Count date",
          "Receipt ref",
          "Dispatch ref",
          "Movement date",
          "Units",
          "GL period",
          "Year-end quantity",
          "Difference"
        ],
        "formulaRules": [
          "Year-end quantity = Count_Quantity + Post_Count_Receipts - Post_Count_Dispatches (adjusted for pre/post YE cut-off)",
          "Difference = Year-end quantity - Final_Listing_Quantity"
        ],
        "negativeTestRule": "Record a receipt or dispatch around year-end with mismatched GL period vs Movement date; assert Difference flags the cut-off/roll-forward error."
      },
      {
        "planKey": "A23.05",
        "ref": "INV.50",
        "casewareRef": "INV.50",
        "internationalRef": "BS-20.5",
        "isaRefs": [
          "ISA 501",
          "ISA 500",
          "ISA 540"
        ],
        "accountingRefs": [
          "IAS 2",
          "IFRS for SMEs Sec. 13"
        ],
        "title": "Cost and conversion",
        "stage": "P6",
        "task": "T38",
        "paperType": "substantive-testing",
        "intendedUsers": [
          "preparer",
          "reviewer"
        ],
        "requiredDocuments": [
          "Recent supplier tax invoices & landed cost records",
          "Production/conversion cost allocation schedules"
        ],
        "prompt": "Recalculate raw material and finished goods costs for counted items. Check the cost formula and allocation of conversion costs.",
        "fields": [
          "Stock code",
          "Method",
          "Invoice",
          "Unit cost",
          "Freight",
          "Discount",
          "Labour",
          "Overhead",
          "Recalculated cost",
          "Difference"
        ],
        "formulaRules": [
          "Recalculated cost = Unit cost + Freight - Discount + Labour + Overhead (per Stock code & Cost formula)",
          "Difference = Client_Listing_Unit_Cost - Recalculated cost"
        ],
        "negativeTestRule": "Include abnormal waste/idle overhead or omit trade Discount in unit cost causing non-zero Difference; assert cost variance remains open."
      },
      {
        "planKey": "A23.06",
        "ref": "INV.60",
        "casewareRef": "INV.60",
        "internationalRef": "BS-20.6",
        "isaRefs": [
          "ISA 501",
          "ISA 500",
          "ISA 540"
        ],
        "accountingRefs": [
          "IAS 2",
          "IFRS for SMEs Sec. 13"
        ],
        "title": "Net realisable value",
        "stage": "P6",
        "task": "T38",
        "paperType": "substantive-testing",
        "intendedUsers": [
          "preparer",
          "reviewer"
        ],
        "requiredDocuments": [
          "Post-year-end sales invoices",
          "Slow-moving / damaged stock ageing & write-down schedule"
        ],
        "prompt": "Compare unit cost with selling price less costs to complete and sell. Review damaged, obsolete and slow-moving items.",
        "fields": [
          "Stock code",
          "Age",
          "Condition",
          "Unit cost",
          "Quantity",
          "Selling price",
          "Completion costs",
          "Selling costs",
          "NRV",
          "Write-down",
          "Difference"
        ],
        "formulaRules": [
          "NRV = Selling price - Completion costs - Selling costs (per Stock code)",
          "Write-down = MAX(0, Unit cost - NRV) * Quantity",
          "Difference = Client_Write_Down - Write-down"
        ],
        "negativeTestRule": "Enter Selling price - Completion costs - Selling costs < Unit cost with Client write-down = 0; assert required Write-down and Difference are flagged."
      },
      {
        "planKey": "A23.07",
        "ref": "INV.70",
        "casewareRef": "INV.70",
        "internationalRef": "BS-20.7",
        "isaRefs": [
          "ISA 501",
          "ISA 500",
          "ISA 540"
        ],
        "accountingRefs": [
          "IAS 2",
          "IFRS for SMEs Sec. 13"
        ],
        "title": "Ownership and goods in transit",
        "stage": "P6",
        "task": "T38",
        "paperType": "completeness-cutoff",
        "intendedUsers": [
          "preparer",
          "reviewer"
        ],
        "requiredDocuments": [
          "Shipping terms (FOB/CIF) & bills of lading",
          "Third-party warehouse confirmations"
        ],
        "prompt": "Inspect shipping terms and transfer documents. Confirm stock held elsewhere and exclude goods belonging to others.",
        "fields": [
          "Shipment",
          "Supplier",
          "Delivery terms",
          "Transfer date",
          "Location",
          "Third-party confirmation",
          "Amount",
          "Period"
        ],
        "formulaRules": [
          "Goods-in-transit inclusion check: include only where Delivery terms transfer risks/rewards on or before reportingPeriodEnd",
          "Third-party stock total = SUM(Amount) confirmed at third-party locations"
        ],
        "negativeTestRule": "Include FOB-destination shipment in transit after year-end or exclude confirmed off-site stock without Third-party confirmation; assert ownership/period exception stays open."
      },
      {
        "planKey": "A23.08",
        "ref": "INV.80",
        "casewareRef": "INV.80",
        "internationalRef": "BS-20.8",
        "isaRefs": [
          "ISA 501",
          "ISA 500",
          "ISA 540"
        ],
        "accountingRefs": [
          "IAS 2",
          "IFRS for SMEs Sec. 13"
        ],
        "title": "Journals and presentation",
        "stage": "P6",
        "task": "T38",
        "paperType": "presentation-and-disclosure",
        "intendedUsers": [
          "preparer",
          "reviewer",
          "engagement_leader"
        ],
        "requiredDocuments": [
          "Inventory adjustment journals & approvals",
          "Draft AFS Inventory note & pledge disclosures"
        ],
        "prompt": "Inspect stock adjustments and write-downs. Compare categories, accounting policies and security disclosures to the financial statements.",
        "fields": [
          "Class",
          "Journal",
          "Amount",
          "Support",
          "Approval",
          "Pledge",
          "AFS note",
          "Difference"
        ],
        "formulaRules": [
          "Difference = Valuation_Listing_Total - AFS note (by inventory Class)",
          "Disclosure check: cost formula, write-downs recognised and Pledge/security disclosed"
        ],
        "negativeTestRule": "Record an inventory write-down Journal without Approval or omit Pledge disclosure; assert presentation check blocks clearance."
      }
    ]
  },
  {
    "areaId": "A24",
    "areaKey": "property",
    "casewareRef": "IP",
    "internationalRef": "BS-12",
    "isaRefs": [
      "ISA 500",
      "ISA 540",
      "ISA 620"
    ],
    "accountingRefs": [
      "IAS 40",
      "IFRS for SMEs Sec. 16"
    ],
    "stage": "P6",
    "task": "T38",
    "title": "Investment property",
    "mode": "template",
    "leadRef": null,
    "linkedTo": null,
    "dormantByDefault": true,
    "scheduleCount": 5,
    "schedules": [
      {
        "planKey": "A24.01",
        "ref": "IP.10",
        "casewareRef": "IP.10",
        "internationalRef": "BS-12.1",
        "isaRefs": [
          "ISA 500",
          "ISA 540",
          "ISA 620"
        ],
        "accountingRefs": [
          "IAS 40",
          "IFRS for SMEs Sec. 16"
        ],
        "title": "Ownership and use",
        "stage": "P6",
        "task": "T38",
        "paperType": "existence-and-rights",
        "intendedUsers": [
          "preparer",
          "reviewer"
        ],
        "requiredDocuments": [
          "Property title deeds",
          "Tenant lease agreements & occupancy records"
        ],
        "prompt": "Inspect deeds and tenancy agreements. Identify owner occupation, mixed use and evidence of changes in use.",
        "fields": [
          "Property",
          "Title deed",
          "Occupant",
          "Lease dates",
          "Use",
          "Restrictions"
        ],
        "formulaRules": [
          "Classification test: owner-occupied portion vs investment property portion evaluated under IFRS for SMEs Section 16",
          "Completeness: Title deed and Lease dates populated per Property"
        ],
        "negativeTestRule": "Record an owner-occupied property as investment property without mixed-use split or Title deed support; assert ownership/use check stays open."
      },
      {
        "planKey": "A24.02",
        "ref": "IP.20",
        "casewareRef": "IP.20",
        "internationalRef": "BS-12.2",
        "isaRefs": [
          "ISA 500",
          "ISA 540",
          "ISA 620"
        ],
        "accountingRefs": [
          "IAS 40",
          "IFRS for SMEs Sec. 16"
        ],
        "title": "Property movement without depreciation",
        "stage": "P6",
        "task": "T38",
        "paperType": "roll-forward",
        "intendedUsers": [
          "preparer",
          "reviewer"
        ],
        "requiredDocuments": [
          "Investment property register (fair-value / cost without depn)",
          "Purchase/disposal contracts & TB"
        ],
        "prompt": "Trace purchases and disposals and reconcile movements to the register and trial balance where depreciation does not apply.",
        "fields": [
          "Property",
          "Opening value",
          "Additions",
          "Transfers",
          "Disposals",
          "Value change",
          "Closing value",
          "TB difference"
        ],
        "formulaRules": [
          "Closing value = Opening value + Additions + Transfers - Disposals + Value change (fair value model, no depreciation)",
          "TB difference = Closing value - TB",
          "Policy exclusivity: property active in IP.20 cannot simultaneously appear in IP.30"
        ],
        "negativeTestRule": "Attempt to include the same Property in both IP.20 (no depreciation) and IP.30 (with depreciation); assert duplicate property across policy variants is blocked and single basis retained."
      },
      {
        "planKey": "A24.03",
        "ref": "IP.30",
        "casewareRef": "IP.30",
        "internationalRef": "BS-12.3",
        "isaRefs": [
          "ISA 500",
          "ISA 540",
          "ISA 620"
        ],
        "accountingRefs": [
          "IAS 40",
          "IFRS for SMEs Sec. 16"
        ],
        "title": "Property movement with depreciation",
        "stage": "P6",
        "task": "T38",
        "paperType": "roll-forward",
        "intendedUsers": [
          "preparer",
          "reviewer"
        ],
        "requiredDocuments": [
          "Investment property register (cost with depreciation)",
          "Commissioning dates, useful lives & impairment support"
        ],
        "prompt": "Where depreciation applies, recalculate it from the date available for use and reconcile the charge and carrying value.",
        "fields": [
          "Property",
          "Cost",
          "Residual value",
          "Useful life",
          "In-use date",
          "Charge",
          "Impairment",
          "Closing value"
        ],
        "formulaRules": [
          "Depreciable base = MAX(0, Cost - Residual value)",
          "Charge = IF(Useful life <= 0, null, (Depreciable base / Useful life) * (Active_Months / 12)) (zero useful-life guard)",
          "Closing value = Cost - Accum_Dep_Open - Charge - Impairment; mutually exclusive with IP.20 per Property"
        ],
        "negativeTestRule": "Include the same Property in IP.20 and IP.30, or set Useful life = 0; assert duplicate policy assignment is flagged, single basis retained, and zero life avoids #DIV/0!."
      },
      {
        "planKey": "A24.04",
        "ref": "IP.40",
        "casewareRef": "IP.40",
        "internationalRef": "BS-12.4",
        "isaRefs": [
          "ISA 500",
          "ISA 540",
          "ISA 620"
        ],
        "accountingRefs": [
          "IAS 40",
          "IFRS for SMEs Sec. 16"
        ],
        "title": "Valuation evidence",
        "stage": "P6",
        "task": "T38",
        "paperType": "substantive-testing",
        "intendedUsers": [
          "preparer",
          "reviewer"
        ],
        "requiredDocuments": [
          "Independent valuer report & qualifications",
          "Market comparables & valuation assumptions"
        ],
        "prompt": "Assess the valuer’s competence and objectivity. Compare inputs with independent evidence and examine impairment indicators.",
        "fields": [
          "Property",
          "Valuer",
          "Valuation date",
          "Basis",
          "Comparables",
          "Assumptions",
          "Estimate",
          "Variance"
        ],
        "formulaRules": [
          "Variance = Client_Carrying_or_FV - Estimate (valuer estimate)",
          "Valuer check: Valuer competence, objectivity and Valuation date documented"
        ],
        "negativeTestRule": "Leave Valuer competence/Assumptions blank or record uncorroborated Variance vs independent Estimate; assert valuation check stays open."
      },
      {
        "planKey": "A24.05",
        "ref": "IP.50",
        "casewareRef": "IP.50",
        "internationalRef": "BS-12.5",
        "isaRefs": [
          "ISA 500",
          "ISA 540",
          "ISA 620"
        ],
        "accountingRefs": [
          "IAS 40",
          "IFRS for SMEs Sec. 16"
        ],
        "title": "Transfers and disposals",
        "stage": "P6",
        "task": "T38",
        "paperType": "presentation-and-disclosure",
        "intendedUsers": [
          "preparer",
          "reviewer",
          "engagement_leader"
        ],
        "requiredDocuments": [
          "Change-in-use evidence & disposal proceeds",
          "Draft AFS Investment Property note"
        ],
        "prompt": "Check the date and basis of each transfer and trace disposal proceeds and gains or losses to the accounts.",
        "fields": [
          "Property",
          "Change date",
          "Use evidence",
          "Proceeds",
          "Carrying value",
          "Gain or loss",
          "Note ref"
        ],
        "formulaRules": [
          "Gain or loss = Proceeds - Carrying value",
          "Transfer check: Change date and Use evidence required for transfers to/from PPE or Inventory"
        ],
        "negativeTestRule": "Record a disposal or transfer without Change date, Use evidence, or matching Gain or loss; assert transfer/disposal check stays open."
      }
    ]
  },
  {
    "areaId": "A25",
    "areaKey": "investments",
    "casewareRef": "OFA",
    "internationalRef": "BS-52",
    "isaRefs": [
      "ISA 500",
      "ISA 505",
      "ISA 540"
    ],
    "accountingRefs": [
      "IFRS 9",
      "IFRS 13",
      "IFRS for SMEs Sec. 11",
      "IFRS for SMEs Sec. 12"
    ],
    "stage": "P6",
    "task": "T38",
    "title": "Other financial assets",
    "mode": "template",
    "leadRef": null,
    "linkedTo": null,
    "dormantByDefault": true,
    "scheduleCount": 5,
    "schedules": [
      {
        "planKey": "A25.01",
        "ref": "FA.10",
        "casewareRef": "FA.10",
        "internationalRef": "BS-52.1",
        "isaRefs": [
          "ISA 500",
          "ISA 505",
          "ISA 540"
        ],
        "accountingRefs": [
          "IFRS 9",
          "IFRS 13",
          "IFRS for SMEs Sec. 11",
          "IFRS for SMEs Sec. 12"
        ],
        "title": "Non-group holdings",
        "stage": "P6",
        "task": "T38",
        "paperType": "existence-and-rights",
        "intendedUsers": [
          "preparer",
          "reviewer"
        ],
        "requiredDocuments": [
          "Custodian / asset manager year-end statements",
          "Share certificates & restriction/cession agreements"
        ],
        "prompt": "Agree ownership and holdings to independent statements and identify ceded or restricted investments.",
        "fields": [
          "Issuer",
          "Instrument",
          "Units",
          "Custodian",
          "Owner",
          "Restriction",
          "Confirmation"
        ],
        "formulaRules": [
          "Unit variance = Client_Units - Confirmation_Units (per Instrument)",
          "Restriction flag: ceded/restricted holdings require disclosure tracking"
        ],
        "negativeTestRule": "Enter Units on schedule differing from Custodian Confirmation or omit Restriction details; assert unit variance / restriction stays flagged."
      },
      {
        "planKey": "A25.02",
        "ref": "FA.20",
        "casewareRef": "FA.20",
        "internationalRef": "BS-52.2",
        "isaRefs": [
          "ISA 500",
          "ISA 505",
          "ISA 540"
        ],
        "accountingRefs": [
          "IFRS 9",
          "IFRS 13",
          "IFRS for SMEs Sec. 11",
          "IFRS for SMEs Sec. 12"
        ],
        "title": "Holding movements",
        "stage": "P6",
        "task": "T38",
        "paperType": "roll-forward",
        "intendedUsers": [
          "preparer",
          "reviewer"
        ],
        "requiredDocuments": [
          "Broker notes & bank proofs for acquisitions/disposals",
          "PY AFS & closing custodian statements"
        ],
        "prompt": "Reconcile the movements to broker notes, bank receipts and the closing statement.",
        "fields": [
          "Instrument",
          "Opening",
          "Acquisitions",
          "Disposals",
          "Reinvestment",
          "Value change",
          "Closing",
          "TB difference"
        ],
        "formulaRules": [
          "Closing = Opening + Acquisitions - Disposals + Reinvestment + Value change (applicable to units or monetary values)",
          "TB difference = Closing - TB (and compare computed closing units vs custodian statement)"
        ],
        "negativeTestRule": "Enter 40 opening units + 15 acquisitions - 5 disposals (computed 50) against custodian statement of 48 units; assert confirmation comparison flags the 2-unit difference."
      },
      {
        "planKey": "A25.03",
        "ref": "FA.30",
        "casewareRef": "FA.30",
        "internationalRef": "BS-52.3",
        "isaRefs": [
          "ISA 500",
          "ISA 505",
          "ISA 540"
        ],
        "accountingRefs": [
          "IFRS 9",
          "IFRS 13",
          "IFRS for SMEs Sec. 11",
          "IFRS for SMEs Sec. 12"
        ],
        "title": "Valuation and recoverability",
        "stage": "P6",
        "task": "T38",
        "paperType": "substantive-testing",
        "intendedUsers": [
          "preparer",
          "reviewer"
        ],
        "requiredDocuments": [
          "Independent published market quotes / fund fact sheets",
          "Unlisted investee AFS / recoverability evidence"
        ],
        "prompt": "Check quoted values against independent prices and assess unlisted assets against repayment or financial evidence.",
        "fields": [
          "Instrument",
          "Measurement basis",
          "Price source",
          "Units",
          "Valuation",
          "Carrying value",
          "Impairment"
        ],
        "formulaRules": [
          "Valuation = Units * Quoted_or_Supported_Price (for unit-based holdings)",
          "Carrying value check: Carrying value <= Valuation (or recoverable amount after Impairment)"
        ],
        "negativeTestRule": "Value an unlisted investment above recoverable evidence with Impairment = 0 or leave Price source blank; assert valuation/impairment stays open."
      },
      {
        "planKey": "A25.04",
        "ref": "FA.40",
        "casewareRef": "FA.40",
        "internationalRef": "BS-52.4",
        "isaRefs": [
          "ISA 500",
          "ISA 505",
          "ISA 540"
        ],
        "accountingRefs": [
          "IFRS 9",
          "IFRS 13",
          "IFRS for SMEs Sec. 11",
          "IFRS for SMEs Sec. 12"
        ],
        "title": "Shareholder and third-party loans",
        "stage": "P6",
        "task": "T38",
        "paperType": "substantive-testing",
        "intendedUsers": [
          "preparer",
          "reviewer"
        ],
        "requiredDocuments": [
          "Signed shareholder / third-party loan agreements",
          "Counterparty confirmations & interest terms"
        ],
        "prompt": "Inspect loan terms, verify balances with the counterparty and consider whether interest should be charged on debit loans.",
        "fields": [
          "Borrower",
          "Agreement",
          "Direction",
          "Rate",
          "Opening",
          "Advances",
          "Repayments",
          "Closing"
        ],
        "formulaRules": [
          "Closing = Opening + Advances - Repayments (per Borrower)",
          "Relationship/direction gate: verify non-group counterparty relationship before linking any balance"
        ],
        "negativeTestRule": "Link a group/related-party loan without confirming Counterparty relationship and Direction, or enter interest-free debit loan without assessment; assert check stays open."
      },
      {
        "planKey": "A25.05",
        "ref": "FA.50",
        "casewareRef": "FA.50",
        "internationalRef": "BS-52.5",
        "isaRefs": [
          "ISA 500",
          "ISA 505",
          "ISA 540"
        ],
        "accountingRefs": [
          "IFRS 9",
          "IFRS 13",
          "IFRS for SMEs Sec. 11",
          "IFRS for SMEs Sec. 12"
        ],
        "title": "Presentation and income",
        "stage": "P6",
        "task": "T38",
        "paperType": "presentation-and-disclosure",
        "intendedUsers": [
          "preparer",
          "reviewer",
          "engagement_leader"
        ],
        "requiredDocuments": [
          "Linked investment income schedule (A26)",
          "Draft AFS Financial Assets & related-party notes"
        ],
        "prompt": "Trace each investment to its income schedule and check current classification and related-party disclosures.",
        "fields": [
          "Holding",
          "Maturity",
          "Classification",
          "Income ref",
          "Related party",
          "Security",
          "Note ref"
        ],
        "formulaRules": [
          "Total by Classification (Current vs Non-current) == Total Carrying value",
          "Cross-link: every interest/dividend-bearing Holding links to II.10–II.30 Income ref"
        ],
        "negativeTestRule": "Leave Income ref or Maturity Classification blank for an income-bearing holding; assert presentation check stays open."
      }
    ]
  },
  {
    "areaId": "A26",
    "areaKey": "investmentincome",
    "casewareRef": "II",
    "internationalRef": "IS-60",
    "isaRefs": [
      "ISA 500",
      "ISA 505"
    ],
    "accountingRefs": [
      "IFRS 9",
      "IFRS 15",
      "IFRS for SMEs Sec. 11",
      "IFRS for SMEs Sec. 23"
    ],
    "stage": "P6",
    "task": "T38",
    "title": "Investment income",
    "mode": "template",
    "leadRef": null,
    "linkedTo": null,
    "dormantByDefault": true,
    "scheduleCount": 3,
    "schedules": [
      {
        "planKey": "A26.01",
        "ref": "II.10",
        "casewareRef": "II.10",
        "internationalRef": "IS-60.1",
        "isaRefs": [
          "ISA 500",
          "ISA 505"
        ],
        "accountingRefs": [
          "IFRS 9",
          "IFRS 15",
          "IFRS for SMEs Sec. 11",
          "IFRS for SMEs Sec. 23"
        ],
        "title": "Interest by source",
        "stage": "P6",
        "task": "T38",
        "paperType": "substantive-testing",
        "intendedUsers": [
          "preparer",
          "reviewer"
        ],
        "requiredDocuments": [
          "Independent bank / institution interest certificates",
          "Full list of interest-bearing accounts & GL"
        ],
        "prompt": "Start from the full list of interest-bearing balances and agree income to independent statements and certificates.",
        "fields": [
          "Institution",
          "Account",
          "Certificate",
          "Statement income",
          "GL interest",
          "Accrual",
          "Difference"
        ],
        "formulaRules": [
          "Difference = GL interest - (Statement income + Accrual_Movement)",
          "Completeness check: every interest-bearing account from Cash/Financial assets must appear in source list"
        ],
        "negativeTestRule": "Omit an interest-bearing account or leave non-zero Difference vs Certificate/Statement income; assert completeness/variance stays open."
      },
      {
        "planKey": "A26.02",
        "ref": "II.20",
        "casewareRef": "II.20",
        "internationalRef": "IS-60.2",
        "isaRefs": [
          "ISA 500",
          "ISA 505"
        ],
        "accountingRefs": [
          "IFRS 9",
          "IFRS 15",
          "IFRS for SMEs Sec. 11",
          "IFRS for SMEs Sec. 23"
        ],
        "title": "Loan interest",
        "stage": "P6",
        "task": "T38",
        "paperType": "recalculation",
        "intendedUsers": [
          "preparer",
          "reviewer"
        ],
        "requiredDocuments": [
          "Loan agreements & average/monthly balance schedules",
          "Recognised interest GL"
        ],
        "prompt": "Assess interest using average balances and agreed rates. Recalculate by month where movements require more precision.",
        "fields": [
          "Loan",
          "Average balance",
          "Rate",
          "Period",
          "Expected",
          "Recognised",
          "Variance"
        ],
        "formulaRules": [
          "Expected = Average balance * Rate * (Period_Days / Year_Days) (guard Year_Days > 0)",
          "Variance = Recognised - Expected"
        ],
        "negativeTestRule": "Set Period_Days/Year_Days = 0 or produce unexplained Variance between Recognised and Expected loan interest; assert denominator guard and Variance visibility."
      },
      {
        "planKey": "A26.03",
        "ref": "II.30",
        "casewareRef": "II.30",
        "internationalRef": "IS-60.3",
        "isaRefs": [
          "ISA 500",
          "ISA 505"
        ],
        "accountingRefs": [
          "IFRS 9",
          "IFRS 15",
          "IFRS for SMEs Sec. 11",
          "IFRS for SMEs Sec. 23"
        ],
        "title": "Dividend income",
        "stage": "P6",
        "task": "T38",
        "paperType": "substantive-testing",
        "intendedUsers": [
          "preparer",
          "reviewer",
          "engagement_leader"
        ],
        "requiredDocuments": [
          "Dividend declarations & entitlement records",
          "Bank receipts & dividend withholding tax certificates"
        ],
        "prompt": "Trace rights and dividend declarations to cash received and compare recognition dates with the relevant period.",
        "fields": [
          "Holding",
          "Local or foreign",
          "Entitlement",
          "Declaration",
          "Gross",
          "Withholding",
          "Receipt",
          "GL date"
        ],
        "formulaRules": [
          "Net dividend = Gross - Withholding",
          "Receipt allocation guard: each bank Receipt reference can be matched to at most one dividend Declaration (no duplicate allocation)"
        ],
        "negativeTestRule": "Link one bank Receipt to two separate dividend declarations for the same holding; assert duplicate receipt allocation is flagged and the second declaration stays open."
      }
    ]
  },
  {
    "areaId": "A27",
    "areaKey": "intangibles",
    "casewareRef": "INT",
    "internationalRef": "BS-11",
    "isaRefs": [
      "ISA 500",
      "ISA 540"
    ],
    "accountingRefs": [
      "IAS 38",
      "IAS 36",
      "IFRS for SMEs Sec. 18",
      "IFRS for SMEs Sec. 27"
    ],
    "stage": "P6",
    "task": "T38",
    "title": "Intangible assets",
    "mode": "template",
    "leadRef": null,
    "linkedTo": null,
    "dormantByDefault": true,
    "scheduleCount": 3,
    "schedules": [
      {
        "planKey": "A27.01",
        "ref": "IA.10",
        "casewareRef": "IA.10",
        "internationalRef": "BS-11.1",
        "isaRefs": [
          "ISA 500",
          "ISA 540"
        ],
        "accountingRefs": [
          "IAS 38",
          "IAS 36",
          "IFRS for SMEs Sec. 18",
          "IFRS for SMEs Sec. 27"
        ],
        "title": "Rights and recognition",
        "stage": "P6",
        "task": "T38",
        "paperType": "existence-and-rights",
        "intendedUsers": [
          "preparer",
          "reviewer"
        ],
        "requiredDocuments": [
          "Licence, patent, software or rights agreements",
          "Acquisition approvals & IFRS for SMEs s18 recognition basis"
        ],
        "prompt": "Inspect licences, rights and approvals. Record the recognition basis for each category under the engagement framework.",
        "fields": [
          "Asset",
          "Agreement",
          "Term",
          "Cost",
          "Control",
          "Useful life",
          "Support"
        ],
        "formulaRules": [
          "Recognition criteria check: Cost, Control and Useful life verified against Agreement under IFRS for SMEs Section 18"
        ],
        "negativeTestRule": "Record an intangible asset with balanced movement while Agreement/Support proving legal rights and control is missing; assert rights check stays open despite balanced math."
      },
      {
        "planKey": "A27.02",
        "ref": "IA.20",
        "casewareRef": "IA.20",
        "internationalRef": "BS-11.2",
        "isaRefs": [
          "ISA 500",
          "ISA 540"
        ],
        "accountingRefs": [
          "IAS 38",
          "IAS 36",
          "IFRS for SMEs Sec. 18",
          "IFRS for SMEs Sec. 27"
        ],
        "title": "Movement and amortisation",
        "stage": "P6",
        "task": "T38",
        "paperType": "roll-forward",
        "intendedUsers": [
          "preparer",
          "reviewer"
        ],
        "requiredDocuments": [
          "Intangible asset register",
          "Available-for-use dates, useful lives & amortisation recalculation"
        ],
        "prompt": "Reconcile movements, check in-use dates and recalculate amortisation independently.",
        "fields": [
          "Asset",
          "Licence agreement",
          "Opening",
          "Additions",
          "Available for use",
          "Life",
          "Amortisation",
          "Disposals",
          "Impairment",
          "Closing",
          "TB"
        ],
        "formulaRules": [
          "Amortisation = IF(Life <= 0, null, ((Opening_or_Cost - Residual) / Life) * (Active_Months / 12)) (zero useful-life guard)",
          "Closing = Opening + Additions - Disposals - Amortisation - Impairment",
          "Variance = Closing - TB"
        ],
        "negativeTestRule": "Enter Life = 0, or produce Closing != TB, or balance movement while Available for use date is blank; assert zero life guard avoids #DIV/0! and missing date/variance stays open."
      },
      {
        "planKey": "A27.03",
        "ref": "IA.30",
        "casewareRef": "IA.30",
        "internationalRef": "BS-11.3",
        "isaRefs": [
          "ISA 500",
          "ISA 540"
        ],
        "accountingRefs": [
          "IAS 38",
          "IAS 36",
          "IFRS for SMEs Sec. 18",
          "IFRS for SMEs Sec. 27"
        ],
        "title": "Impairment and disclosure",
        "stage": "P6",
        "task": "T38",
        "paperType": "governance-and-evaluation",
        "intendedUsers": [
          "preparer",
          "reviewer",
          "engagement_leader"
        ],
        "requiredDocuments": [
          "Impairment indicator & recoverable amount evidence",
          "Draft AFS Intangible Assets note"
        ],
        "prompt": "Inspect impairment indicators and reconcile movements, policies and disclosures to the asset schedule.",
        "fields": [
          "Asset",
          "Indicator",
          "Evidence",
          "Recoverable value",
          "Difference",
          "Note"
        ],
        "formulaRules": [
          "Difference = Carrying_value - Recoverable value (flag impairment if Carrying_value > Recoverable value and no impairment booked)",
          "Disclosure tie: movements and policies reconcile to Note"
        ],
        "negativeTestRule": "Record an Impairment indicator with Recoverable value < Carrying value and zero impairment charge; assert impairment Difference stays open."
      }
    ]
  }
];

  function norm(v) {
    return String(v == null ? "" : v).trim().toLowerCase();
  }

  function slugifyField(name) {
    return String(name || "")
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "_")
      .replace(/^_+|_+$/g, "");
  }

  function getArea(refOrId) {
    const q = norm(refOrId);
    if (!q) return null;
    const direct = AREAS.find((a) =>
      norm(a.areaKey) === q
      || norm(a.areaId) === q
      || norm(a.leadRef) === q
      || norm(a.casewareRef) === q
      || norm(a.internationalRef) === q
      || norm(a.title) === q
    );
    if (direct) return direct;
    return AREAS.find((a) =>
      (a.schedules || []).some((s) =>
        norm(s.ref) === q
        || norm(s.planKey) === q
        || norm(s.casewareRef) === q
        || norm(s.internationalRef) === q
      )
    ) || null;
  }

  function getAreasByStage(stage) {
    const q = norm(stage);
    if (!q || q === "all") return AREAS.slice();
    return AREAS.filter((a) => norm(a.stage) === q);
  }

  function listAllSchedules() {
    const out = [];
    AREAS.forEach((area) => {
      (area.schedules || []).forEach((sched) => {
        out.push(Object.assign({}, sched, {
          areaId: area.areaId,
          areaKey: area.areaKey,
          areaTitle: area.title,
          areaMode: area.mode,
          areaCasewareRef: area.casewareRef,
          areaInternationalRef: area.internationalRef,
          leadRef: area.leadRef,
          linkedTo: area.linkedTo,
          dormantByDefault: area.dormantByDefault,
        }));
      });
    });
    return out;
  }

  function getSchedule(refOrPlanKey) {
    const q = norm(refOrPlanKey);
    if (!q) return null;
    for (let i = 0; i < AREAS.length; i += 1) {
      const area = AREAS[i];
      const hit = (area.schedules || []).find((s) =>
        norm(s.ref) === q
        || norm(s.planKey) === q
        || norm(s.casewareRef) === q
        || norm(s.internationalRef) === q
      );
      if (hit) {
        return Object.assign({}, hit, {
          areaId: area.areaId,
          areaKey: area.areaKey,
          areaTitle: area.title,
          areaMode: area.mode,
          areaCasewareRef: area.casewareRef,
          areaInternationalRef: area.internationalRef,
          leadRef: area.leadRef,
          linkedTo: area.linkedTo,
          dormantByDefault: area.dormantByDefault,
        });
      }
    }
    return null;
  }

  function createEmptyScheduleState(scheduleDef) {
    const def = scheduleDef || {};
    const fields = Array.isArray(def.fields) ? def.fields.slice() : [];
    return {
      planKey: def.planKey || "",
      ref: def.ref || "",
      casewareRef: def.casewareRef || def.ref || "",
      internationalRef: def.internationalRef || "",
      isaRefs: Array.isArray(def.isaRefs) ? def.isaRefs.slice() : [],
      accountingRefs: Array.isArray(def.accountingRefs) ? def.accountingRefs.slice() : [],
      title: def.title || "",
      stage: def.stage || "",
      paperType: def.paperType || "reconciliation",
      status: "Draft",
      yearEnd: "",
      preparedBy: "",
      preparedAt: "",
      performedBy: "",
      performedAt: "",
      firstReviewBy: "",
      firstReviewAt: "",
      finalReviewBy: "",
      finalReviewAt: "",
      objective: "",
      auditRisk: "",
      assertions: "",
      procedurePrompt: def.prompt || "",
      sampleBasis: {
        populationN: "",
        sampleSizeN: "",
        keyItems: "",
        exclusions: "",
        residualMethod: "",
        startSeed: "",
        interval: "",
      },
      fields: {},
      fieldSchema: fields.map((label) => ({ key: slugifyField(label), label })),
      rows: [],
      testingRows: [],
      sequenceFindings: { invoice: [], credit: [] },
      cutoffRows: {
        invoice: { before: [], after: [] },
        credit: { before: [], after: [] },
      },
      turnoverReconItems: [],
      totals: {},
      summary: {},
      notes: "",
      conclusion: "",
      openItems: [],
      exceptions: [],
    };
  }

  return {
    GOVERNANCE,
    SUMMARY,
    AREAS,
    getArea,
    getAreasByStage,
    listAllSchedules,
    getSchedule,
    createEmptyScheduleState,
  };
});
