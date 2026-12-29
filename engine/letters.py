"""Drafts the letters and reports of an audit from what the engagement file holds.

Every document is a draft for a registered auditor to read, change and sign. This module never decides anything: an
opinion, a conclusion on a reportable irregularity or the weight of a control deficiency appears only when a person has
recorded it in the file. Otherwise the place for it stays marked as open. Dates of signing, names and signatures are
always left blank.

The wording is this project's own. It follows the topics that the standards ask for, listed in docs/standards.md, and
copies no standard, regulator's guide or firm template.
"""
from __future__ import annotations

from datetime import date
from typing import Any

try:
    from .docx_writer import Document, bold, gap, value
    from .standards import RI_OUTCOMES, is_south_africa, parse_day, period_start, revised_standards_apply, ri_deadlines, ri_records
    from .wp_layout import to_float
except ImportError:  # pragma: no cover - direct engine-dir import
    from docx_writer import Document, bold, gap, value
    from standards import RI_OUTCOMES, is_south_africa, parse_day, period_start, revised_standards_apply, ri_deadlines, ri_records
    from wp_layout import to_float

KINDS = {
    "engagement-letter": "Engagement letter",
    "representation-letter": "Management representation letter",
    "audit-report": "Independent auditor's report",
    "management-letter": "Management letter",
    "governance-letter": "Letter to those charged with governance",
    "ri-first-report": "First report to the IRBA on a reportable irregularity",
    "ri-notice": "Notice to the management board on a reportable irregularity",
    "ri-second-report": "Second report to the IRBA on a reportable irregularity",
}
SOUTH_AFRICA_ONLY = {"ri-first-report", "ri-notice", "ri-second-report"}
_STATUTE = "Auditing Profession Act 26 of 2005"


class LetterError(ValueError):
    """The file doesn't hold a decision that this document needs."""


def day_text(when: Any) -> str:
    day = when if isinstance(when, date) else parse_day(when)
    return f"{day.day} {day:%B %Y}" if day else ""


def _records(holder: Any, key: str) -> list[dict]:
    rows = holder.get(key) if isinstance(holder, dict) else None
    return [row for row in rows or [] if isinstance(row, dict)] if isinstance(rows, list) else []


def _part(holder: Any, key: str) -> dict:
    found = holder.get(key) if isinstance(holder, dict) else None
    return found if isinstance(found, dict) else {}


def _sentence(text: Any) -> str:
    clean = value(text)
    return clean if not clean or clean[-1] in ".!?:" else f"{clean}."


class _Facts:
    """What the letters share, read once from the file. A fact that isn't there becomes a gap to fill in."""

    def __init__(self, eng: dict, firm_name: str = ""):
        self.eng = eng
        self.planning, self.completion = _part(eng, "planning"), _part(eng, "completion")
        self.details, self.profile = _part(self.planning, "letterDetails"), _part(self.planning, "engagementProfile")
        self.reporting, self.concern = _part(self.completion, "reporting"), _part(self.completion, "goingConcern")
        self.za = is_south_africa(eng)
        self.revised = revised_standards_apply(eng)
        self.client = value(eng.get("clientName")) or gap("name of the entity")
        self.firm = value(firm_name) or gap("name of the audit firm")
        end = parse_day(eng.get("yearEnd"))
        self.year_end = day_text(end) or gap("year-end date")
        self.start = period_start(eng)
        self.framework = _framework(eng.get("framework"))
        self.currency = value(eng.get("currency"))
        self.directors = value(self.details.get("governanceBody")) or ("directors" if self.za else "those charged with governance")
        self.law = "the Companies Act 71 of 2008" if self.za else ""
        self.open: list[str] = []

    def detail(self, key: str, missing: str) -> str:
        return value(self.details.get(key)) or gap(missing)

    def money(self, amount: Any) -> str:
        number = to_float(amount, None)
        return value(amount) or gap("amount") if number is None else f"{self.currency} {number:,.2f}".strip()

    def statements(self) -> str:
        return (f"the statement of financial position at {self.year_end}, the statement of profit or loss and other comprehensive income, "
                "the statement of changes in equity and the statement of cash flows for the year then ended, and the notes, including the accounting policies")

    def requirements(self) -> str:
        return f"{self.framework} and the requirements of {self.law}" if self.law else self.framework


def _framework(name: Any) -> str:
    text = value(name)
    return {"IFRS for SMEs": "the IFRS for SMEs Accounting Standard", "Full IFRS": "IFRS Accounting Standards"}.get(text, text) or gap("financial reporting framework")


def _uncorrected(eng: dict) -> list[dict]:
    """Misstatements still in the figures, each counted once."""
    found = {str(row.get("id")): row for row in eng.get("exceptions") or [] if isinstance(row, dict)}
    rows = []
    for item in (_part(eng, "misstatementSummary").get("items") or []):
        if isinstance(item, dict) and item.get("classification") in {"uncorrected", "projected"} and not item.get("deduplicated") and to_float(item.get("amount"), 0.0):
            source = found.get(str(item.get("id")), {}) if item.get("source") == "exception" else {}
            rows.append({**item, "text": value(source.get("description") or source.get("title") or item.get("description")), "section": value(source.get("section"))})
    return rows


def _start(facts: _Facts, title: str, subject: str = "") -> Document:
    revision = value(facts.eng.get("revision"))[:12]
    doc = Document(f"{title} - {value(facts.eng.get('clientName'))} - DRAFT", "DRAFT FOR THE AUDITOR'S REVIEW. NOT SIGNED, NOT ISSUED.",
                   f"{value(facts.eng.get('clientName'))}, year ended {value(day_text(facts.eng.get('yearEnd')))}. Drafted from file version {revision or 'not recorded'}.")
    doc.heading(title, 0)
    if subject:
        doc.text(bold(subject))
    return doc


def _before_sending(doc: Document, facts: _Facts, items: list[str]) -> None:
    doc.note("Before this goes out (delete this box)", [
        "This draft was put together from the engagement file. Read all of it, change what doesn't fit and fill in the highlighted parts.",
        *items, *facts.open])


