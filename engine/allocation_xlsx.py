"""Section Allocation validation, tie-out math, and Excel import/export for External Auditor Framework.

Produces Excel-formula workbooks using the standard
Allocation Schedule layout without modifying live engagement files unless
explicitly requested via an engagement command.
"""
from __future__ import annotations

from datetime import date, timedelta
import json
import math
import re
from pathlib import Path

from openpyxl import Workbook, load_workbook
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from openpyxl.utils import get_column_letter

from xlstyle import BOX, FONT_NAME

VALID_GROUPS = {"top", "planning", "tb"}
VALID_STATUSES = {"Not started", "In progress", "In review", "Completed"}
DEFAULT_PALETTE = [
    "#FFF200",  # Yellow
    "#92D050",  # Green
    "#7DD3FC",  # Sky
    "#FDBA74",  # Peach
    "#C4B5FD",  # Lavender
    "#FCA5A5",  # Coral
    "#6EE7B7",  # Mint
    "#FDE047",  # Lemon
]
SHARED_FILL_HEX = "D9E1F2"
NAVY_HEADER_HEX = "1D2330"
TIEOUT_OK_BG = "E2F0D9"
TIEOUT_OK_FG = "008000"
TIEOUT_WARN_BG = "FFF2CC"
TIEOUT_WARN_FG = "9C6500"
ALLOC_NUM_FMT = '0.00;(0.00);"-"'

TB_KEYWORDS = (
    "revenue", "income", "expense", "cost of sales", "tax", "property", "plant",
    "equipment", "ppe", "cash", "asset", "liability", "retained earnings",
    "share capital", "equity", "inventory", "receivable", "payable", "debtor",
    "creditor", "loan", "lease", "payroll", "employee", "investment", "finance",
)


def _finite_number(value, label: str, *, allow_blank: bool = False, min_value: float | None = 0.0) -> float:
    if value is None or (isinstance(value, str) and not value.strip()):
        if allow_blank:
            return 0.0
        raise ValueError(f"Enter a numeric value for {label}.")
    if isinstance(value, bool):
        raise ValueError(f"Invalid numeric value for {label}.")
    try:
        num = float(value)
    except (TypeError, ValueError) as exc:
        raise ValueError(f"Invalid numeric value for {label}.") from exc
    if not math.isfinite(num):
        raise ValueError(f"Invalid numeric value for {label}.")
    if min_value is not None and num < min_value:
        raise ValueError(f"{label} cannot be negative.")
    return num


def split_owners(assigned_to: str) -> list[str]:
    text = str(assigned_to or "").strip()
    if not text:
        return []
    seen = []
    for part in text.split("/"):
        cleaned = part.strip()
        if cleaned and cleaned.casefold() not in {x.casefold() for x in seen}:
            seen.append(cleaned)
    return seen


