<p align="center">
  <img src="eaf-logo.png" alt="External Auditor Framework logo" width="120">
</p>

<h1 align="center">External Auditor Framework</h1>

<p align="center">
  <strong>Local-first ISA audit working-paper workbench</strong> with a deterministic Python engine, dual CaseWare / International referencing, and a built-in MCP server for AI audit agents.
</p>

<p align="center">
  <a href="https://github.com/brantenK/external-auditor-framework/actions/workflows/ci.yml"><img src="https://github.com/brantenK/external-auditor-framework/actions/workflows/ci.yml/badge.svg?branch=main" alt="CI status on main"></a>
  <a href="https://github.com/brantenK/external-auditor-framework/releases/latest"><img src="https://img.shields.io/github/v/release/brantenK/external-auditor-framework" alt="Latest GitHub release"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-AGPL--3.0-2f5d50" alt="License: AGPL-3.0"></a>
</p>

[![M8ven Score](https://m8ven.ai/badge/mcp/brantenk-external-auditor-framework-f68d7w?v=68131847ab71c00817e72d5cef6c45f4)](https://m8ven.ai/mcp/brantenk-external-auditor-framework-f68d7w?s=readme)

---

## Preview

All screenshots below show a synthetic IFRS for SMEs engagement, **Karoo Industrial Supplies (Pty) Ltd**. No real client data is shown.

![Engagement Home showing materiality, ISA workflow progress, and the completed agent timeline](docs/screenshots/home-overview.png)

*Engagement Home — materiality, ISA workflow progress, and completed agent timeline.*

**Lead sheets with live Unadjusted → Adjustments → Final balances**

![Cash and cash equivalents lead sheet (420) with Unadjusted, Adjustments, and Final balances](docs/screenshots/workpaper-cash-420.png)

*420 · Cash and cash equivalents — Unadjusted → Adjustments → Final, tied to the trial balance.*

![Trade and other payables lead sheet (630) with Unadjusted, Adjustments, and Final balances](docs/screenshots/workpaper-payables-630.png)

*630 · Trade and other payables — Unadjusted → Adjustments → Final, including the posted audit adjustment.*

![Other expenses lead sheet (750) with Unadjusted, Adjustments, and Final balances](docs/screenshots/workpaper-expenses-750.png)

*750 · Other expenses — Unadjusted → Adjustments → Final, including the posted audit adjustment.*

**Senior review checklist (`SR-01`–`SR-14`) and misstatement summary**

![Review screen showing the senior review checklist SR-01 to SR-14 and the misstatement summary](docs/screenshots/review-gates.png)

*Review — senior review checklist (`SR-01`–`SR-14`, 14/14 passed) and the corrected / uncorrected / projected misstatement summary.*

---

## Install with your AI agent

External Auditor Framework is designed to be installed by a **terminal-capable coding agent** such as OpenAI Codex, Claude Code, Cursor, OpenCode, Google Antigravity, or Gemini CLI — an agent that can run shell commands on your computer.

- **Chat-only AI assistants cannot install it.** If the assistant cannot run commands on your local terminal, use the [Manual download](#manual-download-no-git-required) path instead.
- Your agent **may ask for permission before installing system prerequisites** such as Node.js or Python. Approve only the installs you are comfortable with.
- Everything runs on your machine. The install prompt uses only the bundled fictional demo and never touches client files.

**Steps:** open your coding agent in an empty folder and paste this prompt:

```text
Install External Auditor Framework from its official GitHub release into this folder.

1. Download both files into the current folder:
   - https://github.com/brantenK/external-auditor-framework/releases/latest/download/external-auditor-framework.zip
   - https://github.com/brantenK/external-auditor-framework/releases/latest/download/SHA256SUMS.txt
2. Compute the SHA-256 hash of external-auditor-framework.zip and compare it with the
   hash listed for external-auditor-framework.zip in SHA256SUMS.txt. Verify this BEFORE
   extracting. If the hash does not match exactly, STOP, tell me, and do not extract or
   run anything.
3. Extract external-auditor-framework.zip into this folder and enter the extracted
   external-auditor-framework folder.
4. Check that Node.js 22 or newer and Python 3.11 or newer are installed. If either is
   missing or too old, tell me what is needed and ask for my permission before installing
   any system prerequisites.
5. From inside the external-auditor-framework folder, run these in order:
   - python -m pip install -r requirements.txt   (use python3 if python is not available)
   - npm run demo   (creates the local data folder and loads the fictional demo)
   - npm run doctor
   - npm start   (start the app in the background if it keeps the terminal busy)
6. Report the local URL the app opens (normally http://127.0.0.1:4175) and what
   npm run doctor reported after the demo was loaded.

Rules: work only inside this folder. Use only the bundled fictional Apex Widgets demo.
Never access, read, or upload any client files or personal data.
```

After setup, continue to [MCP setup](#mcp-setup-ai-audit-agents) and [docs/agent-setup.md](docs/agent-setup.md) to connect your agent to the built-in MCP server.

---

## Manual download (no Git required)

The release ZIP is self-contained: application code, audit engine, launchers, docs, screenshots, license, and the synthetic `examples/apex-widgets-fy2026` demo. No Git clone or npm install is needed.

- **Download the ZIP:** [external-auditor-framework.zip](https://github.com/brantenK/external-auditor-framework/releases/latest/download/external-auditor-framework.zip)
- **Download checksums:** [SHA256SUMS.txt](https://github.com/brantenK/external-auditor-framework/releases/latest/download/SHA256SUMS.txt)
- **Release page:** [Latest release](https://github.com/brantenK/external-auditor-framework/releases/latest)

### Prerequisites

- **Node.js 22 LTS or newer** — install from <https://nodejs.org/> (version `>= 22`)
- **Python 3.11 or newer** — install from <https://www.python.org/downloads/> (on Windows, tick **"Add python.exe to PATH"**; version `>= 3.11`)
- **openpyxl `>= 3.1.5`** — installed from the bundle's `requirements.txt` in step 3
- **No npm runtime dependencies** are required

### 1. Verify the download

Compute the SHA-256 hash of `external-auditor-framework.zip` and compare it with the hash listed beside `external-auditor-framework.zip` in `SHA256SUMS.txt`. If they do not match, do not extract or run it.

```powershell
# Windows PowerShell
Get-FileHash .\external-auditor-framework.zip -Algorithm SHA256
Get-Content .\SHA256SUMS.txt
```

```bash
# macOS
shasum -a 256 external-auditor-framework.zip

# Linux
sha256sum external-auditor-framework.zip
```

### 2. Extract the archive

Extract `external-auditor-framework.zip`. It contains an `external-auditor-framework/` folder. Open a terminal in that folder.

### 3. Install the Python dependency

```bash
python -m pip install -r requirements.txt   # or: python3 -m pip install -r requirements.txt
```

### 4. Load the demo and check your installation

```bash
npm run demo    # Creates the local data folder and loads the fictional "Apex Widgets Ltd — FY2026" demo
npm run doctor  # Verifies the installation; passes once the data root exists
```

Run `npm run demo` before `npm run doctor` on a brand-new install: the demo creates the local data root that the doctor check expects.

### 5. Start the app

- **Windows:** double-click `Start-External-Auditor-Framework.cmd`, or run `npm start`
- **macOS / Linux:** run `chmod +x start.sh eaf && ./start.sh`, or run `npm start`

If something is missing, the window says what it is and how to get it. Keep the window open while you work; closing it stops the app.

The app opens at **`http://127.0.0.1:4175`**. All data stays on your machine inside `<dataRoot>` (default `./data` in the extracted folder). The server binds to `127.0.0.1` only and includes no telemetry or cloud sync.

### Update to a newer version

1. Close the app's window.
2. Download the new ZIP and extract it to a new folder.
3. Start the app from the new folder.

The new copy finds the client files the earlier one used and keeps using them **where they are**. The window shows that folder when it starts, so don't delete it. To move your clients into the new copy instead, close the app, copy the old `data` folder into the new folder and start again.

If the earlier copy is version 1.2.0 or older, or kept its files in a folder you chose yourself, the new copy can't find them by itself. Copy the `data` folder across, or start with `npm start -- --data "<your data folder>"`.

---

## Screenshots

Both screenshots show the fictional **Apex Widgets Ltd — FY2026** synthetic demo.

![External Auditor Framework Home screen showing an AI agent run timeline, the 10-phase ISA workflow stepper, next action guidance, and materiality summary](docs/assets/home.png)

*Home: live agent run timeline, 10-phase ISA workflow stepper, next action guidance, and OM / PM / CT materiality.*

![External Auditor Framework Workpapers screen showing the Property, plant and equipment lead sheet with current-year and prior-year balances, TB tick marks, and CaseWare / International reference switching](docs/assets/workpapers.png)

*Workpapers: Property, plant and equipment lead sheet with trial-balance tie-out, tick marks, and CaseWare ↔ International reference switching.*

---

## Key capabilities

- **Dual Reference Schemes (`caseware` | `international`)**: Switch displayed lead-sheet and working-paper references seamlessly (`720.40` ↔ `IS-20.40`, `305.10` ↔ `BS-10.10`). CaseWare formula references (`=CWDoc()`, `=CWLINK()`, `=CWEval()`) are preserved safely on CaseWare-linked engagements.
- **Deterministic Engine & Audit Trail**: Decimal-safe arithmetic, optimistic concurrency revisions, cross-platform file locking (`msvcrt` on Windows, `fcntl.flock` on POSIX), append-only `audit.log`, and hash-chained revision history.
- **Bidirectional TB ↔ GL Reconciliation**: Surfaces missing accounts, rounding differences, and offsetting opposite-sign variances explicitly.
- **Reproducible Sampling (`ISA 530`)**: Five implemented methods — key-item stratification (`key_plus_residual`), systematic count (`systematic_count`), monetary unit sampling (`monetary_unit`), seeded random selection (`random_seed`), and full-population selection (`full_population`) — with full design manifests and replay verification.
- **10-Phase ISA Workflow Harness (`00_setup` → `09_review_seal`)**: Real-time state machine exposing blockers, prioritized `nextActions`, and mandatory human approval gates.
- **Dual-Scheme Audit Catalog**: 27 canonical audit areas (`A01`–`A27`) and 131 working-paper schedules.
- **Papers from Planning to Report**: exports every section with its schedules, a planning and completion workbook, and drafts in Word of the engagement, representation, governance and management letters and the auditor's report. South African files also get a reportable irregularity record with its dates and drafts. Drafts leave the opinion, signature, name and date to the auditor. See [docs/standards.md](docs/standards.md) for the standards behind them.
- **Role Separation**: `preparer`, `reviewer`, and `partner` gates enforced in the engine. Connected AI agents via MCP are strictly restricted to `preparer` actions and can **never** self-approve reviewer/partner sign-offs or seal/unseal an engagement.
- **Real-Time Mission Control**: Server-Sent Events (`/api/events`) keep the browser UI, CLI, and MCP agent runs synchronized without clobbering active form edits.

---

## Architecture

```text
┌──────────────────────────────────────────────────────────────────────┐
│  Browser UI (index.html, app.js, styles.css)                         │
│  · Dual CaseWare / International toggle   · Live Agent telemetry bar │
│  · 10-phase ISA stepper & HITL inbox      · Non-clobbering SSE sync  │
└──────────────────────────┬───────────────────────────────────────────┘
                           │ HTTP + SSE (127.0.0.1:4175)
┌──────────────────────────▼───────────────────────────────────────────┐
│  Node.js Layer (server.mjs, tools/)                                  │
│  · eaf-cli.mjs (CLI)     · mcp-server.mjs (stdio + POST /mcp)       │
│  · agent-hub.mjs (events, checkpoints, SSE) · area-bridge.mjs        │
└──────────────────────────┬───────────────────────────────────────────┘
                           │ JSON over subprocess + file locking
┌──────────────────────────▼───────────────────────────────────────────┐
│  Deterministic Python 3.11+ Engine (engine/)                         │
│  · audit_engine.py   · workflow.py        · wp_export.py (openpyxl)  │
│  · allocation_xlsx.py · consolidation.py  · approval_receipts.py     │
└──────────────────────────┬───────────────────────────────────────────┘
                           │ Local-only storage (<dataRoot>/)
┌──────────────────────────▼───────────────────────────────────────────┐
│  Local Workspace (<dataRoot>/)                                       │
│  · engagements/   · _engine/live.ndjson   · _engine/agent-events     │
│  · _standards/ (optional BYO PDFs)        · firm-preferences.json    │
└──────────────────────────────────────────────────────────────────────┘
```

---

## MCP setup (AI audit agents)

External Auditor Framework ships a zero-dependency **MCP JSON-RPC 2.0 server** exposing **29 typed tools**, **5 resources**, and **5 prompts** over both **stdio** (`node tools/mcp-server.mjs`) and **HTTP** (`POST http://127.0.0.1:4175/mcp`).

Quick `.mcp.json` snippet (copy from [`.mcp.json.example`](.mcp.json.example)):

```json
{
  "mcpServers": {
    "external-auditor-framework": {
      "command": "node",
      "args": ["./tools/mcp-server.mjs"],
      "env": {
        "EAF_DATA": "./data"
      }
    }
  }
}
```

See [docs/agent-setup.md](docs/agent-setup.md) for agent-assisted installation, copy-paste configurations for **Claude Code**, **OpenAI Codex**, **Google Antigravity**, **Gemini CLI**, and **Cursor**, HTTP transport, and the recommended first run. Read [AGENTS.md](AGENTS.md) for the universal 10-phase agent operating contract and [CLAUDE.md](CLAUDE.md) for the Claude Code playbook.

---

## Bring Your Own Standards (IFRS / ISA PDFs)

Copyrighted standards publications are **not** bundled with this repository or release. To view a licensed copy of the IFRS for SMEs Accounting Standard inside the app's local standards pane, place your legally licensed PDF at:

```text
<dataRoot>/_standards/ifrs-for-smes.pdf
```

The server serves it locally from `GET /api/standards/ifrs-for-smes.pdf` (returning a helpful `404` JSON hint with official links when absent).

Official public portals:

- **IFRS Foundation / IFRS for SMEs:** <https://www.ifrs.org/issued-standards/ifrs-for-smes/>
- **IAASB / International Standards on Auditing (ISAs):** <https://www.iaasb.org/standards-pronouncements>

---

## Developer setup (Git clone)

Use a source checkout to develop, build the release bundle, or run the test suite. Requirements: **Node.js `>= 22`**, **Python `>= 3.11`**, **openpyxl `>= 3.1.5`** (`requirements.txt`), and **zero npm runtime dependencies**. Optional signed approval receipts use `cryptography >= 44.0.0` (`python -m pip install "cryptography>=44.0.0"`).

```bash
git clone https://github.com/brantenK/external-auditor-framework.git
cd external-auditor-framework
python -m pip install -r requirements.txt
cp workspace.example.json workspace.json   # optional; the first run seeds workspace.json automatically
npm run demo
npm run doctor
npm start
```

On Windows, copy the example with `copy workspace.example.json workspace.json`.

Build the self-contained release bundle into `release/` with `npm run build` (or `node build.mjs --out <dir>`).

**Synthetic demo fixtures:**

- `examples/apex-widgets-fy2026/` is the bundled fictional Apex Widgets Ltd FY2026 demo used by `npm run demo` (17 trial-balance accounts and 38 general-ledger lines, plus a fixed asset register and sample evidence). It ships in the release ZIP.
- `examples/apex-widgets-full-fy2026/` is a larger synthetic Apex Widgets Ltd FY2026 dataset in the source checkout: 65 accounts and 816 general-ledger lines, with prior trial balance, customer and supplier age analyses, and the generator script `generate_full_fixture.py`. Regenerate it from the repository root with `python examples/apex-widgets-full-fy2026/generate_full_fixture.py`. It is not included in the downloadable release ZIP.

**CLI usage:**

- **Windows:** `.\eaf.cmd doctor`, `.\eaf.cmd list`, `.\eaf.cmd workflow "Apex Widgets Ltd FY2026"`
- **macOS / Linux:** `./eaf doctor`, `./eaf list`, `./eaf workflow "Apex Widgets Ltd FY2026"`

CLI examples such as `demo init` and `doctor` work in the extracted release folder as well.

---

## Verification & quality checks (Git clone / source checkout only)

> [!NOTE]
> The commands below are **for a Git clone or source checkout only**. The downloadable release ZIP does **not** include the `tests/` folder or pytest configuration, so these commands cannot be run from the extracted release folder.

```bash
npm run hygiene-check     # Zero-tolerance leak & secret scanner
npm test                  # Node.js test suite (CLI, area bridge, SSE, MCP E2E, hygiene)
python -m pip install pytest   # test runner for the Python suite (source checkout only)
npm run test:py           # Python engine, sampling, review & workflow tests
```

CI runs these checks on Ubuntu, macOS, and Windows; see the [Actions workflow](https://github.com/brantenK/external-auditor-framework/actions/workflows/ci.yml).

---

## Troubleshooting

| Issue | Fix |
| --- | --- |
| `node` not found or Node older than 22 | Install Node.js 22 LTS from <https://nodejs.org/> and reopen the terminal. Confirm with `node --version`. |
| Python missing/older than 3.11, or `openpyxl` missing | Install Python 3.11+ from <https://www.python.org/downloads/> (tick "Add python.exe to PATH" on Windows), reopen the terminal, then from the extracted `external-auditor-framework` folder run `python -m pip install -r requirements.txt`. Confirm with `python --version`. |
| `npm run doctor` reports `data root not found` on a new install | Run `npm run demo` once to create the local data folder, then run `npm run doctor` again. |
| Port 4175 already in use | Start on another port with `npm start -- --port 4176` (or `node tools/startup.mjs --port 4176`), then open `http://127.0.0.1:4176`. |
| Need help or found a bug | Open an issue at <https://github.com/brantenK/external-auditor-framework/issues>. Report vulnerabilities privately as described in [SECURITY.md](SECURITY.md). |

---

## Data-root precedence

Both Node.js and Python resolve `<dataRoot>` in the exact same order:

1. `--root` / `--data` CLI flag
2. `EAF_DATA` environment variable
3. `EAF_ROOT` environment variable
4. `workspace.json` (`dataRoot` field)
5. `./data`

Canonical live event stream: `<dataRoot>/_engine/live.ndjson`.

---

## License & disclaimer

External Auditor Framework is **dual-licensed**.

- **Open source — [GNU Affero General Public License v3.0 (AGPLv3)](LICENSE)** (`AGPL-3.0-only`): you are free to **use, study, fork, and modify** External Auditor Framework. Any forks or modifications that you distribute or make available to users over a network must also be released as open source under AGPLv3. See [LICENSE](LICENSE) for the complete authoritative terms.
- **Commercial licensing — Branten Solutions**: audit firms and organizations that want to use or modify External Auditor Framework commercially without the AGPLv3 copyleft obligations, keep private modifications, or need firm deployment, custom workflows, or support can obtain a commercial license from **Branten Solutions (Pty) Ltd**. See [COMMERCIAL-LICENSE.md](COMMERCIAL-LICENSE.md) or contact [info@brantensolutions.co.za](mailto:info@brantensolutions.co.za) (<https://brantensolutions.co.za>).

> [!IMPORTANT]
> **Professional Audit Responsibility Disclaimer**
> External Auditor Framework is an audit documentation and calculation aid. It does **not** perform professional judgment, issue audit opinions, verify external legal compliance, or substitute for qualified engagement-team review under **ISQM 1**, **ISA 220**, or applicable national auditing standards. The engagement partner and firm remain solely responsible for audit planning, materiality judgments, sample sufficiency, evidence evaluation, misstatements, going-concern conclusions, and the signed auditor's report.

**Project:** version `1.2.0` — see [CHANGELOG.md](CHANGELOG.md), [CONTRIBUTING.md](CONTRIBUTING.md), [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md), and [SECURITY.md](SECURITY.md).
