"""When a client file is replaced after work was done, nothing built on the old figures still looks finished."""
import json
import sys
import time
import types
import zipfile
from pathlib import Path
from unittest import mock

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "engine"))

import audit_engine as engine  # noqa: E402

GL = "date,reference,accountCode,accountName,description,debit,credit\n"
LINES = GL + "2026-02-01,P1,5300,Repairs,a,30,0\n2026-02-01,P1,1000,Bank,a,0,30\n2026-03-01,P2,5300,Repairs,b,20,0\n2026-03-01,P2,1000,Bank,b,0,20\n"
TB = "accountCode,accountName,debit,credit\n5300,Repairs,50,0\n1000,Bank,0,50\n"


@pytest.fixture()
def folder(tmp_path):
    engine.use_root(tmp_path)
    engine.init_engagement(types.SimpleNamespace(
        client_name="Client Ltd", short_name="Client", fy="2026", year_end="2026-12-31", currency="ZAR", framework="IFRS for SMEs",
        caseware_path="", reference_scheme="caseware", jurisdiction_profile="", reviewer="", py_notes="", om="", pm="", ct=""))
    child = next(tmp_path.glob("*/engagement.json")).parent
    path = child / "engagement.json"
    data = json.loads(path.read_text(encoding="utf-8"))
    data |= {"materiality": {"om": "100", "pm": "70", "ct": "5"}, "materialityConfirmedBy": "Partner", "materialityConfirmedAt": "2026-01-01"}
    data["sections"] = [{"code": "750", "name": "Expenses", "scoped": True, "assertions": [], "procedures": [], "leadSheet": {
        "accounts": [{"code": "5300", "name": "Repairs", "cy": 50}]}}]
    path.write_text(json.dumps(data), encoding="utf-8")
    bring_in(child, "tb", TB)
    bring_in(child, "gl", LINES)
    engine.reconcile_accounts({"folder": child.name, "save": True})
    return child


def bring_in(child, kind, text, **options):
    return engine.stage_import(child.name, f"{kind}.csv", kind=kind, period="FY2026", currency="", csv_text=text, commit=True, **options)


def choose(child, reason="", version=None):
    batches = "+".join(item["batchId"] for item in engine.imported_files(child) if item["kind"] == "gl")
    rows = [{"reference": line["reference"], "amount": str(line["debit"]), "date": line["date"], "description": "5300", "sourceRow": line["sourceKey"]}
            for line in engine.imported_gl_lines(child) if line["accountCode"] == "5300"]
    return engine.select_sample({"folder": child.name, "section": "750", "paper": "750.4", "approvedMethod": "full_population", "population": rows,
                                 "save": True, "populationVersion": f"Ledger {batches}" if version is None else version, "replacementReason": reason}, final=True)


def coverage(child):
    return engine.closeout_readiness(engine.read_engagement(child), child=child)["coverage"]


def about(child, words):
    return [reason for reason in coverage(child) if words in reason]


def test_a_replaced_trial_balance_reopens_the_lead_sheet_and_the_comparison(folder):
    assert not about(folder, "was replaced") and not about(folder, "rerun")
    bring_in(folder, "tb", TB.replace("50", "65"), replace=True, replace_reason="Corrected by the client")
    [reason] = about(folder, "trial balance was replaced")
    assert reason.startswith("750:") and "5300" in reason
    assert about(folder, "rerun against the current imports")
    path = folder / "engagement.json"
    data = json.loads(path.read_text(encoding="utf-8"))
    data["sections"][0]["leadSheet"]["accounts"][0]["cy"] = 65
    path.write_text(json.dumps(data), encoding="utf-8")
    assert not about(folder, "trial balance was replaced")


def test_an_account_split_over_two_lead_sheets_is_compared_as_a_whole(folder):
    path = folder / "engagement.json"

    def split(first, second):
        data = json.loads(path.read_text(encoding="utf-8"))
        data["sections"][0]["leadSheet"]["accounts"][0]["cy"] = first
        data["sections"][1:] = [{**data["sections"][0], "code": "720", "leadSheet": {"accounts": [{"code": "5300", "cy": second}]}}]
        path.write_text(json.dumps(data), encoding="utf-8")

    split(30, 20)
    bring_in(folder, "tb", TB.replace("50", "65"), replace=True, replace_reason="Corrected by the client")
    assert len(about(folder, "trial balance was replaced")) == 2
    split(40, 25)
    assert not about(folder, "trial balance was replaced")


