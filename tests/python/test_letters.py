"""Letters, reports and the whole-file records: what they say, and what they refuse to decide."""
from __future__ import annotations

import copy
import json
from datetime import date
from pathlib import Path
import re
import sys
import tempfile
import unittest
from unittest import mock
import zipfile
from xml.etree import ElementTree

ENGINE = Path(__file__).resolve().parents[2] / "engine"
if str(ENGINE) not in sys.path:
    sys.path.insert(0, str(ENGINE))

import audit_engine as ae  # noqa: E402
import file_records  # noqa: E402
import letters  # noqa: E402
from docx_writer import Document, gap  # noqa: E402
from openpyxl import load_workbook  # noqa: E402

MATTER = {"id": "RI-1", "title": "VAT not declared", "description": "Output VAT of R410 000 was left off four returns", "person": "A Example, financial director", "limbs": ["loss", "duty"],
          "basis": "Returns compared with the ledger", "decision": "Reportable", "decidedBy": "P Partner", "decidedAt": "2027-02-01", "firstReportDate": "2027-02-01"}


def engagement(**changes) -> dict:
    eng = {
        "id": "eng-1", "clientName": "Apex Widgets Ltd", "shortName": "Apex", "fy": "2026", "yearEnd": "2026-12-31", "framework": "IFRS for SMEs", "currency": "ZAR",
        "jurisdictionProfile": "za", "revision": "abc123def4567890", "planning": {"walkthroughs": []}, "sections": [], "exceptions": [], "journals": [],
        "misstatementSummary": {"items": []},
        "completion": {"reporting": {}, "goingConcern": {}, "reportableIrregularities": {}},
    }
    for path, value in changes.items():
        holder = eng
        *parents, last = path.split("__")
        for key in parents:
            holder = holder.setdefault(key, {})
        holder[last] = value
    return eng


def text(kind: str, eng: dict, **options) -> str:
    return "\n".join(letters.build(kind, eng, firm_name="Northwind Assurance", **options).lines)


