"""Validation and reconciliation helpers for isolated group-audit records.

This module does not approve audit work or alter component engagements.
Amounts are represented as decimal strings in saved group records.
"""
from decimal import Decimal, InvalidOperation, ROUND_HALF_UP

REPORTING_PACKAGE_STATUSES = {"Received", "Pending", "Missing"}
GROUP_SCHEMA_VERSION = 1
CONSOLIDATION_SCHEMA_VERSION = 1
COMPONENT_FIELD_ALIASES = {
    "materiality": "componentMateriality",
    "reportingPackage": "reportingPackageStatus",
    "fxRate": "translationRate",
}


def amount(value, label):
    if isinstance(value, bool) or value is None:
        raise ValueError(f"{label} must be a finite amount.")
    try:
        result = Decimal(str(value))
    except (InvalidOperation, ValueError) as exc:
        raise ValueError(f"{label} must be a finite amount.") from exc
    if not result.is_finite():
        raise ValueError(f"{label} must be a finite amount.")
    return result


def _validate_component_materiality(value):
    if value in (None, ""):
        return
    if isinstance(value, dict):
        for key in ("om", "pm", "ct", "amount"):
            if key in value and value[key] not in (None, ""):
                val = amount(value[key], f"Component materiality ({key})")
                if val < 0:
                    raise ValueError(f"Component materiality ({key}) must be non-negative.")
        return
    val = amount(value, "Component materiality")
    if val < 0:
        raise ValueError("Component materiality must be non-negative.")


def normalize_group(group):
    """Read unversioned component drafts using the current field names."""
    if not isinstance(group, dict) or not str(group.get("name", "")).strip():
        raise ValueError("A group name is required.")
    version = group.get("schemaVersion", GROUP_SCHEMA_VERSION)
    if type(version) is not int or version != GROUP_SCHEMA_VERSION:
        raise ValueError("The group record uses an unsupported schema version.")
    components = group.get("components", [])
    if not isinstance(components, list):
        raise ValueError("Components must be a list.")
    normalized = []
    for component in components:
        if not isinstance(component, dict):
            raise ValueError("Invalid component record.")
        fields = dict(component)
        for old, current in COMPONENT_FIELD_ALIASES.items():
            previous = fields.pop(old, None)
            if previous in (None, ""):
                continue
            canonical = fields.get(current)
            if canonical in (None, ""):
                fields[current] = previous
            elif canonical != previous:
                raise ValueError(f"Component {current} conflicts with the legacy field {old}.")
        normalized.append(fields)
    return {**group, "schemaVersion": GROUP_SCHEMA_VERSION, "components": normalized}


def validate_group(group):
    group = normalize_group(group)
    seen = set()
    canonical = set()
    for component in group["components"]:
        component_id = str(component.get("engagementId", "")).strip()
        if not component_id or component_id.casefold() in canonical:
            raise ValueError("Every component must have a distinct engagement ID.")
        seen.add(component_id)
        canonical.add(component_id.casefold())
        ownership = component.get("ownershipPercent")
        if ownership not in (None, "") and not Decimal(0) <= amount(ownership, "Ownership") <= Decimal(100):
            raise ValueError("Ownership must be between 0 and 100 percent.")
        _validate_component_materiality(component.get("componentMateriality"))
        for text_field in ("instructionsRef", "reviewer", "currency"):
            val = component.get(text_field)
            if val is not None and not isinstance(val, str):
                raise ValueError(f"Component {text_field} must be text.")
        pkg_status = component.get("reportingPackageStatus")
        if pkg_status not in (None, ""):
            if not isinstance(pkg_status, str) or pkg_status.strip() not in REPORTING_PACKAGE_STATUSES:
                raise ValueError("Reporting package status must be Received, Pending, or Missing.")
        for rate_field, label in (("translationRate", "Translation rate"), ("averageRate", "Average translation rate")):
            rate = component.get(rate_field)
            if rate not in (None, "") and amount(rate, label) <= 0:
                raise ValueError(f"{label} must be greater than zero.")
    return seen


