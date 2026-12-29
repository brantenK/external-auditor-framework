"""Which edition of the auditing standards an engagement falls under, and which country rules apply.

ISA 240 (Revised) and ISA 570 (Revised 2024) apply to periods beginning on or after 15 December 2026
(IAASB Handbook 2026 edition, volume 1, read on 29 December 2026). ``catalog.js`` holds the same rule for
the app and the procedures, and a test keeps the two the same. Sources are listed in docs/standards.md.
"""
from __future__ import annotations

from calendar import monthrange
from datetime import date, timedelta
import re
from typing import Any

REVISED_STANDARDS_FROM = date(2026, 12, 15)


def parse_day(value: Any) -> date | None:
    text = str(value or "").strip().replace("/", "-")[:10]
    if not re.fullmatch(r"\d{4}-\d{2}-\d{2}", text):
        return None
    try:
        return date.fromisoformat(text)
    except ValueError:
        return None


def year_start(end: date) -> date:
    """The first day of the twelve months that end on this day."""
    if end.day == monthrange(end.year, end.month)[1]:  # A month-end stays a month-end, so 28 February gives 1 March.
        return date(end.year - 1 + end.month // 12, end.month % 12 + 1, 1)
    return date(end.year - 1, end.month, end.day) + timedelta(days=1)


def period_start(eng: dict) -> date | None:
    """The first day of the period: the one recorded in planning, or twelve months back from year-end."""
    planning = eng.get("planning") if isinstance(eng.get("planning"), dict) else {}
    recorded = parse_day(planning.get("periodStart"))
    if recorded:
        return recorded
    end = parse_day(eng.get("yearEnd"))
    return year_start(end) if end else None


def revised_standards_apply(eng: dict) -> bool:
    """True when the revised fraud and going concern standards apply, by date or because both were adopted early."""
    planning = eng.get("planning") if isinstance(eng.get("planning"), dict) else {}
    if planning.get("revisedStandardsAdoptedEarly") is True:
        return True
    start = period_start(eng)
    return start is not None and start >= REVISED_STANDARDS_FROM


def is_south_africa(eng: dict) -> bool:
    """True for the South Africa profile, however it was recorded."""
    profile = eng.get("jurisdictionProfile")
    if isinstance(profile, dict):
        profile = profile.get("id") or profile.get("code") or profile.get("label")
    text = str(profile or "").strip().casefold()
    return text in {"za", "zaf", "rsa"} or text.startswith("south africa")


# --- Reportable irregularities, Auditing Profession Act 26 of 2005, section 45 ---------------------

RI_DECISIONS = ("Under consideration", "Reportable", "Not reportable")
RI_OUTCOMES = {
    "none": "no reportable irregularity has taken place or is taking place",
    "stopped": "the reportable irregularity is no longer taking place, and adequate steps were taken to prevent loss or recover it, where that is relevant",
    "continuing": "the reportable irregularity is continuing",
}
RI_NOTICE_DAYS = 3
RI_SECOND_REPORT_DAYS = 30


def ri_deadlines(item: dict) -> dict[str, date | None]:
    """Last days for the notice to the management board and for the second report, counted from the first report."""
    first = parse_day(item.get("firstReportDate"))
    return {"notice": first + timedelta(days=RI_NOTICE_DAYS) if first else None,
            "second": first + timedelta(days=RI_SECOND_REPORT_DAYS) if first else None}


def ri_records(eng: dict) -> tuple[dict, list[dict]]:
    """The auditor's overall consideration and the matters recorded, for the South Africa profile."""
    completion = eng.get("completion") if isinstance(eng.get("completion"), dict) else {}
    record = completion.get("reportableIrregularities")
    record = record if isinstance(record, dict) else {}
    return record, [item for item in record.get("items") or [] if isinstance(item, dict)]
