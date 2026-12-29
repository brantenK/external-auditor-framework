"""Documents copied into the evidence folder are listed whatever their name, and one that can't be doesn't stop the rest."""
import json

import pytest

from test_import_replace import engine, folder  # noqa: F401


def look(folder):
    return engine.index_evidence({"folder": folder.name, "actor": "Test user", "scan": True})


def listed(folder):
    return {row["ref"]: row["file"] for row in json.loads(engine.evidence_path(folder).read_text(encoding="utf-8"))}


def put(folder, name, text="made up"):
    path = folder / "05_Evidence" / name
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(text, encoding="utf-8")


def test_an_empty_folder_is_not_an_error(folder):  # noqa: F811
    assert look(folder)["indexed"] == 0


def test_every_name_is_listed_once(folder):  # noqa: F811
    for name in ("Lease (signed) 50%.pdf", "Société.pdf", "合同.pdf", "Letter.pdf", "Letter.docx", "June/Letter.pdf", "x" * 90 + ".pdf"):
        put(folder, name, name)
    put(folder, ".DS_Store")
    put(folder, "Thumbs.db")
    result = look(folder)
    assert (result["indexed"], result["refused"]) == (7, [])
    rows = listed(folder)
    assert {"Lease signed 50", "Societe", "Document", "x" * 80} <= set(rows)
    assert {ref for ref, file in rows.items() if "Letter" in file} == {"Letter", "Letter pdf", "Letter docx"}
    again = look(folder)
    assert (again["indexed"], again["refused"], again["skipped"]) == (0, [], 7)


def test_one_bad_document_does_not_stop_the_rest(folder):  # noqa: F811
    put(folder, "First.pdf")
    look(folder)
    put(folder, "First.pdf", "changed afterwards")
    put(folder, "Empty.pdf", "")
    put(folder, "Second.pdf", "another")
    before = engine.evidence_path(folder).read_text(encoding="utf-8")
    result = look(folder)
    assert result["indexed"] == 1 and set(listed(folder)) == {"First", "Second"}
    reasons = {row["file"]: row["reason"] for row in result["refused"]}
    assert "empty" in reasons["05_Evidence/Empty.pdf"] and "changed" in reasons["05_Evidence/First.pdf"]
    # The record of the document as it was first listed stays as it was.
    first = [row for row in json.loads(before) if row["ref"] == "First"]
    assert first == [row for row in json.loads(engine.evidence_path(folder).read_text(encoding="utf-8")) if row["ref"] == "First"]


@pytest.mark.parametrize("ref", ["Lease (signed)", "../x", ""])
def test_a_reference_someone_gives_is_still_checked(folder, ref):  # noqa: F811
    put(folder, "First.pdf")
    with pytest.raises(engine.EngineError):
        engine.index_evidence({"folder": folder.name, "entries": [{"ref": ref, "file": "05_Evidence/First.pdf"}]})
