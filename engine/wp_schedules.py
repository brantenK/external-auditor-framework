"""Turns every schedule recorded on a section into an exported paper of its own.

A schedule reaches the engagement in several shapes: catalogue schedules (rows, fields and
tested documents), the vouching classes on 750.40, and the fixed papers under 700, 720 and
750. Each becomes a ``Paper`` here, and ``render`` writes it as one sheet. Whatever is
recorded is printed: a field this module doesn't know goes in a table under its own name.
"""
from __future__ import annotations

from dataclasses import dataclass, field
from datetime import date
import re
from typing import Any

try:
    from .standards import year_start
except ImportError:
    from standards import year_start

try:
    from .wp_layout import Column, Edit, EntryRow, Formula, Link, PaperSheet, Tick, humanize, plain, short_date, to_float, bare
except ImportError:  # pragma: no cover - direct engine-dir import
    from wp_layout import Column, Edit, EntryRow, Formula, Link, PaperSheet, Tick, humanize, plain, short_date, to_float, bare


@dataclass
class Table:
    title: str
    columns: list[Column]
    rows: list[list]
    total: str = ""
    totals: dict = field(default_factory=dict)
    groups: list = field(default_factory=list)
    note: str = ""
    spare: bool = False  # Nothing is recorded in it, so only the screen shows it.


@dataclass
class Paper:
    """One schedule, ready to print."""

    ref: str
    name: str
    other_ref: str = ""
    purpose: str = ""
    work: str = ""
    source: str = ""
    standards: str = ""
    status: str = ""
    result: str = ""
    details: list = field(default_factory=list)
    tables: list = field(default_factory=list)
    findings: list = field(default_factory=list)
    metrics: list = field(default_factory=list)
    notes: str = ""
    conclusion: str = ""
    needs_conclusion: bool = True
    prepared: str = ""
    performed: str = ""
    dated: tuple = ()
    evidence: str = ""
    exceptions: list = field(default_factory=list)
    items: set = field(default_factory=set)
    sheet: str = ""
    sheet_title: str = ""
    key: str = ""  # The name the app's screens know it by.
    blank: bool = False  # Nothing is recorded on it, so only the screen shows it.
    shape: list = field(default_factory=list)  # Columns the sheet is always laid out for, also before anything is typed under them.
    typed: dict = field(default_factory=dict)  # Where the purpose, evidence, notes and conclusion are kept.


# --- What belongs to a section ----------------------------------------------

def assertion_name(proc: dict, labels: dict) -> str:
    """What a procedure tests, in words."""
    if proc.get("assertionId") == "_lead":
        return "All"
    said = proc.get("assertionLabel") or labels.get(proc.get("assertionId")) or proc.get("assertionId") or proc.get("assertion")
    return "All" if str(said or "") == "_lead" else humanize(said) if said and str(said).islower() else said


def section_aliases(section: dict, context: dict) -> set[str]:
    values = [section.get(key) for key in ("code", "areaId", "casewareRef", "internationalRef", "leadRef")]
    values += context.get("aliases") or []
    return {str(value).strip().casefold() for value in values if str(value or "").strip()}


def belongs(value: Any, aliases: set[str]) -> bool:
    """True for the section's code, a label such as ``750 - Other expenses``, or a paper such as ``750.40``."""
    text = str(value or "").strip().casefold()
    if not text:
        return False
    if text in aliases:
        return True
    return any(re.match(rf"{re.escape(alias)}(?:\s*[-–—·:]\s|\.\d)", text) for alias in aliases)


def recorded(value: Any) -> bool:
    if isinstance(value, Edit):
        return recorded(value.raw)
    if isinstance(value, str):
        return bool(value.strip())
    if isinstance(value, dict):
        return any(recorded(item) for item in value.values())
    if isinstance(value, (list, tuple)):
        return any(recorded(item) for item in value)
    return value is not None


def section_schedules(section: dict) -> dict[str, dict]:
    """The schedules on file. They are saved on the lead sheet and, for some callers, on the section too.

    The app edits the lead-sheet copy, so that one counts unless the other was saved later.
    """
    lead = section.get("leadSheet") if isinstance(section.get("leadSheet"), dict) else {}
    chosen: dict[str, dict] = {}
    for holder in (lead, section):
        stored = holder.get("schedules")
        for ref, schedule in (stored if isinstance(stored, dict) else {}).items():
            if not isinstance(schedule, dict):
                continue
            current = chosen.get(ref)
            if (current is None or is_empty(current)
                    or (not is_empty(schedule) and str(schedule.get("updatedAt") or "") > str(current.get("updatedAt") or ""))):
                chosen[ref] = schedule
    return chosen


# Kept with a schedule but not work done on it, or printed in a place of its own.
_SCHEDULE_KEYS = {
    "ref", "planKey", "title", "casewareRef", "internationalRef", "isaRefs", "accountingRefs", "stage", "paperType",
    "catalogueCode", "leadRef", "linkedTo", "mode", "areaId", "dormantTemplate", "scoped", "fieldSchema",
    "procedurePrompt", "yearEnd", "materiality", "status", "updatedAt", "updatedBy", "calculatorResult",
    "preparedBy", "preparedAt", "performedBy", "performedAt", "firstReviewBy", "firstReviewAt", "finalReviewBy",
    "finalReviewAt", "objective", "auditRisk", "assertions", "sampleBasis", "fields", "rows", "testingRows",
    "sequenceFindings", "cutoffRows", "turnoverReconItems", "notes", "conclusion", "openItems", "exceptions",
    "exceptionRef", "evidenceRef", "currencySymbol",
}


def is_empty(schedule: dict) -> bool:
    """The app creates a blank draft when a schedule is opened. That isn't recorded work."""
    if str(schedule.get("status") or "").strip().casefold() not in {"", "draft"}:
        return False
    own = [key for key in schedule if key not in _SCHEDULE_KEYS]
    kept = ("objective", "auditRisk", "assertions", "sampleBasis", "fields", "rows", "testingRows", "sequenceFindings",
            "cutoffRows", "turnoverReconItems", "notes", "conclusion", "openItems", "exceptions", "evidenceRef")
    return not any(recorded(schedule.get(key)) for key in (*own, *kept))


# --- Generic tables -----------------------------------------------------------

_AMOUNT_LABEL = re.compile(
    r"amount|total|within (?:a |one )?year|long[- ]?term|opening|closing|balance|debit|credit|difference|residual|variance|profit|dividend|transfer|cost"
    r"|depreciation|impairment|value|\btb\b|\bgl\b|pay|bonus|overtime|\buif\b|\bsdl\b|salary|benefit|allowance|proceeds"
    r"|rate|days|hours|limit|drawn|unit|price|tax|vat|fee|interest|headroom|statement|confirmation|movement|sales"
    r"|receipts|charge|addition|disposal|recalculated|carrying|income|book", re.I)
_NOT_AN_AMOUNT = re.compile(r"(?<!control )account|code|\bref\b|number|\bid\b|date|(?<!within )(?<!current )(?<!prior )\byear\b", re.I)
_COUNTED = re.compile(r"(?<!\d )days|\b(head)?count\b|units|shares|votes|voting|%", re.I)
_TYPED_TOTAL = re.compile(r"\s*(grand |sub-?)?total", re.I)
_NOT_ADDED = re.compile(r"rate|days|hours|price|unit|percent|%|ratio|margin|date|(?<!within )(?<!current )(?<!prior )year|number|count|per ", re.I)


def _slug(text: Any) -> str:
    return re.sub(r"[^a-z0-9]+", "_", re.sub(r"([a-z0-9])([A-Z])", r"\1_\2", str(text or "")).lower()).strip("_")


SPARE_LINES = 3  # Empty lines the screen offers under a table.


def records_table(title: str, rows: list, labels: list[str] | None = None, path: list | None = None, live: bool = False) -> Table | None:
    """A table of recorded rows: the catalogue's columns first, then any other column that was filled in."""
    numbered = [(at, row if isinstance(row, dict) else {"Entry": row}) for at, row in enumerate(rows) if recorded(row)]
    records = [row for _, row in numbered]
    if not records and not (live and labels):
        return None
    columns: dict[str, str] = {_slug(label): str(label) for label in labels or []}
    extra = False
    for row in records:
        for key, value in row.items():
            if _slug(key) not in columns and recorded(value):
                columns[_slug(key)] = humanize(key)
                extra = True
    values = [{_slug(key): value for key, value in row.items() if recorded(value)} for row in records]
    if extra:  # Rows kept under other names than the catalogue's: leave out the columns nobody filled in.
        columns = {slug: label for slug, label in columns.items() if any(slug in row for row in values)}
    out, money = [], set()
    for slug, label in columns.items():
        filled = [row[slug] for row in values if slug in row]
        numbers = (bool(filled) or not records) and all(not isinstance(v, (bool, dict, list)) and to_float(v, None) is not None for v in filled)
        typed = bool(filled) and numbers and all(isinstance(v, (int, float)) for v in filled)
        if numbers and (typed or _AMOUNT_LABEL.search(label)) and not _NOT_AN_AMOUNT.search(label):
            money.add(slug)
            whole = _COUNTED.search(label) and all(float(to_float(v, 0.0)).is_integer() for v in filled)
            out.append(Column(label, "count" if whole else "money", total=not _NOT_ADDED.search(label)))
        else:
            longest = max((len(plain(v)) for v in filled), default=0)
            out.append(Column(label, width=max(12, min(32, longest + 3))))
    body: list = [[row.get(slug) for slug in columns] for row in values]
    if path is not None:
        kinds = [column.kind if column.kind in {"money", "count"} else "date" if re.search(r"\bdate\b", label, re.I) else "evidence" if re.search(r"\bevidence\b", label, re.I) else "text"
                 for column, label in zip(out, columns.values())]
        names = [{_slug(key): key for key in row} for row in records]
        body = [[value if isinstance(value, (dict, list)) else Edit(value, [*path, at, name.get(slug, slug)], kind)
                 for value, slug, kind in zip(line, columns, kinds)] for line, (at, _), name in zip(body, numbered, names)]
        if live:
            body += [EntryRow(Edit(None, [*path, len(rows) + extra_line, slug], kind) for slug, kind in zip(columns, kinds)) for extra_line in range(SPARE_LINES)]
    # A total row typed by the preparer would be counted twice, so none is added under it.
    typed_total = any(_TYPED_TOTAL.match(plain(bare(cell))) for row in body for cell in row[:2])
    if out[0].kind != "text":  # The total row needs a label cell.
        out.insert(0, Column("Line", width=8))
        body = [EntryRow(["", *row]) if isinstance(row, EntryRow) else [str(number), *row] for number, row in enumerate(body, start=1)]
    return Table(title, out, body, total="Total" if len(records) > 1 and any(column.total for column in out) and not typed_total else "", spare=not records)


def _pairs(source: dict, skip: set[str] | None = None, labels: dict | None = None) -> tuple[list, list[Table]]:
    """Single values as label and value; lists of records as tables."""
    singles, tables = [], []
    for key, value in source.items():
        if key in (skip or set()) or not recorded(value):
            continue
        label = (labels or {}).get(key) or humanize(key)
        if isinstance(value, list) and any(isinstance(item, dict) for item in value):
            table = records_table(label, value)
            if table:
                tables.append(table)
        else:
            singles.append((label, value if isinstance(value, (int, float)) and not isinstance(value, bool) else plain(value)))
    return singles, tables


def person(name: Any, when: Any) -> str:
    return ", ".join(part for part in (plain(name), short_date(when)) if part)


# --- Tested documents ---------------------------------------------------------

def document_tick(kind: Any) -> str:
    """The tick for the document that was actually inspected."""
    text = str(kind or "").casefold().replace("_", " ")
    for pattern, tick in ((r"credit", "V^CN"), (r"invoice", "V^CINV"), (r"confirm", "O^CONF"), (r"bank|statement", "V^BANK"),
                          (r"contract|agreement|lease", "V^AGR"), (r"deliver|grn|goods received", "V^DN")):
        if re.search(pattern, text):
            return tick
    return "V^DOC"


_AGREED = {"agreed", "verified", "passed"}
_NO_CREDIT = re.compile(r"proforma|pro-forma|quote|quotation|estimate|missing|unverified|draft", re.I)


