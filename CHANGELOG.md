# Changelog

All notable changes to External Auditor Framework are documented in this file.

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [1.1.1] - 2026-12-26

### Fixed
- **MCP `propose_journal` validation (`tools/mcp-server.mjs`):** Exposed `assertion`, `owner`, `basis`, `drAmount`, and `crAmount` on `propose_journal`'s input schema and mapped them cleanly onto journal records with sensible defaults so MCP callers no longer fail with `422 EVALIDATION`.
- **Pure-MCP section coverage for close-out & seal (`tools/mcp-server.mjs`):** Extended `update_schedule` to mirror schedules into `leadSheet.schedules` and accept section-level coverage fields (`code`, `name`, `mode`, `scoped`, `linkedTo`, `assertions`, `procedures`, `leadSheet`, `accounts`, `leadSheetConclusion`, `notes`, `scopeNote`, `rationale`, `dormantTemplate`, `documentedZeroScope`) while keeping `expectedRev` and preparer-only guardrails enforced—enabling pure-MCP engagements plus human sign-offs to clear `coverageOpen` to `0` and complete `prepared` → `reviewed` → `final` → `seal`.
- **Age-analysis subledger imports (`engine/audit_engine.py`):** Added age-analysis header detection and parsing (`Debtor`/`Customer`/`Supplier`/`Vendor`, `Current`, `30`/`60`/`90`/`120+` days, `Total`, `Recast`) for `kind="subledger"` in both CSV and XLSX, skipping summary `Total` rows and isolating debtors vs. creditors vs. GL subledger subtypes so multiple subledgers for the same fiscal period import without false overlap conflicts.
- **Financial year normalization (`engine/audit_engine.py`, `tools/mcp-server.mjs`):** `create_engagement` / `init-engagement` now normalizes `"FY2026"`, `"fy2026"`, `"FY 2026"`, and `"2026"` to `"2026"` while continuing to reject invalid non-year strings.

## [1.1.0] - 2026-12-25

### Licensing
- **License** switched from the PolyForm Shield License 1.0.0 to dual licensing under the **GNU Affero General Public License v3.0 (AGPLv3)** plus a **Branten Solutions (Pty) Ltd** commercial license (see [COMMERCIAL-LICENSE.md](COMMERCIAL-LICENSE.md)). Forks and modifications that are distributed or network-hosted must stay open source under AGPLv3; audit firms wanting commercial terms can contact Branten Solutions at `info@brantensolutions.co.za`.
- **Contributor License Agreement** added to [CONTRIBUTING.md](CONTRIBUTING.md) so outside contributions can be distributed under both AGPLv3 and the Branten Solutions commercial license. Contributors keep their copyright.

### Security & Hardening
- **MCP optimistic concurrency (`tools/mcp-server.mjs`, `engine/audit_engine.py`):** Removed silent `expectedRev || meta.revision` fallbacks across MCP write tools and required explicit `expectedRev` on state-mutating calls (including `reconcile_tb_gl` and `select_sample` when `save: true`), returning structured `EREVREQUIRED` / `EREV` errors on missing or stale revisions.
- **MCP pause & HITL checkpoint enforcement (`tools/mcp-server.mjs`, `tools/agent-hub.mjs`):** Mutating MCP engagement tools are now refused with structured `EPAUSED` or `ECHECKPOINT_PENDING` errors while `pauseRequested` is active or a human checkpoint is pending, while read-only and harness coordination tools remain available.
- **Signed Ed25519 checkpoint approvals (`engine/audit_engine.py`, `tools/agent-hub.mjs`, `tools/eaf-cli.mjs`, `server.mjs`):** Plumbed `approvalReceipt` / `--approval-receipt` and deterministic checkpoint `commandId` through HTTP, CLI, and `decide_checkpoint` into `apply_app_command` so partner materiality confirmations work cleanly when signed approvals are enabled.
- **HTTP CSRF & preferences hardening (`server.mjs`):** Enforced loopback-only `Origin` validation (`403 EORIGIN`) on state-changing HTTP methods, strict `application/json` `Content-Type` validation (`415 ECONTENTTYPE`) on JSON routes (preserving binary evidence uploads), and removed the unvalidated disk-write fallback in `PUT /api/preferences`.