class LetterTests(unittest.TestCase):
    def test_every_document_is_an_unsigned_draft(self) -> None:
        eng = engagement(completion__reporting={"opinion": "Unmodified", "opinionBasis": "Evidence is enough", "opinionBy": "P Partner", "opinionDate": "2027-01-25"},
                         completion__reportableIrregularities={"items": [MATTER]})
        for kind in letters.KINDS:
            with self.subTest(kind=kind):
                doc = letters.build(kind, eng, firm_name="Northwind Assurance")
                body = "\n".join(doc.lines)
                self.assertIn("DRAFT", doc.header)
                self.assertRegex(body, r"Signature: _{10,}")
                signing = [line for line in doc.lines if line.startswith(("Name", "Date:"))]
                self.assertTrue(signing)
                self.assertNotIn("P Partner", "\n".join(signing))
                self.assertNotIn("2027-01-25", "\n".join(signing))
                self.assertTrue(doc.gaps)

    def test_the_report_gives_no_opinion_until_the_partner_records_one(self) -> None:
        body = text("audit-report", engagement())
        self.assertIn("has not recorded an opinion", body)
        self.assertNotIn("In our opinion", body)
        self.assertNotIn("we have not identified a material uncertainty", body)

    def test_each_opinion_has_its_own_wording(self) -> None:
        wanted = {"Unmodified": "present fairly, in all material respects", "Qualified": "except for", "Adverse": "do not present fairly", "Disclaimer": "We do not express an opinion"}
        for opinion, phrase in wanted.items():
            body = text("audit-report", engagement(completion__reporting={"opinion": opinion, "opinionBasis": "Stock could not be counted"}))
            self.assertIn(phrase, body)
            for other, unwanted in wanted.items():
                if other not in {opinion, "Unmodified"}:
                    self.assertNotIn(unwanted, body, f"{opinion} holds {other} wording")
        self.assertNotIn("give a true and fair", body)

    def test_the_report_uses_the_headings_and_phrase_the_standard_sets(self) -> None:
        body = text("audit-report", engagement(completion__reporting={"opinion": "Unmodified"}))
        self.assertRegex(body, "In our opinion, the financial statements present fairly, in all material respects,.*in accordance with")
        self.assertIn("Responsibilities of the directors for the financial statements", body)
        self.assertIn("Auditor's responsibilities for the audit of the financial statements", body)

    def test_going_concern_section_follows_the_period(self) -> None:
        settled = {"completion__goingConcern": {"conclusion": "No material uncertainty"}, "completion__reporting": {"opinion": "Unmodified"}}
        before = text("audit-report", engagement(**settled))
        after = text("audit-report", engagement(yearEnd="2027-12-31", **settled))
        self.assertNotIn("we have not identified a material uncertainty", before)
        self.assertIn("we have not identified a material uncertainty", after)
        self.assertIn("at least twelve months from the date the financial statements were approved", after)

    def test_undecided_weaknesses_stay_out_of_the_letters(self) -> None:
        rows = [{"id": "D1", "title": "No review of supplier changes", "significance": "Significant"}, {"id": "D2", "title": "Late reconciliations", "significance": "Other"},
                {"id": "D3", "title": "Shared passwords", "significance": "Undecided"}]
        eng = engagement(completion__controlDeficiencies=rows)
        management, governance = (letters.build(kind, eng) for kind in ("management-letter", "governance-letter"))
        for doc in (management, governance):
            headings = [line for line in doc.lines if re.match(r"\d+\. ", line)]
            self.assertFalse([line for line in headings if "Shared passwords" in line])
            self.assertIn("hasn't decided how much they matter: Shared passwords", "\n".join(doc.lines))
        self.assertIn("2. Late reconciliations", management.lines)
        self.assertNotIn("Late reconciliations", "\n".join(governance.lines))

    def test_uncorrected_misstatements_are_listed_once_with_their_total(self) -> None:
        summary = {"items": [{"id": "E1", "classification": "uncorrected", "amount": 1200, "source": "exception"}, {"id": "J1", "classification": "uncorrected", "amount": 1200, "deduplicated": True},
                             {"id": "E2", "classification": "corrected", "amount": 900, "source": "exception"}]}
        body = text("representation-letter", engagement(misstatementSummary=summary, exceptions=[{"id": "E1", "description": "Invoice booked twice"}]))
        self.assertIn("E1 | Invoice booked twice", body)
        self.assertNotIn("J1", body)
        self.assertNotIn("E2", body)
        self.assertIn("Total |  |  | ZAR 1,200.00", body)

    def test_irregularity_reports_need_the_auditors_decision_and_south_africa(self) -> None:
        for kind in letters.SOUTH_AFRICA_ONLY:
            with self.assertRaisesRegex(letters.LetterError, "South Africa"):
                letters.build(kind, engagement(jurisdictionProfile="uk", completion__reportableIrregularities={"items": [MATTER]}))
            for undecided in ("Under consideration", "Not reportable", ""):
                with self.assertRaisesRegex(letters.LetterError, "hasn't recorded"):
                    letters.build(kind, engagement(completion__reportableIrregularities={"items": [{**MATTER, "decision": undecided}]}))
        with self.assertRaisesRegex(letters.LetterError, "more than one"):
            letters.build("ri-notice", engagement(completion__reportableIrregularities={"items": [MATTER, {**MATTER, "id": "RI-2"}]}))
        self.assertNotIn("Auditing Profession Act", text("audit-report", engagement(jurisdictionProfile="uk")))

    def test_section_45_dates_and_the_open_outcome(self) -> None:
        eng = engagement(completion__reportableIrregularities={"items": [MATTER]})
        self.assertIn("4 February 2027", text("ri-notice", eng))
        second = text("ri-second-report", eng)
        self.assertIn("3 March 2027", second)
        self.assertEqual(second.count("choose: "), 3)
        report = text("audit-report", eng)
        self.assertIn("Report on other legal and regulatory requirements", report)
        ended = copy.deepcopy(eng)
        ended["completion"]["reportableIrregularities"]["items"][0]["outcome"] = "none"
        self.assertNotIn("Report on other legal and regulatory requirements", text("audit-report", ended))

    def test_the_word_file_opens_and_keeps_awkward_text(self) -> None:
        doc = Document("A & B <Ltd>", "DRAFT", "Footer")
        doc.text(f"Trade & <debtors> \x07 {gap('date')}")
        doc.table(["One", "Two"], [["=1+1", "ünï"]], [1, 1])
        with tempfile.TemporaryDirectory() as folder:
            path = doc.save(Path(folder) / "draft.docx")
            with zipfile.ZipFile(path) as package:
                for name in package.namelist():
                    ElementTree.fromstring(package.read(name))
                body = "".join(ElementTree.fromstring(package.read("word/document.xml")).itertext())
        self.assertIn("Trade & <debtors>", body)
        self.assertIn("[date]", body)
        self.assertEqual(doc.gaps, ["date"])