def validate_allocation(value: dict) -> None:
    if not isinstance(value, dict):
        raise ValueError("Invalid value for allocation.")
    if len(json.dumps(value, allow_nan=False)) > 400_000:
        raise ValueError("allocation is too large to save through the app.")

    team = value.get("team", [])
    if not isinstance(team, list):
        raise ValueError("Invalid allocation team roster.")
    for member in team:
        if not isinstance(member, dict):
            raise ValueError("Invalid allocation team member.")
        name = str(member.get("name") or "").strip()
        if not name or len(name) > 80:
            raise ValueError("Each team member needs a name (up to 80 characters).")
        color = str(member.get("color") or "#FFF200").strip()
        if not re.fullmatch(r"#[0-9a-fA-F]{6}", color):
            raise ValueError(f"Invalid hex color for team member {name}.")

    budget = value.get("budget", {})
    if not isinstance(budget, dict):
        raise ValueError("Invalid allocation time budget.")
    for field in ("teamMembers", "workingWeeks", "daysPerWeek", "hoursPerDay", "planningHours", "sectionWorkHours"):
        if field in budget:
            _finite_number(budget[field], f"budget.{field}", allow_blank=True, min_value=0.0)

    items = value.get("items", [])
    if not isinstance(items, list) or len(items) > 300:
        raise ValueError("Allocation schedule must be a list of at most 300 rows.")
    row_ids = set()
    for item in items:
        if not isinstance(item, dict):
            raise ValueError("Invalid allocation row.")
        row_id = item.get("id")
        if row_id is not None:
            if not isinstance(row_id, str) or not row_id.strip() or row_id.casefold() in row_ids:
                raise ValueError("Allocation row IDs must be distinct.")
            row_ids.add(row_id.casefold())
        if not isinstance(item.get("section", ""), str) or len(item.get("section", "")) > 200:
            raise ValueError("Invalid section name in allocation schedule.")
        if "sectionType" in item and not isinstance(item.get("sectionType"), str):
            raise ValueError("Invalid section type in allocation schedule.")
        group = item.get("group", "tb")
        if group not in VALID_GROUPS:
            raise ValueError(f"Invalid allocation group: {group}.")
        _finite_number(item.get("budgetHours", 0), "budgetHours", allow_blank=True, min_value=0.0)
        if "tbWeight" in item and item["tbWeight"] not in (None, ""):
            _finite_number(item["tbWeight"], "tbWeight", allow_blank=True, min_value=0.0)
        if "assignedTo" in item and not isinstance(item.get("assignedTo"), str):
            raise ValueError("Invalid assignedTo value in allocation schedule.")
        lead = item.get("leadOwner", "")
        if not isinstance(lead, str) or (lead.strip() and lead.strip().casefold() not in
                                         {owner.casefold() for owner in split_owners(item.get("assignedTo", ""))}):
            raise ValueError("The lead owner must be one of the assigned people.")
        splits = item.get("ownerHours")
        if splits is not None:
            if not isinstance(splits, dict) or not splits:
                raise ValueError("Hour splits must name each assigned person.")
            owners = split_owners(item.get("assignedTo", ""))
            owner_keys = {owner.casefold() for owner in owners}
            split_keys = {str(name).strip().casefold() for name in splits}
            if len(split_keys) != len(splits) or split_keys != owner_keys:
                raise ValueError("Hour splits must match the assigned people exactly.")
            split_total = sum(_finite_number(hours, "owner hours") for hours in splits.values())
            budget_hours = _finite_number(item.get("budgetHours", 0), "budgetHours", allow_blank=True)
            if not math.isclose(split_total, budget_hours, abs_tol=0.000001, rel_tol=0):
                raise ValueError("The person-hour split must equal the section budget.")
        status = item.get("status", "Not started")
        if status not in VALID_STATUSES:
            raise ValueError(f"Invalid allocation status: {status}.")

    notes = value.get("notes", "")
    if not isinstance(notes, str) or len(notes) > 10_000:
        raise ValueError("Invalid allocation notes.")


