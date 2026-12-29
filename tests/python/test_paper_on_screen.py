"""The paper on the screen is the paper that Excel gets: the same sheets, cells, formulas and widths."""
from __future__ import annotations

import copy
import json
import sys
import tempfile
import unittest
from pathlib import Path

from openpyxl import load_workbook

REPO_ROOT = Path(__file__).resolve().parents[2]
sys.path[:0] = [str(REPO_ROOT / "engine"), str(Path(__file__).resolve().parent)]

import wp_export as wpe  # noqa: E402
from test_complete_papers import FIGURES, SIGNED, engagement  # noqa: E402

PAPERS = [{"ref": f"750.{number}0", "key": key, "name": name} for number, key, name in (
    (1, "procedures", "Procedures & risk"), (2, "disclosure", "Disclosure summary"), (3, "analytical", "Analytical"), (4, "occurrence", "Occurrence testing"),
    (5, "completeness", "Completeness"), (6, "cutoff", "Cut-off"), (7, "journals", "Journals & related parties"), (8, "presentation", "Presentation & disclosure"))]
PAPERS.append({"ref": "750.40-A", "key": "schedules", "name": "Invoices by class"})
CONTEXT = {"workingPapers": PAPERS, "taxRate": 0.15, "schedules": {"750.AGE": {"ref": "750.AGE", "title": "Supplier ageing", "fields": ["Supplier", "Over 90"]},
                                                                 "750.X": {"ref": "750.X", "title": "Not started", "fields": ["Item", "Amount", "Date seen"]}}}


def filled(**extra) -> dict:
    """Something on every paper of the section."""
    eng = engagement(review=SIGNED, **extra)
    lead = eng["sections"][0]["leadSheet"]
    end = int(eng["yearEnd"][:4])
    lead.update({"commentary": {"7600": "A new auditor was appointed."}, "cutoffByAccount": {"7600": {"linesTested": "3", "finding": "In the right year"}},
                 "cutoffRows": {"entries": {"after": [{"account": "7600", "amount": 900, "docNo": "A-9", "correctPeriod": "N", "comments": "Belongs to this year"}]}},
                 "matters": [{"matter": "Audit fee", "amount": 500, "status": "Open"}], "occurrenceConclusion": "The expenses happened.",
                 "fields": {"cmp.months": "All twelve months are there.", "jnl.gl.lines": "4", "concl.cutoff": "One invoice is in the wrong year.", "occ.cover.750.40-B": "Analytical review"}})
    lead["classes"][0]["disclosure"] = "Note 14"
    lead["classes"].append({"ref": "750.40-B", "class": "Repairs", "amountCy": 11000.0, "accountCodes": ["7700"], "rows": []})
    eng["glLines"] = [{"accountCode": "7600", "date": f"{end - (month > 2)}-{month:02d}-05", "debit": 3412.52, "credit": 0} for month in range(1, 13)]
    return eng