def _split_use(rows: list[dict]) -> dict[str, tuple[float, float]]:
    """What was allocated from each shared document, and the most that document holds."""
    use: dict[str, tuple[float, float]] = {}
    for row in rows:
        for doc in row.get("documents") or [row.get("doc")]:
            ref = plain(doc.get("splitSourceRef")).casefold() if isinstance(doc, dict) else ""
            if ref:
                spent, held = use.get(ref, (0.0, 0.0))
                use[ref] = (spent + (to_float(doc.get("splitAllocated"), None) or to_float(doc.get("excl"), 0.0)), max(held, abs(to_float(doc.get("splitSourceTotal"), 0.0))))
    return use


def _supporting_documents(row: dict, documents: list, splits: dict) -> set[int]:
    """Positions of the documents that support an agreed row, by the rule the app gives verified credit on.

    Each needs its own evidence reference, and together they must cover the ledger amount.
    """
    ledger = to_float(row.get("ledgerAmount") if row.get("ledgerAmount") not in (None, "") else row.get("amount"), None)
    checks = row.get("ticks") if isinstance(row.get("ticks"), dict) else {}
    if (ledger is None or str(row.get("result") or "").strip().casefold() not in _AGREED or recorded(row.get("exceptionRef"))
            or _NO_CREDIT.search(str(row.get("docStatus") or "")) or "N" in {str(value).strip() for value in checks.values()}):
        return set()
    held, covered = set(), {"excl": 0.0, "incl": 0.0}
    for position, doc in enumerate(documents):
        if not isinstance(doc, dict):
            continue
        evidence = doc.get("evidenceRef") or (row.get("evidenceRef") if len(documents) == 1 else "")
        spent, limit = splits.get(plain(doc.get("splitSourceRef")).casefold(), (0.0, 0.0))
        amounts = {name: to_float(doc.get(name), None) for name in ("splitAllocated", "excl", "incl", "amount")}
        known = [value for value in amounts.values() if value]
        if not recorded(evidence) or not known or _NO_CREDIT.search(str(doc.get("docType") or row.get("docType") or "")) or (limit and spent - limit > 0.005):
            continue
        held.add(position)
        for basis in covered:  # A ledger amount can be stated before or after tax.
            covered[basis] += abs(amounts["splitAllocated"] or amounts[basis] or amounts["amount"] or known[0])
    return held if any(abs(total - abs(ledger)) <= 0.005 for total in covered.values()) else set()


def _testing_table(rows: Any, path: list | None = None, live: bool = False, *, chosen: bool = False) -> Table | None:
    """``path`` is where the rows are kept. ``chosen`` rows come from a sample, so their ledger side isn't typed."""
    numbered = [(at, row) for at, row in enumerate(rows.values() if isinstance(rows, dict) else rows or []) if isinstance(row, dict) and recorded(row)]
    items = [row for _, row in numbered]
    if not items and not (live and path is not None and not chosen):
        return None
    columns = [
        Column("Item", width=13), Column("Date", width=11), Column("Description", width=24), Column("Source ref", width=13),
        Column("Ledger amount", "money", width=13, total=True), Column("Document", width=14), Column("Doc date", width=11),
        Column("Doc number", width=13), Column("Counterparty", width=18), Column("Excl. tax", "money", width=13, total=True),
        Column("Tax", "money", width=12, total=True), Column("Incl. tax", "money", width=13, total=True),
        Column("Evidence", width=13), Column("Tick", "tick", width=9), Column("Work done", width=24), Column("Result", width=11),
        Column("Exception", width=12), Column("Notes", width=22),
    ]
    splits = _split_use(items)
    body: list = []

    def line(own: list, doc: list, row: dict, values: list) -> list:
        """The same cells, with where each is typed. Text that the paper puts together shows whole, and is typed on its own."""
        kept = (*[("sampleId" if "sampleId" in row or not row else "id", own, "text"), ("date", own, "date"), ("description", own, "text"), ("sourceRef", own, "text"), ("ledgerAmount", own, "money")],
                ("docType", doc, "docType"), ("docDate", doc, "date"), ("docNumber", doc, "text"), ("counterparty", doc, "text"), ("excl", doc, "money"), ("vat", doc, "money"),
                ("incl", doc, "money"), ("evidenceRef", doc, "evidence"), None, ("workDone", own, "text"), ("result", own, "testResult"), ("exceptionRef", own, "exception"), ("notes", own, "text"))
        out = []
        for at, (value, spot) in enumerate(zip(values, kept)):
            if spot is None or path is None or (chosen and at < 6):
                out.append(value)
                continue
            name, base, kind = spot
            choice = kind if kind in {"docType", "testResult"} else ""
            raw = plain(row.get(name)) if name in {"workDone", "notes"} else value
            out.append(Edit(value, [*base, name], "choice" if choice else kind, options=choice, raw="" if raw is None else raw))
        return out

    for number, (place, row) in enumerate(numbered, start=1):
        own = [*path, row["_key"] if "_key" in row else place] if path is not None else []
        many = isinstance(row.get("documents"), list) and bool(row["documents"])
        documents = row["documents"] if many else [row.get("doc") or {}]
        ticked = _supporting_documents(row, documents, splits)
        for position, doc in enumerate(document if isinstance(document, dict) else {} for document in documents):
            kind = doc.get("docType") or row.get("docType") or ("Tax invoice" if doc.get("invoiceNumber") else "")
            ledger = to_float(row.get("ledgerAmount") if row.get("ledgerAmount") not in (None, "") else row.get("amount"), None)
            supported = position in ticked
            split = [plain(doc.get(key)) for key in ("splitSourceRef", "splitSourceTotal", "splitAllocated")]
            extra = _leftover(doc, {"id", "docType", "docDate", "date", "docNumber", "invoiceNumber", "counterparty", "supplier",
                                    "excl", "vat", "incl", "evidenceRef", "splitSourceRef", "splitSourceTotal", "splitAllocated"})
            remarks = [f"Split of {split[0]} (total {split[1] or 'not given'}, allocated {split[2] or 'not given'})" if any(split) else "", extra]
            if position == 0:
                remarks = [plain(row.get("notes")), *remarks, _leftover(row, {
                    "id", "sampleId", "glRef", "reference", "date", "description", "sourceRef", "sourceRow", "ledgerAmount", "amount",
                    "docStatus", "docType", "documents", "doc", "evidenceRef", "ticks", "workDone", "result", "exceptionRef", "notes",
                    "section", "paper", "_key"})]
                status = plain(row.get("docStatus"))
                if status and status.casefold() != "valid":
                    remarks.insert(0, f"Document status: {status}")
            work = [plain(row.get("workDone")), _checks(row.get("ticks"))] if position == 0 else ["Further document for the item above"]
            values = [
                row.get("sampleId") or row.get("glRef") or row.get("reference") or row.get("id") or number if position == 0 else "",
                *([row.get("date"), row.get("description"), row.get("sourceRef") or row.get("sourceRow"), ledger] if position == 0 else [""] * 3 + [None]),
                kind, doc.get("docDate") or doc.get("date"), doc.get("docNumber") or doc.get("invoiceNumber"),
                doc.get("counterparty") or doc.get("supplier"), doc.get("excl"), doc.get("vat"),
                doc.get("incl") if doc.get("incl") not in (None, "") else doc.get("amount"),
                doc.get("evidenceRef") or (row.get("evidenceRef") if position == 0 else ""),
                Tick(document_tick(kind)) if supported else "", "; ".join(filter(None, work)),
                row.get("result") if position == 0 else "", row.get("exceptionRef") if position == 0 else "",
                "; ".join(filter(None, remarks)),
            ]
            paper = [*own, "documents", position] if many or not (chosen or recorded(row.get("doc"))) else [*own, "doc"]
            body.append(line(own, paper, row, values) if position == 0 else [*values[:5], *line(own, paper, row, values)[5:13], *values[13:]])
    if live and path is not None and not chosen:
        for spare in range(SPARE_LINES):
            own = [*path, len(rows or []) + spare]
            body.append(EntryRow(line(own, [*own, "documents", 0], {}, [None] * 13 + ["", *[None] * 4])))
    return Table("ITEMS TESTED", columns, body, total="Total tested" if items else "", spare=not items,
                 groups=[("LEDGER / SOURCE", 5), ("SUPPORTING DOCUMENT", 8), ("WORK DONE", 5)])


def _leftover(source: dict, known: set[str]) -> str:
    return plain({key: value for key, value in source.items() if key not in known and recorded(value)})


def _checks(ticks: Any) -> str:
    if isinstance(ticks, dict):
        words = {"Y": "yes", "N": "NO", "N/A": "n/a"}
        return "; ".join(f"{key}: {words.get(str(value).strip(), plain(value))}" for key, value in ticks.items() if recorded(value))
    return plain(ticks)


# --- Sequence, cut-off and turnover rows, used by catalogue schedules and by 700 ----

def _typed_rows(rows: list, path: list | None, names: tuple, kinds: tuple, live: bool, skip: tuple = ()) -> tuple[list, bool]:
    """Recorded rows with where each cell is kept, and empty lines after them on the screen."""
    kept = [(at, row) for at, row in enumerate(rows) if isinstance(row, dict) and recorded({key: value for key, value in row.items() if key not in skip})]

    def cells(at: int, row: dict) -> list:
        return [row.get(name) if path is None else Edit(row.get(name), [*path, at, name], kind if kind in _KINDS else "choice", options="" if kind in _KINDS else kind)
                for name, kind in zip(names, kinds)]
    body: list = [cells(at, row) for at, row in kept]
    if live and path is not None:
        body += [EntryRow(cells(len(rows) + spare, {})) for spare in range(SPARE_LINES)]
    return body, bool(kept)


_KINDS = {"text", "money", "count", "date", "evidence", "exception"}


def _sequence_tables(holder: dict, kinds=("invoice", "credit"), path: list | None = None, live: bool = False) -> list[Table]:
    found = holder.get("sequenceFindings") if isinstance(holder.get("sequenceFindings"), dict) else {}
    tables = []
    for kind in kinds:
        word = "CREDIT NOTE" if kind == "credit" else "INVOICE"
        rows, filled = _typed_rows(found.get(kind) or [], [*path, "sequenceFindings", kind] if path is not None else None,
                                   ("condition", "docNo", "date", "details", "explanation"), ("sequence", "text", "date", "text", "text"), live, ("condition",))
        if rows:
            tables.append(Table(f"{word} SEQUENCE FINDINGS", [
                Column("Condition"), Column("Number"), Column("Date", width=12), Column("Details", width=30), Column("Explanation", width=36),
            ], rows, spare=not filled))
    return tables


def _cutoff_tables(holder: dict, kinds=("invoice", "credit"), path: list | None = None, live: bool = False) -> list[Table]:
    saved = holder.get("cutoffRows") if isinstance(holder.get("cutoffRows"), dict) else {}
    tables = []
    for kind in kinds:
        word, other = ("CREDIT NOTES", ("Original invoice date", "origInvoiceDate")) if kind == "credit" else ("INVOICES", ("Delivery date", "deliveryDate"))
        for side in ("before", "after"):
            sides = saved.get(kind) if isinstance(saved.get(kind), dict) else {}
            rows, filled = _typed_rows(sides.get(side) or [], [*path, "cutoffRows", kind, side] if path is not None else None,
                                       ("docNo", "details", "docDate", "amount", other[1], "glDate", "correctPeriod", "evidenceRef", "comments"),
                                       ("text", "text", "date", "money", "date", "date", "yn", "evidence", "text"), live, ("source",))
            if rows:
                periods = {"Y": "Yes", "N": "NO", "": "Not concluded"}
                for row in rows:
                    if not isinstance(row, EntryRow):
                        said = str(bare(row[6]) or "")
                        words = periods.get(said, said)
                        row[6] = Edit(words, row[6].path, "choice", options="yn", raw=said) if isinstance(row[6], Edit) else words
                tables.append(Table(f"{word} {side.upper()} YEAR END", [
                    Column("Number"), Column("Details", width=28), Column("Document date", width=13), Column("Amount excl. tax", "money", total=True),
                    Column(other[0], width=13), Column("Ledger date", width=13), Column("Correct period", width=13), Column("Evidence", width=22), Column("Comments", width=34),
                ], rows, total="Total" if filled else "", spare=not filled))
    return tables


def _cutoff_entry_columns() -> list[Column]:
    return [Column("Account", width=10), Column("Ledger reference", width=21), Column("Ledger date", width=12), Column("What it is for", width=34),
            Column("Amount excl. tax", "money", total=True, width=14), Column("Document number", width=15), Column("Document date", width=12),
            Column("When received or used", width=24), Column("Evidence", width=24), Column("Correct period", width=11), Column("What was checked and found", width=44)]


