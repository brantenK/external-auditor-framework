"""Standard Excel working-paper & client-request exports for External Auditor Framework.

Self-contained module built on openpyxl and the local wp_layout, wp_schedules and xlstyle
modules, with no external dependency and no hardcoded client figures or names.
"""
from __future__ import annotations

from pathlib import Path
import re
from typing import Any

from openpyxl import Workbook, load_workbook
from openpyxl.cell.rich_text import CellRichText, TextBlock
from openpyxl.styles import Alignment, Font
from openpyxl.utils import column_index_from_string, get_column_letter

try:
    from .wp_layout import (HEADER_FILL, NAVY_FILL, SUBHEADER_FILL, TOTAL_BORDER, TOTAL_FILL, WHITE_FILL, Column, Edit, Formula, Link, Live, PaperSheet,
                            Tick, apply_print_setup, format_money_text, humanize, plain, short_date, style_box, to_float, write_tick)
    from .wp_schedules import PLANNED_WORK, assertion_name, belongs, document_tick, person, recorded, render, section_aliases, section_papers
    from .xlstyle import BOX, FONT_NAME, HEADER_FILL, font
except ImportError:  # pragma: no cover - direct engine-dir import
    from wp_layout import (HEADER_FILL, NAVY_FILL, SUBHEADER_FILL, TOTAL_BORDER, TOTAL_FILL, WHITE_FILL, Column, Edit, Formula, Link, Live, PaperSheet,
                           Tick, apply_print_setup, format_money_text, humanize, plain, short_date, style_box, to_float, write_tick)
    from wp_schedules import PLANNED_WORK, assertion_name, belongs, document_tick, person, recorded, render, section_aliases, section_papers
    from xlstyle import BOX, FONT_NAME, HEADER_FILL, font


EXCEL_ERRORS = ("#REF!", "#DIV/0!", "#VALUE!", "#NAME?", "#N/A", "#NUM!", "#NULL!")

DEFAULT_STALE_TERMS: tuple[str, ...] = ()

# Clauses / markers that must never appear in client-safe exports.
_INTERNAL_CLAUSE_PATTERNS = (
    re.compile(r"\b(?:OM|PM|CT)\s*[:=]\s*[^\s,;\]\)]+(?:\s*\|)?", re.IGNORECASE),
    re.compile(r"\b(?:materiality|overall materiality|performance materiality|clearly trivial)\b[^.\n;]*", re.IGNORECASE),
    re.compile(r"\b(?:fraud note|fraud risk|internal risk|risk rating|inherent risk|control risk)\b[^.\n;]*", re.IGNORECASE),
    re.compile(r"\b(?:review point|reviewer comment|preparer note|internal note|audit note|sample sizing|sampling interval|key item threshold)\b[^.\n;]*", re.IGNORECASE),
    re.compile(r"\b(?:OM|PM|CT)\b"),
)

_SUM_RANGE_RE = re.compile(
    r"^=SUM\(\s*\$?([A-Za-z]{1,3})\$?(\d+)\s*:\s*\$?([A-Za-z]{1,3})\$?(\d+)\s*\)$",
    re.IGNORECASE,
)


def _find_section(eng: dict, section_code: str) -> dict:
    """The section by its code, or by another reference it is known under."""
    target = str(section_code or "").strip()
    sections = [sec for sec in eng.get("sections") or [] if isinstance(sec, dict)]
    for key in ("code", "areaId", "internationalRef", "casewareRef"):
        for sec in sections:
            if target and str(sec.get(key) or "").strip() == target:
                return sec
    return {}


def _materiality_note(eng: dict, *, template_mode: bool) -> str:
    if template_mode:
        return "Confirmed / Proposed Materiality: OM [   ] | PM [   ] | CT [   ] (populate from engagement setup)"
    mat = eng.get("materiality") or {}
    if not isinstance(mat, dict) or not any(mat.get(k) not in (None, "") for k in ("om", "pm", "ct")):
        return "Proposed / Confirmed Materiality: Not yet set in engagement setup"
    is_confirmed = (
        mat.get("preliminary") is not True
        and bool(str(eng.get("materialityConfirmedBy") or "").strip())
        and bool(str(eng.get("materialityConfirmedAt") or "").strip())
    )
    status_label = "Confirmed Materiality" if is_confirmed else "Proposed / Preliminary Materiality"
    by = str(eng.get("materialityConfirmedBy") or "").strip()
    suffix = f" (confirmed by {by})" if is_confirmed and by else ""
    return (
        f"{status_label}: OM {format_money_text(mat.get('om'))} | "
        f"PM {format_money_text(mat.get('pm'))} | "
        f"CT {format_money_text(mat.get('ct'))}{suffix}"
    )


LEGEND_ROWS = (
    ("B^TB", "Agreed to the trial balance import", "Lead sheet balance before journals"),
    ("B^PYTB", "Agreed to the prior-year trial balance", "Lead sheet comparative"),
    ("B^GL", "Agreed to the imported general ledger line", "Sample item"),
    ("B^AFS", "Agreed to the annual financial statements", ""),
    ("V^CINV", "Vouched to the supplier or sales invoice", ""),
    ("V^CN", "Vouched to the credit note", ""),
    ("V^DN", "Vouched to the delivery or goods received note", ""),
    ("V^AGR", "Vouched to the contract, lease or agreement", ""),
    ("V^BANK", "Vouched to the bank statement", ""),
    ("V^DOC", "Vouched to another supporting document, named on the line", ""),
    ("O^CONF", "Confirmation obtained from a third party", ""),
    ("O^REC", "Third-party record observed or obtained", ""),
    ("I^INS", "Inspected the asset, record or document", ""),
    ("A^REV", "Analytical procedure performed", ""),
    ("E^ENQ", "Enquiry made of management or staff", ""),
    ("P^DONE", "Procedure performed as described. See the evidence reference", "Used where the procedure covers more than one kind of work"),
    ("^", "Column added up in this workbook", "Last row of a table"),
    ("^CC", "Cross-cast: row and column totals agree", ""),
    ("®", "Recalculated", ""),
    ("m", "Immaterial: below clearly trivial, no further work", ""),
)


# Every paper says its ticks in words, so nobody needs a key to read it.
TICK_WORDS = {
    "B^TB": "Agrees to the trial balance", "B^PYTB": "Agrees to last year's trial balance", "B^GL": "Agrees to the ledger", "B^AFS": "Agrees to the financial statements",
    "V^CINV": "Agrees to the invoice", "V^CN": "Agrees to the credit note", "V^DN": "Agrees to the delivery note", "V^AGR": "Agrees to the contract",
    "V^BANK": "Agrees to the bank statement", "V^DOC": "Agrees to the document named", "O^CONF": "Confirmed by a third party", "O^REC": "Third-party record obtained", "I^INS": "Inspected",
    "A^REV": "Analysed", "E^ENQ": "Asked management", "P^DONE": "Performed as described", "^": "Added up", "^CC": "Added up both ways", "®": "Recalculated", "m": "Below clearly trivial"}
WORD_LABELS = {"CY tick": "Current year checked", "PY tick": "Prior year checked", "Ledger tick": "Ledger checked", "Doc tick": "Document checked", "Tick": "Kind of check",
               "Above PM": "Above performance materiality"}
IN_WORDS = True


def _build_legends_sheet(wb: Workbook, firm_name: str = "", used: set[str] | None = None) -> None:
    ws = wb.create_sheet("Legends")
    sheet = PaperSheet(ws, [16, 14, 58, 44, 16], "Legends")
    prefix = f"{firm_name.strip().upper()} — " if firm_name and firm_name.strip() else ""
    sheet.title(f"{prefix}TICKMARK AND STATUS LEGENDS", "")
    sheet.gap()
    if sheet.tick_words is None:
        sheet.table(
            [Column("Tickmark", "tick"), Column("Written as"), Column("Meaning"), Column("Where it is used"), Column("In this workbook")],
            [[Tick(tick), tick, meaning, where or "On the item or procedure tested", "Yes" if tick in (used or ()) else "-"]
             for tick, meaning, where in LEGEND_ROWS])
    sheet.gap()
    sheet.banner("STATUS AND ADJUSTMENT KEY")
    sheet.table(
        [Column("Code / status"), Column("Category"), Column("Definition"), Column("Treatment"), Column("Notes")],
        [
            ["Not started", "Work status", "Procedure or sample item not yet started", "Open", "-"],
            ["Planned", "Work status", "Procedure chosen for this file and not yet performed", "Open", "-"],
            ["In progress", "Work status", "Work underway; awaiting completion or evidence", "Open", "-"],
            ["Tested", "Work status", "Audit testing performed and documented", "Ready for first review", "-"],
            ["Verified", "Work status", "Verified to supporting evidence with no exceptions", "Complete", "-"],
            ["Agreed", "Schedule result", "The amounts compared on the schedule agree", "Complete", "-"],
            ["Recorded", "Schedule result", "A register or assessment with no two amounts to compare", "Read the entries", "-"],
            ["Exception", "Work status", "Difference identified and logged in the exceptions register", "Resolve before sign-off", "-"],
            ["N/A", "Work status", "Not applicable to this engagement or section", "Document the reason", "-"],
            ["OVR", "Adjustment type", "Difference below clearly trivial", "Not adjusted; summary only", "Below clearly trivial"],
            ["RCL", "Adjustment type", "Reclassification within the same statement only", "Never P&L to BS", "Same statement"],
            ["AUD", "Adjustment type", "Audit adjustment", "Post to the AFS or carry to the misstatement summary", "-"],
        ])


# --- Who signed ----------------------------------------------------------------

_STAGES = (("prepared", "Prepared by"), ("reviewed", "First review"), ("final", "Final review"))


