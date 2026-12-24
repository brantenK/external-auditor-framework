"""Verify a detached approval from an enrolled signing identity."""

import json
import re

from cryptography.exceptions import InvalidSignature
from cryptography.hazmat.primitives.asymmetric.ed25519 import Ed25519PublicKey


ROLES = {"preparer", "reviewer", "partner"}


def approval_message(command_hash: str, principal: str, reference: str) -> bytes:
    body = {"domain": "External Auditor Framework approval v1", "commandSha256": command_hash,
            "principal": principal, "reference": reference}
    return json.dumps(body, sort_keys=True, ensure_ascii=False, separators=(",", ":")).encode("utf-8")


def validate_registry(registry):
    if not isinstance(registry, dict) or not registry or len({name.casefold() for name in registry}) != len(registry):
        raise ValueError("The approval identity registry is invalid.")
    keys = set()
    for principal, enrollment in registry.items():
        if (not re.fullmatch(r"[a-zA-Z0-9][a-zA-Z0-9._@-]{0,119}", principal)
                or not isinstance(enrollment, dict) or enrollment.get("role") not in ROLES
                or not isinstance(enrollment.get("publicKey"), str)
                or not re.fullmatch(r"[a-fA-F0-9]{64}", enrollment["publicKey"])):
            raise ValueError("The approval identity registry is invalid.")
        key = bytes.fromhex(enrollment["publicKey"])
        if key in keys:
            raise ValueError("Each enrolled approval identity must have its own signing key.")
        keys.add(key)
    return registry


def registry_status(registry):
    if not isinstance(registry, dict) or not registry:
        return {"mode": "manual", "principals": []}
    validate_registry(registry)
    return {"mode": "signed", "principals": [
        {"principal": principal, "role": enrollment["role"]} for principal, enrollment in registry.items()
    ]}


def enroll_principal(registry, principal, role, public_key):
    if not isinstance(registry, dict):
        raise ValueError("The approval identity registry is invalid.")
    if not isinstance(public_key, str):
        raise ValueError("The approval identity registry is invalid.")
    updated = {name: dict(entry) for name, entry in registry.items()}
    updated[principal] = {"role": role, "publicKey": public_key.strip().lower()}
    return validate_registry(updated)


def verify_receipt(registry, receipt, command_hash):
    validate_registry(registry)
    if not isinstance(receipt, dict) or set(receipt) != {"principal", "reference", "signature"}:
        raise ValueError("A detached approval receipt is required from an enrolled identity.")
    principal, reference, signature = (receipt[field] for field in ("principal", "reference", "signature"))
    if not isinstance(principal, str) or principal not in registry:
        raise ValueError("The approval identity is not enrolled.")
    if not isinstance(reference, str) or not reference.strip() or len(reference) > 1000:
        raise ValueError("The approval receipt requires a reference.")
    if not isinstance(signature, str) or not re.fullmatch(r"[a-fA-F0-9]{128}", signature):
        raise ValueError("The approval receipt signature is invalid.")
    entry = registry[principal]
    try:
        key = Ed25519PublicKey.from_public_bytes(bytes.fromhex(entry["publicKey"]))
        key.verify(bytes.fromhex(signature), approval_message(command_hash, principal, reference))
    except InvalidSignature as error:
        raise ValueError("The approval receipt signature does not match this command.") from error
    return entry["role"], f"{principal} · {reference}", principal