def _cutoff_entries(holder: dict, live: bool = False) -> list[Table]:
    """The ledger entries and invoices looked at on each side of the year end, one line each."""
    saved = (holder.get("cutoffRows") or {}).get("entries") if isinstance(holder.get("cutoffRows"), dict) else None
    sides = saved if isinstance(saved, dict) else {}
    words = {"Y": "Yes", "N": "NO", "": "Not concluded"}
    tables = []
    for side in ("before", "after"):
        rows, filled = _typed_rows(sides.get(side) or [], ["lead", "cutoffRows", "entries", side],
                                   ("account", "glRef", "glDate", "details", "amount", "docNo", "docDate", "servicePeriod", "evidenceRef", "correctPeriod", "comments"),
                                   ("text", "text", "date", "text", "money", "text", "date", "text", "evidence", "yn", "text"), live, ("source",))
        for row in rows:
            if not isinstance(row, EntryRow):
                said = str(bare(row[9]) or "")
                row[9] = Edit(words.get(said, said), row[9].path, "choice", options="yn", raw=said)
        if rows:
            tables.append(Table(f"ENTRIES TESTED {side.upper()} YEAR END", _cutoff_entry_columns(), rows, total="Total" if filled else "", spare=not filled))
    return tables


def _turnover_table(holder: dict, path: list, live: bool = False) -> list[Table]:
    held = holder.get("turnoverReconItems") or []
    rows, filled = _typed_rows(held, [*path, "turnoverReconItems"], ("item", "amount", "treatment", "taxReconRef"),
                               ("text", "money", "text", "text"), live, ("treatment",))
    for row in rows:  # The reference has had other names.
        if not isinstance(row, EntryRow):
            source = held[row[3].path[-2]]
            row[3] = Edit(source.get("taxReconRef") or source.get("it14sdRef") or source.get("evidenceRef"), row[3].path)
    if not rows:
        return []
    return [Table("RECONCILING ITEMS", [
        Column("Item", width=34), Column("Amount", "money", total=True), Column("Treatment", width=28), Column("Reference", width=20),
    ], rows, total="Total reconciling items" if filled else "", spare=not filled)]


# --- Catalogue schedules --------------------------------------------------------

def catalogue_paper(key: str, schedule: dict, info: dict, live: bool = False) -> Paper:
    path = ["schedule", key]
    result = info.get("result") if isinstance(info.get("result"), dict) else schedule.get("calculatorResult")
    result = result if isinstance(result, dict) else {}
    labels = info.get("fields") or [item.get("label") for item in schedule.get("fieldSchema") or [] if isinstance(item, dict)]
    paper = Paper(
        ref=str(info.get("ref") or schedule.get("ref") or key),
        other_ref=str(info.get("internationalRef") or schedule.get("internationalRef") or ""),
        name=str(info.get("title") or schedule.get("title") or humanize(schedule.get("paperType")) or "Schedule"),
        purpose=plain(schedule.get("objective")), work=plain(info.get("prompt") or schedule.get("procedurePrompt")),
        standards=", ".join(map(str, info.get("isaRefs") or schedule.get("isaRefs") or [])),
        source="; ".join(map(str, info.get("requiredDocuments") or [])),
        status=plain(schedule.get("status")) or "Draft", result=plain(result.get("status")),
        notes=plain(schedule.get("notes")), conclusion=plain(schedule.get("conclusion")), evidence=plain(schedule.get("evidenceRef")),
        prepared=person(schedule.get("preparedBy"), schedule.get("preparedAt")),
        performed=person(schedule.get("performedBy"), schedule.get("performedAt")),
        dated=(schedule.get("preparedAt"), schedule.get("performedAt")), key=key,
        typed={name: Edit(schedule.get(kept), [*path, *(["fields"] if kept == "objective" else []), kept], kind)
               for name, kept, kind in (("purpose", "objective", "text"), ("evidence", "evidenceRef", "evidence"), ("notes", "notes", "text"), ("conclusion", "conclusion", "text"))},
    )
    if not paper.prepared and recorded(schedule.get("updatedBy")):
        paper.details.append(("Last updated by", person(schedule.get("updatedBy"), schedule.get("updatedAt"))))
    for label, name in (("Audit risk", "auditRisk"), ("Assertions", "assertions")):
        paper.details.append((label, Edit(plain(schedule.get(name)), [*path, "fields", name])))
    names = {"populationN": "Population (N)", "sampleSizeN": "Sample size (n)", "keyItems": "Key items", "exclusions": "Exclusions",
             "residualMethod": "Residual method", "startSeed": "Start / seed", "interval": "Interval"}
    basis = schedule.get("sampleBasis") if isinstance(schedule.get("sampleBasis"), dict) else {}
    for name in dict.fromkeys([*basis, *names]):
        paper.details.append((f"Sample: {names.get(name, humanize(name))}", Edit(plain(basis.get(name)), [*path, "fields", f"sampleBasis.{name}"])))

    table = records_table("SCHEDULE", schedule.get("rows") or [], [label for label in labels if label], [*path, "rows"], live)
    if table:
        paper.tables.append(table)
    schema = {item.get("key"): item.get("label") for item in schedule.get("fieldSchema") or [] if isinstance(item, dict)}
    typed = schedule.get("fields") if isinstance(schedule.get("fields"), dict) else {}
    typed = {name: value for name, value in typed.items() if name not in _SCHEDULE_KEYS and not str(name).startswith("sampleBasis.")}
    for source in ({name: value for name, value in schedule.items() if name not in _SCHEDULE_KEYS}, typed):
        singles, tables = _pairs(source, labels=schema)
        paper.details += singles
        paper.tables += tables
    held = schedule.get("testingRows")
    tested = _testing_table(held, [*path, "testingRows"] if not isinstance(held, dict) else None, live)
    paper.tables += [tested] if tested else []
    paper.tables += [*_sequence_tables(schedule, path=path), *_cutoff_tables(schedule, path=path), *_turnover_table(schedule, path)]
    open_items = plain(schedule.get("openItems"))
    if open_items:
        paper.findings.append(f"Open item: {open_items}")
    if recorded(schedule.get("exceptions")):
        paper.findings.append(f"Exceptions noted on the schedule: {plain(schedule['exceptions'])}")

    messages = [plain(item) for name in ("blockers", "alerts", "warnings", "variances") for item in result.get(name) or [] if recorded(item)]
    paper.findings += list(dict.fromkeys(messages))
    metrics = result.get("metrics") if isinstance(result.get("metrics"), dict) else {}
    for name, value in metrics.items():
        counted = name.casefold().endswith("count")
        if isinstance(value, (int, float)) and not isinstance(value, bool) and name != "rowCount" and not (counted and not value):
            label = re.sub(r"\bye\b", "year end", humanize(name), flags=re.I)
            label = re.sub(r"\b(tb|gl|py|cy|vat|afs)\b", lambda found: found.group().upper(), label, flags=re.I)
            paper.metrics.append((label, str(int(value)) if counted else value))
    return paper


# --- 750.40 vouching classes ------------------------------------------------------

_CHECK_LABELS = (("vatCorrect", "Tax treated correctly"), ("casts", "Invoice casts"), ("capital", "Capital in nature"),
                 ("companyName", "In name of company"), ("classification", "Classification correct"))


_DOC_KINDS = (("date", "date"), ("invoiceNumber", "text"), ("supplier", "text"), ("description", "text"), ("excl", "money"), ("vat", "money"), ("incl", "money"))
_WORK_KINDS = {"vatCorrect": "vat", "casts": "casts", "capital": "yesNo", "companyName": "yesNo", "classification": "classification", "period": "period"}


def _vouched(cls: dict, row: dict):
    """Makes a cell of one tested ledger entry: what it shows, and where the answer behind it is kept."""
    def kept(value: Any, part: str, name: str, kind: str = "text") -> Any:
        held = row.get(part) if isinstance(row.get(part), dict) else {}
        path = ["lead", "classes", {"ref": cls.get("ref")}, "rows", {"id": row.get("id")}, part, name]
        choice = kind if kind in _WORK_KINDS.values() else ""
        return Edit(value, path, "choice" if choice else kind, options=choice, raw="" if held.get(name) is None else held.get(name)) if row.get("id") else value
    return kept


def vouching_papers(lead: dict, eng: dict, context: dict) -> list[Paper]:
    accounts = {str(row.get("code") or row.get("accountCode") or "").strip(): row for row in lead.get("accounts") or [] if isinstance(row, dict)}
    rate = to_float(context.get("taxRate"), None)
    verified_words = {str(word).casefold() for word in context.get("verifiedTax") or ("Tax shown", "No tax shown")}
    # The occurrence sheet carries these, so they are not repeated here.
    keys = {row.get("key") for row in context.get("workingPapers") or [] if isinstance(row, dict)}
    told = {"received", "approvedBy", "answer", "period", "description"} if {"occurrence", "schedules"} <= keys else set()
    papers = []
    for cls in lead.get("classes") or []:
        if not isinstance(cls, dict):
            continue
        rows = [row for row in cls.get("rows") or [] if isinstance(row, dict)]
        worked = [row for row in rows if recorded(row.get("doc")) or recorded(row.get("work")) or row.get("origin") == "sample"]
        if not worked and not any(recorded(cls.get(key)) for key in ("notes", "conclusion")):  # Where it is disclosed is on the disclosure summary.
            continue
        codes = [str(code).strip() for code in cls.get("accountCodes") or [cls.get("accountCode")] if str(code or "").strip()]
        own = [accounts[code] for code in codes if code in accounts]
        name = plain(cls.get("class") or cls.get("name"))
        at = ["lead", "classes", {"ref": cls.get("ref")}]
        paper = Paper(typed={"notes": Edit(cls.get("notes"), [*at, "notes"]), "conclusion": Edit(cls.get("conclusion"), [*at, "conclusion"])}, key="schedules", sheet_title=f"{cls.get('ref') or '750.40'} {name.split(' - ', 1)[-1]}",
                      ref=str(cls.get("ref") or "750.40"), name=f"Substantive vouching: {name}" if name else "Substantive vouching",
                      purpose=plain(cls.get("procedure") or lead.get("procedure"))
                      or "Agree the selected ledger entries to supporting documents, and check tax, casts, nature, addressee and classification.",
                      items={str(row["sampleId"]) for row in worked if row.get("sampleId")}, status=plain(cls.get("status")), notes=plain(cls.get("notes")), conclusion=plain(cls.get("conclusion")))
        risk = plain(cls.get("risk") or lead.get("risk"))
        assertions = plain(cls.get("assertions") or lead.get("assertions"))
        paper.details += [(label, text) for label, text in (("Selection", plain(cls.get("basis"))), ("Audit risk", risk), ("Assertions", assertions),
                                                            ("Disclosure", plain(cls.get("disclosure")))) if text]
        if own:
            paper.tables.append(Table("CLASS BALANCE PER LEAD SHEET", [
                Column("Account", width=12), Column("Name", width=26), Column("Current year", "money", total=True),
                Column("Prior year", "money", total=True),
            ], [[code, accounts[code].get("name") or accounts[code].get("accountName"), accounts[code].get("cy"), accounts[code].get("py")]
                for code in codes if code in accounts], total="Class total"))
        columns = [
            Column("Item", width=13), Column("Date", width=11), Column("Ledger ref", width=14), Column("Description", width=24),
            Column("Ledger excl. tax", "money", width=13, total=True), Column("Ledger tax", "money", width=11, total=True), Column("Ledger incl. tax", "money", width=13, total=True),
            Column("Doc date", width=11), Column("Invoice number", width=13), Column("Supplier", width=18), Column("Doc description", width=22),
            Column("Doc excl. tax", "money", width=13, total=True), Column("Doc tax", "money", width=11, total=True),
            Column("Doc incl. tax", "money", width=13, total=True), Column("Part for this entry", "money", width=13, total=True), Column("Difference", "money", width=12, total=True), Column("Tick", "tick", width=9),
            Column(_CHECK_LABELS[0][1], width=13), Column("Recalculate tax", width=15), *[Column(label, width=13) for _, label in _CHECK_LABELS[1:]], Column("Evidence / notes", width=20),
        ]
        body, supported = [], 0
        for row in worked:
            doc = row.get("doc") if isinstance(row.get("doc"), dict) else {}
            work = row.get("work") if isinstance(row.get("work"), dict) else {}
            ledger, amount, own = to_float(row.get("excl"), None), to_float(doc.get("excl"), None), document_share(doc)
            agreed = (ledger is not None and own is not None and abs(ledger - own) <= 0.005 and recorded(doc.get("invoiceNumber"))
                      and (str(work.get("vatCorrect") or "").strip().casefold() in verified_words
                           or re.fullmatch(r"exempt|zero-rated|supplier not registered", str(work.get("vatCorrect") or "").strip(), re.I) is not None))
            supported += agreed
            ticks = ["V^CINV"] if agreed else []
            tax = to_float(doc.get("vat"), None)
            if agreed and rate and tax and abs(tax - round(amount * rate, 2)) <= 0.02:
                ticks.append("®")
            rest = _leftover(doc, {"date", "invoiceNumber", "supplier", "description", "excl", "vat", "incl", "portion", "evidenceRef"} | told)
            rest_work = _leftover(work, {key for key, _ in _CHECK_LABELS} | {"evidenceRef"} | told)
            checks = [work.get(key) or ("No invoice" if not recorded(doc.get("invoiceNumber")) and recorded(work) else "Not recorded") for key, _ in _CHECK_LABELS]
            wanted = round(amount * rate + 1e-9, 2) if rate and amount is not None else None
            recalculated = ("Does not apply" if amount is None or _EXEMPT_VAT.search(plain(work.get("vatCorrect"))) else "Not recorded" if tax is None or wanted is None
                            else "Agrees" if abs(tax - wanted) <= 0.02 else f"Differs by {abs(tax - wanted):,.2f}")
            kept = _vouched(cls, row)
            checks = [kept(value, "work", key, _WORK_KINDS[key]) for value, (key, _) in zip(checks, _CHECK_LABELS)]
            body.append([
                row.get("sampleId") or row.get("id"), row.get("date"), row.get("glRef"), row.get("description"), row.get("excl"), row.get("vat"), row.get("incl"),
                *(kept(doc.get(key), "doc", key, kind) for key, kind in _DOC_KINDS), kept(own, "doc", "portion", "money"),
                Formula('=IF(COUNT({Ledger excl. tax},{Part for this entry})=2,ROUND({Ledger excl. tax}-{Part for this entry},2),"")'),
                Tick(" ".join(ticks)) if ticks else "", *checks[:1], recalculated, *checks[1:],
                kept("; ".join(filter(None, [plain(doc.get("evidenceRef") or work.get("evidenceRef") or row.get("evidenceRef")), rest, rest_work])), "doc", "evidenceRef", "evidence"),
            ])
        if body:
            note = f"{supported} of {len(body)} items agree to a supporting document."
            if len(rows) > len(worked):
                note += f" {len(rows) - len(worked)} other ledger lines are loaded for this class and were not tested."
            if any("®" in cell.tick for line in body for cell in line if isinstance(cell, Tick)):
                note += f" The tax was recalculated at {rate:.0%} where the check says so."
            paper.tables.append(Table("ITEMS VOUCHED", columns, body, total="Total vouched", note=note,
                                      groups=[("GENERAL LEDGER", 7), ("SUPPORTING DOCUMENT", 8), ("WORK DONE", 10)]))
        papers.append(paper)
    return papers


