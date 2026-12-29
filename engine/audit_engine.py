"""
External Auditor Framework Engine v2 — Local Engagement, Two-Way Sync & Append-Only AI Work History Manager
Local-first, cross-platform audit workspace engine.
Never deletes records or files; preserves originals and appends to history.
"""
from __future__ import annotations
import argparse
import calendar
from contextlib import contextmanager
import copy
import csv
from decimal import Decimal, InvalidOperation
import hashlib
import io
import json
import sys
import tempfile
import unicodedata
if sys.platform == "win32":
    import msvcrt
else:
    import fcntl
import os
import random
import time
import re
import shutil
import uuid
import zipfile
from functools import lru_cache
from datetime import date as dt_date, datetime, timezone, timedelta
try:
    from zoneinfo import ZoneInfo
except ImportError:  # pragma: no cover
    ZoneInfo = None
from pathlib import Path

try:
    from .amounts import AMOUNT_FORMATS, COMMA, POINT, AmbiguousAmount, amount_style, parse_amount, parse_typed_amount
except ImportError:
    from amounts import AMOUNT_FORMATS, COMMA, POINT, AmbiguousAmount, amount_style, parse_amount, parse_typed_amount


def _resolve_initial_root() -> Path:
    for env_key in ("EAF_DATA", "EAF_ROOT"):
        val = os.environ.get(env_key, "").strip()
        if val:
            return Path(val).expanduser().resolve()
    ws_cfg = Path(__file__).resolve().parent.parent / "workspace.json"
    if ws_cfg.is_file():
        try:
            data = json.loads(ws_cfg.read_text(encoding="utf-8"))
            raw_root = str(data.get("dataRoot") or "").strip()
            if raw_root:
                candidate = Path(raw_root).expanduser()
                if not candidate.is_absolute():
                    candidate = (ws_cfg.parent / candidate).resolve()
                return candidate.resolve()
        except (OSError, ValueError, TypeError):
            pass
    return (Path.cwd() / "data").resolve()


ROOT = _resolve_initial_root()
PREFS_FILE = ROOT / "_preferences" / "firm-preferences.json"
INDEX_FILE = ROOT / "engagements-index.json"
LIVE_FILE = (Path(os.environ["EAF_LIVE_FILE"]).expanduser().resolve()
             if os.environ.get("EAF_LIVE_FILE", "").strip()
             else ROOT / "_engine" / "live.ndjson")
DEFAULT_CURRENCY = "USD"


def default_preferences() -> dict:
    return {
        "firmName": "",
        "firmId": "default",
        "defaultReferenceScheme": "international",
        "currency": "USD",
        "currencySymbol": "$",
        "indirectTaxLabel": "VAT/GST",
        "indirectTaxRate": 15,
        "reportingFramework": "IFRS for SMEs",
        "timezone": "",
        "preparerName": "",
        "preparerInitials": "",
        "journalPrefix": "",
        "priorClientTerms": [],
    }


def load_preferences() -> dict:
    base = default_preferences()
    stored = load_json(PREFS_FILE, {})
    if isinstance(stored, dict):
        base.update(stored)
    return base


def _configured_tz():
    try:
        tz_name = str(load_json(PREFS_FILE, {}).get("timezone") or "").strip()
    except (OSError, ValueError, TypeError):
        tz_name = ""
    if tz_name and ZoneInfo is not None:
        try:
            return ZoneInfo(tz_name)
        except Exception:
            pass
    return datetime.now().astimezone().tzinfo or timezone.utc
CHECKLIST_FILE = Path(__file__).with_name("senior-checklist.json")
RECORD_READ_ERRORS = (OSError, ValueError, KeyError, TypeError, AttributeError)


# A refusal the CLI and the local server must tell apart. Every subclass is a
# ValueError, so existing callers and tests keep working; `code` is what the
# transport turns into an exit status (2 validation, 3 revision, 4 locked,
# 5 not found, 6 role, 2 sealed).
class EngineError(ValueError):
    code = "validation"


class ApprovalRequiredError(EngineError):
    code = "role"


class RevisionConflictError(EngineError):
    code = "revision"


class EngagementNotFoundError(EngineError):
    code = "notfound"


class WorkspaceLockedError(EngineError):
    code = "locked"


class WorkspaceBusyError(WorkspaceLockedError):
    code = "locked"


class NewerFileError(EngineError):
    """The engagement was saved by a later version of the app, in a form this one can't follow."""


class EngagementSealedError(EngineError):
    code = "sealed"
DEFAULT_APP_DIR = Path(os.environ.get("EAF_APP_DIR") or (ROOT / "_app"))
DEFAULT_SYNC_DIR = Path(os.environ.get("EAF_SYNC_DIR") or (ROOT / "_sync"))

SUBFOLDERS = [
    "01_Source_Data",
    "02_Reconciliations",
    "03_Sampling",
    "04_Working_Papers",
    "05_Evidence",
    "06_Journals_Exceptions",
    "07_Review_Closeout",
]


def now_local() -> str:
    tz = _configured_tz()
    dt = datetime.now(tz)
    label = dt.tzname() or "UTC"
    return f"{dt.strftime('%Y-%m-%d %H:%M')} {label}"


def now_iso() -> str:
    return datetime.now(_configured_tz()).isoformat(timespec="microseconds")


def slug_folder(short_name: str, fy: str) -> str:
    return re.sub(r'[<>:"/\\|?*]+', "", f"{short_name.strip()} FY{fy.strip()}").strip()


def load_json(path: Path, default):
    if path.exists():
        return json.loads(path.read_text(encoding="utf-8"))
    return default



def save_json(path: Path, data) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    temporary = path.with_name(f".{path.name}.{uuid.uuid4().hex}.tmp")
    with temporary.open("x", encoding="utf-8") as handle:
        # Indenting tens of thousands of ledger lines takes longer than reading them.
        rows = data if isinstance(data, list) else data.get("rows") if isinstance(data, dict) else None
        large = isinstance(rows, list) and len(rows) > 2000
        handle.write(json.dumps(data, indent=None if large else 2, ensure_ascii=False))
        handle.flush()
        os.fsync(handle.fileno())
    os.replace(temporary, path)


def write_text_atomic(path: Path, text: str) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    temporary = path.with_name(f".{path.name}.{uuid.uuid4().hex}.tmp")
    with temporary.open("x", encoding="utf-8", newline="\n") as handle:
        handle.write(text)
        handle.flush()
        os.fsync(handle.fileno())
    os.replace(temporary, path)


def commit_then_project(commit):
    """Run a durable write, then the app projection as a separate outcome.

    A committed save must never be reported as a failure because the feed or
    snapshot could not be rewritten. The caller prints the returned record, so
    the saved revision reaches the user even when the projection fails.
    """
    result = commit()
    if not isinstance(result, dict):
        raise ValueError("The save returned an unexpected result.")
    try:
        sync_all(DEFAULT_APP_DIR, DEFAULT_SYNC_DIR)
    except (OSError, ValueError, TypeError) as error:
        return {**result, "saved": True, "projected": False,
                "projectionError": f"{type(error).__name__}: {error}",
                "projectionNote": "The draft is saved. The app feed was not refreshed; run sync-all to publish it."}
    return {**result, "saved": True, "projected": True}


def group_save_request(payload):
    """Validate the save-group payload shape before it reaches the registry."""
    if not isinstance(payload, dict):
        raise ValueError("The save-group request must be a JSON object.")
    record = payload.get("record")
    if not isinstance(record, dict):
        raise ValueError("The save-group request needs a group record object.")
    components = record.get("components", [])
    if not isinstance(components, list) or any(not isinstance(component, dict) for component in components):
        raise ValueError("The group components must be a list of objects.")
    actor = payload.get("actor")
    if not isinstance(actor, str) or not actor.strip():
        raise ValueError("Enter the name of the person saving the group draft.")
    expected = payload.get("expectedRevision")
    if expected is not None and not isinstance(expected, str):
        raise ValueError("The expected group revision must be text.")
    return record, components, actor, expected


def seal_state(child: Path) -> dict:
    state = load_json(child / "07_Review_Closeout" / "seal.json", {})
    if not isinstance(state, dict):
        raise ValueError("The archive state is invalid.")
    return state


def ensure_writable(child: Path) -> None:
    if seal_state(child).get("sealed"):
        raise EngagementSealedError("The engagement is sealed. A partner must authorize reopening before it changes.")


def file_hash(path: Path) -> str:
    with path.open("rb") as handle:
        return hashlib.file_digest(handle, "sha256").hexdigest()


def digest(value) -> str:
    return hashlib.sha256(json.dumps(value, sort_keys=True, ensure_ascii=False).encode("utf-8")).hexdigest()


def engagement_ids(issues=None) -> dict:
    """Preserve unique legacy IDs and persist replacements for colliding folders."""
    map_path = ROOT / "_engine" / "engagement-ids.json"
    recorded = load_json(map_path, {})
    profiles = {}
    groups = {}
    for child in sorted(ROOT.iterdir()):
        if child.name.startswith("_"):
            continue
        try:
            profile_path = child / "engagement.json"
            if not profile_path.is_file():
                if child.name in recorded:
                    raise ValueError("Engagement profile is missing.")
                continue
            if child.resolve().parent != ROOT.resolve():
                raise ValueError("Engagement folder leaves the workspace.")
            profile = load_json(profile_path, {})
            original = profile.get("id", "")
            if not isinstance(original, str) or (original and not re.fullmatch(r"[a-zA-Z0-9][a-zA-Z0-9-]{0,120}", original)):
                raise ValueError("Invalid legacy engagement ID.")
            if child.name in recorded and recorded[child.name]["legacyId"] != original:
                raise ValueError("Engagement identity changed on disk.")
        except RECORD_READ_ERRORS:
            if issues is not None:
                issues[child.name] = "The engagement profile or identity could not be read."
            continue
        profiles[child.name] = original
        groups.setdefault(original, []).append(child.name)
    updated = dict(recorded)
    used = {item["id"] for item in recorded.values()}
    if len(used) != len(recorded):
        raise ValueError("Duplicate IDs in the engagement identity map.")
    for folder, original in profiles.items():
        if folder in recorded:
            continue
        assigned = original
        if not original or len(groups[original]) > 1 or assigned in used:
            assigned = "eng-" + uuid.uuid4().hex
        updated[folder] = {"id": assigned, "legacyId": original}
        used.add(assigned)
    if updated != recorded:
        save_json(map_path, updated)
    return {folder: dict(updated[folder], legacyCollision=len(groups[original]) > 1)
            for folder, original in profiles.items()}


def read_jsonl(path: Path) -> list[dict]:
    if not path.exists():
        return []
    with path.open(encoding="utf-8") as handle:
        return [json.loads(line) for line in handle if line.strip()]


def read_history(path: Path) -> list[dict]:
    records = read_jsonl(path)
    previous = ""
    chained = False
    for record in records:
        if isinstance(record.get("entryFormat"), int) and record["entryFormat"] > _ENTRY_FORMAT:
            raise NewerFileError("A newer version of the app saved this engagement. Update the app on this computer to open it.")
        has_hash = "entryHash" in record or "prevHash" in record
        if chained or has_hash:
            hashed = {key: value for key, value in record.items() if key != "entryHash"}
            if record.get("prevHash") != previous or record.get("entryHash") != digest(hashed):
                raise ValueError(f"AI Work History integrity check failed at {record.get('id', 'unknown entry')}.")
            chained = True
        previous = record.get("entryHash") or digest(record)
    return records


@contextmanager
def workspace_lock(timeout_seconds: float = 5.0):
    (ROOT / "_engine").mkdir(parents=True, exist_ok=True)
    with (ROOT / "_engine" / "workspace.lock").open("a+b") as handle:
        deadline = time.monotonic() + max(0.0, timeout_seconds)
        acquired = False
        while True:
            try:
                handle.seek(0)
                if sys.platform == "win32":
                    msvcrt.locking(handle.fileno(), msvcrt.LK_NBLCK, 1)
                else:
                    fcntl.flock(handle.fileno(), fcntl.LOCK_EX | fcntl.LOCK_NB)
                acquired = True
                break
            except OSError as exc:
                if time.monotonic() >= deadline:
                    raise WorkspaceLockedError(
                        "Workspace is locked by another process. Retry shortly."
                    ) from exc
                time.sleep(0.05)
        try:
            yield
        finally:
            if acquired:
                try:
                    handle.seek(0)
                    if sys.platform == "win32":
                        msvcrt.locking(handle.fileno(), msvcrt.LK_UNLCK, 1)
                    else:
                        fcntl.flock(handle.fileno(), fcntl.LOCK_UN)
                except OSError:
                    pass


def engagement_dir(folder: str) -> Path:
    path = (ROOT / folder).resolve()
    if path.parent != ROOT.resolve() or path.name != folder or folder.startswith("_"):
        raise EngagementNotFoundError("Choose an engagement folder in External Auditor Framework.")
    if not (path / "engagement.json").is_file():
        raise EngagementNotFoundError("The engagement folder has not been initialized.")
    return path


def append_history(eng_dir: Path, entry: dict) -> dict:
    ensure_writable(eng_dir)
    hist_path = eng_dir / "ai-work-history.jsonl"
    existing = read_history(hist_path)
    previous = ""
    if existing:
        previous = existing[-1].get("entryHash") or hashlib.sha256(
            json.dumps(existing[-1], sort_keys=True, ensure_ascii=False).encode("utf-8")).hexdigest()
    record = {
        "id": entry.get("id") or f"HIS-{len(existing) + 1:04d}",
        "timestamp": entry.get("timestamp") or now_local(),
        "isoTimestamp": entry.get("isoTimestamp") or now_iso(),
        "actor": entry.get("actor", "External Audit agent"),
        "phase": entry.get("phase", "00 - Governance & Setup"),
        "section": entry.get("section", "Engagement"),
        "action": entry.get("action", ""),
        "summary": entry.get("summary", ""),
        "decisions": entry.get("decisions", []),
        "sources": entry.get("sources", []),
        "checks": entry.get("checks", []),
        "output": entry.get("output", ""),
        "evidenceStatus": entry.get("evidenceStatus", "Attempted"),
        "notes": entry.get("notes", ""),
    }
    for key in ("review", "appUpdate", "importedHistory", "checkRef", "checkSha256", "commandHash", "opexPack",
                "substantiveGeneration", "reviewGeneration", "selectionId", "sampleSaveResult", "requestSaveResult",
                "wpExport", "entryFormat"):
        if key in entry:
            record[key] = entry[key]
    record["prevHash"] = previous
    record["entryHash"] = hashlib.sha256(
        json.dumps(record, sort_keys=True, ensure_ascii=False).encode("utf-8")).hexdigest()
    with hist_path.open("a", encoding="utf-8") as f:
        f.write(json.dumps(record, ensure_ascii=False) + "\n")
        f.flush()
        os.fsync(f.fileno())
    return record


PROFILE_FIELDS = ("clientName", "yearEnd", "framework", "currency", "referenceScheme", "jurisdictionProfile",
                  "firmName", "priorClientTerms", "reviewer", "caseWarePath", "pyNotes", "materiality",
                  "materialityConfirmedBy", "materialityConfirmedAt", "planning", "completion", "allocation")
REGISTER_FIELDS = ("sections", "exceptions", "journals")
DICT_FIELDS = ("materiality", "planning", "completion", "allocation")



ALLOWED_MATERIALITY_KEYS = {
    "om", "pm", "ct", "preliminary", "benchmark", "benchmarkAmount", "pct", "rationale", "currency",
}


def _normalize_money_text(value) -> str:
    raw = str(value).strip() if value is not None else ""
    text = re.sub(r"^(?:[$€£R]|USD|ZAR|EUR|GBP)\s*", "", raw, flags=re.I)
    if not text:
        return ""
    try:
        return format(parse_typed_amount(text), "f")
    except ValueError:
        return text


def validate_materiality(mat: dict, *, allow_blank=False) -> bool:
    if not isinstance(mat, dict) or not {"om", "pm", "ct"} <= set(mat) or (set(mat) - ALLOWED_MATERIALITY_KEYS):
        raise ValueError("Enter overall materiality, performance materiality and clearly trivial together.")
    if "preliminary" in mat and not isinstance(mat["preliminary"], bool):
        raise ValueError("Preliminary materiality flag must be a boolean.")
    values = [str(mat[key]).strip() if mat[key] is not None else "" for key in ("om", "pm", "ct")]
    if allow_blank and not any(values):
        return False
    normalized = [_normalize_money_text(value) for value in values]
    if not all(re.fullmatch(r"-?\d+(\.\d{1,2})?", value) for value in normalized):
        raise ValueError("Enter valid engagement amounts for OM, PM and CT.")
    om, pm, ct = map(Decimal, normalized)
    if not om >= pm > ct >= 0:
        raise ValueError("Overall materiality must be at least PM, and PM greater than non-negative CT.")
    return True


def valid_materiality(mat: dict) -> bool:
    try:
        return validate_materiality(mat)
    except (ValueError, InvalidOperation):
        return False


def confirmed_materiality(eng: dict) -> bool:
    mat = eng.get("materiality", {})
    return (valid_materiality(mat)
            and mat.get("preliminary") is not True
            and bool(eng.get("materialityConfirmedBy")) and bool(eng.get("materialityConfirmedAt")))


def _is_junction(path: Path) -> bool:
    return hasattr(path, "is_junction") and path.is_junction()


def walk_files(root: Path):
    if not root.exists():
        return
    if root.is_symlink() or _is_junction(root):
        raise ValueError(f"Linked folder is outside the supported audit snapshot: {root.name}")
    for folder, directories, files in os.walk(root):
        parent = Path(folder)
        for name in sorted(directories + files, key=str.casefold):
            item = parent / name
            if item.is_symlink() or _is_junction(item):
                raise ValueError(f"Linked path is outside the supported audit snapshot: {item.name}")
        for name in sorted(files, key=str.casefold):
            yield parent / name


def recorded_exports(journal: list[dict]) -> dict:
    """Path to SHA-256 of every workbook the app exported, from the work history."""
    return {event["wpExport"]["path"]: event["wpExport"]["sha256"]
            for event in journal if isinstance(event.get("wpExport"), dict)}


def scope_fingerprint(child: Path, exports: dict | None = None) -> dict:
    # Check outputs can be added during review and are verified separately. An export
    # only prints what is already on file, so it doesn't count as a change until
    # somebody edits the workbook.
    exports = exports or {}
    hashes = {path.relative_to(child).as_posix(): file_hash(path)
              for folder in SUBFOLDERS[:-1] for path in walk_files(child / folder)
              if not path.name.startswith("~$")}
    return {path: sha for path, sha in hashes.items() if exports.get(path) != sha}


def read_opex_pack(child: Path, journal: list[dict], eng: dict) -> None:
    pack = next((event["opexPack"] for event in reversed(journal) if "opexPack" in event), None)
    if pack is None:
        return
    manifest = child / pack["manifest"]
    if not manifest.resolve().is_relative_to((child / "04_Working_Papers").resolve()):
        raise ValueError("The operating expenses selection is outside this engagement.")
    if file_hash(manifest) != pack["manifestSha256"]:
        raise ValueError("The operating expenses selection manifest changed.")
    prepared = load_json(manifest, {})
    source_dir = child / "01_Source_Data"
    try:
        stale = (eng.get("materiality") != prepared["materiality"]
                 or source_dir.resolve().parent != child.resolve()
                 or any((source_dir / name).is_symlink() or file_hash(source_dir / name) != original
                        for name, original in prepared["sources"].items()))
    except OSError:
        stale = True
    eng["opexPack"] = {**pack, "stale": stale}
    if not stale:
        eng["tbRecons"] = [*eng["tbRecons"], *prepared["recons"]]
        eng["samples"] = [*eng["samples"], *prepared["samples"]]



_GL_LINE_FIELDS = ("sourceRow", "date", "accountCode", "accountName", "reference", "description",
                   "debit", "credit", "rowType", "vat", "vatAmount", "tax", "excl", "incl")


_READ_ONCE: dict[tuple[str, str], tuple[tuple, object]] = {}


def _read_once(path: Path, name: str, make):
    """One command reads the same large import file several times. This reads it again only if it was written since.

    Every write replaces the file, so its identity, time and size change with its content. The result is shared:
    callers read it and never change it.
    """
    try:
        info = path.stat()
    except FileNotFoundError:
        return make()
    stamp = (info.st_ino, info.st_mtime_ns, info.st_size)
    held = _READ_ONCE.get((str(path), name))
    if held is None or held[0] != stamp:
        held = _READ_ONCE[(str(path), name)] = (stamp, make())
    return held[1]


def _batch_store(child: Path, kind: str):
    path = _batches_path(child, kind)
    return _read_once(path, "store", lambda: load_json(path, {}))


def imported_gl_lines(child: Path) -> list[dict]:
    return list(_read_once(_batches_path(child, "gl"), "lines", lambda: _gl_lines(child)))


def _gl_lines(child: Path) -> list[dict]:
    """Read-only projection of the committed GL import batches for working papers.

    Attached to the engagement AFTER its revision is computed, so exposing the
    ledger lines never changes the engagement revision. Each line carries the
    "<sourceName>:<sourceRow>" key that sample selections record in sourceRow.
    """
    data = _batch_store(child, "gl")
    batches = data.get("batches", []) if isinstance(data, dict) else []
    lines: list[dict] = []
    for batch in batches:
        if not isinstance(batch, dict):
            continue
        source_name = str(batch.get("sourceName") or "").strip()
        for row in batch.get("rows") or []:
            if not isinstance(row, dict):
                continue
            line = {field: row[field] for field in _GL_LINE_FIELDS if field in row}
            source_row = str(row.get("sourceRow") or "").strip()
            line["sourceRow"] = source_row
            line["sourceKey"] = f"{source_name}:{source_row}" if source_name else source_row
            line["sourceName"] = source_name
            line["batchId"] = str(batch.get("batchId") or "")
            lines.append(line)
    return lines


def imported_files(child: Path) -> list[dict]:
    """What has been brought in, one line per committed import batch, for the data screens.

    Attached after the revision is computed, like the ledger lines.
    """
    files: list[dict] = []
    for kind in ("tb", "py", "gl", "subledger"):
        data = _batch_store(child, kind)
        for batch in (data.get("batches", []) if isinstance(data, dict) else []):
            if not isinstance(batch, dict):
                continue
            files.append({
                **{key: batch.get(key) or "" for key in (
                    "batchId", "sourceName", "period", "coverageType", "coverageNote",
                    "importedAt", "minDate", "maxDate", "subledgerType")},
                "kind": kind,
                "readOnly": bool(batch.get("readOnly")),
                "rowCount": len(batch.get("rows") or []),
                "totals": batch.get("totals") if isinstance(batch.get("totals"), dict) else {},
            })
    return files


def replaced_source_effects(eng: dict, child: Path | None) -> dict:
    """Work that still rests on a client file that has since been replaced.

    Only files with a replaced trial balance or ledger are looked at. Lead sheet balances are compared with the
    trial balance now in use, and samples with the ledger now in use.
    """
    effects: dict = {"leadSheets": [], "samples": []}
    if child is None:
        return effects
    stores: dict = {"tb": {}, "gl": {}}
    for kind in stores:
        path = _batches_path(child, kind)
        # Look before parsing: a ledger can run to many megabytes and is seldom replaced.
        if path.is_file() and b'"replacedBatches"' in path.read_bytes():
            stores[kind] = _batch_store(child, kind)
    if (stores["tb"].get("replacedBatches") if isinstance(stores["tb"], dict) else None):
        now: dict[str, Decimal] = {}
        for row in _tb_source_rows(child, eng)[0]:
            code = str(row.get("accountCode") or "").strip()
            try:
                now[_account_key(code)] = now.get(_account_key(code), Decimal(0)) + _tb_row_balance(row, code)
            except EngineError:
                continue
        before: dict[str, Decimal] = {}
        for batch in stores["tb"]["replacedBatches"]:
            totals: dict[str, Decimal] = {}
            for row in batch.get("rows") or []:
                key = _account_key(row.get("accountCode"))
                try:
                    totals[key] = totals.get(key, Decimal(0)) + _tb_row_balance(row, key)
                except EngineError:
                    continue
            before.update(totals)  # the last one replaced is the one the lead sheets were filled from
        shown_on: dict[str, list] = {}
        for section in eng.get("sections") or []:
            lead = section.get("leadSheet") if isinstance(section.get("leadSheet"), dict) else {}
            if section.get("scoped") is False:
                continue
            for acct in lead.get("accounts") or []:
                key = _account_key(_lead_account_code(acct)) if isinstance(acct, dict) else ""
                if not key or (key not in now and key not in before):
                    continue
                try:
                    if acct.get("unadjusted") not in (None, ""):
                        shown = _decimal(acct["unadjusted"], "Unadjusted")
                    else:
                        final = next((acct[name] for name in ("cy", "final") if acct.get(name) not in (None, "")), 0)
                        shown = _decimal(final, "Balance") - _decimal(acct.get("adjustments") or 0, "Adjustments")
                except EngineError:
                    continue
                shown_on.setdefault(key, []).append((str(section.get("code") or ""), _lead_account_code(acct), shown))
        # Most lead sheets hold debits as positive and credits as negative, but some hold credits as positive. The
        # accounts whose side did not change show which, so an account that did change side is never mistaken for one.
        votes: dict[str, int] = {}
        credit: dict[str, Decimal] = {}
        for key, places in shown_on.items():
            balance = now.get(key, Decimal(0))
            for section_code, _code, shown in places:
                credit[section_code] = credit.get(section_code, Decimal(0)) + balance
                if shown and balance and before.get(key, balance) * balance > 0:
                    votes[section_code] = votes.get(section_code, 0) + (1 if shown * balance > 0 else -1)
        credit_vote = sum(vote for code, vote in votes.items() if credit[code] < 0)

        def sign(section_code: str) -> int:
            vote = votes.get(section_code) or (credit_vote if credit[section_code] < 0 else 0)
            return -1 if vote < 0 else 1

        by_section: dict[str, list[str]] = {}
        for key, places in shown_on.items():
            # An account can be split over lead sheets, so it is the total that has to agree.
            if abs(sum((place[2] * sign(place[0]) for place in places), Decimal(0)) - now.get(key, Decimal(0))) > Decimal("0.005"):
                for section_code, code, _shown in places:
                    by_section.setdefault(section_code, []).append(code)
        effects["leadSheets"] = [{"section": code, "accounts": accounts, "sign": sign(code)} for code, accounts in by_section.items()]
    replaced = stores["gl"].get("replacedBatches") if isinstance(stores["gl"], dict) else None
    if replaced:
        current = {str(batch.get("batchId") or "") for batch in stores["gl"].get("batches") or []}
        gone = {str(batch.get("batchId") or "") for batch in replaced} - current
        retired = {str(batch.get("sourceName") or "").strip() for batch in replaced}
        chosen_from = {
            (str(design.get("section") or ""), str(design.get("paper") or ""), str(key.get("sourceRow") or "")): set(design.get("ledgerBatches") or [])
            for design in load_json(selection_manifests_path(child), []) if isinstance(design, dict) and design.get("active")
            for key in design.get("selectedKeys") or []}
        for sample in eng.get("samples") or []:
            key = str(sample.get("sourceRow") or "")
            used = set(str(sample.get("populationVersion") or "").removeprefix("Ledger ").split("+"))
            used |= chosen_from.get((str(sample.get("section") or ""), str(sample.get("paper") or ""), key), set())
            # Without a record of the ledger it came from, a line of a replaced file is not known to be current: the
            # line can be the same while the rest of the population changed.
            stale = bool(used & gone) or (not used & current and key.rpartition(":")[0] in retired)
            if stale:
                effects["samples"].append(str(sample.get("sampleId") or ""))
    return effects


def _import_totals(rows: list[dict]) -> dict:
    """Column totals of an import, so it can be agreed to the client's own totals before it is used."""
    fields = [field for field in ("debit", "credit", "balance", "total")
              if any(row.get(field) not in (None, "") for row in rows)]
    return {field: _money(sum((_decimal(row.get(field) or 0, field) for row in rows), Decimal(0))) for field in fields}


_ROW_KEYS = {"sections": "code", "exceptions": "id", "journals": "id"}
_WHOLE_VALUE_LIMIT = 4000
# Written on an entry that an earlier reader could not follow. Raise it whenever the way entries are kept changes.
_ENTRY_FORMAT = 2


def _parts(key: str, value) -> dict | None:
    """A register by its row ids, or a record by its fields. None when the ids don't tell the rows apart."""
    if isinstance(value, dict):
        return value
    name = _ROW_KEYS.get(key)
    if not name or not isinstance(value, list):
        return None
    ids = [row.get(name) if isinstance(row, dict) else None for row in value]
    if any(not isinstance(one, str) or not one for one in ids) or len(set(ids)) != len(ids):
        return None
    return dict(zip(ids, value))


def _exact(value) -> str:
    """The text the hashes are taken from. It tells 11400.0 from 11400 and 1 from true, which Python calls equal."""
    return json.dumps(value, sort_keys=True, ensure_ascii=False)


def _same_numbers(value):
    """11400.0 as 11400, so a starting value counts as the same however its whole amounts were written."""
    if isinstance(value, float) and value.is_integer():
        return int(value)
    if isinstance(value, dict):
        return {key: _same_numbers(part) for key, part in value.items()}
    return [_same_numbers(part) for part in value] if isinstance(value, list) else value


def _slim_update(key: str, change: dict, before) -> dict:
    """The same update, holding only the rows that changed when the whole is large.

    The app saves while the auditor types. A full copy of every working paper in each history entry would make
    each save slower than the one before it. Where the short form does not give back exactly the same value, the
    whole value is recorded: work is never turned away because of how it is kept.
    """
    slim = dict(change)
    if len(_exact(change["base"])) > _WHOLE_VALUE_LIMIT:
        del slim["base"]
        slim["baseSha256"] = digest(_same_numbers(change["base"]))
    old, new = _parts(key, before), _parts(key, change["value"])
    if old is None or new is None or type(before) is not type(change["value"]) or len(_exact(change["value"])) <= _WHOLE_VALUE_LIMIT:
        return slim
    short = {"kind": key, "order": list(new),
             "changed": {name: part for name, part in new.items() if name not in old or _exact(old[name]) != _exact(part)}}
    try:
        same = _exact(_changed_value(before, short)) == _exact(change["value"])
    except (KeyError, TypeError, ValueError):
        same = False
    if same:
        del slim["value"]
        slim.update(short)
    return slim


def _apply_updates(base: dict, eng: dict, events) -> None:
    """Bring the recorded app updates into eng. One made on another starting value than base holds is passed over."""
    digests: dict[str, str] = {}
    for event in events:
        for key, change in event.get("appUpdate", {}).items():
            if "baseSha256" in change:
                if key not in digests:
                    digests[key] = digest(_same_numbers(base.get(key)))
                same = digests[key] == change["baseSha256"]
            else:
                same = base.get(key) == change["base"]
            if same:
                eng[key] = _changed_value(eng.get(key), change)


def _changed_value(before, change: dict):
    if "value" in change:
        return change["value"]
    held = {**(_parts(change["kind"], before) or {}), **change["changed"]}
    parts = {name: held[name] for name in change["order"]}
    return list(parts.values()) if change["kind"] in _ROW_KEYS else parts


def _recorded_values(child: Path) -> dict:
    """The app's fields as the history records them, before anything is worked out from them."""
    base = load_json(child / "engagement.json", {})
    eng = dict(base)
    _apply_updates(base, eng, read_history(child / "ai-work-history.jsonl"))
    return eng


def read_engagement(child: Path, identity=None) -> dict:
    eng = load_json(child / "engagement.json", {})
    if identity is None:
        identity = engagement_ids().get(child.name)
        if identity is None:
            raise ValueError("The engagement profile or identity could not be read.")
    eng.update(identity)
    journal = read_history(child / "ai-work-history.jsonl")
    history = [entry for event in journal for entry in (*event.get("importedHistory", []), event)]
    # An app update carries its original field values as a baseline. A later
    # direct edit of the engagement profile takes precedence for that field.
    base = dict(eng)
    _apply_updates(base, eng, history)
    eng["folderName"] = child.name
    eng["folderPath"] = str(child)
    eng["tbRecons"] = load_json(child / "02_Reconciliations" / "tb-gl-recon.json", eng.get("tbRecons", []))
    recon_meta = load_json(child / "02_Reconciliations" / "recon-meta.json", {})
    eng["reconMeta"] = recon_meta if isinstance(recon_meta, dict) else {}
    eng["samples"] = load_json(child / "03_Sampling" / "samples.json", eng.get("samples", []))
    eng["sampleQuarantine"] = load_json(child / "03_Sampling" / "quarantine.json", [])
    eng["sampleDesigns"] = load_json(selection_manifests_path(child), [])
    read_opex_pack(child, journal, eng)
    eng["evidence"] = load_json(child / "05_Evidence" / "evidence-index.json", eng.get("evidence", []))
    eng["evidenceRequests"] = load_json(requests_path(child), [])
    seal = seal_state(child)
    eng["sealed"] = bool(seal.get("sealed"))
    eng["sealedAt"] = seal.get("sealedAt", "")
    eng["sealManifest"] = seal.get("manifest", "")
    eng["archiveVerifiedAt"] = seal.get("verifiedAt", "")
    eng["archiveFormat"] = seal.get("format", 1) if eng["sealed"] else None
    eng["archiveGeneration"] = seal.get("generation", "")
    eng["archiveEvents"] = seal.get("events", [])
    eng["history"] = history

    substantive_gen = 0
    review_gen = 0
    last_substantive_idx = -1
    last_review_idx = -1
    for idx, event in enumerate(history):
        if isinstance(event.get("substantiveGeneration"), int):
            substantive_gen = max(substantive_gen, event["substantiveGeneration"])
            last_substantive_idx = idx
        elif event.get("appUpdate") or "opexPack" in event:
            substantive_gen += 1
            last_substantive_idx = idx
        if isinstance(event.get("reviewGeneration"), int):
            review_gen = max(review_gen, event["reviewGeneration"])
        if "review" in event:
            last_review_idx = idx
            if not isinstance(event.get("reviewGeneration"), int):
                rev_obj = event.get("review") or {}
                if rev_obj.get("prepared") or rev_obj.get("reviewed") or rev_obj.get("final"):
                    review_gen += 1
    review_gen = max(review_gen, substantive_gen)
    ev_digest = evidence_digest(child)
    cl_digest = checklist_digest()
    eng["substantiveGeneration"] = substantive_gen
    eng["reviewGeneration"] = review_gen
    eng["evidenceDigest"] = ev_digest
    eng["checklistDigest"] = cl_digest

    substantive = {key: eng.get(key) for key in (*PROFILE_FIELDS, *REGISTER_FIELDS, "tbRecons", "samples", "evidence")
                   if key != "allocation" or eng.get("allocation") is not None}
    if eng.get("evidenceRequests"):
        substantive["evidenceRequests"] = eng["evidenceRequests"]
    if eng.get("reconMeta"):
        substantive["reconMeta"] = eng["reconMeta"]
    if eng.get("sampleDesigns"):
        substantive["sampleDesigns"] = eng["sampleDesigns"]

    # The revision is the fingerprint of the engagement's CONTENT, so two
    # clients that did the same work agree on it. The last command id stays as
    # metadata for the app's draft merge; it must not enter the digest.
    eng["lastUpdate"] = next(
        (event["id"] for event in reversed(journal) if event.get("appUpdate")), "")
    substantive["files"] = scope_fingerprint(child, recorded_exports(journal))
    substantive["generation"] = eng["archiveGeneration"]
    substantive["substantiveGeneration"] = substantive_gen
    substantive["checklist"] = cl_digest
    revision = digest(substantive)
    eng["history"] = [*history, *eng["archiveEvents"]]
    review = next((event["review"] for event in reversed(history) if "review" in event), {})
    eng["reviewStale"] = bool(review) and (
        review.get("revision") != revision
        or (bool(review.get("evidenceDigest")) and review.get("evidenceDigest") != ev_digest)
        or (bool(review.get("checklistDigest")) and review.get("checklistDigest") != cl_digest)
        or last_substantive_idx > last_review_idx
    )
    eng["review"] = review if not eng["reviewStale"] else {
        "revision": revision, "reviewGeneration": review_gen,
        "evidenceDigest": ev_digest, "checklistDigest": cl_digest,
        "items": {},
        "points": review.get("points", {}),
    }
    eng["reviewEventId"] = next((event["id"] for event in reversed(history) if "review" in event), "")
    eng["revision"] = revision
    # A sealed file is shown exactly as it was signed. Otherwise the lead sheets carry
    # the posted journals even where they were last saved by a version that left them out.
    eng["leadSheetJournalsUnsaved"] = []
    if not eng["sealed"]:
        eng["sections"], eng["leadSheetJournalsUnsaved"] = carry_journals_to_lead_sheets(
            eng.get("sections") or [], eng.get("journals") or [], _tb_source_rows(child, eng)[0])
    eng["status"] = "SIGNED OFF" if eng["review"].get("final") else "IN REVIEW" if eng["review"].get("prepared") else "DRAFT"
    if eng["status"] == "SIGNED OFF":
        gate = blocking_reasons(child, eng, eng["review"], load_checklist())
        rd = closeout_readiness(eng, child=child)
        if any(gate.values()) or any(rd.get(k) for k in ("planning", "coverage", "completion")):
            eng["status"] = "IN REVIEW"
    if eng["archiveFormat"] == 2:
        eng["status"] = "SIGNED OFF"
        eng["sealedWorkingCopyChanged"] = seal.get("revision") != revision
    eng["misstatementSummary"] = misstatement_summary(eng)
    eng["adjustedTb"] = adjusted_tb_summary(eng, child)
    eng["glLines"] = imported_gl_lines(child)
    eng["importedFiles"] = imported_files(child)
    eng["replacedSourceEffects"] = replaced_source_effects(eng, child)
    return eng


def _has_value(value) -> bool:
    if isinstance(value, str):
        return bool(value.strip())
    if isinstance(value, (list, dict)):
        return bool(value)
    return value is not None and not isinstance(value, bool)


def _risk_assessment_hash(risk: dict) -> str:
    return digest({
        "section": str(risk.get("section") or "").strip(),
        "assertion": str(risk.get("assertion") or "").strip(),
        "description": str(risk.get("description") or "").strip(),
        "rating": str(risk.get("rating") or "").strip(),
        "response": str(risk.get("response") or "").strip(),
        "procedureRef": str(risk.get("procedureRef") or "").strip(),
        "active": risk.get("active") is not False,
    })


def _afs_variance(tie: dict) -> Decimal | None:
    if any(tie.get(field) in (None, "") for field in ("adjustedTbTotal", "statementTotal")):
        return None
    return (_decimal(tie["adjustedTbTotal"], "AFS adjusted TB total")
            - _decimal(tie["statementTotal"], "AFS statement total"))


def _mat_tuple(mat: dict) -> tuple[Decimal, Decimal, Decimal]:
    return tuple(Decimal(_normalize_money_text(mat.get(k))) for k in ("om", "pm", "ct"))


def _compute_materiality_impact(eng: dict, prev_mat: dict, new_mat: dict,
                                sections: list, exceptions: list, samples: list) -> dict:
    affected_sections = [
        str(sec.get("code") or "").strip()
        for sec in (sections or [])
        if isinstance(sec, dict) and str(sec.get("code") or "").strip()
    ]
    active_sample_ids = [
        str(sample.get("sampleId") or "").strip()
        for sample in (samples or [])
        if isinstance(sample, dict) and str(sample.get("sampleId") or "").strip()
    ]
    prev_om, prev_pm, prev_ct = _mat_tuple(prev_mat)
    new_om, new_pm, new_ct = _mat_tuple(new_mat)
    flags = []
    if new_om != prev_om:
        flags.append(f"OM revised from {prev_om} to {new_om}")
    if new_pm != prev_pm:
        flags.append(f"PM revised from {prev_pm} to {new_pm}")
    if new_ct != prev_ct:
        flags.append(f"CT revised from {prev_ct} to {new_ct}")
    if affected_sections:
        flags.append(f"Scoping re-evaluation required for sections: {', '.join(affected_sections)}")
    if active_sample_ids:
        flags.append(f"Active sample sizing/evaluation affected ({len(active_sample_ids)} sample(s))")
    for exc in (exceptions or []):
        if isinstance(exc, dict) and exc.get("id"):
            flags.append(f"Misstatement evaluation affected for exception {exc['id']}")
    return {
        "previous": {"om": prev_mat.get("om"), "pm": prev_mat.get("pm"), "ct": prev_mat.get("ct")},
        "current": {"om": new_mat.get("om"), "pm": new_mat.get("pm"), "ct": new_mat.get("ct")},
        "affectedSections": affected_sections,
        "activeSampleIds": active_sample_ids,
        "misstatementEvaluationFlags": flags,
        "reopenedAt": now_local(),
    }


def _check_register_shape(value, key: str) -> None:
    """Refuse registers that are not plain JSON objects of a sane size."""
    if not isinstance(value, dict):
        raise ValueError(f"Invalid value for {key}.")
    if len(json.dumps(value)) > 400_000:
        raise ValueError(f"{key} is too large to save through the app.")
    if key == "planning":
        for field in ("acceptance", "independence", "benchmark", "engagementProfile"):
            if field in value and value[field] is not None and not isinstance(value[field], dict):
                raise ValueError("Invalid planning data.")
        indep = value.get("independence")
        if isinstance(indep, dict) and "threats" in indep and indep["threats"] is not None:
            if not isinstance(indep["threats"], (dict, list)):
                raise ValueError("Invalid independence threats data.")
        if "risks" in value:
            if not isinstance(value["risks"], list) or any(not isinstance(r, dict) for r in value["risks"]):
                raise ValueError("Invalid risk register.")
        if "walkthroughs" in value:
            wts = value["walkthroughs"]
            if not isinstance(wts, list) or any(not isinstance(w, dict) for w in wts):
                raise ValueError("Invalid walkthroughs register.")
            for idx, wt in enumerate(wts, start=1):
                design = str(wt.get("designImplemented") or "").strip()
                if design and design not in {"Effective", "Failed", "Not tested"}:
                    raise ValueError(f"Walkthrough {idx}: invalid designImplemented value {design!r}.")
                reliance = str(wt.get("relianceDecision") or "").strip()
                if reliance and reliance not in {"Reliance", "Substantive-only"}:
                    raise ValueError(f"Walkthrough {idx}: invalid relianceDecision value {reliance!r}.")
                devs = wt.get("deviations")
                if devs not in (None, ""):
                    if isinstance(devs, bool):
                        raise ValueError(f"Walkthrough {idx}: deviations must be a non-negative integer.")
                    try:
                        dev_int = int(devs)
                    except (TypeError, ValueError):
                        raise ValueError(f"Walkthrough {idx}: deviations must be a non-negative integer.")
                    if dev_int < 0 or (isinstance(devs, float) and devs != dev_int):
                        raise ValueError(f"Walkthrough {idx}: deviations must be a non-negative integer.")
        if "materialityHistory" in value:
            if not isinstance(value["materialityHistory"], list) or any(
                not isinstance(item, dict) for item in value["materialityHistory"]
            ):
                raise ValueError("Invalid materiality history.")
        if "materialityReopened" in value and not isinstance(value["materialityReopened"], bool):
            raise ValueError("Invalid materialityReopened flag.")
        if "materialityImpact" in value and value["materialityImpact"] is not None and not isinstance(
            value["materialityImpact"], dict
        ):
            raise ValueError("Invalid materialityImpact record.")
        exclusions = value.get("accountExclusions") or []
        if not isinstance(exclusions, list) or any(not isinstance(item, dict) for item in exclusions):
            raise ValueError("accountExclusions must be a list of records.")
        for item in exclusions:
            if not str(item.get("accountCode") or "").strip() or not has_reference(item.get("reason")):
                raise ValueError("Each account left out needs an accountCode and a reason.")
    if key == "completion":
        for field in ("events", "related"):
            if field in value and not isinstance(value[field], list):
                raise ValueError("Invalid completion data.")
        if "events" in value and any(not isinstance(ev, dict) for ev in value["events"]):
            raise ValueError("Invalid completion events data.")
        for field in ("goingConcern", "representations", "reporting", "afsTieOut"):
            if field in value and value[field] is not None and not isinstance(value[field], dict):
                raise ValueError("Invalid completion data.")
        for field in ("finalAnalytics", "estimates"):
            if field in value and value[field] is not None and not isinstance(value[field], (dict, list)):
                raise ValueError("Invalid completion data.")
        afs_tie = value.get("afsTieOut")
        if isinstance(afs_tie, dict):
            for flag in ("comparativesAgreed", "cashFlowAgreed"):
                if flag in afs_tie and afs_tie[flag] is not None and not isinstance(afs_tie[flag], bool):
                    raise ValueError(f"afsTieOut.{flag} must be a boolean.")
            for num_field in ("adjustedTbTotal", "statementTotal", "notesTotal", "variance"):
                num_val = afs_tie.get(num_field)
                if num_val not in (None, ""):
                    if isinstance(num_val, bool):
                        raise ValueError(f"afsTieOut.{num_field} must be numeric.")
                    _decimal(num_val, f"afsTieOut.{num_field}")
            tb_sections = afs_tie.get("tbSections")
            if tb_sections is not None and (
                not isinstance(tb_sections, list) or any(not isinstance(code, str) for code in tb_sections)
            ):
                raise ValueError("afsTieOut.tbSections must be a list of section codes.")
            if "sourceRef" in afs_tie and afs_tie["sourceRef"] is not None and not isinstance(afs_tie["sourceRef"], str):
                raise ValueError("afsTieOut.sourceRef must be text.")
    if key in {"planning", "completion"}:
        import file_records
        file_records.validate(value, key)
    if key == "allocation":
        from allocation_xlsx import validate_allocation
        validate_allocation(value)


def _match_risk_procedures(risk: dict, section_obj: dict) -> list[dict]:
    active_procs = [p for p in section_obj.get("procedures", []) if isinstance(p, dict) and p.get("active") is True]
    r_proc_ref = str(risk.get("procedureRef") or "").strip()
    r_id = str(risk.get("id") or "").strip()
    r_ass = str(risk.get("assertion") or "").strip()
    if r_proc_ref:
        return [p for p in active_procs if str(p.get("ref") or p.get("id") or "").strip() == r_proc_ref]
    return [
        p for p in active_procs
        if (r_id and str(p.get("riskId") or "").strip() == r_id)
        or (r_ass and str(p.get("assertionId") or "").strip() == r_ass)
    ]


def _reject_auto_report_issued(payload) -> None:
    if isinstance(payload, dict):
        if "autoReportIssued" in payload:
            raise ValueError("Automated report issuance (autoReportIssued) is not permitted.")
        for val in payload.values():
            _reject_auto_report_issued(val)
    elif isinstance(payload, list):
        for item in payload:
            _reject_auto_report_issued(item)


def apply_app_update(child: Path, eng: dict, command: dict, role=None, approval_source=None) -> dict:
    if eng.get("sealed"):
        raise EngagementSealedError("The engagement file is sealed. Record an unseal before changing it.")
    _reject_auto_report_issued(command)
    changes = command.get("changes", {})
    fields = (*PROFILE_FIELDS, *REGISTER_FIELDS)
    confirmation_fields = {"materialityConfirmedBy", "materialityConfirmedAt"}
    if isinstance(changes, dict) and set(changes) & confirmation_fields and "materiality" not in changes:
        raise ValueError("Confirm materiality together with the engagement thresholds.")
    if not isinstance(changes, dict) or set(changes) - set(fields):
        raise ValueError("Invalid engagement fields.")
    if changes.get("materialityConfirmedBy") and (role != "partner" or not str(approval_source or "").strip()):
        raise ApprovalRequiredError("Materiality confirmation needs partner authorization.")
    base = load_json(child / "engagement.json", {})
    updates = {}
    for key, value in changes.items():
        expected_type = (dict, str) if key == "jurisdictionProfile" else list if (key in REGISTER_FIELDS or key == "priorClientTerms") else dict if key in DICT_FIELDS else str
        if not isinstance(value, expected_type):
            raise ValueError(f"Invalid value for {key}.")
        if key in DICT_FIELDS:
            _check_register_shape(value, key)
        if key == "completion" and isinstance(value.get("afsTieOut"), dict):
            tie = value["afsTieOut"]
            variance = _afs_variance(tie)
            if tie.get("variance") not in (None, "") and (
                variance is None or abs(_decimal(tie["variance"], "AFS tie-out variance") - variance) > Decimal("0.005")
            ):
                raise ValueError("AFS tie-out variance does not match the source totals.")
            value = {**value, "afsTieOut": {**tie, "variance": _money(variance) if variance is not None else None}}
        if key == "materiality":
            validate_materiality(value, allow_blank=True)
        if key == "sections":
            for section in value:
                for proc in section.get("procedures", []):
                    if proc.get("status") == "Tested":
                        if proc.get("alternativeProcedure") is True:
                            if not _has_documented_alternative(proc):
                                raise ValueError(
                                    f"Procedure {proc.get('ref', '')} alternative procedure requires "
                                    "alternativeReason, alternativeSupport and reviewedBy.")
                        elif not str(proc.get("evidenceRef") or "").strip():
                            raise ValueError(
                                f"Procedure {proc.get('ref', '')} is marked Tested without an evidence reference.")
        if key == "exceptions":
            validate_exceptions(eng.get("exceptions", []), value)
        if key == "journals":
            effective_eng = eng
            if "materiality" in changes and isinstance(changes["materiality"], dict):
                effective_eng = {
                    **eng,
                    "materiality": changes["materiality"],
                    "materialityConfirmedBy": (str(changes.get("materialityConfirmedBy") or "").strip() or (load_preferences().get("preparerInitials") or "Partner")) if changes.get("materialityConfirmedBy") else eng.get("materialityConfirmedBy", ""),
                    "materialityConfirmedAt": eng.get("materialityConfirmedAt") or (now_local() if changes.get("materialityConfirmedBy") else ""),
                }
            validate_journals(effective_eng, value)
        updates[key] = {"base": base.get(key), "value": value}

    planning_next = copy.deepcopy(updates["planning"]["value"] if "planning" in updates else (eng.get("planning") or {}))
    prior_planning = eng.get("planning") or {}
    reassessment = planning_next.pop("materialityReassessment", None)
    for field in ("materialityHistory", "materialityReopened", "materialityImpact", "materialityReassessment"):
        planning_next.pop(field, None)
        if field in prior_planning:
            planning_next[field] = copy.deepcopy(prior_planning[field])
    planning_modified = False
    reopened_event = None

    if "materiality" in changes:
        mat = changes["materiality"]
        is_preliminary = mat.get("preliminary") is True
        proposed = str(changes.get("materialityConfirmedBy", "") or "").strip()
        confirmed_by_val = (proposed or load_preferences().get("preparerInitials") or "Partner") if (proposed and not is_preliminary and valid_materiality(mat)) else ""
        confirmed_at_val = now_local() if confirmed_by_val else ""
        updates["materialityConfirmedBy"] = {"base": base.get("materialityConfirmedBy"), "value": confirmed_by_val}
        updates["materialityConfirmedAt"] = {"base": base.get("materialityConfirmedAt"), "value": confirmed_at_val}

        if valid_materiality(mat):
            history_list = list(planning_next.get("materialityHistory") or [])
            prev_confirmed = eng.get("materiality") if confirmed_materiality(eng) else next(
                (item for item in reversed(history_list)
                 if item.get("confirmedBy") and item.get("preliminary") is not True and valid_materiality(item)),
                None,
            )
            last_entry = history_list[-1] if history_list else None
            mat_changed = (
                last_entry is None
                or _mat_tuple(mat) != _mat_tuple(last_entry)
                or bool(last_entry.get("preliminary")) != is_preliminary
                or str(last_entry.get("confirmedBy") or "") != confirmed_by_val
            )
            if mat_changed:
                bench = planning_next.get("benchmark") or {}
                history_list.append({
                    "version": len(history_list) + 1,
                    "om": mat.get("om"),
                    "pm": mat.get("pm"),
                    "ct": mat.get("ct"),
                    "benchmark": mat.get("benchmark") if mat.get("benchmark") is not None else bench.get("type", ""),
                    "benchmarkAmount": (
                        mat.get("benchmarkAmount") if mat.get("benchmarkAmount") is not None else bench.get("amount", "")
                    ),
                    "pct": mat.get("pct") if mat.get("pct") is not None else bench.get("pct", ""),
                    "rationale": mat.get("rationale") if mat.get("rationale") is not None else bench.get("rationale", ""),
                    "currency": mat.get("currency") or eng.get("currency") or DEFAULT_CURRENCY,
                    "preliminary": is_preliminary,
                    "confirmedBy": confirmed_by_val,
                    "confirmedAt": confirmed_at_val,
                    "changedAt": now_local(),
                })
                planning_next["materialityHistory"] = history_list
                planning_modified = True

            if prev_confirmed and confirmed_by_val and not is_preliminary and _mat_tuple(mat) != _mat_tuple(prev_confirmed):
                curr_sections = updates["sections"]["value"] if "sections" in updates else (eng.get("sections") or [])
                curr_exceptions = updates["exceptions"]["value"] if "exceptions" in updates else (eng.get("exceptions") or [])
                impact = _compute_materiality_impact(
                    eng, prev_confirmed, mat, curr_sections, curr_exceptions, eng.get("samples") or []
                )
                planning_next["materialityReopened"] = True
                planning_next["materialityImpact"] = impact
                planning_next.pop("materialityReassessment", None)
                planning_modified = True
                reopened_event = {
                    "actor": ROLE_ACTOR.get(role, "App change request") if approval_source else "App change request",
                    "phase": "02 - Planning & Materiality",
                    "section": "Materiality",
                    "action": "Materiality revised — impacted scoping, samples and evaluation reopened",
                    "summary": (
                        f"Materiality revised from OM {prev_confirmed.get('om')}/PM {prev_confirmed.get('pm')}/"
                        f"CT {prev_confirmed.get('ct')} to OM {mat.get('om')}/PM {mat.get('pm')}/CT {mat.get('ct')}. "
                        f"Affected sections: {', '.join(impact['affectedSections']) or 'none'}; "
                        f"active samples: {len(impact['activeSampleIds'])}."
                    ),
                    "decisions": impact["misstatementEvaluationFlags"],
                    "sources": [f"Approval: {approval_source}"] if approval_source else [],
                    "checks": ["Materiality history versioned", "Scoping and sampling impact flagged"],
                    "evidenceStatus": "Attempted",
                }

    if ("planning" in updates and reassessment != prior_planning.get("materialityReassessment")
            and reassessment is not None):
        if not planning_next.get("materialityReopened") or reopened_event:
            raise ValueError("Record the reassessment after the materiality revision has been saved.")
        version = planning_next["materialityHistory"][-1]["version"]
        fields = ("scope", "sampling", "misstatements")
        if (not isinstance(reassessment, dict) or reassessment.get("version") != version
                or any(not has_reference(reassessment.get(field)) for field in fields)):
            raise ValueError("Document scope, sampling and misstatement reassessments against the current materiality version.")
        effective = {**eng, **{key: item["value"] for key, item in updates.items()}}
        validate_journals(effective, effective.get("journals") or [])
        planning_next["materialityReassessment"] = {
            **{field: str(reassessment[field]).strip() for field in fields},
            "version": version, "recordedAt": now_local(),
        }
        planning_next["materialityReopened"] = False
        planning_modified = True

    # Stamp the assessment at test time and preserve it across unrelated saves.
    prev_risks = (eng.get("planning") or {}).get("risks") or []
    new_risks = planning_next.get("risks") or []
    if "planning" in updates and isinstance(new_risks, list):
        for risk in new_risks:
            if isinstance(risk, dict):
                risk["assessmentHash"] = _risk_assessment_hash(risk)
        planning_next["risks"] = new_risks
        planning_modified = True

    sections_next = copy.deepcopy(updates["sections"]["value"] if "sections" in updates else (eng.get("sections") or []))
    sections_modified = False
    prev_sections_by_code = {
        str(sec.get("code") or "").strip(): sec
        for sec in (eng.get("sections") or [])
        if isinstance(sec, dict)
    }
    if "sections" in updates or ("planning" in updates and isinstance(new_risks, list)):
        for sec in sections_next:
            if not isinstance(sec, dict):
                continue
            sec_code = str(sec.get("code") or "").strip()
            sec_risks = [
                (idx, r) for idx, r in enumerate(new_risks)
                if isinstance(r, dict) and r.get("active") is not False
                and str(r.get("section") or "").strip() == sec_code
            ]
            prev_sec = prev_sections_by_code.get(sec_code, {})
            prev_procs = {
                str(p.get("ref") or p.get("id") or ""): p
                for p in (prev_sec.get("procedures") or [])
                if isinstance(p, dict)
            }
            for proc in sec.get("procedures", []):
                if not isinstance(proc, dict):
                    continue
                previous = prev_procs.get(str(proc.get("ref") or proc.get("id") or ""), {})
                old_fields = dict(proc)
                reassessed = proc.pop("reassessed", False) is True and "sections" in updates
                proc.pop("riskAssessmentHash", None)
                proc.pop("riskAssessmentHashes", None)
                if reassessed and not has_reference(proc.get("reassessmentReason")):
                    raise ValueError(f"Record why procedure {proc.get('ref', '')} remains supported after reassessment.")
                hashes = previous.get("riskAssessmentHashes")
                old_hash = previous.get("riskAssessmentHash")
                was_assessed = previous.get("status") == "Tested" or isinstance(hashes, dict) or bool(old_hash)
                if proc.get("active") is True and proc.get("status") == "Tested" and (reassessed or not was_assessed):
                    proc["riskAssessmentHashes"] = {
                        str(risk.get("id") or f"{sec_code}:{str(risk.get('assertion') or '').strip()}:{idx}"):
                            _risk_assessment_hash(risk)
                        for idx, risk in sec_risks if _match_risk_procedures(risk, {"procedures": [proc]})
                    }
                elif was_assessed:
                    if isinstance(hashes, dict):
                        proc["riskAssessmentHashes"] = hashes
                    elif old_hash:
                        proc["riskAssessmentHash"] = old_hash
                    else:
                        proc["riskAssessmentHashes"] = {
                            str(risk.get("id") or f"{sec_code}:{str(risk.get('assertion') or '').strip()}:{idx}"):
                                _risk_assessment_hash(risk)
                            for idx, risk in enumerate(prev_risks)
                            if str(risk.get("section") or "").strip() == sec_code
                            and risk.get("active") is not False
                            and _match_risk_procedures(risk, {"procedures": [previous]})
                        }
                sections_modified |= proc != old_fields

    if updates:
        journals_next = updates["journals"]["value"] if "journals" in updates else (eng.get("journals") or [])
        sections_next, journal_sections = carry_journals_to_lead_sheets(
            sections_next, journals_next, _tb_source_rows(child, eng)[0])
        sections_modified |= bool(journal_sections or eng.get("leadSheetJournalsUnsaved"))

    if planning_modified:
        updates["planning"] = {"base": base.get("planning"), "value": planning_next}
    if sections_modified:
        updates["sections"] = {"base": base.get("sections"), "value": sections_next}
    if "sections" in updates or "exceptions" in updates:
        exception_ids = {row.get("id") for row in updates.get("exceptions", {}).get("value", eng.get("exceptions") or [])}
        for code, paper, _key, row, _keyed in _captured_testing_rows(sections_next):
            if has_reference(row.get("exceptionRef")) and row["exceptionRef"].strip() not in exception_ids:
                raise ValueError(f"{code} {paper}: save exception {row['exceptionRef']} with the working paper.")

    pending = command.get("history", [])
    if not isinstance(pending, list) or len(pending) > 100:
        raise ValueError("Sync at most 100 pending history entries at a time.")
    existing_ids = {event["id"] for event in eng["history"]}
    imported = []
    for row in pending:
        if not isinstance(row, dict) or not re.fullmatch(r"APP-[a-zA-Z0-9-]{8,80}", row.get("id", "")):
            raise ValueError("Invalid app history entry.")
        if any(not isinstance(row.get(key, []), list) or
               any(not isinstance(item, str) for item in row.get(key, []))
               for key in ("decisions", "sources", "checks")):
            raise ValueError("Invalid app history references.")
        if row["id"] not in existing_ids:
            allowed = {"id", "timestamp", "isoTimestamp", "actor", "phase", "section", "action",
                       "summary", "decisions", "sources", "checks", "output", "evidenceStatus", "notes"}
            imported.append({key: value for key, value in row.items() if key in allowed})
            existing_ids.add(row["id"])
    _field_phase_map = {
        "planning": ("02 - Planning & Materiality", "Planning"),
        "materiality": ("02 - Planning & Materiality", "Materiality"),
        "materialityConfirmedBy": ("02 - Planning & Materiality", "Materiality"),
        "materialityConfirmedAt": ("02 - Planning & Materiality", "Materiality"),
        "sections": ("06 - Substantive Testing", "Working papers"),
        "exceptions": ("07 - Exceptions & Journals", "Exceptions"),
        "journals": ("07 - Exceptions & Journals", "Journals"),
        "completion": ("08 - Completion & Reporting", "Completion"),
        "allocation": ("00 - Governance & Setup", "Allocation"),
    }
    _touched_phases = []
    _touched_sections = []
    for _uk in updates:
        _ph, _sc = _field_phase_map.get(_uk, ("00 - Governance & Setup", "Engagement"))
        if _ph not in _touched_phases:
            _touched_phases.append(_ph)
        if _sc not in _touched_sections:
            _touched_sections.append(_sc)
    if len(_touched_phases) == 1:
        _entry_phase = _touched_phases[0]
        _entry_section = _touched_sections[0] if len(_touched_sections) == 1 else "Multiple sections"
    elif len(_touched_phases) > 1:
        _entry_phase = "Multiple phases"
        _entry_section = "Multiple sections"
    else:
        _entry_phase = "00 - Governance & Setup"
        _entry_section = "Engagement"
    recorded = _recorded_values(child) if updates else {}
    entry = {
        "id": command["id"], "actor": ROLE_ACTOR.get(role, "App change request") if approval_source else "App change request",
        "phase": _entry_phase, "section": _entry_section,
        "action": "Saved app changes to the engagement file",
        "summary": f"Synced {len(pending)} AI Work History records and engagement fields: "
                   + (", ".join(updates) or "none"),
        "sources": [f"Approval: {approval_source}"] if approval_source else [],
        "appUpdate": {key: _slim_update(key, change, recorded.get(key)) for key, change in updates.items()}, "importedHistory": imported, "commandHash": digest(command),
    }
    if any("value" not in change or "base" not in change for change in entry["appUpdate"].values()):
        entry["entryFormat"] = _ENTRY_FORMAT
    if updates:
        entry["substantiveGeneration"] = eng.get("substantiveGeneration", 0) + 1
        entry["reviewGeneration"] = eng.get("reviewGeneration", 0) + 1
    saved_entry = append_history(child, entry)
    if reopened_event is not None:
        reopened_event["substantiveGeneration"] = entry.get("substantiveGeneration", eng.get("substantiveGeneration", 0) + 1)
        reopened_event["reviewGeneration"] = entry.get("reviewGeneration", eng.get("reviewGeneration", 0) + 1)
        append_history(child, reopened_event)
    return saved_entry


def required_text(command: dict, key: str) -> str:
    value = command.get(key, "")
    if not isinstance(value, str) or not value.strip() or len(value) > 4000:
        raise ValueError(f"A value is required for {key}.")
    return value.strip()


ROLE_ACTOR = {"preparer": "External Audit Preparer", "reviewer": "Senior Audit Reviewer", "partner": "Engagement Partner"}
APP_ROLES = {
    "prepared": {"preparer"}, "raise": {"reviewer"}, "check": {"reviewer"},
    "clear": {"reviewer"}, "reviewed": {"reviewer"},
    "final": {"partner"}, "reopen": {"partner"}, "seal": {"partner"}, "unseal": {"partner"},
    "recover-archive": {"partner"},
    "prepare-opex": {"preparer", "partner"},
}
CLOSED_EXCEPTION_STATES = {"Cleared", "Closed", "Resolved", "Adjusted"}


def validate_exceptions(previous: list, proposed: list) -> None:
    by_id = {}
    for row in proposed:
        if not isinstance(row, dict):
            raise ValueError("Invalid exception record.")
        key = required_text(row, "id")
        if key in by_id:
            raise ValueError("Exception IDs must be unique.")
        by_id[key] = row
    for row in previous:
        if row.get("id") not in by_id:
            raise ValueError("Preserve existing exception records and record their disposition.")
    originals = {row.get("id"): row for row in previous}
    for key, row in by_id.items():
        if row.get("status") in CLOSED_EXCEPTION_STATES and row != originals.get(key):
            required_text(row, "clearedEvidence")


JOURNAL_TYPES = {"OVR", "RCL", "AUD"}
AUD_JOURNAL_STATUSES = {"Proposed", "Approved", "Adjusted", "Posted", "Waived"}


def _parse_positive_journal_amount(raw, label: str) -> Decimal:
    if isinstance(raw, bool) or raw is None or (isinstance(raw, str) and not raw.strip()):
        raise ValueError(f"{label} must be a positive numeric amount.")
    amt = _decimal(raw, label)
    if amt <= 0:
        raise ValueError(f"{label} must be greater than zero.")
    return amt


def validate_journals(eng: dict, journals: list) -> None:
    if not isinstance(journals, list):
        raise ValueError("Journals must be a list.")
    seen_ids = set()
    for row in journals:
        if not isinstance(row, dict):
            raise ValueError("Invalid journal record.")
        jid = required_text(row, "id")
        id_key = jid.casefold()
        if id_key in seen_ids:
            raise ValueError(f"Journal IDs must be unique: {jid}.")
        seen_ids.add(id_key)

        j_type = str(row.get("type") or "").strip().upper()
        if j_type not in JOURNAL_TYPES:
            raise ValueError(f"Journal {jid}: type must be OVR, RCL, or AUD.")

        amt = _parse_positive_journal_amount(row.get("amount"), f"Journal {jid} amount")
        has_dr_amt = row.get("drAmount") not in (None, "")
        has_cr_amt = row.get("crAmount") not in (None, "")
        if has_dr_amt or has_cr_amt:
            if not (has_dr_amt and has_cr_amt):
                raise ValueError(f"Journal {jid}: provide both drAmount and crAmount when splitting.")
            dr_amt = _parse_positive_journal_amount(row.get("drAmount"), f"Journal {jid} drAmount")
            cr_amt = _parse_positive_journal_amount(row.get("crAmount"), f"Journal {jid} crAmount")
            if abs(dr_amt - cr_amt) > Decimal("0.005"):
                raise ValueError(f"Journal {jid}: drAmount ({dr_amt}) must equal crAmount ({cr_amt}).")
            if abs(dr_amt - amt) > Decimal("0.005"):
                raise ValueError(f"Journal {jid}: split amounts must match amount ({amt}).")

        for field in ("drAccount", "crAccount", "drStmt", "crStmt", "assertion", "owner"):
            required_text(row, field)

        desc = str(row.get("description") or "").strip()
        has_basis = has_reference(row.get("basis"))
        prefs_initials = str(load_preferences().get("preparerInitials") or "").strip().upper()
        eng_initials = str(eng.get("preparerInitials") or prefs_initials or "").strip().upper()
        has_initial_desc = bool(re.match(r"^[A-Z]{2,4}\s*-\s*\S+", desc))
        if not (has_basis or has_initial_desc):
            example = f"{eng_initials} - Being entry to ..." if eng_initials else "AB - Being entry to ..."
            raise ValueError(
                f"Journal {jid} requires a basis or description starting with preparer initials (e.g. '{example}')."
            )

        dr_stmt = str(row.get("drStmt") or "").strip()
        cr_stmt = str(row.get("crStmt") or "").strip()

        if j_type == "OVR":
            if not confirmed_materiality(eng):
                raise ValueError(f"OVR journal {jid} requires confirmed engagement materiality.")
            ct = _decimal(_normalize_money_text(eng["materiality"]["ct"]), "Clearly trivial")
            if amt >= ct:
                raise ValueError(
                    f"OVR journal {jid} amount ({amt}) must be strictly below clearly trivial ({ct})."
                )
        elif j_type == "RCL":
            if dr_stmt.casefold() != cr_stmt.casefold():
                raise ValueError(
                    f"RCL journal {jid} must be strictly same-statement (never cross P&L/IS and BS)."
                )
        elif j_type == "AUD":
            status = str(row.get("status") or "").strip()
            if status not in AUD_JOURNAL_STATUSES:
                raise ValueError(
                    f"AUD journal {jid} status must be one of: {', '.join(sorted(AUD_JOURNAL_STATUSES))}."
                )
            if status in {"Adjusted", "Posted"} and not has_reference(row.get("postingEvidenceRef")):
                raise ValueError(f"AUD journal {jid} with status {status} requires postingEvidenceRef.")


def _safe_abs_amount(value) -> Decimal:
    if isinstance(value, bool) or value is None or (isinstance(value, str) and not value.strip()):
        return Decimal(0)
    try:
        return abs(_decimal(value, "amount"))
    except EngineError:
        return Decimal(0)


def misstatement_summary(eng: dict) -> dict:
    """Summarize corrected, uncorrected, projected misstatements and RCLs without double-counting."""
    corrected = Decimal(0)
    uncorrected = Decimal(0)
    projected = Decimal(0)
    reclassification_total = Decimal(0)
    reclassification_count = 0
    reclassifications = []
    items = []

    exceptions_raw = [row for row in (eng.get("exceptions") or []) if isinstance(row, dict)]
    exc_by_id: dict[str, dict] = {}
    exc_meta: list[dict] = []
    carried_by_journal: dict[str, tuple] = {}
    for row in exceptions_raw:
        eid = str(row.get("id") or "").strip()
        status = str(row.get("status") or "Open").strip()
        if row.get("variance") not in (None, ""):
            amt = _safe_abs_amount(row.get("variance"))
        elif row.get("expected") not in (None, "") or row.get("actual") not in (None, ""):
            amt = abs(_safe_abs_amount(row.get("actual")) - _safe_abs_amount(row.get("expected")))
        else:
            amt = Decimal(0)
        disposition = str(row.get("disposition") or "").strip().lower()
        is_projected = row.get("projected") is True or str(row.get("misstatementType") or "").strip().lower() == "projected"
        meta = {
            "row": row,
            "id": eid,
            "section": str(row.get("section") or "").strip().casefold(),
            "status": status,
            "amount": amt,
            "amountRounded": _money(amt),
            "disposition": disposition,
            "isProjected": is_projected,
            "isOpen": status not in CLOSED_EXCEPTION_STATES or disposition in {"waived", "unadjusted"},
            "claimedByJournal": "",
            "correctedByJournal": False,
        }
        exc_meta.append(meta)
        if eid:
            exc_by_id[eid.casefold()] = meta

    for row in eng.get("journals") or []:
        if not isinstance(row, dict):
            continue
        jid = str(row.get("id") or "").strip()
        j_type = str(row.get("type") or "").strip().upper()
        j_sec = str(row.get("section") or "").strip().casefold()
        status = str(row.get("status") or "Proposed").strip()
        amt = _safe_abs_amount(row.get("amount"))
        amt_rounded = _money(amt)
        desc_text = str(row.get("basis") or row.get("description") or "").strip()
        id_text = " ".join(str(row.get(k) or "") for k in ("basis", "description"))
        is_projected = row.get("projected") is True or str(row.get("misstatementType") or "").strip().lower() == "projected"

        if j_type == "RCL":
            reclassification_count += 1
            reclassification_total += amt
            rcl_item = {
                "source": "journal",
                "id": jid,
                "type": j_type,
                "status": status,
                "amount": amt_rounded,
                "classification": "reclassification",
                "assertion": str(row.get("assertion") or "").strip(),
                "owner": str(row.get("owner") or "").strip(),
                "description": desc_text,
            }
            reclassifications.append(rcl_item)
            items.append(rcl_item)
            continue

        # Match journal to an exception to prevent double-counting the same finding.
        linked_meta = None
        explicit_ref = str(row.get("exceptionRef") or row.get("linkedExceptionId") or "").strip()
        if explicit_ref and explicit_ref.casefold() in exc_by_id:
            linked_meta = exc_by_id[explicit_ref.casefold()]
        if linked_meta is None and id_text.strip():
            for eid_cf, meta in exc_by_id.items():
                if re.search(rf"(?<![A-Za-z0-9]){re.escape(meta['id'])}(?![A-Za-z0-9])", id_text, re.IGNORECASE):
                    linked_meta = meta
                    break
        if linked_meta is None and j_type == "AUD" and j_sec:
            candidates = [
                meta for meta in exc_meta
                if (
                    meta["isOpen"]
                    and not meta["claimedByJournal"]
                    and meta["section"] == j_sec
                    and abs(meta["amountRounded"] - amt_rounded) <= 0.005
                )
            ]
            # Only auto-link when the candidate is unambiguous; otherwise two
            # unrelated findings with the same section and amount would merge.
            if len(candidates) == 1:
                linked_meta = candidates[0]

        deduplicated = False
        linked_exc_id = ""
        if linked_meta is not None:
            linked_exc_id = linked_meta["id"]
            if not linked_meta["claimedByJournal"]:
                linked_meta["claimedByJournal"] = jid
                if status in {"Adjusted", "Posted"}:
                    linked_meta["correctedByJournal"] = True
                    classification = "corrected"
                    corrected += amt
                elif not linked_meta["isOpen"]:
                    # The exception is closed and no longer counts, but nobody posted the correction: the journal carries the amount.
                    classification = "projected" if is_projected else "uncorrected"
                    carried_by_journal[linked_meta["id"]] = (linked_meta, amt, is_projected)
                else:
                    # Leave counting to the linked exception (counted once).
                    classification = "projected" if is_projected else "uncorrected"
                    deduplicated = True
            else:
                if status in {"Adjusted", "Posted"}:
                    classification = "corrected"
                    if not linked_meta["correctedByJournal"]:
                        linked_meta["correctedByJournal"] = True
                        corrected += amt
                else:
                    classification = "projected" if is_projected else "uncorrected"
                deduplicated = True
        elif status in {"Adjusted", "Posted"}:
            classification = "corrected"
            corrected += amt
        elif is_projected:
            classification = "projected"
            projected += amt
        else:
            classification = "uncorrected"
            uncorrected += amt

        item_out = {
            "source": "journal",
            "id": jid,
            "type": j_type,
            "status": status,
            "amount": amt_rounded,
            "classification": classification,
            "assertion": str(row.get("assertion") or "").strip(),
            "owner": str(row.get("owner") or "").strip(),
            "description": desc_text,
        }
        if linked_exc_id:
            item_out["linkedExceptionId"] = linked_exc_id
        if deduplicated:
            item_out["deduplicated"] = True
        items.append(item_out)

    for meta, amt, is_projected in carried_by_journal.values():
        if not meta["correctedByJournal"]:  # A later journal may have corrected it.
            if is_projected:
                projected += amt
            else:
                uncorrected += amt

    for meta in exc_meta:
        row = meta["row"]
        eid = meta["id"]
        status = meta["status"]
        amt = meta["amount"]
        disposition = meta["disposition"]
        is_projected = meta["isProjected"]
        if meta["correctedByJournal"]:
            classification = "corrected"
        elif status == "Adjusted":
            classification = "corrected"
            corrected += amt
        elif status in CLOSED_EXCEPTION_STATES and disposition not in {"waived", "unadjusted"}:
            classification = "cleared"
        elif is_projected:
            classification = "projected"
            projected += amt
        else:
            classification = "uncorrected"
            uncorrected += amt
        items.append({
            "source": "exception",
            "id": eid,
            "type": "EXC",
            "status": status,
            "amount": _money(amt),
            "classification": classification,
            "assertion": str(row.get("assertion") or "").strip(),
            "owner": str(row.get("owner") or "").strip(),
            "description": str(row.get("disposition") or row.get("sourceRef") or "").strip(),
        })

    total_uncorrected = uncorrected + projected
    mat = eng.get("materiality") or {}
    if valid_materiality(mat):
        om, pm, ct = _mat_tuple(mat)
        above_ct = total_uncorrected > ct
        above_pm = total_uncorrected > pm
        above_om = total_uncorrected > om
    else:
        above_ct = False
        above_pm = False
        above_om = False

    return {
        "corrected": _money(corrected),
        "uncorrected": _money(uncorrected),
        "projected": _money(projected),
        "totalUncorrected": _money(total_uncorrected),
        "reclassifications": reclassifications,
        "reclassificationCount": reclassification_count,
        "reclassificationTotal": _money(reclassification_total),
        "aboveClearlyTrivial": above_ct,
        "abovePerformanceMateriality": above_pm,
        "aboveOverallMateriality": above_om,
        "items": items,
    }


_MONTHS = {name.lower(): number for number, name in enumerate(calendar.month_name) if name}
_MONTHS.update({name.lower(): number for number, name in enumerate(calendar.month_abbr) if name}, sept=9)
_DATE_IN_TEXT = re.compile(
    r"\b(?:(?P<y>20\d\d)[-/.](?P<m>\d{1,2})[-/.](?P<d>\d{1,2})"
    r"|(?P<a>\d{1,2})[/.](?P<b>\d{1,2})[/.](?P<y2>20\d\d)"
    r"|(?P<d3>\d{1,2})(?:st|nd|rd|th)?\s+(?P<m3>[A-Za-z]{3,9})\.?,?\s+(?P<y3>20\d\d)"
    r"|(?P<m4>[A-Za-z]{3,9})\.?\s+(?P<d4>\d{1,2})(?:st|nd|rd|th)?,?\s+(?P<y4>20\d\d))\b")


def refuse_future_approval(approval_source) -> None:
    """An approval can't be dated after today. A year-end or period named in the same text is not its date."""
    text = str(approval_source or "")
    latest = dt_date.today() + timedelta(days=1)  # the approver may be a time zone ahead
    for match in _DATE_IN_TEXT.finditer(text):
        if re.search(r"\b(?:year|period|ended|ending|end)\b[^,;]{0,12}$", text[:match.start()], re.I):
            continue
        g = match.groupdict()
        options = ([(g["y"], g["m"], g["d"])] if g["y"] else
                   [(g["y2"], g["b"], g["a"]), (g["y2"], g["a"], g["b"])] if g["y2"] else
                   [(g["y3"], _MONTHS.get(g["m3"].lower()), g["d3"])] if g["y3"] else
                   [(g["y4"], _MONTHS.get(g["m4"].lower()), g["d4"])])
        dates = []
        for parts in options:
            try:
                dates.append(dt_date(*(int(part) for part in parts)))
            except (TypeError, ValueError):
                continue
        if dates and min(dates) > latest:
            raise ValueError(f"The approval is dated {match.group(0)}, which has not happened yet. Correct where it is recorded, then try again.")


def require_role(action, role, approval_source) -> None:
    if role not in APP_ROLES[action] or not str(approval_source or "").strip():
        raise ApprovalRequiredError("This action requires a verified approval recorded separately from the app request.")


def load_checklist() -> dict:
    checklist = {item["id"]: item for item in load_json(CHECKLIST_FILE, [])}
    if not checklist:
        raise ValueError("The Senior Review Checklist definition could not be loaded.")
    return checklist


def check_output(child: Path, reference: str) -> Path:
    path = child / reference
    resolved = path.resolve()
    if (Path(reference).is_absolute() or not resolved.is_relative_to(child.resolve())
            or not resolved.is_file() or resolved.stat().st_size == 0):
        raise ValueError("The check output must be a non-empty file inside this engagement.")
    return resolved


def _require_current_check(output: Path, eng: dict) -> None:
    """A result the app wrote itself says which version of the papers it looked at, and counts only for that one."""
    if output.suffix.lower() != ".json":
        return
    try:
        result = json.loads(output.read_text(encoding="utf-8"))
    except ValueError:
        return  # another tool's output, which the reviewer reads
    if not isinstance(result, dict) or result.get("check") not in {"cast", "stale_name"}:
        return
    if result.get("engagementId") != eng["id"]:
        raise ValueError("This check result belongs to another client's file.")
    if result.get("revision") != eng["revision"]:
        raise ValueError("The papers changed after this check was run. Check totals and names again, then record the result.")
    if result.get("ok") is not True:
        raise ValueError("This check found problems. Fix them and run it again, or record the item as Open.")


def has_reference(value) -> bool:
    return isinstance(value, str) and bool(value.strip())


VALID_OPINIONS = {"Unmodified", "Qualified", "Adverse", "Disclaimer"}


def checklist_digest() -> str:
    return digest(load_json(CHECKLIST_FILE, []))


def evidence_digest(child: Path) -> str:
    index_file = evidence_path(child)
    index = _evidence_index(child)
    entries = []
    for row in sorted(index, key=lambda item: str(item.get("ref") or "")):
        rel = str(row.get("file") or "").strip()
        disk_sha = ""
        if rel:
            try:
                path = _inside(child, rel)
                if path.is_file():
                    disk_sha = file_hash(path)
            except (OSError, ValueError):
                disk_sha = "missing"
        entries.append({
            "ref": row.get("ref", ""),
            "file": rel,
            "sha256": row.get("sha256", ""),
            "diskSha256": disk_sha,
            "externalLocator": row.get("externalLocator", ""),
            "version": row.get("version", ""),
        })
    raw_index_hash = file_hash(index_file) if index_file.is_file() else ""
    return digest({"indexSha256": raw_index_hash, "entries": entries})


def _has_documented_alternative(proc: dict) -> bool:
    return (
        proc.get("alternativeProcedure") is True
        and has_reference(proc.get("alternativeReason"))
        and has_reference(proc.get("alternativeSupport"))
        and has_reference(proc.get("reviewedBy"))
    )


def verify_evidence_reference(child: Path, eng: dict, ref: str, *, expected_section: str = "") -> dict:
    """Verify every evidence reference in `ref` against 05_Evidence/evidence-index.json and disk SHA-256."""
    parts = [part.strip() for part in re.split(r"[;,]", str(ref or "")) if part.strip()]
    if not parts:
        raise ValueError("Evidence reference is missing.")
    index = _evidence_index(child)
    matched = []
    for part in parts:
        hits = [row for row in index if str(row.get("ref") or "").strip() == part]
        if not hits:
            raise ValueError(f"Evidence reference {part!r} is not indexed in 05_Evidence/evidence-index.json.")
        if len(hits) > 1:
            raise ValueError(f"Evidence reference {part!r} is duplicated in 05_Evidence/evidence-index.json.")
        entry = hits[0]
        entry_eng = str(entry.get("engagementId") or "").strip()
        if entry_eng and entry_eng != eng.get("id"):
            raise ValueError(f"Evidence reference {part!r} belongs to another engagement ({entry_eng}).")
        entry_period = str(entry.get("period") or "").strip()
        eng_fy = str(eng.get("fy") or "").strip()
        if entry_period and eng_fy:
            norm_period = re.sub(r"^fy\s*", "", entry_period, flags=re.I)
            norm_fy = re.sub(r"^fy\s*", "", eng_fy, flags=re.I)
            if norm_period != norm_fy:
                raise ValueError(f"Evidence reference {part!r} is for period {entry_period!r}, not FY{eng_fy}.")
        is_external = (
            "externalLocator" in entry
            or str(entry.get("type") or "").strip().casefold() == "external"
            or str(entry.get("storage") or "").strip().casefold() == "external"
        )
        if is_external:
            required_meta = ("externalLocator", "version", "verifiedBy", "reviewedBy")
            if not all(has_reference(entry.get(k)) for k in required_meta):
                raise ValueError(
                    f"Controlled external evidence {part!r} requires externalLocator, version, verifiedBy and reviewedBy."
                )
        else:
            rel_file = str(entry.get("file") or "").strip()
            if not rel_file:
                raise ValueError(f"Evidence reference {part!r} has no file path.")
            path = _inside(child, rel_file)
            if not path.is_file() or path.stat().st_size == 0:
                raise ValueError(f"Evidence file for {part!r} ({rel_file}) is missing or empty.")
            expected_sha = str(entry.get("sha256") or "").strip()
            if not expected_sha or file_hash(path) != expected_sha:
                raise ValueError(f"Evidence file for {part!r} ({rel_file}) failed SHA-256 verification.")
        matched.append(entry)
    return {"verified": True, "refs": parts, "expectedSection": expected_section, "entries": matched}


def _tb_recon_resolved(row: dict, exceptions_by_id: dict) -> bool:
    if not _has_value(row.get("tbBalance")) or not _has_value(row.get("glClosing")):
        return False
    try:
        variance = abs(_decimal(row.get("tbBalance"), "TB balance")
                       - _decimal(row.get("glClosing"), "GL closing balance"))
    except EngineError:
        return False
    missing_account = (
        row.get("inTb") is False or row.get("inGl") is False
        or str(row.get("status") or "").strip().casefold() in {"missing from tb", "missing from gl"}
    )
    exc_id = str(row.get("exceptionId") or "").strip()
    if exc_id:
        exc = exceptions_by_id.get(exc_id)
        return bool(
            exc
            and exc.get("status") in CLOSED_EXCEPTION_STATES
            and has_reference(exc.get("clearedEvidence"))
        )
    if not missing_account and variance <= Decimal("0.005"):
        return True
    return row.get("status") in CLOSED_EXCEPTION_STATES and (
        has_reference(row.get("disposition"))
        or has_reference(row.get("clearedEvidence"))
        or has_reference(row.get("note"))
    )


def check_dispositions(rows, prefix, required_status, reference_field, *, required):
    incomplete = []
    for number in range(1, 7):
        code = f"{prefix}-{number:02d}"
        record = rows.get(code, {})
        allowed = {required_status} if number in required else {required_status, "N/A"}
        if record.get("status") not in allowed or not has_reference(record.get(reference_field)):
            incomplete.append(code)
    return incomplete


def _captured_testing_rows(sections: list):
    for section in sections:
        code = str(section.get("code") or "").strip()
        lead = section.get("leadSheet") or {}
        for paper, block in (("", lead), *((lead.get("schedules") or {}).items())):
            if not isinstance(block, dict):
                continue
            rows = block.get("testingRows")
            if isinstance(rows, dict):
                for sample_id, row in rows.items():
                    if isinstance(row, dict):
                        yield code, paper, str(sample_id), row, True
            elif isinstance(rows, list):
                for row in rows:
                    if isinstance(row, dict):
                        yield code, paper, str(row.get("sampleId") or "").strip(), row, False


def _testing_outcome(row: dict) -> str:
    result = str(row.get("result") or "").strip().casefold()
    return "verified" if result in {"verified", "agreed"} else result


def _sample_paper(sample: dict) -> str:
    paper = str(sample.get("paper") or "").strip()
    if str(sample.get("section") or "").strip() != "700":
        return paper
    doc_type = str(sample.get("docType") or "").strip().casefold()
    by_document = {"invoice": "700.70", "credit_note": "700.75"}
    if ((paper and paper not in by_document.values()) or (doc_type and doc_type not in by_document)
            or (paper and doc_type and paper != by_document[doc_type])):
        return ""
    inferred = " ".join(str(sample.get(field) or "") for field in ("sampleId", "reference", "stratum")).strip()
    return paper or by_document.get(doc_type) or (
        ("700.75" if re.search(r"credit|\bCN\b", inferred, re.I) else "700.70") if inferred else ""
    )


def _sample_coverage(eng: dict, child: Path | None, sections_by_code: dict, exceptions_by_id: dict) -> list[str]:
    issues = []
    samples = eng.get("samples") or []
    active = {str(row.get("sampleId") or "").strip(): row for row in samples}
    if len(active) != len(samples):
        issues.append("Active sample IDs are not unique")
    captures = {}
    for section, paper, key, row, keyed in _captured_testing_rows(eng.get("sections") or []):
        registered_id = str(row.get("sampleId") or key).strip()
        sample = active.get(registered_id)
        label = f"{section} {paper or 'working paper'} item {registered_id or row.get('id') or '(unnamed)'}"
        if has_reference(row.get("exceptionRef")) and row["exceptionRef"].strip() not in exceptions_by_id:
            issues.append(f"{label}: exception {row['exceptionRef']} is missing from the register")
        if not sample:
            if (keyed and _testing_outcome(row)) or (
                registered_id and any(s.get("section") == section and s.get("paper") == paper for s in samples)
            ):
                issues.append(f"{label}: no matching active selection")
            continue
        active_paper = _sample_paper(sample)
        if ((key and key != registered_id) or sample.get("section") != section
                or str(row.get("section") or section).strip() != section
                or str(row.get("paper") or paper or active_paper).strip() != active_paper):
            issues.append(f"{label}: sample, paper or section does not match the active selection")
            continue
        if registered_id in captures:
            issues.append(f"{label}: more than one captured test uses this selection")
            continue
        captures[registered_id] = row

    for sample_id, sample in active.items():
        section = str(sample.get("section") or "").strip()
        paper = _sample_paper(sample)
        label = f"Sample {sample_id or '(missing ID)'} ({section} {paper})"
        if (not sample_id or not paper or section not in sections_by_code
                or sections_by_code[section].get("scoped") is False):
            issues.append(f"{label}: identify an active section and an unambiguous paper consistent with the document type")
            continue
        capture = captures.get(sample_id)
        result = _testing_outcome(sample)
        if capture is not None:
            captured_result = _testing_outcome(capture)
            if result and captured_result and result != captured_result:
                issues.append(f"{label}: captured result conflicts with the sample register")
            result = captured_result
        work = capture if capture is not None else sample
        alternative = work.get("work") or work
        doc = work.get("doc") or {}
        documents = work.get("documents") or []
        doc_ref = str(doc.get("evidenceRef") or "").strip()
        own_ref = str(work.get("evidenceRef") or "").strip()
        sample_ref = str(sample.get("evidenceRef") or "").strip()
        if (doc_ref and own_ref and doc_ref != own_ref) or (
            capture is not None and sample_ref and (doc_ref or own_ref) and sample_ref != (doc_ref or own_ref)
        ):
            issues.append(f"{label}: captured evidence conflicts with the sample register or document")
        refs = {ref for ref in (own_ref, doc_ref) if ref}
        refs.update(str(item.get("evidenceRef")).strip() for item in documents
                    if isinstance(item, dict) and has_reference(item.get("evidenceRef")))
        exception_ids = set(sample.get("exceptions") or [])
        if has_reference(work.get("exceptionRef")):
            exception_ids.add(work["exceptionRef"].strip())
        for exception_id in sorted(exception_ids):
            exception = exceptions_by_id.get(exception_id) or {}
            if exception.get("status") not in CLOSED_EXCEPTION_STATES or not has_reference(exception.get("clearedEvidence")):
                issues.append(f"{label}: exception {exception_id} remains open or is missing")
        if result == "exception" and exception_ids:
            refs.update(str(exceptions_by_id[exc_id]["clearedEvidence"]).strip() for exc_id in exception_ids
                        if has_reference((exceptions_by_id.get(exc_id) or {}).get("clearedEvidence")))
        elif result in {"alternative", "n/a"} and _has_documented_alternative(alternative):
            refs.add(str(alternative["alternativeSupport"]).strip())
        elif result != "verified":
            issues.append(f"{label}: testing has no supported final outcome")
            continue
        if result == "verified" and section == "700":
            try:
                sample_amt = _decimal(sample.get("amount"), "Sample amount")
                excl_amt = _decimal(doc.get("excl"), "Captured document excl VAT") if _has_value(doc.get("excl")) else None
                vat_amt = _decimal(doc.get("vat"), "Captured document VAT") if _has_value(doc.get("vat")) else None
                incl_amt = _decimal(doc.get("incl"), "Captured document incl VAT") if _has_value(doc.get("incl")) else None
                doc_amt = _decimal(doc.get("amount"), "Captured document amount") if _has_value(doc.get("amount")) else None
                candidates = [amt for amt in (incl_amt, excl_amt, doc_amt) if amt is not None]
                consistent_vat = (
                    excl_amt is None or vat_amt is None or incl_amt is None
                    or abs((excl_amt + vat_amt) - incl_amt) <= Decimal("0.015")
                )
                if (not candidates or not consistent_vat
                        or not has_reference(doc.get("date")) or not has_reference(doc.get("docNumber"))
                        or not any(abs(amt - sample_amt) <= Decimal("0.005") for amt in candidates)):
                    issues.append(f"{label}: independently captured document does not support the agreed result")
            except ValueError as exc:
                issues.append(f"{label}: {exc}")
        if result == "verified" and section != "700":
            # A document that shows another amount contradicts "agrees", whatever else is on the row.
            try:
                shown = [_decimal(doc[field], "Document amount") for field in ("amount", "excl", "incl") if _has_value(doc.get(field))]
                ledger_amount = _decimal(sample.get("amount") or 0, "Sample amount")
                if shown and not any(abs(abs(amount) - abs(ledger_amount)) <= Decimal("0.005") for amount in shown):
                    issues.append(f"{label}: the document shows a different amount, so it does not agree; record an exception or correct the amount")
            except ValueError as exc:
                issues.append(f"{label}: {exc}")
        if not refs:
            issues.append(f"{label}: no indexed evidence reference")
        elif child is not None:
            for ref in sorted(refs):
                try:
                    verify_evidence_reference(child, eng, ref, expected_section=section)
                except ValueError as exc:
                    issues.append(f"{label}: {exc}")
    return issues


_SECTION_MODE_BY_REF = {
    # File-wide sections carry working paper schedules rather than a lead sheet of accounts.
    "OB": "file-wide", "A01": "file-wide",
    "AR": "file-wide", "A02": "file-wide",
    "JM": "file-wide", "A20": "file-wide",
    "RP": "file-wide", "A21": "file-wide",
    "GC": "file-wide", "A22": "file-wide",
}


def _section_mode(section: dict) -> str:
    """Resolve a section's catalogue mode, inferring it from the section reference when unset."""
    lead_sheet = section.get("leadSheet") if isinstance(section.get("leadSheet"), dict) else {}
    mode = str(section.get("mode") or lead_sheet.get("mode") or "").strip().lower()
    if mode:
        return mode
    for key in (section.get("code"), section.get("areaId"), section.get("casewareRef")):
        ref = str(key or "").strip().upper()
        if ref in _SECTION_MODE_BY_REF:
            return _SECTION_MODE_BY_REF[ref]
    return "lead"


def _calculator_only_unknown_reference(calc_obj: dict) -> bool:
    """True when a stored calculator result is blocked only because the schedule ref was not recognised."""
    blockers = [str(b).strip() for b in (calc_obj.get("blockers") or []) if str(b).strip()]
    if not blockers:
        return False
    return all(b.lower().startswith("unknown area/schedule reference") for b in blockers)


def closeout_readiness(eng: dict, child: Path | None = None) -> dict:
    resolved_child = child
    if resolved_child is None and eng.get("folderPath"):
        candidate = Path(eng["folderPath"])
        if candidate.is_dir():
            resolved_child = candidate

    planning = eng.get("planning") or {}
    planning_open = check_dispositions(planning.get("acceptance", {}), "AC", "Done", "note", required={2, 3, 4})
    if "engagementProfile" in planning and planning["engagementProfile"] is not None:
        ep = planning["engagementProfile"]
        ep_fields = ("engagementType", "mandate", "continuanceOrAcceptance",
                     "teamResponsibilities", "timetable", "approvalEvidence")
        if not isinstance(ep, dict):
            planning_open.append("Engagement profile must be an object")
        else:
            missing_ep = [field for field in ep_fields if not _has_value(ep.get(field))]
            if missing_ep:
                planning_open.append(f"Engagement profile incomplete: {', '.join(missing_ep)}")
    if not confirmed_materiality(eng):
        planning_open.append("Confirmed engagement materiality (OM, PM, CT)")
    if planning.get("materialityReopened") is True:
        planning_open.append("Reassess scope, sampling and misstatements against the revised materiality")
    independence = planning.get("independence", {})
    threats = independence.get("threats")
    has_threats = (
        any(bool(v) for v in threats.values()) if isinstance(threats, dict)
        else any(bool(v) for v in threats) if isinstance(threats, list)
        else False
    )
    indep_confirmed = independence.get("confirmed")
    if indep_confirmed not in {"Independent — no threats", "Threats identified — safeguards applied"}:
        planning_open.append("Independence conclusion and reasoning")
    elif not has_reference(independence.get("safeguards")):
        planning_open.append("Independence conclusion and reasoning")
    elif has_threats and indep_confirmed == "Independent — no threats":
        planning_open.append("Independence threats ticked — cannot conclude Independent — no threats")

    risks = planning.get("risks", [])
    if not risks or any(not all(has_reference(risk.get(key)) for key in ("section", "assertion", "description", "response"))
                        for risk in risks):
        planning_open.append("Risk register and audit responses")

    for wt_idx, wt in enumerate(planning.get("walkthroughs") or [], start=1):
        if not isinstance(wt, dict):
            planning_open.append(f"Walkthrough {wt_idx} record invalid")
            continue
        wt_id = str(wt.get("id") or wt.get("section") or f"walkthrough-{wt_idx}").strip()
        reliance = str(wt.get("relianceDecision") or "").strip()
        design = str(wt.get("designImplemented") or "").strip()
        devs_raw = wt.get("deviations")
        try:
            devs = int(devs_raw) if devs_raw not in (None, "") and not isinstance(devs_raw, bool) else 0
        except (TypeError, ValueError):
            devs = 1
        if reliance == "Reliance":
            if design == "Failed" or devs > 0:
                if not has_reference(wt.get("revisedApproach")):
                    planning_open.append(f"Failed control requires revised reliance and substantive plan ({wt_id})")
            elif design == "Not tested" and not has_reference(wt.get("revisedApproach")):
                planning_open.append(f"Control reliance requires tested effective control ({wt_id})")
        elif reliance == "Substantive-only":
            if not has_reference(wt.get("substantiveRationale")):
                planning_open.append(f"Substantive-only walkthrough requires substantiveRationale ({wt_id})")

    import file_records
    check_file_records = not file_records.already_reviewed(eng)
    if check_file_records:
        planning_open.extend(file_records.planning_open(eng))

    coverage_open = []
    # Allocation hours are budget/staffing metadata and never satisfy coverage or procedure requirements.
    sections = eng.get("sections", [])
    sections_by_code = {str(sec.get("code") or "").strip(): sec for sec in sections if isinstance(sec, dict)}
    for r_idx, risk in enumerate(risks or []):
        if not isinstance(risk, dict):
            continue
        r_sec = str(risk.get("section") or "").strip()
        r_ass = str(risk.get("assertion") or "").strip()
        r_id = str(risk.get("id") or "").strip()
        r_proc_ref = str(risk.get("procedureRef") or "").strip()
        section = sections_by_code.get(r_sec)
        if risk.get("active") is False:
            if not has_reference(risk.get("exclusionReason")):
                coverage_open.append(f"Risk {r_id or r_sec}: document why this risk is excluded")
            continue
        if not section or section.get("scoped") is False:
            coverage_open.append(f"Risk {r_id or r_sec}: section {r_sec or '(blank)'} is outside the active scope")
            continue
        if r_ass not in (section.get("assertions") or []):
            coverage_open.append(f"Risk {r_id or r_sec}: assertion {r_ass or '(blank)'} is outside scope in {r_sec}")
        else:
            matched_procs = [
                proc for proc in _match_risk_procedures(risk, section)
                if str(proc.get("assertionId") or "").strip() == r_ass
            ]
            if not matched_procs:
                coverage_open.append(
                    f"Risk {r_id or r_sec} ({r_ass or r_proc_ref or 'response'}) has no active linked procedure in {r_sec}"
                )
                continue
            curr_hash = _risk_assessment_hash(risk)
            risk_key = r_id or f"{r_sec}:{r_ass}:{r_idx}"
            for proc in matched_procs:
                if proc.get("status") != "Tested":
                    continue
                rec_hashes = proc.get("riskAssessmentHashes")
                rec_hash = proc.get("riskAssessmentHash")
                stale_risk = (rec_hashes.get(risk_key) if isinstance(rec_hashes, dict) else rec_hash) != curr_hash
                if stale_risk:
                    proc_label = proc.get("ref") or proc.get("id") or "procedure"
                    coverage_open.append(
                        f"Risk assessment changed — reassess linked procedure {proc_label} in {r_sec}"
                    )

    exceptions_by_id = {str(row.get("id") or "").strip(): row for row in eng.get("exceptions", []) if row.get("id")}
    all_zero_scope = bool(sections) and all(
        (sec.get("dormantTemplate") is True or sec.get("documentedZeroScope") is True)
        and has_reference(sec.get("scopeNote") or sec.get("rationale") or sec.get("dormantRationale"))
        for sec in sections
    )
    tb_recons = eng.get("tbRecons") or []
    if not tb_recons and not all_zero_scope:
        coverage_open.append("TB-to-GL reconciliations missing")
    for row in tb_recons:
        if not _tb_recon_resolved(row, exceptions_by_id):
            acct = row.get("accountCode") or row.get("accountName") or "account"
            coverage_open.append(f"TB-GL variance unresolved for {acct}")
    recon_meta = eng.get("reconMeta") or {}
    if tb_recons and resolved_child is not None:
        current_batches = _recon_source_batches(resolved_child)
        if any(current_batches.values()):
            if recon_meta.get("sourceBatches") != current_batches:
                coverage_open.append("TB-GL reconciliation inputs changed or are unconfirmed; rerun against the current imports")
            elif recon_meta.get("financialRowsSha256") != digest(_recon_amounts(load_json(recon_path(resolved_child), []))):
                coverage_open.append("TB-GL reconciliation values changed after the import tie-out; rerun the reconciliation")
    if recon_meta.get("completeCoverage") is False and not has_reference(
        recon_meta.get("coverageNote") or recon_meta.get("documentation") or recon_meta.get("rationale")
    ):
        coverage_open.append(
            f"GL reconciliation incomplete ({recon_meta.get('coverageType') or 'partial extract'}) — document coverage limitation"
        )

    for section in sections:
        if section.get("scoped") is False:
            continue
        code = section.get("code") or "Audit section"
        lead_sheet = section.get("leadSheet") or {}
        mode = _section_mode(section)
        assertions = section.get("assertions") or []
        if not assertions:
            coverage_open.append(f"{code}: no assertions scoped")
        for assertion in assertions:
            procedures = [proc for proc in section.get("procedures", [])
                          if proc.get("assertionId") == assertion and proc.get("active") is True]
            if not procedures or any(
                proc.get("status") != "Tested"
                or (not _has_documented_alternative(proc) and not has_reference(proc.get("evidenceRef")))
                for proc in procedures
            ):
                coverage_open.append(f"{code}: {assertion}")
        for proc in section.get("procedures", []):
            proc_ref = proc.get("ref") or proc.get("id") or "procedure"
            proc_assertion = proc.get("assertionId")
            if proc.get("active") is True:
                if proc_assertion == "_lead":
                    if mode == "lead" and proc.get("status") != "Tested":
                        coverage_open.append(f"{code}: lead schedule procedure {proc_ref} remains open")
                elif proc_assertion not in assertions:
                    coverage_open.append(f"{code}: active procedure {proc_ref} has an unscoped assertion")
            elif proc.get("status") == "N/A" and not has_reference(proc.get("naReason")):
                coverage_open.append(f"{code}: document why procedure {proc_ref} is excluded")
            if proc.get("active") is True and proc.get("status") == "Tested" and not _has_documented_alternative(proc):
                ev_ref = str(proc.get("evidenceRef") or "").strip()
                if not ev_ref:
                    coverage_open.append(f"{code}: {proc_ref} missing evidence reference")
                elif resolved_child is not None:
                    try:
                        verify_evidence_reference(resolved_child, eng, ev_ref, expected_section=str(code))
                    except ValueError as exc:
                        coverage_open.append(f"{code}: {proc_ref} ({exc})")

        if isinstance(lead_sheet, dict):
            dormant = (
                lead_sheet.get("dormantTemplate") is True
                or lead_sheet.get("documentedZeroScope") is True
                or section.get("dormantTemplate") is True
                or section.get("documentedZeroScope") is True
            )
            dormant_rationale = has_reference(
                lead_sheet.get("rationale") or lead_sheet.get("dormantRationale")
                or lead_sheet.get("scopeNote") or section.get("rationale") or section.get("scopeNote")
            )
            accounts = lead_sheet.get("accounts")
            if mode == "lead" and (not isinstance(accounts, list) or not accounts) and not (dormant and dormant_rationale):
                coverage_open.append(f"{code}: lead sheet has no accounts")
            if mode == "linked":
                parent_code = str(section.get("linkedTo") or lead_sheet.get("linkedTo") or "").split(".")[0]
                parent = sections_by_code.get(parent_code) or {}
                parent_lead = parent.get("leadSheet") or {}
                if (not parent_code or parent_code == str(code) or parent.get("scoped") is False
                        or not parent_lead.get("accounts")):
                    coverage_open.append(f"{code}: active parent lead sheet {parent_code or '(blank)'} has no accounts")
                if accounts:
                    coverage_open.append(f"{code}: linked schedule must use its parent accounts without a duplicate lead")
            open_items = lead_sheet.get("openItems")
            if isinstance(open_items, list):
                remaining = [str(item).strip() for item in open_items if str(item or "").strip()]
                if remaining:
                    coverage_open.append(f"{code}: open lead sheet items: {'; '.join(remaining)}")
            def _check_calc_result(calc_obj, label: str) -> None:
                if not isinstance(calc_obj, dict):
                    return
                calc_status = str(calc_obj.get("status") or "").strip().lower()
                calc_blockers = [str(b).strip() for b in (calc_obj.get("blockers") or []) if str(b).strip()]
                if (calc_status == "blocked" or calc_blockers) and not _calculator_only_unknown_reference(calc_obj):
                    detail = "; ".join(calc_blockers) if calc_blockers else "status is blocked"
                    coverage_open.append(f"{label}: calculator blocked ({detail})")

            _check_calc_result(section.get("calculatorResult"), str(code))
            _check_calc_result(lead_sheet.get("calculatorResult"), str(code))
            for s_ref, s_obj in (lead_sheet.get("schedules") or {}).items():
                if isinstance(s_obj, dict):
                    _check_calc_result(s_obj.get("calculatorResult"), f"{code} {s_ref}")
            if mode == "lead" and not has_reference(lead_sheet.get("conclusion")):
                coverage_open.append(f"{code}: lead sheet conclusion is blank")
            elif mode in {"file-wide", "linked"} and not (dormant and dormant_rationale):
                schedules = lead_sheet.get("schedules") or {}
                if not schedules:
                    coverage_open.append(f"{code}: complete the applicable working paper schedules")
                for ref, schedule in schedules.items():
                    if not isinstance(schedule, dict) or not has_reference(schedule.get("conclusion")):
                        coverage_open.append(f"{code}: schedule {ref} conclusion is blank")

    coverage_open.extend(_sample_coverage(eng, resolved_child, sections_by_code, exceptions_by_id))
    effects = {"leadSheets": [], "samples": []} if eng.get("sealed") else replaced_source_effects(eng, resolved_child)
    for item in effects["leadSheets"]:
        coverage_open.append(f"{item['section']}: the trial balance was replaced and this lead sheet still shows the earlier balance of "
                             f"{', '.join(item['accounts'])}; update the lead sheets")
    by_id = {str(row.get("sampleId") or ""): row for row in eng.get("samples") or []}
    for sample_id in effects["samples"]:
        row = by_id[sample_id]
        coverage_open.append(f"Sample {sample_id} ({row.get('section')} {row.get('paper')}): the ledger it was chosen from was replaced; choose the sample again")
    adjusted_tb = None if eng.get("sealed") else adjusted_trial_balance(eng, resolved_child)
    unmapped_accounts = unmapped_tb_accounts(eng, adjusted_tb)
    if unmapped_accounts:
        coverage_open.append(_unmapped_accounts_message(unmapped_accounts))
    if adjusted_tb is not None:
        coverage_open.extend(adjusted_tb["journalProblems"])
    for code in eng.get("leadSheetJournalsUnsaved") or []:
        coverage_open.append(f"{code}: posted journals are not saved in this lead sheet yet; save any change to the file to add them")

    for idx, req in enumerate(eng.get("evidenceRequests") or [], start=1):
        if not isinstance(req, dict):
            coverage_open.append(f"Evidence request {idx} record invalid")
            continue
        req_id = str(req.get("id") or req.get("title") or f"REQ-{idx}").strip()
        status = str(req.get("status") or "").strip()
        if status in {"Open", "Partial", "Overdue"}:
            coverage_open.append(f"Evidence request {req_id} is {status}")
        elif status == "Alternative":
            alt_work = req.get("alternativeWork")
            alt_ref = str(req.get("alternativeEvidenceRef") or "").strip()
            if not has_reference(alt_work) or not has_reference(alt_ref):
                coverage_open.append(
                    f"Evidence request {req_id} alternative work requires alternativeWork and alternativeEvidenceRef"
                )
            elif resolved_child is not None:
                try:
                    verify_evidence_reference(resolved_child, eng, alt_ref, expected_section=str(req.get("section") or ""))
                except ValueError as exc:
                    coverage_open.append(f"Evidence request {req_id}: {exc}")

    try:
        validate_journals(eng, eng.get("journals") or [])
    except ValueError as exc:
        coverage_open.append(str(exc))
    for idx, jnl in enumerate(eng.get("journals") or [], start=1):
        if not isinstance(jnl, dict):
            coverage_open.append(f"Journal {idx} record invalid")
            continue
        jid = str(jnl.get("id") or f"JNL-{idx}").strip()
        if str(jnl.get("type") or "").strip().upper() == "AUD" and str(jnl.get("status") or "").strip() in {"Adjusted", "Posted"}:
            posting_ref = str(jnl.get("postingEvidenceRef") or "").strip()
            if not posting_ref:
                coverage_open.append(f"Journal {jid}: postingEvidenceRef is required for {jnl.get('status')} AUD journal")
            elif resolved_child is not None:
                try:
                    verify_evidence_reference(resolved_child, eng, posting_ref)
                except ValueError as exc:
                    coverage_open.append(f"Journal {jid}: {exc}")

    if not sections:
        coverage_open.append("No audit sections configured")

    completion = eng.get("completion") or {}
    completion_open = check_dispositions(completion.get("representations", {}), "RP", "Obtained", "reference", required={1, 2})
    for event in completion.get("events", []):
        if (str(event.get("adjusting") or "").strip() == "Undecided"
                or str(event.get("status") or "").strip() == "Undecided"
                or event.get("adjusting") not in {"Adjusting", "Non-adjusting", "Not relevant"}
                or not all(has_reference(event.get(key)) for key in ("evidence", "conclusion"))):
            completion_open.append("Subsequent event treatment and evidence")
            break
    afs_tie = completion.get("afsTieOut")
    if not isinstance(afs_tie, dict):
        completion_open.append("AFS tie-out record is missing or invalid")
    else:
        try:
            tie_variance = _afs_variance(afs_tie)
            if tie_variance is None:
                completion_open.append("AFS tie-out needs adjusted TB and financial statement totals")
            else:
                if abs(tie_variance) > Decimal("0.005"):
                    completion_open.append(f"AFS tie-out variance ({tie_variance}) exceeds tolerance")
                if afs_tie.get("variance") not in (None, "") and abs(
                    _decimal(afs_tie["variance"], "AFS tie-out variance") - tie_variance
                ) > Decimal("0.005"):
                    completion_open.append("AFS tie-out variance does not match the source totals")
                completion_open.extend(_afs_tb_problems(afs_tie, eng, adjusted_tb))
        except ValueError:
            completion_open.append("AFS tie-out totals are invalid")
        if afs_tie.get("comparativesAgreed") is not True:
            completion_open.append("AFS comparatives not agreed")
        if afs_tie.get("cashFlowAgreed") is not True:
            completion_open.append("AFS cash flow statement not agreed")
    _blocking_conclusions = {"Not yet performed", "Undecided", "Bias indicator", "Open"}
    _blocking_statuses = {"Open", "Not yet performed", "Undecided"}
    final_analytics = completion.get("finalAnalytics")
    fa_rows = [final_analytics] if isinstance(final_analytics, dict) else (final_analytics if isinstance(final_analytics, list) else [])
    for row in fa_rows:
        if not isinstance(row, dict):
            continue
        fa_status = str(row.get("status") or "").strip()
        fa_concl = str(row.get("conclusion") or "").strip()
        if fa_status in _blocking_statuses or fa_concl in _blocking_conclusions:
            completion_open.append(f"Final analytical procedures remain open ({fa_concl or fa_status})")
            break
    estimates = completion.get("estimates")
    est_rows = [estimates] if isinstance(estimates, dict) else (estimates if isinstance(estimates, list) else [])
    for row in est_rows:
        if not isinstance(row, dict):
            continue
        est_status = str(row.get("status") or "").strip()
        est_concl = str(row.get("conclusion") or "").strip()
        if est_status in _blocking_statuses or est_concl in _blocking_conclusions:
            completion_open.append(f"Accounting estimates evaluation remains open ({est_concl or est_status})")
            break
    concern = completion.get("goingConcern", {})
    if (concern.get("conclusion") not in {"No material uncertainty", "Material uncertainty — disclose", "Not a going concern"}
            or not all(has_reference(concern.get(key)) for key in ("period", "evidence"))):
        completion_open.append("Going concern assessment and evidence")
    reporting = completion.get("reporting", {})
    if (not has_reference(reporting.get("afsDate"))
            or any(reporting.get("checklist", {}).get(str(index)) is not True for index in range(6))):
        completion_open.append("AFS approval date and reporting checklist")
    opinion = str(reporting.get("opinion") or "").strip()
    if (opinion not in VALID_OPINIONS
            or not has_reference(reporting.get("opinionBasis"))
            or not has_reference(reporting.get("opinionBy"))
            or not has_reference(reporting.get("opinionDate"))):
        completion_open.append("Audit opinion, basis, sign-off and date")
    if check_file_records:
        completion_open.extend(file_records.completion_open(eng))
    open_exc_count = sum(
        1 for row in (eng.get("exceptions") or [])
        if isinstance(row, dict) and (
            row.get("status") not in CLOSED_EXCEPTION_STATES
            or not str(row.get("clearedEvidence") or "").strip()
        )
    )
    checklist_open_count = 0
    if resolved_child is not None:
        try:
            checklist_def = load_checklist()
            rev_obj = eng.get("review") or {}
            rev_items = rev_obj.get("items") or {}
            for _code, _defn in checklist_def.items():
                if _defn.get("severity") != "Blocking":
                    continue
                _res = (rev_items.get(_code) or {}).get("result")
                if _res not in {"Passed", "N/A"}:
                    checklist_open_count += 1
        except RECORD_READ_ERRORS:
            checklist_open_count = 0
    recon_open_count = sum(
        1 for msg in coverage_open
        if any(tok in msg for tok in ("TB-GL", "TB-to-GL", "GL reconciliation"))
    )
    sample_open_count = sum(1 for msg in coverage_open if "sample" in msg.casefold())
    proc_open_count = sum(
        1 for msg in coverage_open
        if any(tok in msg.casefold() for tok in ("procedure", "unscoped assertion", "no assertions scoped", "missing evidence reference"))
    )
    blocking_breakdown = {
        "exceptions": open_exc_count,
        "completion": len(completion_open),
        "checklist": checklist_open_count,
        "procedures": proc_open_count,
        "samples": sample_open_count,
        "recons": recon_open_count,
        "planning": len(planning_open),
        "accounts": len(unmapped_accounts),
    }
    return {
        "planning": planning_open,
        "coverage": coverage_open,
        "completion": completion_open,
        "blockingBreakdown": blocking_breakdown,
    }


def checklist_allows_na(eng: dict, definition: dict) -> bool:
    if not definition.get("allowNA"):
        return False
    return definition["id"] != "SR-05" or not has_reference(eng.get("caseWarePath"))


def blocking_reasons(child: Path, eng: dict, review: dict, checklist: dict) -> dict:
    items = review.get("items", {})
    mandatory = {}
    for code, definition in checklist.items():
        if definition["severity"] != "Blocking":
            continue
        item = items.get(code, {})
        result = item.get("result")
        if result not in {"Passed", "N/A"}:
            mandatory[code] = "Open" if result == "Open" else "Pending"
        elif result == "N/A" and (not has_reference(item.get("naReason")) or not checklist_allows_na(eng, definition)):
            mandatory[code] = "Open"
        elif definition.get("requiresCheck") and result == "Passed":
            try:
                if file_hash(check_output(child, item.get("checkRef", ""))) != item.get("checkSha256"):
                    mandatory[code] = "Evidence changed"
            except (OSError, ValueError):
                mandatory[code] = "Evidence unavailable"
    if items.get("SR-01", {}).get("result") == "Passed" and not confirmed_materiality(eng):
        mandatory["SR-01"] = "Materiality unconfirmed"
    if eng.get("opexPack", {}).get("stale"):
        mandatory["OPEX"] = "Operating expenses sources or materiality changed"
    for section in eng.get("sections", []):
        code = section.get("code") or "Audit section"
        for proc in section.get("procedures", []):
            if proc.get("active") is True and proc.get("status") == "Tested" and not _has_documented_alternative(proc):
                proc_label = proc.get("ref") or proc.get("id") or "procedure"
                ev_ref = str(proc.get("evidenceRef") or "").strip()
                if not ev_ref:
                    mandatory[f"EVIDENCE-{code}-{proc_label}"] = "Missing evidence reference"
                else:
                    try:
                        verify_evidence_reference(child, eng, ev_ref, expected_section=str(code))
                    except ValueError as exc:
                        mandatory[f"EVIDENCE-{code}-{proc_label}"] = str(exc)
    for idx, sample in enumerate(eng.get("samples", []), start=1):
        if str(sample.get("result") or "").strip().casefold() == "verified":
            sid = sample.get("sampleId") or f"row-{idx}"
            try:
                verify_evidence_reference(child, eng, sample.get("evidenceRef", ""),
                                          expected_section=str(sample.get("section") or ""))
            except ValueError as exc:
                mandatory[f"SAMPLE-EVIDENCE-{sid}"] = str(exc)
    for idx, req in enumerate(eng.get("evidenceRequests") or [], start=1):
        if not isinstance(req, dict):
            mandatory[f"REQUEST-{idx}"] = "Invalid request record"
            continue
        req_id = str(req.get("id") or req.get("title") or f"REQ-{idx}").strip()
        status = str(req.get("status") or "").strip()
        if status in {"Open", "Partial", "Overdue"}:
            mandatory[f"REQUEST-{req_id}"] = f"Evidence request is {status}"
        elif status == "Alternative":
            alt_work = req.get("alternativeWork")
            alt_ref = str(req.get("alternativeEvidenceRef") or "").strip()
            if not has_reference(alt_work) or not has_reference(alt_ref):
                mandatory[f"REQUEST-{req_id}"] = "Alternative work and evidence reference required"
            else:
                try:
                    verify_evidence_reference(child, eng, alt_ref, expected_section=str(req.get("section") or ""))
                except ValueError as exc:
                    mandatory[f"REQUEST-{req_id}"] = str(exc)
    for idx, jnl in enumerate(eng.get("journals") or [], start=1):
        if not isinstance(jnl, dict):
            mandatory[f"JOURNAL-{idx}"] = "Invalid journal record"
            continue
        jid = str(jnl.get("id") or f"JNL-{idx}").strip()
        if str(jnl.get("type") or "").strip().upper() == "AUD" and str(jnl.get("status") or "").strip() in {"Adjusted", "Posted"}:
            posting_ref = str(jnl.get("postingEvidenceRef") or "").strip()
            if not posting_ref:
                mandatory[f"JOURNAL-EVIDENCE-{jid}"] = "Missing posting evidence reference"
            else:
                try:
                    verify_evidence_reference(child, eng, posting_ref)
                except ValueError as exc:
                    mandatory[f"JOURNAL-EVIDENCE-{jid}"] = str(exc)
    points = [key for key, point in review.get("points", {}).items()
              if point["severity"] == "Blocking" and not point.get("cleared")]
    exceptions = [str(row.get("id") or "Exception") for row in eng.get("exceptions", [])
                  if row.get("status") not in CLOSED_EXCEPTION_STATES
                  or not str(row.get("clearedEvidence") or "").strip()]
    return {"mandatory": mandatory, "points": points, "exceptions": exceptions}


def require_clear(child: Path, eng: dict, review: dict, checklist: dict) -> None:
    blockers = blocking_reasons(child, eng, review, checklist)
    pending = [*blockers["mandatory"], *blockers["points"], *blockers["exceptions"]]
    if pending:
        raise ValueError("Clear the mandatory checks, blocking points and exceptions: " + ", ".join(pending))
    readiness = closeout_readiness(eng, child=child)
    incomplete = [area for area in ("planning", "coverage", "completion") if readiness.get(area)]
    if incomplete:
        detail = "; ".join(reason for area in incomplete for reason in readiness[area])
        raise ValueError("Complete the close-out requirements for: " + ", ".join(incomplete) + f" ({detail})")


def _verify_review_clear_evidence(child: Path, eng: dict, command: dict) -> dict:
    extra = {}
    check_ref = str(command.get("checkRef") or "").strip()
    ev_ref = str(command.get("evidenceRef") or "").strip()
    if check_ref:
        extra["checkRef"] = check_ref
        extra["checkSha256"] = file_hash(check_output(child, check_ref))
    if ev_ref:
        index_refs = {str(row.get("ref") or "").strip() for row in _evidence_index(child)}
        if ev_ref in index_refs:
            verify_evidence_reference(child, eng, ev_ref)
        else:
            extra["evidenceSha256"] = file_hash(check_output(child, ev_ref))
        extra["evidenceRef"] = ev_ref
    return extra


def _day(value) -> str:
    """The date at the start of a recorded value, or nothing when it isn't one."""
    text = str(value or "").strip()[:10]
    try:
        return dt_date.fromisoformat(text).isoformat() if len(text) == 10 else ""
    except ValueError:
        return ""


def paper_date_conflicts(eng: dict, signed_on: str) -> list[str]:
    """Papers dated after the day they are signed, or with a typed review date before their own preparation."""
    found = []
    for section in eng.get("sections") or []:
        if not isinstance(section, dict):
            continue
        code = str(section.get("code") or "Section").strip()
        lead = section.get("leadSheet") if isinstance(section.get("leadSheet"), dict) else {}
        blocks = [(code, section), (code, lead)]
        for holder in (section, lead):
            schedules = holder.get("schedules")
            blocks += [(f"{code} {ref}", block) for ref, block in schedules.items()] if isinstance(schedules, dict) else []
        for label, block in blocks:
            if not isinstance(block, dict):
                continue
            done = max(_day(block.get("preparedAt")), _day(block.get("performedAt")))
            if not done:
                continue
            if done > signed_on:
                found.append(f"{label} is dated {done}")
            for key, stage in (("firstReviewAt", "first"), ("finalReviewAt", "final")):
                reviewed = _day(block.get(key))
                if reviewed and reviewed < done:
                    found.append(f"{label} is dated {done}, after its {stage} review on {reviewed}")
    return list(dict.fromkeys(found))


def require_paper_dates(eng: dict, signed_on: str) -> None:
    conflicts = paper_date_conflicts(eng, signed_on)
    if conflicts:
        more = f"; and {len(conflicts) - 8} more" if len(conflicts) > 8 else ""
        raise ValueError(f"A paper can't be signed on {signed_on}, before the date it was prepared. "
                         f"Correct the dates first: {'; '.join(conflicts[:8])}{more}.")


def apply_review(child: Path, eng: dict, command: dict, role: str, approval_source: str, principal=None) -> dict:
    ensure_writable(child)
    _reject_auto_report_issued(command)
    action = command["action"]
    if action not in APP_ROLES:
        raise ValueError("Unknown review action.")
    require_role(action, role, approval_source)
    checklist = load_checklist()
    ev_digest = evidence_digest(child)
    cl_digest = checklist_digest()
    current_gen = eng.get("reviewGeneration", 0)
    review = eng["review"] or {
        "revision": eng["revision"], "reviewGeneration": current_gen,
        "evidenceDigest": ev_digest, "checklistDigest": cl_digest,
        "items": {}, "points": {},
    }
    if (review.get("revision") != eng["revision"]
            or (review.get("evidenceDigest") and review.get("evidenceDigest") != ev_digest)
            or (review.get("checklistDigest") and review.get("checklistDigest") != cl_digest)):
        review = {
            "revision": eng["revision"], "reviewGeneration": current_gen,
            "evidenceDigest": ev_digest, "checklistDigest": cl_digest,
            "items": {}, "points": review.get("points", {}),
        }
    if review.get("final") and action != "reopen":
        raise RevisionConflictError("Reopen the review before recording further changes.")
    actor = ROLE_ACTOR[role]
    requested_by = str(command.get("requestedBy") or command.get("actor") or "").strip()
    reference = required_text(command, "reference")
    next_gen = current_gen + 1 if action in {"prepared", "reviewed", "final", "reopen"} else current_gen
    recorded = {"actor": actor, "role": role, "approvalSource": approval_source,
                "reference": reference, "date": now_local(),
                "revision": eng["revision"], "reviewGeneration": next_gen,
                "evidenceDigest": ev_digest, "checklistDigest": cl_digest}
    if principal:
        recorded["principal"] = principal
    if requested_by:
        recorded["requestedBy"] = requested_by
    items, points = review["items"], review["points"]
    summary = reference
    if action == "check":
        item_id = command.get("item")
        result = command.get("result")
        if item_id not in checklist or result not in {"Passed", "Open", "N/A", "Pending"}:
            raise ValueError("Choose a checklist item and a valid outcome.")
        definition = checklist[item_id]
        extra = {}
        if result == "N/A":
            if not checklist_allows_na(eng, definition):
                raise ValueError("This checklist item requires a recorded result.")
            extra["naReason"] = reference
        if item_id == "SR-01" and result == "Passed" and not confirmed_materiality(eng):
            raise ValueError("Confirm materiality for this engagement before passing the check.")
        if definition.get("requiresCheck") and result == "Passed":
            ref = required_text(command, "checkRef")
            output = check_output(child, ref)
            _require_current_check(output, eng)
            extra.update(checkRef=ref, checkSha256=file_hash(output))
        items[item_id] = dict(recorded, result=result, **extra)
        review.pop("reviewed", None)
        summary = f"{definition['title']} - {result}. {reference}"
    elif action == "raise":
        severity = command.get("severity")
        if severity not in {"Blocking", "Advisory"}:
            raise ValueError("Choose Blocking or Advisory.")
        title = required_text(command, "title")
        point_id = "RP-" + digest(command["id"])[:16].upper()
        points[point_id] = dict(recorded, title=title, severity=severity)
        review.pop("reviewed", None)
        summary = f"{point_id} ({severity}) - {title}. {reference}"
    elif action == "clear":
        point_id = command.get("item")
        if point_id not in points or points[point_id].get("cleared"):
            raise ValueError("Choose an open review point.")
        point = points[point_id]
        prep = review.get("prepared", {})
        if principal and prep.get("principal") and principal == prep.get("principal"):
            raise ApprovalRequiredError("The preparer cannot clear review points on their own submission.")
        if requested_by and prep.get("requestedBy") and requested_by.casefold() == prep.get("requestedBy").casefold():
            raise ApprovalRequiredError("The preparer cannot clear review points on their own submission.")
        clear_evidence = _verify_review_clear_evidence(child, eng, command)
        if principal and point.get("principal") and principal == point.get("principal") and not clear_evidence:
            raise ApprovalRequiredError(
                "Clearing a review point raised by the same principal requires a distinct reviewer or verified checkRef/evidenceRef."
            )
        points[point_id]["cleared"] = dict(recorded, **clear_evidence)
        review.pop("reviewed", None)
        summary = f"{point_id} cleared. {reference}"
    elif action == "prepared":
        if not confirmed_materiality(eng):
            raise ValueError("Confirm and sync engagement materiality first.")
        if not eng.get("sections"):
            raise ValueError("Sync at least one configured audit section before submitting for review.")
        require_paper_dates(eng, _day(recorded["date"]))
        review["prepared"] = recorded
        review.pop("reviewed", None)
        review.pop("final", None)
    elif action in {"reviewed", "final"}:
        prep = review.get("prepared", {})
        if prep.get("role") != "preparer":
            raise ValueError("Record a current preparer submission first.")
        if (prep.get("revision") != eng["revision"]
                or (prep.get("evidenceDigest") and prep.get("evidenceDigest") != ev_digest)
                or (prep.get("checklistDigest") and prep.get("checklistDigest") != cl_digest)):
            raise RevisionConflictError("The preparer submission is stale. Re-prepare the current revision.")
        if principal and prep.get("principal") and principal == prep.get("principal"):
            raise ApprovalRequiredError(f"{action.title()} sign-off must be recorded by a different identity than the preparer.")
        if requested_by and prep.get("requestedBy") and requested_by.casefold() == prep.get("requestedBy").casefold():
            raise ApprovalRequiredError(f"{action.title()} sign-off must be recorded by a different person than the preparer.")
        require_clear(child, eng, review, checklist)
        require_paper_dates(eng, _day(recorded["date"]))
        if action == "final":
            rev_rec = review.get("reviewed", {})
            if rev_rec.get("role") != "reviewer":
                raise ValueError("Record current senior review approval first.")
            if principal and rev_rec.get("principal") and principal == rev_rec.get("principal"):
                raise ApprovalRequiredError("Final sign-off must be recorded by a different identity than the senior reviewer.")
            if requested_by and rev_rec.get("requestedBy") and requested_by.casefold() == rev_rec.get("requestedBy").casefold():
                raise ApprovalRequiredError("Final sign-off must be recorded by a different person than the senior reviewer.")
            if (rev_rec.get("revision") != eng["revision"]
                    or (rev_rec.get("evidenceDigest") and rev_rec.get("evidenceDigest") != ev_digest)
                    or (rev_rec.get("checklistDigest") and rev_rec.get("checklistDigest") != cl_digest)
                    or rev_rec.get("reviewGeneration", 0) <= prep.get("reviewGeneration", 0)):
                raise RevisionConflictError("Senior review approval is stale for this revision or generation.")
        review[action] = recorded
    elif action == "reopen":
        review = {
            "revision": eng["revision"], "reviewGeneration": next_gen,
            "evidenceDigest": ev_digest, "checklistDigest": cl_digest,
            "items": {}, "points": points,
        }
    else:
        raise ValueError("Unknown review action.")

    review["revision"] = eng["revision"]
    review["reviewGeneration"] = next_gen
    review["evidenceDigest"] = ev_digest
    review["checklistDigest"] = cl_digest

    labels = {
        "check": "Recorded checklist result", "raise": "Raised senior review point", "clear": "Cleared senior review point",
        "prepared": "Submitted for senior review", "reviewed": "Recorded senior review approval",
        "final": "Recorded partner final sign-off", "reopen": "Reopened senior review",
    }
    return append_history(child, {
        "id": command["id"], "phase": "09 - Close-out", "actor": actor,
        "action": labels[action], "summary": summary, "sources": [f"Evidence or reason: {reference}", f"Approval: {approval_source}"],
        "evidenceStatus": "Open" if action == "raise" or command.get("result") == "Open" else "Attempted",
        "review": review, "reviewGeneration": next_gen, "commandHash": digest(command),
    })


def seal_path(child: Path) -> Path:
    return child / "07_Review_Closeout" / "seal.json"


def file_manifest(root: Path, exclude=None) -> list[dict]:
    return sorted(({"path": path.relative_to(root).as_posix(),
                    "bytes": path.stat().st_size, "sha256": file_hash(path)}
                   for path in walk_files(root) if path != exclude),
                  key=lambda item: item["path"])


def verify_snapshot(package: Path, expected_hash: str, *, engagement_id: str, revision: str) -> dict:
    manifest_path = package / "manifest.json"
    if file_hash(manifest_path) != expected_hash:
        raise ValueError("The archive manifest hash does not match.")
    manifest = load_json(manifest_path, {})
    if manifest.get("engagementId") != engagement_id or manifest.get("revision") != revision:
        raise ValueError("The archive belongs to a different engagement or revision.")
    if {path.name for path in package.iterdir()} != {"manifest.json", "files"}:
        raise ValueError("The archive package contains unexpected entries.")
    if not (package / "files").is_dir() or manifest_path.is_symlink():
        raise ValueError("The archive package layout is invalid.")
    actual = {entry["path"]: entry for entry in file_manifest(package / "files")}
    expected = {entry["path"]: entry for entry in manifest["files"]}
    missing = sorted(expected.keys() - actual.keys())
    extra = sorted(actual.keys() - expected.keys())
    changed = sorted(path for path in expected.keys() & actual.keys() if actual[path] != expected[path])
    if missing or extra or changed:
        raise ValueError(f"Archive verification failed. Missing: {missing}; extra: {extra}; changed: {changed}.")
    return {"status": "Verified", "files": len(actual), "revision": revision}


def archive_event(command: dict, action: str, approval_source: str) -> dict:
    return {"id": command["id"], "actor": str(command.get("actor") or ROLE_ACTOR["partner"]), "action": action,
            "timestamp": now_local(), "isoTimestamp": now_iso(), "phase": "09 - Close-out",
            "section": "Archive", "evidenceStatus": "Attempted",
            "summary": required_text(command, "reference"), "sources": [approval_source],
            "commandHash": digest(command)}


def seal_engagement(child: Path, eng: dict, command: dict, approval_source: str) -> dict:
    ensure_writable(child)
    review = eng.get("review", {})
    ev_digest = evidence_digest(child)
    cl_digest = checklist_digest()
    final_rec = review.get("final", {})
    if (eng.get("reviewStale")
            or review.get("revision") != eng["revision"]
            or final_rec.get("role") != "partner"
            or (final_rec.get("evidenceDigest") and final_rec.get("evidenceDigest") != ev_digest)
            or (final_rec.get("checklistDigest") and final_rec.get("checklistDigest") != cl_digest)):
        raise ValueError("Record partner sign-off on this revision before sealing.")
    require_clear(child, eng, review, load_checklist())
    record = archive_event(command, "Sealed the engagement file", approval_source)
    parent = ROOT / "_archives" / eng["id"]
    parent.mkdir(parents=True, exist_ok=True)
    package = parent / uuid.uuid4().hex
    snapshot = package / "files"
    snapshot.mkdir(parents=True)
    files = file_manifest(child, exclude=seal_path(child))
    if any(Path(entry["path"]).name.startswith("~$") for entry in files):
        raise WorkspaceBusyError("Close Excel workbooks and retry sealing. A temporary owner file is present.")
    for entry in files:
        relative = Path(entry["path"])
        destination = snapshot / relative
        destination.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(child / relative, destination)
    manifest = {"engagementId": eng["id"], "revision": eng["revision"], "event": record, "files": files}
    manifest_path = package / "manifest.json"
    save_json(manifest_path, manifest)
    manifest_hash = file_hash(manifest_path)
    verify_snapshot(package, manifest_hash, engagement_id=eng["id"], revision=eng["revision"])
    current = read_engagement(child)
    if current["revision"] != eng["revision"] or current["reviewEventId"] != eng["reviewEventId"]:
        raise ValueError("The signed-off revision changed while sealing. Review it before retrying.")
    require_clear(child, current, current["review"], load_checklist())
    if files != file_manifest(child, exclude=seal_path(child)):
        raise ValueError("Engagement files changed while the archive was being prepared. Recheck before retrying.")
    state = seal_state(child)
    state.update(format=2, sealed=True, sealedAt=record["timestamp"], verifiedAt=now_iso(),
                 revision=eng["revision"], manifest=str(manifest_path.relative_to(ROOT)), manifestSha256=manifest_hash,
                 events=[*state.get("events", []), record])
    save_json(seal_path(child), state)
    return record


def verify_archive_package(state: dict, engagement_id: str) -> tuple[Path, dict]:
    if state.get("format") != 2:
        raise ValueError("No v16 archive snapshot is available. Legacy seals require review before resealing.")
    manifest = (ROOT / state["manifest"]).resolve()
    parent = (ROOT / "_archives" / engagement_id).resolve()
    if manifest.parent.parent != parent or manifest.name != "manifest.json":
        raise ValueError("The archive manifest is outside this engagement's archive.")
    verification = verify_snapshot(manifest.parent, state["manifestSha256"],
                                   engagement_id=engagement_id, revision=state["revision"])
    return manifest, verification


def verify_archive(child: Path, eng: dict) -> dict:
    manifest, verification = verify_archive_package(seal_state(child), eng["id"])
    verification["workingCopyMatches"] = archive_working_copy_matches(child, manifest)
    return verification


def archive_working_copy_matches(child: Path, manifest: Path) -> bool:
    return file_manifest(child, exclude=seal_path(child)) == load_json(manifest, {})["files"]


def unseal_engagement(child: Path, eng: dict, command: dict, approval_source: str) -> dict:
    state = seal_state(child)
    if not state.get("sealed"):
        raise ValueError("The engagement file is not sealed.")
    recovery = command["action"] == "recover-archive"
    record = archive_event(command, "Reopened after archive verification failed" if recovery
                           else "Reopened the sealed engagement file", approval_source)
    if recovery:
        if state.get("format") != 2:
            raise ValueError("Archive recovery requires an existing format-2 seal.")
        try:
            verify_archive_package(state, eng["id"])
        except RECORD_READ_ERRORS as exc:
            record["archiveRecovery"] = {
                "manifest": state.get("manifest"), "manifestSha256": state.get("manifestSha256"),
                "revision": state.get("revision"), "status": "Verification failed",
                "failureType": type(exc).__name__,
            }
        else:
            raise ValueError("The archive verifies. Use the standard reopening request.")
    elif state.get("format") == 2:
        try:
            manifest, _ = verify_archive_package(state, eng["id"])
        except RECORD_READ_ERRORS as exc:
            raise ValueError("Archive verification failed. Use the separate archive recovery request.") from exc
        if not archive_working_copy_matches(child, manifest):
            if command.get("acknowledgeDivergence") is True:
                record["workingCopyDiverged"] = True
            else:
                raise ValueError(
                    "Working copy diverges from the archived snapshot. "
                    "Acknowledge divergence explicitly to unseal."
                )
    else:
        state["legacySeal"] = dict(state)
    state.update(sealed=False, generation=uuid.uuid4().hex,
                 events=[*state.get("events", []), record])
    save_json(seal_path(child), state)
    return record


def prepare_opex(child: Path, eng: dict, command: dict, role: str, approval_source: str) -> dict:
    from opex_pack import RESULT, SECTION, WORKBOOK, prepare

    ensure_writable(child)
    if not confirmed_materiality(eng):
        raise ValueError("Confirm engagement materiality before building the operating expenses paper.")
    previous = eng.get("opexPack")
    replacement_for = command.get("replacementFor")
    if previous and (not previous["stale"] or replacement_for != previous["manifestSha256"]):
        raise ValueError("An operating expenses selection already exists. Review it before replacing any samples.")
    if replacement_for and not previous:
        raise ValueError("The previous operating expenses selection is unavailable.")
    if any(str(row.get("section")) == SECTION for row in (*eng["tbRecons"], *eng["samples"])):
        raise ValueError("An operating expenses reconciliation or sample is already on file.")
    work = child / "04_Working_Papers"
    if work.resolve().parent != child.resolve():
        raise ValueError("The working paper directory must be inside the engagement.")
    folder = work / ("OPEX-" + digest(command["id"])[:16])
    temporary = ROOT / "_engine" / ("opex-stage-" + uuid.uuid4().hex)
    prepared = prepare(child, eng, temporary)
    current = read_engagement(child)
    if current["revision"] != eng["revision"] or current["reviewEventId"] != eng["reviewEventId"]:
        raise ValueError("The engagement changed during preparation. Refresh before trying again.")
    work.mkdir(exist_ok=True)
    temporary.rename(folder)
    pack = {"manifest": (folder / RESULT).relative_to(child).as_posix(),
            "manifestSha256": file_hash(folder / RESULT),
            "workbook": (folder / WORKBOOK).relative_to(child).as_posix(),
            "selected": len(prepared["samples"])}
    if previous:
        pack["supersedes"] = previous["manifest"]
    try:
        return append_history(child, {"id": command["id"], "actor": ROLE_ACTOR[role], "phase": "06 - Build working papers",
            "section": SECTION, "action": "Prepared draft operating expenses working paper",
            "summary": f"{len(prepared['recons'])} accounts reconciled; {pack['selected']} items selected. Documentary testing outstanding.",
            "sources": [*prepared["sources"], f"Approval: {approval_source}"], "output": pack["workbook"],
            "evidenceStatus": "Attempted", "opexPack": pack,
            "substantiveGeneration": eng.get("substantiveGeneration", 0) + 1,
            "reviewGeneration": eng.get("reviewGeneration", 0) + 1,
            "commandHash": digest(command)})
    except Exception:
        folder.rename(temporary)
        raise


def approval_registry_path() -> Path:
    return ROOT / "_engine" / "approval-principals.json"


def approval_identity_status() -> dict:
    path = approval_registry_path()
    if not path.is_file():
        return {"mode": "manual", "principals": []}
    from approval_receipts import registry_status
    return registry_status(load_json(path, {}))


def apply_app_command(command: dict, *, role=None, approval_source=None, approval_receipt=None) -> dict:
    child = engagement_dir(command["folder"])
    eng = read_engagement(child)
    if eng["id"] != command.get("engagementId") or not re.fullmatch(r"CMD-[a-zA-Z0-9-]{8,80}", command.get("id", "")):
        raise ValueError("The command does not match the selected engagement.")
    action = command["action"]
    registry = approval_registry_path()
    signed_required = registry.exists() or registry.with_name("require-signed-approvals").is_file()
    changes = command.get("changes")
    materiality_confirmation = action == "sync" and isinstance(changes, dict) and changes.get("materialityConfirmedBy")
    principal = None
    if signed_required and (action in APP_ROLES or materiality_confirmation):
        if not registry.is_file():
            raise ValueError("Signed approvals are required, but the approval identity registry is unavailable.")
        from approval_receipts import verify_receipt
        role, approval_source, principal = verify_receipt(load_json(registry, {}), approval_receipt, digest(command))
    refuse_future_approval(approval_source)
    if action in APP_ROLES:
        require_role(action, role, approval_source)
    elif action not in {"sync", "verify-archive", "requests"}:
        raise ValueError("Unknown app action.")
    prior = next((event for event in eng["history"] if event["id"] == command["id"]), None)
    if prior:
        if prior.get("commandHash") and prior["commandHash"] != digest(command):
            raise ValueError("This command ID was already used for a different request.")
        return prior
    if command.get("revision") != eng["revision"]:
        raise RevisionConflictError("The engagement changed. Refresh and review the latest version before submitting.")
    if action == "sync":
        changes = command.get("changes")
        if isinstance(changes, dict) and changes.get("materialityConfirmedBy"):
            if role != "partner" or not str(approval_source or "").strip():
                raise ApprovalRequiredError("Materiality confirmation needs partner authorization.")
        return apply_app_update(child, eng, command, role, approval_source)
    if action == "requests":
        if role is not None and role not in set(ROLE_ACTOR):
            raise ApprovalRequiredError("Unknown role for evidence request update.")
        req_payload = {
            "folder": command["folder"],
            "revision": command.get("revision"),
            "actor": command.get("actor") or ROLE_ACTOR.get(role, "App change request"),
            "commandId": command["id"],
            "commandHash": digest(command),
        }
        if "requests" in command:
            req_payload["requests"] = command["requests"]
        if "request" in command:
            req_payload["request"] = command["request"]
        res = save_requests(req_payload)
        return {"id": command["id"], "action": "Saved evidence requests", **res}
    if action == "verify-archive":
        return {"id": command["id"], "action": "Verified engagement archive", **verify_archive(child, eng)}
    if command.get("reviewEventId", "") != eng["reviewEventId"]:
        raise RevisionConflictError("Review changed. Refresh before submitting another review update.")
    if command.get("reviewGeneration") is not None and command.get("reviewGeneration") != eng.get("reviewGeneration", 0):
        raise RevisionConflictError("Review generation changed. Refresh before submitting another review update.")
    if principal and action in {"reviewed", "final", "seal"}:
        predecessors = {"reviewed": ("prepared",), "final": ("prepared", "reviewed"),
                        "seal": ("prepared", "reviewed", "final")}[action]
        identities = [eng["review"].get(stage, {}).get("principal") for stage in predecessors]
        must_differ = identities if action != "seal" else identities[:2]
        if any(not identity for identity in identities) or len(set(identities)) != len(identities) or principal in must_differ:
            raise ValueError("Record independent review stages using distinct enrolled identities.")
    if action == "prepare-opex":
        return prepare_opex(child, eng, command, role, approval_source)
    if action == "seal":
        return seal_engagement(child, eng, command, approval_source)
    if action in {"unseal", "recover-archive"}:
        return unseal_engagement(child, eng, command, approval_source)
    return apply_review(child, eng, command, role, approval_source, principal)


def render_engagement_md(eng: dict) -> str:
    mat = eng.get("materiality", {})
    om = mat.get("om") or "TO BE CONFIRMED BY PARTNER"
    pm = mat.get("pm") or "TO BE CONFIRMED BY PARTNER"
    ct = mat["ct"] if str(mat.get("ct", "")).strip() else "TO BE CONFIRMED BY PARTNER"
    lines = [
        f"# ENGAGEMENT: {eng['clientName']} (FY{eng['fy']})",
        "",
        f"> **STATUS: {eng.get('status', 'DRAFT')}**",
        "",
        "## 1. Core Engagement Details",
        f"- **Engagement ID:** `{eng['id']}`",
        f"- **Client Legal Name:** {eng['clientName']}",
        f"- **Short Name / Code:** {eng['shortName']}",
        f"- **Financial Year:** FY{eng['fy']}",
        f"- **Year-End Date:** {eng.get('yearEnd') or 'To confirm'}",
        f"- **Reporting Framework:** {eng.get('framework') or 'IFRS for SMEs'}",
        f"- **Currency:** {eng.get('currency') or DEFAULT_CURRENCY}",
        f"- **Status:** {eng.get('status') or 'DRAFT'}",
        f"- **Preparer:** {eng.get('preparer') or 'Unassigned'}",
        f"- **First Reviewer:** {eng.get('reviewer') or 'To confirm'}",
        f"- **CaseWare Path:** `{eng.get('caseWarePath') or 'Not linked yet'}`",
        f"- **Archive:** {'SEALED ' + (eng.get('sealedAt') or '') if eng.get('sealed') else 'Not sealed'}",
        "",
        "## 2. Materiality (Never Hardcoded — Confirm Per Engagement)",
        f"- **Overall Materiality (OM):** {om}",
        f"- **Performance Materiality (PM):** {pm}",
        f"- **Clearly Trivial (CT):** {ct}",
        "",
        "## 3. Folder Map (Inside Audit Workspace)",
    ]
    for sf in SUBFOLDERS:
        lines.append(f"- `{sf}/`")
    if eng.get("pyNotes"):
        lines += ["", "## 4. Prior-Year & Planning Notes", eng["pyNotes"]]
    lines += ["", f"_Last updated: {now_local()}_"]
    return "\n".join(lines) + "\n"


def refresh_engagement_md(child: Path) -> None:
    path = child / "ENGAGEMENT.md"
    ensure_writable(child)
    eng = read_engagement(child)
    generated = render_engagement_md(eng)
    if not path.is_file():
        path.write_text(generated, encoding="utf-8")
        return
    original = path.read_text(encoding="utf-8")
    previous = original
    for line in generated.splitlines():
        if line.startswith(("# ENGAGEMENT:", "> **STATUS:")):
            prefix = line.split(":", 1)[0] + ":"
        elif line.startswith("- **") and ":**" in line:
            prefix = line.split(":**", 1)[0] + ":**"
        else:
            continue
        previous = re.sub(r"(?m)^" + re.escape(prefix) + r".*$", lambda _: line, previous, count=1)
    if original != previous:
        path.write_text(previous, encoding="utf-8")


def normalize_fy(value) -> str:
    raw = str(value or "").strip()
    match = re.fullmatch(r"(?:FY\s*[-_/]?\s*)?(\d{4})", raw, flags=re.I)
    if not match:
        raise ValueError("Choose a four-digit financial year (for example, 2026 or FY2026).")
    return match.group(1)


def init_engagement(args) -> dict:
    if not re.fullmatch(r"[^\W_][\w .-]*", str(args.short_name or "")):
        raise ValueError("Choose a short name starting with a letter or number and a four-digit financial year.")
    args.fy = normalize_fy(args.fy)
    folder_name = slug_folder(args.short_name, args.fy)
    eng_dir = ROOT / folder_name
    if eng_dir.resolve().parent != ROOT.resolve():
        raise ValueError("Engagement folder must stay in External Auditor Framework.")
    materiality = {key: getattr(args, key) if getattr(args, key) is not None else ""
                   for key in ("om", "pm", "ct")}
    validate_materiality(materiality, allow_blank=True)
    eng_file = eng_dir / "engagement.json"
    eng_id = "eng-" + uuid.uuid4().hex
    if eng_file.exists():
        eng = read_engagement(eng_dir)
        if (eng["clientName"].casefold(), eng["fy"]) != (args.client_name.strip().casefold(), args.fy):
            raise ValueError("That engagement folder belongs to a different client.")
        return eng
    else:
        for sf in SUBFOLDERS:
            (eng_dir / sf).mkdir(parents=True, exist_ok=True)
        prefs = load_preferences()
        ref_scheme = str(getattr(args, "reference_scheme", "") or prefs.get("defaultReferenceScheme") or "international").strip().lower()
        if ref_scheme not in {"caseware", "international"}:
            raise ValueError("referenceScheme must be 'caseware' or 'international'.")
        jurisdiction = str(getattr(args, "jurisdiction_profile", "") or "").strip()
        from standards import is_south_africa
        home_currency = "ZAR" if is_south_africa({"jurisdictionProfile": jurisdiction}) else prefs.get("currency")
        currency = str(getattr(args, "currency", "") or home_currency or DEFAULT_CURRENCY).strip().upper() or DEFAULT_CURRENCY
        preparer = str(prefs.get("preparerInitials") or prefs.get("preparerName") or "").strip()
        eng = {
            "id": eng_id,
            "folderName": folder_name,
            "folderPath": str(eng_dir),
            "clientName": args.client_name,
            "shortName": args.short_name,
            "fy": args.fy,
            "yearEnd": args.year_end or "",
            "framework": args.framework or prefs.get("reportingFramework") or "IFRS for SMEs",
            "currency": currency,
            "referenceScheme": ref_scheme,
            "jurisdictionProfile": jurisdiction,
            "firmName": str(prefs.get("firmName") or "").strip(),
            "priorClientTerms": list(prefs.get("priorClientTerms") or []),
            "status": "DRAFT",
            "preparer": preparer,
            "reviewer": args.reviewer or "",
            "caseWarePath": args.caseware_path or "",
            "materiality": materiality,
            "pyNotes": args.py_notes or "",
            "planning": {
                "engagementProfile": {
                    "engagementType": "",
                    "mandate": "",
                    "continuanceOrAcceptance": "",
                    "teamResponsibilities": "",
                    "timetable": "",
                    "approvalEvidence": "",
                },
            },
            "sections": [],
            "exceptions": [],
            "journals": [],
            "tbRecons": [],
            "samples": [],
            "reviewChecklist": [],
            "reviewNotes": [],
            "completion": {
                "events": [],
                "related": [],
                "representations": {},
                "goingConcern": {},
                "reporting": {
                    "opinion": "",
                    "opinionBasis": "",
                    "opinionBy": "",
                    "opinionDate": "",
                    "checklist": {},
                },
            },
            "signoff": {"preparer": "", "preparerDate": "", "firstReviewer": "", "firstReviewDate": "", "finalApprover": "", "finalDate": ""},
            "createdAt": now_local(),
            "updatedAt": now_local(),
        }
        save_json(eng_file, eng)
        (eng_dir / "ENGAGEMENT.md").write_text(render_engagement_md(eng), encoding="utf-8")
        append_history(eng_dir, {
            "actor": "External Audit agent",
            "phase": "00 - Governance & Setup",
            "section": "Engagement",
            "action": "Initialized isolated engagement workspace",
            "summary": f"Created isolated folder '{folder_name}' with 7 structured audit subfolders and ENGAGEMENT.md. Materiality left blank until confirmed by partner.",
            "decisions": [
                f"Client: {args.client_name} (FY{args.fy})",
                f"Framework: {eng['framework']}",
                "Working-draft policy active; originals preserved (append-only, no delete)",
            ],
            "sources": ["Firm Preferences"],
            "checks": ["Folder isolation verified", "Materiality not hardcoded"],
            "output": str(eng_dir / "ENGAGEMENT.md"),
            "evidenceStatus": "Attempted",
        })

    sync_all(DEFAULT_APP_DIR, DEFAULT_SYNC_DIR)
    index = load_json(INDEX_FILE, {})
    index["activeEngagementId"] = eng["id"]
    save_json(INDEX_FILE, index)
    return eng


def _roll_forward_open_item(item):
    if isinstance(item, dict):
        return {
            **_roll_forward_fields(item, ("id", "title", "description", "note", "section", "accountCode", "reason")),
            "carriedFromPy": True,
        }
    return str(item).strip()


def _roll_forward_fields(record: dict, fields) -> dict:
    return {key: record[key] for key in fields if key in record and isinstance(record[key], (str, bool, int, float))}


def _next_year_end(year_end: str) -> str:
    raw = str(year_end or "").strip().replace("/", "-")
    if not raw or not re.fullmatch(r"\d{4}-\d{2}-\d{2}", raw):
        return ""
    d = dt_date.fromisoformat(raw)
    next_year = d.year + 1
    max_day = calendar.monthrange(next_year, d.month)[1]
    month_end = d.day == calendar.monthrange(d.year, d.month)[1]  # 28 February 2027 is followed by 29 February 2028.
    return dt_date(next_year, d.month, max_day if month_end else min(d.day, max_day)).isoformat()


def _match_journal_account_code(raw_account: str, account_map: dict[str, dict], name_index: dict[str, str]) -> str:
    text = str(raw_account or "").strip()
    if not text:
        return ""
    if text in account_map:
        return text
    # Handle labels like "7500 - Freight" or "6300: Trade Payables"
    head = re.split(r"\s*[-:–—]\s*|\s+", text, maxsplit=1)[0].strip()
    if head and head in account_map:
        return head
    lower = text.casefold()
    if lower in name_index:
        return name_index[lower]
    return head or text


POSTED_JOURNAL_STATUSES = {"Adjusted", "Posted"}


def _lead_account_code(acct: dict) -> str:
    return next((str(acct[key]).strip() for key in ("code", "accountCode", "account", "acct", "accountNumber")
                 if str(acct.get(key) or "").strip()), "")


def _lead_account_name(acct: dict) -> str:
    return next((str(acct[key]).strip() for key in ("name", "accountName", "description", "label")
                 if str(acct.get(key) or "").strip()), "")


def _posted_journal_effects(journals: list, account_map: dict, name_index: dict) -> dict:
    """Net effect of every posted journal by account code.

    The lead sheets, the statements tie-out and next year's comparatives all use this
    one rule: only journals marked Adjusted or Posted change a balance.
    """
    effects: dict[str, dict] = {}
    applied: list[str] = []
    problems: list[str] = []
    for jnl in journals or []:
        if not isinstance(jnl, dict) or str(jnl.get("status") or "").strip() not in POSTED_JOURNAL_STATUSES:
            continue
        jid = str(jnl.get("id") or "").strip()
        try:
            lines = [
                (sign, str(jnl.get(f"{side}Account") or "").strip(), _parse_positive_journal_amount(
                    jnl.get(f"{side}Amount") if jnl.get(f"{side}Amount") not in (None, "") else jnl.get("amount"),
                    f"Journal {jid} {side}Amount"))
                for side, sign in (("dr", 1), ("cr", -1))
            ]
        except ValueError as exc:
            problems.append(str(exc))
            continue
        codes = [_match_journal_account_code(account, account_map, name_index) for _, account, _ in lines]
        if not all(codes):
            problems.append(f"Journal {jid}: name the accounts to debit and credit")
            continue
        for (sign, account, amount), code in zip(lines, codes):
            if code not in account_map:
                problems.append(f"Journal {jid}: account {account} is not on the trial balance or a lead sheet")
            effect = effects.setdefault(code, {"amount": Decimal(0), "refs": [], "account": account})
            effect["amount"] += sign * amount
            if jid and jid not in effect["refs"]:
                effect["refs"].append(jid)
        if jid:
            applied.append(jid)
    return {"effects": effects, "applied": applied, "problems": problems}


def _tb_row_balance(row: dict, code: str) -> Decimal:
    if row.get("tbBalance") is not None:
        return _decimal(row.get("tbBalance"), f"TB {code} balance")
    if row.get("balance") is not None:
        return _decimal(row.get("balance"), f"TB {code} balance")
    return _decimal(row.get("debit", 0), f"TB {code} debit") - _decimal(row.get("credit", 0), f"TB {code} credit")


def _tb_source_rows(child: Path | None, eng: dict) -> tuple[list[dict], str]:
    """Current-year trial balance rows: the import, or the reconciled balances when there is none."""
    if child is not None:
        store = load_json(_batches_path(child, "tb"), {"batches": []})
        rows = [
            row for batch in (store.get("batches") if isinstance(store, dict) else None) or [] if isinstance(batch, dict)
            for row in batch.get("rows") or [] if isinstance(row, dict)
        ]
        if rows:
            return rows, "trial balance import"
    rows = [row for row in eng.get("tbRecons") or []
            if isinstance(row, dict) and row.get("inTb") is not False and _has_value(row.get("tbBalance"))]
    return rows, "TB-GL reconciliation" if rows else ""


def carry_journals_to_lead_sheets(sections: list, journals: list, tb_rows: list) -> tuple[list, list[str]]:
    """Set Unadjusted, Adjustments and Final on every lead-sheet account a posted journal touches.

    Safe to repeat: the unadjusted balance is kept, so the result doesn't depend on how
    often it runs. Accounts without journals are left as the preparer entered them.
    Returns the sections and the codes of those that changed.
    """
    tb_balances: dict[str, Decimal] = {}
    known: dict[str, dict] = {}
    names: dict[str, str] = {}
    for row in tb_rows or []:
        code = str(row.get("accountCode") or row.get("code") or "").strip()
        name = str(row.get("accountName") or row.get("name") or "").strip()
        if not code:
            continue
        try:
            tb_balances[code] = tb_balances.get(code, Decimal(0)) + _tb_row_balance(row, code)
        except EngineError:
            continue
        known[code] = row
        if name:
            names[name.casefold()] = code
    for sec in sections or []:
        lead = sec.get("leadSheet") if isinstance(sec, dict) else None
        for acct in (lead.get("accounts") if isinstance(lead, dict) else None) or []:
            if isinstance(acct, dict) and _lead_account_code(acct):
                known.setdefault(_lead_account_code(acct), acct)
                if _lead_account_name(acct):
                    names.setdefault(_lead_account_name(acct).casefold(), _lead_account_code(acct))
    effects = _posted_journal_effects(journals, known, names)["effects"]

    result, changed = [], []
    for sec in sections or []:
        lead = sec.get("leadSheet") if isinstance(sec, dict) else None
        accounts = lead.get("accounts") if isinstance(lead, dict) else None
        if not isinstance(accounts, list):
            result.append(sec)
            continue
        seen: set[str] = set()
        rows, movement, touched = [], Decimal(0), False
        for acct in accounts:
            code = _lead_account_code(acct) if isinstance(acct, dict) else ""
            effect = effects.get(code) if code and code not in seen else None
            seen.add(code)
            updated = _adjusted_lead_account(acct, effect, tb_balances.get(code)) if isinstance(acct, dict) else None
            if updated is None or updated[0] == acct:
                rows.append(acct)
                continue
            rows.append(updated[0])
            movement += updated[1]
            touched = True
        if not touched:
            result.append(sec)
            continue
        lead = {**lead, "accounts": rows}
        if lead.get("totalCy") not in (None, ""):
            try:
                lead["totalCy"] = _money(_decimal(lead["totalCy"], "Lead sheet total") + movement)
            except EngineError:
                pass
        result.append({**sec, "leadSheet": lead})
        changed.append(str(sec.get("code") or sec.get("areaId") or "section"))
    return result, changed


def _adjusted_lead_account(acct: dict, effect: dict | None, tb_balance: Decimal | None) -> tuple[dict, Decimal] | None:
    """Return (account with journals, change in its current-year figure), or None to leave it alone."""
    carried = isinstance(acct.get("adjustmentRefs"), list)
    if effect is None and not carried:
        return None

    def figure(*keys) -> Decimal | None:
        for key in keys:
            if acct.get(key) not in (None, ""):
                return _decimal(acct[key], f"Lead sheet {_lead_account_code(acct)} {key}")
        return None

    try:
        recorded = figure("adjustments") or Decimal(0)
        before = figure("cy", "final", "currentYear", "cyBalance", "currentYearBalance")
        unadjusted = figure("unadjusted")
        if unadjusted is None:
            unadjusted = before - recorded if before is not None else figure("balance", "tb", "tbBalance")
        prior = figure("py", "priorYear", "pyBalance", "prior", "priorYearBalance") or Decimal(0)
    except EngineError:
        return None
    if unadjusted is None:
        unadjusted = tb_balance if tb_balance is not None else Decimal(0)
    if before is None:
        before = unadjusted + recorded
    amount = effect["amount"] if effect else Decimal(0)
    if tb_balance is not None:
        close = Decimal("0.005")
        if abs(unadjusted - tb_balance) > close:
            if abs(unadjusted + tb_balance) <= close:
                amount = -amount  # the lead sheet shows this credit balance as a positive figure
            elif not carried and abs(unadjusted - tb_balance - amount) <= close:
                unadjusted = tb_balance  # the balance entered already included the journals
            elif not carried and abs(unadjusted + tb_balance + amount) <= close:
                unadjusted, amount = -tb_balance, -amount
    final = unadjusted + amount
    updated = {
        **acct, "unadjusted": _money(unadjusted), "adjustments": _money(amount),
        "final": _money(final), "cy": _money(final), "adjustmentRefs": list(effect["refs"]) if effect else [],
    }
    if acct.get("variance") not in (None, ""):
        updated["variance"] = _money(final - prior)
    if acct.get("variancePct") not in (None, "") and prior:
        updated["variancePct"] = _money((final - prior) / abs(prior) * 100)
    return updated, final - before


def adjusted_trial_balance(eng: dict, child: Path | None) -> dict | None:
    """The trial balance after posted journals, or None when the file holds no trial balance."""
    rows, source = _tb_source_rows(child, eng)
    if not rows:
        return None
    try:
        return {**_extract_final_adjusted_tb(child, eng, tb_rows=rows, require_balance=False), "source": source}
    except EngineError:
        return None


def _account_key(value) -> str:
    """Match 001000 with 1000, as spreadsheets drop leading zeros."""
    text = str(value or "").strip()
    return text.lstrip("0") or "0" if text.isdigit() else text.casefold()


def _account_sections(eng: dict) -> dict[str, set[str]]:
    """Account keys each section covers. A section out of scope counts only with a recorded reason."""
    covered: dict[str, set[str]] = {}
    for sec in eng.get("sections") or []:
        if not isinstance(sec, dict):
            continue
        lead = sec.get("leadSheet") if isinstance(sec.get("leadSheet"), dict) else {}
        out_of_scope = sec.get("scoped") is False or (
            sec.get("scoped") is not True and (sec.get("dormantTemplate") is True or lead.get("dormantTemplate") is True))
        if out_of_scope and not any(has_reference(holder.get(key)) for holder in (sec, lead)
                                    for key in ("scopeNote", "rationale", "dormantRationale")):
            continue
        section_code = str(sec.get("code") or sec.get("areaId") or "").strip()
        keys = covered.setdefault(section_code, set())
        for acct in [*(lead.get("accounts") or []), *(sec.get("accounts") if isinstance(sec.get("accounts"), list) else [])]:
            if isinstance(acct, dict):
                code, name = _lead_account_code(acct), _lead_account_name(acct)
                keys.update(_account_key(value) for value in ((code,) if code else (name,)) if value)
    return covered


def _prior_year_balances(child: Path | None) -> dict[str, float]:
    """The imported prior-year trial balance by account code."""
    if child is None:
        return {}
    store = load_json(_batches_path(child, "py"), {})
    balances: dict[str, float] = {}
    for batch in (store.get("batches") if isinstance(store, dict) else None) or []:
        for row in (batch.get("rows") if isinstance(batch, dict) else None) or []:
            code = str(row.get("accountCode") or row.get("code") or "").strip()
            if code:
                balances[code] = _money(Decimal(str(balances.get(code, 0))) + _tb_row_balance(row, code))
    return balances


def unmapped_tb_accounts(eng: dict, adjusted_tb: dict | None) -> list[dict]:
    """Trial balance accounts with a balance that no section covers and nobody has explained."""
    if adjusted_tb is None:
        return []
    covered = set().union(*_account_sections(eng).values()) if eng.get("sections") else set()
    planning = eng.get("planning") if isinstance(eng.get("planning"), dict) else {}
    covered |= {_account_key(item.get("accountCode")) for item in planning.get("accountExclusions") or []
                if isinstance(item, dict) and has_reference(item.get("reason"))}
    return [
        {key: row[key] for key in ("accountCode", "accountName", "balance", "unadjustedBalance")}
        for row in adjusted_tb["rows"]
        if (abs(row["balance"]) > 0.005 or abs(row["unadjustedBalance"]) > 0.005)
        and _account_key(row["accountCode"]) not in covered
    ]


def _unmapped_accounts_message(accounts: list[dict]) -> str:
    largest = sorted(accounts, key=lambda row: -abs(row["balance"]))
    named = "; ".join(f"{row['accountCode']} {row['accountName']}".strip() + f" ({row['balance']:,.2f})" for row in largest[:5])
    more = f" and {len(largest) - 5} more" if len(largest) > 5 else ""
    total = sum(abs(row["balance"]) for row in accounts)
    count = f"{len(accounts)} trial balance account{'s' if len(accounts) != 1 else ''}"
    return (f"{count} totalling {total:,.2f} in no section: {named}{more}. "
            "Add each to a lead sheet, or record why it is left out")


def _tb_total_for(tie: dict, eng: dict, adjusted_tb: dict) -> tuple[float, str, list[str]]:
    """The trial balance figure a tie-out is measured against: total debits, or the sections it names."""
    codes = list(dict.fromkeys(str(code).strip() for code in tie.get("tbSections") or [] if str(code).strip()))
    if not codes:
        return adjusted_tb["totalDebits"], "total debits", []
    covered = _account_sections(eng)
    unknown = [code for code in codes if code not in covered]
    keys = set().union(*(covered.get(code, set()) for code in codes))
    total = sum((Decimal(str(row["balance"])) for row in adjusted_tb["rows"] if _account_key(row["accountCode"]) in keys), Decimal(0))
    return _money(total), f"sections {', '.join(codes)}", unknown


def _afs_tb_problems(tie: dict, eng: dict, adjusted_tb: dict | None) -> list[str]:
    if adjusted_tb is None:
        return []
    problems = []
    if not adjusted_tb["balanced"]:
        problems.append(f"The adjusted trial balance is out of balance by {adjusted_tb['variance']:,.2f}")
    expected, basis, unknown = _tb_total_for(tie, eng, adjusted_tb)
    if unknown:
        problems.append(f"AFS tie-out names sections that are not in scope: {', '.join(unknown)}")
    entered = abs(_decimal(tie["adjustedTbTotal"], "AFS adjusted TB total"))
    expected = abs(expected)
    if abs(entered - Decimal(str(expected))) > Decimal("0.005"):
        problems.append(f"AFS tie-out: the adjusted TB total entered ({entered:,.2f}) is not the trial balance total "
                        f"after posted journals ({expected:,.2f}, {basis})")
    return problems


def adjusted_tb_summary(eng: dict, child: Path | None) -> dict | None:
    """Totals and gaps the app shows beside the tie-out and on the reconciliation page."""
    adjusted_tb = adjusted_trial_balance(eng, child)
    if adjusted_tb is None:
        return None
    try:
        prior = {_account_key(code): balance for code, balance in _prior_year_balances(child).items()}
    except EngineError:
        prior = {}

    def with_prior(row: dict, *keys) -> dict:
        key = _account_key(row["accountCode"])
        return {**{name: row[name] for name in keys}, **({"priorBalance": prior[key]} if key in prior else {})}

    figures = ("accountCode", "accountName", "balance", "unadjustedBalance")
    return {
        **{key: adjusted_tb[key] for key in ("totalDebits", "totalCredits", "variance", "balanced", "source")},
        "appliedJournalIds": adjusted_tb["appliedJournalIds"],
        "sectionTotals": {code: _tb_total_for({"tbSections": [code]}, eng, adjusted_tb)[0] for code in _account_sections(eng) if code},
        "accounts": [with_prior(row, *figures) for row in adjusted_tb["rows"]],
        "unmappedAccounts": [] if eng.get("sealed") else [with_prior(row, *figures) for row in unmapped_tb_accounts(eng, adjusted_tb)],
    }


def _extract_final_adjusted_tb(src_child: Path | None, src_eng: dict, *, tb_rows: list | None = None,
                               require_balance: bool = True) -> dict:
    """Extract the source engagement's final adjusted TB (unadjusted CY TB + posted/adjusted journals).

    Read-only: never modifies src_child. Falls back to lead-sheet accounts when no
    committed TB batch exists (e.g. minimal engagements without imported TB files).
    """
    section_by_code: dict[str, str] = {}
    lead_accounts: list[tuple[str, dict]] = []
    for sec in src_eng.get("sections") or []:
        if not isinstance(sec, dict):
            continue
        sec_code = str(sec.get("code") or sec.get("areaId") or "").strip()
        ls = sec.get("leadSheet")
        if isinstance(ls, dict):
            for acct in ls.get("accounts") or []:
                if not isinstance(acct, dict):
                    continue
                code = _lead_account_code(acct)
                if code:
                    if sec_code and code not in section_by_code:
                        section_by_code[code] = sec_code
                    lead_accounts.append((sec_code, acct))

    if tb_rows is None:
        tb_rows = _tb_source_rows(src_child, {})[0]

    account_map: dict[str, dict] = {}
    name_index: dict[str, str] = {}
    source_type = "tb_import" if tb_rows else "lead_sheet"

    if tb_rows:
        for row in tb_rows:
            code = str(row.get("accountCode") or row.get("code") or "").strip()
            if not code and not require_balance:
                code = str(row.get("accountName") or row.get("name") or "").strip()
            if not code:
                continue
            bal = _tb_row_balance(row, code)
            acct_name = str(row.get("accountName") or row.get("name") or "").strip()
            sec_code = str(row.get("section") or section_by_code.get(code, "")).strip()
            if code in account_map:
                account_map[code]["unadjustedBalance"] += bal
            else:
                account_map[code] = {
                    "accountCode": code,
                    "accountName": acct_name,
                    "section": sec_code,
                    "unadjustedBalance": bal,
                    "adjustmentAmount": Decimal(0),
                    "sourceRef": str(row.get("sourceRef") or "").strip(),
                }
            if acct_name:
                name_index[acct_name.casefold()] = code
    else:
        for sec_code, acct in lead_accounts:
            code = _lead_account_code(acct)
            if not code or code in account_map:
                continue
            raw_bal = acct.get("final") if acct.get("final") not in (None, "") else acct.get("cy", 0)
            bal = _decimal(raw_bal or 0, f"Lead sheet {code} balance")
            acct_name = str(acct.get("name") or "").strip()
            account_map[code] = {
                "accountCode": code,
                "accountName": acct_name,
                "section": sec_code,
                "unadjustedBalance": bal,
                "adjustmentAmount": Decimal(0),
                "sourceRef": "",
            }
            if acct_name:
                name_index[acct_name.casefold()] = code

    applied_journal_ids: list[str] = []
    journal_problems: list[str] = []
    if source_type == "tb_import":
        known = dict(account_map)
        for sec_code, acct in lead_accounts:
            code = _lead_account_code(acct)
            known.setdefault(code, acct)
            if _lead_account_name(acct):
                name_index.setdefault(_lead_account_name(acct).casefold(), code)
        posted = _posted_journal_effects(src_eng.get("journals") or [], known, name_index)
        applied_journal_ids, journal_problems = posted["applied"], posted["problems"]
        for code, effect in posted["effects"].items():
            if code not in account_map:
                account_map[code] = {
                    "accountCode": code,
                    "accountName": _lead_account_name(known.get(code, {})) or effect["account"],
                    "section": section_by_code.get(code, ""),
                    "unadjustedBalance": Decimal(0),
                    "adjustmentAmount": Decimal(0),
                    "sourceRef": effect["refs"][0] if effect["refs"] else "",
                }
            account_map[code]["adjustmentAmount"] += effect["amount"]

    rows: list[dict] = []
    by_code: dict[str, dict] = {}
    total_debits = Decimal(0)
    total_credits = Decimal(0)
    for code, item in account_map.items():
        final_bal = item["unadjustedBalance"] + item["adjustmentAmount"]
        dr = final_bal if final_bal > 0 else Decimal(0)
        cr = -final_bal if final_bal < 0 else Decimal(0)
        total_debits += dr
        total_credits += cr
        row_out = {
            "accountCode": code,
            "accountName": item["accountName"],
            "section": item["section"],
            "debit": _money(dr),
            "credit": _money(cr),
            "balance": _money(final_bal),
            "unadjustedBalance": _money(item["unadjustedBalance"]),
            "adjustmentAmount": _money(item["adjustmentAmount"]),
            "signConvention": "dr-minus-cr",
            "sourceRef": item["sourceRef"],
        }
        rows.append(row_out)
        by_code[code] = row_out

    variance = total_debits - total_credits
    balanced = abs(variance) <= Decimal("0.005")
    if require_balance and source_type == "tb_import" and rows and not balanced:
        raise ValueError(
            f"Source engagement final adjusted TB is out of balance by {_money(variance)} "
            f"(debits {_money(total_debits)} vs credits {_money(total_credits)})."
        )

    return {
        "rows": rows,
        "byCode": by_code,
        "totalDebits": _money(total_debits),
        "totalCredits": _money(total_credits),
        "variance": _money(variance),
        "balanced": balanced,
        "appliedJournalIds": applied_journal_ids,
        "journalProblems": journal_problems,
        "sourceType": source_type,
    }


def _roll_forward_schedule(ref: str, schedule: dict, new_year_end: str) -> dict:
    return {
        **_roll_forward_fields(schedule, ("planKey", "title", "stage", "paperType", "catalogueCode", "casewareRef", "internationalRef", "procedurePrompt")),
        "ref": ref,
        "yearEnd": new_year_end,
        "status": "Draft",
        "fieldSchema": [
            _roll_forward_fields(field, ("key", "label")) for field in schedule.get("fieldSchema") or []
            if isinstance(field, dict)
        ],
        "fields": {},
        "rows": [],
        "testingRows": [],
        "exceptions": [],
        "preparedBy": "", "preparedAt": "", "performedBy": "", "performedAt": "",
        "firstReviewBy": "", "firstReviewAt": "", "finalReviewBy": "", "finalReviewAt": "",
        "conclusion": "",
    }


def _roll_forward_sections(
    src_sections: list,
    new_year_end: str,
    py_balances: dict,
    adjusted_by_code: dict[str, dict] | None = None,
    ob_baseline_rows: list[dict] | None = None,
) -> list:
    adjusted_by_code = adjusted_by_code or {}
    ob_baseline_rows = ob_baseline_rows or []
    rolled = []
    for prior in src_sections or []:
        if not isinstance(prior, dict):
            continue
        sec = _roll_forward_fields(prior, (
            "id", "code", "areaId", "name", "title", "type", "category", "phase", "stage", "mode", "linkedTo",
            "scoped", "dormantTemplate", "sheetLayout", "deliveryMode", "casewareRef", "internationalRef",
        ))
        sec.update({"status": "DRAFT", "conclusion": "", "testingRows": [], "rows": [], "documents": []})
        sec["assertions"] = [assertion for assertion in prior.get("assertions") or [] if isinstance(assertion, str)]
        if isinstance(prior.get("sampling"), dict):
            sec["sampling"] = _roll_forward_fields(prior["sampling"], (
                "approach", "creditsHandling", "unit", "clientRequestWorkbook",
            ))
        new_procs = []
        for proc in prior.get("procedures") or []:
            if not isinstance(proc, dict) or proc.get("replaced") is True:
                continue
            cleaned_proc = _roll_forward_fields(proc, (
                "id", "ref", "name", "title", "procedure", "description", "instruction", "prompt",
                "assertionId", "assertionLabel", "text", "schedule", "risk", "custom", "workbook", "active",
            ))
            cleaned_proc["status"] = "Pending"
            cleaned_proc["evidenceRef"] = ""
            new_procs.append(cleaned_proc)
        sec["procedures"] = new_procs

        if isinstance(prior.get("schedules"), dict):
            sec["schedules"] = {
                ref: _roll_forward_schedule(ref, schedule, new_year_end)
                for ref, schedule in prior["schedules"].items()
                if isinstance(schedule, dict)
            }

        prior_lead = prior.get("leadSheet")
        sec_accounts_snapshot = []
        ls = {}
        if isinstance(prior_lead, dict):
            ls = _roll_forward_fields(prior_lead, (
                "ref", "areaId", "name", "mode", "linkedTo", "scoped", "dormantTemplate",
            ))
            ls.update({"conclusion": "", "status": "DRAFT", "yearEnd": new_year_end, "accounts": [], "classes": []})
            total_py = Decimal(0)
            for prior_account in prior_lead.get("accounts") or []:
                if not isinstance(prior_account, dict):
                    continue
                code = _lead_account_code(prior_account)
                if code and code in adjusted_by_code:
                    prior_final = adjusted_by_code[code]["balance"]
                elif prior_account.get("final") not in (None, ""):
                    prior_final = prior_account.get("final")
                else:
                    prior_final = prior_account.get("cy") or 0
                acct = _roll_forward_fields(prior_account, ("code", "name", "class", "branch", "category", "line"))
                acct.update({
                    "py": prior_final,
                    "cy": 0,
                    "unadjusted": None,
                    "adjustments": 0,
                    "final": None,
                })
                ls["accounts"].append(acct)
                try:
                    total_py += _decimal(prior_final, "py")
                except ValueError:
                    pass
                acct_snap = {
                    "section": str(sec.get("code") or "").strip(),
                    "code": code,
                    "name": str(acct.get("name") or "").strip(),
                    "pyClosing": prior_final,
                }
                sec_accounts_snapshot.append(acct_snap)
                py_balances["accounts"].append(acct_snap)
            for prior_class in prior_lead.get("classes") or []:
                if not isinstance(prior_class, dict):
                    continue
                prior_cy = prior_class.get("cy", prior_class.get("amountCy", 0)) or 0
                cls = _roll_forward_fields(prior_class, ("id", "ref", "name", "title", "key", "code", "layout"))
                cls.update({
                    "accountCodes": [code for code in prior_class.get("accountCodes") or [] if isinstance(code, str)],
                    "py": prior_cy, "cy": 0, "amountPy": prior_cy, "amountCy": 0, "rows": [],
                })
                ls["classes"].append(cls)
            ls["schedules"] = {
                ref: _roll_forward_schedule(ref, schedule, new_year_end)
                for ref, schedule in (prior_lead.get("schedules") or {}).items()
                if isinstance(schedule, dict)
            }
            ls["totalPy"] = _money(total_py) if ls["accounts"] else (prior_lead.get("totalCy", 0) or 0)
            ls["totalCy"] = 0
            sec["leadSheet"] = ls

        sec_code_upper = str(sec.get("code") or "").strip().upper()
        sec_area_upper = str(sec.get("areaId") or "").strip().upper()
        if (sec_code_upper == "OB" or sec_area_upper == "A01") and ob_baseline_rows:
            sec["openingBalanceBaseline"] = copy.deepcopy(ob_baseline_rows)
            for sched_container in (sec.get("schedules"), ls.get("schedules") if isinstance(ls, dict) else None):
                if not isinstance(sched_container, dict):
                    continue
                for ob_ref in ("OB.10", "CC-01.1"):
                    if ob_ref in sched_container and isinstance(sched_container[ob_ref], dict):
                        sched_container[ob_ref]["rows"] = [
                            {
                                "accountCode": row["accountCode"],
                                "accountName": row["accountName"],
                                "section": row["section"],
                                "priorClosing": row["priorClosing"],
                                "cyOpening": None,
                                "variance": None,
                            }
                            for row in ob_baseline_rows
                        ]

        py_balances["sections"].append({
            "code": str(sec.get("code") or "").strip(),
            "name": str(sec.get("name") or sec.get("title") or "").strip(),
            "totalPy": ls.get("totalPy", 0),
            "accounts": sec_accounts_snapshot,
        })
        rolled.append(sec)
    return rolled


def _roll_forward_planning(src_planning: dict) -> dict:
    """Carry forward recurring client profile and risk/control descriptions without sign-offs."""
    base = {
        "engagementProfile": {
            "engagementType": "",
            "mandate": "",
            "continuanceOrAcceptance": "",
            "teamResponsibilities": "",
            "timetable": "",
            "approvalEvidence": "",
        },
    }
    if not isinstance(src_planning, dict):
        return base
    src_profile = src_planning.get("engagementProfile")
    if isinstance(src_profile, dict):
        for field in ("engagementType", "mandate", "industry", "entityType"):
            val = src_profile.get(field)
            if isinstance(val, str) and val.strip():
                base["engagementProfile"][field] = val.strip()
    src_risks = src_planning.get("risks")
    if isinstance(src_risks, list) and src_risks:
        carried_risks = []
        for risk in src_risks:
            if not isinstance(risk, dict):
                continue
            item = _roll_forward_fields(
                risk,
                ("id", "section", "area", "assertion", "risk", "description", "inherentRisk", "controlRisk", "controlNote", "notes"),
            )
            if item:
                item["status"] = "Open"
                item["carriedFromPy"] = True
                carried_risks.append(item)
        if carried_risks:
            base["risks"] = carried_risks
    # Who the letters go to rarely changes. What a service organisation's report said does, so that is asked for again.
    details = src_planning.get("letterDetails")
    if isinstance(details, dict):
        base["letterDetails"] = {key: val for key, val in details.items() if isinstance(val, (str, bool)) and key not in {"feeBasis", "otherServices"}}
    services = [_roll_forward_fields(row, ("id", "name", "service", "sections", "significance", "userControls"))
                for row in src_planning.get("serviceOrganisations") or [] if isinstance(row, dict)] if isinstance(src_planning.get("serviceOrganisations"), list) else []
    if any(services):
        base["serviceOrganisations"] = [{**row, "carriedFromPy": True} for row in services if row]
    return base


def roll_forward_engagement(folder: str, new_fy: str = "", new_year_end: str = "", new_folder: str = "") -> dict:
    """Create a fresh next-year draft engagement from a prior-year engagement.

    Preserves client profile, section structure (with PY balances rolled from prior
    final adjusted TB and CY reset to 0), scoped optional sections, and seeds the
    Prior Year (py) comparative TB batch + Opening Balances (OB / ISA 510) baseline.
    Never modifies a single byte of the source engagement (even when sealed).
    Resets CY TB/GL, subledgers, samples, exceptions, journals, evidence, sign-offs,
    partner checkpoints, agent runs, review gates, and seal state cleanly.
    """
    try:
        src_child = engagement_dir(folder)
        src_eng = read_engagement(src_child)
    except (ValueError, EngagementNotFoundError):
        src_child, src_eng = find_engagement(folder)

    src_fy = normalize_fy(src_eng.get("fy") or "")
    if str(new_fy or "").strip():
        fy_clean = normalize_fy(new_fy)
    else:
        fy_clean = str(int(src_fy) + 1)

    ye_clean = str(new_year_end or "").strip().replace("/", "-")
    if ye_clean:
        if not re.fullmatch(r"\d{4}-\d{2}-\d{2}", ye_clean):
            raise ValueError("Year-end date must be formatted as YYYY-MM-DD.")
        dt_date.fromisoformat(ye_clean)
    else:
        ye_clean = _next_year_end(str(src_eng.get("yearEnd") or ""))

    short_name = str(src_eng.get("shortName") or "").strip()
    if not short_name:
        raise ValueError("Source engagement has no shortName.")

    custom_folder = str(new_folder or "").strip()
    if custom_folder:
        if "/" in custom_folder or "\\" in custom_folder or custom_folder in (".", "..") or ".." in custom_folder:
            raise ValueError("Target folder name must be a single folder name without path separators.")
        if not re.fullmatch(r"[^\W_][\w .-]*", custom_folder):
            raise ValueError("Target folder name must start with a letter or number and contain only letters, numbers, spaces, dots, hyphens, or underscores.")
        target_folder = custom_folder
    else:
        target_folder = slug_folder(short_name, fy_clean)

    target_dir = ROOT / target_folder
    if target_dir.resolve().parent != ROOT.resolve():
        raise ValueError("Engagement folder must stay in External Auditor Framework.")
    if target_dir.exists():
        raise ValueError(f"Target engagement folder already exists: {target_folder}.")

    src_seal = seal_state(src_child)
    src_seal_hash = str(src_seal.get("manifestSha256") or "").strip()
    src_sealed = bool(src_seal.get("sealed"))

    adjusted_tb = _extract_final_adjusted_tb(src_child, src_eng)
    ob_baseline_rows = [
        {
            "accountCode": row["accountCode"],
            "accountName": row["accountName"],
            "section": row["section"],
            "priorClosing": row["balance"],
            "cyOpening": None,
            "variance": None,
        }
        for row in adjusted_tb["rows"]
    ]

    for sf in SUBFOLDERS:
        (target_dir / sf).mkdir(parents=True, exist_ok=True)

    py_balances = {
        "sourceEngagementId": src_eng["id"],
        "sourceFolder": src_child.name,
        "sourceFy": src_fy,
        "sourceYearEnd": str(src_eng.get("yearEnd") or "").strip(),
        "sourceSealHash": src_seal_hash,
        "capturedAt": now_local(),
        "sourceType": adjusted_tb["sourceType"],
        "pyRowCount": len(adjusted_tb["rows"]),
        "totalDebits": adjusted_tb["totalDebits"],
        "totalCredits": adjusted_tb["totalCredits"],
        "variance": adjusted_tb["variance"],
        "balanced": adjusted_tb["balanced"],
        "appliedJournalIds": adjusted_tb["appliedJournalIds"],
        "sections": [],
        "accounts": [],
    }
    rolled_sections = _roll_forward_sections(
        src_eng.get("sections") or [],
        ye_clean,
        py_balances,
        adjusted_by_code=adjusted_tb["byCode"],
        ob_baseline_rows=ob_baseline_rows,
    )

    currency = str(src_eng.get("currency") or DEFAULT_CURRENCY).strip().upper() or DEFAULT_CURRENCY
    src_mat = src_eng.get("materiality") if isinstance(src_eng.get("materiality"), dict) else {}
    rolled_materiality = {"om": "", "pm": "", "ct": ""}
    for mat_key in ("benchmark", "benchmarkBasis", "benchmarkPct", "basis"):
        if isinstance(src_mat.get(mat_key), (str, int, float)) and str(src_mat.get(mat_key)).strip():
            rolled_materiality[mat_key] = src_mat[mat_key]

    new_id = "eng-" + uuid.uuid4().hex
    rolled_at = now_local()
    eng = {
        "id": new_id,
        "folderName": target_folder,
        "folderPath": str(target_dir),
        "clientName": src_eng.get("clientName", ""),
        "shortName": short_name,
        "fy": fy_clean,
        "yearEnd": ye_clean,
        "framework": src_eng.get("framework") or "IFRS for SMEs",
        "currency": currency,
        **({"currencySymbol": src_eng["currencySymbol"]} if isinstance(src_eng.get("currencySymbol"), str) and src_eng["currencySymbol"].strip() else {}),
        **({"entityType": src_eng["entityType"]} if isinstance(src_eng.get("entityType"), str) and src_eng["entityType"].strip() else {}),
        **({"industry": src_eng["industry"]} if isinstance(src_eng.get("industry"), str) and src_eng["industry"].strip() else {}),
        "referenceScheme": src_eng.get("referenceScheme") or "international",
        "jurisdictionProfile": src_eng.get("jurisdictionProfile") or "",
        "firmName": src_eng.get("firmName") or str(load_preferences().get("firmName") or "").strip(),
        "priorClientTerms": list(src_eng.get("priorClientTerms") or []),
        "status": "DRAFT",
        "preparer": src_eng.get("preparer") or str(load_preferences().get("preparerInitials") or ""),
        "reviewer": "",
        "caseWarePath": "",
        "materiality": rolled_materiality,
        "materialityConfirmedBy": "",
        "materialityConfirmedAt": "",
        "pyNotes": f"Rolled forward from {src_child.name} (FY{src_fy}).",
        "pyBalances": py_balances,
        "openingBalancesBaseline": ob_baseline_rows,
        "rolledForwardFrom": {
            "engagementId": src_eng["id"],
            "folder": src_child.name,
            "folderName": src_child.name,
            "fy": src_fy,
            "yearEnd": str(src_eng.get("yearEnd") or "").strip(),
            "revision": src_eng.get("revision", ""),
            "sealHash": src_seal_hash,
            "sealed": src_sealed,
            "rolledForwardAt": rolled_at,
        },
        "planning": _roll_forward_planning(src_eng.get("planning") or {}),
        "sections": rolled_sections,
        "exceptions": [],
        "journals": [],
        "tbRecons": [],
        "samples": [],
        "reviewChecklist": [],
        "reviewNotes": [],
        "completion": {
            "events": [],
            "related": [],
            "representations": {},
            "goingConcern": {},
            "reporting": {
                "opinion": "",
                "opinionBasis": "",
                "opinionBy": "",
                "opinionDate": "",
                "checklist": {},
            },
        },
        "signoff": {"preparer": "", "preparerDate": "", "firstReviewer": "", "firstReviewDate": "", "finalApprover": "", "finalDate": ""},
        "createdAt": rolled_at,
        "updatedAt": rolled_at,
    }

    save_json(target_dir / "engagement.json", eng)
    save_json(target_dir / "01_Source_Data" / "py-balances.json", py_balances)

    if adjusted_tb["rows"]:
        py_payload_hash = digest(adjusted_tb["rows"])
        py_batch_id = f"PY-RF-{_stamp()}-{py_payload_hash[:8]}"
        py_batch_record = {
            "batchId": py_batch_id,
            "kind": "py",
            "fileSha256": py_payload_hash,
            "sourceName": f"Rolled forward from FY{src_fy} final TB ({src_child.name})",
            "coverageType": "full-year",
            "coverageNote": f"Prior-year final adjusted TB rolled forward from {src_child.name} (FY{src_fy}).",
            "period": f"FY{src_fy}",
            "currency": currency,
            "mappingVersion": "v1",
            "minDate": "",
            "maxDate": str(src_eng.get("yearEnd") or "").strip(),
            "importedAt": rolled_at,
            "readOnly": True,
            "rowCount": len(adjusted_tb["rows"]),
            "rows": adjusted_tb["rows"],
        }
        save_json(_batches_path(target_dir, "py"), {"kind": "py", "batches": [py_batch_record]})

    (target_dir / "ENGAGEMENT.md").write_text(render_engagement_md(eng), encoding="utf-8")
    append_history(target_dir, {
        "actor": "External Audit agent",
        "phase": "00 - Governance & Setup",
        "section": "Roll-Forward",
        "action": f"rollforward: Rolled forward engagement from {src_child.name} to FY{fy_clean}",
        "summary": (
            f"Created isolated next-year draft '{target_folder}' from {src_child.name} ({src_eng['id']}). "
            f"Carried {len(rolled_sections)} section structure(s), {len(adjusted_tb['rows'])} PY comparative TB row(s) "
            f"(applying {len(adjusted_tb['appliedJournalIds'])} adjusted journal(s)), and OB baseline. "
            f"Reset CY TB/GL, samples, exceptions, journals, evidence, signatures, checkpoints, review gates, and seal."
        ),
        "decisions": [
            f"Source engagement: {src_child.name} ({src_eng['id']}, FY{src_fy})",
            f"Source seal hash: {src_seal_hash or 'unsealed'}",
            "Prior final adjusted TB stored as read-only PY comparative batch and OB baseline",
            "Zero inherited CY data, exceptions, journals, signatures, checkpoints, or seals",
        ],
        "sources": [f"{src_child.name}/engagement.json"],
        "checks": [
            "Source engagement left byte-for-byte untouched",
            "Target isolation verified",
            "Zero inherited signatures or seals verified",
        ],
        "output": str(target_dir / "01_Source_Data" / "py-balances.json"),
        "evidenceStatus": "Attempted",
    })
    sync_all(DEFAULT_APP_DIR, DEFAULT_SYNC_DIR)
    return read_engagement(target_dir)


rollforward_engagement = roll_forward_engagement

def read_engagement_for_sync(child: Path, identity: dict, checklist: dict) -> dict:
    eng = read_engagement(child, identity)
    if any(not isinstance(eng.get(field), str) for field in ("clientName", "shortName", "fy")):
        raise ValueError("The engagement profile is incomplete.")
    eng["checklistDefinition"] = [
        {**item, "allowNA": checklist_allows_na(eng, item)} if item.get("allowNA") else item
        for item in checklist.values()
    ]
    eng["reviewGate"] = blocking_reasons(child, eng, eng["review"], checklist)
    eng["closeoutReadiness"] = closeout_readiness(eng, child=child)
    if eng["sealed"] and eng["archiveFormat"] == 2:
        try:
            manifest, verification = verify_archive_package(seal_state(child), eng["id"])
        except RECORD_READ_ERRORS:
            eng["archiveStatus"] = "Verification failed"
        else:
            eng["archiveStatus"] = verification["status"]
            try:
                eng["sealedWorkingCopyChanged"] = not archive_working_copy_matches(child, manifest)
            except RECORD_READ_ERRORS:
                eng["sealedWorkingCopyUnchecked"] = True
    for key in ("history", "tbRecons", "samples", "sampleQuarantine", "sampleDesigns", "sections", "exceptions", "journals", "evidence",
                "evidenceRequests"):
        rows = eng.get(key, [])
        if not isinstance(rows, list) or any(not isinstance(row, dict) for row in rows):
            raise ValueError(f"The {key} register must contain records.")
    if not isinstance(eng.get("materiality", {}), dict):
        raise ValueError("The materiality record must be an object.")
    eng["history"] = sorted(eng["history"],
                            key=lambda row: row.get("isoTimestamp") or row.get("timestamp") or "", reverse=True)
    review_data = load_json(child / "07_Review_Closeout" / "senior-review.json", {})
    for key, field in (("checklist", "reviewChecklist"), ("notes", "reviewNotes"), ("signoff", "signoff")):
        if review_data.get(key):
            eng[field] = review_data[key]
    json.dumps(eng, allow_nan=False)
    return eng


def engagement_summary(eng: dict, ledger_key: str | None = None) -> dict:
    """The one definition of the per-engagement metadata row.

    Used by both the live projection (sync-all) and the local API read route so
    a summary can never drift between the two transports.
    """
    metadata = {key: value for key, value in eng.items() if key not in {"history", "tbRecons", "samples"}}
    metadata["historyCount"] = len(eng["history"])
    metadata["tbReconCount"] = len(eng["tbRecons"])
    metadata["sampleCount"] = len(eng["samples"])
    metadata["lastAppCommand"] = next((row["id"] for row in eng["history"] if "appUpdate" in row), "")
    metadata["approvalIdentities"] = approval_identity_status()
    metadata["ledgerKey"] = ledger_key or _ledger(eng)[0]
    metadata["projectionToken"] = digest({**eng, "glLines": metadata["ledgerKey"]})
    return metadata


def _ledger(eng: dict) -> tuple[str, str]:
    """The ledger lines as text, and a key that changes when any of them does."""
    text = json.dumps(eng.get("glLines") or [], ensure_ascii=False)
    return hashlib.sha256(text.encode("utf-8")).hexdigest(), text


def sync_all(app_dir: Path, sync_dir: Path) -> dict:
    """Scan all company folders under ROOT and publish live disk-snapshot.js + DuckDB JSON tables."""
    sync_dir.mkdir(parents=True, exist_ok=True)
    app_dir.mkdir(parents=True, exist_ok=True)
    backup_app = ROOT / "_app"
    backup_app.mkdir(parents=True, exist_ok=True)

    prefs = load_json(PREFS_FILE, {})
    engagements_full = []
    engagements_flat = []
    history_flat = []
    tb_recons_flat = []
    samples_flat = []

    issues = {}
    identities = engagement_ids(issues)
    checklist = load_checklist()
    for folder, identity in identities.items():
        child = ROOT / folder
        try:
            eng = read_engagement_for_sync(child, identity, checklist)
        except NewerFileError as error:
            issues[folder] = str(error)
            continue
        except RECORD_READ_ERRORS:
            issues[folder] = "The engagement records could not be read or verified."
            continue
        eng_id = eng["id"]
        engagements_full.append(eng)
        mat = eng.get("materiality", {})
        engagements_flat.append({
            "id": eng_id,
            "clientName": eng.get("clientName", ""),
            "shortName": eng.get("shortName", ""),
            "fy": eng.get("fy", ""),
            "yearEnd": eng.get("yearEnd", ""),
            "framework": eng.get("framework", ""),
            "status": eng.get("status", "DRAFT"),
            "om": str(mat.get("om", "")),
            "pm": str(mat.get("pm", "")),
            "ct": str(mat.get("ct", "")),
            "folderName": child.name,
            "folderPath": str(child),
            "historyCount": len(eng["history"]),
            "updatedAt": eng.get("updatedAt", ""),
        })

        for h in eng["history"]:
            history_flat.append({
                "engagementId": eng_id,
                "folderName": child.name,
                "id": h.get("id", ""),
                "timestamp": h.get("timestamp", ""),
                "isoTimestamp": h.get("isoTimestamp", ""),
                "actor": h.get("actor", ""),
                "phase": h.get("phase", ""),
                "section": h.get("section", ""),
                "action": h.get("action", ""),
                "summary": h.get("summary", ""),
                "decisionsJson": json.dumps(h.get("decisions", []), ensure_ascii=False),
                "sourcesJson": json.dumps(h.get("sources", []), ensure_ascii=False),
                "checksJson": json.dumps(h.get("checks", []), ensure_ascii=False),
                "output": h.get("output", ""),
                "evidenceStatus": h.get("evidenceStatus", "Attempted"),
                "notes": h.get("notes", ""),
            })

        for r in eng["tbRecons"]:
            row = dict(r)
            row["engagementId"] = eng_id
            tb_recons_flat.append(row)

        for s in eng["samples"]:
            row = dict(s)
            row["engagementId"] = eng_id
            samples_flat.append(row)

    index = load_json(INDEX_FILE, {})
    if index.get("activeEngagementId") not in {entry["id"] for entry in engagements_flat}:
        index["activeEngagementId"] = ""
    index["engagements"] = engagements_flat
    save_json(INDEX_FILE, index)

    # Ensure valid non-empty schemas for DuckDB data_load even when 0 rows exist yet
    save_json(sync_dir / "audit_engagements.json", engagements_flat)
    save_json(sync_dir / "audit_history.json", history_flat)
    save_json(sync_dir / "audit_tb_recons.json", tb_recons_flat if tb_recons_flat else [{
        "engagementId": "_schema", "section": "", "accountCode": "", "accountName": "",
        "tbBalance": 0.0, "glOpening": 0.0, "glMovement": 0.0, "glClosing": 0.0,
        "variance": 0.0, "status": "Placeholder", "sourceRef": ""
    }])
    save_json(sync_dir / "audit_samples.json", samples_flat if samples_flat else [{
        "engagementId": "_schema", "section": "", "sampleId": "", "stratum": "",
        "date": "", "reference": "", "description": "", "amount": 0.0,
        "sourceRow": "", "stage": "Placeholder", "evidenceRef": "", "result": ""
    }])

    sync_issues = [{"folderName": folder, "reason": reason} for folder, reason in sorted(issues.items())]
    snapshot = {
        "syncedAt": now_local(),
        "syncedIso": now_iso(),
        "workspaceRoot": str(ROOT),
        "preferences": prefs,
        "engagements": engagements_full,
        "syncIssues": sync_issues,
    }
    # Laid out for reading while it is small. With a large ledger the layout alone would take seconds on every save.
    large = any(len(eng.get("glLines") or []) > 2000 for eng in engagements_full)
    js_content = "window.EAF_DISK_SNAPSHOT = " + json.dumps(snapshot, indent=None if large else 2, ensure_ascii=False) + ";\n"
    write_text_atomic(app_dir / "disk-snapshot.js", js_content)
    if backup_app != app_dir:
        write_text_atomic(backup_app / "disk-snapshot.js", js_content)
    publish_live(engagements_full, prefs, sync_issues)

    return {
        "syncedAt": snapshot["syncedAt"],
        "engagements": len(engagements_full),
        "historyRows": len(history_flat),
        "tbReconRows": len(tb_recons_flat),
        "sampleRows": len(samples_flat),
        "syncIssues": sync_issues,
        "snapshotPath": str(app_dir / "disk-snapshot.js"),
        "syncDir": str(sync_dir),
    }


def publish_live(engagements: list[dict], preferences: dict, sync_issues: list[dict]) -> None:
    LIVE_FILE.parent.mkdir(parents=True, exist_ok=True)
    target = LIVE_FILE.with_name(f"live-{uuid.uuid4().hex}.tmp")
    with target.open("x", encoding="utf-8", newline="\n") as handle:
        def emit(kind, engagement_id, payload):
            handle.write(json.dumps({"kind": kind, "engagement_id": engagement_id,
                                     "payload": json.dumps(payload, ensure_ascii=False)}, ensure_ascii=False) + "\n")

        emit("preferences", "", preferences)
        from group_registry import list_groups
        from group_workflow import group_closeout_readiness
        try:
            group_issues = []
            groups = list_groups(ROOT, group_issues)
        except RECORD_READ_ERRORS:
            emit("group_issue", "", {"reason": "Group records could not be read or verified."})
        else:
            for issue in group_issues:
                emit("group_issue", issue["id"], issue)
            revisions = {eng["id"]: eng["revision"] for eng in engagements}
            for group in groups:
                group_id = group["record"]["id"]
                path = ROOT / "_consolidation" / f"{group_id}.json"
                consolidation = None
                if path.is_file():
                    try:
                        record = load_json(path, {})
                        if record.get("groupId") != group_id:
                            raise ValueError("Consolidation record belongs to another group.")
                        consolidation = record
                    except RECORD_READ_ERRORS:
                        emit("consolidation_issue", group_id, {"id": group_id, "reason": "The consolidation record is unavailable."})
                try:
                    readiness = group_closeout_readiness(
                        group["record"], consolidation, current_group_revision=group["revision"],
                        current_component_revisions=revisions,
                    )
                except RECORD_READ_ERRORS:
                    readiness = {"ready": False, "cleared": False, "blockers": ["The group or consolidation record could not be validated."]}
                emit("group", group_id, {**group, "closeoutReadiness": readiness})
                if consolidation is not None:
                    emit("consolidation", group_id, {**consolidation, "closeoutReadiness": readiness})
        for issue in sync_issues:
            emit("sync_issue", "", issue)
        for eng in engagements:
            preview_path = ROOT / "_allocation_previews" / f"{eng['id']}.json"
            if preview_path.is_file():
                try:
                    preview = load_json(preview_path, {})
                    if preview.get("engagementId") != eng["id"]:
                        raise ValueError("Allocation preview belongs to another engagement.")
                    emit("allocation_preview", eng["id"], preview)
                except RECORD_READ_ERRORS:
                    emit("allocation_preview_issue", eng["id"], {"reason": "The allocation preview is unavailable."})
            ledger_key, ledger_text = _ledger(eng)
            metadata = engagement_summary(eng, ledger_key)
            token = metadata["projectionToken"]
            # The ledger is most of a large file and seldom changes. On its own line, with its key first, the app
            # can see that it already holds these lines without reading them again.
            lines = metadata.pop("glLines", None)
            emit("engagement", eng["id"], metadata)
            if lines:
                handle.write(json.dumps({"kind": "ledger", "engagement_id": eng["id"], "ledgerKey": ledger_key,
                                         "payload": ledger_text}, ensure_ascii=False) + "\n")
            for kind in ("history", "tbRecons", "samples"):
                for row in eng[kind]:
                    payload = {key: value for key, value in row.items()
                               if key not in {"review", "appUpdate", "importedHistory"}}
                    payload["_projectionToken"] = token
                    emit(kind, eng["id"], payload)
    os.replace(target, LIVE_FILE)


def export_history(args) -> dict:
    eng_dir = engagement_dir(args.folder)
    eng = read_engagement(eng_dir)
    ensure_writable(eng_dir)
    rows = eng["history"]
    stamp = datetime.now(_configured_tz()).strftime("%Y%m%d-%H%M%S-%f")
    out_dir = eng_dir / "07_Review_Closeout"
    out_dir.mkdir(parents=True, exist_ok=True)
    md_path = out_dir / f"AI-Work-History-{eng.get('shortName','Audit')}-FY{eng.get('fy','')}-{stamp}.md"
    csv_path = out_dir / f"AI-Work-History-{eng.get('shortName','Audit')}-FY{eng.get('fy','')}-{stamp}.csv"

    md_lines = [
        f"# AI Work History — {eng.get('clientName', args.folder)} (FY{eng.get('fy', '')})",
        "",
        f"- **Generated:** {now_local()}",
        f"- **Preparer:** {eng.get('preparer') or 'Unassigned'} | **Status:** {eng.get('status', 'DRAFT')}",
        f"- **Total Logged Entries:** {len(rows)}",
        "",
        "---",
        "",
    ]
    for r in rows:
        md_lines.append(f"### {r['id']} · {r['timestamp']} · {r['section']} ({r['phase']})")
        md_lines.append(f"- **Actor:** {r['actor']} | **Evidence Status:** `{r['evidenceStatus']}`")
        md_lines.append(f"- **Action:** {r['action']}")
        md_lines.append(f"- **Summary:** {r['summary']}")
        if r.get("decisions"):
            md_lines.append(f"- **Decisions Approved:** {'; '.join(r['decisions'])}")
        if r.get("sources"):
            md_lines.append(f"- **Sources:** {'; '.join(r['sources'])}")
        if r.get("checks"):
            md_lines.append(f"- **Checks Run:** {'; '.join(r['checks'])}")
        if r.get("output"):
            md_lines.append(f"- **Output:** `{r['output']}`")
        if r.get("notes"):
            md_lines.append(f"- **Notes:** {r['notes']}")
        md_lines.append("")
    md_path.write_text("\n".join(md_lines), encoding="utf-8")

    with csv_path.open("w", encoding="utf-8-sig", newline="") as f:
        w = csv.writer(f)
        w.writerow(["ID", "Timestamp", "Actor", "Phase", "Section", "Action", "Summary", "Decisions", "Sources", "Checks", "Output", "EvidenceStatus", "Notes"])
        for r in rows:
            w.writerow([
                r.get("id", ""), r.get("timestamp", ""), r.get("actor", ""), r.get("phase", ""),
                r.get("section", ""), r.get("action", ""), r.get("summary", ""),
                " | ".join(r.get("decisions", [])), " | ".join(r.get("sources", [])),
                " | ".join(r.get("checks", [])), r.get("output", ""), r.get("evidenceStatus", ""), r.get("notes", "")
            ])
    return {"md": str(md_path), "csv": str(csv_path), "count": len(rows)}


def export_allocation(args) -> dict:
    from allocation_xlsx import compute_allocation_metrics, export_allocation_workbook
    eng_dir = engagement_dir(args.folder)
    eng = read_engagement(eng_dir)
    if getattr(args, "expected_revision", None) and eng["revision"] != args.expected_revision:
        raise RevisionConflictError("The engagement changed. Refresh before exporting the allocation.")
    ensure_writable(eng_dir)
    if not eng.get("allocation") or not (eng["allocation"].get("items") or []):
        raise ValueError("Save a Section Allocation schedule before exporting it to Excel.")
    stamp = datetime.now(_configured_tz()).strftime("%Y%m%d-%H%M%S-%f")
    out_dir = eng_dir / "07_Review_Closeout"
    out_dir.mkdir(parents=True, exist_ok=True)
    xlsx_path = out_dir / f"Section-Allocation-{eng.get('shortName', 'Audit')}-FY{eng.get('fy', '')}-{stamp}.xlsx"
    export_allocation_workbook(eng, xlsx_path)
    metrics = compute_allocation_metrics(eng["allocation"])
    return {"xlsx": str(xlsx_path), "items": len(eng["allocation"].get("items") or []),
            "totalHours": round(metrics["totalHours"], 2), "unallocatedItems": metrics["unallocatedItems"]}


def import_allocation_preview(args) -> dict:
    from allocation_xlsx import compute_allocation_metrics, import_allocation_workbook
    source = Path(args.file)
    if not source.is_file():
        raise ValueError("Allocation Excel file was not found.")
    allocation = import_allocation_workbook(source)
    return {"allocation": allocation, "metrics": compute_allocation_metrics(allocation)}


def stage_allocation_preview(request) -> dict:
    from allocation_xlsx import compute_allocation_metrics, import_allocation_workbook
    child = engagement_dir(request["folder"])
    eng = read_engagement(child)
    if eng["id"] != request.get("engagementId") or eng["revision"] != request.get("revision"):
        raise RevisionConflictError("The engagement changed. Refresh before importing the allocation.")
    if eng.get("sealed"):
        raise ValueError("The engagement is sealed and cannot be changed.")
    source = Path(request["file"])
    if not source.is_file() or source.suffix.casefold() != ".xlsx":
        raise ValueError("Choose an existing .xlsx allocation workbook.")
    before = file_hash(source)
    allocation = import_allocation_workbook(source)
    if file_hash(source) != before:
        raise ValueError("The workbook changed while it was read. Preview it again.")
    preview = {"engagementId": eng["id"], "baseRevision": eng["revision"],
               "sourceName": source.name, "sourceSha256": before,
               "allocation": allocation, "metrics": compute_allocation_metrics(allocation), "previewedAt": now_iso()}
    save_json(ROOT / "_allocation_previews" / f"{eng['id']}.json", preview)
    return preview


def stage_consolidation(request) -> dict:
    from consolidation import consolidate
    from group_registry import read_group
    group_ref = request.get("group")
    if not isinstance(group_ref, dict):
        raise ValueError("The group reference is invalid.")
    group_id = group_ref.get("id")
    current = read_group(ROOT, group_id)
    if not group_ref.get("revision") or group_ref["revision"] != current["revision"]:
        raise RevisionConflictError("The group changed. Refresh before consolidating.")
    declared_by = str(request.get("declaredBy", "")).strip()
    if not declared_by or len(declared_by) > 120:
        raise ValueError("Enter the name of the person preparing the consolidation.")
    snapshots = request.get("snapshots") or []
    by_component = {snapshot.get("engagementId"): snapshot for snapshot in snapshots}
    if len(by_component) != len(snapshots):
        raise ValueError("Each component needs one consolidation snapshot.")
    identities = engagement_ids()
    known = {identity["id"]: read_engagement_for_sync(ROOT / folder, identity, load_checklist())
             for folder, identity in identities.items()}
    pinned = {component.get("engagementId"): component.get("revision")
              for component in current["record"].get("components", [])}
    for component in current["record"].get("components", []):
        component_id = component.get("engagementId")
        snapshot = by_component.get(component_id)
        engagement = known.get(component_id)
        if not snapshot or not engagement or snapshot.get("revision") != engagement["revision"]:
            raise RevisionConflictError("A component changed or is unavailable. Refresh before consolidating.")
        if snapshot.get("revision") != pinned.get(component_id):
            raise RevisionConflictError("The group pins an older component revision. Save the group draft again before consolidating.")
    result = consolidate(current["record"], snapshots, request.get("mappings") or [],
                         request.get("adjustments") or [], request.get("intercompany") or [])
    result.update({"groupId": group_id, "groupRevision": current["revision"],
                   "groupName": current["record"].get("name", ""), "declaredBy": declared_by,
                   "preparedAt": now_iso(),
                   "sourceNote": "Component balances were supplied by the preparer and pinned to the component revisions; the engine did not re-extract them from a trial balance."})
    save_json(ROOT / "_consolidation" / f"{group_id}.json", result)
    return {"groupId": group_id, "groupRevision": current["revision"], "lines": len(result["lines"]),
            "adjustments": len(result["adjustments"]), "intercompanyDifferences": result["intercompanyDifferences"],
            "balanced": result["balanced"], "difference": result["difference"],
            "fxTranslationDifferences": result.get("fxTranslationDifferences", []),
            "closeoutReadiness": result.get("closeoutReadiness")}


# --------------------------------------------------------------------------
# Headless surface used by tools/eaf-cli.mjs and server.mjs.
#
# Every rule below (arithmetic, append-only registers, path containment,
# hashing, refusal messages) lives here, in the engine. The CLI and the server
# only transport a request and print the answer.
# --------------------------------------------------------------------------

MAX_ROWS = 5000
MAX_UPLOAD_BYTES = 100 * 1024 * 1024


def _actor(value, fallback="External Auditor Framework CLI") -> str:
    text = str(value or "").strip()
    if len(text) > 120:
        raise EngineError("The actor name is too long.")
    return text or fallback


def _decimal(value, label: str) -> Decimal:
    try:
        return parse_typed_amount(value)
    except ValueError:
        raise EngineError(f"{label} must be a number.")


def _money(value: Decimal) -> float:
    return float(Decimal(value).quantize(Decimal("0.01")))


def _stamp() -> str:
    return datetime.now(_configured_tz()).strftime("%Y%m%d-%H%M%S-%f")


def _history_copy(child: Path, folder: str, source: Path) -> None:
    """Keep the superseded version before a derived file is rewritten."""
    if not source.is_file():
        return
    target = child / folder / "_history" / f"{source.stem}-{_stamp()}{source.suffix}"
    target.parent.mkdir(parents=True, exist_ok=True)
    shutil.copy2(source, target)


def read_engagement_payload(folder: str) -> dict:
    child = engagement_dir(folder)
    return read_engagement(child)


def find_engagement(value: str) -> tuple[Path, dict]:
    """Resolve a folder name or an engagement id to its folder and record."""
    text = str(value or "").strip()
    if not text:
        raise EngagementNotFoundError("Name an engagement by id or folder.")
    candidates = []
    for child in sorted(ROOT.iterdir()):
        if child.name.startswith("_") or not (child / "engagement.json").is_file():
            continue
        if child.name == text:
            return child, read_engagement(child)
        candidates.append(child)
    for child in candidates:
        eng = read_engagement(child)
        if eng.get("id") == text:
            return child, eng
    raise EngagementNotFoundError(f"No engagement matches {text!r}.")


def set_preferences(payload: dict) -> dict:
    if not isinstance(payload, dict) or not isinstance(payload.get("patch"), dict):
        raise EngineError("Send a preferences object: {\"patch\": {\"key\": value}}.")
    patch = payload["patch"]
    if not patch:
        raise EngineError("There is nothing to change.")
    current = load_json(PREFS_FILE, {})
    if not isinstance(current, dict):
        current = {}
    changed = {}
    for key, value in patch.items():
        if not isinstance(key, str) or not re.fullmatch(r"[A-Za-z][A-Za-z0-9_.-]{0,60}", key):
            raise EngineError("Preference keys must be simple names.")
        if isinstance(value, dict) or (isinstance(value, list)
                                       and any(isinstance(item, (dict, list)) for item in value)):
            raise EngineError("Preference values must be text, a number, true/false or a list of those.")
        if isinstance(value, str) and len(value) > 2000:
            raise EngineError("A preference value is too long.")
        if current.get(key) != value:
            changed[key] = {"from": current.get(key), "to": value}
        current[key] = value
    if not changed:
        return {"changed": [], "preferences": current, "note": "No preference changed."}
    current["updatedAt"] = now_local()
    current["updatedBy"] = _actor(payload.get("actor"))
    save_json(PREFS_FILE, current)
    return {"changed": sorted(changed), "preferences": current}


RECON_KEYS = ("section", "accountCode", "accountName", "tbBalance", "glOpening",
              "glMovement", "glClosing", "variance", "status", "sourceRef")


def recon_path(child: Path) -> Path:
    return child / "02_Reconciliations" / "tb-gl-recon.json"


def recon_meta_path(child: Path) -> Path:
    return child / "02_Reconciliations" / "recon-meta.json"


_RECON_BATCH_FIELDS = ("batchId", "fileSha256", "period", "mappingVersion", "minDate", "maxDate", "currency")


def _recon_batches(child: Path) -> dict:
    return {kind: load_json(_batches_path(child, kind), {}).get("batches", []) for kind in ("tb", "gl")}


def _recon_source_batches(child: Path, batches: dict | None = None) -> dict:
    batches = _recon_batches(child) if batches is None else batches
    return {
        kind: [
            {**{field: batch.get(field, "") for field in _RECON_BATCH_FIELDS}, "recordSha256": digest(batch)}
            for batch in records
        ]
        for kind, records in batches.items()
    }


def _recon_amounts(rows: list) -> list:
    fields = ("accountCode", "tbBalance", "glOpening", "glMovement", "glClosing", "variance", "inTb", "inGl")
    return sorted((tuple(row.get(field) for field in fields) for row in rows), key=lambda row: row[0])


def _analyze_variances(rows: list[dict]) -> tuple[list[dict], list[dict], bool, Decimal]:
    unbalanced = []
    pos = []
    neg = []
    variance_total = Decimal(0)
    for row in rows:
        var = _decimal(row.get("variance", 0), "variance")
        variance_total += var
        if abs(var) > Decimal("0.005") or row.get("inTb") is False or row.get("inGl") is False:
            item = {
                "accountCode": row.get("accountCode", ""),
                "accountName": row.get("accountName", ""),
                "variance": _money(var),
            }
            unbalanced.append(item)
            if var > Decimal("0.005"):
                pos.append(item)
            elif var < Decimal("-0.005"):
                neg.append(item)
    opposite_variances = [*pos, *neg] if (pos and neg) else []
    net_zero_with_open = bool(len(unbalanced) > 0 and abs(variance_total) <= Decimal("0.005"))
    return unbalanced, opposite_variances, net_zero_with_open, variance_total


def save_recons(payload: dict, *, source_batches: dict | None = None) -> dict:
    child = engagement_dir(payload.get("folder", ""))
    eng = read_engagement(child)
    expected = payload.get("revision") if payload.get("revision") not in (None, "") else payload.get("expectedRev")
    if expected not in (None, "") and expected != eng["revision"]:
        raise RevisionConflictError("The engagement changed. Refresh before saving the reconciliation.")
    if eng.get("sealed"):
        raise EngagementSealedError("The engagement is sealed. Record an unseal before changing it.")
    rows = payload.get("rows")
    if not isinstance(rows, list):
        raise EngineError("Send the reconciliation rows as a list.")
    if len(rows) > MAX_ROWS:
        raise EngineError(f"Sync at most {MAX_ROWS} reconciliation rows at a time.")
    out, seen = [], set()
    previous_rows = eng.get("tbRecons") or []
    previous_by_code = {row.get("accountCode"): row for row in previous_rows}
    tb_total = gl_total = Decimal(0)
    for index, row in enumerate(rows, start=1):
        if not isinstance(row, dict):
            raise EngineError(f"Row {index} is not a reconciliation record.")
        code = str(row.get("accountCode", "")).strip()
        if not code:
            raise EngineError(f"Row {index} needs an account code.")
        if code in seen:
            raise EngineError(f"Account {code} appears more than once.")
        seen.add(code)
        opening = _decimal(row.get("glOpening"), f"Row {index} ({code}) opening balance")
        has_debits = row.get("debits") is not None or row.get("debit") is not None
        has_credits = row.get("credits") is not None or row.get("credit") is not None
        debits = _decimal(row.get("debits", row.get("debit", 0)), f"Row {index} ({code}) debits") if has_debits else None
        credits = _decimal(row.get("credits", row.get("credit", 0)), f"Row {index} ({code}) credits") if has_credits else None
        if row.get("glMovement") is None and (debits is not None or credits is not None):
            movement = (debits or Decimal(0)) - (credits or Decimal(0))
        else:
            movement = _decimal(row.get("glMovement"), f"Row {index} ({code}) movement")
            if debits is not None and credits is not None and abs((debits - credits) - movement) > Decimal("0.005"):
                raise EngineError(
                    f"Row {index} ({code}): debits less credits does not equal movement "
                    f"({_money(debits)} - {_money(credits)} != {_money(movement)})."
                )
        closing = _decimal(row.get("glClosing"), f"Row {index} ({code}) closing balance")
        tb = _decimal(row.get("tbBalance"), f"Row {index} ({code}) trial balance")
        variance = _decimal(row.get("variance", tb - closing), f"Row {index} ({code}) variance")
        if abs(opening + movement - closing) > Decimal("0.005"):
            raise EngineError(
                f"Row {index} ({code}): opening plus movement does not equal closing "
                f"({_money(opening)} + {_money(movement)} != {_money(closing)}).")
        if abs(tb - closing - variance) > Decimal("0.005"):
            raise EngineError(
                f"Row {index} ({code}): variance does not equal trial balance less closing "
                f"({_money(tb)} - {_money(closing)} != {_money(variance)}).")
        tb_total += tb
        gl_total += closing
        out_row = {
            "section": str(row.get("section", "")).strip(),
            "accountCode": code,
            "accountName": str(row.get("accountName", "")).strip(),
            "tbBalance": _money(tb), "glOpening": _money(opening),
            "glMovement": _money(movement), "glClosing": _money(closing),
            "variance": _money(variance),
            "status": str(row.get("status", "")).strip() or "Pending",
            "sourceRef": str(row.get("sourceRef", "")).strip(),
        }
        previous = previous_by_code.get(code) or {}
        status = out_row["status"].casefold()
        for side, missing_status in (("inTb", "missing from tb"), ("inGl", "missing from gl")):
            if side in row and not isinstance(row[side], bool):
                raise EngineError(f"Row {index} ({code}): {side} must be a boolean.")
            if source_batches is not None:
                out_row[side] = row.get(side, status != missing_status)
            else:
                out_row[side] = status != missing_status and row.get(side) is not False and previous.get(side) is not False
        if debits is not None:
            out_row["debits"] = _money(debits)
        if credits is not None:
            out_row["credits"] = _money(credits)
        if row.get("exceptionId"):
            out_row["exceptionId"] = str(row.get("exceptionId")).strip()
        if row.get("disposition"):
            out_row["disposition"] = str(row.get("disposition")).strip()
        if row.get("clearedEvidence"):
            out_row["clearedEvidence"] = str(row.get("clearedEvidence")).strip()
        if row.get("note"):
            out_row["note"] = str(row.get("note")).strip()
        out.append(out_row)

    unbalanced, opposite_variances, net_zero_with_open, variance_total = _analyze_variances(out)
    balanced = len(unbalanced) == 0 and abs(variance_total) <= Decimal("0.005")
    previous_meta = eng.get("reconMeta") or {}
    coverage_type = str(payload.get("coverageType") or previous_meta.get("coverageType") or "Unknown").strip()
    complete_coverage = coverage_type.casefold() == "full gl"
    coverage_note = str(payload.get("coverageNote", payload.get("documentation", previous_meta.get("coverageNote") or "")) or "").strip()
    if source_batches is None and _recon_amounts(out) == _recon_amounts(previous_rows):
        source_batches = previous_meta.get("sourceBatches")

    target = recon_path(child)
    _history_copy(child, "02_Reconciliations", target)
    save_json(target, out)
    if (source_batches is not None or previous_meta
            or any(field in payload for field in ("coverageType", "coverageNote", "documentation"))):
        save_json(recon_meta_path(child), {
            "coverageType": coverage_type,
            "completeCoverage": complete_coverage,
            "coverageNote": coverage_note,
            "sourceBatches": source_batches,
            "financialRowsSha256": digest(_recon_amounts(out)) if source_batches is not None else None,
            "updatedAt": now_local(),
        })
    entry = append_history(child, {
        "actor": _actor(payload.get("actor")),
        "phase": "04 - Reconciliations", "section": "TB to GL reconciliation",
        "action": "Saved TB to GL reconciliation",
        "summary": f"{len(out)} account rows; TB {_money(tb_total):,.2f}; GL {_money(gl_total):,.2f}; "
                   f"variance {_money(variance_total):,.2f}.",
        "sources": [str(payload.get("sourceRef", "")).strip() or "Trial balance and general ledger"],
        "checks": ["Opening plus movement equals closing", "Variance equals TB less GL"],
        "evidenceStatus": "Attempted",
        "substantiveGeneration": eng.get("substantiveGeneration", 0) + 1,
        "reviewGeneration": eng.get("reviewGeneration", 0) + 1,
    })
    return {
        "rows": len(out), "tbTotal": _money(tb_total), "glTotal": _money(gl_total),
        "variance": _money(variance_total), "balanced": balanced,
        "unbalancedCount": len(unbalanced),
        "netZeroWithOpenVariances": net_zero_with_open,
        "oppositeVariances": opposite_variances,
        "coverageType": coverage_type,
        "coverageNote": coverage_note,
        "completeCoverage": complete_coverage,
        "path": str(target), "historyId": entry["id"], "revision": read_engagement(child)["revision"],
    }


def reconcile_accounts(payload: dict) -> dict:
    """Compare TB rows vs GL rows bidirectionally, check arithmetic, coverage, and opposite variances."""
    if not isinstance(payload, dict):
        raise EngineError("Send a JSON object for reconcile-accounts.")
    folder = str(payload.get("folder") or "").strip()
    child = engagement_dir(folder) if folder else None

    tb_rows = payload.get("tbRows")
    gl_rows = payload.get("glRows")
    batches = _recon_batches(child) if child is not None else {"tb": [], "gl": []}
    derived_from_imports = {kind: payload.get(f"{kind}Rows") is None for kind in batches}
    if tb_rows is None:
        tb_rows = [row for batch in batches["tb"] for row in batch.get("rows", [])]
    if gl_rows is None:
        gl_rows = [row for batch in batches["gl"] for row in batch.get("rows", [])]

    if not isinstance(tb_rows, list) or not isinstance(gl_rows, list):
        raise EngineError("Provide tbRows and glRows lists (or commit TB/GL imports first).")
    if not tb_rows or not gl_rows:
        raise EngineError("Reconciliation needs both a trial balance and general ledger with financial rows.")

    tb_map: dict[str, dict] = {}
    for idx, row in enumerate(tb_rows, start=1):
        if not isinstance(row, dict):
            raise EngineError(f"TB row {idx} is not a record.")
        code = str(row.get("accountCode") or "").strip()
        if not code:
            raise EngineError(f"TB row {idx} needs an accountCode.")
        if code in tb_map:
            raise EngineError(f"Account {code} appears more than once in TB rows.")
        if row.get("tbBalance") is not None:
            bal = _decimal(row.get("tbBalance"), f"TB row {idx} ({code}) balance")
        elif row.get("balance") is not None:
            bal = _decimal(row.get("balance"), f"TB row {idx} ({code}) balance")
        else:
            dr = _decimal(row.get("debit", 0), f"TB row {idx} ({code}) debit")
            cr = _decimal(row.get("credit", 0), f"TB row {idx} ({code}) credit")
            bal = dr - cr
        tb_map[code] = {
            "accountCode": code,
            "accountName": str(row.get("accountName") or "").strip(),
            "section": str(row.get("section") or "").strip(),
            "sourceRef": str(row.get("sourceRef") or "").strip(),
            "tbBalance": bal,
        }

    gl_map: dict[str, dict] = {}
    gl_summary_codes = set()
    for idx, row in enumerate(gl_rows, start=1):
        if not isinstance(row, dict):
            raise EngineError(f"GL row {idx} is not a record.")
        code = str(row.get("accountCode") or "").strip()
        if not code:
            raise EngineError(f"GL row {idx} needs an accountCode.")
        has_opening = row.get("glOpening") is not None or row.get("opening") is not None
        row_type = row.get("rowType") or ("transaction" if (
            row.get("sourceRow") and row.get("fileSha256") and (
                row.get("date") or row.get("reference") or row.get("signConvention") == "dr-minus-cr"
            )
        ) else "")
        transaction = row_type == "transaction"
        has_closing = not transaction and any(row.get(field) is not None for field in ("glClosing", "closing", "balance"))
        signed_only = bool(row.get("sourceRow") and row.get("fileSha256") and row.get("signConvention") == "signed"
                           and row.get("debit") in (None, 0) and row.get("credit") in (None, 0))
        has_debits = not signed_only and (row.get("debits") is not None or row.get("debit") is not None)
        has_credits = not signed_only and (row.get("credits") is not None or row.get("credit") is not None)
        opening = _decimal(row.get("glOpening", row.get("opening", 0)), f"GL row {idx} ({code}) opening")
        debits = _decimal(row.get("debits", row.get("debit", 0)), f"GL row {idx} ({code}) debits") if has_debits else Decimal(0)
        credits = _decimal(row.get("credits", row.get("credit", 0)), f"GL row {idx} ({code}) credits") if has_credits else Decimal(0)
        if row.get("glMovement") is not None or row.get("movement") is not None:
            movement = _decimal(row.get("glMovement", row.get("movement")), f"GL row {idx} ({code}) movement")
            if (has_debits or has_credits) and abs((debits - credits) - movement) > Decimal("0.005"):
                raise EngineError(
                    f"GL row {idx} ({code}): debits less credits does not equal movement "
                    f"({_money(debits)} - {_money(credits)} != {_money(movement)})."
                )
            row_missing_breakdown = not has_debits and not has_credits and movement != Decimal(0)
        elif transaction and row.get("balance") is not None:
            movement = _decimal(row["balance"], f"GL transaction {idx} ({code}) amount")
            if row.get("signConvention") != "signed" and abs(debits - credits - movement) > Decimal("0.005"):
                raise EngineError(f"GL transaction {idx} ({code}): debits less credits does not equal its amount.")
            row_missing_breakdown = not (has_debits or has_credits) or (debits == credits and movement != Decimal(0))
        else:
            movement = debits - credits
            row_missing_breakdown = False

        if has_closing:
            closing = _decimal(row.get("glClosing", row.get("closing", row.get("balance"))), f"GL row {idx} ({code}) closing")
            if has_opening or row.get("glMovement") is not None or row.get("movement") is not None or has_debits or has_credits:
                if abs(opening + movement - closing) > Decimal("0.005"):
                    raise EngineError(
                        f"GL row {idx} ({code}): opening plus movement does not equal closing "
                        f"({_money(opening)} + {_money(movement)} != {_money(closing)})."
                    )
            else:
                movement = closing
                row_missing_breakdown = movement != Decimal(0)
            if code in gl_map:
                raise EngineError(f"GL summary account {code} appears more than once or is mixed with transactions.")
            gl_summary_codes.add(code)
            gl_map[code] = {
                "accountCode": code,
                "accountName": str(row.get("accountName") or "").strip(),
                "glOpening": opening,
                "debits": debits,
                "credits": credits,
                "hasDebits": has_debits,
                "hasCredits": has_credits,
                "missingBreakdown": row_missing_breakdown,
                "glMovement": movement,
                "glClosing": closing,
            }
        else:
            # Transaction-level GL lines for the same account aggregate debits/credits into closing.
            if code in gl_summary_codes:
                raise EngineError(f"GL summary account {code} is mixed with transactions.")
            existing = gl_map.setdefault(code, {
                "accountCode": code,
                "accountName": str(row.get("accountName") or "").strip(),
                "section": str(row.get("section") or "").strip(),
                "sourceRef": str(row.get("sourceRef") or "").strip(),
                "glOpening": Decimal(0),
                "debits": Decimal(0),
                "credits": Decimal(0),
                "hasDebits": False,
                "hasCredits": False,
                "missingBreakdown": False,
                "glMovement": Decimal(0),
                "glClosing": Decimal(0),
            })
            if not existing["accountName"] and row.get("accountName"):
                existing["accountName"] = str(row.get("accountName")).strip()
            if not existing["section"] and row.get("section"):
                existing["section"] = str(row.get("section")).strip()
            if not existing["sourceRef"] and row.get("sourceRef"):
                existing["sourceRef"] = str(row.get("sourceRef")).strip()
            ref_upper = str(row.get("reference") or "").strip().upper()
            type_lower = str(row.get("type") or "").strip().lower()
            is_opening_row = ref_upper.startswith("OPN-") or type_lower in {"opn", "opening", "opening balance"}
            existing["glOpening"] += opening
            if is_opening_row and not has_opening:
                existing["glOpening"] += movement
            else:
                existing["debits"] += debits
                existing["credits"] += credits
                if has_debits:
                    existing["hasDebits"] = True
                if has_credits:
                    existing["hasCredits"] = True
                if row_missing_breakdown:
                    existing["missingBreakdown"] = True
                existing["glMovement"] += movement
            existing["glClosing"] = existing["glOpening"] + existing["glMovement"]

    missing_from_tb = sorted(code for code in gl_map if code not in tb_map)
    missing_from_gl = sorted(code for code in tb_map if code not in gl_map)
    all_codes = sorted(set(tb_map) | set(gl_map))
    reconciled_rows = []
    tb_total = gl_total = Decimal(0)
    for code in all_codes:
        tb_item = tb_map.get(code)
        gl_item = gl_map.get(code)
        tb_bal = tb_item["tbBalance"] if tb_item else Decimal(0)
        gl_open = gl_item["glOpening"] if gl_item else Decimal(0)
        gl_deb = gl_item["debits"] if gl_item else Decimal(0)
        gl_cred = gl_item["credits"] if gl_item else Decimal(0)
        gl_mov = gl_item["glMovement"] if gl_item else Decimal(0)
        gl_close = gl_item["glClosing"] if gl_item else Decimal(0)
        variance = tb_bal - gl_close
        tb_total += tb_bal
        gl_total += gl_close
        in_both = bool(tb_item and gl_item)
        row_status = "Agreed" if (in_both and abs(variance) <= Decimal("0.005")) else (
            "Missing from TB" if not tb_item else "Missing from GL" if not gl_item else "Variance"
        )
        row_source = (tb_item or {}).get("sourceRef", "") or (gl_item or {}).get("sourceRef", "") or str(payload.get("sourceRef") or "").strip()
        row_section = (tb_item or {}).get("section", "") or (gl_item or {}).get("section", "")
        row_out = {
            "section": row_section,
            "accountCode": code,
            "accountName": (tb_item or {}).get("accountName") or (gl_item or {}).get("accountName") or "",
            "tbBalance": _money(tb_bal),
            "glOpening": _money(gl_open),
            "glMovement": _money(gl_mov),
            "glClosing": _money(gl_close),
            "variance": _money(variance),
            "inTb": bool(tb_item),
            "inGl": bool(gl_item),
            "status": row_status,
            "sourceRef": row_source,
            "source": row_source,
        }
        if gl_item and not gl_item.get("missingBreakdown"):
            if gl_item.get("hasDebits"):
                row_out["debits"] = _money(gl_deb)
            if gl_item.get("hasCredits"):
                row_out["credits"] = _money(gl_cred)
        reconciled_rows.append(row_out)

    unbalanced, opposite_variances, net_zero_with_open, variance_total = _analyze_variances(reconciled_rows)
    gl_batches = batches["gl"] if derived_from_imports["gl"] else []
    coverage_types = {str(batch.get("coverageType") or "Unknown").strip() for batch in gl_batches}
    import_coverage = next(iter(coverage_types)) if len(coverage_types) == 1 else "Mixed coverage" if coverage_types else "Unknown"
    coverage_type = str(payload.get("coverageType") or import_coverage).strip()
    complete_coverage = coverage_type.casefold() == "full gl"
    batch_notes = list(dict.fromkeys(str(batch.get("coverageNote") or "").strip() for batch in gl_batches))
    coverage_note = str(payload.get("coverageNote") or payload.get("documentation")
                        or " | ".join(note for note in batch_notes if note)).strip()
    balanced = (
        len(unbalanced) == 0
        and abs(variance_total) <= Decimal("0.005")
        and not missing_from_tb
        and not missing_from_gl
    )
    if balanced and (not coverage_type or coverage_type.casefold() == "unknown"):
        coverage_type = "Full GL"
        complete_coverage = True
    result = {
        "rows": len(reconciled_rows),
        "reconciledRows": reconciled_rows,
        "tbTotal": _money(tb_total),
        "glTotal": _money(gl_total),
        "variance": _money(variance_total),
        "balanced": balanced,
        "unbalancedCount": len(unbalanced),
        "missingFromTb": missing_from_tb,
        "missingFromGl": missing_from_gl,
        "oppositeVariances": opposite_variances,
        "netZeroWithOpenVariances": net_zero_with_open,
        "coverageType": coverage_type,
        "completeCoverage": complete_coverage,
        "coverageNote": coverage_note,
        "saved": False,
    }
    if payload.get("save") is True:
        if not folder:
            raise EngineError("Specify folder when saving reconciled accounts.")
        source_batches = _recon_source_batches(child, batches)
        for kind, derived in derived_from_imports.items():
            if not derived:
                source_batches[kind] = []
        saved = save_recons({
            "folder": folder,
            "revision": payload.get("revision") if payload.get("revision") not in (None, "") else payload.get("expectedRev"),
            "actor": payload.get("actor"),
            "sourceRef": payload.get("sourceRef") or "Bidirectional TB/GL reconciliation",
            "coverageType": coverage_type,
            "coverageNote": coverage_note,
            "rows": reconciled_rows,
        }, source_batches=source_batches)
        result.update({
            "saved": True,
            "path": saved["path"],
            "historyId": saved["historyId"],
            "revision": saved["revision"],
        })
    return result


def samples_path(child: Path) -> Path:
    return child / "03_Sampling" / "samples.json"


def quarantine_path(child: Path) -> Path:
    return child / "03_Sampling" / "quarantine.json"


def selection_manifests_path(child: Path) -> Path:
    return child / "03_Sampling" / "selection-manifests.json"


def _normalize_sample_row(row: dict, index: int, *, allow_blank_id: bool = False) -> dict:
    if not isinstance(row, dict):
        raise EngineError(f"Sample {index} is not a record.")
    section = str(row.get("section", "")).strip()
    paper = str(row.get("paper", "")).strip()
    doc_type = str(row.get("docType", "")).strip()
    stratum = str(row.get("stratum", "")).strip()
    population_version = str(row.get("populationVersion", "")).strip()
    selection_version = str(row.get("selectionVersion", "")).strip()
    date_val = str(row.get("date", "")).strip()
    reference = str(row.get("reference", "")).strip()
    description = str(row.get("description", "")).strip()
    source_row = str(row.get("sourceRow", "")).strip()
    amount = _money(_decimal(row.get("amount"), f"Sample {row.get('sampleId') or index} amount"))
    sample_id = str(row.get("sampleId", "")).strip()
    if not sample_id:
        if not allow_blank_id:
            raise EngineError(f"Sample {index} needs a sample id.")
        basis = {"section": section, "paper": paper, "stratum": stratum, "date": date_val,
                 "reference": reference, "amount": amount, "sourceRow": source_row}
        tag = paper or section or "UNK"
        sample_id = f"MIG-{tag}-{digest(basis)[:8].upper()}"
    doc = row.get("doc")
    if doc is None:
        doc = {}
    elif not isinstance(doc, dict):
        raise EngineError(f"Sample {sample_id} doc must be an object.")
    work = row.get("work")
    if work is None:
        work = {}
    elif not isinstance(work, dict):
        raise EngineError(f"Sample {sample_id} work must be an object.")
    exceptions = row.get("exceptions")
    if exceptions is None:
        exceptions = []
    elif not isinstance(exceptions, list):
        raise EngineError(f"Sample {sample_id} exceptions must be a list.")
    clean_exceptions = [str(item).strip() for item in exceptions if str(item or "").strip()]
    return {
        "section": section,
        "paper": paper,
        "docType": doc_type,
        "sampleId": sample_id,
        "populationVersion": population_version,
        "stratum": stratum,
        "selectionVersion": selection_version,
        "date": date_val,
        "reference": reference,
        "description": description,
        "amount": amount,
        "sourceRow": source_row,
        "stage": str(row.get("stage", "")).strip() or "Selected",
        "evidenceRef": str(row.get("evidenceRef", "")).strip(),
        "result": str(row.get("result", "")).strip(),
        "doc": dict(doc),
        "work": dict(work),
        "exceptions": clean_exceptions,
    }


def _sample_rows(rows) -> list:
    if not isinstance(rows, list):
        raise EngineError("Send the samples as a list.")
    if len(rows) > MAX_ROWS:
        raise EngineError(f"Sync at most {MAX_ROWS} sample rows at a time.")
    out, seen = [], set()
    for index, row in enumerate(rows, start=1):
        normalized = _normalize_sample_row(row, index)
        sample_id = normalized["sampleId"]
        if sample_id in seen:
            raise EngineError(f"Sample {sample_id} appears more than once.")
        seen.add(sample_id)
        out.append(normalized)
    return out


def _resolve_sample_scope(payload: dict, rows: list[dict]):
    """Return a predicate matching existing rows inside the target replacement scope."""
    if payload.get("replaceAll") is True:
        return lambda _row: True

    scope = payload.get("scope") if isinstance(payload.get("scope"), dict) else None
    dims = {}
    if scope:
        for key in ("section", "paper", "stratum"):
            val = str(scope.get(key) or "").strip()
            if val:
                dims[key] = val
    if not dims:
        for key in ("section", "paper", "stratum"):
            val = str(payload.get(key) or "").strip()
            if val:
                dims[key] = val
    if dims:
        return lambda row: all(str(row.get(key, "")).strip() == val for key, val in dims.items())

    if not rows:
        raise EngineError("Specify a scope/section or replaceAll: true to clear samples.")
    target_tuples = {
        (str(row.get("section", "")).strip(), str(row.get("paper", "")).strip(), str(row.get("stratum", "")).strip())
        for row in rows
    }
    return lambda row: (
        str(row.get("section", "")).strip(),
        str(row.get("paper", "")).strip(),
        str(row.get("stratum", "")).strip(),
    ) in target_tuples


def _require_confirmed_materiality_for_final_sample(eng: dict) -> None:
    mat = eng.get("materiality") or {}
    if mat.get("preliminary") is True or not confirmed_materiality(eng):
        raise EngineError(
            "Preliminary or unconfirmed materiality cannot drive a final sample selection. "
            "Confirm overall materiality, performance materiality and clearly trivial first."
        )


def save_samples(payload: dict, *, final: bool = False) -> dict:
    child = engagement_dir(payload.get("folder", ""))
    eng = read_engagement(child)
    is_final = bool(final or payload.get("final") is True)
    op_id = str(payload.get("commandId") or payload.get("selectionId") or "").strip()
    req_hash = digest({
        "rows": payload.get("rows"),
        "scope": payload.get("scope") or None,
        "section": str(payload.get("section") or "").strip(),
        "paper": str(payload.get("paper") or "").strip(),
        "stratum": str(payload.get("stratum") or "").strip(),
        "replaceAll": bool(payload.get("replaceAll")),
    })
    if op_id:
        prior = next(
            (event for event in eng["history"]
             if event.get("selectionId") == op_id or event.get("id") == op_id),
            None,
        )
        if prior:
            if prior.get("commandHash") and prior["commandHash"] != req_hash:
                raise EngineError("This sample selection/command ID was already used for a different request.")
            saved_res = dict(prior.get("sampleSaveResult") or {})
            saved_res["idempotent"] = True
            saved_res["historyId"] = prior["id"]
            saved_res["revision"] = eng["revision"]
            return saved_res

    expected = payload.get("revision") if payload.get("revision") not in (None, "") else payload.get("expectedRev")
    if expected not in (None, "") and expected != eng["revision"]:
        raise RevisionConflictError("The engagement changed. Refresh before saving the sample.")
    if eng.get("sealed"):
        raise EngagementSealedError("The engagement is sealed. Record an unseal before changing it.")
    if is_final:
        _require_confirmed_materiality_for_final_sample(eng)
    rows = _sample_rows(payload.get("rows"))
    target = samples_path(child)
    existing = load_json(target, [])
    if not isinstance(existing, list):
        raise EngineError("The existing samples register is unreadable.")
    in_scope = _resolve_sample_scope(payload, rows)
    superseded = [row for row in existing if isinstance(row, dict) and in_scope(row)]
    untouched = [row for row in existing if isinstance(row, dict) and not in_scope(row)]

    untouched_ids = {str(row.get("sampleId") or "").strip() for row in untouched}
    for row in rows:
        if row["sampleId"] in untouched_ids:
            raise EngineError(f"Sample ID {row['sampleId']!r} already exists in another active scope.")
        untouched_ids.add(row["sampleId"])

    if superseded:
        superseded_ver = str(
            payload.get("selectionVersion")
            or (rows[0].get("selectionVersion") if rows else "")
            or _stamp()
        ).strip()
        archived_rows = [
            {**row, "supersededByVersion": superseded_ver, "supersededAt": now_iso()}
            for row in superseded
        ]
        archive_file = child / "03_Sampling" / "_history" / f"superseded-{_stamp()}-{uuid.uuid4().hex[:8]}.json"
        save_json(archive_file, archived_rows)

    merged = [*untouched, *rows]
    _history_copy(child, "03_Sampling", target)
    save_json(target, merged)
    scope_total = sum(Decimal(str(row["amount"])) for row in rows)
    active_total = sum(Decimal(str(row["amount"])) for row in merged)
    history_payload = {
        "actor": _actor(payload.get("actor")),
        "phase": "05 - Sampling", "section": "Sampling",
        "action": "Saved audit sample selection",
        "summary": f"{len(rows)} sample rows saved ({len(merged)} active total) totalling {_money(active_total):,.2f}.",
        "sources": [str(payload.get("sourceRef", "")).strip() or "Population supplied on the command line"],
        "checks": ["Sample ids are unique", "Every amount is numeric"],
        "evidenceStatus": "Attempted",
        "substantiveGeneration": eng.get("substantiveGeneration", 0) + 1,
        "reviewGeneration": eng.get("reviewGeneration", 0) + 1,
    }
    result = {
        "rows": len(rows), "activeRows": len(merged), "superseded": len(superseded),
        "total": _money(scope_total), "activeTotal": _money(active_total),
        "path": str(target),
    }
    if op_id:
        history_payload["selectionId"] = op_id
        history_payload["commandHash"] = req_hash
        history_payload["sampleSaveResult"] = dict(result)
    entry = append_history(child, history_payload)
    result["historyId"] = entry["id"]
    result["revision"] = read_engagement(child)["revision"]
    return result


SAMPLE_METHODS = ("systematic_count", "key_plus_residual", "monetary_unit", "random_seed", "full_population")


def _normalize_exclusions(raw_exclusions) -> list[dict]:
    if raw_exclusions is None:
        return []
    if not isinstance(raw_exclusions, list):
        raise EngineError("Exclusions must be a list of {reference, amount, reason} records.")
    out = []
    for idx, item in enumerate(raw_exclusions, start=1):
        if not isinstance(item, dict):
            raise EngineError(f"Exclusion {idx} is not a record.")
        ref = str(item.get("reference") or "").strip()
        source_row = str(item.get("sourceRow") or "").strip()
        if not ref and not source_row:
            raise EngineError(f"Exclusion {idx} needs a reference or sourceRow.")
        amt_raw = item.get("amount")
        amt_val = _money(_decimal(amt_raw, f"Exclusion {idx} amount")) if amt_raw not in (None, "") else None
        out.append({
            "reference": ref,
            "sourceRow": source_row,
            "amount": amt_val,
            "reason": str(item.get("reason") or "").strip(),
        })
    return out


def _matches_exclusion(row: dict, exclusions: list[dict]) -> bool:
    for excl in exclusions:
        if excl["sourceRow"]:
            if row["sourceRow"] == excl["sourceRow"] and (not excl["reference"] or row["reference"] == excl["reference"]):
                return True
            continue
        if excl["reference"] and row["reference"] != excl["reference"]:
            continue
        if excl["amount"] is not None:
            if abs(row["amount"] - Decimal(str(excl["amount"]))) <= Decimal("0.005"):
                return True
            continue
        return True
    return False


def _resolve_key_item_threshold(payload: dict, folder: str) -> Decimal | None:
    raw = payload.get("keyItemThreshold")
    if raw not in (None, ""):
        threshold = _decimal(raw, "keyItemThreshold")
        if threshold < Decimal(0):
            raise EngineError("keyItemThreshold cannot be negative.")
        return threshold
    if payload.get("usePmThreshold") is True and folder:
        eng = read_engagement(engagement_dir(folder))
        mat = eng.get("materiality") or {}
        if mat.get("preliminary") is not True and confirmed_materiality(eng) and mat.get("pm") not in (None, ""):
            threshold = _decimal(mat.get("pm"), "Confirmed PM")
            if threshold >= Decimal(0):
                return threshold
    return None


def _seeded_rng(seed_value: str) -> random.Random:
    seed_bytes = hashlib.sha256(seed_value.encode("utf-8")).digest()
    return random.Random(int.from_bytes(seed_bytes, "big"))


def _select_residual_items(
    ordered_residual: list[dict],
    residual_target: int,
    method: str,
    *,
    start_raw,
    interval_raw,
    seed_raw,
) -> tuple[list[dict], int | float | None, int | float | None, str | None]:
    count = len(ordered_residual)
    seed_out = str(seed_raw).strip() if seed_raw not in (None, "") else None
    if count == 0 or (residual_target <= 0 and method != "full_population"):
        return [], None, 0, seed_out

    if method == "full_population":
        return list(ordered_residual), 1, 1, seed_out

    if method == "random_seed":
        effective_seed = seed_out or (str(start_raw).strip() if start_raw not in (None, "") else "1")
        if count <= residual_target:
            return list(ordered_residual), None, None, effective_seed
        rng = _seeded_rng(effective_seed)
        indices = sorted(rng.sample(range(count), residual_target))
        return [ordered_residual[i] for i in indices], None, None, effective_seed

    if method == "monetary_unit":
        weights = [abs(row["amount"]) for row in ordered_residual]
        total_val = sum(weights, Decimal(0))
        if count <= residual_target:
            return list(ordered_residual), 1, 1, seed_out
        if total_val <= Decimal(0):
            # Fallback to count-based systematic selection when monetary weights are zero.
            step = max(1, count // residual_target)
            chosen = [ordered_residual[min((idx + 1) * step - 1, count - 1)] for idx in range(residual_target)]
            return chosen, step, step, seed_out
        if interval_raw not in (None, ""):
            interval_dec = _decimal(interval_raw, "interval")
            if interval_dec <= Decimal(0):
                raise EngineError("Sampling interval must be greater than zero.")
        else:
            interval_dec = max(Decimal("0.01"), (total_val / Decimal(residual_target)).quantize(Decimal("0.01")))
        if start_raw not in (None, ""):
            start_dec = _decimal(start_raw, "start")
            if start_dec <= Decimal(0) or start_dec > interval_dec:
                raise EngineError(f"Random start ({start_dec}) must be between 0 and interval ({interval_dec}).")
        elif seed_out is not None:
            rng = _seeded_rng(seed_out)
            cents_max = max(1, int((interval_dec * Decimal(100)).to_integral_value()))
            start_dec = Decimal(rng.randint(1, cents_max)) / Decimal(100)
        else:
            start_dec = max(Decimal("0.01"), (interval_dec / Decimal(2)).quantize(Decimal("0.01")))
            if start_dec > interval_dec:
                start_dec = interval_dec

        cumulative: list[Decimal] = []
        running = Decimal(0)
        for weight in weights:
            running += weight
            cumulative.append(running)

        chosen: list[dict] = []
        taken_pop: set[int] = set()
        cursor = start_dec
        steps = 0
        max_steps = max(residual_target * 4, count)
        while len(chosen) < residual_target and cursor <= total_val and steps < max_steps:
            steps += 1
            for idx, cum_val in enumerate(cumulative):
                if cursor <= cum_val and weights[idx] > Decimal(0):
                    pop_idx = ordered_residual[idx]["_popIndex"]
                    if pop_idx not in taken_pop:
                        taken_pop.add(pop_idx)
                        chosen.append(ordered_residual[idx])
                    break
            cursor += interval_dec
        start_num = int(start_dec) if start_dec == start_dec.to_integral_value() else float(start_dec)
        interval_num = int(interval_dec) if interval_dec == interval_dec.to_integral_value() else float(interval_dec)
        return chosen, start_num, interval_num, seed_out

    # Default: systematic_count
    if count <= residual_target:
        return list(ordered_residual), 1, 1, seed_out
    if interval_raw not in (None, ""):
        try:
            step = int(interval_raw)
        except (TypeError, ValueError):
            raise EngineError("Sampling interval must be a whole number.")
        if step < 1:
            raise EngineError("Sampling interval must be at least 1.")
    else:
        step = max(1, count // residual_target)

    if start_raw not in (None, ""):
        try:
            start_val = int(start_raw)
        except (TypeError, ValueError):
            raise EngineError("Sampling start must be a whole number.")
        if start_val < 1 or start_val > step:
            raise EngineError(f"Sampling start ({start_val}) must be between 1 and interval ({step}).")
    elif seed_out is not None:
        start_val = _seeded_rng(seed_out).randint(1, step)
    else:
        start_val = step

    chosen, taken = [], set()
    for index in range(residual_target):
        position = ((start_val - 1) + index * step) % count
        if position not in taken:
            taken.add(position)
            chosen.append(ordered_residual[position])
    if len(chosen) < residual_target:
        for position in range(count):
            if len(chosen) >= residual_target:
                break
            if position not in taken:
                taken.add(position)
                chosen.append(ordered_residual[position])
    return chosen, start_val, step, seed_out


def _save_selection_manifest(
    child: Path,
    manifest: dict,
    *,
    section: str,
    paper: str,
    stratum: str,
    replace_all: bool,
) -> Path:
    target = selection_manifests_path(child)
    existing = load_json(target, [])
    if not isinstance(existing, list):
        existing = []

    dims = {}
    if not replace_all:
        if section:
            dims["section"] = section
        if paper:
            dims["paper"] = paper
        if stratum:
            dims["stratum"] = stratum

    updated: list[dict] = []
    for item in existing:
        if not isinstance(item, dict):
            continue
        if item.get("designId") == manifest["designId"]:
            continue
        entry = dict(item)
        in_scope = replace_all or (bool(dims) and all(str(entry.get(k) or "").strip() == v for k, v in dims.items()))
        if in_scope and entry.get("active", True):
            entry["active"] = False
            entry["supersededByDesignId"] = manifest["designId"]
            entry["supersededAt"] = now_local()
        updated.append(entry)

    updated.append({**manifest, "active": True})
    _history_copy(child, "03_Sampling", target)
    save_json(target, updated)
    return target


def select_sample(payload: dict, *, final: bool = False) -> dict:
    """Select an audit sample with full selection design manifest and deterministic replay support."""
    is_final = bool(final or payload.get("final") is True)
    folder = str(payload.get("folder") or "").strip()
    if is_final:
        if not folder:
            raise EngineError("Specify an engagement folder for a final sample selection.")
        _require_confirmed_materiality_for_final_sample(read_engagement(engagement_dir(folder)))
    population = payload.get("population")
    if not isinstance(population, list) or not population:
        raise EngineError("Send a population: a non-empty list of rows.")
    if len(population) > 50000:
        raise EngineError("The population is too large for one selection.")

    approved_method = str(payload.get("approvedMethod") or "systematic_count").strip()
    if approved_method not in SAMPLE_METHODS:
        raise EngineError(
            f"Unsupported sampling method: {approved_method!r}. "
            f"Expected one of {', '.join(SAMPLE_METHODS)}."
        )

    section = str(payload.get("section", "")).strip()
    paper = str(payload.get("paper", "")).strip()
    doc_type = str(payload.get("docType", "")).strip()
    stratum = str(payload.get("stratum", "")).strip()
    pop_version = str(payload.get("populationVersion", "")).strip()
    sel_version = str(payload.get("selectionVersion", "")).strip()
    replacement_reason = str(payload.get("replacementReason", "")).strip()

    exclusions = _normalize_exclusions(payload.get("exclusions"))
    include_credits = payload.get("includeCredits") is True
    separate_credits = payload.get("separateCredits") is True or (
        payload.get("separateCredits") is not False and not include_credits
    )
    key_threshold = _resolve_key_item_threshold(payload, folder)

    clean = []
    ref_counts: dict[str, list[str]] = {}
    for index, row in enumerate(population, start=1):
        if not isinstance(row, dict):
            raise EngineError(f"Population row {index} is not a record.")
        ref_val = str(row.get("reference", "")).strip()
        src_val = str(row.get("sourceRow", "")).strip()
        if ref_val:
            ref_counts.setdefault(ref_val, []).append(src_val or str(index))
        clean.append({
            "section": section,
            "paper": paper,
            "docType": doc_type,
            "populationVersion": pop_version,
            "stratum": stratum,
            "selectionVersion": sel_version,
            "date": str(row.get("date", "")).strip(),
            "reference": ref_val,
            "description": str(row.get("description", "")).strip(),
            "amount": _decimal(row.get("amount"), f"Population row {index} amount"),
            "sourceRow": src_val,
            "_popIndex": index,
        })

    dup_ref_set = {ref for ref, rows_list in ref_counts.items() if len(rows_list) > 1}
    duplicate_refs = [
        {"reference": ref, "count": len(ref_counts[ref]), "sourceRows": ref_counts[ref]}
        for ref in sorted(dup_ref_set)
    ]
    for row in clean:
        if row["reference"] in dup_ref_set and not row["sourceRow"]:
            row["sourceRow"] = f"row-{row['_popIndex']}"

    credit_rules = payload.get("credits") or []
    if not isinstance(credit_rules, list):
        raise EngineError("Credits must be a list of reference or source row identities.")
    credit_rules = _normalize_exclusions([
        {"reference": credit} if isinstance(credit, str) else credit
        for credit in credit_rules
    ])

    def row_key(row):
        return (row["reference"], row["sourceRow"], _money(row["amount"]))

    def key_records(keys):
        return [{"reference": ref, "sourceRow": source_row, "amount": amount}
                for ref, source_row, amount in sorted(keys)]

    excluded_rows = []
    credit_rows = []
    explicit_credit_keys = set()
    eligible_rows = []
    for row in clean:
        explicit_credit = _matches_exclusion(row, credit_rules)
        if explicit_credit:
            explicit_credit_keys.add(row_key(row))
        if exclusions and _matches_exclusion(row, exclusions):
            excluded_rows.append(row)
        elif separate_credits and (row["amount"] < Decimal(0) or explicit_credit):
            credit_rows.append(row)
        else:
            eligible_rows.append(row)

    key_rows = []
    residual_rows = []
    for row in eligible_rows:
        amt_cmp = abs(row["amount"]) if include_credits else row["amount"]
        if key_threshold is not None and amt_cmp >= key_threshold:
            key_rows.append(row)
        else:
            residual_rows.append(row)

    raw_size = payload.get("size")
    raw_proposed = payload.get("proposedSize")
    if raw_size in (None, "") and raw_proposed not in (None, ""):
        raw_size = raw_proposed
    if raw_size in (None, ""):
        if approved_method == "full_population":
            size = len(residual_rows)
        else:
            raise EngineError("Sample size must be a whole number.")
    else:
        try:
            size = int(raw_size)
        except (TypeError, ValueError):
            raise EngineError("Sample size must be a whole number.")
    if size < 1 and approved_method != "full_population" and not (size == 0 and key_rows):
        raise EngineError("Sample size must be at least 1.")

    proposed_size = int(raw_proposed) if raw_proposed not in (None, "") else size

    ordered_key = sorted(key_rows, key=lambda r: (-abs(r["amount"]), -r["amount"], r["reference"], r["sourceRow"], r["_popIndex"]))
    ordered_residual = sorted(residual_rows, key=lambda r: (-r["amount"], r["reference"], r["sourceRow"], r["_popIndex"]))

    chosen_residual, start_out, interval_out, seed_out = _select_residual_items(
        ordered_residual,
        size,
        approved_method,
        start_raw=payload.get("start"),
        interval_raw=payload.get("interval"),
        seed_raw=payload.get("seed"),
    )
    chosen_residual_sorted = sorted(
        chosen_residual,
        key=lambda r: (-r["amount"], r["reference"], r["sourceRow"], r["_popIndex"]),
    )
    chosen = [*ordered_key, *chosen_residual_sorted]
    if key_threshold is None:
        chosen.sort(key=lambda r: (-r["amount"], r["reference"], r["sourceRow"], r["_popIndex"]))

    used_ids = set()
    if folder:
        child = engagement_dir(folder)
        existing = load_json(samples_path(child), [])
        if isinstance(existing, list):
            in_scope = _resolve_sample_scope(
                {**payload, "rows": [{"section": section, "paper": paper, "stratum": stratum}]},
                [{"section": section, "paper": paper, "stratum": stratum}],
            )
            used_ids = {
                str(row.get("sampleId") or "").strip()
                for row in existing
                if isinstance(row, dict) and not in_scope(row)
            }

    raw_prefix = str(payload.get("prefix") or "").strip()
    if not raw_prefix or raw_prefix == "S":
        base_prefix = f"S-{paper}" if paper else (f"S-{section}" if section else "S")
    else:
        base_prefix = raw_prefix

    key_indices = {r["_popIndex"] for r in ordered_key}
    selected = []
    seq = 1
    for row in chosen:
        candidate = f"{base_prefix}-{seq:03d}"
        while candidate in used_ids:
            seq += 1
            candidate = f"{base_prefix}-{seq:03d}"
        used_ids.add(candidate)
        seq += 1
        row_stratum = row["stratum"] or (
            "Key item" if row["_popIndex"] in key_indices
            else ("Full population" if approved_method == "full_population" else "Residual")
        )
        row_source = row["sourceRow"] or f"row-{row['_popIndex']}"
        selected.append({
            "section": row["section"],
            "paper": row["paper"],
            "docType": row["docType"],
            "sampleId": candidate,
            "populationVersion": row["populationVersion"],
            "stratum": row_stratum,
            "selectionVersion": row["selectionVersion"],
            "date": row["date"],
            "reference": row["reference"],
            "description": row["description"],
            "amount": _money(row["amount"]),
            "sourceRow": row_source,
            "stage": "Selected",
            "evidenceRef": "",
            "result": "",
            "doc": {},
            "work": {},
            "exceptions": [],
        })

    pop_total = sum((r["amount"] for r in clean), Decimal(0))
    full_section_total = (
        _decimal(payload.get("fullSectionTotal"), "fullSectionTotal")
        if payload.get("fullSectionTotal") not in (None, "")
        else pop_total
    )
    eligible_total = sum((r["amount"] for r in eligible_rows), Decimal(0))
    excluded_total = sum((r["amount"] for r in excluded_rows), Decimal(0))
    credit_total = sum((r["amount"] for r in credit_rows), Decimal(0))
    key_item_total = sum((r["amount"] for r in ordered_key), Decimal(0))
    residual_total = sum((r["amount"] for r in ordered_residual), Decimal(0))
    selected_total = sum((Decimal(str(row["amount"])) for row in selected), Decimal(0))

    eligible_cov_pct = round(float((selected_total / eligible_total) * Decimal(100)), 2) if eligible_total != Decimal(0) else None
    full_bal_pct = round(float((selected_total / full_section_total) * Decimal(100)), 2) if full_section_total != Decimal(0) else None

    selected_refs = [row["reference"] for row in selected]
    selected_keys = [{"reference": row["reference"], "sourceRow": row["sourceRow"], "amount": row["amount"]}
                     for row in selected]
    explicit_credits = key_records(explicit_credit_keys)
    credit_keys = key_records(row_key(row) for row in credit_rows)
    design_tag = paper or section or "GEN"
    design_id = str(payload.get("designId") or "").strip() or (
        f"DES-{design_tag}-{digest({'section': section, 'paper': paper, 'stratum': stratum, 'populationVersion': pop_version, 'selectionVersion': sel_version, 'approvedMethod': approved_method, 'proposedSize': proposed_size, 'start': start_out, 'interval': interval_out, 'seed': seed_out, 'keyItemThreshold': _money(key_threshold) if key_threshold is not None else None, 'exclusions': exclusions, 'selectedKeys': selected_keys, 'explicitCredits': explicit_credits, 'creditKeys': credit_keys})[:8].upper()}"
    )

    design_manifest = {
        "designId": design_id,
        "section": section,
        "paper": paper,
        "docType": doc_type,
        "stratum": stratum,
        "populationVersion": pop_version,
        "selectionVersion": sel_version,
        "approvedMethod": approved_method,
        "fullSectionTotal": _money(full_section_total),
        "populationCount": len(clean),
        "eligibleCount": len(eligible_rows),
        "eligibleTotal": _money(eligible_total),
        "excludedCount": len(excluded_rows),
        "excludedTotal": _money(excluded_total),
        "exclusions": exclusions,
        "creditCount": len(credit_rows),
        "creditTotal": _money(credit_total),
        "explicitCredits": explicit_credits,
        "creditKeys": credit_keys,
        "separateCredits": separate_credits,
        "includeCredits": include_credits,
        "keyItemThreshold": _money(key_threshold) if key_threshold is not None else None,
        "usePmThreshold": bool(payload.get("usePmThreshold") is True),
        "keyItemCount": len(ordered_key),
        "keyItemTotal": _money(key_item_total),
        "keyItemRefs": [r["reference"] for r in ordered_key],
        "residualCount": len(ordered_residual),
        "residualTotal": _money(residual_total),
        "proposedSize": proposed_size,
        "effectiveSize": len(selected),
        "start": start_out,
        "interval": interval_out,
        "seed": seed_out,
        "replacementReason": replacement_reason,
        "selectedTotal": _money(selected_total),
        "eligibleCoveragePct": eligible_cov_pct,
        "fullBalancePct": full_bal_pct,
        "selectedRefs": selected_refs,
        "selectedKeys": selected_keys,
        "duplicateRefs": duplicate_refs,
        "hasDuplicateRefs": bool(duplicate_refs),
        "createdAt": now_local(),
    }

    if folder:
        ledger = imported_gl_lines(engagement_dir(folder))
        chosen = {str(row.get("sourceRow") or "") for row in selected}
        if any(line["sourceKey"] in chosen for line in ledger):
            design_manifest["ledgerBatches"] = sorted({line["batchId"] for line in ledger})

    method_desc = {
        "systematic_count": "Systematic by count: highest amount first, then every nth row.",
        "key_plus_residual": "Key items (100% above threshold) plus systematic selection from residual population.",
        "monetary_unit": "Monetary unit sampling across eligible residual items.",
        "random_seed": "Deterministic seeded random selection across eligible residual items.",
        "full_population": "Full population selection (100% of eligible items).",
    }[approved_method]

    result = {
        "population": len(clean),
        "eligible": len(eligible_rows),
        "size": len(selected),
        "requested": proposed_size,
        "interval": interval_out,
        "start": start_out,
        "seed": seed_out,
        "selectedTotal": _money(selected_total),
        "selected": selected,
        "designId": design_id,
        "designManifest": design_manifest,
        "method": method_desc,
    }
    if payload.get("save") is True:
        save_payload = {
            "folder": payload.get("folder", ""), "revision": payload.get("revision") if payload.get("revision") not in (None, "") else payload.get("expectedRev"),
            "actor": payload.get("actor"), "rows": selected,
            "scope": payload.get("scope"),
            "section": section, "paper": paper, "stratum": stratum,
            "selectionVersion": sel_version,
            "replaceAll": payload.get("replaceAll"),
            "commandId": payload.get("commandId") or payload.get("selectionId"),
            "sourceRef": payload.get("sourceRef") or "Population supplied on the command line",
            "final": is_final,
        }
        saved = save_samples(save_payload)
        child = engagement_dir(folder)
        if not saved.get("idempotent"):
            manifest_path = _save_selection_manifest(
                child,
                design_manifest,
                section=section,
                paper=paper,
                stratum=stratum,
                replace_all=payload.get("replaceAll") is True,
            )
            result["manifestPath"] = str(manifest_path)
        result.update({
            "saved": True,
            "path": saved["path"],
            "revision": read_engagement(child)["revision"],
            "activeRows": saved.get("activeRows", len(selected)),
            "superseded": saved.get("superseded", 0),
        })
    else:
        result["saved"] = False
    return result


def reperform_sample(folder: str, design_id: str, population: list) -> dict:
    """Replay a saved selection design manifest against a population and verify exact ref match."""
    child = engagement_dir(folder)
    eng = read_engagement(child)
    designs = eng.get("sampleDesigns") or []
    manifest = next((d for d in designs if isinstance(d, dict) and str(d.get("designId") or "") == str(design_id)), None)
    if manifest is None:
        raise EngineError(f"Selection design {design_id!r} was not found in 03_Sampling/selection-manifests.json.")

    replay_payload = {
        "folder": folder,
        "section": manifest.get("section", ""),
        "paper": manifest.get("paper", ""),
        "docType": manifest.get("docType", ""),
        "stratum": manifest.get("stratum", ""),
        "populationVersion": manifest.get("populationVersion", ""),
        "selectionVersion": manifest.get("selectionVersion", ""),
        "approvedMethod": manifest.get("approvedMethod", "systematic_count"),
        "size": manifest.get("proposedSize"),
        "proposedSize": manifest.get("proposedSize"),
        "start": manifest.get("start"),
        "interval": manifest.get("interval"),
        "seed": manifest.get("seed"),
        "keyItemThreshold": manifest.get("keyItemThreshold"),
        "exclusions": manifest.get("exclusions", []),
        "credits": manifest.get("explicitCredits", []),
        "separateCredits": manifest.get("separateCredits", True),
        "includeCredits": manifest.get("includeCredits", False),
        "fullSectionTotal": manifest.get("fullSectionTotal"),
        "population": population,
        "save": False,
    }
    replayed = select_sample(replay_payload, final=False)
    replayed_manifest = replayed["designManifest"]

    expected_refs = list(manifest.get("selectedRefs") or [])
    reperformed_refs = list(replayed_manifest.get("selectedRefs") or [])
    expected_keys = list(manifest.get("selectedKeys") or [])
    reperformed_keys = list(replayed_manifest.get("selectedKeys") or [])

    refs_match = reperformed_refs == expected_refs
    keys_match = (reperformed_keys == expected_keys) if expected_keys else refs_match
    credit_fields = ("explicitCredits", "creditKeys", "creditCount", "creditTotal")
    credits_match = all(manifest[key] == replayed_manifest[key] for key in credit_fields if key in manifest)
    matches = bool(refs_match and keys_match and credits_match)

    return {
        "ok": True,
        "designId": design_id,
        "matches": matches,
        "refsMatch": refs_match,
        "keysMatch": keys_match,
        "creditsMatch": credits_match,
        "approvedMethod": manifest.get("approvedMethod"),
        "expectedRefs": expected_refs,
        "reperformedRefs": reperformed_refs,
        "expectedSelectedTotal": manifest.get("selectedTotal"),
        "reperformedSelectedTotal": replayed_manifest.get("selectedTotal"),
        "missingRefs": [r for r in expected_refs if r not in reperformed_refs],
        "unexpectedRefs": [r for r in reperformed_refs if r not in expected_refs],
        "reperformedManifest": replayed_manifest,
    }


def _ambiguous_section(section: str) -> str:
    if not section:
        return "missing_section"
    if any(sep in section for sep in (",", ";", "/", "|")):
        return "ambiguous_section"
    return ""


def _read_sample_snapshot_rows(path: Path) -> list[dict]:
    data = load_json(path, [])
    if isinstance(data, list):
        return [row for row in data if isinstance(row, dict)]
    if isinstance(data, dict):
        for key in ("rows", "samples"):
            if isinstance(data.get(key), list):
                return [row for row in data[key] if isinstance(row, dict)]
    return []


def migrate_samples(folder: str, dry_run: bool = False, reverse: bool = False) -> dict:
    """Deterministically migrate legacy samples + history into scoped records with quarantine and backup."""
    child = engagement_dir(folder)
    eng = read_engagement(child)
    if eng.get("sealed"):
        raise EngagementSealedError("The engagement is sealed. Record an unseal before migrating samples.")

    sampling_dir = child / "03_Sampling"
    active_file = samples_path(child)
    quarantine_file = quarantine_path(child)
    backup_file = sampling_dir / "_migration_backup.json"
    history_dir = sampling_dir / "_history"

    if reverse:
        if not backup_file.is_file():
            raise EngineError("No pre-migration backup exists in 03_Sampling/_migration_backup.json.")
        backup = load_json(backup_file, {})
        prior_active = backup.get("samples", [])
        prior_quarantine = backup.get("quarantine")
        if dry_run:
            return {
                "dryRun": True, "reversed": True,
                "restoredCount": len(prior_active),
                "quarantineRestored": len(prior_quarantine) if isinstance(prior_quarantine, list) else 0,
                "activeIds": [r.get("sampleId", "") for r in prior_active],
            }
        save_json(active_file, prior_active)
        if prior_quarantine is None:
            if quarantine_file.is_file():
                save_json(quarantine_file, [])
        else:
            save_json(quarantine_file, prior_quarantine)
        append_history(child, {
            "actor": "External Auditor Framework Engine",
            "phase": "05 - Sampling", "section": "Sampling",
            "action": "Reversed sample migration",
            "summary": f"Restored {len(prior_active)} sample rows from pre-migration backup.",
            "sources": ["03_Sampling/_migration_backup.json"],
            "checks": ["Pre-migration active view restored"],
            "evidenceStatus": "Attempted",
            "substantiveGeneration": eng.get("substantiveGeneration", 0) + 1,
            "reviewGeneration": eng.get("reviewGeneration", 0) + 1,
        })
        return {
            "dryRun": False, "reversed": True,
            "restoredCount": len(prior_active),
            "activeIds": [r.get("sampleId", "") for r in prior_active],
            "revision": read_engagement(child)["revision"],
        }

    # Chronological snapshots: legacy _history/samples-*.json first, then active samples.json.
    snapshots = []
    if history_dir.is_dir():
        for hist_file in sorted(history_dir.glob("*.json"), key=lambda p: p.name):
            if hist_file.name.startswith("superseded-"):
                continue
            rows = _read_sample_snapshot_rows(hist_file)
            if rows:
                snapshots.append((f"_history/{hist_file.name}", rows))
    current_active = _read_sample_snapshot_rows(active_file)
    if current_active:
        snapshots.append(("samples.json", current_active))

    existing_quarantine = _read_sample_snapshot_rows(quarantine_file)
    quarantine_by_key = {}
    for row in existing_quarantine:
        clean_q = dict(row)
        q_key = digest({k: v for k, v in clean_q.items() if k not in {"quarantinedAt", "migratedFrom"}})
        quarantine_by_key[q_key] = clean_q

    by_scope = {}
    for source_name, rows in snapshots:
        scope_buckets = {}
        for idx, raw_row in enumerate(rows, start=1):
            norm = _normalize_sample_row(raw_row, idx, allow_blank_id=True)
            reason = _ambiguous_section(norm["section"])
            if reason:
                q_rec = {**norm, "quarantineReason": reason, "migratedFrom": source_name}
                q_key = digest({k: v for k, v in q_rec.items() if k not in {"quarantinedAt", "migratedFrom"}})
                quarantine_by_key[q_key] = q_rec
                continue
            scope_key = (norm["section"], norm["paper"], norm["stratum"])
            scope_buckets.setdefault(scope_key, []).append(norm)
        for scope_key, bucket_rows in scope_buckets.items():
            # Newer snapshot owns that exact scope; within the same snapshot, detect duplicate IDs.
            by_scope[scope_key] = (source_name, bucket_rows)

    by_sample_id = {}
    for scope_key in sorted(by_scope):
        source_name, bucket_rows = by_scope[scope_key]
        for row in bucket_rows:
            by_sample_id.setdefault(row["sampleId"], []).append((source_name, row))

    active_out = []
    for sample_id in sorted(by_sample_id):
        claims = by_sample_id[sample_id]
        signatures = {
            (r["section"], r["paper"], r["reference"], r["amount"])
            for _, r in claims
        }
        if len(claims) > 1 and len(signatures) > 1:
            for source_name, row in claims:
                q_rec = {**row, "quarantineReason": "duplicate_conflicting_ownership", "migratedFrom": source_name}
                q_key = digest({k: v for k, v in q_rec.items() if k not in {"quarantinedAt", "migratedFrom"}})
                quarantine_by_key[q_key] = q_rec
        else:
            # Deterministic single owner (latest source / highest precedence)
            active_out.append(claims[-1][1])

    active_out.sort(key=lambda r: (r["section"], r["paper"], r["stratum"], r["sampleId"]))
    quarantine_out = [quarantine_by_key[k] for k in sorted(quarantine_by_key)]

    prior_active_raw = load_json(active_file, []) if active_file.is_file() else []
    prior_quarantine_raw = load_json(quarantine_file, []) if quarantine_file.is_file() else []
    changed = (active_out != prior_active_raw) or (quarantine_out != prior_quarantine_raw)

    result = {
        "dryRun": dry_run,
        "reversed": False,
        "changed": changed,
        "activeCount": len(active_out),
        "quarantinedCount": len(quarantine_out),
        "activeIds": [row["sampleId"] for row in active_out],
        "quarantinedIds": [row.get("sampleId", "") for row in quarantine_out],
        "samples": active_out,
        "quarantine": quarantine_out,
    }
    if dry_run:
        return result

    if not backup_file.is_file():
        save_json(backup_file, {
            "createdAt": now_iso(),
            "samples": prior_active_raw if isinstance(prior_active_raw, list) else [],
            "quarantine": load_json(quarantine_file, None) if quarantine_file.is_file() else None,
        })
    if changed:
        _history_copy(child, "03_Sampling", active_file)
        save_json(active_file, active_out)
        if quarantine_out or quarantine_file.is_file():
            save_json(quarantine_file, quarantine_out)
        append_history(child, {
            "actor": "External Auditor Framework Engine",
            "phase": "05 - Sampling", "section": "Sampling",
            "action": "Migrated samples into scoped records",
            "summary": f"Migrated {len(active_out)} scoped sample row(s); quarantined {len(quarantine_out)} row(s).",
            "sources": ["03_Sampling/samples.json", "03_Sampling/_history/"],
            "checks": ["Deterministic scoped sample migration", "Ambiguous/conflicting rows quarantined"],
            "evidenceStatus": "Attempted",
            "substantiveGeneration": eng.get("substantiveGeneration", 0) + 1,
            "reviewGeneration": eng.get("reviewGeneration", 0) + 1,
        })
    result["revision"] = read_engagement(child)["revision"]
    return result


def evidence_path(child: Path) -> Path:
    return child / "05_Evidence" / "evidence-index.json"


def requests_path(child: Path) -> Path:
    return child / "05_Evidence" / "requests.json"


VALID_REQUEST_KINDS = {"Request", "Confirmation"}
VALID_REQUEST_STATUSES = {"Draft", "Open", "Partial", "Overdue", "Received", "Alternative", "Closed"}


def _normalize_received_files(files, req_id: str) -> list[dict]:
    if files is None:
        return []
    if not isinstance(files, list):
        raise EngineError(f"Request {req_id} receivedFiles must be a list.")
    out = []
    for idx, item in enumerate(files, start=1):
        if not isinstance(item, dict):
            raise EngineError(f"Request {req_id} receivedFiles[{idx}] must be an object.")
        ref = str(item.get("ref") or "").strip()
        source_name = str(item.get("sourceName") or "").strip()
        sha = str(item.get("sha256") or "").strip()
        received_at = str(item.get("receivedAt") or "").strip()
        if not ref and not source_name:
            raise EngineError(f"Request {req_id} receivedFiles[{idx}] needs ref or sourceName.")
        out.append({
            "ref": ref,
            "sha256": sha,
            "sourceName": source_name or ref,
            "receivedAt": received_at or now_local(),
        })
    return out


def _normalize_request_row(row: dict, index: int, existing_by_id: dict, actor: str) -> dict:
    if not isinstance(row, dict):
        raise EngineError(f"Evidence request {index} must be an object.")
    req_id = str(row.get("id") or "").strip() or f"REQ-{index:04d}"
    title = str(row.get("title") or "").strip()
    if not title:
        raise EngineError(f"Evidence request {req_id} requires a title.")
    kind = str(row.get("kind") or "Request").strip() or "Request"
    if kind not in VALID_REQUEST_KINDS:
        raise EngineError(f"Evidence request {req_id}: invalid kind {kind!r}.")
    status = str(row.get("status") or "Draft").strip() or "Draft"
    if status not in VALID_REQUEST_STATUSES:
        raise EngineError(f"Evidence request {req_id}: invalid status {status!r}.")
    version_raw = row.get("version", 1)
    if isinstance(version_raw, bool):
        raise EngineError(f"Evidence request {req_id}: version must be an integer >= 1.")
    try:
        version = int(version_raw)
    except (TypeError, ValueError):
        raise EngineError(f"Evidence request {req_id}: version must be an integer >= 1.")
    if version < 1:
        raise EngineError(f"Evidence request {req_id}: version must be >= 1.")

    due_date = str(row.get("dueDate") or "").strip()
    if due_date and not re.fullmatch(r"\d{4}-\d{2}-\d{2}", due_date):
        raise EngineError(f"Evidence request {req_id}: dueDate must be YYYY-MM-DD.")

    outstanding_raw = row.get("outstandingItems")
    if outstanding_raw is None:
        outstanding_items = []
    elif isinstance(outstanding_raw, list):
        outstanding_items = [str(item).strip() for item in outstanding_raw if str(item or "").strip()]
    elif isinstance(outstanding_raw, str):
        outstanding_items = [part.strip() for part in outstanding_raw.splitlines() if part.strip()]
    else:
        raise EngineError(f"Evidence request {req_id} outstandingItems must be a list.")

    received_files = _normalize_received_files(row.get("receivedFiles"), req_id)
    alt_work = str(row.get("alternativeWork") or "").strip()
    alt_ref = str(row.get("alternativeEvidenceRef") or "").strip()
    escalated = bool(row.get("escalated", False))

    prior = existing_by_id.get(req_id) or {}
    prior_history = list(prior.get("history") or [])
    incoming_history = row.get("history")
    if incoming_history is None:
        incoming_history = []
    elif not isinstance(incoming_history, list) or any(not isinstance(h, dict) for h in incoming_history):
        raise EngineError(f"Evidence request {req_id} history must be a list of objects.")

    # Enforce append-only history: prior entries are never dropped.
    if len(incoming_history) >= len(prior_history) and incoming_history[:len(prior_history)] == prior_history:
        history = list(incoming_history)
    else:
        history = list(prior_history)
        for item in incoming_history:
            if item not in history:
                history.append(item)

    if not history or (
        prior and (
            prior.get("status") != status
            or prior.get("version") != version
            or prior.get("receivedFiles") != received_files
            or prior.get("alternativeWork") != alt_work
            or prior.get("alternativeEvidenceRef") != alt_ref
            or bool(prior.get("escalated", False)) != escalated
        )
    ):
        history.append({
            "at": now_local(),
            "actor": actor,
            "status": status,
            "version": version,
            "escalated": escalated,
            "receivedFilesCount": len(received_files),
            "note": f"Status {status} (v{version})" if prior else f"Recorded {kind} ({status}, v{version})",
        })

    return {
        "id": req_id,
        "section": str(row.get("section") or "").strip(),
        "riskId": str(row.get("riskId") or "").strip(),
        "title": title,
        "kind": kind,
        "owner": str(row.get("owner") or "").strip(),
        "dueDate": due_date,
        "version": version,
        "status": status,
        "outstandingItems": outstanding_items,
        "receivedFiles": received_files,
        "alternativeWork": alt_work,
        "alternativeEvidenceRef": alt_ref,
        "escalated": escalated,
        "history": history,
    }


def save_requests(payload: dict) -> dict:
    """Persist evidence requests / confirmations to 05_Evidence/requests.json (never auto-sends)."""
    if not isinstance(payload, dict):
        raise EngineError("Send a JSON object for save-requests.")
    child = engagement_dir(payload.get("folder", ""))
    eng = read_engagement(child)
    op_id = str(payload.get("commandId") or "").strip()
    req_hash = str(payload.get("commandHash") or "") or digest({
        "requests": payload.get("requests"),
        "request": payload.get("request"),
    })
    if op_id:
        prior = next((event for event in eng["history"] if event.get("id") == op_id), None)
        if prior:
            if prior.get("commandHash") and prior["commandHash"] != req_hash:
                raise EngineError("This command ID was already used for a different request.")
            saved = dict(prior.get("requestSaveResult") or {})
            saved["idempotent"] = True
            saved["historyId"] = prior["id"]
            saved["revision"] = eng["revision"]
            return saved

    expected = payload.get("revision")
    if expected not in (None, "") and expected != eng["revision"]:
        raise RevisionConflictError("The engagement changed. Refresh before saving evidence requests.")
    if eng.get("sealed"):
        raise EngagementSealedError("The engagement is sealed. Record an unseal before changing it.")

    target = requests_path(child)
    existing = load_json(target, [])
    if not isinstance(existing, list):
        raise EngineError("The existing evidence requests register is unreadable.")
    existing_by_id = {
        str(item.get("id") or "").strip(): item
        for item in existing
        if isinstance(item, dict) and str(item.get("id") or "").strip()
    }
    actor = _actor(payload.get("actor"))

    if "requests" in payload and payload["requests"] is not None:
        raw_list = payload["requests"]
        if not isinstance(raw_list, list):
            raise EngineError("Send requests as a list.")
        if len(raw_list) > MAX_ROWS:
            raise EngineError(f"Save at most {MAX_ROWS} evidence requests at a time.")
        out, seen = [], set()
        for idx, row in enumerate(raw_list, start=1):
            norm = _normalize_request_row(row, idx, existing_by_id, actor)
            if norm["id"] in seen:
                raise EngineError(f"Duplicate evidence request ID {norm['id']!r}.")
            seen.add(norm["id"])
            out.append(norm)
    elif isinstance(payload.get("request"), dict):
        single = _normalize_request_row(payload["request"], len(existing) + 1, existing_by_id, actor)
        out = []
        replaced = False
        for item in existing:
            if isinstance(item, dict) and str(item.get("id") or "").strip() == single["id"]:
                out.append(single)
                replaced = True
            elif isinstance(item, dict):
                out.append(item)
        if not replaced:
            out.append(single)
    else:
        raise EngineError("Send requests (list) or request (object) to save-requests.")

    _history_copy(child, "05_Evidence", target)
    save_json(target, out)
    result = {
        "count": len(out),
        "requests": out,
        "path": str(target),
    }
    hist_entry = {
        "actor": actor,
        "phase": "07 - Evidence & Vouching",
        "section": "Evidence requests",
        "action": "Saved evidence request register",
        "summary": f"{len(out)} evidence request(s) saved in 05_Evidence/requests.json.",
        "sources": ["05_Evidence/requests.json"],
        "checks": ["Request IDs unique", "Append-only request history preserved", "No automatic external transmission"],
        "evidenceStatus": "Attempted",
        "substantiveGeneration": eng.get("substantiveGeneration", 0) + 1,
        "reviewGeneration": eng.get("reviewGeneration", 0) + 1,
    }
    if op_id:
        hist_entry["id"] = op_id
        hist_entry["commandHash"] = req_hash
        hist_entry["requestSaveResult"] = {"count": len(out), "path": str(target)}
    entry = append_history(child, hist_entry)
    result["historyId"] = entry["id"]
    result["revision"] = read_engagement(child)["revision"]
    return result


def _evidence_index(child: Path) -> list:
    rows = load_json(evidence_path(child), [])
    if not isinstance(rows, list):
        raise EngineError("The evidence index is unreadable.")
    return rows


def _inside(child: Path, reference: str) -> Path:
    path = (child / reference).resolve()
    if Path(reference).is_absolute() or not path.is_relative_to(child.resolve()):
        raise EngineError("Evidence files must stay inside the engagement folder.")
    return path


def _entry(record: dict) -> dict:
    return {key: record.get(key, "") for key in
            ("ref", "section", "type", "file", "sha256", "bytes", "indexedAt", "addedBy", "note")}


def _evidence_ref(name: str, taken=()) -> str:
    """A document's name in the letters a reference can hold, told apart from the ones taken. Same rule as server.mjs."""
    kind = Path(name).suffix
    text = unicodedata.normalize("NFKD", Path(name).name[:-len(kind)] if kind else Path(name).name)
    text = re.sub(r"[^A-Za-z0-9 ._-]+", " ", re.sub("[\u0300-\u036f]", "", text))
    text = re.sub(r"^[^A-Za-z0-9]+", "", re.sub(r"\s+", " ", text)).strip() or "Document"
    kind = re.sub(r"[^A-Za-z0-9]", "", kind)
    tails = [""] + ([f" {kind}"] if kind else []) + [f" {number}" for number in range(2, len(taken) + 3)]
    references = (text[:80 - len(tail)].strip() + tail for tail in tails)
    return next(reference for reference in references if reference not in taken)


def index_evidence(payload: dict) -> dict:
    child = engagement_dir(payload.get("folder", ""))
    eng = read_engagement(child)
    expected = payload.get("revision")
    if expected not in (None, "") and expected != eng["revision"]:
        raise RevisionConflictError("The engagement changed. Refresh before indexing evidence.")
    if eng.get("sealed"):
        raise EngagementSealedError("The engagement is sealed. Record an unseal before changing it.")
    actor = _actor(payload.get("actor"))
    index = _evidence_index(child)
    known = {row.get("ref"): row for row in index}
    added, skipped, changed, refused = [], [], [], []
    entries = payload.get("entries")
    scanning = entries is None and payload.get("scan") is True
    if scanning:
        entries = []
        taken = set(known)
        evidence_dir = child / "05_Evidence"
        for path in sorted(evidence_dir.rglob("*")):
            if (not path.is_file() or path.name.startswith(("~$", "."))
                    or path.name.casefold() in {"thumbs.db", "desktop.ini"}):
                continue
            relative = path.relative_to(child).as_posix()
            if relative.startswith("05_Evidence/_archive/") or path in {evidence_path(child), requests_path(child)}:
                continue
            # One document that can't be listed is named with its reason, and the others still are.
            if path.stat().st_size == 0:
                refused.append({"file": relative, "reason": "The document is empty."})
                continue
            digest_value = file_hash(path)
            listed = [row for row in index if row.get("file") == relative]
            if listed:
                if any(row.get("sha256") == digest_value for row in listed):
                    skipped.append(listed[0].get("ref"))
                else:
                    refused.append({"file": relative, "reason": "The document changed after it was listed. "
                                    "Save the new version under a new name and keep the old one."})
                continue
            plain = _evidence_ref(path.name)
            if known.get(plain, {}).get("sha256") == digest_value:
                skipped.append(plain)
                continue
            reference = _evidence_ref(path.name, taken)
            taken.add(reference)
            entries.append({"ref": reference, "file": relative, "type": path.suffix.lstrip(".").lower(),
                            "section": payload.get("section", "")})
    if not isinstance(entries, list) or not (entries or scanning):
        raise EngineError("Send evidence entries, or scan: true to index 05_Evidence.")
    for item in entries:
        if not isinstance(item, dict):
            raise EngineError("An evidence entry is not a record.")
        reference = str(item.get("ref", "")).strip()
        if not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9 ._-]{0,79}", reference):
            raise EngineError("Evidence references use letters, numbers, spaces, dots, dashes or underscores.")
        is_external = (
            "externalLocator" in item
            or str(item.get("type") or "").strip().casefold() == "external"
            or str(item.get("storage") or "").strip().casefold() == "external"
        )
        if is_external:
            for req_key in ("externalLocator", "version", "verifiedBy", "reviewedBy"):
                if not has_reference(item.get(req_key)):
                    raise EngineError(
                        f"Controlled external evidence {reference!r} requires {req_key}."
                    )
            if reference in known:
                existing = known[reference]
                if (existing.get("externalLocator") == item.get("externalLocator")
                        and existing.get("version") == item.get("version")):
                    skipped.append(reference)
                    continue
                raise EngineError(f"Evidence reference {reference!r} is already indexed under a different version.")
            row = {
                "ref": reference, "section": str(item.get("section", "")).strip(),
                "type": str(item.get("type", "")).strip() or "external",
                "storage": "external",
                "externalLocator": str(item.get("externalLocator", "")).strip(),
                "version": str(item.get("version", "")).strip(),
                "verifiedBy": str(item.get("verifiedBy", "")).strip(),
                "reviewedBy": str(item.get("reviewedBy", "")).strip(),
                "engagementId": str(item.get("engagementId") or eng["id"]).strip(),
                "period": str(item.get("period") or eng.get("fy", "")).strip(),
                "file": "", "sha256": "", "bytes": 0,
                "indexedAt": now_local(), "addedBy": actor,
                "note": str(item.get("note", "")).strip(),
            }
            index.append(row)
            known[reference] = row
            added.append(row)
            continue

        relative = str(item.get("file", "")).strip().replace("\\", "/")
        path = _inside(child, relative)
        if not path.is_file() or path.stat().st_size == 0:
            raise EngineError(f"Evidence file {relative!r} is missing or empty.")
        digest_value = file_hash(path)
        existing = known.get(reference)
        if existing and existing.get("sha256") == digest_value:
            skipped.append(reference)
            continue
        if existing:
            changed.append(reference)
            raise EngineError(
                f"Evidence reference {reference!r} is already indexed and the file changed. "
                "Add the new version under a new reference.")
        row = {"ref": reference, "section": str(item.get("section", "")).strip(),
               "type": str(item.get("type", "")).strip() or path.suffix.lstrip(".").lower(),
               "file": path.relative_to(child).as_posix(), "sha256": digest_value,
               "bytes": path.stat().st_size, "indexedAt": now_local(), "addedBy": actor,
               "engagementId": str(item.get("engagementId") or eng["id"]).strip(),
               "period": str(item.get("period") or eng.get("fy", "")).strip(),
               "note": str(item.get("note", "")).strip()}
        index.append(row)
        known[reference] = row
        added.append(row)
    if added:
        save_json(evidence_path(child), index)
        append_history(child, {
            "actor": actor, "phase": "07 - Evidence & Vouching", "section": "Evidence",
            "action": "Indexed evidence files",
            "summary": f"Indexed {len(added)} evidence file(s): " + ", ".join(row["ref"] for row in added),
            "sources": [row["file"] or row.get("externalLocator", "") for row in added][:20],
            "checks": ["sha256 recorded for every indexed file"],
            "evidenceStatus": "Verified",
            "substantiveGeneration": eng.get("substantiveGeneration", 0) + 1,
            "reviewGeneration": eng.get("reviewGeneration", 0) + 1,
        })
    return {"indexed": len(added), "skipped": len(skipped), "refused": refused, "entries": added,
            "total": len(index), "path": str(evidence_path(child))}


def put_evidence_file(folder: str, source: str, reference: str, section: str,
                      kind: str, actor: str = "") -> dict:
    child = engagement_dir(folder)
    eng = read_engagement(child)
    if eng.get("sealed"):
        raise EngagementSealedError("The engagement is sealed. Record an unseal before adding evidence.")
    origin = Path(source)
    if not origin.is_file():
        raise EngineError("The evidence file was not found.")
    if origin.name.startswith("~$"):
        raise WorkspaceBusyError("Close the Office file and retry. A temporary owner file cannot be evidence.")
    if origin.stat().st_size == 0:
        raise EngineError("The evidence file is empty.")
    if origin.stat().st_size > MAX_UPLOAD_BYTES:
        raise EngineError("The evidence file is larger than 100 MB.")
    safe_ref = str(reference or "").strip()
    if not re.fullmatch(r"[A-Za-z0-9][A-Za-z0-9 ._-]{0,79}", safe_ref):
        raise EngineError("Choose a reference of letters, numbers, spaces, dots, dashes or underscores.")
    index = _evidence_index(child)
    if any(row.get("ref") == safe_ref for row in index):
        raise EngineError(f"Evidence reference {safe_ref!r} is already indexed. Use a new reference.")
    name = origin.name.replace("/", "-").replace("\\", "-")
    target = child / "05_Evidence" / name
    if target.exists():
        stem, suffix = Path(name).stem, Path(name).suffix
        target = child / "05_Evidence" / f"{stem}-{safe_ref}{suffix}"
        counter = 2
        while target.exists():
            target = child / "05_Evidence" / f"{stem}-{safe_ref}-{counter}{suffix}"
            counter += 1
    target.parent.mkdir(parents=True, exist_ok=True)
    before = file_hash(origin)
    shutil.copy2(origin, target)
    if file_hash(target) != before:
        raise EngineError("The copied evidence did not match the source file.")
    row = {"ref": safe_ref, "section": str(section or "").strip(),
           "type": str(kind or "").strip() or target.suffix.lstrip(".").lower(),
           "file": target.relative_to(child).as_posix(), "sha256": before,
           "bytes": target.stat().st_size, "indexedAt": now_local(),
           "addedBy": _actor(actor), "engagementId": eng["id"],
           "period": eng.get("fy", ""), "note": ""}
    index.append(row)
    save_json(evidence_path(child), index)
    append_history(child, {
        "actor": row["addedBy"], "phase": "07 - Evidence & Vouching", "section": row["section"] or "Evidence",
        "action": f"Added evidence {safe_ref}",
        "summary": f"Copied {name} into 05_Evidence with sha256 {before[:16]}.",
        "sources": [row["file"]], "checks": ["sha256 verified after copy"],
        "evidenceStatus": "Verified",
        "substantiveGeneration": eng.get("substantiveGeneration", 0) + 1,
        "reviewGeneration": eng.get("reviewGeneration", 0) + 1,
    })
    return {"entry": row, "total": len(index), "revision": read_engagement(child)["revision"]}


TB_SYNONYMS = {
    "accountCode": ("code", "accountcode", "accountno", "accountnumber", "accno", "acc", "number"),
    "accountName": ("account", "accountname", "description", "name", "detail", "accountdescription"),
    "debit": ("debit", "dr", "debits"),
    "credit": ("credit", "cr", "credits"),
    "balance": ("balance", "closingbalance", "amount", "closing", "netbalance",
                "rep", "reported", "final", "reportedbalance"),
}

IMPORT_SYNONYMS = {
    "accountCode": TB_SYNONYMS["accountCode"],
    "accountName": ("account", "accountname", "name", "accountdescription", "detail", "description"),
    "description": ("description", "desc", "narrative", "memo", "particulars"),
    "debit": TB_SYNONYMS["debit"],
    "credit": TB_SYNONYMS["credit"],
    "balance": TB_SYNONYMS["balance"],
    "date": ("date", "txdate", "transactiondate", "postingdate", "docdate", "entrydate"),
    "currency": ("currency", "ccy", "curr"),
    "period": ("period", "fy", "fiscalperiod", "month", "yearmonth"),
    "reference": ("reference", "ref", "docno", "documentno", "voucher", "journalno", "txid", "entryno"),
    "signConvention": ("signconvention", "sign", "drcrind", "drcr"),
    "sourceRow": ("sourcerow", "rowid", "linenumber", "lineno", "line"),
}
VALID_IMPORT_KINDS = {"tb", "gl", "py", "subledger"}


def _match_header(row) -> dict:
    found = {}
    for index, cell in enumerate(row):
        key = re.sub(r"[^a-z]", "", str(cell or "").casefold())
        if not key:
            continue
        for field, names in TB_SYNONYMS.items():
            if field not in found and key in names:
                found[field] = index
    return found


def _match_import_header(row) -> dict:
    found = {}
    for index, cell in enumerate(row):
        key = re.sub(r"[^a-z]", "", str(cell or "").casefold())
        if not key:
            continue
        for field, names in IMPORT_SYNONYMS.items():
            if field not in found and key in names:
                found[field] = index
    return found


AGE_ANALYSIS_SYNONYMS = {
    "entityCode": (
        "debtorcode", "customercode", "suppliercode", "vendorcode", "creditorcode",
        "accountcode", "code", "accno", "accountno", "accountnumber",
    ),
    "entityName": (
        "debtor", "debtorname", "customer", "customername", "client", "clientname",
        "supplier", "suppliername", "vendor", "vendorname", "creditor", "creditorname",
        "payee", "counterparty", "party", "accountname", "account", "name",
    ),
    "current": ("current", "curr", "030", "0to30", "030days", "notdue"),
    "days30": ("30days", "days30", "30d", "d30", "3060", "3160", "3160days", "30"),
    "days60": ("60days", "days60", "60d", "d60", "6090", "6190", "6190days", "60"),
    "days90": ("90days", "days90", "90d", "d90", "90120", "91120", "91120days", "90"),
    "days120": (
        "120days", "days120", "120d", "d120", "120plus", "120plusdays", "over120", "over120days", "120",
        "90plus", "90plusdays", "over90", "over90days",
    ),
    "total": ("total", "totaldue", "totalbalance", "balance", "closingbalance", "amount", "outstanding", "netbalance"),
    "recast": ("recast", "recastvariance", "variance", "diff", "difference"),
    "date": IMPORT_SYNONYMS["date"],
    "currency": IMPORT_SYNONYMS["currency"],
    "period": IMPORT_SYNONYMS["period"],
    "reference": IMPORT_SYNONYMS["reference"],
    "sourceRow": IMPORT_SYNONYMS["sourceRow"],
}
AGE_BUCKET_FIELDS = ("current", "days30", "days60", "days90", "days120")
_AGE_TOTAL_LABELS = {"total", "grand total", "totals", "subtotal", "sub-total"}


def _match_age_analysis_header(row) -> tuple[dict, str]:
    found = {}
    entity_header = ""
    for index, cell in enumerate(row):
        raw_text = str(cell or "").strip()
        key = re.sub(r"[^a-z0-9]", "", raw_text.casefold())
        if not key:
            continue
        for field, names in AGE_ANALYSIS_SYNONYMS.items():
            if field not in found and key in names:
                found[field] = index
                if field == "entityName":
                    entity_header = raw_text.casefold()
                break
    buckets_found = sum(1 for b in AGE_BUCKET_FIELDS if b in found)
    has_entity = "entityName" in found or "entityCode" in found
    if not has_entity or not (buckets_found >= 2 or ("total" in found and buckets_found >= 1)):
        return {}, ""
    if any(tok in entity_header for tok in ("supplier", "vendor", "creditor", "payee")):
        subtype = "age_analysis_creditors"
    elif any(tok in entity_header for tok in ("debtor", "customer", "client")):
        subtype = "age_analysis_debtors"
    else:
        subtype = "age_analysis"
    return found, subtype


def _csv_table(text: str) -> list[list]:
    """Split delimited text on the separator that yields a usable header row.

    Excel writes semicolons where the decimal separator is a comma.
    """
    tables = [list(csv.reader(io.StringIO(text, newline=""), delimiter=mark)) for mark in (",", ";", "\t")]
    for table in tables:
        for row in table[:40]:
            found = _match_import_header(row)
            has_account = "accountCode" in found or "accountName" in found
            if (has_account and ("balance" in found or {"debit", "credit"} <= set(found))) or _match_age_analysis_header(row)[0]:
                return table
    return tables[0]


def _split_amount_error(row, header_width: int) -> str:
    """Spot an unquoted 1000,50 that a comma-separated file has cut into two cells."""
    extra = [str(cell).strip() for cell in row[header_width:] if str(cell or "").strip()]
    if extra and all(re.fullmatch(r"[\d\s.,()]+", cell) for cell in extra):
        return ("The row has more columns than the header, so an amount was split at its comma. "
                "Save the file with semicolons between columns, or put quotes around the amounts.")
    return ""


def _resolve_amount_format(cells, requested: str = "") -> tuple[str, str]:
    """Settle how a file writes amounts from every (row, text) cell. Returns (format, problem)."""
    if requested:
        return requested, ""
    examples: dict[str, tuple] = {}
    for row_label, text in cells:
        style = amount_style(text)
        if style and style not in examples:
            examples[style] = (row_label, str(text).strip())
    if POINT in examples and COMMA in examples:
        (point_row, point_text), (comma_row, comma_text) = examples[POINT], examples[COMMA]
        return "", (f"The amounts use two formats: {point_text} in row {point_row} and {comma_text} in row {comma_row}. "
                    "Correct the source file, or choose the amount format.")
    known = POINT if POINT in examples else COMMA if COMMA in examples else ""
    if not known and "ambiguous" in examples:
        row_label, text = examples["ambiguous"]
        thousands = parse_amount(text, COMMA if "." in text else POINT)
        decimals = parse_amount(text, POINT if "." in text else COMMA)
        return "", (f"{text} in row {row_label} could mean {thousands} or {decimals}, and nothing else in the file shows which. "
                    "Choose the amount format: decimal-point for 1,234.56 or decimal-comma for 1 234,56.")
    return known, ""


def _import_amount(value, label: str, amount_format: str) -> Decimal:
    try:
        return parse_amount(value, amount_format or None)
    except AmbiguousAmount:
        raise EngineError(f"{label}: choose whether {str(value).strip()} uses a decimal point or a decimal comma.")
    except ValueError as exc:
        reason = f" ({exc})" if str(exc).startswith("not written") else ""
        raise EngineError(f"{label} must be a number{reason}.")


# A workbook is a ZIP file, so a small one can unpack to gigabytes. These limits hold a full ledger for a large client.
_WORKBOOK_BYTES = 300 * 1024 * 1024
_SHEET_ROWS = 400_000
_SHEET_COLUMNS = 200


def _check_workbook_size(source: Path) -> None:
    """Refuse a workbook that would unpack to more than the computer can hold, before anything is unpacked."""
    with zipfile.ZipFile(source) as package:
        if sum(item.file_size for item in package.infolist()) > _WORKBOOK_BYTES:
            raise EngineError("This workbook is too large to read once it is opened. Save only the sheet with the figures as a CSV file and choose that.")


def _sheet_rows(sheet) -> list[list]:
    """The cells of a sheet, without the empty rows and columns that stray formatting leaves far below and beside them."""
    rows: list[list] = []
    empty = 0
    for row in sheet.iter_rows(values_only=True, max_col=_SHEET_COLUMNS):
        if all(value is None for value in row):
            empty += 1
            continue
        if len(rows) + empty >= _SHEET_ROWS:  # before the gap is filled in, so one cell far below costs nothing
            raise EngineError(f"This sheet has figures below row {_SHEET_ROWS:,}. Delete stray cells under the table, or bring the file in as separate periods.")
        rows.extend([] for _ in range(empty))
        empty = 0
        rows.append(list(row))
    return rows


def _read_tabular_source(source: Path) -> tuple[list[list], list[list]]:
    """Return (val_table, raw_table) from .csv or .xlsx/.xlsm; raw_table preserves Excel formulas."""
    suffix = source.suffix.casefold()
    if suffix == ".csv":
        payload = source.read_bytes()
        try:
            text = payload.decode("utf-8-sig")
        except UnicodeDecodeError:
            text = payload.decode("cp1252", errors="replace")  # Excel's "CSV" on Windows
        table = _csv_table(text)
        return table, table
    if suffix in {".xlsx", ".xlsm"}:
        try:
            from openpyxl import load_workbook
        except ImportError:
            raise EngineError("openpyxl is required to read an .xlsx financial import. Install it, or export CSV.")
        try:
            _check_workbook_size(source)
            wb_raw = load_workbook(source, read_only=True, data_only=False, keep_links=False)
            wb_val = load_workbook(source, read_only=True, data_only=True, keep_links=False)
        except (OSError, ValueError) as error:
            raise WorkspaceBusyError(f"The workbook could not be read ({error}). Close it in Excel and retry.")
        except (zipfile.BadZipFile, KeyError, SyntaxError):  # XML errors are syntax errors.
            raise EngineError("This isn't a readable Excel workbook. It may be damaged, or another kind of file renamed to .xlsx. "
                              "Open it in Excel and save it again as .xlsx or CSV.")
        try:
            raw_table, val_table = (_sheet_rows(book.worksheets[0]) for book in (wb_raw, wb_val))
        finally:
            wb_raw.close()
            wb_val.close()
        return val_table, raw_table
    if suffix == ".pdf":
        raise EngineError("PDF financial files are not parsed. Export to CSV or XLSX first; "
                          "a guessed parse is worse than none.")
    raise EngineError("Choose a .csv or .xlsx file.")


def _parse_import_date(raw) -> tuple[dt_date, str]:
    if isinstance(raw, datetime):
        d = raw.date()
        return d, d.isoformat()
    if isinstance(raw, dt_date):
        return raw, raw.isoformat()
    return _parse_date_text(str(raw or "").strip())


@lru_cache(maxsize=4096)
def _parse_date_text(txt: str) -> tuple[dt_date, str]:
    for fmt in ("%Y-%m-%d", "%Y/%m/%d", "%d/%m/%Y", "%d-%m-%Y"):
        try:
            d = datetime.strptime(txt[:10] if len(txt) >= 10 and txt[4] in "-/" and txt[10:11] in ("", "T", " ") else txt, fmt).date()
            return d, d.isoformat()
        except ValueError:
            continue
    if re.fullmatch(r"\d{4}-\d{2}-\d{2}T.+", txt):
        d = datetime.fromisoformat(txt.replace("Z", "+00:00")).date()
        return d, d.isoformat()
    raise ValueError(f"Invalid date: {txt!r}")


def _period_bounds(period_str: str, year_end: str = "") -> tuple[dt_date, dt_date] | None:
    p = str(period_str or "").strip()
    if not p:
        return None
    m_ym = re.fullmatch(r"(\d{4})-(\d{2})", p)
    if m_ym:
        y, m = int(m_ym.group(1)), int(m_ym.group(2))
        if not 1 <= m <= 12:
            raise EngineError(f"Invalid period month {p!r}.")
        start = dt_date(y, m, 1)
        if m == 12:
            end = dt_date(y, 12, 31)
        else:
            end = dt_date(y, m + 1, 1) - timedelta(days=1)
        return start, end
    m_y = re.fullmatch(r"(\d{4})", p)
    if m_y:
        y = int(m_y.group(1))
        return dt_date(y, 1, 1), dt_date(y, 12, 31)
    m_fy = re.fullmatch(r"FY\s*(\d{4})", p, flags=re.I)
    if m_fy:
        y = int(m_fy.group(1))
        if year_end and re.fullmatch(r"\d{4}-\d{2}-\d{2}", year_end):
            ye = dt_date.fromisoformat(year_end)
            if ye.year == y:
                from standards import year_start
                return year_start(ye), ye
        return dt_date(y, 1, 1), dt_date(y, 12, 31)
    m_range = re.fullmatch(r"(\d{4}-\d{2}-\d{2})\s*(?:\.\.|:|/)\s*(\d{4}-\d{2}-\d{2})", p)
    if m_range:
        start = dt_date.fromisoformat(m_range.group(1))
        end = dt_date.fromisoformat(m_range.group(2))
        if start > end:
            raise EngineError(f"Period start {start} is after end {end}.")
        return start, end
    raise EngineError(f"Unsupported period format {p!r}. Use YYYY-MM, YYYY, FYyyyy, or YYYY-MM-DD..YYYY-MM-DD.")


def _periods_overlap(p1: str, range1: tuple[str, str], p2: str, range2: tuple[str, str], year_end: str = "") -> bool:
    if p1 and p2:
        if p1.casefold() == p2.casefold():
            return True
        b1 = _period_bounds(p1, year_end)
        b2 = _period_bounds(p2, year_end)
        if b1 and b2 and max(b1[0], b2[0]) <= min(b1[1], b2[1]):
            return True
    s1, e1 = range1
    s2, e2 = range2
    if s1 and e1 and s2 and e2:
        return max(dt_date.fromisoformat(s1), dt_date.fromisoformat(s2)) <= min(
            dt_date.fromisoformat(e1), dt_date.fromisoformat(e2)
        )
    return False


def _imports_dir(child: Path) -> Path:
    return child / "01_Source_Data" / "_imports"


def _batches_path(child: Path, kind: str) -> Path:
    return _imports_dir(child) / f"{kind}-batches.json"


def _requested_amount_format(value) -> str:
    text = str(value or "").strip().casefold()
    if text in {"", "auto"}:
        return ""
    if text not in AMOUNT_FORMATS:
        raise EngineError("Choose an amount format: auto, decimal-point or decimal-comma.")
    return text


def stage_import(folder: str, source: str, kind: str = "tb", period: str = "",
                 currency: str = "USD", mapping_version: str = "v1", commit: bool = False, *,
                 csv_text: str = "", coverage_type: str = "", coverage_note: str = "",
                 revision: str | None = None, amount_format: str = "",
                 replace: bool = False, replace_reason: str = "") -> dict:
    """Parse, validate, and optionally commit a TB, GL, PY, or subledger import batch.

    ``replace`` swaps out an earlier batch for the same period, with a reason. The earlier
    batch stays on file under ``replacedBatches`` and is no longer used.
    """
    norm_kind = str(kind or "tb").strip().casefold()
    if norm_kind not in VALID_IMPORT_KINDS:
        raise EngineError(f"Unsupported import kind {kind!r}. Choose one of: tb, gl, py, subledger.")
    amount_format = _requested_amount_format(amount_format)
    child = engagement_dir(folder) if str(folder or "").strip() else None
    eng = read_engagement(child) if child is not None else {}
    if revision not in (None, "") and revision != eng.get("revision"):
        raise RevisionConflictError("The engagement changed. Refresh before staging the import.")
    if csv_text:
        source_name = str(source or "").strip()
        if not source_name:
            raise EngineError("Enter a source reference for pasted financial rows.")
        csv_text = csv_text.lstrip("\ufeff")
        file_sha256 = hashlib.sha256(csv_text.encode("utf-8")).hexdigest()
        val_table = raw_table = _csv_table(csv_text)
        is_text = True
    else:
        path = Path(source)
        if not path.is_file():
            raise EngineError("The import file was not found.")
        source_name = path.name
        file_sha256 = file_hash(path)
        val_table, raw_table = _read_tabular_source(path)
        is_text = path.suffix.casefold() == ".csv"

    coverage_type = str(coverage_type or "").strip()
    coverage_note = str(coverage_note or "").strip()
    if coverage_type and (norm_kind != "gl" or coverage_type not in {"Full GL", "AP-only extract", "Unknown"}):
        raise EngineError("Choose a valid coverage type for a GL import.")
    if coverage_type == "AP-only extract" and not coverage_note:
        raise EngineError("Describe the coverage limitation for an AP-only extract.")
    year_end = str(eng.get("yearEnd") or "").strip()
    eff_period = str(period or "").strip()
    eff_currency = str(currency or eng.get("currency") or DEFAULT_CURRENCY).strip() or DEFAULT_CURRENCY
    eff_mapping = str(mapping_version or "v1").strip() or "v1"
    period_bounds = _period_bounds(eff_period, year_end) if eff_period else None
    header_at, columns = None, {}
    is_age_analysis = False
    subledger_type = "gl_subledger" if norm_kind == "subledger" else ""
    for index, row in enumerate(val_table[:40]):
        candidate = _match_import_header(row)
        if ("accountCode" in candidate or "accountName" in candidate) and (
            norm_kind != "subledger" or "balance" in candidate or {"debit", "credit"} <= set(candidate)
        ):
            header_at = index
            columns = candidate
            break
    if header_at is None and norm_kind == "subledger":
        for index, row in enumerate(val_table[:40]):
            age_cols, detected_subtype = _match_age_analysis_header(row)
            if age_cols:
                header_at = index
                columns = age_cols
                is_age_analysis = True
                subledger_type = detected_subtype
                break
    if header_at is None:
        if norm_kind == "subledger":
            raise EngineError(
                "No header row was found. Provide an account code/name with balance or debit/credit columns, "
                "or an age-analysis header (e.g. Debtor/Supplier, Current, 30/60/90/120 days, Total)."
            )
        raise EngineError("No header row was found. The sheet needs an account code or account name column.")
    if not is_age_analysis and "balance" not in columns and not {"debit", "credit"} <= set(columns):
        raise EngineError("The header needs a balance column, or both debit and credit columns.")

    errors: list[dict] = []
    parsed_rows: list[dict] = []
    seen_keys: set = set()
    seen_source_rows: set[str] = set()
    detected_sign_modes: set[str] = set()
    detected_explicit_conventions: set[str] = set()
    dates_seen: list[dt_date] = []

    amount_fields = (*AGE_BUCKET_FIELDS, "total", "recast") if is_age_analysis else ("debit", "credit", "balance")
    amount_columns = [columns[field] for field in amount_fields if field in columns]
    detected_format, format_problem = _resolve_amount_format(
        ((header_at + 2 + offset, row[index]) for offset, row in enumerate(val_table[header_at + 1:])
         for index in amount_columns if index < len(row)),
        amount_format,
    )
    if format_problem:
        errors.append({"row": 0, "side": "amountFormat", "message": format_problem})
    if is_text:
        header_width = len(val_table[header_at])
        for offset, row in enumerate(val_table[header_at + 1:]):
            problem = _split_amount_error(row, header_width)
            if problem:
                errors.append({"row": header_at + 2 + offset, "side": "columns", "message": problem})
    # A file whose format is unknown is refused as a whole, so only the format error is reported.
    data_rows = [] if format_problem else val_table[header_at + 1:]

    if is_age_analysis:
        for offset, val_row in enumerate(data_rows):
            sheet_row = header_at + 2 + offset
            raw_row = raw_table[header_at + 1 + offset] if (header_at + 1 + offset) < len(raw_table) else val_row
            row_has_formula = False
            for col_idx, raw_cell in enumerate(raw_row):
                if isinstance(raw_cell, str) and raw_cell.lstrip().startswith("="):
                    col_label = next((k for k, v in columns.items() if v == col_idx), f"col-{col_idx + 1}")
                    errors.append({
                        "row": sheet_row,
                        "side": col_label,
                        "message": f"Formula cells are not permitted ({raw_cell.strip()}).",
                    })
                    row_has_formula = True

            def age_cell(field: str):
                idx = columns.get(field)
                return val_row[idx] if idx is not None and idx < len(val_row) else None

            entity_code = str(age_cell("entityCode") or "").strip()
            entity_name = str(age_cell("entityName") or "").strip()
            if not entity_code and not entity_name and not row_has_formula:
                if all(v is None or str(v).strip() == "" for v in val_row):
                    continue
            if row_has_formula:
                continue
            if not entity_code and entity_name.casefold() in _AGE_TOTAL_LABELS:
                continue
            if not entity_code and not entity_name:
                errors.append({"row": sheet_row, "side": "entityName", "message": "Entity name or code is missing."})
                continue

            row_source_num = str(age_cell("sourceRow") or "").strip()
            if row_source_num:
                if row_source_num in seen_source_rows:
                    errors.append({
                        "row": sheet_row,
                        "side": "sourceRow",
                        "message": f"Duplicate sourceRow {row_source_num!r} in {norm_kind.upper()} batch.",
                    })
                seen_source_rows.add(row_source_num)
            source_row_label = row_source_num or str(sheet_row)

            raw_date = age_cell("date")
            iso_date = ""
            if raw_date is not None and str(raw_date).strip() != "":
                try:
                    parsed_d, iso_date = _parse_import_date(raw_date)
                    dates_seen.append(parsed_d)
                    if period_bounds and not (period_bounds[0] <= parsed_d <= period_bounds[1]):
                        errors.append({
                            "row": sheet_row,
                            "side": "date",
                            "message": f"Date {iso_date} is outside expected period {eff_period}.",
                        })
                except ValueError as exc:
                    errors.append({"row": sheet_row, "side": "date", "message": str(exc)})

            row_currency = str(age_cell("currency") or eff_currency).strip() or eff_currency
            row_period = str(age_cell("period") or eff_period).strip()
            buckets: dict[str, Decimal] = {}
            row_numeric_ok = True
            for bucket in AGE_BUCKET_FIELDS:
                raw_val = age_cell(bucket) if bucket in columns else None
                if raw_val is None or str(raw_val).strip() == "":
                    buckets[bucket] = Decimal(0)
                else:
                    try:
                        buckets[bucket] = _import_amount(raw_val, f"Row {sheet_row} {bucket}", detected_format)
                    except EngineError as exc:
                        errors.append({"row": sheet_row, "side": bucket, "message": str(exc)})
                        row_numeric_ok = False
            bucket_sum = sum(buckets.values(), Decimal(0))

            balance_dec = bucket_sum
            if "total" in columns:
                raw_tot = age_cell("total")
                if raw_tot is not None and str(raw_tot).strip() != "":
                    try:
                        balance_dec = _import_amount(raw_tot, f"Row {sheet_row} total", detected_format)
                    except EngineError as exc:
                        errors.append({"row": sheet_row, "side": "total", "message": str(exc)})
                        row_numeric_ok = False

            recast_dec = Decimal(0)
            if "recast" in columns:
                raw_rec = age_cell("recast")
                if raw_rec is not None and str(raw_rec).strip() != "":
                    try:
                        recast_dec = _import_amount(raw_rec, f"Row {sheet_row} recast", detected_format)
                    except EngineError as exc:
                        errors.append({"row": sheet_row, "side": "recast", "message": str(exc)})
                        row_numeric_ok = False

            if not row_numeric_ok:
                continue

            debit_dec = balance_dec if balance_dec > 0 else Decimal(0)
            credit_dec = -balance_dec if balance_dec < 0 else Decimal(0)
            parsed_rows.append({
                "sourceRow": source_row_label,
                "date": iso_date,
                "currency": row_currency,
                "period": row_period,
                "accountCode": entity_code,
                "accountName": entity_name or entity_code,
                "reference": str(age_cell("reference") or "").strip(),
                "description": entity_name or entity_code,
                "debit": _money(debit_dec),
                "credit": _money(credit_dec),
                "balance": _money(balance_dec),
                "current": _money(buckets["current"]),
                "days30": _money(buckets["days30"]),
                "days60": _money(buckets["days60"]),
                "days90": _money(buckets["days90"]),
                "days120": _money(buckets["days120"]),
                "recast": _money(recast_dec),
                "bucketSum": _money(bucket_sum),
                "recastVariance": _money(balance_dec - bucket_sum),
                "rowType": "age_analysis",
                "subledgerType": subledger_type,
                "signConvention": "signed",
                "fileSha256": file_sha256,
                "mappingVersion": eff_mapping,
            })

    for offset, val_row in ([] if is_age_analysis else enumerate(data_rows)):
        sheet_row = header_at + 2 + offset
        raw_row = raw_table[header_at + 1 + offset] if (header_at + 1 + offset) < len(raw_table) else val_row

        # 1) Formula check across every cell in the raw row
        row_has_formula = False
        for col_idx, raw_cell in enumerate(raw_row):
            if isinstance(raw_cell, str) and raw_cell.lstrip().startswith("="):
                col_label = next((k for k, v in columns.items() if v == col_idx), f"col-{col_idx + 1}")
                errors.append({
                    "row": sheet_row,
                    "side": col_label,
                    "message": f"Formula cells are not permitted ({raw_cell.strip()}).",
                })
                row_has_formula = True

        def cell(field: str):
            idx = columns.get(field)
            return val_row[idx] if idx is not None and idx < len(val_row) else None

        code = str(cell("accountCode") or "").strip()
        name = str(cell("accountName") or "").strip()
        desc = str(cell("description") or "").strip()
        if not code and not name and not desc and not row_has_formula:
            # Skip completely empty trailing/spacer rows.
            if all(v is None or str(v).strip() == "" for v in val_row):
                continue

        if row_has_formula:
            continue

        row_source_num = str(cell("sourceRow") or "").strip()
        if row_source_num:
            if row_source_num in seen_source_rows:
                errors.append({
                    "row": sheet_row,
                    "side": "sourceRow",
                    "message": f"Duplicate sourceRow {row_source_num!r} in {norm_kind.upper()} batch.",
                })
            seen_source_rows.add(row_source_num)
        source_row_label = row_source_num or str(sheet_row)

        # 2) Date validation + period boundary check
        raw_date = cell("date")
        iso_date = ""
        if raw_date is not None and str(raw_date).strip() != "":
            try:
                parsed_d, iso_date = _parse_import_date(raw_date)
                dates_seen.append(parsed_d)
                if period_bounds and not (period_bounds[0] <= parsed_d <= period_bounds[1]):
                    errors.append({
                        "row": sheet_row,
                        "side": "date",
                        "message": f"Date {iso_date} is outside expected period {eff_period}.",
                    })
            except ValueError as exc:
                errors.append({"row": sheet_row, "side": "date", "message": str(exc)})

        row_period = str(cell("period") or eff_period).strip()
        row_currency = str(cell("currency") or eff_currency).strip() or eff_currency

        # 3) Numeric amount validation
        row_numeric_ok = True
        debit_dec = Decimal(0)
        credit_dec = Decimal(0)
        balance_dec = None

        if "debit" in columns:
            raw_dr = cell("debit")
            if raw_dr is not None and str(raw_dr).strip() != "":
                try:
                    debit_dec = _import_amount(raw_dr, f"Row {sheet_row} debit", detected_format)
                except EngineError as exc:
                    errors.append({"row": sheet_row, "side": "debit", "message": str(exc)})
                    row_numeric_ok = False
        if "credit" in columns:
            raw_cr = cell("credit")
            if raw_cr is not None and str(raw_cr).strip() != "":
                try:
                    credit_dec = _import_amount(raw_cr, f"Row {sheet_row} credit", detected_format)
                except EngineError as exc:
                    errors.append({"row": sheet_row, "side": "credit", "message": str(exc)})
                    row_numeric_ok = False
        if "balance" in columns:
            raw_bal = cell("balance")
            if raw_bal is None or str(raw_bal).strip() == "":
                if "debit" in columns and "credit" in columns and row_numeric_ok:
                    balance_dec = debit_dec - credit_dec
                else:
                    errors.append({"row": sheet_row, "side": "balance", "message": "Balance value is missing."})
                    row_numeric_ok = False
            else:
                try:
                    balance_dec = _import_amount(raw_bal, f"Row {sheet_row} balance", detected_format)
                except EngineError as exc:
                    errors.append({"row": sheet_row, "side": "balance", "message": str(exc)})
                    row_numeric_ok = False
        elif row_numeric_ok:
            balance_dec = debit_dec - credit_dec

        if not row_numeric_ok:
            continue

        # 4) Sign convention & debit/credit conflict checks
        explicit_sign = str(cell("signConvention") or "").strip()
        if explicit_sign:
            detected_explicit_conventions.add(explicit_sign.casefold())
        if debit_dec < 0:
            errors.append({
                "row": sheet_row,
                "side": "debit",
                "message": f"Negative debit ({_money(debit_dec)}) conflicts with standard Dr/Cr sign convention.",
            })
        if credit_dec < 0:
            errors.append({
                "row": sheet_row,
                "side": "credit",
                "message": f"Negative credit ({_money(credit_dec)}) conflicts with standard Dr/Cr sign convention.",
            })
        if debit_dec > 0 and credit_dec > 0 and ("balance" not in columns or norm_kind in {"gl", "subledger"}):
            errors.append({
                "row": sheet_row,
                "side": "debit/credit",
                "message": f"Row has conflicting positive debit ({_money(debit_dec)}) and credit ({_money(credit_dec)}).",
            })
        if "balance" in columns and ("debit" in columns or "credit" in columns) and balance_dec is not None:
            net_dr_cr = debit_dec - credit_dec
            if abs(net_dr_cr) > Decimal("0.005"):
                if abs(net_dr_cr - balance_dec) <= Decimal("0.005"):
                    detected_sign_modes.add("dr-minus-cr")
                elif abs((-net_dr_cr) - balance_dec) <= Decimal("0.005"):
                    detected_sign_modes.add("cr-minus-dr")
                    errors.append({
                        "row": sheet_row,
                        "side": "balance",
                        "message": (
                            f"Sign convention conflict: balance {_money(balance_dec)} is inverted relative to "
                            f"debit ({_money(debit_dec)}) minus credit ({_money(credit_dec)})."
                        ),
                    })
                else:
                    errors.append({
                        "row": sheet_row,
                        "side": "balance",
                        "message": (
                            f"Balance {_money(balance_dec)} does not equal debit ({_money(debit_dec)}) "
                            f"minus credit ({_money(credit_dec)})."
                        ),
                    })

        # 5) Duplicate key check within TB / PY batches
        if norm_kind in {"tb", "py"}:
            dup_key = code or ("", name)
            if dup_key in seen_keys:
                errors.append({
                    "row": sheet_row,
                    "side": "accountCode" if code else "accountName",
                    "message": f"Duplicate account key {code or name!r} in {norm_kind.upper()} batch.",
                })
            seen_keys.add(dup_key)

        row_sign_conv = explicit_sign or ("dr-minus-cr" if ("debit" in columns or "credit" in columns) else "signed")
        row_type = "summary"
        if norm_kind in {"gl", "subledger"} and (
            iso_date or str(cell("reference") or "").strip() or "balance" not in columns
        ):
            row_type = "transaction"
        parsed_rows.append({
            "sourceRow": source_row_label,
            "date": iso_date,
            "currency": row_currency,
            "period": row_period,
            "accountCode": code,
            "accountName": name or desc,
            "reference": str(cell("reference") or "").strip(),
            "description": desc or name,
            "debit": _money(debit_dec),
            "credit": _money(credit_dec),
            "balance": _money(balance_dec or Decimal(0)),
            "rowType": row_type,
            "signConvention": row_sign_conv,
            "fileSha256": file_sha256,
            "mappingVersion": eff_mapping,
        })

    if len(detected_sign_modes) > 1 or len(detected_explicit_conventions) > 1:
        errors.append({
            "row": 0,
            "side": "signConvention",
            "message": "Mixed sign conventions detected across rows in this import batch.",
        })
    if not parsed_rows and not errors:
        errors.append({"row": 0, "side": "file", "message": "No financial rows were found under the header."})

    min_date = min(dates_seen).isoformat() if dates_seen else ""
    max_date = max(dates_seen).isoformat() if dates_seen else ""

    # 6) Batch idempotency, PY read-only lock, and overlapping period detection
    existing_store = {"kind": norm_kind, "batches": []}
    batch_file = _batches_path(child, norm_kind) if child is not None else None
    if batch_file is not None and batch_file.is_file():
        loaded_store = load_json(batch_file, {"kind": norm_kind, "batches": []})
        if isinstance(loaded_store, dict) and isinstance(loaded_store.get("batches"), list):
            existing_store = loaded_store

    matching_batch = next(
        (b for b in existing_store["batches"] if isinstance(b, dict) and b.get("fileSha256") == file_sha256),
        None,
    )
    misread_batch = None
    amounts_read = ("debit", "credit", "balance", "recast", *AGE_BUCKET_FIELDS)
    if matching_batch is not None and not errors and (
        [[row.get(key) for key in amounts_read] for row in matching_batch.get("rows", []) if isinstance(row, dict)]
        != [[row.get(key) for key in amounts_read] for row in parsed_rows]
    ):
        # Same file, different amounts: it was committed before its number format was read correctly.
        misread_batch, matching_batch = matching_batch, None
        existing_store["batches"] = [b for b in existing_store["batches"] if b is not misread_batch]
    if matching_batch is not None and not errors:
        if coverage_type and (coverage_type != matching_batch.get("coverageType", "")
                              or coverage_note != matching_batch.get("coverageNote", "")):
            raise EngineError("This extract already has a batch with different coverage metadata. Review the existing batch.")
        return {
            "ok": True,
            "committed": bool(commit),
            "idempotent": True,
            "addedRows": 0,
            "duplicateRowsSkipped": len(parsed_rows),
            "batchId": matching_batch.get("batchId", ""),
            "kind": norm_kind,
            "fileSha256": file_sha256,
            "readOnly": bool(matching_batch.get("readOnly", norm_kind == "py")),
            "rowCount": len(parsed_rows),
            "rows": [],
            "errors": [],
            "path": str(batch_file),
            "revision": eng.get("revision", ""),
        }

    replaced: list[dict] = []
    conflicts_with: list[dict] = []
    replace_reason = str(replace_reason or "").strip()
    if matching_batch is None:
        for prev_batch in list(existing_store["batches"]):
            if not isinstance(prev_batch, dict):
                continue
            carried = str(prev_batch.get("batchId") or "").startswith("PY-RF-")
            if norm_kind == "py" and replace and not carried:
                before = str(prev_batch.get("period") or "").strip()
                if before and eff_period and not _periods_overlap(
                        eff_period, (min_date, max_date), before,
                        (str(prev_batch.get("minDate") or ""), str(prev_batch.get("maxDate") or "")), year_end):
                    errors.append({"row": 0, "side": "period", "message": (
                        f"This file is for {eff_period} and the one on file is for {before}, so it can't take its place. Check the period.")})
                    break
                replaced.append(prev_batch)
                continue
            if norm_kind == "py" and prev_batch.get("readOnly") is True:
                if not carried:
                    conflicts_with.append({
                        "batchId": prev_batch.get("batchId", ""), "sourceName": prev_batch.get("sourceName", ""),
                        "period": prev_batch.get("period", ""), "importedAt": prev_batch.get("importedAt", ""),
                    })
                errors.append({
                    "row": 0,
                    "side": "py",
                    "message": (
                        f"Existing prior-year (PY) batch {prev_batch.get('batchId', '')} is read-only "
                        "and cannot be overwritten."
                    ),
                })
                break
            if norm_kind == "subledger":
                prev_subtype = str(prev_batch.get("subledgerType") or "gl_subledger")
                if prev_subtype != subledger_type:
                    continue
            prev_period = str(prev_batch.get("period") or "").strip()
            prev_range = (str(prev_batch.get("minDate") or ""), str(prev_batch.get("maxDate") or ""))
            overlaps = _periods_overlap(eff_period, (min_date, max_date), prev_period, prev_range, year_end)
            if not overlaps and not eff_period and not prev_period and norm_kind in {"tb", "py"}:
                prev_codes = {str(r.get("accountCode") or "").strip() for r in prev_batch.get("rows", []) if r.get("accountCode")}
                curr_codes = {r["accountCode"] for r in parsed_rows if r["accountCode"]}
                if prev_codes & curr_codes:
                    overlaps = True
            if overlaps and replace:
                replaced.append(prev_batch)
                continue
            if overlaps:
                conflicts_with.append({
                    "batchId": prev_batch.get("batchId", ""), "sourceName": prev_batch.get("sourceName", ""),
                    "period": prev_period, "importedAt": prev_batch.get("importedAt", ""),
                })
                errors.append({
                    "row": 0,
                    "side": "period",
                    "message": (
                        f"Overlapping {norm_kind.upper()} period/date import conflicts with existing batch "
                        f"{prev_batch.get('batchId', '')} ({prev_period or 'unspecified period'})."
                    ),
                })
                break

    if replaced and commit and not replace_reason:
        raise EngineError("Say why the earlier import is being replaced.")

    if errors:
        if commit:
            raise EngineError(f"Import validation failed with {len(errors)} error(s): {errors[0]['message']}")
        return {
            "ok": False,
            "committed": False,
            "kind": norm_kind,
            "fileSha256": file_sha256,
            "period": eff_period,
            "currency": eff_currency,
            "mappingVersion": eff_mapping,
            "errors": errors,
            "conflictsWith": conflicts_with,
            "rowCount": 0,
            "rows": [],
        }

    batch_id = f"{norm_kind.upper()}-{_stamp()}-{file_sha256[:8]}"
    warnings = []
    if norm_kind in {"tb", "py"}:
        out_by = sum((_decimal(row.get("balance") or 0, "Balance") for row in parsed_rows), Decimal("0"))
        if abs(out_by) >= Decimal("0.01"):
            warnings.append(f"This trial balance doesn't balance. {'Debits' if out_by > 0 else 'Credits'} are {_money(abs(out_by)):,.2f} more. "
                            "Check for missing accounts before relying on it.")
    if not commit:
        return {
            "ok": True,
            "committed": False,
            "idempotent": False,
            "batchId": batch_id,
            "kind": norm_kind,
            "fileSha256": file_sha256,
            "sourceName": source_name,
            "period": eff_period,
            "currency": eff_currency,
            "mappingVersion": eff_mapping,
            "minDate": min_date,
            "maxDate": max_date,
            "readOnly": norm_kind == "py",
            "columns": sorted(columns),
            "amountFormat": detected_format,
            "rowCount": len(parsed_rows),
            "totals": _import_totals(parsed_rows),
            "replaces": [b.get("batchId", "") for b in replaced],
            "rows": parsed_rows,
            "errors": [],
            "warnings": warnings,
        }

    if child is None:
        raise EngineError("Specify an engagement folder to commit an import batch.")
    if eng.get("sealed"):
        raise EngagementSealedError("The engagement is sealed. Record an unseal before importing data.")

    batch_record = {
        "batchId": batch_id,
        "kind": norm_kind,
        **({"subledgerType": subledger_type} if subledger_type else {}),
        "fileSha256": file_sha256,
        "sourceName": source_name,
        "coverageType": coverage_type,
        "coverageNote": coverage_note,
        "period": eff_period,
        "currency": eff_currency,
        "mappingVersion": eff_mapping,
        "amountFormat": detected_format,
        "minDate": min_date,
        "maxDate": max_date,
        "importedAt": now_local(),
        "readOnly": norm_kind == "py",
        "rowCount": len(parsed_rows),
        "totals": _import_totals(parsed_rows),
        "rows": parsed_rows,
    }
    if misread_batch is not None:
        batch_record["replacesBatchId"] = misread_batch.get("batchId", "")
        batch_record["coverageType"] = coverage_type or misread_batch.get("coverageType", "")
        batch_record["coverageNote"] = coverage_note or misread_batch.get("coverageNote", "")
    if replaced:
        batch_record["replacesBatchId"] = ", ".join(str(b.get("batchId", "")) for b in replaced)
        batch_record["replaceReason"] = replace_reason
    batches = [*(b for b in existing_store["batches"] if not any(b is old for old in replaced)), batch_record]
    retired = [*(existing_store.get("replacedBatches") or []),
               *({**old, "replacedAt": now_local(), "replacedByBatchId": batch_id, "replaceReason": replace_reason}
                 for old in replaced)]
    _history_copy(child, "01_Source_Data", batch_file)
    save_json(batch_file, {"kind": norm_kind, "batches": batches, **({"replacedBatches": retired} if retired else {})})
    entry = append_history(child, {
        "actor": "External Auditor Framework Engine",
        "phase": "01 - Source Data & Imports",
        "section": f"{norm_kind.upper()} import",
        "action": f"Committed validated {norm_kind.upper()} import batch {batch_id}",
        "summary": f"Imported {len(parsed_rows)} row(s) from {source_name} (sha256 {file_sha256[:12]})."
                   + (f" Replaces {misread_batch.get('batchId', '')}, which read the same file with different amounts."
                      if misread_batch is not None else "")
                   + (f" Replaces {batch_record['replacesBatchId']}. Reason: {replace_reason}" if replaced else "")
                   + "".join(f" {warning}" for warning in warnings),
        "sources": [source_name],
        "checks": ["No formulas", "Valid dates and amounts", "Consistent sign conventions", "No overlapping batch"],
        "evidenceStatus": "Attempted",
        "substantiveGeneration": eng.get("substantiveGeneration", 0) + 1,
        "reviewGeneration": eng.get("reviewGeneration", 0) + 1,
    })
    return {
        "ok": True,
        "committed": True,
        "idempotent": False,
        "addedRows": len(parsed_rows),
        "batchId": batch_id,
        "kind": norm_kind,
        "fileSha256": file_sha256,
        "readOnly": norm_kind == "py",
        "rowCount": len(parsed_rows),
        "rows": parsed_rows,
        "errors": [],
        "warnings": warnings,
        "path": str(batch_file),
        "historyId": entry["id"],
        "revision": read_engagement(child)["revision"],
    }


def commit_import(folder: str, source: str, kind: str = "tb", period: str = "",
                  currency: str = "USD", mapping_version: str = "v1", amount_format: str = "") -> dict:
    """Validate and commit a financial import batch."""
    return stage_import(
        folder=folder,
        source=source,
        kind=kind,
        period=period,
        currency=currency,
        mapping_version=mapping_version,
        commit=True,
        amount_format=amount_format,
    )


def _read_tb_rows(source: Path, amount_format: str = "") -> tuple[list, list]:
    val_table, raw_table = _read_tabular_source(source)
    header_at, columns = None, {}
    for index, row in enumerate(val_table[:40]):
        columns = _match_header(row)
        if "accountName" in columns or "accountCode" in columns:
            header_at = index
            break
    if header_at is None:
        raise EngineError("No trial balance header was found. The sheet needs an account code or account name column.")
    if "balance" not in columns and not {"debit", "credit"} <= set(columns):
        raise EngineError("The header needs a balance column, or both debit and credit columns.")
    detected_format, problem = _resolve_amount_format(
        ((header_at + 2 + offset, row[columns[field]]) for offset, row in enumerate(val_table[header_at + 1:])
         for field in ("debit", "credit", "balance") if field in columns and columns[field] < len(row)),
        _requested_amount_format(amount_format),
    )
    if problem:
        raise EngineError(problem)
    rows, skipped = [], 0
    for offset, row in enumerate(val_table[header_at + 1:]):
        raw_row = raw_table[header_at + 1 + offset] if (header_at + 1 + offset) < len(raw_table) else row
        for cell_val in raw_row:
            if isinstance(cell_val, str) and cell_val.lstrip().startswith("="):
                raise EngineError(f"Formula cells are not permitted in trial balance imports ({cell_val.strip()}).")

        def cell(field):
            index = columns.get(field)
            return row[index] if index is not None and index < len(row) else None
        code = str(cell("accountCode") or "").strip()
        name = str(cell("accountName") or "").strip()
        if not code and not name:
            skipped += 1
            continue
        if source.suffix.casefold() == ".csv":
            split_problem = _split_amount_error(row, len(val_table[header_at]))
            if split_problem:
                raise EngineError(f"Row {header_at + 2 + offset}: {split_problem}")

        def number(field):
            return _import_amount(cell(field), f"{field.title()} for {code or name}", detected_format)
        balance = number("balance") if "balance" in columns else number("debit") - number("credit")
        rows.append({"accountCode": code, "accountName": name,
                     "debit": _money(number("debit")) if "debit" in columns else 0.0,
                     "credit": _money(number("credit")) if "credit" in columns else 0.0,
                     "balance": _money(balance)})
    if not rows:
        raise EngineError("No trial balance rows were found under the header.")
    return rows, sorted(columns)


def import_tb(folder: str, source: str, preview: bool = True, amount_format: str = "") -> dict:
    path = Path(source)
    if not path.is_file():
        raise EngineError("The trial balance file was not found.")
    digest_value = file_hash(path)
    rows, columns = _read_tb_rows(path, amount_format)
    result = {"sourcePath": str(path), "sourceName": path.name, "sourceSha256": digest_value,
              "bytes": path.stat().st_size, "columns": columns, "rowCount": len(rows),
              "rows": rows[:500], "truncated": max(0, len(rows) - 500),
              "preview": True, "imported": False}
    if folder:
        child = engagement_dir(folder)
        target = ROOT / "_tb_previews" / f"{read_engagement(child)['id']}.json"
        save_json(target, {"engagementId": read_engagement(child)["id"], "sourceName": path.name,
                           "sourceSha256": digest_value, "previewedAt": now_iso(),
                           "columns": columns, "rowCount": len(rows), "rows": rows})
        result["previewPath"] = str(target)
    result["note"] = ("Preview only. Nothing was written to the engagement; confirm the columns and totals "
                      "before saving reconciliation rows.")
    if not preview:
        raise EngineError("Only preview imports are supported. Save the confirmed rows with save-recons.")
    return result


def export_closeout(folder: str) -> dict:
    child = engagement_dir(folder)
    eng = read_engagement(child)
    if eng.get("sealed"):
        raise EngagementSealedError("The engagement is sealed; the close-out pack would change a sealed archive.")
    gate = blocking_reasons(child, eng, eng["review"], load_checklist())
    readiness = closeout_readiness(eng, child=child)
    mat = eng.get("materiality", {})
    lines = [
        f"# Close-out pack — {eng['clientName']} (FY{eng['fy']})",
        "",
        f"- **Revision:** `{eng['revision']}`",
        f"- **Status:** {eng['status']}",
        f"- **Year end:** {eng.get('yearEnd') or 'to confirm'}",
        f"- **Framework:** {eng.get('framework')}",
        f"- **Materiality:** OM {mat.get('om')}, PM {mat.get('pm')}, CT {mat.get('ct')}"
        f" (confirmed by {eng.get('materialityConfirmedBy') or 'nobody yet'})",
        f"- **Generated:** {now_local()}",
        "",
        "## Sections and coverage",
        "",
        "| Section | Assertions | Procedures | Tested |",
        "|---|---|---|---|",
    ]
    for section in eng.get("sections", []):
        procedures = [proc for proc in section.get("procedures", []) if proc.get("active") is True]
        tested = [proc for proc in procedures if proc.get("status") == "Tested" and proc.get("evidenceRef")]
        lines.append(f"| {section.get('code', '')} {section.get('name', '')} | "
                     f"{len(section.get('assertions', []))} | {len(procedures)} | {len(tested)} |")
    if not eng.get("sections"):
        lines.append("| No sections configured | 0 | 0 | 0 |")
    lines += ["", "## Exceptions", ""]
    if eng.get("exceptions"):
        lines += ["| Ref | Section | Source | Status | Cleared evidence |", "|---|---|---|---|---|"]
        for row in eng["exceptions"]:
            lines.append(f"| {row.get('id')} | {row.get('section', '')} | {row.get('sourceRef', '')} | "
                         f"{row.get('status', '')} | {row.get('clearedEvidence', '')} |")
    else:
        lines.append("No exceptions recorded.")
    lines += ["", "## Journals", ""]
    if eng.get("journals"):
        lines += ["| Ref | Type | Debit | Credit | Amount | Status |", "|---|---|---|---|---|---|"]
        for row in eng["journals"]:
            lines.append(f"| {row.get('id')} | {row.get('type', '')} | {row.get('drAccount', '')} | "
                         f"{row.get('crAccount', '')} | {row.get('amount', '')} | {row.get('status', '')} |")
    else:
        lines.append("No journals proposed.")
    exclusions = (eng.get("planning") or {}).get("accountExclusions") or []
    if exclusions:
        balances = {row["accountCode"]: row["balance"] for row in (eng.get("adjustedTb") or {}).get("accounts", [])}
        lines += ["", "## Accounts left out of the audit sections", "", "| Account | Balance | Reason | Recorded by |", "|---|---|---|---|"]
        for row in exclusions:
            balance = balances.get(str(row.get("accountCode") or "").strip())
            lines.append(f"| {row.get('accountCode', '')} {row.get('accountName', '')} | "
                         f"{f'{balance:,.2f}' if balance is not None else 'not on the trial balance'} | "
                         f"{row.get('reason', '')} | {row.get('recordedBy', '')} |")
    misstatements = misstatement_summary(eng)
    lines += [
        "",
        "## Summary of Audit Misstatements",
        "",
        f"- **Corrected misstatements:** {misstatements['corrected']:.2f}",
        f"- **Uncorrected factual misstatements:** {misstatements['uncorrected']:.2f}",
        f"- **Projected misstatements:** {misstatements['projected']:.2f}",
        f"- **Total uncorrected misstatements:** {misstatements['totalUncorrected']:.2f}",
        f"- **Above Clearly Trivial (CT):** {'Yes' if misstatements['aboveClearlyTrivial'] else 'No'}",
        f"- **Above Performance Materiality (PM):** {'Yes' if misstatements['abovePerformanceMateriality'] else 'No'}",
        f"- **Above Overall Materiality (OM):** {'Yes' if misstatements['aboveOverallMateriality'] else 'No'}",
    ]
    lines += ["", "## Senior review gate", ""]
    if gate["mandatory"] or gate["points"] or gate["exceptions"]:
        for code, state in sorted(gate["mandatory"].items()):
            lines.append(f"- Checklist {code}: {state}")
        for point in gate["points"]:
            lines.append(f"- Open review point {point}")
        for exception in gate["exceptions"]:
            lines.append(f"- Open exception {exception}")
    else:
        lines.append("No blocking checklist items, review points or exceptions are open.")
    lines += ["", "## Close-out readiness", ""]
    for area, reasons in readiness.items():
        if reasons:
            lines.append(f"- **{area.title()}**: " + "; ".join(reasons))
    if not any(readiness.values()):
        lines.append("Planning, coverage and completion requirements are met.")
    lines += ["", "## Recent AI work history", ""]
    for event in eng["history"][-20:]:
        lines.append(f"- {event.get('timestamp', '')} · {event.get('actor', '')} · {event.get('action', '')}"
                     f" — {event.get('summary', '')}")
    lines += ["", "_Generated by eaf export closeout-pack. This pack records the position; it is not a sign-off._", ""]
    out_dir = child / "07_Review_Closeout"
    out_dir.mkdir(parents=True, exist_ok=True)
    target = out_dir / f"Closeout-Pack-{eng.get('shortName', 'Audit')}-FY{eng.get('fy', '')}-{_stamp()}.md"
    target.write_text("\n".join(lines), encoding="utf-8")
    return {
        "path": str(target),
        "revision": eng["revision"],
        "openBlockers": len(gate["mandatory"]) + len(gate["points"]) + len(gate["exceptions"]),
        "misstatementSummary": misstatements,
    }


def _load_wp_export():
    try:
        from . import wp_export
    except ImportError:
        import wp_export
    return wp_export


def _scan_client_request_leaks(xlsx_path: Path, wp_export_mod) -> list[dict]:
    from openpyxl import load_workbook
    leak_patterns = [
        *wp_export_mod._INTERNAL_CLAUSE_PATTERNS,
        re.compile(r"\b(?:internal alternative work|residual stratum|risk rating)\b", re.IGNORECASE),
    ]
    leaks: list[dict] = []
    wb = load_workbook(xlsx_path, data_only=False, rich_text=True)
    try:
        for sheet_name in wb.sheetnames:
            ws = wb[sheet_name]
            for row in ws.iter_rows():
                for cell in row:
                    if cell.value is None:
                        continue
                    text = str(cell.value)
                    if not text.strip():
                        continue
                    for pat in leak_patterns:
                        if pat.search(text):
                            leaks.append({
                                "sheet": sheet_name,
                                "cell": cell.coordinate,
                                "match": pat.pattern,
                                "value": text[:120],
                            })
                            break
    finally:
        wb.close()
    return leaks


def _record_export(child: Path, path: Path, what: str) -> None:
    """Log an export kept in the engagement folder, so the file isn't taken for new audit work."""
    resolved = path.resolve()
    if not resolved.is_relative_to(child.resolve()):
        return
    relative = resolved.relative_to(child.resolve()).as_posix()
    append_history(child, {
        "phase": "09 - Close-out", "actor": "External Auditor Framework", "action": f"Exported {what}",
        "summary": f"Wrote {relative}. No audit record was changed.", "output": relative,
        "wpExport": {"path": relative, "sha256": file_hash(resolved)},
    })


def _export_figures(child: Path, eng: dict) -> dict:
    """What the exported lead sheet is compared with: the imports and the trial balance after journals."""
    figures: dict = {"sources": [], "trialBalance": {}, "priorTrialBalance": {}}
    for kind, label in (("tb", "Trial balance"), ("py", "Prior-year trial balance"), ("gl", "General ledger"),
                        ("subledger", "Sub-ledger")):
        store = _batch_store(child, kind)
        for batch in (store.get("batches") if isinstance(store, dict) else None) or []:
            if not isinstance(batch, dict):
                continue
            figures["sources"].append({"kind": label, "file": str(batch.get("sourceName") or ""),
                                       "period": str(batch.get("period") or ""), "rows": len(batch.get("rows") or [])})
    figures["priorTrialBalance"] = _prior_year_balances(child)
    adjusted = adjusted_trial_balance(eng, child)
    for row in adjusted["rows"] if adjusted else []:
        figures["trialBalance"][row["accountCode"]] = {"unadjusted": row["unadjustedBalance"], "adjusted": row["balance"]}
    return figures


def export_wp(folder: str, section_code: str, out_path: str = "", template_mode: bool = False,
              context: dict | None = None) -> dict:
    """Export a working-paper workbook for one section and verify casts & stale terms.

    ``context`` carries what only the catalogue knows: schedule titles, references and
    the calculator result for each schedule, worked out from the figures on file now.
    """
    wp_export_mod = _load_wp_export()
    child = engagement_dir(folder)
    eng = read_engagement(child)
    code = str(section_code or "").strip()
    if not code:
        raise EngineError("Specify section_code for working paper export.")

    if str(out_path or "").strip():
        target = Path(str(out_path).strip())
    else:
        wp_dir = child / "04_Working_Papers"
        wp_dir.mkdir(parents=True, exist_ok=True)
        safe_sec = re.sub(r"[^A-Za-z0-9._-]+", "-", code).strip("-") or "WP"
        suffix = "-Template" if template_mode else ""
        target = wp_dir / f"WP-{safe_sec}-{eng.get('shortName') or 'Audit'}-FY{eng.get('fy') or ''}{suffix}-{_stamp()}.xlsx"

    if target.resolve().is_relative_to(child.resolve()):
        ensure_writable(child)

    prefs = load_preferences()
    firm_name = str(eng.get("firmName") or prefs.get("firmName") or "").strip()
    forbidden_terms = list(dict.fromkeys([
        *(str(t).strip() for t in (prefs.get("priorClientTerms") or []) if str(t).strip()),
        *(str(t).strip() for t in (eng.get("priorClientTerms") or []) if str(t).strip()),
    ]))
    written_path = wp_export_mod.export_working_paper_xlsx(
        eng,
        code,
        target,
        template_mode=bool(template_mode),
        firm_name=firm_name,
        context=context,
        figures=None if template_mode else _export_figures(child, eng),
    )
    casts = wp_export_mod.verify_workbook_casts(written_path)
    allowed_name = "" if template_mode else f"{eng.get('clientName') or ''} {eng.get('shortName') or ''}".strip()
    stale_scan = wp_export_mod.scan_workbook_stale_names(
        written_path,
        allowed_client_name=allowed_name,
        forbidden_terms=forbidden_terms or None,
    )
    if not stale_scan.get("ok"):
        try:
            Path(written_path).unlink(missing_ok=True)
        except OSError:
            pass
        terms = ", ".join(sorted({hit["term"] for hit in stale_scan.get("hits", [])}))
        raise EngineError(f"Working paper export rejected: stale terms detected ({terms}).")
    _record_export(child, Path(written_path), f"working paper {code}{' (blank template)' if template_mode else ''}")

    return {
        "path": str(written_path),
        "casts": casts,
        "staleScan": stale_scan,
        "revision": eng["revision"],
    }


def paper_model(folder: str, section_code: str, payload: dict | None = None) -> dict:
    """One section's workbook as data for the screen, with work that is typed but not saved yet. Writes nothing."""
    payload = payload if isinstance(payload, dict) else {}
    changes = payload.get("changes") if isinstance(payload.get("changes"), dict) else {}
    # The lock is held only while the files are read, so a save never waits for a paper to be drawn. A paper waits for a
    # long save to finish: nothing is lost by waiting, and an error would stop the auditor.
    with workspace_lock(45.0):
        child = engagement_dir(folder)
        eng = read_engagement(child)
        if not eng.get("sealed"):
            eng.update({key: value for key, value in changes.items() if key in {
                "sections", "exceptions", "journals", "planning", "materiality", "clientName", "yearEnd", "framework", "completion"}})
        firm_name, _, _ = _firm_and_other_clients(eng)
        figures = _export_figures(child, eng)
    wp_export_mod = _load_wp_export()
    book = wp_export_mod.build_working_paper(eng, str(section_code or "").strip(), firm_name=firm_name, context=payload.get("context"),
                                             figures=figures, live=True)
    return {**wp_export_mod.sheet_model(book), "revision": eng["revision"]}


def run_review_checks(folder: str, contexts: dict | None = None) -> dict:
    """Check that the totals add up and that no other client's name appears, on every section's working paper.

    Writes one result file for each check into the close-out folder, which is what checklist
    items SR-03 and SR-04 ask for. Nothing is marked as passed here: a person records that.
    """
    wp_export_mod = _load_wp_export()
    child = engagement_dir(folder)
    ensure_writable(child)
    eng = read_engagement(child)
    firm_name, client, others = _firm_and_other_clients(eng)
    figures = _export_figures(child, eng)
    codes = [str(sec.get("code") or "").strip() for sec in eng.get("sections") or []
             if isinstance(sec, dict) and sec.get("scoped") is not False and sec.get("dormantTemplate") is not True]
    codes = [code for code in codes if code]
    if not codes:
        raise EngineError("There are no working papers to check yet. Fill the lead sheets first.")
    casts, names = [], []
    with tempfile.TemporaryDirectory(prefix="eaf-checks-") as temp:
        for index, code in enumerate(codes):
            path = wp_export_mod.export_working_paper_xlsx(
                eng, code, Path(temp) / f"check-{index}.xlsx", firm_name=firm_name,
                context=(contexts or {}).get(code), figures=figures)
            cast = wp_export_mod.verify_workbook_casts(path)
            scan = wp_export_mod.scan_workbook_stale_names(path, allowed_client_name=client, forbidden_terms=others or None)
            casts.append({"section": code, "ok": cast["ok"], "issues": cast["issues"],
                          "formulaCount": cast["formulaCount"], "totalRowsChecked": cast["totalRowsChecked"]})
            names.append({"section": code, "ok": scan["ok"], "hits": scan["hits"]})
    out_dir = child / "07_Review_Closeout" / "checks"
    out_dir.mkdir(parents=True, exist_ok=True)
    stamp, ran_at, results = _stamp(), now_local(), {}
    for key, rows in (("cast", casts), ("stale_name", names)):
        target = out_dir / f"{key}-{stamp}.json"
        save_json(target, {
            "check": key, "ok": all(row["ok"] for row in rows), "ranAt": ran_at, "engagementId": eng["id"],
            "revision": eng["revision"], "namesLookedFor": others if key == "stale_name" else None, "sections": rows,
        })
        results[key] = {
            "ok": all(row["ok"] for row in rows), "checkRef": target.relative_to(child).as_posix(), "sections": len(rows),
            "problems": [{"section": row["section"], "problems": row.get("issues") or [
                f"{hit['sheet']}!{hit['cell']}: {hit['term']}" for hit in row.get("hits") or []]} for row in rows if not row["ok"]],
        }
    results["cast"]["totalRowsChecked"] = sum(row["totalRowsChecked"] for row in casts)
    results["stale_name"]["namesLookedFor"] = len(others)
    append_history(child, {
        "phase": "08 - Review", "actor": "External Auditor Framework", "action": "Ran the review checks",
        "summary": f"Totals: {'passed' if results['cast']['ok'] else 'problems found'}. "
                   f"Other clients' names: {'none found' if results['stale_name']['ok'] else 'found'}. "
                   f"{len(codes)} section(s) checked. No audit record was changed.",
        "sources": [results["cast"]["checkRef"], results["stale_name"]["checkRef"]],
    })
    return {"ok": True, **results, "revision": read_engagement(child)["revision"]}


def export_client_request(folder: str, out_path: str = "") -> dict:
    """Export a client-safe evidence/confirmation request workbook and verify zero internal leaks."""
    wp_export_mod = _load_wp_export()
    child = engagement_dir(folder)
    eng = read_engagement(child)

    if str(out_path or "").strip():
        target = Path(str(out_path).strip())
    else:
        cr_dir = child / "03_Sampling"
        cr_dir.mkdir(parents=True, exist_ok=True)
        target = cr_dir / f"Client-Request-List-{eng.get('shortName') or 'Audit'}-FY{eng.get('fy') or ''}-{_stamp()}.xlsx"

    if target.resolve().is_relative_to(child.resolve()):
        ensure_writable(child)

    written_path = wp_export_mod.export_client_request_xlsx(eng, target)
    leaks = _scan_client_request_leaks(Path(written_path), wp_export_mod)
    casts = wp_export_mod.verify_workbook_casts(written_path)
    prefs = load_preferences()
    forbidden_terms = list(dict.fromkeys([
        *(str(t).strip() for t in (prefs.get("priorClientTerms") or []) if str(t).strip()),
        *(str(t).strip() for t in (eng.get("priorClientTerms") or []) if str(t).strip()),
    ]))
    stale_scan = wp_export_mod.scan_workbook_stale_names(
        written_path,
        allowed_client_name=f"{eng.get('clientName') or ''} {eng.get('shortName') or ''}".strip(),
        forbidden_terms=forbidden_terms or None,
    )
    if leaks:
        try:
            Path(written_path).unlink(missing_ok=True)
        except OSError:
            pass
        raise EngineError("Client request export rejected: internal audit or materiality markers detected.")
    if not stale_scan.get("ok"):
        try:
            Path(written_path).unlink(missing_ok=True)
        except OSError:
            pass
        terms = ", ".join(sorted({hit["term"] for hit in stale_scan.get("hits", [])}))
        raise EngineError(f"Client request export rejected: stale terms detected ({terms}).")
    _record_export(child, Path(written_path), "client request list")

    return {
        "path": str(written_path),
        "casts": casts,
        "staleScan": stale_scan,
        "leakCheck": {"ok": True, "leaks": []},
        "revision": eng["revision"],
    }


def _firm_and_other_clients(eng: dict) -> tuple[str, str, list[str]]:
    """The firm's name, this client's own names, and the names of other clients to keep out of an export."""
    prefs = load_preferences()
    others = [str(term).strip() for holder in (prefs, eng) for term in holder.get("priorClientTerms") or [] if str(term).strip()]
    return (str(eng.get("firmName") or prefs.get("firmName") or "").strip(),
            f"{eng.get('clientName') or ''} {eng.get('shortName') or ''}".strip(), list(dict.fromkeys(others)))


def _export_target(child: Path, eng: dict, out_path: str, name: str) -> Path:
    """Where a planning, completion or letter export goes. The closeout folder is not part of the file's revision."""
    if str(out_path or "").strip():
        target = Path(str(out_path).strip())
    else:
        folder = child / "07_Review_Closeout"
        folder.mkdir(parents=True, exist_ok=True)
        stem, suffix = name.rsplit(".", 1)
        target = folder / f"{stem}-{eng.get('shortName') or 'Audit'}-FY{eng.get('fy') or ''}-{_stamp()}.{suffix}"
    if target.resolve().is_relative_to(child.resolve()):
        ensure_writable(child)
    return target


def export_letter(folder: str, kind: str, out_path: str = "", item: str = "") -> dict:
    """Draft one letter or report as a Word document. It is always a draft: nobody's signature, name or date is filled in."""
    import letters
    child = engagement_dir(folder)
    eng = read_engagement(child)
    firm, client, others = _firm_and_other_clients(eng)
    try:
        document = letters.build(kind, eng, firm_name=firm, item=item)
    except letters.LetterError as exc:
        raise EngineError(str(exc)) from exc
    target = _export_target(child, eng, out_path, f"DRAFT-{kind}.docx")
    if target.suffix.casefold() != ".docx":
        raise EngineError("A letter is saved as a Word document. Choose a file name ending in .docx.")
    text = "\n".join(document.lines)
    found = sorted({term for term, pattern in _load_wp_export().stale_name_patterns(client, others or None) if pattern.search(text)})
    if found:
        raise EngineError(f"Letter not written: it names another client ({', '.join(found)}). Correct the record it comes from.")
    document.save(target)
    _record_export(child, target, f"draft {letters.KINDS[kind][:1].lower()}{letters.KINDS[kind][1:]}")
    return {"path": str(target), "kind": kind, "title": letters.KINDS[kind], "draft": True, "toComplete": document.gaps, "revision": eng["revision"]}


def export_file_papers(folder: str, out_path: str = "", context: dict | None = None) -> dict:
    """Write the planning and completion papers as one workbook."""
    import file_papers
    wp_export_mod = _load_wp_export()
    child = engagement_dir(folder)
    eng = read_engagement(child)
    firm, client, others = _firm_and_other_clients(eng)
    target = _export_target(child, eng, out_path, "Planning-and-completion.xlsx")
    written = file_papers.export_file_papers_xlsx(eng, target, firm_name=firm, context=context)
    casts = wp_export_mod.verify_workbook_casts(written)
    stale_scan = wp_export_mod.scan_workbook_stale_names(written, allowed_client_name=client, forbidden_terms=others or None)
    if not stale_scan.get("ok"):
        Path(written).unlink(missing_ok=True)
        raise EngineError(f"Planning and completion papers not written: they name another client ({', '.join(sorted({hit['term'] for hit in stale_scan['hits']}))}).")
    _record_export(child, Path(written), "planning and completion papers")
    return {"path": str(written), "casts": casts, "staleScan": stale_scan, "revision": eng["revision"]}


def _load_population_file(file_path: str) -> list[dict]:
    path = Path(file_path)
    if not path.is_file():
        raise EngineError(f"Population file not found: {file_path}")
    raw = path.read_text(encoding="utf-8-sig")
    if path.suffix.casefold() == ".json":
        parsed = json.loads(raw)
        rows = parsed if isinstance(parsed, list) else parsed.get("rows")
        if not isinstance(rows, list):
            raise EngineError("Population JSON must be a list of row objects.")
        return rows
    with path.open("r", encoding="utf-8-sig", newline="") as handle:
        return [dict(row) for row in csv.DictReader(handle)]


def list_groups_payload() -> list:
    from group_registry import list_groups
    issues = []
    groups = list_groups(ROOT, issues)
    return [{"id": group["record"].get("id"), "name": group["record"].get("name"),
             "revision": group.get("revision"), "record": group["record"]} for group in groups]



def use_root(value) -> None:
    """Point every path at a data root named on the command line."""
    global ROOT, PREFS_FILE, INDEX_FILE, DEFAULT_APP_DIR, DEFAULT_SYNC_DIR, LIVE_FILE
    if not value:
        return
    root = Path(value).expanduser().resolve()
    if not root.is_dir():
        raise EngineError("The data root does not exist. Run startup once to seed it.")
    ROOT = root
    PREFS_FILE = root / "_preferences" / "firm-preferences.json"
    INDEX_FILE = root / "engagements-index.json"
    DEFAULT_APP_DIR = root / "_app"
    DEFAULT_SYNC_DIR = root / "_sync"
    if os.environ.get("EAF_LIVE_FILE", "").strip():
        LIVE_FILE = Path(os.environ["EAF_LIVE_FILE"]).expanduser().resolve()
    else:
        LIVE_FILE = root / "_engine" / "live.ndjson"


def format_engine_error(error, args) -> str:
    code = getattr(error, "code", "validation")
    message = str(error)
    if getattr(args, "error_format", "text") == "json":
        return json.dumps({"ok": False, "code": code, "message": message}, ensure_ascii=False) + "\n"
    return f"{message}\n"




def checkpoints_path(child: Path) -> Path:
    return child / "checkpoints.json"


def load_checkpoints(child: Path) -> list[dict]:
    data = load_json(checkpoints_path(child), [])
    if not isinstance(data, list):
        return []
    return [row for row in data if isinstance(row, dict)]


def save_checkpoints(child: Path, items: list[dict]) -> None:
    save_json(checkpoints_path(child), items)


def workflow_status_payload(folder: str) -> dict:
    from workflow import get_workflow_status
    child = engagement_dir(folder)
    eng = read_engagement(child)
    cps = load_checkpoints(child)
    prefs = load_preferences()
    return get_workflow_status(eng, checkpoints=cps, prefs=prefs)


def closeout_readiness_payload(folder: str) -> dict:
    child = engagement_dir(folder)
    eng = read_engagement(child)
    readiness = closeout_readiness(eng, child=child)
    return {
        "engagementId": eng["id"],
        "folder": child.name,
        "revision": eng["revision"],
        "ready": not any(readiness.get(k) for k in ("planning", "coverage", "completion")),
        **readiness,
    }


def request_checkpoint(payload: dict) -> dict:
    from workflow import CHECKPOINT_PHASE_MAP, CHECKPOINT_TYPES
    if not isinstance(payload, dict):
        raise EngineError("Checkpoint payload must be a JSON object.")
    folder = str(payload.get("folder") or "").strip()
    if not folder:
        raise EngineError("Specify folder for request-checkpoint.")
    child = engagement_dir(folder)
    ensure_writable(child)
    eng = read_engagement(child)
    cp_type = str(payload.get("type") or "").strip()
    if cp_type not in CHECKPOINT_TYPES:
        raise EngineError(f"Invalid checkpoint type {cp_type!r}. Expected one of: {', '.join(CHECKPOINT_TYPES)}.")
    summary = str(payload.get("summary") or "").strip() or f"Human review requested for {cp_type}."
    cp_id = str(payload.get("id") or f"CP-{uuid.uuid4().hex[:10].upper()}").strip()
    now_str = now_iso()
    record = {
        "id": cp_id,
        "engagementId": eng["id"],
        "folder": child.name,
        "type": cp_type,
        "phase": str(payload.get("phase") or CHECKPOINT_PHASE_MAP.get(cp_type, "")).strip(),
        "targetRef": str(payload.get("targetRef") or payload.get("section") or "").strip(),
        "summary": summary,
        "proposal": payload.get("proposal") if isinstance(payload.get("proposal"), dict) else {},
        "evidenceRefs": [str(x).strip() for x in (payload.get("evidenceRefs") or []) if str(x).strip()],
        "status": "pending",
        "requestedBy": str(payload.get("requestedBy") or payload.get("actor") or "External Audit Preparer").strip(),
        "requestedAt": now_str,
        "agentRunId": str(payload.get("agentRunId") or "").strip(),
        "decisionNote": "",
        "decidedBy": "",
        "decidedRole": "",
        "decidedAt": "",
        "approvalSource": "",
    }
    items = load_checkpoints(child)
    items.append(record)
    save_checkpoints(child, items)
    append_history(child, {
        "actor": record["requestedBy"],
        "phase": record["phase"] or "09 - Close-out",
        "section": record["targetRef"] or "Checkpoint",
        "action": f"Requested checkpoint {cp_id} ({cp_type})",
        "summary": summary,
        "sources": record["evidenceRefs"],
        "evidenceStatus": "Open",
    })
    return record


def _checkpoint_command_id(cp_id: str, override: str = "") -> str:
    if override:
        return override
    safe = re.sub(r"[^a-zA-Z0-9-]+", "-", str(cp_id or "")).strip("-") or "cp"
    return f"CMD-CHECKPOINT-{safe}"[:84]


def decide_checkpoint(payload: dict) -> dict:
    if not isinstance(payload, dict):
        raise EngineError("Checkpoint decision payload must be a JSON object.")
    folder = str(payload.get("folder") or "").strip()
    cp_id = str(payload.get("checkpointId") or payload.get("id") or "").strip()
    if not folder or not cp_id:
        raise EngineError("Specify folder and checkpointId for decide-checkpoint.")
    decision = str(payload.get("decision") or "").strip().lower()
    if decision not in {"approved", "approved_with_edits", "rejected"}:
        raise EngineError("decision must be 'approved', 'approved_with_edits', or 'rejected'.")
    role = str(payload.get("role") or "").strip().lower()
    if role not in {"reviewer", "partner"}:
        raise ApprovalRequiredError("Only reviewer or partner roles can decide checkpoints.")
    approval_source = str(payload.get("approvalSource") or "").strip()
    if not approval_source:
        raise ApprovalRequiredError("approvalSource is required to decide a checkpoint.")
    refuse_future_approval(approval_source)
    actor = str(payload.get("actor") or ROLE_ACTOR.get(role, role)).strip()
    note = str(payload.get("note") or payload.get("decisionNote") or "").strip()
    edits = payload.get("edits") if isinstance(payload.get("edits"), dict) else {}
    approval_receipt = payload.get("approvalReceipt") or payload.get("approval_receipt")
    command_id = str(payload.get("commandId") or "").strip()

    child = engagement_dir(folder)
    ensure_writable(child)
    items = load_checkpoints(child)
    target = next((row for row in items if row.get("id") == cp_id), None)
    if target is None:
        raise EngagementNotFoundError(f"Checkpoint not found: {cp_id}.")
    if target.get("status") != "pending":
        raise EngineError(f"Checkpoint {cp_id} is already {target.get('status')}.")

    now_str = now_iso()
    target.update({
        "status": decision,
        "decisionNote": note,
        "decidedBy": actor,
        "decidedRole": role,
        "decidedAt": now_str,
        "approvalSource": approval_source,
    })
    if edits:
        target["edits"] = edits

    applied = None
    if decision in {"approved", "approved_with_edits"}:
        eng = read_engagement(child)
        cp_type = str(target.get("type") or "").strip()
        proposal = dict(target.get("proposal") or {})
        if edits:
            proposal.update(edits)
        if cp_type == "materiality_proposal":
            mat_in = proposal.get("materiality") if isinstance(proposal.get("materiality"), dict) else proposal
            mat_keys = {k: mat_in[k] for k in ALLOWED_MATERIALITY_KEYS if k in mat_in}
            if {"om", "pm", "ct"} <= set(mat_keys):
                if valid_materiality(mat_keys):
                    mat_keys["preliminary"] = False
                    if role == "partner":
                        cmd = {
                            "folder": child.name,
                            "engagementId": eng["id"],
                            "revision": eng["revision"],
                            "id": _checkpoint_command_id(cp_id, command_id),
                            "action": "sync",
                            "changes": {
                                "materiality": mat_keys,
                                "materialityConfirmedBy": actor,
                            },
                        }
                        record = apply_app_command(
                            cmd,
                            role="partner",
                            approval_source=approval_source,
                            approval_receipt=approval_receipt,
                        )
                        if isinstance(record, dict):
                            verified_src = next(
                                (s[len("Approval: "):] for s in (record.get("sources") or []) if isinstance(s, str) and s.startswith("Approval: ")),
                                record.get("approvalSource") or "",
                            )
                            if verified_src:
                                approval_source = str(verified_src)
                                target["approvalSource"] = approval_source
                        applied = {"type": "materiality", "confirmed": True, "materiality": mat_keys}
                    else:
                        cmd = {
                            "folder": child.name,
                            "engagementId": eng["id"],
                            "revision": eng["revision"],
                            "id": _checkpoint_command_id(cp_id, command_id),
                            "action": "sync",
                            "changes": {"materiality": {**mat_keys, "preliminary": True}},
                        }
                        apply_app_command(
                            cmd,
                            role=role,
                            approval_source=approval_source,
                            approval_receipt=approval_receipt,
                        )
                        applied = {"type": "materiality", "confirmed": False, "materiality": mat_keys}
        elif cp_type == "sampling_plan":
            if isinstance(proposal.get("rows"), list) and proposal["rows"]:
                res = save_samples({
                    "folder": child.name,
                    "section": target.get("targetRef") or proposal.get("section") or "",
                    "paper": proposal.get("paper") or "",
                    "stratum": proposal.get("stratum") or "",
                    "rows": proposal["rows"],
                    "actor": actor,
                    "replaceAll": bool(proposal.get("replaceAll", False)),
                })
                applied = {"type": "sampling_plan", "saved": len(proposal["rows"]), "result": res}
            elif isinstance(proposal.get("population"), list) and proposal["population"]:
                res = select_sample({**proposal, "folder": child.name, "save": True, "actor": actor})
                applied = {"type": "sampling_plan", "designId": res.get("designId"), "size": res.get("size")}

    if applied is not None:
        target["applied"] = applied
    save_checkpoints(child, items)
    append_history(child, {
        "actor": actor,
        "phase": target.get("phase") or "09 - Close-out",
        "section": target.get("targetRef") or "Checkpoint",
        "action": f"Checkpoint {cp_id} {decision}",
        "summary": note or f"{role.title()} marked {cp_id} as {decision}.",
        "sources": [f"Approval: {approval_source}"],
        "evidenceStatus": "Attempted" if decision != "rejected" else "Open",
    })
    return target


def save_checkpoint_payload(payload: dict) -> dict:
    if isinstance(payload, dict) and payload.get("decision"):
        return decide_checkpoint(payload)
    return request_checkpoint(payload)


def main():
    p = argparse.ArgumentParser(description="External Auditor Framework Workspace Engine v2")
    p.add_argument("--root", default=None,
                   help="Data root override (default: EAF_ROOT, then the recorded workspace)")
    p.add_argument("--error-format", choices=("text", "json"), default="text",
                   help="json prints {ok, code, message} on stderr so the CLI can map the refusal")
    sub = p.add_subparsers(dest="cmd", required=True)

    p_init = sub.add_parser("init-engagement")
    p_init.add_argument("--client-name", required=True)
    p_init.add_argument("--short-name", required=True)
    p_init.add_argument("--fy", required=True)
    p_init.add_argument("--year-end", default="")
    p_init.add_argument("--framework", default="IFRS for SMEs")
    p_init.add_argument("--currency", default="")
    p_init.add_argument("--reference-scheme", choices=("caseware", "international"), default="")
    p_init.add_argument("--jurisdiction-profile", default="")
    p_init.add_argument("--reviewer", default="")
    p_init.add_argument("--caseware-path", default="")
    p_init.add_argument("--om", default="")
    p_init.add_argument("--pm", default="")
    p_init.add_argument("--ct", default="")
    p_init.add_argument("--py-notes", default="")

    p_log = sub.add_parser("log-history")
    p_log.add_argument("--folder", required=True)
    p_log.add_argument("--actor", default="External Audit agent")
    p_log.add_argument("--phase", default="00 - Governance & Setup")
    p_log.add_argument("--section", default="Engagement")
    p_log.add_argument("--action", required=True)
    p_log.add_argument("--summary", required=True)
    p_log.add_argument("--decisions", nargs="*", default=[])
    p_log.add_argument("--sources", nargs="*", default=[])
    p_log.add_argument("--checks", nargs="*", default=[])
    p_log.add_argument("--output", default="")
    p_log.add_argument("--evidence-status", default="Attempted")
    p_log.add_argument("--notes", default="")

    p_exp = sub.add_parser("export-history")
    p_exp.add_argument("--folder", required=True)

    p_exp_alloc = sub.add_parser("export-allocation")
    p_exp_alloc.add_argument("--folder", required=True)
    p_exp_alloc.add_argument("--expected-revision")

    p_imp_alloc = sub.add_parser("import-allocation")
    p_imp_alloc.add_argument("--file", required=True)
    sub.add_parser("preview-allocation", help="Preview an Excel allocation for an engagement using JSON on stdin")

    p_seal = sub.add_parser("seal")
    p_seal.add_argument("--folder", required=True)
    p_seal.add_argument("--reason", default="Final sign-off")
    p_seal.add_argument("--approval-source", required=True)

    p_unseal = sub.add_parser("unseal")
    p_unseal.add_argument("--folder", required=True)
    p_unseal.add_argument("--reason", required=True)
    p_unseal.add_argument("--approval-source", required=True)
    p_unseal.add_argument("--acknowledge-divergence", action="store_true")

    p_verify = sub.add_parser("verify-archive")
    p_verify.add_argument("--folder", required=True)

    p_sync = sub.add_parser("sync-all")
    p_sync.add_argument("--app-dir", default=str(DEFAULT_APP_DIR))
    p_sync.add_argument("--sync-dir", default=str(DEFAULT_SYNC_DIR))
    p_enroll = sub.add_parser("enroll-signer", help="Register a signer's public key. The private key is not stored.")
    p_enroll.add_argument("--principal", required=True)
    p_enroll.add_argument("--role", required=True, choices=("preparer", "reviewer", "partner"))
    p_enroll.add_argument("--public-key", required=True, help="Ed25519 public key as 64 hex characters")
    p_app = sub.add_parser("apply-app-command", help="Read an explicitly confirmed app command as JSON from stdin")
    p_app.add_argument("--approved-role", choices=ROLE_ACTOR)
    p_app.add_argument("--approval-source", help="Trusted approval reference from outside the app payload")
    p_app.add_argument("--approval-receipt", type=Path, help="Detached signed receipt for an enrolled identity")
    sub.add_parser("save-group", help="Save a group draft supplied as JSON on stdin")
    sub.add_parser("consolidate-group", help="Prepare a draft group consolidation supplied as JSON on stdin")
    p_read = sub.add_parser("read-engagement", help="Print one engagement as the app sees it")
    p_read.add_argument("--folder", required=True)
    sub.add_parser("set-preferences", help="Update firm preferences from JSON on stdin")
    sub.add_parser("save-recons", help="Save TB to GL reconciliation rows from JSON on stdin")
    sub.add_parser("reconcile-accounts", help="Reconcile TB and GL rows bidirectionally from JSON on stdin")
    sub.add_parser("save-samples", help="Save sample rows from JSON on stdin")
    sub.add_parser("select-sample", help="Select a systematic sample from JSON on stdin (preview unless save is true)")
    p_reperf = sub.add_parser("reperform-sample", help="Replay a saved selection design manifest against a population")
    p_reperf.add_argument("--folder", default="")
    p_reperf.add_argument("--design-id", default="")
    p_reperf.add_argument("--file", default="")
    p_mig_samples = sub.add_parser("migrate-samples", help="Migrate legacy samples into scoped records with quarantine")
    p_mig_samples.add_argument("--folder", required=True)
    p_mig_samples.add_argument("--dry-run", action="store_true")
    p_mig_samples.add_argument("--reverse", action="store_true")
    sub.add_parser("index-evidence", help="Index evidence files from JSON on stdin, or scan 05_Evidence")
    sub.add_parser("save-requests", help="Save evidence request register from JSON on stdin")
    p_stage_imp = sub.add_parser("stage-import", help="Validate and optionally commit a TB/GL/PY/subledger import")
    p_stage_imp.add_argument("--folder", default="")
    p_stage_imp.add_argument("--file", default="")
    p_stage_imp.add_argument("--kind", default="tb")
    p_stage_imp.add_argument("--period", default="")
    p_stage_imp.add_argument("--currency", default="USD")
    p_stage_imp.add_argument("--mapping-version", default="v1")
    p_stage_imp.add_argument("--commit", action="store_true")
    p_stage_imp.add_argument("--amount-format", default="", choices=["", "auto", *AMOUNT_FORMATS])
    sub.add_parser("list-groups", help="List saved group drafts")
    p_put = sub.add_parser("put-file", help="Copy an evidence file into 05_Evidence and index it")
    p_put.add_argument("--folder", required=True)
    p_put.add_argument("--source", required=True)
    p_put.add_argument("--ref", required=True)
    p_put.add_argument("--section", default="")
    p_put.add_argument("--type", default="")
    p_put.add_argument("--actor", default="")
    p_tb = sub.add_parser("import-tb", help="Preview a trial balance CSV or XLSX; never guesses")
    p_tb.add_argument("--file", required=True)
    p_tb.add_argument("--folder", default="")
    p_tb.add_argument("--preview", action="store_true", default=True)
    p_tb.add_argument("--amount-format", default="", choices=["", "auto", *AMOUNT_FORMATS])
    p_close = sub.add_parser("export-closeout", help="Generate the close-out pack for one engagement")
    p_close.add_argument("--folder", required=True)
    p_exp_wp = sub.add_parser("export-wp", help="Export a standard Excel working paper for one section")
    p_exp_wp.add_argument("--folder", required=True)
    p_exp_wp.add_argument("--section", required=True)
    p_exp_wp.add_argument("--out", default="")
    p_exp_wp.add_argument("--template", action="store_true")
    p_exp_wp.add_argument("--context", default="", choices=["", "-"],
                          help="Read schedule titles and calculator results as JSON from standard input")
    p_model = sub.add_parser("paper-model", help="Read one section's workbook as data for the screen, without writing anything")
    p_model.add_argument("--folder", required=True)
    p_model.add_argument("--section", required=True)
    p_exp_cr = sub.add_parser("export-client-request", help="Export a client-safe Excel evidence request list")
    p_exp_cr.add_argument("--folder", required=True)
    p_exp_cr.add_argument("--out", default="")
    p_letter = sub.add_parser("export-letter", help="Draft a letter or report as an editable Word document")
    p_letter.add_argument("--folder", required=True)
    p_letter.add_argument("--kind", required=True)
    p_letter.add_argument("--item", default="", help="The matter to report on, for reportable irregularity documents")
    p_letter.add_argument("--out", default="")
    p_file = sub.add_parser("export-file-papers", help="Export the planning and completion papers as one workbook")
    p_file.add_argument("--folder", required=True)
    p_file.add_argument("--out", default="")
    p_file.add_argument("--context", default="", choices=["", "-"], help="Read the wording of the tick lists as JSON from standard input")
    p_desc = sub.add_parser("describe", help="Read one engagement record as JSON for the local app and CLI")
    p_desc.add_argument("--folder", required=True)
    p_desc.add_argument("--summary", action="store_true",
                        help="Return the metadata row only, without the history, TB and sample bodies")
    sub.add_parser("describe-all", help="Read every engagement summary as JSON for the local app and CLI")
    p_wf = sub.add_parser("workflow-status", help="Evaluate the 10-phase ISA audit workflow state machine")
    p_wf.add_argument("--folder", required=True)
    p_rc = sub.add_parser("run-review-checks", help="Check totals and other clients' names on every section's working paper")
    p_rc.add_argument("--folder", required=True)

    p_cr = sub.add_parser("closeout-readiness", help="Evaluate engagement close-out readiness gates")
    p_cr.add_argument("--folder", required=True)
    p_lcp = sub.add_parser("list-checkpoints", help="List HITL approval checkpoints for an engagement")
    p_lcp.add_argument("--folder", required=True)
    p_rcp = sub.add_parser("request-checkpoint", help="Create a pending HITL approval checkpoint (JSON stdin or flags)")
    p_rcp.add_argument("--folder", default="")
    p_rcp.add_argument("--type", default="")
    p_rcp.add_argument("--summary", default="")
    p_rcp.add_argument("--target-ref", default="")
    p_rcp.add_argument("--requested-by", default="")
    p_rcp.add_argument("--proposal-json", default="")
    p_dcp = sub.add_parser("decide-checkpoint", help="Decide a pending HITL checkpoint (reviewer/partner only)")
    p_dcp.add_argument("--folder", default="")
    p_dcp.add_argument("--checkpoint-id", default="")
    p_dcp.add_argument("--decision", choices=("approved", "approved_with_edits", "rejected"), default="")
    p_dcp.add_argument("--role", choices=("preparer", "reviewer", "partner"), default="")
    p_dcp.add_argument("--actor", default="")
    p_dcp.add_argument("--approval-source", default="")
    p_dcp.add_argument("--note", default="")
    p_dcp.add_argument("--edits-json", default="")
    p_dcp.add_argument("--approval-receipt", type=Path, default=None, help="Detached signed receipt for an enrolled identity")
    p_dcp.add_argument("--command-id", default="", help="Optional command ID (CMD-...) for deterministic receipt signing")
    sub.add_parser("save-checkpoint", help="Save or decide a checkpoint supplied as JSON on stdin")
    p_rf = sub.add_parser(
        "roll-forward",
        aliases=["rollforward-engagement"],
        help="Create a next-year draft engagement from an existing engagement",
    )
    p_rf.add_argument("--folder", default="")
    p_rf.add_argument("--new-fy", default="")
    p_rf.add_argument("--new-year-end", default="")
    p_rf.add_argument("--new-folder", default="")

    args = p.parse_args()
    try:
        use_root(args.root)
        if args.cmd == "paper-model":
            run(args)
        else:
            with workspace_lock():
                run(args)
    except (ValueError, KeyError, TypeError, OSError, AttributeError) as error:
        exit_map = {"validation": 2, "sealed": 2, "revision": 3, "locked": 4, "notfound": 5, "role": 6}
        p.exit(exit_map.get(getattr(error, "code", "validation"), 2), format_engine_error(error, args))


def run(args):
    if args.cmd == "init-engagement":
        print(json.dumps(init_engagement(args), indent=2))
    elif args.cmd == "log-history":
        eng_dir = engagement_dir(args.folder)
        res = append_history(eng_dir, {
            "actor": args.actor,
            "phase": args.phase,
            "section": args.section,
            "action": args.action,
            "summary": args.summary,
            "decisions": args.decisions,
            "sources": args.sources,
            "checks": args.checks,
            "output": args.output,
            "evidenceStatus": args.evidence_status,
            "notes": args.notes,
        })
        refresh_engagement_md(eng_dir)
        sync_all(DEFAULT_APP_DIR, DEFAULT_SYNC_DIR)
        print(json.dumps(res, indent=2))
    elif args.cmd == "export-history":
        res = export_history(args)
        sync_all(DEFAULT_APP_DIR, DEFAULT_SYNC_DIR)
        print(json.dumps(res, indent=2))
    elif args.cmd == "export-allocation":
        res = export_allocation(args)
        sync_all(DEFAULT_APP_DIR, DEFAULT_SYNC_DIR)
        print(json.dumps(res, indent=2))
    elif args.cmd == "import-allocation":
        print(json.dumps(import_allocation_preview(args), indent=2))
    elif args.cmd == "preview-allocation":
        request = json.loads(sys.stdin.buffer.read().decode("utf-8-sig"))
        preview = stage_allocation_preview(request)
        sync_all(ROOT / "_app", ROOT / "_sync")
        print(json.dumps({"engagementId": preview["engagementId"], "sourceName": preview["sourceName"],
                          "items": len(preview["allocation"].get("items", [])), "sourceSha256": preview["sourceSha256"]}))
    elif args.cmd in {"seal", "unseal"}:
        eng_dir = engagement_dir(args.folder)
        eng = read_engagement(eng_dir)
        command = {"folder": args.folder, "engagementId": eng["id"], "revision": eng["revision"],
                   "reviewEventId": eng["reviewEventId"], "id": "CMD-" + uuid.uuid4().hex,
                   "action": args.cmd, "reference": args.reason}
        if args.cmd == "unseal" and getattr(args, "acknowledge_divergence", False):
            command["acknowledgeDivergence"] = True
        print(json.dumps(apply_app_command(command, role="partner", approval_source=args.approval_source), indent=2))
        sync_all(DEFAULT_APP_DIR, DEFAULT_SYNC_DIR)
    elif args.cmd == "verify-archive":
        eng_dir = engagement_dir(args.folder)
        print(json.dumps(verify_archive(eng_dir, read_engagement(eng_dir)), indent=2))
    elif args.cmd == "sync-all":
        print(json.dumps(sync_all(Path(args.app_dir), Path(args.sync_dir)), indent=2))
    elif args.cmd == "enroll-signer":
        from approval_receipts import enroll_principal
        path = approval_registry_path()
        current = load_json(path, {}) if path.is_file() else {}
        save_json(path, enroll_principal(current, args.principal, args.role, args.public_key))
        sync_all(DEFAULT_APP_DIR, DEFAULT_SYNC_DIR)
        print(json.dumps(approval_identity_status(), indent=2))
    elif args.cmd == "save-group":
        from group_registry import save_group
        payload = json.loads(sys.stdin.buffer.read().decode("utf-8-sig"))
        record, components, actor, expected = group_save_request(payload)
        identities = engagement_ids()
        selected = {component.get("engagementId") for component in components}
        known = {identity["id"]: read_engagement_for_sync(ROOT / folder, identity, load_checklist())
                 for folder, identity in identities.items() if identity["id"] in selected}
        for component in components:
            current = known.get(component.get("engagementId"))
            if not current or not component.get("revision") or component["revision"] != current["revision"]:
                raise RevisionConflictError("A component changed or is unavailable. Refresh before saving the group.")
        print(json.dumps(commit_then_project(
            lambda: save_group(ROOT, record, expected, known, actor)), indent=2))
    elif args.cmd == "consolidate-group":
        payload = json.loads(sys.stdin.buffer.read().decode("utf-8-sig"))
        print(json.dumps(commit_then_project(lambda: stage_consolidation(payload)), indent=2))
    elif args.cmd == "read-engagement":
        print(json.dumps(read_engagement_payload(args.folder), indent=2, ensure_ascii=False))
    elif args.cmd == "set-preferences":
        payload = json.loads(sys.stdin.buffer.read().decode("utf-8-sig"))
        res = set_preferences(payload)
        sync_all(DEFAULT_APP_DIR, DEFAULT_SYNC_DIR)
        print(json.dumps(res, indent=2, ensure_ascii=False))
    elif args.cmd == "save-recons":
        payload = json.loads(sys.stdin.buffer.read().decode("utf-8-sig"))
        res = save_recons(payload)
        sync_all(DEFAULT_APP_DIR, DEFAULT_SYNC_DIR)
        print(json.dumps(res, indent=2, ensure_ascii=False))
    elif args.cmd == "reconcile-accounts":
        payload = json.loads(sys.stdin.buffer.read().decode("utf-8-sig"))
        res = reconcile_accounts(payload)
        if payload.get("save"):
            sync_all(DEFAULT_APP_DIR, DEFAULT_SYNC_DIR)
        print(json.dumps(res, indent=2, ensure_ascii=False))
    elif args.cmd == "save-samples":
        payload = json.loads(sys.stdin.buffer.read().decode("utf-8-sig"))
        res = save_samples(payload)
        sync_all(DEFAULT_APP_DIR, DEFAULT_SYNC_DIR)
        print(json.dumps(res, indent=2, ensure_ascii=False))
    elif args.cmd == "select-sample":
        payload = json.loads(sys.stdin.buffer.read().decode("utf-8-sig"))
        res = select_sample(payload)
        if payload.get("save"):
            sync_all(DEFAULT_APP_DIR, DEFAULT_SYNC_DIR)
        print(json.dumps(res, indent=2, ensure_ascii=False))
    elif args.cmd == "reperform-sample":
        if args.folder and args.design_id and args.file:
            pop = _load_population_file(args.file)
            res = reperform_sample(args.folder, args.design_id, pop)
        else:
            payload = json.loads(sys.stdin.buffer.read().decode("utf-8-sig"))
            pop = payload.get("population")
            if pop is None and payload.get("file"):
                pop = _load_population_file(str(payload["file"]))
            res = reperform_sample(
                str(payload.get("folder") or args.folder or "").strip(),
                str(payload.get("designId") or args.design_id or "").strip(),
                pop,
            )
        print(json.dumps(res, indent=2, ensure_ascii=False))
    elif args.cmd == "migrate-samples":
        res = migrate_samples(args.folder, dry_run=args.dry_run, reverse=args.reverse)
        if not args.dry_run:
            sync_all(DEFAULT_APP_DIR, DEFAULT_SYNC_DIR)
        print(json.dumps(res, indent=2, ensure_ascii=False))
    elif args.cmd == "index-evidence":
        payload = json.loads(sys.stdin.buffer.read().decode("utf-8-sig"))
        res = index_evidence(payload)
        sync_all(DEFAULT_APP_DIR, DEFAULT_SYNC_DIR)
        print(json.dumps(res, indent=2, ensure_ascii=False))
    elif args.cmd == "save-requests":
        payload = json.loads(sys.stdin.buffer.read().decode("utf-8-sig"))
        res = save_requests(payload)
        sync_all(DEFAULT_APP_DIR, DEFAULT_SYNC_DIR)
        print(json.dumps(res, indent=2, ensure_ascii=False))
    elif args.cmd == "stage-import":
        if args.file:
            res = stage_import(
                folder=args.folder,
                source=args.file,
                kind=args.kind,
                period=args.period,
                currency=args.currency,
                mapping_version=args.mapping_version,
                commit=args.commit,
                amount_format=args.amount_format,
            )
        else:
            payload = json.loads(sys.stdin.buffer.read().decode("utf-8-sig"))
            source = payload.get("source", payload.get("file", ""))
            source_ref = str(payload.get("sourceRef") or "").strip()
            csv_text = str(payload.get("rowsText") or "").strip("\r\n")
            if csv_text:
                source = source_ref
            elif "sourceRef" in payload:
                child = engagement_dir(payload.get("folder", ""))
                source_folder = (child / "01_Source_Data").resolve()
                source_path = _inside(child, source_ref)
                if not source_path.is_relative_to(source_folder) or not source_folder.is_relative_to(child.resolve()):
                    raise EngineError("Choose a CSV or XLSX file under this engagement's 01_Source_Data folder.")
                source = str(source_path)
            res = stage_import(
                folder=payload.get("folder", ""),
                source=source,
                kind=payload.get("kind", "tb"),
                period=payload.get("period", ""),
                currency=payload.get("currency", ""),
                mapping_version=payload.get("mappingVersion", payload.get("mapping_version", "v1")),
                commit=bool(payload.get("commit", False)),
                csv_text=csv_text,
                coverage_type=payload.get("coverageType", ""),
                coverage_note=payload.get("coverageNote", ""),
                revision=payload.get("revision"),
                amount_format=payload.get("amountFormat", ""),
                replace=payload.get("replace") is True,
                replace_reason=payload.get("replaceReason", ""),
            )
        if bool(args.commit or (not args.file and payload.get("commit", False))):
            sync_all(DEFAULT_APP_DIR, DEFAULT_SYNC_DIR)
        print(json.dumps(res, indent=2, ensure_ascii=False))
    elif args.cmd == "list-groups":
        print(json.dumps(list_groups_payload(), indent=2, ensure_ascii=False))
    elif args.cmd == "put-file":
        res = put_evidence_file(args.folder, args.source, args.ref, args.section, args.type, args.actor)
        sync_all(DEFAULT_APP_DIR, DEFAULT_SYNC_DIR)
        print(json.dumps(res, indent=2, ensure_ascii=False))
    elif args.cmd == "import-tb":
        print(json.dumps(import_tb(args.folder, args.file, args.preview, args.amount_format), indent=2, ensure_ascii=False))
    elif args.cmd == "export-closeout":
        res = export_closeout(args.folder)
        sync_all(DEFAULT_APP_DIR, DEFAULT_SYNC_DIR)
        print(json.dumps(res, indent=2, ensure_ascii=False))
    elif args.cmd == "export-wp":
        context = json.loads(sys.stdin.buffer.read().decode("utf-8-sig") or "{}") if args.context == "-" else None
        res = export_wp(args.folder, args.section, out_path=args.out, template_mode=bool(args.template), context=context)
        sync_all(DEFAULT_APP_DIR, DEFAULT_SYNC_DIR)
        print(json.dumps(res, indent=2, ensure_ascii=False))
    elif args.cmd == "paper-model":
        print(json.dumps(paper_model(args.folder, args.section, json.loads(sys.stdin.buffer.read().decode("utf-8-sig") or "{}")), ensure_ascii=False, separators=(",", ":")))
    elif args.cmd == "export-client-request":
        res = export_client_request(args.folder, out_path=args.out)
        sync_all(DEFAULT_APP_DIR, DEFAULT_SYNC_DIR)
        print(json.dumps(res, indent=2, ensure_ascii=False))
    elif args.cmd == "export-letter":
        res = export_letter(args.folder, args.kind, out_path=args.out, item=args.item)
        sync_all(DEFAULT_APP_DIR, DEFAULT_SYNC_DIR)
        print(json.dumps(res, indent=2, ensure_ascii=False))
    elif args.cmd == "export-file-papers":
        context = json.loads(sys.stdin.buffer.read().decode("utf-8-sig") or "{}") if args.context == "-" else None
        res = export_file_papers(args.folder, out_path=args.out, context=context)
        sync_all(DEFAULT_APP_DIR, DEFAULT_SYNC_DIR)
        print(json.dumps(res, indent=2, ensure_ascii=False))
    elif args.cmd == "apply-app-command":
        command = json.loads(sys.stdin.buffer.read().decode("utf-8-sig"))
        receipt = load_json(args.approval_receipt, None) if args.approval_receipt else None
        record = apply_app_command(command, role=args.approved_role, approval_source=args.approval_source, approval_receipt=receipt)
        if command["action"] == "verify-archive":
            print(json.dumps(record, indent=2))
            return
        child = engagement_dir(command["folder"])
        if not seal_state(child).get("sealed"):
            refresh_engagement_md(child)
        sync_all(DEFAULT_APP_DIR, DEFAULT_SYNC_DIR)
        current = read_engagement(child)
        print(json.dumps({"id": record["id"], "action": record["action"],
                          "revision": current["revision"], "status": current["status"]}))
    elif args.cmd == "describe":
        child = engagement_dir(args.folder)
        identity = engagement_ids().get(child.name)
        if identity is None:
            raise ValueError("The engagement identity could not be read.")
        eng = read_engagement_for_sync(child, identity, load_checklist())
        print(json.dumps(engagement_summary(eng) if args.summary else eng, ensure_ascii=False))
    elif args.cmd == "describe-all":
        issues = {}
        identities = engagement_ids(issues)
        checklist = load_checklist()
        rows = []
        for folder, identity in identities.items():
            try:
                eng = read_engagement_for_sync(ROOT / folder, identity, checklist)
            except RECORD_READ_ERRORS:
                issues[folder] = "The engagement records could not be read or verified."
                continue
            rows.append(engagement_summary(eng))
        print(json.dumps({
            "root": str(ROOT),
            "engagements": rows,
            "syncIssues": [{"folderName": folder, "reason": reason}
                           for folder, reason in sorted(issues.items())],
        }, ensure_ascii=False))
    elif args.cmd == "workflow-status":
        print(json.dumps(workflow_status_payload(args.folder), indent=2, ensure_ascii=False))
    elif args.cmd == "run-review-checks":
        contexts = {} if sys.stdin.isatty() else json.loads(sys.stdin.buffer.read().decode("utf-8-sig") or "{}")
        res = run_review_checks(args.folder, contexts)
        sync_all(DEFAULT_APP_DIR, DEFAULT_SYNC_DIR)
        print(json.dumps(res, indent=2, ensure_ascii=False))
    elif args.cmd == "closeout-readiness":
        print(json.dumps(closeout_readiness_payload(args.folder), indent=2, ensure_ascii=False))
    elif args.cmd == "list-checkpoints":
        child = engagement_dir(args.folder)
        print(json.dumps({"folder": child.name, "checkpoints": load_checkpoints(child)}, indent=2, ensure_ascii=False))
    elif args.cmd == "request-checkpoint":
        if args.folder and args.type:
            proposal = json.loads(args.proposal_json) if args.proposal_json else {}
            payload = {
                "folder": args.folder,
                "type": args.type,
                "summary": args.summary,
                "targetRef": args.target_ref,
                "requestedBy": args.requested_by,
                "proposal": proposal,
            }
        else:
            payload = json.loads(sys.stdin.buffer.read().decode("utf-8-sig"))
        res = request_checkpoint(payload)
        sync_all(DEFAULT_APP_DIR, DEFAULT_SYNC_DIR)
        print(json.dumps(res, indent=2, ensure_ascii=False))
    elif args.cmd == "decide-checkpoint":
        receipt = load_json(args.approval_receipt, None) if args.approval_receipt else None
        if args.folder and args.checkpoint_id and args.decision:
            edits = json.loads(args.edits_json) if args.edits_json else {}
            payload = {
                "folder": args.folder,
                "checkpointId": args.checkpoint_id,
                "decision": args.decision,
                "role": args.role,
                "actor": args.actor,
                "approvalSource": args.approval_source,
                "note": args.note,
                "edits": edits,
                "approvalReceipt": receipt,
                "commandId": args.command_id,
            }
        else:
            payload = json.loads(sys.stdin.buffer.read().decode("utf-8-sig"))
            if isinstance(payload, dict):
                if receipt is not None and not payload.get("approvalReceipt") and not payload.get("approval_receipt"):
                    payload["approvalReceipt"] = receipt
                if args.command_id and not payload.get("commandId"):
                    payload["commandId"] = args.command_id
        res = decide_checkpoint(payload)
        sync_all(DEFAULT_APP_DIR, DEFAULT_SYNC_DIR)
        print(json.dumps(res, indent=2, ensure_ascii=False))
    elif args.cmd == "save-checkpoint":
        payload = json.loads(sys.stdin.buffer.read().decode("utf-8-sig"))
        res = save_checkpoint_payload(payload)
        sync_all(DEFAULT_APP_DIR, DEFAULT_SYNC_DIR)
        print(json.dumps(res, indent=2, ensure_ascii=False))
    elif args.cmd in ("roll-forward", "rollforward-engagement"):
        if args.folder:
            rf_folder = args.folder
            rf_fy = args.new_fy
            rf_ye = args.new_year_end
            rf_new_folder = args.new_folder
        else:
            raw_in = sys.stdin.buffer.read().decode("utf-8-sig").strip()
            payload = json.loads(raw_in) if raw_in else {}
            rf_folder = str(payload.get("folder") or payload.get("engagementId") or args.folder or "").strip()
            rf_fy = str(payload.get("newFy") or payload.get("new_fy") or payload.get("fy") or args.new_fy or "").strip()
            rf_ye = str(payload.get("newYearEnd") or payload.get("new_year_end") or payload.get("yearEnd") or args.new_year_end or "").strip()
            rf_new_folder = str(payload.get("newFolder") or payload.get("new_folder") or args.new_folder or "").strip()
        if not rf_folder:
            raise ValueError("Specify --folder (or JSON {folder}).")
        print(json.dumps(roll_forward_engagement(rf_folder, rf_fy, rf_ye, rf_new_folder), indent=2, ensure_ascii=False))


if __name__ == "__main__":
    main()
