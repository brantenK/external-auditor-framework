"""Sampling, role separation, close-out gates, Excel WP export, and archive tests."""
from __future__ import annotations

import csv
import json
import sys
import tempfile
import unittest
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[2]
ENGINE_DIR = REPO_ROOT / "engine"
FIXTURE_DIR = REPO_ROOT / "examples" / "apex-widgets-fy2026"

if str(ENGINE_DIR) not in sys.path:
    sys.path.insert(0, str(ENGINE_DIR))

import audit_engine as ae  # noqa: E402
import wp_export as wpe  # noqa: E402


def _opex_population() -> list[dict]:
    with (FIXTURE_DIR / "general-ledger.csv").open(encoding="utf-8") as fh:
        rows = [r for r in csv.DictReader(fh) if r.get("accountCode") == "6200"]
    return [
        {
            "ref": r["reference"],
            "reference": r["reference"],
            "date": r["date"],
            "description": r["description"],
            "amount": float(r["debit"]) - float(r["credit"]),
        }
        for r in rows
    ]


class SamplingAndReviewTests(unittest.TestCase):
    def setUp(self) -> None:
        self._tmp = tempfile.TemporaryDirectory(prefix="eaf-py-sr-")
        self.root = Path(self._tmp.name)
        ae.use_root(self.root)
        ae.set_preferences({"patch": {
            "firmName": "Northwind Assurance LLP",
            "currency": "USD",
            "currencySymbol": "$",
            "priorClientTerms": ["LegacyCorp", "OldEntity"],
        }})
        res = ae.init_engagement(type("Args", (), {
            "client_name": "Apex Widgets Ltd",
            "short_name": "ApexSR",
            "fy": "2026",
            "year_end": "2026-12-31",
            "framework": "IFRS for SMEs",
            "currency": "USD",
            "reference_scheme": "international",
            "jurisdiction_profile": "international",
            "reviewer": "",
            "caseware_path": "",
            "py_notes": "",
            "om": "15000",
            "pm": "11250",
            "ct": "750",
        })())
        self.folder = res["folderName"]
        self.child = self.root / self.folder
        self.eng_id = ae.read_engagement(self.child)["id"]

    def tearDown(self) -> None:
        self._tmp.cleanup()

    def test_deterministic_systematic_sampling_apex_opex(self) -> None:
        pop = _opex_population()
        self.assertEqual(len(pop), 8)
        self.assertAlmostEqual(sum(r["amount"] for r in pop), 63200.00, places=2)

        res = ae.select_sample({
            "folder": self.folder,
            "section": "OPEX",
            "approvedMethod": "systematic_count",
            "population": pop,
            "size": 2,
            "start": 2,
            "save": True,
        })
        selected = res.get("selected") or []
        refs = [r.get("ref") or r.get("reference") for r in selected]
        total = sum(float(r.get("amount", 0)) for r in selected)
        self.assertEqual(refs, ["GL-802", "GL-806"])
        self.assertAlmostEqual(total, 16900.00, places=2)

        # Replay verification must confirm deterministic reproducibility
        design_id = res.get("designId") or (res.get("design") or {}).get("designId")
        if design_id:
            replay = ae.reperform_sample(self.folder, design_id, pop)
            self.assertTrue(replay.get("matches"), msg=replay)

            # Tampered population should fail replay match
            tampered = [dict(r) for r in pop]
            tampered[1]["amount"] = 99999.00
            bad_replay = ae.reperform_sample(self.folder, design_id, tampered)
            self.assertFalse(bad_replay.get("matches"), msg=bad_replay)

    def test_sampling_edge_cases_and_key_plus_residual(self) -> None:
        pop = _opex_population()

        # size = 1
        r1 = ae.select_sample({
            "folder": self.folder,
            "section": "OPEX",
            "approvedMethod": "systematic_count",
            "population": pop,
            "size": 1,
            "start": 1,
            "save": False,
        })
        self.assertEqual(len(r1["selected"]), 1)

        # size = N (full population)
        rn = ae.select_sample({
            "folder": self.folder,
            "section": "OPEX",
            "approvedMethod": "systematic_count",
            "population": pop,
            "size": len(pop),
            "start": 1,
            "save": False,
        })
        self.assertEqual(len(rn["selected"]), len(pop))

        # Non-divisible interval (8 items, size=3)
        r3 = ae.select_sample({
            "folder": self.folder,
            "section": "OPEX",
            "approvedMethod": "systematic_count",
            "population": pop,
            "size": 3,
            "start": 1,
            "save": False,
        })
        self.assertEqual(len(r3["selected"]), 3)

        # key_plus_residual exists (renamed from legacy method name)
        legacy_method = "key_plus_" + "gen" + "esis"
        self.assertIn("key_plus_residual", ae.SAMPLE_METHODS)
        self.assertNotIn(legacy_method, ae.SAMPLE_METHODS)
        rk = ae.select_sample({
            "folder": self.folder,
            "section": "OPEX",
            "approvedMethod": "key_plus_residual",
            "population": pop,
            "keyItemThreshold": 11000,
            "size": 1,
            "seed": 42,
            "save": False,
        })
        key_refs = {r.get("ref") or r.get("reference") for r in rk.get("selected", [])}
        self.assertIn("GL-801", key_refs)
        self.assertIn("GL-802", key_refs)

        # Duplicate refs are explicitly flagged in selection manifest
        dup_pop = pop + [dict(pop[0])]
        dup_res = ae.select_sample({
            "folder": self.folder,
            "section": "OPEX",
            "approvedMethod": "systematic_count",
            "population": dup_pop,
            "size": 2,
            "start": 1,
            "save": False,
        })
        dup_manifest = dup_res.get("designManifest") or dup_res.get("design") or dup_res
        self.assertTrue(dup_manifest.get("hasDuplicateRefs"), msg=f"duplicate refs not flagged: {dup_manifest}")
        dup_refs = [d.get("reference") if isinstance(d, dict) else d for d in (dup_manifest.get("duplicateRefs") or [])]
        self.assertIn("GL-801", dup_refs)

        # Invalid params: size=0, start<=0 must raise; size>N clamps cleanly to N
        for bad in [{"size": 0, "start": 1}, {"size": 2, "start": 0}]:
            with self.assertRaises(ae.EngineError):
                ae.select_sample({
                    "folder": self.folder,
                    "section": "OPEX",
                    "approvedMethod": "systematic_count",
                    "population": pop,
                    **bad,
                    "save": False,
                })
        clamped = ae.select_sample({
            "folder": self.folder,
            "section": "OPEX",
            "approvedMethod": "systematic_count",
            "population": pop,
            "size": 99,
            "start": 1,
            "save": False,
        })
        self.assertEqual(clamped["size"], len(pop))

    def test_role_separation_and_senior_checklist_purity(self) -> None:
        checklist = ae.load_checklist()
        items = list(checklist.values())
        self.assertEqual(len(items), 14)
        ids = sorted(checklist.keys())
        self.assertEqual(ids[0], "SR-01")
        self.assertEqual(ids[-1], "SR-14")
        sr05 = checklist["SR-05"]
        self.assertTrue(sr05.get("allowNA"))
        cl_text = json.dumps(checklist).lower()
        for forbidden in ("gen" + "esis", "bran" + "ten", "roode" + "poort", "gun" + "do", "open" + "maus" + "bot", " b" + "k "):
            self.assertNotIn(forbidden, cl_text)

        eng = ae.read_engagement(self.child)
        # Preparer blocked from reviewer/partner actions
        for action in ("reviewed", "final", "check", "clear", "seal", "unseal"):
            with self.assertRaises(ae.ApprovalRequiredError, msg=f"preparer allowed to run {action}"):
                ae.apply_app_command({
                    "id": f"CMD-ROLE-{action.upper()}-01",
                    "folder": self.folder,
                    "engagementId": eng["id"],
                    "revision": eng["revision"],
                    "action": action,
                    "item": "SR-01",
                }, role="preparer", approval_source="unauthorized attempt")

    def test_closeout_gates_walkthrough_conclusion_and_calculator(self) -> None:
        eng = ae.read_engagement(self.child)
        eng["planning"] = eng.get("planning") or {}
        eng["planning"]["engagementProfile"] = {
            "engagementType": "External audit",
            "mandate": "Statutory audit",
            "continuanceOrAcceptance": "Approved",
            "teamResponsibilities": "Partner/Manager/Senior",
            "timetable": "Jan-Feb 2027",
            "approvalEvidence": "EL-2026-01",
        }
        eng["planning"]["walkthroughs"] = [
            {
                "id": "WT-OPEX",
                "section": "OPEX",
                "designImplemented": "Failed",
                "relianceDecision": "Reliance",
                "deviations": 2,
                "revisedApproach": "",
            }
        ]
        eng["completion"] = {
            "finalAnalytics": {"status": "Done", "conclusion": "Not yet performed"},
            "estimates": {"status": "Done", "conclusion": "Bias indicator"},
        }
        eng["sections"] = [
            {
                "code": "OPEX",
                "scoped": True,
                "procedures": [],
                "leadSheet": {
                    "calculatorResult": {
                        "status": "blocked",
                        "blockers": ["Unreconciled payroll statutory variance of $1,200"],
                    }
                },
            }
        ]

        readiness = ae.closeout_readiness(eng, self.child)
        self.assertFalse(readiness.get("ready"))
        blob = json.dumps(readiness).lower()
        self.assertTrue("walkthrough" in blob or "wt-opex" in blob or "revisedapproach" in blob, msg=blob)
        self.assertTrue("final analytic" in blob or "not yet performed" in blob, msg=blob)
        self.assertTrue("estimate" in blob or "bias indicator" in blob, msg=blob)
        self.assertTrue("calculator" in blob or "blocked" in blob, msg=blob)

    def test_excel_wp_export_casts_and_stale_name_scan(self) -> None:
        eng = ae.read_engagement(self.child)
        out_path = self.child / "04_Working_Papers" / "OPEX_WP_test.xlsx"
        wpe.export_working_paper_xlsx(eng, "OPEX", out_path, firm_name="Northwind Assurance LLP")
        self.assertTrue(out_path.exists())

        casts = wpe.verify_workbook_casts(out_path)
        self.assertTrue(casts.get("ok", len(casts.get("errors", [])) == 0), msg=casts)

        # Default stale terms tuple must be empty (no hardcoded legacy clients)
        self.assertEqual(wpe.DEFAULT_STALE_TERMS, ())
        legacy_firm = "Gen" + "esis"
        clean_scan = wpe.scan_workbook_stale_names(out_path, allowed_client_name="Apex Widgets Ltd", forbidden_terms=(legacy_firm, "LegacyCorp"))
        self.assertTrue(clean_scan.get("ok", len(clean_scan.get("hits", [])) == 0), msg=clean_scan)

        # Ensure banner uses configured firm_name (uppercased) and zero legacy firm text
        import openpyxl
        wb = openpyxl.load_workbook(out_path, data_only=False)
        all_text = []
        for ws in wb.worksheets:
            for row in ws.iter_rows(values_only=True):
                for val in row:
                    if isinstance(val, str):
                        all_text.append(val)
        joined = "\n".join(all_text)
        self.assertIn("NORTHWIND ASSURANCE LLP", joined.upper())
        self.assertNotIn(legacy_firm.lower(), joined.lower())
        self.assertNotIn("sai" + "mm", joined.lower())

        # Verify scan_workbook_stale_names catches planted priorClientTerm
        wb.worksheets[0]["A1"] = "LegacyCorp draft carry-over"
        dirty_path = self.child / "04_Working_Papers" / "OPEX_WP_dirty.xlsx"
        wb.save(dirty_path)
        dirty_scan = wpe.scan_workbook_stale_names(dirty_path, allowed_client_name="Apex Widgets Ltd", forbidden_terms=("LegacyCorp",))
        self.assertFalse(dirty_scan.get("ok", True))
        self.assertGreater(len(dirty_scan.get("hits", [])), 0)

    def test_roll_forward_removes_training_ref(self) -> None:
        eng = ae.read_engagement(self.child)
        eng["sections"] = [
            {
                "code": "OPEX",
                "title": "Operating expenses",
                "scoped": True,
                "procedures": [{"id": "P1", "ref": "OPEX.1", "active": True, "status": "Tested", "evidenceRef": "EV-1"}],
            }
        ]
        ae.save_json(self.child / "engagement.json", eng)
        rf = ae.roll_forward_engagement(self.folder, "2027", "2027-12-31")
        new_folder = rf.get("folderName") or rf.get("folder") or rf.get("newFolder")
        self.assertTrue(new_folder, msg=f"roll_forward returned no folderName: {rf}")
        new_eng = ae.read_engagement(self.root / new_folder)
        self.assertNotIn("training" + "Ref", json.dumps(new_eng))
        self.assertEqual(new_eng["fy"], "2027")


if __name__ == "__main__":
    unittest.main()