def compute_allocation_metrics(allocation: dict) -> dict:
    budget = allocation.get("budget") or {}
    team_list = allocation.get("team") or []
    items = allocation.get("items") or []

    team_members = _finite_number(budget.get("teamMembers", len(team_list) or 2), "teamMembers", allow_blank=True)
    working_weeks = _finite_number(budget.get("workingWeeks", 3), "workingWeeks", allow_blank=True)
    days_per_week = _finite_number(budget.get("daysPerWeek", 5), "daysPerWeek", allow_blank=True)
    hours_per_day = _finite_number(budget.get("hoursPerDay", 7.5), "hoursPerDay", allow_blank=True)
    planning_target = _finite_number(budget.get("planningHours", 0), "planningHours", allow_blank=True)
    section_work_target = _finite_number(budget.get("sectionWorkHours", 0), "sectionWorkHours", allow_blank=True)

    available_per_member = working_weeks * days_per_week * hours_per_day
    total_team_capacity = team_members * available_per_member

    owners: dict[str, dict] = {}
    canonical_name: dict[str, str] = {}
    for member in team_list:
        name = str(member.get("name") or "").strip()
        if not name:
            continue
        key = name.casefold()
        canonical_name[key] = name
        owners[key] = {
            "name": name,
            "color": str(member.get("color") or DEFAULT_PALETTE[len(owners) % len(DEFAULT_PALETTE)]),
            "soleSections": 0,
            "sharedSections": 0,
            "budgetHours": 0.0,
        }

    total_hours = 0.0
    planning_actual = 0.0
    top_actual = 0.0
    tb_actual = 0.0
    unallocated_count = 0
    unallocated_hours = 0.0
    shared_row_count = 0

    for item in items:
        hrs = _finite_number(item.get("budgetHours", 0), "budgetHours", allow_blank=True)
        total_hours += hrs
        group = item.get("group", "tb")
        if group == "planning":
            planning_actual += hrs
        elif group == "top":
            top_actual += hrs
        else:
            tb_actual += hrs

        parts = split_owners(item.get("assignedTo", ""))
        if not parts:
            unallocated_count += 1
            unallocated_hours += hrs
            continue
        is_shared = len(parts) > 1
        if is_shared:
            shared_row_count += 1
        explicit = {str(name).strip().casefold(): _finite_number(hours, "owner hours")
                    for name, hours in (item.get("ownerHours") or {}).items()}
        if explicit and set(explicit) != {part.casefold() for part in parts}:
            raise ValueError("Hour splits must match the assigned people exactly.")
        for part in parts:
            key = part.casefold()
            if key not in owners:
                canonical_name[key] = part
                owners[key] = {
                    "name": part,
                    "color": DEFAULT_PALETTE[len(owners) % len(DEFAULT_PALETTE)],
                    "soleSections": 0,
                    "sharedSections": 0,
                    "budgetHours": 0.0,
                }
            if is_shared:
                owners[key]["sharedSections"] += 1
            else:
                owners[key]["soleSections"] += 1
            if explicit:
                owners[key]["budgetHours"] += explicit[key]
            elif not is_shared:
                owners[key]["budgetHours"] += hrs

    owner_rows = list(owners.values())
    assigned_hours_sum = sum(row["budgetHours"] for row in owner_rows)
    total_sole_sections = sum(row["soleSections"] for row in owner_rows)

    total_budget_tie_out = round(total_hours - assigned_hours_sum, 6)
    tb_activity_tie_out = round(tb_actual - section_work_target, 6) if section_work_target > 0 else 0.0

    return {
        "availablePerMember": available_per_member,
        "totalTeamCapacity": total_team_capacity,
        "totalHours": total_hours,
        "assignedHours": assigned_hours_sum,
        "planningActualHours": planning_actual,
        "topActualHours": top_actual,
        "tbActualHours": tb_actual,
        "unallocatedItems": unallocated_count,
        "unallocatedHours": unallocated_hours,
        "sharedRowCount": shared_row_count,
        "totalSoleSections": total_sole_sections,
        "totalBudgetTieOut": total_budget_tie_out,
        "tbActivityTieOut": tb_activity_tie_out,
        "owners": owner_rows,
    }


def _clean_hex(color: str) -> str:
    raw = str(color or "").strip().lstrip("#")
    if len(raw) == 8:
        raw = raw[2:]
    return raw.upper() if re.fullmatch(r"[0-9a-fA-F]{6}", raw) else "FFF200"


