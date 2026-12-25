# Changelog

All notable changes to External Auditor Framework are documented in this file.

The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Changed
- **License** switched from the PolyForm Shield License 1.0.0 to dual licensing under the **GNU Affero General Public License v3.0 (AGPLv3)** plus a **Branten Solutions** commercial license (see [COMMERCIAL-LICENSE.md](COMMERCIAL-LICENSE.md)). Forks and modifications that are distributed or network-hosted must stay open source under AGPLv3; audit firms wanting commercial terms can contact Branten Solutions at `info@brantensolutions.co.za`.
- **Release bundle** now includes `COMMERCIAL-LICENSE.md` alongside `LICENSE`.
- **Hygiene scanner** allows the official Branten Solutions company name and contact details (`brantensolutions.co.za`, `info@brantensolutions.co.za`) while continuing to flag other personal references.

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

[1.0.0]: https://github.com/brantenK/external-auditor-framework/releases/tag/v1.0.0
