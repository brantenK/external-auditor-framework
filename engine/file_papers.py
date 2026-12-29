"""The workbook for the parts of the audit file that belong to no one section: planning, risks, controls and completion.

Another auditor should be able to follow it without the app. What isn't recorded is shown as not recorded,
never left out silently, and nothing here is concluded on the auditor's behalf.
"""
from __future__ import annotations

from pathlib import Path
from typing import Any

from openpyxl import Workbook

try:
    from .standards import RI_OUTCOMES, is_south_africa, period_start, revised_standards_apply, ri_deadlines, ri_records
    from .wp_export import _dated_before, _misstatement_sheet, _signoffs
    from .wp_layout import Column, Link, PaperSheet, format_money_text, humanize, plain, to_float
except ImportError:  # pragma: no cover - direct engine-dir import
    from standards import RI_OUTCOMES, is_south_africa, period_start, revised_standards_apply, ri_deadlines, ri_records
    from wp_export import _dated_before, _misstatement_sheet, _signoffs
    from wp_layout import Column, Link, PaperSheet, format_money_text, humanize, plain, to_float

NOT_RECORDED = "Not recorded"
_LIMBS = {"loss": "Material financial loss", "fraud": "Fraud or theft", "duty": "Material breach of fiduciary duty"}


def _part(holder: Any, key: str) -> dict:
    found = holder.get(key) if isinstance(holder, dict) else None
    return found if isinstance(found, dict) else {}


def _rows(holder: Any, key: str) -> list[dict]:
    found = holder.get(key) if isinstance(holder, dict) else None
    if isinstance(found, dict):  # Estimates and final analytics can be saved as one record.
        found = [found]
    return [row for row in found if isinstance(row, dict)] if isinstance(found, list) else []


def _said(value: Any) -> str:
    return plain(value) or NOT_RECORDED


def _yes(value: Any) -> str:
    return "Yes" if value is True else "No"


class _Book:
    """Sheets that share a header, in the order of the index."""

    def __init__(self, eng: dict, firm: str, context: dict):
        self.eng, self.context = eng, context
        self.planning, self.completion = _part(eng, "planning"), _part(eng, "completion")
        self.banner = f"{firm.upper()} — AUDIT WORKING PAPER" if firm else "AUDIT WORKING PAPER"
        self.signed, self.lapsed = _signoffs(eng)
        self.wb = Workbook()
        self.index: list[tuple[str, str, str]] = []
        self.names = {plain(row.get("code")): plain(row.get("name")) for row in eng.get("sections") or [] if isinstance(row, dict)}
        labels = context.get("assertionLabels")
        self.assertions = labels if isinstance(labels, dict) else {}

    def labels(self, key: str) -> Any:
        return self.context.get(key) or {}

    def section(self, code: Any) -> str:
        text = plain(code)
        return f"{text} {self.names.get(text, '')}".strip() or NOT_RECORDED

    def assertion(self, item: Any) -> str:
        return plain(self.assertions.get(plain(item))) or humanize(item) or NOT_RECORDED

    def header(self, ref: str) -> list[tuple[str, Any]]:
        eng = self.eng
        return [("Client name", plain(eng.get("clientName"))), ("Prepared by", self.signed.get("prepared", "")), ("Framework", _said(eng.get("framework"))),
                ("Year end", _said(eng.get("yearEnd"))), ("First review", self.signed.get("reviewed", "")), ("Final review", self.signed.get("final", "")),
                ("WP reference", ref), ("File version", plain(eng.get("revision"))[:12]), ("Currency", _said(eng.get("currency")))]

    def sheet(self, ref: str, name: str, widths: list[float], purpose: str, summary: str, dated: tuple = ()) -> PaperSheet:
        ws = self.wb.create_sheet(ref)
        scale = max(1.0, 150 / sum(widths))
        paper = PaperSheet(ws, [width * scale for width in widths], ref)
        paper.title(self.banner, f"{ref} — {name}")
        paper.pairs(self.header(ref), across=3 if len(widths) >= 9 else 2)
        for text in self.lapsed + _dated_before(self.eng, self.signed, *dated):
            paper.note(text, warn=True)
        paper.gap()
        paper.pairs([("Purpose", purpose), ("Index", Link("Back to the index", "Index"))])
        self.index.append((ref, name, summary))
        return paper


def _block(sheet: PaperSheet, title: str) -> None:
    sheet.gap()
    sheet.banner(title.upper())