class PaperOnScreenTests(unittest.TestCase):
    maxDiff = None

    def both(self, eng: dict, code: str = "750", context: dict | None = None):
        with tempfile.TemporaryDirectory(prefix="eaf-screen-") as temp:
            path = wpe.export_working_paper_xlsx(copy.deepcopy(eng), code, Path(temp) / "paper.xlsx", figures=FIGURES, context=context or CONTEXT)
            book = load_workbook(path, rich_text=True)
        return book, wpe.sheet_model(wpe.build_working_paper(eng, code, figures=FIGURES, context=context or CONTEXT, live=True))

    def assert_same(self, book, model: dict) -> None:
        kept = [sheet for sheet in model["sheets"] if not sheet["blank"]]
        self.assertEqual([sheet["name"] for sheet in kept], book.sheetnames)
        for sheet in kept:
            ws = book[sheet["name"]]
            rows = [row for row in sheet["rows"] if row[0]]
            self.assertEqual([row[0] for row in rows], list(range(1, ws.max_row + 1)), sheet["name"])
            on_screen = {(row[0], cell["c"]): cell.get("f", cell.get("v")) for row in rows for cell in row[2] if "f" in cell or "v" in cell}
            in_excel = {(cell.row, cell.column): str(cell.value) if isinstance(cell.value, wpe.CellRichText) else cell.value for row in ws.iter_rows() for cell in row if cell.value is not None}
            self.assertEqual(on_screen, in_excel, sheet["name"])
            self.assertEqual([round(width, 6) for width in sheet["widths"]], [round(ws.column_dimensions[wpe.get_column_letter(col)].width, 6) for col in range(1, ws.max_column + 1)])

    def test_every_cell_on_the_screen_is_the_cell_in_excel(self) -> None:
        self.assert_same(*self.both(filled()))
        self.assert_same(*self.both(engagement()))

    def test_a_february_year_end_shows_the_same_paper(self) -> None:
        for year_end in ("2027-02-28", "2028-02-28", "2028-02-29"):
            eng = filled(yearEnd=year_end)
            book, model = self.both(eng)
            self.assert_same(book, model)
            months = next(sheet for sheet in model["sheets"] if sheet["key"] == "completeness")
            heads = next(row for row in months["rows"] if any(cell.get("v") == "Months with an entry" for cell in row[2]))
            self.assertEqual([cell["v"] for cell in heads[2]][2:14], ["Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec", "Jan", "Feb"], year_end)

    def test_what_is_typed_says_where_it_is_kept(self) -> None:
        _, model = self.both(filled())
        sheets = {sheet["key"]: sheet for sheet in model["sheets"]}

        def typed(key: str) -> dict:
            return {json.dumps(cell["e"]["p"]): cell["e"] for row in sheets[key]["rows"] for cell in row[2] if "e" in cell}
        self.assertEqual(typed("analytical")['["lead", "commentary", "7700"]']["k"], "text")
        invoice = '["lead", "classes", {"ref": "750.40-A"}, "rows", {"id": "L2"}, "doc", "excl"]'
        self.assertEqual(typed("occurrence")[invoice]["k"], "money")
        self.assertIn(invoice, typed("schedules"))
        self.assertEqual(typed("occurrence")['["lead", "classes", {"ref": "750.40-A"}, "rows", {"id": "L2"}, "work", "casts"]']["t"], "")  # Shown as Not tested yet, kept as nothing.
        self.assertIn('["schedule", "750.X", "rows", 0, "amount"]', typed("750.X"))
        self.assertTrue(sheets["750.X"]["blank"])
        self.assertFalse(sheets["750.AGE"]["blank"])

    def test_cutoff_lists_each_entry_and_has_its_own_conclusion(self) -> None:
        book, model = self.both(filled())
        cells = [cell.value for row in book["750.60 Cut-off"].iter_rows() for cell in row if cell.value is not None]
        for words in ("ENTRIES TESTED AFTER YEAR END", "A-9", "NO", "Belongs to this year", "One invoice is in the wrong year."):
            self.assertIn(words, cells)
        self.assertNotIn("ENTRIES TESTED BEFORE YEAR END", cells)
        self.assertNotIn("Concluded on the lead sheet", cells)
        self.assertIn("One invoice is in the wrong year.", [cell.value for row in book.worksheets[0].iter_rows() for cell in row])
        typed = {json.dumps(cell["e"]["p"]) for sheet in model["sheets"] if sheet["key"] == "cutoff" for row in sheet["rows"] for cell in row[2] if "e" in cell}
        self.assertIn('["lead", "cutoffRows", "entries", "before", 0, "docNo"]', typed)
        self.assertIn('["lead", "cutoffRows", "entries", "after", 1, "docNo"]', typed)

    def test_the_entries_can_be_typed_before_any_is_listed(self) -> None:
        eng = filled()
        del eng["sections"][0]["leadSheet"]["cutoffRows"]
        book, model = self.both(eng)
        self.assert_same(book, model)
        typed = {json.dumps(cell["e"]["p"]) for sheet in model["sheets"] if sheet["key"] == "cutoff" for row in sheet["rows"] for cell in row[2] if "e" in cell}
        self.assertIn('["lead", "cutoffRows", "entries", "before", 0, "comments"]', typed)

    def test_the_procedures_sheet_links_each_one_to_its_work(self) -> None:
        eng = filled()
        eng["sections"][0]["procedures"] = [{"id": "P1", "ref": "CO8", "text": "Test cut-off.", "status": "Tested", "schedule": "750.60", "assertionId": "cutoff"},
                                            {"id": "P2", "ref": "L1", "text": "Agree the balances.", "status": "Planned", "assertionId": "_lead"}]
        eng.setdefault("planning", {})["risks"] = [{"section": "750", "assertion": "cutoff", "description": "Costs in the wrong year", "rating": "High", "response": "Read January invoices"}]
        book, model = self.both(eng)
        self.assert_same(book, model)
        sheet = book["750.10 Procedures & risk"]
        found = {cell.value: cell for row in sheet.iter_rows() for cell in row if cell.value is not None}
        self.assertIn("Costs in the wrong year", found)
        plan = next(one for one in model["sheets"] if one["key"] == "procedures")
        self.assertNotIn("Rounding note", [cell.get("v") for row in plan["rows"] for cell in row[2]])  # No empty boxes above the plan.
        self.assertIn("750.60 Cut-off", found["750.60"].hyperlink.location)
        self.assertIn("750 Lead sheet", found["Lead sheet"].hyperlink.location if found["Lead sheet"].hyperlink else [cell for row in sheet.iter_rows() for cell in row if cell.value == "Lead sheet" and cell.hyperlink][0].hyperlink.location)

    def test_every_paper_has_somewhere_to_type(self) -> None:
        _, model = self.both(engagement())
        for sheet in model["sheets"]:
            if sheet["key"] not in {"", "presentation"}:
                self.assertTrue(any("e" in cell for row in sheet["rows"] for cell in row[2]), sheet["name"])


if __name__ == "__main__":
    unittest.main()
