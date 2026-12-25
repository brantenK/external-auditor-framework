# Contributing to External Auditor Framework

Thank you for helping improve External Auditor Framework!

## Before You Start

1. Read the [Code of Conduct](CODE_OF_CONDUCT.md) and [LICENSE](LICENSE) (GNU AGPLv3). For commercial licensing from Branten Solutions, see [COMMERCIAL-LICENSE.md](COMMERCIAL-LICENSE.md).
2. Open an issue before large architectural changes so design, audit-methodology safety, and cross-platform impact can be discussed first.

## Local Development Setup

- Node.js `>= 22` (no npm dependencies to install)
- Python `>= 3.11`
- Install Python dependencies and pytest:
  ```bash
  python -m pip install -r requirements.txt pytest
  ```
- Copy `workspace.example.json` to `workspace.json` (git-ignored) or rely on `./data`.

## Mandatory Checks Before Submitting a PR

All pull requests must pass the same checks enforced in `.github/workflows/ci.yml`:

```bash
node tools/hygiene-check.mjs
python -m py_compile engine/*.py
node --test tests/node/*.test.mjs
pytest tests/python -v
```

Also run `node --check` on any modified `.js` or `.mjs` file.

## Strict Data & Hygiene Rules

Never commit:

- Real client financial data, trial balances, general ledgers, invoices, or working papers.
- Firm-proprietary methodologies, training manuals, or copyrighted standards PDFs (e.g. IFRS, IAS, or ISA licensed publications).
- OS home directory paths, API keys, tokens, or private keys.
- Workspace state (`workspace.json`, `data/`, `demo-data/`, `_engine/`, `*.bak*`).

Use fictional synthetic fixtures (following `examples/apex-widgets-fy2026/`) for tests and documentation.

## Core Design Principles

1. **Deterministic math in Python** — financial parsing, reconciliation, sampling, close-out gates, and Excel generation belong in `engine/`, never guessed by LLMs or client-side heuristics.
2. **Audit integrity & role separation** — never allow automated agents or MCP tools to bypass `reviewer`/`partner` approval gates, fabricate evidence, or overwrite CaseWare formulas.
3. **Zero runtime npm dependencies** — keep Node.js modules built solely on Node 22 standard library APIs.
4. **Cross-platform parity** — code must work cleanly on Windows, macOS, and Linux.
5. **Local-first privacy** — never add telemetry, outbound network calls, or cloud dependencies to core audit workflows.

## Contributor License Agreement (Dual Licensing)

Contributions submitted via pull request, patch, or any other means are welcome.

By submitting a contribution, you confirm that you have the right to submit it, and you grant **Branten Solutions (Pty) Ltd** a perpetual, worldwide, non-exclusive, royalty-free, irrevocable license to use, modify, distribute, and sublicense your contribution under both the **GNU Affero General Public License v3.0 (AGPLv3)** ([LICENSE](LICENSE)) and the **Branten Solutions Commercial License** ([COMMERCIAL-LICENSE.md](COMMERCIAL-LICENSE.md)). You retain copyright in your own contribution.

Questions about contributor licensing can be sent to [info@brantensolutions.co.za](mailto:info@brantensolutions.co.za).

## Pull Request Style

- Keep PRs focused and well-scoped.
- Describe the problem, the change, any schema/API impact, and exact test commands executed.
- Update `CHANGELOG.md` under `[Unreleased]` for user-visible changes.