def map_component_balances(group, snapshots, mappings):
    """Map signed component TB balances to group lines for an unadjusted trial balance.

    Each snapshot supplies its engagement ID, revision and account balances.
    Positive amounts are debits and negative amounts are credits. Missing or
    ambiguous inputs raise an error instead of producing an incomplete total.
    When a component supplies a translationRate (> 0), foreign component balances
    are translated into the group presentation currency and FX translation
    differences are recorded explicitly.
    """
    group = normalize_group(group)
    component_ids = validate_group(group)
    if not component_ids:
        raise ValueError("Add at least one component before reconciling.")
    by_id = {}
    for snapshot in snapshots:
        component_id = snapshot.get("engagementId")
        if component_id not in component_ids or component_id in by_id:
            raise ValueError("Snapshot component is unknown or duplicated.")
        if not snapshot.get("revision") or snapshot.get("tiedOut") is not True:
            raise ValueError("Each component needs a tied-out, revision-pinned snapshot.")
        by_id[component_id] = snapshot
    if set(by_id) != component_ids:
        raise ValueError("A component snapshot is unavailable.")

    mapping = {}
    for entry in mappings:
        key = (entry.get("engagementId"), str(entry.get("accountCode", "")).strip())
        line = str(entry.get("groupLine", "")).strip()
        if key[0] not in component_ids or not key[1] or not line or key in mapping:
            raise ValueError("Each component account needs one unambiguous mapping.")
        mapping[key] = line

    component_meta = {
        str(comp.get("engagementId") or "").strip(): comp
        for comp in group.get("components", [])
    }
    group_currency = str(group.get("currency") or "USD").strip().upper() or "USD"

    totals = {}
    sources = []
    fx_differences = []
    fx_total = Decimal(0)

    for component_id, snapshot in by_id.items():
        accounts = snapshot.get("accounts")
        if not isinstance(accounts, list) or not accounts:
            raise ValueError("A component account list is unavailable.")
        meta = component_meta.get(component_id, {})
        snapshot_currency = str(snapshot.get("currency") or "").strip().upper()
        recorded_currency = str(meta.get("currency") or "").strip().upper()
        if snapshot_currency and recorded_currency and snapshot_currency != recorded_currency:
            raise ValueError(f"Component {component_id}: snapshot currency differs from the group instructions.")
        comp_currency = snapshot_currency or recorded_currency or group_currency
        raw_rate = snapshot.get("translationRate")
        if raw_rate in (None, ""):
            raw_rate = meta.get("translationRate")
        comp_rate = None
        if raw_rate not in (None, ""):
            comp_rate = amount(raw_rate, "Translation rate")
            if comp_rate <= 0:
                raise ValueError("Translation rate must be greater than zero.")
        raw_avg_rate = snapshot.get("averageRate")
        if raw_avg_rate in (None, ""):
            raw_avg_rate = meta.get("averageRate")
        avg_rate = None
        if raw_avg_rate not in (None, ""):
            avg_rate = amount(raw_avg_rate, "Average translation rate")
            if avg_rate <= 0:
                raise ValueError("Average translation rate must be greater than zero.")

        codes = set()
        component_total = Decimal(0)
        translated_total = Decimal(0)
        component_translated = False

        for account in accounts:
            code = str(account.get("accountCode", "")).strip()
            if not code or code in codes:
                raise ValueError("Component account codes must be distinct.")
            codes.add(code)
            key = (component_id, code)
            if key not in mapping:
                raise ValueError(f"Unmapped component account: {component_id} / {code}.")
            balance = amount(account.get("balance"), "Account balance")
            component_total += balance
            line = mapping[key]

            acct_raw_rate = account.get("translationRate")
            if acct_raw_rate not in (None, ""):
                acct_rate = amount(acct_raw_rate, "Account translation rate")
                if acct_rate <= 0:
                    raise ValueError("Account translation rate must be greater than zero.")
            elif str(account.get("rateType") or "").strip().lower() == "average" and avg_rate is not None:
                acct_rate = avg_rate
            else:
                acct_rate = comp_rate

            if comp_currency != group_currency and acct_rate is None:
                raise ValueError(f"Component {component_id} / {code}: {comp_currency} balance requires a positive translation rate to {group_currency}.")
            if comp_currency == group_currency and acct_rate is not None and acct_rate != 1:
                raise ValueError(f"Component {component_id} / {code}: balances already in {group_currency} cannot use a non-unit translation rate.")
            if acct_rate is not None:
                component_translated = True
                translated_balance = (balance * acct_rate).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)
                translated_total += translated_balance
                totals[line] = totals.get(line, Decimal(0)) + translated_balance
                sources.append({
                    "engagementId": component_id,
                    "revision": snapshot["revision"],
                    "accountCode": code,
                    "groupLine": line,
                    "balance": str(translated_balance),
                    "originalBalance": str(balance),
                    "originalCurrency": comp_currency,
                    "currency": group_currency,
                    "translationRate": str(acct_rate),
                    "fxDifference": str(translated_balance - balance),
                })
            else:
                translated_total += balance
                totals[line] = totals.get(line, Decimal(0)) + balance
                sources.append({
                    "engagementId": component_id,
                    "revision": snapshot["revision"],
                    "accountCode": code,
                    "groupLine": line,
                    "balance": str(balance),
                    "originalCurrency": comp_currency,
                    "currency": group_currency,
                })

        if component_total != 0:
            raise ValueError(f"Component trial balance does not balance: {component_id}.")

        if component_translated:
            fx_diff = translated_total
            fx_total += fx_diff
            if fx_diff != 0:
                totals["FX Translation Difference"] = totals.get("FX Translation Difference", Decimal(0)) - fx_diff
            fx_differences.append({
                "engagementId": component_id,
                "originalCurrency": comp_currency,
                "presentationCurrency": group_currency,
                "translationRate": str(comp_rate) if comp_rate is not None else "",
                "fxDifference": str(fx_diff),
                "reserveLine": "FX Translation Difference" if fx_diff != 0 else "",
            })

    return {
        "status": "unadjusted mapping only",
        "lines": {line: str(value) for line, value in sorted(totals.items())},
        "sources": sources,
        "componentRevisions": {component_id: snapshot["revision"] for component_id, snapshot in by_id.items()},
        "fxTranslationDifferences": fx_differences,
        "fxTranslationTotal": str(fx_total),
    }


