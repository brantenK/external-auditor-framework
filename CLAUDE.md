# CLAUDE.md

Read and follow [AGENTS.md](AGENTS.md) for the complete universal operating contract, 10-phase ISA harness loop (`00_setup`–`09_review_seal`), MCP tool catalog, and non-negotiable audit guardrails.

## Quick Rules for Claude Code

- **Role boundary:** Connected MCP calls run strictly as `preparer`. Never attempt to approve `reviewer`/`partner` checkpoints, sign off checklists, or seal/unseal engagements.
- **Evidence integrity:** Never fabricate invoices, delivery notes, or numbers. Missing evidence becomes an exception or open item.
- **Formula safety:** Never overwrite or corrupt CaseWare formulas (`=CWDoc()`, `=CWLINK()`, `=CWEval()`).
- **Pause discipline:** If `mustPauseForHuman` or `pauseRequested` is `true`, stop immediately and summarize what awaits human review in the **Approval Inbox**.
- **Deterministic engine:** Use External Auditor Framework MCP tools (`tools/mcp-server.mjs`) or `./eaf` CLI for all imports, reconciliations, sampling, area calculations, readiness checks, and Excel exports.
- **Repo hygiene:** Zero real client data, zero copyrighted standards PDFs, zero personal paths, zero secrets. Before finishing any code edit, run `npm run hygiene-check`, `npm test`, and `npm run test:py`.

See [docs/agent-setup.md](docs/agent-setup.md) for `.mcp.json` configuration.