def export_allocation_workbook(eng: dict, out_path: Path) -> Path:
    allocation = eng.get("allocation") or {}
    validate_allocation(allocation)
    items = allocation.get("items") or []
    budget = allocation.get("budget") or {}
    notes = str(allocation.get("notes") or "").strip()
    metrics = compute_allocation_metrics(allocation)
    owners = metrics["owners"]

    wb = Workbook()
    ws = wb.active
    ws.title = "Allocation Schedule"
    ws.views.sheetView[0].showGridLines = True

    bold = Font(name=FONT_NAME, bold=True, size=10, color="000000")
    regular = Font(name=FONT_NAME, bold=False, size=10, color="000000")
    navy_font = Font(name=FONT_NAME, bold=True, size=10, color="FFFFFF")
    navy_fill = PatternFill("solid", fgColor=NAVY_HEADER_HEX)
    shared_fill = PatternFill("solid", fgColor=SHARED_FILL_HEX)
    white_fill = PatternFill("solid", fgColor="FFFFFF")
    thin_grey = Side(style="thin", color="D0D7DE")
    total_top = Side(style="thin", color="1D2330")
    total_bottom = Side(style="double", color="1D2330")
    cell_border = Border(top=thin_grey, bottom=thin_grey, left=thin_grey, right=thin_grey)
    total_border = Border(top=total_top, bottom=total_bottom, left=thin_grey, right=thin_grey)

    owner_color_map = {o["name"].casefold(): _clean_hex(o["color"]) for o in owners}

    # Main table header (A1:D1)
    for col_idx, label in enumerate(("Section", "Section type", "Budget Hours", "Assigned to"), start=1):
        c = ws.cell(1, col_idx, label)
        c.font = bold
        c.fill = white_fill
        c.border = Border(bottom=total_top, top=thin_grey, left=thin_grey, right=thin_grey)
        c.alignment = Alignment(horizontal="right" if col_idx == 3 else "left", vertical="center")

    # Data rows (R2..R{N+1})
    tb_row_indices: list[int] = []
    split_sheet = wb.create_sheet("Hour splits")
    split_sheet.append(["Schedule row", "Person", "Hours", "Assignment type"])
    details_sheet = wb.create_sheet("Allocation details")
    details_sheet.append(["Schedule notes", notes])
    details_sheet.cell(1, 2).data_type = "s"
    details_sheet.append(["Team member", "Colour", "Role"])
    for member in allocation.get("team") or []:
        details_sheet.append([member.get("name", ""), member.get("color", ""), member.get("role", "")])
        for col in (1, 2, 3):
            if isinstance(details_sheet.cell(details_sheet.max_row, col).value, str):
                details_sheet.cell(details_sheet.max_row, col).data_type = "s"
    for col, label in enumerate(("Group", "Status", "Section ID", "Linked section", "Note", "Lead owner", "TB weight"), start=10):
        ws.cell(1, col, label)
    for offset, item in enumerate(items):
        r = 2 + offset
        sec_cell = ws.cell(r, 1, str(item.get("section") or ""))
        type_cell = ws.cell(r, 2, str(item.get("sectionType") or "") or None)
        hrs_cell = ws.cell(r, 3, float(item.get("budgetHours") or 0.0))
        assigned_raw = str(item.get("assignedTo") or "").strip()
        own_cell = ws.cell(r, 4, assigned_raw or None)
        for cell in (sec_cell, type_cell, own_cell):
            if isinstance(cell.value, str):
                cell.data_type = "s"
        for col, value in enumerate((item.get("group", "tb"), item.get("status", "Not started"),
                                     item.get("id", ""), item.get("linkedSectionCode", ""),
                                     item.get("note", ""), item.get("leadOwner", ""), item.get("tbWeight", "")), start=10):
            cell = ws.cell(r, col, value)
            if isinstance(value, str):
                cell.data_type = "s"

        for cell in (sec_cell, type_cell, hrs_cell, own_cell):
            cell.font = regular
            cell.border = cell_border
        hrs_cell.number_format = ALLOC_NUM_FMT
        hrs_cell.alignment = Alignment(horizontal="right", vertical="center")

        parts = split_owners(assigned_raw)
        if len(parts) == 1:
            hex_bg = owner_color_map.get(parts[0].casefold(), "FFF200")
            own_cell.fill = PatternFill("solid", fgColor=hex_bg)
            own_cell.font = bold
        elif len(parts) > 1:
            own_cell.fill = shared_fill
            own_cell.font = bold
        for person, hours in (item.get("ownerHours") or {}).items():
            split_sheet.append([r, person, float(hours), "Shared" if len(parts) > 1 else "Sole"])
            split_sheet.cell(split_sheet.max_row, 2).data_type = "s"

        if item.get("group", "tb") == "tb":
            tb_row_indices.append(r)

    last_item_row = max(2, len(items) + 1)
    total_row = len(items) + 2

    ws.cell(total_row, 1, "Total").font = bold
    ws.cell(total_row, 2, None)
    tot_hrs = ws.cell(total_row, 3, f"=SUM(C2:C{last_item_row})" if items else 0.0)
    tot_hrs.number_format = ALLOC_NUM_FMT
    tot_hrs.alignment = Alignment(horizontal="right", vertical="center")
    ws.cell(total_row, 4, None)
    for c_idx in range(1, 5):
        cell = ws.cell(total_row, c_idx)
        cell.font = bold
        cell.border = total_border

    # Owner Summary table (2 rows below Total)
    summary_header_row = total_row + 2
    for col_idx, label in enumerate(("Owner", "Sections", "Budget Hours"), start=1):
        c = ws.cell(summary_header_row, col_idx, label)
        c.font = bold
        c.border = Border(bottom=total_top, top=thin_grey, left=thin_grey, right=thin_grey)
        c.alignment = Alignment(horizontal="right" if col_idx > 1 else "left", vertical="center")

    owner_start_row = summary_header_row + 1
    for idx, owner in enumerate(owners):
        r = owner_start_row + idx
        name_cell = ws.cell(r, 1, owner["name"])
        name_cell.data_type = "s"
        name_cell.font = bold
        name_cell.fill = PatternFill("solid", fgColor=_clean_hex(owner["color"]))
        name_cell.border = cell_border

        sec_formula = f'=COUNTIF($D$2:$D${last_item_row},A{r})' if items else 0
        sec_cell = ws.cell(r, 2, sec_formula)
        sec_cell.font = regular
        sec_cell.border = cell_border
        sec_cell.alignment = Alignment(horizontal="right", vertical="center")

        if items:
            formula = f'SUMIF($D$2:$D${last_item_row},A{r},$C$2:$C${last_item_row})'
            formula += f"+SUMIFS('Hour splits'!$C$2:$C$10000,'Hour splits'!$B$2:$B$10000,A{r},'Hour splits'!$D$2:$D$10000,\"Shared\")"
            hrs_formula = "=" + formula
        else:
            hrs_formula = 0.0
        o_hrs_cell = ws.cell(r, 3, hrs_formula)
        o_hrs_cell.font = regular
        o_hrs_cell.number_format = "0.00"
        o_hrs_cell.border = cell_border
        o_hrs_cell.alignment = Alignment(horizontal="right", vertical="center")

    owner_end_row = max(owner_start_row, owner_start_row + len(owners) - 1)
    owner_total_row = owner_start_row + len(owners)
    ws.cell(owner_total_row, 1, "Total")
    ws.cell(owner_total_row, 2, f"=SUM(B{owner_start_row}:B{owner_end_row})" if owners else 0)
    ws.cell(owner_total_row, 3, f"=SUM(C{owner_start_row}:C{owner_end_row})" if owners else 0.0)
    for col_idx in range(1, 4):
        cell = ws.cell(owner_total_row, col_idx)
        cell.font = bold
        cell.border = total_border
        if col_idx > 1:
            cell.alignment = Alignment(horizontal="right", vertical="center")
    ws.cell(owner_total_row, 3).number_format = ALLOC_NUM_FMT

    # Notes row (2 rows below Owner Summary)
    if notes:
        note_row = owner_total_row + 2
        note_cell = ws.cell(note_row, 1, notes)
        note_cell.data_type = "s"
        note_cell.font = Font(name=FONT_NAME, size=9.5, color="666666")
        note_cell.alignment = Alignment(wrap_text=False, vertical="center")

    # Right-hand Time budget & tie-out panel (F1:G13)
    ws.cell(1, 6, "Time budget").font = navy_font
    ws.cell(1, 6).fill = navy_fill
    ws.cell(1, 7, None).fill = navy_fill
    ws.cell(1, 7).font = navy_font

    budget_rows = [
        ("Team members", float(budget.get("teamMembers", len(owners) or 2))),
        ("Working weeks", float(budget.get("workingWeeks", 3))),
        ("Working days / week", float(budget.get("daysPerWeek", 5))),
        ("Hours / day", float(budget.get("hoursPerDay", 7.5))),
        ("Available hours / member", "=G3*G4*G5"),
        ("Total team capacity", "=G2*G6"),
        ("Planning / top activities hours", float(budget.get("planningHours", 0.0))),
        ("Section work hours", float(budget.get("sectionWorkHours", 0.0))),
    ]
    for offset, (label, val) in enumerate(budget_rows):
        r = 2 + offset
        l_cell = ws.cell(r, 6, label)
        v_cell = ws.cell(r, 7, val)
        l_cell.font = regular
        v_cell.font = regular
        l_cell.border = cell_border
        v_cell.border = cell_border
        v_cell.number_format = ALLOC_NUM_FMT
        v_cell.alignment = Alignment(horizontal="right", vertical="center")

    # Tie-out checks (F11:G13)
    unalloc_formula = f"=COUNTBLANK(D2:D{last_item_row})" if items else 0
    total_tie_formula = f"=ROUND(C{total_row}-C{owner_total_row},4)"
    if tb_row_indices and float(budget.get("sectionWorkHours", 0.0)) > 0:
        tb_sum = "+".join(f"C{r}" for r in tb_row_indices)
        tb_tie_formula = f"=ROUND(({tb_sum})-G9,4)"
    else:
        tb_tie_formula = 0.0

    tie_rows = [
        ("Unallocated items", unalloc_formula, metrics["unallocatedItems"] == 0),
        ("Total budget hours tie-out", total_tie_formula, abs(metrics["totalBudgetTieOut"]) < 0.005),
        ("TB activity tie-out", tb_tie_formula, abs(metrics["tbActivityTieOut"]) < 0.005),
    ]
    for offset, (label, formula, is_ok) in enumerate(tie_rows):
        r = 11 + offset
        fill = PatternFill("solid", fgColor=TIEOUT_OK_BG if is_ok else TIEOUT_WARN_BG)
        t_font = Font(name=FONT_NAME, bold=True, size=10, color=TIEOUT_OK_FG if is_ok else TIEOUT_WARN_FG)
        l_cell = ws.cell(r, 6, label)
        v_cell = ws.cell(r, 7, formula)
        for c in (l_cell, v_cell):
            c.fill = fill
            c.font = t_font
            c.border = cell_border
        v_cell.number_format = ALLOC_NUM_FMT
        v_cell.alignment = Alignment(horizontal="right", vertical="center")

    # Column widths matching workbook layout
    for col_letter, width in (("A", 34), ("B", 42), ("C", 16), ("D", 20), ("E", 4), ("F", 30), ("G", 14)):
        ws.column_dimensions[col_letter].width = width

    out_path.parent.mkdir(parents=True, exist_ok=True)
    wb.save(out_path)
    return out_path


