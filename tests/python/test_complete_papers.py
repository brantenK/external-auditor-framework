"""An exported working paper has to stand on its own: schedules, sign-offs, population, ticks and references."""
from __future__ import annotations

import copy
import json
import sys
import tempfile
import types
import unittest
from datetime import date
from pathlib import Path
from unittest import mock

from openpyxl import load_workbook

REPO_ROOT = Path(__file__).resolve().parents[2]
ENGINE_DIR = REPO_ROOT / "engine"
if str(ENGINE_DIR) not in sys.path:
    sys.path.insert(0, str(ENGINE_DIR))

import audit_engine as ae  # noqa: E402
import wp_export as wpe  # noqa: E402
import wp_schedules as wps  # noqa: E402
from standards import year_start  # noqa: E402

TB = """accountCode,accountName,debit,credit
1100,Trade receivables,48210.55,
2300,Accrued expenses,,9120.40
7600,Audit fee,31750.25,
7700,Repairs,12000.00,
4000,Revenue,,82840.40
"""

SIGNED = {
    "prepared": {"requestedBy": "Lindiwe Prep", "actor": "Preparer", "role": "preparer", "date": "2027-02-01 09:00", "revision": "rev-1"},
    "reviewed": {"requestedBy": "Sipho Senior", "actor": "Senior reviewer", "role": "reviewer", "date": "2027-02-03 10:00", "revision": "rev-1"},
    "final": {"principal": "partner-key", "requestedBy": "Pat Partner", "role": "partner", "date": "2027-02-05 11:00", "revision": "rev-1"},
}


def engagement(**extra) -> dict:
    """A fictional file with work recorded in every shape the app uses."""
    base = {
        "clientName": "Synthetic Papers Ltd", "yearEnd": "2026-12-31", "framework": "IFRS for SMEs", "revision": "rev-1", "review": {}, "history": [],
        "materiality": {"om": 33000, "pm": 24000, "ct": 1600},
        "sections": [{
            "code": "750", "name": "Other expenses", "type": "IS", "assertions": ["occurrence", "cutoff"],
            "procedures": [
                {"ref": "O1", "text": "Vouch selected expenses to supplier invoices.", "assertionLabel": "Occurrence", "status": "Tested", "evidenceRef": "EV-1", "result": "All agreed"},
                {"ref": "A1", "text": "Perform an analytical review of monthly movements.", "status": "Verified", "evidenceRef": "EV-1"},
                {"ref": "G1", "text": "Consider whether going concern doubts affect this balance and document the assessment.", "status": "Tested", "evidenceRef": "EV-1"},
                {"ref": "C1", "text": "Recalculate the accrual.", "status": "Planned"},
            ],
            "leadSheet": {
                "accounts": [
                    {"code": "7600", "name": "Audit fee", "unadjusted": 31750.25, "adjustments": 9200.0, "cy": 40950.25, "py": 30000.0, "adjustmentRefs": ["JNL-0001"]},
                    {"code": "7700", "name": "Repairs", "unadjusted": 11000.0, "cy": 11000.0, "py": 9000.0},
                ],
                "conclusion": "Expenses are fairly stated.",
                "schedules": {
                    "750.AGE": {"title": "Supplier ageing", "status": "Complete", "rows": [{"supplier": "Acme Fasteners", "over90": 1234.5}, {"supplier": "Bolt & Co", "over90": 765.5}],
                                "notes": "Two old balances", "conclusion": "Ageing agrees to the ledger.", "customField": "Kept for later"},
                    "750.NEW": {"title": "Opened and left", "status": "Draft", "rows": []},
                },
                "classes": [{
                    "ref": "750.40-A", "class": "Professional fees", "accountCodes": ["7600"], "conclusion": "Vouched without exception.",
                    "rows": [
                        {"id": "L1", "sampleId": "S-01", "origin": "sample", "date": "2026-03-04", "description": "Audit fee interim", "excl": 1000.0, "vat": 150.0,
                         "doc": {"invoiceNumber": "INV-77", "supplier": "Northwind Assurance LLP", "date": "2026-03-04", "excl": 1000.0, "vat": 150.0, "incl": 1150.0},
                         "work": {"vatCorrect": "Tax shown", "casts": "Yes", "capital": "No", "companyName": "Yes", "classification": "Yes"}},
                        {"id": "L2", "sampleId": "S-02", "origin": "sample", "description": "Audit fee final", "excl": 2000.0,
                         "doc": {"invoiceNumber": "INV-78", "supplier": "Northwind Assurance LLP", "excl": 1900.0}, "work": {"vatCorrect": "Tax shown"}},
                        {"id": "L3", "description": "Not selected", "excl": 55.0},
                    ]}],
            },
        }],
        "samples": [{"sampleId": f"S-{n:02d}", "section": "750", "reference": f"GL-{n}", "amount": 100.0 * n, "description": f"Item {n}"} for n in range(1, 11)],
        "sampleDesigns": [{"designId": "SD-1", "section": "750", "paper": "750.40", "approvedMethod": "systematic", "populationCount": 114, "eligibleTotal": 61000.0,
                           "excludedCount": 4, "creditCount": 0, "keyItemCount": 3, "start": 5, "interval": 10, "effectiveSize": 10, "eligibleCoveragePct": 9.0}],
        "exceptions": [
            {"id": "EX-1", "section": "750 - Other expenses", "description": "Invoice INV-78 is 100.00 less than the ledger", "amount": 100.0, "status": "Open"},
            {"id": "EX-2", "section": "750", "title": "Late accrual", "expected": 500.0, "actual": 740.0, "status": "Cleared", "clearedEvidence": "EV-1"},
        ],
        "journals": [{"id": "JNL-0001", "type": "AUD", "status": "Posted", "amount": 9200, "drAccount": "7600 - Audit fee", "crAccount": "2300", "basis": "Accrue audit fee"}],
        "tbRecons": [{"accountCode": "7600", "accountName": "Audit fee", "section": "750", "tbBalance": 31750.25, "glClosing": 31750.25, "status": "Agreed"}],
        "misstatementSummary": {"items": [{"id": "EX-1", "source": "exception", "amount": 100.0, "classification": "factual", "status": "Open"}], "uncorrected": 100.0, "corrected": 0},
        "evidence": [{"ref": "EV-1", "title": "Supplier invoices", "file": "invoices.pdf", "sha256": "ab" * 32}],
    }
    base.update(extra)
    return base