def stale_components(reconciliation, current_revisions):
    """Name linked components that changed or cannot currently be read."""
    previous = reconciliation.get("componentRevisions", {})
    return sorted(component_id for component_id in set(previous) | set(current_revisions)
                  if previous.get(component_id) != current_revisions.get(component_id))


def match_intercompany(group, entries):
    """Match receivables and payables only when both sides are identifiable.

    Amounts are positive. A transaction reference connects reciprocal entries.
    Differences remain visible and never produce an automatic adjustment.
    """
    component_ids = validate_group(group)
    buckets = {}
    for entry in entries:
        if not isinstance(entry, dict):
            raise ValueError("Invalid intercompany entry.")
        entity = entry.get("engagementId")
        counterparty = entry.get("counterpartyId")
        reference = str(entry.get("reference", "")).strip()
        currency = str(entry.get("currency", "")).strip().upper()
        kind = entry.get("kind")
        value = amount(entry.get("amount"), "Intercompany amount")
        if (entity not in component_ids or counterparty not in component_ids or entity == counterparty
                or not reference or not currency or kind not in {"receivable", "payable"} or value < 0):
            raise ValueError("Intercompany entries need distinct linked companies, a reference and a valid amount.")
        key = (tuple(sorted((entity, counterparty))), reference)
        buckets.setdefault(key, []).append((entity, counterparty, kind, value, currency))

    results = []
    for (entities, reference), rows in sorted(buckets.items()):
        valid_pair = (len(rows) == 2 and rows[0][0] == rows[1][1] and rows[0][1] == rows[1][0]
                      and {rows[0][2], rows[1][2]} == {"receivable", "payable"}
                      and rows[0][4] == rows[1][4])
        if not valid_pair:
            results.append({"entities": list(entities), "reference": reference,
                            "status": "unmatched", "difference": None})
            continue
        difference = abs(rows[0][3] - rows[1][3])
        results.append({"entities": list(entities), "reference": reference,
                        "status": "matched" if difference == 0 else "difference",
                        "difference": str(difference)})
    return results


