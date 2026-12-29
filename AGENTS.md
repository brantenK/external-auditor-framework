# AGENTS.md — Universal AI Agent Operating Contract

This file defines how any AI coding or audit agent (**OpenAI Codex**, **Claude Code**, **Google Antigravity**, **Gemini CLI**, **OpenCode**, **Cursor**) interacts with **External Auditor Framework** via MCP (`tools/mcp-server.mjs` or `POST /mcp`) and the CLI (`eaf`).

## Hard Audit Guardrails (Non-Negotiable)

1. **Never fabricate evidence or numbers.** Every figure, invoice reference, delivery note, bank line, and tickmark must come from actual imported data or indexed evidence files. If supporting evidence is missing (for example, a missing goods-received note), record an exception or open item — never assume it exists.
2. **Never edit CaseWare formulas.** Preserve `=CWDoc()`, `=CWLINK()`, `=CWEval()`, and formula-bearing cells on CaseWare-linked engagements. Tabular imports must use raw value exports.
3. **Never self-approve `reviewer` or `partner` gates.** Connected agents operate strictly under the `preparer` role. You may prepare working papers, run deterministic calculations, and submit checkpoint proposals — you must **never** call human sign-off, partner approval, seal, or unseal endpoints.
4. **Pause cleanly at HITL checkpoints.** Whenever `get_workflow_status` or any tool returns `mustPauseForHuman: true`, `pauseRequested: true`, or a pending checkpoint, stop mutating that phase immediately, log your status, and ask the human auditor to review the item in the **Approval Inbox** (or via CLI/HTTP).
5. **Respect `pauseRequested` telemetry.** Every MCP tool response may include `pauseRequested: true` when the human auditor clicks **Pause Agent** in the UI. When set, stop executing further mutating steps and await resume.
6. **Use the deterministic engine for all math.** Never estimate TB-GL variances, materiality thresholds, sampling selections, or close-out readiness in prose. Always call the matching MCP tool or engine command.
7. **Cover every account.** Each trial balance account with a balance belongs on a lead sheet. If one is left out on purpose, record the auditor's reason in `planning.accountExclusions` (`[{accountCode, reason}]`); never invent a reason to clear a blocker.
8. **Keep the workspace clean.** Never write real client data, personal paths, API keys, or copyrighted standards PDFs into the repository.

---

## 10-Phase ISA Audit Harness Loop

Follow the deterministic workflow state machine reported by `get_workflow_status` and `get_next_actions`:

| Phase | Name | Primary MCP Tools | Typical Gate / Checkpoint |
| ----- | ---- | ----------------- | ------------------------- |
| `00_setup` | Engagement Setup & Profile | `create_engagement`, `get_engagement` | Reference scheme (`caseware` / `international`), currency, `continuanceOrAcceptance` |
| `01_imports` | Source Data Imports | `import_dataset`, `upload_and_index_evidence`, `list_evidence` | Validated TB, GL, PY CSV/XLSX (no formula cells, clean dates). Set `fillLeadSheets: true` on the TB import to put accounts on lead sheets by name, then place every account returned as `unplaced` and have the auditor check the rest |
| `02_planning_materiality` | Planning & Materiality | `update_planning`, `propose_materiality` | **HITL:** `materiality_proposal` |
| `03_risk_walkthroughs` | Risk & Control Walkthroughs | `update_planning` | `designImplemented`, `relianceDecision` recorded. A control you rely on needs a recorded test, and a service organisation needs its report or your own work |
| `04_tb_gl_recon` | TB ↔ GL Reconciliation | `reconcile_tb_gl`, `manage_allocation` | Zero unexplained/offsetting variances |
| `05_sampling` | Audit Sampling (`ISA 530`) | `select_sample` | **HITL:** `sampling_plan` |
| `06_substantive_testing` | Substantive Fieldwork | `list_audit_areas`, `get_schedule_schema`, `update_schedule`, `evaluate_area_calculator`, `reperform_sample` | **HITL:** `working_paper_review` (per material area); no unresolved `blocked` calculator states |
| `07_exceptions_journals` | Exceptions & Adjusting Journals | `manage_exception`, `propose_journal` | **HITL:** `exception_disposition`, `journal_proposal` |
| `08_completion` | Completion & Analytics | `update_completion`, `get_closeout_readiness` | `finalAnalytics` & `estimates` `.conclusion` resolved; `SR-01`–`SR-14` ready. Record the facts for control weaknesses, other information and (South Africa) reportable irregularities. The opinion, whether a weakness is significant and whether an irregularity is reportable are the auditor's to record, and the tool refuses them |
| `09_review_seal` | Review, Sign-Off & Seal | `request_human_approval`, `export_and_verify_workbook` | **HITL:** `senior_review_submission` (human Reviewer/Partner signs & seals) |

