"""Standard Excel working-paper & client-request exports for External Auditor Framework.

Self-contained module built on openpyxl and local xlstyle.py with no external
dependency on audit-skills and no hardcoded client figures or names.
"""
from __future__ import annotations

from pathlib import Path
import re
from typing import Any

from openpyxl import Workbook, load_workbook
from openpyxl.cell.rich_text import CellRichText, InlineFont, TextBlock
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from openpyxl.utils import column_index_from_string, get_column_letter

try:
    from .amounts import parse_typed_amount
    from .xlstyle import BOX, FONT_NAME, HEADER_FILL, NUM, font
except ImportError:  # pragma: no cover - direct engine-dir import
    from amounts import parse_typed_amount
    from xlstyle import BOX, FONT_NAME, HEADER_FILL, NUM, font


GREEN_HEX = "008000"
RED_HEX = "FF0000"
BLUE_HEX = "0070C0"
NAVY_HEX = "1D2330"
SUBHEADER_HEX = "EDF2F7"
SECTION_BANNER_HEX = "E2E8F0"
TOTAL_FILL_HEX = "F7FAFC"
LUCIDA_FONT = "Lucida Handwriting"

NAVY_FILL = PatternFill("solid", fgColor=NAVY_HEX)
SUBHEADER_FILL = PatternFill("solid", fgColor=SUBHEADER_HEX)
SECTION_BANNER_FILL = PatternFill("solid", fgColor=SECTION_BANNER_HEX)
TOTAL_FILL = PatternFill("solid", fgColor=TOTAL_FILL_HEX)
WHITE_FILL = PatternFill("solid", fgColor="FFFFFF")

_THIN = Side(style="thin", color="808080")
_DARK_TOP = Side(style="thin", color="1D2330")
_DOUBLE_BOTTOM = Side(style="double", color="1D2330")
TOTAL_BORDER = Border(top=_DARK_TOP, bottom=_DOUBLE_BOTTOM, left=_THIN, right=_THIN)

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

_TICK_PREFIX_RE = re.compile(r"^([VBO])\^([A-Za-z0-9_./-]+)$")
_SUM_RANGE_RE = re.compile(
    r"^=SUM\(\s*\$?([A-Za-z]{1,3})\$?(\d+)\s*:\s*\$?([A-Za-z]{1,3})\$?(\d+)\s*\)$",
    re.IGNORECASE,
)


def _inline_green(size: int = 10, *, superscript: bool = False) -> InlineFont:
    return InlineFont(
        rFont=FONT_NAME,
        sz=size,
        b=True,
        color=GREEN_HEX,
        vertAlign="superscript" if superscript else None,
    )


def _inline_red(size: int = 10) -> InlineFont:
    return InlineFont(rFont=FONT_NAME, sz=size, b=True, color=RED_HEX)


def _inline_immaterial(size: int = 10) -> InlineFont:
    return InlineFont(rFont=LUCIDA_FONT, sz=size, b=False, color=BLUE_HEX)


def write_tick(
    cell,
    tick: str,
    cross_ref: str = "",
    *,
    font_size: int = 10,
) -> CellRichText | None:
    """Write a standard formatted audit tickmark and optional red cross-reference.

    - ``V``, ``B``, ``O`` prefixes with ``^SUFFIX`` render the prefix in bold
      green Arial ``#008000`` and the suffix superscripted in bold green Arial.
    - ``^``, ``^CC``, and ``®`` render non-superscripted in green ``#008000``.
    - ``m`` (immaterial) renders in Lucida Handwriting blue ``#0070C0``.
    - ``cross_ref`` renders in red ``#FF0000`` in the same cell.
    """
    raw_tick = str(tick or "").strip()
    raw_ref = str(cross_ref or "").strip()
    if not raw_tick and not raw_ref:
        cell.value = None
        return None

    blocks: list[TextBlock] = []
    if raw_tick:
        tokens = raw_tick.split()
        for idx, token in enumerate(tokens):
            if idx > 0:
                blocks.append(TextBlock(_inline_green(font_size), " "))
            if token == "m":
                blocks.append(TextBlock(_inline_immaterial(font_size), "m"))
            elif token in {"^", "^CC", "®"}:
                blocks.append(TextBlock(_inline_green(font_size), token))
            else:
                match = _TICK_PREFIX_RE.match(token)
                if match:
                    prefix, suffix = match.groups()
                    blocks.append(TextBlock(_inline_green(font_size), prefix))
                    blocks.append(TextBlock(_inline_green(font_size, superscript=True), suffix))
                else:
                    blocks.append(TextBlock(_inline_green(font_size), token))

    if raw_ref:
        if blocks:
            blocks.append(TextBlock(_inline_red(font_size), f" {raw_ref}"))
        else:
            blocks.append(TextBlock(_inline_red(font_size), raw_ref))

    rich = CellRichText(*blocks)
    cell.value = rich
    cell.alignment = Alignment(horizontal="center", vertical="center", wrap_text=True)
    return rich


def _apply_print_setup(ws, *, landscape: bool = True) -> None:
    ws.views.sheetView[0].showGridLines = True
    ws.page_setup.orientation = ws.ORIENTATION_LANDSCAPE if landscape else ws.ORIENTATION_PORTRAIT
    ws.page_setup.paperSize = ws.PAPERSIZE_A4
    ws.sheet_properties.pageSetUpPr.fitToPage = True
    ws.page_setup.fitToWidth = 1
    ws.page_setup.fitToHeight = 0