def _addressed(doc: Document, facts: _Facts, to: str, address: str) -> None:
    doc.text(gap("date"), f"{to}\n{address}")


def _firm_signature(doc: Document, facts: _Facts) -> None:
    doc.signature(["Yours faithfully", "Signature: ______________________________", f"Name: {gap('name of the engagement partner')}",
                   f"Capacity: {gap('for example, director or partner')}{', registered auditor' if facts.za else ''}", f"Firm: {facts.firm}", f"Date: {gap('date signed')}"])


# --- Engagement letter -----------------------------------------------------------------------------

def _engagement_letter(facts: _Facts) -> Document:
    doc = _start(facts, "Engagement letter", f"Audit of the financial statements of {facts.client} for the year ended {facts.year_end}")
    profile = facts.profile
    recurring = value(profile.get("continuanceOrAcceptance")) == "Continuance"
    _before_sending(doc, facts, [
        "Fees, liability, complaints and ending the engagement are left for your firm's own terms.",
        "This is a continuing client. Consider whether the terms changed since last year, and whether they need reminding of them." if recurring
        else "Check that the engagement was accepted and independence confirmed before sending this.",
        "Have it signed by someone with authority to bind the entity, and record the signed copy in Planning."])
    _addressed(doc, facts, f"The {facts.directors} of {facts.client}", facts.detail("address", "address of the entity"))
    doc.text(f"You asked us to audit the financial statements of {facts.client}. This letter sets out what we will do, what you are responsible for, and the terms we both work under."
             f"{' It replaces our earlier engagement letter.' if recurring else ''}")

    doc.heading("What we will audit")
    basis = value(profile.get("mandate"))
    doc.text(f"We will audit {facts.statements()}. You prepare them under {facts.requirements()}. The aim of the audit is to give an independent opinion on whether they present fairly, in all material respects, "
             "the entity's financial position, performance and cash flows.",
             f"Reason for the audit: {basis or gap('for example, required by law or by the constitution, or agreed with a lender')}.")

    doc.heading("What we are responsible for")
    doc.text("We will carry out the audit under the International Standards on Auditing (ISAs). They require us to follow ethical requirements, to use professional judgement and to stay sceptical throughout. In our audit we will:")
    doc.bullets([
        "identify where the financial statements could be materially wrong, through fraud or error, and design our work to respond to that",
        "gain an understanding of the controls that matter to the audit, to plan our work. We won't give an opinion on whether those controls work, but we will tell you in writing about any significant weakness we find",
        "assess the accounting policies used, and whether your estimates and disclosures are reasonable",
        "conclude on whether it is right to prepare the financial statements on the basis that the entity will continue in business, and whether a material uncertainty about that exists",
        "assess how the financial statements are presented as a whole, and whether they show the underlying transactions fairly"])
    doc.text("Reasonable assurance is a high level of assurance and not a guarantee. We test samples and rely on judgement, and controls have limits of their own. Even a properly planned audit may therefore miss a material misstatement, above all one that was hidden on purpose.")

    doc.heading("What you are responsible for")
    doc.text(f"Our audit depends on the {facts.directors} accepting that they are responsible for:")
    doc.bullets([
        f"preparing financial statements that present fairly under {facts.requirements()}",
        "the internal control they consider necessary to prepare financial statements without material misstatement, whether from fraud or error",
        "giving us all the records, documents and other information they know of that bear on the financial statements",
        "giving us any further information we ask for as part of the audit",
        "letting us speak to anyone in the entity from whom we need evidence",
        "assessing whether the entity can continue in business" + (", for at least twelve months from the date the financial statements are approved" if facts.revised else ""),
        "telling us about events between year-end and the date of our report, and afterwards if they affect the financial statements"])
    doc.text("The audit doesn't relieve you of any of these. At the end we will ask you to confirm in writing the representations made to us during the audit. If we don't receive them, we may be unable to give an opinion.")

    doc.heading("Our reports")
    doc.text(f"We expect to report to {facts.detail('reportAddressee', 'the shareholders, or whoever the report is for')} in writing, with our opinion, the basis for it, what each of us is responsible for and any other matter the law requires."
             f"{' The report will have a section on going concern in every case.' if facts.revised else ''}",
             "Our findings may lead us to change the form and content of that report. We may have to modify our opinion, draw attention to a matter, or give no opinion.",
             "We will also write to you about significant weaknesses in controls and other matters from the audit that you need to know about. Those letters are for your use and aren't written for anyone else.")
    if facts.za:
        doc.heading("Our duty to report irregularities")
        doc.text(f"The {_STATUTE} requires us to report to the Independent Regulatory Board for Auditors (IRBA), without delay, if we are satisfied or have reason to believe that a reportable irregularity has taken place or is taking place. "
                 "We must tell the management board within three days of sending that report, and report again within thirty days after hearing what the board has to say. We can't waive this duty, and it overrides confidentiality between us.",
                 "The IRBA may also inspect our audit file as part of its oversight.")

    doc.heading("Timetable and people")
    doc.table(["Item", "Arrangement"], [
        ["Timetable", value(profile.get("timetable")) or gap("dates for planning, fieldwork, draft financial statements and signing")],
        ["Engagement partner and team", value(profile.get("teamResponsibilities")) or gap("names and roles")],
        ["Work of others", value(facts.details.get("workOfOthers")) or gap("experts, other auditors or internal audit, or 'none'")],
        ["Service providers that keep your records", "; ".join(filter(None, (" - ".join(filter(None, (value(row.get("name")), value(row.get("service")))))
                                                      for row in _records(facts.planning, "serviceOrganisations")))) or gap("for example, a payroll bureau, or 'none'")],
        ["Other services we provide", value(facts.details.get("otherServices")) or gap("services and how independence is protected, or 'none'")]], [3, 7])

    doc.heading("Fees and general terms")
    doc.text(f"Fees: {facts.detail('feeBasis', 'basis for the fee, billing dates and disbursements')}.",
             f"General terms: {gap('attach or insert your firm’s terms on liability, confidentiality, data protection, complaints, ownership of working papers and ending the engagement')}.")
    doc.heading("Your agreement")
    doc.text("Please sign and return a copy of this letter to show that you agree with these terms, including what each of us is responsible for. The terms stay in force for later years until one of us changes them in writing.")
    _firm_signature(doc, facts)
    doc.signature([bold(f"Agreed on behalf of {facts.client}"), "Signature: ______________________________", f"Name: {gap('name')}", f"Position: {gap('position and authority to sign')}", f"Date: {gap('date signed')}"])
    return doc