def _signatory(record: dict) -> str:
    """The person named on a recorded sign-off. A verified signing identity comes first."""
    principal = str(record.get("principal") or "").strip()
    named = str(record.get("requestedBy") or "").strip()
    if principal and named and named.casefold() != principal.casefold():
        return f"{principal} ({named})"
    return principal or named or f"{str(record.get('actor') or 'Name not recorded').strip()} (no name recorded)"


def _signoffs(eng: dict) -> tuple[dict[str, str], list[str]]:
    """Name and date for each sign-off that still stands, and a line for each that no longer does.

    Only the review gate counts. Initials typed on a schedule are not a sign-off, and a
    sign-off recorded on an earlier revision of the file is never shown as current.
    """
    review = eng.get("review") if isinstance(eng.get("review"), dict) else {}
    revision = str(eng.get("revision") or "")
    current: dict[str, str] = {}
    for stage, _ in _STAGES:
        record = review.get(stage)
        if isinstance(record, dict) and record and not eng.get("reviewStale") and record.get("revision") in (None, "", revision):
            current[stage] = f"{_signatory(record)}, {short_date(record.get('date'))}".rstrip(", ")
    lapsed = []
    for stage, label in _STAGES[1:]:
        if stage in current:
            continue
        for event in reversed(eng.get("history") or []):
            past = event.get("review") if isinstance(event, dict) else None
            record = past.get(stage) if isinstance(past, dict) else None
            if isinstance(record, dict) and record:
                lapsed.append(f"{label} recorded by {_signatory(record)} on {short_date(record.get('date'))} no longer stands: "
                              "the file changed or was reopened after it. The paper needs review again.")
                break
    return current, lapsed


def _dated_before(eng: dict, signed: dict[str, str], *done: Any) -> list[str]:
    """A line for each standing review dated before the work it covers, as older files can hold."""
    days = [day for day in map(short_date, done) if re.fullmatch(r"\d{4}-\d{2}-\d{2}", day)]
    if not days:
        return []
    review = eng.get("review") or {}
    return [f"{label} is dated {day}, before this paper was prepared on {max(days)}. Check the dates."
            for stage, label in _STAGES[1:] if stage in signed
            for day in [short_date(review[stage].get("date"))] if re.fullmatch(r"\d{4}-\d{2}-\d{2}", day) and day < max(days)]


# --- Ticks for procedures ----------------------------------------------------------

_PROCEDURE_TICKS = (
    ("®", r"\b(?:recalculat|recomput|reperform|recast)"),
    ("O^CONF", r"\bconfirmation"),
    ("V^CINV", r"\bvouch\w*\b[^.]*\binvoice"),
    ("V^BANK", r"\bbank statement"),
    ("I^INS", r"\b(?:inspect|physically|attend)"),
    ("A^REV", r"\b(?:analytical|trend|expectation|compare each balance with last year)"),
    ("E^ENQ", r"\b(?:enquir|inquir|discuss)"),
    ("B^TB", r"\b(?:reconcile|agree|tie)\w*\b[^.]*\btrial balance"),
)


def procedure_tick(proc: dict) -> str:
    """The tick recorded on the procedure, or the one its wording calls for.

    A procedure that names one kind of work gets that tick. One that names several, or
    none that is recognised, gets the plain "performed" tick and not a guess.
    """
    if str(proc.get("tick") or "").strip():
        return str(proc["tick"]).strip()
    text = str(proc.get("description") or proc.get("title") or proc.get("text") or "")
    found = [tick for tick, pattern in _PROCEDURE_TICKS if re.search(pattern, text, re.I)]
    return found[0] if len(found) == 1 else "P^DONE"


# --- Rows for the main paper ----------------------------------------------------------

def _ledger_index(eng: dict) -> dict[str, float]:
    lines = {}
    for line in eng.get("glLines") or []:
        if isinstance(line, dict) and line.get("sourceKey"):
            lines[str(line["sourceKey"])] = round((to_float(line.get("debit"), 0.0) or 0.0) - (to_float(line.get("credit"), 0.0) or 0.0), 2)
    return lines


def _resolve_testing_rows(eng: dict, aliases: set[str], section: dict) -> list[dict]:
    lead = section.get("leadSheet") if isinstance(section.get("leadSheet"), dict) else {}
    captures = lead.get("testingRows") if isinstance(lead.get("testingRows"), dict) else {}
    vouched = {str(row.get("sampleId")): row for cls in lead.get("classes") or [] if isinstance(cls, dict)
               for row in cls.get("rows") or [] if isinstance(row, dict) and row.get("sampleId")}
    ledger = _ledger_index(eng)
    rows: list[dict] = []
    for sample in eng.get("samples") or []:
        if not isinstance(sample, dict) or not (belongs(sample.get("section"), aliases) or belongs(sample.get("paper"), aliases)):
            continue
        sample_key = str(sample.get("sampleId") or sample.get("reference") or "")
        capture = captures.get(sample_key)
        captured = isinstance(capture, dict)
        capture = capture if captured else {}
        document = capture.get("doc") if captured else sample.get("doc")
        doc = document if isinstance(document, dict) else {}
        work = sample.get("work") if isinstance(sample.get("work"), dict) else {}
        voucher = vouched.get(sample_key) or {}
        if not recorded(doc) and recorded(voucher.get("doc")):  # Captured on the 750.40 schedule.
            doc = voucher["doc"]
        elif recorded(voucher.get("doc")):  # The sample holds the amount and the schedule the rest.
            doc = {**voucher["doc"], **{key: value for key, value in doc.items() if recorded(value)}}
        excs = sample.get("exceptions") or []
        evidence_ref = capture.get("evidenceRef") or capture.get("alternativeSupport") or doc.get("evidenceRef") or sample.get("evidenceRef")
        number = doc.get("docNumber") or doc.get("invoiceNumber")
        refs = (number, evidence_ref or doc.get("ref") or doc.get("docRef"))
        ledger_amount = to_float(sample.get("amount"), None)
        figures = [value for value in (to_float(doc.get(key), None) for key in ("portion", "excl", "incl", "amount")) if value is not None]
        # The figure on the same footing as the ledger: the one that agrees, or else the amount before tax that the schedule compares.
        doc_amount = next((value for value in figures if ledger_amount is not None and abs(value - ledger_amount) <= 0.005), None)
        if doc_amount is None and figures:
            sources = (voucher.get("doc") or {}, doc if section.get("type") == "IS" else {})  # Income and expenses are posted before tax.
            before_tax = next((value for value in (to_float(source.get(key), None) for source in sources for key in ("portion", "excl")) if value is not None), None)
            doc_amount = before_tax if before_tax is not None else min(figures, key=lambda value: abs(value - ledger_amount)) if ledger_amount is not None else figures[-1]
        result = capture.get("result", sample.get("result"))
        notes = capture.get("notes") or capture.get("alternativeReason") or "" if captured else work.get("notes", "")
        exception_ref = capture.get("exceptionRef", "") if captured else ""
        exception_ref = exception_ref or (", ".join(str(x) for x in excs) if isinstance(excs, list) else str(excs))
        agrees = doc_amount is not None and ledger_amount is not None and abs(doc_amount - ledger_amount) <= 0.005
        kind = doc.get("docType") or sample.get("docType") or ("invoice" if doc.get("invoiceNumber") else "")
        doc_tick = (capture.get("docTick") if captured else work.get("tick")) or (document_tick(kind) if agrees and recorded(evidence_ref) and not exception_ref else "")
        # A credit note takes away from revenue, so it is shown as a deduction beside the sales tested.
        sign = -1 if str(section.get("code")) == "700" and plain(sample.get("paper")) == "700.75" else 1
        source_row = str(sample.get("sourceRow") or "")
        in_ledger = source_row in ledger and ledger_amount is not None and abs(abs(ledger[source_row]) - abs(ledger_amount)) <= 0.005
        rows.append({
            "id": sample.get("sampleId") or "",
            "accountRef": sample.get("reference") or sample.get("sourceRow") or "",
            "date": sample.get("date") or "",
            "description": sample.get("description") or "",
            "ledgerAmount": ledger_amount and sign * ledger_amount,
            "ledgerTick": work.get("ledgerTick") or ("B^GL" if in_ledger else ""),
            "docRef": " / ".join(dict.fromkeys(str(ref) for ref in refs if ref)),
            "docDate": doc.get("date") or doc.get("docDate") or "",
            "docAmount": doc_amount and sign * doc_amount,
            "docTick": doc_tick if doc_amount is not None and (doc.get("date") or doc.get("docDate")) else "",
            "workDone": " — ".join(str(part) for part in (result or sample.get("stage") or ("" if number or notes else "Not yet tested"), notes) if part),
            "exceptionRef": exception_ref,
            "sample": sample_key, "evidence": evidence_ref, "result": result,
        })
    for holder in (section.get("testingRows"), lead.get("testingRows")):
        for extra in holder if isinstance(holder, list) else []:
            if isinstance(extra, dict):
                rows.append({key: extra.get(key) or "" for key in ("id", "accountRef", "date", "description", "ledgerTick", "docRef",
                                                                    "docDate", "docTick", "workDone", "exceptionRef")}
                            | {"ledgerAmount": to_float(extra.get("ledgerAmount"), None), "docAmount": to_float(extra.get("docAmount"), None)})
    return rows