ACCOUNTS = {"1100": "430", "1150": "430", "2000": "630", "2100": "630", "4000": "700", "4100": "700"}


@pytest.mark.parametrize("credits_positive", [False, True])
@pytest.mark.parametrize("flipped", ["1100", "2000", "4000"])
def test_a_balance_that_changes_side_is_seen(folder, credits_positive, flipped):
    before = {"1100": 100, "1150": 40, "2000": -100, "2100": -30, "4000": -100, "4100": -20}
    after = {**before, flipped: -before[flipped]}

    def table(balances):
        balances = {**balances, "3000": -sum(balances.values())}
        return "accountCode,accountName,debit,credit\n" + "".join(
            f"{code},Account {code},{max(value, 0)},{max(-value, 0)}\n" for code, value in balances.items())

    path = folder / "engagement.json"

    def fill(balances):
        data = json.loads(path.read_text(encoding="utf-8"))
        data["sections"] = [{"code": section, "name": section, "scoped": True, "assertions": [], "procedures": [], "leadSheet": {"accounts": [
            {"code": code, "cy": -balances[code] if credits_positive and section != "430" else balances[code]}
            for code in balances if ACCOUNTS[code] == section]}} for section in ("430", "630", "700")]
        path.write_text(json.dumps(data), encoding="utf-8")

    bring_in(folder, "tb", table(before), replace=True, replace_reason="First full trial balance")
    fill(before)
    assert not about(folder, "trial balance was replaced")
    bring_in(folder, "tb", table(after), replace=True, replace_reason="Corrected by the client")
    [reason] = about(folder, "trial balance was replaced")
    assert reason.startswith(f"{ACCOUNTS[flipped]}:") and flipped in reason
    [effect] = engine.read_engagement(folder)["replacedSourceEffects"]["leadSheets"]
    assert effect["sign"] == (-1 if credits_positive and flipped != "1100" else 1)
    fill(after)
    assert not about(folder, "trial balance was replaced")


GROWN = LINES + "2026-04-01,P3,5300,Repairs,c,15,0\n2026-04-01,P3,1000,Bank,c,0,15\n"
TURNED = LINES.replace("P1,5300,Repairs,a,30,0", "P1,5300,Repairs,a,0,30").replace("P1,1000,Bank,a,0,30", "P1,1000,Bank,a,30,0")


@pytest.mark.parametrize("ledger", [GROWN, TURNED])
@pytest.mark.parametrize("designs_kept", [True, False])
def test_a_sample_that_names_no_ledger_is_not_taken_as_current(folder, ledger, designs_kept):
    choose(folder, version="")  # as the command line and older versions of the screens send it
    designs = folder / "03_Sampling" / "selection-manifests.json"
    if not designs_kept:
        designs.write_text(json.dumps([{key: value for key, value in row.items() if key != "ledgerBatches"}
                                       for row in json.loads(designs.read_text(encoding="utf-8"))]), encoding="utf-8")
    bring_in(folder, "gl", ledger, replace=True, replace_reason="Corrected by the client")
    assert len(about(folder, "ledger it was chosen from")) == 2
    choose(folder, "The ledger was replaced", version="")
    assert not about(folder, "ledger it was chosen from")


def test_a_document_with_another_amount_does_not_agree(folder):
    choose(folder)
    path = folder / "engagement.json"

    def record(amount):
        data = json.loads(path.read_text(encoding="utf-8"))
        first = engine.read_engagement(folder)["samples"][0]
        data["sections"][0]["leadSheet"]["testingRows"] = {first["sampleId"]: {
            "sampleId": first["sampleId"], "section": "750", "paper": "750.4", "result": "Verified", "evidenceRef": "EV-1", "doc": {"amount": amount}}}
        path.write_text(json.dumps(data), encoding="utf-8")

    record("29.00")
    assert len(about(folder, "shows a different amount")) == 1
    record("30.00")
    assert not about(folder, "shows a different amount")