# --- 750.40 occurrence testing ----------------------------------------------------

# The same marks and queries as occurrenceItems in wp-templates.js, so the screen and the workbook always say the same.
OCCURRENCE_RESULTS = (
    ("ok", "Agreed without exception"), ("period", "Belongs to another year"), ("amount", "Invoice shows another amount"),
    ("none", "No invoice, supported another way"), ("other", "Another error"), ("query", "Queries without an answer"), ("todo", "Not tested yet"))
_RESULT_MEANS = {
    "Agreed without exception": "Same amount as the invoice, for this year, in the client's name, with proof of receipt",
    "Belongs to another year": "It happened, but it is in the wrong year. See the exception",
    "Invoice shows another amount": "It happened, but was posted at another amount. See the exception",
    "No invoice, supported another way": "See the answer under Queries and answers",
    "Queries without an answer": "Neither answered nor recorded as an exception",
}
_EXEMPT_VAT = re.compile(r"exempt|zero|n/a|not registered", re.I)


def _iso(value: Any) -> date | None:
    try:
        return date.fromisoformat(plain(value))
    except ValueError:
        return None


def document_share(doc: dict) -> float | None:
    """What an invoice comes to for one entry: its amount before tax, or the part of it that belongs to the entry."""
    part = to_float(doc.get("portion"), None)
    return part if part is not None else to_float(doc.get("excl"), None)


def _tax_treatment(item: dict, rate: float, tax: str) -> str:
    """Whether the tax on an invoice was treated correctly, and why. The words of taxTreatment in wp-templates.js."""
    row, doc, work = item["row"], item["doc"], item["work"]
    vat, shown, excl = plain(work.get("vatCorrect")), to_float(doc.get("vat"), None), to_float(doc.get("excl"), None)
    if not vat:
        return "Not tested yet"
    if _EXEMPT_VAT.search(vat):
        if shown:
            return f"No, the invoice shows {tax} of {shown:,.2f} although the answer is {vat.lower()}"
        return (f"Yes, the supplier is not registered for {tax} and charged none" if "not registered" in vat.lower()
                else f"Yes, the supply is {vat.lower()}, so no {tax} is charged")
    if vat.lower() == "tax shown" and shown and rate and excl is not None:
        due = round(excl * rate + 1e-9, 2)
        if abs(shown - due) > 0.02:
            return f"No, the invoice shows {tax} of {shown:,.2f} and {rate * 100:g}% is {due:,.2f}"
        kept = item["gap"] is not None and abs(item["gap"]) <= 0.005 and not to_float(row.get("vat"), 0.0)
        return f"Yes, the invoice shows {tax} at {rate * 100:g}%{', and the expense was posted without it' if kept else ''}"
    if vat.lower() == "no tax shown":
        return f"Not settled, the invoice shows no {tax}{'. See the answer' if plain(work.get('answer')) else ' and the reason is not recorded'}"
    return f"Not settled: {vat.lower()}"


def occurrence_items(lead: dict, year_end: Any, rate: float | None, verified: Any = None) -> list[dict]:
    """Every item chosen for testing, with its marks and what the auditor still has to ask about."""
    words = {str(word).casefold() for word in verified or ("Tax shown", "No tax shown")}
    end = _iso(str(year_end or "")[:10])
    start = year_start(end) if end else None
    holder = lead.get("testingRows")
    tested = {str(row.get("sampleId")): row for row in holder if isinstance(row, dict)} if isinstance(holder, list) else holder if isinstance(holder, dict) else {}
    items: list[dict] = []
    for cls in lead.get("classes") or []:
        for row in (cls.get("rows") or []) if isinstance(cls, dict) else []:
            if not isinstance(row, dict) or not (row.get("origin") == "sample" or recorded(row.get("doc")) or recorded(row.get("work"))):
                continue
            other = tested.get(str(row.get("sampleId"))) if row.get("sampleId") else None
            other = other if isinstance(other, dict) else {}
            doc = dict(row["doc"]) if isinstance(row.get("doc"), dict) else {}
            if to_float(doc.get("excl"), None) is None and isinstance(other.get("doc"), dict):
                doc["excl"] = to_float(other["doc"].get("amount"), None)
            doc["evidenceRef"] = doc.get("evidenceRef") or other.get("evidenceRef") or other.get("alternativeSupport")
            items.append({"cls": cls, "row": row, "doc": doc, "work": row["work"] if isinstance(row.get("work"), dict) else {},
                          "exception": plain(other.get("exceptionRef"))})

    def key(text: Any) -> str:
        return re.sub(r"[^a-z0-9]+", " ", plain(text).lower()).strip()

    def answer(value: Any) -> bool | None:
        return None if not plain(value) else not re.match(r"no\b", plain(value), re.I)

    for item in items:
        row, doc, work, cls = item["row"], item["doc"], item["work"], item["cls"]
        seen = bool(plain(doc.get("invoiceNumber")) and plain(doc.get("supplier")))
        amount, ledger = to_float(doc.get("excl"), None), to_float(row.get("excl"), 0.0) or 0.0
        own = document_share(doc)
        gap = None if own is None else round(own - ledger, 2)
        day, posted, vat = _iso(doc.get("date")), _iso(row.get("date")), plain(work.get("vatCorrect"))
        period = plain(work.get("period"))
        in_year = start <= day <= end if day and end else None
        item["gap"] = gap
        item["marks"] = {
            "invoice": True if seen else None, "amount": None if gap is None else abs(gap) <= 0.005,
            "year": period.lower().startswith("this") if period else in_year,
            "company": answer(work.get("companyName")), "received": answer(work.get("received")), "approved": answer(work.get("approvedBy")),
            "tax": vat.casefold() in words or bool(_EXEMPT_VAT.search(vat)) if vat else None}
        queries = []
        if not seen and any(str(work.get(name) or "").strip() for name in ("received", "approvedBy", "answer")):
            queries.append("There is no invoice, so something else has to support the entry.")
        if gap is not None and abs(gap) > 0.005:
            queries.append(f"The invoice is {abs(gap):,.2f} {'less' if gap < 0 else 'more'} than the ledger.")
        if period and not period.lower().startswith("this"):
            queries.append(f"The expense belongs to {period.lower()}.")
        if in_year is False:
            queries.append(f"The invoice is dated {day}, outside the financial year.")
        elif day and posted and abs((day - posted).days) > 31:
            queries.append(f"The invoice is dated {abs((day - posted).days)} days from the ledger entry.")
        tax = to_float(doc.get("vat"), None)
        if rate and amount is not None and tax is not None:
            due = round(amount * rate + 1e-9, 2)
            if not tax and amount and not _EXEMPT_VAT.search(vat):
                queries.append("The invoice shows no VAT. Find out why.")
            elif tax and abs(tax - due) > 0.02:
                queries.append(f"VAT on the invoice is {tax:,.2f}, and {rate * 100:g}% is {due:,.2f}.")
        supplier = key(doc.get("supplier"))
        elsewhere = list(dict.fromkeys(plain(o["cls"].get("class") or o["cls"].get("ref")) for o in items
                                       if o["cls"] is not cls and key(o["doc"].get("supplier")) == supplier)) if supplier else []
        if elsewhere:
            queries.append(f"{plain(doc.get('supplier'))} is also the supplier for {' and '.join(elsewhere)}. Check that it sells both.")
        if seen and any(o is not item and key(o["doc"].get("supplier")) == supplier and key(o["doc"].get("invoiceNumber")) == key(doc.get("invoiceNumber")) for o in items):
            queries.append("The same invoice supports another item.")
        for mark, text in (("company", "The invoice is not made out to the client."), ("received", "Nothing shows that the goods or services were received."),
                           ("approved", "The client did not approve the invoice.")):
            if item["marks"][mark] is False:
                queries.append(text)
        if re.match(r"yes\b", plain(work.get("capital")), re.I):
            queries.append("This may be an asset, not an expense.")
        kind = plain(work.get("classification"))
        if kind and not re.match(r"yes\b", kind, re.I):
            queries.append(f"Classification: {kind}.")
        item["queries"], item["answer"] = queries, plain(work.get("answer"))
        item["open"] = bool(queries) and not item["answer"] and not item["exception"]
        item["proven"] = all(item["marks"][mark] is True for mark in ("invoice", "amount", "year", "company", "received")) and not item["open"] and not item["exception"]
        no_invoice = not seen and bool(queries)
        item["difference"] = -ledger if gap is None and no_invoice else gap
        item["result"] = ("query" if item["open"] else "none" if no_invoice else "period" if item["marks"]["year"] is False else "amount" if gap
                          else "ok" if item["proven"] else "other" if item["exception"] else "todo")
    return items


def _amount(value: Any) -> str:
    number = to_float(value, None)
    return "" if number is None else f"{number:,.2f}" if number >= 0 else f"({-number:,.2f})"