def exception_outcome(eng: dict, exc: dict) -> str:
    """What an exception came to, and what correcting it would do to profit when a journal says so. app.js says the same."""
    number = str(exc.get("id") or "")
    named = re.compile(rf"(?<![A-Za-z0-9]){re.escape(number)}(?![A-Za-z0-9])", re.I) if number else None
    journal = next((row for row in eng.get("journals") or [] if isinstance(row, dict) and named and str(row.get("type") or "").upper() == "AUD"
                    and (row.get("exceptionRef") == number or named.search(f"{row.get('description') or ''} {row.get('basis') or ''}"))), None)
    if str(exc.get("disposition") or "").casefold() in {"unadjusted", "waived"}:
        if not journal:
            return "Not corrected"
        debit, credit = journal.get("drStmt"), journal.get("crStmt")
        way = "higher" if credit == "PL" and debit != "PL" else "lower" if debit == "PL" and credit != "PL" else ""
        effect = f"If corrected, profit would be {format_money_text(journal.get('amount'))} {way}" if way else "The correction would be"
        return f"Not corrected. {effect}: debit {plain(journal.get('drAccount'))}, credit {plain(journal.get('crAccount'))} ({journal.get('id')})"
    if exc.get("status") == "Adjusted":
        return "Corrected" + (f" ({journal.get('id')})" if journal else "")
    return {"Clearly trivial": "Not corrected, below clearly trivial", "No error": "Not an error"}.get(str(exc.get("outcome") or "")) or plain(exc.get("status")) or "Open"


def _journal_reason(row: dict) -> str:
    """The kind of error is kept in ``basis`` by the screen, and older files keep the reason there."""
    basis, words = plain(row.get("basis")), plain(row.get("description"))
    return words or basis if basis.casefold() in {"", "factual", "judgmental", "judgemental", "projected"} else basis


def _exception_columns(eng: dict):
    amounts = {str(item.get("id")): item for item in (eng.get("misstatementSummary") or {}).get("items") or []
               if isinstance(item, dict) and item.get("source") == "exception"}

    def build(exceptions: list[dict]) -> tuple[list[Column], list[list]]:
        exceptions = sorted(exceptions, key=lambda exc: str(exc.get("id") or ""))
        columns = [Column("Exception", width=14), Column("What was found", width=44, span=3), Column("Amount", "money", total=True),
                   Column("Source", width=16, span=2), Column("Assertion"), Column("Disposition: what became of it", width=30, span=2),
                   Column("Cleared evidence and retest", width=43, span=3)]
        rows = []
        for exc in exceptions:
            item = amounts.get(str(exc.get("id"))) or {}
            amount = next((value for value in (to_float(exc.get(key), None) for key in ("amount", "variance")) if value is not None), None)
            if amount is None:
                expected, actual = to_float(exc.get("expected"), None), to_float(exc.get("actual"), None)
                amount = actual - expected if expected is not None and actual is not None else item.get("amount") or None
            found = [plain(exc.get("description") or exc.get("title"))]
            found += [f"{label}: {plain(exc.get(key))}" for label, key in (("Expected", "expected"), ("Actual", "actual")) if recorded(exc.get(key))]
            cleared = [f"Evidence: {plain(exc.get('clearedEvidence'))}" if recorded(exc.get("clearedEvidence")) else "", plain(exc.get("retestNote") or exc.get("clearedNote")),
                       f"By {plain(exc.get('clearedBy'))}, {short_date(exc.get('clearedAt'))}".rstrip(", ") if recorded(exc.get("clearedBy")) else ""]
            rows.append([
                exc.get("id"), "\n".join(filter(None, found)) or "No description recorded", amount if amount is not None else "Not recorded",
                exc.get("sourceRef") or exc.get("sampleId"), exc.get("assertion"),
                exception_outcome(eng, exc), "\n".join(filter(None, cleared)) or ("Not yet cleared" if exc.get("status") in (None, "", "Open") else ""),
            ])
        return columns, rows
    return build


def _section_journals(eng: dict, codes: set[str], refs: set[str]) -> list[dict]:
    def touches(jnl: dict) -> bool:
        heads = {re.split(r"\s*[-:–—]\s*|\s+", str(jnl.get(side) or "").strip(), maxsplit=1)[0] for side in ("drAccount", "crAccount")}
        return str(jnl.get("id") or "") in refs or bool(heads & codes)
    return [jnl for jnl in eng.get("journals") or [] if isinstance(jnl, dict) and touches(jnl)]


def _sample_rows(eng: dict, section: dict, aliases: set[str], tested: int) -> list[list]:
    """One row per saved selection. Without one, only what is recorded: the population is never assumed."""
    rows = []
    for design in eng.get("sampleDesigns") or []:
        if not isinstance(design, dict) or not (belongs(design.get("section"), aliases) or belongs(design.get("paper"), aliases)):
            continue
        method = humanize(design.get("approvedMethod"))
        notes = [f"Design {design.get('designId')}" if design.get("designId") else "",
                 f"key items above {format_money_text(design.get('keyItemThreshold'))}" if recorded(design.get("keyItemThreshold")) else "",
                 f"excluded: {plain(design.get('exclusions'))}" if recorded(design.get("exclusions")) else "",
                 f"credits of {format_money_text(design.get('creditTotal'))} tested separately" if design.get("creditCount") and not design.get("includeCredits") else "",
                 f"population {design.get('populationVersion')}" if design.get("populationVersion") else "",
                 f"replaced earlier selection: {design.get('replacementReason')}" if design.get("replacementReason") else ""]
        start = design.get("start") if recorded(design.get("start")) else design.get("seed")
        coverage = to_float(design.get("eligibleCoveragePct"), None)
        credits = 0 if design.get("includeCredits") else design.get("creditCount") or 0
        rows.append([design.get("paper") or design.get("section"), " / ".join(filter(None, (method, plain(design.get("stratum"))))),
                     design.get("populationCount"), design.get("eligibleTotal"), design.get("excludedCount") or 0, credits,
                     design.get("keyItemCount") or 0,
                     Formula("={Population (N)}-{Excluded}-{Credits apart}-{Key items}"), plain(start) or "-", design.get("interval") or "-",
                     design.get("effectiveSize"), "; ".join(filter(None, notes)), coverage / 100 if coverage is not None else "-"])
    if rows:
        return rows
    meta = section.get("sampling") if isinstance(section.get("sampling"), dict) else {}
    population, size = to_float(meta.get("populationCount"), None), to_float(meta.get("sampleSize"), None)
    if population is None and size is None and not tested:
        return []
    missing = "Not recorded"
    return [["", plain(meta.get("residualMethod") or meta.get("approach")) or missing, population if population is not None else missing, missing,
             to_float(meta.get("exclusions"), None) if recorded(meta.get("exclusions")) else missing, missing,
             to_float(meta.get("keyItems"), None) if recorded(meta.get("keyItems")) else missing, missing, plain(meta.get("startSeed")) or "-", "-",
             size if size is not None else tested, "No saved selection for this section, so the population can't be shown.", "-"]]


def _lead_figures(acct: dict) -> tuple[float | None, float | None, float | None, float | None]:
    """Before journals, journals, final and prior year, as recorded on the lead sheet."""
    def first(*keys):
        return next((value for value in (to_float(acct.get(key), None) for key in keys) if value is not None), None)
    final = first("final", "cy", "currentYear", "cyBalance", "currentYearBalance")
    adjustments = first("adjustments")
    unadjusted = first("unadjusted")
    if unadjusted is None:
        unadjusted = final - (adjustments or 0.0) if final is not None else first("balance", "tb", "tbBalance")
    return unadjusted, adjustments, final, first("py", "priorYear", "pyBalance", "prior", "priorYearBalance")


def _agrees(value: float | None, source: Any) -> bool:
    """A credit may be shown as a positive figure on a lead sheet, so the sign is not compared."""
    other = to_float(source, None)
    return value is not None and other is not None and abs(abs(value) - abs(other)) <= 0.005


def _sheet_name(title: str, taken: set[str]) -> str:
    """The reference and the name of the paper, cut at a word to what Excel allows on a tab."""
    base = re.sub(r"\s+", " ", re.sub(r"[\[\]\*\?:/\\']", "-", title)).strip() or "Paper"
    if len(base) > 31:
        short = base[:32].rsplit(" ", 1)[0].rstrip(" ,;-&")
        base = short if len(short) > 12 else base[:31]
        base = re.sub(r"(,| and| of| the| to| for)+$", "", base)
    name, number = base, 2
    while name.casefold() in taken:
        name, number = f"{base[:28].rstrip()} {number}", number + 1
    taken.add(name.casefold())
    return name


def export_working_paper_xlsx(
    eng: dict,
    section_code: str,
    out_path: str | Path,
    *,
    template_mode: bool = False,
    firm_name: str = "",
    context: dict | None = None,
    figures: dict | None = None,
) -> Path:
    """Write one section's workbook to a file."""
    out = Path(out_path)
    out.parent.mkdir(parents=True, exist_ok=True)
    build_working_paper(eng, section_code, template_mode=template_mode, firm_name=firm_name, context=context, figures=figures).save(out)
    return out


