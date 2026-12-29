"""The two checks that sign-off needs a result file for can be run by the app itself."""
import json
import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "engine"))

import audit_engine as engine  # noqa: E402


@pytest.fixture()
def child(tmp_path):
    engine.use_root(tmp_path)
    engine.init_engagement(type("Args", (), {
        "client_name": "Client Ltd", "short_name": "Client", "fy": "2026", "year_end": "2026-12-31", "currency": "ZAR",
        "framework": "IFRS for SMEs", "caseware_path": "", "reference_scheme": "caseware", "jurisdiction_profile": "south-africa",
        "reviewer": "", "py_notes": "", "om": "", "pm": "", "ct": "",
    })())
    [folder] = [path.parent for path in tmp_path.glob("*/engagement.json")]
    return folder


def save(child, **changes):
    path = child / "engagement.json"
    data = json.loads(path.read_text(encoding="utf-8"))
    data.update(changes)
    path.write_text(json.dumps(data), encoding="utf-8")


SECTION = {"id": "s1", "code": "420", "name": "Cash", "assertions": [], "procedures": [],
           "leadSheet": {"accounts": [{"accountCode": "1000", "accountName": "Bank", "cy": 100}, {"accountCode": "1010", "accountName": "Savings", "cy": 50}]}}


def test_both_results_are_kept_and_the_file_is_unchanged(child):
    save(child, sections=[SECTION], priorClientTerms=["Marula Traders"])
    before = engine.read_engagement(child)
    result = engine.run_review_checks(child.name)
    assert result["cast"]["ok"] and result["stale_name"]["ok"]
    assert result["cast"]["totalRowsChecked"] > 0 and result["stale_name"]["namesLookedFor"] == 1
    kept = json.loads(engine.check_output(child, result["cast"]["checkRef"]).read_text(encoding="utf-8"))
    assert kept["check"] == "cast" and kept["ok"] is True and kept["revision"] == before["revision"]
    after = engine.read_engagement(child)
    assert after["revision"] == before["revision"], "running a check must not undo a sign-off"
    assert after["review"].get("items", {}) == before["review"].get("items", {}), "nothing is passed on the auditor's behalf"


def test_another_clients_name_fails_the_check(child):
    save(child, sections=[{**SECTION, "name": "Cash of Marula Traders"}], priorClientTerms=["Marula Traders"])
    result = engine.run_review_checks(child.name)
    assert result["stale_name"]["ok"] is False
    assert "Marula Traders" in result["stale_name"]["problems"][0]["problems"][0]


def test_an_empty_file_says_what_to_do(child):
    with pytest.raises(engine.EngineError, match="Fill the lead sheets first"):
        engine.run_review_checks(child.name)