def occurrence_tests(item: dict, rate: float | None, company: Any = "", tax: str = "VAT") -> list[tuple[str, str, str, str]]:
    """Every test done on one item, in the words of occurrenceTests in wp-templates.js."""
    row, doc, work, cls = item["row"], item["doc"], item["work"], item["cls"]
    rate = rate or 0.0
    blank = "Does not apply, there is no invoice" if item["result"] == "none" else "Not tested yet"

    def starts(value: Any, word: str) -> bool:
        return re.match(rf"{word}\b", plain(value), re.I) is not None

    vat, period = plain(work.get("vatCorrect")), plain(work.get("period"))
    excl, shown = to_float(doc.get("excl"), None), to_float(doc.get("vat"), None)
    priced = excl is not None and shown is not None
    due, gap, marks = round((excl or 0.0) * rate + 1e-9, 2), item["gap"], item["marks"]
    recalculated = (f"Does not apply, {vat.lower()}" if _EXEMPT_VAT.search(vat) else blank if not rate or not priced
                    else "Agrees" if abs(shown - due) <= 0.02 else f"Differs by {abs(shown - due):,.2f}")
    return [
        ("In this financial year", plain(row.get("date")), plain(doc.get("date")),
         blank if marks["year"] is None else "Yes" if marks["year"] else f"No, it belongs to {period.lower()}" if period else "No, the date is outside the year"),
        (f"Amount excluding {tax}", _amount(row.get("excl")), f"{_amount(doc.get('portion'))} of the {_amount(excl)} on the invoice" if to_float(doc.get("portion"), None) is not None else _amount(excl),
         blank if gap is None else "Agrees" if abs(gap) <= 0.005 else f"Differs, the invoice is {abs(gap):,.2f} {'less' if gap < 0 else 'more'}"),
        (f"{tax} treated correctly", _amount(row.get("vat")) or f"The ledger line has no {tax}", _amount(shown), blank if item["result"] == "none" else _tax_treatment(item, rate, tax)),
        (f"Recalculate {tax}", f"{rate * 100:g}% of {_amount(excl)} is {due:,.2f}" if rate and excl is not None else "", _amount(shown), recalculated),
        ("Invoice casts", f"{_amount(excl)} plus {_amount(shown)} is {excl + shown:,.2f}" if priced else "", _amount(doc.get("incl")), plain(work.get("casts")) or blank),
        ("Capital in nature", plain(row.get("description")), plain(doc.get("description")),
         "No, it is an expense" if starts(work.get("capital"), "no") else "Yes, it may be an asset" if starts(work.get("capital"), "yes") else plain(work.get("capital")) or blank),
        ("In name of company", plain(company), "",
         "Yes, the invoice names the client" if starts(work.get("companyName"), "yes") else "No, the invoice names somebody else" if starts(work.get("companyName"), "no")
         else plain(work.get("companyName")) or blank),
        ("Classification correct", plain(cls.get("class") or cls.get("ref")), plain(doc.get("description")),
         "Yes, it is in the right account" if starts(work.get("classification"), "yes") else plain(work.get("classification")) or blank),
        ("Goods or services received", "", "" if starts(work.get("received"), "no") else plain(work.get("received")),
         "Not tested yet" if marks["received"] is None else "Yes" if marks["received"] else "No, nothing shows it"),
        ("Approved by the client", "", "" if starts(work.get("approvedBy"), "no") else plain(work.get("approvedBy")),
         "Not tested yet" if marks["approved"] is None else "Yes" if marks["approved"] else "No"),
    ]


def occurrence_papers(lead: dict, eng: dict, context: dict, section: dict | None = None) -> list[Paper]:
    listed = [row for row in context.get("workingPapers") or [] if isinstance(row, dict)]
    info = next((row for row in listed if row.get("key") == "occurrence"), None)
    if not info or not any(row.get("key") == "schedules" for row in listed):
        return []
    items = occurrence_items(lead, eng.get("yearEnd") or lead.get("yearEnd"), to_float(context.get("taxRate"), None), context.get("verifiedTax"))
    conclusion = plain(lead.get("occurrenceConclusion"))
    fields = lead.get("fields") if isinstance(lead.get("fields"), dict) else {}
    cover = {key[10:]: plain(value) for key, value in fields.items() if key.startswith("occ.cover.") and recorded(value)}
    live = bool(context.get("live"))
    if not items and not conclusion and not cover and not live:
        return []
    balance = to_float(lead.get("totalCy"), None)
    if balance is None:
        balance = sum(to_float(row.get("cy"), 0.0) for row in lead.get("accounts") or [] if isinstance(row, dict))
    chosen = sum(to_float(item["row"].get("excl"), 0.0) for item in items)
    unanswered = [item for item in items if item["open"]]
    codes = {str(row.get("code") or row.get("accountCode") or "").strip() for row in lead.get("accounts") or [] if isinstance(row, dict)}
    entries = sum(1 for line in eng.get("glLines") or [] if isinstance(line, dict) and str(line.get("accountCode") or "").strip() in codes)
    aliases = {str(lead.get("code") or "").strip(), str((section or {}).get("code") or "").strip()} - {""}
    designs = [row for row in eng.get("sampleDesigns") or [] if isinstance(row, dict) and str(row.get("section") or "").strip() in aliases]
    sampled = round(sum(to_float(row.get("eligibleTotal"), 0.0) or 0.0 for row in designs), 2)
    sampled_entries = sum(int((to_float(row.get("populationCount"), 0) or 0) - (to_float(row.get("excludedCount"), 0) or 0)) for row in designs)
    paper = Paper(ref=str(info.get("ref") or "750.40"), other_ref=str(info.get("internationalRef") or ""), name=str(info.get("name") or "Occurrence testing"),
                  purpose="Test that each expense chosen from the ledger really happened and belongs to this client, by agreeing it to an invoice that did not "
                          "come from the ledger and to something that shows the goods or services arrived.",
                  conclusion=conclusion, key="occurrence", blank=not items and not conclusion and not cover,
                  typed={"conclusion": Edit(lead.get("occurrenceConclusion"), ["lead", "occurrenceConclusion"])},
                  items={str(value) for item in items for value in (item["row"].get("sampleId"), item["row"].get("id"), item["exception"]) if value})
    outcomes = [(label, [item for item in items if item["result"] == key]) for key, label in OCCURRENCE_RESULTS]
    paper.result = "; ".join(f"{len(found)} {label[0].lower() + label[1:]}" for label, found in outcomes if found)
    paper.tables.append(Table("Population and coverage", [
        Column("What", width=26, span=5), Column("Entries", "count"), Column("Value", "money"), Column("Of the balance", "percent"), Column("What it is", width=60, span=20)], [
        ["Expenses in the ledger for these accounts", entries or None, balance, None, "Every entry on the accounts of this lead sheet"],
        *([["Sampled from", sampled_entries, sampled, None, "The accounts the sample was chosen from. The others are listed below, with the work that covers them"]] if sampled and abs(sampled - balance) > 0.005 else []),
        ["Chosen for testing", len(items), chosen, Formula(f"=IF({balance!r}=0,\"n/a\",{{Value}}/{balance!r})"),
         f"{chosen / sampled:.1%} of what was sampled" if sampled else ""],
        *[["   " + label, len(found), sum(to_float(item["row"].get("excl"), 0.0) for item in found), None, _RESULT_MEANS.get(label, "")] for label, found in outcomes if found]],
        note="How the items were chosen is in section 3 of the main sheet."))
    rate = to_float(context.get("taxRate"), None)
    company, tax = eng.get("clientName"), plain(eng.get("indirectTaxLabel")) or "VAT"
    tax = "VAT" if "vat" in tax.casefold() else tax
    body, tested, asked, used = [], [], [], set()
    labels = dict(OCCURRENCE_RESULTS)
    for number, item in enumerate(items, start=1):
        row, doc = item["row"], item["doc"]
        used.add(id(item["cls"]))
        tests = occurrence_tests(item, rate, company, tax)
        said = {test: result for test, _, _, result in tests}
        outcome = labels[item["result"]] + (f" ({item['exception']})" if item["exception"] else "")
        kept = _vouched(item["cls"], row)
        body.append([number, plain(item["cls"].get("class") or item["cls"].get("ref")), row.get("date"), row.get("glRef"), row.get("description"),
                     row.get("excl"), row.get("vat"), row.get("incl"),
                     kept(doc.get("date"), "doc", "date", "date"), kept(doc.get("invoiceNumber") or ("No invoice" if item["result"] == "none" else None), "doc", "invoiceNumber"),
                     *(kept(doc.get(name), "doc", name, kind) for name, kind in _DOC_KINDS[2:]), kept(document_share(doc), "doc", "portion", "money"),
                     Formula('=IF(COUNT({Ledger excl. tax},{Part for this entry})=2,ROUND({Part for this entry}-{Ledger excl. tax},2),"")') if item["result"] != "none" else Formula("=-{Ledger excl. tax}"),
                     kept(plain(item["work"].get("vatCorrect")) or said[f"{tax} treated correctly"], "work", "vatCorrect", "vat"), said[f"Recalculate {tax}"],
                     *(kept(said[test], "work", name, _WORK_KINDS[name]) for test, name in (("Invoice casts", "casts"), ("Capital in nature", "capital"), ("In name of company", "companyName"),
                                                                                             ("Classification correct", "classification"), ("In this financial year", "period"))),
                     kept(plain(item["work"].get("received")) or said["Goods or services received"], "work", "received"),
                     kept(plain(item["work"].get("approvedBy")) or said["Approved by the client"], "work", "approvedBy"),
                     kept(doc.get("evidenceRef") or "Not recorded", "doc", "evidenceRef", "evidence"), outcome,
                     "See the queries below" if item["queries"] else kept(item["answer"], "work", "answer")])
        for at, (test, file, document, result) in enumerate(tests):
            tested.append([number if not at else "", plain(row.get("glRef")) if not at else "", test, file or "-", document or "-", result])
        if item["queries"] or item["answer"]:
            sample = row.get("sampleId")
            asked.append([number, "\n".join(item["queries"]) or "Nothing", kept(item["answer"] or ("See the exception" if item["exception"] else "Not yet answered"), "work", "answer"),
                          Edit(item["exception"] or "-", ["lead", "testingRows", str(sample), "exceptionRef"], "exception", raw=item["exception"]) if sample else item["exception"] or "-"])
    if not items:
        paper.tables = [Table("Items tested", [Column("What to do first")], [["No items are chosen yet. Choose a sample, and each entry chosen from the ledger is listed here to be tested."]], spare=True)]
    if body:
        money = {"kind": "money", "width": 13, "total": True}
        paper.tables.append(Table("Items tested", [
            Column("No.", width=6), Column("Expense", width=20), Column("Date", width=11), Column("Ledger ref", width=15), Column("Description", width=24),
            Column("Ledger excl. tax", **money), Column("Ledger tax", **money), Column("Ledger incl. tax", **money),
            Column("Doc date", width=11), Column("Invoice number", width=13), Column("Supplier", width=20), Column("Doc description", width=22),
            Column("Doc excl. tax", **money), Column("Doc tax", **money), Column("Doc incl. tax", **money), Column("Part for this entry", **money), Column("Difference", **money),
            Column("Tax treated correctly", width=15), Column("Recalculate tax", width=15), Column("Invoice casts", width=14), Column("Capital in nature", width=14),
            Column("In name of company", width=15), Column("Classification correct", width=16),
            Column("In this financial year", width=16), Column("Goods or services received", width=26), Column("Approved by the client", width=20),
            Column("Evidence", width=22), Column("Result", width=26), Column("Notes", width=26)], body, total="Total",
            groups=[("GENERAL LEDGER", 8), ("SUPPORTING DOCUMENT", 8), ("", 1), ("WORK DONE", 6), ("MORE WORK DONE", 6)]))
        paper.tables.append(Table("What was tested on each item", [
            Column("No.", width=6), Column("Ledger ref", width=20), Column("Test", width=26, span=2), Column("What the ledger or the file says", width=60, span=4),
            Column("What the document says", width=60, span=4), Column("Result", width=60, span=16)], tested))
        paper.tables.append(Table("Queries and answers", [
            Column("No.", width=6), Column("What had to be asked", width=40, span=6), Column("What the client said, and what was done", width=50, span=8),
            Column("Exception", width=14, span=13)], asked) if asked else Table("Queries and answers", [Column("Result", span=8)], [["No item needed a query."]]))
    left = [cls for cls in (lead.get("classes") or [] if items or cover else []) if isinstance(cls, dict)
            and (cover.get(str(cls.get("ref"))) or id(cls) not in used and abs(to_float(cls.get("amountCy"), 0.0) or 0.0) > 0.005)]
    if left:
        paper.tables.append(Table("Accounts with no item chosen", [Column("Expense", width=30, span=5), Column("Current year", "money", total=True), Column("The work that covers it", width=60, span=22)],
                                  [[plain(cls.get("class") or cls.get("ref")), cls.get("amountCy"), Edit(cover.get(str(cls.get("ref"))) or "Not recorded", ["lead", "fields", f"occ.cover.{cls.get('ref')}"], raw=cover.get(str(cls.get("ref"))) or "")] for cls in left], total="Total"))
    return [paper]


# --- The fixed papers under 700, 720 and 750 ------------------------------------