def _checks(labels: Any, values: Any) -> list[list]:
    """Each statement of a tick list with what was recorded against it."""
    texts = labels if isinstance(labels, list) else []
    record = values if isinstance(values, (dict, list)) else {}
    look = (lambda i: record[i] if i < len(record) else None) if isinstance(record, list) else (lambda i: record.get(str(i), record.get(i)))
    return [[text, _yes(look(number))] for number, text in enumerate(texts)]


def _dispositions(labels: Any, records: Any, note: str) -> list[list]:
    items = [item for item in labels if isinstance(item, dict)] if isinstance(labels, list) else []
    records = records if isinstance(records, dict) else {}
    if not items:
        items = [{"id": key, "label": key} for key in records]
    return [[item.get("label"), _said(_part(records, item.get("id")).get("status")), _said(_part(records, item.get("id")).get(note))] for item in items]


def _acceptance(book: _Book) -> None:
    planning, profile, independence = book.planning, _part(book.planning, "engagementProfile"), _part(book.planning, "independence")
    rows = _dispositions(book.labels("acceptance"), planning.get("acceptance"), "note")
    done = sum(row[1] == "Done" for row in rows)
    sheet = book.sheet("P10", "Acceptance, terms and independence", [44, 16, 40, 40], "Show that the engagement was properly accepted, on agreed terms, by a team that is independent.",
                       f"{done} of {len(rows)} acceptance steps done. Independence: {_said(independence.get('confirmed'))}")
    _block(sheet, "Acceptance and continuance")
    sheet.table([Column("Step"), Column("Status"), Column("Note or reference", span=2)], rows)
    _block(sheet, "The engagement")
    start = period_start(book.eng)
    sheet.pairs([(label, _said(profile.get(key))) for label, key in (("Type of engagement", "engagementType"), ("Accepted or continued", "continuanceOrAcceptance"), ("Reason for the audit", "mandate"),
                                                                     ("Team and roles", "teamResponsibilities"), ("Timetable", "timetable"), ("Approval", "approvalEvidence"))]
                + [("Period audited", f"{start.isoformat() if start else NOT_RECORDED} to {_said(book.eng.get('yearEnd'))}"),
                   ("Fraud and going concern standards", "ISA 240 (Revised) and ISA 570 (Revised 2024)" if revised_standards_apply(book.eng) else "The editions before the 2024 and 2025 revisions, because the period began before 15 December 2026")])
    _block(sheet, "Independence")
    sheet.table([Column("Threat considered", span=2), Column("Threat found", span=2)], _checks(book.labels("threats"), independence.get("threats")))
    sheet.pairs([("Conclusion", _said(independence.get("confirmed"))), ("Safeguards and reasoning", _said(independence.get("safeguards")))])


def _materiality(book: _Book) -> None:
    mat, bench = _part(book.eng, "materiality"), _part(book.planning, "benchmark")
    confirmed = plain(book.eng.get("materialityConfirmedBy"))
    sheet = book.sheet("P20", "Materiality", [30, 22, 22, 22, 40], "Record the amounts used to plan the audit and to weigh misstatements, and why they fit this entity.",
                       f"Overall {format_money_text(mat.get('om')) or 'not set'}, confirmed by {confirmed or 'nobody yet'}")
    _block(sheet, "Amounts")
    sheet.table([Column("Level", span=2), Column("Amount", "money"), Column("What it is used for", span=2)], [
        ["Overall materiality", to_float(mat.get("om"), None), "The financial statements as a whole"],
        ["Performance materiality", to_float(mat.get("pm"), None), "Planning the extent of testing"],
        ["Clearly trivial", to_float(mat.get("ct"), None), "Misstatements below this are not accumulated"]])
    _block(sheet, "How it was set")
    sheet.pairs([("Benchmark", _said(mat.get("benchmark") or bench.get("type"))), ("Benchmark amount", _said(mat.get("benchmarkAmount") or bench.get("amount"))),
                 ("Percentage", _said(mat.get("pct") or bench.get("pct"))), ("Reasons", _said(mat.get("rationale") or bench.get("rationale"))),
                 ("Confirmed by", f"{confirmed}, {plain(book.eng.get('materialityConfirmedAt'))}".strip(", ") if confirmed else "Not confirmed")])
    history = _rows(book.planning, "materialityHistory")
    if history:
        _block(sheet, "Changes during the audit")
        sheet.table([Column("Date"), Column("Overall", "money"), Column("Performance", "money"), Column("Clearly trivial", "money"), Column("Reason and who confirmed")], [
            [plain(row.get("confirmedAt") or row.get("timestamp") or row.get("date")), to_float(row.get("om"), None), to_float(row.get("pm"), None), to_float(row.get("ct"), None),
             "; ".join(filter(None, (plain(row.get("rationale") or row.get("reason")), plain(row.get("confirmedBy") or row.get("actor")))))] for row in history])


