import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import net from "node:net";
import readline from "node:readline";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const MCP_SERVER = path.join(REPO_ROOT, "tools", "mcp-server.mjs");
const SERVER = path.join(REPO_ROOT, "server.mjs");
const FIXTURE_DIR = path.join(REPO_ROOT, "examples", "apex-widgets-fy2026");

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
      if (res.ok) return;
    } catch {
      /* retry */
    }
    await new Promise((r) => setTimeout(r, 150));
  }
  throw new Error(`Server timed out at ${baseUrl}`);
}

class McpClient {
  constructor(dataRoot) {
    this.nextId = 1;
    this.pending = new Map();
    this.stderr = "";
    this.proc = spawn(process.execPath, [MCP_SERVER, "--root", dataRoot], {
      cwd: REPO_ROOT,
      env: { ...process.env, EAF_DATA: dataRoot },
      stdio: ["pipe", "pipe", "pipe"],
    });
    this.proc.stderr.on("data", (d) => {
      this.stderr += d.toString();
    });
    const rl = readline.createInterface({ input: this.proc.stdout });
    rl.on("line", (line) => {
      if (!line.trim()) return;
      let msg;
      try {
        msg = JSON.parse(line);
      } catch {
        return;
      }
      if (msg.id !== undefined && this.pending.has(msg.id)) {
        const { resolve, reject } = this.pending.get(msg.id);
        this.pending.delete(msg.id);
        if (msg.error) reject(new Error(`MCP error ${msg.error.code}: ${msg.error.message}`));
        else resolve(msg.result);
      }
    });
  }

  request(method, params = {}) {
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`MCP timeout waiting for ${method} (stderr: ${this.stderr.slice(-300)})`));
      }, 30000);
      this.pending.set(id, {
        resolve: (v) => {
          clearTimeout(timer);
          resolve(v);
        },
        reject: (e) => {
          clearTimeout(timer);
          reject(e);
        },
      });
      this.proc.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", id, method, params })}\n`);
    });
  }

  async callTool(name, args = {}) {
    const res = await this.request("tools/call", { name, arguments: args });
    const txt = res?.content?.[0]?.text || "{}";
    let parsed;
    try {
      parsed = JSON.parse(txt);
    } catch {
      parsed = { raw: txt };
    }
    return { isError: Boolean(res?.isError), parsed, raw: res };
  }

  close() {
    try {
      this.proc.stdin.end();
      this.proc.kill("SIGTERM");
    } catch {
      /* ignore */
    }
  }
}

function parseCsvRows(filePath) {
  const lines = fs.readFileSync(filePath, "utf8").trim().split(/\r?\n/);
  const headers = lines[0].split(",");
  return lines.slice(1).map((line) => {
    const vals = line.split(",");
    const row = {};
    headers.forEach((h, i) => {
      row[h.trim()] = (vals[i] ?? "").trim();
    });
    return row;
  });
}

