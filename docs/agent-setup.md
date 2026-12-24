# AI Agent Setup Guide — Installation and MCP

This guide covers two steps: **agent-assisted installation** of External Auditor Framework, then **connecting your coding agent to its built-in MCP server** once the app is installed and running.

---

## 1. Agent-assisted installation

External Auditor Framework can be installed by any **terminal-capable coding agent** — OpenAI Codex, Claude Code, Cursor, OpenCode, Google Antigravity, Gemini CLI, or similar. The agent needs to run local shell commands on your computer.

- **Chat-only AI assistants cannot install it.** Use the manual steps in the [README](../README.md#manual-download-no-git-required) instead.
- Your agent **may ask for permission before installing system prerequisites** such as Node.js or Python. Approve only what you are comfortable installing.

Open your coding agent in an empty folder and paste the **Install with your AI agent** prompt from the README:

> **[Install with your AI agent →](../README.md#install-with-your-ai-agent)**

That prompt is the single source of truth for installation. In order, it asks the agent to:

1. Download `external-auditor-framework.zip` and `SHA256SUMS.txt` from the permanent `releases/latest/download/...` URLs into the current folder.
2. Verify the ZIP's SHA-256 checksum against `SHA256SUMS.txt` **before** extracting, and stop if it does not match.
3. Extract the archive and enter the extracted `external-auditor-framework` folder.
4. Check for Node.js 22+ and Python 3.11+, asking your permission before installing missing system prerequisites.
5. Install `requirements.txt`, run `npm run demo` (creates the local data root and loads the fictional demo), run `npm run doctor`, start the app, and report the local URL (normally `http://127.0.0.1:4175`).
6. Stay inside that folder, use only the fictional Apex Widgets demo, and never access or upload client files.

Prefer to install it yourself? Follow the [Manual download](../README.md#manual-download-no-git-required) path in the README (prerequisites, checksum verification, extraction, `python -m pip install -r requirements.txt`, and launchers).

> Connection via MCP happens **after** installation succeeds and `npm run doctor` passes (run it after `npm run demo` has created the local data root). Continue with the sections below from your External Auditor Framework folder (the extracted `external-auditor-framework` folder or your Git clone).

---

## 2. MCP connection (after installation)

External Auditor Framework includes a zero-dependency **Model Context Protocol (MCP)** JSON-RPC 2.0 server (`tools/mcp-server.mjs`) supporting both:

- **stdio transport:** `node ./tools/mcp-server.mjs` (best for desktop coding agents)
- **HTTP transport:** `POST http://127.0.0.1:4175/mcp` (when `server.mjs` is running)

All MCP tool calls execute strictly under the **`preparer`** role and stream live telemetry into the External Auditor Framework **Agent Live** UI via SSE (`/api/events`). Human reviewers approve or reject gated proposals from the **Approval Inbox**.

Before connecting an agent, make sure:

1. External Auditor Framework is installed via the [agent-assisted prompt](../README.md#install-with-your-ai-agent) or the [manual download](../README.md#manual-download-no-git-required), with Node.js `>= 22`, Python `>= 3.11`, and `openpyxl` installed from `requirements.txt`.
2. From the External Auditor Framework folder, `npm run demo` has been run once to create the local data root and load the synthetic demo workspace.
3. `npm run doctor` passes (run it after `npm run demo`; on a brand-new folder the doctor check reports the data root as missing until the demo creates it).

> The paths in the configurations below (`./tools/mcp-server.mjs` and `./data`) are relative to the External Auditor Framework folder. Replace `./data` with your preferred local `<dataRoot>` path if you store engagements outside that folder.

---

## Claude Code

Copy [`.mcp.json.example`](../.mcp.json.example) to `.mcp.json` in the External Auditor Framework folder (or add the server to your Claude Code MCP config):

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

Claude Code automatically reads `CLAUDE.md` and `AGENTS.md`, which are included in both the repository and the release ZIP. Start with prompt `run-planning-phase` or ask Claude to inspect `eaf://engagements`.

---

## OpenAI Codex

Add the following server block to your Codex configuration (`~/.codex/config.toml` or project config):

```toml
[mcp_servers.external-auditor-framework]
command = "node"
args = ["./tools/mcp-server.mjs"]

[mcp_servers.external-auditor-framework.env]
EAF_DATA = "./data"
```

Codex reads `AGENTS.md` automatically from the project root.

---

## Google Antigravity

Add `external-auditor-framework` to your Antigravity MCP server configuration:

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

Direct the agent to follow `AGENTS.md` and pass the `agentRunId` returned by `start_agent_run` on every tool call so the live telemetry bar stays updated.

---

## Gemini CLI

Add `external-auditor-framework` to `.gemini/settings.json` (project or global):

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

---

## Cursor

Add `external-auditor-framework` to `.cursor/mcp.json`:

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

---

## Using HTTP Transport Instead of stdio

When the local External Auditor Framework web server is running (`npm start`), clients that support HTTP MCP can send JSON-RPC 2.0 requests directly to:

```text
POST http://127.0.0.1:4175/mcp
Content-Type: application/json
```

Keep the web server open in a browser tab at `http://127.0.0.1:4175` to watch the **10-phase ISA stepper**, **Activity & Diff Stream**, **Pause / Resume** controls, and **Approval Inbox** update in real time.

---

## Recommended First Run (Synthetic Demo)

1. From the External Auditor Framework folder, run `npm run demo` to load fictional **Apex Widgets Ltd — FY2026**.
2. Start the server (`npm start`) and open `http://127.0.0.1:4175` → **Agent Live**.
3. Prompt your connected agent:
   > "Call `start_agent_run`, inspect `get_workflow_status` and `get_next_actions` for `Apex Widgets Ltd FY2026`, propose materiality, and pause at the human approval checkpoint."
4. Approve the materiality proposal in the **Approval Inbox** (using the **Reviewer** or **Partner** role switcher) and let the agent resume.