def build_working_paper(
    eng: dict,
    section_code: str,
    *,
    template_mode: bool = False,
    firm_name: str = "",
    context: dict | None = None,
    figures: dict | None = None,
    live: bool = False,
) -> Workbook:
    """Make one section as a workbook another auditor can follow without the app.

    The first sheet is the section's own paper. Each schedule with something recorded on it
    follows on its own sheet, then the ledger tie-out, the misstatements and the legends.
    ``context`` holds catalogue titles and fresh calculator results, ``figures`` the imported
    balances the lead sheet is ticked against. Both are optional: without them a title falls
    back to the reference and a balance that wasn't compared carries no tick.

    ``live`` makes the same workbook for the screen. It adds what Excel doesn't get: papers with nothing on them yet,
    empty lines to type on, and in ``wb.live`` which cells are typed and where each is kept.
    """
    eng, context, figures = eng or {}, {**(context or {}), "live": live}, figures or {}
    code = str(section_code or "").strip() or "WP"
    section = _find_section(eng, code)
    lead = section.get("leadSheet") if isinstance(section.get("leadSheet"), dict) else {}
    aliases = section_aliases({**section, "code": code}, context) | {str(section.get("code") or code).casefold()}

    section_name = str(lead.get("name") or section.get("name") or context.get("title") or f"Section {code}").strip()
    ref_text = " / ".join(dict.fromkeys(filter(None, (code, str(context.get("internationalRef") or "").strip()))))
    eff_firm = str(firm_name or eng.get("firmName") or "").strip()
    banner = f"{eff_firm.upper()} — AUDIT WORKING PAPER" if eff_firm else "AUDIT WORKING PAPER"
    framework = str(eng.get("framework") or "IFRS for SMEs").strip()
    client_name = "" if template_mode else str(eng.get("clientName") or "").strip()
    year_end = "" if template_mode else str(eng.get("yearEnd") or lead.get("yearEnd") or "").strip()
    signed, lapsed = ({}, []) if template_mode else _signoffs(eng)
    section_warnings = lapsed + _dated_before(eng, signed, *(holder.get(key) for holder in (lead, section) for key in ("preparedAt", "performedAt")))
    own_preparer = "" if template_mode else (person(lead.get("preparedBy"), lead.get("preparedAt"))
                                             or person(section.get("preparedBy"), section.get("preparedAt")) or plain(eng.get("preparedBy")))
    prepared = own_preparer or signed.get("prepared", "")
    performed = "" if template_mode else person(section.get("performedBy") or lead.get("performedBy"), section.get("performedAt") or lead.get("performedAt"))

    def header(paper_ref: str, prepared_by: str, performed_by: str) -> list[tuple[str, Any]]:
        return [
            ("Client name", client_name), ("Prepared by", prepared_by), *([("Performed by", performed_by)] if performed_by or not prepared_by else []),
            ("Year end", year_end), ("First review", signed.get("reviewed", "")), ("Final review", signed.get("final", "")),
            ("Section", f"{ref_text} — {section_name}"), ("WP reference", paper_ref), ("Framework", framework),
        ]

    papers, blank = ([], []) if template_mode else section_papers(eng, section, context)
    taken = {"legends", "ledger tie-out", "misstatements"}
    main_sheet = _sheet_name(f"{code} Lead sheet", taken)
    every_paper = papers
    papers = [paper for paper in every_paper if not paper.blank]
    for paper in [*papers, *(paper for paper in every_paper if paper.blank)]:
        paper.sheet = _sheet_name(paper.sheet_title or f"{paper.ref} {'' if paper.ref.endswith(paper.name) else paper.name}", taken)
    paper_sheets = {ref.casefold(): paper.sheet for paper in papers for ref in (paper.ref, paper.other_ref) if ref}

    wb = Workbook()
    ws = wb.active
    ws.title = main_sheet
    if live:
        wb.live = Live()
        wb.live.keys[main_sheet] = "lead"
    if IN_WORDS:
        wb.tick_words, wb.word_labels = TICK_WORDS, WORD_LABELS
    sheet = PaperSheet(ws, [16, 30, 15, 15, 15, 11, 15, 12, 15, 13, 14, 30, 13], ref_text)
    width = sheet.cols
    sheet.title(banner, f"Working paper {ref_text} — {section_name}")
    sheet.pairs(header(ref_text, prepared, performed), across=3)
    materiality = _materiality_note(eng, template_mode=template_mode)
    if sheet.tick_words is not None:
        for short, words in (("OM ", "Overall "), ("| PM ", "| Performance "), ("| CT ", "| Clearly trivial ")):
            materiality = materiality.replace(short, words, 1)
    sheet.pairs([("Materiality", materiality)])
    for text in section_warnings:
        sheet.note(text, warn=True)

    # 1. Objective
    accounts = [] if template_mode else [row for row in lead.get("accounts") or [] if isinstance(row, dict)]
    if not accounts and not template_mode:
        accounts = [{"code": row.get("accountCode") or "", "name": row.get("accountName") or "", "cy": row.get("tbBalance"),
                     "py": row.get("pyBalance"), "status": row.get("status") or row.get("sourceRef") or ""}
                    for row in eng.get("tbRecons") or [] if isinstance(row, dict) and belongs(row.get("section"), aliases)]
    labels = context.get("assertionLabels") if isinstance(context.get("assertionLabels"), dict) else {}
    assertions = [str(labels.get(item) or humanize(item)) for item in section.get("assertions") or [] if str(item).strip()]
    total_cy = sum(_lead_figures(row)[2] or 0.0 for row in accounts)
    default_objective = f"Obtain sufficient appropriate audit evidence over {section_name} ({code}) under {framework}"
    if accounts:
        default_objective += f", with a balance of {total_cy:,.2f} at {year_end or 'year end'}"
    if assertions:
        default_objective += f", for {', '.join(item.lower() for item in assertions)}"
    default_objective += "."
    risks = [] if template_mode else [row for row in (eng.get("planning") or {}).get("risks") or []
                                      if isinstance(row, dict) and belongs(row.get("section"), aliases) and recorded(row.get("description"))]
    risk_text = "\n".join(f"{plain(row.get('description'))} (Response: {plain(row.get('response')) or 'none recorded'})" for row in risks)
    sheet.gap()
    sheet.banner("1. AUDIT OBJECTIVE, RISK & ASSERTIONS")
    items: list[tuple[str, Any]] = [
        ("Objective", default_objective if template_mode else Edit(plain(section.get("objective")) or default_objective, ["section", "objective"], raw=plain(section.get("objective")))),
        ("Audit risk", "" if template_mode else risk_text or plain(section.get("auditRisk") or lead.get("risk")) or "No specific risk recorded for this section."),
        ("Assertions", ", ".join(assertions) or ("" if template_mode else "None selected for this section.")),
    ]
    if context.get("isaRefs"):
        items.append(("Standards", ", ".join(map(str, context["isaRefs"]))))
    sources = [f"{row['kind']}: {row['file']} ({row['rows']} rows{', ' + row['period'] if row['period'] else ''})" for row in figures.get("sources") or []]
    if sources and accounts:
        items.append(("Source of figures", "; ".join(sources)))
    if not template_mode:
        items += [(label, Edit(plain(section.get(key)), ["section", key])) for label, key in (("Scope note", "scopeNote"), ("Rationale", "rationale"), ("Section notes", "notes"))
                  if live or recorded(section.get(key))]
    for item in items:
        sheet.spare = isinstance(item[1], Edit) and item[0] != "Objective" and not recorded(item[1])
        sheet.pairs([item])
    sheet.spare = False

    # 2. Lead sheet
    used: set[str] = set()

    def tick(mark: str, ref: str = "") -> Tick:
        used.update(mark.split())
        return Tick(mark, ref)

    sheet.gap()
    sheet.banner("2. LEAD SHEET / TRIAL BALANCE TIE-OUT")
    lead_total = None
    recons = [row for row in eng.get("tbRecons") or [] if isinstance(row, dict)]
    codes = {str(row.get("code") or row.get("accountCode") or "").strip() for row in accounts} - {""}
    ledger_rows = [row for row in recons if str(row.get("accountCode") or "").strip() in codes]
    journal_refs = {str(ref) for row in accounts for ref in row.get("adjustmentRefs") or []}
    if accounts or template_mode:
        tb, prior = figures.get("trialBalance") or {}, figures.get("priorTrialBalance") or {}
        imported = {str(row.get("accountCode") or "").strip(): row.get("tbBalance") for row in recons}
        body, untied = [], []
        for acct in accounts or [{}, {}]:
            number = str(acct.get("code") or acct.get("accountCode") or "").strip()
            unadjusted, adjustments, final, py = _lead_figures(acct)
            tb_value = tb[number]["unadjusted"] if number in tb else imported.get(number)
            notes = [plain(acct.get("status"))]
            if recorded(tb_value) and unadjusted is not None and not _agrees(unadjusted, tb_value):
                untied.append(number)
                notes.append(f"Trial balance shows {format_money_text(tb_value)}")
            if number in prior and py is not None and not _agrees(py, prior[number]):
                notes.append(f"Prior-year trial balance shows {format_money_text(prior[number])}")
            if acct.get("adjustmentRefs"):
                notes.append(f"Adjusted by {', '.join(map(str, acct['adjustmentRefs']))}")
            if recorded(acct.get("mappingBasis")):
                checked = person(acct.get("mappingCheckedBy"), acct.get("mappingCheckedAt"))
                notes.append(f"{plain(acct['mappingBasis'])}, {f'checked by {checked}' if checked else 'not yet checked'}")
            has_ledger = any(str(row.get("accountCode") or "").strip() == number for row in ledger_rows)
            body.append([
                number, acct.get("name") or acct.get("accountName"), unadjusted, adjustments if adjustments is not None or template_mode else 0,
                Formula("={Per trial balance}+{Journals}") if unadjusted is not None or template_mode else final,
                tick("B^TB") if _agrees(unadjusted, tb_value) else "", py, tick("B^PYTB") if number in prior and _agrees(py, prior[number]) else "",
                Formula("={Final CY}-{Prior year}"), Formula('=IF(N({Prior year})=0,"n/a",({Final CY}-{Prior year})/{Prior year})'),
                Link("Ledger tie-out", "Ledger tie-out") if has_ledger else "", "; ".join(filter(None, notes)),
            ])
        used.add("^")
        placed = sheet.table([
            Column("Account"), Column("Account name"), Column("Per trial balance", "money", total=True), Column("Journals", "money", total=True),
            Column("Final CY", "money", total=True), Column("CY tick", "tick"), Column("Prior year", "money", total=True), Column("PY tick", "tick"),
            Column("Movement", "money", total=True), Column("Movement %", "percent"), Column("Ref"), Column("Notes", span=2),
        ], body, total="Total lead sheet", totals={
            "CY tick": Tick("^"), "PY tick": Tick("^"),
            "Movement %": Formula('=IF(N({Prior year})=0,"n/a",({Final CY}-{Prior year})/{Prior year})')})
        lead_total = placed["total"]
        if untied:
            sheet.note(f"Not agreed to the trial balance: {', '.join(untied)}. Resolve before relying on this lead sheet.", warn=True)
        elif accounts and not tb and not imported:
            sheet.note("These balances were not compared with a trial balance, so nothing shows that they agree.", warn=True)
    elif section.get("linkedTo") or lead.get("linkedTo"):
        sheet.note(f"This section has no accounts of its own. Its balances are on lead sheet {section.get('linkedTo') or lead.get('linkedTo')}.")
    else:
        sheet.note("No accounts: this section covers the file as a whole. The work is on the schedules listed in section 6.")

    # 3. Sample
    testing = [] if template_mode else _resolve_testing_rows(eng, aliases, section)
    samples = [["", "", None, None, None, None, None, None, "", "", None, "", None]] if template_mode else _sample_rows(eng, section, aliases, len(testing))
    sheet.gap()
    sheet.banner("3. SAMPLE SIZE & SELECTION GRID")
    if samples:
        sheet.table([
            Column("Paper"), Column("Method and stratum"), Column("Population (N)", "count"), Column("Eligible value", "money"), Column("Excluded", "count"),
            Column("Credits apart", "count"), Column("Key items", "count"), Column("Residual", "count"), Column("Start / seed"), Column("Interval"),
            Column("Sample (n)", "count"), Column("Basis"), Column("Value covered", "percent"),
        ], samples)
    else:
        sheet.note("No sample was selected for this section.")

    # 4. Procedures
    sheet.gap()
    sheet.banner("4. AUDIT PROCEDURES")
    procedures = [] if template_mode else [row for row in section.get("procedures") or [] if isinstance(row, dict)]
    evidence_cited: set[str] = set()
    body = []
    # Where a procedure's work is, when its schedule has no sheet of its own under that exact reference.
    for paper in papers:  # Expense classes print as 750.40-A, 750.40-B and so on.
        paper_sheets.setdefault(re.sub(r"-[A-Z]+$", "", paper.ref).casefold(), paper.sheet)
    unrecorded = {ref.casefold() for ref in blank}
    on_this_sheet: dict[str, str] = {}
    for info in context.get("workingPapers") or []:
        ref = plain(info.get("ref")).casefold() if isinstance(info, dict) else ""
        if ref and info.get("key") == "conclusion":
            on_this_sheet[ref] = "See the conclusion on this sheet"
        elif ref and ref not in paper_sheets:
            unrecorded.add(ref)
    for sample in eng.get("samples") or []:
        if isinstance(sample, dict) and belongs(sample.get("section"), aliases) and plain(sample.get("paper")):
            on_this_sheet[plain(sample.get("paper")).casefold()] = "Items tested are in section 5 of this sheet"
    for at, proc in enumerate(procedures):
        kept = ["section", "procedures", {"id": proc["id"]} if proc.get("id") else at]
        status = plain(proc.get("status")) or "Planned"
        reference = plain(proc.get("evidenceRef") or proc.get("alternativeSupport"))
        evidence_cited.add(reference)
        done = status.casefold() in {"tested", "verified"}
        outcome = [plain(proc.get(key)) for key in ("result", "conclusion", "notes")]
        if proc.get("alternativeProcedure") is True:
            outcome.append(f"Alternative procedure: {plain(proc.get('alternativeReason'))}")
        if not done and recorded(proc.get("naReason")):
            outcome.append(f"Not applicable: {plain(proc['naReason'])}")
        wording = plain(proc.get("description") or proc.get("title") or proc.get("text"))
        if recorded(proc.get("risk")):
            wording += f"\nRisk: {plain(proc['risk'])}"
        schedule = plain(proc.get("schedule"))
        if done and schedule.casefold() not in paper_sheets:
            if schedule.casefold() in on_this_sheet:
                outcome.append(on_this_sheet[schedule.casefold()])
            elif schedule.casefold() in unrecorded:
                outcome.append(f"Nothing is recorded on {schedule}")
        body.append([proc.get("ref") or proc.get("id"), wording,
                     assertion_name(proc, labels),
                     Link(schedule, paper_sheets[schedule.casefold()]) if schedule.casefold() in paper_sheets else schedule,
                     Edit(status, [*kept, "status"], "choice", options="procStatus"), Edit(reference, [*kept, "evidenceRef"], "evidence", raw=plain(proc.get("evidenceRef"))),
                     Edit("; ".join(filter(None, outcome)), [*kept, "naReason" if status.casefold() == "n/a" else "result"], raw=plain(proc.get("naReason" if status.casefold() == "n/a" else "result"))),
                     tick(procedure_tick(proc)) if done else ""])
    columns = [Column("Ref"), Column("Procedure", span=3), Column("Assertion"), Column("Schedule"), Column("Status"), Column("Evidence"), Column("What was done and found", span=4), Column("Tick", "tick")]
    if body or template_mode:
        placed = sheet.table(columns, body or [[""] * 8 for _ in range(3)])
        first, last, status_col = placed["first"], placed["last"], placed["letters"]["Status"]
        sheet.pairs([("Procedures", Formula(f"=COUNTA(A{first}:A{last})")),
                     ("Performed", Formula(f'=COUNTIF({status_col}{first}:{status_col}{last},"Tested")+COUNTIF({status_col}{first}:{status_col}{last},"Verified")'))], across=2)
    else:
        sheet.note("No procedures are recorded for this section.", warn=True)

    # 5. Items tested
    sheet.gap()
    sheet.banner("5. SUBSTANTIVE TESTING SCHEDULE")
    if testing or template_mode:
        sheet.groups([("LEDGER / SOURCE", 6), ("SUPPORTING DOCUMENT", 5), ("WORK DONE", 2)])
        on_sheet = any(paper.key == "occurrence" for paper in every_paper) or code == "700"  # The documents are typed on that sheet.

        def sampled(row: dict, value: Any, name: str, kind: str, raw: Any) -> Any:
            return value if on_sheet or not row.get("sample") else Edit(value, ["sample", row["sample"], name], "choice" if kind == "sampleResult" else kind, options=kind if kind == "sampleResult" else "", raw="" if raw is None else raw)
        body = [[row["id"], row["description"], row["accountRef"], row["date"], row["ledgerAmount"], tick(row["ledgerTick"]) if row["ledgerTick"] else "",
                 sampled(row, row["docRef"], "evidenceRef", "evidence", row.get("evidence")), row["docDate"], sampled(row, row["docAmount"], "amount", "money", row["docAmount"]), Formula('=IF(COUNT({Ledger amount},{Doc amount})=2,ROUND({Ledger amount}-{Doc amount},2),"")'),
                 tick(row["docTick"]) if row["docTick"] else "", sampled(row, row["workDone"], "result", "sampleResult", row.get("result")),
                 sampled(row, row["exceptionRef"], "exceptionRef", "exception", row["exceptionRef"])] for row in testing]
        if template_mode:
            body = [["", "", "", "", None, "", "", "", None, Formula('=IF(COUNT({Ledger amount},{Doc amount})=2,ROUND({Ledger amount}-{Doc amount},2),"")'),
                     "", "", ""] for _ in range(5)]
        placed = sheet.table([
            Column("Item"), Column("Description"), Column("Account / ref"), Column("Date"), Column("Ledger amount", "money", total=True),
            Column("Ledger tick", "tick"), Column("Document / evidence"), Column("Doc date"), Column("Doc amount", "money", total=True), Column("Variance", "money"),
            Column("Doc tick", "tick"), Column("Work done"), Column("Exception"),
        ], body, total="Total tested", totals={"Ledger tick": Tick("^"), "Variance": Formula('=IF(COUNT(J{first}:J{last})=0,"",SUM(J{first}:J{last}))')})
        total_row = placed["total"]
        if lead_total:
            sheet.pairs([("Balance per lead sheet", Formula(f"=E{lead_total}")), ("Not tested in detail", Formula(f"=ABS(E{lead_total})-ABS(E{total_row})")),
                         ("Tested coverage vs lead sheet", Formula(f'=IF(E{lead_total}=0,"n/a",TEXT(ABS(E{total_row})/ABS(E{lead_total}),"0.0%"))'))], across=2)
        for row in testing:
            evidence_cited.update(part.strip() for part in str(row["docRef"]).split("/"))
    else:
        sheet.note("No items were tested by sample on this section." + (" The work is on the schedules in section 6." if papers else ""))

    # 6. Schedules
    sheet.gap()
    sheet.banner("6. SCHEDULES SUPPORTING THIS PAPER")
    if papers:
        sheet.table([Column("Ref"), Column("Schedule"), Column("Status"), Column("Result", span=2), Column("Exceptions", span=2), Column("Conclusion", span=6)],
                    [[Link(paper.ref, paper.sheet), paper.name, paper.status or "-", paper.result or "-", ", ".join(sorted(plain(row.get("id")) for row in paper.exceptions)) or "-",
                      paper.conclusion or ("Not recorded" if paper.needs_conclusion else "See section 9")] for paper in papers])
    elif not template_mode:
        sheet.note("No schedules are recorded for this section.")
    if blank:
        sheet.note(f"Standard schedules with nothing recorded on them: {', '.join(blank)}.")

    # 7. Exceptions
    build_exceptions = _exception_columns(eng)
    exceptions = [] if template_mode else [row for row in eng.get("exceptions") or [] if isinstance(row, dict)
                                           and (belongs(row.get("section"), aliases) or belongs(row.get("paper"), aliases)
                                                or any(row in paper.exceptions for paper in papers))]
    sheet.gap()
    sheet.banner("7. EXCEPTIONS")
    if exceptions or template_mode:
        columns, body = build_exceptions(exceptions)
        sheet.table(columns, body or [["", "", None, "", "", "", ""] for _ in range(2)], total="Total exceptions")
        evidence_cited.update(plain(row.get("clearedEvidence")) for row in exceptions)
    else:
        sheet.note("No exceptions were raised on this section.")

    # 8. Journals
    journals = [] if template_mode else _section_journals(eng, codes, journal_refs)
    sheet.gap()
    sheet.banner("8. JOURNALS AND MISSTATEMENTS")
    if journals:
        sheet.table([Column("Journal"), Column("Reason", span=2), Column("Type"), Column("Amount", "money"), Column("Status"), Column("Debit", span=2),
                     Column("Credit", span=2), Column("Evidence"), Column("Effect on this lead sheet", span=2)],
                    [[row.get("id"), _journal_reason(row), row.get("type"),
                      row.get("amount") if recorded(row.get("amount")) else row.get("drAmount"), row.get("status"), row.get("drAccount"), row.get("crAccount"),
                      row.get("postingEvidenceRef"), "Included in the Journals column" if str(row.get("id")) in journal_refs else "Not posted, so not in the balances above"]
                     for row in journals])
        evidence_cited.update(plain(row.get("postingEvidenceRef")) for row in journals)
    else:
        sheet.note("No journals affect this section.")
    summary = eng.get("misstatementSummary") if isinstance(eng.get("misstatementSummary"), dict) else {}
    has_summary = bool(summary.get("items")) and not template_mode
    if has_summary:
        sheet.pairs([("Misstatement summary", Link("See the Misstatements sheet for the whole file", "Misstatements"))])

    # 9. Conclusion
    sheet.gap()
    sheet.banner("9. CONCLUSION & OPEN ITEMS")
    raw_open = [] if template_mode else lead.get("openItems") or section.get("openItems") or []
    conclusion = "" if template_mode else plain(lead.get("conclusion") or section.get("conclusion")) or "No conclusion recorded for this section."
    sheet.pairs([("Audit conclusion", Edit(conclusion, ["lead", "conclusion"], raw=plain(lead.get("conclusion") or section.get("conclusion")))),
                 ("Open items / notes", "" if template_mode else Edit(plain(raw_open) or "None recorded", ["lead", "openItems"], "lines", raw="\n".join(map(plain, raw_open)) if isinstance(raw_open, list) else plain(raw_open)))])

    # Evidence index, so a reference can be traced without the app
    if not template_mode:
        for paper in papers:
            evidence_cited.add(paper.evidence)
        cited_text = " ".join(filter(None, evidence_cited)) + " " + plain([lead, section.get("schedules")])
        index = [row for row in eng.get("evidence") or [] if isinstance(row, dict) and recorded(row.get("ref"))
                 and re.search(rf"(?<![\w-]){re.escape(str(row['ref']))}(?![\w-])", cited_text)]
        if index:
            sheet.gap()
            sheet.banner("10. EVIDENCE REFERRED TO")
            sheet.table([Column("Ref"), Column("Title", span=3), Column("File", span=5), Column("Indexed"), Column("SHA-256 (start)", span=3)],
                        [[row.get("ref"), row.get("title") or row.get("description") or row.get("note") or Path(str(row.get("file") or row.get("type") or "")).stem, row.get("file") or row.get("externalLocator"),
                          short_date(row.get("indexedAt") or row.get("addedAt") or row.get("date")), str(row.get("sha256") or "")[:24]] for row in index])

    for paper in every_paper if live else papers:
        for table in paper.tables:
            if table.title == PLANNED_WORK:
                for row in table.rows:
                    where = row[3].casefold()
                    row[3] = Link(row[3], paper_sheets[where]) if where in paper_sheets else Link(row[3] or "Lead sheet", main_sheet)
        names = [column for table in paper.tables for row in table.rows for column in row if isinstance(column, Tick)]
        for mark in names:
            used.update(mark.tick.split())
        render(wb, paper, header(" / ".join(filter(None, (paper.ref, paper.other_ref))), paper.prepared or prepared, paper.performed or performed),
               banner, main_sheet, build_exceptions, lapsed + _dated_before(eng, signed, *paper.dated) if any(paper.dated) else section_warnings)
    if ledger_rows:
        _ledger_sheet(wb, ledger_rows, header(f"{code} ledger tie-out", prepared, performed), banner, main_sheet, section_warnings)
    if has_summary:
        _misstatement_sheet(wb, eng, summary, header(f"{code} misstatements", prepared, performed), banner, main_sheet, section_warnings)
    _build_legends_sheet(wb, firm_name=eff_firm, used=used)
    for each in wb.worksheets:
        if sum(dim.width or 0 for dim in each.column_dimensions.values()) > 170:
            each.freeze_panes = "B1"  # The first column stays in view on a wide paper.
    return wb