class RecordTests(unittest.TestCase):
    def test_south_africa_has_to_consider_irregularities_before_sign_off(self) -> None:
        self.assertTrue(any("Reportable irregularities" in line for line in file_records.completion_open(engagement())))
        self.assertEqual(file_records.completion_open(engagement(jurisdictionProfile="uk")), [])
        self.assertEqual(file_records.completion_open(engagement(jurisdictionProfile="")), [])
        done = {"conclusion": "No matter came to our attention", "by": "P Partner", "date": "2027-01-20", "basis": "Minutes, tax and legal letters read"}
        self.assertEqual(file_records.completion_open(engagement(completion__reportableIrregularities=done)), [])
        clash = file_records.completion_open(engagement(completion__reportableIrregularities={**done, "items": [MATTER]}))
        self.assertTrue(any("matters are recorded" in line for line in clash))
        waiting = file_records.completion_open(engagement(completion__reportableIrregularities={**done, "conclusion": "Matters recorded and decided", "items": [{**MATTER, "decision": "Under consideration"}]}))
        self.assertTrue(any("decide whether it is reportable" in line for line in waiting))

    def test_a_standing_review_is_not_undone(self) -> None:
        eng = engagement(review={"reviewed": {"by": "R", "revision": "abc123def4567890"}})
        self.assertTrue(file_records.already_reviewed(eng))
        self.assertFalse(file_records.already_reviewed({**eng, "reviewStale": True}))
        self.assertFalse(file_records.already_reviewed({**eng, "revision": "other"}))
        self.assertTrue(file_records.already_reviewed({"sealed": True}))

    def test_relying_on_a_control_needs_a_test_of_it(self) -> None:
        row = {"id": "WT-1", "relianceDecision": "Reliance", "designImplemented": "Effective"}
        self.assertIn("needs a test of it", file_records.planning_open(engagement(planning__walkthroughs=[row]))[0])
        tested = {**row, "testPerformed": "Reperformed", "testPeriod": "Jan to Dec", "sampleSize": 25, "testEvidenceRef": "TOC-1", "testResult": "Worked as designed"}
        self.assertEqual(file_records.planning_open(engagement(planning__walkthroughs=[tested])), [])
        self.assertIn("revised approach", file_records.planning_open(engagement(planning__walkthroughs=[{**tested, "testResult": "Did not work as designed"}]))[0])
        self.assertEqual(file_records.planning_open(engagement(planning__walkthroughs=[{**row, "relianceDecision": "Substantive-only"}])), [])

    def test_section_45_steps_are_asked_for_once_they_are_due(self) -> None:
        def left(day: str, **more) -> str:
            record = {"conclusion": "Matters recorded and decided", "by": "P Partner", "date": "2027-02-01", "basis": "Read the minutes", "items": [{**MATTER, **more}]}
            return " ".join(file_records.completion_open(engagement(completion__reportableIrregularities=record), date.fromisoformat(day)))
        self.assertEqual(left("2027-02-03"), "")
        self.assertIn("written notice, due by 2027-02-04", left("2027-02-04"))
        self.assertNotIn("second report", left("2027-02-04"))
        sent = {"noticeDate": "2027-02-02"}
        self.assertEqual(left("2027-03-02", **sent), "")
        for wanted in ("second report, due by 2027-03-03", "outcome for the second report"):
            self.assertIn(wanted, left("2027-03-03", **sent))
        self.assertEqual(left("2027-04-01", **sent, secondReportDate="2027-03-01", outcome="stopped"), "")

    def test_unknown_choices_and_shapes_are_refused(self) -> None:
        bad = [("completion", {"controlDeficiencies": [{"significance": "Huge"}]}), ("completion", {"otherInformation": []}), ("completion", {"reportableIrregularities": {"items": [{"decision": "Maybe"}]}}),
               ("completion", {"reportableIrregularities": {"items": [{"id": "1"}, {"id": "1"}]}}), ("completion", {"reportableIrregularities": {"items": [{"firstReportDate": "1/2/2027"}]}}),
               ("planning", {"serviceOrganisations": {}}), ("planning", {"periodStart": "soon"}), ("planning", {"walkthroughs": [{"testResult": "Fine"}]})]
        for key, value in bad:
            with self.subTest(value=value), self.assertRaises(ValueError):
                ae._check_register_shape(value, key)