_MONTHS = ("March", "April", "May", "June", "July", "August", "September", "October", "November", "December", "January", "February")
_VAT_PERIODS = ("March/April", "May/June", "July/August", "September/October", "November/December", "January/February")


def _months_for(year_end: Any) -> tuple:
    """The months of the financial year in order, from the month after year-end."""
    match = re.match(r"\d{4}[-/](\d{2})", str(year_end or ""))
    first = (int(match.group(1)) + 10) % 12 if match else 0  # _MONTHS starts in March.
    return _MONTHS[first:] + _MONTHS[:first]


def _tax_periods_for(year_end: Any) -> tuple:
    """The two-month tax periods in the order of the year, from the one that holds its first month."""
    first = _months_for(year_end)[0]
    at = next(at for at, period in enumerate(_VAT_PERIODS) if first in period.split("/"))
    return _VAT_PERIODS[at:] + _VAT_PERIODS[:at]


class _Fields:
    """The values typed on the fixed papers, noting which were printed so that none is lost."""

    def __init__(self, values: Any):
        self.values = values if isinstance(values, dict) else {}
        self.used: set[str] = set()

    def get(self, key: str) -> Any:
        self.used.add(key)
        value = self.values.get(key)
        return value if recorded(value) else None

    def left(self) -> dict:
        return {key: value for key, value in self.values.items() if key not in self.used and not key.startswith("occ.cover.") and recorded(value)}


def _months_table(accounts: list[dict], eng: dict) -> Table | None:
    end = _iso(str(eng.get("yearEnd") or "")[:10])
    lines = [line for line in eng.get("glLines") or [] if isinstance(line, dict)]
    if not end or not lines:
        return None
    keys = [divmod(end.year * 12 + end.month - 1 - back, 12) for back in range(11, -1, -1)]
    keys = [f"{year}-{month + 1:02d}" for year, month in keys]
    held: dict[str, dict[str, float]] = {str(row.get("code") or row.get("accountCode") or "").strip(): {} for row in accounts}
    for line in lines:
        months = held.get(str(line.get("accountCode") or "").strip())
        if months is None:
            continue
        key = str(line.get("date") or "")[:7]
        months[key] = months.get(key, 0.0) + (to_float(line.get("debit"), 0.0) or 0.0) - (to_float(line.get("credit"), 0.0) or 0.0)
    names = ("Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec")
    rows = []
    for row in accounts:
        code = str(row.get("code") or row.get("accountCode") or "").strip()
        months = held.get(code, {})
        rows.append([code, row.get("name") or row.get("accountName"), *[round(months[key], 2) if key in months else "-" for key in keys], sum(key in months for key in keys)])
    return Table("MONTH BY MONTH, FROM THE LEDGER", [Column("Account", width=12), Column("Name", width=26),
                 *[Column(names[int(key[5:]) - 1], "money", width=11.5) for key in keys], Column("Months with an entry", "count", width=10)], rows)


_LEAD = ["lead"]
_FIELD = ["lead", "fields"]


def _by_period(fields: _Fields, prefix: str, periods: tuple, names: tuple) -> list[list]:
    return [[period, *(Edit(fields.get(f"{prefix}.{period}.{name}"), [*_FIELD, f"{prefix}.{period}.{name}"], "text" if name in {"note", "tick"} else "money") for name in names)]
            for period in periods]


def _ledger_totals(eng: dict) -> dict[str, tuple[float, int]]:
    """What the imported ledger holds for each account, and in how many lines."""
    held: dict[str, tuple[float, int]] = {}
    for line in eng.get("glLines") or []:
        if isinstance(line, dict):
            code = str(line.get("accountCode") or "").strip()
            total, count = held.get(code, (0.0, 0))
            held[code] = (total + (to_float(line.get("debit"), 0.0) or 0.0) - (to_float(line.get("credit"), 0.0) or 0.0), count + 1)
    return {code: (round(total, 2), count) for code, (total, count) in held.items()}


PLANNED_WORK = "WHERE EACH PROCEDURE IS DONE"