# --- The same workbook for the screen --------------------------------------------------

def _colour(value: Any) -> str:
    text = getattr(value, "rgb", None)
    return text[-6:].upper() if isinstance(text, str) and len(text) >= 6 else ""


def _renumbered(formula: str, numbers: list[int]) -> str:
    """The formula as Excel will have it, once the rows that only the screen has are gone."""
    parts = formula.split('"')
    for at in range(0, len(parts), 2):  # Words between quotes are not cells.
        parts[at] = re.sub(r"(?<![A-Za-z])([A-Z]{1,2})(\d+)\b", lambda found: f"{found.group(1)}{numbers[int(found.group(2))]}", parts[at])
    return '"'.join(parts)


def sheet_model(wb: Workbook) -> dict:
    """The workbook as plain data: every cell with its text or formula, its style, and what is typed in it.

    Row numbers are the ones Excel will show. A row that only the screen has carries 0.
    """
    live = wb.live
    styles: dict[tuple, int] = {}
    sheets = []
    for ws in wb.worksheets:
        spans = {(area.min_row, area.min_col): area.max_col - area.min_col + 1 for area in ws.merged_cells.ranges}
        inside = {(area.min_row, col) for area in ws.merged_cells.ranges for col in range(area.min_col + 1, area.max_col + 1)}
        edits, spare = live.edits.get(ws.title, {}), live.spare.get(ws.title, set())
        rows, numbers = [], [0]
        for row in range(1, ws.max_row + 1):
            numbers.append(numbers[-1] + (row not in spare))
        for row in range(1, ws.max_row + 1):
            cells = []
            for col in range(1, ws.max_column + 1):
                if (row, col) in inside:
                    continue
                cell = ws.cell(row, col)
                value, edit = cell.value, edits.get(cell.coordinate)
                if value is None and edit is None and not cell.has_style:
                    continue
                look, align, sides = cell.font, cell.alignment, cell.border
                style = (bool(look.b), bool(look.i), float(look.sz or 10), _colour(look.color), _colour(cell.fill.fgColor) if cell.fill.fill_type == "solid" else "",
                         align.horizontal or "", align.vertical or "", bool(align.wrap_text), int(align.indent or 0), cell.number_format,
                         "total" if sides.bottom.style == "double" else "box" if sides.bottom.style else "", bool(look.u))
                item: dict[str, Any] = {"c": col, "s": styles.setdefault(style, len(styles))}
                if (width := spans.get((row, col), 1)) > 1:
                    item["w"] = width
                if isinstance(value, CellRichText):
                    item["r"] = [[block.text, _colour(block.font.color), block.font.vertAlign == "superscript"] if isinstance(block, TextBlock) else [str(block), "", False] for block in value]
                    item["v"] = str(value)
                elif isinstance(value, str) and cell.data_type == "f":
                    item["f"] = _renumbered(value, numbers)
                elif value is not None:
                    item["v"] = value
                if cell.hyperlink and cell.hyperlink.location:
                    item["l"] = cell.hyperlink.location.rsplit("!", 1)[0].strip("'").replace("''", "'")
                if edit is not None:
                    item["e"] = {"p": edit.path, "k": edit.kind, **({"o": edit.options} if edit.options else {}),
                                 **({"t": edit.raw} if edit.raw != value and not (edit.raw in (None, "") and value is None) else {})}
                cells.append(item)
            rows.append([0 if row in spare else numbers[row], ws.row_dimensions[row].height or 15.0, cells])
        sheets.append({
            "name": ws.title, "key": live.keys.get(ws.title, ""), "blank": ws.title in live.blank,
            "widths": [ws.column_dimensions[get_column_letter(col)].width for col in range(1, ws.max_column + 1)],
            "rows": rows, "heads": live.heads.get(ws.title, []), "parts": live.parts.get(ws.title, []),
        })
    return {"sheets": sheets, "styles": [list(style) for style in styles]}


