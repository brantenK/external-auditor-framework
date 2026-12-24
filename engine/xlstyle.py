"""Workbook styling for External Auditor Framework drafts.

Local copy of the Arial, grey-header, accounting-number format used by audit
working-paper exports.
"""

from openpyxl.styles import Alignment, Border, Font, PatternFill, Side

FONT_NAME = "Arial"
NUM = '#,##0.00;(#,##0.00);"-"'
HEADER_FILL = PatternFill("solid", fgColor="D9D9D9")
_thin = Side(style="thin", color="808080")
BOX = Border(top=_thin, bottom=_thin, left=_thin, right=_thin)


def font(bold: bool = False, size: int = 10) -> Font:
    return Font(name=FONT_NAME, bold=bold, size=size)


def header(ws, row: int, labels, start_col: int = 1) -> None:
    for offset, label in enumerate(labels):
        cell = ws.cell(row, start_col + offset, label)
        cell.font = font(True)
        cell.fill = HEADER_FILL
        cell.border = BOX
        cell.alignment = Alignment(wrap_text=True, vertical="center")
