"""What a save records, and that the engagement reads back the same from it."""
from __future__ import annotations

import copy
import json
import sys
import tempfile
import unittest
from pathlib import Path

ENGINE_DIR = Path(__file__).resolve().parents[2] / "engine"
if str(ENGINE_DIR) not in sys.path:
    sys.path.insert(0, str(ENGINE_DIR))

import audit_engine as ae  # noqa: E402


def sections(count: int = 12) -> list[dict]:
    return [{"code": str(700 + n), "name": f"Section {n}",
             "procedures": [{"id": f"P{n}-{k}", "text": "Agree to the document. " * 8, "result": ""} for k in range(6)]}
            for n in range(count)]


class SaveHistoryTests(unittest.TestCase):
    def setUp(self) -> None:
        self._tmp = tempfile.TemporaryDirectory(prefix="eaf-save-history-")
        self.addCleanup(self._tmp.cleanup)
        self.root = Path(self._tmp.name)
        ae.use_root(self.root)
        folder = ae.init_engagement(type("Args", (), dict(
            client_name="Karoo Supplies (Pty) Ltd", short_name="Karoo", fy="2026", year_end="2026-02-28", framework="IFRS for SMEs",
            currency="ZAR", reference_scheme="international", jurisdiction_profile="south-africa", reviewer="", caseware_path="",
            py_notes="", om="", pm="", ct=""))())["folderName"]
        self.child = self.root / folder
        self.history = self.child / "ai-work-history.jsonl"
        self.count = 0

    def save(self, **changes) -> dict:
        eng = ae.read_engagement(self.child)
        self.count += 1
        ae.apply_app_command({"id": f"CMD-{self.count:012d}", "action": "sync", "folder": self.child.name, "engagementId": eng["id"],
                              "revision": eng["revision"], "changes": copy.deepcopy(changes), "history": []}, role="preparer")
        return ae.read_engagement(self.child)

    def last_update(self) -> dict:
        return json.loads(self.history.read_text(encoding="utf-8").splitlines()[-1])["appUpdate"]

    def names(self, eng: dict) -> list[str]:
        return [row["code"] for row in eng["sections"]]

    def test_one_change_records_one_section_and_reads_back_whole(self) -> None:
        rows = sections()
        self.save(sections=rows)
        full = self.history.stat().st_size
        rows[4]["procedures"][2]["result"] = "Agreed to the invoice"
        eng = self.save(sections=rows)
        self.assertEqual(eng["sections"][4]["procedures"][2]["result"], "Agreed to the invoice")
        self.assertEqual(self.names(eng), [row["code"] for row in rows])
        self.assertEqual(list(self.last_update()["sections"]["changed"]), ["704"])
        self.assertLess(self.history.stat().st_size - full, full / 4)

    def test_sections_added_removed_and_moved(self) -> None:
        rows = sections()
        self.save(sections=rows)
        moved = [rows[5], *rows[:3], {**rows[0], "code": "799", "name": "New"}]
        eng = self.save(sections=moved)
        self.assertEqual(self.names(eng), ["705", "700", "701", "702", "799"])
        self.assertEqual(eng["sections"][4]["name"], "New")
        eng = self.save(sections=[])
        self.assertEqual(eng["sections"], [])
        eng = self.save(sections=rows)
        self.assertEqual(self.names(eng), [row["code"] for row in rows])

    def test_sections_without_their_own_code_are_recorded_whole(self) -> None:
        rows = sections()
        rows[3]["code"] = rows[2]["code"]
        self.save(sections=rows)
        rows[3]["name"] = "Second with this code"
        eng = self.save(sections=rows)
        self.assertIn("value", self.last_update()["sections"])
        self.assertEqual(eng["sections"][3]["name"], "Second with this code")

    def test_a_long_record_keeps_only_the_fields_that_changed(self) -> None:
        planning = {f"topic{n}": "What was planned. " * 20 for n in range(20)}
        self.save(planning=planning)
        before = ae.read_engagement(self.child)["planning"]
        del planning["topic3"]
        planning["topic7"] = "Changed"
        eng = self.save(planning=planning)
        self.assertNotIn("topic3", eng["planning"])
        self.assertEqual(eng["planning"]["topic7"], "Changed")
        self.assertEqual(eng["planning"]["topic8"], before["topic8"])
        self.assertNotIn("topic8", self.last_update()["planning"]["changed"])

    def test_history_from_an_earlier_version_still_opens_and_carries_on(self) -> None:
        rows = sections()
        eng = ae.read_engagement(self.child)
        ae.append_history(self.child, {"id": "CMD-earlier-version", "action": "Saved app changes to the engagement file",
                                       "appUpdate": {"sections": {"base": eng.get("sections") if "sections" in json.loads(
                                           (self.child / "engagement.json").read_text(encoding="utf-8")) else None, "value": rows}}})
        self.assertEqual(self.names(ae.read_engagement(self.child)), [row["code"] for row in rows])
        rows[1]["name"] = "Changed after the update"
        eng = self.save(sections=rows)
        self.assertEqual(list(self.last_update()["sections"]["changed"]), ["701"])
        self.assertEqual(eng["sections"][1]["name"], "Changed after the update")
        self.assertEqual(eng["sections"][2]["name"], "Section 2")

    def test_a_direct_edit_of_the_profile_still_takes_precedence(self) -> None:
        profile = self.child / "engagement.json"
        stored = json.loads(profile.read_text(encoding="utf-8"))
        stored["sections"] = sections()
        profile.write_text(json.dumps(stored), encoding="utf-8")
        rows = sections()
        rows[2]["name"] = "From the app"
        self.assertEqual(self.save(sections=rows)["sections"][2]["name"], "From the app")
        self.assertIn("baseSha256", self.last_update()["sections"])
        stored["sections"][2]["name"] = "Edited in the file"
        profile.write_text(json.dumps(stored), encoding="utf-8")
        self.assertEqual(ae.read_engagement(self.child)["sections"][2]["name"], "Edited in the file")
        rows = copy.deepcopy(stored["sections"])
        rows[0]["name"] = "After the edit"
        eng = self.save(sections=rows)
        self.assertEqual([eng["sections"][0]["name"], eng["sections"][2]["name"]], ["After the edit", "Edited in the file"])

    def test_a_changed_entry_is_still_found_out(self) -> None:
        rows = sections()
        self.save(sections=rows)
        rows[4]["name"] = "Changed"
        self.save(sections=rows)
        text = self.history.read_text(encoding="utf-8")
        self.history.write_text(text.replace('"Changed"', '"Altered"'), encoding="utf-8")
        with self.assertRaisesRegex(ValueError, "integrity"):
            ae.read_engagement(self.child)

    def test_a_new_ledger_file_is_seen_in_the_same_run(self) -> None:
        def write(amount: float) -> None:
            ae.save_json(ae._batches_path(self.child, "gl"), {"batches": [{"batchId": "GL-1", "sourceName": "gl.csv", "rows": [
                {"sourceRow": "2", "date": "2025-04-01", "accountCode": "5000", "debit": amount, "credit": 0.0}]}]})
        write(10.0)
        first = ae.engagement_summary(ae.read_engagement(self.child))
        write(12.0)
        second = ae.engagement_summary(ae.read_engagement(self.child))
        self.assertEqual([first["glLines"][0]["debit"], second["glLines"][0]["debit"]], [10.0, 12.0])
        self.assertNotEqual(first["ledgerKey"], second["ledgerKey"])
        self.assertNotEqual(first["projectionToken"], second["projectionToken"])


if __name__ == "__main__":
    unittest.main()
