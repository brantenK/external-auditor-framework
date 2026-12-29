"""Deterministic 10-phase ISA audit workflow state machine & checkpoint helpers.

Pure, dependency-free module so both ``audit_engine.py`` and unit tests can
evaluate engagement readiness, HITL pause gates, and recommended next actions
without side effects.
"""
from __future__ import annotations

from typing import Any

PHASE_IDS: tuple[str, ...] = (
    "00_setup",
    "01_imports",
    "02_planning_materiality",
    "03_risk_walkthroughs",
    "04_tb_gl_recon",
    "05_sampling",
    "06_substantive_testing",
    "07_exceptions_journals",
    "08_completion",
    "09_review_seal",
)

CHECKPOINT_TYPES: tuple[str, ...] = (
    "materiality_proposal",
    "sampling_plan",
    "working_paper_review",
    "exception_disposition",
    "journal_proposal",
    "senior_review_submission",
)

CHECKPOINT_STATUSES: tuple[str, ...] = (
    "pending",
    "approved",
    "approved_with_edits",
    "rejected",
)

CHECKPOINT_PHASE_MAP: dict[str, str] = {
    "materiality_proposal": "02_planning_materiality",
    "sampling_plan": "05_sampling",
    "working_paper_review": "06_substantive_testing",
    "exception_disposition": "07_exceptions_journals",
    "journal_proposal": "07_exceptions_journals",
    "senior_review_submission": "09_review_seal",
}

CLOSED_EXCEPTION_STATES = {"Cleared", "Closed", "Resolved", "Adjusted"}
VALID_OPINIONS = {
    "Unmodified",
    "Qualified",
    "Adverse",
    "Disclaimer",
    "Unmodified — Emphasis of Matter",
    "Unmodified — Material Uncertainty (Going Concern)",
}
BLOCKING_CONCLUSIONS = {"Not yet performed", "Undecided", "Bias indicator", "Open"}

GUARDRAILS: tuple[str, ...] = (
    "Never fabricate audit evidence or mark procedures Tested without inspecting supporting documentation.",
    "Never overwrite CaseWare formulas (=CWDoc(), =CWLINK(), =CWEval()) in linked engagements.",
    "Never self-approve reviewer or partner gates (materiality confirmation, review sign-off, seal/unseal).",
    "Pause immediately when mustPauseForHuman is true or a checkpoint is pending reviewer/partner decision.",
    "Preserve prior-year and client source files; all edits are append-only through versioned commands.",
)


def _has_text(value: Any) -> bool:
    return isinstance(value, str) and bool(value.strip())


def _has_value(value: Any) -> bool:
    if isinstance(value, str):
        return bool(value.strip())
    if isinstance(value, (list, dict)):
        return bool(value)
    return value is not None


def _is_valid_materiality(mat: Any) -> bool:
    if not isinstance(mat, dict):
        return False
    return all(_has_value(mat.get(k)) for k in ("om", "pm", "ct"))


def _is_confirmed_materiality(eng: dict) -> bool:
    mat = eng.get("materiality") or {}
    return (
        _is_valid_materiality(mat)
        and mat.get("preliminary") is not True
        and _has_text(eng.get("materialityConfirmedBy"))
        and _has_text(eng.get("materialityConfirmedAt"))
    )


def _checkpoint_key(cp: dict) -> tuple[str, str]:
    return (
        str(cp.get("type") or "").strip(),
        str(cp.get("targetRef") or cp.get("section") or "").strip().casefold(),
    )


def _latest_checkpoints(checkpoints: list[dict] | None) -> tuple[list[dict], list[dict]]:
    """Return (pending_checkpoints, latest_rejected_checkpoints)."""
    if not isinstance(checkpoints, list):
        return [], []
    pending: list[dict] = []
    latest_by_key: dict[tuple[str, str], dict] = {}
    for cp in checkpoints:
        if not isinstance(cp, dict):
            continue
        status = str(cp.get("status") or "").strip().lower()
        if status == "pending":
            pending.append(cp)
        key = _checkpoint_key(cp)
        latest_by_key[key] = cp
    rejected = [
        cp for cp in latest_by_key.values()
        if str(cp.get("status") or "").strip().lower() == "rejected"
    ]
    return pending, rejected


