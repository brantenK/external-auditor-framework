"""Accounts in no section, posted journals on lead sheets, and the statements tie-out."""
from __future__ import annotations

import copy
from pathlib import Path
import sys
import tempfile
import types
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "engine"))
import audit_engine as ae  # noqa: E402

TB = """Account Code,Account Name,Debit,Credit
1000,Bank,500000.00,0.00
2300,Bank loan,0.00,548000.00
4000,Sales,0.00,900000.00
7500,Freight,900000.00,0.00
7600,Audit fee,48000.00,0.00
8000,Dormant account,0.00,0.00
"""


def section(code, name, accounts, **extra) -> dict:
    return {"code": code, "name": name, "mode": "lead", "scoped": True, "assertions": [], "procedures": [],
            "leadSheet": {"accounts": accounts, "conclusion": "Agreed"}, **extra}


def journal(status="Posted", **extra) -> dict:
    return {"id": "JNL-0001", "type": "AUD", "status": status, "amount": 9200, "drAccount": "7600 - Audit fee",
            "crAccount": "2300", "drStmt": "IS", "crStmt": "BS", "assertion": "Accuracy", "owner": "JD",
            "basis": "Accrue audit fee", "postingEvidenceRef": "GL batch 4", **extra}


class TrialBalanceCoverageTests(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory(prefix="eaf-tb-")
        self.addCleanup(self.tmp.cleanup)
        self.root = Path(self.tmp.name)
        ae.use_root(self.root)
        created = ae.init_engagement(types.SimpleNamespace(
            client_name="Synthetic Coverage Ltd", short_name="Coverage", fy="2026", year_end="2026-12-31",
            framework="IFRS for SMEs", reference_scheme="caseware", jurisdiction_profile="", currency="ZAR",
            reviewer="", caseware_path="", om="33000", pm="24000", ct="1600", py_notes=""))
        self.folder = created["folderName"]
        self.child = self.root / self.folder
        path = self.root / "tb.csv"
        path.write_text(TB, encoding="utf-8")
        ae.commit_import(self.folder, str(path), "tb", "FY2026")
        self.seq = 0

    def read(self) -> dict:
        return ae.read_engagement(self.child)

    def save(self, **changes) -> dict:
        self.seq += 1
        ae.apply_app_update(self.child, self.read(), {"id": f"CMD-coverage-{self.seq:04d}", "changes": changes})
        return self.read()

    def open_items(self, area="coverage") -> str:
        return "\n".join(ae.closeout_readiness(self.read(), self.child)[area])

    def accounts(self, eng, code) -> dict:
        lead = next(s for s in eng["sections"] if s["code"] == code)["leadSheet"]
        return {ae._lead_account_code(a): a for a in lead["accounts"]}

    # --- accounts in no section ---

    def test_an_account_in_no_section_blocks_close_out(self) -> None:
        self.save(sections=[section("420", "Cash", [{"code": "1000", "name": "Bank", "cy": 500000}])])
        message = self.open_items()
        self.assertIn("4 trial balance accounts totalling 2,396,000.00 in no section", message)
        self.assertIn("2300 Bank loan (-548,000.00)", message)
        self.assertNotIn("Dormant account", message)

    def test_mapping_or_a_recorded_reason_clears_it(self) -> None:
        covered = [
            section("420", "Cash", [{"accountCode": "1000", "accountName": "Bank", "unadjusted": 500000}]),
            section("550", "Loans", [{"code": "02300", "name": "Bank loan", "cy": -548000}]),
            section("700", "Revenue", [{"code": "4000", "name": "Sales", "cy": 900000}]),
            section("750", "Expenses", [{"code": "7500", "name": "Freight", "cy": 900000}]),
        ]
        self.save(sections=covered)
        self.assertIn("1 trial balance account totalling 48,000.00 in no section: 7600 Audit fee", self.open_items())
        with self.assertRaises(ValueError):
            self.save(planning={"accountExclusions": [{"accountCode": "7600", "reason": " "}]})
        eng = self.save(planning={"accountExclusions": [
            {"accountCode": "7600", "accountName": "Audit fee", "reason": "Agreed to our own fee note", "recordedBy": "JD"}]})
        self.assertNotIn("in no section", self.open_items())
        self.assertEqual(eng["adjustedTb"]["unmappedAccounts"], [])
        pack = Path(ae.export_closeout(self.folder)["path"]).read_text(encoding="utf-8")
        self.assertIn("| 7600 Audit fee | 48,000.00 | Agreed to our own fee note | JD |", pack)

    def test_a_section_out_of_scope_needs_a_reason(self) -> None:
        accounts = [{"code": c, "name": c, "cy": 1} for c in ("1000", "2300", "4000", "7500", "7600")]
        self.save(sections=[section("999", "Left out", accounts, scoped=False)])
        self.assertIn("5 trial balance accounts", self.open_items())
        self.save(sections=[section("999", "Left out", accounts, scoped=False, scopeNote="Audited by the group auditor")])
        self.assertNotIn("in no section", self.open_items())

    def test_a_reconciliation_row_does_not_stand_in_for_a_lead_sheet(self) -> None:
        self.save(sections=[section("420", "Cash", [{"code": "1000", "name": "Bank", "cy": 500000}]),
                            section("550", "Loans", [])])
        rows = [{"section": code, "accountCode": "2300", "accountName": "Bank loan", "tbBalance": -548000}
                for code in ("OB", "550")]
        for row in rows:
            eng = {**self.read(), "tbRecons": [row]}
            missing = {a["accountCode"] for a in ae.unmapped_tb_accounts(eng, ae.adjusted_trial_balance(eng, self.child))}
            self.assertIn("2300", missing, row["section"])

    def test_sealed_files_keep_their_status(self) -> None:
        sealed = {**self.read(), "sealed": True}
        self.assertNotIn("in no section", "\n".join(ae.closeout_readiness(sealed, self.child)["coverage"]))

    # --- journals on lead sheets ---

    def expenses(self, **account) -> list:
        return [
            section("750", "Expenses", [{"code": "7500", "name": "Freight", "cy": 900000, "py": 800000},
                                        {"code": "7600", "name": "Audit fee", "cy": 48000, "py": 40000, **account}]),
            section("550", "Loans", [{"code": "2300", "name": "Bank loan", "cy": 548000}]),
        ]

    def test_a_posted_journal_reaches_both_lead_sheets(self) -> None:
        sections = self.expenses()
        sections[0]["leadSheet"]["totalCy"] = 948000
        self.save(sections=sections)
        eng = self.save(journals=[journal()])
        fee = self.accounts(eng, "750")["7600"]
        self.assertEqual((fee["unadjusted"], fee["adjustments"], fee["final"], fee["cy"]), (48000, 9200, 57200, 57200))
        self.assertEqual(fee["adjustmentRefs"], ["JNL-0001"])
        self.assertEqual(eng["sections"][0]["leadSheet"]["totalCy"], 957200)
        self.assertNotIn("unadjusted", self.accounts(eng, "750")["7500"])
        # The loan is shown as a positive figure, so the credit increases it.
        loan = self.accounts(eng, "550")["2300"]
        self.assertEqual((loan["unadjusted"], loan["adjustments"], loan["final"]), (548000, 9200, 557200))

        stored = copy.deepcopy(eng["sections"])
        self.assertEqual(self.save(sections=stored)["sections"][0]["leadSheet"], stored[0]["leadSheet"])
        waived = self.save(journals=[journal("Waived")])
        fee = self.accounts(waived, "750")["7600"]
        self.assertEqual((fee["adjustments"], fee["final"], fee["cy"], fee["adjustmentRefs"]), (0, 48000, 48000, []))
        self.assertEqual(waived["sections"][0]["leadSheet"]["totalCy"], 948000)

    def test_only_posted_journals_count(self) -> None:
        self.save(sections=self.expenses())
        for status in ("Proposed", "Approved", "Waived"):
            eng = self.save(journals=[journal(status), journal(status, id="JNL-0002", type="RCL", drStmt="BS")])
            self.assertEqual(self.accounts(eng, "750")["7600"]["cy"], 48000)
            self.assertEqual(ae._extract_final_adjusted_tb(self.child, eng)["appliedJournalIds"], [])

    def test_a_balance_that_already_includes_the_journal_is_not_adjusted_twice(self) -> None:
        self.save(sections=self.expenses(cy=57200))
        fee = self.accounts(self.save(journals=[journal()]), "750")["7600"]
        self.assertEqual((fee["unadjusted"], fee["adjustments"], fee["final"]), (48000, 9200, 57200))

    def test_adjustments_typed_without_a_journal_are_kept(self) -> None:
        typed = {"unadjusted": 48000, "adjustments": 500, "final": 48500, "cy": 48500}
        eng = self.save(sections=self.expenses(**typed), journals=[])
        self.assertEqual({k: self.accounts(eng, "750")["7600"][k] for k in typed}, typed)

    def test_a_file_saved_before_the_fix_is_corrected_on_reading(self) -> None:
        raw = ae.load_json(self.child / "engagement.json", {})
        raw["sections"], raw["journals"] = self.expenses(), [journal()]
        ae.save_json(self.child / "engagement.json", raw)
        eng = self.read()
        self.assertEqual(self.accounts(eng, "750")["7600"]["final"], 57200)
        self.assertEqual(eng["leadSheetJournalsUnsaved"], ["750", "550"])
        self.assertIn("750: posted journals are not saved", self.open_items())
        self.assertEqual(self.save(pyNotes="Reviewed")["leadSheetJournalsUnsaved"], [])
        self.assertNotIn("posted journals are not saved", self.open_items())

    def test_lead_sheets_and_next_year_agree(self) -> None:
        self.save(sections=self.expenses())
        eng = self.save(journals=[journal()])
        final = ae._extract_final_adjusted_tb(self.child, eng)["byCode"]
        self.assertEqual(final["7600"]["balance"], self.accounts(eng, "750")["7600"]["final"])
        self.assertEqual(-final["2300"]["balance"], self.accounts(eng, "550")["2300"]["final"])

    def test_a_journal_to_an_unknown_account_is_reported(self) -> None:
        self.save(sections=self.expenses())
        self.save(journals=[journal(drAccount="Penalties")])
        self.assertIn("Journal JNL-0001: account Penalties is not on the trial balance", self.open_items())

    # --- statements tie-out ---

    def tie(self, tb, statements, **extra) -> str:
        self.save(completion={"afsTieOut": {"adjustedTbTotal": tb, "statementTotal": statements,
                                            "comparativesAgreed": True, "cashFlowAgreed": True, **extra}})
        return "\n".join(line for line in ae.closeout_readiness(self.read(), self.child)["completion"] if "AFS tie" in line)

    def test_totals_must_come_from_the_trial_balance(self) -> None:
        self.assertIn("total entered (100.00) is not the trial balance total after posted journals (1,448,000.00", self.tie(100, 100))
        self.assertEqual(self.tie("1 448 000,00", "1,448,000.00"), "")
        self.assertIn("variance", self.tie(1448000, 1447000))

    def test_the_tie_out_moves_with_posted_journals_and_can_name_sections(self) -> None:
        self.save(sections=self.expenses())
        self.save(journals=[journal()])
        self.assertIn("(1,457,200.00", self.tie(1448000, 1448000))
        self.assertEqual(self.tie(1457200, 1457200), "")
        self.assertEqual(self.tie(957200, 957200, tbSections=["750"]), "")
        self.assertEqual(self.tie(400000, 400000, tbSections=["750", "550"]), "")
        self.assertIn("not in scope: 305", self.tie(957200, 957200, tbSections=["305"]))


if __name__ == "__main__":
    unittest.main()