# --- Management representation letter ----------------------------------------------------------------

def _representation_letter(facts: _Facts) -> Document:
    doc = _start(facts, "Management representation letter", f"Audit of the financial statements of {facts.client} for the year ended {facts.year_end}")
    completion = facts.completion
    uncorrected = _uncorrected(facts.eng)
    exceptions = [value(row.get("text")) for row in uncorrected]
    _before_sending(doc, facts, [
        "The entity prints this on its own letterhead. The people who sign must know the matters covered and be responsible for the financial statements.",
        "Date it as close as possible to the date of the audit report, and never after it.",
        "Take out what doesn't apply, and add anything the file relies on that only management can confirm.",
        "A representation supports other evidence and doesn't replace it. If one contradicts what you found, clear that first."]
        + (["The file holds no uncorrected misstatements. Check that this is still so on the day it is signed."] if not exceptions else []))
    doc.text(gap("letterhead of the entity"), gap("date"), f"{facts.firm}\n{facts.detail('firmAddress', 'address of the audit firm')}")
    doc.text(f"We write this letter for your audit of the financial statements of {facts.client} for the year ended {facts.year_end}, which you carry out to give an opinion on whether they present fairly under {facts.requirements()}.",
             "We confirm the following, to the best of our knowledge and belief, after making the enquiries we thought necessary to inform ourselves.")

    doc.heading("Financial statements")
    estimates = [value(row.get("item")) for row in _records(completion, "estimates") if value(row.get("item"))]
    doc.bullets([
        f"We have met our responsibilities, set out in the engagement letter dated {gap('date')}, for preparing the financial statements under {facts.requirements()}. They present fairly under that framework.",
        "The methods, data and significant assumptions we used for accounting estimates" + (f", including {', '.join(estimates)}," if estimates else "") + " are appropriate, and the disclosures about them are complete.",
        "Related party relationships and transactions have been accounted for and disclosed as the framework requires.",
        "Every event after year-end that calls for adjustment or disclosure has been adjusted or disclosed.",
        ("The uncorrected misstatements listed at the end of this letter are immaterial to the financial statements as a whole, one by one and together." if uncorrected
         else "You have told us of no uncorrected misstatements."),
        f"We have no plans that would change the carrying amount or classification of assets and liabilities, other than {gap('plans, or delete')}."])

    doc.heading("Information provided")
    doc.bullets([
        "We have given you all the information we know of that bears on the financial statements, everything else you asked for, and unrestricted access to the people you needed to speak to.",
        "All transactions have been recorded in the accounting records and are reflected in the financial statements.",
        "We have given you all minutes of meetings of shareholders and directors, or a summary where minutes aren't written yet.",
        "The entity owns its assets, and none is pledged or ceded other than as disclosed.",
        "We have told you about all known or possible claims and litigation whose effects should be considered, and they are accounted for and disclosed."])

    doc.heading("Fraud")
    doc.bullets([
        "We accept responsibility for the design, operation and upkeep of internal control to prevent and detect fraud" + (", and we believe we have met it." if facts.revised else "."),
        "We have told you the results of our own assessment of the risk that the financial statements may be materially misstated because of fraud.",
        "We have told you all we know about fraud or suspected fraud involving management, employees with a significant part in internal control, or others where it could affect the financial statements" + (" in any way that matters." if facts.revised else " materially."),
        "We have told you all we know about any allegation of fraud, or suspected fraud, that employees, former employees, regulators or others have made to us."])

    doc.heading("Laws and regulations")
    doc.bullets(["We have told you about all known or suspected breaches of law or regulation whose effects should be considered when preparing the financial statements."]
                + ([f"We have told you about every unlawful act or omission by anyone responsible for managing the entity that we know of, so that you can meet your duties under section 45 of the {_STATUTE}."] if facts.za else []))

    doc.heading("Related parties")
    related = _records(completion, "related")
    doc.bullets(["We have given you the names of all related parties, and all related party relationships and transactions we know of."])
    if related:
        doc.table(["Related party", "Relationship", "Transaction", "Amount"], [
            [value(row.get("name")) or "-", value(row.get("relationship")) or "-", value(row.get("transaction")) or "-", facts.money(row.get("amount")) if value(row.get("amount")) else "-"] for row in related], [3, 3, 3, 2], (3,))

    doc.heading("Going concern")
    conclusion = value(facts.concern.get("conclusion"))
    period = day_text(facts.concern.get("period"))
    doc.bullets([
        f"We have assessed whether the entity can continue in business. The assessment covers the period to {period or gap('date')}, which is at least twelve months from the date "
        + ("the financial statements were approved." if facts.revised else "of the financial statements."),
        "We have told you about every event or condition we know of that may cast significant doubt on this, our plans to deal with it and why we think they are feasible.",
        "The financial statements disclose the material uncertainty about going concern." if conclusion.startswith("Material uncertainty") else ""])

    other = _part(completion, "otherInformation")
    services = _records(facts.planning, "serviceOrganisations")
    doc.heading("Other matters")
    doc.bullets([
        f"We have told you which documents will make up the annual report and contain other information ({value(other.get('documents')) or gap('list them, or delete')}). They are consistent with the financial statements. Any not ready yet will reach you before they are issued.",
        f"{', '.join(value(row.get('name')) for row in services if value(row.get('name')))}: we know of no fraud, breach of law or uncorrected error at the service provider that affects our financial statements, other than what we have told you." if services else "",
        *[_sentence(row.get("text")) for row in _records(completion, "representationMatters")],
        gap("anything else the auditor asked management to confirm, or delete")])

    if uncorrected:
        doc.heading("Uncorrected misstatements")
        doc.table(["Reference", "Description", "Type", "Amount"], [
            [value(row.get("id")), row["text"] or "-", "Estimated from a sample" if row.get("classification") == "projected" else "Found", facts.money(row.get("amount"))] for row in uncorrected]
            + [["Total", "", "", facts.money(sum(to_float(row.get("amount"), 0.0) for row in uncorrected))]], [2, 5, 2, 2], (3,))
    doc.signature(["For and on behalf of the " + facts.directors, "Signature: ______________________________", f"Name and position: {gap('name and position')}", f"Date: {gap('date signed')}",
                   "Signature: ______________________________", f"Name and position: {gap('name and position')}", f"Date: {gap('date signed')}"])
    return doc


