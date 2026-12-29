/* External Auditor Framework — Reusable P3-P6 Working Paper Templates, Testing Engine & Calculators
 * Strict CSP-safe, zero remote URLs, zero inline scripts/handlers, zero client data.
 */
const eafWpTemplates = (function () {
  "use strict";

  const VAT_PERIODS = [
    "March/April",
    "May/June",
    "July/August",
    "September/October",
    "November/December",
    "January/February",
  ];

  const PROFORMA_PATTERN = /proforma|pro-forma|quote|quotation|estimate|missing|unverified|draft/i;
  let _activeCurSym = "$";
  function curPrefix(sym) { return wpCurPrefix(sym || _activeCurSym); }

  function esc(value) {
    return String(value == null ? "" : value)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;")
      .replace(/'/g, "&#39;");
  }

  // Turn an amount typed as 1,234.56, 1 234,56, 1.234,56 or (1 234.56) into plain
  // digits with a decimal point. The same rules as engine/amounts.py: a lone 1,234
  // means 1234, because that is how the app writes thousands. Returns "" for a blank
  // and null for text that is not an amount.
  function normalizeAmountText(value) {
    let text = String(value == null ? "" : value).replace(/[$€£¥]/g, "").trim();
    const bracketed = /^\(.*\)$/.test(text);
    if (bracketed) text = text.slice(1, -1).trim();
    text = text.replace(/^([+-]?)\s*R\s*(?=[\d.,+-])/i, "$1").replace(/^([+-])\s+/, "$1");
    if (!text || text === "-" || text === "–") return "";
    const sign = /^[+-]/.test(text) ? text[0] : "";
    let body = sign ? text.slice(1) : text;
    if (/^\d{1,3}(\s\d{3})+(?=$|[.,]\d*$)/.test(body)) {
      body = body.replace(/\s/g, "").replace(",", ".");
    } else if (/^\d{1,3}(,\d{2,3})*,\d{3}(\.\d*)?$/.test(body) && !/^0,/.test(body)) {
      body = body.replace(/,/g, "");
    } else if (/^\d{1,3}(\.\d{3})+,\d*$/.test(body) || /^\d{1,3}(\.\d{3}){2,}$/.test(body)) {
      body = body.replace(/\./g, "").replace(",", ".");
    } else if (/^\d*,\d+$/.test(body)) {
      body = body.replace(",", ".");
    }
    if (!/^(\d+\.?\d*|\.\d+)$/.test(body)) return null;
    const negative = (sign === "-") !== bracketed;
    return (negative ? "-" : "") + body;
  }

  function wpNum(value) {
    if (typeof value === "number") return isFinite(value) ? value : 0;
    const cleaned = normalizeAmountText(value);
    if (!cleaned) return 0;
    const n = Number(cleaned);
    return isFinite(n) ? n : 0;
  }

  function hasRawValue(value) {
    return value !== undefined && value !== null && String(value).trim() !== "";
  }

  function wpMoney(value) {
    let n = wpNum(value);
    if (Math.abs(n) < 0.005) n = 0;
    return n.toLocaleString("en-US", {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    });
  }

  function wpCurSym(ctx) {
    if (ctx && typeof ctx === "object") {
      if (typeof ctx.currencySymbol === "string" && ctx.currencySymbol.trim()) return ctx.currencySymbol.trim();
      if (ctx.preferences && typeof ctx.preferences.currencySymbol === "string" && ctx.preferences.currencySymbol.trim()) return ctx.preferences.currencySymbol.trim();
      if (ctx.jurisdictionProfile && typeof ctx.jurisdictionProfile.currencySymbol === "string" && ctx.jurisdictionProfile.currencySymbol.trim()) return ctx.jurisdictionProfile.currencySymbol.trim();
    }
    return "$";
  }

  function wpCurPrefix(sym) {
    const s = String(sym || "$").trim() || "$";
    return s.length > 1 && /[A-Za-z]$/.test(s) ? s + " " : s;
  }

  function wpFmtCur(value, sym) {
    const n = Number(value);
    return n < 0 ? `(${wpCurPrefix(sym)}${wpMoney(Math.abs(n))})` : wpCurPrefix(sym) + wpMoney(value);
  }

  function wpPctSafe(numerator, denominator) {
    const num = Number(numerator);
    const den = Number(denominator);
    if (!isFinite(num) || !isFinite(den) || Math.abs(den) < 1e-9) return "n/a";
    const pct = (num / Math.abs(den)) * 100;
    if (!isFinite(pct)) return "n/a";
    return `${pct.toFixed(1)}%`;
  }

  const TICK_WORDS = { TB: "Agrees to the trial balance", PYTB: "Agrees to last year's trial balance", AFS: "Agrees to the financial statements", PYAFS: "Agrees to last year's financial statements", GL: "Agrees to the ledger" };

  function wpTick(letters) {
    return `<span class="wp750-said">${esc(TICK_WORDS[letters] || letters)}</span>`;
  }

  function slugifyField(name) {
    return String(name || "")
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "_")
      .replace(/^_+|_+$/g, "");
  }

  function rowVal(row, candidates) {
    if (!row || typeof row !== "object") return "";
    for (let i = 0; i < candidates.length; i += 1) {
      const k = candidates[i];
      if (Object.prototype.hasOwnProperty.call(row, k) && row[k] !== undefined) {
        return row[k];
      }
    }
    const slugMap = {};
    Object.keys(row).forEach((rk) => {
      slugMap[slugifyField(rk)] = row[rk];
    });
    for (let i = 0; i < candidates.length; i += 1) {
      const sk = slugifyField(candidates[i]);
      if (Object.prototype.hasOwnProperty.call(slugMap, sk) && slugMap[sk] !== undefined) {
        return slugMap[sk];
      }
    }
    return "";
  }

  function round2(n) {
    return Math.round((Number(n) || 0) * 100) / 100;
  }

  function wpF(block, key) {
    const fields = (block && block.fields) || {};
    if (Object.prototype.hasOwnProperty.call(fields, key)) return fields[key];
    if (key.indexOf(".") >= 0) {
      const parts = key.split(".");
      let cur = block;
      for (let i = 0; i < parts.length; i += 1) {
        if (cur && typeof cur === "object" && Object.prototype.hasOwnProperty.call(cur, parts[i])) {
          cur = cur[parts[i]];
        } else {
          cur = undefined;
          break;
        }
      }
      if (cur !== undefined) return cur;
    }
    return "";
  }

  function wpFieldInput(block, key, placeholder, cls) {
    return `<input class="wp750-input ${cls || ""}" data-wp-field="${esc(key)}" value="${esc(wpF(block, key))}" placeholder="${esc(placeholder || "")}" aria-label="${esc(key)}" />`;
  }

  function wpNumInput(block, key, placeholder) {
    return `<input class="wp750-input num" data-wp-field="${esc(key)}" inputmode="decimal" value="${esc(wpF(block, key))}" placeholder="${esc(placeholder || "")}" aria-label="${esc(key)}" />`;
  }

  function setNestedField(block, key, value) {
    block.fields = block.fields || {};
    block.fields[key] = value;
    if (key.indexOf(".") >= 0) {
      const parts = key.split(".");
      if (parts[0] === "sampleBasis" && parts.length === 2) {
        block.sampleBasis = block.sampleBasis || {};
        block.sampleBasis[parts[1]] = value;
      }
    } else if (
      ["preparedBy", "preparedAt", "performedBy", "performedAt", "firstReviewBy", "firstReviewAt",
        "finalReviewBy", "finalReviewAt", "yearEnd", "objective", "auditRisk", "assertions"].includes(key)
    ) {
      block[key] = value;
    }
  }

  function emptyTestingRow(number) {
    return {
      id: `TR-${number}`, sampleId: "", date: "", description: "", sourceRef: "", ledgerAmount: "", docStatus: "Valid",
      documents: [{
        id: `DOC-${number}-1`, docType: "Tax invoice", docDate: "", docNumber: "", counterparty: "", excl: "", vat: "", incl: "",
        evidenceRef: "", splitSourceRef: "", splitSourceTotal: "", splitAllocated: "",
      }],
      workDone: "", result: "", exceptionRef: "", notes: "",
    };
  }

  function getHeaderField(block, key) {
    if (block && block[key] != null && block[key] !== "") return block[key];
    return wpF(block, key);
  }

  function nextExceptionId(exceptions) {
    let max = 0;
    (exceptions || []).forEach((ex) => {
      const m = /^EXC-(\d+)$/i.exec(String((ex && ex.id) || ""));
      if (m) max = Math.max(max, Number(m[1]));
    });
    return `EXC-${String(max + 1).padStart(3, "0")}`;
  }

  function ensureBlockDefaults(block, schedDef) {
    const b = block && typeof block === "object" ? block : {};
    const def = schedDef || {};
    b.planKey = b.planKey || def.planKey || "";
    b.ref = b.ref || def.ref || "";
    b.title = b.title || def.title || "";
    b.status = b.status || "Draft";
    b.fields = b.fields || {};
    b.sampleBasis = Object.assign({
      populationN: "",
      sampleSizeN: "",
      keyItems: "",
      exclusions: "",
      residualMethod: "",
      startSeed: "",
      interval: "",
    }, b.sampleBasis || {});
    b.rows = Array.isArray(b.rows) ? b.rows : [];
    b.testingRows = Array.isArray(b.testingRows) ? b.testingRows : [];
    b.sequenceFindings = b.sequenceFindings || { invoice: [], credit: [] };
    b.cutoffRows = b.cutoffRows || {
      invoice: { before: [], after: [] },
      credit: { before: [], after: [] },
    };
    b.turnoverReconItems = Array.isArray(b.turnoverReconItems) ? b.turnoverReconItems : [];
    if (b.notes == null) b.notes = "";
    if (b.conclusion == null) b.conclusion = "";
    b.exceptions = Array.isArray(b.exceptions) ? b.exceptions : [];
    return b;
  }

  /* =========================================================================
   * T25 Specialized Calculators: A01 (OB.10-OB.30) & A02 (AR.10-AR.60)
   * ========================================================================= */

  function isPnLAccountRow(row) {
    if (row && row.isPnL === true) return true;
    const acctType = String(rowVal(row, ["accountType", "type", "statement", "category", "AccountType"]) || "").trim();
    if (/^(p&l|pnl|is|income statement|income|expense|revenue|cos|cost of sales|profit|loss)$/i.test(acctType)) {
      return true;
    }
    if (/income|expense|revenue|cost of sales|p&l|profit|loss/i.test(acctType) && !/retained|equity|balance sheet|\bbs\b/i.test(acctType)) {
      return true;
    }
    return false;
  }

  // Amount columns a row must hold before its difference means anything.
  function rowAmountProblem(row, columns) {
    const missing = [];
    for (const [label, ...keys] of columns) {
      const raw = rowVal(row, [label, ...keys]);
      if (!hasRawValue(raw)) missing.push(label);
      else if (typeof raw !== "number" && normalizeAmountText(raw) === null) return `${label}: "${String(raw).trim()}" is not an amount`;
    }
    return missing.length ? `Enter ${missing.join(" and ")}` : "";
  }

  function rowAmountProblems(rows, columns) {
    const anyFilled = rows.some((row) => row && Object.values(row).some(hasRawValue));
    return rows.map((row) => (anyFilled && !(row && Object.values(row).some(hasRawValue)) ? "" : rowAmountProblem(row, columns)));
  }

  function incompleteAlerts(problems) {
    return problems.map((problem, i) => (problem ? `Row ${i + 1}: ${problem}.` : "")).filter(Boolean);
  }

  function calculateOB10(rows) {
    const list = Array.isArray(rows) ? rows : [];
    const problems = rowAmountProblems(list, [
      ["Final prior TB", "finalPriorTB", "finalPriorTb", "priorTB", "prior_tb", "priorClosing"], ["Opening GL", "openingGL", "openingGl", "opening_gl", "cyOpening"],
    ]);
    let priorTbTotal = 0;
    let openingGlTotal = 0;
    let positiveDiffSum = 0;
    let negativeDiffSum = 0;
    let absDiffSum = 0;
    let varianceCount = 0;
    let rejectedPnLCount = 0;
    const evaluatedRows = list.map((row, idx) => {
      const account = String(rowVal(row, ["Account", "account", "code"]) || "").trim();
      const description = String(rowVal(row, ["Description", "description", "name"]) || "").trim();
      const sourceRef = String(rowVal(row, ["Source ref", "sourceRef", "source_ref"]) || "").trim();
      const finalPriorTB = round2(wpNum(rowVal(row, ["Final prior TB", "finalPriorTB", "finalPriorTb", "priorTB", "prior_tb", "priorClosing"])));
      const openingGL = round2(wpNum(rowVal(row, ["Opening GL", "openingGL", "openingGl", "opening_gl", "cyOpening"])));
      const rejectedPnL = isPnLAccountRow(row);
      const diff = round2(openingGL - finalPriorTB);
      const hasDiff = Math.abs(diff) > 0.005;

      if (rejectedPnL) {
        rejectedPnLCount += 1;
      } else {
        priorTbTotal = round2(priorTbTotal + finalPriorTB);
        openingGlTotal = round2(openingGlTotal + openingGL);
        if (diff > 0) positiveDiffSum = round2(positiveDiffSum + diff);
        if (diff < 0) negativeDiffSum = round2(negativeDiffSum + diff);
        absDiffSum = round2(absDiffSum + Math.abs(diff));
        if (hasDiff) varianceCount += 1;
      }

      return {
        index: idx,
        account,
        description,
        sourceRef,
        finalPriorTB,
        openingGL,
        difference: diff,
        rejectedPnL,
        hasDifference: hasDiff,
        flag: rejectedPnL
          ? "Rejected (P&L account excluded from BS tie-out)"
          : (problems[idx] || (hasDiff ? "Variance open" : "Agreed")),
      };
    });

    const netDifference = round2(openingGlTotal - priorTbTotal);
    const bsCount = evaluatedRows.filter((r) => !r.rejectedPnL).length;
    return {
      ref: "OB.10",
      rows: evaluatedRows,
      bsCount,
      rejectedPnLCount,
      priorTbTotal,
      openingGlTotal,
      netDifference,
      positiveDiffSum,
      negativeDiffSum,
      absDiffSum,
      varianceCount,
      incompleteRowCount: problems.filter(Boolean).length,
      passed: bsCount > 0 && varianceCount === 0 && rejectedPnLCount === 0 && !problems.some(Boolean),
      alerts: [
        ...incompleteAlerts(problems),
        ...(rejectedPnLCount > 0 ? [`${rejectedPnLCount} P&L account(s) rejected from balance sheet opening tie-out (verify closed to equity).`] : []),
        ...(varianceCount > 0 ? [`${varianceCount} balance sheet account(s) have non-zero opening variance (gross absolute difference ${curPrefix()}${wpMoney(absDiffSum)}; net ${curPrefix()}${wpMoney(netDifference)}).`] : []),
      ],
    };
  }

  function deriveFiscalYearStart(yearEnd) {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(yearEnd || "").trim());
    if (!m) return "";
    const d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])));
    if (isNaN(d.getTime())) return "";
    d.setUTCDate(d.getUTCDate() + 1); // The day first, so a February year-end gives 1 March in every year.
    d.setUTCFullYear(d.getUTCFullYear() - 1);
    return d.toISOString().slice(0, 10);
  }

  function calculateOB20(rows, opts) {
    const list = Array.isArray(rows) ? rows : [];
    const options = opts || {};
    const fiscalYearStart = String(options.fiscalYearStartDate || deriveFiscalYearStart(options.yearEnd) || "").trim();
    const refCounts = new Map();
    list.forEach((row) => {
      const ref = String(rowVal(row, ["New-year journal", "journalRef", "newYearJournalRef"]) || "").trim().toLowerCase();
      if (ref && isNaN(Number(ref))) {
        refCounts.set(ref, (refCounts.get(ref) || 0) + 1);
      }
    });

    let totalPriorAmount = 0;
    let totalOpeningDiff = 0;
    let totalNewYearJournal = 0;
    let totalResidual = 0;
    let absResidualSum = 0;
    let blockedCount = 0;

    const evaluatedRows = list.map((row, idx) => {
      const priorAdjustment = String(rowVal(row, ["Prior adjustment", "priorAdjustment", "description"]) || "").trim();
      const priorAmount = round2(wpNum(rowVal(row, ["Prior amount", "priorAmount"])));
      const openingDifference = round2(wpNum(rowVal(row, ["Opening difference", "openingDifference"])));
      const newYearJournal = round2(wpNum(rowVal(row, ["New-year journal", "newYearJournal"])));
      const date = String(rowVal(row, ["Date", "date"]) || "").trim();
      const journalRef = String(rowVal(row, ["Journal ref", "journalRef", "newYearJournalRef"]) || "").trim();
      const explanation = String(rowVal(row, ["Explanation", "explanation", "notes"]) || "").trim();
      const residual = round2(openingDifference - newYearJournal);
      const nonFirstDay = Boolean(fiscalYearStart && date && date !== fiscalYearStart);
      const duplicateRef = Boolean(journalRef && (refCounts.get(journalRef.toLowerCase()) || 0) > 1);
      const missingExplanation = !explanation;
      const hasResidual = Math.abs(residual) > 0.005;
      const clearanceBlocked = hasResidual || nonFirstDay || duplicateRef || missingExplanation;

      if (clearanceBlocked) blockedCount += 1;
      totalPriorAmount = round2(totalPriorAmount + priorAmount);
      totalOpeningDiff = round2(totalOpeningDiff + openingDifference);
      totalNewYearJournal = round2(totalNewYearJournal + newYearJournal);
      totalResidual = round2(totalResidual + residual);
      absResidualSum = round2(absResidualSum + Math.abs(residual));

      const reasons = [];
      if (hasResidual) reasons.push(`Residual ${curPrefix()}${wpMoney(residual)}`);
      if (nonFirstDay) reasons.push(`Date ${date} != first day ${fiscalYearStart}`);
      if (duplicateRef) reasons.push(`Duplicate journal ref ${journalRef}`);
      if (missingExplanation) reasons.push("Missing explanation / duplicate check");

      return {
        index: idx,
        priorAdjustment,
        priorAmount,
        openingDifference,
        newYearJournal,
        date,
        journalRef,
        explanation,
        residual,
        nonFirstDay,
        duplicateRef,
        missingExplanation,
        clearanceBlocked,
        flag: reasons.length ? reasons.join("; ") : "Explained & cleared",
      };
    });

    return {
      ref: "OB.20",
      fiscalYearStart,
      rows: evaluatedRows,
      totalPriorAmount,
      totalOpeningDiff,
      totalNewYearJournal,
      totalResidual,
      absResidualSum,
      blockedCount,
      clearanceBlocked: list.length === 0 || blockedCount > 0,
      passed: list.length > 0 && blockedCount === 0,
      alerts: evaluatedRows.filter((r) => r.clearanceBlocked).map((r) => `Row ${r.index + 1} (${r.priorAdjustment || "unnamed"}): ${r.flag}`),
    };
  }

  function calculateOB30(rows) {
    const list = Array.isArray(rows) ? rows : [];
    const problems = rowAmountProblems(list, [["Prior retained income", "priorRetainedIncome"], ["GL opening", "glOpening"]]);
    let totalExpected = 0;
    let totalGlOpening = 0;
    let totalDifference = 0;
    let absDifferenceSum = 0;
    let exceptionCount = 0;

    const evaluatedRows = list.map((row, idx) => {
      const priorRetained = round2(wpNum(rowVal(row, ["Prior retained income", "priorRetainedIncome"])));
      const priorProfit = round2(wpNum(rowVal(row, ["Prior profit", "priorProfit"])));
      const dividends = round2(wpNum(rowVal(row, ["Dividends", "dividends"])));
      const transfers = round2(wpNum(rowVal(row, ["Transfers", "transfers"])));
      const glOpening = round2(wpNum(rowVal(row, ["GL opening", "glOpening"])));
      const expectedOpening = round2(priorRetained + priorProfit - dividends + transfers);
      const difference = round2(glOpening - expectedOpening);
      const hasDifference = Math.abs(difference) > 0.005;

      totalExpected = round2(totalExpected + expectedOpening);
      totalGlOpening = round2(totalGlOpening + glOpening);
      totalDifference = round2(totalDifference + difference);
      absDifferenceSum = round2(absDifferenceSum + Math.abs(difference));
      if (hasDifference) exceptionCount += 1;

      return {
        index: idx,
        priorRetainedIncome: priorRetained,
        priorProfit,
        dividends,
        transfers,
        expectedOpening,
        glOpening,
        difference,
        hasDifference,
        autoBalanceBlocked: hasDifference,
        flag: hasDifference ? `Difference ${curPrefix()}${wpMoney(difference)} (no auto-balancing entry)` : (problems[idx] || "Agreed"),
      };
    });

    return {
      ref: "OB.30",
      rows: evaluatedRows,
      totalExpected,
      totalGlOpening,
      totalDifference,
      absDifferenceSum,
      exceptionCount,
      autoBalanceBlocked: exceptionCount > 0,
      incompleteRowCount: problems.filter(Boolean).length,
      passed: list.length > 0 && exceptionCount === 0 && !problems.some(Boolean),
      alerts: [
        ...incompleteAlerts(problems),
        ...(exceptionCount > 0
          ? [`Retained income opening differs from expected by gross ${curPrefix()}${wpMoney(absDifferenceSum)}. Propose a manual adjustment with evidence; auto-balancing is disabled.`]
          : []),
      ],
    };
  }

  function calculateAR10(rows, opts) {
    const list = Array.isArray(rows) ? rows : [];
    const options = opts || {};
    const periodEnd = String(options.yearEnd || "").trim();
    const periodEndDate = /^\d{4}-\d{2}-\d{2}$/.test(periodEnd) ? new Date(`${periodEnd}T00:00:00Z`) : null;
    let incompleteCount = 0;
    let staleCount = 0;

    const evaluatedRows = list.map((row, idx) => {
      const system = String(rowVal(row, ["System", "system"]) || "").trim();
      const register = String(rowVal(row, ["Register", "register"]) || "").trim();
      const updateFrequency = String(rowVal(row, ["Update frequency", "updateFrequency"]) || "").trim();
      const lastReconciliation = String(rowVal(row, ["Last reconciliation", "lastReconciliation"]) || "").trim();
      const access = String(rowVal(row, ["Access", "access"]) || "").trim();
      const retentionEvidence = String(rowVal(row, ["Retention evidence", "retentionEvidence"]) || "").trim();
      const missingFields = !lastReconciliation || !retentionEvidence;

      let ageDays = null;
      let stale = false;
      if (periodEndDate && /^\d{4}-\d{2}-\d{2}$/.test(lastReconciliation)) {
        const recDate = new Date(`${lastReconciliation}T00:00:00Z`);
        if (!isNaN(recDate.getTime())) {
          ageDays = Math.round((periodEndDate.getTime() - recDate.getTime()) / 86400000);
          if (ageDays > 35) stale = true;
        }
      }
      if (missingFields) incompleteCount += 1;
      if (stale) staleCount += 1;

      return {
        index: idx,
        system,
        register,
        updateFrequency,
        lastReconciliation,
        access,
        retentionEvidence,
        ageDays,
        stale,
        missingFields,
        flag: missingFields ? "Gap: missing reconciliation/retention evidence" : stale ? `Stale (${ageDays}d before period end)` : "Maintained",
      };
    });

    return {
      ref: "AR.10",
      rows: evaluatedRows,
      incompleteCount,
      staleCount,
      passed: list.length > 0 && incompleteCount === 0 && staleCount === 0,
      alerts: [
        ...(incompleteCount > 0 ? [`${incompleteCount} register(s) missing Last reconciliation or Retention evidence.`] : []),
        ...(staleCount > 0 ? [`${staleCount} register(s) have stale reconciliations (>35 days before reporting period end).`] : []),
      ],
    };
  }

  function calculateAR20(rows) {
    const list = Array.isArray(rows) ? rows : [];
    const tbProblems = rowAmountProblems(list, [["TB balance", "tbBalance", "tb"]]);
    let openingTotal = 0;
    let debitsTotal = 0;
    let creditsTotal = 0;
    let computedCloseTotal = 0;
    let tbBalanceTotal = 0;
    let netDifference = 0;
    let positiveDiffSum = 0;
    let negativeDiffSum = 0;
    let absDiffSum = 0;
    let exceptionCount = 0;
    let missingInTBCount = 0;
    let missingInGLCount = 0;

    const evaluatedRows = list.map((row, idx) => {
      const account = String(rowVal(row, ["Account", "account", "code"]) || "").trim();
      const sourceRow = String(rowVal(row, ["Source row", "sourceRow"]) || "").trim();
      const rawOpening = rowVal(row, ["Opening", "opening"]);
      const rawDebits = rowVal(row, ["Debits", "debits"]);
      const rawCredits = rowVal(row, ["Credits", "credits"]);
      const rawTb = rowVal(row, ["TB balance", "tbBalance", "tb"]);

      const hasGL = row && row.inGL !== false && (hasRawValue(rawOpening) || hasRawValue(rawDebits) || hasRawValue(rawCredits));
      const hasTB = row && row.inTB !== false && hasRawValue(rawTb);
      const missingInTB = Boolean(row && (row.inTB === false || (hasGL && !hasTB)));
      const missingInGL = Boolean(row && (row.inGL === false || (hasTB && !hasGL)));

      const opening = round2(wpNum(rawOpening));
      const debits = round2(wpNum(rawDebits));
      const credits = round2(wpNum(rawCredits));
      const tbBalance = round2(wpNum(rawTb));
      const computedClose = round2(opening + debits - credits);
      const difference = round2(computedClose - tbBalance);
      const hasDiff = Math.abs(difference) > 0.005;
      const isException = hasDiff || missingInTB || missingInGL;

      openingTotal = round2(openingTotal + opening);
      debitsTotal = round2(debitsTotal + debits);
      creditsTotal = round2(creditsTotal + credits);
      computedCloseTotal = round2(computedCloseTotal + computedClose);
      tbBalanceTotal = round2(tbBalanceTotal + tbBalance);
      netDifference = round2(netDifference + difference);
      if (difference > 0) positiveDiffSum = round2(positiveDiffSum + difference);
      if (difference < 0) negativeDiffSum = round2(negativeDiffSum + difference);
      absDiffSum = round2(absDiffSum + Math.abs(difference));
      if (missingInTB) missingInTBCount += 1;
      if (missingInGL) missingInGLCount += 1;
      if (isException) exceptionCount += 1;

      const flags = [];
      if (missingInTB) flags.push("Missing in TB");
      if (missingInGL) flags.push("Missing in GL");
      if (hasDiff) flags.push(`Diff ${curPrefix()}${wpMoney(difference)}`);

      return {
        index: idx,
        account,
        opening,
        debits,
        credits,
        computedClose,
        tbBalance,
        difference,
        sourceRow,
        missingInTB,
        missingInGL,
        hasDifference: hasDiff,
        isException,
        flag: flags.length ? flags.join("; ") : (tbProblems[idx] || "Matched"),
      };
    });

    return {
      ref: "AR.20",
      rows: evaluatedRows,
      openingTotal,
      debitsTotal,
      creditsTotal,
      computedCloseTotal,
      tbBalanceTotal,
      netDifference,
      positiveDiffSum,
      negativeDiffSum,
      absDiffSum,
      exceptionCount,
      missingInTBCount,
      missingInGLCount,
      incompleteRowCount: tbProblems.filter(Boolean).length,
      passed: list.length > 0 && exceptionCount === 0 && !tbProblems.some(Boolean),
      alerts: [...incompleteAlerts(tbProblems), ...(exceptionCount > 0
        ? [
          `${exceptionCount} TB-to-GL exception(s) (positive ${curPrefix()}${wpMoney(positiveDiffSum)}, negative ${curPrefix()}${wpMoney(negativeDiffSum)}, gross abs ${curPrefix()}${wpMoney(absDiffSum)}, net ${curPrefix()}${wpMoney(netDifference)}).`
          + (missingInTBCount ? ` ${missingInTBCount} missing in TB.` : "")
          + (missingInGLCount ? ` ${missingInGLCount} missing in GL.` : ""),
        ]
        : [])],
    };
  }

  function calculateAR30(rows) {
    const list = Array.isArray(rows) ? rows : [];
    const problems = rowAmountProblems(list, [["Source amount", "sourceAmount"], ["GL amount", "glAmount"]]);
    let sourceTotal = 0;
    let glTotal = 0;
    let absDiffSum = 0;
    let netDifference = 0;
    let exceptionCount = 0;

    const evaluatedRows = list.map((row, idx) => {
      const subledger = String(rowVal(row, ["Subledger", "subledger"]) || "").trim();
      const period = String(rowVal(row, ["Period", "period"]) || "").trim();
      const sourceDocument = String(rowVal(row, ["Source document", "sourceDocument"]) || "").trim();
      const sourceAmount = round2(wpNum(rowVal(row, ["Source amount", "sourceAmount"])));
      const controlAccount = String(rowVal(row, ["Control account", "controlAccount"]) || "").trim();
      const glAmount = round2(wpNum(rowVal(row, ["GL amount", "glAmount"])));
      const difference = round2(sourceAmount - glAmount);
      const hasDiff = Math.abs(difference) > 0.005;

      sourceTotal = round2(sourceTotal + sourceAmount);
      glTotal = round2(glTotal + glAmount);
      netDifference = round2(netDifference + difference);
      absDiffSum = round2(absDiffSum + Math.abs(difference));
      if (hasDiff) exceptionCount += 1;

      return {
        index: idx,
        subledger,
        period,
        sourceDocument,
        sourceAmount,
        controlAccount,
        glAmount,
        difference,
        hasDifference: hasDiff,
        flag: hasDiff ? `Unreconciled ${curPrefix()}${wpMoney(difference)}` : (problems[idx] || "Matched"),
      };
    });

    return {
      ref: "AR.30",
      rows: evaluatedRows,
      sourceTotal,
      glTotal,
      netDifference,
      absDiffSum,
      exceptionCount,
      incompleteRowCount: problems.filter(Boolean).length,
      passed: list.length > 0 && exceptionCount === 0 && !problems.some(Boolean),
      alerts: [...incompleteAlerts(problems), ...(exceptionCount > 0 ? [`${exceptionCount} subledger-to-control variance(s) open (gross abs ${curPrefix()}${wpMoney(absDiffSum)}; no cross-control netting).`] : [])],
    };
  }

  function calculateAR40(rows) {
    const list = Array.isArray(rows) ? rows : [];
    let openCount = 0;
    const uniqueItems = new Set();

    const evaluatedRows = list.map((row, idx) => {
      const register = String(rowVal(row, ["Register", "register"]) || "").trim();
      const item = String(rowVal(row, ["Item", "item"]) || "").trim();
      const terms = String(rowVal(row, ["Terms", "terms"]) || "").trim();
      const valuation = String(rowVal(row, ["Valuation", "valuation"]) || "").trim();
      const security = String(rowVal(row, ["Security", "security"]) || "").trim();
      const wpLink = String(rowVal(row, ["WP link", "wpLink"]) || "").trim();
      const isOpen = !terms || !valuation || !wpLink;
      if (isOpen) openCount += 1;
      if (item && wpLink) uniqueItems.add(`${register}::${item}`);
      return {
        index: idx,
        register,
        item,
        terms,
        valuation,
        security,
        wpLink,
        completenessFlag: isOpen ? "Open" : "Linked",
      };
    });

    return {
      ref: "AR.40",
      rows: evaluatedRows,
      linkedItemCount: uniqueItems.size,
      openCount,
      passed: list.length > 0 && openCount === 0,
      alerts: openCount > 0 ? [`${openCount} register item(s) missing Terms, Valuation, or WP link.`] : [],
    };
  }

  function calculateAR50(rows) {
    const list = Array.isArray(rows) ? rows : [];
    let selectionTotal = 0;
    let missingJournalLinkCount = 0;

    const evaluatedRows = list.map((row, idx) => {
      const amount = round2(wpNum(rowVal(row, ["Amount", "amount"])));
      const journalLink = String(rowVal(row, ["Journal link", "journalLink"]) || "").trim();
      selectionTotal = round2(selectionTotal + amount);
      const missingLink = !journalLink;
      if (missingLink) missingJournalLinkCount += 1;
      return {
        index: idx,
        amount,
        journalLink,
        missingLink,
        flag: missingLink ? "Open (Journal link blank)" : "Linked",
      };
    });

    return {
      ref: "AR.50",
      rows: evaluatedRows,
      selectionTotal,
      missingJournalLinkCount,
      passed: list.length > 0 && missingJournalLinkCount === 0,
      alerts: missingJournalLinkCount > 0 ? [`${missingJournalLinkCount} unusual/closing entry row(s) have a blank Journal link.`] : [],
    };
  }

  function calculateAR60(rows) {
    const list = Array.isArray(rows) ? rows : [];
    const codeOccurrences = new Map();
    const codeLeads = new Map();

    list.forEach((row) => {
      const code = String(rowVal(row, ["TB code", "tbCode", "code"]) || "").trim();
      const lead = String(rowVal(row, ["Lead", "lead"]) || "").trim();
      if (!code) return;
      codeOccurrences.set(code, (codeOccurrences.get(code) || 0) + 1);
      if (!codeLeads.has(code)) codeLeads.set(code, new Set());
      if (lead) codeLeads.get(code).add(lead);
    });

    const seenUniqueCodes = new Set();
    let totalMappedTB = 0;
    let issueCount = 0;
    let duplicateCount = 0;
    let unmappedCount = 0;

    const evaluatedRows = list.map((row, idx) => {
      const tbCode = String(rowVal(row, ["TB code", "tbCode", "code"]) || "").trim();
      const description = String(rowVal(row, ["Description", "description"]) || "").trim();
      const lead = String(rowVal(row, ["Lead", "lead"]) || "").trim();
      const afsLine = String(rowVal(row, ["AFS line", "afsLine"]) || "").trim();
      const amount = round2(wpNum(rowVal(row, ["Amount", "amount"])));

      const issues = [];
      if (!tbCode) issues.push("Missing TB code");
      if (!lead) issues.push("Blank Lead");
      if (!afsLine) issues.push("Blank AFS line");
      const isDuplicateCode = Boolean(tbCode && (codeOccurrences.get(tbCode) || 0) > 1);
      const multiLead = Boolean(tbCode && codeLeads.has(tbCode) && codeLeads.get(tbCode).size > 1);
      if (multiLead) issues.push("Duplicate Lead assignment");
      else if (isDuplicateCode) issues.push("Duplicate TB code row");

      if (!lead || !afsLine) unmappedCount += 1;
      if (isDuplicateCode || multiLead) duplicateCount += 1;
      if (issues.length) issueCount += 1;

      if (tbCode && !seenUniqueCodes.has(tbCode)) {
        seenUniqueCodes.add(tbCode);
        totalMappedTB = round2(totalMappedTB + amount);
      }

      return {
        index: idx,
        tbCode,
        description,
        lead,
        afsLine,
        amount,
        mappingIssue: issues.length ? issues.join("; ") : "OK",
        hasIssue: issues.length > 0,
      };
    });

    return {
      ref: "AR.60",
      rows: evaluatedRows,
      uniqueCodeCount: seenUniqueCodes.size,
      totalMappedTB,
      issueCount,
      duplicateCount,
      unmappedCount,
      passed: list.length > 0 && issueCount === 0,
      alerts: issueCount > 0 ? [`${issueCount} reporting map issue(s) (${unmappedCount} unmapped, ${duplicateCount} duplicate/multi-lead).`] : [],
    };
  }

  /* =========================================================================
   * Generic Formula & Roll-Forward Engine for P3-P6 Schedules
   * ========================================================================= */

  function computeGenericScheduleMetrics(schedDef, block) {
    const fields = Array.isArray((schedDef || {}).fields) ? schedDef.fields : [];
    const rows = Array.isArray((block || {}).rows) ? block.rows : [];
    const slugs = fields.map(slugifyField);
    const hasField = (pattern) => slugs.some((s) => pattern.test(s));

    const columnTotals = {};
    fields.forEach((label) => {
      const slug = slugifyField(label);
      let sum = 0;
      let numericCount = 0;
      rows.forEach((r) => {
        const raw = rowVal(r, [label, slug]);
        if (hasRawValue(raw) && normalizeAmountText(raw) !== null) {
          sum = round2(sum + wpNum(raw));
          numericCount += 1;
        }
      });
      if (numericCount > 0) columnTotals[slug] = sum;
    });

    const isRollForward = hasField(/opening/) && (hasField(/addition/) || hasField(/disposal/) || hasField(/closing|carrying/));
    let rollForward = null;
    if (isRollForward) {
      const openKey = slugs.find((s) => /opening/.test(s));
      const addKey = slugs.find((s) => /addition|advance/.test(s));
      const dispKey = slugs.find((s) => /disposal|repayment/.test(s));
      const trfKey = slugs.find((s) => /transfer|value_change|reinvestment/.test(s));
      const depKey = slugs.find((s) => /depreciation|amortisation|impairment/.test(s));
      const closeKey = slugs.find((s) => /closing|carrying/.test(s));
      const tbKey = slugs.find((s) => /^tb$|tb_balance/.test(s));

      const openSum = wpNum(columnTotals[openKey]);
      const addSum = wpNum(columnTotals[addKey]);
      const dispSum = wpNum(columnTotals[dispKey]);
      const trfSum = wpNum(columnTotals[trfKey]);
      const depSum = wpNum(columnTotals[depKey]);
      const expectedClosing = round2(openSum + addSum - dispSum + trfSum - depSum);
      const reportedClosing = closeKey ? round2(wpNum(columnTotals[closeKey])) : expectedClosing;
      const tbTotal = tbKey ? round2(wpNum(columnTotals[tbKey])) : null;
      const tbVariance = tbTotal != null ? round2(reportedClosing - tbTotal) : null;
      rollForward = {
        opening: openSum,
        additions: addSum,
        disposals: dispSum,
        transfers: trfSum,
        depreciationOrImpairment: depSum,
        expectedClosing,
        reportedClosing,
        tbTotal,
        tbVariance,
      };
    }

    const diffKey = slugs.find((s) => /difference|variance|residual/.test(s));
    let absDiffSum = 0;
    let netDiffSum = 0;
    let diffExceptions = 0;
    if (diffKey) {
      rows.forEach((r) => {
        const d = round2(wpNum(rowVal(r, [diffKey])));
        netDiffSum = round2(netDiffSum + d);
        absDiffSum = round2(absDiffSum + Math.abs(d));
        if (Math.abs(d) > 0.005) diffExceptions += 1;
      });
    }

    return {
      rowCount: rows.length,
      columnTotals,
      rollForward,
      diffSummary: diffKey ? { field: diffKey, netDiffSum, absDiffSum, diffExceptions } : null,
    };
  }

  function computeScheduleSummary(schedDef, block, eng) {
    const ref = String((schedDef && schedDef.ref) || (block && block.ref) || "").trim().toUpperCase();
    const rows = Array.isArray((block || {}).rows) ? block.rows : [];
    const opts = {
      yearEnd: (block && block.yearEnd) || (eng && eng.yearEnd) || "",
      fiscalYearStartDate: (block && block.fiscalYearStartDate) || "",
    };

    const calculators = {
      "OB.10": () => calculateOB10(rows),
      "OB.20": () => calculateOB20(rows, opts),
      "OB.30": () => calculateOB30(rows),
      "AR.10": () => calculateAR10(rows, opts),
      "AR.20": () => calculateAR20(rows),
      "AR.30": () => calculateAR30(rows),
      "AR.40": () => calculateAR40(rows),
      "AR.50": () => calculateAR50(rows),
      "AR.60": () => calculateAR60(rows),
    };

    const specialized = calculators[ref] ? calculators[ref]() : null;
    const generic = computeGenericScheduleMetrics(schedDef, block);
    const testing = evaluateTestingRows(block);
    return {
      ref,
      specialized,
      generic,
      testing,
    };
  }

  /* =========================================================================
   * T21/T23 Independent 3-Block Testing & Verification Evaluation
   * ========================================================================= */

  function normalizeTestingRow(raw, idx) {
    const r = raw && typeof raw === "object" ? raw : {};
    let docs = Array.isArray(r.documents) ? r.documents : null;
    if (!docs || !docs.length) {
      const legacy = r.doc || {};
      docs = [{
        id: legacy.id || `DOC-${idx + 1}-1`,
        docType: legacy.docType || r.docStatus || "Tax invoice",
        docDate: legacy.docDate || legacy.date || "",
        docNumber: legacy.docNumber || legacy.invoiceNumber || "",
        counterparty: legacy.counterparty || legacy.supplier || "",
        excl: legacy.excl != null ? legacy.excl : "",
        vat: legacy.vat != null ? legacy.vat : "",
        incl: legacy.incl != null ? legacy.incl : "",
        evidenceRef: legacy.evidenceRef || r.evidenceRef || "",
        splitSourceRef: legacy.splitSourceRef || "",
        splitSourceTotal: legacy.splitSourceTotal != null ? legacy.splitSourceTotal : "",
        splitAllocated: legacy.splitAllocated != null ? legacy.splitAllocated : "",
      }];
    }
    return {
      id: String(r.id || `TR-${idx + 1}`),
      sampleId: String(r.sampleId || ""),
      date: String(r.date || ""),
      glRef: String(r.glRef || r.reference || ""),
      description: String(r.description || ""),
      sourceRef: String(r.sourceRef || r.sourceRow || ""),
      ledgerAmount: r.ledgerAmount != null ? r.ledgerAmount : (r.amount != null ? r.amount : ""),
      docStatus: String(r.docStatus || "Valid"),
      documents: docs,
      ticks: String(r.ticks || ""),
      workDone: String(r.workDone || ""),
      result: String(r.result || ""),
      exceptionRef: String(r.exceptionRef || ""),
      notes: String(r.notes || ""),
    };
  }

  function isProformaOrIneligibleDoc(row, doc) {
    const status = String((row && row.docStatus) || "").trim();
    const docType = String((doc && doc.docType) || "").trim();
    return PROFORMA_PATTERN.test(status) || PROFORMA_PATTERN.test(docType);
  }

  function computeSplitAllocationMap(testingRows) {
    const map = new Map();
    testingRows.forEach((row) => {
      (row.documents || []).forEach((doc) => {
        const ref = String(doc.splitSourceRef || "").trim();
        if (!ref) return;
        const key = ref.toLowerCase();
        const prev = map.get(key) || { ref, totalAllocated: 0, sourceTotal: 0, count: 0 };
        const alloc = wpNum(doc.splitAllocated !== "" && doc.splitAllocated != null ? doc.splitAllocated : doc.excl);
        prev.totalAllocated = round2(prev.totalAllocated + alloc);
        const cap = wpNum(doc.splitSourceTotal);
        if (cap > 0) prev.sourceTotal = cap;
        prev.count += 1;
        map.set(key, prev);
      });
    });
    map.forEach((entry) => {
      entry.overAllocated = entry.sourceTotal > 0 && entry.totalAllocated > entry.sourceTotal + 0.005;
    });
    return map;
  }

  function evaluateTestingRows(block) {
    const rawRows = Array.isArray((block || {}).testingRows) ? block.testingRows : [];
    const rows = rawRows.map(normalizeTestingRow);
    const splitMap = computeSplitAllocationMap(rows);

    let ledgerTotal = 0;
    let eligibleDocTotal = 0;
    let proformaExcludedTotal = 0;
    let verifiedTotal = 0;
    let verifiedCount = 0;
    let partialCount = 0;
    let proformaBlockedCount = 0;
    let overAllocatedCount = 0;
    let exceptionCount = 0;

    const evaluated = rows.map((row) => {
      const ledgerAbs = round2(Math.abs(wpNum(row.ledgerAmount)));
      ledgerTotal = round2(ledgerTotal + ledgerAbs);

      let rowEligibleAmt = 0;
      let rowProformaAmt = 0;
      let rowHasEvidenceRef = false;
      let rowOverAllocated = false;

      (row.documents || []).forEach((doc) => {
        const evRef = String(doc.evidenceRef || "").trim();
        const rawAmt = doc.splitAllocated !== "" && doc.splitAllocated != null
          ? wpNum(doc.splitAllocated)
          : (doc.excl !== "" && doc.excl != null ? wpNum(doc.excl) : wpNum(doc.incl));
        const amt = round2(Math.max(0, rawAmt));
        const splitRef = String(doc.splitSourceRef || "").trim().toLowerCase();
        const splitEntry = splitRef ? splitMap.get(splitRef) : null;
        if (splitEntry && splitEntry.overAllocated) rowOverAllocated = true;

        if (isProformaOrIneligibleDoc(row, doc)) {
          rowProformaAmt = round2(rowProformaAmt + amt);
          return;
        }
        if (evRef && amt > 0 && !(splitEntry && splitEntry.overAllocated)) {
          rowHasEvidenceRef = true;
          rowEligibleAmt = round2(rowEligibleAmt + amt);
        }
      });

      eligibleDocTotal = round2(eligibleDocTotal + rowEligibleAmt);
      proformaExcludedTotal = round2(proformaExcludedTotal + rowProformaAmt);
      if (rowOverAllocated) overAllocatedCount += 1;
      if (rowProformaAmt > 0 && rowEligibleAmt === 0) proformaBlockedCount += 1;

      const res = String(row.result || "").trim().toLowerCase();
      if (res === "exception") exceptionCount += 1;

      let rowVerified = 0;
      if ((res === "agreed" || res === "verified" || res === "partial") && rowHasEvidenceRef && rowEligibleAmt > 0 && !rowOverAllocated) {
        rowVerified = round2(Math.min(ledgerAbs, rowEligibleAmt));
      }
      const unsupportedGap = round2(Math.max(0, ledgerAbs - rowVerified));
      if (rowVerified > 0 && unsupportedGap > 0.005) partialCount += 1;
      if (rowVerified > 0 && unsupportedGap <= 0.005) verifiedCount += 1;
      verifiedTotal = round2(verifiedTotal + rowVerified);

      return {
        id: row.id,
        ledgerAmount: ledgerAbs,
        eligibleDocAmount: rowEligibleAmt,
        proformaExcludedAmount: rowProformaAmt,
        verifiedAmount: rowVerified,
        unsupportedGap,
        overAllocated: rowOverAllocated,
        proformaBlocked: rowProformaAmt > 0 && rowEligibleAmt === 0,
        verifiedFull: rowVerified > 0 && unsupportedGap <= 0.005,
      };
    });

    const pctVerified = ledgerTotal > 0 ? round2((verifiedTotal / ledgerTotal) * 1000) / 10 : null;

    return {
      rowCount: rows.length,
      ledgerTotal,
      eligibleDocTotal,
      proformaExcludedTotal,
      verifiedTotal,
      verifiedCount,
      partialCount,
      proformaBlockedCount,
      overAllocatedCount,
      exceptionCount,
      pctVerified,
      pctLabel: wpPctSafe(verifiedTotal, ledgerTotal),
      splitAllocations: Array.from(splitMap.values()),
      rows: evaluated,
    };
  }

  /* =========================================================================
   * T24 Interactive 700.50, 700.55, 700.60, 700.65, 700.80 Row Helpers
   * ========================================================================= */

  function getSequenceFindings(block, kind) {
    const k = kind === "credit" ? "credit" : "invoice";
    const sf = (block && block.sequenceFindings) || {};
    if (Array.isArray(sf[k])) return sf[k];
    if (Array.isArray(block && block.sequence && block.sequence[k] && block.sequence[k].findings)) {
      return block.sequence[k].findings;
    }
    return [];
  }

  function summarizeSalesSequence(block, kind) {
    const rows = getSequenceFindings(block, kind);
    const counts = { Gap: 0, Void: 0, Duplicate: 0, Backdated: 0, Other: 0 };
    rows.forEach((r) => {
      const cond = String((r && r.condition) || "Gap").trim();
      if (Object.prototype.hasOwnProperty.call(counts, cond)) counts[cond] += 1;
      else counts.Other += 1;
    });
    return { total: rows.length, counts };
  }

  function renderSalesSequenceRows(block, kind) {
    const k = kind === "credit" ? "credit" : "invoice";
    const label = k === "credit" ? "Credit note" : "Invoice";
    const rows = getSequenceFindings(block, k);
    const summary = summarizeSalesSequence(block, k);
    const conditions = ["Gap", "Void", "Duplicate", "Backdated"];

    return `
      <div class="wp750-seq-wrap" data-wp-seq-kind="${esc(k)}">
        <div class="wp750-schedule-title" style="margin-top:8px">
          <div class="wp750-inline" style="margin-top:0">
            <strong>Sequence findings (${summary.total})</strong>
            <span>Gaps: <strong>${summary.counts.Gap}</strong></span>
            <span>Voids: <strong>${summary.counts.Void}</strong></span>
            <span>Duplicates: <strong>${summary.counts.Duplicate}</strong></span>
            <span>Backdated: <strong>${summary.counts.Backdated}</strong></span>
          </div>
          <button type="button" class="btn btn-sm" data-wp-seq-add="${esc(k)}">+ Add sequence finding</button>
        </div>
        <div class="table-scroll">
          <table class="wp750-table">
            <thead>
              <tr>
                <th style="width:120px">Condition</th>
                <th style="width:130px">${esc(label)} no.</th>
                <th style="width:120px">Date</th>
                <th>Details</th>
                <th style="width:220px">Explanation</th>
                <th style="width:80px">Action</th>
              </tr>
            </thead>
            <tbody>
              ${rows.length
                ? rows.map((r, idx) => `
                  <tr class="${r.condition === "Gap" || r.condition === "Duplicate" ? "wp750-attention" : ""}" data-wp-seq-row="${idx}">
                    <td>
                      <select class="wp750-input" data-wp-seq-field="condition" data-wp-seq-kind="${esc(k)}" data-wp-seq-idx="${idx}" aria-label="Condition row ${idx + 1}">
                        ${conditions.map((c) => `<option value="${esc(c)}" ${(r.condition || "Gap") === c ? "selected" : ""}>${esc(c)}</option>`).join("")}
                      </select>
                    </td>
                    <td><input class="wp750-input wp750-mono" data-wp-seq-field="docNo" data-wp-seq-kind="${esc(k)}" data-wp-seq-idx="${idx}" value="${esc(r.docNo || "")}" placeholder="No." aria-label="${esc(label)} number row ${idx + 1}" /></td>
                    <td><input class="wp750-input wp750-mono" type="date" data-wp-seq-field="date" data-wp-seq-kind="${esc(k)}" data-wp-seq-idx="${idx}" value="${esc(r.date || "")}" aria-label="Date row ${idx + 1}" /></td>
                    <td><textarea class="wp750-input wp-grow" rows="1" data-wp-seq-field="details" data-wp-seq-kind="${esc(k)}" data-wp-seq-idx="${idx}" placeholder="Sequence gap / void / duplicate detail" aria-label="Details row ${idx + 1}">${esc(r.details || "")}</textarea></td>
                    <td><textarea class="wp750-input wp-grow" rows="1" data-wp-seq-field="explanation" data-wp-seq-kind="${esc(k)}" data-wp-seq-idx="${idx}" placeholder="Management explanation / evidence" aria-label="Explanation row ${idx + 1}">${esc(r.explanation || "")}</textarea></td>
                    <td><button type="button" class="btn btn-sm" data-wp-seq-del="${idx}" data-wp-seq-kind="${esc(k)}">Remove</button></td>
                  </tr>`).join("")
                : `<tr><td colspan="6" class="wp750-empty">No sequence gaps, voids or duplicates recorded yet. Click "+ Add sequence finding" when the sequence test identifies an item.</td></tr>`}
            </tbody>
          </table>
        </div>
      </div>`;
  }

  function getCutoffBucket(block, kind, side) {
    const k = kind === "credit" ? "credit" : "invoice";
    const s = side === "after" ? "after" : "before";
    const root = (block && block.cutoffRows && block.cutoffRows[k]) || {};
    return Array.isArray(root[s]) ? root[s] : [];
  }

  function evaluateCutoffRow(row, kind, side, yearEnd) {
    const credit = kind === "credit";
    const sourceDate = String(credit ? (row.origInvoiceDate || row.sourceDate || row.docDate || "") : (row.deliveryDate || row.sourceDate || "")).trim();
    const glDate = String(row.glDate || "").trim();
    const ye = String(yearEnd || "").trim();
    const expectedSide = ye && sourceDate ? (sourceDate <= ye ? "Pre-YE" : "Post-YE") : "";
    const glSide = ye && glDate ? (glDate <= ye ? "Pre-YE" : "Post-YE") : "";
    const explicitMismatch = String(row.correctPeriod || "").trim().toUpperCase() === "N";
    const dateMismatch = Boolean(expectedSide && glSide && expectedSide !== glSide);
    const sideMismatch = Boolean(ye && glDate && ((side === "before" && glDate > ye) || (side === "after" && glDate <= ye && sourceDate > ye)));
    const mismatch = explicitMismatch || dateMismatch || sideMismatch;
    let statusLabel = "Open";
    if (mismatch) {
      statusLabel = `Period mismatch (${expectedSide || "doc"} vs ${glSide || "GL"}) — extend sample`;
    } else if (expectedSide && glSide) {
      statusLabel = `Matched (${glSide})`;
    }
    return {
      sourceDate,
      glDate,
      expectedSide,
      glSide,
      mismatch,
      statusLabel,
    };
  }

  function summarizeCutoffRows(block, kind) {
    const k = kind === "credit" ? "credit" : "invoice";
    const ye = (block && block.yearEnd) || "";
    const before = getCutoffBucket(block, k, "before");
    const after = getCutoffBucket(block, k, "after");
    let mismatches = 0;
    before.forEach((r) => { if (evaluateCutoffRow(r, k, "before", ye).mismatch) mismatches += 1; });
    after.forEach((r) => { if (evaluateCutoffRow(r, k, "after", ye).mismatch) mismatches += 1; });
    return {
      beforeCount: before.length,
      afterCount: after.length,
      total: before.length + after.length,
      mismatchCount: mismatches,
    };
  }

  function renderCutoffTableSide(block, kind, side) {
    const k = kind === "credit" ? "credit" : "invoice";
    const s = side === "after" ? "after" : "before";
    const credit = k === "credit";
    const rows = getCutoffBucket(block, k, s);
    const ye = (block && block.yearEnd) || "";
    const docLabel = credit ? "Credit note no." : "Invoice no.";
    const dateColLabel = credit ? "Original invoice date" : "Delivery note date";
    const title = s === "before" ? "Before year end" : "After year end";

    return `
      <div class="wp750-cutoff-side" data-wp-cutoff-kind="${esc(k)}" data-wp-cutoff-side="${esc(s)}">
        <div class="wp750-schedule-title" style="margin-top:12px">
          <div class="wp750-block-label">${esc(title)} (${rows.length})</div>
          <button type="button" class="btn btn-sm" data-wp-cutoff-add="${esc(s)}" data-wp-cutoff-kind="${esc(k)}">+ Add ${esc(s)} YE row</button>
        </div>
        <div class="table-scroll">
          <table class="wp750-table">
            <thead>
              <tr>
                <th style="width:110px">${esc(docLabel)}</th>
                <th style="width:150px">Details</th>
                <th style="width:115px">Document date</th>
                <th class="num" style="width:110px">Amount excl VAT</th>
                <th style="width:120px">${esc(dateColLabel)}</th>
                <th style="width:115px">GL date</th>
                <th style="width:165px">Period check</th>
                <th style="width:95px">Correct period</th>
                <th style="width:140px">Evidence</th>
                <th style="width:160px">Comments</th>
                <th style="width:76px">Action</th>
              </tr>
            </thead>
            <tbody>
              ${rows.length
                ? rows.map((r, idx) => {
                  const ev = evaluateCutoffRow(r, k, s, ye);
                  return `
                    <tr class="${ev.mismatch ? "wp750-attention" : ""}">
                      <td><input class="wp750-input wp750-mono" data-wp-cutoff-field="docNo" data-wp-cutoff-kind="${esc(k)}" data-wp-cutoff-side="${esc(s)}" data-wp-cutoff-idx="${idx}" value="${esc(r.docNo || "")}" placeholder="No." aria-label="${esc(docLabel)} ${idx + 1}" /></td>
                      <td><textarea class="wp750-input wp-grow" rows="1" data-wp-cutoff-field="details" data-wp-cutoff-kind="${esc(k)}" data-wp-cutoff-side="${esc(s)}" data-wp-cutoff-idx="${idx}" placeholder="Customer / description" aria-label="Details ${idx + 1}">${esc(r.details || "")}</textarea></td>
                      <td><input class="wp750-input wp750-mono" type="date" data-wp-cutoff-field="docDate" data-wp-cutoff-kind="${esc(k)}" data-wp-cutoff-side="${esc(s)}" data-wp-cutoff-idx="${idx}" value="${esc(r.docDate || "")}" aria-label="Document date ${idx + 1}" /></td>
                      <td><input class="wp750-input num" inputmode="decimal" data-wp-cutoff-field="amount" data-wp-cutoff-kind="${esc(k)}" data-wp-cutoff-side="${esc(s)}" data-wp-cutoff-idx="${idx}" value="${r.amount === "" || r.amount == null ? "" : esc(r.amount)}" placeholder="0.00" aria-label="Amount ${idx + 1}" /></td>
                      <td><input class="wp750-input wp750-mono" type="date" data-wp-cutoff-field="${credit ? "origInvoiceDate" : "deliveryDate"}" data-wp-cutoff-kind="${esc(k)}" data-wp-cutoff-side="${esc(s)}" data-wp-cutoff-idx="${idx}" value="${esc(credit ? (r.origInvoiceDate || "") : (r.deliveryDate || ""))}" aria-label="${esc(dateColLabel)} ${idx + 1}" /></td>
                      <td><input class="wp750-input wp750-mono" type="date" data-wp-cutoff-field="glDate" data-wp-cutoff-kind="${esc(k)}" data-wp-cutoff-side="${esc(s)}" data-wp-cutoff-idx="${idx}" value="${esc(r.glDate || "")}" aria-label="GL date ${idx + 1}" /></td>
                      <td class="${ev.mismatch ? "wp750-differs" : ""}">${esc(ev.statusLabel)}</td>
                      <td>
                        <select class="wp750-input" data-wp-cutoff-field="correctPeriod" data-wp-cutoff-kind="${esc(k)}" data-wp-cutoff-side="${esc(s)}" data-wp-cutoff-idx="${idx}" aria-label="Correct period ${idx + 1}">
                          <option value="" ${!r.correctPeriod ? "selected" : ""}>Open</option>
                          <option value="Y" ${r.correctPeriod === "Y" ? "selected" : ""}>Y</option>
                          <option value="N" ${r.correctPeriod === "N" ? "selected" : ""}>N</option>
                        </select>
                      </td>
                      <td><input class="wp750-input" data-wp-cutoff-field="evidenceRef" data-wp-cutoff-kind="${esc(k)}" data-wp-cutoff-side="${esc(s)}" data-wp-cutoff-idx="${idx}" value="${esc(r.evidenceRef || "")}" placeholder="Document" aria-label="Evidence ${idx + 1}" /></td>
                      <td><textarea class="wp750-input wp-grow" rows="1" data-wp-cutoff-field="comments" data-wp-cutoff-kind="${esc(k)}" data-wp-cutoff-side="${esc(s)}" data-wp-cutoff-idx="${idx}" placeholder="Cut-off comment" aria-label="Comments ${idx + 1}">${esc(r.comments || "")}</textarea></td>
                      <td><button type="button" class="btn btn-sm" data-wp-cutoff-del="${idx}" data-wp-cutoff-kind="${esc(k)}" data-wp-cutoff-side="${esc(s)}">Remove</button></td>
                    </tr>`;
                }).join("")
                : `<tr><td colspan="11" class="wp750-empty">No ${esc(s)}-year-end items captured yet.</td></tr>`}
            </tbody>
          </table>
        </div>
      </div>`;
  }

  function renderCutoffRows(block, kind) {
    const k = kind === "credit" ? "credit" : "invoice";
    const summary = summarizeCutoffRows(block, k);
    return `
      <div class="wp750-cutoff-wrap" data-wp-cutoff-root="${esc(k)}">
        <div class="wp750-inline" style="margin-top:4px">
          <strong>Cut-off summary</strong>
          <span>Before YE: <strong>${summary.beforeCount}</strong></span>
          <span>After YE: <strong>${summary.afterCount}</strong></span>
          <span class="${summary.mismatchCount > 0 ? "wp750-differs" : ""}">Period mismatches: <strong>${summary.mismatchCount}</strong></span>
        </div>
        ${renderCutoffTableSide(block, k, "before")}
        ${renderCutoffTableSide(block, k, "after")}
      </div>`;
  }

  function summarizeTurnoverRecon(block) {
    const b = block || {};
    const fields = b.fields || {};
    let vatSales = 0;
    let vatExempt = 0;
    let vatOutput = 0;
    VAT_PERIODS.forEach((p) => {
      vatSales = round2(vatSales + wpNum(fields[`vat.${p}.sales`]));
      vatExempt = round2(vatExempt + wpNum(fields[`vat.${p}.exempt`]));
      vatOutput = round2(vatOutput + wpNum(fields[`vat.${p}.outputVat`]));
    });
    const vatTotalSales = hasRawValue(b.vatTotalSales)
      ? round2(wpNum(b.vatTotalSales))
      : round2(vatSales + vatExempt);
    // The trial balance carries revenue as a credit (negative); returns are typed as positives.
    const afsRevenue = round2(Math.abs(wpNum(b.totalCy)));
    const vatVariance = round2(vatTotalSales - afsRevenue);

    const items = Array.isArray(b.turnoverReconItems) ? b.turnoverReconItems : [];
    let reconSum = 0;
    let supportedReconSum = 0;
    let unsupportedCount = 0;
    items.forEach((item) => {
      const amt = round2(wpNum(item && item.amount));
      reconSum = round2(reconSum + amt);
      const hasSupport = Boolean(String((item && (item.it14sdRef || item.evidenceRef)) || "").trim());
      if (hasSupport) supportedReconSum = round2(supportedReconSum + amt);
      else unsupportedCount += 1;
    });
    const unexplainedVariance = round2(vatVariance - reconSum);

    return {
      vatTotalSales,
      vatOutput,
      afsRevenue,
      vatVariance,
      itemCount: items.length,
      reconSum,
      supportedReconSum,
      unsupportedCount,
      unexplainedVariance,
      reconciled: Math.abs(unexplainedVariance) <= 0.005 && unsupportedCount === 0,
    };
  }

  /* Occurrence testing: did each recorded expense really happen? engine/wp_schedules.py prints the same marks and queries. */
  // Where every item ends up, so that the parts add up to the sample.
  const OCCURRENCE_RESULTS = [
    ["ok", "Agreed without exception"],
    ["period", "Belongs to another year"],
    ["amount", "Invoice shows another amount"],
    ["none", "No invoice, supported another way"],
    ["other", "Another error"],
    ["query", "Queries without an answer"],
    ["todo", "Not tested yet"],
  ];
  const EXEMPT_VAT = /exempt|zero|n\/a|not registered/i;

  function occurrenceYear(yearEnd) {
    const end = String(yearEnd || "").slice(0, 10);
    const start = deriveFiscalYearStart(end);
    return start ? [start, end] : null;
  }

  /** Every item chosen for testing, with its marks and what the auditor still has to ask about. */
  /** What an invoice comes to for one entry: its amount before tax, or the part of it that belongs to the entry. */
  function documentShare(doc) {
    const value = hasRawValue(doc?.portion) ? doc.portion : doc?.excl;
    return hasRawValue(value) ? wpNum(value) : null;
  }

  /** Whether the tax on an invoice was treated correctly, and why. */
  function taxTreatment(item, rate, tax) {
    const { row, doc, work } = item;
    const vat = String(work.vatCorrect ?? "").trim();
    if (!vat) return "Not tested yet";
    const shown = hasRawValue(doc.vat) ? wpNum(doc.vat) : null;
    const due = round2(wpNum(doc.excl) * rate);
    if (EXEMPT_VAT.test(vat)) {
      if (shown) return `No, the invoice shows ${tax} of ${wpMoney(shown)} although the answer is ${vat.toLowerCase()}`;
      return /not registered/i.test(vat) ? `Yes, the supplier is not registered for ${tax} and charged none` : `Yes, the supply is ${vat.toLowerCase()}, so no ${tax} is charged`;
    }
    if (/^tax shown$/i.test(vat) && shown && rate && hasRawValue(doc.excl)) {
      if (Math.abs(shown - due) > 0.02) return `No, the invoice shows ${tax} of ${wpMoney(shown)} and ${Math.round(rate * 1000) / 10}% is ${wpMoney(due)}`;
      const kept = item.gap !== null && Math.abs(item.gap) <= 0.005 && !wpNum(row.vat);
      return `Yes, the invoice shows ${tax} at ${Math.round(rate * 1000) / 10}%${kept ? ", and the expense was posted without it" : ""}`;
    }
    if (/^no tax shown$/i.test(vat)) return `Not settled, the invoice shows no ${tax}${String(work.answer ?? "").trim() ? ". See the answer" : " and the reason is not recorded"}`;
    return `Not settled: ${vat.toLowerCase()}`;
  }

  function occurrenceItems(block, options = {}) {
    const rate = options.taxRate == null ? 0 : Number(options.taxRate) || 0;
    const verified = (options.verifiedTax || ["Tax shown", "No tax shown"]).map((word) => word.toLowerCase());
    const year = occurrenceYear(options.yearEnd);
    const tested = Array.isArray(block?.testingRows) ? Object.fromEntries(block.testingRows.map((row) => [row?.sampleId, row])) : block?.testingRows || {};
    const items = [];
    (block?.classes || []).forEach((cls) => (cls?.rows || []).forEach((row) => {
      if (!row) return;
      const other = (row.sampleId && tested[row.sampleId]) || {};
      const has = (obj) => Object.values(obj || {}).some((value) => value !== "" && value != null);
      if (row.origin !== "sample" && !has(row.doc) && !has(row.work)) return;
      const doc = { ...(row.doc || {}) };
      if ((doc.excl === "" || doc.excl == null) && hasRawValue(other.doc?.amount)) doc.excl = wpNum(other.doc.amount);
      if (!doc.evidenceRef) doc.evidenceRef = other.evidenceRef || other.alternativeSupport || "";
      items.push({ cls, row, doc, work: row.work || {}, exceptionRef: other.exceptionRef || "" });
    }));
    const key = (text) => String(text || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();
    const days = (a, b) => Math.round((Date.parse(`${a}T00:00:00Z`) - Date.parse(`${b}T00:00:00Z`)) / 86400000);
    const said = (value) => String(value ?? "").trim();
    items.forEach((item) => {
      const { row, doc, work, cls } = item;
      const seen = Boolean(said(doc.invoiceNumber) && said(doc.supplier));
      const priced = hasRawValue(doc.excl);
      const own = documentShare(doc);
      const gap = own === null ? null : round2(own - wpNum(row.excl));
      const date = /^\d{4}-\d{2}-\d{2}$/.test(said(doc.date)) ? said(doc.date) : "";
      const answer = (value) => (!said(value) ? null : !/^no\b/i.test(said(value)));
      const vat = said(work.vatCorrect).toLowerCase();
      const period = said(work.period);
      const vatDue = round2(wpNum(doc.excl) * rate);
      item.gap = gap;
      item.marks = {
        invoice: seen ? true : null,
        amount: gap === null ? null : Math.abs(gap) <= 0.005,
        year: period ? /^this/i.test(period) : date && year ? date >= year[0] && date <= year[1] : null,
        company: answer(work.companyName),
        received: answer(work.received),
        approved: answer(work.approvedBy),
        tax: vat ? verified.includes(vat) || EXEMPT_VAT.test(vat) : null,
      };
      const queries = [];
      if (!seen && (said(work.received) || said(work.approvedBy) || said(work.answer))) queries.push("There is no invoice, so something else has to support the entry.");
      if (gap !== null && Math.abs(gap) > 0.005) queries.push(`The invoice is ${wpMoney(Math.abs(gap))} ${gap < 0 ? "less" : "more"} than the ledger.`);
      if (period && !/^this/i.test(period)) queries.push(`The expense belongs to ${period.toLowerCase()}.`);
      if (date && year && (date < year[0] || date > year[1])) queries.push(`The invoice is dated ${date}, outside the financial year.`);
      else if (date && /^\d{4}-\d{2}-\d{2}$/.test(said(row.date)) && Math.abs(days(date, said(row.date))) > 31) queries.push(`The invoice is dated ${Math.abs(days(date, said(row.date)))} days from the ledger entry.`);
      if (rate && priced && hasRawValue(doc.vat)) {
        if (!wpNum(doc.vat) && wpNum(doc.excl) && !EXEMPT_VAT.test(vat)) queries.push("The invoice shows no VAT. Find out why.");
        else if (wpNum(doc.vat) && Math.abs(wpNum(doc.vat) - vatDue) > 0.02) queries.push(`VAT on the invoice is ${wpMoney(doc.vat)}, and ${Math.round(rate * 1000) / 10}% is ${wpMoney(vatDue)}.`);
      }
      const elsewhere = key(doc.supplier) && [...new Set(items.filter((o) => o.cls !== cls && key(o.doc.supplier) === key(doc.supplier)).map((o) => o.cls.class || o.cls.ref))];
      if (elsewhere && elsewhere.length) queries.push(`${said(doc.supplier)} is also the supplier for ${elsewhere.join(" and ")}. Check that it sells both.`);
      if (seen && items.some((o) => o !== item && key(o.doc.supplier) === key(doc.supplier) && key(o.doc.invoiceNumber) === key(doc.invoiceNumber))) queries.push("The same invoice supports another item.");
      if (item.marks.company === false) queries.push("The invoice is not made out to the client.");
      if (item.marks.received === false) queries.push("Nothing shows that the goods or services were received.");
      if (item.marks.approved === false) queries.push("The client did not approve the invoice.");
      if (/^yes\b/i.test(said(work.capital))) queries.push("This may be an asset, not an expense.");
      if (said(work.classification) && !/^yes\b/i.test(said(work.classification))) queries.push(`Classification: ${said(work.classification)}.`);
      item.queries = queries;
      item.answer = said(work.answer);
      item.exception = said(item.exceptionRef);
      item.open = queries.length > 0 && !item.answer && !item.exception;
      item.proven = ["invoice", "amount", "year", "company", "received"].every((mark) => item.marks[mark] === true) && !item.open && !item.exception;
      const noInvoice = !seen && queries.length > 0;
      item.difference = gap === null && noInvoice ? -wpNum(row.excl) : gap;
      item.result = item.open ? "query" : noInvoice ? "none" : item.marks.year === false ? "period" : gap ? "amount" : item.proven ? "ok" : item.exception ? "other" : "todo";
    });
    return items;
  }

  /** Every test done on one item, in words: what the file says, what the document says, and what came of it. */
  function occurrenceTests(item, options = {}) {
    const { row, doc, work, cls } = item;
    const rate = Number(options.taxRate) || 0;
    const tax = options.taxLabel || "VAT";
    const said = (value) => String(value ?? "").trim();
    const money = (value) => (hasRawValue(value) ? wpMoney(value) : "");
    const none = item.result === "none";
    const blank = none ? "Does not apply, there is no invoice" : "Not tested yet";
    const no = (value) => /^no\b/i.test(said(value));
    const yes = (value) => /^yes\b/i.test(said(value));
    const vat = said(work.vatCorrect);
    const due = round2(wpNum(doc.excl) * rate);
    const percent = `${Math.round(rate * 1000) / 10}%`;
    const priced = hasRawValue(doc.excl) && hasRawValue(doc.vat);
    const total = round2(wpNum(doc.excl) + wpNum(doc.vat));
    const period = said(work.period);
    return [
      ["In this financial year", said(row.date), said(doc.date), item.marks.year === null ? blank : item.marks.year ? "Yes" : period ? `No, it belongs to ${period.toLowerCase()}` : "No, the date is outside the year"],
      [`Amount excluding ${tax}`, money(row.excl), hasRawValue(doc.portion) ? `${money(doc.portion)} of the ${money(doc.excl)} on the invoice` : money(doc.excl), item.gap === null ? blank : Math.abs(item.gap) <= 0.005 ? "Agrees" : `Differs, the invoice is ${wpMoney(Math.abs(item.gap))} ${item.gap < 0 ? "less" : "more"}`],
      [`${tax} treated correctly`, hasRawValue(row.vat) ? money(row.vat) : `The ledger line has no ${tax}`, money(doc.vat), none ? blank : taxTreatment(item, rate, tax)],
      [`Recalculate ${tax}`, rate && hasRawValue(doc.excl) ? `${percent} of ${money(doc.excl)} is ${wpMoney(due)}` : "", money(doc.vat),
        EXEMPT_VAT.test(vat) ? `Does not apply, ${vat.toLowerCase()}` : !rate || !priced ? blank : Math.abs(wpNum(doc.vat) - due) <= 0.02 ? "Agrees" : `Differs by ${wpMoney(Math.abs(wpNum(doc.vat) - due))}`],
      ["Invoice casts", priced ? `${money(doc.excl)} plus ${money(doc.vat)} is ${wpMoney(total)}` : "", money(doc.incl), said(work.casts) || blank],
      ["Capital in nature", said(row.description), said(doc.description), no(work.capital) ? "No, it is an expense" : yes(work.capital) ? "Yes, it may be an asset" : said(work.capital) || blank],
      ["In name of company", said(options.company), "", yes(work.companyName) ? "Yes, the invoice names the client" : no(work.companyName) ? "No, the invoice names somebody else" : said(work.companyName) || blank],
      ["Classification correct", said(cls.class || cls.ref), said(doc.description), yes(work.classification) ? "Yes, it is in the right account" : said(work.classification) || blank],
      ["Goods or services received", "", no(work.received) ? "" : said(work.received), item.marks.received === null ? "Not tested yet" : item.marks.received ? "Yes" : "No, nothing shows it"],
      ["Approved by the client", "", no(work.approvedBy) ? "" : said(work.approvedBy), item.marks.approved === null ? "Not tested yet" : item.marks.approved ? "Yes" : "No"],
    ].map(([test, file, document, result]) => ({ test, file, document, result }));
  }

  function renderTurnoverReconItems(block, ctx) {
    if (ctx && ctx.currencySymbol) _activeCurSym = wpCurSym(ctx);
    else if (block && block.currencySymbol) _activeCurSym = wpCurSym(block);
    const b = block || {};
    const items = Array.isArray(b.turnoverReconItems) ? b.turnoverReconItems : [];
    const summary = summarizeTurnoverRecon(b);
    const treatments = [
      "Proceeds on asset disposal",
      "Other income / recoveries",
      "Timing difference",
      "Exempt / zero-rated supply",
      "Credit note / adjustment",
      "Unexplained — open",
    ];

    return `
      <div class="wp750-turnover-wrap" data-wp-turnover-root="1">
        <div class="wp750-schedule-title" style="margin-top:12px">
          <div class="wp750-block-label">Reconciling items feeding annual tax recon</div>
          <button type="button" class="btn btn-sm" data-wp-recon-add="1">+ Add reconciling item</button>
        </div>
        <div class="table-scroll">
          <table class="wp750-table">
            <thead>
              <tr>
                <th>Item description</th>
                <th class="num">Amount</th>
                <th>Treatment / Tax recon line</th>
                <th>Evidence / Tax recon ref</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              ${items.length
                ? items.map((item, idx) => `
                  <tr class="${!String(item.it14sdRef || item.evidenceRef || "").trim() ? "wp750-attention" : ""}">
                    <td><textarea class="wp750-input wp-grow" rows="1" data-wp-recon-field="item" data-wp-recon-idx="${idx}" placeholder="Reconciling item" aria-label="Reconciling item ${idx + 1}">${esc(item.item || "")}</textarea></td>
                    <td><input class="wp750-input num" inputmode="decimal" data-wp-recon-field="amount" data-wp-recon-idx="${idx}" value="${item.amount === "" || item.amount == null ? "" : esc(item.amount)}" placeholder="0.00" aria-label="Reconciling amount ${idx + 1}" /></td>
                    <td>
                      <select class="wp750-input" data-wp-recon-field="treatment" data-wp-recon-idx="${idx}" aria-label="Treatment ${idx + 1}">
                        ${treatments.map((t) => `<option value="${esc(t)}" ${(item.treatment || treatments[0]) === t ? "selected" : ""}>${esc(t)}</option>`).join("")}
                      </select>
                    </td>
                    <td><input class="wp750-input wp750-mono" data-wp-recon-field="it14sdRef" data-wp-recon-idx="${idx}" value="${esc(item.it14sdRef || item.evidenceRef || "")}" placeholder="TAX / EV-..." aria-label="Tax recon ref ${idx + 1}" /></td>
                    <td><button type="button" class="btn btn-sm" data-wp-recon-del="${idx}">Remove</button></td>
                  </tr>`).join("")
                : `<tr><td colspan="5" class="wp750-empty">No reconciling items recorded yet. Add each timing or non-revenue supply adjustment feeding the annual tax reconciliation.</td></tr>`}
            </tbody>
            <tfoot>
              <tr class="wp750-total">
                <td>Total reconciling items (${summary.itemCount})</td>
                <td class="num">${wpFmtCur(summary.reconSum, _activeCurSym)}</td>
                <td colspan="3">Supported for annual tax recon: ${wpFmtCur(summary.supportedReconSum, _activeCurSym)}</td>
              </tr>
              <tr>
                <td>Tax returns less revenue in the statements</td>
                <td class="num">${wpFmtCur(summary.vatVariance, _activeCurSym)}</td>
                <td colspan="3">Indirect tax return total ${wpFmtCur(summary.vatTotalSales, _activeCurSym)} less AFS revenue ${wpFmtCur(summary.afsRevenue, _activeCurSym)}</td>
              </tr>
              <tr class="wp750-total">
                <td>Unexplained difference (VAT variance less reconciling items)</td>
                <td class="num ${Math.abs(summary.unexplainedVariance) > 0.005 ? "wp750-differs" : ""}">${wpFmtCur(summary.unexplainedVariance, _activeCurSym)}</td>
                <td colspan="3" class="${Math.abs(summary.unexplainedVariance) > 0.005 ? "wp750-differs" : ""}">
                  ${Math.abs(summary.unexplainedVariance) > 0.005 ? "Open unexplained variance, investigate before clearance" : "Variance fully explained by listed tax recon items"}
                </td>
              </tr>
            </tfoot>
          </table>
        </div>
      </div>`;
  }

  /* =========================================================================
   * T21 / T23 Standard Working Paper Schedule Renderer
   * ========================================================================= */

  function resolveScheme(ctxObj, engObj) {
    const raw =
      (ctxObj && (ctxObj.referenceScheme || ctxObj.scheme || (ctxObj.preferences && ctxObj.preferences.defaultReferenceScheme))) ||
      (engObj && (engObj.referenceScheme || engObj.scheme)) ||
      "international";
    const s = String(raw).trim().toLowerCase();
    return s === "caseware" || s === "cw" ? "caseware" : "international";
  }

  function resolveDisplayRef(schedDef, areaDef, block, scheme) {
    const cw = (schedDef && (schedDef.casewareRef || schedDef.ref)) || (areaDef && areaDef.casewareRef) || (block && block.ref) || "—";
    const intl = (schedDef && schedDef.internationalRef) || (areaDef && areaDef.internationalRef) || "—";
    return scheme === "caseware" ? cw : (intl !== "—" ? intl : cw);
  }

  function isMaterialityConfirmed(mat, block, engObj) {
    const m = mat && typeof mat === "object" ? mat : {};
    const em = engObj && engObj.materiality && typeof engObj.materiality === "object" ? engObj.materiality : {};
    const confirmedBy =
      m.confirmedBy ||
      em.confirmedBy ||
      (engObj && engObj.materialityConfirmedBy) ||
      (block && block.materialityConfirmedBy) ||
      "";
    return (
      m.confirmed === true ||
      em.confirmed === true ||
      String(m.status || "").toLowerCase() === "confirmed" ||
      String(em.status || "").toLowerCase() === "confirmed" ||
      String(confirmedBy).trim() !== ""
    );
  }

  function resolveWpRef(ref, areaDef, scheme, scheduleLib) {
    const raw = String(ref == null ? "" : ref).trim();
    if (!raw) return "";
    const schemeKey = String(scheme || "").trim().toLowerCase();
    const isCaseware = schemeKey === "caseware" || schemeKey === "cw";
    const lookup = scheduleLib && typeof scheduleLib.getSchedule === "function" ? scheduleLib : null;
    const sched = lookup ? lookup.getSchedule(raw) : null;
    if (sched) {
      if (isCaseware) return String(sched.casewareRef || sched.ref || raw);
      return String(sched.internationalRef || raw);
    }
    if (areaDef && typeof areaDef === "object" && Array.isArray(areaDef.workingPapers)) {
      const needle = raw.toLowerCase();
      const wp = areaDef.workingPapers.find((item) => {
        if (!item || typeof item !== "object") return false;
        return [item.ref, item.internationalRef, item.casewareRef, item.key]
          .some((value) => String(value || "").trim().toLowerCase() === needle);
      });
      if (wp) {
        if (isCaseware) return String(wp.casewareRef || wp.ref || raw);
        return String(wp.internationalRef || wp.ref || raw);
      }
    }
    if (!areaDef || typeof areaDef !== "object") return raw;
    const base = isCaseware
      ? (areaDef.casewareRef || areaDef.leadRef || areaDef.areaId)
      : (areaDef.internationalRef || areaDef.leadRef || areaDef.areaId);
    if (!base) return raw;
    const dot = raw.indexOf(".");
    return dot >= 0 ? String(base) + raw.slice(dot) : String(base);
  }

  function formatSignoff(initials, date) {
    const who = String(initials || "").trim();
    const when = String(date || "").trim();
    if (who && when) return `${who} · ${when}`;
    return who || when || "";
  }

  function renderHouseHeader(ctxObj, areaDef, schedDef, block, engObj) {
    const bMat = block && block.materiality && typeof block.materiality === "object" ? block.materiality : {};
    const eMat = engObj && engObj.materiality && typeof engObj.materiality === "object" ? engObj.materiality : {};
    const cMat = ctxObj && ctxObj.materiality && typeof ctxObj.materiality === "object" ? ctxObj.materiality : {};
    const mat = {
      om: hasRawValue(bMat.om) ? bMat.om : (hasRawValue(eMat.om) ? eMat.om : cMat.om),
      pm: hasRawValue(bMat.pm) ? bMat.pm : (hasRawValue(eMat.pm) ? eMat.pm : cMat.pm),
      ct: hasRawValue(bMat.ct) ? bMat.ct : (hasRawValue(eMat.ct) ? eMat.ct : cMat.ct),
      confirmed: bMat.confirmed,
      confirmedBy: bMat.confirmedBy,
      status: bMat.status,
    };
    const matConfirmed = isMaterialityConfirmed(mat, block, engObj);
    const sym = wpCurSym(ctxObj) !== "$" ? wpCurSym(ctxObj) : (engObj && engObj.currencySymbol ? wpCurSym(engObj) : wpCurSym(block));
    _activeCurSym = sym;
    const scheme = resolveScheme(ctxObj, engObj);
    const clientName = engObj.clientName || ctxObj.clientName || "Client — to confirm";
    const yearEnd = block.yearEnd || engObj.yearEnd || ctxObj.yearEnd || "To confirm";
    const areaRef = scheme === "caseware"
      ? ((areaDef && (areaDef.casewareRef || areaDef.leadRef || areaDef.areaId)) || "")
      : ((areaDef && (areaDef.internationalRef || areaDef.casewareRef || areaDef.areaId)) || "");
    const areaLabel = areaDef ? `${areaRef || areaDef.areaId || ""} · ${areaDef.title || ""}${areaDef.mode ? ` (${areaDef.mode})` : ""}` : "";
    const activeRef = resolveDisplayRef(schedDef, areaDef, block, scheme);
    const schemeLabel = scheme === "caseware" ? "CaseWare" : "International";
    const isaRefsArr = (schedDef && Array.isArray(schedDef.isaRefs) && schedDef.isaRefs.length)
      ? schedDef.isaRefs
      : ((areaDef && Array.isArray(areaDef.isaRefs)) ? areaDef.isaRefs : []);
    const isaText = isaRefsArr.length ? isaRefsArr.join(", ") : "—";
    const planKey = (schedDef && schedDef.planKey) || block.planKey || "";

    const omText = hasRawValue(mat.om) ? wpFmtCur(mat.om, sym) : "To confirm";
    const pmText = hasRawValue(mat.pm) ? wpFmtCur(mat.pm, sym) : "To confirm";
    const ctText = hasRawValue(mat.ct) ? wpFmtCur(mat.ct, sym) : "To confirm";

    return `
      <div class="wp750-head">
        <table class="wp750-headtable">
          <tbody>
            <tr>
              <th>Client</th>
              <td colspan="3">${esc(clientName)}</td>
              <th>Year end</th>
              <td colspan="3">${esc(yearEnd)}</td>
            </tr>
            <tr>
              <th>Section / Area</th>
              <td colspan="3">${esc(areaLabel)} &middot; ISA ref ${esc(isaText)} &middot; ${esc(schemeLabel)} ${esc(activeRef)}</td>
              <th>Reference</th>
              <td colspan="3" class="wp750-mono">${esc(activeRef)}${planKey ? ` (${esc(planKey)})` : ""}</td>
            </tr>
            <tr>
              <th>Prepared by</th>
              <td>
                <input class="wp750-input wp750-wref" data-wp-field="preparedBy" value="${esc(getHeaderField(block, "preparedBy"))}" placeholder="Initials" aria-label="Prepared by initials" />
                <input class="wp750-input wp750-wdate" type="date" data-wp-field="preparedAt" value="${esc(getHeaderField(block, "preparedAt"))}" aria-label="Prepared date" />
              </td>
              <th>Performed by</th>
              <td>
                <input class="wp750-input wp750-wref" data-wp-field="performedBy" value="${esc(getHeaderField(block, "performedBy"))}" placeholder="Initials" aria-label="Performed by initials" />
                <input class="wp750-input wp750-wdate" type="date" data-wp-field="performedAt" value="${esc(getHeaderField(block, "performedAt"))}" aria-label="Performed date" />
              </td>
              <th>First review</th>
              <td>
                <input class="wp750-input wp750-wref" data-wp-field="firstReviewBy" value="${esc(getHeaderField(block, "firstReviewBy"))}" placeholder="Initials" aria-label="First review initials" />
                <input class="wp750-input wp750-wdate" type="date" data-wp-field="firstReviewAt" value="${esc(getHeaderField(block, "firstReviewAt"))}" aria-label="First review date" />
              </td>
              <th>Final review</th>
              <td>
                <input class="wp750-input wp750-wref" data-wp-field="finalReviewBy" value="${esc(getHeaderField(block, "finalReviewBy"))}" placeholder="Initials" aria-label="Final review initials" />
                <input class="wp750-input wp750-wdate" type="date" data-wp-field="finalReviewAt" value="${esc(getHeaderField(block, "finalReviewAt"))}" aria-label="Final review date" />
              </td>
            </tr>
          </tbody>
        </table>
        <div class="wp750-mat">
          <span class="wp750-mat-label">Materiality</span>
          <span>OM ${esc(omText)}</span>
          <span>PM ${esc(pmText)}</span>
          <span>CT ${esc(ctText)}</span>
          <span class="${matConfirmed ? "wp750-mat-confirmed" : "wp750-mat-unconfirmed"}">${matConfirmed ? "Confirmed" : "Proposed &middot; awaiting confirmation"}</span>
        </div>
      </div>`;
  }

  function renderScheduleDataTable(schedDef, block, summary, displayRefOverride) {
    const fields = Array.isArray((schedDef || {}).fields) ? schedDef.fields : [];
    const rows = Array.isArray(block.rows) ? block.rows : [];
    const spec = summary.specialized;
    const ref = displayRefOverride || summary.ref;

    const evaluatedMap = new Map();
    if (spec && Array.isArray(spec.rows)) {
      spec.rows.forEach((er) => evaluatedMap.set(er.index, er));
    }

    const colIsNum = (label) => /amount|total|opening|closing|balance|debits|credits|difference|residual|variance|profit|dividend|transfer|cost|depreciation|impairment|value|tb|gl|pay|bonus|overtime|paye|uif|sdl|salary|benefit|allowance|proceeds|rate|days|hours|limit|drawn|unit|price|tax|vat|fee|interest|headroom|outstanding|quantity/i.test(String(label));

    return `
      <div class="card wp750-card">
        <div class="wp750-schedule-title">
          <div>
            <h2 class="card-title">Schedule worktable</h2>
            <div class="card-sub">Structured fields from schedule definition (${fields.length} columns). Formulas recalculate automatically.</div>
          </div>
          <button type="button" class="btn btn-sm" data-wp-add-sched-row="1">+ Add row</button>
        </div>
        <div class="table-scroll">
          <table class="wp750-table">
            <thead>
              <tr>
                ${fields.map((f) => `<th class="${colIsNum(f) ? "num" : ""}">${esc(f)}</th>`).join("")}
                ${spec ? "<th>Calculator check</th>" : ""}
                <th style="width:76px">Action</th>
              </tr>
            </thead>
            <tbody>
              ${rows.length
                ? rows.map((row, rIdx) => {
                  const ev = evaluatedMap.get(rIdx);
                  const rowFlagged = ev && (ev.rejectedPnL || ev.hasDifference || ev.isException || ev.clearanceBlocked || ev.hasIssue || ev.missingFields || ev.completenessFlag === "Open" || ev.missingLink);
                  return `
                    <tr class="${rowFlagged ? "wp750-attention" : ""}">
                      ${fields.map((label) => {
                        const slug = slugifyField(label);
                        const val = rowVal(row, [label, slug]);
                        const isNum = colIsNum(label);
                        return `<td class="${isNum ? "num" : ""}"><input class="wp750-input ${isNum ? "num" : ""}" data-wp-sched-row="${rIdx}" data-wp-sched-col="${esc(slug)}" value="${val === "" || val == null ? "" : esc(val)}" aria-label="${esc(label)} row ${rIdx + 1}" /></td>`;
                      }).join("")}
                      ${spec ? `<td class="${rowFlagged ? "wp750-differs" : ""}">${esc((ev && (ev.flag || ev.mappingIssue || ev.completenessFlag)) || "")}</td>` : ""}
                      <td><button type="button" class="btn btn-sm" data-wp-del-sched-row="${rIdx}">Remove</button></td>
                    </tr>`;
                }).join("")
                : `<tr><td colspan="${fields.length + (spec ? 2 : 1)}" class="wp750-empty">No schedule lines captured yet. Click "+ Add row" or import trial balance / sub-ledger data.</td></tr>`}
            </tbody>
            <tfoot>
              <tr class="wp750-total">
                ${fields.map((label, cIdx) => {
                  const slug = slugifyField(label);
                  if (cIdx === 0) return `<td>Totals (${rows.length} row${rows.length === 1 ? "" : "s"})</td>`;
                  const tot = summary.generic.columnTotals[slug];
                  return `<td class="num">${tot != null ? wpMoney(tot) : ""}</td>`;
                }).join("")}
                ${spec ? `<td>${spec.passed ? "Tie-out clear" : "Open checks"}</td>` : ""}
                <td></td>
              </tr>
            </tfoot>
          </table>
        </div>
        ${spec && spec.alerts && spec.alerts.length ? `
          <div class="banner banner-warn" style="margin-top:10px">
            <div>
              <strong>${esc(ref)} control alerts</strong>
              <ul class="wp750-unrouted-list">${spec.alerts.map((a) => `<li>${esc(a)}</li>`).join("")}</ul>
            </div>
          </div>` : ""}
      </div>`;
  }

  function renderTestingBlockTable(block, evalResult) {
    const rawRows = Array.isArray(block.testingRows) ? block.testingRows : [];
    const rows = rawRows.map(normalizeTestingRow);
    const splitMap = computeSplitAllocationMap(rows);
    const docTypes = ["Tax invoice", "Contract", "Bank statement", "Confirmation", "Delivery note", "Proforma", "Quote", "Missing"];
    const results = ["", "Agreed", "Partial", "Exception", "N/A"];

    return `
      <div class="card wp750-card">
        <div class="wp750-schedule-title">
          <div>
            <h2 class="card-title">Independent 3-block testing and verification</h2>
            <div class="card-sub">1 Ledger / source row &rarr; 2 Supporting document(s) captured independently (proformas &amp; missing docs excluded from verification credit) &rarr; 3 Work done &amp; exception link.</div>
          </div>
          <button type="button" class="btn btn-sm" data-wp-add-test-row="1">+ Add test row</button>
        </div>
        ${evalResult.overAllocatedCount > 0 ? `
          <div class="banner banner-warn" style="margin-bottom:10px">
            <div><strong>Split allocation exceeded (${evalResult.overAllocatedCount} row(s))</strong> — Allocated invoice/receipt totals exceed the source document amount. Verification credit is withheld until split allocations balance.</div>
          </div>` : ""}
        <div class="table-scroll wp750-testing-wrap">
          <table class="wp750-table">
            <thead>
              <tr class="wp750-caption-row">
                <th colspan="5">1 &middot; Ledger / source row</th>
                <th colspan="9" class="wp750-sep">2 &middot; Supporting document capture (multi-doc &amp; split allocation)</th>
                <th colspan="6" class="wp750-sep">3 &middot; Work done / result / exception</th>
              </tr>
              <tr>
                <th>Sample / Ref</th><th>Date</th><th>Description</th><th>Source ref</th><th class="num">Ledger amount</th>
                <th class="wp750-sep">Doc status / type</th><th>Doc date</th><th>Doc number</th><th>Counterparty</th><th class="num">Excl VAT</th><th class="num">VAT</th><th>Evidence ref</th><th>Split allocation</th><th>Docs</th>
                <th class="wp750-sep">Work done / ticks</th><th>Result</th><th>Exception ref</th><th>Notes</th><th>Exception</th><th>Action</th>
              </tr>
            </thead>
            <tbody>
              ${rows.length
                ? rows.map((row, rIdx) => {
                  const rowEval = evalResult.rows[rIdx] || {};
                  const docs = row.documents || [];
                  const primaryDoc = docs[0] || {};
                  const isProforma = rowEval.proformaBlocked;
                  const splitRef = String(primaryDoc.splitSourceRef || "").trim().toLowerCase();
                  const splitInfo = splitRef ? splitMap.get(splitRef) : null;

                  return `
                    <tr class="${rowEval.verifiedFull ? "" : "wp750-nodoc"}" data-wp-test-row="${rIdx}">
                      <td><input class="wp750-input wp750-mono" data-wp-test-ledger="sampleId" data-wp-test-row="${rIdx}" value="${esc(row.sampleId || row.glRef)}" placeholder="Ref" aria-label="Sample ref ${rIdx + 1}" /></td>
                      <td><input class="wp750-input wp750-wdate" type="date" data-wp-test-ledger="date" data-wp-test-row="${rIdx}" value="${esc(row.date)}" aria-label="Ledger date ${rIdx + 1}" /></td>
                      <td><input class="wp750-input" data-wp-test-ledger="description" data-wp-test-row="${rIdx}" value="${esc(row.description)}" placeholder="Ledger description" aria-label="Description ${rIdx + 1}" /></td>
                      <td><input class="wp750-input wp750-mono" data-wp-test-ledger="sourceRef" data-wp-test-row="${rIdx}" value="${esc(row.sourceRef)}" placeholder="GL / TB ref" aria-label="Source ref ${rIdx + 1}" /></td>
                      <td><input class="wp750-input num" inputmode="decimal" data-wp-test-ledger="ledgerAmount" data-wp-test-row="${rIdx}" value="${row.ledgerAmount === "" ? "" : esc(row.ledgerAmount)}" placeholder="0.00" aria-label="Ledger amount ${rIdx + 1}" /></td>

                      <td class="wp750-sep">
                        <select class="wp750-input" data-wp-test-doc="docType" data-wp-test-row="${rIdx}" data-wp-doc-idx="0" aria-label="Document type ${rIdx + 1}">
                          ${docTypes.map((t) => `<option value="${esc(t)}" ${(primaryDoc.docType || "Tax invoice") === t ? "selected" : ""}>${esc(t)}</option>`).join("")}
                        </select>
                        ${isProforma ? `<small class="wp750-differs">Excluded (proforma/missing)</small>` : ""}
                      </td>
                      <td><input class="wp750-input wp750-wdate" type="date" data-wp-test-doc="docDate" data-wp-test-row="${rIdx}" data-wp-doc-idx="0" value="${esc(primaryDoc.docDate || "")}" aria-label="Doc date ${rIdx + 1}" /></td>
                      <td><input class="wp750-input wp750-wref" data-wp-test-doc="docNumber" data-wp-test-row="${rIdx}" data-wp-doc-idx="0" value="${esc(primaryDoc.docNumber || "")}" placeholder="not held" aria-label="Doc number ${rIdx + 1}" /></td>
                      <td><input class="wp750-input" data-wp-test-doc="counterparty" data-wp-test-row="${rIdx}" data-wp-doc-idx="0" value="${esc(primaryDoc.counterparty || "")}" placeholder="not held" aria-label="Counterparty ${rIdx + 1}" /></td>
                      <td><input class="wp750-input num" inputmode="decimal" data-wp-test-doc="excl" data-wp-test-row="${rIdx}" data-wp-doc-idx="0" value="${primaryDoc.excl === "" ? "" : esc(primaryDoc.excl)}" placeholder="0.00" aria-label="Doc excl VAT ${rIdx + 1}" /></td>
                      <td><input class="wp750-input num" inputmode="decimal" data-wp-test-doc="vat" data-wp-test-row="${rIdx}" data-wp-doc-idx="0" value="${primaryDoc.vat === "" ? "" : esc(primaryDoc.vat)}" placeholder="0.00" aria-label="Doc VAT ${rIdx + 1}" /></td>
                      <td><input class="wp750-input wp750-wref" data-wp-test-doc="evidenceRef" data-wp-test-row="${rIdx}" data-wp-doc-idx="0" value="${esc(primaryDoc.evidenceRef || "")}" placeholder="EV-..." aria-label="Evidence ref ${rIdx + 1}" /></td>
                      <td>
                        <input class="wp750-input wp750-wref" data-wp-test-doc="splitSourceRef" data-wp-test-row="${rIdx}" data-wp-doc-idx="0" value="${esc(primaryDoc.splitSourceRef || "")}" placeholder="Split ref" aria-label="Split source ref ${rIdx + 1}" />
                        <input class="wp750-input num" inputmode="decimal" data-wp-test-doc="splitSourceTotal" data-wp-test-row="${rIdx}" data-wp-doc-idx="0" value="${primaryDoc.splitSourceTotal === "" ? "" : esc(primaryDoc.splitSourceTotal)}" placeholder="Doc total" aria-label="Split source total ${rIdx + 1}" />
                        <input class="wp750-input num" inputmode="decimal" data-wp-test-doc="splitAllocated" data-wp-test-row="${rIdx}" data-wp-doc-idx="0" value="${primaryDoc.splitAllocated === "" ? "" : esc(primaryDoc.splitAllocated)}" placeholder="Allocated" aria-label="Split allocated ${rIdx + 1}" />
                        ${splitInfo && splitInfo.overAllocated ? `<small class="wp750-differs">Over-allocated (${wpMoney(splitInfo.totalAllocated)} / ${wpMoney(splitInfo.sourceTotal)})</small>` : ""}
                      </td>
                      <td>
                        <div>${docs.length} doc${docs.length === 1 ? "" : "s"}</div>
                        <button type="button" class="btn btn-sm" data-wp-add-doc="${rIdx}">+ Add doc</button>
                      </td>

                      <td class="wp750-sep"><input class="wp750-input" data-wp-test-field="workDone" data-wp-test-row="${rIdx}" value="${esc(row.workDone)}" placeholder="Procedures / ticks" aria-label="Work done ${rIdx + 1}" /></td>
                      <td>
                        <select class="wp750-input" data-wp-test-field="result" data-wp-test-row="${rIdx}" aria-label="Result ${rIdx + 1}">
                          ${results.map((opt) => `<option value="${esc(opt)}" ${row.result === opt ? "selected" : ""}>${opt === "" ? "Open" : esc(opt)}</option>`).join("")}
                        </select>
                        ${rowEval.unsupportedGap > 0.005 && rowEval.verifiedAmount > 0 ? `<small class="wp750-differs">Partial: gap ${curPrefix()}${wpMoney(rowEval.unsupportedGap)}</small>` : ""}
                      </td>
                      <td><input class="wp750-input wp750-wref" data-wp-test-field="exceptionRef" data-wp-test-row="${rIdx}" value="${esc(row.exceptionRef)}" placeholder="EXC-..." aria-label="Exception ref ${rIdx + 1}" /></td>
                      <td><input class="wp750-input" data-wp-test-field="notes" data-wp-test-row="${rIdx}" value="${esc(row.notes)}" placeholder="Notes" aria-label="Notes ${rIdx + 1}" /></td>
                      <td><button type="button" class="btn btn-sm" data-wp-log-exception="${rIdx}">+ Log exception</button></td>
                      <td><button type="button" class="btn btn-sm" data-wp-del-test-row="${rIdx}">Remove</button></td>
                    </tr>
                    ${docs.slice(1).map((extraDoc, dIdxOffset) => {
                      const dIdx = dIdxOffset + 1;
                      const extraSplitRef = String(extraDoc.splitSourceRef || "").trim().toLowerCase();
                      const extraSplit = extraSplitRef ? splitMap.get(extraSplitRef) : null;
                      return `
                        <tr class="wp750-subdoc-row" data-wp-test-row="${rIdx}" data-wp-doc-idx="${dIdx}">
                          <td colspan="5" class="wp750-empty">Additional supporting document #${dIdx + 1} for row ${rIdx + 1}</td>
                          <td class="wp750-sep">
                            <select class="wp750-input" data-wp-test-doc="docType" data-wp-test-row="${rIdx}" data-wp-doc-idx="${dIdx}" aria-label="Extra doc type">
                              ${docTypes.map((t) => `<option value="${esc(t)}" ${(extraDoc.docType || "Tax invoice") === t ? "selected" : ""}>${esc(t)}</option>`).join("")}
                            </select>
                          </td>
                          <td><input class="wp750-input wp750-wdate" type="date" data-wp-test-doc="docDate" data-wp-test-row="${rIdx}" data-wp-doc-idx="${dIdx}" value="${esc(extraDoc.docDate || "")}" aria-label="Extra doc date" /></td>
                          <td><input class="wp750-input wp750-wref" data-wp-test-doc="docNumber" data-wp-test-row="${rIdx}" data-wp-doc-idx="${dIdx}" value="${esc(extraDoc.docNumber || "")}" placeholder="Doc no." aria-label="Extra doc number" /></td>
                          <td><input class="wp750-input" data-wp-test-doc="counterparty" data-wp-test-row="${rIdx}" data-wp-doc-idx="${dIdx}" value="${esc(extraDoc.counterparty || "")}" placeholder="Counterparty" aria-label="Extra counterparty" /></td>
                          <td><input class="wp750-input num" inputmode="decimal" data-wp-test-doc="excl" data-wp-test-row="${rIdx}" data-wp-doc-idx="${dIdx}" value="${extraDoc.excl === "" ? "" : esc(extraDoc.excl)}" placeholder="0.00" aria-label="Extra doc excl" /></td>
                          <td><input class="wp750-input num" inputmode="decimal" data-wp-test-doc="vat" data-wp-test-row="${rIdx}" data-wp-doc-idx="${dIdx}" value="${extraDoc.vat === "" ? "" : esc(extraDoc.vat)}" placeholder="0.00" aria-label="Extra doc VAT" /></td>
                          <td><input class="wp750-input wp750-wref" data-wp-test-doc="evidenceRef" data-wp-test-row="${rIdx}" data-wp-doc-idx="${dIdx}" value="${esc(extraDoc.evidenceRef || "")}" placeholder="EV-..." aria-label="Extra evidence ref" /></td>
                          <td>
                            <input class="wp750-input wp750-wref" data-wp-test-doc="splitSourceRef" data-wp-test-row="${rIdx}" data-wp-doc-idx="${dIdx}" value="${esc(extraDoc.splitSourceRef || "")}" placeholder="Split ref" aria-label="Extra split ref" />
                            <input class="wp750-input num" inputmode="decimal" data-wp-test-doc="splitAllocated" data-wp-test-row="${rIdx}" data-wp-doc-idx="${dIdx}" value="${extraDoc.splitAllocated === "" ? "" : esc(extraDoc.splitAllocated)}" placeholder="Allocated" aria-label="Extra split allocated" />
                            ${extraSplit && extraSplit.overAllocated ? `<small class="wp750-differs">Over-allocated</small>` : ""}
                          </td>
                          <td><button type="button" class="btn btn-sm" data-wp-del-doc="${rIdx}:${dIdx}">Remove doc</button></td>
                          <td colspan="6" class="wp750-sep"></td>
                        </tr>`;
                    }).join("")}`;
                }).join("")
                : `<tr><td colspan="20" class="wp750-empty">No testing selections captured yet. Click "+ Add test row" or import from the sampling selection.</td></tr>`}
            </tbody>
            <tfoot>
              <tr class="wp750-total">
                <td colspan="4">Selected &mdash; ${evalResult.rowCount} item${evalResult.rowCount === 1 ? "" : "s"}</td>
                <td class="num">${evalResult.rowCount ? `${curPrefix()}${wpMoney(evalResult.ledgerTotal)}` : "&ndash;"}</td>
                <td colspan="4" class="wp750-sep">Eligible supporting documents</td>
                <td class="num">${evalResult.rowCount ? `${curPrefix()}${wpMoney(evalResult.eligibleDocTotal)}` : "&ndash;"}</td>
                <td class="num"></td>
                <td colspan="3">Excluded proforma/missing: ${curPrefix()}${wpMoney(evalResult.proformaExcludedTotal)}</td>
                <td colspan="6" class="wp750-sep">Verified: ${curPrefix()}${wpMoney(evalResult.verifiedTotal)} &middot; ${evalResult.pctLabel}</td>
              </tr>
            </tfoot>
          </table>
        </div>
      </div>`;
  }

  function renderFormulaAndRollForwardSummary(schedDef, block, summary) {
    const rf = summary.generic.rollForward;
    const diff = summary.generic.diffSummary;
    const testing = summary.testing;
    const rules = Array.isArray((schedDef || {}).formulaRules) ? schedDef.formulaRules : [];

    return `
      <div class="card wp750-card">
        <h2 class="card-title">Formula Totals &amp; Roll-Forward Summary</h2>
        <div class="wp750-close">
          <div><span>Schedule rows</span><strong>${summary.generic.rowCount}</strong></div>
          <div><span>Ledger / sample tested</span><strong>${testing.rowCount ? `${curPrefix()}${wpMoney(testing.ledgerTotal)}` : "&ndash;"}</strong></div>
          <div><span>Verified (valid docs only)</span><strong>${curPrefix()}${wpMoney(testing.verifiedTotal)}</strong></div>
          <div><span>Proforma / missing excluded</span><strong class="${testing.proformaExcludedTotal > 0 ? "wp750-differs" : ""}">${curPrefix()}${wpMoney(testing.proformaExcludedTotal)}</strong></div>
        </div>
        ${rf ? `
          <div class="wp750-close">
            <div><span>Opening</span><strong>${curPrefix()}${wpMoney(rf.opening)}</strong></div>
            <div><span>Additions / advances</span><strong>${curPrefix()}${wpMoney(rf.additions)}</strong></div>
            <div><span>Disposals / repayments</span><strong>${curPrefix()}${wpMoney(rf.disposals)}</strong></div>
            <div><span>Expected closing</span><strong>${curPrefix()}${wpMoney(rf.expectedClosing)}</strong></div>
            ${rf.tbTotal != null ? `<div><span>TB tie-out variance</span><strong class="${Math.abs(rf.tbVariance) > 0.005 ? "wp750-differs" : ""}">${curPrefix()}${wpMoney(rf.tbVariance)}</strong></div>` : ""}
          </div>` : ""}
        ${diff ? `
          <div class="wp750-close">
            <div><span>Variance rows (${esc(diff.field)})</span><strong class="${diff.diffExceptions > 0 ? "wp750-differs" : ""}">${diff.diffExceptions}</strong></div>
            <div><span>Gross absolute variance</span><strong>${curPrefix()}${wpMoney(diff.absDiffSum)}</strong></div>
            <div><span>Net variance (informational)</span><strong>${curPrefix()}${wpMoney(diff.netDiffSum)}</strong></div>
          </div>` : ""}
        <div class="wp750-band">
          <div class="wp750-band-row">
            <span>Total value tested / selected</span>
            <strong>${testing.rowCount ? `${curPrefix()}${wpMoney(testing.ledgerTotal)}` : "&ndash;"}</strong>
            <span class="wp750-band-note">${testing.rowCount} row${testing.rowCount === 1 ? "" : "s"}</span>
          </div>
          <div class="wp750-band-row">
            <span>Value verified to eligible supporting documentation</span>
            <strong>${curPrefix()}${wpMoney(testing.verifiedTotal)}</strong>
            <span class="wp750-band-note">${testing.verifiedCount} full &middot; ${testing.partialCount} partial &middot; ${testing.proformaBlockedCount} proforma/missing excluded</span>
          </div>
          <div class="wp750-band-row wp750-band-pct">
            <span>% verified</span>
            <strong>${esc(testing.pctLabel)}</strong>
            <span class="wp750-band-note">&reg; zero-denominator guarded (n/a when total is 0)</span>
          </div>
        </div>
        ${rules.length ? `
          <div class="wp750-note-block">
            <div class="wp750-block-label">Applied formula &amp; validation rules</div>
            <ul>${rules.map((r) => `<li>${esc(r)}</li>`).join("")}</ul>
          </div>` : ""}
      </div>`;
  }

  function renderStandardSchedule(ctx, areaDef, schedDef, block, eng) {
    _activeCurSym = (ctx && ctx.currencySymbol) || (eng && eng.currencySymbol) || (block && block.currencySymbol) || "$";
    const ctxObj = ctx && typeof ctx === "object" && !("nodeType" in ctx) ? ctx : {};
    const engObj = eng && typeof eng === "object" ? eng : {};
    const b = ensureBlockDefaults(block, schedDef);
    const sDef = schedDef || {
      ref: b.ref,
      planKey: b.planKey,
      title: b.title,
      prompt: b.procedurePrompt || "",
      fields: [],
      formulaRules: [],
      requiredDocuments: [],
    };
    const scheme = resolveScheme(ctxObj, engObj);
    const displayRef = resolveDisplayRef(sDef, areaDef, b, scheme);
    const summary = computeScheduleSummary(sDef, b, engObj);
    const linkedExceptions = (engObj.exceptions || []).filter((ex) => ex && (
      ex.paper === sDef.ref || ex.id === b.exceptionRef
    ));
    const sb = b.sampleBasis || {};
    const reqDocs = Array.isArray(sDef.requiredDocuments) ? sDef.requiredDocuments : [];

    const html = `
      <div class="wp750-schedule" data-wp-schedule-ref="${esc(sDef.ref || "")}" data-wp-plan-key="${esc(sDef.planKey || "")}">
        ${renderHouseHeader(ctxObj, areaDef, sDef, b, engObj)}

        <div class="card wp750-card">
          <div class="wp750-schedule-title">
            <div>
              <h2>${esc(displayRef)} &middot; ${esc(sDef.title || "")}</h2>
              <div class="card-sub">${esc((areaDef && areaDef.title) || "")}${sDef.paperType ? ` &middot; ${esc(sDef.paperType)}` : ""}</div>
            </div>
            <span class="wp750-draft">${esc(String(b.status || "DRAFT").toUpperCase())}</span>
          </div>

          <div class="wp750-row2">
            <div class="wp750-block">
              <div class="wp750-block-label">Objective</div>
              <textarea class="wp750-textarea" data-wp-field="objective" rows="2" placeholder="Audit objective for ${esc(displayRef || "schedule")}" aria-label="Objective">${esc(getHeaderField(b, "objective"))}</textarea>
            </div>
            <div class="wp750-block">
              <div class="wp750-block-label">Audit risk</div>
              <textarea class="wp750-textarea" data-wp-field="auditRisk" rows="2" placeholder="Specific ROMM / fraud / misstatement risk" aria-label="Audit risk">${esc(getHeaderField(b, "auditRisk"))}</textarea>
            </div>
          </div>

          <div class="wp750-row2">
            <div class="wp750-block">
              <div class="wp750-block-label">Assertions</div>
              <input class="wp750-input" style="width:100%" data-wp-field="assertions" value="${esc(getHeaderField(b, "assertions"))}" placeholder="e.g. Existence, Completeness, Accuracy, Valuation, Presentation" aria-label="Assertions" />
            </div>
            <div class="wp750-block">
              <div class="wp750-block-label">Procedure prompt</div>
              <p>${esc(sDef.prompt || b.procedurePrompt || "")}</p>
            </div>
          </div>

          ${reqDocs.length ? `
            <div class="wp750-inline">
              <strong>Required documents</strong>
              <span>${reqDocs.map((d) => esc(d)).join(" &middot; ")}</span>
            </div>` : ""}

          <div class="wp750-block-label" style="margin-top:12px">Sample basis</div>
          <div class="wp750-seq">
            <div><span>Population (N)</span><input class="wp750-input num" inputmode="decimal" data-wp-field="sampleBasis.populationN" value="${esc(sb.populationN || "")}" placeholder="N" aria-label="Population N" /></div>
            <div><span>Sample size (n)</span><input class="wp750-input num" inputmode="decimal" data-wp-field="sampleBasis.sampleSizeN" value="${esc(sb.sampleSizeN || "")}" placeholder="n" aria-label="Sample size n" /></div>
            <div><span>Key items</span><input class="wp750-input" data-wp-field="sampleBasis.keyItems" value="${esc(sb.keyItems || "")}" placeholder="High-value / key items" aria-label="Key items" /></div>
            <div><span>Exclusions</span><input class="wp750-input" data-wp-field="sampleBasis.exclusions" value="${esc(sb.exclusions || "")}" placeholder="Excluded items &amp; rationale" aria-label="Exclusions" /></div>
            <div><span>Residual method</span><input class="wp750-input" data-wp-field="sampleBasis.residualMethod" value="${esc(sb.residualMethod || "")}" placeholder="Systematic / MUS / haphazard" aria-label="Residual method" /></div>
            <div><span>Start / Seed</span><input class="wp750-input" data-wp-field="sampleBasis.startSeed" value="${esc(sb.startSeed || "")}" placeholder="Start / seed" aria-label="Start or seed" /></div>
            <div><span>Interval</span><input class="wp750-input num" inputmode="decimal" data-wp-field="sampleBasis.interval" value="${esc(sb.interval || "")}" placeholder="Interval" aria-label="Sampling interval" /></div>
          </div>
        </div>

        ${renderScheduleDataTable(sDef, b, summary, displayRef)}
        ${renderTestingBlockTable(b, summary.testing)}
        ${renderFormulaAndRollForwardSummary(sDef, b, summary)}

        <div class="card wp750-card">
          <div class="wp750-notes">
            <div class="wp750-block-label">Notes</div>
            <textarea class="wp750-textarea" data-wp-notes="${esc(sDef.ref || "")}" rows="3" placeholder="Working paper notes and cross-references" aria-label="Working paper notes">${esc(b.notes || "")}</textarea>
          </div>

          <div class="wp750-note-block" style="margin-top:12px">
            <div class="wp750-schedule-title">
              <div class="wp750-block-label">Exceptions linked to ${esc(sDef.ref || "schedule")} (${linkedExceptions.length})</div>
              <button type="button" class="btn btn-sm" data-wp-log-schedule-exception="${esc(sDef.ref || "")}">+ Log exception</button>
            </div>
            ${linkedExceptions.length
              ? `<ul>${linkedExceptions.map((ex) => `<li><span class="wp750-mono">${esc(ex.id)}</span> &middot; ${esc(ex.status || "Open")} &middot; ${esc(ex.expected || "")} (${esc(ex.variance || "0")})</li>`).join("")}</ul>`
              : `<p class="wp750-note">No exceptions logged for this schedule yet. Any unsupported balance or variance must be logged via "+ Log exception".</p>`}
          </div>

          <div class="wp750-conclusion">
            <div class="wp750-block-label">Conclusion &mdash; ${esc(sDef.ref || "")}</div>
            <textarea class="wp750-textarea" data-wp-class-conclusion="${esc(sDef.ref || "")}" rows="4" placeholder="Leave blank until work, evidence, and exceptions are resolved. A blank draft carries no implied verification." aria-label="Schedule conclusion">${esc(b.conclusion || "")}</textarea>
            <p class="wp750-note">${b.conclusion ? "Conclusion recorded; subject to first and final review." : "Draft blank conclusion — no implied verification."}</p>
          </div>
        </div>
      </div>`;

    if (ctx && typeof ctx === "object" && "innerHTML" in ctx) {
      ctx.innerHTML = html;
    }
    return html;
  }

  /* =========================================================================
   * Binding Engine for Standard Schedule & T24 Helpers
   * ========================================================================= */

  function runCommit(commit, mutate, rerender, ...changedFields) {
    let executed = false;
    const runMutate = () => {
      if (!executed) {
        executed = true;
        mutate();
      }
    };
    if (typeof commit === "function") {
      commit(runMutate, rerender, ...changedFields);
    }
    if (!executed) {
      runMutate();
    }
  }

  function bindSequenceRows(container, block, commit) {
    container.querySelectorAll("[data-wp-seq-add]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const k = btn.getAttribute("data-wp-seq-add") === "credit" ? "credit" : "invoice";
        runCommit(commit, () => {
          block.sequenceFindings = block.sequenceFindings || { invoice: [], credit: [] };
          block.sequenceFindings[k] = block.sequenceFindings[k] || [];
          block.sequenceFindings[k].push({ condition: "Gap", docNo: "", date: "", details: "", explanation: "" });
        }, true);
      });
    });
    container.querySelectorAll("[data-wp-seq-del]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const k = btn.getAttribute("data-wp-seq-kind") === "credit" ? "credit" : "invoice";
        const idx = Number(btn.getAttribute("data-wp-seq-del"));
        runCommit(commit, () => {
          const list = getSequenceFindings(block, k);
          if (idx >= 0 && idx < list.length) list.splice(idx, 1);
        }, true);
      });
    });
    container.querySelectorAll("[data-wp-seq-field]").forEach((el) => {
      el.addEventListener("change", () => {
        const k = el.getAttribute("data-wp-seq-kind") === "credit" ? "credit" : "invoice";
        const idx = Number(el.getAttribute("data-wp-seq-idx"));
        const field = el.getAttribute("data-wp-seq-field");
        runCommit(commit, () => {
          const list = getSequenceFindings(block, k);
          if (list[idx]) list[idx][field] = el.value;
        }, field === "condition");
      });
    });
  }

  function bindCutoffRows(container, block, commit) {
    container.querySelectorAll("[data-wp-cutoff-add]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const k = btn.getAttribute("data-wp-cutoff-kind") === "credit" ? "credit" : "invoice";
        const side = btn.getAttribute("data-wp-cutoff-add") === "after" ? "after" : "before";
        runCommit(commit, () => {
          block.cutoffRows = block.cutoffRows || { invoice: { before: [], after: [] }, credit: { before: [], after: [] } };
          block.cutoffRows[k] = block.cutoffRows[k] || { before: [], after: [] };
          block.cutoffRows[k][side] = block.cutoffRows[k][side] || [];
          block.cutoffRows[k][side].push({
            docNo: "",
            details: "",
            docDate: "",
            amount: "",
            deliveryDate: "",
            origInvoiceDate: "",
            glDate: "",
            correctPeriod: "",
            comments: "",
          });
        }, true);
      });
    });
    container.querySelectorAll("[data-wp-cutoff-del]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const k = btn.getAttribute("data-wp-cutoff-kind") === "credit" ? "credit" : "invoice";
        const side = btn.getAttribute("data-wp-cutoff-side") === "after" ? "after" : "before";
        const idx = Number(btn.getAttribute("data-wp-cutoff-del"));
        runCommit(commit, () => {
          const list = getCutoffBucket(block, k, side);
          if (idx >= 0 && idx < list.length) list.splice(idx, 1);
        }, true);
      });
    });
    container.querySelectorAll("[data-wp-cutoff-field]").forEach((el) => {
      el.addEventListener("change", () => {
        const k = el.getAttribute("data-wp-cutoff-kind") === "credit" ? "credit" : "invoice";
        const side = el.getAttribute("data-wp-cutoff-side") === "after" ? "after" : "before";
        const idx = Number(el.getAttribute("data-wp-cutoff-idx"));
        const field = el.getAttribute("data-wp-cutoff-field");
        runCommit(commit, () => {
          const list = getCutoffBucket(block, k, side);
          if (!list[idx]) return;
          list[idx][field] = field === "amount" ? (el.value.trim() === "" ? "" : wpNum(el.value)) : el.value;
        }, ["docDate", "deliveryDate", "origInvoiceDate", "glDate", "correctPeriod", "amount"].includes(field));
      });
    });
  }

  function bindTurnoverReconItems(container, block, commit) {
    container.querySelectorAll("[data-wp-recon-add]").forEach((btn) => {
      btn.addEventListener("click", () => {
        runCommit(commit, () => {
          block.turnoverReconItems = Array.isArray(block.turnoverReconItems) ? block.turnoverReconItems : [];
          block.turnoverReconItems.push({
            item: "",
            amount: "",
            treatment: "Proceeds on asset disposal",
            it14sdRef: "",
          });
        }, true);
      });
    });
    container.querySelectorAll("[data-wp-recon-del]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const idx = Number(btn.getAttribute("data-wp-recon-del"));
        runCommit(commit, () => {
          if (Array.isArray(block.turnoverReconItems) && idx >= 0 && idx < block.turnoverReconItems.length) {
            block.turnoverReconItems.splice(idx, 1);
          }
        }, true);
      });
    });
    container.querySelectorAll("[data-wp-recon-field]").forEach((el) => {
      el.addEventListener("change", () => {
        const idx = Number(el.getAttribute("data-wp-recon-idx"));
        const field = el.getAttribute("data-wp-recon-field");
        runCommit(commit, () => {
          const item = (block.turnoverReconItems || [])[idx];
          if (!item) return;
          item[field] = field === "amount" ? (el.value.trim() === "" ? "" : wpNum(el.value)) : el.value;
        }, field === "amount" || field === "it14sdRef");
      });
    });
  }

  function bindStandardSchedule(container, block, eng, commit) {
    if (!container) return;
    const engObj = eng && typeof eng === "object" ? eng : {};
    const b = ensureBlockDefaults(block);

    container.querySelectorAll("[data-wp-field]").forEach((el) => {
      el.addEventListener("change", () => {
        const key = el.getAttribute("data-wp-field");
        runCommit(commit, () => {
          setNestedField(b, key, el.value);
        }, false);
      });
    });

    container.querySelectorAll("[data-wp-notes]").forEach((el) => {
      el.addEventListener("change", () => {
        runCommit(commit, () => {
          b.notes = el.value;
        }, false);
      });
    });

    container.querySelectorAll("[data-wp-class-conclusion]").forEach((el) => {
      el.addEventListener("change", () => {
        runCommit(commit, () => {
          b.conclusion = el.value;
        }, false);
      });
    });

    container.querySelectorAll("[data-wp-add-sched-row]").forEach((btn) => {
      btn.addEventListener("click", () => {
        runCommit(commit, () => {
          b.rows.push({});
        }, true);
      });
    });

    container.querySelectorAll("[data-wp-del-sched-row]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const idx = Number(btn.getAttribute("data-wp-del-sched-row"));
        runCommit(commit, () => {
          if (idx >= 0 && idx < b.rows.length) b.rows.splice(idx, 1);
        }, true);
      });
    });

    container.querySelectorAll("[data-wp-sched-row]").forEach((el) => {
      el.addEventListener("change", () => {
        const idx = Number(el.getAttribute("data-wp-sched-row"));
        const col = el.getAttribute("data-wp-sched-col");
        runCommit(commit, () => {
          b.rows[idx] = b.rows[idx] || {};
          b.rows[idx][col] = el.value;
        }, true);
      });
    });

    container.querySelectorAll("[data-wp-add-test-row]").forEach((btn) => {
      btn.addEventListener("click", () => {
        runCommit(commit, () => {
          b.testingRows.push(emptyTestingRow(b.testingRows.length + 1));
        }, true);
      });
    });

    container.querySelectorAll("[data-wp-del-test-row]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const idx = Number(btn.getAttribute("data-wp-del-test-row"));
        runCommit(commit, () => {
          if (idx >= 0 && idx < b.testingRows.length) b.testingRows.splice(idx, 1);
        }, true);
      });
    });

    container.querySelectorAll("[data-wp-test-ledger]").forEach((el) => {
      el.addEventListener("change", () => {
        const idx = Number(el.getAttribute("data-wp-test-row"));
        const field = el.getAttribute("data-wp-test-ledger");
        runCommit(commit, () => {
          const row = b.testingRows[idx];
          if (!row) return;
          row[field] = field === "ledgerAmount" ? (el.value.trim() === "" ? "" : wpNum(el.value)) : el.value;
        }, field === "ledgerAmount");
      });
    });

    container.querySelectorAll("[data-wp-test-doc]").forEach((el) => {
      el.addEventListener("change", () => {
        const idx = Number(el.getAttribute("data-wp-test-row"));
        const dIdx = Number(el.getAttribute("data-wp-doc-idx") || 0);
        const field = el.getAttribute("data-wp-test-doc");
        const numFields = ["excl", "vat", "incl", "splitSourceTotal", "splitAllocated"];
        runCommit(commit, () => {
          const raw = b.testingRows[idx];
          if (!raw) return;
          const norm = normalizeTestingRow(raw, idx);
          raw.documents = norm.documents;
          const doc = raw.documents[dIdx] || raw.documents[0];
          if (!doc) return;
          doc[field] = numFields.includes(field) ? (el.value.trim() === "" ? "" : wpNum(el.value)) : el.value.trim();
          if (dIdx === 0 && field === "docType") {
            raw.docStatus = isProformaOrIneligibleDoc(raw, doc) ? doc.docType : "Valid";
          }
        }, true);
      });
    });

    container.querySelectorAll("[data-wp-add-doc]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const idx = Number(btn.getAttribute("data-wp-add-doc"));
        runCommit(commit, () => {
          const raw = b.testingRows[idx];
          if (!raw) return;
          const norm = normalizeTestingRow(raw, idx);
          raw.documents = norm.documents;
          raw.documents.push({
            id: `DOC-${idx + 1}-${raw.documents.length + 1}`,
            docType: "Tax invoice",
            docDate: "",
            docNumber: "",
            counterparty: "",
            excl: "",
            vat: "",
            incl: "",
            evidenceRef: "",
            splitSourceRef: "",
            splitSourceTotal: "",
            splitAllocated: "",
          });
        }, true);
      });
    });

    container.querySelectorAll("[data-wp-del-doc]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const parts = String(btn.getAttribute("data-wp-del-doc") || "").split(":");
        const idx = Number(parts[0]);
        const dIdx = Number(parts[1]);
        runCommit(commit, () => {
          const raw = b.testingRows[idx];
          if (!raw || !Array.isArray(raw.documents) || raw.documents.length <= 1) return;
          if (dIdx > 0 && dIdx < raw.documents.length) raw.documents.splice(dIdx, 1);
        }, true);
      });
    });

    container.querySelectorAll("[data-wp-test-field]").forEach((el) => {
      el.addEventListener("change", () => {
        const idx = Number(el.getAttribute("data-wp-test-row"));
        const field = el.getAttribute("data-wp-test-field");
        runCommit(commit, () => {
          const row = b.testingRows[idx];
          if (!row) return;
          row[field] = el.value;
        }, field === "result");
      });
    });

    container.querySelectorAll("[data-wp-log-exception]").forEach((btn) => {
      btn.addEventListener("click", () => {
        if (engObj.sealed) return;
        const idx = Number(btn.getAttribute("data-wp-log-exception"));
        runCommit(commit, () => {
          const raw = b.testingRows[idx];
          if (!raw) return;
          const norm = normalizeTestingRow(raw, idx);
          const primaryDoc = norm.documents[0] || {};
          const ledgerAmt = wpNum(norm.ledgerAmount);
          const docAmt = primaryDoc.excl !== "" && primaryDoc.excl != null ? wpNum(primaryDoc.excl) : 0;
          const variance = round2(ledgerAmt - docAmt);
          engObj.exceptions = engObj.exceptions || [];
          const ex = {
            id: nextExceptionId(engObj.exceptions),
            section: b.ref || "",
            assertion: b.assertions || "Accuracy / Occurrence",
            sourceRef: `${b.ref || "WP"} · ${norm.sampleId || norm.id}`,
            sampleId: norm.sampleId || norm.id,
            paper: b.ref || "",
            expected: `Supported amount ${curPrefix()}${wpMoney(ledgerAmt)}`,
            actual: docAmt > 0 ? `Document ${primaryDoc.docNumber || "captured"} ${curPrefix()}${wpMoney(docAmt)}` : (norm.notes || "Supporting evidence missing or proforma"),
            variance: String(variance),
            disposition: "Further Evidence",
            status: "Open",
          };
          engObj.exceptions.unshift(ex);
          raw.exceptionRef = ex.id;
          if (!raw.result) raw.result = "Exception";
        }, true, "exceptions");
      });
    });

    container.querySelectorAll("[data-wp-log-schedule-exception]").forEach((btn) => {
      btn.addEventListener("click", () => {
        if (engObj.sealed) return;
        const ref = btn.getAttribute("data-wp-log-schedule-exception") || b.ref || "";
        runCommit(commit, () => {
          engObj.exceptions = engObj.exceptions || [];
          const ex = {
            id: nextExceptionId(engObj.exceptions),
            section: ref,
            assertion: b.assertions || "",
            sourceRef: ref,
            paper: ref,
            expected: `${ref} schedule reconciled and supported`,
            actual: b.notes || "Open exception raised from working paper",
            variance: "0",
            disposition: "Further Evidence",
            status: "Open",
          };
          engObj.exceptions.unshift(ex);
          b.exceptionRef = ex.id;
        }, true, "exceptions");
      });
    });

    bindSequenceRows(container, b, commit);
    bindCutoffRows(container, b, commit);
    bindTurnoverReconItems(container, b, commit);
  }

  return {
    esc,
    wpNum,
    wpMoney,
    wpCurSym,
    wpFmtCur,
    isMaterialityConfirmed,
    resolveWpRef,
    formatSignoff,
    wpPctSafe,
    wpTick,
    wpF,
    wpFieldInput,
    wpNumInput,
    renderStandardSchedule,
    bindStandardSchedule,
    setNestedField, emptyTestingRow, normalizeTestingRow, isProformaOrIneligibleDoc,
    evaluateTestingRows,
    computeScheduleSummary,
    normalizeAmountText,
    renderSalesSequenceRows,
    summarizeSalesSequence,
    renderCutoffRows,
    summarizeCutoffRows,
    renderTurnoverReconItems,
    summarizeTurnoverRecon,
    OCCURRENCE_RESULTS, occurrenceTests, documentShare, occurrenceYear,
    occurrenceItems,
    bindSequenceRows,
    bindCutoffRows,
    bindTurnoverReconItems,
    calculateOB10,
    calculateOB20,
    calculateOB30,
    calculateAR10,
    calculateAR20,
    calculateAR30,
    calculateAR40,
    calculateAR50,
    calculateAR60,
  };
})();
if (typeof window !== "undefined") window.EAF_WP_TEMPLATES = eafWpTemplates;
if (typeof module !== "undefined" && module.exports) module.exports = eafWpTemplates;
