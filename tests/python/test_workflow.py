"""Tests for the deterministic 10-phase ISA audit workflow & HITL checkpoints."""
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
import workflow as wf  # noqa: E402


class WorkflowAndCheckpointsTests(unittest.TestCase):
    def setUp(self) -> None:
        self._tmp = tempfile.TemporaryDirectory(prefix="eaf-py-wf-")
        self.root = Path(self._tmp.name)
        ae.use_root(self.root)
        res = ae.init_engagement(type("Args", (), {
            "client_name": "Apex Widgets Ltd",
            "short_name": "ApexWF",
            "fy": "2026",
            "year_end": "2026-12-31",
            "framework": "IFRS for SMEs",
            "currency": "USD",
            "reference_scheme": "international",
            "jurisdiction_profile": "international",
            "reviewer": "",
            "caseware_path": "",
            "py_notes": "",
            "om": "",
            "pm": "",
            "ct": "",
        })())
        self.folder = res["folderName"]
        self.child = self.root / self.folder
        self.eng_id = ae.read_engagement(self.child)["id"]

    def tearDown(self) -> None:
        self._tmp.cleanup()

    def test_ten_phase_state_machine_shape(self) -> None:
        eng = ae.read_engagement(self.child)
        status = wf.get_workflow_status(eng, checkpoints=[])
        expected_ids = [
            "00_setup",
            "01_imports",
            "02_planning_materiality",
            "03_risk_walkthroughs",
            "04_tb_gl_recon",
            "05_sampling",
            "06_substantive_testing",
            "07_exceptions_journals",
            "08_completion",
            "09_review_seal",
        ]
        self.assertEqual([p["id"] for p in status["phases"]], expected_ids)
        self.assertEqual(status["engagementId"], self.eng_id)
        self.assertEqual(status["referenceScheme"], "international")
        self.assertFalse(status["mustPauseForHuman"])
        self.assertIsInstance(status["overallProgressPct"], int)
        self.assertGreaterEqual(len(status["nextActions"]), 1)
        self.assertGreaterEqual(len(status["guardrails"]), 3)

    def test_checkpoint_pending_rejected_and_approved_auto_apply(self) -> None:
        # 1. Request materiality proposal checkpoint
        cp = ae.request_checkpoint({
            "folder": self.folder,
            "type": "materiality_proposal",
            "summary": "Propose OM $15,000 (10% of PBT $149,800)",
            "targetRef": "planning.materiality",
            "requestedBy": "agent-test",
            "proposal": {
                "om": 15000,
                "pm": 11250,
                "ct": 750,
                "benchmark": "Profit before tax",
                "benchmarkAmount": 149800,
                "pct": 10,
                "currency": "USD",
            },
        })
        cp_obj = cp.get("checkpoint") or cp
        cp_id = cp_obj["id"]
        self.assertEqual(cp_obj["status"], "pending")

        # Workflow must pause for human decision
        w_pending = ae.workflow_status_payload(self.folder)
        self.assertTrue(w_pending["mustPauseForHuman"])
        phase_02 = next(p for p in w_pending["phases"] if p["id"] == "02_planning_materiality")
        self.assertEqual(phase_02["status"], "awaiting_human")
        self.assertIn(cp_id, json.dumps(w_pending["nextActions"]))

        # 2. Preparer CANNOT decide checkpoint
        with self.assertRaises(ae.ApprovalRequiredError):
            ae.decide_checkpoint({
                "folder": self.folder,
                "checkpointId": cp_id,
                "decision": "approved",
                "role": "preparer",
                "actor": "Bot",
                "approvalSource": "self-approval attempt",
            })

        # 3. Partner rejects -> blocked with actionable remediation note
        rej = ae.decide_checkpoint({
            "folder": self.folder,
            "checkpointId": cp_id,
            "decision": "rejected",
            "role": "partner",
            "actor": "A. Partner",
            "approvalSource": "Review call 2026-12-23",
            "note": "Lower OM to 5% of PBT due to first-year audit risk.",
        })
        self.assertEqual((rej.get("checkpoint") or rej)["status"], "rejected")
        w_rej = ae.workflow_status_payload(self.folder)
        self.assertFalse(w_rej["mustPauseForHuman"])
        phase_02_rej = next(p for p in w_rej["phases"] if p["id"] == "02_planning_materiality")
        self.assertEqual(phase_02_rej["status"], "blocked")
        self.assertIn("5% of PBT", json.dumps(w_rej["nextActions"]))

        # 4. Resubmit & approve as partner -> auto-applies and confirms materiality!
        cp2 = ae.request_checkpoint({
            "folder": self.folder,
            "type": "materiality_proposal",
            "summary": "Revised OM $7,490 (5% of PBT)",
            "targetRef": "planning.materiality",
            "requestedBy": "agent-test",
            "proposal": {
                "om": 7490,
                "pm": 5618,
                "ct": 375,
                "benchmark": "Profit before tax",
                "benchmarkAmount": 149800,
                "pct": 5,
                "currency": "USD",
            },
        })
        cp2_id = (cp2.get("checkpoint") or cp2)["id"]
        ae.decide_checkpoint({
            "folder": self.folder,
            "checkpointId": cp2_id,
            "decision": "approved",
            "role": "partner",
            "actor": "A. Partner",
            "approvalSource": "Partner sign-off note #101",
            "note": "Approved revised materiality.",
        })
        eng_after = ae.read_engagement(self.child)
        self.assertEqual(eng_after["materiality"]["om"], 7490)
        self.assertTrue(ae.confirmed_materiality(eng_after))

        # 5. Sampling checkpoint approve auto-applies deterministic sample plan
        with (FIXTURE_DIR / "general-ledger.csv").open(encoding="utf-8") as fh:
            opex_pop = [
                {"reference": r["reference"], "date": r["date"], "description": r["description"], "amount": float(r["debit"])}
                for r in csv.DictReader(fh)
                if r.get("accountCode") == "6200"
            ]
        scp = ae.request_checkpoint({
            "folder": self.folder,
            "type": "sampling_plan",
            "summary": "Systematic opex sample n=2, start=2",
            "targetRef": "OPEX",
            "requestedBy": "agent-test",
            "proposal": {
                "section": "OPEX",
                "approvedMethod": "systematic_count",
                "population": opex_pop,
                "size": 2,
                "start": 2,
            },
        })
        scp_id = (scp.get("checkpoint") or scp)["id"]
        ae.decide_checkpoint({
            "folder": self.folder,
            "checkpointId": scp_id,
            "decision": "approved",
            "role": "reviewer",
            "actor": "B. Reviewer",
            "approvalSource": "Sampling memo review",
            "note": "Looks good.",
        })
        eng_sampled = ae.read_engagement(self.child)
        self.assertGreaterEqual(len(eng_sampled.get("samples") or []), 2)
        refs = [s.get("ref") or s.get("reference") for s in eng_sampled["samples"]]
        self.assertIn("GL-802", refs)
        self.assertIn("GL-806", refs)


if __name__ == "__main__":
    unittest.main()
