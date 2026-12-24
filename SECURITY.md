# Security Policy

## Threat Model & Architecture

External Auditor Framework is designed for **local-first, single-machine** handling of sensitive financial and audit engagement data:

- **Loopback-only binding**: `server.mjs` listens strictly on `127.0.0.1` (default port `4175`) and is **not** intended to be exposed directly to the public internet or untrusted LANs without an authenticating reverse proxy and explicit security hardening.
- **Local storage**: Engagement files, working papers, evidence, `audit.log`, and optional Bring-Your-Own standards PDFs reside exclusively inside `<dataRoot>/` on your local filesystem. External Auditor Framework contains no telemetry or cloud sync services.
- **Atomic writes & locking**: Mutating operations acquire cross-platform file locks (`msvcrt` on Windows, `fcntl.flock` on POSIX) and use optimistic concurrency revisions to prevent lost updates.
- **Formula safety**: Tabular imports reject Excel formula cells where raw values are required, and CaseWare links (`=CWDoc()`, `=CWLINK()`, `=CWEval()`) are preserved without destructive rewriting.
- **AI Agent Isolation (MCP)**: The built-in MCP server (`tools/mcp-server.mjs`) enforces the `preparer` role strictly. Agents connected via stdio or `POST /mcp` **cannot** execute `reviewer` or `partner` approvals, clear partner-level review notes, or seal/unseal engagements. Every agent action is logged to `agent-events.ndjson` and `audit.log`.
- **Optional signed receipts**: Installing `cryptography>=44.0.0` with `python -m pip install "cryptography>=44.0.0"` enables cryptographic verification of approval receipts (a source checkout may also use `pip install ".[receipts]"`).

## Recommended Hardening for Firms

- Download releases only from the official repository (<https://github.com/brantenK/external-auditor-framework/releases/latest>) and verify `external-auditor-framework.zip` against the published `SHA256SUMS.txt` before extracting. Do not extract or run the archive if the SHA-256 checksum does not match.
- Store `<dataRoot>` on an encrypted disk volume (BitLocker, FileVault, or LUKS).
- Restrict OS user permissions on `<dataRoot>` so only authorized engagement team members can access client folders.
- Do not forward port `4175` publicly. If remote access is ever required, place it behind an authenticated VPN or zero-trust tunnel.
- Never commit `workspace.json`, `data/`, or real client evidence to source control (enforced by `.gitignore` and `tools/hygiene-check.mjs`).
- Review AI agent checkpoint proposals carefully before clicking **Approve** or **Approve with Changes** in the Approval Inbox.

## Reporting a Vulnerability

If you discover a security vulnerability (path traversal, CSRF/origin bypass, lock bypass, role-escalation in MCP, unsafe Excel formula handling, or accidental data exposure):

1. **Do not** open a public GitHub issue with exploit details or sensitive data.
2. Contact the maintainers privately through the repository's **Security Advisories** (private vulnerability reporting) channel.
3. Include:
   - Affected version and OS / Node / Python versions
   - Clear reproduction steps or proof-of-concept using synthetic data only
   - Expected vs. actual behavior and estimated impact

We aim to acknowledge reports promptly, validate fixes with regression tests, and publish security advisories once a patch is available.

## Supported Versions

| Version | Supported |
| ------- | --------- |
| `1.0.x` | Yes       |