class ExportTests(unittest.TestCase):
    def setUp(self) -> None:
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        self.old_root = ae.ROOT
        ae.use_root(self.tmp.name)
        self.addCleanup(lambda: ae.use_root(str(self.old_root)) if self.old_root.is_dir() else None)
        self.child = Path(self.tmp.name) / "Apex_FY2026"
        for name in ae.SUBFOLDERS:
            (self.child / name).mkdir(parents=True)
        eng = engagement(folderName="Apex_FY2026", folderPath=str(self.child), status="DRAFT", materiality={"om": "100000", "pm": "75000", "ct": "5000"})
        eng.pop("revision"), eng.pop("misstatementSummary")
        (self.child / "engagement.json").write_text(json.dumps(eng), encoding="utf-8")
        ae.append_history(self.child, {"actor": "T", "phase": "00 - Governance & Setup", "section": "Engagement", "action": "Created", "summary": "Test file"})

    def test_drafts_do_not_change_the_file_version(self) -> None:
        before = ae.read_engagement(self.child)["revision"]
        letter = ae.export_letter("Apex_FY2026", "engagement-letter")
        papers = ae.export_file_papers("Apex_FY2026")
        self.assertTrue(Path(letter["path"]).name.startswith("DRAFT-engagement-letter"))
        self.assertTrue(letter["draft"] and letter["toComplete"])
        self.assertEqual(ae.read_engagement(self.child)["revision"], before)
        book = load_workbook(papers["path"])
        self.assertEqual(book.sheetnames[:4], ["Index", "P10", "P20", "P30"])
        self.assertIn("C30", book.sheetnames)
        said = "\n".join(str(cell.value) for row in book["C40"].iter_rows() for cell in row if cell.value)
        self.assertIn("Not recorded", said)

    def test_another_clients_name_stops_the_letter(self) -> None:
        with mock.patch.object(ae, "load_preferences", return_value={"priorClientTerms": ["Rival Traders"]}):
            eng = json.loads((self.child / "engagement.json").read_text(encoding="utf-8"))
            eng["planning"]["letterDetails"] = {"address": "Rival Traders, 1 Main Road"}
            (self.child / "engagement.json").write_text(json.dumps(eng), encoding="utf-8")
            with self.assertRaisesRegex(ae.EngineError, "another client"):
                ae.export_letter("Apex_FY2026", "engagement-letter")
        self.assertEqual(list((self.child / "07_Review_Closeout").glob("*.docx")), [])

    def test_a_wrong_name_or_format_is_refused(self) -> None:
        with self.assertRaisesRegex(ae.EngineError, "Unknown document"):
            ae.export_letter("Apex_FY2026", "love-letter")
        with self.assertRaisesRegex(ae.EngineError, "ending in .docx"):
            ae.export_letter("Apex_FY2026", "engagement-letter", out_path=str(Path(self.tmp.name) / "x.pdf"))


if __name__ == "__main__":
    unittest.main()