test("full E2E autonomous AI agent simulation via MCP stdio + human HTTP HITL approval", async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "eaf-mcp-e2e-"));
  const port = await getFreePort();
  const baseUrl = `http://127.0.0.1:${port}`;
  const serverProc = spawn(process.execPath, [SERVER], {
    cwd: REPO_ROOT,
    env: {
      ...process.env,
      EAF_DATA: tmp,
      EAF_PORT: String(port),
      EAF_HOST: "127.0.0.1",
    },
    stdio: ["ignore", "pipe", "pipe"],
  });
  const mcp = new McpClient(tmp);

  try {
    await waitForHealth(baseUrl);

    // 1. Initialize & verify MCP manifest counts (28 tools, 5 resources, 5 prompts)
    const init = await mcp.request("initialize", {
      protocolVersion: "2024-11-05",
      capabilities: {},
      clientInfo: { name: "eaf-e2e-agent", version: "1.0.0" },
    });
    assert.equal(init.serverInfo.name, "external-auditor-mcp");
    mcp.proc.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" })}\n`);

    const toolsList = await mcp.request("tools/list");
    assert.equal(toolsList.tools.length, 28, `expected 28 tools, got ${toolsList.tools.length}`);
    const resList = await mcp.request("resources/list");
    assert.equal(resList.resources.length, 5, `expected 5 resources, got ${resList.resources.length}`);
    const promptsList = await mcp.request("prompts/list");
    assert.equal(promptsList.prompts.length, 5, `expected 5 prompts, got ${promptsList.prompts.length}`);

    // 2. Start agent run
    const startRun = await mcp.callTool("start_agent_run", {
      agentName: "E2E-Test-Agent",
      model: "synthetic-qa",
      phase: "00_setup",
      summary: "Apex Widgets FY2026 autonomous audit simulation",
    });
    assert.equal(startRun.isError, false, JSON.stringify(startRun.parsed));
    const runId = startRun.parsed.run?.runId || startRun.parsed.runId;
    assert.ok(runId, `missing runId: ${JSON.stringify(startRun.parsed)}`);

    // 3. Create engagement
    const created = await mcp.callTool("create_engagement", {
      agentRunId: runId,
      clientName: "Apex Widgets Ltd",
      shortName: "ApexE2E",
      fy: "2026",
      yearEnd: "2026-12-31",
      framework: "IFRS for SMEs",
      currency: "USD",
      referenceScheme: "international",
    });
    assert.equal(created.isError, false, JSON.stringify(created.parsed));
    const engId = created.parsed.engagement?.id || created.parsed.id || created.parsed.engagementId;
    const folder = created.parsed.engagement?.folderName || created.parsed.folderName;
    assert.ok(engId && folder, `missing engagement id/folder: ${JSON.stringify(created.parsed)}`);

    // 4. Follow get_next_actions
    const next1 = await mcp.callTool("get_next_actions", { engagementId: engId, agentRunId: runId });
    assert.equal(next1.isError, false);
    assert.ok(Array.isArray(next1.parsed.nextActions) && next1.parsed.nextActions.length >= 1);

    // 5. Import TB, GL, PY
    for (const [kind, file, period] of [
      ["tb", "trial-balance.csv", "FY2026"],
      ["gl", "general-ledger.csv", "FY2026"],
      ["py", "prior-trial-balance.csv", "FY2025"],
    ]) {
      const imp = await mcp.callTool("import_dataset", {
        agentRunId: runId,
        engagementId: engId,
        kind,
        filePath: path.join(FIXTURE_DIR, file),
        period,
        currency: "USD",
        commit: true,
      });
      assert.equal(imp.isError, false, `import ${kind} failed: ${JSON.stringify(imp.parsed)}`);
    }

    // 6. Upload & index evidence
    const up = await mcp.callTool("upload_and_index_evidence", {
      agentRunId: runId,
      engagementId: engId,
      ref: "GL-802-invoice.txt",
      sourcePath: path.join(FIXTURE_DIR, "evidence", "GL-802-invoice.txt"),
      section: "OPEX",
      type: "Invoice",
    });
    assert.equal(up.isError, false, `evidence upload failed: ${JSON.stringify(up.parsed)}`);

    // 7. Reconcile TB-GL
    const rec = await mcp.callTool("reconcile_tb_gl", {
      agentRunId: runId,
      engagementId: engId,
      save: true,
    });
    assert.equal(rec.isError, false, `reconcile_tb_gl failed: ${JSON.stringify(rec.parsed)}`);

    // 7b. Materiality proposal rejects blank thresholds and non-numeric pct before creating a checkpoint
    const blankMat = await mcp.callTool("propose_materiality", {
      agentRunId: runId,
      engagementId: engId,
      om: "",
      pm: "",
      ct: "",
      createCheckpoint: false,
    });
    assert.equal(blankMat.isError, true, "blank materiality thresholds must be rejected");
    const pctMat = await mcp.callTool("propose_materiality", {
      agentRunId: runId,
      engagementId: engId,
      om: 15000,
      pm: 11250,
      ct: 750,
      pct: "not-a-number",
      createCheckpoint: false,
    });
    assert.equal(pctMat.isError, true, "non-numeric pct must be rejected");

    // 8. Propose materiality -> creates HITL checkpoint & mustPauseForHuman = true
    const matProp = await mcp.callTool("propose_materiality", {
      agentRunId: runId,
      engagementId: engId,
      om: 15000,
      pm: 11250,
      ct: 750,
      basis: "Profit before tax",
      benchmarkAmount: 149800,
      pct: 10,
      rationale: "10% of PBT for synthetic FY2026 audit",
    });
    assert.equal(matProp.isError, false, `propose_materiality failed: ${JSON.stringify(matProp.parsed)}`);
    const matCpId = matProp.parsed.checkpoint?.id || matProp.parsed.checkpointId;
    assert.ok(matCpId, `missing checkpoint id from propose_materiality: ${JSON.stringify(matProp.parsed)}`);
    const matEng = await mcp.callTool("get_engagement", { engagementId: engId, agentRunId: runId });
    assert.equal(matEng.isError, false, `get_engagement failed: ${JSON.stringify(matEng.parsed)}`);
    const matRec = matEng.parsed.engagement || matEng.parsed;
    assert.equal(matRec.materiality?.benchmark, "Profit before tax", "basis alias must map to materiality.benchmark");
    assert.equal(Number(matRec.materiality?.benchmarkAmount), 149800, "benchmarkAmount must persist");
    assert.equal(Number(matRec.materiality?.pct), 10, "pct must persist");

    const wfPaused = await mcp.callTool("get_workflow_status", { engagementId: engId, agentRunId: runId });
    assert.equal(wfPaused.parsed.mustPauseForHuman, true, "workflow must pause for pending materiality checkpoint");

    // 9. Verify MCP CANNOT self-approve partner/reviewer gates!
    const badRole = await mcp.callTool("update_planning", {
      agentRunId: runId,
      engagementId: engId,
      role: "partner",
      planning: { strategy: "Should be refused" },
    });
    assert.equal(badRole.isError, true, "MCP must refuse role: 'partner'");

    // 10. Human approves materiality checkpoint via HTTP API (role: "partner")
    const approveMat = await fetch(
      `${baseUrl}/api/engagements/${encodeURIComponent(engId)}/checkpoints/${encodeURIComponent(matCpId)}/decide`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-EAF-Confirm-Role": "true" },
        body: JSON.stringify({
          decision: "approved",
          role: "partner",
          actor: "Human Partner",
          approvalSource: "Partner inbox approval",
          note: "Approved OM $15,000.",
          confirmed: true,
        }),
      },
    );
    assert.equal(approveMat.status, 200, `human materiality approval failed: ${await approveMat.text()}`);

    // 11. Select deterministic sample on Apex opex (8 items = $63,200; n=2, start=2 -> GL-802 & GL-806 = $16,900)
    const glRows = parseCsvRows(path.join(FIXTURE_DIR, "general-ledger.csv"));
    const opexPop = glRows
      .filter((r) => r.accountCode === "6200")
      .map((r) => ({
        reference: r.reference,
        date: r.date,
        description: r.description,
        amount: Number(r.debit),
      }));
    const sampleRes = await mcp.callTool("select_sample", {
      agentRunId: runId,
      engagementId: engId,
      section: "OPEX",
      approvedMethod: "systematic_count",
      population: opexPop,
      size: 2,
      start: 2,
      save: true,
    });
    assert.equal(sampleRes.isError, false, `select_sample failed: ${JSON.stringify(sampleRes.parsed)}`);
    const selectedRefs = (sampleRes.parsed.selected || []).map((r) => r.reference || r.ref);
    assert.deepEqual(selectedRefs, ["GL-802", "GL-806"]);
    const selectedTotal = (sampleRes.parsed.selected || []).reduce((s, r) => s + Number(r.amount || 0), 0);
    assert.equal(selectedTotal, 16900);

    // 12. Evaluate area calculator & log exception for GL-806 missing GRN
    const calcRes = await mcp.callTool("evaluate_area_calculator", {
      agentRunId: runId,
      engagementId: engId,
      scheduleRef: "A04.01",
      payload: {
        rows: [
          { class: "Plant & Machinery", opening: "360000", additions: "60000", disposals: "0", closing: "420000", tbBalance: "420000" },
        ],
      },
    });
    assert.equal(calcRes.isError, false, `evaluate_area_calculator failed: ${JSON.stringify(calcRes.parsed)}`);

    // 13. Export & verify Excel working paper
    const expRes = await mcp.callTool("export_and_verify_workbook", {
      agentRunId: runId,
      engagementId: engId,
      kind: "wp-xlsx",
      section: "OPEX",
    });
    assert.equal(expRes.isError, false, `export_and_verify_workbook failed: ${JSON.stringify(expRes.parsed)}`);

    // 14. Complete agent run & verify agent telemetry persisted via HTTP API
    const doneRun = await mcp.callTool("complete_agent_run", {
      agentRunId: runId,
      status: "completed",
      phase: "06_substantive_testing",
      summary: "E2E simulation finished cleanly.",
    });
    assert.equal(doneRun.isError, false);

    const runHttp = await fetch(`${baseUrl}/api/agent/runs/${encodeURIComponent(runId)}`);
    assert.equal(runHttp.status, 200);
    const runJson = await runHttp.json();
    assert.equal(runJson.run?.status, "completed");
    assert.ok((runJson.run?.eventCount || 0) >= 5, `expected >=5 logged agent events, got ${JSON.stringify(runJson.run)}`);

    // 15. Close-out readiness returns structured blockers (not yet signed off/sealed)
    const readiness = await mcp.callTool("get_closeout_readiness", { engagementId: engId, agentRunId: runId });
    assert.equal(readiness.isError, false);
    assert.equal(readiness.parsed.ready, false);
  } finally {
    mcp.close();
    serverProc.kill("SIGTERM");
    await new Promise((r) => serverProc.once("exit", r));
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
