"""Comprehensive tests for Year-on-Year Engagement Rollforward."""
from __future__ import annotations

import csv
import hashlib
import json
import os
import subprocess
import sys
import tempfile
import types
import unittest
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[2]
ENGINE_DIR = REPO_ROOT / "engine"

if str(ENGINE_DIR) not in sys.path:
    sys.path.insert(0, str(ENGINE_DIR))

import audit_engine as ae  # noqa: E402


def _snapshot_tree(root: Path) -> dict[str, str]:
    snap: dict[str, str] = {}
    for p in sorted(root.rglob("*")):
        if p.is_file():
            rel = str(p.relative_to(root)).replace("\\", "/")
            snap[rel] = hashlib.sha256(p.read_bytes()).hexdigest()
    return snap


def _run_cli(root: Path, *args: str) -> subprocess.CompletedProcess[str]:
    cmd = [sys.executable, str(ENGINE_DIR / "audit_engine.py"), "--root", str(root), "--error-format", "json", *args]
    env = os.environ.copy()
    env["EAF_DATA"] = str(root)
    return subprocess.run(cmd, capture_output=True, text=True, env=env, cwd=str(REPO_ROOT), timeout=30)


class RollforwardEngineTests(unittest.TestCase):
    def setUp(self) -> None:
        self._tmp = tempfile.TemporaryDirectory(prefix="eaf-rf-test-")
        self.root = Path(self._tmp.name)
        ae.use_root(self.root)
        ae.set_preferences({"patch": {
            "firmName": "Northwind Assurance LLP",
            "preparerName": "Jane Doe",
            "preparerInitials": "JD",
            "defaultReferenceScheme": "caseware",
        }})

    def tearDown(self) -> None:
        self._tmp.cleanup()

    def _create_populated_sealed_fy2026(self) -> tuple[str, Path]:
        args = types.SimpleNamespace(
            client_name="Karoo Industrial Supplies (Pty) Ltd",
            short_name="KarooInd",
            fy="2026",
            year_end="2026-02-28",
            framework="IFRS for SMEs",
            reference_scheme="caseware",
            jurisdiction_profile="za-ifrs-smes",
            currency="ZAR",
            reviewer="SM",
            caseware_path="",
            om="250000",
            pm="187500",
            ct="12500",
            py_notes="Prior year audit notes.",
        )
        eng = ae.init_engagement(args)
        folder = eng["folderName"]
        child = self.root / folder

        # Write and commit a balanced TB CSV
        tb_csv = self.root / "karoo_tb_2026.csv"
        with tb_csv.open("w", newline="", encoding="utf-8") as fh:
            w = csv.writer(fh)
            w.writerow(["Account Code", "Account Name", "Debit", "Credit"])
            w.writerow(["1000", "Main Bank Account", "1600000.00", "0.00"])
            w.writerow(["1200", "Inventory on Hand", "2200000.00", "0.00"])
            w.writerow(["1500", "Intangible Software", "200000.00", "0.00"])
            w.writerow(["2000", "Trade Payables", "0.00", "1400000.00"])
            w.writerow(["3000", "Share Capital", "0.00", "500000.00"])
            w.writerow(["3100", "Retained Income", "0.00", "2000000.00"])
            w.writerow(["4000", "Sales Revenue", "0.00", "1000000.00"])
            w.writerow(["7500", "Freight & Logistics", "900000.00", "0.00"])
        ae.commit_import(folder, str(tb_csv), kind="tb", period="FY2026", currency="ZAR")

        # Populate engagement with adjusted journal, lead-sheet mappings, optional sections, OB, samples, exceptions, sign-offs
        eng = ae.read_engagement(child)
        eng["currency"] = "ZAR"
        eng["currencySymbol"] = "R"
        eng["entityType"] = "Private Company"
        eng["industry"] = "Industrial Distribution"
        eng["status"] = "FINAL"
        eng["materiality"] = {"om": "250000", "pm": "187500", "ct": "12500", "benchmark": "PBT", "benchmarkPct": 5}
        eng["materialityConfirmedBy"] = "Partner A"
        eng["materialityConfirmedAt"] = "2026-03-10T10:00:00+02:00"
        eng["planning"] = {
            "engagementProfile": {"engagementType": "Statutory Audit", "mandate": "Companies Act"},
            "risks": [{"id": "R-01", "section": "700", "assertion": "Cut-off", "description": "Year-end dispatch cut-off", "status": "Addressed"}],
        }
        eng["sections"] = [
            {
                "code": "OB",
                "areaId": "A01",
                "name": "Opening balances",
                "scoped": True,
                "status": "COMPLETE",
                "conclusion": "Opening balances agreed.",
                "procedures": [{"id": "OB-1", "ref": "OB.1", "active": True, "status": "Tested", "evidenceRef": "EV-OB-1"}],
                "schedules": {
                    "OB.10": {
                        "title": "Opening balance reconciliation",
                        "status": "Complete",
                        "rows": [{"accountCode": "1000", "priorClosing": 1200000, "cyOpening": 1200000, "variance": 0}],
                        "preparedBy": "JD",
                        "finalReviewBy": "Partner A",
                        "conclusion": "Agreed",
                    }
                },
            },
            {
                "code": "420",
                "areaId": "A07",
                "name": "Cash and cash equivalents",
                "scoped": True,
                "status": "COMPLETE",
                "conclusion": "Cash agreed.",
                "procedures": [{"id": "C-1", "ref": "420.1", "active": True, "status": "Tested", "evidenceRef": "EV-BANK", "schedule": "420.30", "risk": "Cash is missing"},
                               {"id": "C-0", "ref": "420.0", "active": False, "status": "N/A", "replaced": True, "naReason": "Replaced"}],
                "leadSheet": {
                    "ref": "420",
                    "name": "Cash",
                    "totalCy": 1600000.0,
                    "totalPy": 1200000.0,
                    "accounts": [{"code": "1000", "name": "Main Bank Account", "cy": 1600000.0, "py": 1200000.0}],
                },
            },
            {
                "code": "INV",
                "areaId": "A23",
                "name": "Inventory",
                "scoped": True,
                "dormantTemplate": False,
                "status": "COMPLETE",
                "leadSheet": {
                    "ref": "INV",
                    "name": "Inventory",
                    "totalCy": 2200000.0,
                    "accounts": [{"code": "1200", "name": "Inventory on Hand", "cy": 2200000.0}],
                },
            },
            {
                "code": "INT",
                "areaId": "A27",
                "name": "Intangible assets",
                "scoped": True,
                "dormantTemplate": False,
                "status": "COMPLETE",
                "leadSheet": {
                    "ref": "INT",
                    "name": "Intangibles",
                    "totalCy": 200000.0,
                    "accounts": [{"code": "1500", "name": "Intangible Software", "cy": 200000.0}],
                },
            },
            {
                "code": "630",
                "areaId": "A11",
                "name": "Trade and other payables",
                "scoped": True,
                "status": "COMPLETE",
                "leadSheet": {
                    "ref": "630",
                    "name": "Payables",
                    "totalCy": -1400000.0,
                    "accounts": [{"code": "2000", "name": "Trade Payables", "cy": -1400000.0}],
                },
            },
            {
                "code": "750",
                "areaId": "A19",
                "name": "Other expenses",
                "scoped": True,
                "status": "COMPLETE",
                "leadSheet": {
                    "ref": "750",
                    "name": "Other expenses",
                    "totalCy": 900000.0,
                    "accounts": [{"code": "7500", "name": "Freight & Logistics", "cy": 900000.0}],
                },
            },
        ]
        # Posted/Adjusted audit journal: Dr 7500 Freight 68,500 / Cr 2000 Trade Payables 68,500
        eng["journals"] = [
            {
                "id": "JNL-0001",
                "type": "AUD",
                "status": "Adjusted",
                "amount": 68500.0,
                "drAccount": "7500",
                "crAccount": "2000",
                "drStmt": "IS",
                "crStmt": "BS",
                "assertion": "Completeness",
                "owner": "JD",
                "basis": "Accrue unrecorded February freight invoice",
                "postingEvidenceRef": "EV-JNL-1",
            },
            {
                # Unadjusted journal should NOT be baked into final adjusted TB
                "id": "JNL-0002",
                "type": "AUD",
                "status": "Unadjusted",
                "amount": 5000.0,
                "drAccount": "7500",
                "crAccount": "2000",
                "drStmt": "IS",
                "crStmt": "BS",
                "assertion": "Completeness",
                "owner": "JD",
                "basis": "Immaterial unadjusted accrual",
            },
        ]
        eng["exceptions"] = [{"id": "EXC-1", "section": "630", "status": "Open", "variance": 68500.0}]
        eng["samples"] = [{"id": "SMP-1", "section": "750", "amount": 50000.0}]
        eng["tbRecons"] = [{"accountCode": "1000", "tbBalance": 1600000.0, "glClosing": 1600000.0, "variance": 0.0}]
        eng["reviewChecklist"] = [{"id": "SR-01", "status": "Passed"}]
        eng["reviewNotes"] = [{"id": "RN-1", "note": "Check freight accrual"}]
        eng["signoff"] = {
            "preparer": "JD", "preparerDate": "2026-03-15",
            "firstReviewer": "SM", "firstReviewDate": "2026-03-16",
            "finalApprover": "Partner A", "finalDate": "2026-03-17",
        }
        ae.save_json(child / "engagement.json", eng)

        # Add an evidence file, checkpoint, and seal.json on source
        ev_file = child / "05_Evidence" / "bank-confirmation.txt"
        ev_file.write_text("Bank balance confirmed: R1,600,000.00", encoding="utf-8")
        ae.save_checkpoints(child, [{"id": "CP-1", "status": "approved", "type": "materiality_proposal"}])
        ae.save_json(child / "07_Review_Closeout" / "seal.json", {
            "format": 2,
            "sealed": True,
            "sealedAt": "2026-03-18T12:00:00Z",
            "manifestSha256": "a" * 64,
        })
        return folder, child

    def test_full_rollforward_from_sealed_engagement(self) -> None:
        src_folder, src_child = self._create_populated_sealed_fy2026()
        before_snap = _snapshot_tree(src_child)

        # Roll forward with defaults (FY2026 -> FY2027, 2026-02-28 -> 2027-02-28)
        new_eng = ae.rollforward_engagement(src_folder)
        after_snap = _snapshot_tree(src_child)

        # 1. Source engagement must be byte-for-byte untouched even when sealed
        self.assertEqual(before_snap, after_snap, "Source engagement was mutated during rollforward!")

        # 2. Target engagement profile & defaults
        self.assertEqual(new_eng["fy"], "2027")
        self.assertEqual(new_eng["yearEnd"], "2027-02-28")
        self.assertEqual(new_eng["status"], "DRAFT")
        self.assertEqual(new_eng["currency"], "ZAR")
        self.assertEqual(new_eng["currencySymbol"], "R")
        self.assertEqual(new_eng["referenceScheme"], "caseware")
        self.assertEqual(new_eng["entityType"], "Private Company")
        self.assertEqual(new_eng["industry"], "Industrial Distribution")
        self.assertFalse(new_eng.get("sealed", False))

        target_dir = self.root / new_eng["folderName"]
        self.assertTrue(target_dir.exists())
        self.assertNotEqual(target_dir.resolve(), src_child.resolve())

        # 3. Prior Year (py) comparative TB batch equals source unadjusted TB + adjusted AUD journal
        py_batch_file = target_dir / "01_Source_Data" / "_imports" / "py-batches.json"
        self.assertTrue(py_batch_file.exists(), "Missing committed py-batches.json comparative TB batch")
        py_store = json.loads(py_batch_file.read_text(encoding="utf-8"))
        self.assertEqual(py_store["kind"], "py")
        self.assertEqual(len(py_store["batches"]), 1)
        batch = py_store["batches"][0]
        self.assertTrue(batch["readOnly"])
        self.assertIn("Rolled forward from FY2026 final TB", batch["sourceName"])

        py_by_code = {row["accountCode"]: row for row in batch["rows"]}
        # 7500 Freight: 900,000 + 68,500 (JNL-0001 Adjusted) = 968,500 (JNL-0002 Unadjusted excluded)
        self.assertAlmostEqual(py_by_code["7500"]["balance"], 968500.0, places=2)
        # 2000 Trade Payables: -1,400,000 - 68,500 = -1,468,500
        self.assertAlmostEqual(py_by_code["2000"]["balance"], -1468500.0, places=2)
        # Balanced Debits == Credits
        total_dr = sum(row["debit"] for row in batch["rows"])
        total_cr = sum(row["credit"] for row in batch["rows"])
        self.assertAlmostEqual(total_dr, total_cr, places=2)
        self.assertEqual(new_eng["pyBalances"]["appliedJournalIds"], ["JNL-0001"])

        # 4. Lead sheets & scoped optional sections preserved with PY populated & CY cleared
        sec_by_code = {s["code"]: s for s in new_eng["sections"]}
        self.assertIn("INV", sec_by_code)
        self.assertIn("INT", sec_by_code)
        self.assertTrue(sec_by_code["INV"]["scoped"])
        self.assertTrue(sec_by_code["INT"]["scoped"])

        payables_acct = sec_by_code["630"]["leadSheet"]["accounts"][0]
        self.assertEqual(payables_acct["code"], "2000")
        self.assertAlmostEqual(payables_acct["py"], -1468500.0, places=2)
        self.assertEqual(payables_acct["cy"], 0)
        self.assertIsNone(payables_acct["unadjusted"])
        self.assertEqual(payables_acct["adjustments"], 0)
        self.assertIsNone(payables_acct["final"])

        # Procedures reset to Pending with no evidenceRef
        cash_proc = sec_by_code["420"]["procedures"][0]
        self.assertEqual(len(sec_by_code["420"]["procedures"]), 1, "a replaced procedure stays in the year it was replaced")
        self.assertEqual((cash_proc["schedule"], cash_proc["risk"]), ("420.30", "Cash is missing"))
        self.assertEqual(cash_proc["status"], "Pending")
        self.assertEqual(cash_proc["evidenceRef"], "")

        # 5. OB section baseline & OB.10 schedule seeded from PY closing balances
        ob_sec = sec_by_code["OB"]
        self.assertEqual(len(ob_sec["openingBalanceBaseline"]), 8)
        ob10 = ob_sec["schedules"]["OB.10"]
        self.assertEqual(ob10["status"], "Draft")
        self.assertEqual(ob10["preparedBy"], "")
        self.assertEqual(ob10["finalReviewBy"], "")
        self.assertEqual(len(ob10["rows"]), 8)
        ob_7500 = next(r for r in ob10["rows"] if r["accountCode"] == "7500")
        self.assertAlmostEqual(ob_7500["priorClosing"], 968500.0, places=2)
        self.assertIsNone(ob_7500["cyOpening"])

        # 6. Materiality benchmark preserved, amounts & confirmation cleared
        self.assertEqual(new_eng["materiality"]["benchmark"], "PBT")
        self.assertEqual(new_eng["materiality"]["om"], "")
        self.assertEqual(new_eng["materiality"]["pm"], "")
        self.assertEqual(new_eng["materiality"]["ct"], "")
        self.assertEqual(new_eng["materialityConfirmedBy"], "")

        # 7. Audit trail records rolledForwardFrom + prior sealHash
        rf_meta = new_eng["rolledForwardFrom"]
        self.assertEqual(rf_meta["folder"], src_folder)
        self.assertEqual(rf_meta["fy"], "2026")
        self.assertEqual(rf_meta["yearEnd"], "2026-02-28")
        self.assertEqual(rf_meta["sealHash"], "a" * 64)
        self.assertTrue(rf_meta["rolledForwardAt"])
        self.assertTrue(any("rollforward" in h.get("action", "").lower() for h in new_eng.get("history", [])))

        # 8. Zero leakage: CY TB/GL, samples, exceptions, journals, evidence, checkpoints, review gates, seal all reset
        self.assertFalse((target_dir / "01_Source_Data" / "_imports" / "tb-batches.json").exists())
        self.assertFalse((target_dir / "01_Source_Data" / "_imports" / "gl-batches.json").exists())
        self.assertEqual(new_eng["tbRecons"], [])
        self.assertEqual(new_eng["samples"], [])
        self.assertEqual(new_eng["exceptions"], [])
        self.assertEqual(new_eng["journals"], [])
        self.assertEqual(new_eng["reviewChecklist"], [])
        self.assertEqual(new_eng["reviewNotes"], [])
        self.assertEqual(list((target_dir / "05_Evidence").glob("*")), [])
        self.assertEqual(ae.load_checkpoints(target_dir), [])
        self.assertFalse((target_dir / "07_Review_Closeout" / "seal.json").exists())
        self.assertTrue(all(v == "" for v in new_eng["signoff"].values()))

    def test_leap_year_and_fy_normalization_and_duplicate_refusal(self) -> None:
        args = types.SimpleNamespace(
            client_name="LeapCo Ltd",
            short_name="LeapCo",
            fy="2024",
            year_end="2024-02-29",
            framework="IFRS for SMEs",
            reference_scheme="international",
            jurisdiction_profile="",
            currency="USD",
            reviewer="",
            caseware_path="",
            om="", pm="", ct="", py_notes="",
        )
        src = ae.init_engagement(args)

        # Leap year 2024-02-29 -> 2025-02-28 with default new_fy & new_year_end
        rf1 = ae.roll_forward_engagement(src["folderName"])
        self.assertEqual(rf1["fy"], "2025")
        self.assertEqual(rf1["yearEnd"], "2025-02-28")

        # Duplicate target folder refusal
        with self.assertRaisesRegex(ValueError, "already exists"):
            ae.roll_forward_engagement(src["folderName"], "2025")

        # FY normalization: "FY2027" -> "2027"
        rf2 = ae.roll_forward_engagement(src["folderName"], "FY2027", "2027-02-28")
        self.assertEqual(rf2["fy"], "2027")
        self.assertEqual(rf2["yearEnd"], "2027-02-28")

        # Missing source refusal
        with self.assertRaises(Exception):
            ae.roll_forward_engagement("DoesNotExist_FY2026")

        # Path traversal refusal on new_folder
        with self.assertRaisesRegex(ValueError, "path separators"):
            ae.roll_forward_engagement(src["folderName"], "2028", "2028-02-29", new_folder="../escape")

    def test_cli_rollforward_subcommands(self) -> None:
        args = types.SimpleNamespace(
            client_name="CliRoll Ltd",
            short_name="CliRoll",
            fy="2026",
            year_end="2026-12-31",
            framework="IFRS for SMEs",
            reference_scheme="international",
            jurisdiction_profile="",
            currency="USD",
            reviewer="",
            caseware_path="",
            om="", pm="", ct="", py_notes="",
        )
        src = ae.init_engagement(args)
        proc = _run_cli(self.root, "rollforward-engagement", "--folder", src["folderName"], "--new-fy", "FY2027")
        self.assertEqual(proc.returncode, 0, msg=proc.stderr)
        payload = json.loads(proc.stdout)
        self.assertEqual(payload["fy"], "2027")
        self.assertEqual(payload["yearEnd"], "2027-12-31")
        self.assertEqual(payload["rolledForwardFrom"]["folder"], src["folderName"])


if __name__ == "__main__":
    unittest.main()