def _to_float(value: Any, default: float | None = 0.0) -> float | None:
    if value is None or (isinstance(value, str) and not value.strip()):
        return default
    if isinstance(value, bool):
        return default
    try:
        return float(parse_typed_amount(value))
    except (TypeError, ValueError):
        return default


def _format_money_text(value: Any) -> str:
    num = _to_float(value, default=None)
    if num is None:
        return "Not set"
    return f"{num:,.2f}"


def _find_section(eng: dict, section_code: str) -> dict:
    target = str(section_code or "").strip()
    for sec in eng.get("sections") or []:
        if isinstance(sec, dict) and str(sec.get("code") or "").strip() == target:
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
        f"{status_label}: OM {_format_money_text(mat.get('om'))} | "
        f"PM {_format_money_text(mat.get('pm'))} | "
        f"CT {_format_money_text(mat.get('ct'))}{suffix}"
    )


def _style_box(ws, row: int, start_col: int, end_col: int, *, fill=None, border=BOX, font_obj=None) -> None:
    for col in range(start_col, end_col + 1):
        c = ws.cell(row, col)
        c.border = border
        if fill is not None:
            c.fill = fill
        if font_obj is not None:
            c.font = font_obj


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
    _style_box(ws, row, val_start, val_end, fill=WHITE_FILL, border=BOX)


def _write_section_banner(ws, row: int, title: str, max_col: int) -> None:
    ws.merge_cells(start_row=row, start_column=1, end_row=row, end_column=max_col)
    c = ws.cell(row, 1, title)
    c.font = Font(name=FONT_NAME, bold=True, size=10, color=NAVY_HEX)
    c.alignment = Alignment(vertical="center")
    _style_box(ws, row, 1, max_col, fill=SECTION_BANNER_FILL, border=BOX)
    ws.row_dimensions[row].height = 20


def _build_legends_sheet(wb: Workbook, firm_name: str = "") -> None:
    ws = wb.create_sheet("Legends")
    _apply_print_setup(ws, landscape=True)

    ws.merge_cells("A1:E1")
    legend_prefix = f"{firm_name.strip().upper()} — " if firm_name and firm_name.strip() else ""
    title = ws.cell(1, 1, f"{legend_prefix}WORKING PAPER TICKMARK & STATUS LEGENDS")
    title.font = Font(name=FONT_NAME, bold=True, size=11, color="FFFFFF")
    title.alignment = Alignment(vertical="center")
    _style_box(ws, 1, 1, 5, fill=NAVY_FILL, border=BOX)
    ws.row_dimensions[1].height = 24

    headers = ("Tickmark", "Notation", "Meaning / Audit Evidence Standard", "Colour & Font", "Example Note / Cross-Ref")
    for idx, label in enumerate(headers, start=1):
        c = ws.cell(3, idx, label)
        c.font = font(True, 10)
        c.fill = HEADER_FILL
        c.border = BOX
        c.alignment = Alignment(vertical="center", wrap_text=True)
    ws.row_dimensions[3].height = 22

    legend_rows = [
        ("B^TB", "B^TB", "Agreed to current-year Trial Balance", "Bold Green Arial (#008000), superscript suffix", ""),
        ("B^PYTB", "B^PYTB", "Agreed to prior-year Trial Balance", "Bold Green Arial (#008000), superscript suffix", ""),
        ("B^AFS", "B^AFS", "Agreed to Annual Financial Statements", "Bold Green Arial (#008000), superscript suffix", ""),
        ("V^CINV", "V^CINV", "Vouched to supplier / client invoice", "Bold Green Arial (#008000), superscript suffix", "Note 1"),
        ("O^REC", "O^...", "Observed / obtained third-party record or confirmation (e.g. O^REC, O^BANK)", "Bold Green Arial (#008000), superscript suffix", ""),
        ("^", "^", "Cast / footed vertically (column total verified)", "Bold Green Arial (#008000), non-superscripted", ""),
        ("^CC", "^CC", "Cross-cast horizontally (row totals reconciled)", "Bold Green Arial (#008000), non-superscripted", ""),
        ("®", "®", "Recalculated / recomputed independently", "Bold Green Arial (#008000), non-superscripted", ""),
        ("m", "m", "Immaterial (below clearly trivial threshold; no further work)", "Lucida Handwriting Blue (#0070C0)", ""),
    ]

    r = 4
    for tick_val, notation, meaning, style_desc, xref in legend_rows:
        t_cell = ws.cell(r, 1)
        write_tick(t_cell, tick_val, cross_ref=xref)
        t_cell.border = BOX

        for col_idx, val in ((2, notation), (3, meaning), (4, style_desc), (5, xref or "-")):
            c = ws.cell(r, col_idx, val)
            c.font = font(False, 10)
            c.border = BOX
            c.alignment = Alignment(vertical="center", wrap_text=True)
        if xref:
            ws.cell(r, 5).font = Font(name=FONT_NAME, bold=True, size=10, color=RED_HEX)
        ws.row_dimensions[r].height = 20
        r += 1

    r += 1
    ws.merge_cells(start_row=r, start_column=1, end_row=r, end_column=5)
    ws.cell(r, 1, "STATUS & ADJUSTMENT CLASSIFICATION KEY").font = Font(name=FONT_NAME, bold=True, size=10, color=NAVY_HEX)
    _style_box(ws, r, 1, 5, fill=SECTION_BANNER_FILL, border=BOX)
    r += 1

    for idx, label in enumerate(("Code / Status", "Category", "Definition", "Reporting / Treatment", "Notes"), start=1):
        c = ws.cell(r, idx, label)
        c.font = font(True, 10)
        c.fill = HEADER_FILL
        c.border = BOX
        c.alignment = Alignment(vertical="center")
    r += 1

    status_rows = [
        ("Not started", "Work Status", "Procedure or sample item not yet started", "Open workpaper item", "-"),
        ("In progress", "Work Status", "Work underway; awaiting completion or evidence", "Open workpaper item", "-"),
        ("Tested", "Work Status", "Audit testing performed and documented", "Ready for first review", "-"),
        ("Verified", "Work Status", "Verified to supporting evidence with no exceptions", "Complete", "-"),
        ("Exception", "Work Status", "Discrepancy identified; logged to Exceptions register", "Requires resolution", "-"),
        ("N/A", "Work Status", "Not applicable to this engagement or section", "Document rationale", "-"),
        ("OVR", "Adjustment Type", "Over / Immaterial difference (< clearly trivial)", "Non-adjusting; summary only", "Below CT"),
        ("RCL", "Adjustment Type", "Reclassification within the same statement only", "Never P&L to BS", "Same-statement"),
        ("AUD", "Adjustment Type", "Audit adjustment (material or cross-statement)", "Post to AFS / Misstatement summary", "Material / Cross-statement"),
    ]
    for row_vals in status_rows:
        for idx, val in enumerate(row_vals, start=1):
            c = ws.cell(r, idx, val)
            c.font = font(idx == 1, 10)
            c.border = BOX
            c.alignment = Alignment(vertical="center", wrap_text=True)
        ws.row_dimensions[r].height = 19
        r += 1

    for col_letter, width in (("A", 16), ("B", 18), ("C", 46), ("D", 38), ("E", 22)):
        ws.column_dimensions[col_letter].width = width