def _ledger_sheet(wb, rows: list[dict], header, banner: str, main_sheet: str, warnings: list[str]) -> None:
    sheet = PaperSheet(wb.create_sheet("Ledger tie-out"), [16, 34, 16, 16, 16, 16, 14, 14, 34], "Ledger tie-out")
    sheet.title(banner, "Trial balance to general ledger, by account")
    sheet.pairs(header, across=3)
    for text in warnings:
        sheet.note(text, warn=True)
    sheet.gap()
    sheet.pairs([("Purpose", "Show that each balance on the lead sheet is the balance in the general ledger."),
                 ("Lead sheet", Link(f"See {main_sheet}", main_sheet))])
    sheet.gap()
    sheet.table([
        Column("Account"), Column("Account name"), Column("Trial balance", "money", total=True), Column("Ledger opening", "money", total=True),
        Column("Ledger movement", "money", total=True), Column("Ledger closing", "money", total=True), Column("Variance", "money", total=True),
        Column("Status"), Column("Source and explanation"),
    ], [[row.get("accountCode"), row.get("accountName"), row.get("tbBalance"), row.get("glOpening"), row.get("glMovement"), row.get("glClosing"),
         Formula("={Trial balance}-{Ledger closing}"), row.get("status"),
         "; ".join(filter(None, (plain(row.get(key)) for key in ("sourceRef", "source", "disposition", "note", "clearedEvidence", "exceptionId"))))]
        for row in rows], total="Total")


