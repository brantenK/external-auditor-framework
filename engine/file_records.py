"""Records that cover the whole file: service organisations, control weaknesses, reportable irregularities and other information.

This checks that the records are complete enough to close the file. It never decides what they conclude.
``catalog.js`` (FILE_RECORDS) holds the same choices for the screens, and a test keeps the two the same.
"""
from __future__ import annotations

from datetime import date
from typing import Any

try:
    from .standards import RI_DECISIONS, RI_OUTCOMES, is_south_africa, parse_day, ri_deadlines, ri_records
except ImportError:  # pragma: no cover - direct engine-dir import
    from standards import RI_DECISIONS, RI_OUTCOMES, is_south_africa, parse_day, ri_deadlines, ri_records

SIGNIFICANCE = ("Undecided", "Significant", "Other", "Not a deficiency")
REPORT_TYPES = ("None", "Type 1", "Type 2")
OTHER_INFORMATION_RESULTS = ("Not yet read", "Nothing to report", "Inconsistency or misstatement found", "None received")
RI_CONCLUSIONS = ("No matter came to our attention", "Matters recorded and decided")
TEST_RESULTS = ("Worked as designed", "Did not work as designed")
RI_LIMBS = ("loss", "fraud", "duty")

_LISTS = {"planning": ("serviceOrganisations",), "completion": ("controlDeficiencies", "representationMatters")}
_OBJECTS = {"planning": ("letterDetails",), "completion": ("reportableIrregularities", "otherInformation")}


def _text(value: Any) -> str:
    return str(value if value is not None else "").strip()


def _choice(value: Any, allowed, label: str) -> None:
    if _text(value) and _text(value) not in allowed:
        raise ValueError(f"{label}: choose one of {', '.join(allowed)}.")


def _day(value: Any, label: str) -> None:
    if _text(value) and parse_day(value) is None:
        raise ValueError(f"{label} must be a date written as YYYY-MM-DD.")


def _rows(holder: Any, key: str) -> list[dict]:
    rows = holder.get(key) if isinstance(holder, dict) else None
    return [row for row in rows if isinstance(row, dict)] if isinstance(rows, list) else []


def _name(row: dict, fallback: str) -> str:
    return _text(row.get("title")) or _text(row.get("name")) or _text(row.get("id")) or fallback


def validate(value: dict, key: str) -> None:
    """Refuse records of the wrong shape or with a choice that doesn't exist."""
    for field in _LISTS.get(key, ()):
        if value.get(field) is not None and (not isinstance(value[field], list) or any(not isinstance(row, dict) for row in value[field])):
            raise ValueError(f"{field} must be a list of records.")
    for field in _OBJECTS.get(key, ()):
        if value.get(field) is not None and not isinstance(value[field], dict):
            raise ValueError(f"{field} must be a record.")
    if key == "planning":
        _day(value.get("periodStart"), "First day of the period")
        if value.get("revisedStandardsAdoptedEarly") not in (None, True, False):
            raise ValueError("revisedStandardsAdoptedEarly must be true or false.")
        for row in _rows(value, "serviceOrganisations"):
            _choice(row.get("reportType"), REPORT_TYPES, f"Service organisation {_name(row, 'without a name')}, report type")
        for number, row in enumerate(_rows(value, "walkthroughs"), start=1):
            _choice(row.get("testResult"), TEST_RESULTS, f"Walkthrough {number}, test result")
            items = row.get("itemsTested")
            if items is not None and (not isinstance(items, list) or any(not isinstance(item, dict) for item in items)):
                raise ValueError(f"Walkthrough {number}: itemsTested must be a list of records.")
    if key == "completion":
        for row in _rows(value, "controlDeficiencies"):
            _choice(row.get("significance"), SIGNIFICANCE, f"Control weakness {_name(row, 'without a title')}, how much it matters")
        _choice((value.get("otherInformation") or {}).get("result"), OTHER_INFORMATION_RESULTS, "Other information, result")
        record = value.get("reportableIrregularities") or {}
        _choice(record.get("conclusion"), RI_CONCLUSIONS, "Reportable irregularities, conclusion")
        items = record.get("items")
        if items is not None and (not isinstance(items, list) or any(not isinstance(item, dict) for item in items)):
            raise ValueError("Reportable irregularities: items must be a list of records.")
        seen = set()
        for row in items or []:
            label = f"Matter {_name(row, 'without a title')}"
            if _text(row.get("id")) in seen:
                raise ValueError(f"{label}: each matter needs its own id.")
            seen.add(_text(row.get("id")) or object())
            _choice(row.get("decision"), RI_DECISIONS, f"{label}, decision")
            _choice(row.get("outcome"), tuple(RI_OUTCOMES), f"{label}, outcome")
            if not isinstance(row.get("limbs") or [], list) or any(limb not in RI_LIMBS for limb in row.get("limbs") or []):
                raise ValueError(f"{label}: limbs can hold {', '.join(RI_LIMBS)}.")
            for field, name in (("decidedAt", "decision date"), ("firstReportDate", "first report"), ("noticeDate", "notice"), ("discussionDate", "discussion"), ("secondReportDate", "second report")):
                _day(row.get(field), f"{label}, {name}")


