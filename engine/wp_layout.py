"""Layout for exported working papers: header block, wrapped text, tables, ticks and links.

One sheet is one paper. Row heights are worked out from the text and the column widths,
because Excel doesn't resize merged or wrapped rows by itself and cuts the text when printed.
"""
from __future__ import annotations

from datetime import date
import math
import re
from typing import Any

from openpyxl.cell.cell import ILLEGAL_CHARACTERS_RE
from openpyxl.cell.rich_text import CellRichText, InlineFont, TextBlock
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from openpyxl.utils import get_column_letter
from openpyxl.worksheet.hyperlink import Hyperlink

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
LUCIDA_FONT = "Lucida Handwriting"

NAVY_FILL = PatternFill("solid", fgColor=NAVY_HEX)
SUBHEADER_FILL = PatternFill("solid", fgColor="EDF2F7")
SECTION_BANNER_FILL = PatternFill("solid", fgColor="E2E8F0")
TOTAL_FILL = PatternFill("solid", fgColor="F7FAFC")
WHITE_FILL = PatternFill("solid", fgColor="FFFFFF")

_THIN = Side(style="thin", color="808080")
_DARK_TOP = Side(style="thin", color="1D2330")
_DOUBLE_BOTTOM = Side(style="double", color="1D2330")
TOTAL_BORDER = Border(top=_DARK_TOP, bottom=_DOUBLE_BOTTOM, left=_THIN, right=_THIN)

COUNT = "#,##0_)"
PERCENT = "0.0%_)"
MAX_ROW_HEIGHT = 400.0  # Excel's own limit is 409.5 points.
_LINE_POINTS = 13.0

_TICK_PREFIX_RE = re.compile(r"^([A-Z])\^([A-Za-z0-9_./-]+)$")


# --- Ticks -----------------------------------------------------------------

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

    - A letter with ``^SUFFIX`` renders the letter in bold green Arial ``#008000``
      and the suffix superscripted in bold green Arial.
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
    for idx, token in enumerate(raw_tick.split()):
        if idx > 0:
            blocks.append(TextBlock(_inline_green(font_size), " "))
        match = _TICK_PREFIX_RE.match(token)
        if token == "m":
            blocks.append(TextBlock(_inline_immaterial(font_size), "m"))
        elif match:
            prefix, suffix = match.groups()
            blocks.append(TextBlock(_inline_green(font_size), prefix))
            blocks.append(TextBlock(_inline_green(font_size, superscript=True), suffix))
        else:
            blocks.append(TextBlock(_inline_green(font_size), token))
    if raw_ref:
        blocks.append(TextBlock(_inline_red(font_size), f" {raw_ref}" if blocks else raw_ref))

    rich = CellRichText(*blocks)
    cell.value = rich
    cell.alignment = Alignment(horizontal="center", vertical="center", wrap_text=True)
    return rich


# --- Values ----------------------------------------------------------------

def to_float(value: Any, default: float | None = 0.0) -> float | None:
    # Imported ledger lines already hold numbers, and there can be tens of thousands of them on every paper.
    if type(value) in (int, float):
        return float(value) if math.isfinite(value) else default
    if value is None or (isinstance(value, str) and not value.strip()):
        return default
    if isinstance(value, bool):
        return default
    try:
        return float(parse_typed_amount(value))
    except (TypeError, ValueError):
        return default


def format_money_text(value: Any) -> str:
    num = to_float(value, default=None)
    if num is None:
        return "Not set"
    return f"{num:,.2f}"


def humanize(key: Any) -> str:
    """``bankAccount`` and ``bank_account`` read as ``Bank account``."""
    text = re.sub(r"[_\-.]+", " ", str(key or ""))
    text = re.sub(r"([a-z0-9])([A-Z])", r"\1 \2", text).strip()
    words = [word if word.isupper() and len(word) > 1 else word.lower() for word in text.split()]
    out = " ".join(words)
    return out[:1].upper() + out[1:]


def plain(value: Any) -> str:
    """Any recorded value as readable text. Nothing is dropped, only laid out."""
    if value is None:
        return ""
    if isinstance(value, bool):
        return "Yes" if value else "No"
    if isinstance(value, float):
        return f"{value:,.2f}"
    if isinstance(value, dict):
        return "; ".join(f"{humanize(key)}: {text}" for key, text in ((k, plain(v)) for k, v in value.items()) if text)
    if isinstance(value, (list, tuple)):
        return "; ".join(text for text in map(plain, value) if text)
    return str(value).strip()