def group_closeout_readiness(group, consolidation=None, *, current_group_revision=None,
                             current_component_revisions=None):
    """Assess whether a group audit is ready for group clearance.

    Blocks clearance when any component lacks a Received reporting package or
    consolidation snapshot, when intercompanyDifferences > 0 (or any intercompany
    pair is unmatched/unequal), or when consolidation is missing or unbalanced.
    """
    group = normalize_group(group)
    component_ids = validate_group(group)
    components = group["components"]
    blockers = []
    if not components:
        blockers.append("No components configured in group.")

    has_consolidation = isinstance(consolidation, dict) and bool(consolidation)
    revisions = {}
    sources = {}
    if has_consolidation:
        revisions = consolidation.get("componentRevisions") or {}
        for source in consolidation.get("sources") or []:
            if isinstance(source, dict):
                sources.setdefault(source.get("engagementId"), []).append(source)
        if set(revisions) != component_ids or set(sources) != component_ids:
            blockers.append("The consolidation snapshot does not cover the configured components.")
        if current_group_revision is not None and consolidation.get("groupRevision") != current_group_revision:
            blockers.append("The consolidation belongs to an earlier group revision.")
        if consolidation.get("schemaVersion") != CONSOLIDATION_SCHEMA_VERSION:
            blockers.append("Rebuild the consolidation using the current currency and snapshot checks.")

    group_currency = str(group.get("currency") or "USD").strip().upper() or "USD"
    component_statuses = []
    for component in components:
        cid = str(component.get("engagementId") or "").strip()
        pkg_status = str(component.get("reportingPackageStatus") or "").strip()
        snapshot_revision = revisions.get(cid)
        component_sources = sources.get(cid, [])
        has_snapshot = bool(snapshot_revision and component_sources and all(
            source.get("revision") == snapshot_revision for source in component_sources
        ))
        if pkg_status != "Received":
            blockers.append(
                f"Component {cid}: reporting package status is {pkg_status or 'Missing'} (must be Received)."
            )
        if not has_snapshot:
            blockers.append(f"Component {cid}: missing consolidation snapshot.")
        pinned_revision = component.get("revision")
        changed_since_pinning = bool(pinned_revision and has_snapshot and pinned_revision != snapshot_revision)
        current_revision = None if current_component_revisions is None else current_component_revisions.get(cid)
        changed_since_consolidation = current_component_revisions is not None and (
            not current_revision or current_revision != snapshot_revision
        )
        if changed_since_pinning or changed_since_consolidation:
            blockers.append(f"Component {cid}: the consolidation snapshot is stale or the engagement is unavailable.")
        for source in component_sources:
            currency = str(source.get("originalCurrency") or component.get("currency") or group_currency).strip().upper()
            if currency != group_currency:
                try:
                    if amount(source.get("translationRate"), "Translation rate") <= 0:
                        raise ValueError("Translation rate must be greater than zero.")
                except ValueError:
                    blockers.append(f"Component {cid}: the consolidation includes an untranslated {currency} balance.")
                    break
        component_statuses.append({
            "engagementId": cid,
            "reportingPackageStatus": pkg_status or "Missing",
            "hasSnapshot": has_snapshot,
        })

    if not has_consolidation:
        blockers.append("Group consolidation is missing.")
    else:
        lines = consolidation.get("lines")
        try:
            valid_balance = (isinstance(lines, dict) and bool(lines)
                             and amount(consolidation.get("difference"), "Consolidation difference") == 0
                             and sum((amount(line, "Consolidation balance") for line in lines.values()), Decimal(0)) == 0)
        except ValueError:
            valid_balance = False
        if consolidation.get("balanced") is not True or not valid_balance:
            blockers.append(
                f"Group consolidation is not balanced (difference: {consolidation.get('difference', 'unknown')})."
            )
        ic_diffs = consolidation.get("intercompanyDifferences", 0)
        unmatched_ic = [
            row for row in (consolidation.get("intercompany") or [])
            if isinstance(row, dict) and row.get("status") != "matched"
        ]
        if (isinstance(ic_diffs, (int, float)) and not isinstance(ic_diffs, bool) and ic_diffs > 0) or unmatched_ic:
            count = ic_diffs if isinstance(ic_diffs, int) and ic_diffs > 0 else len(unmatched_ic)
            blockers.append(f"Unresolved intercompany differences: {count}.")

    ready = len(blockers) == 0
    return {
        "ready": ready,
        "cleared": ready,
        "blockers": blockers,
        "components": component_statuses,
    }
