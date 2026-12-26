"""Imported GL lines are exposed on the engagement read model for 750 working papers."""
from __future__ import annotations

import json
import sys
import tempfile
import unittest
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[2]
ENGINE_DIR = REPO_ROOT / "engine"

if str(ENGINE_DIR) not in sys.path:
    sys.path.insert(0, str(ENGINE_DIR))

import audit_engine as ae  # noqa: E402


class GlLinesTests(unittest.TestCase):
    def setUp(self) -> None:
        self._tmp = tempfile.TemporaryDirectory(prefix="eaf-gl-lines-")
        self.root = Path(self._tmp.name)
        ae.use_root(self.root)

    def tearDown(self) -> None:
        self._tmp.cleanup()

    def _init(self) -> tuple[str, Path]:
        res = ae.init_engagement(type("Args", (), {
            "client_name": "Ledger Lines Ltd",
            "short_name": "LedgerLines",
            "fy": "2026",
            "year_end": "2026-02-28",
            "framework": "IFRS for SMEs",
            "currency": "ZAR",
            "reference_scheme": "caseware",
            "jurisdiction_profile": "south-africa",
            "reviewer": "",
            "caseware_path": "",
            "py_notes": "",
            "om": "",
            "pm": "",
            "ct": "",
        })())
        folder = res["folderName"]
        return folder, self.root / folder

    def test_gl_lines_projection_and_revision_stability(self) -> None:
        folder, child = self._init()
        before = ae.read_engagement(child)
        self.assertEqual(before.get("glLines"), [])
        imports = child / "01_Source_Data" / "_imports"
        imports.mkdir(parents=True, exist_ok=True)
        (imports / "gl-batches.json").write_text(json.dumps({
            "kind": "gl",
            "batches": [{
                "batchId": "GL-1",
                "sourceName": "general-ledger.csv",
                "rows": [
                    {"sourceRow": "46", "date": "2025-03-28", "accountCode": "5200",
                     "accountName": "Rates", "reference": "OPX-1", "description": "Rates",
                     "debit": 42500.0, "credit": 0.0, "rowType": "transaction"},
                    {"sourceRow": "47", "date": "2025-03-28", "accountCode": "5250",
                     "accountName": "Freight", "reference": "OPX-1", "description": "Freight",
                     "debit": 36500.0, "credit": 0.0, "rowType": "transaction"},
                ],
            }],
        }), encoding="utf-8")
        after = ae.read_engagement(child)
        lines = after["glLines"]
        self.assertEqual(len(lines), 2)
        self.assertEqual(lines[0]["sourceKey"], "general-ledger.csv:46")
        self.assertEqual(lines[0]["accountCode"], "5200")
        self.assertEqual(lines[1]["debit"], 36500.0)
        # glLines is a read-only projection: it is not written into engagement.json.
        stored = json.loads((child / "engagement.json").read_text(encoding="utf-8"))
        self.assertNotIn("glLines", stored)
        # The live projection (server API / MCP) is built from engagement_summary,
        # so the GL lines must survive into it for the browser working papers.
        summary = ae.engagement_summary(after)
        self.assertEqual(len(summary.get("glLines", [])), 2)
        self.assertEqual(after["revision"], ae.read_engagement(child)["revision"])


if __name__ == "__main__":
    unittest.main()