### Release & Documentation
- **Release bundle** now includes `pyproject.toml` and `COMMERCIAL-LICENSE.md` alongside `LICENSE`.
- **README** documents all five ISA 530 sampling methods (`key_plus_residual`, `systematic_count`, `monetary_unit`, `random_seed`, and `full_population`) and the larger `examples/apex-widgets-full-fy2026/` synthetic fixture (65 accounts, 816 general-ledger lines, and `generate_full_fixture.py`) alongside the bundled `examples/apex-widgets-fy2026` demo.
- **Hygiene scanner** allows the official Branten Solutions company name and contact details (`brantensolutions.co.za`, `info@brantensolutions.co.za`) while continuing to flag other personal references.
- **Version** bumped to `1.1.0` in `package.json`, `pyproject.toml`, the release manifest, and the server, CLI, doctor, and MCP server version constants.

## [1.0.0] - 2026-12-24

### Added
- **Source-available public release** under the PolyForm Shield License 1.0.0.
- **Deterministic Python 3.11+ audit engine** (`engine/`) with cross-platform file locking (`msvcrt` / `fcntl.flock`), decimal-safe math, optimistic concurrency revisions, append-only `audit.log`, and hash-chained history.
- **10-phase ISA workflow engine** (`engine/workflow.py`) driving `00_setup` through `09_review_seal` with checkpoint gating (`materiality_proposal`, `sampling_plan`, `working_paper_review`, `exception_disposition`, `journal_proposal`, `senior_review_submission`).
- **Dual-scheme audit catalog** covering 27 canonical areas (`A01`–`A27`) and 131 schedules with live `CaseWare` ↔ `International` reference switching and `tools/area-bridge.mjs` Node bridge.
- **Built-in MCP server** (`tools/mcp-server.mjs`) exposing 28 typed tools, 5 resources, and 5 prompts over stdio and `POST /mcp`, strictly enforcing `preparer`-only agent permissions.
- **Agent Hub & real-time SSE** (`tools/agent-hub.mjs`, `GET /api/events`) with live telemetry, Pause/Resume controls, activity diff stream, and HitL Approval Inbox.
- **Canonical `live.ndjson` auto-sync** across mutating CLI, HTTP, and MCP operations.
- **Configurable firm preferences** (`firm-preferences.json`), jurisdiction presets, dynamic currency symbols, and Bring-Your-Own-PDF standards support (`/api/standards/ifrs-for-smes.pdf`).
- **Synthetic demo fixture** (`examples/apex-widgets-fy2026/`) — fictional Apex Widgets Ltd FY2026 with tied-out TB/GL, fixed asset register, sampling verification, and sample evidence files.
- **Automated hygiene scanner** (`tools/hygiene-check.mjs`), cross-platform launchers (`Start-External-Auditor-Framework.cmd`, `eaf.cmd`, `start.sh`, `eaf`), and GitHub Actions CI matrix (`ubuntu-latest`, `macos-latest`, `windows-latest`).
- **Agent playbooks** (`AGENTS.md`, `CLAUDE.md`, `.mcp.json.example`, `docs/agent-setup.md`).
- **New External Auditor Framework mark** (`eaf-logo.png`) in the app deep-green and cream palette, with refreshed synthetic-demo screenshots (`docs/assets/home.png`, `docs/assets/workpapers.png`).
- **Agent-assisted setup and quickstart documentation** covering local installation, MCP configuration, and running the synthetic demo.
- **Self-contained downloadable release bundle** carrying docs, screenshots, synthetic demo fixture, launchers, metadata, and license for Git-clone-free setup.
- **Release automation** publishing the release bundle with `SHA256SUMS.txt` checksums via GitHub Releases, plus a CI release-build verification check.

### Removed
- No bundled copyrighted standards PDFs or Base64 blobs.
- No firm-specific, client-specific, or training-material provenance metadata.
- No hardcoded personal paths, legacy migration scripts, or single-platform lock dependencies.

[Unreleased]: https://github.com/brantenK/external-auditor-framework/compare/v1.1.1...HEAD
[1.1.1]: https://github.com/brantenK/external-auditor-framework/compare/v1.1.0...v1.1.1
[1.1.0]: https://github.com/brantenK/external-auditor-framework/compare/v1.0.0...v1.1.0
[1.0.0]: https://github.com/brantenK/external-auditor-framework/releases/tag/v1.0.0