def short_date(value: Any) -> str:
    """The day from a recorded timestamp such as 2026-12-29 10:15 SAST or an ISO string."""
    text = str(value or "").strip()
    match = re.match(r"^(\d{4}-\d{2}-\d{2})(?:[T ].*)?$", text)
    if match:
        try:
            date.fromisoformat(match.group(1))
            return match.group(1)
        except ValueError:
            return text
    return text


def put(cell, value: Any) -> None:
    """Write a value as data. Text that starts with = stays text and is never run as a formula."""
    if isinstance(value, str):
        value = ILLEGAL_CHARACTERS_RE.sub("", value)
        if not value:
            cell.value = None
            return
        cell.value = value
        if value.startswith("="):
            cell.data_type = "s"
        return
    cell.value = value


def apply_print_setup(ws, *, landscape: bool = True) -> None:
    ws.views.sheetView[0].showGridLines = True
    ws.page_setup.orientation = ws.ORIENTATION_LANDSCAPE if landscape else ws.ORIENTATION_PORTRAIT
    ws.page_setup.paperSize = ws.PAPERSIZE_A4
    ws.sheet_properties.pageSetUpPr.fitToPage = True
    ws.page_setup.fitToWidth = 1
    ws.page_setup.fitToHeight = 0
    ws.page_margins.left = ws.page_margins.right = 0.4
    ws.page_margins.top = 0.5
    ws.page_margins.bottom = 0.75
    ws.page_margins.footer = 0.4
    ws.print_title_rows = "1:1"  # Every printed page names its paper.


def style_box(ws, row: int, start_col: int, end_col: int, *, fill=None, border=BOX, font_obj=None) -> None:
    for col in range(start_col, end_col + 1):
        c = ws.cell(row, col)
        c.border = border
        if fill is not None:
            c.fill = fill
        if font_obj is not None:
            c.font = font_obj


class Column:
    """One table column. ``kind`` is text, money, count, percent or tick."""

    def __init__(self, label: str, kind: str = "text", *, width: float = 0, total: bool = False, span: int = 1):
        self.label = label
        self.kind = kind
        self.width = width or {"money": 15, "count": 11, "percent": 10, "tick": 11}.get(kind, 16)
        self.total = total
        self.span = span


class Tick:
    """A tickmark with an optional cross-reference."""

    def __init__(self, tick: str = "", ref: str = ""):
        self.tick = tick
        self.ref = ref


class Formula:
    """A formula in which ``{Label}`` stands for the cell of that column in the same row."""

    def __init__(self, template: str):
        self.template = template


class Link:
    """Text that jumps to another sheet of the same workbook."""

    def __init__(self, text: str, sheet: str):
        self.text = text
        self.sheet = sheet


class Edit:
    """A value the auditor types, and where it is kept.

    ``path`` starts at ``section`` or ``lead`` and goes down by key. A dict in it picks the entry of a list that
    has those values, so a typed value still lands on the right row after another row was added. ``raw`` is what
    is kept when the cell shows it in other words. The exported file holds the value alone.
    """

    def __init__(self, value: Any, path: list, kind: str = "text", *, options: str = "", raw: Any = None):
        self.value = value
        self.path = path
        self.kind = kind
        self.options = options
        self.raw = value if raw is None else raw


def bare(value: Any) -> Any:
    return value.value if isinstance(value, Edit) else value


class EntryRow(list):
    """An empty line at the end of a table to type the next entry on. Only the screen has it."""


class Live:
    """What the screen knows about a workbook beyond its cells: where to type, and which rows Excel doesn't get."""

    def __init__(self):
        self.edits: dict[str, dict[str, Edit]] = {}
        self.spare: dict[str, set[int]] = {}
        self.heads: dict[str, list[tuple[int, int, int]]] = {}
        self.parts: dict[str, list[tuple[int, str]]] = {}
        self.blank: set[str] = set()
        self.keys: dict[str, str] = {}