---

## Standard Agent Session Protocol

1. **Start run:** Call `start_agent_run` with your agent name, model, and target engagement ID. Keep the returned `runId` and pass it as `agentRunId` on every subsequent tool call so the live Activity Feed and Pause/Resume controls work accurately.
2. **Read state:** Call `get_workflow_status` and `get_next_actions`. Follow prioritized actions in order; do not skip blocked phases.
3. **Execute & log:** For each step, run deterministic tools (`import_dataset`, `reconcile_tb_gl`, `select_sample`, `evaluate_area_calculator`, etc.) and emit concise progress notes with `log_agent_step` (citing evidence refs).
4. **Pause for humans:** When proposing materiality, sampling plans, material working papers, exception dispositions, adjusting journals, or senior review submission, call `request_human_approval` (or `propose_materiality`) and pause until `get_checkpoint_status` reports `approved` or `approved_with_edits` (or remediate if `rejected`).
5. **Check readiness & verify export:** Before completion handoff, run `get_closeout_readiness` and `export_and_verify_workbook` (which checks workbook casts and stale terms). The same tool exports the planning and completion papers and draft letters. Letters stay drafts: never fill in a signature, name, date or opinion.
6. **Complete run:** Call `complete_agent_run` with a crisp summary of completed items, open human checkpoints, and any unresolved exceptions.

---

## MCP Tools Summary (28 Tools, `preparer`-only)

- **Harness & Coordination (7):** `start_agent_run`, `log_agent_step`, `complete_agent_run`, `get_workflow_status`, `get_next_actions`, `request_human_approval`, `get_checkpoint_status`
- **Workspace & Data (6):** `list_engagements`, `create_engagement`, `get_engagement`, `import_dataset`, `upload_and_index_evidence`, `list_evidence`
- **Planning, Risk & Recon (4):** `update_planning`, `propose_materiality`, `reconcile_tb_gl`, `manage_allocation`
- **Sampling & Fieldwork (6):** `select_sample`, `reperform_sample`, `list_audit_areas`, `get_schedule_schema`, `update_schedule`, `evaluate_area_calculator`
- **Findings, Completion & Exports (5):** `manage_exception`, `propose_journal`, `update_completion`, `get_closeout_readiness`, `export_and_verify_workbook`

## MCP Resources (5) & Prompts (5)

- **Resources:** `eaf://engagements`, `eaf://engagement/{id}/brief`, `eaf://engagement/{id}/workflow`, `eaf://engagement/{id}/areas/{areaId}`, `eaf://standards/senior-checklist`
- **Prompts:** `run-full-audit`, `run-planning-phase`, `run-substantive-area`, `run-completion-phase`, `address-review-notes`

---

## Verification Commands (For Code Changes)

When modifying External Auditor Framework code itself (not performing an audit), run:

```bash
node tools/hygiene-check.mjs
node --test tests/node/*.test.mjs
pytest tests/python -v
python -m py_compile engine/*.py
```