def _risks(book: _Book) -> None:
    risks = _rows(book.planning, "risks")
    sheet = book.sheet("P30", "Risks and responses", [22, 20, 40, 13, 16, 40, 16, 16], "Link each assessed risk of material misstatement to the work done in response.",
                       f"{len(risks)} risks recorded" if risks else "No risks recorded")
    _block(sheet, "Risk register")
    if not risks:
        sheet.note("No risks are recorded.", warn=True)
        return
    flags = (("fraudOrOverride", "Fraud or override"), ("estimateUncertainty", "Estimate"), ("relatedPartyRisk", "Related party"))
    sheet.table([Column("Section"), Column("Assertion"), Column("Risk"), Column("Rating"), Column("Marked as"), Column("Response"), Column("Procedure"), Column("Controls")], [
        [book.section(row.get("section")), book.assertion(row.get("assertion")), _said(row.get("description")), _said(row.get("rating") or row.get("inherentRisk")),
         ", ".join(label for key, label in flags if row.get(key) is True) or "-", _said(row.get("response")) if row.get("active") is not False else f"Not applied: {_said(row.get('exclusionReason'))}",
         plain(row.get("procedureRef")) or _linked(book, row), plain(row.get("controlsReliance")) or "Substantive-only"] for row in risks])


def _linked(book: _Book, risk: dict) -> str:
    """The active procedures on the risk's section that answer it, by their references."""
    for section in book.eng.get("sections") or []:
        if isinstance(section, dict) and plain(section.get("code")) == plain(risk.get("section")):
            refs = [plain(row.get("ref") or row.get("id")) for row in section.get("procedures") or [] if isinstance(row, dict) and row.get("active") is True
                    and (plain(row.get("riskId")) == plain(risk.get("id")) != "" or plain(row.get("assertionId")) == plain(risk.get("assertion")) != "")]
            if refs:
                return ", ".join(dict.fromkeys(refs))
    return "None linked"


def _controls(book: _Book) -> None:
    rows = _rows(book.planning, "walkthroughs")
    relied = [row for row in rows if plain(row.get("relianceDecision")) == "Reliance"]
    sheet = book.sheet("P40", "Understanding and tests of controls", [20, 20, 26, 16, 16, 16, 30, 30], "Record how key processes work, whether their controls are well designed and in place, and the tests of any control the audit relies on.",
                       f"{len(rows)} walkthroughs, {len(relied)} controls relied on" if rows else "No walkthrough recorded")
    if not rows:
        _block(sheet, "Walkthroughs")
        sheet.note("No walkthrough is recorded.", warn=True)
        return
    _block(sheet, "Walkthroughs")
    sheet.table([Column("Section"), Column("Assertion"), Column("Control"), Column("Process owner"), Column("System"), Column("Frequency"), Column("Transaction followed"), Column("Design and implementation")], [
        [book.section(row.get("section")), book.assertion(row.get("assertion")), _said(row.get("controlObjective")), _said(row.get("processOwner")), _said(row.get("system")), _said(row.get("frequency")),
         _said(row.get("transactionRef")), _said(row.get("designImplemented"))] for row in rows])
    _block(sheet, "Decision to rely on controls")
    sheet.table([Column("Section"), Column("Decision"), Column("Reasons", span=4), Column("Revised approach", span=2)], [
        [book.section(row.get("section")), _said(row.get("relianceDecision")), _said(row.get("substantiveRationale") or row.get("rationale")), plain(row.get("revisedApproach")) or "-"] for row in rows])
    for row in rows:
        items = _rows(row, "itemsTested")
        if row not in relied and not items and not plain(row.get("testPerformed")):
            continue
        _block(sheet, f"Test of control: {plain(row.get('controlObjective')) or book.section(row.get('section'))}")
        sheet.pairs([("Test done", _said(row.get("testPerformed"))), ("Period covered", _said(row.get("testPeriod"))), ("Times the control ran", _said(row.get("population"))), ("Items tested", _said(row.get("sampleSize"))),
                     ("Deviations", _said(row.get("deviations"))), ("Result", _said(row.get("testResult"))), ("Evidence", _said(row.get("testEvidenceRef"))), ("Tested by", _said(row.get("testedBy")))], across=2)
        if items:
            sheet.table([Column("Item", span=2), Column("Date"), Column("Result", span=2), Column("Note", span=3)], [
                [_said(item.get("ref")), plain(item.get("date")), _said(item.get("result")), plain(item.get("note")) or "-"] for item in items])


