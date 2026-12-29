"""Decimal commas, decimal points and amounts that could be either."""
from __future__ import annotations

from decimal import Decimal
import copy
from pathlib import Path
import sys
import tempfile
import types
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "engine"))
import audit_engine as ae  # noqa: E402
from amounts import parse_typed_amount  # noqa: E402

HEADER = "Account Code;Account Name;Debit;Credit\n"


class AmountFormatTests(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.root = Path(self.tmp.name)
        ae.use_root(self.root)

    def stage(self, content, name="tb.csv", **kwargs) -> dict:
        path = self.root / name
        path.write_bytes(content if isinstance(content, bytes) else content.encode("utf-8"))
        return ae.stage_import("", str(path), kwargs.pop("kind", "tb"), "FY2026", **kwargs)

    def balances(self, result) -> list:
        self.assertTrue(result["ok"], result["errors"])
        return [row["balance"] for row in result["rows"]]

    def test_a_trial_balance_that_does_not_balance_is_pointed_out(self) -> None:
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / "tb.csv"
            path.write_text("accountCode,accountName,debit,credit\n1000,Bank,500.00,0\n4000,Sales,0,300.00\n", encoding="utf-8")
            self.assertIn("Debits are 200.00 more", ae.stage_import("", str(path), "tb", "FY2026")["warnings"][0])
            path.write_text("accountCode,accountName,debit,credit\n1000,Bank,500.00,0\n4000,Sales,0,500.00\n", encoding="utf-8")
            self.assertEqual(ae.stage_import("", str(path), "tb", "FY2026")["warnings"], [])

    def test_a_damaged_workbook_is_refused_in_plain_words(self) -> None:
        with tempfile.TemporaryDirectory() as folder:
            path = Path(folder) / "tb.xlsx"
            path.write_bytes(b"not a workbook")
            with self.assertRaisesRegex(ae.EngineError, "readable Excel workbook"):
                ae.stage_import("", str(path), "tb", "FY2026")

    def test_both_formats_read_the_same_amount(self) -> None:
        for text in ("1,234.56", "1 234,56", "1.234,56", "1\u00a0234,56", "R 1 234,56", "1234.56"):
            with self.subTest(text):
                self.assertEqual(ae._decimal(text, "Amount"), Decimal("1234.56"))
        self.assertEqual(ae._decimal("1 000,50", "Amount"), Decimal("1000.50"))
        self.assertEqual(ae._decimal("(1 000,50)", "Amount"), Decimal("-1000.50"))
        self.assertEqual(parse_typed_amount("1,234"), Decimal("1234"))
        for text in ("1,23,4", "12 34", "1,2m", "abc"):
            with self.subTest(text), self.assertRaises(ae.EngineError):
                ae._decimal(text, "Amount")

    def test_decimal_comma_trial_balance(self) -> None:
        result = self.stage(HEADER + "1000;Bank;1 000,50;0,00\n2000;Loan;0,00;1 000,50\n")
        self.assertEqual(self.balances(result), [1000.5, -1000.5])
        self.assertEqual(result["amountFormat"], "decimal-comma")

    def test_quoted_and_windows_encoded_files(self) -> None:
        quoted = 'Account Code,Account Name,Balance\n1000,Bank,"1 000,50"\n2000,Loan,"-1 000,50"\n'
        self.assertEqual(self.balances(self.stage(quoted)), [1000.5, -1000.5])
        windows = (HEADER + "1000;Café bank;1\u00a0000,50;0,00\n2000;Loan;0,00;1\u00a0000,50\n").encode("cp1252")
        self.assertEqual(self.balances(self.stage(windows, "win.csv")), [1000.5, -1000.5])

    def test_the_rest_of_the_file_settles_an_ambiguous_amount(self) -> None:
        comma = self.stage(HEADER + "1000;Bank;1,234;0,00\n2000;Loan;0,00;1,234\n")
        self.assertEqual(self.balances(comma), [1.23, -1.23])
        point = self.stage(HEADER + "1000;Bank;1,234;0.00\n2000;Loan;0.00;1,234\n", "p.csv")
        self.assertEqual(self.balances(point), [1234.0, -1234.0])

    def test_an_unsettled_amount_is_refused_until_the_format_is_chosen(self) -> None:
        text = HEADER + "1000;Bank;1,234;0\n2000;Loan;0;1,234\n"
        refused = self.stage(text)
        self.assertFalse(refused["ok"])
        self.assertEqual(len(refused["errors"]), 1)
        self.assertIn("1,234 in row 2 could mean 1234 or 1.234", refused["errors"][0]["message"])
        self.assertEqual(self.balances(self.stage(text, amount_format="decimal-point")), [1234.0, -1234.0])
        with self.assertRaises(ae.EngineError):
            self.stage(text, amount_format="european")

    def test_mixed_formats_and_split_amounts_are_refused(self) -> None:
        mixed = self.stage(HEADER + "1000;Bank;1,234.56;0\n2000;Loan;0;1 234,56\n")
        self.assertFalse(mixed["ok"])
        self.assertIn("two formats", mixed["errors"][0]["message"])
        split = self.stage("Account Code,Account Name,Balance\n1000,Bank,1000,50\n2000,Loan,-1000,50\n")
        self.assertFalse(split["ok"])
        self.assertIn("split at its comma", split["errors"][0]["message"])
        with self.assertRaises(ae.EngineError):
            ae.import_tb("", str(self.root / "tb.csv"))

    def test_age_analysis_and_preview_reader(self) -> None:
        ages = self.stage("Debtor;Current;30 days;60 days;90 days;120 days;Total\nAlpha;1 000,50;0,00;0,00;0,00;0,00;1 000,50\n",
                          "age.csv", kind="subledger")
        self.assertEqual(self.balances(ages), [1000.5])
        self.stage(HEADER + "1000;Bank;1 000,50;0,00\n")
        self.assertEqual(ae.import_tb("", str(self.root / "tb.csv"))["rows"][0]["balance"], 1000.5)

    def test_materiality_and_existing_thresholds(self) -> None:
        self.assertEqual(ae._normalize_money_text("400,000"), "400000")
        self.assertEqual(ae._normalize_money_text("R 400 000,00"), "400000.00")
        self.assertTrue(ae.valid_materiality({"om": "400,000", "pm": "300 000,00", "ct": "R 20,000"}))

    def test_reimport_corrects_a_file_read_before_the_fix(self) -> None:
        eng = ae.init_engagement(types.SimpleNamespace(
            client_name="Synthetic Comma Ltd", short_name="Comma", fy="2026", year_end="2026-12-31",
            framework="IFRS for SMEs", reference_scheme="international", jurisdiction_profile="", currency="ZAR",
            reviewer="", caseware_path="", om="", pm="", ct="", py_notes=""))
        path = self.root / "tb.csv"
        path.write_text(HEADER + "1000;Bank;1 000,50;0,00\n2000;Loan;0,00;1 000,50\n", encoding="utf-8")
        first = ae.commit_import(eng["folderName"], str(path), "tb", "FY2026")
        again = ae.commit_import(eng["folderName"], str(path), "tb", "FY2026")
        self.assertTrue(again["idempotent"])

        store_path = Path(first["path"])
        store = ae.load_json(store_path, {})
        for row in store["batches"][0]["rows"]:
            row["balance"] *= 100
        ae.save_json(store_path, store)
        fixed = ae.commit_import(eng["folderName"], str(path), "tb", "FY2026")
        batches = ae.load_json(store_path, {})["batches"]
        self.assertFalse(fixed["idempotent"])
        self.assertEqual(len(batches), 1)
        self.assertEqual(batches[0]["rows"][0]["balance"], 1000.5)
        self.assertEqual(batches[0]["replacesBatchId"], first["batchId"])

    def test_reimport_corrects_amounts_that_leave_the_balance_unchanged(self) -> None:
        folder = ae.init_engagement(types.SimpleNamespace(
            client_name="Synthetic Ages Ltd", short_name="Ages", fy="2026", year_end="2026-12-31",
            framework="IFRS for SMEs", reference_scheme="international", jurisdiction_profile="", currency="ZAR",
            reviewer="", caseware_path="", om="", pm="", ct="", py_notes=""))["folderName"]
        path = self.root / "age.csv"
        path.write_text("Debtor;Current;30 days;60 days;90 days;120 days;Total;Recast\n"
                        "Alpha;1 000,50;-1 000,50;5,00;0,00;0,00;5,00;2,50\n", encoding="utf-8")
        first = ae.commit_import(folder, str(path), "subledger", "FY2026")
        store_path = Path(first["path"])
        good = ae.load_json(store_path, {})
        for changes in ({"current": 100050.0, "days30": -100050.0}, {"recast": 250.0}):
            store = copy.deepcopy(good)
            store["batches"][0]["rows"][0].update(changes)
            ae.save_json(store_path, store)
            self.assertFalse(ae.commit_import(folder, str(path), "subledger", "FY2026")["idempotent"], changes)
            row = ae.load_json(store_path, {})["batches"][0]["rows"][0]
            self.assertEqual((row["current"], row["days30"], row["recast"]), (1000.5, -1000.5, 2.5))
        self.assertTrue(ae.commit_import(folder, str(path), "subledger", "FY2026")["idempotent"])


if __name__ == "__main__":
    unittest.main()