# --- Auditor's report -----------------------------------------------------------------------------------

def _audit_report(facts: _Facts) -> Document:
    completion, reporting = facts.completion, facts.reporting
    opinion = value(reporting.get("opinion"))
    basis = _sentence(reporting.get("opinionBasis"))
    listed = facts.details.get("publicInterestEntity") is True
    concern = value(facts.concern.get("conclusion"))
    uncertain = concern.startswith("Material uncertainty")
    kam = value(reporting.get("kam"))
    other = _part(completion, "otherInformation")
    record, matters = ri_records(facts.eng) if facts.za else ({}, [])
    reportable = [row for row in matters if value(row.get("decision")) == "Reportable" and value(row.get("outcome")) != "none"]
    doc = _start(facts, "Independent auditor's report")

    checks = []
    if opinion:
        checks.append(f"The file records the opinion as {opinion}, decided by {value(reporting.get('opinionBy')) or 'nobody named'} on {day_text(reporting.get('opinionDate')) or 'no date'}. Check that the engagement partner made this decision and that nothing has changed since.")
        if opinion == "Unmodified":
            checks.append(f"Recorded basis, for you and not for the report: {basis or 'none'}")
    else:
        checks.append("No opinion is recorded in the file, so none is drafted. The engagement partner decides it and records it under Completion.")
    checks.append("Going concern: " + {"": "no conclusion is recorded.", "Not a going concern": "the file records that the entity is not a going concern. Check the basis of preparation used and what it means for the opinion before going further."}.get(
        concern, f"the file records '{concern}'."))
    if kam:
        checks.append("The file has text for key audit matters or an emphasis of matter. It is placed in its own section below. Choose the heading that fits, and check that the standards allow it in this report.")
    if listed:
        checks.append("The entity is marked as a public interest entity. Add what applies to it: key audit matters, the partner's name, the fee-related and tenure disclosures its regulator asks for, and more on how going concern was evaluated.")
    if facts.za:
        checks.append("Compare this with the illustrative reports in SAAPS 3 that are in force on the day you sign.")
        if not value(record.get("conclusion")):
            checks.append("The file doesn't record whether any matter needed consideration as a reportable irregularity.")
        if reportable:
            checks.append(f"A reportable irregularity is recorded. Read section 44(3) of the {_STATUTE} before signing an unqualified opinion. It limits when that can be done after a report to the IRBA.")
        if any(value(row.get("decision")) not in {"Reportable", "Not reportable"} for row in matters):
            checks.append("A matter is still under consideration as a reportable irregularity. Decide it before signing.")
    _before_sending(doc, facts, checks + ["Date the report no earlier than the day you have all the evidence you need, including the approved financial statements and the signed representation letter."])

    doc.text(f"To {facts.detail('reportAddressee', 'the shareholders, or whoever the report is for')} of {facts.client}")
    doc.heading("Report on the audit of the financial statements")
    fairly = "present fairly, in all material respects,"
    result = f"the financial position of {facts.client} at {facts.year_end}, and its financial performance and cash flows for the year then ended, in accordance with {facts.requirements()}"
    lead_in = f"the financial statements of {facts.client}, which comprise {facts.statements()}"
    reason = basis or gap("the engagement partner describes the matter, its effect and, where it can be worked out, the amount")
    disclaimer = opinion == "Disclaimer"
    if opinion == "Unmodified":
        doc.heading("Opinion", 2)
        doc.text(f"We have audited {lead_in}.", f"In our opinion, the financial statements {fairly} {result}.")
    elif opinion == "Qualified":
        doc.heading("Qualified opinion", 2)
        doc.text(f"We have audited {lead_in}.", f"In our opinion, except for {gap('the effects, or the possible effects,')} of the matter described in the next section, the financial statements {fairly} {result}.")
    elif opinion == "Adverse":
        doc.heading("Adverse opinion", 2)
        doc.text(f"We have audited {lead_in}.", f"In our opinion, because of the significance of the matter described in the next section, the financial statements do not present fairly {result}.")
    elif disclaimer:
        doc.heading("Disclaimer of opinion", 2)
        doc.text(f"We were engaged to audit {lead_in}.", "We do not express an opinion on these financial statements. Because of the significance of the matter described in the next section, we could not obtain enough appropriate evidence to give one.")
    else:
        doc.heading("Opinion", 2)
        doc.text(gap("The engagement partner has not recorded an opinion. This section and the basis for it stay open until they do."))

    doc.heading({"Qualified": "Basis for qualified opinion", "Adverse": "Basis for adverse opinion", "Disclaimer": "Basis for disclaimer of opinion"}.get(opinion, "Basis for opinion"), 2)
    if opinion in {"Qualified", "Adverse", "Disclaimer"}:
        doc.text(reason)
    ethics = ("the Code of Professional Conduct for Registered Auditors of the Independent Regulatory Board for Auditors (IRBA Code)" if facts.za
              else f"the International Code of Ethics for Professional Accountants and {gap('the ethical rules that apply where you practise')}")
    if not disclaimer:
        doc.text("We carried out our audit in accordance with the International Standards on Auditing (ISAs). A later section of this report describes what those standards require of us. "
                 f"We are independent of the entity in accordance with {ethics}, and we have met our other ethical responsibilities under it.")
        doc.text(f"We believe that the evidence we obtained is sufficient and appropriate as a basis for our {'' if opinion in ('', 'Unmodified') else opinion.lower() + ' '}opinion." if opinion else gap("statement on the evidence, once the opinion is decided"))

    if uncertain:
        doc.heading("Material uncertainty related to going concern", 2)
        doc.text(f"We draw attention to note {gap('number')} to the financial statements, which describes {gap('the events or conditions and the amounts involved')}. As that note says, these point to a material uncertainty that may cast significant doubt on the entity's ability to continue as a going concern.",
                 "" if disclaimer else "Our opinion is not modified because of this matter." if opinion == "Unmodified" else gap("say whether the opinion is modified because of this matter"))
        if facts.revised:
            doc.text(f"The {facts.directors} prepared the financial statements on the going concern basis. We concluded that this is appropriate.", *([gap("how we evaluated management's assessment")] if listed else []))
    elif facts.revised and not disclaimer:
        doc.heading("Going concern", 2)
        if concern == "No material uncertainty":
            doc.text(f"The {facts.directors} prepared the financial statements on the going concern basis. We concluded that this is appropriate.",
                     "From the evidence we obtained, we have not identified a material uncertainty about events or conditions that, one by one or together, may cast significant doubt on the entity's ability to continue as a going concern for at least twelve months from the date the financial statements were approved.",
                     "Our conclusions rest on the evidence we had up to the date of this report. They are not a guarantee that the entity will continue as a going concern.",
                     *([gap("how we evaluated management's assessment")] if listed else []))
        else:
            doc.text(gap("The file doesn't hold a conclusion that this section can report. Every report for this period needs one."))
    if kam and not disclaimer:
        doc.heading(gap("Key audit matters, emphasis of matter or other matter"), 2)
        doc.text(_sentence(kam))

    if not disclaimer:
        doc.heading("Other information", 2)
        found = value(other.get("result"))
        documents = value(other.get("documents"))
        if found == "None received":
            doc.text(gap("The file records that there is no other information. Delete this section, unless documents are still to come."))
        else:
            doc.text(f"The {facts.directors} are responsible for the other information. It comprises {documents or gap('the documents, such as the directors’ report')}, and doesn't include the financial statements or this report.",
                     "Our opinion on the financial statements doesn't cover the other information, and we give no assurance on it. We are responsible for reading it and considering whether it is materially inconsistent with the financial statements or with what we learned in the audit, or appears to be materially wrong in some other way. If we conclude that it is, we must say so.",
                     {"Nothing to report": "We have nothing to report in this regard.",
                      "Inconsistency or misstatement found": f"We found the following: {_sentence(other.get('details')) or gap('describe the uncorrected misstatement')}"}.get(found, gap("the result, once the other information has been read")))

    doc.heading(f"Responsibilities of the {facts.directors} for the financial statements", 2)
    doc.text(f"The {facts.directors} are responsible for preparing financial statements that present fairly in accordance with {facts.requirements()}, and for the internal control they decide is needed to prepare them without material misstatement, whether from fraud or error.",
             "In preparing them, they are responsible for assessing whether the entity can continue as a going concern, for disclosing matters related to that where it applies, and for using the going concern basis unless they intend to liquidate the entity or stop trading, or have no realistic alternative.")
    doc.heading("Auditor's responsibilities for the audit of the financial statements", 2)
    if disclaimer:
        doc.text("We are responsible for carrying out an audit of the financial statements in accordance with the ISAs and for issuing an auditor's report. Because of the matter described in the basis for disclaimer of opinion, we could not obtain enough appropriate evidence to give an opinion.",
                 f"We are independent of the entity in accordance with {ethics}, and we have met our other ethical responsibilities under it.")
    else:
        doc.text("Our aim is to obtain reasonable assurance about whether the financial statements as a whole are free from material misstatement, whether from fraud or error, and to issue a report with our opinion. Reasonable assurance is a high level of assurance, but an audit in accordance with the ISAs won't always find a material misstatement that exists. "
                 "Misstatements can come from fraud or error. They are material if, one by one or together, they could reasonably be expected to influence the economic decisions of people who rely on these financial statements.",
                 "Under the ISAs we use professional judgement and stay sceptical throughout the audit. We also:")
        doc.bullets([
            "identify and assess the risks of material misstatement from fraud or error, and design and carry out procedures that respond to them. The risk of missing a misstatement is higher for fraud than for error, because fraud can involve collusion, forgery, deliberate omission, false statements or going around controls",
            "gain an understanding of the internal control that matters to the audit, to design procedures that suit the circumstances and not to give an opinion on how well it works",
            "assess whether the accounting policies are appropriate, and whether the accounting estimates and related disclosures are reasonable",
            f"conclude on whether the {facts.directors} were right to use the going concern basis and, from the evidence, whether a material uncertainty exists. If one does, we must draw attention to the disclosures about it or, if they fall short, modify our opinion. Later events may still cause the entity to stop being a going concern",
            "assess the overall presentation, structure and content of the financial statements, including the disclosures, and whether they show the underlying transactions and events fairly"])
        doc.text(f"We communicate with the {facts.directors} about the planned scope and timing of the audit and its significant findings, including any significant weakness in internal control that we identify.")

    if reportable:
        doc.heading("Report on other legal and regulatory requirements")
        doc.text(f"Under our responsibilities in sections 44(2) and 44(3) of the {_STATUTE}, we report that we identified {'a reportable irregularity' if len(reportable) == 1 else 'reportable irregularities'} under that Act and reported {'it' if len(reportable) == 1 else 'them'} to the Independent Regulatory Board for Auditors.")
        for row in reportable:
            outcome = value(row.get("outcome"))
            doc.text(f"{bold(value(row.get('title')) or 'Matter')}: {_sentence(row.get('description')) or gap('describe the matter')} "
                     + ({"stopped": "It is no longer taking place, and adequate steps were taken to prevent loss or recover it, where that is relevant.", "continuing": "It was continuing when we last reported."}.get(outcome)
                        or gap("where the reporting process stands on the date of this report")))
    doc.signature(["Signature: ______________________________", facts.firm, f"Name: {gap('name of the individual auditor')}", f"Capacity: {gap('for example, director or partner')}",
                   *(["Registered auditor"] if facts.za else []), f"Date: {gap('date of the report')}", f"Address: {facts.detail('firmAddress', 'address of the audit firm')}"])
    return doc