def _service_organisations(book: _Book) -> None:
    rows = _rows(book.planning, "serviceOrganisations")
    if not rows:
        return
    sheet = book.sheet("P50", "Service organisations", [30, 40, 40, 40], "Understand the outside providers that process or hold the entity's records, and get evidence over what they do.", f"{len(rows)} recorded")
    for row in rows:
        _block(sheet, plain(row.get("name")) or "Service organisation")
        sheet.pairs([(label, _said(row.get(key))) for label, key in (
            ("Service", "service"), ("Accounts affected", "sections"), ("Why it matters to the audit", "significance"), ("How its controls and the entity's own were understood", "understanding"),
            ("Report on its controls", "reportType"), ("Date or period of the report", "reportPeriod"), ("Auditor of the report", "reportAuditor"),
            ("Controls the entity itself must run", "userControls"), ("Other evidence obtained", "gapWork"), ("Evidence", "evidenceRef"), ("Conclusion", "conclusion"))])


def _completion(book: _Book) -> None:
    done, tie = book.completion, _part(book.completion, "afsTieOut")
    concern = _part(done, "goingConcern")
    sheet = book.sheet("C10", "Completion", [30, 24, 20, 20, 24, 40], "Bring the audit to a close: agree the financial statements to the records, look at them as a whole, and cover what happened after year-end.",
                       f"Going concern: {_said(concern.get('conclusion'))}")
    _block(sheet, "Financial statements agreed to the trial balance")
    difference = to_float(tie.get("adjustedTbTotal"), None), to_float(tie.get("statementTotal"), None)
    sheet.pairs([("Trial balance total after journals", difference[0] if difference[0] is not None else NOT_RECORDED), ("Financial statements total", difference[1] if difference[1] is not None else NOT_RECORDED),
                 ("Difference", round(difference[0] - difference[1], 2) if None not in difference else NOT_RECORDED), ("Sections in this total", ", ".join(map(plain, tie.get("tbSections") or [])) or "Whole trial balance"),
                 ("Comparatives agreed", _yes(tie.get("comparativesAgreed"))), ("Cash flows agreed", _yes(tie.get("cashFlowAgreed"))), ("Source", _said(tie.get("sourceRef")))], across=2)
    _block(sheet, "Final analytical review")
    analytics = _rows(done, "finalAnalytics")
    if not analytics:
        sheet.note("Not recorded.", warn=True)
    for row in analytics:
        sheet.pairs([("Review", _said(row.get("summary"))), ("Unusual movements", _said(row.get("unusualVariances"))), ("Evidence", _said(row.get("evidenceRef"))), ("Conclusion", _said(row.get("conclusion")))])
    _block(sheet, "Accounting estimates")
    estimates = _rows(done, "estimates")
    if estimates:
        sheet.table([Column("Estimate"), Column("Conclusion"), Column("Management", "money"), Column("Auditor's expectation", "money"), Column("Evidence"), Column("Method and assumptions")], [
            [_said(row.get("item")), _said(row.get("conclusion")), to_float(row.get("managementAmount"), None), to_float(row.get("auditExpectation"), None), _said(row.get("evidenceRef")), _said(row.get("method"))] for row in estimates])
    else:
        sheet.note("No accounting estimate is recorded.")
    _block(sheet, "Events after year-end")
    events = _rows(done, "events")
    if events:
        sheet.table([Column("Event"), Column("Date"), Column("Treatment"), Column("Evidence", span=2), Column("Conclusion")], [
            [_said(row.get("event")), _said(row.get("date")), _said(row.get("adjusting")), _said(row.get("evidence")), _said(row.get("conclusion"))] for row in events])
    else:
        sheet.note("No event is recorded. The search for later events is on section SE.")
    _block(sheet, "Going concern")
    sheet.table([Column("Indicator considered", span=4), Column("Present", span=2)], _checks(book.labels("goingConcern"), concern.get("indicators")))
    sheet.pairs([("Period assessed to", _said(concern.get("period"))), ("Evidence", _said(concern.get("evidence"))), ("Conclusion", _said(concern.get("conclusion")))])
    _block(sheet, "Related parties")
    related = _rows(done, "related")
    if related:
        sheet.table([Column("Name"), Column("Relationship"), Column("Amount", "money"), Column("Terms", span=2), Column("Transaction")], [
            [_said(row.get("name")), _said(row.get("relationship")), to_float(row.get("amount"), None), _said(row.get("armsLength")), _said(row.get("transaction"))] for row in related])
    else:
        sheet.note("No related party is recorded here. The work is on the related parties section.")
    _block(sheet, "Written representations")
    sheet.table([Column("Representation", span=3), Column("Status"), Column("Letter date or paragraph", span=2)], _dispositions(book.labels("representations"), done.get("representations"), "reference"))