def _check_completion_item(value: Any, label: str) -> str | None:
    """Return a blocker message if a completion item (dict or list) is open or blocking."""
    if value is None:
        return None
    items = [value] if isinstance(value, dict) else (value if isinstance(value, list) else [])
    for row in items:
        if not isinstance(row, dict):
            continue
        status = str(row.get("status") or "").strip()
        conclusion = str(row.get("conclusion") or "").strip()
        if status in {"Open", "Undecided", "Not yet performed"}:
            return f"{label} status is {status}."
        if conclusion in BLOCKING_CONCLUSIONS:
            return f"{label} conclusion is {conclusion}."
    return None


def _phase_result(
    phase_id: str,
    title: str,
    isa_refs: list[str],
    blockers: list[str],
    *,
    progress_pct: int | None = None,
    pending_cps: list[dict] | None = None,
    rejected_cps: list[dict] | None = None,
    locked: bool = False,
) -> dict[str, Any]:
    pending_cps = pending_cps or []
    rejected_cps = rejected_cps or []
    if locked:
        status = "locked"
        pct = 0
    elif pending_cps:
        status = "awaiting_human"
        pct = progress_pct if progress_pct is not None else 50
    elif rejected_cps:
        status = "blocked"
        pct = progress_pct if progress_pct is not None else 25
    elif not blockers:
        status = "completed"
        pct = 100
    else:
        status = "pending"
        pct = progress_pct if progress_pct is not None else 0
    return {
        "id": phase_id,
        "code": phase_id.split("_", 1)[0],
        "title": title,
        "status": status,
        "progressPct": max(0, min(100, int(pct))),
        "blockers": blockers,
        "isaRefs": isa_refs,
        "checkpointTypes": [
            cp_type for cp_type, pid in CHECKPOINT_PHASE_MAP.items() if pid == phase_id
        ],
    }


def _group_checkpoints_by_phase(cps: list[dict]) -> dict[str, list[dict]]:
    grouped: dict[str, list[dict]] = {}
    for cp in cps:
        cp_type = str(cp.get("type") or "").strip()
        phase = str(cp.get("phase") or CHECKPOINT_PHASE_MAP.get(cp_type, "")).strip()
        if phase:
            grouped.setdefault(phase, []).append(cp)
    return grouped


