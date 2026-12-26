import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import net from "node:net";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const SERVER = path.join(REPO_ROOT, "server.mjs");
const MCP_SERVER = path.join(REPO_ROOT, "tools", "mcp-server.mjs");

function getFreePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.listen(0, "127.0.0.1", () => {
      const addr = srv.address();
      srv.close(() => resolve(addr.port));
    });
    srv.on("error", reject);
  });
}

async function waitForHealth(baseUrl, timeoutMs = 15000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(`${baseUrl}/api/health`);
      if (res.ok) return await res.json();
    } catch {
      /* retrying */
    }
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error(`Server did not become healthy at ${baseUrl}`);
}

async function jsonReq(baseUrl, route, opts = {}) {
  const res = await fetch(`${baseUrl}${route}`, {
    ...opts,
    headers: {
      ...(opts.body && typeof opts.body === "string" ? { "Content-Type": "application/json" } : {}),
      ...(opts.headers || {}),
    },
  });
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {
    json = { raw: text };
  }
  return { status: res.status, headers: res.headers, json };
}

class McpClient {
  constructor(env) {
    this.proc = spawn(process.execPath, [MCP_SERVER], {
      cwd: REPO_ROOT,
      env,
      stdio: ["pipe", "pipe", "pipe"],
    });
    this.nextId = 1;
    this.pending = new Map();
    this.buf = "";
    this.proc.stdout.on("data", (chunk) => {
      this.buf += chunk.toString("utf8");
      for (;;) {
        const idx = this.buf.indexOf("\n");
        if (idx < 0) break;
        const line = this.buf.slice(0, idx).trim();
        this.buf = this.buf.slice(idx + 1);
        if (!line) continue;
        let msg;
        try {
          msg = JSON.parse(line);
        } catch {
          continue;
        }
        if (msg.id != null && this.pending.has(msg.id)) {
          const { resolve, reject } = this.pending.get(msg.id);
          this.pending.delete(msg.id);
          if (msg.error) reject(new Error(msg.error.message || JSON.stringify(msg.error)));
          else resolve(msg.result);
        }
      }
    });
  }

  request(method, params = {}) {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
      this.proc.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", id, method, params })}\n`);
    });
  }

  async callTool(name, args = {}) {
    const res = await this.request("tools/call", { name, arguments: args });
    const text = res?.content?.[0]?.text || "";
    let parsed = null;
    try {
      parsed = JSON.parse(text);
    } catch {
      parsed = { raw: text };
    }
    return { isError: Boolean(res?.isError), parsed };
  }

  close() {
    try {
      this.proc.kill();
    } catch {
      /* ignore */
    }
  }
}

test("POST /api/engagements/:id/rollforward and MCP rollforward_engagement end-to-end", async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "eaf-rf-node-"));
  const port = await getFreePort();
  const baseUrl = `http://127.0.0.1:${port}`;
  const env = {
    ...process.env,
    EAF_DATA: tmp,
    EAF_PORT: String(port),
    EAF_HOST: "127.0.0.1",
  };
  const server = spawn(process.execPath, [SERVER], { cwd: REPO_ROOT, env, stdio: "pipe" });
  const mcp = new McpClient(env);

  try {
    await waitForHealth(baseUrl);

    // 1. Create FY2026 engagement via HTTP API
    const createRes = await jsonReq(baseUrl, "/api/engagements", {
      method: "POST",
      body: JSON.stringify({
        clientName: "Karoo Widgets (Pty) Ltd",
        shortName: "KarooRoll",
        fy: "2026",
        yearEnd: "2026-02-28",
        framework: "IFRS for SMEs",
        referenceScheme: "caseware",
      }),
    });
    assert.equal(createRes.status, 201, JSON.stringify(createRes.json));
    const fy26 = createRes.json.engagement;
    assert.ok(fy26.id);

    // 2. Initialize MCP & import a balanced TB into FY2026
    await mcp.request("initialize", {
      protocolVersion: "2024-11-05",
      capabilities: {},
      clientInfo: { name: "eaf-rf-test", version: "1.0.0" },
    });
    mcp.proc.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" })}\n`);

    const tbPath = path.join(tmp, "tb-2026.csv");
    fs.writeFileSync(
      tbPath,
      "Account Code,Account Name,Debit,Credit\n1000,Bank,500000,0\n2000,Payables,0,200000\n3000,Equity,0,300000\n",
      "utf8",
    );
    const imp = await mcp.callTool("import_dataset", {
      engagementId: fy26.id,
      filePath: tbPath,
      kind: "tb",
      period: "FY2026",
      commit: true,
    });
    assert.equal(imp.isError, false, JSON.stringify(imp.parsed));

    // 3. Reject cross-site Origin (403) and wrong Content-Type (415) on rollforward
    const badOrigin = await jsonReq(baseUrl, `/api/engagements/${encodeURIComponent(fy26.id)}/rollforward`, {
      method: "POST",
      headers: { Origin: "https://evil.example" },
      body: JSON.stringify({ newFy: "2027" }),
    });
    assert.equal(badOrigin.status, 403);

    const badCt = await fetch(`${baseUrl}/api/engagements/${encodeURIComponent(fy26.id)}/rollforward`, {
      method: "POST",
      headers: { "Content-Type": "text/plain" },
      body: "not-json",
    });
    assert.equal(badCt.status, 415);

    // 4. Roll forward FY2026 -> FY2027 via HTTP API
    const rfHttp = await jsonReq(baseUrl, `/api/engagements/${encodeURIComponent(fy26.id)}/rollforward`, {
      method: "POST",
      body: JSON.stringify({ newFy: "2027" }),
    });
    assert.equal(rfHttp.status, 201, JSON.stringify(rfHttp.json));
    assert.equal(rfHttp.json.ok, true);
    assert.equal(rfHttp.json.fy, "2027");
    assert.equal(rfHttp.json.yearEnd, "2027-02-28");
    assert.equal(rfHttp.json.pyRowCount, 3);
    assert.ok(rfHttp.json.id);
    assert.ok(rfHttp.json.folder);

    // 5. Duplicate rollforward into same folder returns 409 ECONFLICT
    const dupHttp = await jsonReq(baseUrl, `/api/engagements/${encodeURIComponent(fy26.id)}/rollforward`, {
      method: "POST",
      body: JSON.stringify({ newFy: "2027" }),
    });
    assert.equal(dupHttp.status, 409);

    // 6. Roll forward FY2027 -> FY2028 via MCP rollforward_engagement tool
    const rfMcp = await mcp.callTool("rollforward_engagement", {
      engagementId: rfHttp.json.id,
      newFy: "2028",
      newYearEnd: "2028-02-29",
    });
    assert.equal(rfMcp.isError, false, JSON.stringify(rfMcp.parsed));
    assert.equal(rfMcp.parsed.fy, "2028");
    assert.equal(rfMcp.parsed.yearEnd, "2028-02-29");
    assert.ok(rfMcp.parsed.id);
    assert.ok(rfMcp.parsed.folder);
    assert.equal(rfMcp.parsed.engagement?.rolledForwardFrom?.fy, "2027");
  } finally {
    mcp.close();
    try {
      server.kill();
    } catch {
      /* ignore */
    }
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