AGEING, CLASS_A = "750.AGE Supplier ageing", "750.40-A Professional fees"  # The tabs say which paper it is.
FIGURES = {"sources": [{"kind": "Trial balance", "file": "tb.csv", "period": "FY2026", "rows": 5}],
           "trialBalance": {"7600": {"unadjusted": 31750.25, "adjusted": 40950.25}, "7700": {"unadjusted": 12000.0, "adjusted": 12000.0}},
           "priorTrialBalance": {"7600": 30000.0, "7700": 8000.0}}


class CompletePaperTests(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory(prefix="eaf-papers-")
        self.addCleanup(self.tmp.cleanup)

    def export(self, eng: dict | None = None, code: str = "750", in_words: bool = False, **options):
        with mock.patch.object(wpe, "IN_WORDS", in_words):  # The ticks themselves are tested here, so they are left as they are.
            path = wpe.export_working_paper_xlsx(eng or engagement(), code, Path(self.tmp.name) / "paper.xlsx", figures=FIGURES, **options)
        self.assertTrue(wpe.verify_workbook_casts(path)["ok"], wpe.verify_workbook_casts(path))
        return load_workbook(path)

    @staticmethod
    def text(source) -> str:
        sheets = source.worksheets if hasattr(source, "worksheets") else [source]
        return "\n".join(str(cell.value) for ws in sheets for row in ws.iter_rows() for cell in row if cell.value is not None)

    @staticmethod
    def rows(ws) -> list[list]:
        return [[cell.value for cell in row] for row in ws.iter_rows()]

    def row(self, ws, first) -> list:
        return next(row for row in self.rows(ws) if row[0] == first)

    def beside(self, ws, label) -> str:
        cell = next(cell for row in ws.iter_rows() for cell in row if cell.value == label)
        merged = next((area for area in ws.merged_cells.ranges if cell.coordinate in area), None)
        return str(ws.cell(cell.row, (merged.max_col if merged else cell.column) + 1).value or "")

    # --- occurrence testing ---

    def test_the_occurrence_items_say_what_the_screen_says(self) -> None:
        cases = json.loads((REPO_ROOT / "tests" / "fixtures" / "occurrence-cases.json").read_text(encoding="utf-8"))
        found = [{"id": item["row"]["id"], "marks": item["marks"],
                  "gap": item["gap"], "open": item["open"], "proven": item["proven"], "queries": item["queries"], "difference": item["difference"], "result": item["result"],
                  "tests": [list(row) for row in wps.occurrence_tests(item, cases["taxRate"], cases["company"])]}
                 for item in wps.occurrence_items(cases["lead"], cases["yearEnd"], cases["taxRate"])]
        self.assertEqual(found, cases["expected"])

    def test_the_occurrence_sheet_sets_the_ledger_beside_the_invoice(self) -> None:
        cases = json.loads((REPO_ROOT / "tests" / "fixtures" / "occurrence-cases.json").read_text(encoding="utf-8"))
        eng = engagement(yearEnd=cases["yearEnd"])
        eng["sections"][0]["leadSheet"] = cases["lead"]
        papers = {"workingPapers": [{"ref": "750.40", "key": "occurrence", "name": "Occurrence testing"}, {"ref": "750.40-A", "key": "schedules", "name": "Invoices by class"}],
                  "taxRate": cases["taxRate"]}
        book = self.export(eng, context=papers)
        self.assertIn("750.40 Occurrence testing", book.sheetnames)
        ws = book["750.40 Occurrence testing"]
        said = self.text(ws)
        for words in ("Kopanong Park", "KIP-3", "The invoice is 300.00 less than the ledger.", "EXC-0001", "Bank charges", "A provision, supported by the attorney's letter.",
                      "The expenses tested happened and belong to the client.", "Tax treated correctly", "Invoice casts", "Capital in nature", "In name of company", "Classification correct",
                      "WHAT WAS TESTED ON EACH ITEM", "15% of 11,400.00 is 1,710.00", "Does not apply, there is no invoice", "No, it belongs to last year"):
            self.assertIn(words, said)

    def test_what_became_of_an_error_is_said_with_its_effect_on_profit(self) -> None:
        cases = json.loads((REPO_ROOT / "tests" / "fixtures" / "exception-outcomes.json").read_text(encoding="utf-8"))
        eng = {key: cases[key] for key in ("journals", "exceptions", "materiality")}
        self.assertEqual([wpe.exception_outcome(eng, row) for row in eng["exceptions"]], cases["outcomes"])
        self.assertEqual(ae.misstatement_summary(eng)["totalUncorrected"], cases["uncorrected"])

    def test_the_completeness_paper_shows_each_month(self) -> None:
        eng = engagement()
        eng["glLines"] = [{"accountCode": "7700", "date": f"2026-{month:02d}-15", "debit": 1000.0, "credit": 0} for month in range(1, 12)]
        eng["sections"][0]["leadSheet"]["fields"] = {"cmp.months": "December's repair is missing and was asked about."}
        papers = {"workingPapers": [{"ref": "750.50", "key": "completeness", "name": "Completeness"}, {"ref": "750.60", "key": "cutoff"}]}
        ws = self.export(eng, context=papers)["750.50 Completeness"]
        repairs = next(row for row in self.rows(ws) if row[0] == "7700" and row.count(1000) == 11)
        self.assertIn(11, repairs)
        self.assertIn("December's repair is missing and was asked about.", self.text(ws))

    # --- schedules ---

    def test_every_recorded_value_on_a_schedule_is_exported(self) -> None:
        book = self.export()
        self.assertIn(AGEING, book.sheetnames)
        text = self.text(book[AGEING])
        for value in ("Acme Fasteners", "1234.5", "Bolt & Co", "765.5", "Two old balances", "Ageing agrees to the ledger.", "Kept for later"):
            self.assertIn(value, text)
        vouching = self.text(book[CLASS_A])
        for value in ("INV-77", "Northwind Assurance LLP", "INV-78", "Vouched without exception.", "1 of 2 items agree"):
            self.assertIn(value, vouching)
        self.assertNotIn("Not selected", vouching)

    def test_a_blank_draft_is_listed_and_not_exported(self) -> None:
        book = self.export()
        self.assertNotIn("750.NEW", book.sheetnames)
        self.assertIn("nothing recorded on them: 750.NEW", self.text(book.worksheets[0]))

    def test_the_newer_of_two_saved_copies_is_exported(self) -> None:
        eng = engagement()
        section = eng["sections"][0]
        section["leadSheet"]["schedules"]["750.AGE"]["updatedAt"] = "2027-01-01T08:00:00Z"
        section["schedules"] = {"750.AGE": {**section["leadSheet"]["schedules"]["750.AGE"], "conclusion": "Changed by the agent.", "updatedAt": "2027-01-02T08:00:00Z"}}
        self.assertIn("Changed by the agent.", self.text(self.export(eng)[AGEING]))

    def test_the_catalogue_supplies_titles_and_the_fresh_result(self) -> None:
        context = {"schedules": {"750.AGE": {"ref": "750.AGE", "internationalRef": "IS-70.9", "title": "Creditors ageing", "prompt": "Agree the ageing to the control account.",
                                             "result": {"status": "Exception", "blockers": ["Ageing differs from the ledger by 12.00"]}}}, "internationalRef": "IS-70"}
        text = self.text(self.export(context=context))
        for value in ("Creditors ageing", "Agree the ageing to the control account.", "Ageing differs from the ledger by 12.00", "750 / IS-70"):
            self.assertIn(value, text)

    def test_a_total_row_typed_by_the_preparer_is_not_added_again(self) -> None:
        eng = engagement()
        eng["sections"][0]["leadSheet"]["schedules"]["750.AGE"]["rows"].append({"supplier": "Total", "over90": 2000.0})
        rows = [row for row in self.rows(self.export(eng)[AGEING]) if row[0] == "Total"]
        self.assertEqual(len(rows), 1)
        self.assertIn(2000.0, rows[0])

    def test_columns_are_wide_enough_for_their_figures(self) -> None:
        eng = engagement()
        section = eng["sections"][0]
        section["code"] = section["leadSheet"]["ref"] = "700"
        section["leadSheet"]["fields"] = {"gp.March.turnover": 1270000.0, "gp.March.cost": 762000.0, "sa.March.cy": 1270000.0, "sa.March.py": 1180000.0}
        section["leadSheet"]["totalCy"] = -1300000.0
        book = self.export(eng, "700")
        ws = book["700 Gross profit analysis"]
        header = next(row for row in ws.iter_rows() if row[0].value == "Month")
        for cell in header:
            if cell.value in ("Turnover", "Cost of sales", "Gross profit"):
                self.assertGreaterEqual(ws.column_dimensions[cell.column_letter].width, 14)
        self.assertEqual(self.beside(book["700 Sales analysis"], "Difference"), "30000")

    def test_months_run_from_the_start_of_the_financial_year(self) -> None:
        self.assertEqual(wps._months_for("2026-12-31")[0], "January")
        self.assertEqual(wps._months_for("2027-02-28")[0], "March")
        self.assertEqual(wps._months_for("2026/06/30")[0], "July")
        self.assertEqual(wps._months_for("")[0], "March")
        self.assertEqual(set(wps._months_for("2026-06-30")), set(wps._MONTHS))

    def test_a_done_procedure_with_a_blank_schedule_says_so(self) -> None:
        eng = engagement()
        eng["sections"][0]["procedures"] += [
            {"ref": "S1", "text": "Agree the note.", "status": "Tested", "evidenceRef": "EV-1", "schedule": "750.NEW"},
            {"ref": "S2", "text": "Agree the ageing.", "status": "Tested", "evidenceRef": "EV-1", "schedule": "750.AGE"},
        ]
        main = self.export(eng).worksheets[0]
        self.assertIn("Nothing is recorded on 750.NEW", self.row(main, "S1"))
        self.assertNotIn("Nothing is recorded", " ".join(map(str, self.row(main, "S2"))))

    def test_a_procedure_points_to_where_its_work_is_when_that_is_not_a_schedule(self) -> None:
        eng = engagement()
        section = eng["sections"][0]
        section["procedures"] += [{"ref": f"W{n}", "text": "Work.", "status": "Tested", "evidenceRef": "EV-1", "schedule": ref}
                                  for n, ref in enumerate(("750.40", "750.45", "750.60", "750.90"), 1)]
        eng["samples"][0]["paper"] = "750.45"
        papers = [{"ref": ref, "key": key} for ref, key in (("750.40", "schedules"), ("750.45", "other"), ("750.60", "cutoff"), ("750.90", "conclusion"))]
        main = self.export(eng, context={"workingPapers": papers}).worksheets[0]
        said = [" ".join(map(str, self.row(main, f"W{n}"))) for n in range(1, 5)]
        self.assertNotIn("Nothing is recorded", said[0])
        self.assertIn("section 5 of this sheet", said[1])
        self.assertIn("Nothing is recorded on 750.60", said[2])
        self.assertIn("conclusion on this sheet", said[3])

    def test_the_reworded_shared_steps_keep_their_ticks(self) -> None:
        self.assertEqual(wpe.procedure_tick({"text": "Agree each account on the lead sheet to the trial balance and the general ledger."}), "B^TB")
        self.assertEqual(wpe.procedure_tick({"text": "Compare each balance with last year. Explain every movement."}), "A^REV")

    def test_a_split_due_within_a_year_is_an_amount_and_its_total_heading_is_not_a_total_row(self) -> None:
        eng = engagement()
        eng["sections"][0]["leadSheet"]["schedules"]["750.AGE"]["rows"] = [
            {"Facility": "Term loan", "Due within year": "132000", "Long-term": "416000", "Total": "548000"}]
        book = self.export(eng)
        row = self.row(book[AGEING], "Term loan")
        self.assertIn(132000, row)
        self.assertIn(416000, row)

    def test_a_corrected_year_end_reaches_the_paper(self) -> None:
        eng = engagement()
        eng["yearEnd"] = "2027-02-28"
        eng["sections"][0]["leadSheet"]["yearEnd"] = "2026-12-31"  # Kept from before the correction.
        main = self.export(eng).worksheets[0]
        said = [str(cell.value) for row in main.iter_rows(max_row=8) for cell in row if cell.value]
        self.assertIn("2027-02-28", said)
        self.assertNotIn("2026-12-31", said)

    def test_a_procedure_names_the_risk_and_links_to_its_schedule(self) -> None:
        eng = engagement()
        eng["sections"][0]["procedures"] += [
            {"ref": "S1", "text": "Agree the ageing.", "status": "Planned", "schedule": "750.AGE", "risk": "Creditors are left out"},
            {"ref": "S2", "text": "Test cut-off.", "status": "Planned", "schedule": "750.60"},
        ]
        main = self.export(eng).worksheets[0]
        linked, unlinked = self.row(main, "S1"), self.row(main, "S2")
        self.assertIn("Risk: Creditors are left out", linked[1])
        self.assertEqual((linked[5], unlinked[5]), ("750.AGE", "750.60"))
        cells = {cell.value: cell.hyperlink for row in main.iter_rows() for cell in row if cell.column == 6}
        self.assertEqual(cells["750.AGE"].location, f"'{AGEING}'!A1")
        self.assertIsNone(cells["750.60"])

    # --- sign-offs ---

    def test_sign_offs_are_blank_until_recorded(self) -> None:
        main = self.export().worksheets[0]
        for label in ("Prepared by", "First review", "Final review"):
            self.assertEqual(self.beside(main, label), "")

    def test_recorded_sign_offs_print_on_every_paper(self) -> None:
        book = self.export(engagement(review={"revision": "rev-1", **SIGNED}))
        for name in (book.sheetnames[0], AGEING, CLASS_A, "Ledger tie-out", "Misstatements"):
            self.assertIn("Lindiwe Prep", self.beside(book[name], "Prepared by"))
            self.assertRegex(self.beside(book[name], "First review"), r"Sipho Senior, .*2027")
            self.assertIn("Pat Partner", self.beside(book[name], "Final review"))

    def test_a_sign_off_on_an_earlier_version_does_not_look_current(self) -> None:
        old = {"revision": "rev-1", **SIGNED}
        for changes in ({"reviewStale": True, "review": old}, {"revision": "rev-2", "review": old}, {"revision": "rev-2", "review": {"revision": "rev-2"}}):
            book = self.export(engagement(history=[{"review": old}], **changes))
            for name in (book.sheetnames[0], AGEING):
                self.assertEqual(self.beside(book[name], "First review"), "")
                self.assertEqual(self.beside(book[name], "Final review"), "")
                self.assertIn("First review recorded by Sipho Senior", self.text(book[name]))
                self.assertIn("no longer stands", self.text(book[name]))

    def test_initials_typed_on_a_schedule_are_not_a_sign_off(self) -> None:
        eng = engagement()
        eng["sections"][0]["leadSheet"]["schedules"]["750.AGE"]["firstReviewBy"] = "Typed Initials"
        self.assertNotIn("Typed Initials", self.text(self.export(eng)))

    # --- sample, ticks, references ---

    def test_the_sample_grid_shows_the_population_and_not_the_sample_size(self) -> None:
        row = self.row(self.export().worksheets[0], "750.40")
        self.assertEqual((row[2], row[3], row[4], row[6], row[10]), (114, 61000.0, 4, 3, 10))
        eng = engagement(sampleDesigns=[])
        text = self.text(self.export(eng).worksheets[0])
        self.assertIn("the population can't be shown", text)

    def test_procedure_ticks_match_the_work(self) -> None:
        main = self.export().worksheets[0]
        ticks = {ref: str(self.row(main, ref)[12] or "") for ref in ("O1", "A1", "G1", "C1")}
        self.assertEqual(ticks, {"O1": "VCINV", "A1": "AREV", "G1": "PDONE", "C1": ""})  # The part after ^ is printed small and raised.

    def test_an_invoice_that_differs_is_shown_before_tax(self) -> None:
        eng = engagement()
        eng["samples"] = [{"section": "750", "sampleId": "S-9", "amount": 3750.0, "date": "2026-04-25", "reference": "MKT-04", "evidenceRef": "EV-1"}]
        lead = next(sec for sec in eng["sections"] if sec["code"] == "750").setdefault("leadSheet", {})
        lead["classes"] = [{"ref": "750.40-A", "class": "Repairs", "rows": [{"id": "r9", "sampleId": "S-9", "origin": "sample", "excl": 3750.0,
                            "doc": {"invoiceNumber": "V-4", "supplier": "Vukani", "date": "2026-04-24", "excl": 3450.0, "vat": 517.5, "incl": 3967.5}, "work": {"vatCorrect": "Tax shown"}}]}]
        lead["testingRows"] = {}
        self.assertEqual(self.row(self.export(eng).worksheets[0], "S-9")[8], 3450.0)  # Not 3,967.50, though that is nearer to the ledger.
        lead["testingRows"] = {"S-9": {"sampleId": "S-9", "doc": lead["classes"][0]["rows"][0]["doc"], "result": "Exception"}}  # Entered on the sample alone.
        lead["classes"] = []
        self.assertEqual(self.row(self.export(eng).worksheets[0], "S-9")[8], 3450.0)

    # --- revenue ---

    def revenue(self, **lead):
        tests = {"invoice": [["delivery", "Delivery note or proof of service signed"], ["tax", "Recalculate {tax}"]], "credit": [["authorised", "Credit authorised"]]}
        section = {"code": "700", "name": "Revenue", "type": "IS", "procedures": [], "leadSheet": {"accounts": [{"code": "4000", "name": "Sales", "unadjusted": -900.0, "adjustments": 100.0, "cy": -800.0}], "totalCy": -800.0, **lead}}
        eng = engagement(sections=[section], samples=[
            {"sampleId": "S1", "section": "700", "paper": "700.70", "reference": "INV-7", "date": "2026-05-04", "description": "May sale", "amount": 500.0},
            {"sampleId": "S2", "section": "700", "paper": "700.75", "reference": "CRN-2", "date": "2026-06-04", "description": "June return", "amount": 40.0}])
        return self.export(eng, "700", context={"salesTests": tests, "workingPapers": [{"ref": "700.45", "key": "gross_profit"}, {"ref": "700.80", "key": "turnover_recon"}]})

    def test_each_sale_shows_every_test_by_its_name(self) -> None:
        book = self.revenue(testingRows={
            "S1": {"paper": "700.70", "doc": {"date": "2026-05-04", "docNumber": "7", "excl": 480.0, "vat": 72.0, "incl": 552.0, "deliveryNo": "DN-7", "evidenceRef": "EV-1"}, "ticks": {"delivery": "Y", "tax": "N", "6a": "Y"}, "result": "Exception"},
            "S2": {"paper": "700.75", "doc": {"date": "2026-06-04", "docNumber": "2", "excl": 40.0, "origInvoiceNo": "7"}, "ticks": {}}},
            fields={"concl.invoice_testing": "One sale differs."})
        sheets = {ws.title.split(" ")[0]: ws for ws in book.worksheets}
        sale = self.text(sheets["700.70"])
        for words in ("Delivery note or proof of service signed", "Recalculate tax", "Audit programme 6a", "DN-7", "One sale differs.", "NO"):
            self.assertIn(words, sale)
        head = next(row for row in self.rows(sheets["700.70"]) if "Difference" in row)
        item = self.row(sheets["700.70"], "S1")
        self.assertRegex(str(item[head.index("Difference")]), r"^=IF\(COUNT\(")
        credit = self.text(sheets["700.75"])
        self.assertIn("Credit authorised", credit)
        self.assertIn("Not tested", credit)
        self.assertNotIn("Audit programme", credit)
        lead = book.worksheets[0]
        self.assertIn(-40, self.row(lead, "S2"), "a credit note is a deduction beside the sales tested")
        self.assertIn(500, self.row(lead, "S1"))

    def test_a_correction_and_the_returns_agree_to_revenue(self) -> None:
        book = self.revenue(turnoverReconItems=[{"item": "Shipped in January", "amount": 100.0, "treatment": "Timing difference", "taxReconRef": "EV-1"}],
                            fields={"gp.March.turnover": "900", "gp.March.cost": "500", "gp.journals.turnover": "-100", "vat.March/April.sales": "850", "vat.March/April.exempt": "50"})
        sheets = {ws.title.split(" ")[0]: ws for ws in book.worksheets}
        said = lambda ref, label: [cell for cell in self.row(sheets[ref], label) if cell is not None][1]
        self.assertEqual(said("700.45", "Difference"), 0)
        self.assertIn("Journals", self.text(sheets["700.45"]))
        self.assertEqual(said("700.80", "Declared more or (less)"), 100)
        self.assertEqual(said("700.80", "Left to explain"), 0)

    def test_the_year_starts_on_the_right_day(self) -> None:
        cases = json.loads((Path(__file__).parents[1] / "fixtures/year-starts.json").read_text(encoding="utf-8"))
        for end, start in cases.items():
            self.assertEqual(year_start(date.fromisoformat(end)).isoformat(), start, end)
            year = end[:4]
            self.assertEqual([day.isoformat() for day in ae._period_bounds(f"FY{year}", end)], [start, end])
            wps.occurrence_items({"classes": []}, end, 0.15)
        self.assertEqual(ae._next_year_end("2027-02-28"), "2028-02-29")
        self.assertEqual(ae._next_year_end("2028-02-29"), "2029-02-28")
        self.assertEqual(ae._next_year_end("2026-06-15"), "2027-06-15")

    def test_no_paper_needs_a_key(self) -> None:
        self.assertIs(wpe.IN_WORDS, True)
        book = self.export(in_words=True, context={"taxRate": 0.15})
        ticks = {ref: str(self.row(book.worksheets[0], ref)[12] or "") for ref in ("O1", "A1", "G1", "C1")}
        self.assertEqual(ticks, {"O1": "Agrees to the invoice", "A1": "Analysed", "G1": "Performed as described", "C1": ""})
        for symbol in ("®", "✓", "✗", "BTB", "VCINV", "Tickmark", "PM ", "CY tick"):
            self.assertNotIn(symbol, self.text(book), symbol)
        self.assertEqual(set(wpe.TICK_WORDS), {row[0] for row in wpe.LEGEND_ROWS})

    def test_a_document_is_ticked_only_with_evidence_that_covers_the_amount(self) -> None:
        def tick(row: dict, *others) -> list[str]:
            table = wps._testing_table([{"ledgerAmount": 100.0, "result": "Agreed", **row}, *others])
            return [cell.tick if isinstance(cell, wpe.Tick) else "" for line in table.rows for cell in [line[13]]][:max(1, len(row.get("documents") or []))]

        invoice = {"docType": "Tax invoice", "docNumber": "INV-1", "excl": 100.0, "incl": 115.0}
        held = {**invoice, "evidenceRef": "EV-1"}
        half = {**held, "excl": 50.0, "incl": 57.5}
        self.assertEqual(tick({"doc": held}), ["V^CINV"])
        self.assertEqual(tick({"doc": invoice, "evidenceRef": "EV-1"}), ["V^CINV"])
        self.assertEqual(tick({"ledgerAmount": -115.0, "doc": held}), ["V^CINV"])
        self.assertEqual(tick({"documents": [half, half]}), ["V^CINV", "V^CINV"])
        for untraced in ({"doc": invoice}, {"doc": {**held, "excl": 90.0, "incl": 90.0}}, {"doc": held, "exceptionRef": "EX-1"},
                         {"doc": held, "ticks": {"6a": "N"}}, {"doc": {**held, "docType": "Proforma"}}, {"doc": held, "result": "Open"},
                         {"doc": {**held, "splitSourceRef": "INV-9", "splitSourceTotal": 80.0, "splitAllocated": 100.0}}):
            self.assertEqual(tick(untraced), [""], untraced)
        for untraced in ([half, {**half, "evidenceRef": ""}], [half, {**half, "excl": 10.0, "incl": 11.5}]):
            self.assertEqual(tick({"documents": untraced}), ["", ""], untraced)

    def test_a_sample_document_is_ticked_only_with_an_evidence_reference(self) -> None:
        eng = engagement()
        document = {"docType": "Supplier invoice", "docNumber": "INV-3", "date": "2026-05-01", "excl": 300.0}
        eng["samples"][2]["doc"] = document
        self.assertIsNone(self.row(self.export(eng).worksheets[0], "S-03")[10])
        document["evidenceRef"] = "EV-1"
        self.assertEqual(str(self.row(self.export(eng).worksheets[0], "S-03")[10]), "VCINV")

    def test_every_tick_used_is_in_the_legend(self) -> None:
        book = self.export(context={"taxRate": 0.15})
        legend = {row[1] for row in self.rows(book["Legends"]) if row[4] == "Yes"}
        self.assertTrue({"V^CINV", "A^REV", "P^DONE", "B^TB", "B^PYTB", "®", "^"} <= legend, legend)

    def test_a_balance_is_ticked_only_when_it_agrees(self) -> None:
        main = self.export().worksheets[0]
        fee, repairs = self.row(main, "7600"), self.row(main, "7700")
        self.assertEqual((str(fee[5]), str(fee[7])), ("BTB", "BPYTB"))
        self.assertIsNone(repairs[5])
        self.assertIsNone(repairs[7])
        self.assertIn("Trial balance shows 12,000.00", repairs[11])
        self.assertIn("Not agreed to the trial balance: 7700", self.text(main))

    def test_the_lead_sheet_links_to_its_support(self) -> None:
        book = self.export()
        targets = {cell.hyperlink.location for row in book.worksheets[0].iter_rows() for cell in row if cell.hyperlink}
        self.assertEqual(targets, {f"'{name}'!A1" for name in (AGEING, CLASS_A, "Ledger tie-out", "Misstatements")})
        for name in (AGEING, CLASS_A, "Ledger tie-out", "Misstatements"):
            back = {cell.hyperlink.location for row in book[name].iter_rows() for cell in row if cell.hyperlink}
            self.assertIn(f"'{book.sheetnames[0]}'!A1", back)
        journal = self.row(book.worksheets[0], "JNL-0001")
        self.assertIn(9200, journal)
        self.assertIn("Adjusted by JNL-0001", self.row(book.worksheets[0], "7600")[11])

    # --- exceptions ---

    def test_exceptions_show_what_was_found_and_the_amount(self) -> None:
        main = self.export().worksheets[0]
        first, second = self.row(main, "EX-1"), self.row(main, "EX-2")
        self.assertIn("Invoice INV-78 is 100.00 less than the ledger", first)
        self.assertIn(100.0, first)
        self.assertIn(240.0, second)
        self.assertTrue(any("Late accrual" in str(value) for value in second))

    def test_a_schedule_names_the_exceptions_on_its_items(self) -> None:
        eng = engagement()
        eng["exceptions"][0]["sourceRef"] = "S-02"
        self.assertIn("EX-1", self.text(self.export(eng)[CLASS_A]))

    # --- print ---

    def test_long_text_is_not_cut_off(self) -> None:
        eng = engagement()
        words = "Inspect the agreement and agree its terms to the amounts recorded in the ledger. " * 12
        eng["sections"][0]["procedures"][0]["text"] = words
        ws = self.export(eng).worksheets[0]
        row = next(row for row in ws.iter_rows() if row[0].value == "O1")
        wide = sum(ws.column_dimensions[letter].width for letter in "BCDEFG")
        self.assertGreaterEqual(ws.row_dimensions[row[0].row].height, len(words) / wide * 12)

    def test_client_text_never_becomes_a_formula(self) -> None:
        eng = engagement()
        eng["exceptions"][0]["description"] = "=HYPERLINK(\"http://example.invalid\")"
        eng["sections"][0]["leadSheet"]["schedules"]["750.AGE"]["rows"][0]["supplier"] = "=1+1"
        for ws in self.export(eng).worksheets:
            for row in ws.iter_rows():
                for cell in row:
                    if cell.data_type == "f":
                        self.assertNotRegex(str(cell.value), r"HYPERLINK|=1\+1")

    def test_a_blank_template_holds_no_client_data(self) -> None:
        text = self.text(self.export(template_mode=True))
        for value in ("Synthetic Papers", "Acme", "INV-77", "EX-1"):
            self.assertNotIn(value, text)


class ExportKeepsReviewTests(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory(prefix="eaf-export-")
        self.addCleanup(self.tmp.cleanup)
        ae.use_root(Path(self.tmp.name))
        created = ae.init_engagement(types.SimpleNamespace(
            client_name="Synthetic Export Ltd", short_name="Export", fy="2026", year_end="2026-12-31", framework="IFRS for SMEs",
            reference_scheme="caseware", jurisdiction_profile="", currency="ZAR", reviewer="", caseware_path="", om="33000", pm="24000", ct="1600", py_notes=""))
        self.folder = created["folderName"]
        self.child = Path(self.tmp.name) / self.folder
        source = Path(self.tmp.name) / "tb.csv"
        source.write_text(TB, encoding="utf-8")
        ae.commit_import(self.folder, str(source), "tb", "FY2026")
        ae.apply_app_update(self.child, self.read(), {"id": "CMD-export-0001", "changes": {
            "sections": copy.deepcopy(engagement()["sections"])}})

    def read(self) -> dict:
        return ae.read_engagement(self.child)

    def sign(self) -> None:
        with mock.patch.object(ae, "require_clear"), mock.patch.object(ae, "confirmed_materiality", return_value=True):
            for number, (action, role, name) in enumerate((("prepared", "preparer", "Lindiwe Prep"), ("reviewed", "reviewer", "Sipho Senior"))):
                ae.apply_review(self.child, self.read(), {"id": f"CMD-sign-{number:04d}", "action": action, "actor": name, "reference": "Reviewed file"}, role, "Meeting note")

    def test_exporting_keeps_the_senior_review(self) -> None:
        self.sign()
        before = self.read()
        first = ae.export_wp(self.folder, "750")
        ae.export_client_request(self.folder)
        after = self.read()
        self.assertEqual(after["revision"], before["revision"])
        self.assertFalse(after["reviewStale"])
        self.assertEqual(after["review"]["reviewed"]["requestedBy"], "Sipho Senior")
        ws = load_workbook(first["path"]).worksheets[0]
        self.assertIn("Sipho Senior", CompletePaperTests.text(ws))

    def test_an_export_edited_by_hand_still_cancels_it(self) -> None:
        self.sign()
        before = self.read()["revision"]
        path = Path(ae.export_wp(self.folder, "750")["path"])
        path.write_bytes(path.read_bytes() + b"edited")
        self.assertNotEqual(self.read()["revision"], before)

    def date_paper(self, **dates) -> None:
        sections = self.read()["sections"]
        section = next(row for row in sections if row["code"] == "750")
        section.setdefault("leadSheet", {}).setdefault("schedules", {})["FC.20"] = {
            "ref": "FC.20", "preparedBy": "Lindiwe Prep", "rows": [{"facility": "Term loan", "principal": 1000}], **dates}
        ae.apply_app_update(self.child, self.read(), {"id": f"CMD-date-{'-'.join(dates.values())}", "changes": {"sections": sections}})

    def test_a_paper_dated_after_today_cannot_be_signed(self) -> None:
        self.date_paper(preparedAt="2999-01-19")
        with self.assertRaisesRegex(ValueError, r"750 FC\.20 is dated 2999-01-19"):
            self.sign()
        self.assertFalse((self.read().get("review") or {}).get("prepared"))
        self.date_paper(preparedAt="2026-01-19")
        self.sign()
        self.assertTrue(self.read()["review"]["reviewed"])

    def test_a_typed_review_date_before_the_preparation_date_cannot_be_signed(self) -> None:
        self.date_paper(preparedAt="2026-01-19", firstReviewAt="2026-01-10")
        with self.assertRaisesRegex(ValueError, "after its first review on 2026-01-10"):
            self.sign()

    def test_a_file_signed_earlier_keeps_its_review_and_the_paper_is_flagged(self) -> None:
        self.date_paper(preparedAt="2999-01-19")
        with mock.patch.object(ae, "require_paper_dates"):
            self.sign()
        eng = self.read()
        self.assertTrue(eng["review"]["reviewed"])
        self.assertFalse(eng["reviewStale"])
        book = load_workbook(ae.export_wp(self.folder, "750")["path"])
        self.assertRegex(CompletePaperTests.text(next(ws for ws in book if ws.title.startswith("FC.20"))), "before this paper was prepared on 2999-01-19")
        self.assertNotIn("before this paper was prepared", CompletePaperTests.text(book.worksheets[0]))

    def test_the_lead_sheet_is_compared_with_the_import(self) -> None:
        ws = load_workbook(ae.export_wp(self.folder, "750")["path"]).worksheets[0]
        rows = {row[0].value: [cell.value for cell in row] for row in ws.iter_rows()}
        self.assertEqual(str(rows["7600"][5]), "Agrees to the trial balance")
        self.assertIsNone(rows["7700"][5])


if __name__ == "__main__":
    unittest.main()