def fixed_papers(code: str, lead: dict, eng: dict, context: dict, section: dict | None = None) -> list[Paper]:
    """Work kept directly on the 700, 720 and 750 lead sheets rather than in a schedule."""
    listed = {str(item.get("key")): item for item in context.get("workingPapers") or [] if isinstance(item, dict)}
    live = bool(context.get("live"))
    fields = _Fields(lead.get("fields"))
    months = _months_for(eng.get("yearEnd") or lead.get("yearEnd"))
    accounts = [row for row in lead.get("accounts") or [] if isinstance(row, dict)]
    papers: list[Paper] = []

    def paper(keys, fallback: str, purpose: str, tables: list, details: list | None = None, **extra) -> None:
        """A paper with nothing recorded is made for the screen alone, and only where the section has such a paper."""
        tables = [table for table in tables if table and (live or not table.spare)]
        details = [pair for pair in details or [] if live or recorded(pair[1])]
        key = next((key for key in ([keys] if isinstance(keys, str) else keys) if key in listed), "")
        spot = f"concl.{key or keys}"
        concluded = fields.get(spot)
        filled = any(not table.spare for table in tables) or any(recorded(pair[1]) for pair in details) or bool(concluded)
        if not filled and not (key and (tables or details)):
            return
        info = listed.get(key, {})
        papers.append(Paper(ref=str(info.get("ref") or f"{code} {fallback}"), other_ref=str(info.get("internationalRef") or ""),
                            name=str(info.get("name") or fallback), purpose=purpose, tables=tables, details=details,
                            needs_conclusion=False, key=key, blank=not filled, conclusion=plain(concluded),
                            typed={"conclusion": Edit(concluded, [*_FIELD, spot], raw=concluded)} if key else {}, **extra))

    def number_of(row: dict) -> str:
        return str(row.get("code") or row.get("accountCode") or "").strip()

    def field_cell(key: str, kind: str = "text") -> Edit:
        return Edit(fields.get(key), [*_FIELD, key], kind)

    procedures = [row for row in lead.get("procedures") or [] if isinstance(row, dict)]
    labels = context.get("assertionLabels") if isinstance(context.get("assertionLabels"), dict) else {}
    section = section or {}
    planned = [] if procedures or "procedures" not in listed else [row for row in section.get("procedures") or [] if isinstance(row, dict)]
    aliases = section_aliases(section, context) if section else set()
    risks = [row for row in (eng.get("planning") or {}).get("risks") or []
             if isinstance(row, dict) and "procedures" in listed and belongs(row.get("section"), aliases) and recorded(row.get("description"))]
    paper("procedures", "Procedures and risk", "Plan the work on this section and record where each procedure was done.", [
        Table("RISKS THIS WORK ANSWERS", [Column("Rating", width=9), Column("Risk", width=39, span=2), Column("Response", width=61, span=3), Column("Assertion", width=35, span=2)],
              [[plain(row.get("rating")), plain(row.get("description")), plain(row.get("response")) or "None recorded",
                labels.get(row.get("assertion")) or humanize(row.get("assertion"))] for row in risks]) if risks else None,
        # The paper each one points to becomes a link once every sheet has its name.
        Table(PLANNED_WORK, [Column("Ref", width=9), Column("Procedure", width=78), Column("Assertion", width=22), Column("Working paper", width=22), Column("Status", width=13)],
              [[row.get("ref") or row.get("id"), plain(row.get("description") or row.get("title") or row.get("text")), assertion_name(row, labels),
                plain(row.get("schedule")), plain(row.get("status")) or "Planned"] for row in planned],
              note="What was done and found on each one is in section 4 of the lead sheet.") if planned else None,
        Table("PROCEDURES", [Column("Ref", width=9), Column("Working paper", width=20), Column("Procedure", width=70), Column("Status", width=13),
                             Column("Evidence", width=16)],
              [[row.get("ref"), row.get("sheet"), row.get("text") or row.get("description"),
                Edit(row.get("status") or "Planned", ["lead", "procedures", at, "status"], "choice", options="leadStatus"), Edit(row.get("evidenceRef"), ["lead", "procedures", at, "evidenceRef"], "evidence")]
               for at, row in enumerate(procedures)]) if procedures else None,
    ], [(label, Edit(plain(lead.get(key)), [*_LEAD, key])) for label, key in (("Procedure", "procedure"), ("Audit risk", "risk"), ("Assertions", "assertions"),
                                                          ("Rounding note", "roundingNote"))
        if not planned or recorded(lead.get(key))])

    classes = [row for row in lead.get("classes") or [] if isinstance(row, dict)]
    disclosed = any(recorded(row.get("disclosure")) for row in classes)
    paper("disclosure", "Disclosure", "Agree the classes of expense to the financial statements.", [
        Table("DISCLOSURE BY CLASS", [Column("Schedule"), Column("Class", width=30), Column("Current year", "money", total=True),
                                      Column("Prior year", "money", total=True), Column("Disclosure", width=36)],
              [[row.get("ref"), row.get("class") or row.get("name"), row.get("amountCy"), row.get("amountPy"),
                Edit(row.get("disclosure"), ["lead", "classes", {"ref": row.get("ref")}, "disclosure"])] for row in classes],
              total="Total", spare=not disclosed) if classes else None])

    comments = lead.get("commentary") if isinstance(lead.get("commentary"), dict) else {}
    if accounts:
        pm = to_float((eng.get("materiality") or {}).get("pm"), None)
        body = []
        for row in accounts:
            cy, py = to_float(row.get("cy"), 0.0), to_float(row.get("py"), 0.0)
            number = number_of(row)
            body.append([number, row.get("name") or row.get("accountName"), cy, py, Formula("={Current year}-{Prior year}"),
                         Formula('=IF({Prior year}=0,"n/a",({Current year}-{Prior year})/{Prior year})'),
                         "PM not set" if not pm else "Yes" if abs(cy - py) > pm else "No", Edit(comments.get(number), ["lead", "commentary", number])])
        paper("analytical", "Analytical review", "Compare each account with last year and explain movements above performance materiality.", [
            Table("CURRENT AGAINST PRIOR YEAR", [
                Column("Account", width=12), Column("Name", width=28), Column("Current year", "money", total=True), Column("Prior year", "money", total=True),
                Column("Movement", "money", total=True), Column("Movement %", "percent"), Column("Above PM", width=11), Column("Explanation", width=44),
            ], body, total="Total", note="Movements above performance materiality with no explanation are open.", spare=not recorded(comments))])

    charges = [row for row in lead.get("intercompany") or [] if isinstance(row, dict)]
    paper("intercompany", "Intercompany charges", "Agree each charge to the agreement and to the counterparty's income.", [
        Table("INTERCOMPANY CHARGES", [
            Column("Counterparty", width=24), Column("Account", width=12), Column("Charge", "money", total=True), Column("Agreement", width=20),
            Column("Counterparty income", "money", total=True), Column("Agrees", width=11), Column("Arm's length", width=22), Column("Status", width=12),
        ], [[row.get("counterparty"), row.get("account"), row.get("charge"),
             *(Edit(row.get(key), ["lead", "intercompany", at, key], "choice" if choice else kind, options=choice)
               for key, kind, choice in (("agreement", "text", ""), ("income", "money", ""), ("agrees", "text", "yesNo"), ("armLength", "text", ""))), row.get("status")]
            for at, row in enumerate(charges)],
            total="Total") if charges else None])

    held = lead.get("cutoffByAccount") if isinstance(lead.get("cutoffByAccount"), dict) else {}
    cutoff_table = Table("CUT-OFF BY ACCOUNT", [
        Column("Account", width=12), Column("Name", width=28), Column("Lines tested", "count"), Column("Earliest date", width=13),
        Column("Latest date", width=13), Column("Dated after year end", "count"), Column("Finding", width=40)],
        [[number_of(row), row.get("name") or row.get("accountName"),
          *(Edit((held.get(number_of(row)) or {}).get(key), ["lead", "cutoffByAccount", number_of(row), key], kind)
            for key, kind in (("linesTested", "count"), ("earliestDate", "date"), ("latestDate", "date"), ("afterYeCount", "count"), ("finding", "text")))]
         for row in accounts], spare=not recorded(held)) if accounts else None
    months_note = fields.get("cmp.months")
    typed = any(recorded(row.get("ledger")) for row in accounts)
    totals = _ledger_totals(eng) if accounts else {}
    body = []
    for at, row in enumerate(accounts):
        number = number_of(row)
        total, count = totals.get(number, (None, None))
        said = plain(row.get("status"))
        body.append([number, row.get("name") or row.get("accountName"), row.get("unadjusted") if row.get("unadjusted") not in (None, "") else row.get("cy"), row.get("py"),
                     Edit(row.get("ledger") if recorded(row.get("ledger")) else total, ["lead", "accounts", {"code": number} if row.get("code") else at, "ledger"], "money", raw=row.get("ledger") if recorded(row.get("ledger")) else ""),
                     count, Formula('=IF(COUNT({Ledger total})=0,"",ROUND({Trial balance}-{Ledger total},2))'), said])
    ledger_table = Table("POPULATION TIED TO THE TRIAL BALANCE, ACCOUNT BY ACCOUNT", [
        Column("Account", width=12), Column("Name", width=28), Column("Trial balance", "money", total=True), Column("Prior year", "money", total=True), Column("Ledger total", "money", total=True),
        Column("Ledger lines", "count"), Column("Difference", "money", total=True), Column("Status", width=14),
    ], body, total="Total", spare=not (typed or months_note)) if accounts else None
    months_table = _months_table(accounts, eng)
    if months_table:
        months_table.spare = not (typed or months_note)
    noted = [("What the months show", field_cell("cmp.months"))] if months_table or months_note else []
    purpose = "Tie the ledger population to the trial balance, and test that entries are in the right period."
    if "cutoff" in listed:
        paper("completeness", "Completeness", "Show that the expenses are complete: each account agrees to the ledger, and a cost that comes every month is there every month.",
              [ledger_table, months_table], noted)
        paper("cutoff", "Cut-off", "Test that entries around the year end are in the right period: the last entries of the year, and the first invoices after it.",
              [cutoff_table, *_cutoff_entries(lead, live)], shape=_cutoff_entry_columns() if accounts else [])
    else:
        paper("completeness", "Completeness and cut-off", purpose, [ledger_table, months_table, cutoff_table, *(_cutoff_entries(lead, live) if accounts else [])], noted,
              shape=_cutoff_entry_columns() if accounts else [])

    matters = [row for row in lead.get("matters") or [] if isinstance(row, dict)]
    matter_rows, filled = _typed_rows(lead.get("matters") or [], ["lead", "matters"], ("matter", "amount", "why", "to", "status"), ("text", "money", "text", "text", "matterStatus"), live, ("status",))
    matters_table = Table("MATTERS CARRIED FORWARD", [
        Column("Matter", width=34), Column("Amount", "money", total=True), Column("Why it is carried", width=30), Column("Carried to", width=20),
        Column("Status", width=12)], matter_rows, total="Total" if filled else "", spare=not filled) if matters or live else None
    modules = [[label, *(field_cell(f"jnl.{key}.{name}", kind) for name, kind in (("lines", "count"), ("value", "money"), ("treatment", "text")))]
               for label, key in (("General ledger journals", "gl"), ("Sub-ledger postings", "sub"))]
    agreed = [[label, *(field_cell(f"jnl.pres.{key}.{name}") for name in ("agreedTo", "ref", "status"))] for label, key in (
        ("Lead sheet total to the statement of comprehensive income", "lead"), ("Class totals to the note", "classes"),
        ("Related-party charges to the related-party note", "rp"))]
    paper("journals", "Journals and related parties", "Identify the journals in the population and carry matters forward.", [
        Table("JOURNALS IN THE POPULATION", [Column("Module", width=28), Column("Lines", "count"), Column("Value excl. tax", "money"),
                                             Column("Treatment", width=44)], modules, spare=not any(recorded(row[1:]) for row in modules)),
        matters_table,
        Table("PRESENTATION", [Column("Matter", width=44), Column("Agreed to", width=24), Column("Reference", width=18), Column("Status", width=14)],
              agreed, spare=not any(recorded(row[1:]) for row in agreed))])

    findings = []
    for cls in classes:
        for row in cls.get("rows") or []:
            answer = plain((row.get("work") or {}).get("classification")) if isinstance(row, dict) else ""
            if answer and answer.casefold() != "yes":
                findings.append([cls.get("ref"), row.get("date"), row.get("description"), row.get("excl"), answer, field_cell(f"pres.cleared.{row.get('id')}")])
    paper("presentation", "Presentation and disclosure", "Follow up classification findings from the vouching schedules.", [
        Table("CLASSIFICATION FINDINGS", [Column("Schedule", width=14), Column("Date", width=12), Column("Description", width=30),
                                          Column("Amount", "money", total=True), Column("Finding", width=24), Column("Cleared", width=20)],
              findings, total="Total") if findings else Table("CLASSIFICATION FINDINGS", [Column("Result")], [["No classification finding is recorded on the items tested."]],
                                                  spare="presentation" not in listed or not any(isinstance(row, dict) and recorded((row.get("work") or {}).get("classification")) for cls in classes for row in cls.get("rows") or []))])

    revenue = to_float(lead.get("totalCy"), None)
    if revenue is None:
        revenue = sum(to_float(row.get("cy"), 0.0) for row in accounts)

    def against_lead_sheet(rows: list[list], *columns) -> list | None:
        """Agree a total to the lead sheet, which may show revenue as a credit."""
        if not any(recorded(row[1:]) for row in rows):
            return None
        found = sum(to_float(bare(row[column]), 0.0) for row in rows for column in columns)
        return [("Revenue per lead sheet", abs(revenue)), ("Total below", round(found, 2)), ("Difference", round(abs(revenue) - found, 2))]

    def filled_in(rows: list[list]) -> bool:
        return any(recorded(row[1:]) for row in rows)

    sales = _by_period(fields, "sa", months, ("cy", "py", "note"))
    journals = [field_cell("sa.journals.cy", "money"), field_cell("sa.journals.py", "money")]
    if recorded(journals) or live:
        sales.append(["Journals", *journals, None] if recorded(journals) else EntryRow(["Journals", *journals, None]))
    if code == "700" or filled_in(sales):
        paper("sales_analysis", "Sales analysis", "Compare monthly sales with last year, explain movements and agree the total to the lead sheet.", [
            Table("SALES BY MONTH", [Column("Month", width=16), Column("Current year", "money", total=True), Column("Prior year", "money", total=True),
                                     Column("Movement", "money", total=True), Column("Movement %", "percent"), Column("Explanation", width=46)],
                  [type(row)([row[0], row[1], row[2], Formula("={Current year}-{Prior year}"),
                    Formula('=IF(N({Prior year})=0,"n/a",({Current year}-{Prior year})/{Prior year})'), row[3]]) for row in sales],
                  total="Total", totals={"Movement %": Formula('=IF(N({Prior year})=0,"n/a",({Current year}-{Prior year})/{Prior year})')}, spare=not filled_in(sales))], against_lead_sheet(sales, 1))
    margin = _by_period(fields, "gp", months, ("turnover", "cost", "note"))
    journals = [field_cell("gp.journals.turnover", "money"), field_cell("gp.journals.cost", "money"), field_cell("gp.journals.note")]
    if recorded(journals) or live:
        margin.append(["Journals", *journals] if recorded(journals) else EntryRow(["Journals", *journals]))
    paper("gross_profit", "Gross profit analysis", "Recalculate the gross margin by month and investigate unusual months.", [
        Table("GROSS PROFIT BY MONTH", [Column("Month", width=16), Column("Turnover", "money", total=True), Column("Cost of sales", "money", total=True),
                                        Column("Gross profit", "money", total=True), Column("Margin", "percent"), Column("Comment", width=46)],
              [type(row)([row[0], row[1], row[2], Formula("={Turnover}-{Cost of sales}"), None if row[0] == "Journals" else
                Formula('=IF(N({Turnover})=0,"n/a",({Turnover}-{Cost of sales})/ABS({Turnover}))'), row[3]]) for row in margin],
              total="Total", totals={"Margin": Formula('=IF({Turnover}=0,"n/a",({Turnover}-{Cost of sales})/ABS({Turnover}))')}, spare=not filled_in(margin))], against_lead_sheet(margin, 1))
    for kind, word in (("invoice", "Sales invoice"), ("credit", "Credit note")):
        key = f"{kind}_sequence"
        details = [(label, field_cell(f"seq.{key}.{name}", cell)) for label, name, cell in (
            ("First number", "startNo", "text"), ("First date", "startDate", "date"), ("Last number", "endNo", "text"), ("Last date", "endDate", "date"), ("Number issued", "count", "text"))]
        paper(key, f"{word} sequence", f"Test that every {word.lower()} number is accounted for.", _sequence_tables(lead, (kind,), _LEAD, live and key in listed), details)
        paper(f"{kind}_cutoff", f"{word} cut-off", f"Test that {word.lower()}s around the year end are in the right period.",
              _cutoff_tables(lead, (kind,), _LEAD, live and f"{kind}_cutoff" in listed))
    if code == "700":  # Elsewhere captured documents print with the sample on the section's own paper.
        papers += _sales_testing(code, lead, eng, fields, listed, live, context.get("salesTests"))
    vat = _by_period(fields, "vat", _tax_periods_for(eng.get("yearEnd") or lead.get("yearEnd")), ("sales", "exempt", "outputVat", "tick"))
    declared = None
    if filled_in(vat):
        total = sum(to_float(bare(row[column]), 0.0) for row in vat for column in (1, 2))
        items = sum(to_float(row.get("amount"), 0.0) for row in lead.get("turnoverReconItems") or [] if isinstance(row, dict))
        declared = [("Revenue per lead sheet", abs(revenue)), ("Total declared", round(total, 2)), ("Declared more or (less)", round(total - abs(revenue), 2)),
                    ("Explained by the items below", round(items, 2)), ("Left to explain", round(total - abs(revenue) - items, 2))]
    paper("turnover_recon", "Turnover reconciliation", "Reconcile sales declared for indirect tax to revenue in the financial statements.", [
        Table("SALES DECLARED BY PERIOD", [Column("Period", width=22), Column("Sales", "money", total=True), Column("Exempt", "money", total=True),
                                           Column("Output tax", "money", total=True), Column("Total sales", "money", total=True), Column("Tax return", width=24)],
              [[row[0], row[1], row[2], row[3], Formula("=N({Sales})+N({Exempt})"), row[4]] for row in vat], total="Total declared", spare=not filled_in(vat)),
        *_turnover_table(lead, _LEAD, live and "turnover_recon" in listed)], declared)

    rest, tables = _pairs(fields.left())
    paper("", "Other recorded entries", "Entries on this section that belong to no standard paper.", tables, rest)
    return papers


def _sales_paper(sample: dict) -> str:
    """Which of the two sales tests a chosen item belongs to, by the rule of wpTestingRouteSamples in app.js."""
    by_paper = {"700.70": "invoice", "700.75": "credit"}.get(plain(sample.get("paper")))
    by_document = {"invoice": "invoice", "credit_note": "credit"}.get(plain(sample.get("docType")).lower())
    hint = " ".join(plain(sample.get(key)) for key in ("sampleId", "reference", "stratum")).strip()
    if plain(sample.get("paper")) and not by_paper or plain(sample.get("docType")) and not by_document or by_paper and by_document and by_paper != by_document:
        return ""
    return by_paper or by_document or ("credit" if re.search(r"credit|\bCN\b", hint, re.I) else "invoice" if hint else "")


_ANSWERS = {"Y": "Yes", "N": "NO", "N/A": "Does not apply"}


