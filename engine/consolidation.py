"""Draft group consolidation: mapped component balances plus recorded adjustments.

This module never approves work and never alters a component engagement. It
produces a draft group balance from revision-pinned component snapshots, an
explicit account mapping, balanced consolidation adjustments and the
intercompany schedule. Ownership and non-controlling interests are not applied;
the result says so rather than presenting an adjusted group balance.
"""
from decimal import Decimal

from group_workflow import (
    CONSOLIDATION_SCHEMA_VERSION,
    amount,
    group_closeout_readiness,
    map_component_balances,
    match_intercompany,
    validate_group,
)


def validate_adjustments(group, adjustments):
    """Check that every consolidation adjustment has two sides and a reference."""
    component_ids = validate_group(group)
    if not isinstance(adjustments, list):
        raise ValueError("Consolidation adjustments must be a list.")
    if len(adjustments) > 500:
        raise ValueError("Too many consolidation adjustments.")
    seen = set()
    cleaned = []
    for entry in adjustments:
        if not isinstance(entry, dict):
            raise ValueError("Invalid consolidation adjustment.")
        reference = str(entry.get("reference", "")).strip()
        description = str(entry.get("description", "")).strip()
        debit_line = str(entry.get("debitLine", "")).strip()
        credit_line = str(entry.get("creditLine", "")).strip()
        value = amount(entry.get("amount"), "Adjustment amount")
        if not reference or not description:
            raise ValueError("Each adjustment needs a reference and a description.")
        if not debit_line or not credit_line or debit_line == credit_line:
            raise ValueError("An adjustment needs two different group lines.")
        if value <= 0:
            raise ValueError("Adjustment amounts must be greater than zero.")
        for meta_field in ("owner", "reciprocalRef", "disposition"):
            val = entry.get(meta_field)
            if val is not None and not isinstance(val, str):
                raise ValueError(f"Adjustment {meta_field} must be text.")
        key = reference.casefold()
        if key in seen:
            raise ValueError(f"Adjustment reference is used twice: {reference}.")
        seen.add(key)
        cleaned.append({
            "reference": reference,
            "description": description,
            "debitLine": debit_line,
            "creditLine": credit_line,
            "amount": str(value),
            "owner": str(entry.get("owner") or "").strip(),
            "reciprocalRef": str(entry.get("reciprocalRef") or "").strip(),
            "disposition": str(entry.get("disposition") or "").strip(),
        })
    return cleaned, component_ids


def consolidate(group, snapshots, mappings, adjustments, intercompany_entries):
    """Return a draft group balance with adjustments applied to mapped balances.

    Mapped component balances must already tie out and be revision-pinned. Each
    adjustment moves an equal amount between two group lines, so the group total
    stays balanced. Intercompany entries are matched and differences reported,
    never eliminated automatically.
    """
    cleaned, component_ids = validate_adjustments(group, adjustments)
    mapped = map_component_balances(group, snapshots, mappings)
    known_lines = set(mapped["lines"])
    for entry in cleaned:
        for line in (entry["debitLine"], entry["creditLine"]):
            if line not in known_lines:
                raise ValueError(f"Adjustment {entry['reference']} posts to a group line that no component maps: {line}.")
    lines = {line: Decimal(value) for line, value in mapped["lines"].items()}

    applied = []
    for entry in cleaned:
        value = Decimal(entry["amount"])
        lines[entry["debitLine"]] = lines.get(entry["debitLine"], Decimal(0)) + value
        lines[entry["creditLine"]] = lines.get(entry["creditLine"], Decimal(0)) - value
        applied.append({**entry, "amount": str(value)})

    intercompany = match_intercompany(group, intercompany_entries or [])
    differences = [row for row in intercompany if row["status"] != "matched"]
    opening = {line: Decimal(value) for line, value in mapped["lines"].items()}
    adjustment_lines = {}
    for entry in applied:
        value = Decimal(entry["amount"])
        adjustment_lines[entry["debitLine"]] = adjustment_lines.get(entry["debitLine"], Decimal(0)) + value
        adjustment_lines[entry["creditLine"]] = adjustment_lines.get(entry["creditLine"], Decimal(0)) - value

    total = sum(lines.values(), Decimal(0))
    result = {
        "schemaVersion": CONSOLIDATION_SCHEMA_VERSION,
        "status": "draft consolidation - ownership and non-controlling interests not applied",
        "ownershipApplied": False,
        "balanced": total == 0,
        "difference": str(total),
        "lines": {line: str(value) for line, value in sorted(lines.items())},
        "openingLines": {line: str(value) for line, value in sorted(opening.items())},
        "adjustmentLines": {line: str(value) for line, value in sorted(adjustment_lines.items())},
        "adjustments": applied,
        "intercompany": intercompany,
        "intercompanyDifferences": len(differences),
        "fxTranslationDifferences": mapped.get("fxTranslationDifferences", []),
        "fxTranslationTotal": mapped.get("fxTranslationTotal", "0"),
        "sources": mapped["sources"],
        "componentRevisions": mapped["componentRevisions"],
        "components": sorted(component_ids),
    }
    result["closeoutReadiness"] = group_closeout_readiness(group, result)
    return result