# --- Management letter and letter to those charged with governance -------------------------------------

def _deficiencies(facts: _Facts, *weights: str) -> list[dict]:
    return [row for row in _records(facts.completion, "controlDeficiencies") if value(row.get("significance")) in weights]


def _deficiency(doc: Document, number: int, row: dict, *, reply: bool) -> None:
    doc.heading(f"{number}. {value(row.get('title')) or 'Control weakness'}", 2)
    rows = [["What we found", _sentence(row.get("description")) or gap("what we found")],
            ["What it could lead to", _sentence(row.get("effect")) or gap("explain the possible effect on the financial statements")],
            ["What we recommend", _sentence(row.get("recommendation")) or gap("recommendation")]]
    if reply:
        rows += [["Management's reply", _sentence(row.get("managementResponse")) or gap("management's reply")],
                 ["Who and by when", ", ".join(filter(None, (value(row.get("responseOwner")), day_text(row.get("responseDate")) or value(row.get("responseDate"))))) or gap("name and date")]]
    doc.table(["Point", "Detail"], rows, [2, 7])


_CONTROL_CONTEXT = ("We audited the financial statements to give an opinion on them. We looked at internal control only as far as we needed to plan our audit, and we give no opinion on how well it works. "
                    "This letter covers only the weaknesses that we came across and thought important enough to report. Others may exist.")