def _missing(row: dict, fields: dict[str, str]) -> list[str]:
    return [label for key, label in fields.items() if not _text(row.get(key))]


def planning_open(eng: dict) -> list[str]:
    planning, found = eng.get("planning") or {}, []
    for number, row in enumerate(_rows(planning, "serviceOrganisations"), start=1):
        missing = _missing(row, {"name": "name", "service": "service", "understanding": "understanding of its controls", "evidenceRef": "evidence", "conclusion": "conclusion"})
        if _text(row.get("reportType")) in {"Type 1", "Type 2"}:
            missing += _missing(row, {"reportPeriod": "date or period of its report", "reportAuditor": "auditor of its report"})
        if missing:
            found.append(f"Service organisation {_name(row, str(number))}: record {', '.join(missing)}")
    for number, row in enumerate(_rows(planning, "walkthroughs"), start=1):
        if _text(row.get("relianceDecision")) != "Reliance" or _text(row.get("revisedApproach")):
            continue
        label = _text(row.get("id")) or _text(row.get("section")) or str(number)
        missing = _missing(row, {"testPerformed": "test done", "testPeriod": "period covered", "sampleSize": "number of items", "testEvidenceRef": "evidence", "testResult": "result"})
        if missing:
            found.append(f"Relying on a control needs a test of it ({label}): record {', '.join(missing)}, or the revised approach")
        elif _text(row.get("testResult")) == "Did not work as designed":
            found.append(f"Control did not work as designed ({label}): record the revised approach")
    return found


def completion_open(eng: dict, today: date | None = None) -> list[str]:
    completion, found = eng.get("completion") or {}, []
    for number, row in enumerate(_rows(completion, "controlDeficiencies"), start=1):
        label = _name(row, str(number))
        if _text(row.get("significance")) in {"", "Undecided"}:
            found.append(f"Control weakness {label}: decide how much it matters")
        elif not _text(row.get("decidedBy")):
            found.append(f"Control weakness {label}: record who decided how much it matters")
    other = completion.get("otherInformation") or {}
    result = _text(other.get("result"))
    if any(_text(value) for value in other.values()):
        if result in {"", "Not yet read"}:
            found.append("Other information in the annual report has not been read")
        elif missing := _missing(other, {"readBy": "who read it", "readDate": "date"} | ({"documents": "documents"} if result != "None received" else {})
                                 | ({"details": "what was found and how it was settled"} if result.startswith("Inconsistency") else {})):
            found.append(f"Other information: record {', '.join(missing)}")
    if is_south_africa(eng):
        found += _irregularities_open(eng, today or date.today())
    return found


def _irregularities_open(eng: dict, today: date) -> list[str]:
    record, items = ri_records(eng)
    found = []
    missing = _missing(record, {"conclusion": "the auditor's conclusion", "by": "name", "date": "date", "basis": "reasons"})
    if missing:
        found.append(f"Reportable irregularities: record {', '.join(missing)}")
    if items and _text(record.get("conclusion")) == RI_CONCLUSIONS[0]:
        found.append("Reportable irregularities: the conclusion says that no matter came up, but matters are recorded")
    for number, row in enumerate(items, start=1):
        label, decision = _name(row, str(number)), _text(row.get("decision"))
        if decision not in {"Reportable", "Not reportable"}:
            found.append(f"Possible reportable irregularity {label}: decide whether it is reportable")
            continue
        missing = _missing(row, {"basis": "reasons", "decidedBy": "who decided", "decidedAt": "date decided"})
        if decision == "Reportable":
            missing += _missing(row, {"firstReportDate": "date of the first report"})
            due = ri_deadlines(row)  # A later step stays pending until its last day.
            if due["notice"] and today >= due["notice"]:
                missing += _missing(row, {"noticeDate": f"date of the written notice, due by {due['notice'].isoformat()}"})
            if due["second"] and today >= due["second"]:
                missing += _missing(row, {"secondReportDate": f"date of the second report, due by {due['second'].isoformat()}", "outcome": "outcome for the second report"})
        if missing:
            found.append(f"Possible reportable irregularity {label}: record {', '.join(missing)}")
    return found


def already_reviewed(eng: dict) -> bool:
    """True when a reviewer's sign-off stands. The checks here came later and don't undo it."""
    review = eng.get("review") if isinstance(eng.get("review"), dict) else {}
    reviewed = review.get("reviewed")
    return bool(eng.get("sealed")) or (isinstance(reviewed, dict) and bool(reviewed) and not eng.get("reviewStale")
                                       and reviewed.get("revision") in (None, "", eng.get("revision")))