def _sales_table(rows: list[dict], kind: str, tests: list) -> Table | None:
    """Each sale or credit note chosen: its ledger entry, its document, and every test under its own name."""
    if not rows:
        return None
    credit = kind == "credit"
    named = [(str(key), str(words).replace("{tax}", "tax")) for key, words in tests]
    # Answers kept under the audit programme's own numbers, from before the tests had names.
    numbered = sorted({key for row in rows for key, value in (row.get("ticks") or {}).items() if recorded(value)} - {key for key, _ in named}, key=lambda key: (len(key), key))
    tests = [*named, *((key, f"Audit programme {key}") for key in numbered)]
    more = (("origInvoiceNo", "Invoice credited", 14, "text"), ("origInvoiceDate", "Original invoice date", 12, "date"), ("reason", "Reason for the credit", 26, "text")) if credit else (
        ("deliveryNo", "Delivery note number", 15, "text"), ("deliveryDate", "Delivery date", 12, "date"), ("orderNo", "Order or contract", 15, "text"))
    columns = [
        Column("Item", width=13), Column("Ledger date", width=11), Column("Ledger reference", width=20), Column("Description", width=28), Column("Ledger amount", "money", width=14, total=True),
        Column("Credit note number" if credit else "Invoice number", width=14), Column("Document date", width=11), Column("Customer", width=22), Column("Excl. tax", "money", width=14, total=True),
        Column("Tax", "money", width=13, total=True), Column("Incl. tax", "money", width=14, total=True), Column("Difference", "money", width=12, total=True),
        *(Column(label, width=width) for _, label, width, _ in more), Column("Evidence", width=22), Column("Document checked", "tick", width=13),
        *(Column(words, width=13) for _, words in tests), Column("Result", width=11), Column("Exception", width=11), Column("What was checked and found", width=44),
    ]
    body = []
    for row in rows:
        own, doc = ["lead", "testingRows", row["_key"]], row["doc"]
        ticks = row.get("ticks") if isinstance(row.get("ticks"), dict) else {}

        def held(name: str, cell: str = "text", *, value: Any = None) -> Edit:
            return Edit(doc.get(name) if value is None else value, [*own, "doc", name], cell)
        agreed = 0 in _supporting_documents(row, [doc], {})
        extra = _leftover(doc, {"id", "docType", "docDate", "date", "docNumber", "counterparty", "excl", "vat", "incl", "evidenceRef", *(name for name, *_ in more)})
        rest = _leftover(row, {"id", "sampleId", "reference", "date", "description", "sourceRef", "ledgerAmount", "amount", "doc", "evidenceRef", "ticks", "result", "exceptionRef", "notes", "section", "paper", "_key"})
        body.append([
            row["sampleId"], row.get("date"), row.get("reference") or row.get("sourceRef"), row.get("description"), to_float(row.get("ledgerAmount"), None),
            held("docNumber"), held("date", "date", value=doc.get("docDate") or None), held("counterparty"), held("excl", "money"), held("vat", "money"), held("incl", "money"),
            Formula('=IF(COUNT({Ledger amount},{Excl. tax})=2,ROUND({Ledger amount}-{Excl. tax},2),"")'),
            *(held(name, cell) for name, _, _, cell in more), held("evidenceRef", "evidence", value=doc.get("evidenceRef") or row.get("evidenceRef")), Tick(document_tick(doc["docType"])) if agreed else "",
            *(Edit(_ANSWERS.get(plain(ticks.get(key)), plain(ticks.get(key)) or "Not tested"), [*own, "ticks", key], "choice", options="answer", raw=plain(ticks.get(key))) for key, _ in tests),
            Edit(row.get("result"), [*own, "result"], "choice", options="testResult", raw=plain(row.get("result"))), Edit(row.get("exceptionRef"), [*own, "exceptionRef"], "exception"),
            Edit("; ".join(filter(None, (plain(row.get("notes")), extra, rest))), [*own, "notes"], raw=plain(row.get("notes"))),
        ])
    return Table("ITEMS TESTED", columns, body, total="Total tested", groups=[("GENERAL LEDGER", 5), ("SUPPORTING DOCUMENT", 12), ("WORK DONE", len(tests) + 3)])


def _sales_testing(code: str, lead: dict, eng: dict, fields: _Fields, listed: dict, live: bool = False, tests: dict | None = None) -> list[Paper]:
    captured = lead.get("testingRows") if isinstance(lead.get("testingRows"), dict) else {}
    samples = {str(row.get("sampleId") or row.get("reference") or ""): row for row in eng.get("samples") or [] if isinstance(row, dict)}
    papers = []
    for kind, ref, word in (("invoice", "700.70", "Sales invoice"), ("credit", "700.75", "Credit note")):
        key = f"{kind}_testing"
        rows = []
        chosen = {name: {"paper": ref} for name, row in samples.items() if live and name and plain(row.get("section")) == code and _sales_paper(row) == kind and name not in captured}
        for sample_id, row in {**captured, **chosen}.items():
            if not isinstance(row, dict) or (plain(row.get("paper")) or "700.70") != ref:
                continue
            sample = samples.get(str(sample_id), {})
            document = {**(row.get("doc") if isinstance(row.get("doc"), dict) else {}), "docType": f"{word}"}
            rows.append({"date": sample.get("date"), "description": sample.get("description"), "sourceRef": sample.get("sourceRow"), "ledgerAmount": sample.get("amount"),
                         "reference": sample.get("reference"), **{name: value for name, value in row.items() if name != "alternativeProcedure"}, "sampleId": sample_id, "doc": document, "_key": str(sample_id)})
        details = [(label, Edit(fields.get(f"tst.{key}.{name}"), [*_FIELD, f"tst.{key}.{name}"])) for label, name in (
            ("First number", "first"), ("Last number", "last"), ("Number for the year", "count"), ("Most material items", "material"),
            ("Basis for systematic sample", "basis"), ("Systematic sample size", "sample"), ("Test every nth", "nth"))]
        filled = any(recorded(pair[1]) for pair in details) or any(row["_key"] in captured for row in rows)
        concluded = fields.get(f"concl.{key}")
        filled = filled or bool(concluded)
        table = _sales_table(rows, kind, (tests or {}).get(kind) or [])
        if filled or live and key in listed:
            info = listed.get(key) or {}
            papers.append(Paper(ref=str(info.get("ref") or ref), other_ref=str(info.get("internationalRef") or ""), name=str(info.get("name") or f"{word} testing"),
                                purpose=f"Agree the selected {word.lower()}s to documents obtained separately from the ledger.",
                                tables=[table] if table else [], details=details if live else [pair for pair in details if recorded(pair[1])], needs_conclusion=False,
                                key=key, blank=not filled, conclusion=plain(concluded), typed={"conclusion": Edit(concluded, [*_FIELD, f"concl.{key}"], raw=concluded)}))
    return papers


# --- All papers for a section, and how each is written ----------------------------

def section_papers(eng: dict, section: dict, context: dict) -> tuple[list[Paper], list[str]]:
    """Every paper with something recorded on it, and the references of those left blank."""
    lead = section.get("leadSheet") if isinstance(section.get("leadSheet"), dict) else {}
    known = context.get("schedules") if isinstance(context.get("schedules"), dict) else {}
    live = bool(context.get("live"))
    papers, blank = [], []
    saved = section_schedules(section)
    for key, schedule in ({**{key: {} for key in known}, **saved} if live else saved).items():
        info = known.get(key) if isinstance(known.get(key), dict) else {}
        if is_empty(schedule):
            if key in saved:
                blank.append(str(info.get("ref") or schedule.get("ref") or key))
            if not live:
                continue
        papers.append(catalogue_paper(key, schedule, info, live))
        papers[-1].blank = is_empty(schedule)
    code = str(section.get("code") or "").strip()
    papers += fixed_papers(code, lead, eng, context, section)
    papers += occurrence_papers(lead, eng, context, section)
    papers += vouching_papers(lead, eng, context)
    papers.sort(key=lambda paper: [int(part) if part.isdigit() else part for part in re.split(r"(\d+)", paper.ref)])
    listed = {paper.ref for paper in papers if not paper.blank}
    blank += [str(ref) for ref in context.get("catalogueRefs") or [] if ref not in listed]
    for paper in papers:
        paper.exceptions = [row for row in eng.get("exceptions") or [] if isinstance(row, dict)
                            and ({str(row.get("sourceRef")), str(row.get("sampleId")), str(row.get("id"))} & paper.items or any(re.search(rf"(?<![\w.]){re.escape(paper.ref)}(?![\w.])", plain(row.get(name)))
                                    for name in ("paper", "section", "sourceRef")))]
    return papers, sorted(set(blank) - listed)


def _fit(columns: list[Column], width: int) -> list[Column]:
    """Make a table as wide as its sheet: give spare columns to its text columns, or take them back."""
    if not columns:
        return columns
    while sum(column.span for column in columns) > width and max(column.span for column in columns) > 1:
        max(columns, key=lambda column: column.span).span -= 1
    spare = width - sum(column.span for column in columns)
    texts = sorted((column for column in columns if column.kind == "text"), key=lambda column: -column.width) or columns[-1:]
    for index in range(max(0, spare)):
        texts[index % len(texts)].span += 1
    return columns


def render(wb, paper: Paper, header: list[tuple[str, Any]], title: str, main_sheet: str, exception_rows, warnings: list[str]) -> None:
    """Write one paper to its own sheet."""
    ws = wb.create_sheet(paper.sheet)
    live = getattr(wb, "live", None)
    if live is not None:
        live.keys[paper.sheet] = paper.key
        if paper.blank:
            live.blank.add(paper.sheet)

    def typed(name: str, words: Any) -> Any:
        """What the paper shows, typed where it is kept."""
        spot = paper.typed.get(name)
        return Edit(words, spot.path, spot.kind, raw=plain(spot.raw)) if spot else words
    # An empty table never sets the layout, or the sheet would be laid out differently in Excel.
    shaping = [table for table in paper.tables if not table.spare] or paper.tables[:1]
    widest = max([*(table.columns for table in shaping), paper.shape], key=len)
    paper.tables = [table for table in paper.tables if not table.spare or len(table.columns) <= max(8, len(widest))]
    widths = [column.width / column.span for column in _fit(widest, 8) for _ in range(column.span)] or [16.0] * 8
    widths[0] = max(widths[0], 16)
    if len(widest) < 12:  # Fill an A4 page across, so short tables don't print in one corner.
        scale = max(1.0, 135 / sum(widths))
        widths = [width * scale for width in widths]
    sheet = PaperSheet(ws, widths, paper.ref)
    sheet.title(title, f"{paper.ref} — {paper.name}")
    sheet.pairs(header, across=3 if len(widths) >= 9 else 2)
    for text in warnings:
        sheet.note(text, warn=True)
    sheet.gap()
    sheet.banner("PURPOSE AND SOURCE")
    items = [("Purpose", typed("purpose", paper.purpose or paper.work or f"Record the work done on {paper.name.lower()}."))]
    if paper.work and paper.purpose:
        items.append(("Work required", paper.work))
    items += [("Documents needed", paper.source)] if paper.source else []

    def listed(pairs: list) -> None:
        """Label and value rows. One with nothing in it is on the screen alone, to be typed on."""
        for label, value in pairs:
            sheet.spare = not recorded(value)
            if (live is not None and isinstance(value, Edit)) or not sheet.spare:
                sheet.pairs([(label, value)])
        sheet.spare = False
    sheet.pairs(items)
    listed([("Evidence", typed("evidence", paper.evidence))])
    sheet.pairs([*([("Standards", paper.standards)] if paper.standards else []), ("Lead sheet", Link(f"See {main_sheet}", main_sheet))])
    filled = [pair for pair in paper.details if recorded(pair[1])]
    if filled or live is not None and paper.details:
        sheet.spare = not filled
        sheet.gap()
        sheet.banner("RECORDED ON THIS PAPER")
        listed(paper.details)
    for table in paper.tables:
        if table.spare and live is None:
            continue
        sheet.spare = table.spare
        sheet.gap()
        sheet.banner(table.title.upper())
        if table.groups and len(table.columns) == len(widths):
            sheet.groups(table.groups)
        sheet.table(_fit(table.columns, len(widths)), table.rows, total=table.total, totals=table.totals)
        if table.note:
            sheet.note(table.note)
        sheet.spare = False
    if paper.result or paper.findings or paper.metrics:
        sheet.gap()
        sheet.banner("RESULT")
        if paper.result:
            sheet.pairs([("Calculated result", paper.result)])
        for number, finding in enumerate(paper.findings, start=1):
            sheet.pairs([(f"Finding {number}", finding)])
        if paper.metrics:
            sheet.pairs(paper.metrics, across=2)
    if paper.exceptions:
        sheet.gap()
        sheet.banner("EXCEPTIONS RAISED FROM THIS PAPER")
        columns, rows = exception_rows(paper.exceptions)
        _fit(columns, len(widths))
        while (short := columns[-1]).span < len(widths) and sum(widths[-short.span:]) < 30 and max(column.span for column in columns[:-1]) > 1:
            max(columns[:-1], key=lambda column: column.span).span -= 1  # The last columns of a wide sheet can be narrow.
            short.span += 1
        sheet.table(columns, rows)
    sheet.gap()
    sheet.banner("CONCLUSION")
    listed([("Notes", typed("notes", paper.notes))] if paper.notes or "notes" in paper.typed else [])
    if paper.conclusion or paper.needs_conclusion:
        sheet.pairs([("Conclusion", typed("conclusion", paper.conclusion or "No conclusion recorded on this paper."))])
    else:
        sheet.pairs([("Conclusion", Link("Concluded on the lead sheet", main_sheet))])
        listed([("On this sheet", typed("conclusion", ""))] if "conclusion" in paper.typed else [])