def _undecided(facts: _Facts) -> list[str]:
    waiting = [value(row.get("title")) or value(row.get("id")) or "untitled" for row in _records(facts.completion, "controlDeficiencies")
               if value(row.get("significance")) not in {"Significant", "Other", "Not a deficiency"}]
    return [f"Left out because the auditor hasn't decided how much they matter: {'; '.join(waiting)}."] if waiting else []


def _management_letter(facts: _Facts) -> Document:
    doc = _start(facts, "Management letter", f"Matters from our audit of {facts.client} for the year ended {facts.year_end}")
    significant, other = _deficiencies(facts, "Significant"), _deficiencies(facts, "Other")
    _before_sending(doc, facts, [
        "Discuss each point with management first, and add their replies.",
        "Significant weaknesses also go in writing to those charged with governance. If a point puts management's honesty or competence in question, send it to them and not to management.",
        *_undecided(facts), *([] if significant or other else ["The file records no control weakness. Send this letter only if there is something to report."])])
    _addressed(doc, facts, facts.detail("managementAddressee", "name and position of the member of management"), f"{facts.client}\n{facts.detail('address', 'address of the entity')}")
    doc.text("Thank you for the help your staff gave us during the audit. This letter sets out weaknesses in internal control that we noticed, with our recommendations.", _CONTROL_CONTEXT)
    number = 1
    for title, rows in (("Significant weaknesses", significant), ("Other matters", other)):
        if rows:
            doc.heading(title)
            for row in rows:
                _deficiency(doc, number, row, reply=True)
                number += 1
    if number == 1:
        doc.text(gap("No weakness is recorded in the file."))
    doc.text("This letter is for the use of management and those charged with governance. Please don't give it to anyone else without our written consent. We accept no responsibility to others who rely on it.")
    _firm_signature(doc, facts)
    return doc


