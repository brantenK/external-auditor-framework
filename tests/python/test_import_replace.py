"""A corrected client file can take the place of an earlier one, with a reason, and nothing is lost."""
import json
import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "engine"))

import audit_engine as engine  # noqa: E402

HEAD = "accountCode,accountName,debit,credit\n"
FIRST = HEAD + "1000,Bank,150.00,0\n3000,Capital,0,150.00\n"
FIXED = HEAD + "1000,Bank,175.00,0\n3000,Capital,0,175.00\n"


@pytest.fixture()
def folder(tmp_path):
    engine.use_root(tmp_path)
    engine.init_engagement(type("Args", (), {
        "client_name": "Client Ltd", "short_name": "Client", "fy": "2026", "year_end": "2026-12-31", "currency": "ZAR",
        "framework": "IFRS for SMEs", "caseware_path": "", "reference_scheme": "caseware", "jurisdiction_profile": "south-africa", "reviewer": "", "py_notes": "", "om": "", "pm": "", "ct": "",
    })())
    [child] = [path.parent for path in tmp_path.glob("*/engagement.json")]
    bring_in.folder = child.name
    return child


def bring_in(text, kind="tb", period="FY2026", **options):
    return engine.stage_import(bring_in.folder, "tb.csv", kind=kind, period=period, currency="", csv_text=text, **options)


def test_the_earlier_file_is_named_and_can_be_replaced_with_a_reason(folder):
    first = bring_in(FIRST, commit=True)
    clash = bring_in(FIXED)
    assert clash["ok"] is False and clash["conflictsWith"][0]["batchId"] == first["batchId"]
    with pytest.raises(engine.EngineError):
        bring_in(FIXED, commit=True)
    with pytest.raises(engine.EngineError, match="Say why"):
        bring_in(FIXED, commit=True, replace=True)

    second = bring_in(FIXED, commit=True, replace=True, replace_reason="Client sent a corrected file")
    store = json.loads((folder / "01_Source_Data" / "_imports" / "tb-batches.json").read_text(encoding="utf-8"))
    assert [batch["batchId"] for batch in store["batches"]] == [second["batchId"]]
    assert store["replacedBatches"][0]["batchId"] == first["batchId"]
    assert store["replacedBatches"][0]["rows"][0]["debit"] == 150.0
    assert store["replacedBatches"][0]["replaceReason"] == "Client sent a corrected file"
    history = (folder / "ai-work-history.jsonl").read_text(encoding="utf-8")
    assert "Client sent a corrected file" in history


def test_comparatives_carried_from_a_signed_file_cannot_be_replaced(folder):
    bring_in(FIRST, kind="py", period="FY2025", commit=True)
    assert bring_in(FIXED, kind="py", period="FY2025", replace=True)["ok"] is True
    path = folder / "01_Source_Data" / "_imports" / "py-batches.json"
    store = json.loads(path.read_text(encoding="utf-8"))
    store["batches"][0]["batchId"] = "PY-RF-1"
    path.write_text(json.dumps(store), encoding="utf-8")
    with pytest.raises(engine.EngineError, match="read-only"):
        bring_in(FIXED, kind="py", period="FY2025", commit=True, replace=True, replace_reason="Try")


def test_the_files_brought_in_are_listed_with_their_totals(folder):
    preview = bring_in(FIRST)
    assert preview["totals"] == {"debit": 150.0, "credit": 150.0, "balance": 0.0}
    bring_in(FIRST, commit=True)
    [item] = engine.imported_files(folder)
    assert (item["kind"], item["sourceName"], item["rowCount"], item["totals"]["debit"]) == ("tb", "tb.csv", 2, 150.0)