def get_workflow_status(
    eng: dict,
    checkpoints: list[dict] | None = None,
    prefs: dict | None = None,
) -> dict[str, Any]:
    """Evaluate the deterministic 10-phase ISA audit workflow state machine."""
    eng = eng or {}
    prefs = prefs or {}
    eng_id = str(eng.get("id") or eng.get("engagementId") or "").strip()
    scheme = str(
        eng.get("referenceScheme")
        or prefs.get("defaultReferenceScheme")
        or "international"
    ).strip().lower()
    if scheme not in {"caseware", "international"}:
        scheme = "international"

    pending_cps, rejected_cps = _latest_checkpoints(checkpoints)
    pending_by_phase = _group_checkpoints_by_phase(pending_cps)
    rejected_by_phase = _group_checkpoints_by_phase(rejected_cps)

    planning = eng.get("planning") if isinstance(eng.get("planning"), dict) else {}
    completion = eng.get("completion") if isinstance(eng.get("completion"), dict) else {}
    sections = eng.get("sections") if isinstance(eng.get("sections"), list) else []
    tb_recons = eng.get("tbRecons") if isinstance(eng.get("tbRecons"), list) else []
    samples = eng.get("samples") if isinstance(eng.get("samples"), list) else []
    exceptions = eng.get("exceptions") if isinstance(eng.get("exceptions"), list) else []
    journals = eng.get("journals") if isinstance(eng.get("journals"), list) else []
    review = eng.get("review") if isinstance(eng.get("review"), dict) else {}

    # --- 00_setup ---
    setup_blockers: list[str] = []
    if not _has_text(eng.get("clientName")):
        setup_blockers.append("Client name is missing.")
    if not _has_text(eng.get("fy")):
        setup_blockers.append("Financial year is missing.")
    if not _has_text(eng.get("yearEnd")):
        setup_blockers.append("Year-end date is missing.")
    if not _has_text(eng.get("framework")):
        setup_blockers.append("Reporting framework is missing.")
    acceptance = planning.get("acceptance") if isinstance(planning.get("acceptance"), dict) else {}
    for idx in range(1, 7):
        key = f"AC-{idx:02d}"
        row = acceptance.get(key) or acceptance.get(str(idx)) or {}
        if not isinstance(row, dict):
            setup_blockers.append(f"Acceptance item {key} is invalid.")
            continue
        status = str(row.get("status") or "").strip()
        note = str(row.get("note") or "").strip()
        allowed = {"Done"} if idx in {2, 3, 4} else {"Done", "N/A"}
        if status and (status not in allowed or not note):
            setup_blockers.append(f"Acceptance item {key} is incomplete (status: {status}).")
        elif acceptance and idx in {2, 3, 4} and (status not in allowed or not note):
            setup_blockers.append(f"Acceptance item {key} is incomplete (status: {status or 'Pending'}).")
    ep = planning.get("engagementProfile")
    if isinstance(ep, dict):
        required_ep = (
            "engagementType",
            "mandate",
            "continuanceOrAcceptance",
            "teamResponsibilities",
            "timetable",
            "approvalEvidence",
        )
        missing_ep = [f for f in required_ep if not _has_value(ep.get(f))]
        if missing_ep:
            setup_blockers.append(f"Engagement profile incomplete: {', '.join(missing_ep)}.")
    setup_pct = 100 if not setup_blockers else max(20, 100 - len(setup_blockers) * 20)

    # --- 01_imports ---
    import_batches = eng.get("importBatches") if isinstance(eng.get("importBatches"), dict) else {}
    has_tb = bool(tb_recons) or bool(import_batches.get("tb")) or any(
        isinstance(s, dict) and bool((s.get("leadSheet") or {}).get("accounts")) for s in sections
    )
    import_blockers: list[str] = []
    if not has_tb:
        import_blockers.append("Trial balance / source data has not been imported yet.")
    import_pct = 100 if not import_blockers else 0

    # --- 02_planning_materiality ---
    mat_blockers: list[str] = []
    if not _is_confirmed_materiality(eng):
        if _is_valid_materiality(eng.get("materiality")):
            mat_blockers.append("Materiality proposed but awaiting partner confirmation.")
        else:
            mat_blockers.append("Overall materiality (OM), performance materiality (PM), and clearly trivial (CT) are not set.")
    if planning.get("materialityReopened") is True:
        mat_blockers.append("Materiality was revised; reassess scope, sampling, and misstatements.")
    indep = planning.get("independence") if isinstance(planning.get("independence"), dict) else {}
    indep_conf = str(indep.get("confirmed") or "").strip()
    if indep_conf not in {"Independent — no threats", "Threats identified — safeguards applied"}:
        mat_blockers.append("Independence conclusion is incomplete.")
    elif not _has_text(indep.get("safeguards")):
        mat_blockers.append("Independence reasoning / safeguards documentation is missing.")
    mat_pct = 100 if not mat_blockers else (50 if _is_valid_materiality(eng.get("materiality")) else 0)

    # --- 03_risk_walkthroughs ---
    risk_blockers: list[str] = []
    risks = planning.get("risks") if isinstance(planning.get("risks"), list) else []
    if not risks:
        risk_blockers.append("Risk register is empty.")
    elif any(
        not isinstance(r, dict) or not all(_has_text(r.get(k)) for k in ("section", "assertion", "description", "response"))
        for r in risks
    ):
        risk_blockers.append("One or more risks lack section, assertion, description, or response.")
    for idx, wt in enumerate(planning.get("walkthroughs") or [], start=1):
        if not isinstance(wt, dict):
            risk_blockers.append(f"Walkthrough {idx} record is invalid.")
            continue
        wt_id = str(wt.get("id") or wt.get("section") or f"WT-{idx}").strip()
        reliance = str(wt.get("relianceDecision") or "").strip()
        design = str(wt.get("designImplemented") or "").strip()
        try:
            devs = int(wt.get("deviations") or 0)
        except (TypeError, ValueError):
            devs = 1
        if reliance == "Reliance" and (design in {"Failed", "Not tested"} or devs > 0):
            if not _has_text(wt.get("revisedApproach")):
                risk_blockers.append(f"Walkthrough {wt_id}: ineffective control requires revisedApproach.")
        elif reliance == "Substantive-only" and not _has_text(wt.get("substantiveRationale")):
            risk_blockers.append(f"Walkthrough {wt_id}: substantive-only decision requires substantiveRationale.")
    risk_pct = 100 if not risk_blockers else (40 if risks else 0)

    # --- 04_tb_gl_recon ---
    recon_blockers: list[str] = []
    if not tb_recons:
        recon_blockers.append("TB-to-GL reconciliations have not been run.")
    else:
        for row in tb_recons:
            if not isinstance(row, dict):
                continue
            status = str(row.get("status") or "").strip()
            try:
                variance = float(row.get("variance") or 0)
            except (TypeError, ValueError):
                variance = 1.0
            if status not in {"Agreed", "Resolved", "Explained", "Matched"} and abs(variance) > 0.005:
                acct = row.get("accountCode") or row.get("accountName") or "account"
                recon_blockers.append(f"Unresolved TB-to-GL variance for {acct}.")
    recon_pct = 100 if not recon_blockers else (50 if tb_recons else 0)

    # --- 05_sampling ---
    sampling_blockers: list[str] = []
    sample_designs = eng.get("sampleDesigns") if isinstance(eng.get("sampleDesigns"), list) else []
    if not samples and not sample_designs:
        sampling_blockers.append("No audit samples or selection design manifests recorded.")
    sampling_pct = 100 if not sampling_blockers else 0

    # --- 06_substantive_testing ---
    sub_blockers: list[str] = []
    scoped_sections = [s for s in sections if isinstance(s, dict) and s.get("scoped") is not False]
    total_procs = 0
    done_procs = 0
    if not scoped_sections:
        sub_blockers.append("No scoped audit sections configured.")
    for sec in scoped_sections:
        code = str(sec.get("code") or sec.get("areaId") or "section").strip()
        procs = [p for p in (sec.get("procedures") or []) if isinstance(p, dict) and p.get("active") is True]
        total_procs += len(procs)
        for proc in procs:
            if proc.get("status") == "Tested" and (_has_text(proc.get("evidenceRef")) or proc.get("alternativeProcedure") is True):
                done_procs += 1
            else:
                sub_blockers.append(f"{code}: procedure {proc.get('ref') or proc.get('id') or ''} remains open.")
        lead_sheet = sec.get("leadSheet") if isinstance(sec.get("leadSheet"), dict) else {}
        calc_res = lead_sheet.get("calculatorResult") or sec.get("calculatorResult")
        if isinstance(calc_res, dict) and (
            str(calc_res.get("status") or "").strip().lower() == "blocked"
            or bool(calc_res.get("blockers"))
        ):
            sub_blockers.append(f"{code}: calculator result has unresolved blockers.")
        for sched_ref, sched in (lead_sheet.get("schedules") or {}).items():
            if not isinstance(sched, dict):
                continue
            sc_calc = sched.get("calculatorResult")
            if isinstance(sc_calc, dict) and (
                str(sc_calc.get("status") or "").strip().lower() == "blocked"
                or bool(sc_calc.get("blockers"))
            ):
                sub_blockers.append(f"{code} {sched_ref}: calculator result has unresolved blockers.")
    unmapped = (eng.get("adjustedTb") or {}).get("unmappedAccounts") or []
    if unmapped:
        sub_blockers.append(f"{len(unmapped)} trial balance account(s) are in no section; map each one or record why it is left out.")
    for s_row in samples:
        if isinstance(s_row, dict) and str(s_row.get("result") or "").strip().casefold() not in {
            "verified", "passed", "closed", "exception", "tested",
        }:
            sub_blockers.append(f"Sample {s_row.get('sampleId') or s_row.get('reference') or ''} pending testing.")
            break
    if total_procs > 0:
        sub_pct = round((done_procs / total_procs) * 100) if sub_blockers else 100
    else:
        sub_pct = 100 if not sub_blockers else 0

    # --- 07_exceptions_journals ---
    ej_blockers: list[str] = []
    for exc in exceptions:
        if not isinstance(exc, dict):
            continue
        status = str(exc.get("status") or "").strip()
        if status not in CLOSED_EXCEPTION_STATES or not _has_text(exc.get("clearedEvidence")):
            ej_blockers.append(f"Exception {exc.get('id') or ''} remains open or lacks cleared evidence.")
    for jnl in journals:
        if not isinstance(jnl, dict):
            continue
        j_type = str(jnl.get("type") or "").strip().upper()
        j_status = str(jnl.get("status") or "").strip()
        if j_type == "AUD" and j_status in {"Adjusted", "Posted"} and not _has_text(jnl.get("postingEvidenceRef")):
            ej_blockers.append(f"Journal {jnl.get('id') or ''} missing postingEvidenceRef.")
        elif j_type == "AUD" and j_status == "Proposed":
            ej_blockers.append(f"AUD journal {jnl.get('id') or ''} awaiting disposition.")
    if not exceptions and not journals and sub_blockers:
        ej_blockers.append("Awaiting substantive testing completion before concluding exceptions and journals.")
        ej_pct = 0
    else:
        ej_pct = 100 if not ej_blockers else 40

    # --- 08_completion ---
    comp_blockers: list[str] = []
    fa_err = _check_completion_item(completion.get("finalAnalytics"), "Final analytical procedures")
    if fa_err:
        comp_blockers.append(fa_err)
    est_err = _check_completion_item(completion.get("estimates"), "Accounting estimates evaluation")
    if est_err:
        comp_blockers.append(est_err)
    concern = completion.get("goingConcern") if isinstance(completion.get("goingConcern"), dict) else {}
    if concern.get("conclusion") not in {
        "No material uncertainty",
        "Material uncertainty — disclose",
        "Not a going concern",
    }:
        comp_blockers.append("Going concern assessment is incomplete.")
    afs_tie = completion.get("afsTieOut")
    if not isinstance(afs_tie, dict) or afs_tie.get("comparativesAgreed") is not True or afs_tie.get("cashFlowAgreed") is not True:
        comp_blockers.append("Financial statements tie-out is incomplete.")
    reporting = completion.get("reporting") if isinstance(completion.get("reporting"), dict) else {}
    if str(reporting.get("opinion") or "").strip() not in VALID_OPINIONS or not _has_text(reporting.get("afsDate")):
        comp_blockers.append("Audit opinion and approval date are incomplete.")
    comp_pct = 100 if not comp_blockers else max(0, 100 - len(comp_blockers) * 20)

    # --- 09_review_seal ---
    seal_blockers: list[str] = []
    if not eng.get("sealed"):
        if not review.get("prepared"):
            seal_blockers.append("Engagement has not been submitted for senior review.")
        elif not review.get("reviewed"):
            seal_blockers.append("Senior reviewer sign-off is pending.")
        elif not review.get("final"):
            seal_blockers.append("Partner final sign-off is pending.")
        else:
            seal_blockers.append("Signed-off engagement has not been sealed to archive.")
    seal_pct = 100 if eng.get("sealed") else (75 if review.get("final") else (50 if review.get("reviewed") else (25 if review.get("prepared") else 0)))

    phase_specs = [
        ("00_setup", "Engagement Setup & Governance", ["ISA 210", "ISA 220", "ISQM 1"], setup_blockers, setup_pct),
        ("01_imports", "Source Data Imports", ["ISA 500"], import_blockers, import_pct),
        ("02_planning_materiality", "Planning & Materiality", ["ISA 300", "ISA 320"], mat_blockers, mat_pct),
        ("03_risk_walkthroughs", "Risk Assessment & Walkthroughs", ["ISA 315", "ISA 330"], risk_blockers, risk_pct),
        ("04_tb_gl_recon", "TB-to-GL Reconciliation", ["ISA 500", "ISA 520"], recon_blockers, recon_pct),
        ("05_sampling", "Audit Sampling Design", ["ISA 530"], sampling_blockers, sampling_pct),
        ("06_substantive_testing", "Substantive Testing & Working Papers", ["ISA 500", "ISA 501", "ISA 505"], sub_blockers, sub_pct),
        ("07_exceptions_journals", "Exceptions & Audit Journals", ["ISA 450"], ej_blockers, ej_pct),
        ("08_completion", "Completion, Estimates & Reporting", ["ISA 540", "ISA 560", "ISA 570", "ISA 580", "ISA 700"], comp_blockers, comp_pct),
        ("09_review_seal", "Senior Review, Sign-off & Archive Seal", ["ISA 220", "ISA 230"], seal_blockers, seal_pct),
    ]

    phases: list[dict[str, Any]] = []
    for pid, title, isa_refs, blockers, pct in phase_specs:
        phases.append(_phase_result(
            pid,
            title,
            isa_refs,
            blockers,
            progress_pct=pct,
            pending_cps=pending_by_phase.get(pid, []),
            rejected_cps=rejected_by_phase.get(pid, []),
        ))

    # Determine currentPhase (first non-completed phase, else 09_review_seal)
    current_phase = PHASE_IDS[-1]
    for ph in phases:
        if ph["status"] != "completed":
            current_phase = ph["id"]
            if ph["status"] == "pending":
                ph["status"] = "active"
            break

    overall_pct = round(sum(ph["progressPct"] for ph in phases) / len(phases))
    must_pause = len(pending_cps) > 0

    next_actions: list[dict[str, Any]] = []

    # Pending checkpoints always come first so agents pause cleanly.
    for cp in pending_cps:
        cp_id = str(cp.get("id") or "")
        cp_type = str(cp.get("type") or "")
        next_actions.append({
            "priority": "high",
            "action": f"Pause for human decision on checkpoint {cp_id} ({cp_type})",
            "reason": str(cp.get("summary") or f"Awaiting reviewer/partner approval for {cp_type}."),
            "tool": "get_checkpoint_status",
            "args": {"engagementId": eng_id, "checkpointId": cp_id},
            "isaRefs": ["ISA 220"],
        })

    # Rejected checkpoints require remediation before moving on.
    for cp in rejected_cps:
        cp_id = str(cp.get("id") or "")
        cp_type = str(cp.get("type") or "")
        note = str(cp.get("decisionNote") or cp.get("note") or "See reviewer feedback.").strip()
        next_actions.append({
            "priority": "high",
            "action": f"Remediate rejected checkpoint {cp_id} ({cp_type})",
            "reason": note,
            "tool": "request_human_approval",
            "args": {"engagementId": eng_id, "type": cp_type, "targetRef": cp.get("targetRef", "")},
            "isaRefs": ["ISA 220", "ISA 230"],
        })

    # Recommend next concrete step based on currentPhase when not paused.
    if not must_pause:
        action_map: dict[str, tuple[str, str, str, list[str]]] = {
            "00_setup": ("Complete engagement setup & acceptance profile", setup_blockers[0] if setup_blockers else "Finalize setup", "update_planning", ["ISA 210", "ISA 220"]),
            "01_imports": ("Import Trial Balance and General Ledger datasets", import_blockers[0] if import_blockers else "Import source data", "import_dataset", ["ISA 500"]),
            "02_planning_materiality": ("Propose engagement materiality for partner confirmation", mat_blockers[0] if mat_blockers else "Set OM/PM/CT", "propose_materiality", ["ISA 320"]),
            "03_risk_walkthroughs": ("Complete risk register and walkthrough assessments", risk_blockers[0] if risk_blockers else "Document risks", "update_planning", ["ISA 315"]),
            "04_tb_gl_recon": ("Run bidirectional TB-to-GL reconciliation", recon_blockers[0] if recon_blockers else "Reconcile TB and GL", "reconcile_tb_gl", ["ISA 500"]),
            "05_sampling": ("Design deterministic audit sample for testing", sampling_blockers[0] if sampling_blockers else "Select sample", "select_sample", ["ISA 530"]),
            "06_substantive_testing": ("Perform substantive testing and update working papers", sub_blockers[0] if sub_blockers else "Execute audit procedures", "update_schedule", ["ISA 500"]),
            "07_exceptions_journals": ("Resolve open exceptions and AUD journal dispositions", ej_blockers[0] if ej_blockers else "Clear exceptions", "manage_exception", ["ISA 450"]),
            "08_completion": ("Complete final analytics, estimates, going concern & opinion", comp_blockers[0] if comp_blockers else "Finalize completion", "update_completion", ["ISA 540", "ISA 570", "ISA 700"]),
            "09_review_seal": ("Submit engagement for senior review / partner seal", seal_blockers[0] if seal_blockers else "Verify archive seal", "request_human_approval", ["ISA 220", "ISA 230"]),
        }
        if current_phase in action_map:
            title, reason, tool, isa_refs = action_map[current_phase]
            if not (current_phase == "09_review_seal" and eng.get("sealed")):
                next_actions.append({
                    "priority": "high",
                    "action": title,
                    "reason": reason,
                    "tool": tool,
                    "args": {"engagementId": eng_id, "folder": eng.get("folderName", "")},
                    "isaRefs": isa_refs,
                })

    return {
        "engagementId": eng_id,
        "referenceScheme": scheme,
        "currentPhase": current_phase,
        "overallProgressPct": overall_pct,
        "phases": phases,
        "mustPauseForHuman": must_pause,
        "pendingCheckpoints": pending_cps,
        "nextActions": next_actions,
        "guardrails": list(GUARDRAILS),
    }
