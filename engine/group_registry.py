"""Draft group registry, independent of company engagement records.

The caller must hold the audit workspace lock when saving. This registry does
not provide approval, consolidation, or authority to seal an engagement.
"""
import hashlib
import json
import os
import re
import uuid
from datetime import date, datetime, timezone
from pathlib import Path

from group_workflow import normalize_group, validate_group


def _encoded(value):
    return json.dumps(value, ensure_ascii=False, sort_keys=True, separators=(",", ":")).encode("utf-8")


def _revision(value):
    return hashlib.sha256(_encoded(value)).hexdigest()


def _group_path(root, group_id):
    if not isinstance(group_id, str) or not re.fullmatch(r"GRP-[a-f0-9]{32}", group_id):
        raise ValueError("Invalid group ID.")
    return Path(root) / "_groups" / group_id


def read_group(root, group_id):
    folder = _group_path(root, group_id)
    pointer = folder / "current.json"
    if not pointer.is_file():
        raise ValueError("Group record not found.")
    current = json.loads(pointer.read_text(encoding="utf-8"))
    if not isinstance(current, dict):
        raise ValueError("The group pointer is invalid.")
    revision = current.get("revision", "")
    if not re.fullmatch(r"[a-f0-9]{64}", revision):
        raise ValueError("The group revision is invalid.")
    visited = set()
    current_revision = revision
    record = None
    while current_revision:
        if not re.fullmatch(r"[a-f0-9]{64}", current_revision) or current_revision in visited:
            raise ValueError("The group revision history is invalid.")
        visited.add(current_revision)
        previous_record = json.loads((folder / "revisions" / f"{current_revision}.json").read_text(encoding="utf-8"))
        if not isinstance(previous_record, dict) or _revision(previous_record) != current_revision or previous_record.get("id") != group_id:
            raise ValueError("The group record failed integrity verification.")
        if record is None:
            record = previous_record
        current_revision = previous_record.get("previousRevision", "")
        if not isinstance(current_revision, str):
            raise ValueError("The group revision history is invalid.")
    return {"revision": revision, "record": record}


def list_groups(root, issues=None):
    folder = Path(root) / "_groups"
    if not folder.exists():
        return []
    groups = []
    for item in sorted(folder.iterdir()):
        if not item.is_dir() or not re.fullmatch(r"GRP-[a-f0-9]{32}", item.name):
            continue
        if not (item / "current.json").exists():
            if issues is not None:
                issues.append({"id": item.name, "reason": "Incomplete group draft"})
            continue
        try:
            groups.append(read_group(root, item.name))
        except (OSError, ValueError, TypeError, json.JSONDecodeError):
            if issues is None:
                raise ValueError(f"Group {item.name} is unavailable; membership cannot be verified.")
            issues.append({"id": item.name, "reason": "Group record unavailable or damaged"})
    return groups


def save_group(root, record, expected_revision, known_engagements, actor):
    """Save a draft revision after checking membership and optimistic concurrency.

    known_engagements maps engagement IDs to year-end dates. The separate group
    record references IDs and never writes into a component engagement.
    """
    if not isinstance(record, dict):
        raise ValueError("Invalid group record.")
    if not isinstance(actor, str) or not actor.strip() or len(actor.strip()) > 120:
        raise ValueError("Enter the name of the person saving the group draft.")
    allowed = {"id", "name", "yearEnd", "currency", "framework", "components", "notes", "status", "schemaVersion",
               "previousRevision", "updatedBy", "updatedAt", "declaredBy"}
    if set(record) - allowed or len(_encoded(record)) > 400_000:
        raise ValueError("The group record contains unsupported fields or is too large.")
    group = normalize_group(json.loads(_encoded(record)))
    group_id = group.get("id") or "GRP-" + uuid.uuid4().hex
    group["id"] = group_id
    folder = _group_path(root, group_id)
    component_ids = validate_group(group)
    if not component_ids:
        raise ValueError("Add at least one component to the group draft.")
    if group.get("status", "DRAFT") != "DRAFT":
        raise ValueError("Only draft groups can be saved by this operation.")
    group["status"] = "DRAFT"
    year_end = group.get("yearEnd")
    if not isinstance(year_end, str) or not re.fullmatch(r"\d{4}-\d{2}-\d{2}", year_end):
        raise ValueError("Enter the group year-end as YYYY-MM-DD.")
    try:
        date.fromisoformat(year_end)
    except ValueError as exc:
        raise ValueError("Enter a valid group year-end.") from exc
    if any(component_id not in known_engagements for component_id in component_ids):
        raise ValueError("A component engagement is unavailable.")
    if (folder / "current.json").exists():
        current = read_group(root, group_id)
        if not expected_revision or current["revision"] != expected_revision:
            raise ValueError("The group changed. Refresh before saving.")
    elif expected_revision:
        raise ValueError("The expected group revision was not found.")
    elif folder.exists():
        raise ValueError("This group draft is incomplete; preserve it and create a new group ID.")
    for other in list_groups(root):
        existing = other["record"]
        if existing.get("id") == group_id or existing.get("yearEnd") != year_end:
            continue
        overlap = {component_id.casefold() for component_id in component_ids} & {
            str(component.get("engagementId", "")).casefold() for component in existing.get("components", [])}
        if overlap:
            raise ValueError("A component is already linked to another group for this year-end.")

    group["previousRevision"] = expected_revision or ""
    group.pop("updatedBy", None)
    group["declaredBy"] = actor.strip()
    group["updatedAt"] = datetime.now(timezone.utc).isoformat(timespec="seconds")
    revision = _revision(group)
    revisions = folder / "revisions"
    revisions.mkdir(parents=True, exist_ok=True)
    snapshot = revisions / f"{revision}.json"
    if snapshot.exists():
        if _revision(json.loads(snapshot.read_text(encoding="utf-8"))) != revision:
            raise ValueError("The existing group revision failed integrity verification.")
    else:
        with snapshot.open("x", encoding="utf-8") as handle:
            json.dump(group, handle, ensure_ascii=False, sort_keys=True, indent=2)
            handle.flush()
            os.fsync(handle.fileno())
    pointer = folder / "current.json"
    temporary = folder / f"current-{uuid.uuid4().hex}.tmp"
    with temporary.open("x", encoding="utf-8") as handle:
        json.dump({"revision": revision}, handle)
        handle.flush()
        os.fsync(handle.fileno())
    os.replace(temporary, pointer)
    return {"revision": revision, "record": group}