class PaperSheet:
    """Writes one paper from the top down."""

    def __init__(self, ws, widths: list[float], ref: str):
        self.ws = ws
        self.widths = widths
        self.cols = len(widths)
        self.row = 1
        self.tick_words = getattr(ws.parent, "tick_words", None)  # Set when the paper says its ticks in words.
        self.labels = getattr(ws.parent, "word_labels", None) or {}
        self.live: Live | None = getattr(ws.parent, "live", None)
        self.spare = False  # Rows written now are for the screen alone.
        for idx, width in enumerate(widths, start=1):
            ws.column_dimensions[get_column_letter(idx)].width = width
        apply_print_setup(ws, landscape=True)
        ws.oddFooter.left.text = ref.replace("&", "&&")
        ws.oddFooter.right.text = "Page &P of &N"

    def _lines(self, text: Any, start: int, end: int, size: int = 10) -> int:
        chars = max(3.0, sum(self.widths[start - 1:end]) * 10 / size - 1.5)
        return sum(max(1, math.ceil(len(part) * 1.06 / chars)) for part in str(text or "").split("\n"))

    def _height(self, row: int, lines: int, minimum: float = 19.0) -> None:
        self.ws.row_dimensions[row].height = min(MAX_ROW_HEIGHT, max(minimum, lines * _LINE_POINTS + 6))

    def gap(self, rows: int = 1) -> None:
        for row in range(self.row, self.row + rows):
            self._note_spare(row)
        self.row += rows

    def _note_spare(self, row: int) -> None:
        if self.live is not None and self.spare:
            self.live.spare.setdefault(self.ws.title, set()).add(row)

    def _editable(self, cell, value: Any) -> Any:
        """The value itself. Where the screen is being built, it also remembers what is typed in this cell."""
        if not isinstance(value, Edit):
            return value
        if self.live is not None:
            self.live.edits.setdefault(self.ws.title, {})[cell.coordinate] = value
        return value.value

    def title(self, left: str, right: str) -> None:
        ws, row = self.ws, self.row
        middle = max(1, math.ceil(self.cols * 0.55))
        ws.merge_cells(start_row=row, start_column=1, end_row=row, end_column=middle)
        ws.merge_cells(start_row=row, start_column=middle + 1, end_row=row, end_column=self.cols)
        style_box(ws, row, 1, self.cols, fill=NAVY_FILL)
        put(ws.cell(row, 1), left)
        put(ws.cell(row, middle + 1), right)
        ws.cell(row, 1).font = Font(name=FONT_NAME, bold=True, size=11, color="FFFFFF")
        ws.cell(row, middle + 1).font = Font(name=FONT_NAME, bold=True, size=10, color="FFFFFF")
        ws.cell(row, 1).alignment = Alignment(vertical="center", wrap_text=True)
        ws.cell(row, middle + 1).alignment = Alignment(horizontal="right", vertical="center", wrap_text=True)
        self._height(row, max(self._lines(left, 1, middle, 11), self._lines(right, middle + 1, self.cols)), 24)
        self._note_spare(row)
        self.row += 1

    def banner(self, text: str) -> None:
        ws, row = self.ws, self.row
        ws.merge_cells(start_row=row, start_column=1, end_row=row, end_column=self.cols)
        style_box(ws, row, 1, self.cols, fill=SECTION_BANNER_FILL)
        put(ws.cell(row, 1), text)
        ws.cell(row, 1).font = Font(name=FONT_NAME, bold=True, size=10, color=NAVY_HEX)
        ws.cell(row, 1).alignment = Alignment(vertical="center")
        ws.row_dimensions[row].height = 20
        self._note_spare(row)
        if self.live is not None:
            self.live.parts.setdefault(ws.title, []).append((row, text))
        self.row += 1

    def _label_end(self, start: int, end: int) -> int:
        """Labels take a second narrow column so that a word isn't broken in two."""
        last = start
        while sum(self.widths[start - 1:last]) < 13 and last + 1 < end:
            last += 1
        return last

    def _pair(self, row: int, label_col: int, start: int, end: int, label: str, value: Any) -> int:
        ws = self.ws
        if start - 1 > label_col:
            ws.merge_cells(start_row=row, start_column=label_col, end_row=row, end_column=start - 1)
            style_box(ws, row, label_col, start - 1)
        put(ws.cell(row, label_col), label)
        ws.cell(row, label_col).font = font(True, 9)
        ws.cell(row, label_col).fill = SUBHEADER_FILL
        ws.cell(row, label_col).border = BOX
        ws.cell(row, label_col).alignment = Alignment(vertical="center", wrap_text=True)
        if end > start:
            ws.merge_cells(start_row=row, start_column=start, end_row=row, end_column=end)
        style_box(ws, row, start, end, fill=WHITE_FILL)
        cell = ws.cell(row, start)
        value = self._editable(cell, value)
        if isinstance(value, Link):
            self._link(cell, value)
            value = value.text
        elif isinstance(value, Formula):
            cell.value, cell.font = value.template, font(False, 10)
            cell.number_format = COUNT if "COUNT" in value.template else NUM
            cell.alignment = Alignment(horizontal="left", vertical="center")
            return self._lines(label, label_col, start - 1, 9)
        else:
            put(cell, value)
            cell.font = font(False, 10)
        numeric = isinstance(value, (int, float)) and not isinstance(value, bool)
        if numeric:
            cell.number_format = NUM
        cell.alignment = Alignment(horizontal="left" if numeric else None, vertical="center", wrap_text=True)
        return max(self._lines(label, label_col, start - 1, 9), self._lines(value, start, end))

    def pairs(self, items: list[tuple[str, Any]], across: int = 1) -> None:
        """Label and value cells, ``across`` pairs to a row. Long values go on to further rows."""
        edges = [round(self.cols * part / across) for part in range(across + 1)]
        slots = [(left + 1, max(left + 2, right)) for left, right in zip(edges, edges[1:])]
        for index in range(0, len(items), across):
            chunk = items[index:index + across]
            pieces = [self._pieces(value, self._label_end(*slot) + 1, slot[1]) for (_, value), slot in zip(chunk, slots)]
            for part in range(max(len(piece) for piece in pieces)):
                lines = 1
                for (label, _), piece, (label_col, end) in zip(chunk, pieces, slots):
                    text = piece[part] if part < len(piece) else None
                    lines = max(lines, self._pair(self.row, label_col, self._label_end(label_col, end) + 1, end,
                                                  label if part == 0 else f"{label} (continued)", text))
                self._height(self.row, lines)
                self._note_spare(self.row)
                self.row += 1

    def _pieces(self, value: Any, start: int, end: int) -> list:
        limit = int((MAX_ROW_HEIGHT - 6) / _LINE_POINTS) - 1
        if isinstance(value, Edit):
            first, *more = self._pieces(value.value, start, end)
            return [Edit(first, value.path, value.kind, options=value.options, raw=value.raw), *more]
        if not isinstance(value, str) or self._lines(value, start, end) <= limit:
            return [value]
        pieces, current = [], ""
        for word in re.split(r"(?<=\s)", value):
            if current and self._lines(current + word, start, end) > limit:
                pieces.append(current.rstrip())
                current = ""
            current += word
        return [*pieces, current.rstrip()]

    def note(self, text: str, *, warn: bool = False) -> None:
        ws, row = self.ws, self.row
        ws.merge_cells(start_row=row, start_column=1, end_row=row, end_column=self.cols)
        put(ws.cell(row, 1), text)
        ws.cell(row, 1).font = Font(name=FONT_NAME, size=9, italic=not warn, bold=warn, color=RED_HEX if warn else "404040")
        ws.cell(row, 1).alignment = Alignment(vertical="center", wrap_text=True)
        self._height(row, self._lines(text, 1, self.cols, 9), 16)
        self._note_spare(row)
        self.row += 1

    def _link(self, cell, link: Link) -> None:
        put(cell, link.text)
        target = link.sheet.replace("'", "''")
        cell.hyperlink = Hyperlink(ref=cell.coordinate, location=f"'{target}'!A1", display=link.text)
        cell.font = Font(name=FONT_NAME, size=10, color=BLUE_HEX, underline="single")

    def _spans(self, columns: list[Column]) -> list[tuple[int, int]]:
        spans, start = [], 1
        for column in columns:
            spans.append((start, start + column.span - 1))
            start += column.span
        return spans

    def groups(self, items: list[tuple[str, int]]) -> None:
        """Dark bands over a table, each naming the columns under it."""
        start = 1
        for text, width in items:
            end = start + width - 1
            if end > start:
                self.ws.merge_cells(start_row=self.row, start_column=start, end_row=self.row, end_column=end)
            style_box(self.ws, self.row, start, end, fill=NAVY_FILL)
            cell = self.ws.cell(self.row, start)
            put(cell, text)
            cell.font = Font(name=FONT_NAME, bold=True, size=9, color="FFFFFF")
            cell.alignment = Alignment(horizontal="center", vertical="center")
            start = end + 1
        self.ws.row_dimensions[self.row].height = 19
        self._note_spare(self.row)
        self.row += 1
        self.grouped = self.row

    def table(self, columns: list[Column], rows: list[list], *, total: str = "", totals: dict | None = None) -> dict:
        """Write a table and return where it went: first and last data row, total row and column letters.

        ``total`` labels a total row. It adds every column marked ``total`` with a SUM and
        writes the formulas in ``totals`` for the others, where {first} and {last} are the data rows.
        """
        ws = self.ws
        spans = self._spans(columns)
        letters = {column.label: get_column_letter(start) for column, (start, _) in zip(columns, spans)}
        lines = 1
        for column, (start, end) in zip(columns, spans):
            if end > start:
                ws.merge_cells(start_row=self.row, start_column=start, end_row=self.row, end_column=end)
            style_box(ws, self.row, start, end, fill=HEADER_FILL)
            cell = ws.cell(self.row, start)
            label = self.labels.get(column.label, column.label)
            put(cell, label)
            cell.font = font(True, 9)
            cell.alignment = Alignment(horizontal={"text": "left", "tick": "center"}.get(column.kind, "right"),
                                       vertical="center", wrap_text=True, indent=0 if column.kind in {"text", "tick"} else 1)
            lines = max(lines, self._lines(label, start, end, 9))
        self._height(self.row, lines, 21)
        self._note_spare(self.row)
        header_row = self.row
        self.row += 1
        first = self.row
        for values in rows:
            if isinstance(values, EntryRow) and self.live is not None:
                self.live.spare.setdefault(ws.title, set()).add(self.row)
            self._note_spare(self.row)
            lines = 1
            for column, (start, end), value in zip(columns, spans, values):
                lines = max(lines, self._cell(self.row, column, start, end, value, letters))
            self._height(self.row, lines)
            self.row += 1
        last = self.row - 1
        result = {"first": first, "last": last, "total": None, "letters": letters}
        if total and rows:
            for index, (column, (start, end)) in enumerate(zip(columns, spans)):
                value: Any = None
                if index == 0:
                    value = total
                elif totals and column.label in totals:
                    value = totals[column.label]
                    if isinstance(value, Formula):
                        value = Formula(value.template.replace("{first}", str(first)).replace("{last}", str(last)))
                elif column.total:
                    letter = letters[column.label]
                    value = Formula(f"=SUM({letter}{first}:{letter}{last})")
                self._cell(self.row, column if index else Column(""), start, end, value, letters)
                for col in range(start, end + 1):
                    cell = ws.cell(self.row, col)
                    cell.fill, cell.border = TOTAL_FILL, TOTAL_BORDER
                    if column.kind != "tick":
                        cell.font = font(True, 10)
            self._height(self.row, self._lines(total, *spans[0]), 20)
            self._note_spare(self.row)
            result["total"] = self.row
            self.row += 1
        result["header"] = header_row
        if self.live is not None:
            top = header_row - 1 if getattr(self, "grouped", 0) == header_row else header_row
            self.live.heads.setdefault(ws.title, []).append((top, header_row, self.row - 1))
        return result

    def _cell(self, row: int, column: Column, start: int, end: int, value: Any, letters: dict) -> int:
        ws = self.ws
        if end > start:
            ws.merge_cells(start_row=row, start_column=start, end_row=row, end_column=end)
        style_box(ws, row, start, end)
        cell = ws.cell(row, start)
        cell.font = font(False, 10)
        value = self._editable(cell, value)
        numeric = column.kind in {"money", "count", "percent"}
        text = value
        if isinstance(value, Tick):
            words = self.tick_words
            if words is not None:
                text = "; ".join(words.get(mark, mark) for mark in value.tick.split())
                put(cell, text or None)
                cell.alignment = Alignment(vertical="center", wrap_text=True)
                return self._lines(text, start, end)
            write_tick(cell, value.tick, cross_ref=value.ref)
            return self._lines(f"{value.tick} {value.ref}".strip(), start, end)
        if isinstance(value, Link):
            self._link(cell, value)
            text = value.text
        elif isinstance(value, Formula):
            formula = value.template
            for label, letter in letters.items():
                formula = formula.replace("{" + label + "}", f"{letter}{row}")
            cell.value = formula
            text = ""
        elif numeric:
            number = to_float(value, None)
            put(cell, number if number is not None else plain(value) or None)
            text = "" if number is not None else plain(value)
        else:
            text = plain(value)
            put(cell, text or None)
        if numeric and not isinstance(cell.value, str) or isinstance(value, Formula):
            cell.number_format = {"count": COUNT, "percent": PERCENT}.get(column.kind, NUM if numeric else "General")
        horizontal = "right" if numeric else "center" if column.kind == "tick" else None
        cell.alignment = Alignment(horizontal=horizontal, vertical="center", wrap_text=True, indent=1 if numeric else 0)
        return self._lines(text, start, end)