def test_a_check_result_counts_only_for_the_papers_it_looked_at(folder):
    ref = engine.run_review_checks(folder.name)["cast"]["checkRef"]
    output = engine.check_output(folder, ref)
    engine._require_current_check(output, engine.read_engagement(folder))
    path = folder / "engagement.json"
    data = json.loads(path.read_text(encoding="utf-8"))
    data["sections"][0]["leadSheet"]["accounts"][0]["cy"] = 51
    path.write_text(json.dumps(data), encoding="utf-8")
    with mock.patch.object(engine, "require_clear"), pytest.raises(ValueError, match="changed after this check was run"):
        engine.apply_review(folder, engine.read_engagement(folder), {
            "id": "CMD-check-0001", "action": "check", "item": "SR-03", "result": "Passed", "checkRef": ref, "reference": "Looked at it", "actor": "Sipho Senior"},
            "reviewer", "Meeting note")


def test_a_check_that_found_problems_is_not_a_pass(folder):
    ref = engine.run_review_checks(folder.name)["cast"]["checkRef"]
    output = engine.check_output(folder, ref)
    output.write_text(json.dumps({**json.loads(output.read_text(encoding="utf-8")), "ok": False}), encoding="utf-8")
    with pytest.raises(ValueError, match="found problems"):
        engine._require_current_check(output, engine.read_engagement(folder))


def test_last_years_figures_are_only_replaced_by_the_same_year(folder):
    prior = lambda period, text, **options: engine.stage_import(  # noqa: E731
        folder.name, "py.csv", kind="py", period=period, currency="", csv_text=text, commit=True, **options)
    prior("FY2025", TB)
    with pytest.raises(engine.EngineError, match="for FY2024 and the one on file is for FY2025"):
        prior("FY2024", TB.replace("50", "40"), replace=True, replace_reason="Corrected")
    assert [item["period"] for item in engine.imported_files(folder) if item["kind"] == "py"] == ["FY2025"]
    prior("FY2025", TB.replace("50", "45"), replace=True, replace_reason="Corrected")


def test_a_sample_from_a_replaced_ledger_has_to_be_chosen_again(folder):
    choose(folder)
    assert not about(folder, "ledger it was chosen from")
    bring_in(folder, "gl", LINES + "2026-04-01,P3,5300,Repairs,c,15,0\n2026-04-01,P3,1000,Bank,c,0,15\n", replace=True, replace_reason="Missing entries")
    assert len(about(folder, "ledger it was chosen from")) == 2  # the lines are unchanged, but the population grew
    choose(folder, "The ledger was replaced")
    samples = engine.read_engagement(folder)["samples"]
    assert [row["reference"] for row in samples] == ["P1", "P2", "P3"]
    assert not about(folder, "ledger it was chosen from")


def test_a_review_of_the_old_figures_is_no_longer_current(folder):
    with mock.patch.object(engine, "require_clear"), mock.patch.object(engine, "confirmed_materiality", return_value=True):
        for number, (action, role, name) in enumerate((("prepared", "preparer", "Lindiwe Prep"), ("reviewed", "reviewer", "Sipho Senior"))):
            engine.apply_review(folder, engine.read_engagement(folder), {
                "id": f"CMD-sign-{number:04d}", "action": action, "actor": name, "reference": "Reviewed file"}, role, "Meeting note")
    eng = engine.read_engagement(folder)
    assert eng["review"]["reviewed"] and eng["reviewStale"] is False
    bring_in(folder, "tb", TB.replace("50", "65"), replace=True, replace_reason="Corrected by the client")
    eng = engine.read_engagement(folder)
    assert eng["reviewStale"] is True


SHEET = '<?xml version="1.0"?>{doctype}<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>{rows}</sheetData></worksheet>'