def _misstatement_sheet(wb, eng: dict, summary: dict, header, banner: str, main_sheet: str, warnings: list[str]) -> None:
    sheet = PaperSheet(wb.create_sheet("Misstatements"), [14, 22, 40, 14, 16, 12, 16, 44], "Misstatements")
    sheet.title(banner, "Summary of misstatements for the whole file")
    sheet.pairs(header, across=3)
    for text in warnings:
        sheet.note(text, warn=True)
    sheet.gap()
    sheet.pairs([("Purpose", "Compare all misstatements found with materiality. Items on other sections are included."),
                 ("Lead sheet", Link(f"See {main_sheet}", main_sheet))])
    sheet.gap()
    exceptions = {str(row.get("id")): row for row in eng.get("exceptions") or [] if isinstance(row, dict)}
    journals = {str(row.get("id")): row for row in eng.get("journals") or [] if isinstance(row, dict)}
    body = []
    for item in summary["items"]:
        exc = exceptions.get(str(item.get("id")), {})
        found = plain(exc.get("description") or exc.get("title") or exc.get("actual")) or plain(item.get("description"))
        counted = "Counted with " + str(item.get("linkedExceptionId")) if item.get("deduplicated") else ""
        body.append([item.get("id"), exc.get("section") or "Journal", found if exc else _journal_reason(journals.get(str(item.get("id")), {})) or found, item.get("amount"), humanize(item.get("classification")), item.get("status"),
                     exc.get("assertion") or item.get("assertion"), counted or (exception_outcome(eng, exc) if exc else "-")])
    sheet.table([Column("Ref"), Column("Section"), Column("Description"), Column("Amount", "money"), Column("Classification"), Column("Status"),
                 Column("Assertion"), Column("Note")], body)
    sheet.gap()
    mat = eng.get("materiality") if isinstance(eng.get("materiality"), dict) else {}
    sheet.pairs([
        ("Corrected", summary.get("corrected")), ("Uncorrected, factual", summary.get("uncorrected")),
        ("Projected", summary.get("projected")), ("Uncorrected in all", summary.get("totalUncorrected")),
        ("Overall materiality", to_float(mat.get("om"), None)), ("Uncorrected above it", "Yes" if summary.get("aboveOverallMateriality") else "No"),
        ("Performance materiality", to_float(mat.get("pm"), None)), ("Uncorrected above it", "Yes" if summary.get("abovePerformanceMateriality") else "No"),
        ("Clearly trivial", to_float(mat.get("ct"), None)), ("Uncorrected above it", "Yes" if summary.get("aboveClearlyTrivial") else "No"),
    ], across=2)


def _write_kv_pair(
    ws,
    row: int,
    label_col: int,
    val_start: int,
    val_end: int,
    label: str,
    value: Any,
    *,
    blank: bool = False,
) -> None:
    lbl = ws.cell(row, label_col, label)
    lbl.font = font(True, 9)
    lbl.fill = SUBHEADER_FILL
    lbl.border = BOX
    lbl.alignment = Alignment(vertical="center", wrap_text=True)

    if val_end > val_start:
        ws.merge_cells(start_row=row, start_column=val_start, end_row=row, end_column=val_end)
    val_cell = ws.cell(row, val_start, None if blank else (value if value != "" else None))
    val_cell.font = font(False, 10)
    val_cell.alignment = Alignment(vertical="center", wrap_text=True)
    style_box(ws, row, val_start, val_end, fill=WHITE_FILL, border=BOX)


def _sanitize_client_text(text: Any) -> str:
    cleaned = str(text or "").strip()
    if not cleaned:
        return ""
    for pattern in _INTERNAL_CLAUSE_PATTERNS:
        cleaned = pattern.sub("", cleaned)
    cleaned = re.sub(r"\s*\|\s*(?=\||$)", "", cleaned)
    cleaned = re.sub(r"\s{2,}", " ", cleaned)
    return cleaned.strip(" ;,-|")


def _section_name_map(eng: dict) -> dict[str, str]:
    mapping: dict[str, str] = {}
    for sec in eng.get("sections") or []:
        if not isinstance(sec, dict):
            continue
        code = str(sec.get("code") or "").strip()
        lead = sec.get("leadSheet") if isinstance(sec.get("leadSheet"), dict) else {}
        name = str(lead.get("name") or sec.get("name") or "").strip()
        if code and name:
            mapping[code] = name
    return mapping


def export_client_request_xlsx(eng: dict, out_path: str | Path) -> Path:
    """Export client-safe open requests, confirmations, and pending sample items.

    Strictly strips all internal audit fields: materiality (OM/PM/CT), internal
    risk ratings, fraud notes, internal sample sizing logic, review points, and
    preparer notes.
    """
    eng = eng or {}
    section_names = _section_name_map(eng)

    wb = Workbook()
    ws = wb.active
    ws.title = "Client Request List"
    apply_print_setup(ws, landscape=True)

    max_col = 8  # A..H
    ws.merge_cells(start_row=1, start_column=1, end_row=1, end_column=max_col)
    hdr = ws.cell(1, 1, "CLIENT EVIDENCE & CONFIRMATION REQUEST LIST")
    hdr.font = Font(name=FONT_NAME, bold=True, size=11, color="FFFFFF")
    hdr.alignment = Alignment(vertical="center")
    style_box(ws, 1, 1, max_col, fill=NAVY_FILL, border=BOX)
    ws.row_dimensions[1].height = 24

    client_name = str(eng.get("clientName") or "").strip()
    year_end = str(eng.get("yearEnd") or "").strip()
    _write_kv_pair(ws, 2, 1, 2, 4, "Client", client_name)
    _write_kv_pair(ws, 2, 5, 6, 8, "Financial Year End", year_end)
    ws.row_dimensions[2].height = 20

    _write_kv_pair(
        ws,
        3,
        1,
        2,
        8,
        "Instructions",
        "Please provide the supporting documents listed below and update the Client Response column.",
    )
    ws.row_dimensions[3].height = 22

    headers = (
        "Ref",
        "Section",
        "Item / Document Requested",
        "Period / Date",
        "Owner",
        "Due Date",
        "Status",
        "Client Response",
    )
    header_row = 5
    for col_idx, label in enumerate(headers, start=1):
        c = ws.cell(header_row, col_idx, label)
        c.font = font(True, 10)
        c.fill = HEADER_FILL
        c.border = BOX
        c.alignment = Alignment(vertical="center", wrap_text=True)
    ws.row_dimensions[header_row].height = 22

    rows_out: list[tuple[str, str, str, str, str, str, str, str]] = []

    for req in eng.get("evidenceRequests") or []:
        if not isinstance(req, dict):
            continue
        status = str(req.get("status") or "Open").strip()
        if status.casefold() in {"closed", "received"}:
            continue
        sec_code = str(req.get("section") or "").strip()
        sec_label = f"{sec_code} — {section_names[sec_code]}" if sec_code in section_names else sec_code
        kind = str(req.get("kind") or "Request").strip()
        title = _sanitize_client_text(req.get("title") or "")
        outstanding = req.get("outstandingItems") or []
        if isinstance(outstanding, list) and outstanding:
            clean_items = [_sanitize_client_text(x) for x in outstanding]
            clean_items = [x for x in clean_items if x]
            if clean_items:
                title = f"{title} ({'; '.join(clean_items)})" if title else "; ".join(clean_items)
        if kind.casefold() == "confirmation" and title and "[confirmation]" not in title.casefold():
            title = f"[Confirmation] {title}"

        rows_out.append((
            str(req.get("id") or "").strip(),
            sec_label,
            title,
            _sanitize_client_text(req.get("period") or year_end),
            _sanitize_client_text(req.get("owner") or "Client"),
            str(req.get("dueDate") or "").strip(),
            status,
            _sanitize_client_text(req.get("clientResponse") or ""),
        ))

    for sample in eng.get("samples") or []:
        if not isinstance(sample, dict):
            continue
        result = str(sample.get("result") or "").strip().casefold()
        stage = str(sample.get("stage") or "").strip().casefold()
        ev_ref = str(sample.get("evidenceRef") or "").strip()
        if result in {"verified", "closed", "passed"} or stage in {"closed", "verified"} or ev_ref:
            continue

        sec_code = str(sample.get("section") or "").strip()
        sec_label = f"{sec_code} — {section_names[sec_code]}" if sec_code in section_names else sec_code
        doc_type = _sanitize_client_text(sample.get("docType") or "Supporting Document")
        ref = _sanitize_client_text(sample.get("reference") or "")
        desc = _sanitize_client_text(sample.get("description") or "")
        amt = to_float(sample.get("amount"), None)
        amt_txt = f" | Amount: {amt:,.2f}" if amt is not None else ""
        item_desc = f"{doc_type}: {ref} — {desc}".strip(" :—") + amt_txt

        rows_out.append((
            str(sample.get("sampleId") or "").strip(),
            sec_label,
            _sanitize_client_text(item_desc),
            _sanitize_client_text(sample.get("date") or year_end),
            _sanitize_client_text(sample.get("clientOwner") or "Client"),
            str(sample.get("dueDate") or "").strip(),
            "Open",
            "",
        ))

    data_start = header_row + 1
    r = data_start
    if not rows_out:
        rows_out.append(("", "", "No open client requests at export date.", year_end, "", "", "Closed", ""))

    for row_tuple in rows_out:
        for col_idx, val in enumerate(row_tuple, start=1):
            c = ws.cell(r, col_idx, val or None)
            c.font = font(False, 10)
            c.border = BOX
            c.alignment = Alignment(vertical="center", wrap_text=True)
        ws.row_dimensions[r].height = 22
        r += 1
    data_end = r - 1

    # Summary formula row
    ws.cell(r, 1, "Total Items").font = font(True, 10)
    cnt = ws.cell(r, 3, f"=COUNTA(A{data_start}:A{data_end})")
    cnt.font = font(True, 10)
    cnt.alignment = Alignment(horizontal="left", vertical="center")
    style_box(ws, r, 1, max_col, fill=TOTAL_FILL, border=TOTAL_BORDER)
    ws.row_dimensions[r].height = 20

    widths = {
        "A": 15, "B": 22, "C": 44, "D": 15, "E": 18, "F": 14, "G": 14, "H": 30,
    }
    for col_letter, width in widths.items():
        ws.column_dimensions[col_letter].width = width

    out = Path(out_path)
    out.parent.mkdir(parents=True, exist_ok=True)
    wb.save(out)
    return out