def _decode_excel_section_code(val, section_type: str) -> str:
    if val is None:
        return ""
    if isinstance(val, (int, float)) and not isinstance(val, bool):
        int_val = int(round(val))
        if abs(val - int_val) < 1e-6 and 40000 <= int_val <= 60000 and "plan" in section_type.casefold():
            dt = date(1899, 12, 30) + timedelta(days=int_val)
            return f"{dt.month}-{dt.day}"
        return str(int_val) if abs(val - int_val) < 1e-6 else str(val)
    return str(val).strip()


def _infer_group(section: str, section_type: str) -> str:
    combined = f"{section} {section_type}".casefold()
    if "planning" in combined:
        return "planning"
    if "cashflow" in combined or "cash flow" in combined or "tax return" in combined:
        return "top"
    if any(keyword in combined for keyword in TB_KEYWORDS):
        return "tb"
    return "top"


def import_allocation_workbook(xlsx_path: Path) -> dict:
    wb = load_workbook(xlsx_path, data_only=True)
    ws = next((wb[name] for name in wb.sheetnames if "alloc" in name.casefold()), wb.active)
    formula_wb = load_workbook(xlsx_path, data_only=False, read_only=True)
    formula_ws = formula_wb[ws.title]
    headers = [ws.cell(1, col).value for col in range(10, 16)]
    expected_headers = ["Group", "Status", "Section ID", "Linked section", "Note", "Lead owner"]
    extended = headers == expected_headers
    populated_metadata = any(
        ws.cell(row, col).value not in (None, "")
        for row in range(1, ws.max_row + 1)
        for col in range(10, 16)
    )
    if (populated_metadata or "Hour splits" in wb.sheetnames) and not extended:
        raise ValueError("The allocation workbook headers have changed; restore the original headers before importing.")
    if extended and ws.cell(1, 16).value not in (None, "TB weight"):
        raise ValueError("The TB weight header has changed; restore it before importing.")
    splits_by_row = {}
    if extended and "Hour splits" in wb.sheetnames:
        for excel_row, (row, person, hours) in enumerate(wb["Hour splits"].iter_rows(min_row=2, max_col=3, values_only=True), start=2):
            if any(formula_wb["Hour splits"].cell(excel_row, col).data_type == "f" for col in (1, 2, 3)):
                raise ValueError(f"Hour splits row {excel_row} contains a formula. Export values before importing.")
            if row is None and person is None and hours is None:
                continue
            if not isinstance(row, int) or not isinstance(person, str) or not person.strip():
                raise ValueError("Invalid hour split row in the workbook.")
            values = splits_by_row.setdefault(row, {})
            if person.strip().casefold() in {name.casefold() for name in values}:
                raise ValueError("A person appears twice in a section hour split.")
            values[person.strip()] = _finite_number(hours, "owner hours")

    header_row = 1
    for r in range(1, min(10, ws.max_row + 1)):
        row_vals = [str(ws.cell(r, c).value or "").strip().casefold() for c in range(1, 5)]
        if "section" in row_vals[0] and "assigned" in row_vals[3]:
            header_row = r
            break

    items = []
    owner_colors: dict[str, str] = {}
    end_row = ws.max_row
    for r in range(header_row + 1, ws.max_row + 1):
        raw_sec = ws.cell(r, 1).value
        sec_type = str(ws.cell(r, 2).value or "").strip()
        raw_hrs = ws.cell(r, 3).value
        assigned_cell = ws.cell(r, 4)
        assigned = str(assigned_cell.value or "").strip()
        if isinstance(raw_sec, str) and raw_sec.strip().casefold() == "total":
            end_row = r
            break
        for col in (1, 2, 3, 4, *(range(10, 17) if extended else ())):
            if formula_ws.cell(r, col).data_type == "f":
                raise ValueError(f"Row {r} contains a formula. Export values before importing.")
        if raw_sec is None and not sec_type and raw_hrs is None and not assigned:
            if extended:
                raise ValueError(f"Row {r} is blank before the schedule total; restore or remove the row.")
            for following in range(r + 1, ws.max_row + 1):
                first = ws.cell(following, 1).value
                if isinstance(first, str) and first.strip().casefold() == "total":
                    break
                if any(ws.cell(following, col).value is not None for col in range(1, 5)):
                    raise ValueError(f"Row {r} is blank before later schedule data; check the workbook before importing.")
            end_row = r
            break
        section_text = _decode_excel_section_code(raw_sec, sec_type)
        hours = _finite_number(raw_hrs, f"row {r} hours", allow_blank=True, min_value=0.0)
        parts = split_owners(assigned)
        if len(parts) > 1 and r not in splits_by_row:
            raise ValueError(f"Row {r} has a shared assignment but no hour split; re-export the workbook or add the split before importing.")
        if len(parts) == 1 and assigned_cell.fill and assigned_cell.fill.fill_type:
            sc = assigned_cell.fill.start_color
            if sc.type == "rgb" and sc.rgb and sc.rgb not in ("00000000", "FFFFFFFF"):
                owner_colors.setdefault(parts[0], "#" + _clean_hex(sc.rgb))
        item = {
            "id": str(ws.cell(r, 12).value or f"ALLOC-{len(items) + 1:03d}") if extended else f"ALLOC-{len(items) + 1:03d}",
            "section": section_text,
            "sectionType": sec_type,
            "group": str(ws.cell(r, 10).value or "tb") if extended else _infer_group(section_text, sec_type),
            "budgetHours": round(hours, 6),
            "assignedTo": assigned,
            "status": str(ws.cell(r, 11).value or "Not started") if extended else "Not started",
            "tbWeight": ws.cell(r, 16).value if extended and ws.cell(1, 16).value == "TB weight" else "",
            "linkedSectionCode": str(ws.cell(r, 13).value or "") if extended else "",
            "note": str(ws.cell(r, 14).value or "") if extended else "",
            "leadOwner": str(ws.cell(r, 15).value or "") if extended else "",
        }
        if r in splits_by_row:
            item["ownerHours"] = splits_by_row.pop(r)
        items.append(item)

    if splits_by_row:
        raise ValueError("An hour split refers to a missing schedule row.")

    # Scan for Owner colors in summary rows & notes below Total
    notes_parts = []
    for r in range(end_row + 1, ws.max_row + 1):
        val = ws.cell(r, 1).value
        if isinstance(val, str):
            text = val.strip()
            if not text or text.casefold() in {"owner", "total"}:
                continue
            b_val = ws.cell(r, 2).value
            c_val = ws.cell(r, 3).value
            if b_val is None and c_val is None and len(text) > 25:
                notes_parts.append(text)
            elif ws.cell(r, 1).fill and ws.cell(r, 1).fill.fill_type:
                sc = ws.cell(r, 1).fill.start_color
                if sc.type == "rgb" and sc.rgb and sc.rgb not in ("00000000", "FFFFFFFF"):
                    owner_colors.setdefault(text, "#" + _clean_hex(sc.rgb))

    # Build team roster in discovery order
    team = []
    seen_team: set[str] = set()
    for item in items:
        for owner in split_owners(item["assignedTo"]):
            if owner.casefold() not in seen_team:
                seen_team.add(owner.casefold())
                color = owner_colors.get(owner) or DEFAULT_PALETTE[len(team) % len(DEFAULT_PALETTE)]
                team.append({"name": owner, "color": color, "role": ""})

    # Scan right-side columns (E..J) for Time budget parameters
    budget = {
        "teamMembers": len(team) or 2,
        "workingWeeks": 3,
        "daysPerWeek": 5,
        "hoursPerDay": 7.5,
        "planningHours": 0.0,
        "sectionWorkHours": 0.0,
    }
    label_map = {
        "team members": "teamMembers",
        "working weeks": "workingWeeks",
        "working days / week": "daysPerWeek",
        "hours / day": "hoursPerDay",
        "planning / top activities hours": "planningHours",
        "section work hours": "sectionWorkHours",
    }
    for r in range(1, ws.max_row + 1):
        for c in range(5, min(ws.max_column, 12)):
            lbl = str(ws.cell(r, c).value or "").strip().casefold()
            if lbl in label_map:
                raw_v = ws.cell(r, c + 1).value
                if raw_v is not None:
                    budget[label_map[lbl]] = _finite_number(raw_v, lbl, allow_blank=True, min_value=0.0)

    notes_text = "\n".join(notes_parts)
    if "Allocation details" in wb.sheetnames:
        details = wb["Allocation details"]
        raw_details = formula_wb["Allocation details"]
        if details.cell(1, 1).value != "Schedule notes" or [details.cell(2, col).value for col in (1, 2, 3)] != ["Team member", "Colour", "Role"]:
            raise ValueError("The allocation details headers have changed.")
        for row in raw_details.iter_rows(min_row=1, max_col=3):
            if any(cell.data_type == "f" for cell in row):
                raise ValueError("Allocation details contain a formula. Export values before importing.")
        notes_text = str(details.cell(1, 2).value or "")
        team = []
        for name, color, role in details.iter_rows(min_row=3, max_col=3, values_only=True):
            if name is None and color is None and role is None:
                continue
            if not isinstance(name, str) or not name.strip():
                raise ValueError("Each team member needs a name.")
            team.append({"name": name, "color": str(color or "#FFF200"), "role": str(role or "")})
    formula_wb.close()

    result = {
        "team": team,
        "budget": budget,
        "items": items,
        "notes": notes_text,
    }
    validate_allocation(result)
    return result