def workbook(path, rows, doctype="", extra=None):
    """The smallest workbook Excel would open, with whatever the test puts in its sheet."""
    kinds = "http://schemas.openxmlformats.org/officeDocument/2006/relationships"
    with zipfile.ZipFile(path, "w", zipfile.ZIP_DEFLATED) as package:
        package.writestr("[Content_Types].xml", '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
                         '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
                         '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>'
                         '<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>')
        package.writestr("_rels/.rels", f'<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="r1" Type="{kinds}/officeDocument" Target="xl/workbook.xml"/></Relationships>')
        package.writestr("xl/workbook.xml", f'<?xml version="1.0"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="{kinds}"><sheets><sheet name="TB" sheetId="1" r:id="r1"/></sheets></workbook>')
        package.writestr("xl/_rels/workbook.xml.rels", f'<?xml version="1.0"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="r1" Type="{kinds}/worksheet" Target="worksheets/sheet1.xml"/></Relationships>')
        with package.open("xl/worksheets/sheet1.xml", "w", force_zip64=True) as sheet:
            head, tail = SHEET.format(doctype=doctype, rows="|").split("|")
            sheet.write(head.encode())
            for chunk in rows:
                sheet.write(chunk.encode())
            sheet.write(tail.encode())
        for name, content in (extra or {}).items():
            package.writestr(name, content)


def cells(number, *values):
    return f'<row r="{number}">' + "".join(
        f'<c r="{chr(65 + i)}{number}" t="inlineStr"><is><t>{value}</t></is></c>' if isinstance(value, str) else f'<c r="{chr(65 + i)}{number}"><v>{value}</v></c>'
        for i, value in enumerate(values)) + "</row>"


GOOD = [cells(1, "accountCode", "accountName", "debit", "credit"), cells(2, "5300", "Repairs", 50, 0), cells(3, "1000", "Bank", 0, 50)]


def read(path):
    return engine.stage_import(read.folder, str(path), kind="tb", period="FY2025", currency="")


def test_a_small_file_that_unpacks_to_gigabytes_is_refused_before_it_is_opened(folder, tmp_path):
    read.folder = folder.name
    path = tmp_path / "bomb.xlsx"
    workbook(path, (" " * 1_000_000 for _ in range(320)))
    assert path.stat().st_size < 2_000_000
    started = time.monotonic()
    with pytest.raises(engine.EngineError, match="too large to read"):
        read(path)
    assert time.monotonic() - started < 2


def test_a_stray_cell_in_the_last_corner_of_the_sheet_does_not_hang_the_app(folder, tmp_path):
    read.folder = folder.name
    path = tmp_path / "corner.xlsx"
    workbook(path, [*GOOD, '<row r="1048576"><c r="XFD1048576" s="0"/></row>'])
    started = time.monotonic()
    assert read(path)["rowCount"] == 2
    assert time.monotonic() - started < 30


def test_a_figure_far_below_the_table_is_refused_without_filling_the_gap(folder, tmp_path):
    read.folder = folder.name
    path = tmp_path / "sparse.xlsx"
    workbook(path, [*GOOD, '<row r="1048576"><c r="A1048576"><v>5</v></c></row>'])
    with pytest.raises(engine.EngineError, match="below row 400,000"):
        read(path)


def test_entities_that_multiply_are_refused(folder, tmp_path):
    read.folder = folder.name
    path = tmp_path / "entities.xlsx"
    levels = "".join(f'<!ENTITY e{n} "{f"&e{n - 1};" * 10}">' for n in range(1, 10))
    workbook(path, [cells(1, "&e9;", "accountName", "debit", "credit")], doctype=f'<!DOCTYPE x [<!ENTITY e0 "AAAAAAAAAA">{levels}]>')
    started = time.monotonic()
    with pytest.raises((engine.EngineError, engine.WorkspaceBusyError)):
        read(path)
    assert time.monotonic() - started < 10


def test_macros_and_links_to_other_files_are_never_followed(folder, tmp_path):
    read.folder = folder.name
    path = tmp_path / "linked.xlsx"
    workbook(path, GOOD, extra={"xl/vbaProject.bin": b"\xd0\xcf\x11\xe0 not run", "xl/externalLinks/externalLink1.xml": "<broken"})
    assert read(path)["rowCount"] == 2