def _deficiencies(book: _Book) -> None:
    rows = _rows(book.completion, "controlDeficiencies")
    sheet = book.sheet("C20", "Control weaknesses", [26, 34, 34, 34, 18, 34], "Collect the weaknesses in internal control found during the audit, and decide which must be reported and to whom.",
                       f"{len(rows)} recorded, {sum(plain(row.get('significance')) == 'Significant' for row in rows)} significant" if rows else "None recorded")
    _block(sheet, "Weaknesses")
    if not rows:
        sheet.note("No control weakness is recorded.")
        return
    sheet.table([Column("Weakness"), Column("What was found"), Column("What it could lead to"), Column("Recommendation"), Column("How much it matters"), Column("Management's reply")], [
        [_said(row.get("title")), "; ".join(filter(None, (_said(row.get("description")), f"Evidence: {plain(row['evidenceRef'])}" if plain(row.get("evidenceRef")) else ""))), _said(row.get("effect")), _said(row.get("recommendation")),
         f"{plain(row.get('significance')) or 'Undecided'}{', decided by ' + plain(row['decidedBy']) if plain(row.get('decidedBy')) else ''}",
         "; ".join(filter(None, (plain(row.get(key)) for key in ("managementResponse", "responseOwner", "responseDate")))) or "None recorded"] for row in rows])


def _irregularities(book: _Book) -> None:
    if not is_south_africa(book.eng):
        return
    record, items = ri_records(book.eng)
    sheet = book.sheet("C30", "Reportable irregularities", [40, 40, 30, 40], "Record the auditor's consideration of whether anything found has to be reported to the IRBA under section 45 of the Auditing Profession Act 26 of 2005.",
                       plain(record.get("conclusion")) or "Not considered yet")
    _block(sheet, "The auditor's consideration")
    sheet.pairs([("Conclusion", _said(record.get("conclusion"))), ("Reasons", _said(record.get("basis"))), ("Considered by", _said(record.get("by"))), ("Date", _said(record.get("date")))])
    for row in items:
        dates = ri_deadlines(row)
        _block(sheet, f"Matter: {plain(row.get('title')) or plain(row.get('id'))}")
        sheet.pairs([("What happened", _said(row.get("description"))), ("Who was responsible", _said(row.get("person"))), ("Part of the definition", "; ".join(_LIMBS[key] for key in row.get("limbs") or [] if key in _LIMBS) or NOT_RECORDED),
                     ("Decision", _said(row.get("decision"))), ("Reasons", _said(row.get("basis"))), ("Decided by", "; ".join(filter(None, (plain(row.get("decidedBy")), plain(row.get("decidedAt"))))) or NOT_RECORDED), ("Evidence", _said(row.get("evidenceRef")))])
        if plain(row.get("decision")) == "Reportable":
            due = {key: value.isoformat() if value else "Set by the first report" for key, value in dates.items()}
            sheet.table([Column("Step"), Column("Done on"), Column("Due by"), Column("Detail")], [
                ["First report to the IRBA", _said(row.get("firstReportDate")), "Without delay", "-"],
                ["Written notice to the management board", _said(row.get("noticeDate")), due["notice"], "-"],
                ["Discussion with the management board", _said(row.get("discussionDate")), "Before the second report", _said(row.get("representations"))],
                ["Second report to the IRBA", _said(row.get("secondReportDate")), due["second"], RI_OUTCOMES.get(plain(row.get("outcome")), NOT_RECORDED).capitalize()]])
            if plain(row.get("outcomeBasis")):
                sheet.pairs([("Basis for the second report", plain(row.get("outcomeBasis")))])