def _resolve_testing_rows(eng: dict, section_code: str, section: dict, *, template_mode: bool) -> list[dict]:
    if template_mode:
        return []
    code = str(section_code or "").strip()
    captures = (section.get("leadSheet") or {}).get("testingRows")
    captures = captures if isinstance(captures, dict) else {}
    rows: list[dict] = []
    for sample in eng.get("samples") or []:
        if not isinstance(sample, dict):
            continue
        if str(sample.get("section") or "").strip() == code:
            sample_key = str(sample.get("sampleId") or sample.get("reference") or "")
            capture = captures.get(sample_key)
            captured = isinstance(capture, dict)
            capture = capture if captured else {}
            document = capture.get("doc") if captured else sample.get("doc")
            doc = document if isinstance(document, dict) else {}
            work = sample.get("work") if isinstance(sample.get("work"), dict) else {}
            excs = sample.get("exceptions") or []
            evidence_ref = capture.get("evidenceRef", doc.get("evidenceRef", sample.get("evidenceRef")))
            refs = (doc.get("docNumber"), evidence_ref or doc.get("ref") or doc.get("docRef"))
            ledger_amount = _to_float(sample.get("amount"), None)
            if captured:
                incl_val = _to_float(doc.get("incl"), None)
                excl_val = _to_float(doc.get("excl"), None)
                raw_val = _to_float(doc.get("amount"), None)
                if excl_val is not None and ledger_amount is not None and abs(excl_val - ledger_amount) <= 0.005:
                    doc_amount = excl_val
                elif incl_val is not None:
                    doc_amount = incl_val
                elif excl_val is not None:
                    doc_amount = excl_val
                else:
                    doc_amount = raw_val
            else:
                doc_amount = _to_float(doc.get("amount"), None)
            doc_tick = capture.get("docTick", "") if captured else work.get("tick", "")
            result = capture.get("result", sample.get("result"))
            notes = capture.get("notes", "") if captured else work.get("notes", "")
            exception_ref = capture.get("exceptionRef", "") if captured else (
                ", ".join(str(x) for x in excs) if isinstance(excs, list) else str(excs)
            )
            rows.append({
                "id": sample.get("sampleId") or "",
                "accountRef": sample.get("reference") or sample.get("sourceRow") or "",
                "date": sample.get("date") or "",
                "description": sample.get("description") or "",
                "ledgerAmount": ledger_amount,
                "ledgerTick": work.get("ledgerTick") or "",
                "docRef": " / ".join(dict.fromkeys(str(ref) for ref in refs if ref)),
                "docDate": doc.get("date") or "",
                "docAmount": doc_amount,
                "docTick": doc_tick if doc_amount is not None and doc.get("date") else "",
                "workDone": " — ".join(str(part) for part in (result or sample.get("stage"), notes) if part),
                "exceptionRef": exception_ref,
            })
    for extra in section.get("testingRows") or []:
        if isinstance(extra, dict):
            rows.append({
                "id": extra.get("id") or "",
                "accountRef": extra.get("accountRef") or "",
                "date": extra.get("date") or "",
                "description": extra.get("description") or "",
                "ledgerAmount": _to_float(extra.get("ledgerAmount"), None),
                "ledgerTick": extra.get("ledgerTick") or "",
                "docRef": extra.get("docRef") or "",
                "docDate": extra.get("docDate") or "",
                "docAmount": _to_float(extra.get("docAmount"), None),
                "docTick": extra.get("docTick") or "",
                "workDone": extra.get("workDone") or "",
                "exceptionRef": extra.get("exceptionRef") or "",
            })
    return rows