def _governance_letter(facts: _Facts) -> Document:
    planning, completion = facts.planning, facts.completion
    doc = _start(facts, "Letter to those charged with governance", f"Audit of {facts.client} for the year ended {facts.year_end}")
    uncorrected, significant = _uncorrected(facts.eng), _deficiencies(facts, "Significant")
    independence = _part(planning, "independence")
    _before_sending(doc, facts, [
        "Send it in time for the financial statements to be changed before they are approved.",
        "Where the same people manage and govern the entity, decide whether telling them once is enough.",
        "Fraud involving management, and breaches of law, may need to be raised sooner and with the right people. Take legal advice if in doubt.",
        *(["A reportable irregularity is recorded. It has its own notice to the management board under section 45, with its own deadline. Make sure this letter agrees with it."]
          if facts.za and any(value(row.get("decision")) == "Reportable" for row in ri_records(facts.eng)[1]) else []), *_undecided(facts)])
    _addressed(doc, facts, f"The {facts.directors} of {facts.client}", facts.detail("address", "address of the entity"))
    doc.text("The auditing standards ask us to tell you about certain matters from the audit. This letter is for you, to help you oversee financial reporting.")

    doc.heading("Our responsibilities")
    doc.text("We are responsible for giving an opinion on the financial statements that management prepares with your oversight. Our audit doesn't relieve management or you of your own responsibilities.")
    doc.heading("Scope, timing and main risks")
    doc.text(f"Timing: {_sentence(facts.profile.get('timetable')) or gap('overview of the timing')}")
    risks = [row for row in _records(planning, "risks") if row.get("active") is not False and (value(row.get("rating")) in {"High", "Significant"} or value(row.get("inherentRisk")) in {"High", "Significant"} or row.get("fraudOrOverride") is True)]
    names = {value(row.get("code")): value(row.get("name")) for row in facts.eng.get("sections") or [] if isinstance(row, dict)}
    if risks:
        doc.text("We planned the audit around these risks:")
        doc.table(["Area", "Risk", "How we responded"], [[names.get(value(row.get("section"))) or value(row.get("section")) or "-", _sentence(row.get("description")), _sentence(row.get("response")) or "-"] for row in risks], [2, 4, 4])
    else:
        doc.text(gap("the significant risks, and how the audit responded"))

    doc.heading("What we found")
    doc.heading("Accounting policies, estimates and disclosures", 2)
    estimates = _records(completion, "estimates")
    if estimates:
        doc.table(["Estimate", "Management's figure", "Our expectation", "Our view"], [
            [value(row.get("item")) or "-", facts.money(row.get("managementAmount")) if value(row.get("managementAmount")) else "-", facts.money(row.get("auditExpectation")) if value(row.get("auditExpectation")) else "-",
             value(row.get("conclusion")) if value(row.get("conclusion")) not in {"", "Undecided"} else gap("our view")] for row in estimates], [4, 2, 2, 2], (1, 2))
    doc.text(gap("our views on the quality of accounting policies, estimates and disclosures"))
    doc.heading("Misstatements that weren't corrected", 2)
    if uncorrected:
        doc.text("We ask you to correct these. If you don't, please tell us why. We have to consider their effect on our opinion, and we will ask you to confirm that you believe they are immaterial.")
        doc.table(["Reference", "Description", "Amount"], [[value(row.get("id")), row["text"] or "-", facts.money(row.get("amount"))] for row in uncorrected]
                  + [["Total", "", facts.money(sum(to_float(row.get("amount"), 0.0) for row in uncorrected))]], [2, 6, 2], (2,))
    else:
        doc.text("The file records none above the amount we treat as clearly trivial.")
    corrected = to_float(_part(facts.eng, "misstatementSummary").get("corrected"), 0.0)
    if corrected:
        doc.text(f"Management corrected misstatements of {facts.money(corrected)} that we found.")
    doc.heading("Significant weaknesses in internal control", 2)
    if significant:
        doc.text(_CONTROL_CONTEXT)
        for number, row in enumerate(significant, start=1):
            _deficiency(doc, number, row, reply=False)
    else:
        doc.text("We identified none that we judged significant." if not _undecided(facts) else gap("complete once every weakness has been weighed"))
    doc.heading("Going concern", 2)
    concern = value(facts.concern.get("conclusion"))
    doc.text({"No material uncertainty": "We identified no material uncertainty about the entity's ability to continue as a going concern."}.get(
        concern, gap("events or conditions that may cast significant doubt, whether there is a material uncertainty, whether the basis and disclosures are appropriate, and the effect on our report")))
    doc.heading("Difficulties, fraud, law and other matters", 2)
    doc.bullets([gap("significant difficulties during the audit, such as delays or limits on access, or 'none'"), gap("fraud or suspected fraud, and breaches of law or regulation, or 'none came to our attention'"),
                 gap("significant matters discussed with management"), gap("matters about related parties, or 'none'")])
    doc.heading("Our report and your representations", 2)
    opinion = value(facts.reporting.get("opinion"))
    doc.text(f"Expected opinion, as recorded by the engagement partner: {opinion.lower()}." if opinion else gap("the expected form of our report and any change to it"),
             "We will ask you to sign a representation letter before we sign our report.")
    doc.heading("Independence")
    doc.text(_sentence(independence.get("safeguards")) if value(independence.get("confirmed")).startswith(("Independent", "Threats identified")) and value(independence.get("safeguards")) else gap("our independence, any threats and the safeguards applied"))
    doc.text("This letter is for your use only. We accept no responsibility to anyone else who relies on it.")
    _firm_signature(doc, facts)
    return doc


# --- Reportable irregularities, South Africa ---------------------------------------------------------------

def _matter(facts: _Facts, item_id: str) -> dict:
    items = ri_records(facts.eng)[1]
    wanted = value(item_id)
    chosen = [row for row in items if value(row.get("id")) == wanted] if wanted else items if len(items) == 1 else []
    if not chosen:
        raise LetterError(f"No matter {wanted} is recorded as a possible reportable irregularity." if wanted
                          else "Name the matter to report on. The file has none recorded." if not items else "Name the matter to report on. The file has more than one.")
    if value(chosen[0].get("decision")) != "Reportable":
        raise LetterError("The auditor hasn't recorded that this matter is reportable. Record the decision and the reason for it before drafting a report.")
    return chosen[0]


def _particulars(doc: Document, facts: _Facts, row: dict) -> None:
    limbs = {"loss": "caused, or is likely to cause, material financial loss to the entity or to a partner, member, shareholder, creditor or investor in respect of their dealings with it",
             "fraud": "is fraudulent or amounts to theft", "duty": "is a material breach of a fiduciary duty owed to the entity or to a partner, member, shareholder, creditor or investor"}
    chosen = [limbs[key] for key in ("loss", "fraud", "duty") if key in (row.get("limbs") or [])]
    doc.table(["Particulars", "Detail"], [
        ["Matter", value(row.get("title")) or gap("short title")],
        ["What happened", _sentence(row.get("description")) or gap("the unlawful act or omission, with dates and amounts")],
        ["Who was responsible, and their part in managing the entity", value(row.get("person")) or gap("name and position")],
        ["Why it is reportable", ("The act or omission " + "; and ".join(chosen) + ".") if chosen else gap("which part of the definition applies, and why")],
        ["Reasons for our view", _sentence(row.get("basis")) or gap("the facts and evidence that led to our view")]], [3, 7])


def _irba_address() -> str:
    return gap("current address or reporting channel of the IRBA, from its website")


