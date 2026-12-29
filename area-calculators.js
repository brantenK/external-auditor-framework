/* External Auditor Framework — P4-P6 Domain Area Calculators (A03-A27, 122 schedules)
 * Strict CSP-safe vanilla JS (browser window + Node module.exports / vm),
 * zero client names/figures, zero hardcoded materiality, zero remote URLs.
 */
(function (root, factory) {
  const api = factory(() => {
    if (typeof module !== "undefined" && module.exports) return require("./wp-templates.js");
    return root.window?.EAF_WP_TEMPLATES || root.EAF_WP_TEMPLATES;
  });
  if (typeof module !== "undefined" && module && module.exports) {
    module.exports = api;
  }
  if (root && typeof root === "object") {
    root.EAF_AREA_CALCULATORS = api;
  }
  if (typeof window !== "undefined" && window && typeof window === "object") {
    window.EAF_AREA_CALCULATORS = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function (getWpTemplates) {
  "use strict";

  const EPS = 0.005;
  let _activeCurSym = "$";
  const CALC_CURRENCY_SYMBOLS = {
    ZAR: "R", USD: "$", EUR: "€", GBP: "£", AUD: "A$", CAD: "C$",
    NZD: "NZ$", JPY: "¥", CNY: "¥", INR: "₹", CHF: "CHF", NAD: "N$", BWP: "P",
  };
  function curPrefix(sym) {
    const s = String(sym || _activeCurSym || "$").trim() || "$";
    return s.length > 1 && !s.endsWith("$") ? s + " " : s;
  }
  function resolveCurSym(eng, data) {
    const code = String((eng && eng.currency) || (data && data.currency) || (eng && eng.jurisdictionProfile && eng.jurisdictionProfile.currency) || "").trim().toUpperCase();
    const explicit = (eng && typeof eng.currencySymbol === "string" && eng.currencySymbol.trim()) || (data && typeof data.currencySymbol === "string" && data.currencySymbol.trim()) || "";
    if (explicit && (!code || code === "USD" || explicit !== "$")) return explicit;
    if (code && CALC_CURRENCY_SYMBOLS[code]) return CALC_CURRENCY_SYMBOLS[code];
    if (code) return code;
    if (eng && eng.preferences && typeof eng.preferences.currencySymbol === "string" && eng.preferences.currencySymbol.trim()) return eng.preferences.currencySymbol.trim();
    if (eng && eng.jurisdictionProfile && typeof eng.jurisdictionProfile.currencySymbol === "string" && eng.jurisdictionProfile.currencySymbol.trim()) return eng.jurisdictionProfile.currencySymbol.trim();
    return "$";
  }

  /* =========================================================================
   * Shared Pure Helpers
   * ========================================================================= */

  function slugifyField(name) {
    return String(name || "")
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "_")
      .replace(/^_+|_+$/g, "");
  }

  function hasVal(v) {
    return v !== undefined && v !== null && String(v).trim() !== "";
  }

  function amountText(v) {
    return getWpTemplates().normalizeAmountText(v);
  }

  // What the calculator read from each row during one evaluation, so that a result
  // resting on blanks or on text in an amount column can't be called Agreed.
  let _trace = null;

  function traceRow(row) {
    if (!_trace.rows.has(row)) _trace.rows.set(row, { entries: 0, amounts: new Set() });
    return _trace.rows.get(row);
  }

  function traceLookup(row, label, value) {
    if (!_trace) return value;
    _trace.last = { row, label, value };
    if (hasVal(value)) traceRow(row).entries += 1;
    return value;
  }

  function traceAmount(v, valid) {
    const last = _trace && _trace.last;
    if (!last || last.value !== v || !hasVal(v)) return;
    if (valid) traceRow(last.row).amounts.add(last.label);
    else _trace.invalid.set(`${last.label}|${str(v)}`, { label: last.label, text: str(v) });
  }

  function num(v) {
    if (typeof v === "number") {
      traceAmount(v, isFinite(v));
      return isFinite(v) ? v : 0;
    }
    if (/^(?:n\/?a|-|–|—)$/i.test(str(v))) return 0; // Not applicable: no amount, and no mistake either.
    const cleaned = /^(?:none|nil)$/i.test(str(v)) ? "0" : amountText(v);
    traceAmount(v, cleaned !== null);
    if (!cleaned) return 0;
    const n = Number(cleaned);
    return isFinite(n) ? n : 0;
  }

  // 9.25, 9.25% and 0.0925 all mean 9.25%.
  function rateOf(raw) {
    const text = str(raw);
    const percent = text.endsWith("%");
    const value = num(percent ? text.slice(0, -1).trim() : raw);
    return percent || value >= 1 ? value / 100 : value;
  }

  function round2(n) {
    return Math.round((Number(n) || 0) * 100) / 100;
  }

  function money(v) {
    let n = round2(num(v));
    if (Math.abs(n) < EPS) n = 0;
    return n.toFixed(2);
  }

  function str(v) {
    return String(v == null ? "" : v).trim();
  }

  function normKey(v) {
    return str(v).toLowerCase().replace(/[^a-z0-9]+/g, "");
  }

  function rowVal(row, candidates) {
    if (!row || typeof row !== "object") return "";
    return traceLookup(row, candidates[0], findRowVal(row, candidates));
  }

  function findRowVal(row, candidates) {
    for (let i = 0; i < candidates.length; i += 1) {
      const k = candidates[i];
      if (Object.prototype.hasOwnProperty.call(row, k) && row[k] !== undefined) {
        return row[k];
      }
    }
    const slugMap = {};
    const compactMap = {};
    Object.keys(row).forEach((rk) => {
      slugMap[slugifyField(rk)] = row[rk];
      compactMap[normKey(rk)] = row[rk];
    });
    for (let i = 0; i < candidates.length; i += 1) {
      const sk = slugifyField(candidates[i]);
      if (Object.prototype.hasOwnProperty.call(slugMap, sk) && slugMap[sk] !== undefined) {
        return slugMap[sk];
      }
      const ck = normKey(candidates[i]);
      if (Object.prototype.hasOwnProperty.call(compactMap, ck) && compactMap[ck] !== undefined) {
        return compactMap[ck];
      }
    }
    return "";
  }

  function parseIsoDate(v) {
    const s = str(v);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return null;
    const d = new Date(s + "T00:00:00Z");
    return isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== s ? null : d;
  }

  function daysBetween(startStr, endStr) {
    const d1 = parseIsoDate(startStr);
    const d2 = parseIsoDate(endStr);
    if (!d1 || !d2) return null;
    return Math.round((d2.getTime() - d1.getTime()) / 86400000);
  }

  function isPostYearEndDate(dateStr, yearEnd) {
    const s = str(dateStr);
    const yeStr = str(yearEnd);
    const d = parseIsoDate(s);
    const ye = parseIsoDate(yeStr);
    if (d && ye) return d.getTime() > ye.getTime();
    if (/^\d{4}-\d{2}$/.test(s) && /^\d{4}-\d{2}/.test(yeStr)) {
      return s > yeStr.slice(0, 7);
    }
    const low = s.toLowerCase();
    return low === "post-ye" || low === "post_ye" || low === "next" || low === "next period";
  }

  function isPreOrAtYearEndDate(dateStr, yearEnd) {
    const d = parseIsoDate(dateStr);
    const ye = parseIsoDate(yearEnd);
    if (d && ye) return d.getTime() <= ye.getTime();
    const s = str(dateStr).toLowerCase();
    return s === "pre-ye" || s === "pre_ye" || s === "cy" || s === "current";
  }

  function periodSide(dateOrPeriod, yearEnd) {
    const s = str(dateOrPeriod);
    if (!s) return "";
    if (parseIsoDate(s) && parseIsoDate(yearEnd)) {
      return isPostYearEndDate(s, yearEnd) ? "Post-YE" : "Pre-YE";
    }
    const low = s.toLowerCase();
    // "December 2026" and "2026-12" mean the last day of that month.
    const named = /^([a-z]{3})[a-z]*\.?[ -](\d{4})$/.exec(low);
    const month = named ? "janfebmaraprmayjunjulaugsepoctnovdec".indexOf(named[1]) / 3 + 1 : Number((/^\d{4}-(\d{2})$/.exec(low) || [])[1]);
    if (Number.isInteger(month) && month >= 1 && month <= 12 && parseIsoDate(yearEnd)) {
      const year = Number(named ? named[2] : low.slice(0, 4));
      const last = new Date(Date.UTC(year, month, 0)).toISOString().slice(0, 10);
      return isPostYearEndDate(last, yearEnd) ? "Post-YE" : "Pre-YE";
    }
    if (/post|next/.test(low)) return "Post-YE";
    if (/pre|cy|curr/.test(low)) return "Pre-YE";
    return s;
  }

  function safeDiv(numerator, denominator) {
    const den = Number(denominator);
    if (!isFinite(den) || Math.abs(den) < 1e-9) return null;
    const res = Number(numerator) / den;
    return isFinite(res) ? res : null;
  }

  function extractRows(data) {
    if (Array.isArray(data)) return data;
    if (data && typeof data === "object") {
      if (Array.isArray(data.rows)) return data.rows;
      const metaOnlyKeys = new Set([
        "yearEnd", "reportDate", "forecastHorizon", "active", "dormant",
        "materiality", "linkedLeadTotal", "parentExpenseTotal", "linkedCashTotal",
        "parent700Total", "combinedIncomeTotal", "selectedBasis",
      ]);
      const keys = Object.keys(data).filter((k) => !metaOnlyKeys.has(k));
      if (keys.length > 0) return [data];
    }
    return [];
  }

  function buildResult(meta, partial) {
    const alerts = (partial.alerts || []).filter(Boolean);
    const blockers = (partial.blockers || []).filter(Boolean);
    const warnings = (partial.warnings != null ? partial.warnings : alerts).filter(Boolean);
    const variances = (partial.variances || []).filter((v) => v && typeof v.label === "string");
    let status = partial.status;
    if (!status) {
      if (blockers.length > 0) status = "Blocked";
      else if (variances.some((v) => Math.abs(num(v.amount)) > EPS)) status = "Exception";
      else if (alerts.length > 0) status = "Open";
      else status = "Agreed";
    }
    return {
      areaId: meta.areaId,
      scheduleRef: meta.ref,
      planKey: meta.planKey,
      status,
      alerts,
      warnings,
      blockers,
      metrics: partial.metrics || {},
      variances,
      summary: partial.summary || `${meta.ref} ${meta.title}: ${status}`,
      rows: partial.rows || [],
    };
  }

  /* =========================================================================
   * Complete P4-P6 Schedule Registry (A03-A27, 122 schedules)
   * [areaId, planKey, ref, title, paperType, mode, linkedOrLead, fields]
   * ========================================================================= */

  const RAW_SCHEDULES = [
    // P4 - A03 Employee costs (9)
    ["A03", "A03.01", "65.10", "Monthly payroll analysis", "analytical-review", "linked", "750.40-D", ["Month", "Headcount", "Basic pay", "Overtime", "Bonuses", "Employer costs", "CY total", "PY total", "Movement", "Explanation"]],
    ["A03", "A03.02", "65.20", "Payroll reconciliation", "reconciliation", "linked", "750.40-D", ["Month", "Component", "Taxable pay", "Adjustments", "Employer costs", "Payroll total", "GL", "Difference", "AFS line", "Support"]],
    ["A03", "A03.03", "65.30", "Payroll tax returns and annual recon", "reconciliation", "linked", "750.40-D", ["Period", "Income tax withheld", "Social security", "Employer payroll levy", "Declaration total", "Payroll total", "Annual recon ref", "Due date", "Paid date", "Bank amount", "Difference"]],
    ["A03", "A03.04", "65.40", "Employee verification", "substantive-testing", "linked", "750.40-D", ["Employee code", "Selection reason", "Period", "HR file", "Contract", "Approved rate", "Overtime", "Payslip gross", "Deductions", "Net pay", "Bank EFT", "Difference"]],
    ["A03", "A03.05", "65.50", "Statutory deductions", "recalculation", "linked", "750.40-D", ["Employee code", "Tax period", "Taxable pay", "Tax basis", "PAYE", "UIF", "SDL", "Recalculated", "Payslip", "Difference", "IRP5 ref"]],
    ["A03", "A03.06", "65.60", "Directors' remuneration", "substantive-testing", "linked", "750.40-D", ["Director ref", "Register ref", "Salary", "Bonus", "Benefits", "Employer contributions", "Gross total", "Approval", "AFS amount", "Difference"]],
    ["A03", "A03.07", "65.70", "Leave, bonuses and cut-off", "completeness-cutoff", "linked", "750.40-D", ["Employee group", "Entitlement", "Rate", "Accrual", "Recalculated", "GL period", "Subsequent payment", "Difference"]],
    ["A03", "A03.08", "65.80", "Payroll journals", "journals-and-override", "linked", "750.40-D", ["Journal ref", "Date", "Component", "Amount", "Payroll support", "Approval", "GL account", "Period", "Follow-up"]],
    ["A03", "A03.09", "65.90", "Presentation and disclosure", "presentation-and-disclosure", "linked", "750.40-D", ["Cost component", "GL account", "Cost classification", "AFS line", "Payroll amount", "AFS amount", "Difference", "Note ref"]],

    // P4 - A04 PPE (8)
    ["A04", "A04.01", "305.10", "Class movements and TB tie-out", "roll-forward", "lead", "305", ["Asset class", "Cost opening", "Additions", "Disposals", "Transfers", "Cost closing", "Accumulated depreciation", "Impairment", "Carrying value", "TB", "Difference"]],
    ["A04", "A04.02", "305.20", "Additions and capitalisation", "substantive-testing", "lead", "305", ["Asset ID", "GL date", "GL cost", "Supplier invoice", "Invoice amount", "VAT", "Direct costs", "Approval", "Ready for use", "Capitalised cost", "Difference"]],
    ["A04", "A04.03", "305.30", "Repairs and improvements", "substantive-testing", "lead", "305", ["GL account", "Date", "Supplier", "Amount", "Invoice ref", "Work performed", "Asset link", "Capital or expense", "Reason"]],
    ["A04", "A04.04", "305.40", "Existence and completeness", "existence-and-rights", "lead", "305", ["Direction", "Asset ID", "Serial or tag", "Location", "FAR description", "Observed asset", "Condition", "Inspection ref", "Match status"]],
    ["A04", "A04.05", "305.50", "Ownership, security and insurance", "existence-and-rights", "lead", "305", ["Asset ID", "Title or registration", "Owner", "Agreement", "Pledge", "Bank confirmation", "Insurance cover", "Disclosure ref"]],
    ["A04", "A04.06", "305.60", "Depreciation and impairment", "recalculation", "lead", "305", ["Asset ID", "Cost", "Residual value", "Useful life", "Method", "Ready for use", "Months", "Client charge", "Recalculated", "Difference", "Impairment indicator"]],
    ["A04", "A04.07", "305.70", "Disposals and scrapping", "substantive-testing", "lead", "305", ["Asset ID", "Disposal date", "Cost removed", "Depreciation removed", "Carrying amount", "Sale invoice", "VAT", "Bank proceeds", "Gain or loss", "GL", "Difference"]],
    ["A04", "A04.08", "305.80", "Journals and disclosure", "presentation-and-disclosure", "lead", "305", ["Class", "Journal ref", "Amount", "Support", "Approval", "AFS note", "Cost", "Depreciation", "Carrying amount", "Difference"]],

    // P4 - A05 Trade and other receivables (9)
    ["A05", "A05.01", "430.10", "Age analysis and selections", "ageing-and-selection", "lead", "430", ["Debtor code", "Current", "30 days", "60 days", "90 days", "120+ days", "Total", "Control account", "Difference", "Selection reason"]],
    ["A05", "A05.02", "430.20", "Debtor days and trends", "analytical-review", "lead", "430", ["Period", "Average trade balance", "Credit sales", "VAT basis", "Debtor days", "Prior days", "Bad debts to sales", "Allowance to sales", "Explanation"]],
    ["A05", "A05.03", "430.30", "Confirmations and receipts", "substantive-testing", "lead", "430", ["Debtor", "Invoice", "Balance", "Confirmation", "Reply", "Subsequent receipt", "Invoice allocation", "Credit note", "Unresolved", "Evidence"]],
    ["A05", "A05.04", "430.40", "Overdue debts and allowance", "substantive-testing", "lead", "430", ["Debtor", "Age", "Balance", "VAT component", "Later receipts", "Dispute evidence", "Recoverable amount", "Client allowance", "Recalculated", "Difference"]],
    ["A05", "A05.05", "430.50", "Credits and related parties", "governance-and-evaluation", "lead", "430", ["Debtor", "Balance", "Credit reason", "Deposit or overpayment", "Unbilled work", "Related party", "Counterparty balance", "Proposed classification", "Note ref"]],
    ["A05", "A05.06", "430.60", "Completeness and cut-off", "completeness-cutoff", "lead", "430", ["Source ref", "Delivery date", "Invoice date", "Credit note", "Receipt date", "Amount", "GL period", "Expected period", "Difference"]],
    ["A05", "A05.07", "430.70", "Rights and security", "existence-and-rights", "lead", "430", ["Debtor group", "Agreement", "Bank confirmation", "Cession", "Security held", "Restriction", "Disclosure ref"]],
    ["A05", "A05.08", "430.80", "Prepayments and other balances", "recalculation", "lead", "430", ["Item", "Invoice or contract", "Service start", "Service end", "Amount", "Unexpired portion", "Recalculated", "GL", "Difference", "AFS line"]],
    ["A05", "A05.09", "430.90", "Journals and presentation", "presentation-and-disclosure", "lead", "430", ["Journal ref", "Debtor", "Date", "Adjustment", "Support", "Approval", "AFS note", "Classification", "Follow-up"]],

    // P4 - A06 Trade and other payables (8)
    ["A06", "A06.01", "630.10", "Creditor ageing", "ageing-and-selection", "lead", "630", ["Supplier", "Age band", "CY", "PY", "Ledger", "TB", "Difference", "Debit balance", "Explanation"]],
    ["A06", "A06.02", "630.20", "Local supplier reconciliations", "substantive-testing", "lead", "630", ["Supplier", "Statement date", "Statement balance", "Invoices", "Payments", "Credits", "Adjusted balance", "Ledger", "Difference"]],
    ["A06", "A06.03", "630.30", "Foreign suppliers", "substantive-testing", "lead", "630", ["Supplier", "Currency", "Statement", "Confirmation", "Rate source", "Closing rate", "ZAR value", "TB", "Difference"]],
    ["A06", "A06.04", "630.40", "Related-party balances", "confirmation-and-facility", "lead", "630", ["Counterparty", "Confirmation", "Currency", "Exchange rate", "ZAR value", "Ledger", "Difference", "Disclosure"]],
    ["A06", "A06.05", "630.50", "Unrecorded liabilities", "completeness-cutoff", "lead", "630", ["Bank date", "Supplier", "Payment", "Invoice ref", "Service date", "Receipt date", "GL period", "Accrual", "Potential omission", "Disposition ref"]],
    ["A06", "A06.06", "630.60", "Purchases and cut-off", "completeness-cutoff", "lead", "630", ["Supplier", "Receipt ref", "Invoice date", "Receipt date", "GL date", "Amount", "Expected period", "Difference"]],
    ["A06", "A06.07", "630.70", "Accruals and advances", "recalculation", "lead", "630", ["Item", "Contract", "Service period", "Amount", "Recalculated", "GL", "Settlement", "Difference", "Classification"]],
    ["A06", "A06.08", "630.80", "Journals and disclosure", "presentation-and-disclosure", "lead", "630", ["Journal", "Rationale", "Support", "Approval", "Due date", "AFS line", "Amount", "Difference"]],

    // P4 - A07 Cash and cash equivalents (7)
    ["A07", "A07.01", "420.10", "Bank analysis", "analytical-review", "lead", "420", ["Bank account", "CY TB", "PY TB", "Movement", "Statement", "Confirmation", "Difference", "Explanation"]],
    ["A07", "A07.02", "420.20", "Completeness and transfers", "completeness-cutoff", "lead", "420", ["Account", "Status", "Opened or closed", "Confirmation", "Cash book", "Transfer ref", "Debit date", "Credit date", "Amount"]],
    ["A07", "A07.03", "420.30", "Existence and reconciliation", "substantive-testing", "lead", "420", ["Account", "Confirmation", "Statement", "Outstanding items", "Adjusted balance", "GL", "Difference", "Clearing date"]],
    ["A07", "A07.04", "420.40", "Rights and restrictions", "existence-and-rights", "lead", "420", ["Account", "Legal holder", "Facility", "Guarantee", "Security", "Restricted amount", "Agreement", "Disclosure"]],
    ["A07", "A07.05", "420.50", "Valuation", "recalculation", "lead", "420", ["Account", "Currency", "Foreign balance", "Rate source", "Closing rate", "Recalculated ZAR", "TB", "Difference"]],
    ["A07", "A07.06", "420.60", "Cash journals", "journals-and-override", "lead", "420", ["Journal ref", "Date", "GL amount", "Bank ref", "Bank amount", "Approval", "Rationale", "Difference"]],
    ["A07", "A07.07", "420.70", "Presentation", "presentation-and-disclosure", "lead", "420", ["Account", "Maturity", "Withdrawal terms", "Overdraft", "Restriction", "AFS line", "Amount", "Difference"]],

    // P5 - A08 Group loans and investments (5)
    ["A08", "A08.01", "347.10", "Group structure", "governance-and-evaluation", "lead", "347", ["Entity", "Share class", "Ownership %", "Votes %", "Agreement", "Control indicators", "Classification"]],
    ["A08", "A08.02", "347.20", "Investment holdings", "roll-forward", "lead", "347", ["Entity", "Certificate", "Opening cost", "Additions", "Disposals", "Impairment", "Closing value", "TB", "TB difference"]],
    ["A08", "A08.03", "347.30", "Reciprocal loan balances", "confirmation-and-facility", "lead", "347", ["Counterparty", "Facility", "Our balance", "Their balance", "Confirmation", "Timing items", "Residual"]],
    ["A08", "A08.04", "347.40", "Loan movement and terms", "roll-forward", "lead", "347", ["Facility", "Opening", "Advances", "Interest", "Repayments", "Closing", "Maturity", "Approval"]],
    ["A08", "A08.05", "347.50", "Intercompany transactions", "substantive-testing", "lead", "347", ["Party", "Charge", "Agreement", "Counter-entry", "Authority", "Market basis", "Disclosure ref"]],

    // P5 - A09 Counterparty loan (3)
    ["A09", "A09.01", "348.10", "Counterparty and direction", "confirmation-and-facility", "lead", "348", ["Party", "Relationship", "Agreement", "Debit or credit", "Confirmation", "Difference"]],
    ["A09", "A09.02", "348.20", "Movement and recoverability", "roll-forward", "lead", "348", ["Opening", "Advances", "Repayments", "Interest", "Other", "Closing", "Ledger", "Variance"]],
    ["A09", "A09.03", "348.30", "Terms and classification", "presentation-and-disclosure", "lead", "348", ["Maturity", "Security", "Rate", "Terms", "Current portion", "AFS note", "Evidence"]],

    // P5 - A10 Other financial liabilities and leases (6)
    ["A10", "A10.01", "550.10", "Facilities and rights", "existence-and-rights", "lead", "550", ["Lender", "Agreement", "Asset", "Principal", "Deposit", "Rate", "Term", "Security"]],
    ["A10", "A10.02", "550.20", "Completeness of borrowings", "completeness-cutoff", "lead", "550", ["Source", "Date", "Lender", "Payment", "Interest entry", "Facility link", "Follow-up"]],
    ["A10", "A10.03", "550.30", "Instalment sale movement", "roll-forward", "lead", "550", ["Agreement", "Opening", "Advances", "Charges", "Payments", "Closing", "Lender balance", "Variance"]],
    ["A10", "A10.04", "550.40", "Interest and fees", "recalculation", "lead", "550", ["Facility", "Rate period", "Principal", "Rate", "Days", "Interest", "Fees", "Difference"]],
    ["A10", "A10.05", "550.50", "Lease assessment", "governance-and-evaluation", "lead", "550", ["Lease", "Asset", "Start date", "Term", "Payments", "Classification", "Liability", "Asset ref"]],
    ["A10", "A10.06", "550.60", "Maturities and covenants", "governance-and-evaluation", "lead", "550", ["Facility", "Due within year", "Long-term", "Total", "Covenant condition", "Headroom", "Disclosure"]],

    // P5 - A11 Bank facility and classification (3)
    ["A11", "A11.01", "620.10", "Facility confirmation", "confirmation-and-facility", "lead", "620", ["Bank", "Facility", "Limit", "Drawn", "Available", "Security", "Confirmation ref"]],
    ["A11", "A11.02", "620.20", "Limit and interest", "recalculation", "lead", "620", ["Facility", "Period", "Daily basis", "Rate", "Interest", "Fees", "Statement ref"]],
    ["A11", "A11.03", "620.30", "Presentation review", "presentation-and-disclosure", "lead", "620", ["Account", "Book balance", "Bank balance", "Reconciling items", "Set-off evidence", "AFS line"]],

    // P5 - A12 Share capital and statutory records (5)
    ["A12", "A12.01", "805.10", "Capital by class", "existence-and-rights", "lead", "805", ["Class", "MOI ref", "Authorised", "Issued", "Available", "Share value", "TB balance"]],
    ["A12", "A12.02", "805.20", "Ownership register", "existence-and-rights", "lead", "805", ["Shareholder", "Certificate", "Class", "Shares", "Ownership %", "Voting rights", "Register ref"]],
    ["A12", "A12.03", "805.30", "Changes in capital", "substantive-testing", "lead", "805", ["Date", "Issue or buyback", "Resolution", "Shares", "Consideration", "Bank ref", "Posting ref"]],
    ["A12", "A12.04", "805.40", "Officers and annual returns", "existence-and-rights", "lead", "805", ["Officer", "Role", "Appointment", "Removal", "Corporate registry ref", "Return period", "Receipt"]],
    ["A12", "A12.05", "805.50", "Equity disclosures", "presentation-and-disclosure", "lead", "805", ["Class", "Opening", "Movements", "Closing", "AFS note", "Difference"]],

    // P5 - A13 Retained income and reserves (4)
    ["A13", "A13.01", "810.10", "Retained income movement", "roll-forward", "lead", "810", ["Prior close", "Opening corrections", "Profit or loss", "Dividends", "Transfers", "Closing", "TB difference"]],
    ["A13", "A13.02", "810.20", "Distributions", "substantive-testing", "lead", "810", ["Declaration", "Resolution", "Shareholder", "Gross", "Withholding", "Net", "Bank ref"]],
    ["A13", "A13.03", "810.30", "Reserve transfers", "roll-forward", "lead", "810", ["Reserve", "Restriction", "Opening", "Transfer", "Tax effect", "Closing", "Approval"]],
    ["A13", "A13.04", "810.40", "Direct entries and disclosures", "journals-and-override", "lead", "810", ["Journal", "Account", "Reason", "Source", "Equity line", "Restatement ref"]],

    // P5 - A14 Current tax control (3)
    ["A14", "A14.01", "695.10", "Tax authority statement", "reconciliation", "lead", "695", ["Tax year", "Opening", "Assessment", "Payment", "Payment ref", "Refund", "Interest", "Closing", "GL control balance", "GL control ref", "GL difference"]],
    ["A14", "A14.02", "695.20", "Provisional payments", "substantive-testing", "lead", "695", ["Period", "Return ref", "Amount due", "Value date", "Bank ref", "Amount paid", "Allocation"]],
    ["A14", "A14.03", "695.30", "Current tax presentation", "presentation-and-disclosure", "lead", "695", ["Tax year", "Control balance", "Assessment ref", "Unallocated", "Receivable", "Payable", "AFS note"]],

    // P5 - A15 Deferred tax (3)
    ["A15", "A15.01", "395.10", "Temporary differences", "recalculation", "lead", "395", ["Asset or liability", "Carrying value", "Tax base", "Difference", "Rate", "Tax effect", "Source"]],
    ["A15", "A15.02", "395.20", "Asset recoverability", "governance-and-evaluation", "lead", "395", ["Loss or deduction", "Expiry", "Forecast evidence", "Expected use", "Recognised", "Unrecognised"]],
    ["A15", "A15.03", "395.30", "Deferred tax movement", "roll-forward", "lead", "395", ["Category", "Opening", "Income statement", "Equity", "Other changes", "Closing", "TB difference"]],

    // P5 - A16 Income tax expense (3)
    ["A16", "A16.01", "795.10", "Current tax calculation", "recalculation", "lead", "795", ["Profit before tax", "Permanent items", "Timing adjustments", "Losses", "Taxable profit", "Applicable rate", "Current tax"]],
    ["A16", "A16.02", "795.20", "Tax expense components", "presentation-and-disclosure", "lead", "795", ["Component", "Current year", "Prior adjustment", "Computation", "Ledger", "Difference", "Source ref"]],
    ["A16", "A16.03", "795.30", "Effective tax reconciliation", "recalculation", "lead", "795", ["Item", "Accounting base", "Tax effect", "Rate effect", "Note value", "Variance"]],

    // P5 - A17 VAT control (4)
    ["A17", "A17.01", "VAT.10", "Indirect tax returns by period", "reconciliation", "linked", "430", ["Period", "Output tax", "Input tax", "Adjustments", "Net return", "Paid or refunded", "Date", "Outstanding", "Evidence"]],
    ["A17", "A17.02", "VAT.20", "Control account bridge", "reconciliation", "linked", "430", ["Opening", "Movement", "Payments", "Adjustments", "Closing", "Return", "Difference", "Explanation"]],
    ["A17", "A17.03", "VAT.30", "Output VAT and turnover", "reconciliation", "linked", "430", ["Period", "Taxable sales", "Other supplies", "Revenue", "Output VAT", "Difference", "Reference"]],
    ["A17", "A17.04", "VAT.40", "Year-end and presentation", "presentation-and-disclosure", "linked", "430", ["Item", "Period", "Subsequent payment", "Balance", "Classification", "Note"]],

    // P5 - A18 Finance costs (3)
    ["A18", "A18.01", "FC.10", "Interest-bearing facilities", "reconciliation", "linked", "750.40-G", ["Facility", "Loan ref", "Statement cost", "Ledger interest", "Fees", "Unmatched amount"]],
    ["A18", "A18.02", "FC.20", "Interest recalculation", "recalculation", "linked", "750.40-G", ["Facility", "Start", "End", "Principal", "Rate", "Day basis", "Expected", "Ledger interest", "GL difference"]],
    ["A18", "A18.03", "FC.30", "Accrual and presentation", "presentation-and-disclosure", "linked", "750.40-G", ["Facility", "Last payment", "Opening accrual", "Interest incurred", "Cash interest", "Year-end accrual", "Subsequent settlement", "AFS line"]],

    // P5 - A19 Other income (3)
    ["A19", "A19.01", "OI.10", "Income classification", "presentation-and-disclosure", "linked", "700", ["Source", "Account", "Description", "Agreement", "Income type", "Statement line"]],
    ["A19", "A19.02", "OI.20", "Receipt verification", "substantive-testing", "linked", "700", ["Ledger ref", "Ledger amount", "Underlying document", "Entitlement date", "Bank ref", "Document amount", "Difference"]],
    ["A19", "A19.03", "OI.30", "Completeness and cut-off", "completeness-cutoff", "linked", "700", ["Independent source", "Source date", "Receipt", "Accrued amount", "GL date", "Period", "Difference"]],

    // P6 - A20 Journals and management override (4)
    ["A20", "A20.01", "JM.10", "Population control", "journals-and-override", "file-wide", null, ["Source", "Period", "Posting count", "Debits", "Credits", "TB movement", "Unmatched accounts"]],
    ["A20", "A20.02", "JM.20", "Selection criteria", "journals-and-override", "file-wide", null, ["Journal ID", "User", "Posting time", "Accounts", "Amount", "Risk indicator", "Selection basis"]],
    ["A20", "A20.03", "JM.30", "Journal evidence", "journals-and-override", "file-wide", null, ["Journal ID", "Rationale", "Approver", "Support ref", "Recognition", "Recalculated amount", "Correct period"]],
    ["A20", "A20.04", "JM.40", "Audit adjustments", "journals-and-override", "file-wide", null, ["Reference", "Type", "Description", "Debit", "Credit", "Source", "Approval", "Posting status"]],

    // P6 - A21 Related parties (4)
    ["A21", "A21.01", "RP.10", "Relationship register", "governance-and-evaluation", "file-wide", null, ["Party", "Relationship", "Control basis", "Effective dates", "Declaration", "Independent source"]],
    ["A21", "A21.02", "RP.20", "Transaction terms", "governance-and-evaluation", "file-wide", null, ["Party", "Type", "Agreement", "Amount", "Authorisation", "Comparable terms", "Support"]],
    ["A21", "A21.03", "RP.30", "Outstanding balances", "governance-and-evaluation", "file-wide", null, ["Party", "Opening", "Transactions", "Settlements", "Closing", "Confirmation", "Security"]],
    ["A21", "A21.04", "RP.40", "Remuneration and disclosure", "presentation-and-disclosure", "file-wide", null, ["Party", "Role", "Compensation", "Other dealings", "Outstanding amount", "AFS note"]],

    // P6 - A22 Subsequent events and going concern (4)
    ["A22", "A22.01", "SE.10", "Events register", "governance-and-evaluation", "file-wide", null, ["Source", "Date reviewed", "Event date", "Event", "Year-end condition", "Amount", "Evidence"]],
    ["A22", "A22.02", "SE.20", "Adjustment or disclosure", "governance-and-evaluation", "file-wide", null, ["Event", "Conditions at year-end", "Assessment", "Financial effect", "Journal ref", "Note ref"]],
    ["A22", "A22.03", "SE.30", "Cash flow and sensitivities", "governance-and-evaluation", "file-wide", null, ["Period", "Opening cash", "Inflows", "Outflows", "Funding", "Headroom", "Downside case"]],
    ["A22", "A22.04", "SE.40", "Funding and commitments", "governance-and-evaluation", "file-wide", null, ["Facility", "Expiry", "Covenant", "Available funding", "Support evidence", "Management response"]],

    // P6 - A23 Inventory (8)
    ["A23", "A23.01", "INV.10", "Inventory analysis", "analytical-review", "template", null, ["Class", "Opening", "Closing", "Cost of sales", "Inventory days", "PY days", "Listing", "TB", "Difference"]],
    ["A23", "A23.02", "INV.20", "Count attendance", "existence-and-rights", "template", null, ["Site", "Date", "Count team", "Instructions", "Sheet sequence", "Last receipt", "Last dispatch", "Movements", "Condition"]],
    ["A23", "A23.03", "INV.30", "Existence and completeness", "existence-and-rights", "template", null, ["Direction", "Site", "Stock code", "Unit", "Client count", "Auditor count", "Variance", "Recount", "Explanation", "Final listing"]],
    ["A23", "A23.04", "INV.40", "Cut-off and count roll-forward", "completeness-cutoff", "template", null, ["Stock code", "Count date", "Receipt ref", "Dispatch ref", "Movement date", "Units", "GL period", "Year-end quantity", "Difference"]],
    ["A23", "A23.05", "INV.50", "Cost and conversion", "substantive-testing", "template", null, ["Stock code", "Method", "Invoice", "Unit cost", "Freight", "Discount", "Labour", "Overhead", "Recalculated cost", "Difference"]],
    ["A23", "A23.06", "INV.60", "Net realisable value", "substantive-testing", "template", null, ["Stock code", "Age", "Condition", "Unit cost", "Quantity", "Selling price", "Completion costs", "Selling costs", "NRV", "Write-down", "Difference"]],
    ["A23", "A23.07", "INV.70", "Ownership and goods in transit", "completeness-cutoff", "template", null, ["Shipment", "Supplier", "Delivery terms", "Transfer date", "Location", "Third-party confirmation", "Amount", "Period"]],
    ["A23", "A23.08", "INV.80", "Journals and presentation", "presentation-and-disclosure", "template", null, ["Class", "Journal", "Amount", "Support", "Approval", "Pledge", "AFS note", "Difference"]],

    // P6 - A24 Investment property (5)
    ["A24", "A24.01", "IP.10", "Ownership and use", "existence-and-rights", "template", null, ["Property", "Title deed", "Occupant", "Lease dates", "Use", "Restrictions"]],
    ["A24", "A24.02", "IP.20", "Property movement without depreciation", "roll-forward", "template", null, ["Property", "Opening value", "Additions", "Transfers", "Disposals", "Value change", "Closing value", "TB difference"]],
    ["A24", "A24.03", "IP.30", "Property movement with depreciation", "roll-forward", "template", null, ["Property", "Cost", "Residual value", "Useful life", "In-use date", "Charge", "Impairment", "Closing value"]],
    ["A24", "A24.04", "IP.40", "Valuation evidence", "substantive-testing", "template", null, ["Property", "Valuer", "Valuation date", "Basis", "Comparables", "Assumptions", "Estimate", "Variance"]],
    ["A24", "A24.05", "IP.50", "Transfers and disposals", "presentation-and-disclosure", "template", null, ["Property", "Change date", "Use evidence", "Proceeds", "Carrying value", "Gain or loss", "Note ref"]],

    // P6 - A25 Other financial assets (5)
    ["A25", "A25.01", "FA.10", "Non-group holdings", "existence-and-rights", "template", null, ["Issuer", "Instrument", "Units", "Custodian", "Owner", "Restriction", "Confirmation"]],
    ["A25", "A25.02", "FA.20", "Holding movements", "roll-forward", "template", null, ["Instrument", "Opening", "Acquisitions", "Disposals", "Reinvestment", "Value change", "Closing", "TB difference"]],
    ["A25", "A25.03", "FA.30", "Valuation and recoverability", "substantive-testing", "template", null, ["Instrument", "Measurement basis", "Price source", "Units", "Valuation", "Carrying value", "Impairment"]],
    ["A25", "A25.04", "FA.40", "Shareholder and third-party loans", "substantive-testing", "template", null, ["Borrower", "Agreement", "Direction", "Rate", "Opening", "Advances", "Repayments", "Closing"]],
    ["A25", "A25.05", "FA.50", "Presentation and income", "presentation-and-disclosure", "template", null, ["Holding", "Maturity", "Classification", "Income ref", "Related party", "Security", "Note ref"]],

    // P6 - A26 Investment income (3)
    ["A26", "A26.01", "II.10", "Interest by source", "substantive-testing", "template", null, ["Institution", "Account", "Certificate", "Statement income", "GL interest", "Accrual", "Difference"]],
    ["A26", "A26.02", "II.20", "Loan interest", "recalculation", "template", null, ["Loan", "Average balance", "Rate", "Period", "Expected", "Recognised", "Variance"]],
    ["A26", "A26.03", "II.30", "Dividend income", "substantive-testing", "template", null, ["Holding", "Local or foreign", "Entitlement", "Declaration", "Gross", "Withholding", "Receipt", "GL date"]],

    // P6 - A27 Intangible assets (3)
    ["A27", "A27.01", "IA.10", "Rights and recognition", "existence-and-rights", "template", null, ["Asset", "Agreement", "Term", "Cost", "Control", "Useful life", "Support"]],
    ["A27", "A27.02", "IA.20", "Movement and amortisation", "roll-forward", "template", null, ["Asset", "Licence agreement", "Opening", "Additions", "Available for use", "Life", "Amortisation", "Disposals", "Impairment", "Closing", "TB"]],
    ["A27", "A27.03", "IA.30", "Impairment and disclosure", "governance-and-evaluation", "template", null, ["Asset", "Indicator", "Evidence", "Recoverable value", "Difference", "Note"]],
  ];

  const SCHEDULE_BY_REF = new Map();
  const SCHEDULE_BY_PLAN_KEY = new Map();
  const AREA_SCHEDULES = new Map();

  RAW_SCHEDULES.forEach((entry) => {
    const def = {
      areaId: entry[0],
      planKey: entry[1],
      ref: entry[2],
      title: entry[3],
      paperType: entry[4],
      mode: entry[5],
      linkedOrLead: entry[6],
      fields: entry[7],
      fieldSlugs: entry[7].map(slugifyField),
    };
    SCHEDULE_BY_REF.set(def.ref.toUpperCase(), def);
    SCHEDULE_BY_PLAN_KEY.set(def.planKey.toUpperCase(), def);
    if (!AREA_SCHEDULES.has(def.areaId)) AREA_SCHEDULES.set(def.areaId, []);
    AREA_SCHEDULES.get(def.areaId).push(def);
  });

  function resolveScheduleMeta(areaId, schedRef) {
    const normArea = str(areaId).toUpperCase();
    const normRef = str(schedRef).toUpperCase();
    if (normRef && SCHEDULE_BY_REF.has(normRef)) {
      const d = SCHEDULE_BY_REF.get(normRef);
      if (!normArea || d.areaId === normArea) return d;
    }
    if (normRef && SCHEDULE_BY_PLAN_KEY.has(normRef)) {
      const d = SCHEDULE_BY_PLAN_KEY.get(normRef);
      if (!normArea || d.areaId === normArea) return d;
    }
    if (normArea && AREA_SCHEDULES.has(normArea)) {
      const list = AREA_SCHEDULES.get(normArea);
      if (!normRef || normRef === "AREA" || normRef === normArea) return list[0];
    }
    return null;
  }

  function getDefaultRows(areaId, schedRef) {
    const meta = resolveScheduleMeta(areaId, schedRef);
    if (!meta) return [];
    const emptyRow = {};
    meta.fields.forEach((label) => {
      emptyRow[slugifyField(label)] = "";
    });
    return [emptyRow];
  }

  /* =========================================================================
   * Dormant Check Helper (for optional template areas A23-A27)
   * ========================================================================= */

  function isDormantTemplate(meta, data, eng, rows) {
    if (meta.mode !== "template") return false;
    if (data && (data.dormant === true || data.active === false)) return true;
    const activeList = eng && Array.isArray(eng.activeTemplates) ? eng.activeTemplates : null;
    if (activeList && !activeList.includes(meta.areaId) && rows.length === 0) return true;
    if (rows.length === 0 && !(data && (data.properties || data.holdings || data.declarations || data.items || data.countRecords || data.finalListing))) {
      return true;
    }
    return false;
  }

  function emptyOpenResult(meta, dormantMsg) {
    return buildResult(meta, {
      status: "Open",
      alerts: [],
      blockers: [],
      metrics: { rowCount: 0, dormant: meta.mode === "template" },
      variances: [],
      summary: dormantMsg || `${meta.ref} (${meta.title}): awaiting input rows.`,
      rows: [],
    });
  }

  /* =========================================================================
   * P4 Evaluators (A03-A07, 41 schedules)
   * ========================================================================= */

  function evaluateA03(meta, data, eng) {
    const rows = extractRows(data);
    const linkedTotal = hasVal(data && data.linkedLeadTotal) ? round2(num(data.linkedLeadTotal))
      : (hasVal(data && data.parentExpenseTotal) ? round2(num(data.parentExpenseTotal)) : null);
    const alerts = [];
    const blockers = [];
    const variances = [];

    if (rows.length === 0) return emptyOpenResult(meta);

    if (meta.ref === "65.10") {
      let cySum = 0;
      let pySum = 0;
      let missingExp = 0;
      const threshold = hasVal(data && data.varianceThreshold) ? num(data.varianceThreshold)
        : (eng && eng.materiality && hasVal(eng.materiality.ct) ? num(eng.materiality.ct) : null);
      const evalRows = rows.map((r, i) => {
        const month = str(rowVal(r, ["Month", "Period"])) || `M${i + 1}`;
        const basic = num(rowVal(r, ["Basic pay", "basicPay"]));
        const overtime = num(rowVal(r, ["Overtime", "overtime"]));
        const bonuses = num(rowVal(r, ["Bonuses", "bonuses"]));
        const er = num(rowVal(r, ["Employer costs", "employerCosts"]));
        const rawCy = rowVal(r, ["CY total", "cyTotal", "cy"]);
        const cy = hasVal(rawCy) ? round2(num(rawCy)) : round2(basic + overtime + bonuses + er);
        const py = round2(num(rowVal(r, ["PY total", "pyTotal", "py"])));
        const movement = round2(cy - py);
        const movementPct = py === 0 ? null : round2((movement / Math.abs(py)) * 1000) / 10;
        const explanation = str(rowVal(r, ["Explanation", "explanation"]));
        cySum = round2(cySum + cy);
        pySum = round2(pySum + py);
        if (threshold != null && Math.abs(movement) > threshold && !explanation) {
          missingExp += 1;
          alerts.push(`${month}: variance ${curPrefix()}${money(movement)} exceeds threshold without Explanation.`);
        }
        return { index: i, month, cyTotal: cy, pyTotal: py, movement, movementPct, explanation };
      });
      if (missingExp > 0) blockers.push(`${missingExp} monthly payroll variance(s) missing Explanation.`);
      return buildResult(meta, {
        alerts,
        blockers,
        variances,
        metrics: {
          rowCount: evalRows.length,
          cyTotal: cySum,
          pyTotal: pySum,
          movement: round2(cySum - pySum),
          movementPct: pySum === 0 ? null : round2(((cySum - pySum) / Math.abs(pySum)) * 1000) / 10,
          linkedLeadRef: "750.40-D",
          linkedExpenseTotal: linkedTotal != null ? linkedTotal : cySum,
          linkedExpenseTotalUnchanged: true,
        },
        rows: evalRows,
      });
    }

    if (meta.ref === "65.20") {
      let payrollSum = 0;
      let glSum = 0;
      let diffAbs = 0;
      let unsupported = 0;
      const evalRows = rows.map((r, i) => {
        const comp = str(rowVal(r, ["Component", "Month"])) || `Row ${i + 1}`;
        const taxable = num(rowVal(r, ["Taxable pay", "taxablePay"]));
        const adj = num(rowVal(r, ["Adjustments", "adjustments"]));
        const er = num(rowVal(r, ["Employer costs", "employerCosts"]));
        const rawPay = rowVal(r, ["Payroll total", "payrollTotal"]);
        const payrollTotal = hasVal(rawPay) ? round2(num(rawPay)) : round2(taxable + adj + er);
        const gl = round2(num(rowVal(r, ["GL", "gl", "glAmount"])));
        const diff = round2(payrollTotal - gl);
        const support = str(rowVal(r, ["Support", "support"]));
        payrollSum = round2(payrollSum + payrollTotal);
        glSum = round2(glSum + gl);
        diffAbs = round2(diffAbs + Math.abs(diff));
        if (Math.abs(adj) > EPS && !support) {
          unsupported += 1;
          alerts.push(`${comp}: adjustment ${curPrefix()}${money(adj)} lacks Support.`);
        }
        if (Math.abs(diff) > EPS) {
          variances.push({ label: `${comp} payroll vs GL`, amount: diff });
          alerts.push(`${comp}: payroll vs GL difference ${curPrefix()}${money(diff)}.`);
        }
        return { index: i, component: comp, payrollTotal, gl, difference: diff, support };
      });
      if (unsupported > 0) blockers.push(`${unsupported} payroll adjustment(s) missing Support.`);
      return buildResult(meta, {
        alerts,
        blockers,
        variances,
        metrics: {
          rowCount: evalRows.length,
          payrollTotal: payrollSum,
          glTotal: glSum,
          absDifference: diffAbs,
          linkedLeadRef: "750.40-D",
          parentExpenseTotal: linkedTotal != null ? linkedTotal : glSum,
          linkedExpenseTotalUnchanged: true,
          payrollControls630LinkedSeparately: true,
        },
        rows: evalRows,
      });
    }

    if (meta.ref === "65.30") {
      let emp201Sum = 0;
      let bankSum = 0;
      let lateCount = 0;
      let shortCount = 0;
      const evalRows = rows.map((r, i) => {
        const period = str(rowVal(r, ["Period", "period"])) || `P${i + 1}`;
        const paye = num(rowVal(r, ["Income tax withheld", "incomeTaxWithheld", "PAYE", "paye"]));
        const uif = num(rowVal(r, ["Social security", "socialSecurity", "UIF", "uif"]));
        const sdl = num(rowVal(r, ["Employer payroll levy", "employerPayrollLevy", "SDL", "sdl"]));
        const rawTot = rowVal(r, ["Declaration total", "declarationTotal", "EMP201 total", "emp201Total"]);
        const emp201Total = hasVal(rawTot) ? round2(num(rawTot)) : round2(paye + uif + sdl);
        const bankAmount = round2(num(rowVal(r, ["Bank amount", "bankAmount"])));
        const dueDate = str(rowVal(r, ["Due date", "dueDate"]));
        const paidDate = str(rowVal(r, ["Paid date", "paidDate"]));
        const payrollTotal = hasVal(rowVal(r, ["Payroll total", "payrollTotal"])) ? round2(num(rowVal(r, ["Payroll total", "payrollTotal"]))) : null;
        const diff = round2(emp201Total - bankAmount);
        const late = Boolean(parseIsoDate(dueDate) && parseIsoDate(paidDate) && paidDate > dueDate);
        emp201Sum = round2(emp201Sum + emp201Total);
        bankSum = round2(bankSum + bankAmount);
        if (late) {
          lateCount += 1;
          alerts.push(`${period}: Payroll tax return paid ${paidDate} after due date ${dueDate}.`);
        }
        if (Math.abs(diff) > EPS) {
          shortCount += 1;
          variances.push({ label: `${period} Payroll tax return vs bank`, amount: diff });
          alerts.push(`${period}: Payroll tax return ${curPrefix()}${money(emp201Total)} vs Bank ${curPrefix()}${money(bankAmount)} (diff ${curPrefix()}${money(diff)}).`);
        }
        if (payrollTotal != null && Math.abs(emp201Total - payrollTotal) > EPS) {
          const pDiff = round2(emp201Total - payrollTotal);
          variances.push({ label: `${period} Payroll tax return vs payroll`, amount: pDiff });
          alerts.push(`${period}: Payroll tax return vs Payroll statutory total diff ${curPrefix()}${money(pDiff)}.`);
        }
        return { index: i, period, emp201Total, bankAmount, difference: diff, late };
      });
      const rawAnnual = hasVal(data && data.annualReconTotal) ? data.annualReconTotal : (data && data.emp501AnnualTotal);
      const emp501Annual = hasVal(rawAnnual) ? round2(num(rawAnnual)) : null;
      const emp501TieVariance = emp501Annual != null ? round2(emp201Sum - emp501Annual) : null;
      if (emp501TieVariance != null && Math.abs(emp501TieVariance) > EPS) {
        variances.push({ label: "Annual payroll tax declarations vs annual recon", amount: emp501TieVariance });
        alerts.push(`Annual payroll recon tie variance ${curPrefix()}${money(emp501TieVariance)}.`);
      }
      return buildResult(meta, {
        alerts,
        blockers,
        variances,
        metrics: {
          rowCount: evalRows.length,
          emp201Total: emp201Sum,
          bankTotal: bankSum,
          latePaymentCount: lateCount,
          paymentVarianceCount: shortCount,
          emp501TieVariance,
        },
        rows: evalRows,
      });
    }

    if (meta.ref === "65.40") {
      let netSum = 0;
      let eftSum = 0;
      let shortCount = 0;
      let unverifiedDocs = 0;
      const shortPayments = [];
      const evalRows = rows.map((r, i) => {
        const empCode = str(rowVal(r, ["Employee code", "employeeCode", "employee"])) || `EMP-${i + 1}`;
        const period = str(rowVal(r, ["Period", "Month", "period", "month"])) || `P${i + 1}`;
        const hrFile = str(rowVal(r, ["HR file", "hrFile"]));
        const contract = str(rowVal(r, ["Contract", "contract"]));
        const gross = round2(num(rowVal(r, ["Payslip gross", "payslipGross", "gross"])));
        const deductions = round2(num(rowVal(r, ["Deductions", "deductions"])));
        const rawNet = rowVal(r, ["Net pay", "netPay", "payslipNet"]);
        const netPay = (hasVal(rowVal(r, ["Payslip gross", "payslipGross", "gross"])) && hasVal(rowVal(r, ["Deductions", "deductions"])))
          ? round2(gross - deductions)
          : round2(num(rawNet));
        const bankEft = round2(num(rowVal(r, ["Bank EFT", "bankEft", "eftAmount", "paidAmount"])));
        const diff = round2(netPay - bankEft);
        netSum = round2(netSum + netPay);
        eftSum = round2(eftSum + bankEft);
        const hasDiff = Math.abs(diff) > EPS;
        const missingSupport = (hasVal(rowVal(r, ["HR file", "hrFile"])) || hasVal(rowVal(r, ["Contract", "contract"])))
          ? (!hrFile || !contract)
          : false;
        if (hasDiff) {
          shortCount += 1;
          shortPayments.push({ employeeCode: empCode, period, netPay, bankEft, difference: diff });
          variances.push({ label: `${empCode} (${period}) short/EFT variance`, amount: diff });
          alerts.push(`Short/mismatch payment flagged for ${empCode} in ${period}: payslip net ${curPrefix()}${money(netPay)} vs bank EFT ${curPrefix()}${money(bankEft)} (diff ${curPrefix()}${money(diff)}).`);
        }
        if (missingSupport) {
          unverifiedDocs += 1;
          alerts.push(`${empCode} (${period}): HR file or Contract approval missing.`);
        }
        return {
          index: i,
          employeeCode: empCode,
          period,
          netPay,
          bankEft,
          difference: diff,
          shortPayment: diff > EPS,
          canMarkVerified: !hasDiff && !missingSupport,
        };
      });
      if (unverifiedDocs > 0) blockers.push(`${unverifiedDocs} employee row(s) missing HR file or Contract approval.`);
      return buildResult(meta, {
        status: shortCount > 0 ? "Exception" : (blockers.length > 0 ? "Blocked" : "Agreed"),
        alerts,
        blockers,
        variances,
        metrics: {
          rowCount: evalRows.length,
          netPayTotal: netSum,
          bankEftTotal: eftSum,
          shortPaymentCount: shortCount,
          shortPayments,
          linkedLeadRef: "750.40-D",
          parentExpenseTotal: linkedTotal,
          linkedExpenseTotalUnchanged: true,
        },
        rows: evalRows,
      });
    }

    if (meta.ref === "65.50") {
      let missingCount = 0;
      const evalRows = rows.map((r, i) => {
        const emp = str(rowVal(r, ["Employee code", "employeeCode"])) || `EMP-${i + 1}`;
        const taxBasis = str(rowVal(r, ["Tax basis", "taxBasis"]));
        const irp5 = str(rowVal(r, ["IRP5 ref", "irp5Ref"]));
        const paye = num(rowVal(r, ["PAYE", "paye", "Income tax withheld", "incomeTaxWithheld"]));
        const uif = num(rowVal(r, ["UIF", "uif", "Social security", "socialSecurity"]));
        const sdl = num(rowVal(r, ["SDL", "sdl", "Employer payroll levy", "employerPayrollLevy"]));
        const rawRec = rowVal(r, ["Recalculated", "recalculated"]);
        const recalc = hasVal(rawRec) ? round2(num(rawRec)) : round2(paye + uif + sdl);
        const payslip = round2(num(rowVal(r, ["Payslip", "payslip"])));
        const diff = round2(payslip - recalc);
        if (!taxBasis || !irp5) {
          missingCount += 1;
          alerts.push(`${emp}: missing Tax basis or IRP5 ref.`);
        }
        if (Math.abs(diff) > EPS) {
          variances.push({ label: `${emp} statutory deduction diff`, amount: diff });
          alerts.push(`${emp}: Payslip vs Recalculated statutory deduction diff ${curPrefix()}${money(diff)}.`);
        }
        return { index: i, employeeCode: emp, recalculated: recalc, payslip, difference: diff };
      });
      return buildResult(meta, {
        alerts,
        blockers,
        variances,
        metrics: { rowCount: evalRows.length, missingSupportCount: missingCount },
        rows: evalRows,
      });
    }

    if (meta.ref === "65.60") {
      let grossSum = 0;
      let afsSum = 0;
      let missingRegOrApp = 0;
      const evalRows = rows.map((r, i) => {
        const dir = str(rowVal(r, ["Director ref", "directorRef", "director"])) || `DIR-${i + 1}`;
        const regRef = str(rowVal(r, ["Register ref", "registerRef"]));
        const approval = str(rowVal(r, ["Approval", "approval"]));
        const gross = round2(
          num(rowVal(r, ["Salary", "salary"]))
          + num(rowVal(r, ["Bonus", "bonus"]))
          + num(rowVal(r, ["Benefits", "benefits"]))
          + num(rowVal(r, ["Employer contributions", "employerContributions"]))
        );
        const afs = round2(num(rowVal(r, ["AFS amount", "afsAmount"])));
        const diff = round2(gross - afs);
        grossSum = round2(grossSum + gross);
        afsSum = round2(afsSum + afs);
        if (!regRef || !approval) {
          missingRegOrApp += 1;
          alerts.push(`${dir}: missing statutory Register ref (805) or written Approval.`);
        }
        if (Math.abs(diff) > EPS) {
          variances.push({ label: `${dir} vs AFS remuneration`, amount: diff });
          alerts.push(`${dir}: gross ${curPrefix()}${money(gross)} vs AFS ${curPrefix()}${money(afs)}.`);
        }
        return { index: i, directorRef: dir, grossTotal: gross, afsAmount: afs, difference: diff };
      });
      if (missingRegOrApp > 0) blockers.push(`${missingRegOrApp} director(s) missing Register ref or Approval.`);
      return buildResult(meta, {
        alerts,
        blockers,
        variances,
        metrics: { rowCount: evalRows.length, grossTotal: grossSum, afsTotal: afsSum },
        rows: evalRows,
      });
    }

    if (meta.ref === "65.70") {
      let accrualSum = 0;
      let openItems = 0;
      const evalRows = rows.map((r, i) => {
        const grp = str(rowVal(r, ["Employee group", "employeeGroup"])) || `Grp-${i + 1}`;
        const ent = num(rowVal(r, ["Entitlement", "entitlement"]));
        const rate = num(rowVal(r, ["Rate", "rate"]));
        const accrual = round2(num(rowVal(r, ["Accrual", "accrual"])));
        const rawRec = rowVal(r, ["Recalculated", "recalculated"]);
        const recalc = hasVal(rawRec) ? round2(num(rawRec)) : (rate <= 0 ? null : round2(ent * rate));
        const subPay = rowVal(r, ["Subsequent payment", "subsequentPayment"]);
        accrualSum = round2(accrualSum + accrual);
        if (recalc == null || ent <= 0 || rate <= 0) {
          openItems += 1;
          alerts.push(`${grp}: invalid/missing Entitlement or Rate (> 0 required).`);
        }
        const diff = recalc != null ? round2(accrual - recalc) : accrual;
        if (recalc != null && Math.abs(diff) > EPS) {
          variances.push({ label: `${grp} accrual variance`, amount: diff });
          alerts.push(`${grp}: Accrual vs Recalculated diff ${curPrefix()}${money(diff)}.`);
        }
        if (accrual > EPS && !hasVal(subPay)) {
          openItems += 1;
          alerts.push(`${grp}: unpaid year-end accrual has no Subsequent payment evidence.`);
        }
        return { index: i, employeeGroup: grp, accrual, recalculated: recalc, difference: diff };
      });
      return buildResult(meta, {
        alerts,
        blockers,
        variances,
        metrics: { rowCount: evalRows.length, accrualTotal: accrualSum, openItemCount: openItems },
        rows: evalRows,
      });
    }

    if (meta.ref === "65.80") {
      let totalAdj = 0;
      let missingGate = 0;
      const evalRows = rows.map((r, i) => {
        const jRef = str(rowVal(r, ["Journal ref", "journalRef"])) || `JNL-${i + 1}`;
        const amt = round2(num(rowVal(r, ["Amount", "amount"])));
        const support = str(rowVal(r, ["Payroll support", "payrollSupport", "support"]));
        const approval = str(rowVal(r, ["Approval", "approval"]));
        totalAdj = round2(totalAdj + amt);
        const gateOpen = !support || !approval;
        if (gateOpen) {
          missingGate += 1;
          alerts.push(`${jRef}: missing Payroll support or Approval — follow-up remains Open.`);
        }
        return { index: i, journalRef: jRef, amount: amt, gateOpen };
      });
      if (missingGate > 0) blockers.push(`${missingGate} payroll journal(s) missing Approval or Payroll support.`);
      return buildResult(meta, {
        alerts,
        blockers,
        variances,
        metrics: { rowCount: evalRows.length, totalManualAdjustments: totalAdj, unapprovedCount: missingGate },
        rows: evalRows,
      });
    }

    // 65.90 Presentation and disclosure
    const seenAccounts = new Map();
    let payrollTot = 0;
    let afsTot = 0;
    let dupAccounts = 0;
    const evalRows = rows.map((r, i) => {
      const acc = str(rowVal(r, ["GL account", "glAccount", "account"]));
      const cls = str(rowVal(r, ["Cost classification", "costClassification"]));
      const pAmt = round2(num(rowVal(r, ["Payroll amount", "payrollAmount"])));
      const aAmt = round2(num(rowVal(r, ["AFS amount", "afsAmount"])));
      const diff = round2(pAmt - aAmt);
      payrollTot = round2(payrollTot + pAmt);
      afsTot = round2(afsTot + aAmt);
      if (acc) {
        if (!seenAccounts.has(acc)) seenAccounts.set(acc, new Set());
        seenAccounts.get(acc).add(cls || "Unspecified");
      }
      if (Math.abs(diff) > EPS) {
        variances.push({ label: `${acc || `Row ${i + 1}`} disclosure diff`, amount: diff });
        alerts.push(`${acc || `Row ${i + 1}`}: Payroll vs AFS disclosure diff ${curPrefix()}${money(diff)}.`);
      }
      return { index: i, glAccount: acc, costClassification: cls, payrollAmount: pAmt, afsAmount: aAmt, difference: diff };
    });
    seenAccounts.forEach((set, acc) => {
      if (set.size > 1) {
        dupAccounts += 1;
        blockers.push(`Account ${acc} classified in multiple buckets (${Array.from(set).join(", ")}) — double-count blocked.`);
      }
    });
    return buildResult(meta, {
      alerts,
      blockers,
      variances,
      metrics: {
        rowCount: evalRows.length,
        payrollTotal: payrollTot,
        afsTotal: afsTot,
        duplicateClassificationCount: dupAccounts,
        linkedLeadRef: "750.40-D",
        linkedExpenseTotalUnchanged: true,
      },
      rows: evalRows,
    });
  }

  function evaluateA04(meta, data, eng) {
    const rows = extractRows(data);
    const yearEnd = (data && data.yearEnd) || (eng && eng.yearEnd) || "";
    const alerts = [];
    const blockers = [];
    const variances = [];
    if (rows.length === 0) return emptyOpenResult(meta);

    if (meta.ref === "305.10") {
      let costOpenSum = 0;
      let addSum = 0;
      let dispSum = 0;
      let trfSum = 0;
      let costCloseSum = 0;
      let accDepSum = 0;
      let impSum = 0;
      let carryingSum = 0;
      let tbSum = 0;
      const evalRows = rows.map((r, i) => {
        const cls = str(rowVal(r, ["Asset class", "assetClass", "class"])) || `Class-${i + 1}`;
        const costOpening = round2(num(rowVal(r, ["Cost opening", "costOpening", "openingCost"])));
        const additions = round2(num(rowVal(r, ["Additions", "additions"])));
        const disposals = round2(num(rowVal(r, ["Disposals", "disposals"])));
        const transfers = round2(num(rowVal(r, ["Transfers", "transfers"])));
        const costClosing = round2(costOpening + additions - disposals + transfers);
        // Copied from the trial balance these are negative, typed as a deduction they are not.
        const accumDep = Math.abs(round2(num(rowVal(r, ["Accumulated depreciation", "accumulatedDepreciation", "accumDepreciation"]))));
        const impairment = Math.abs(round2(num(rowVal(r, ["Impairment", "impairment"]))));
        const carrying = round2(costClosing - accumDep - impairment);
        const hasTb = hasVal(rowVal(r, ["TB", "tb", "tbBalance"]));
        const tb = hasTb ? round2(num(rowVal(r, ["TB", "tb", "tbBalance"]))) : 0;
        const diff = hasTb ? round2(carrying - tb) : 0;
        costOpenSum = round2(costOpenSum + costOpening);
        addSum = round2(addSum + additions);
        dispSum = round2(dispSum + disposals);
        trfSum = round2(trfSum + transfers);
        costCloseSum = round2(costCloseSum + costClosing);
        accDepSum = round2(accDepSum + accumDep);
        impSum = round2(impSum + impairment);
        carryingSum = round2(carryingSum + carrying);
        tbSum = round2(tbSum + tb);
        if (hasTb && Math.abs(diff) > EPS) {
          variances.push({ label: `${cls} carrying vs TB`, amount: diff });
          alerts.push(`${cls}: carrying value ${curPrefix()}${money(carrying)} vs TB ${curPrefix()}${money(tb)} (difference ${curPrefix()}${money(diff)}).`);
        }
        return {
          index: i,
          assetClass: cls,
          costOpening,
          additions,
          disposals,
          transfers,
          costClosing,
          accumulatedDepreciation: accumDep,
          impairment,
          carryingValue: carrying,
          tb: hasTb ? tb : null,
          difference: hasTb ? diff : null,
        };
      });
      const totalDiff = round2(carryingSum - tbSum);
      return buildResult(meta, {
        status: variances.length > 0 ? "Exception" : "Agreed",
        alerts,
        blockers,
        variances,
        metrics: {
          rowCount: evalRows.length,
          costOpening: costOpenSum,
          additions: addSum,
          disposals: dispSum,
          transfers: trfSum,
          costClosing: costCloseSum,
          accumulatedDepreciation: accDepSum,
          impairment: impSum,
          carryingValue: carryingSum,
          tbTotal: tbSum,
          variance: totalDiff,
          autoBalanceDisabled: true,
        },
        rows: evalRows,
      });
    }

    if (meta.ref === "305.20") {
      let glTotal = 0;
      let capTotal = 0;
      let missingGate = 0;
      const evalRows = rows.map((r, i) => {
        const id = str(rowVal(r, ["Asset ID", "assetId"])) || `AST-${i + 1}`;
        const glCost = round2(num(rowVal(r, ["GL cost", "glCost"])));
        const invAmt = round2(num(rowVal(r, ["Invoice amount", "invoiceAmount"])));
        const vat = round2(num(rowVal(r, ["VAT", "vat"])));
        const direct = round2(num(rowVal(r, ["Direct costs", "directCosts"])));
        const approval = str(rowVal(r, ["Approval", "approval"]));
        const ready = str(rowVal(r, ["Ready for use", "readyForUse"]));
        const vatRegistered = (r && r.vatRegistered !== false);
        const capCost = round2(invAmt + direct);
        const diff = round2(glCost - capCost);
        glTotal = round2(glTotal + glCost);
        capTotal = round2(capTotal + capCost);
        if (vatRegistered && vat > EPS && Math.abs(glCost - (invAmt + vat + direct)) <= EPS) {
          alerts.push(`${id}: claimable VAT ${curPrefix()}${money(vat)} capitalised into GL cost.`);
        }
        if (Math.abs(diff) > EPS) {
          variances.push({ label: `${id} GL vs capitalised cost`, amount: diff });
          alerts.push(`${id}: GL cost vs Capitalised cost diff ${curPrefix()}${money(diff)}.`);
        }
        if (!approval || !ready || (yearEnd && isPostYearEndDate(ready, yearEnd))) {
          missingGate += 1;
          alerts.push(`${id}: missing Approval or valid Ready-for-use date (<= YE).`);
        }
        return { index: i, assetId: id, glCost, capitalisedCost: capCost, difference: diff };
      });
      if (missingGate > 0) blockers.push(`${missingGate} addition(s) missing Approval or Ready-for-use date.`);
      return buildResult(meta, {
        alerts,
        blockers,
        variances,
        metrics: { rowCount: evalRows.length, glCostTotal: glTotal, capitalisedCostTotal: capTotal },
        rows: evalRows,
      });
    }

    if (meta.ref === "305.30") {
      let total = 0;
      let capMissing = 0;
      const evalRows = rows.map((r, i) => {
        const amt = round2(num(rowVal(r, ["Amount", "amount"])));
        const capOrExp = str(rowVal(r, ["Capital or expense", "capitalOrExpense"]));
        const assetLink = str(rowVal(r, ["Asset link", "assetLink"]));
        const reason = str(rowVal(r, ["Reason", "reason"]));
        total = round2(total + amt);
        if (/capital/i.test(capOrExp) && (!assetLink || !reason)) {
          capMissing += 1;
          alerts.push(`Row ${i + 1}: Capital classification requires Asset link and Reason.`);
        }
        return { index: i, amount: amt, capitalOrExpense: capOrExp };
      });
      if (capMissing > 0) blockers.push(`${capMissing} capitalised repair(s) missing Asset link or Reason.`);
      return buildResult(meta, { alerts, blockers, variances, metrics: { rowCount: evalRows.length, scannedRepairsTotal: total }, rows: evalRows });
    }

    if (meta.ref === "305.40") {
      let farToFloorCount = 0;
      let floorToFarCount = 0;
      let farToFloorMissing = 0;
      let floorToFarMissing = 0;
      const evalRows = rows.map((r, i) => {
        const dirRaw = str(rowVal(r, ["Direction", "direction"]));
        const assetId = str(rowVal(r, ["Asset ID", "assetId"])) || `AST-${i + 1}`;
        const match = str(rowVal(r, ["Match status", "matchStatus"])) || "Open";
        const isFloorToFar = /floor[-\s]?to[-\s]?far/i.test(dirRaw);
        const isFarToFloor = /far[-\s]?to[-\s]?floor/i.test(dirRaw);
        const isMatched = /^matched$/i.test(match);
        if (isFloorToFar) {
          floorToFarCount += 1;
          if (!isMatched) {
            floorToFarMissing += 1;
            alerts.push(`Floor-to-FAR gap: observed asset ${assetId} missing from FAR (${match}).`);
          }
        } else if (isFarToFloor || dirRaw === "") {
          farToFloorCount += 1;
          if (!isMatched) {
            farToFloorMissing += 1;
            alerts.push(`FAR-to-Floor gap: FAR asset ${assetId} not located on floor (${match}).`);
          }
        }
        return { index: i, direction: isFloorToFar ? "Floor-to-FAR" : "FAR-to-Floor", assetId, matchStatus: match, matched: isMatched };
      });
      const unresolved = farToFloorMissing + floorToFarMissing;
      return buildResult(meta, {
        status: unresolved > 0 ? "Exception" : "Agreed",
        alerts,
        blockers,
        variances,
        metrics: {
          rowCount: evalRows.length,
          farToFloorCount,
          floorToFarCount,
          farToFloorMissingCount: farToFloorMissing,
          floorToFarMissingCount: floorToFarMissing,
          unresolvedExceptionCount: unresolved,
        },
        rows: evalRows,
      });
    }

    if (meta.ref === "305.50") {
      let missingSec = 0;
      const evalRows = rows.map((r, i) => {
        const id = str(rowVal(r, ["Asset ID", "assetId"])) || `AST-${i + 1}`;
        const pledge = str(rowVal(r, ["Pledge", "pledge"]));
        const bankConf = str(rowVal(r, ["Bank confirmation", "bankConfirmation"]));
        const disc = str(rowVal(r, ["Disclosure ref", "disclosureRef"]));
        const bankPledged = /pledge|yes|ceded|security/i.test(bankConf);
        const schedPledged = /yes/i.test(pledge);
        if ((bankPledged || schedPledged) && (!schedPledged || !bankConf || !disc)) {
          missingSec += 1;
          alerts.push(`${id}: security/pledge mismatch between Bank confirmation, Pledge flag, and Disclosure ref.`);
        }
        return { index: i, assetId: id, pledge, bankConfirmation: bankConf, disclosureRef: disc };
      });
      return buildResult(meta, { alerts, blockers, variances, metrics: { rowCount: evalRows.length, securityMismatchCount: missingSec }, rows: evalRows });
    }

    if (meta.ref === "305.60") {
      let invalidLifeCount = 0;
      const evalRows = rows.map((r, i) => {
        const id = str(rowVal(r, ["Asset ID", "assetId"])) || `AST-${i + 1}`;
        const cost = round2(num(rowVal(r, ["Cost", "cost"])));
        const residual = round2(num(rowVal(r, ["Residual value", "residualValue"])));
        const life = num(rowVal(r, ["Useful life", "usefulLife"]));
        const months = hasVal(rowVal(r, ["Months", "months"])) ? num(rowVal(r, ["Months", "months"])) : 12;
        const charge = round2(num(rowVal(r, ["Client charge", "clientCharge"])));
        const ready = str(rowVal(r, ["Ready for use", "readyForUse"]));
        const depBase = Math.max(0, round2(cost - residual));
        const recalc = life <= 0 ? null : round2(Math.min(depBase, (depBase / life) * (months / 12)));
        const diff = recalc == null ? null : round2(charge - recalc);
        if (life <= 0) {
          invalidLifeCount += 1;
          alerts.push(`${id}: Useful life <= 0 — division guarded, recalculation unavailable.`);
        }
        if (yearEnd && ready && isPostYearEndDate(ready, yearEnd) && charge > EPS) {
          alerts.push(`${id}: depreciated before Ready-for-use date ${ready} (> YE ${yearEnd}).`);
        }
        if (diff != null && Math.abs(diff) > EPS) {
          variances.push({ label: `${id} depreciation variance`, amount: diff });
          alerts.push(`${id}: Client charge ${curPrefix()}${money(charge)} vs Recalculated ${curPrefix()}${money(recalc)}.`);
        }
        return { index: i, assetId: id, depreciableAmount: depBase, recalculated: recalc, clientCharge: charge, difference: diff };
      });
      return buildResult(meta, {
        status: variances.length > 0 || invalidLifeCount > 0 ? "Exception" : (alerts.length > 0 ? "Open" : "Agreed"),
        alerts,
        blockers,
        variances,
        metrics: { rowCount: evalRows.length, invalidUsefulLifeCount: invalidLifeCount },
        rows: evalRows,
      });
    }

    if (meta.ref === "305.70") {
      const evalRows = rows.map((r, i) => {
        const id = str(rowVal(r, ["Asset ID", "assetId"])) || `AST-${i + 1}`;
        const rawCost = rowVal(r, ["Cost removed", "costRemoved"]);
        const rawDep = rowVal(r, ["Depreciation removed", "depreciationRemoved"]);
        const costRem = round2(num(rawCost));
        const depRem = round2(num(rawDep));
        const carrying = round2(costRem - depRem);
        const vat = round2(num(rowVal(r, ["VAT", "vat"])));
        const proceeds = hasVal(rowVal(r, ["Bank proceeds", "bankProceeds"]))
          ? round2(num(rowVal(r, ["Bank proceeds", "bankProceeds"])) - vat)
          : round2(num(rowVal(r, ["Sale invoice", "saleInvoice"])) - vat);
        const gainLoss = round2(proceeds - carrying);
        const gl = round2(num(rowVal(r, ["GL", "gl"])));
        const diff = round2(gainLoss - gl);
        if (!hasVal(rawCost) || !hasVal(rawDep)) {
          alerts.push(`${id}: Cost removed or Depreciation removed omitted.`);
        }
        if (Math.abs(diff) > EPS) {
          variances.push({ label: `${id} disposal gain/loss variance`, amount: diff });
          alerts.push(`${id}: Gain/loss ${curPrefix()}${money(gainLoss)} vs GL ${curPrefix()}${money(gl)}.`);
        }
        return { index: i, assetId: id, carryingAmount: carrying, gainOrLoss: gainLoss, gl, difference: diff };
      });
      return buildResult(meta, { alerts, blockers, variances, metrics: { rowCount: evalRows.length }, rows: evalRows });
    }

    // 305.80 Journals and disclosure
    let unapproved = 0;
    const evalRows = rows.map((r, i) => {
      const cls = str(rowVal(r, ["Class", "class"])) || `Class-${i + 1}`;
      const jRef = str(rowVal(r, ["Journal ref", "journalRef"]));
      const approval = str(rowVal(r, ["Approval", "approval"]));
      const cost = round2(num(rowVal(r, ["Cost", "cost"])));
      const dep = round2(num(rowVal(r, ["Depreciation", "depreciation"])));
      const carrying = round2(cost - dep);
      const leadCarrying = hasVal(rowVal(r, ["Lead carrying value", "leadCarryingValue"]))
        ? round2(num(rowVal(r, ["Lead carrying value", "leadCarryingValue"])))
        : null;
      const diff = leadCarrying != null ? round2(carrying - leadCarrying) : round2(num(rowVal(r, ["Difference", "difference"])));
      if (jRef && !approval) {
        unapproved += 1;
        alerts.push(`${cls} journal ${jRef}: missing Approval.`);
      }
      if (Math.abs(diff) > EPS) {
        variances.push({ label: `${cls} AFS note tie-out`, amount: diff });
        alerts.push(`${cls}: AFS note carrying vs 305.10 variance ${curPrefix()}${money(diff)}.`);
      }
      return { index: i, class: cls, carryingAmount: carrying, difference: diff };
    });
    if (unapproved > 0) blockers.push(`${unapproved} PPE journal(s) missing Approval.`);
    return buildResult(meta, { alerts, blockers, variances, metrics: { rowCount: evalRows.length, unapprovedCount: unapproved }, rows: evalRows });
  }

  function evaluateA05(meta, data, eng) {
    const rows = extractRows(data);
    const yearEnd = (data && data.yearEnd) || (eng && eng.yearEnd) || "";
    const alerts = [];
    const blockers = [];
    const variances = [];
    if (rows.length === 0) return emptyOpenResult(meta);

    if (meta.ref === "430.10") {
      let tradeSum = 0;
      let nonTradeSum = 0;
      let crossCastErrors = 0;
      const controlAccount = hasVal(data && data.controlAccount) ? round2(num(data.controlAccount))
        : (hasVal(rowVal(rows[0], ["Control account", "controlAccount"])) ? round2(num(rowVal(rows[0], ["Control account", "controlAccount"]))) : null);
      const evalRows = rows.map((r, i) => {
        const code = str(rowVal(r, ["Debtor code", "debtorCode", "code"])) || `DEB-${i + 1}`;
        const bucket = str(rowVal(r, ["Category", "category", "type"])) || "Trade";
        const c0 = num(rowVal(r, ["Current", "current"]));
        const c30 = num(rowVal(r, ["30 days", "d30", "days30"]));
        const c60 = num(rowVal(r, ["60 days", "d60", "days60"]));
        const c90 = num(rowVal(r, ["90 days", "d90", "days90"]));
        const c120 = num(rowVal(r, ["120+ days", "d120", "days120"]));
        const calcTotal = round2(c0 + c30 + c60 + c90 + c120);
        const rawTot = rowVal(r, ["Total", "total"]);
        const enteredTotal = hasVal(rawTot) ? round2(num(rawTot)) : calcTotal;
        const crossDiff = round2(enteredTotal - calcTotal);
        const isNonTrade = /vat|credit.*reclass|other|related/i.test(bucket);
        if (isNonTrade) {
          nonTradeSum = round2(nonTradeSum + enteredTotal);
        } else {
          tradeSum = round2(tradeSum + enteredTotal);
        }
        if (Math.abs(crossDiff) > EPS) {
          crossCastErrors += 1;
          variances.push({ label: `${code} ageing cross-cast`, amount: crossDiff });
          alerts.push(`${code}: row Total ${curPrefix()}${money(enteredTotal)} != age buckets ${curPrefix()}${money(calcTotal)}.`);
        }
        return { index: i, debtorCode: code, isNonTrade, computedTotal: calcTotal, enteredTotal, crossDiff };
      });
      const ctrlDiff = controlAccount != null ? round2(tradeSum - controlAccount) : 0;
      if (controlAccount != null && Math.abs(ctrlDiff) > EPS) {
        variances.push({ label: "Trade ageing vs Control account", amount: ctrlDiff });
        alerts.push(`Trade ageing ${curPrefix()}${money(tradeSum)} vs Control ${curPrefix()}${money(controlAccount)} (diff ${curPrefix()}${money(ctrlDiff)}).`);
      }
      return buildResult(meta, {
        alerts,
        blockers,
        variances,
        metrics: {
          rowCount: evalRows.length,
          tradeAgeingTotal: tradeSum,
          nonTradeExcludedTotal: nonTradeSum,
          controlAccount,
          controlDifference: ctrlDiff,
          crossCastErrorCount: crossCastErrors,
        },
        rows: evalRows,
      });
    }

    if (meta.ref === "430.20") {
      let mixedBasisCount = 0;
      let zeroSalesCount = 0;
      const evalRows = rows.map((r, i) => {
        const period = str(rowVal(r, ["Period", "period"])) || `P${i + 1}`;
        const avgBal = round2(num(rowVal(r, ["Average trade balance", "averageTradeBalance", "tradeBalance"])));
        const creditSales = round2(num(rowVal(r, ["Credit sales", "creditSales"])));
        const vatBasis = str(rowVal(r, ["VAT basis", "vatBasis"]));
        const balBasis = str(rowVal(r, ["Balance VAT basis", "balanceVatBasis"]));
        const salesBasis = str(rowVal(r, ["Sales VAT basis", "salesVatBasis"]));
        const badDebts = round2(num(rowVal(r, ["Bad debts", "badDebts"])));
        const allowance = round2(num(rowVal(r, ["Allowance", "allowance"])));
        const isMixed = /mixed|mismatch|incl.*excl|excl.*incl/i.test(vatBasis)
          || (balBasis && salesBasis && normKey(balBasis) !== normKey(salesBasis));
        const debtorDays = creditSales === 0 ? null : round2((avgBal / creditSales) * 365);
        const badDebtsRatio = creditSales === 0 ? null : round2((badDebts / creditSales) * 1000) / 1000;
        const allowanceRatio = creditSales === 0 ? null : round2((allowance / creditSales) * 1000) / 1000;
        if (creditSales === 0) {
          zeroSalesCount += 1;
          alerts.push(`${period}: Credit sales is zero — debtor days unavailable (no #DIV/0!).`);
        }
        if (isMixed || !vatBasis) {
          mixedBasisCount += 1;
          alerts.push(`${period}: inconsistent or missing VAT basis (${vatBasis || `${balBasis} vs ${salesBasis}`}).`);
        }
        return {
          index: i,
          period,
          averageTradeBalance: avgBal,
          creditSales,
          vatBasis: isMixed ? "Mixed" : (vatBasis || "Consistent"),
          debtorDays,
          badDebtsToSales: badDebtsRatio,
          allowanceToSales: allowanceRatio,
        };
      });
      if (mixedBasisCount > 0) blockers.push(`${mixedBasisCount} row(s) fail consistent VAT basis check.`);
      return buildResult(meta, {
        status: mixedBasisCount > 0 ? "Blocked" : (zeroSalesCount > 0 ? "Open" : "Agreed"),
        alerts,
        blockers,
        variances,
        metrics: {
          rowCount: evalRows.length,
          zeroSalesCount,
          mixedVatBasisCount: mixedBasisCount,
          debtorDays: evalRows[0] ? evalRows[0].debtorDays : null,
        },
        rows: evalRows,
      });
    }

    if (meta.ref === "430.30") {
      // Receipt allocation & post-YE invoice isolation
      const receiptUsage = new Map();
      const postYeExcluded = [];
      let totalYeBalance = 0;
      let totalValidAllocated = 0;
      let totalYeOutstanding = 0;
      let overAllocCount = 0;
      let postYeBlockedCount = 0;

      const evalRows = rows.map((r, i) => {
        const debtor = str(rowVal(r, ["Debtor", "debtor"])) || `DEB-${i + 1}`;
        const invoice = str(rowVal(r, ["Invoice", "invoice"])) || `INV-${i + 1}`;
        const invoiceDate = str(rowVal(r, ["Invoice date", "invoiceDate"]));
        const isPostYe = Boolean(r && r.isPostYearEnd === true) || (Boolean(yearEnd) && isPostYearEndDate(invoiceDate, yearEnd));
        const invBal = round2(num(rowVal(r, ["Balance", "invoiceBalance", "balance"])));
        const creditNote = round2(num(rowVal(r, ["Credit note", "creditNote"])));
        const receiptRef = str(rowVal(r, ["Receipt ref", "receiptRef", "subsequentReceiptRef"])) || (hasVal(rowVal(r, ["Subsequent receipt", "subsequentReceipt"])) ? `RCPT-${i + 1}` : "");
        const receiptAmt = round2(num(rowVal(r, ["Subsequent receipt", "subsequentReceipt", "receiptAmount"])));
        const requestedAlloc = hasVal(rowVal(r, ["Invoice allocation", "invoiceAllocation", "allocated"]))
          ? round2(num(rowVal(r, ["Invoice allocation", "invoiceAllocation", "allocated"])))
          : 0;

        if (isPostYe) {
          postYeExcluded.push({ debtor, invoice, invoiceDate, balance: invBal });
          if (requestedAlloc > EPS) {
            postYeBlockedCount += 1;
            blockers.push(`Post-YE invoice ${invoice} (${invoiceDate}) excluded from year-end receivables test; receipt allocation blocked.`);
          } else {
            alerts.push(`Post-YE invoice ${invoice} (${invoiceDate}) retained outside year-end receivables test.`);
          }
          return {
            index: i,
            debtor,
            invoice,
            invoiceDate,
            excludedPostYearEnd: true,
            balance: invBal,
            allocated: 0,
            unresolved: null,
          };
        }

        const key = receiptRef.toLowerCase();
        const prior = key ? (receiptUsage.get(key) || { used: 0, maxReceipt: receiptAmt }) : { used: 0, maxReceipt: receiptAmt };
        if (receiptAmt > prior.maxReceipt) prior.maxReceipt = receiptAmt;
        const remainingReceipt = Math.max(0, round2(prior.maxReceipt - prior.used));
        const netInvBal = Math.max(0, round2(invBal - creditNote));
        let validAlloc = requestedAlloc;
        let allocBlocked = false;

        if (requestedAlloc > netInvBal + EPS) {
          allocBlocked = true;
          overAllocCount += 1;
          validAlloc = netInvBal;
          blockers.push(`Allocation ${curPrefix()}${money(requestedAlloc)} on ${invoice} exceeds invoice balance ${curPrefix()}${money(netInvBal)}.`);
        }
        if (key && prior.maxReceipt > 0 && requestedAlloc > remainingReceipt + EPS) {
          allocBlocked = true;
          overAllocCount += 1;
          validAlloc = Math.min(validAlloc, remainingReceipt);
          blockers.push(`Receipt ${receiptRef} reused/over-allocated (requested ${curPrefix()}${money(requestedAlloc)}, remaining ${curPrefix()}${money(remainingReceipt)} of ${curPrefix()}${money(prior.maxReceipt)}).`);
        }
        if (key) {
          prior.used = round2(prior.used + validAlloc);
          receiptUsage.set(key, prior);
        }

        const unresolved = round2(netInvBal - validAlloc);
        totalYeBalance = round2(totalYeBalance + invBal);
        totalValidAllocated = round2(totalValidAllocated + validAlloc);
        totalYeOutstanding = round2(totalYeOutstanding + unresolved);

        return {
          index: i,
          debtor,
          invoice,
          invoiceDate,
          excludedPostYearEnd: false,
          balance: invBal,
          receiptRef,
          receiptAmount: receiptAmt,
          requestedAllocation: requestedAlloc,
          allocated: validAlloc,
          unresolved,
          allocationBlocked: allocBlocked,
        };
      });

      return buildResult(meta, {
        status: blockers.length > 0 ? "Blocked" : (totalYeOutstanding > EPS ? "Open" : "Agreed"),
        alerts,
        blockers,
        variances,
        metrics: {
          rowCount: evalRows.length,
          yearEndInvoiceBalance: totalYeBalance,
          validAllocatedTotal: totalValidAllocated,
          yearEndOutstanding: totalYeOutstanding,
          postYeExcludedCount: postYeExcluded.length,
          postYeExcludedInvoices: postYeExcluded,
          overAllocationCount: overAllocCount,
          postYeAllocationBlockedCount: postYeBlockedCount,
        },
        rows: evalRows,
      });
    }

    if (meta.ref === "430.40") {
      let openCount = 0;
      const evalRows = rows.map((r, i) => {
        const debtor = str(rowVal(r, ["Debtor", "debtor"])) || `DEB-${i + 1}`;
        const age = str(rowVal(r, ["Age", "age"]));
        const bal = round2(num(rowVal(r, ["Balance", "balance"])));
        const vat = round2(num(rowVal(r, ["VAT component", "vatComponent"])));
        const later = round2(num(rowVal(r, ["Later receipts", "laterReceipts"])));
        const recov = rowVal(r, ["Recoverable amount", "recoverableAmount"]);
        const dispute = str(rowVal(r, ["Dispute evidence", "disputeEvidence"]));
        const clientAllow = round2(num(rowVal(r, ["Client allowance", "clientAllowance"])));
        const exposure = Math.max(0, round2(bal - vat - num(recov) - later));
        const recalc = hasVal(rowVal(r, ["Recalculated", "recalculated"]))
          ? round2(num(rowVal(r, ["Recalculated", "recalculated"])))
          : exposure;
        const diff = round2(clientAllow - recalc);
        if (/90|120/i.test(age) && !hasVal(recov) && !dispute && clientAllow <= EPS) {
          openCount += 1;
          alerts.push(`${debtor}: overdue (${age}) with zero allowance and no Recoverable amount/Dispute evidence.`);
        }
        if (Math.abs(diff) > EPS) {
          variances.push({ label: `${debtor} allowance variance`, amount: diff });
          alerts.push(`${debtor}: Client allowance ${curPrefix()}${money(clientAllow)} vs Recalculated ${curPrefix()}${money(recalc)}.`);
        }
        return { index: i, debtor, impairmentExposure: exposure, recalculated: recalc, clientAllowance: clientAllow, difference: diff };
      });
      return buildResult(meta, { alerts, blockers, variances, metrics: { rowCount: evalRows.length, openOverdueCount: openCount }, rows: evalRows });
    }

    if (meta.ref === "430.50") {
      let creditTotal = 0;
      let missingClass = 0;
      const evalRows = rows.map((r, i) => {
        const debtor = str(rowVal(r, ["Debtor", "debtor"])) || `DEB-${i + 1}`;
        const bal = round2(num(rowVal(r, ["Balance", "balance"])));
        const rp = str(rowVal(r, ["Related party", "relatedParty"]));
        const cpBal = round2(num(rowVal(r, ["Counterparty balance", "counterpartyBalance"])));
        const propClass = str(rowVal(r, ["Proposed classification", "proposedClassification"]));
        const noteRef = str(rowVal(r, ["Note ref", "noteRef"]));
        if (bal < -EPS) {
          creditTotal = round2(creditTotal + Math.abs(bal));
          if (!propClass || !noteRef) {
            missingClass += 1;
            alerts.push(`${debtor}: credit balance ${curPrefix()}${money(Math.abs(bal))} missing Proposed classification or Note ref.`);
          }
        }
        const cpVar = rp ? round2(bal + cpBal) : 0;
        if (rp && Math.abs(cpVar) > EPS) {
          variances.push({ label: `${debtor} related-party balance variance`, amount: cpVar });
        }
        return { index: i, debtor, balance: bal, counterpartyVariance: cpVar };
      });
      return buildResult(meta, { alerts, blockers, variances, metrics: { rowCount: evalRows.length, creditBalanceTotal: creditTotal, missingClassificationCount: missingClass }, rows: evalRows });
    }

    if (meta.ref === "430.60") {
      let mismatchCount = 0;
      const evalRows = rows.map((r, i) => {
        const ref = str(rowVal(r, ["Source ref", "sourceRef"])) || `DOC-${i + 1}`;
        const delDate = str(rowVal(r, ["Delivery date", "deliveryDate"]));
        const invDate = str(rowVal(r, ["Invoice date", "invoiceDate"]));
        const glPeriod = periodSide(rowVal(r, ["GL period", "glPeriod"]), yearEnd);
        const expPeriod = periodSide(rowVal(r, ["Expected period", "expectedPeriod"]) || delDate, yearEnd);
        const amt = round2(num(rowVal(r, ["Amount", "amount"])));
        const mismatch = Boolean(glPeriod && expPeriod && glPeriod !== expPeriod);
        const diff = mismatch ? amt : 0;
        if (mismatch) {
          mismatchCount += 1;
          variances.push({ label: `${ref} cut-off variance`, amount: diff });
          alerts.push(`${ref}: delivery ${delDate} / invoice ${invDate} (${expPeriod}) posted to ${glPeriod}.`);
        }
        return { index: i, sourceRef: ref, deliveryDate: delDate, invoiceDate: invDate, glPeriod, expectedPeriod: expPeriod, difference: diff };
      });
      return buildResult(meta, { alerts, blockers, variances, metrics: { rowCount: evalRows.length, cutoffMismatchCount: mismatchCount }, rows: evalRows });
    }

    if (meta.ref === "430.70") {
      let cededTotal = 0;
      let missingDisc = 0;
      const evalRows = rows.map((r, i) => {
        const grp = str(rowVal(r, ["Debtor group", "debtorGroup"])) || `GRP-${i + 1}`;
        const cession = str(rowVal(r, ["Cession", "cession"]));
        const bankConf = str(rowVal(r, ["Bank confirmation", "bankConfirmation"]));
        const agmt = str(rowVal(r, ["Agreement", "agreement"]));
        const disc = str(rowVal(r, ["Disclosure ref", "disclosureRef"]));
        const bal = round2(num(rowVal(r, ["Balance", "balance"])));
        if (/yes/i.test(cession) || /ceded|cession|pledge/i.test(bankConf)) {
          cededTotal = round2(cededTotal + bal);
          if (!disc || !agmt || !bankConf) {
            missingDisc += 1;
            alerts.push(`${grp}: cession missing Agreement, Bank confirmation, or Disclosure ref.`);
          }
        }
        return { index: i, debtorGroup: grp, cession };
      });
      return buildResult(meta, { alerts, blockers, variances, metrics: { rowCount: evalRows.length, cededTotal, missingDisclosureCount: missingDisc }, rows: evalRows });
    }

    if (meta.ref === "430.80") {
      let invertedDates = 0;
      const hasYearEnd = parseIsoDate(yearEnd) !== null;
      if (!hasYearEnd) alerts.push("Enter the reporting period end to calculate the unexpired service period.");
      const evalRows = rows.map((r, i) => {
        const item = str(rowVal(r, ["Item", "item"])) || `PRE-${i + 1}`;
        const start = str(rowVal(r, ["Service start", "serviceStart"]));
        const end = str(rowVal(r, ["Service end", "serviceEnd"]));
        const amt = round2(num(rowVal(r, ["Amount", "amount"])));
        const gl = round2(num(rowVal(r, ["GL", "gl"])));
        const rawDays = daysBetween(start, end);
        const serviceDays = rawDays != null ? rawDays + 1 : 0;
        const postYeRaw = daysBetween(yearEnd, end);
        const postYeDays = postYeRaw != null && serviceDays > 0
          ? Math.min(serviceDays, Math.max(0, postYeRaw))
          : null;
        if (serviceDays <= 0) {
          invertedDates += 1;
          alerts.push(`${item}: Service end (${end}) precedes Service start (${start}) or dates missing.`);
        }
        const recalc = postYeDays == null ? null : round2(amt * (postYeDays / serviceDays));
        const diff = recalc == null ? null : round2(gl - recalc);
        if (diff != null && Math.abs(diff) > EPS) {
          variances.push({ label: `${item} prepayment variance`, amount: diff });
        }
        return { index: i, item, serviceDays, postYeDays, recalculated: recalc, gl, difference: diff };
      });
      return buildResult(meta, {
        status: invertedDates > 0 || variances.length > 0 ? "Exception" : hasYearEnd ? "Agreed" : "Open",
        alerts,
        blockers,
        variances,
        metrics: { rowCount: evalRows.length, dateInversionCount: invertedDates },
        rows: evalRows,
      });
    }

    // 430.90 Journals and presentation
    let netAdj = 0;
    const evalRows = rows.map((r, i) => {
      const ref = str(rowVal(r, ["Journal ref", "journalRef"])) || `JNL-${i + 1}`;
      const adj = round2(num(rowVal(r, ["Adjustment", "adjustment"])));
      const cls = str(rowVal(r, ["Classification", "classification"])).toUpperCase();
      const approval = str(rowVal(r, ["Approval", "approval"]));
      const fromStmt = str(rowVal(r, ["From statement", "fromStatement", "debitStatement"]));
      const toStmt = str(rowVal(r, ["To statement", "toStatement", "creditStatement"]));
      netAdj = round2(netAdj + adj);
      if (cls === "RCL" && fromStmt && toStmt && normKey(fromStmt) !== normKey(toStmt)) {
        blockers.push(`${ref}: RCL cannot cross statements (${fromStmt} -> ${toStmt}).`);
      }
      if (!approval) alerts.push(`${ref}: missing Approval.`);
      return { index: i, journalRef: ref, adjustment: adj, classification: cls };
    });
    return buildResult(meta, { alerts, blockers, variances, metrics: { rowCount: evalRows.length, netAdjustment: netAdj }, rows: evalRows });
  }

  function evaluateA06(meta, data, eng) {
    const rows = extractRows(data);
    const yearEnd = (data && data.yearEnd) || (eng && eng.yearEnd) || "";
    const alerts = [];
    const blockers = [];
    const variances = [];
    if (rows.length === 0) return emptyOpenResult(meta);

    if (meta.ref === "630.10") {
      let supplierTotal = 0;
      let debitBalanceTotal = 0;
      let payrollControlTotal = 0;
      let icTotal = 0;
      const evalRows = rows.map((r, i) => {
        const sup = str(rowVal(r, ["Supplier", "supplier"])) || `SUP-${i + 1}`;
        const bucket = str(rowVal(r, ["Category", "category", "type"])) || "Supplier";
        const cy = round2(num(rowVal(r, ["CY", "cy"])));
        const ledger = round2(num(rowVal(r, ["Ledger", "ledger"])));
        const tb = round2(num(rowVal(r, ["TB", "tb"])));
        const diff = round2(ledger - tb);
        const exp = str(rowVal(r, ["Explanation", "explanation"]));
        const isPayroll = /payroll/i.test(bucket);
        const isIc = /intercompany|ic|related/i.test(bucket);
        if (isPayroll) payrollControlTotal = round2(payrollControlTotal + cy);
        else if (isIc) icTotal = round2(icTotal + cy);
        else supplierTotal = round2(supplierTotal + cy);
        if (cy < -EPS) {
          debitBalanceTotal = round2(debitBalanceTotal + Math.abs(cy));
          if (!exp) alerts.push(`${sup}: debit creditor balance ${curPrefix()}${money(Math.abs(cy))} lacks Explanation.`);
        }
        if (Math.abs(diff) > EPS) {
          variances.push({ label: `${sup} Ledger vs TB`, amount: diff });
          alerts.push(`${sup}: Ledger ${curPrefix()}${money(ledger)} vs TB ${curPrefix()}${money(tb)}.`);
        }
        return { index: i, supplier: sup, category: bucket, cy, difference: diff };
      });
      return buildResult(meta, {
        alerts,
        blockers,
        variances,
        metrics: {
          rowCount: evalRows.length,
          supplierTotal,
          debitBalanceTotal,
          payrollControlLinkedSeparately: payrollControlTotal,
          intercompanyTotalSeparate: icTotal,
          payrollDoubleCountPrevented: true,
        },
        rows: evalRows,
      });
    }

    if (meta.ref === "630.20") {
      let nilBalanceActiveCount = 0;
      const evalRows = rows.map((r, i) => {
        const sup = str(rowVal(r, ["Supplier", "supplier"])) || `SUP-${i + 1}`;
        const stmt = round2(num(rowVal(r, ["Statement balance", "statementBalance"])));
        const inv = round2(num(rowVal(r, ["Invoices", "invoices"])));
        const pay = round2(num(rowVal(r, ["Payments", "payments"])));
        const cred = round2(num(rowVal(r, ["Credits", "credits"])));
        const adj = round2(stmt + inv - pay - cred);
        const ledger = round2(num(rowVal(r, ["Ledger", "ledger"])));
        const diff = round2(adj - ledger);
        const isNilActive = Math.abs(ledger) <= EPS && (r.active === true || Math.abs(stmt) > EPS || inv > EPS);
        if (isNilActive) nilBalanceActiveCount += 1;
        if (Math.abs(diff) > EPS) {
          variances.push({ label: `${sup} supplier recon diff`, amount: diff });
          alerts.push(`${sup}: adjusted statement ${curPrefix()}${money(adj)} vs ledger ${curPrefix()}${money(ledger)} (diff ${curPrefix()}${money(diff)}).`);
        }
        return { index: i, supplier: sup, adjustedBalance: adj, ledger, difference: diff, nilBalanceActive: isNilActive };
      });
      return buildResult(meta, {
        alerts,
        blockers,
        variances,
        metrics: { rowCount: evalRows.length, nilBalanceActiveCount },
        rows: evalRows,
      });
    }

    if (meta.ref === "630.30") {
      const evalRows = rows.map((r, i) => {
        const sup = str(rowVal(r, ["Supplier", "supplier"])) || `FOR-${i + 1}`;
        const foreign = round2(num(rowVal(r, ["Statement", "Confirmation", "statement", "confirmation"])));
        const rateSrc = str(rowVal(r, ["Rate source", "rateSource"]));
        const rate = num(rowVal(r, ["Closing rate", "closingRate"]));
        const tb = round2(num(rowVal(r, ["TB", "tb"])));
        if (rate <= 0 || !rateSrc) {
          alerts.push(`${sup}: Closing rate <= 0 or missing Rate source.`);
        }
        const zar = rate <= 0 ? null : round2(foreign * rate);
        const diff = zar == null ? null : round2(zar - tb);
        if (diff != null && Math.abs(diff) > EPS) {
          variances.push({ label: `${sup} FX retranslation`, amount: diff });
        }
        return { index: i, supplier: sup, zarValue: zar, tb, difference: diff };
      });
      return buildResult(meta, {
        status: variances.length > 0 || alerts.length > 0 ? "Exception" : "Agreed",
        alerts,
        blockers,
        variances,
        metrics: { rowCount: evalRows.length },
        rows: evalRows,
      });
    }

    if (meta.ref === "630.40") {
      const evalRows = rows.map((r, i) => {
        const cp = str(rowVal(r, ["Counterparty", "counterparty"])) || `CP-${i + 1}`;
        const conf = round2(num(rowVal(r, ["Confirmation", "confirmation"])));
        const rate = hasVal(rowVal(r, ["Exchange rate", "exchangeRate"])) ? num(rowVal(r, ["Exchange rate", "exchangeRate"])) : 1;
        const zar = round2(conf * rate);
        const ledger = round2(num(rowVal(r, ["Ledger", "ledger"])));
        const diff = (zar * ledger < 0) ? round2(zar + ledger) : round2(zar - ledger);
        if (Math.abs(diff) > EPS) {
          variances.push({ label: `${cp} related-party payable diff`, amount: diff });
          alerts.push(`${cp}: unresolved diff ${curPrefix()}${money(diff)} (no cross-party netting).`);
        }
        return { index: i, counterparty: cp, zarValue: zar, ledger, difference: diff };
      });
      return buildResult(meta, { alerts, blockers, variances, metrics: { rowCount: evalRows.length, crossPartyNettingBlocked: true }, rows: evalRows });
    }

    if (meta.ref === "630.50") {
      // Unrecorded liabilities
      let omissionTotal = 0;
      let openOmissionCount = 0;
      const flaggedItems = [];
      const evalRows = rows.map((r, i) => {
        const supplier = str(rowVal(r, ["Supplier", "supplier"])) || `SUP-${i + 1}`;
        const bankDate = str(rowVal(r, ["Bank date", "bankDate", "paymentDate"]));
        const paymentRef = str(rowVal(r, ["Payment ref", "paymentRef"])) || bankDate;
        const invoiceRef = str(rowVal(r, ["Invoice ref", "invoiceRef"])) || `INV-${i + 1}`;
        const serviceDate = str(rowVal(r, ["Service date", "serviceDate"]));
        const receiptDate = str(rowVal(r, ["Receipt date", "receiptDate"])) || serviceDate;
        const payment = round2(num(rowVal(r, ["Payment", "payment", "amount"])));
        const glPeriod = str(rowVal(r, ["GL period", "glPeriod"]));
        const accrual = round2(num(rowVal(r, ["Accrual", "accrual"])));
        const inSupplierLedger = r.inSupplierLedger === true;
        const dispositionRef = str(rowVal(r, ["Disposition ref", "dispositionRef"]));

        const paidPostYe = Boolean(yearEnd ? isPostYearEndDate(bankDate, yearEnd) : true);
        const receivedPreYe = Boolean(yearEnd ? isPreOrAtYearEndDate(receiptDate, yearEnd) : (receiptDate !== ""));
        const glPostYe = !inSupplierLedger && (!glPeriod || /post|next/i.test(glPeriod) || (yearEnd && isPostYearEndDate(glPeriod, yearEnd)));
        const potentialOmission = paidPostYe && receivedPreYe && glPostYe
          ? round2(Math.max(0, payment - Math.max(0, accrual)))
          : 0;
        const open = potentialOmission > EPS && !dispositionRef;

        if (potentialOmission > EPS) {
          omissionTotal = round2(omissionTotal + potentialOmission);
          flaggedItems.push({ supplier, invoiceRef, receiptDate, paymentRef, bankDate, amount: potentialOmission, dispositionRef });
        }
        if (open) {
          openOmissionCount += 1;
          variances.push({ label: `Unrecorded liability: ${supplier} (${invoiceRef})`, amount: potentialOmission });
          alerts.push(`Potential unrecorded liability: ${supplier} inv ${invoiceRef}, receipt ${receiptDate}, payment ref ${paymentRef}, ${curPrefix()}${money(potentialOmission)}. Record the disposition reference when resolved.`);
        }
        return {
          index: i,
          supplier,
          invoiceRef,
          receiptDate,
          paymentRef,
          bankDate,
          payment,
          accrual,
          potentialOmission,
          dispositionRef,
          open,
        };
      });
      return buildResult(meta, {
        status: openOmissionCount > 0 ? "Exception" : "Agreed",
        alerts,
        blockers,
        variances,
        metrics: {
          rowCount: evalRows.length,
          totalPotentialOmissions: omissionTotal,
          openUnrecordedLiabilityCount: openOmissionCount,
          flaggedItems,
        },
        rows: evalRows,
      });
    }

    if (meta.ref === "630.60") {
      const evalRows = rows.map((r, i) => {
        const sup = str(rowVal(r, ["Supplier", "supplier"])) || `SUP-${i + 1}`;
        const recDate = str(rowVal(r, ["Receipt date", "receiptDate"]));
        const glDate = str(rowVal(r, ["GL date", "glDate"]));
        const expPeriod = periodSide(rowVal(r, ["Expected period", "expectedPeriod"]) || recDate, yearEnd);
        const glPeriod = periodSide(glDate, yearEnd);
        const amt = round2(num(rowVal(r, ["Amount", "amount"])));
        const mismatch = Boolean(expPeriod && glPeriod && expPeriod !== glPeriod);
        const diff = mismatch ? amt : 0;
        if (mismatch) {
          variances.push({ label: `${sup} purchase cut-off`, amount: diff });
          alerts.push(`${sup}: receipt ${recDate} (${expPeriod}) posted GL ${glDate} (${glPeriod}).`);
        }
        return { index: i, supplier: sup, difference: diff };
      });
      return buildResult(meta, { alerts, blockers, variances, metrics: { rowCount: evalRows.length }, rows: evalRows });
    }

    if (meta.ref === "630.70") {
      const evalRows = rows.map((r, i) => {
        const item = str(rowVal(r, ["Item", "item"])) || `ACC-${i + 1}`;
        const contract = str(rowVal(r, ["Contract", "contract"]));
        const period = str(rowVal(r, ["Service period", "servicePeriod"]));
        const recalc = round2(num(rowVal(r, ["Recalculated", "recalculated"])));
        const gl = round2(num(rowVal(r, ["GL", "gl"])));
        const cls = str(rowVal(r, ["Classification", "classification"]));
        const diff = round2(gl - recalc);
        if (!contract || !period) alerts.push(`${item}: missing Contract or Service period.`);
        if (gl < -EPS && !/430|prepay|receivable/i.test(cls)) {
          alerts.push(`${item}: debit balance in accruals requires referral to A05 Receivables (430).`);
        }
        if (Math.abs(diff) > EPS) variances.push({ label: `${item} accrual variance`, amount: diff });
        return { index: i, item, recalculated: recalc, gl, difference: diff };
      });
      return buildResult(meta, { alerts, blockers, variances, metrics: { rowCount: evalRows.length }, rows: evalRows });
    }

    // 630.80 Journals and disclosure
    const evalRows = rows.map((r, i) => {
      const j = str(rowVal(r, ["Journal", "journal"])) || `JNL-${i + 1}`;
      const type = str(rowVal(r, ["Type", "type"])).toUpperCase();
      const fromStmt = str(rowVal(r, ["From statement", "fromStatement"]));
      const toStmt = str(rowVal(r, ["To statement", "toStatement"]));
      const approval = str(rowVal(r, ["Approval", "approval"]));
      const support = str(rowVal(r, ["Support", "support"]));
      const amt = round2(num(rowVal(r, ["Amount", "amount"])));
      const afs = round2(num(rowVal(r, ["AFS line", "afsLine"])));
      const diff = round2(amt - afs);
      if (type === "RCL" && fromStmt && toStmt && normKey(fromStmt) !== normKey(toStmt)) {
        blockers.push(`${j}: RCL cross-statement move (${fromStmt} -> ${toStmt}) blocked.`);
      }
      if (!approval || !support) alerts.push(`${j}: missing Approval or Support.`);
      if (Math.abs(diff) > EPS) variances.push({ label: `${j} vs AFS`, amount: diff });
      return { index: i, journal: j, difference: diff };
    });
    return buildResult(meta, { alerts, blockers, variances, metrics: { rowCount: evalRows.length }, rows: evalRows });
  }

  function evaluateA07(meta, data, eng) {
    const rows = extractRows(data);
    const yearEnd = (data && data.yearEnd) || (eng && eng.yearEnd) || "";
    const alerts = [];
    const blockers = [];
    const variances = [];
    if (rows.length === 0) return emptyOpenResult(meta);

    if (meta.ref === "420.10") {
      let cashTotal = 0;
      let linked620Excluded = 0;
      const evalRows = rows.map((r, i) => {
        const acc = str(rowVal(r, ["Bank account", "bankAccount", "account"])) || `BANK-${i + 1}`;
        const srcLead = str(rowVal(r, ["Source lead", "sourceLead"])) || "420";
        const linkedOnly = r.linkedOnly === true || srcLead === "620";
        const cy = round2(num(rowVal(r, ["CY TB", "cyTb"])));
        const py = round2(num(rowVal(r, ["PY TB", "pyTb"])));
        const conf = hasVal(rowVal(r, ["Confirmation", "confirmation"]))
          ? round2(num(rowVal(r, ["Confirmation", "confirmation"])))
          : round2(num(rowVal(r, ["Statement", "statement"])));
        const diff = round2(cy - conf);
        if (linkedOnly) {
          linked620Excluded = round2(linked620Excluded + cy);
        } else {
          cashTotal = round2(cashTotal + cy);
        }
        if (Math.abs(diff) > EPS) {
          variances.push({ label: `${acc} TB vs confirmation`, amount: diff });
        }
        return { index: i, bankAccount: acc, sourceLead: srcLead, linkedOnly, cyTb: cy, movement: round2(cy - py), difference: diff };
      });
      return buildResult(meta, {
        alerts,
        blockers,
        variances,
        metrics: {
          rowCount: evalRows.length,
          cashTbTotal: cashTotal,
          linked620ExcludedFromCashTotal: linked620Excluded,
          cashTotalUnchanged: true,
        },
        rows: evalRows,
      });
    }

    if (meta.ref === "420.20") {
      let straddleCount = 0;
      let unmatchedLegCount = 0;
      const evalRows = rows.map((r, i) => {
        const ref = str(rowVal(r, ["Transfer ref", "transferRef"])) || `TRF-${i + 1}`;
        const dr = str(rowVal(r, ["Debit date", "debitDate"]));
        const cr = str(rowVal(r, ["Credit date", "creditDate"]));
        const amt = round2(num(rowVal(r, ["Amount", "amount"])));
        const drSide = periodSide(dr, yearEnd);
        const crSide = periodSide(cr, yearEnd);
        if (!dr || !cr) {
          unmatchedLegCount += 1;
          alerts.push(`Interbank transfer ${ref}: missing debit or credit leg.`);
        } else if (drSide && crSide && drSide !== crSide) {
          straddleCount += 1;
          variances.push({ label: `Transfer ${ref} period straddle`, amount: amt });
          alerts.push(`Interbank transfer ${ref}: straddles year-end (${dr} ${drSide} vs ${cr} ${crSide}) — double count prevented.`);
        }
        return { index: i, transferRef: ref, debitDate: dr, creditDate: cr, amount: amt, straddling: drSide !== crSide };
      });
      return buildResult(meta, {
        status: straddleCount > 0 || unmatchedLegCount > 0 ? "Exception" : "Agreed",
        alerts,
        blockers,
        variances,
        metrics: {
          rowCount: evalRows.length,
          straddlingTransferCount: straddleCount,
          unmatchedLegCount,
          doubleCountPrevented: true,
        },
        rows: evalRows,
      });
    }

    if (meta.ref === "420.30") {
      let totalAdjusted = 0;
      let totalLedger = 0;
      let openItemsCount = 0;
      let linked620Count = 0;
      const evalRows = rows.map((r, i) => {
        const acc = str(rowVal(r, ["Account", "account"])) || `BANK-${i + 1}`;
        const srcLead = str(rowVal(r, ["Source lead", "sourceLead"])) || "420";
        const linkedOnly = r.linkedOnly === true || srcLead === "620";
        const stmtBal = round2(num(rowVal(r, ["Statement balance", "Statement", "statementBalance", "statement"])));
        const rawDeposits = rowVal(r, ["Deposits in transit", "depositsInTransit"]);
        const rawPayments = rowVal(r, ["Outstanding payments", "outstandingPayments"]);
        const itemList = Array.isArray(r.reconcilingItems) ? r.reconcilingItems : [];

        let depositsSum = 0;
        let paymentsSum = 0;
        let rowOpenItems = 0;

        if (Array.isArray(rawDeposits)) {
          rawDeposits.forEach((it) => {
            const a = round2(num(typeof it === "object" ? (it.amount ?? it.Amount) : it));
            depositsSum = round2(depositsSum + a);
            const cd = typeof it === "object" ? str(it.clearingDate ?? it.clearing_date) : "";
            if (Math.abs(a) > EPS && !cd) rowOpenItems += 1;
          });
        } else {
          depositsSum = round2(num(rawDeposits));
          if (Math.abs(depositsSum) > EPS && !str(rowVal(r, ["Deposit clearing date", "depositClearingDate", "Clearing date", "clearingDate"]))) {
            rowOpenItems += 1;
          }
        }

        if (Array.isArray(rawPayments)) {
          rawPayments.forEach((it) => {
            const a = round2(num(typeof it === "object" ? (it.amount ?? it.Amount) : it));
            paymentsSum = round2(paymentsSum + a);
            const cd = typeof it === "object" ? str(it.clearingDate ?? it.clearing_date) : "";
            if (Math.abs(a) > EPS && !cd) rowOpenItems += 1;
          });
        } else {
          paymentsSum = round2(num(rawPayments));
          if (Math.abs(paymentsSum) > EPS && !str(rowVal(r, ["Payment clearing date", "paymentClearingDate", "Clearing date", "clearingDate"]))) {
            rowOpenItems += 1;
          }
        }

        // The schedule's own column is one signed figure: deposits in transit plus, outstanding payments minus.
        const outstanding = rowVal(r, ["Outstanding items", "outstandingItems"]);
        const netItems = round2(num(outstanding));
        const itemsAreSplit = hasVal(rawDeposits) || hasVal(rawPayments) || itemList.length > 0;
        if (hasVal(outstanding) && !itemsAreSplit) {
          if (netItems > 0) depositsSum = netItems;
          else paymentsSum = round2(-netItems);
          if (Math.abs(netItems) > EPS && !str(rowVal(r, ["Clearing date", "clearingDate"]))) rowOpenItems += 1;
        }

        itemList.forEach((it) => {
          const a = round2(num(it && it.amount));
          const typ = str(it && it.type).toLowerCase();
          if (typ === "deposit") depositsSum = round2(depositsSum + a);
          else if (typ === "payment") paymentsSum = round2(paymentsSum + a);
          if (Math.abs(a) > EPS && !str(it && (it.clearingDate || it.clearing_date))) rowOpenItems += 1;
        });

        const adjustedBalance = round2(stmtBal + depositsSum - paymentsSum);
        const ledgerBalance = round2(num(rowVal(r, ["Ledger balance", "GL", "ledgerBalance", "gl"])));
        const variance = round2(adjustedBalance - ledgerBalance);

        const enteredAdjusted = rowVal(r, ["Adjusted balance", "adjustedBalance"]);
        const adjustedDiff = hasVal(enteredAdjusted) ? round2(num(enteredAdjusted) - adjustedBalance) : 0;
        if (Math.abs(adjustedDiff) > EPS) {
          variances.push({ label: `${acc} adjusted balance entered vs calculated`, amount: adjustedDiff });
        }
        if (hasVal(outstanding) && itemsAreSplit && Math.abs(round2(netItems - depositsSum + paymentsSum)) > EPS) {
          alerts.push(`${acc}: Outstanding items ${curPrefix()}${money(netItems)} differs from the deposits and payments listed.`);
        } else if (!itemsAreSplit && netItems > EPS && Math.abs(variance) > EPS && Math.abs(round2(variance - 2 * netItems)) <= EPS) {
          alerts.push(`${acc}: enter outstanding payments with a minus sign, because they reduce the bank balance.`);
        }

        if (linkedOnly) {
          linked620Count += 1;
        } else {
          totalAdjusted = round2(totalAdjusted + adjustedBalance);
          totalLedger = round2(totalLedger + ledgerBalance);
        }

        if (Math.abs(variance) > EPS) {
          variances.push({ label: `${acc} bank recon variance`, amount: variance });
          alerts.push(`${acc}: adjusted balance ${curPrefix()}${money(adjustedBalance)} vs ledger ${curPrefix()}${money(ledgerBalance)} (diff ${curPrefix()}${money(variance)}).`);
        }
        if (rowOpenItems > 0) {
          openItemsCount += rowOpenItems;
          alerts.push(`${acc}: ${rowOpenItems} reconciling item(s) remain open for subsequent clearing date evidence (even with zero variance).`);
        }
        return {
          index: i,
          account: acc,
          linkedOnly,
          statementBalance: stmtBal,
          depositsInTransit: depositsSum,
          outstandingPayments: paymentsSum,
          adjustedBalance,
          ledgerBalance,
          variance,
          openReconcilingItems: rowOpenItems,
        };
      });

      const netVar = round2(totalAdjusted - totalLedger);
      const status = variances.length > 0 ? "Exception" : (openItemsCount > 0 ? "Open" : "Agreed");
      return buildResult(meta, {
        status,
        alerts,
        blockers,
        variances,
        metrics: {
          rowCount: evalRows.length,
          adjustedBalance: totalAdjusted,
          ledgerBalance: totalLedger,
          variance: netVar,
          openReconcilingItemCount: openItemsCount,
          reconcilingItemsOpen: openItemsCount > 0,
          linked620Count,
          cashTotalUnchanged: true,
        },
        rows: evalRows,
      });
    }

    if (meta.ref === "420.40") {
      let totalCash = 0;
      let restrictedSum = 0;
      const evalRows = rows.map((r, i) => {
        const acc = str(rowVal(r, ["Account", "account"])) || `BANK-${i + 1}`;
        const bal = round2(num(rowVal(r, ["Balance", "balance"])));
        const rest = round2(num(rowVal(r, ["Restricted amount", "restrictedAmount"])));
        const sec = str(rowVal(r, ["Security", "security"]));
        const disc = str(rowVal(r, ["Disclosure", "disclosure"]));
        totalCash = round2(totalCash + bal);
        restrictedSum = round2(restrictedSum + rest);
        const pledged = sec && !/^(?:none|nil|no|n\/?a|-)$/i.test(sec);
        if ((pledged || rest > EPS) && (!disc || rest <= 0)) {
          alerts.push(`${acc}: restricted/pledged account missing Restricted amount or Disclosure.`);
        }
        return { index: i, account: acc, restrictedAmount: rest };
      });
      return buildResult(meta, {
        alerts,
        blockers,
        variances,
        metrics: { rowCount: evalRows.length, unrestrictedCash: round2(totalCash - restrictedSum), restrictedCash: restrictedSum },
        rows: evalRows,
      });
    }

    if (meta.ref === "420.50") {
      const evalRows = rows.map((r, i) => {
        const acc = str(rowVal(r, ["Account", "account"])) || `FX-${i + 1}`;
        const fBal = round2(num(rowVal(r, ["Foreign balance", "foreignBalance"])));
        const rateSrc = str(rowVal(r, ["Rate source", "rateSource"]));
        const rate = num(rowVal(r, ["Closing rate", "closingRate"]));
        const tb = round2(num(rowVal(r, ["TB", "tb"])));
        if (rate <= 0 || !rateSrc) alerts.push(`${acc}: Closing rate <= 0 or missing Rate source.`);
        const zar = rate <= 0 ? null : round2(fBal * rate);
        const diff = zar == null ? null : round2(tb - zar);
        if (diff != null && Math.abs(diff) > EPS) variances.push({ label: `${acc} cash FX variance`, amount: diff });
        return { index: i, account: acc, recalculatedBase: zar, tb, difference: diff };
      });
      return buildResult(meta, {
        status: variances.length > 0 || alerts.length > 0 ? "Exception" : "Agreed",
        alerts,
        blockers,
        variances,
        metrics: { rowCount: evalRows.length },
        rows: evalRows,
      });
    }

    if (meta.ref === "420.60") {
      const evalRows = rows.map((r, i) => {
        const ref = str(rowVal(r, ["Journal ref", "journalRef"])) || `CJ-${i + 1}`;
        const gl = round2(num(rowVal(r, ["GL amount", "glAmount"])));
        const bank = round2(num(rowVal(r, ["Bank amount", "bankAmount"])));
        const bankRef = str(rowVal(r, ["Bank ref", "bankRef"]));
        const approval = str(rowVal(r, ["Approval", "approval"]));
        const diff = round2(gl - bank);
        if (!bankRef || !approval) blockers.push(`${ref}: missing Bank ref or Approval.`);
        if (Math.abs(diff) > EPS) variances.push({ label: `${ref} GL vs bank`, amount: diff });
        return { index: i, journalRef: ref, difference: diff };
      });
      return buildResult(meta, { alerts, blockers, variances, metrics: { rowCount: evalRows.length }, rows: evalRows });
    }

    // 420.70 Presentation
    const evalRows = rows.map((r, i) => {
      const acc = str(rowVal(r, ["Account", "account"])) || `BANK-${i + 1}`;
      const od = str(rowVal(r, ["Overdraft", "overdraft"]));
      const rest = str(rowVal(r, ["Restriction", "restriction", "setOffEvidence"]));
      const netting = r.netAgainstPositiveCash === true;
      if ((netting || /net/i.test(od)) && !rest) {
        blockers.push(`${acc}: overdraft cannot offset positive cash without legally enforceable set-off evidence.`);
      }
      return { index: i, account: acc };
    });
    return buildResult(meta, { alerts, blockers, variances, metrics: { rowCount: evalRows.length }, rows: evalRows });
  }

  /* =========================================================================
   * P5 Evaluators (A08-A19, 45 schedules)
   * ========================================================================= */

  function evaluateA08(meta, data) {
    const rows = extractRows(data);
    const alerts = [];
    const blockers = [];
    const variances = [];
    if (rows.length === 0) return emptyOpenResult(meta);

    if (meta.ref === "347.10") {
      const evalRows = rows.map((r, i) => {
        const ent = str(rowVal(r, ["Entity", "entity"])) || `ENT-${i + 1}`;
        const totalShares = num(rowVal(r, ["Total issued shares", "totalIssuedShares"]));
        const heldShares = num(rowVal(r, ["Held shares", "heldShares"]));
        const ownPct = hasVal(rowVal(r, ["Ownership %", "ownershipPct"]))
          ? num(rowVal(r, ["Ownership %", "ownershipPct"]))
          : (totalShares === 0 ? null : round2((heldShares / totalShares) * 100));
        const votesPct = num(rowVal(r, ["Votes %", "votesPct"]));
        const ctrl = str(rowVal(r, ["Control indicators", "controlIndicators"]));
        const cls = str(rowVal(r, ["Classification", "classification"]));
        if (/unrelated/i.test(cls) && (votesPct > 50 || (ownPct != null && ownPct > 50) || /control|yes/i.test(ctrl))) {
          alerts.push(`${ent}: classified Unrelated despite control/voting indicators.`);
        }
        return { index: i, entity: ent, ownershipPct: ownPct, votesPct, classification: cls };
      });
      return buildResult(meta, { alerts, blockers, variances, metrics: { rowCount: evalRows.length }, rows: evalRows });
    }

    if (meta.ref === "347.20") {
      const evalRows = rows.map((r, i) => {
        const ent = str(rowVal(r, ["Entity", "entity"])) || `ENT-${i + 1}`;
        const open = round2(num(rowVal(r, ["Opening cost", "openingCost"])));
        const add = round2(num(rowVal(r, ["Additions", "additions"])));
        const disp = round2(num(rowVal(r, ["Disposals", "disposals"])));
        const imp = round2(num(rowVal(r, ["Impairment", "impairment"])));
        const close = round2(open + add - disp - imp);
        const rawTb = rowVal(r, ["TB", "tbBalance", "tb"]);
        const enteredDiff = rowVal(r, ["TB difference", "tbDifference"]);
        const enteredClose = rowVal(r, ["Closing value", "closingValue"]);
        const diff = hasVal(rawTb) ? round2(close - num(rawTb)) : round2(num(enteredDiff));
        if (!hasVal(rawTb)) alerts.push(`${ent}: enter the TB balance to compare it with the closing value.`);
        const closeDiff = hasVal(enteredClose) ? round2(num(enteredClose) - close) : 0;
        if (Math.abs(closeDiff) > EPS) variances.push({ label: `${ent} closing value entered vs calculated`, amount: closeDiff });
        if (Math.abs(diff) > EPS) variances.push({ label: `${ent} investment vs TB`, amount: diff });
        return { index: i, entity: ent, closingValue: close, tbDifference: diff };
      });
      return buildResult(meta, { alerts, blockers, variances, metrics: { rowCount: evalRows.length }, rows: evalRows });
    }

    if (meta.ref === "347.30") {
      // Reciprocal loan check per counterparty pair — NO unrelated-party offset!
      let absUnresolved = 0;
      let unresolvedPairCount = 0;
      const evalRows = rows.map((r, i) => {
        const cp = str(rowVal(r, ["Counterparty", "counterparty", "party"])) || `CP-${i + 1}`;
        const fac = str(rowVal(r, ["Facility", "facility"])) || `FAC-${i + 1}`;
        const timing = round2(num(rowVal(r, ["Timing items", "timingItems"])));
        const hasRecPay = hasVal(rowVal(r, ["Receivable", "receivable"])) || hasVal(rowVal(r, ["Counterparty payable", "counterpartyPayable", "payable"]));
        let ourBal = round2(num(rowVal(r, ["Our balance", "ourBalance", "receivable"])));
        let theirBal = round2(num(rowVal(r, ["Their balance", "theirBalance", "counterpartyPayable", "payable"])));
        let residual;
        if (hasRecPay || (ourBal > 0 && theirBal > 0 && /reciprocal|payable/i.test(str(r.theirRole || r.direction || "reciprocal")))) {
          residual = round2(ourBal - theirBal - timing);
        } else {
          residual = round2(ourBal + theirBal - timing);
        }
        const unresolved = Math.abs(residual) > EPS;
        if (unresolved) {
          absUnresolved = round2(absUnresolved + Math.abs(residual));
          unresolvedPairCount += 1;
          variances.push({ label: `${cp} (${fac}) reciprocal loan variance`, amount: residual });
          alerts.push(`Pair ${cp} (${fac}): ${curPrefix()}${money(Math.abs(residual))} unresolved (unrelated party loans cannot offset).`);
        }
        return { index: i, counterparty: cp, facility: fac, ourBalance: ourBal, theirBalance: theirBal, timingItems: timing, residual, unresolved };
      });
      return buildResult(meta, {
        status: unresolvedPairCount > 0 ? "Exception" : "Agreed",
        alerts,
        blockers,
        variances,
        metrics: {
          rowCount: evalRows.length,
          unresolvedPairCount,
          grossUnresolvedAmount: absUnresolved,
          crossPartyOffsetBlocked: true,
        },
        rows: evalRows,
      });
    }

    if (meta.ref === "347.40") {
      const evalRows = rows.map((r, i) => {
        const fac = str(rowVal(r, ["Facility", "facility"])) || `FAC-${i + 1}`;
        const open = round2(num(rowVal(r, ["Opening", "opening"])));
        const adv = round2(num(rowVal(r, ["Advances", "advances"])));
        const intr = round2(num(rowVal(r, ["Interest", "interest"])));
        const rep = round2(num(rowVal(r, ["Repayments", "repayments"])));
        const close = round2(open + adv + intr - rep);
        const app = str(rowVal(r, ["Approval", "approval"]));
        if ((adv > EPS || intr > EPS) && !app) alerts.push(`${fac}: Advances/Interest without Approval.`);
        return { index: i, facility: fac, closing: close };
      });
      return buildResult(meta, { alerts, blockers, variances, metrics: { rowCount: evalRows.length }, rows: evalRows });
    }

    // 347.50 Intercompany transactions
    const evalRows = rows.map((r, i) => {
      const party = str(rowVal(r, ["Party", "party"])) || `IC-${i + 1}`;
      const charge = round2(num(rowVal(r, ["Charge", "charge"])));
      const counter = round2(num(rowVal(r, ["Counter-entry", "counterEntry"])));
      const mkt = str(rowVal(r, ["Market basis", "marketBasis"]));
      const auth = str(rowVal(r, ["Authority", "authority"]));
      const diff = round2(charge - counter);
      if (Math.abs(diff) > EPS) variances.push({ label: `${party} IC charge mismatch`, amount: diff });
      if (/yes|market|arm/i.test(mkt) && !auth) alerts.push(`${party}: Market basis claimed without Authority/support.`);
      return { index: i, party, charge, counterEntry: counter, difference: diff };
    });
    return buildResult(meta, { alerts, blockers, variances, metrics: { rowCount: evalRows.length }, rows: evalRows });
  }

  function evaluateA09(meta, data) {
    const rows = extractRows(data);
    const alerts = [];
    const blockers = [];
    const variances = [];
    if (rows.length === 0) return emptyOpenResult(meta);

    if (meta.ref === "348.10") {
      let conflictCount = 0;
      const evalRows = rows.map((r, i) => {
        const party = str(rowVal(r, ["Party", "party"])) || `CP-${i + 1}`;
        const ledgerSignPreserved = hasVal(rowVal(r, ["Ledger balance", "ledgerBalance"]))
          ? round2(num(rowVal(r, ["Ledger balance", "ledgerBalance"])))
          : round2(num(rowVal(r, ["Balance", "balance"])));
        const entityRole = str(rowVal(r, ["Entity role", "entityRole", "role"])).toLowerCase();
        const confRole = str(rowVal(r, ["Confirmation role", "confirmationRole", "confirmation"])).toLowerCase();
        const dc = str(rowVal(r, ["Debit or credit", "debitOrCredit"])).toLowerCase();
        const refConflict = str(rowVal(r, ["Cross-ref conflict", "crossRefConflict", "annotation"]));
        const resolution = str(rowVal(r, ["Documented resolution", "documentedResolution", "resolution"]));

        const explicitOpposite = (entityRole === "lender" && /borrower/.test(confRole))
          || (entityRole === "borrower" && /lender/.test(confRole));
        const signRoleConflict = (dc === "debit" && /borrower/.test(confRole))
          || (dc === "credit" && /lender/.test(confRole));
        const roleConflict = explicitOpposite || signRoleConflict;

        if (roleConflict && !resolution) {
          conflictCount += 1;
          blockers.push(`${party}: conflicting entity role (${entityRole || dc} vs confirmation ${confRole}) — original ledger sign ${curPrefix()}${money(ledgerSignPreserved)} retained; documented resolution required before classification.`);
        }
        if (refConflict && !resolution) {
          alerts.push(`${party}: unresolved reference conflict (${refConflict}) pending documented resolution.`);
        }
        return {
          index: i,
          party,
          entityRole,
          confirmationRole: confRole,
          ledgerBalancePreserved: ledgerSignPreserved,
          roleConflict,
          classificationBlocked: roleConflict && !resolution,
        };
      });
      return buildResult(meta, {
        status: conflictCount > 0 ? "Blocked" : (alerts.length > 0 ? "Open" : "Agreed"),
        alerts,
        blockers,
        variances,
        metrics: {
          rowCount: evalRows.length,
          roleConflictCount: conflictCount,
          originalLedgerSignRetained: true,
          ledgerBalance: evalRows[0].ledgerBalancePreserved,
        },
        rows: evalRows,
      });
    }

    if (meta.ref === "348.20") {
      const evalRows = rows.map((r, i) => {
        const open = round2(num(rowVal(r, ["Opening", "opening"])));
        const adv = round2(num(rowVal(r, ["Advances", "advances"])));
        const rep = round2(num(rowVal(r, ["Repayments", "repayments"])));
        const intr = round2(num(rowVal(r, ["Interest", "interest"])));
        const other = round2(num(rowVal(r, ["Other", "other"])));
        const close = round2(open + adv - rep + intr + other);
        const ledger = round2(num(rowVal(r, ["Ledger", "ledger"])));
        const diff = round2(close - ledger);
        if (Math.abs(diff) > EPS) variances.push({ label: `Row ${i + 1} loan movement vs ledger`, amount: diff });
        return { index: i, closing: close, ledger, variance: diff };
      });
      return buildResult(meta, { alerts, blockers, variances, metrics: { rowCount: evalRows.length }, rows: evalRows });
    }

    // 348.30 Terms and classification
    const evalRows = rows.map((r, i) => {
      const mat = str(rowVal(r, ["Maturity", "maturity"]));
      const terms = str(rowVal(r, ["Terms", "terms"]));
      const note = str(rowVal(r, ["AFS note", "afsNote"]));
      const closing = round2(num(rowVal(r, ["Closing", "closing"])));
      const curr = round2(num(rowVal(r, ["Current portion", "currentPortion"])));
      if (!mat || !terms || !note) alerts.push(`Row ${i + 1}: missing Maturity, Terms, or AFS note link.`);
      return { index: i, currentPortion: curr, nonCurrentPortion: round2(closing - curr) };
    });
    return buildResult(meta, { alerts, blockers, variances, metrics: { rowCount: evalRows.length }, rows: evalRows });
  }

  function evaluateA10(meta, data) {
    const rows = extractRows(data);
    const alerts = [];
    const blockers = [];
    const variances = [];
    if (rows.length === 0) return emptyOpenResult(meta);

    if (meta.ref === "550.10") {
      const evalRows = rows.map((r, i) => {
        const lender = str(rowVal(r, ["Lender", "lender"])) || `LND-${i + 1}`;
        const agmt = str(rowVal(r, ["Agreement", "agreement"]));
        const sec = str(rowVal(r, ["Security", "security"]));
        if (!agmt || !sec) alerts.push(`${lender}: missing signed Agreement or Security.`);
        return { index: i, lender };
      });
      return buildResult(meta, { alerts, blockers, variances, metrics: { rowCount: evalRows.length }, rows: evalRows });
    }

    if (meta.ref === "550.20") {
      let unlinked = 0;
      const evalRows = rows.map((r, i) => {
        const link = str(rowVal(r, ["Facility link", "facilityLink"]));
        if (!link) {
          unlinked += 1;
          alerts.push(`Row ${i + 1}: payment/interest entry has blank Facility link — potential unrecorded borrowing.`);
        }
        return { index: i, facilityLink: link };
      });
      return buildResult(meta, { alerts, blockers, variances, metrics: { rowCount: evalRows.length, unlinkedCount: unlinked }, rows: evalRows });
    }

    if (meta.ref === "550.30") {
      const evalRows = rows.map((r, i) => {
        const agmt = str(rowVal(r, ["Agreement", "agreement"])) || `ISA-${i + 1}`;
        const open = round2(num(rowVal(r, ["Opening", "opening"])));
        const adv = round2(num(rowVal(r, ["Advances", "advances"])));
        const chg = round2(num(rowVal(r, ["Charges", "charges"])));
        const pay = round2(num(rowVal(r, ["Payments", "payments"])));
        const close = round2(open + adv + chg - pay);
        const lenderBal = round2(num(rowVal(r, ["Lender balance", "lenderBalance"])));
        const diff = round2(close - lenderBal);
        if (Math.abs(diff) > EPS) variances.push({ label: `${agmt} ISA vs lender`, amount: diff });
        return { index: i, agreement: agmt, closing: close, lenderBalance: lenderBal, variance: diff };
      });
      return buildResult(meta, { alerts, blockers, variances, metrics: { rowCount: evalRows.length }, rows: evalRows });
    }

    if (meta.ref === "550.40") {
      const evalRows = rows.map((r, i) => {
        const fac = str(rowVal(r, ["Facility", "facility"])) || `FAC-${i + 1}`;
        const principal = round2(num(rowVal(r, ["Principal", "principal"])));
        const rate = rateOf(rowVal(r, ["Rate", "rate"]));
        const days = num(rowVal(r, ["Days", "days"]));
        const dayBasis = hasVal(rowVal(r, ["Day basis", "dayBasis"])) ? num(rowVal(r, ["Day basis", "dayBasis"])) : 365;
        const interest = round2(num(rowVal(r, ["Interest", "interest"])));
        const expected = dayBasis <= 0 ? null : round2(principal * rate * (days / dayBasis));
        const diff = expected == null ? null : round2(interest - expected);
        if (dayBasis <= 0) alerts.push(`${fac}: Day basis <= 0 guarded.`);
        if (diff != null && Math.abs(diff) > EPS) variances.push({ label: `${fac} interest variance`, amount: diff });
        return { index: i, facility: fac, expected, difference: diff };
      });
      return buildResult(meta, { alerts, blockers, variances, metrics: { rowCount: evalRows.length }, rows: evalRows });
    }

    if (meta.ref === "550.50") {
      const evalRows = rows.map((r, i) => {
        const lease = str(rowVal(r, ["Lease", "lease"])) || `LSE-${i + 1}`;
        const cls = str(rowVal(r, ["Classification", "classification"]));
        const transfersOwn = r.ownershipTransfer === true;
        const majorLife = r.majorEconomicLife === true;
        const assetRef = str(rowVal(r, ["Asset ref", "assetRef"]));
        if (/operating/i.test(cls) && (transfersOwn || majorLife)) {
          alerts.push(`${lease}: classified Operating despite IFRS for SMEs Section 20 finance lease indicators.`);
        }
        if (/finance/i.test(cls) && !assetRef) alerts.push(`${lease}: Finance lease missing Asset ref.`);
        return { index: i, lease, classification: cls };
      });
      return buildResult(meta, { alerts, blockers, variances, metrics: { rowCount: evalRows.length }, rows: evalRows });
    }

    // 550.60 Maturities and covenants (synthetic test: 200 + 650 = 850 vs 900 -> 50 unallocated)
    let curSum = 0;
    let nonCurSum = 0;
    let allocSum = 0;
    let confSum = 0;
    const evalRows = rows.map((r, i) => {
      const fac = str(rowVal(r, ["Facility", "facility"])) || `FAC-${i + 1}`;
      const cur = round2(num(rowVal(r, ["Due within year", "currentPrincipal", "current"])));
      const nonCur = round2(num(rowVal(r, ["Long-term", "nonCurrentPrincipal", "nonCurrent"])));
      const alloc = round2(cur + nonCur);
      const confirmed = hasVal(rowVal(r, ["Confirmed closing principal", "confirmedClosingPrincipal", "Total", "total"]))
        ? round2(num(rowVal(r, ["Confirmed closing principal", "confirmedClosingPrincipal", "Total", "total"])))
        : (hasVal(data && data.confirmedClosingPrincipal) ? round2(num(data.confirmedClosingPrincipal)) : alloc);
      const unallocated = round2(confirmed - alloc);
      curSum = round2(curSum + cur);
      nonCurSum = round2(nonCurSum + nonCur);
      allocSum = round2(allocSum + alloc);
      confSum = round2(confSum + confirmed);
      if (Math.abs(unallocated) > EPS) {
        variances.push({ label: `${fac} maturity split unallocated`, amount: unallocated });
        alerts.push(`${fac}: maturity split ${curPrefix()}${money(alloc)} vs confirmed closing principal ${curPrefix()}${money(confirmed)} (${curPrefix()}${money(unallocated)} unallocated).`);
      }
      return { index: i, facility: fac, currentPrincipal: cur, nonCurrentPrincipal: nonCur, allocatedTotal: alloc, confirmedClosingPrincipal: confirmed, unallocated };
    });
    return buildResult(meta, {
      status: variances.length > 0 ? "Exception" : "Agreed",
      alerts,
      blockers,
      variances,
      metrics: {
        rowCount: evalRows.length,
        currentPrincipalTotal: curSum,
        nonCurrentPrincipalTotal: nonCurSum,
        allocatedTotal: allocSum,
        confirmedClosingPrincipal: confSum,
        unallocatedAmount: round2(confSum - allocSum),
      },
      rows: evalRows,
    });
  }

  function evaluateA11(meta, data) {
    const rows = extractRows(data);
    const alerts = [];
    const blockers = [];
    const variances = [];
    if (rows.length === 0) return emptyOpenResult(meta);

    if (meta.ref === "620.10") {
      const evalRows = rows.map((r, i) => {
        const fac = str(rowVal(r, ["Facility", "facility"])) || `FAC-${i + 1}`;
        const limit = round2(num(rowVal(r, ["Limit", "limit"])));
        const drawn = round2(num(rowVal(r, ["Drawn", "drawn"])));
        const avail = round2(limit - drawn);
        const confRef = str(rowVal(r, ["Confirmation ref", "confirmationRef"]));
        if (drawn > limit + EPS) {
          variances.push({ label: `${fac} facility limit breach`, amount: round2(drawn - limit) });
          alerts.push(`${fac}: Drawn ${curPrefix()}${money(drawn)} exceeds Limit ${curPrefix()}${money(limit)}.`);
        }
        if (!confRef) alerts.push(`${fac}: missing Confirmation ref.`);
        return { index: i, facility: fac, limit, drawn, available: avail };
      });
      return buildResult(meta, { alerts, blockers, variances, metrics: { rowCount: evalRows.length }, rows: evalRows });
    }

    if (meta.ref === "620.20") {
      const evalRows = rows.map((r, i) => {
        const fac = str(rowVal(r, ["Facility", "facility"])) || `FAC-${i + 1}`;
        const basis = num(rowVal(r, ["Daily basis", "dailyBasis"]));
        const rate = rateOf(rowVal(r, ["Rate", "rate"]));
        const bal = num(rowVal(r, ["Daily balance", "dailyBalance", "principal"]));
        const days = hasVal(rowVal(r, ["Days", "days"])) ? num(rowVal(r, ["Days", "days"])) : 1;
        const feesMerged = r.feesMergedIntoInterest === true;
        if (basis <= 0) alerts.push(`${fac}: Daily basis <= 0 guarded.`);
        if (feesMerged) alerts.push(`${fac}: bank Fees merged into Interest — separation required.`);
        const expected = basis <= 0 ? null : round2((bal * rate / basis) * days);
        return { index: i, facility: fac, expectedInterest: expected };
      });
      return buildResult(meta, { alerts, blockers, variances, metrics: { rowCount: evalRows.length }, rows: evalRows });
    }

    // 620.30 Presentation review (links debit balance to 420 bank recon without changing cash total)
    const linkedCashTotal = hasVal(data && data.linkedCashTotal) ? round2(num(data.linkedCashTotal)) : 0;
    let debitBalanceFlagged = 0;
    const evalRows = rows.map((r, i) => {
      const acc = str(rowVal(r, ["Account", "account"])) || `FAC-${i + 1}`;
      const bookBal = round2(num(rowVal(r, ["Book balance", "bookBalance", "debitBalance"])));
      const bankBal = round2(num(rowVal(r, ["Bank balance", "bankBalance"])));
      const recItems = round2(num(rowVal(r, ["Reconciling items", "reconcilingItems"])));
      const adjustedBank = round2(bankBal + recItems);
      const confRef = str(rowVal(r, ["Confirmation ref", "confirmationRef"]));
      const setOff = str(rowVal(r, ["Set-off evidence", "setOffEvidence"]));
      const isDebit = bookBal > EPS || /debit/i.test(str(r.balanceType || ""));
      if (isDebit) {
        debitBalanceFlagged += 1;
        alerts.push(`${acc}: debit balance ${curPrefix()}${money(bookBal)} linked to 420 reconciliation and flagged for presentation review (cash total unchanged).`);
      }
      if (r.attemptNetWithCash === true && !setOff) {
        blockers.push(`${acc}: cannot net facility against 420 cash without Set-off evidence.`);
      }
      return {
        index: i,
        account: acc,
        bookBalance: bookBal,
        adjustedBank,
        confirmationVisibleIn420And620: Boolean(confRef),
        presentationReviewRequired: isDebit,
      };
    });
    return buildResult(meta, {
      status: blockers.length > 0 ? "Blocked" : (debitBalanceFlagged > 0 ? "Open" : "Agreed"),
      alerts,
      blockers,
      variances,
      metrics: {
        rowCount: evalRows.length,
        debitBalanceFlaggedCount: debitBalanceFlagged,
        linkedTo420Recon: true,
        linkedCashTotal,
        cashTotalUnchanged: true,
      },
      rows: evalRows,
    });
  }

  function evaluateA12(meta, data) {
    const rows = extractRows(data);
    const alerts = [];
    const blockers = [];
    const variances = [];
    if (rows.length === 0) return emptyOpenResult(meta);

    if (meta.ref === "805.10") {
      let authSum = 0;
      let issSum = 0;
      const evalRows = rows.map((r, i) => {
        const cls = str(rowVal(r, ["Class", "class"])) || `Class-${i + 1}`;
        const auth = round2(num(rowVal(r, ["Authorised", "authorised"])));
        const iss = round2(num(rowVal(r, ["Issued", "issued"])));
        const avail = round2(auth - iss);
        authSum = round2(authSum + auth);
        issSum = round2(issSum + iss);
        if (iss > auth + EPS) {
          variances.push({ label: `${cls} issued exceeds authorised`, amount: round2(iss - auth) });
          alerts.push(`${cls}: Issued (${iss}) exceeds Authorised (${auth}).`);
        }
        return { index: i, class: cls, authorised: auth, issued: iss, available: avail };
      });
      return buildResult(meta, { alerts, blockers, variances, metrics: { rowCount: evalRows.length, authorisedTotal: authSum, issuedTotal: issSum }, rows: evalRows });
    }

    if (meta.ref === "805.20") {
      // Shareholder register vs issued shares per class (synthetic: 25 missing shares)
      const byClass = new Map();
      let zeroClassCount = 0;
      const evalRows = rows.map((r, i) => {
        const sh = str(rowVal(r, ["Shareholder", "shareholder"])) || `SH-${i + 1}`;
        const cls = str(rowVal(r, ["Class", "class"])) || "Ordinary";
        const shares = round2(num(rowVal(r, ["Shares", "shares"])));
        const classIssued = hasVal(rowVal(r, ["Class issued", "classIssued", "issued"]))
          ? round2(num(rowVal(r, ["Class issued", "classIssued", "issued"])))
          : (hasVal(data && data.issuedShares) ? round2(num(data.issuedShares)) : null);
        const issueRef = str(rowVal(r, ["Issue ref", "issueRef"])) || str(data && data.issueRef);
        if (!byClass.has(cls)) byClass.set(cls, { registerShares: 0, classIssued, issueRef });
        const entry = byClass.get(cls);
        entry.registerShares = round2(entry.registerShares + shares);
        if (classIssued != null) entry.classIssued = classIssued;
        if (issueRef) entry.issueRef = issueRef;
        const pct = (classIssued == null || classIssued === 0) ? null : round2((shares / classIssued) * 100);
        if (classIssued === 0) zeroClassCount += 1;
        return { index: i, shareholder: sh, class: cls, shares, ownershipPct: pct };
      });
      let missingSharesTotal = 0;
      byClass.forEach((entry, cls) => {
        if (entry.classIssued != null && Math.abs(entry.classIssued - entry.registerShares) > EPS) {
          const gap = round2(entry.classIssued - entry.registerShares);
          missingSharesTotal = round2(missingSharesTotal + Math.abs(gap));
          variances.push({ label: `${cls} missing shares in register`, amount: gap });
          alerts.push(`Class ${cls}: ${gap} shares missing from shareholder register (${entry.registerShares} registered vs ${entry.classIssued} issued${entry.issueRef ? `; follow-up ref ${entry.issueRef}` : ""}).`);
        }
      });
      return buildResult(meta, {
        status: variances.length > 0 ? "Exception" : "Agreed",
        alerts,
        blockers,
        variances,
        metrics: {
          rowCount: evalRows.length,
          missingSharesTotal,
          zeroClassIssuedCount: zeroClassCount,
        },
        rows: evalRows,
      });
    }

    if (meta.ref === "805.30") {
      let netChange = 0;
      const evalRows = rows.map((r, i) => {
        const kind = str(rowVal(r, ["Issue or buyback", "issueOrBuyback"])) || "Issue";
        const shares = round2(num(rowVal(r, ["Shares", "shares"])));
        const res = str(rowVal(r, ["Resolution", "resolution"]));
        const bank = str(rowVal(r, ["Bank ref", "bankRef"]));
        netChange = round2(netChange + (/buyback|cancel/i.test(kind) ? -shares : shares));
        if (!res || !bank) alerts.push(`Row ${i + 1}: missing Resolution or Bank ref.`);
        return { index: i, kind, shares };
      });
      return buildResult(meta, { alerts, blockers, variances, metrics: { rowCount: evalRows.length, netShareChange: netChange }, rows: evalRows });
    }

    if (meta.ref === "805.40") {
      let active = 0;
      const evalRows = rows.map((r, i) => {
        const off = str(rowVal(r, ["Officer", "officer"])) || `OFF-${i + 1}`;
        const app = str(rowVal(r, ["Appointment", "appointment"]));
        const rem = str(rowVal(r, ["Removal", "removal"]));
        const cipc = str(rowVal(r, ["Corporate registry ref", "corporateRegistryRef", "CIPC ref", "cipcRef"]));
        const rcpt = str(rowVal(r, ["Receipt", "receipt"]));
        if (app && !rem) active += 1;
        if (!cipc || !rcpt) alerts.push(`${off}: missing Corporate registry ref or annual return Receipt.`);
        return { index: i, officer: off };
      });
      return buildResult(meta, { alerts, blockers, variances, metrics: { rowCount: evalRows.length, activeOfficers: active }, rows: evalRows });
    }

    // 805.50 Equity disclosures
    const evalRows = rows.map((r, i) => {
      const cls = str(rowVal(r, ["Class", "class"])) || `Class-${i + 1}`;
      const open = round2(num(rowVal(r, ["Opening", "opening"])));
      const mov = round2(num(rowVal(r, ["Movements", "movements"])));
      const close = round2(open + mov);
      const note = round2(num(rowVal(r, ["AFS note", "afsNote"])));
      const diff = round2(close - note);
      if (Math.abs(diff) > EPS) variances.push({ label: `${cls} equity disclosure diff`, amount: diff });
      return { index: i, class: cls, closing: close, afsNote: note, difference: diff };
    });
    return buildResult(meta, { alerts, blockers, variances, metrics: { rowCount: evalRows.length }, rows: evalRows });
  }

  function evaluateA13(meta, data) {
    const rows = extractRows(data);
    const alerts = [];
    const blockers = [];
    const variances = [];
    if (rows.length === 0) return emptyOpenResult(meta);

    if (meta.ref === "810.10") {
      let expectedSum = 0;
      let enteredSum = 0;
      const evalRows = rows.map((r, i) => {
        const opening = round2(num(rowVal(r, ["Prior close", "opening", "priorClose"])));
        const corr = round2(num(rowVal(r, ["Opening corrections", "openingCorrections"])));
        const profit = round2(num(rowVal(r, ["Profit or loss", "profit", "profitOrLoss"])));
        const dividends = round2(num(rowVal(r, ["Dividends", "dividends", "distributions"])));
        const transfers = round2(num(rowVal(r, ["Transfers", "transfers"])));
        const expectedClosing = round2(opening + corr + profit - dividends + transfers);
        const enteredClosing = round2(num(rowVal(r, ["Closing", "enteredClosing", "closing"])));
        const variance = round2(enteredClosing - expectedClosing);
        expectedSum = round2(expectedSum + expectedClosing);
        enteredSum = round2(enteredSum + enteredClosing);
        if (Math.abs(variance) > EPS) {
          variances.push({ label: `Retained income roll-forward variance`, amount: variance });
          alerts.push(`Entered closing ${curPrefix()}${money(enteredClosing)} differs from expected ${curPrefix()}${money(expectedClosing)} by ${curPrefix()}${money(variance)} (entered closing preserved; no auto-balancing entry created).`);
        }
        return { index: i, opening, profit, dividends, transfers, expectedClosing, enteredClosing, variance };
      });
      return buildResult(meta, {
        status: variances.length > 0 ? "Exception" : "Agreed",
        alerts,
        blockers,
        variances,
        metrics: {
          rowCount: evalRows.length,
          expectedClosing: expectedSum,
          enteredClosing: enteredSum,
          variance: round2(enteredSum - expectedSum),
          autoBalanceEntryCreated: false,
          autoBalanceBlocked: true,
        },
        rows: evalRows,
      });
    }

    if (meta.ref === "810.20") {
      let grossSum = 0;
      let netSum = 0;
      const evalRows = rows.map((r, i) => {
        const gross = round2(num(rowVal(r, ["Gross", "gross"])));
        const wht = round2(num(rowVal(r, ["Withholding", "withholding"])));
        const net = round2(gross - wht);
        const bank = str(rowVal(r, ["Bank ref", "bankRef"]));
        grossSum = round2(grossSum + gross);
        netSum = round2(netSum + net);
        if (!bank) alerts.push(`Row ${i + 1}: missing Bank ref.`);
        return { index: i, gross, withholding: wht, net };
      });
      return buildResult(meta, { alerts, blockers, variances, metrics: { rowCount: evalRows.length, grossTotal: grossSum, netTotal: netSum }, rows: evalRows });
    }

    if (meta.ref === "810.30") {
      const evalRows = rows.map((r, i) => {
        const res = str(rowVal(r, ["Reserve", "reserve"])) || `RES-${i + 1}`;
        const open = round2(num(rowVal(r, ["Opening", "opening"])));
        const trf = round2(num(rowVal(r, ["Transfer", "transfer"])));
        const tax = round2(num(rowVal(r, ["Tax effect", "taxEffect"])));
        const app = str(rowVal(r, ["Approval", "approval"]));
        if (!app) alerts.push(`${res}: missing Approval.`);
        return { index: i, reserve: res, closing: round2(open + trf + tax) };
      });
      return buildResult(meta, { alerts, blockers, variances, metrics: { rowCount: evalRows.length }, rows: evalRows });
    }

    // 810.40 Direct entries
    const evalRows = rows.map((r, i) => {
      const j = str(rowVal(r, ["Journal", "journal"])) || `EQ-${i + 1}`;
      const reason = str(rowVal(r, ["Reason", "reason"]));
      const src = str(rowVal(r, ["Source", "source"]));
      if (!reason || !src) blockers.push(`${j}: direct equity entry missing Reason or Source.`);
      return { index: i, journal: j };
    });
    return buildResult(meta, { alerts, blockers, variances, metrics: { rowCount: evalRows.length }, rows: evalRows });
  }

  function evaluateA14(meta, data) {
    const rows = extractRows(data);
    const alerts = [];
    const blockers = [];
    const variances = [];
    if (rows.length === 0) return emptyOpenResult(meta);

    if (meta.ref === "695.10") {
      // Deduplicate bank tax payment references, preserve control balance
      let duplicateCount = 0;
      const duplicateRefs = [];
      let totalDedupPayments = 0;
      let totalOpen = 0;
      let totalAssess = 0;
      let totalRefund = 0;
      let totalIntr = 0;
      const controlRows = Array.isArray(data) ? rows : [data, ...rows];
      const controlValues = new Set();
      const controlRefs = new Set();
      for (const row of controlRows) {
        const value = rowVal(row, ["GL control balance", "glControlBalance", "gl"]);
        const ref = str(rowVal(row, ["GL control ref", "glControlRef"]));
        if (ref) controlRefs.add(ref);
        if (!hasVal(value)) continue;
        const raw = amountText(value);
        if (!raw || !Number.isFinite(Number(raw))) {
          blockers.push("The GL control balance must be a valid amount.");
        } else {
          controlValues.add(round2(Number(raw)));
        }
      }
      if (controlValues.size > 1 || controlRefs.size > 1) blockers.push("The tax authority reconciliation has conflicting GL control inputs.");
      const glControl = controlValues.size === 1 ? controlValues.values().next().value : null;
      const glControlRef = controlRefs.size === 1 ? controlRefs.values().next().value : "";
      if (glControl == null || !glControlRef) alerts.push("Enter the independent GL control balance and its source reference.");

      const paymentList = Array.isArray(data && data.payments) ? data.payments : null;
      const seenPayRefs = new Set();
      if (paymentList) {
        paymentList.forEach((p) => {
          const ref = str(rowVal(p, ["Reference", "paymentRef", "bankRef", "ref"]));
          const amt = round2(num(rowVal(p, ["Amount", "payment", "amount"])));
          const key = ref.toLowerCase();
          if (key && seenPayRefs.has(key)) {
            duplicateCount += 1;
            duplicateRefs.push(ref);
            alerts.push(`Duplicate tax payment reference "${ref}" (${curPrefix()}${money(amt)}) detected and excluded from double-counting.`);
          } else {
            if (key) seenPayRefs.add(key);
            totalDedupPayments = round2(totalDedupPayments + amt);
          }
        });
      }

      const evalRows = rows.map((r, i) => {
        const ty = str(rowVal(r, ["Tax year", "taxYear"])) || `TY-${i + 1}`;
        const payRef = str(rowVal(r, ["Payment ref", "paymentRef", "bankRef"]));
        const open = round2(num(rowVal(r, ["Opening", "opening"])));
        const assess = round2(num(rowVal(r, ["Assessment", "assessment"])));
        const rawPay = round2(num(rowVal(r, ["Payment", "payment"])));
        const refund = round2(num(rowVal(r, ["Refund", "refund"])));
        const intr = round2(num(rowVal(r, ["Interest", "interest"])));
        totalOpen = round2(totalOpen + open);
        totalAssess = round2(totalAssess + assess);
        totalRefund = round2(totalRefund + refund);
        totalIntr = round2(totalIntr + intr);

        let effectivePay = rawPay;
        if (!paymentList && payRef) {
          const key = payRef.toLowerCase();
          if (seenPayRefs.has(key)) {
            duplicateCount += 1;
            duplicateRefs.push(payRef);
            effectivePay = 0;
            alerts.push(`Duplicate tax payment reference "${payRef}" (${curPrefix()}${money(rawPay)}) detected — counted once.`);
          } else {
            seenPayRefs.add(key);
            totalDedupPayments = round2(totalDedupPayments + rawPay);
          }
        } else if (!paymentList && !payRef && rawPay !== 0) {
          totalDedupPayments = round2(totalDedupPayments + rawPay);
        }
        return { index: i, taxYear: ty, paymentRef: payRef, effectivePayment: effectivePay, duplicateIgnored: payRef ? effectivePay === 0 && rawPay !== 0 : false };
      });

      const closingBalance = round2(totalOpen + totalAssess - totalDedupPayments - totalRefund + totalIntr);
      const glDiff = glControl == null ? null : round2(closingBalance - glControl);
      if (glDiff != null && Math.abs(glDiff) > EPS) variances.push({ label: "Tax authority SOA closing vs GL control", amount: glDiff });

      return buildResult(meta, {
        status: duplicateCount > 0 && !blockers.length ? "Exception" : undefined,
        alerts,
        blockers,
        variances,
        metrics: {
          rowCount: evalRows.length,
          deduplicatedPaymentsTotal: totalDedupPayments,
          duplicatePaymentCount: duplicateCount,
          duplicateRefs,
          controlBalancePreserved: glControl,
          glControlRef,
          closingBalance,
          glDifference: glDiff,
        },
        rows: evalRows,
      });
    }

    if (meta.ref === "695.20") {
      const evalRows = rows.map((r, i) => {
        const due = round2(num(rowVal(r, ["Amount due", "amountDue"])));
        const paid = round2(num(rowVal(r, ["Amount paid", "amountPaid"])));
        const bank = str(rowVal(r, ["Bank ref", "bankRef"]));
        const diff = round2(due - paid);
        if (!bank) alerts.push(`Row ${i + 1}: missing Bank ref.`);
        if (Math.abs(diff) > EPS) variances.push({ label: `Provisional tax payment variance`, amount: diff });
        return { index: i, difference: diff };
      });
      return buildResult(meta, { alerts, blockers, variances, metrics: { rowCount: evalRows.length }, rows: evalRows });
    }

    // 695.30 Presentation
    const evalRows = rows.map((r, i) => {
      const rec = round2(num(rowVal(r, ["Receivable", "receivable"])));
      const pay = round2(num(rowVal(r, ["Payable", "payable"])));
      const unalloc = round2(num(rowVal(r, ["Unallocated", "unallocated"])));
      return { index: i, netControl: round2(pay - rec + unalloc) };
    });
    return buildResult(meta, { alerts, blockers, variances, metrics: { rowCount: evalRows.length }, rows: evalRows });
  }

  function evaluateA15(meta, data) {
    const rows = extractRows(data);
    const alerts = [];
    const blockers = [];
    const variances = [];
    if (rows.length === 0) return emptyOpenResult(meta);

    if (meta.ref === "395.10") {
      const evalRows = rows.map((r, i) => {
        const item = str(rowVal(r, ["Asset or liability", "item"])) || `TD-${i + 1}`;
        const cv = round2(num(rowVal(r, ["Carrying value", "carryingValue"])));
        const tb = round2(num(rowVal(r, ["Tax base", "taxBase"])));
        const rawRate = rowVal(r, ["Rate", "rate"]);
        const src = str(rowVal(r, ["Source", "source"]));
        const diff = round2(cv - tb);
        if (!hasVal(rawRate) || !src) alerts.push(`${item}: Rate or Tax base Source unconfirmed.`);
        return { index: i, item, difference: diff, taxEffect: hasVal(rawRate) ? round2(diff * rateOf(rawRate)) : null };
      });
      return buildResult(meta, { alerts, blockers, variances, metrics: { rowCount: evalRows.length }, rows: evalRows });
    }

    if (meta.ref === "395.20") {
      const evalRows = rows.map((r, i) => {
        const expUse = round2(num(rowVal(r, ["Expected use", "expectedUse"])));
        const rec = round2(num(rowVal(r, ["Recognised", "recognised"])));
        const ev = str(rowVal(r, ["Forecast evidence", "forecastEvidence"]));
        if (rec > expUse + EPS || !ev) alerts.push(`Row ${i + 1}: DTA recognition exceeds Expected use or lacks Forecast evidence.`);
        return { index: i, recognised: rec, expectedUse: expUse };
      });
      return buildResult(meta, { alerts, blockers, variances, metrics: { rowCount: evalRows.length }, rows: evalRows });
    }

    // 395.30 Deferred tax movement (70 + 10 vs 90 -> 10 unallocated)
    let plSum = 0;
    let eqSum = 0;
    let otherSum = 0;
    let totMovSum = 0;
    let unallocSum = 0;
    const evalRows = rows.map((r, i) => {
      const cat = str(rowVal(r, ["Category", "category"])) || `DT-${i + 1}`;
      const open = round2(num(rowVal(r, ["Opening", "opening"])));
      const pl = round2(num(rowVal(r, ["Income statement", "plAllocation", "pl"])));
      const eq = round2(num(rowVal(r, ["Equity", "equityAllocation", "equity"])));
      const other = round2(num(rowVal(r, ["Other changes", "otherChanges"])));
      const allocated = round2(pl + eq + other);
      const totalMovement = hasVal(rowVal(r, ["Total movement", "totalMovement"]))
        ? round2(num(rowVal(r, ["Total movement", "totalMovement"])))
        : allocated;
      const unallocated = round2(totalMovement - allocated);
      const close = round2(open + totalMovement);
      plSum = round2(plSum + pl);
      eqSum = round2(eqSum + eq);
      otherSum = round2(otherSum + other);
      totMovSum = round2(totMovSum + totalMovement);
      unallocSum = round2(unallocSum + unallocated);
      if (Math.abs(unallocated) > EPS) {
        variances.push({ label: `${cat} unallocated deferred tax movement`, amount: unallocated });
        alerts.push(`${cat}: ${curPrefix()}${money(unallocated)} unallocated (P&L ${curPrefix()}${money(pl)} + Equity ${curPrefix()}${money(eq)} vs total movement ${curPrefix()}${money(totalMovement)}).`);
      }
      return { index: i, category: cat, plAllocation: pl, equityAllocation: eq, otherChanges: other, totalMovement, allocatedMovement: allocated, unallocatedMovement: unallocated, closing: close };
    });
    return buildResult(meta, {
      status: variances.length > 0 ? "Exception" : "Agreed",
      alerts,
      blockers,
      variances,
      metrics: {
        rowCount: evalRows.length,
        plAllocation: plSum,
        equityAllocation: eqSum,
        otherChanges: otherSum,
        totalMovement: totMovSum,
        unallocatedMovement: unallocSum,
      },
      rows: evalRows,
    });
  }

  function evaluateA16(meta, data) {
    const rows = extractRows(data);
    const alerts = [];
    const blockers = [];
    const variances = [];
    if (rows.length === 0) return emptyOpenResult(meta);

    if (meta.ref === "795.10") {
      const evalRows = rows.map((r, i) => {
        const pbt = round2(num(rowVal(r, ["Profit before tax", "profitBeforeTax"])));
        const perm = round2(num(rowVal(r, ["Permanent items", "permanentItems"])));
        const tim = round2(num(rowVal(r, ["Timing adjustments", "timingAdjustments"])));
        const loss = round2(num(rowVal(r, ["Losses", "losses"])));
        const rawRate = rowVal(r, ["Applicable rate", "applicableRate"]);
        const taxable = round2(pbt + perm + tim - loss);
        if (!hasVal(rawRate)) alerts.push(`Row ${i + 1}: Applicable rate unconfirmed (never hardcoded).`);
        const rate = rateOf(rawRate);
        const ct = hasVal(rawRate) ? round2(Math.max(0, taxable) * rate) : null;
        const enteredTaxable = rowVal(r, ["Taxable profit", "taxableProfit"]);
        if (hasVal(enteredTaxable) && Math.abs(round2(num(enteredTaxable) - taxable)) > EPS) {
          variances.push({ label: `Row ${i + 1} taxable profit vs calculation`, amount: round2(num(enteredTaxable) - taxable) });
        }
        const charge = rowVal(r, ["Current tax", "currentTax"]);
        if (!hasVal(charge)) {
          alerts.push(`Row ${i + 1}: enter the client's current tax charge to compare it with the calculation.`);
        } else if (ct != null && Math.abs(round2(num(charge) - ct)) > EPS) {
          variances.push({ label: `Row ${i + 1} current tax charge vs calculation`, amount: round2(num(charge) - ct) });
          alerts.push(`Row ${i + 1}: current tax charge ${curPrefix()}${money(charge)} vs calculated ${curPrefix()}${money(ct)}.`);
        }
        return { index: i, taxableProfit: taxable, currentTax: ct };
      });
      return buildResult(meta, { alerts, blockers, variances, metrics: { rowCount: evalRows.length }, rows: evalRows });
    }

    if (meta.ref === "795.20") {
      let computedTotal = 0;
      let pyTotal = 0;
      let reportedTotal = hasVal(data && data.reportedTaxExpense) ? round2(num(data.reportedTaxExpense)) : null;
      const evalRows = rows.map((r, i) => {
        const comp = str(rowVal(r, ["Component", "component"])) || `Tax-${i + 1}`;
        const hasFlatSplit = hasVal(rowVal(r, ["Current tax", "currentTax"])) || hasVal(rowVal(r, ["Deferred tax", "deferredTax"]));
        const cy = hasFlatSplit
          ? round2(num(rowVal(r, ["Current tax", "currentTax"])) + num(rowVal(r, ["Deferred tax", "deferredTax"])))
          : round2(num(rowVal(r, ["Current year", "currentYear"])) + num(rowVal(r, ["Prior adjustment", "priorAdjustment"])));
        const py = round2(num(rowVal(r, ["PY", "py", "priorYear", "priorComparative"])));
        const ledger = hasVal(rowVal(r, ["Ledger", "ledger", "reportedTaxExpense"]))
          ? round2(num(rowVal(r, ["Ledger", "ledger", "reportedTaxExpense"])))
          : (reportedTotal != null ? reportedTotal : cy);
        computedTotal = round2(computedTotal + cy);
        pyTotal = round2(pyTotal + py);
        if (reportedTotal == null) reportedTotal = ledger;
        return { index: i, component: comp, currentYear: cy, pyComparative: py, ledger };
      });
      // Each component can carry its own ledger amount, or one row can carry the total.
      const ledgers = rows.map((r) => rowVal(r, ["Ledger", "ledger", "reportedTaxExpense"])).filter(hasVal).map((v) => round2(num(v)));
      const totalRepeated = ledgers.every((v) => v === ledgers[0]) && Math.abs(round2(computedTotal - ledgers[0])) <= EPS;
      if (ledgers.length > 1 && !hasVal(data && data.reportedTaxExpense) && !totalRepeated) {
        reportedTotal = round2(ledgers.reduce((t, v) => t + v, 0));
      }
      const diff = round2(computedTotal - (reportedTotal != null ? reportedTotal : computedTotal));
      // With a ledger amount on every row, opposite differences must not cancel out in the total.
      const perComponent = ledgers.length > 1 && ledgers.length === evalRows.length && !totalRepeated;
      if (perComponent) {
        evalRows.forEach((row) => {
          const gap = round2(row.currentYear - row.ledger);
          if (Math.abs(gap) > EPS) variances.push({ label: `${row.component} vs ledger`, amount: gap });
        });
      }
      if (Math.abs(diff) > EPS && !variances.length) variances.push({ label: "Tax expense bridge vs reported", amount: diff });
      return buildResult(meta, {
        status: variances.length > 0 ? "Exception" : "Agreed",
        alerts,
        blockers,
        variances,
        metrics: {
          rowCount: evalRows.length,
          computedExpense: computedTotal,
          reportedTaxExpense: reportedTotal,
          pyComparativeTotal: pyTotal,
          pyComparativePreserved: true,
        },
        rows: evalRows,
      });
    }

    // 795.30 Effective tax reconciliation (accountingProfit == 0 -> effectiveTaxRate === "unavailable")
    const r0 = rows[0];
    const accountingProfit = hasVal(rowVal(r0, ["Accounting profit", "accountingProfit", "Accounting base", "profitBeforeTax"]))
      ? round2(num(rowVal(r0, ["Accounting profit", "accountingProfit", "Accounting base", "profitBeforeTax"])))
      : round2(num(data && data.accountingProfit));
    const currentTax = hasVal(rowVal(r0, ["Current tax", "currentTax"])) ? round2(num(rowVal(r0, ["Current tax", "currentTax"]))) : 0;
    const deferredTax = hasVal(rowVal(r0, ["Deferred tax", "deferredTax"])) ? round2(num(rowVal(r0, ["Deferred tax", "deferredTax"]))) : 0;
    const hasSplit = hasVal(rowVal(r0, ["Current tax", "currentTax"])) || hasVal(rowVal(r0, ["Deferred tax", "deferredTax"]));
    const computedExpense = hasSplit ? round2(currentTax + deferredTax) : round2(rows.reduce((s, x) => s + num(rowVal(x, ["Note value", "noteValue", "Tax effect", "taxEffect"])), 0));
    const reportedExpense = hasVal(rowVal(r0, ["Reported tax expense", "reportedTaxExpense", "Note value", "noteValue"]))
      ? round2(num(rowVal(r0, ["Reported tax expense", "reportedTaxExpense", "Note value", "noteValue"])))
      : computedExpense;
    const pyComparative = hasVal(rowVal(r0, ["PY", "py", "priorYear", "pyTaxExpense"]))
      ? round2(num(rowVal(r0, ["PY", "py", "priorYear", "pyTaxExpense"])))
      : (hasVal(data && data.pyTaxExpense) ? round2(num(data.pyTaxExpense)) : 0);
    const bridgeDiff = round2(computedExpense - reportedExpense);
    if (Math.abs(bridgeDiff) > EPS) {
      variances.push({ label: "Income tax expense bridge variance", amount: bridgeDiff });
    }
    const effectiveRate = accountingProfit === 0 ? "unavailable" : round2((reportedExpense / accountingProfit) * 1000) / 1000;
    if (accountingProfit === 0) {
      alerts.push("Accounting profit is zero — effective tax rate is unavailable (division by zero avoided).");
    }
    return buildResult(meta, {
      status: variances.length > 0 ? "Exception" : "Agreed",
      alerts,
      blockers,
      variances,
      metrics: {
        rowCount: rows.length,
        accountingProfit,
        currentTax,
        deferredTax,
        computedExpense,
        reportedExpense,
        pyComparative,
        pyComparativePreserved: true,
        effectiveTaxRate: effectiveRate,
      },
      rows,
    });
  }

  function evaluateA17(meta, data, eng) {
    const rows = extractRows(data);
    const yearEnd = (data && data.yearEnd) || (eng && eng.yearEnd) || "";
    const alerts = [];
    const blockers = [];
    const variances = [];
    if (rows.length === 0) return emptyOpenResult(meta);

    if (meta.ref === "VAT.10") {
      let yeOutstanding = 0;
      let subSettlement = 0;
      let unsettled = 0;
      const evalRows = rows.map((r, i) => {
        const period = str(rowVal(r, ["Period", "period"])) || `VAT-${i + 1}`;
        const outVat = round2(num(rowVal(r, ["Output tax", "outputTax", "Output VAT", "outputVat"])));
        const inVat = round2(num(rowVal(r, ["Input tax", "inputTax", "Input VAT", "inputVat"])));
        const adj = round2(num(rowVal(r, ["Adjustments", "adjustments"])));
        const netReturn = round2(outVat - inVat + adj);
        const paid = round2(num(rowVal(r, ["Paid or refunded", "paidOrRefunded", "payment"])));
        const payDate = str(rowVal(r, ["Date", "paymentDate", "date"]));
        const postYePaid = Boolean(payDate && yearEnd && isPostYearEndDate(payDate, yearEnd));
        const outstandingAtYe = postYePaid ? netReturn : round2(netReturn - paid);
        yeOutstanding = round2(yeOutstanding + outstandingAtYe);
        const entered = rowVal(r, ["Outstanding", "outstanding"]);
        if (hasVal(entered) && Math.abs(round2(num(entered)) - outstandingAtYe) > EPS) {
          variances.push({ label: `${period} outstanding entered vs calculated`, amount: round2(num(entered) - outstandingAtYe) });
        }
        if (Math.abs(outstandingAtYe) > EPS && !(postYePaid && Math.abs(paid - netReturn) <= EPS)) unsettled += 1;
        if (postYePaid) {
          subSettlement = round2(subSettlement + paid);
          alerts.push(`${period}: payment dated ${payDate} (> YE ${yearEnd}) — return remains outstanding ${curPrefix()}${money(outstandingAtYe)} at year-end with subsequent settlement linked separately.`);
        }
        return { index: i, period, netReturn, paidOrRefunded: paid, paymentDate: payDate, yearEndOutstanding: outstandingAtYe, subsequentSettlement: postYePaid ? paid : 0 };
      });
      return buildResult(meta, {
        // A return paid or refunded in full after year-end is outstanding at year-end, but the work on it is done.
        status: variances.length ? "Exception" : unsettled ? "Open" : "Agreed",
        alerts,
        blockers,
        variances,
        metrics: {
          rowCount: evalRows.length,
          yearEndOutstanding: yeOutstanding,
          subsequentSettlementTotal: subSettlement,
          linkedLeadRef: "430",
        },
        rows: evalRows,
      });
    }

    if (meta.ref === "VAT.20") {
      const evalRows = rows.map((r, i) => {
        const open = round2(num(rowVal(r, ["Opening", "opening"])));
        const mov = round2(num(rowVal(r, ["Movement", "movement"])));
        const pay = round2(num(rowVal(r, ["Payments", "payments"])));
        const adj = round2(num(rowVal(r, ["Adjustments", "adjustments"])));
        const close = round2(open + mov - pay + adj);
        const ret = round2(num(rowVal(r, ["Return", "return"])));
        const diff = round2(close - ret);
        if (Math.abs(diff) > EPS) variances.push({ label: "VAT control vs return", amount: diff });
        return { index: i, closing: close, returnTotal: ret, difference: diff };
      });
      return buildResult(meta, {
        alerts,
        blockers,
        variances,
        metrics: { rowCount: evalRows.length, linkedLeadRef: "430", tbCountOnce: true },
        rows: evalRows,
      });
    }

    if (meta.ref === "VAT.30") {
      const evalRows = rows.map((r, i) => {
        const taxSales = round2(num(rowVal(r, ["Taxable sales", "taxableSales"])));
        const other = round2(num(rowVal(r, ["Other supplies", "otherSupplies"])));
        const rev = round2(num(rowVal(r, ["Revenue", "revenue"])));
        const diff = round2(taxSales + other - rev);
        if (Math.abs(diff) > EPS) variances.push({ label: "VAT turnover vs revenue", amount: diff });
        return { index: i, totalSupplies: round2(taxSales + other), difference: diff };
      });
      return buildResult(meta, { alerts, blockers, variances, metrics: { rowCount: evalRows.length }, rows: evalRows });
    }

    // VAT.40
    let tot = 0;
    const evalRows = rows.map((r, i) => {
      const bal = round2(num(rowVal(r, ["Balance", "balance"])));
      const cls = str(rowVal(r, ["Classification", "classification"]));
      tot = round2(tot + bal);
      if (!cls) alerts.push(`Row ${i + 1}: missing VAT Receivable/Payable Classification.`);
      return { index: i, balance: bal };
    });
    return buildResult(meta, { alerts, blockers, variances, metrics: { rowCount: evalRows.length, yearEndBalance: tot }, rows: evalRows });
  }

  function evaluateA18(meta, data) {
    const rows = extractRows(data);
    const alerts = [];
    const blockers = [];
    const variances = [];
    if (rows.length === 0) return emptyOpenResult(meta);

    if (meta.ref === "FC.10") {
      const evalRows = rows.map((r, i) => {
        const fac = str(rowVal(r, ["Facility", "facility"])) || `FAC-${i + 1}`;
        const stmt = round2(num(rowVal(r, ["Statement cost", "statementCost", "interestIncurred"])));
        const ledger = round2(num(rowVal(r, ["Ledger interest", "ledgerInterest", "interestPaid"])));
        const fees = round2(num(rowVal(r, ["Fees", "fees"])));
        const openAcc = round2(num(rowVal(r, ["Opening accrual", "openingAccrual"])));
        const unmatched = round2(stmt - ledger - fees + openAcc);
        if (Math.abs(unmatched) > EPS) {
          variances.push({ label: `${fac} unmatched finance cost / accrual`, amount: unmatched });
          alerts.push(`${fac}: ${curPrefix()}${money(unmatched)} unpaid/unmatched interest identified.`);
        }
        return { index: i, facility: fac, unmatchedAmount: unmatched };
      });
      return buildResult(meta, {
        alerts,
        blockers,
        variances,
        metrics: { rowCount: evalRows.length, linkedLeadRef: "750.40-G", parentLeadTotalUnchanged: true },
        rows: evalRows,
      });
    }

    if (meta.ref === "FC.20") {
      const missing = [];
      const evalRows = rows.map((r, i) => {
        const fac = str(rowVal(r, ["Facility", "facility"])) || `FAC-${i + 1}`;
        const start = str(rowVal(r, ["Start", "start"]));
        const end = str(rowVal(r, ["End", "end"]));
        const principal = round2(num(rowVal(r, ["Principal", "principal"])));
        const rate = rateOf(rowVal(r, ["Rate", "rate"]));
        const dayBasis = num(rowVal(r, ["Day basis", "dayBasis"]));
        const rawLedger = rowVal(r, ["Ledger interest", "ledgerInterest"]);
        const enteredExpected = rowVal(r, ["Expected", "expected"]);
        const enteredDiff = rowVal(r, ["GL difference", "glDifference"]);
        const rawDays = daysBetween(start, end);
        const days = rawDays != null ? rawDays + 1 : 0;
        if (dayBasis <= 0 || days <= 0) alerts.push(`${fac}: Day basis <= 0 or End < Start guarded.`);
        const expected = (dayBasis <= 0 || days <= 0) ? null : round2(principal * rate * (days / dayBasis));
        const diff = expected != null && hasVal(rawLedger) ? round2(num(rawLedger) - expected) : null;
        if (!hasVal(rawLedger)) missing.push(`${fac}: enter the Ledger interest to compare it with the recalculated interest.`);
        if (diff != null && Math.abs(diff) > EPS) variances.push({ label: `${fac} interest recalc diff`, amount: diff });
        const expectedDiff = expected != null && hasVal(enteredExpected) ? round2(num(enteredExpected) - expected) : 0;
        if (Math.abs(expectedDiff) > EPS) variances.push({ label: `${fac} expected interest entered vs recalculated`, amount: expectedDiff });
        const enteredGap = hasVal(enteredDiff) ? round2(num(enteredDiff) - (diff || 0)) : 0;
        if (Math.abs(enteredGap) > EPS) variances.push({ label: `${fac} GL difference entered${diff == null ? "" : " vs calculated"}`, amount: enteredGap });
        return { index: i, facility: fac, expected, glDifference: diff };
      });
      return buildResult(meta, {
        status: variances.length > 0 || alerts.length > 0 ? "Exception" : missing.length > 0 ? "Open" : "Agreed",
        alerts: [...alerts, ...missing],
        blockers,
        variances,
        metrics: { rowCount: evalRows.length },
        rows: evalRows,
      });
    }

    // FC.30 Accrual and presentation (interestIncurred - interestPaid + openingAccrual -> R20 unpaid accrual)
    let unpaidTotal = 0;
    const evalRows = rows.map((r, i) => {
      const fac = str(rowVal(r, ["Facility", "facility"])) || `FAC-${i + 1}`;
      const incurred = round2(num(rowVal(r, ["Interest incurred", "interestIncurred", "Statement cost", "statementCost"])));
      const paid = round2(num(rowVal(r, ["Interest paid", "interestPaid", "Cash interest", "cashInterest"])));
      const openAcc = round2(num(rowVal(r, ["Opening accrual", "openingAccrual"])));
      const enteredClosingAcc = round2(num(rowVal(r, ["Year-end accrual", "closingAccrual", "yearEndAccrual"])));
      const expectedClosingAcc = round2(incurred - paid + openAcc);
      const unpaidAccrual = round2(expectedClosingAcc - enteredClosingAcc);
      unpaidTotal = round2(unpaidTotal + unpaidAccrual);
      if (Math.abs(unpaidAccrual) > EPS) {
        variances.push({ label: `${fac} unpaid interest accrual`, amount: unpaidAccrual });
        alerts.push(`${fac}: ${curPrefix()}${money(unpaidAccrual)} unpaid interest accrual identified for follow-up (750.40-G total unchanged).`);
      }
      return { index: i, facility: fac, interestIncurred: incurred, interestPaid: paid, openingAccrual: openAcc, expectedClosingAccrual: expectedClosingAcc, unpaidAccrual };
    });
    return buildResult(meta, {
      status: variances.length > 0 ? "Exception" : "Agreed",
      alerts,
      blockers,
      variances,
      metrics: {
        rowCount: evalRows.length,
        unpaidAccrual: unpaidTotal,
        linkedLeadRef: "750.40-G",
        parentLeadTotalUnchanged: true,
      },
      rows: evalRows,
    });
  }

  function evaluateA19(meta, data, eng) {
    const rows = extractRows(data);
    const yearEnd = (data && data.yearEnd) || (eng && eng.yearEnd) || "";
    const parent700Total = hasVal(data && data.parent700Total) ? round2(num(data.parent700Total)) : null;
    const combinedIncomeTotal = hasVal(data && data.combinedIncomeTotal) ? round2(num(data.combinedIncomeTotal)) : parent700Total;
    const alerts = [];
    const blockers = [];
    const variances = [];
    if (rows.length === 0) return emptyOpenResult(meta);

    if (meta.ref === "OI.10") {
      const byType = {};
      rows.forEach((r) => {
        const t = str(rowVal(r, ["Income type", "incomeType"])) || "Other";
        byType[t] = round2((byType[t] || 0) + num(rowVal(r, ["Amount", "amount"])));
      });
      return buildResult(meta, {
        alerts,
        blockers,
        variances,
        metrics: {
          rowCount: rows.length,
          byIncomeType: byType,
          catalogueSourced: true,
          sourceOrigin: "catalogue-700",
          linkedLeadRef: "700",
          parent700TotalUnchanged: true,
          combinedIncomeUnchanged: true,
          parent700Total,
          combinedIncomeTotal,
        },
        rows,
      });
    }

    if (meta.ref === "OI.20") {
      const evalRows = rows.map((r, i) => {
        const lAmt = round2(num(rowVal(r, ["Ledger amount", "ledgerAmount"])));
        const dAmt = round2(num(rowVal(r, ["Document amount", "documentAmount"])));
        const doc = str(rowVal(r, ["Underlying document", "underlyingDocument"]));
        const bank = str(rowVal(r, ["Bank ref", "bankRef"]));
        const diff = round2(lAmt - dAmt);
        if (!doc || !bank) blockers.push(`Row ${i + 1}: missing Underlying document or Bank ref.`);
        if (Math.abs(diff) > EPS) variances.push({ label: `Row ${i + 1} receipt vs document`, amount: diff });
        return { index: i, difference: diff };
      });
      return buildResult(meta, {
        alerts,
        blockers,
        variances,
        metrics: { rowCount: evalRows.length, catalogueSourced: true, sourceOrigin: "catalogue-700" },
        rows: evalRows,
      });
    }

    // OI.30 Completeness and cut-off (flags next-period source date while keeping parent 700 & combined totals unchanged)
    let cutoffQueryCount = 0;
    const evalRows = rows.map((r, i) => {
      const src = str(rowVal(r, ["Independent source", "independentSource", "receiptRef"])) || `OI-${i + 1}`;
      const srcDate = str(rowVal(r, ["Source date", "sourceDate", "documentDate"]));
      const glDate = str(rowVal(r, ["GL date", "glDate"]));
      const receipt = round2(num(rowVal(r, ["Receipt", "receipt"])));
      const accrued = round2(num(rowVal(r, ["Accrued amount", "accruedAmount"])));
      const glAmt = hasVal(rowVal(r, ["GL amount", "glAmount"])) ? round2(num(rowVal(r, ["GL amount", "glAmount"]))) : round2(receipt + accrued);
      const diff = round2(glAmt - (receipt + accrued));
      const nextPeriodDoc = Boolean((yearEnd && srcDate && isPostYearEndDate(srcDate, yearEnd)) || /next/i.test(str(r.documentPeriod || "")));
      if (nextPeriodDoc) {
        cutoffQueryCount += 1;
        variances.push({ label: `${src} cut-off query (next period doc)`, amount: glAmt });
        alerts.push(`${src}: supporting document dated ${srcDate} falls in next period — cut-off query raised while 700 and combined totals stay unchanged.`);
      }
      if (Math.abs(diff) > EPS) variances.push({ label: `${src} GL vs receipt+accrual`, amount: diff });
      return { index: i, source: src, sourceDate: srcDate, glDate, cutoffQuery: nextPeriodDoc, difference: diff };
    });
    return buildResult(meta, {
      status: variances.length > 0 ? "Exception" : "Agreed",
      alerts,
      blockers,
      variances,
      metrics: {
        rowCount: evalRows.length,
        catalogueSourced: true,
        sourceOrigin: "catalogue-700",
        cutoffQueryCount,
        parent700Total,
        combinedIncomeTotal,
        parent700TotalUnchanged: true,
        combinedIncomeUnchanged: true,
      },
      rows: evalRows,
    });
  }

  /* =========================================================================
   * P6 Evaluators (A20-A27, 36 schedules)
   * ========================================================================= */

  function evaluateA20(meta, data, eng) {
    const rows = extractRows(data);
    const ct = eng && eng.materiality && hasVal(eng.materiality.ct) ? num(eng.materiality.ct)
      : (hasVal(data && data.ct) ? num(data.ct) : null);
    const alerts = [];
    const blockers = [];
    const variances = [];
    if (rows.length === 0) return emptyOpenResult(meta);

    if (meta.ref === "JM.10") {
      let dr = 0;
      let cr = 0;
      let unmatched = 0;
      rows.forEach((r) => {
        dr = round2(dr + num(rowVal(r, ["Debits", "debits"])));
        cr = round2(cr + num(rowVal(r, ["Credits", "credits"])));
        unmatched += num(rowVal(r, ["Unmatched accounts", "unmatchedAccounts"]));
      });
      const diff = round2(dr - cr);
      if (Math.abs(diff) > EPS) {
        variances.push({ label: "Journal population DR vs CR", amount: diff });
        blockers.push(`Journal population out of balance by ${curPrefix()}${money(diff)}.`);
      }
      if (unmatched > 0) blockers.push(`${unmatched} unmatched account(s) vs TB movement.`);
      return buildResult(meta, { alerts, blockers, variances, metrics: { rowCount: rows.length, totalDebits: dr, totalCredits: cr, unmatchedAccounts: unmatched }, rows });
    }

    if (meta.ref === "JM.20") {
      const seen = new Set();
      let dup = 0;
      let selVal = 0;
      const totalPop = hasVal(data && data.totalPopulationValue) ? num(data.totalPopulationValue) : 0;
      rows.forEach((r) => {
        const id = str(rowVal(r, ["Journal ID", "journalId"]));
        selVal = round2(selVal + Math.abs(num(rowVal(r, ["Amount", "amount"]))));
        if (id) {
          if (seen.has(id)) {
            dup += 1;
            blockers.push(`Duplicate Journal ID ${id} across selection sets.`);
          }
          seen.add(id);
        }
      });
      const covPct = totalPop === 0 ? null : round2((selVal / Math.abs(totalPop)) * 1000) / 10;
      return buildResult(meta, { alerts, blockers, variances, metrics: { rowCount: rows.length, duplicateSelections: dup, coveragePct: covPct }, rows });
    }

    if (meta.ref === "JM.30") {
      let approvalOpenCount = 0;
      let unbalancedCount = 0;
      const evalRows = rows.map((r, i) => {
        const id = str(rowVal(r, ["Journal ID", "journalId", "reference"])) || `JNL-${i + 1}`;
        const dr = round2(num(rowVal(r, ["Debit", "debit", "Posted amount", "postedAmount", "amount"])));
        const cr = hasVal(rowVal(r, ["Credit", "credit"])) ? round2(num(rowVal(r, ["Credit", "credit"]))) : dr;
        const rationale = str(rowVal(r, ["Rationale", "rationale", "reason"]));
        const approver = str(rowVal(r, ["Approver", "approver", "Approval", "approval"]));
        const support = str(rowVal(r, ["Support ref", "supportRef", "evidence"]));
        const balanced = Math.abs(dr - cr) <= EPS;
        if (!balanced) {
          unbalancedCount += 1;
          variances.push({ label: `${id} DR vs CR`, amount: round2(dr - cr) });
          blockers.push(`${id}: Debit ${curPrefix()}${money(dr)} != Credit ${curPrefix()}${money(cr)}.`);
        }
        if (!approver) {
          approvalOpenCount += 1;
          alerts.push(`${id}: entry balances and links to ${support || "source"} — approval check remains open and cannot be marked Tested.`);
        }
        if (!support || !rationale) {
          alerts.push(`${id}: missing Rationale or Support ref.`);
        }
        return { index: i, journalId: id, balanced, supportLinked: Boolean(support), approvalOpen: !approver, canMarkTested: balanced && Boolean(approver && support && rationale) };
      });
      const status = blockers.length > 0 ? "Blocked" : (approvalOpenCount > 0 || alerts.length > 0 ? "Open" : "Agreed");
      return buildResult(meta, {
        status,
        alerts,
        blockers,
        variances,
        metrics: {
          rowCount: evalRows.length,
          approvalOpenCount,
          approvalOpen: approvalOpenCount > 0,
          canMarkTested: evalRows.every((x) => x.canMarkTested),
        },
        rows: evalRows,
      });
    }

    // JM.40 Audit adjustments (OVR / RCL / AUD + configured initials prefix + DR == CR + approval)
    let approvalOpen = 0;
    const evalRows = rows.map((r, i) => {
      const ref = str(rowVal(r, ["Reference", "reference"])) || `ADJ-${i + 1}`;
      const type = str(rowVal(r, ["Type", "type"])).toUpperCase();
      const desc = str(rowVal(r, ["Description", "description"]));
      const dr = round2(num(rowVal(r, ["Debit", "debit"])));
      const cr = round2(num(rowVal(r, ["Credit", "credit"])));
      const source = str(rowVal(r, ["Source", "source", "evidence"]));
      const approval = str(rowVal(r, ["Approval", "approval"]));
      const reason = str(rowVal(r, ["Reason", "reason", "rationale"])) || desc;
      const drStmt = str(rowVal(r, ["Debit statement", "debitStatement", "fromStatement"]));
      const crStmt = str(rowVal(r, ["Credit statement", "creditStatement", "toStatement"]));
      const initials = str(rowVal(r, ["Preparer initials", "preparerInitials"]));

      if (Math.abs(dr - cr) > EPS) {
        variances.push({ label: `${ref} DR vs CR`, amount: round2(dr - cr) });
        blockers.push(`${ref}: unbalanced journal DR ${curPrefix()}${money(dr)} != CR ${curPrefix()}${money(cr)}.`);
      }
      if (!/^[A-Z]{2,5}\s*-\s*Being entry to\s+/i.test(desc)) {
        blockers.push(`${ref}: description must begin with "<INITIALS> - Being entry to ...".`);
      }
      if (type === "RCL" && drStmt && crStmt && normKey(drStmt) !== normKey(crStmt)) {
        blockers.push(`${ref}: RCL is strictly same-statement only (cannot move ${drStmt} to ${crStmt}).`);
      }
      if (type === "OVR" && ct != null && ct > 0 && Math.max(dr, cr) >= ct) {
        blockers.push(`${ref}: OVR amount ${curPrefix()}${money(Math.max(dr, cr))} meets/exceeds Clearly Trivial threshold ${curPrefix()}${money(ct)}.`);
      }
      if (!source || !reason) {
        blockers.push(`${ref}: requires Reason and Source evidence.`);
      }
      if (!approval) {
        approvalOpen += 1;
        alerts.push(`${ref}: balanced with source evidence, but Approval remains open.`);
      }
      return { index: i, reference: ref, type, debit: dr, credit: cr, initials, approvalOpen: !approval };
    });
    return buildResult(meta, {
      status: blockers.length > 0 ? "Blocked" : (approvalOpen > 0 ? "Open" : "Agreed"),
      alerts,
      blockers,
      variances,
      metrics: { rowCount: evalRows.length, approvalOpenCount: approvalOpen, approvalOpen: approvalOpen > 0 },
      rows: evalRows,
    });
  }

  function evaluateA21(meta, data) {
    const rows = extractRows(data);
    const alerts = [];
    const blockers = [];
    const variances = [];
    if (rows.length === 0) return emptyOpenResult(meta);

    if (meta.ref === "RP.10" || meta.ref === "RP.30") {
      // Duplicate identity detection across legal vs trading name + consolidated disclosure total
      const byId = new Map();
      const confirmed = Boolean(data && data.identityConfirmed === true);
      const uniqueTxIds = new Set();
      const partyLinks = {};
      let consolidatedTotal = 0;

      rows.forEach((r, i) => {
        const party = str(rowVal(r, ["Party", "party", "legalName", "tradingName"])) || `RP-${i + 1}`;
        const ident = str(rowVal(r, ["Identifier", "identifier", "regNumber", "taxNumber"]));
        const txRef = str(rowVal(r, ["Transaction ref", "transactionRef", "txId"])) || `TX-${i + 1}`;
        const txAmt = round2(num(rowVal(r, ["Amount", "amount", "Transactions", "transactions"])));
        const canonKey = ident ? ident.toLowerCase() : party.toLowerCase();
        if (ident) {
          if (!byId.has(canonKey)) byId.set(canonKey, new Set());
          byId.get(canonKey).add(party);
        }
        if (!partyLinks[canonKey]) partyLinks[canonKey] = [];
        if (!uniqueTxIds.has(txRef)) {
          uniqueTxIds.add(txRef);
          consolidatedTotal = round2(consolidatedTotal + txAmt);
          partyLinks[canonKey].push({ txRef, amount: txAmt, enteredName: party });
        }
      });

      let dupIdentities = 0;
      byId.forEach((names, ident) => {
        if (names.size > 1) {
          dupIdentities += 1;
          const msg = `Duplicate identity (${ident}) across names: ${Array.from(names).join(" / ")}.`;
          if (!confirmed) alerts.push(msg + " Confirm consolidation before disclosure aggregation.");
        }
      });

      return buildResult(meta, {
        status: dupIdentities > 0 && !confirmed ? "Exception" : "Agreed",
        alerts,
        blockers,
        variances,
        metrics: {
          rowCount: rows.length,
          duplicateIdentityCount: dupIdentities,
          uniquePartyCount: byId.size || rows.length,
          consolidatedDisclosureTotal: consolidatedTotal,
          partyLinks,
          identityConfirmed: confirmed,
        },
        rows,
      });
    }

    if (meta.ref === "RP.20") {
      let total = 0;
      rows.forEach((r, i) => {
        const amt = round2(num(rowVal(r, ["Amount", "amount"])));
        const comp = str(rowVal(r, ["Comparable terms", "comparableTerms"]));
        const sup = str(rowVal(r, ["Support", "support"]));
        const auth = str(rowVal(r, ["Authorisation", "authorisation"]));
        total = round2(total + amt);
        if (/market/i.test(comp) && !sup) alerts.push(`Row ${i + 1}: Comparable terms missing Support.`);
        if (!auth) alerts.push(`Row ${i + 1}: missing Authorisation.`);
      });
      return buildResult(meta, { alerts, blockers, variances, metrics: { rowCount: rows.length, transactionTotal: total }, rows });
    }

    // RP.40 Remuneration and disclosure
    let compSum = 0;
    const expected65_60 = hasVal(data && data.directors6560Total) ? round2(num(data.directors6560Total)) : null;
    rows.forEach((r) => {
      compSum = round2(compSum + num(rowVal(r, ["Compensation", "compensation"])));
    });
    if (expected65_60 != null && Math.abs(compSum - expected65_60) > EPS) {
      variances.push({ label: "RP.40 compensation vs 65.60", amount: round2(compSum - expected65_60) });
    }
    return buildResult(meta, { alerts, blockers, variances, metrics: { rowCount: rows.length, totalCompensation: compSum }, rows });
  }

  function evaluateA22(meta, data, eng) {
    const rows = extractRows(data);
    const reportDate = (data && data.reportDate) || (eng && eng.reportDate) || "";
    const alerts = [];
    const blockers = [];
    const variances = [];
    if (rows.length === 0 && !(data && (data.baseCase || data.downsideCase))) return emptyOpenResult(meta);

    if (meta.ref === "SE.10") {
      let openEvents = 0;
      rows.forEach((r, i) => {
        const rev = str(rowVal(r, ["Date reviewed", "dateReviewed"]));
        const cond = str(rowVal(r, ["Year-end condition", "yearEndCondition"]));
        const ev = str(rowVal(r, ["Evidence", "evidence"]));
        if (reportDate && rev && rev < reportDate) alerts.push(`Row ${i + 1}: Date reviewed (${rev}) precedes report date (${reportDate}).`);
        if (!cond || !ev) {
          openEvents += 1;
          alerts.push(`Row ${i + 1}: missing Year-end condition or Evidence.`);
        }
      });
      return buildResult(meta, { alerts, blockers, variances, metrics: { rowCount: rows.length, openEventCount: openEvents }, rows });
    }

    if (meta.ref === "SE.20") {
      let openCount = 0;
      const evalRows = rows.map((r, i) => {
        const ev = str(rowVal(r, ["Event", "event"])) || `SE-${i + 1}`;
        const assess = str(rowVal(r, ["Assessment", "assessment", "treatmentDecision"]));
        const jRef = str(rowVal(r, ["Journal ref", "journalRef"]));
        const nRef = str(rowVal(r, ["Note ref", "noteRef"]));
        const missingDecision = !assess || /^open$/i.test(assess);
        const missingRef = (/^adjusting$/i.test(assess) && !jRef) || (/^non[-\s]?adjusting$/i.test(assess) && !nRef);
        if (missingDecision || missingRef) {
          openCount += 1;
          blockers.push(`${ev}: treatment decision or required Journal/Note ref open — clearance blocked.`);
          alerts.push(`${ev}: remains open pending treatment decision.`);
        }
        return { index: i, event: ev, assessment: assess, open: missingDecision || missingRef };
      });
      return buildResult(meta, {
        status: openCount > 0 ? "Blocked" : "Agreed",
        alerts,
        blockers,
        variances,
        metrics: { rowCount: evalRows.length, openDecisionCount: openCount, clearanceBlocked: openCount > 0 },
        rows: evalRows,
      });
    }

    if (meta.ref === "SE.30") {
      // Multi-scenario cash forecast (base vs downside) — preserves base scenario!
      const evalScenario = (list) => (Array.isArray(list) ? list : []).map((r, i) => {
        const period = str(rowVal(r, ["Period", "period"])) || `P${i + 1}`;
        const openCash = round2(num(rowVal(r, ["Opening cash", "openingCash"])));
        const inflows = round2(num(rowVal(r, ["Inflows", "inflows"])));
        const outflows = round2(num(rowVal(r, ["Outflows", "outflows"])));
        const funding = round2(num(rowVal(r, ["Funding", "funding"])));
        const headroom = round2(openCash + inflows - outflows + funding);
        return { period, openingCash: openCash, inflows, outflows, funding, headroom, shortfall: headroom < -EPS };
      });

      const baseRaw = Array.isArray(data && data.baseCase) ? data.baseCase : rows;
      const downsideRaw = Array.isArray(data && data.downsideCase) ? data.downsideCase : [];
      const baseEval = evalScenario(baseRaw);
      const downEval = evalScenario(downsideRaw);
      const baseMin = baseEval.length ? Math.min.apply(null, baseEval.map((x) => x.headroom)) : 0;
      const downMin = downEval.length ? Math.min.apply(null, downEval.map((x) => x.headroom)) : baseMin;
      const shortfallPeriods = (downEval.length ? downEval : baseEval).filter((x) => x.shortfall);

      shortfallPeriods.forEach((sp) => {
        variances.push({ label: `Cash shortfall in ${sp.period}`, amount: sp.headroom });
        alerts.push(`Funding gap / negative headroom ${curPrefix()}${money(sp.headroom)} in ${sp.period} (base forecast preserved intact).`);
      });

      return buildResult(meta, {
        status: shortfallPeriods.length > 0 ? "Exception" : "Agreed",
        alerts,
        blockers,
        variances,
        metrics: {
          baseScenarioPreserved: true,
          basePeriods: baseEval,
          downsidePeriods: downEval,
          baseMinHeadroom: baseMin,
          downsideMinHeadroom: downMin,
          shortfallPeriods: shortfallPeriods.map((s) => s.period),
        },
        rows: downEval.length ? downEval : baseEval,
      });
    }

    // SE.40 Funding and commitments
    let netAvail = 0;
    const horizon = (data && data.forecastHorizon) || "";
    rows.forEach((r, i) => {
      const fac = str(rowVal(r, ["Facility", "facility"])) || `FAC-${i + 1}`;
      const exp = str(rowVal(r, ["Expiry", "expiry"]));
      const cov = str(rowVal(r, ["Covenant", "covenant"]));
      const amt = round2(num(rowVal(r, ["Available funding", "availableFunding"])));
      const sup = str(rowVal(r, ["Support evidence", "supportEvidence"]));
      if (!sup) blockers.push(`${fac}: missing Support evidence for liquidity reliance.`);
      if (horizon && exp && exp <= horizon) alerts.push(`${fac}: expires ${exp} within forecast horizon.`);
      else if (!/breach/i.test(cov) && sup) netAvail = round2(netAvail + amt);
    });
    return buildResult(meta, { alerts, blockers, variances, metrics: { rowCount: rows.length, netAvailableFunding: netAvail }, rows });
  }

  function evaluateA23(meta, data, eng) {
    const rows = extractRows(data);
    if (isDormantTemplate(meta, data, eng, rows)) {
      return emptyOpenResult(meta, "INV dormant template — zero completion blockers.");
    }
    const alerts = [];
    const blockers = [];
    const variances = [];

    if (meta.ref === "INV.10") {
      rows.forEach((r, i) => {
        const cls = str(rowVal(r, ["Class", "class"])) || `Class-${i + 1}`;
        const closing = round2(num(rowVal(r, ["Closing", "closing"])));
        const costOfSales = rowVal(r, ["Cost of sales", "costOfSales"]);
        const cos = round2(num(costOfSales));
        const listing = round2(num(rowVal(r, ["Listing", "listing"])));
        const tb = round2(num(rowVal(r, ["TB", "tb"])));
        const diff = round2(listing - tb);
        if (cos === 0 && hasVal(costOfSales)) alerts.push(`${cls}: Cost of sales is zero — inventory days unavailable.`);
        if (Math.abs(diff) > EPS) variances.push({ label: `${cls} listing vs TB`, amount: diff });
      });
      return buildResult(meta, { alerts, blockers, variances, metrics: { rowCount: rows.length }, rows });
    }

    if (meta.ref === "INV.30") {
      // Bidirectional missing items: Count-to-List (Floor-to-Sheet) & List-to-Count (Sheet-to-Floor)
      const countToListMissing = [];
      const listToCountMissing = [];

      const countList = Array.isArray(data && data.countRecords) ? data.countRecords : null;
      const finalList = Array.isArray(data && data.finalListing) ? data.finalListing : null;

      if (countList && finalList) {
        const listedCodes = new Set(finalList.map((x) => str(rowVal(x, ["Stock code", "stockCode", "code"])).toLowerCase()).filter(Boolean));
        const countedCodes = new Set(countList.map((x) => str(rowVal(x, ["Stock code", "stockCode", "code"])).toLowerCase()).filter(Boolean));
        countList.forEach((x) => {
          const code = str(rowVal(x, ["Stock code", "stockCode", "code"]));
          if (code && !listedCodes.has(code.toLowerCase())) {
            countToListMissing.push({ stockCode: code, ref: str(rowVal(x, ["Ref", "countRef"])) || code, followUp: "Open" });
            alerts.push(`Count-to-List missing: counted item ${code} absent from final inventory listing.`);
          }
        });
        finalList.forEach((x) => {
          const code = str(rowVal(x, ["Stock code", "stockCode", "code"]));
          if (code && !countedCodes.has(code.toLowerCase())) {
            listToCountMissing.push({ stockCode: code, ref: str(rowVal(x, ["Ref", "listRef"])) || code, followUp: "Open" });
            alerts.push(`List-to-Count missing: listed item ${code} absent from count records.`);
          }
        });
      } else {
        rows.forEach((r, i) => {
          const dir = str(rowVal(r, ["Direction", "direction"]));
          const code = str(rowVal(r, ["Stock code", "stockCode", "code"])) || `STK-${i + 1}`;
          const cli = round2(num(rowVal(r, ["Client count", "clientCount"])));
          const aud = round2(num(rowVal(r, ["Auditor count", "auditorCount"])));
          const listed = str(rowVal(r, ["Final listing", "finalListing"]));
          const diff = round2(aud - cli);
          if (/floor[-\s]?to[-\s]?sheet|count[-\s]?to[-\s]?list/i.test(dir) && (/missing|absent|none/i.test(listed) || !listed)) {
            countToListMissing.push({ stockCode: code, ref: `C2L-${i + 1}`, followUp: "Open" });
            alerts.push(`Count-to-List missing: ${code} absent from final listing.`);
          } else if (/sheet[-\s]?to[-\s]?floor|list[-\s]?to[-\s]?count/i.test(dir) && (aud === 0 || /missing|absent/i.test(str(r.status || "")))) {
            listToCountMissing.push({ stockCode: code, ref: `L2C-${i + 1}`, followUp: "Open" });
            alerts.push(`List-to-Count missing: ${code} absent from count records.`);
          }
          if (Math.abs(diff) > EPS) variances.push({ label: `${code} count variance`, amount: diff });
        });
      }

      const missingTotal = countToListMissing.length + listToCountMissing.length;
      return buildResult(meta, {
        status: missingTotal > 0 || variances.length > 0 ? "Exception" : "Agreed",
        alerts,
        blockers,
        variances,
        metrics: {
          countToListMissingCount: countToListMissing.length,
          listToCountMissingCount: listToCountMissing.length,
          countToListMissing,
          listToCountMissing,
        },
        rows,
      });
    }

    if (meta.ref === "INV.60") {
      rows.forEach((r, i) => {
        const code = str(rowVal(r, ["Stock code", "stockCode"])) || `STK-${i + 1}`;
        const uCost = round2(num(rowVal(r, ["Unit cost", "unitCost"])));
        const sp = round2(num(rowVal(r, ["Selling price", "sellingPrice"])));
        const cc = round2(num(rowVal(r, ["Completion costs", "completionCosts"])));
        const sc = round2(num(rowVal(r, ["Selling costs", "sellingCosts"])));
        const rawQty = rowVal(r, ["Quantity", "quantity"]);
        const qty = hasVal(rawQty) ? num(rawQty) : 1;
        const nrv = round2(sp - cc - sc);
        const wd = round2(Math.max(0, uCost - nrv) * qty);
        const clientWd = round2(num(rowVal(r, ["Write-down", "clientWriteDown"])));
        const diff = round2(clientWd - wd);
        if (Math.abs(diff) > EPS && !hasVal(rawQty)) alerts.push(`${code}: Quantity is blank, so the write-down is calculated for one unit.`);
        if (Math.abs(diff) > EPS) variances.push({ label: `${code} NRV write-down diff`, amount: diff });
      });
      return buildResult(meta, { alerts, blockers, variances, metrics: { rowCount: rows.length }, rows });
    }

    // Remaining INV schedules (INV.20, INV.40, INV.50, INV.70, INV.80)
    rows.forEach((r, i) => {
      const diff = round2(num(rowVal(r, ["Difference", "difference"])));
      if (Math.abs(diff) > EPS) variances.push({ label: `${meta.ref} row ${i + 1} variance`, amount: diff });
    });
    return buildResult(meta, { alerts, blockers, variances, metrics: { rowCount: rows.length }, rows });
  }

  function evaluateA24(meta, data, eng) {
    const rows = extractRows(data);
    if (isDormantTemplate(meta, data, eng, rows)) {
      return emptyOpenResult(meta, "IP dormant template — zero completion blockers.");
    }
    const alerts = [];
    const blockers = [];
    const variances = [];

    if (meta.ref === "IP.10") {
      rows.forEach((r, i) => {
        const prop = str(rowVal(r, ["Property", "property"])) || `PROP-${i + 1}`;
        const deed = str(rowVal(r, ["Title deed", "titleDeed"]));
        const use = str(rowVal(r, ["Use", "use"]));
        if (!deed) alerts.push(`${prop}: missing Title deed.`);
        if (/owner-occupied/i.test(use) && !r.mixedUseSplit) alerts.push(`${prop}: owner-occupied property requires mixed-use split.`);
      });
      return buildResult(meta, { alerts, blockers, variances, metrics: { rowCount: rows.length }, rows });
    }

    if (meta.ref === "IP.20" || meta.ref === "IP.30") {
      // Single IFRS for SMEs measurement basis per property; block duplicate in alternative schedule
      const selectedBasis = str((data && data.selectedBasis) || (meta.ref === "IP.30" ? "cost-depreciation" : "fair-value"));
      const altRows = Array.isArray(data && data.alternativeScheduleRows) ? data.alternativeScheduleRows
        : (Array.isArray(data && data.otherScheduleProperties) ? data.otherScheduleProperties.map((p) => ({ property: p })) : []);
      const altSet = new Set(altRows.map((x) => str(typeof x === "string" ? x : rowVal(x, ["Property", "property"])).toLowerCase()).filter(Boolean));
      const seenProps = new Set();
      let totalCarrying = 0;
      let duplicateCount = 0;

      const evalRows = rows.map((r, i) => {
        const prop = str(rowVal(r, ["Property", "property"])) || `PROP-${i + 1}`;
        const pKey = prop.toLowerCase();
        let closing = 0;
        if (meta.ref === "IP.20") {
          const open = round2(num(rowVal(r, ["Opening value", "openingValue"])));
          const add = round2(num(rowVal(r, ["Additions", "additions"])));
          const trf = round2(num(rowVal(r, ["Transfers", "transfers"])));
          const disp = round2(num(rowVal(r, ["Disposals", "disposals"])));
          const valChg = round2(num(rowVal(r, ["Value change", "valueChange"])));
          closing = round2(open + add + trf - disp + valChg);
        } else {
          const cost = round2(num(rowVal(r, ["Cost", "cost"])));
          const res = round2(num(rowVal(r, ["Residual value", "residualValue"])));
          const life = num(rowVal(r, ["Useful life", "usefulLife"]));
          const months = hasVal(rowVal(r, ["Active months", "activeMonths", "Months"])) ? num(rowVal(r, ["Active months", "activeMonths", "Months"])) : 12;
          const openDep = round2(num(rowVal(r, ["Accumulated depreciation", "accumDepOpen"])));
          const imp = round2(num(rowVal(r, ["Impairment", "impairment"])));
          if (life <= 0) alerts.push(`${prop}: Useful life <= 0 guarded.`);
          const depBase = Math.max(0, round2(cost - res));
          const charge = hasVal(rowVal(r, ["Charge", "charge"]))
            ? round2(num(rowVal(r, ["Charge", "charge"])))
            : (life <= 0 ? 0 : round2((depBase / life) * (months / 12)));
          closing = round2(cost - openDep - charge - imp);
        }

        const inAltSchedule = altSet.has(pKey);
        const alreadyIncludedHere = seenProps.has(pKey);
        const isDuplicateAcrossSchedules = inAltSchedule || alreadyIncludedHere;
        if (!alreadyIncludedHere) {
          seenProps.add(pKey);
          totalCarrying = round2(totalCarrying + closing);
        }
        if (isDuplicateAcrossSchedules) {
          duplicateCount += 1;
          blockers.push(`Property "${prop}" cannot appear in both IP.20 and IP.30 — duplicate blocked and single measurement basis (${selectedBasis}) retained.`);
        }
        return { index: i, property: prop, closingValue: closing, duplicateBlocked: isDuplicateAcrossSchedules };
      });

      return buildResult(meta, {
        status: duplicateCount > 0 ? "Blocked" : (alerts.length > 0 ? "Open" : "Agreed"),
        alerts,
        blockers,
        variances,
        metrics: {
          rowCount: evalRows.length,
          selectedBasis,
          totalCarryingValue: totalCarrying,
          duplicatePropertyCount: duplicateCount,
          singleContributionEnforced: true,
        },
        rows: evalRows,
      });
    }

    // IP.40, IP.50
    rows.forEach((r, i) => {
      const v = round2(num(rowVal(r, ["Variance", "variance"])));
      if (Math.abs(v) > EPS) variances.push({ label: `${meta.ref} row ${i + 1} variance`, amount: v });
    });
    return buildResult(meta, { alerts, blockers, variances, metrics: { rowCount: rows.length }, rows });
  }

  function evaluateA25(meta, data, eng) {
    const rows = extractRows(data);
    if (isDormantTemplate(meta, data, eng, rows)) {
      return emptyOpenResult(meta, "FA dormant template — zero completion blockers.");
    }
    const alerts = [];
    const blockers = [];
    const variances = [];

    if (meta.ref === "FA.10") {
      rows.forEach((r, i) => {
        const inst = str(rowVal(r, ["Instrument", "instrument"])) || `HLD-${i + 1}`;
        const units = round2(num(rowVal(r, ["Units", "units"])));
        const conf = round2(num(rowVal(r, ["Confirmation", "confirmationUnits", "custodianUnits"])));
        const diff = round2(units - conf);
        if (Math.abs(diff) > EPS) variances.push({ label: `${inst} custodian unit variance`, amount: diff });
      });
      return buildResult(meta, { alerts, blockers, variances, metrics: { rowCount: rows.length }, rows });
    }

    if (meta.ref === "FA.20") {
      // Holding movements: opening + purchases - sales + reinvestment + valueChange vs custodianUnits
      const evalRows = rows.map((r, i) => {
        const inst = str(rowVal(r, ["Instrument", "instrument", "holding"])) || `HLD-${i + 1}`;
        const open = round2(num(rowVal(r, ["Opening", "opening", "openingUnits"])));
        const acq = round2(num(rowVal(r, ["Acquisitions", "acquisitions", "purchases", "purchasesUnits"])));
        const disp = round2(num(rowVal(r, ["Disposals", "disposals", "sales", "salesUnits"])));
        const reinv = round2(num(rowVal(r, ["Reinvestment", "reinvestment"])));
        const valChg = round2(num(rowVal(r, ["Value change", "valueChange"])));
        const expectedClosingUnits = round2(open + acq - disp + reinv + valChg);
        const hasCustodian = hasVal(rowVal(r, ["Custodian units", "custodianUnits", "confirmationUnits"]));
        const custodianUnits = hasCustodian ? round2(num(rowVal(r, ["Custodian units", "custodianUnits", "confirmationUnits"]))) : null;
        const unitDiff = custodianUnits != null ? round2(expectedClosingUnits - custodianUnits) : 0;
        if (custodianUnits != null && Math.abs(unitDiff) > EPS) {
          variances.push({ label: `${inst} expected vs custodian units`, amount: unitDiff });
          alerts.push(`${inst}: computed ${expectedClosingUnits} units vs custodian ${custodianUnits} units (${Math.abs(unitDiff)}-unit difference flagged).`);
        }
        return { index: i, instrument: inst, expectedClosingUnits, custodianUnits, unitDifference: unitDiff };
      });
      return buildResult(meta, {
        status: variances.length > 0 ? "Exception" : "Agreed",
        alerts,
        blockers,
        variances,
        metrics: {
          rowCount: evalRows.length,
          expectedClosingUnits: evalRows[0].expectedClosingUnits,
          custodianUnits: evalRows[0].custodianUnits,
          unitVariance: evalRows[0].unitDifference,
        },
        rows: evalRows,
      });
    }

    // FA.30, FA.40, FA.50
    rows.forEach((r, i) => {
      if (meta.ref === "FA.30") {
        const priceSrc = str(rowVal(r, ["Price source", "priceSource"]));
        const val = round2(num(rowVal(r, ["Valuation", "valuation"])));
        const cv = round2(num(rowVal(r, ["Carrying value", "carryingValue"])));
        const imp = round2(num(rowVal(r, ["Impairment", "impairment"])));
        if (!priceSrc) alerts.push(`Row ${i + 1}: missing Price source.`);
        if (cv > val + EPS && imp <= EPS) variances.push({ label: `Row ${i + 1} carrying > valuation`, amount: round2(cv - val) });
      }
      if (meta.ref === "FA.40") {
        const dir = str(rowVal(r, ["Direction", "direction"]));
        if (!dir) alerts.push(`Row ${i + 1}: counterparty Direction unconfirmed.`);
      }
      if (meta.ref === "FA.50") {
        const inc = str(rowVal(r, ["Income ref", "incomeRef"]));
        const cls = str(rowVal(r, ["Classification", "classification"]));
        if (!inc || !cls) alerts.push(`Row ${i + 1}: missing Income ref or Maturity Classification.`);
      }
    });
    return buildResult(meta, { alerts, blockers, variances, metrics: { rowCount: rows.length }, rows });
  }

  function evaluateA26(meta, data, eng) {
    const rows = extractRows(data);
    if (isDormantTemplate(meta, data, eng, rows)) {
      return emptyOpenResult(meta, "II dormant template — zero completion blockers.");
    }
    const alerts = [];
    const blockers = [];
    const variances = [];

    if (meta.ref === "II.10") {
      rows.forEach((r, i) => {
        const gl = round2(num(rowVal(r, ["GL interest", "glInterest"])));
        const stmt = round2(num(rowVal(r, ["Statement income", "statementIncome"])));
        const acc = round2(num(rowVal(r, ["Accrual", "accrual"])));
        const diff = round2(gl - (stmt + acc));
        if (Math.abs(diff) > EPS) variances.push({ label: `Row ${i + 1} interest variance`, amount: diff });
      });
      return buildResult(meta, { alerts, blockers, variances, metrics: { rowCount: rows.length }, rows });
    }

    if (meta.ref === "II.20") {
      rows.forEach((r, i) => {
        const avg = round2(num(rowVal(r, ["Average balance", "averageBalance"])));
        const rate = rateOf(rowVal(r, ["Rate", "rate"]));
        const pDays = num(rowVal(r, ["Period", "periodDays"]));
        const yDays = hasVal(rowVal(r, ["Year days", "yearDays"])) ? num(rowVal(r, ["Year days", "yearDays"])) : 365;
        const rec = round2(num(rowVal(r, ["Recognised", "recognised"])));
        if (yDays <= 0 || pDays <= 0) alerts.push(`Row ${i + 1}: Period/Year days <= 0 guarded.`);
        else {
          const exp = round2(avg * rate * (pDays / yDays));
          const diff = round2(rec - exp);
          if (Math.abs(diff) > EPS) variances.push({ label: `Row ${i + 1} loan interest variance`, amount: diff });
        }
      });
      return buildResult(meta, { alerts, blockers, variances, metrics: { rowCount: rows.length }, rows });
    }

    // II.30 Dividend income — prevent duplicate bank receipt allocation across two declarations
    const usedReceipts = new Set();
    let matchedCount = 0;
    let duplicateCount = 0;
    let openDeclCount = 0;
    const evalRows = rows.map((r, i) => {
      const holding = str(rowVal(r, ["Holding", "holding"])) || `HLD-${i + 1}`;
      const decl = str(rowVal(r, ["Declaration", "declaration"])) || `DECL-${i + 1}`;
      const gross = round2(num(rowVal(r, ["Gross", "gross"])));
      const wht = round2(num(rowVal(r, ["Withholding", "withholding"])));
      const net = round2(gross - wht);
      const rcpt = str(rowVal(r, ["Receipt", "receipt", "bankReceipt"]));
      let matched = false;
      let dup = false;
      if (rcpt) {
        const key = rcpt.toLowerCase();
        if (usedReceipts.has(key)) {
          dup = true;
          duplicateCount += 1;
          openDeclCount += 1;
          blockers.push(`Duplicate receipt allocation: receipt "${rcpt}" cannot be reused on ${decl} (${holding}) — second declaration stays Open.`);
        } else {
          usedReceipts.add(key);
          matched = true;
          matchedCount += 1;
        }
      } else {
        openDeclCount += 1;
        alerts.push(`${decl} (${holding}): no bank receipt matched — stays Open.`);
      }
      return { index: i, holding, declaration: decl, netDividend: net, receipt: matched ? rcpt : "", matched, duplicateBlocked: dup, open: !matched };
    });
    return buildResult(meta, {
      status: duplicateCount > 0 ? "Blocked" : (openDeclCount > 0 ? "Open" : "Agreed"),
      alerts,
      blockers,
      variances,
      metrics: {
        rowCount: evalRows.length,
        matchedDeclarationCount: matchedCount,
        openDeclarationCount: openDeclCount,
        duplicateAllocationCount: duplicateCount,
      },
      rows: evalRows,
    });
  }

  function evaluateA27(meta, data, eng) {
    const rows = extractRows(data);
    if (isDormantTemplate(meta, data, eng, rows)) {
      return emptyOpenResult(meta, "IA dormant template — zero completion blockers.");
    }
    const alerts = [];
    const blockers = [];
    const variances = [];

    if (meta.ref === "IA.10") {
      let openRights = 0;
      rows.forEach((r, i) => {
        const asset = str(rowVal(r, ["Asset", "asset"])) || `IA-${i + 1}`;
        const agmt = str(rowVal(r, ["Agreement", "agreement", "licenceAgreement"]));
        const sup = str(rowVal(r, ["Support", "support"]));
        if (!agmt || !sup) {
          openRights += 1;
          alerts.push(`${asset}: missing Agreement or Support — rights check remains Open.`);
        }
      });
      return buildResult(meta, {
        status: openRights > 0 ? "Open" : "Agreed",
        alerts,
        blockers,
        variances,
        metrics: { rowCount: rows.length, rightsCheckOpen: openRights > 0 },
        rows,
      });
    }

    if (meta.ref === "IA.20") {
      let openRights = 0;
      let closingTotal = 0;
      const evalRows = rows.map((r, i) => {
        const asset = str(rowVal(r, ["Asset", "asset"])) || `LIC-${i + 1}`;
        const open = round2(num(rowVal(r, ["Opening", "opening", "openingCarryingValue"])));
        const add = round2(num(rowVal(r, ["Additions", "additions"])));
        const disp = round2(num(rowVal(r, ["Disposals", "disposals"])));
        const rawLife = rowVal(r, ["Life", "life", "usefulLife"]);
        const life = hasVal(rawLife) ? num(rawLife) : null;
        const amort = hasVal(rowVal(r, ["Amortisation", "amortisation"]))
          ? round2(num(rowVal(r, ["Amortisation", "amortisation"])))
          : (life != null && life > 0 ? round2((open + add) / life) : 0);
        const imp = round2(num(rowVal(r, ["Impairment", "impairment"])));
        const closing = round2(open + add - disp - amort - imp);
        closingTotal = round2(closingTotal + closing);
        const hasTb = hasVal(rowVal(r, ["TB", "tb"]));
        const tb = hasTb ? round2(num(rowVal(r, ["TB", "tb"]))) : closing;
        const diff = round2(closing - tb);
        const agmt = str(rowVal(r, ["Licence agreement", "licenceAgreement", "Agreement", "agreement"]));
        const availDate = str(rowVal(r, ["Available for use", "availableForUse"]));
        if (life != null && life <= 0) alerts.push(`${asset}: Useful life <= 0 guarded (no #DIV/0!).`);
        if (Math.abs(diff) > EPS) variances.push({ label: `${asset} closing vs TB`, amount: diff });
        if (!agmt || (hasVal(rowVal(r, ["Available for use", "availableForUse"])) === false && r.requireAvailableForUse === true)) {
          openRights += 1;
          alerts.push(`${asset}: movement closes at ${curPrefix()}${money(closing)}, but rights check remains Open (missing licence agreement).`);
        }
        return { index: i, asset, closing, tb, difference: diff, rightsCheckOpen: !agmt, availableForUse: availDate };
      });
      const status = variances.length > 0 ? "Exception" : (openRights > 0 || alerts.length > 0 ? "Open" : "Agreed");
      return buildResult(meta, {
        status,
        alerts,
        blockers,
        variances,
        metrics: {
          rowCount: evalRows.length,
          closingValue: closingTotal,
          rightsCheckOpen: openRights > 0,
        },
        rows: evalRows,
      });
    }

    // IA.30 Impairment and disclosure
    rows.forEach((r, i) => {
      const asset = str(rowVal(r, ["Asset", "asset"])) || `IA-${i + 1}`;
      const cv = round2(num(rowVal(r, ["Carrying value", "carryingValue"])));
      const rec = round2(num(rowVal(r, ["Recoverable value", "recoverableValue"])));
      if (hasVal(rowVal(r, ["Recoverable value", "recoverableValue"])) && cv > rec + EPS) {
        variances.push({ label: `${asset} impairment deficit`, amount: round2(cv - rec) });
      }
    });
    return buildResult(meta, { alerts, blockers, variances, metrics: { rowCount: rows.length }, rows });
  }

  /* =========================================================================
   * Dispatcher & Public API
   * ========================================================================= */

  const AREA_EVALUATORS = {
    A03: evaluateA03,
    A04: evaluateA04,
    A05: evaluateA05,
    A06: evaluateA06,
    A07: evaluateA07,
    A08: evaluateA08,
    A09: evaluateA09,
    A10: evaluateA10,
    A11: evaluateA11,
    A12: evaluateA12,
    A13: evaluateA13,
    A14: evaluateA14,
    A15: evaluateA15,
    A16: evaluateA16,
    A17: evaluateA17,
    A18: evaluateA18,
    A19: evaluateA19,
    A20: evaluateA20,
    A21: evaluateA21,
    A22: evaluateA22,
    A23: evaluateA23,
    A24: evaluateA24,
    A25: evaluateA25,
    A26: evaluateA26,
    A27: evaluateA27,
  };

  const FILE_WIDE_CALCULATORS = {
    A01: ["OB.10", "OB.20", "OB.30"],
    A02: ["AR.10", "AR.20", "AR.30", "AR.40", "AR.50", "AR.60"],
  };

  function evaluateFileWideSchedule(areaId, scheduleRef, data, eng) {
    const refs = FILE_WIDE_CALCULATORS[areaId];
    if (!refs) return null;
    const index = refs.findIndex((ref, i) => ref === scheduleRef || `${areaId}.0${i + 1}` === scheduleRef);
    if (index < 0) return null;
    const ref = refs[index];
    const meta = { areaId, ref, planKey: `${areaId}.0${index + 1}` };
    const block = Array.isArray(data) ? { rows: data } : data || {};
    const result = getWpTemplates()?.computeScheduleSummary({ ref }, block, eng).specialized;
    if (!result) return buildResult(meta, { blockers: [`${ref} calculator is unavailable.`], summary: `${ref}: Blocked` });
    const { ref: _ref, rows, passed, alerts, ...metrics } = result;
    const incompleteOnly = metrics.incompleteRowCount > 0 && !metrics.varianceCount && !metrics.exceptionCount && !metrics.rejectedPnLCount;
    const agreed = RECORD_ONLY_SCHEDULES.has(ref) ? "Recorded" : "Agreed";
    const status = !rows.length || incompleteOnly || (passed && alerts.length) ? "Open" : passed ? agreed : "Exception";
    return buildResult(meta, { status, rows, alerts, warnings: alerts.slice(), metrics, summary: `${ref}: ${status}` });
  }

  // Totals the preparer enters on schedules whose calculator doesn't recompute them:
  // [entered column, columns to add, columns to take away].
  const ENTERED_TOTALS = {
    "65.10": [
      ["CY total", ["Basic pay", "Overtime", "Bonuses", "Employer costs"], []],
      ["Movement", ["CY total"], ["PY total"]],
    ],
    "305.80": [["Carrying amount", ["Cost"], ["Depreciation"]]],
    "347.40": [["Closing", ["Opening", "Advances", "Interest"], ["Repayments"]]],
    "395.10": [["Difference", ["Carrying value"], ["Tax base"]]],
    "395.30": [["Closing", ["Opening", "Income statement", "Equity", "Other changes"], []]],
    "620.10": [["Available", ["Limit"], ["Drawn"]]],
    "695.30": [["Control balance", ["Payable", "Unallocated"], ["Receivable"]]],
    "795.30": [["Note value", ["Tax effect"], []]],
    "805.10": [["Available", ["Authorised"], ["Issued"]]],
    "810.20": [["Net", ["Gross"], ["Withholding"]]],
    "INV.50": [["Recalculated cost", ["Unit cost", "Freight", "Labour", "Overhead"], ["Discount"]]],
    "RP.30": [["Closing", ["Opening", "Transactions"], ["Settlements"]]],
    "SE.30": [["Headroom", ["Opening cash", "Inflows", "Funding"], ["Outflows"]]],
    "FA.20": [["Closing", ["Opening", "Acquisitions", "Reinvestment", "Value change"], ["Disposals"]]],
    "FA.40": [["Closing", ["Opening", "Advances"], ["Repayments"]]],
    "II.30": [["Receipt", ["Gross"], ["Withholding"]]],
    "IP.20": [["Closing value", ["Opening value", "Additions", "Transfers", "Value change"], ["Disposals"]]],
    "IP.50": [["Gain or loss", ["Proceeds"], ["Carrying value"]]],
  };

  // Columns whose absence the calculator would paper over with a default, leaving a
  // figure compared with itself. Each inner list is a set of alternatives; a value
  // held on the schedule itself (controlAccount, reportedTaxExpense) also counts.
  const COMPARISON_COLUMNS = {
    "305.10": [["TB"]],
    "305.60": [["Client charge"]],
    "305.80": [["Carrying amount", "Lead carrying value"]],
    "430.10": [["Control account"]],
    "430.30": [["Balance"]],
    "430.40": [["Client allowance"]],
    "347.40": [["Closing"]],
    "550.40": [["Interest"]],
    "550.60": [["Total"]],
    "620.30": [["Book balance"]],
    "810.20": [["Net"]],
    "695.30": [["Control balance"]],
    "395.10": [["Difference"]],
    "395.30": [["Closing"]],
    "795.20": [["Ledger", "Reported tax expense"]],
    "795.30": [["Tax effect", "Current tax", "Deferred tax"], ["Note value", "Reported tax expense"]],
    "INV.10": [["Listing"], ["TB"]],
    "INV.60": [["Write-down"]],
    "IP.20": [["Closing value"]],
    "FA.20": [["Closing"]],
    "II.20": [["Recognised"]],
  };

  // Registers and assessments: the calculator checks that entries are complete but has
  // no two amounts to compare, so a finished one reads Recorded instead of Agreed.
  const RECORD_ONLY_SCHEDULES = new Set([
    "AR.10", "AR.40", "AR.50", "AR.60", "65.80", "305.30", "305.40", "305.50", "430.20", "430.70", "430.90",
    "630.50", "420.40", "420.70", "347.10", "348.10", "348.30", "550.10", "550.20", "550.50", "620.20", "805.20",
    "805.30", "805.40", "810.30", "810.40", "395.20", "VAT.40", "OI.10", "JM.20", "JM.30", "RP.10", "RP.20",
    "RP.40", "65.10", "430.50", "620.10", "805.10", "OI.30", "SE.30", "SE.10", "SE.20", "SE.40", "INV.20", "INV.70", "IP.10", "IP.30", "FA.30", "FA.50", "IA.10",
    "INV.80", "IA.30", "IP.40",
  ]);

  // Cut-off schedules compare two dates or periods, not two amounts: [one side, the other side, amount at stake].
  const PERIOD_PAIRS = {
    "420.20": [["Debit date"], ["Credit date"], "Amount"],
    "430.60": [["GL period"], ["Expected period", "Delivery date"], "Amount"],
    "630.60": [["GL date"], ["Expected period", "Receipt date"], "Amount"],
    "INV.40": [["GL period"], ["Movement date"], "Units"],
  };

  function checkAgreement(meta, data, result, yearEnd) {
    const trace = _trace;
    _trace = null;
    const invalid = [...trace.invalid.values()].map((bad) => `${bad.label}: "${bad.text}" is not an amount.`);
    if (invalid.length) {
      result.alerts.push(...invalid);
      if (result.warnings !== result.alerts) result.warnings.push(...invalid);
    }
    if (result.status !== "Agreed") return result;

    const recordOnly = RECORD_ONLY_SCHEDULES.has(meta.ref);
    const allRows = extractRows(data).filter((row) => row && typeof row === "object");
    const filled = allRows.filter((row) => Object.values(row).some(hasVal));
    const problems = invalid.slice();
    const isAmount = (row, field) => { const v = findRowVal(row, [field]); return hasVal(v) && amountText(v) !== null; };
    const pair = PERIOD_PAIRS[meta.ref];
    const comparesOtherwise = (row) => (pair
      ? [pair[0], pair[1]].every((names) => hasVal(findRowVal(row, names)))
      : (ENTERED_TOTALS[meta.ref] || []).some(([field, add, less]) => isAmount(row, field) && [...add, ...less].some((f) => isAmount(row, f))));
    // An amount held on the schedule itself, such as a control total, is one side of the comparison.
    const outsideRows = Array.isArray(data.rows)
      && Object.keys(data).some((k) => !["materiality", "sampleBasis"].includes(k) && hasVal(data[k]) && typeof data[k] !== "object"
        && !/date|yearend|ref|status|conclusion|notes|title|key|at$|by$/i.test(k) && amountText(data[k]) !== null);
    if (!filled.length) problems.push("Nothing has been entered yet.");
    filled.forEach((row) => {
      const label = `Row ${allRows.indexOf(row) + 1}`;
      const seen = trace.rows.get(row) || { entries: 0, amounts: new Set() };
      const known = seen.entries > 0 || hasVal(findRowVal(row, meta.fields));
      if (!known) problems.push(`${label}: nothing is entered in this schedule's columns.`);
      else if (pair && !comparesOtherwise(row)) problems.push(`${label}: enter ${pair[0][0]} and ${pair[1][0]} to compare them.`);
      else if (recordOnly || comparesOtherwise(row)) return;
      else if (seen.amounts.size === 0) problems.push(`${label}: no amounts are entered.`);
      else if (seen.amounts.size === 1 && !outsideRows) {
        problems.push(`${label}: only ${[...seen.amounts][0]} is entered, so there is nothing to compare it with.`);
      }
    });

    if (filled.length && !problems.length) {
      (COMPARISON_COLUMNS[meta.ref] || []).forEach((columns) => {
        const present = hasVal(findRowVal(data, columns)) || filled.some((row) => columns.some((c) =>
          hasVal(findRowVal(row, [c])) || (trace.rows.get(row) || { amounts: new Set() }).amounts.has(c)));
        if (!present) problems.push(`Enter ${columns[0]} to compare the figures.`);
      });
    }

    const variances = [];
    filled.forEach((row) => {
      const label = `Row ${allRows.indexOf(row) + 1}`;
      const value = (field) => findRowVal(row, [field]);
      if (pair && meta.ref === "INV.40" && comparesOtherwise(row)) {
        const [side, other] = [pair[0], pair[1]].map((names) => periodSide(findRowVal(row, names), yearEnd));
        if (side !== other) variances.push({ label: `${label} ${pair[0][0]} vs ${pair[1][0]}: wrong period`, amount: num(value(pair[2])) });
      }
      (ENTERED_TOTALS[meta.ref] || []).forEach(([field, add, less]) => {
        if (!hasVal(value(field)) || ![...add, ...less].some((f) => hasVal(value(f)))) return;
        const expected = round2(add.reduce((t, f) => t + num(value(f)), 0) - less.reduce((t, f) => t + Math.abs(num(value(f))), 0));
        const difference = round2(num(value(field)) - expected);
        if (Math.abs(difference) > EPS) variances.push({ label: `${label} ${field} vs ${curPrefix()}${money(expected)} calculated`, amount: difference });
      });
      meta.fields.filter((f) => /^(tb )?(difference|variance)$/i.test(f)).forEach((field) => {
        if (variances.length || (ENTERED_TOTALS[meta.ref] || []).some(([f]) => f === field)) return;
        const entered = round2(num(value(field)));
        if (Math.abs(entered) > EPS) variances.push({ label: `${label} ${field} entered`, amount: entered });
      });
    });

    const status = variances.length ? "Exception" : problems.length ? "Open" : recordOnly ? "Recorded" : "Agreed";
    if (status === "Agreed") return result;
    const added = problems.filter((p) => !invalid.includes(p));
    return {
      ...result,
      status,
      alerts: [...result.alerts, ...added],
      warnings: [...result.warnings, ...added],
      variances: [...result.variances, ...variances],
      summary: result.summary.replace(/Agreed$/, status),
    };
  }

  function evaluateAreaSchedule(areaIdOrPlanKey, schedRefOrData, dataOrEng, maybeEng) {
    let areaId = areaIdOrPlanKey;
    let schedRef = schedRefOrData;
    let data = dataOrEng;
    let eng = maybeEng;
    // Support 3-arg call: evaluateAreaSchedule(planKeyOrRef, payload, context)
    if (schedRefOrData === undefined || (typeof schedRefOrData === "object" && schedRefOrData !== null)) {
      data = schedRefOrData || {};
      eng = dataOrEng || {};
      const key = str(areaIdOrPlanKey);
      const upperKey = key.toUpperCase();
      let matched = false;
      for (const fwArea of Object.keys(FILE_WIDE_CALCULATORS)) {
        const fwRefs = FILE_WIDE_CALCULATORS[fwArea];
        const fwIdx = fwRefs.findIndex((r, i) => r === upperKey || `${fwArea}.0${i + 1}` === upperKey);
        if (fwIdx >= 0) {
          areaId = fwArea;
          schedRef = fwRefs[fwIdx];
          matched = true;
          break;
        }
      }
      if (!matched) {
        const found = resolveScheduleMeta("", key) || resolveScheduleMeta(key, "");
        if (found) {
          areaId = found.areaId;
          schedRef = found.ref;
        } else {
          schedRef = key;
        }
      }
    }
    const prevSym = _activeCurSym;
    _activeCurSym = resolveCurSym(eng, data);
    try {
      const fileWide = evaluateFileWideSchedule(str(areaId).toUpperCase(), str(schedRef).toUpperCase(), data, eng);
      if (fileWide) return fileWide;
      const meta = resolveScheduleMeta(areaId, schedRef);
      if (!meta) {
        const msg = `Unknown area/schedule reference: ${areaId} / ${schedRef}`;
        return {
          areaId: str(areaId).toUpperCase(),
          scheduleRef: str(schedRef),
          planKey: "",
          status: "Blocked",
          alerts: [msg],
          warnings: [],
          blockers: [msg],
          metrics: {},
          variances: [],
          summary: `Unknown schedule ${areaId}/${schedRef}`,
          rows: [],
        };
      }
      const evaluator = AREA_EVALUATORS[meta.areaId];
      _trace = { rows: new Map(), invalid: new Map(), last: null };
      return checkAgreement(meta, data || {}, evaluator(meta, data || {}, eng || {}), (data && data.yearEnd) || (eng && (eng.yearEnd || (eng.engagement && eng.engagement.yearEnd))) || "");
    } finally {
      _trace = null;
      _activeCurSym = prevSym;
    }
  }

  function getScheduleSchema(areaId, schedRef) {
    return resolveScheduleMeta(areaId, schedRef);
  }

  function listSchedules(areaId) {
    if (areaId) {
      return (AREA_SCHEDULES.get(str(areaId).toUpperCase()) || []).slice();
    }
    return RAW_SCHEDULES.map((_, idx) => Array.from(SCHEDULE_BY_PLAN_KEY.values())[idx]);
  }

  return {
    SCHEDULE_COUNT: RAW_SCHEDULES.length,
    AREA_IDS: Object.keys(AREA_EVALUATORS),
    evaluateAreaSchedule,
    getDefaultRows,
    getScheduleSchema,
    listSchedules,
    AREA_EVALUATORS,
  };
});