def _reporting(book: _Book) -> None:
    report, other = _part(book.completion, "reporting"), _part(book.completion, "otherInformation")
    sheet = book.sheet("C40", "Reporting", [56, 20, 40, 34], "Record the partner's decision on the opinion and the last checks before the report is signed.",
                       f"Opinion: {plain(report.get('opinion')) or 'not recorded'}")
    _block(sheet, "Other information in the annual report")
    sheet.pairs([("Documents", _said(other.get("documents"))), ("Result of reading them", _said(other.get("result"))), ("Details", plain(other.get("details")) or "-"),
                 ("Read by", "; ".join(filter(None, (plain(other.get("readBy")), plain(other.get("readDate"))))) or NOT_RECORDED), ("Evidence", _said(other.get("evidenceRef")))])
    _block(sheet, "Checks on the financial statements")
    sheet.table([Column("Check", span=2), Column("Done", span=2)], _checks(book.labels("statementChecks"), report.get("checklist")))
    _block(sheet, "Opinion")
    sheet.pairs([("Opinion", _said(report.get("opinion"))), ("Basis", _said(report.get("opinionBasis"))), ("Decided by", _said(report.get("opinionBy"))), ("Date decided", _said(report.get("opinionDate"))),
                 ("Key audit matters or emphasis", plain(report.get("kam")) or "None recorded"), ("Financial statements approved on", _said(report.get("afsDate")))])
    left_out = _rows(book.planning, "accountExclusions")
    if left_out:
        balances = {plain(row.get("accountCode")): row.get("balance") for row in _part(book.eng, "adjustedTb").get("accounts") or [] if isinstance(row, dict)}
        _block(sheet, "Accounts left out of the audit sections")
        sheet.table([Column("Account"), Column("Balance", "money"), Column("Reason"), Column("Recorded by")], [
            [plain(row.get("accountCode")), to_float(balances.get(plain(row.get("accountCode"))), None), _said(row.get("reason")), _said(row.get("by") or row.get("recordedBy"))] for row in left_out])


def export_file_papers_xlsx(eng: dict, out_path: str | Path, *, firm_name: str = "", context: dict | None = None) -> Path:
    """Write the planning and completion workbook. ``context`` holds the wording of the tick lists from the catalogue."""
    book = _Book(eng or {}, str(firm_name or "").strip(), context or {})
    for write in (_acceptance, _materiality, _risks, _controls, _service_organisations, _completion, _deficiencies, _irregularities, _reporting):
        write(book)
    summary = _part(eng, "misstatementSummary")
    if summary.get("items"):
        _misstatement_sheet(book.wb, eng, summary, book.header("Misstatements"), book.banner, "C10", book.lapsed)
        book.index.append(("Misstatements", "Misstatements for the whole file", f"{len(summary['items'])} recorded"))
    front = book.wb.active
    front.title = "Index"
    sheet = PaperSheet(front, [20, 50, 80], "Index")
    sheet.title(book.banner, "Planning and completion papers")
    sheet.pairs(book.header("Index"), across=1)
    for text in book.lapsed:
        sheet.note(text, warn=True)
    sheet.gap()
    sheet.table([Column("Paper"), Column("Subject"), Column("What it shows")], [[Link(ref, ref), name, summary] for ref, name, summary in book.index])
    sections = [row for row in eng.get("sections") or [] if isinstance(row, dict)]
    sheet.gap()
    sheet.banner("SECTIONS IN THE FILE, EACH EXPORTED AS ITS OWN WORKBOOK")
    if sections:
        sheet.table([Column("Section"), Column("Name"), Column("Procedures done")], [
            [plain(row.get("code")), plain(row.get("name")), "Out of scope: " + _said(row.get("scopeNote") or row.get("rationale")) if row.get("scoped") is False else
             "{} of {}".format(sum(proc.get("status") == "Tested" for proc in active), len(active)) if (active := [proc for proc in row.get("procedures") or [] if isinstance(proc, dict) and proc.get("active") is True]) else "None"]
            for row in sections])
    else:
        sheet.note("No section is set up.")
    out = Path(out_path)
    out.parent.mkdir(parents=True, exist_ok=True)
    book.wb.save(out)
    return out