def _ri_first(facts: _Facts, item_id: str) -> Document:
    row = _matter(facts, item_id)
    doc = _start(facts, "First report to the IRBA on a reportable irregularity", f"Section 45(1) of the {_STATUTE}")
    _before_sending(doc, facts, [
        "The Act says to send this without delay. Waiting for management to put the matter right is not a reason to hold it back.",
        "Use the IRBA's own form or channel if it asks for one. Consider legal advice, but the decision is yours.",
        "Tell the management board in writing within three days of sending it, with a copy. Record the date sent in the file, and the app works out the later dates."])
    _addressed(doc, facts, "Independent Regulatory Board for Auditors", _irba_address())
    doc.text(f"We are the auditors of {facts.client} (registration number {facts.detail('registrationNumber', 'registration number')}). Under section 45(1) of the {_STATUTE}, we report that we are satisfied, or have reason to believe, that a reportable irregularity has taken place or is taking place in respect of the entity.")
    _particulars(doc, facts, row)
    doc.text("We will notify the management board of this report, discuss it with them and hear their representations. We will then send you a second report within thirty days of this one.")
    _firm_signature(doc, facts)
    return doc


def _ri_notice(facts: _Facts, item_id: str) -> Document:
    row = _matter(facts, item_id)
    dates = ri_deadlines(row)
    doc = _start(facts, "Notice to the management board on a reportable irregularity", f"Section 45(2) of the {_STATUTE}")
    _before_sending(doc, facts, [
        f"Last day to send this, counted from the first report: {day_text(dates['notice'])}." if dates["notice"] else "The date of the first report isn't recorded. This notice is due within three days of it.",
        "Attach a copy of the first report. The Act requires it.", "Address it to every member of the management board. For a company that is the board of directors."])
    _addressed(doc, facts, f"The members of the management board of {facts.client}", facts.detail("address", "address of the entity"))
    doc.text(f"On {day_text(row.get('firstReportDate')) or gap('date')} we sent the attached report to the Independent Regulatory Board for Auditors (IRBA) under section 45(1) of the {_STATUTE}. It concerns {value(row.get('title')) or gap('the matter')}. The Act requires us to notify you and to tell you what section 45 provides.")
    doc.heading("What the Act provides")
    doc.bullets([
        "We must take all reasonable steps to discuss the report with you, and give you a chance to make representations to us.",
        f"As soon as reasonably possible, and no later than thirty days after our first report{' (' + day_text(dates['second']) + ')' if dates['second'] else ''}, we must send the IRBA a second report. It must say that no reportable irregularity has taken place or is taking place, or that it is no longer taking place and adequate steps were taken to prevent or recover loss where relevant, or that it is continuing.",
        "If we report that it is continuing, the IRBA must notify any appropriate regulator.",
        "We may investigate as we consider necessary, and we must consider all information that comes to our knowledge from any source.",
        "Until we have sent the second report, the individual auditor who reported may not be removed."])
    doc.heading("What we ask of you")
    doc.text(f"Please meet us on or before {gap('date, early enough to consider your reply')}, and send us your written representations and supporting documents by {gap('date')}. If we don't hear from you, we will complete the second report from the information we have.",
             "The matter may also affect our audit report on the financial statements.")
    _firm_signature(doc, facts)
    return doc


def _ri_second(facts: _Facts, item_id: str) -> Document:
    row = _matter(facts, item_id)
    dates, outcome = ri_deadlines(row), value(row.get("outcome"))
    doc = _start(facts, "Second report to the IRBA on a reportable irregularity", f"Section 45(3) of the {_STATUTE}")
    _before_sending(doc, facts, [
        f"Last day to send this, counted from the first report: {day_text(dates['second'])}. The IRBA can't extend it." if dates["second"] else "The date of the first report isn't recorded. This report is due within thirty days of it.",
        f"The file records the outcome as: {RI_OUTCOMES[outcome]}. Check that this is still your view." if outcome in RI_OUTCOMES else "The file doesn't record an outcome. The auditor chooses one of the three statements below.",
        "Unless you report that none took place, the audit report has to mention the matter."])
    _addressed(doc, facts, "Independent Regulatory Board for Auditors", _irba_address())
    doc.text(f"We refer to our report of {day_text(row.get('firstReportDate')) or gap('date')} on {facts.client} (registration number {facts.detail('registrationNumber', 'registration number')}). We notified the management board on {day_text(row.get('noticeDate')) or gap('date')}.")
    _particulars(doc, facts, row)
    doc.heading("Discussion and representations")
    doc.text(f"We discussed the report with the management board on {day_text(row.get('discussionDate')) or gap('date, or the steps taken to arrange a discussion')}.",
             f"Their representations: {_sentence(row.get('representations')) or gap('summary, with documents attached, or that none were made')}")
    doc.heading("Our statement")
    if outcome in RI_OUTCOMES:
        doc.text(f"In our opinion, {RI_OUTCOMES[outcome]}.", f"Particulars and information that support this: {_sentence(row.get('outcomeBasis')) or gap('particulars and supporting information')}")
    else:
        doc.text("In our opinion:")
        doc.bullets([gap(f"choose: {text}") for text in RI_OUTCOMES.values()])
        doc.text(f"Particulars and information that support this: {gap('particulars and supporting information')}")
    _firm_signature(doc, facts)
    return doc


def build(kind: str, eng: dict, *, firm_name: str = "", item: str = "") -> Document:
    """The draft of one document. Raises LetterError when the file lacks a decision the document can't do without."""
    if kind not in KINDS:
        raise LetterError(f"Unknown document '{kind}'. Choose one of: {', '.join(KINDS)}.")
    facts = _Facts(eng, firm_name)
    if kind in SOUTH_AFRICA_ONLY:
        if not facts.za:
            raise LetterError(f"This document belongs to South Africa's {_STATUTE}. The engagement doesn't use the South Africa profile.")
        return {"ri-first-report": _ri_first, "ri-notice": _ri_notice, "ri-second-report": _ri_second}[kind](facts, item)
    return {"engagement-letter": _engagement_letter, "representation-letter": _representation_letter, "audit-report": _audit_report,
            "management-letter": _management_letter, "governance-letter": _governance_letter}[kind](facts)