def _is_total_label(value: Any) -> bool:
    if not isinstance(value, str):
        return False
    text = value.strip().casefold()
    if not text:
        return False
    return (
        text == "total"
        or text.startswith("total ")
        or text.startswith("subtotal")
        or text.startswith("grand total")
        or text.startswith("balance per lead sheet")
    )


def _cell_has_error(value: Any) -> bool:
    if not isinstance(value, str):
        return False
    upper = value.upper()
    return any(err in upper for err in EXCEL_ERRORS)


def _check_balanced_parens(formula: str) -> bool:
    depth = 0
    in_quotes = False
    for ch in formula:
        if ch == '"':
            in_quotes = not in_quotes
        elif not in_quotes:
            if ch == "(":
                depth += 1
            elif ch == ")":
                depth -= 1
                if depth < 0:
                    return False
    return depth == 0 and not in_quotes


def verify_workbook_casts(xlsx_path: str | Path) -> dict:
    """Inspect formulas, total rows, and numeric cast consistency across sheets."""
    path = Path(xlsx_path)
    wb_f = load_workbook(path, data_only=False)
    wb_v = load_workbook(path, data_only=True)

    issues: list[str] = []
    # A column heading such as "Total", or a label beside one value, isn't a total row.
    label_fills = {HEADER_FILL.fgColor.rgb, SUBHEADER_FILL.fgColor.rgb}
    formula_count = 0
    sum_formula_count = 0
    total_rows_checked = 0

    try:
        for sheet_name in wb_f.sheetnames:
            ws_f = wb_f[sheet_name]
            ws_v = wb_v[sheet_name]

            for r in range(1, ws_f.max_row + 1):
                row_vals = [ws_f.cell(r, c).value for c in range(1, ws_f.max_column + 1)]
                # A label beside a single value, or a row printed as the preparer typed it, isn't a total this workbook adds up.
                has_total_lbl = any(
                    _is_total_label(v) and ws_f.cell(r, c).fill.fgColor.rgb not in label_fills
                    and not (ws_f.cell(r, c).font.name == FONT_NAME and not ws_f.cell(r, c).font.bold)
                    for c, v in enumerate(row_vals[:4], start=1))
                row_formulas = 0
                row_numeric_literals: list[tuple[int, float]] = []

                for c in range(1, ws_f.max_column + 1):
                    coord = f"{get_column_letter(c)}{r}"
                    val_f = ws_f.cell(r, c).value
                    val_v = ws_v.cell(r, c).value

                    if _cell_has_error(val_f) or _cell_has_error(val_v):
                        issues.append(f"{sheet_name}!{coord}: Excel error token detected ({val_v or val_f}).")

                    if isinstance(val_f, str) and val_f.startswith("="):
                        formula_count += 1
                        row_formulas += 1
                        if len(val_f.strip()) <= 1:
                            issues.append(f"{sheet_name}!{coord}: Empty formula.")
                        elif not _check_balanced_parens(val_f):
                            issues.append(f"{sheet_name}!{coord}: Unbalanced parentheses in formula {val_f!r}.")

                        sum_match = _SUM_RANGE_RE.match(val_f.strip())
                        if sum_match:
                            sum_formula_count += 1
                            c1, r1_s, c2, r2_s = sum_match.groups()
                            col_start = column_index_from_string(c1)
                            col_end = column_index_from_string(c2)
                            row_start, row_end = int(r1_s), int(r2_s)
                            if row_start > row_end or col_start > col_end:
                                issues.append(f"{sheet_name}!{coord}: Inverted SUM range in {val_f!r}.")
                            else:
                                expected_sum = 0.0
                                can_compute = True
                                for rr in range(row_start, row_end + 1):
                                    for cc in range(col_start, col_end + 1):
                                        cell_f = ws_f.cell(rr, cc).value
                                        cell_v = ws_v.cell(rr, cc).value
                                        if isinstance(cell_f, str) and cell_f.startswith("="):
                                            if isinstance(cell_v, (int, float)) and not isinstance(cell_v, bool):
                                                expected_sum += float(cell_v)
                                            else:
                                                can_compute = False
                                        elif isinstance(cell_f, (int, float)) and not isinstance(cell_f, bool):
                                            expected_sum += float(cell_f)
                                if can_compute and isinstance(val_v, (int, float)) and not isinstance(val_v, bool):
                                    if abs(float(val_v) - expected_sum) > 0.01:
                                        issues.append(
                                            f"{sheet_name}!{coord}: Cached SUM {val_v} disagrees with range sum {expected_sum:.2f}."
                                        )
                    elif isinstance(val_f, (int, float)) and not isinstance(val_f, bool):
                        row_numeric_literals.append((c, float(val_f)))

                if has_total_lbl:
                    total_rows_checked += 1
                    for c_idx, num_val in row_numeric_literals:
                        # If a column above the total row contains numeric/formula data, total row must use a formula.
                        above_has_numeric = any(
                            isinstance(ws_f.cell(rr, c_idx).value, (int, float))
                            or (isinstance(ws_f.cell(rr, c_idx).value, str) and ws_f.cell(rr, c_idx).value.startswith("="))
                            for rr in range(max(1, r - 25), r)
                        )
                        if above_has_numeric or row_formulas == 0:
                            coord = f"{get_column_letter(c_idx)}{r}"
                            issues.append(
                                f"{sheet_name}!{coord}: Hardcoded literal {num_val} in total row where Excel formula is expected."
                            )

                    if row_formulas == 0 and not row_numeric_literals:
                        issues.append(f"{sheet_name}!row {r}: Total row has no Excel formula.")
    finally:
        wb_f.close()
        wb_v.close()

    return {
        "ok": len(issues) == 0,
        "issues": issues,
        "formulaCount": formula_count,
        "sumFormulaCount": sum_formula_count,
        "totalRowsChecked": total_rows_checked,
    }


def stale_name_patterns(allowed_client_name: str = "", forbidden_terms: list[str] | tuple[str, ...] | None = None) -> list[tuple[str, re.Pattern]]:
    """The names of other clients that must not appear in this client's documents."""
    allowed_cf = str(allowed_client_name or "").strip().casefold()

    terms: list[str] = []
    seen_cf: set[str] = set()
    for term in DEFAULT_STALE_TERMS:
        t_clean = term.strip()
        if not t_clean:
            continue
        t_cf = t_clean.casefold()
        # Skip terms explicitly matching the current allowed client name.
        if allowed_cf and re.search(rf"(?<![A-Za-z0-9]){re.escape(t_cf)}(?![A-Za-z0-9])", allowed_cf):
            continue
        if t_cf not in seen_cf:
            seen_cf.add(t_cf)
            terms.append(t_clean)

    if forbidden_terms:
        for term in forbidden_terms:
            t_clean = str(term or "").strip()
            if t_clean and t_clean.casefold() not in seen_cf:
                seen_cf.add(t_clean.casefold())
                terms.append(t_clean)

    return [
        (term, re.compile(rf"(?<![A-Za-z0-9]){re.escape(term)}(?![A-Za-z0-9])", re.IGNORECASE))
        for term in terms
    ]


def scan_workbook_stale_names(
    xlsx_path: str | Path,
    allowed_client_name: str = "",
    forbidden_terms: list[str] | tuple[str, ...] | None = None,
) -> dict:
    """Scan every cell across all sheets for configured prior-client or forbidden terms."""
    patterns = stale_name_patterns(allowed_client_name, forbidden_terms)
    hits: list[dict[str, str]] = []
    wb = load_workbook(Path(xlsx_path), data_only=False, rich_text=True)
    try:
        for sheet_name in wb.sheetnames:
            for term, pat in patterns:
                if pat.search(sheet_name):
                    hits.append({
                        "sheet": sheet_name,
                        "cell": "<SHEET_TITLE>",
                        "term": term,
                        "value": sheet_name,
                    })
            ws = wb[sheet_name]
            for row in ws.iter_rows():
                for cell in row:
                    if cell.value is None:
                        continue
                    text = str(cell.value)
                    if not text.strip():
                        continue
                    for term, pat in patterns:
                        if pat.search(text):
                            hits.append({
                                "sheet": sheet_name,
                                "cell": cell.coordinate,
                                "term": term,
                                "value": text[:120],
                            })
    finally:
        wb.close()

    return {
        "ok": len(hits) == 0,
        "hits": hits,
    }