def export_working_paper_xlsx(
    eng: dict,
    section_code: str,
    out_path: str | Path,
    *,
    template_mode: bool = False,
    firm_name: str = "",
) -> Path:
    """Export an editable, formula-driven audit working-paper workbook."""
    eng = eng or {}
    code = str(section_code or "").strip() or "WP"
    section = _find_section(eng, code)
    lead_sheet = section.get("leadSheet") if isinstance(section.get("leadSheet"), dict) else {}

    section_name = str(
        lead_sheet.get("name")
        or section.get("name")
        or f"Section {code}"
    ).strip()
    wp_title = f"Working Paper — {section_name}"
    item_tested = str(
        section.get("itemTested")
        or lead_sheet.get("name")
        or section_name
    ).strip()

    wb = Workbook()
    ws = wb.active
    sheet_code = re.sub(r"[\[\]\*\?:/\\]", "-", code)[:24]
    ws.title = f"WP {sheet_code}".strip()[:31]
    _apply_print_setup(ws, landscape=True)

    max_col = 13  # A..M

    # --- Top Header Block ---
    ws.merge_cells(start_row=1, start_column=1, end_row=1, end_column=8)
    ws.merge_cells(start_row=1, start_column=9, end_row=1, end_column=max_col)
    eff_firm = str(firm_name or eng.get("firmName") or "").strip()
    banner = f"{eff_firm.upper()} — AUDIT WORKING PAPER" if eff_firm else "AUDIT WORKING PAPER"
    hdr_left = ws.cell(1, 1, banner)
    hdr_left.font = Font(name=FONT_NAME, bold=True, size=11, color="FFFFFF")
    hdr_left.alignment = Alignment(vertical="center")
    hdr_right = ws.cell(1, 9, f"{wp_title} | Ref: {code}")
    hdr_right.font = Font(name=FONT_NAME, bold=True, size=10, color="FFFFFF")
    hdr_right.alignment = Alignment(horizontal="right", vertical="center")
    _style_box(ws, 1, 1, max_col, fill=NAVY_FILL, border=BOX)
    ws.row_dimensions[1].height = 24

    client_name = "" if template_mode else str(eng.get("clientName") or "").strip()
    year_end = "" if template_mode else str(lead_sheet.get("yearEnd") or eng.get("yearEnd") or "").strip()
    framework = str(eng.get("framework") or "IFRS for SMEs").strip()
    prepared_by = "" if template_mode else str(section.get("preparedBy") or eng.get("preparedBy") or "").strip()
    performed_by = "" if template_mode else str(section.get("performedBy") or prepared_by).strip()

    # Review cells MUST ALWAYS remain blank.
    _write_kv_pair(ws, 2, 1, 2, 4, "Client Name", client_name, blank=template_mode)
    _write_kv_pair(ws, 2, 5, 6, 7, "Year End", year_end, blank=template_mode)
    _write_kv_pair(ws, 2, 8, 9, 10, "Prepared by", prepared_by, blank=template_mode)
    _write_kv_pair(ws, 2, 11, 12, 13, "First review", None, blank=True)
    ws.row_dimensions[2].height = 20

    _write_kv_pair(ws, 3, 1, 2, 4, "Section Ref & Name", f"{code} — {section_name}")
    _write_kv_pair(ws, 3, 5, 6, 7, "Framework", framework)
    _write_kv_pair(ws, 3, 8, 9, 10, "Performed by", performed_by, blank=template_mode)
    _write_kv_pair(ws, 3, 11, 12, 13, "Final review", None, blank=True)
    ws.row_dimensions[3].height = 20

    _write_kv_pair(ws, 4, 1, 2, 7, "Item Tested", item_tested)
    _write_kv_pair(ws, 4, 8, 9, 13, "WP Reference", code)
    ws.row_dimensions[4].height = 20

    _write_kv_pair(ws, 5, 1, 2, 13, "Materiality", _materiality_note(eng, template_mode=template_mode))
    ws.row_dimensions[5].height = 20

    # --- Objective, Audit Risk, Assertions ---
    r = 7
    _write_section_banner(ws, r, "1. AUDIT OBJECTIVE, RISK & ASSERTIONS", max_col)
    r += 1

    default_obj = f"Obtain sufficient appropriate audit evidence over {section_name} ({code}) under {framework}."
    objective = default_obj if template_mode else str(section.get("objective") or default_obj).strip()

    risks_list = []
    if not template_mode:
        for rk in (eng.get("planning") or {}).get("risks") or []:
            if isinstance(rk, dict) and str(rk.get("section") or "").strip() == code:
                desc = str(rk.get("description") or "").strip()
                resp = str(rk.get("response") or "").strip()
                if desc:
                    risks_list.append(f"{desc} (Response: {resp})" if resp else desc)
    audit_risk = "" if template_mode else ("; ".join(risks_list) if risks_list else str(section.get("auditRisk") or "No specific section risk noted."))

    assertions = ", ".join(str(a).strip() for a in (section.get("assertions") or []) if str(a).strip())
    if not assertions:
        assertions = "Occurrence / Existence, Completeness, Accuracy / Valuation, Cut-off, Classification"

    _write_kv_pair(ws, r, 1, 2, 13, "Objective", objective)
    ws.row_dimensions[r].height = 22
    r += 1
    _write_kv_pair(ws, r, 1, 2, 13, "Audit Risk", audit_risk, blank=template_mode)
    ws.row_dimensions[r].height = 24
    r += 1
    _write_kv_pair(ws, r, 1, 2, 13, "Assertions", assertions)
    ws.row_dimensions[r].height = 20

    # --- Lead Sheet Summary ---
    r += 2
    _write_section_banner(ws, r, "2. LEAD SHEET / TRIAL BALANCE TIE-OUT", max_col)
    r += 1

    ls_headers = (
        "Account Code", "Account Name", "CY Balance", "Tick",
        "PY Balance", "Tick", "Movement (CY-PY)", "Movement %", "Recon / Source",
    )
    for col_idx, label in enumerate(ls_headers, start=1):
        c = ws.cell(r, col_idx, label)
        c.font = font(True, 9)
        c.fill = HEADER_FILL
        c.border = BOX
        c.alignment = Alignment(horizontal="right" if col_idx in (3, 5, 7, 8) else "left", vertical="center", wrap_text=True)
    ws.row_dimensions[r].height = 22
    r += 1

    ls_accounts = [] if template_mode else list(lead_sheet.get("accounts") or [])
    if not ls_accounts and not template_mode:
        for recon in eng.get("tbRecons") or []:
            if isinstance(recon, dict) and str(recon.get("section") or "").strip() == code:
                ls_accounts.append({
                    "code": recon.get("accountCode") or "",
                    "name": recon.get("accountName") or "",
                    "cy": recon.get("tbBalance"),
                    "py": recon.get("pyBalance"),
                    "status": recon.get("status") or recon.get("sourceRef") or "",
                })
    if not ls_accounts:
        ls_accounts = [{"code": "", "name": "", "cy": None, "py": None, "status": ""} for _ in range(2)]

    ls_start = r
    for acct in ls_accounts:
        ws.cell(r, 1, acct.get("code") or None).font = font(False, 10)
        ws.cell(r, 2, acct.get("name") or None).font = font(False, 10)

        cy_val = _to_float(acct.get("cy"), None)
        cy_cell = ws.cell(r, 3, cy_val)
        cy_cell.font = font(False, 10)
        cy_cell.number_format = NUM
        cy_cell.alignment = Alignment(horizontal="right", vertical="center")
        if cy_val is not None:
            write_tick(ws.cell(r, 4), "B^TB")

        py_val = _to_float(acct.get("py"), None)
        py_cell = ws.cell(r, 5, py_val)
        py_cell.font = font(False, 10)
        py_cell.number_format = NUM
        py_cell.alignment = Alignment(horizontal="right", vertical="center")
        if py_val is not None:
            write_tick(ws.cell(r, 6), "B^PYTB")

        mov_cell = ws.cell(r, 7, f"=IFERROR(C{r}-E{r},0)")
        mov_cell.font = font(False, 10)
        mov_cell.number_format = NUM
        mov_cell.alignment = Alignment(horizontal="right", vertical="center")

        pct_cell = ws.cell(r, 8, f"=IFERROR((C{r}-E{r})/E{r},0)")
        pct_cell.font = font(False, 10)
        pct_cell.number_format = "0.0%"
        pct_cell.alignment = Alignment(horizontal="right", vertical="center")

        source_note = str(acct.get("status") or "").strip()
        if acct.get("adjustmentRefs"):
            carried = (f"TB {_format_money_text(acct.get('unadjusted'))}, adjusted {_format_money_text(acct.get('adjustments'))}"
                       f" by {', '.join(map(str, acct['adjustmentRefs']))}")
            source_note = f"{source_note}; {carried}" if source_note else carried
        ws.cell(r, 9, source_note or None).font = font(False, 10)
        _style_box(ws, r, 1, 9, border=BOX)
        ws.row_dimensions[r].height = 19
        r += 1
    ls_end = r - 1

    ls_total_row = r
    ws.cell(r, 1, "Total Lead Sheet").font = font(True, 10)
    c_tot = ws.cell(r, 3, f"=SUM(C{ls_start}:C{ls_end})")
    c_tot.number_format = NUM
    c_tot.alignment = Alignment(horizontal="right", vertical="center")
    write_tick(ws.cell(r, 4), "^")

    e_tot = ws.cell(r, 5, f"=SUM(E{ls_start}:E{ls_end})")
    e_tot.number_format = NUM
    e_tot.alignment = Alignment(horizontal="right", vertical="center")
    write_tick(ws.cell(r, 6), "^")

    g_tot = ws.cell(r, 7, f"=SUM(G{ls_start}:G{ls_end})")
    g_tot.number_format = NUM
    g_tot.alignment = Alignment(horizontal="right", vertical="center")

    h_tot = ws.cell(r, 8, f"=IFERROR((C{ls_total_row}-E{ls_total_row})/E{ls_total_row},0)")
    h_tot.number_format = "0.0%"
    h_tot.alignment = Alignment(horizontal="right", vertical="center")

    _style_box(ws, r, 1, 9, fill=TOTAL_FILL, border=TOTAL_BORDER)
    for idx in (1, 3, 5, 7, 8):
        ws.cell(r, idx).font = font(True, 10)
    ws.row_dimensions[r].height = 20

    # --- Sample Size Grid ---
    r += 2
    _write_section_banner(ws, r, "3. SAMPLE SIZE & SELECTION GRID", max_col)
    r += 1

    sample_headers = (
        "Population (N)", "Sample Size (n)", "Key Items", "Exclusions",
        "Residual Pop.", "Residual Method", "Start / Seed", "Interval",
    )
    for col_idx, label in enumerate(sample_headers, start=1):
        c = ws.cell(r, col_idx, label)
        c.font = font(True, 9)
        c.fill = HEADER_FILL
        c.border = BOX
        c.alignment = Alignment(horizontal="center", vertical="center", wrap_text=True)
    ws.row_dimensions[r].height = 22
    r += 1

    testing_rows = _resolve_testing_rows(eng, code, section, template_mode=template_mode)
    sampling_meta = section.get("sampling") if isinstance(section.get("sampling"), dict) else {}
    if template_mode:
        pop_n = None
        samp_n = None
        key_items = None
        exclusions = None
        residual_method = "Systematic / Count-based"
        start_seed = None
    else:
        pop_n = _to_float(sampling_meta.get("populationCount"), float(len(testing_rows)) if testing_rows else 0.0)
        samp_n = _to_float(sampling_meta.get("sampleSize"), float(len(testing_rows)) if testing_rows else 0.0)
        key_items = _to_float(sampling_meta.get("keyItems"), 0.0)
        exclusions = _to_float(sampling_meta.get("exclusions"), 0.0)
        residual_method = str(sampling_meta.get("residualMethod") or "Systematic (sorted by amount)").strip()
        start_seed = str(sampling_meta.get("startSeed") or "1").strip()

    ws.cell(r, 1, pop_n).number_format = "#,##0"
    ws.cell(r, 2, samp_n).number_format = "#,##0"
    ws.cell(r, 3, key_items).number_format = "#,##0"
    ws.cell(r, 4, exclusions).number_format = "#,##0"
    ws.cell(r, 5, f"=IFERROR(A{r}-C{r}-D{r},0)").number_format = "#,##0"
    ws.cell(r, 6, residual_method)
    ws.cell(r, 7, start_seed)
    ws.cell(r, 8, f"=IFERROR(ROUNDUP(E{r}/B{r},0),0)").number_format = "#,##0"
    _style_box(ws, r, 1, 8, border=BOX, font_obj=font(False, 10))
    for col_idx in (1, 2, 3, 4, 5, 7, 8):
        ws.cell(r, col_idx).alignment = Alignment(horizontal="right", vertical="center")
    ws.row_dimensions[r].height = 20

    # --- Audit Procedures Table ---
    r += 2
    _write_section_banner(ws, r, "4. AUDIT PROCEDURES", max_col)
    r += 1

    proc_headers = ("Proc Ref", "Assertion", "Audit Procedure", "Status", "Evidence Ref", "WP Tick")
    for col_idx, label in enumerate(proc_headers, start=1):
        c = ws.cell(r, col_idx, label)
        c.font = font(True, 9)
        c.fill = HEADER_FILL
        c.border = BOX
        c.alignment = Alignment(vertical="center", wrap_text=True)
    ws.row_dimensions[r].height = 21
    r += 1

    procs = [] if template_mode else [p for p in (section.get("procedures") or []) if isinstance(p, dict)]
    if not procs:
        procs = [{"ref": "", "assertionId": "", "description": "", "status": "", "evidenceRef": ""} for _ in range(3)]

    proc_start = r
    for proc in procs:
        ws.cell(r, 1, proc.get("ref") or None).font = font(False, 10)
        ws.cell(r, 2, proc.get("assertionId") or proc.get("assertion") or None).font = font(False, 10)
        ws.cell(r, 3, proc.get("description") or proc.get("title") or proc.get("text") or None).font = font(False, 10)
        status_val = str(proc.get("status") or "").strip()
        ws.cell(r, 4, status_val or None).font = font(False, 10)
        ev_ref = str(proc.get("evidenceRef") or "").strip()
        ws.cell(r, 5, ev_ref or None).font = font(False, 10)
        if status_val.casefold() in {"tested", "verified"} or ev_ref:
            write_tick(ws.cell(r, 6), proc.get("tick") or "V^CINV", cross_ref=ev_ref)
        _style_box(ws, r, 1, 6, border=BOX)
        ws.row_dimensions[r].height = 20
        r += 1
    proc_end = r - 1

    ws.cell(r, 1, "Procedures Count").font = font(True, 10)
    ws.cell(r, 2, f"=COUNTA(A{proc_start}:A{proc_end})").font = font(True, 10)
    ws.cell(r, 3, "Tested / Verified").font = font(True, 10)
    ws.cell(r, 4, f'=COUNTIF(D{proc_start}:D{proc_end},"Tested")+COUNTIF(D{proc_start}:D{proc_end},"Verified")').font = font(True, 10)
    pct_proc = ws.cell(r, 5, f"=IFERROR(D{r}/B{r},0)")
    pct_proc.font = font(True, 10)
    pct_proc.number_format = "0.0%"
    _style_box(ws, r, 1, 6, fill=TOTAL_FILL, border=TOTAL_BORDER)
    ws.row_dimensions[r].height = 20

    # --- Substantive Testing Table ---
    r += 2
    _write_section_banner(ws, r, "5. SUBSTANTIVE TESTING SCHEDULE", max_col)
    r += 1

    # Group band separating Ledger / Source, Supporting Document, Work Done
    ws.merge_cells(start_row=r, start_column=1, end_row=r, end_column=6)
    ws.merge_cells(start_row=r, start_column=7, end_row=r, end_column=11)
    ws.merge_cells(start_row=r, start_column=12, end_row=r, end_column=13)
    for start_c, end_c, title_txt in (
        (1, 6, "LEDGER / SOURCE"),
        (7, 11, "SUPPORTING DOCUMENT"),
        (12, 13, "WORK DONE"),
    ):
        cell = ws.cell(r, start_c, title_txt)
        cell.font = Font(name=FONT_NAME, bold=True, size=9, color="FFFFFF")
        cell.alignment = Alignment(horizontal="center", vertical="center")
        _style_box(ws, r, start_c, end_c, fill=NAVY_FILL, border=BOX)
    ws.row_dimensions[r].height = 19
    r += 1

    test_headers = (
        "Item / Sample ID",
        "Account / Ref",
        "Date",
        "Description / Party",
        "Ledger Amount (CY)",
        "Tick",
        "Supporting Doc / Ref",
        "Doc Date",
        "Doc Amount",
        "Variance",
        "Tick",
        "Work Done / Notes",
        "Exception Ref",
    )
    for col_idx, label in enumerate(test_headers, start=1):
        c = ws.cell(r, col_idx, label)
        c.font = font(True, 9)
        c.fill = HEADER_FILL
        c.border = BOX
        c.alignment = Alignment(
            horizontal="right" if col_idx in (5, 9, 10) else ("center" if col_idx in (6, 11) else "left"),
            vertical="center",
            wrap_text=True,
        )
    ws.row_dimensions[r].height = 24
    r += 1

    if not testing_rows:
        testing_rows = [
            {
                "id": "", "accountRef": "", "date": "", "description": "",
                "ledgerAmount": None, "ledgerTick": "", "docRef": "", "docDate": "",
                "docAmount": None, "docTick": "", "workDone": "", "exceptionRef": "",
            }
            for _ in range(5)
        ]

    test_start = r
    for item in testing_rows:
        ws.cell(r, 1, item.get("id") or None).font = font(False, 10)
        ws.cell(r, 2, item.get("accountRef") or None).font = font(False, 10)
        ws.cell(r, 3, item.get("date") or None).font = font(False, 10)
        ws.cell(r, 4, item.get("description") or None).font = font(False, 10)

        led_amt = _to_float(item.get("ledgerAmount"), None)
        led_cell = ws.cell(r, 5, led_amt)
        led_cell.font = font(False, 10)
        led_cell.number_format = NUM
        led_cell.alignment = Alignment(horizontal="right", vertical="center")

        if item.get("ledgerTick"):
            write_tick(ws.cell(r, 6), str(item["ledgerTick"]))

        ws.cell(r, 7, item.get("docRef") or None).font = font(False, 10)
        ws.cell(r, 8, item.get("docDate") or None).font = font(False, 10)

        doc_amt = _to_float(item.get("docAmount"), None)
        doc_cell = ws.cell(r, 9, doc_amt)
        doc_cell.font = font(False, 10)
        doc_cell.number_format = NUM
        doc_cell.alignment = Alignment(horizontal="right", vertical="center")

        var_cell = ws.cell(r, 10, f'=IF(COUNT(E{r},I{r})=2,ROUND(E{r}-I{r},2),"")')
        var_cell.font = font(False, 10)
        var_cell.number_format = NUM
        var_cell.alignment = Alignment(horizontal="right", vertical="center")

        exc_ref = str(item.get("exceptionRef") or "").strip()
        if item.get("docTick") or exc_ref:
            write_tick(ws.cell(r, 11), str(item.get("docTick") or ""), cross_ref=exc_ref)

        ws.cell(r, 12, item.get("workDone") or None).font = font(False, 10)
        ws.cell(r, 13, exc_ref or None).font = Font(name=FONT_NAME, bold=bool(exc_ref), size=10, color=RED_HEX if exc_ref else "000000")

        _style_box(ws, r, 1, max_col, border=BOX)
        ws.row_dimensions[r].height = 20
        r += 1
    test_end = r - 1

    # Formula Totals Row
    tested_tot_row = r
    ws.cell(r, 1, "Total Tested").font = font(True, 10)
    tot_led = ws.cell(r, 5, f"=SUM(E{test_start}:E{test_end})")
    tot_led.number_format = NUM
    tot_led.alignment = Alignment(horizontal="right", vertical="center")
    write_tick(ws.cell(r, 6), "^")

    tot_doc = ws.cell(r, 9, f"=SUM(I{test_start}:I{test_end})")
    tot_doc.number_format = NUM
    tot_doc.alignment = Alignment(horizontal="right", vertical="center")

    comparisons = f"J{test_start}:J{test_end}"
    tot_var = ws.cell(r, 10, f'=IF(COUNT({comparisons})=0,"",SUM({comparisons}))')
    tot_var.number_format = NUM
    tot_var.alignment = Alignment(horizontal="right", vertical="center")
    write_tick(ws.cell(r, 11), "^CC")

    ws.cell(r, 12, "Tested coverage vs Lead Sheet:")
    cov_cell = ws.cell(r, 13, f"=IFERROR(E{tested_tot_row}/C{ls_total_row},0)")
    cov_cell.number_format = "0.0%"
    cov_cell.alignment = Alignment(horizontal="right", vertical="center")

    _style_box(ws, r, 1, max_col, fill=TOTAL_FILL, border=TOTAL_BORDER)
    for col_idx in (1, 5, 9, 10, 12, 13):
        ws.cell(r, col_idx).font = font(True, 10)
    ws.row_dimensions[r].height = 21
    r += 1

    # Tie-out to Lead Sheet row
    ws.cell(r, 1, "Balance per Lead Sheet").font = font(True, 10)
    ls_link = ws.cell(r, 5, f"=C{ls_total_row}")
    ls_link.font = font(True, 10)
    ls_link.number_format = NUM
    ls_link.alignment = Alignment(horizontal="right", vertical="center")
    write_tick(ws.cell(r, 6), "B^TB")
    ws.cell(r, 8, "Untested / Residual:").font = font(False, 10)
    rem_cell = ws.cell(r, 9, f"=IFERROR(E{r}-E{tested_tot_row},0)")
    rem_cell.font = font(False, 10)
    rem_cell.number_format = NUM
    rem_cell.alignment = Alignment(horizontal="right", vertical="center")
    _style_box(ws, r, 1, max_col, fill=WHITE_FILL, border=BOX)
    ws.row_dimensions[r].height = 20

    # --- Exceptions Table ---
    r += 2
    _write_section_banner(ws, r, "6. EXCEPTIONS & MISSTATEMENTS", max_col)
    r += 1

    exc_headers = (
        "Exception ID", "Section", "Source / Sample Ref", "Description",
        "Amount", "Classification", "Status", "Cleared Evidence / Disposition",
    )
    for col_idx, label in enumerate(exc_headers, start=1):
        c = ws.cell(r, col_idx, label)
        c.font = font(True, 9)
        c.fill = HEADER_FILL
        c.border = BOX
        c.alignment = Alignment(horizontal="right" if col_idx == 5 else "left", vertical="center", wrap_text=True)
    ws.row_dimensions[r].height = 21
    r += 1

    section_excs = []
    if not template_mode:
        for exc in eng.get("exceptions") or []:
            if isinstance(exc, dict) and str(exc.get("section") or "").strip() == code:
                section_excs.append(exc)
    if not section_excs:
        section_excs = [{} for _ in range(2)]

    exc_start = r
    for exc in section_excs:
        ws.cell(r, 1, exc.get("id") or None).font = font(False, 10)
        ws.cell(r, 2, exc.get("section") or (None if not exc else code)).font = font(False, 10)
        ws.cell(r, 3, exc.get("sourceRef") or exc.get("sampleId") or None).font = font(False, 10)
        ws.cell(r, 4, exc.get("description") or exc.get("title") or None).font = font(False, 10)
        amt_cell = ws.cell(r, 5, _to_float(exc.get("amount"), None))
        amt_cell.font = font(False, 10)
        amt_cell.number_format = NUM
        amt_cell.alignment = Alignment(horizontal="right", vertical="center")
        ws.cell(r, 6, exc.get("classification") or exc.get("type") or None).font = font(False, 10)
        ws.cell(r, 7, exc.get("status") or None).font = font(False, 10)
        ws.cell(r, 8, exc.get("clearedEvidence") or exc.get("disposition") or None).font = font(False, 10)
        _style_box(ws, r, 1, 8, border=BOX)
        ws.row_dimensions[r].height = 20
        r += 1
    exc_end = r - 1

    ws.cell(r, 1, "Total Exceptions").font = font(True, 10)
    exc_tot = ws.cell(r, 5, f"=SUM(E{exc_start}:E{exc_end})")
    exc_tot.font = font(True, 10)
    exc_tot.number_format = NUM
    exc_tot.alignment = Alignment(horizontal="right", vertical="center")
    write_tick(ws.cell(r, 6), "^")
    _style_box(ws, r, 1, 8, fill=TOTAL_FILL, border=TOTAL_BORDER)
    ws.row_dimensions[r].height = 20

    # --- Conclusion Box ---
    r += 2
    _write_section_banner(ws, r, "7. CONCLUSION & OPEN ITEMS", max_col)
    r += 1

    conclusion = "" if template_mode else str(lead_sheet.get("conclusion") or section.get("conclusion") or "").strip()
    open_items = ""
    if not template_mode:
        raw_open = lead_sheet.get("openItems") or section.get("openItems") or []
        if isinstance(raw_open, list):
            open_items = "; ".join(str(x).strip() for x in raw_open if str(x or "").strip())
        else:
            open_items = str(raw_open or "").strip()

    _write_kv_pair(ws, r, 1, 2, max_col, "Audit Conclusion", conclusion, blank=template_mode)
    ws.row_dimensions[r].height = 30
    r += 1
    _write_kv_pair(ws, r, 1, 2, max_col, "Open Items / Notes", open_items, blank=template_mode)
    ws.row_dimensions[r].height = 24

    widths = {
        "A": 18, "B": 16, "C": 13, "D": 28, "E": 17, "F": 12,
        "G": 22, "H": 13, "I": 17, "J": 15, "K": 12, "L": 28, "M": 15,
    }
    for col_letter, width in widths.items():
        ws.column_dimensions[col_letter].width = width

    _build_legends_sheet(wb, firm_name=eff_firm)

    out = Path(out_path)
    out.parent.mkdir(parents=True, exist_ok=True)
    wb.save(out)
    return out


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
    _apply_print_setup(ws, landscape=True)

    max_col = 8  # A..H
    ws.merge_cells(start_row=1, start_column=1, end_row=1, end_column=max_col)
    hdr = ws.cell(1, 1, "CLIENT EVIDENCE & CONFIRMATION REQUEST LIST")
    hdr.font = Font(name=FONT_NAME, bold=True, size=11, color="FFFFFF")
    hdr.alignment = Alignment(vertical="center")
    _style_box(ws, 1, 1, max_col, fill=NAVY_FILL, border=BOX)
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
        amt = _to_float(sample.get("amount"), None)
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
    _style_box(ws, r, 1, max_col, fill=TOTAL_FILL, border=TOTAL_BORDER)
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
    formula_count = 0
    sum_formula_count = 0
    total_rows_checked = 0

    try:
        for sheet_name in wb_f.sheetnames:
            ws_f = wb_f[sheet_name]
            ws_v = wb_v[sheet_name]

            for r in range(1, ws_f.max_row + 1):
                row_vals = [ws_f.cell(r, c).value for c in range(1, ws_f.max_column + 1)]
                has_total_lbl = any(_is_total_label(v) for v in row_vals[:4])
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


def scan_workbook_stale_names(
    xlsx_path: str | Path,
    allowed_client_name: str = "",
    forbidden_terms: list[str] | tuple[str, ...] | None = None,
) -> dict:
    """Scan every cell across all sheets for configured prior-client or forbidden terms."""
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

    patterns = [
        (term, re.compile(rf"(?<![A-Za-z0-9]){re.escape(term)}(?![A-Za-z0-9])", re.IGNORECASE))
        for term in terms
    ]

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
