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

    // 1. Initialize & verify MCP manifest counts (29 tools, 5 resources, 5 prompts)
    const init = await mcp.request("initialize", {
      protocolVersion: "2024-11-05",
      capabilities: {},
      clientInfo: { name: "eaf-e2e-agent", version: "1.0.0" },
    });
    assert.equal(init.serverInfo.name, "external-auditor-mcp");
    mcp.proc.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" })}\n`);

    const toolsList = await mcp.request("tools/list");
    assert.equal(toolsList.tools.length, 29, `expected 29 tools, got ${toolsList.tools.length}`);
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

    async function currentRev() {
      const engRes = await mcp.callTool("get_engagement", { engagementId: engId, agentRunId: runId });
      assert.equal(engRes.isError, false, `get_engagement failed: ${JSON.stringify(engRes.parsed)}`);
      return (engRes.parsed.engagement || engRes.parsed).revision;
    }

    // 7. Reconcile TB-GL
    const rec = await mcp.callTool("reconcile_tb_gl", {
      agentRunId: runId,
      engagementId: engId,
      expectedRev: await currentRev(),
      save: true,
    });
    assert.equal(rec.isError, false, `reconcile_tb_gl failed: ${JSON.stringify(rec.parsed)}`);

    // 7b. Materiality proposal rejects blank thresholds and non-numeric pct before creating a checkpoint
    const revBeforeMat = await currentRev();
    const blankMat = await mcp.callTool("propose_materiality", {
      agentRunId: runId,
      engagementId: engId,
      expectedRev: revBeforeMat,
      om: "",
      pm: "",
      ct: "",
      createCheckpoint: false,
    });
    assert.equal(blankMat.isError, true, "blank materiality thresholds must be rejected");
    const pctMat = await mcp.callTool("propose_materiality", {
      agentRunId: runId,
      engagementId: engId,
      expectedRev: revBeforeMat,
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
      expectedRev: await currentRev(),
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
      expectedRev: await currentRev(),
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


test("MCP guardrails enforce expectedRev optimistic concurrency, pauseRequested, and pending human checkpoints", async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "eaf-mcp-guardrails-"));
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
    await mcp.request("initialize", {
      protocolVersion: "2024-11-05",
      capabilities: {},
      clientInfo: { name: "eaf-guardrail-test", version: "1.0.0" },
    });
    mcp.proc.stdin.write(`${JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" })}\n`);

    const startRun = await mcp.callTool("start_agent_run", {
      agentName: "Guardrail-Test-Agent",
      phase: "00_setup",
    });
    assert.equal(startRun.isError, false);
    const runId = startRun.parsed.run?.runId || startRun.parsed.runId;

    const created = await mcp.callTool("create_engagement", {
      agentRunId: runId,
      clientName: "Guardrail Corp",
      shortName: "Guardrail",
      fy: "2026",
      yearEnd: "2026-12-31",
      currency: "USD",
    });
    assert.equal(created.isError, false);
    const engId = created.parsed.engagement?.id || created.parsed.id;

    for (const [kind, file] of [
      ["tb", "trial-balance.csv"],
      ["gl", "general-ledger.csv"],
    ]) {
      const imp = await mcp.callTool("import_dataset", {
        agentRunId: runId,
        engagementId: engId,
        kind,
        filePath: path.join(FIXTURE_DIR, file),
        period: "FY2026",
        currency: "USD",
        commit: true,
      });
      assert.equal(imp.isError, false, `import ${kind} failed: ${JSON.stringify(imp.parsed)}`);
    }

    async function currentRev() {
      const res = await mcp.callTool("get_engagement", { engagementId: engId, agentRunId: runId });
      assert.equal(res.isError, false);
      return (res.parsed.engagement || res.parsed).revision;
    }

    const glRows = parseCsvRows(path.join(FIXTURE_DIR, "general-ledger.csv"));
    const opexPop = glRows
      .filter((r) => r.accountCode === "6200")
      .map((r) => ({ reference: r.reference, date: r.date, description: r.description, amount: Number(r.debit) }));

    // ---- A. Optimistic concurrency: missing expectedRev rejected ----
    const noRevPlan = await mcp.callTool("update_planning", {
      agentRunId: runId,
      engagementId: engId,
      planning: { strategy: "Missing rev" },
    });
    assert.equal(noRevPlan.isError, true);
    assert.equal(noRevPlan.parsed.code, "EREVREQUIRED");

    const noRevRecon = await mcp.callTool("reconcile_tb_gl", {
      agentRunId: runId,
      engagementId: engId,
      save: true,
    });
    assert.equal(noRevRecon.isError, true);
    assert.equal(noRevRecon.parsed.code, "EREVREQUIRED");

    const noRevSample = await mcp.callTool("select_sample", {
      agentRunId: runId,
      engagementId: engId,
      section: "OPEX",
      population: opexPop,
      size: 2,
      start: 2,
      save: true,
    });
    assert.equal(noRevSample.isError, true);
    assert.equal(noRevSample.parsed.code, "EREVREQUIRED");

    // Read-only previews (save: false) work without expectedRev
    const previewRecon = await mcp.callTool("reconcile_tb_gl", {
      agentRunId: runId,
      engagementId: engId,
      save: false,
    });
    assert.equal(previewRecon.isError, false, `preview reconcile failed: ${JSON.stringify(previewRecon.parsed)}`);

    // ---- A. Optimistic concurrency: stale expectedRev rejected with EREV ----
    const staleRev = "rev-stale-000000";
    for (const [tool, args] of [
      ["update_planning", { agentRunId: runId, engagementId: engId, expectedRev: staleRev, planning: { strategy: "Stale" } }],
      ["reconcile_tb_gl", { agentRunId: runId, engagementId: engId, expectedRev: staleRev, save: true }],
      ["select_sample", { agentRunId: runId, engagementId: engId, expectedRev: staleRev, section: "OPEX", population: opexPop, size: 2, start: 2, save: true }],
      ["propose_journal", { agentRunId: runId, engagementId: engId, expectedRev: staleRev, type: "AUD", drAccount: "6200", crAccount: "2100", amount: 100, description: "Stale journal" }],
      ["manage_exception", { agentRunId: runId, engagementId: engId, expectedRev: staleRev, action: "raise", section: "OPEX", expected: "100", actual: "0", variance: "100" }],
    ]) {
      const res = await mcp.callTool(tool, args);
      assert.equal(res.isError, true, `${tool} must reject stale expectedRev`);
      assert.equal(res.parsed.code, "EREV", `${tool} should return EREV, got: ${JSON.stringify(res.parsed)}`);
    }

    // Valid expectedRev succeeds
    const okPlan = await mcp.callTool("update_planning", {
      agentRunId: runId,
      engagementId: engId,
      expectedRev: await currentRev(),
      planning: { strategy: "Fresh revision strategy" },
    });
    assert.equal(okPlan.isError, false, `update_planning with fresh rev failed: ${JSON.stringify(okPlan.parsed)}`);

    // ---- B1. Pause enforcement (pauseRequested: true) ----
    const pauseHttp = await fetch(`${baseUrl}/api/agent/runs/${encodeURIComponent(runId)}/pause`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ by: "Reviewer", reason: "Hold for review" }),
    });
    assert.equal(pauseHttp.status, 200);

    const blockedWhilePaused = await mcp.callTool("update_planning", {
      agentRunId: runId,
      engagementId: engId,
      expectedRev: await currentRev(),
      planning: { strategy: "Should be blocked while paused" },
    });
    assert.equal(blockedWhilePaused.isError, true);
    assert.equal(blockedWhilePaused.parsed.code, "EPAUSED");
    assert.equal(blockedWhilePaused.parsed.pauseRequested, true);

    // Read-only & coordination tools remain allowed while paused
    const wfWhilePaused = await mcp.callTool("get_workflow_status", { engagementId: engId, agentRunId: runId });
    assert.equal(wfWhilePaused.isError, false);
    assert.equal(wfWhilePaused.parsed.pauseRequested, true);

    const logWhilePaused = await mcp.callTool("log_agent_step", {
      agentRunId: runId,
      engagementId: engId,
      phase: "02_planning_materiality",
      summary: "Paused as requested.",
    });
    assert.equal(logWhilePaused.isError, false);

    // Resume agent run -> mutations succeed again
    const resumeHttp = await fetch(`${baseUrl}/api/agent/runs/${encodeURIComponent(runId)}/resume`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ by: "Reviewer", reason: "Continue" }),
    });
    assert.equal(resumeHttp.status, 200);

    const afterResume = await mcp.callTool("update_planning", {
      agentRunId: runId,
      engagementId: engId,
      expectedRev: await currentRev(),
      planning: { strategy: "Resumed strategy" },
    });
    assert.equal(afterResume.isError, false, `update_planning after resume failed: ${JSON.stringify(afterResume.parsed)}`);

    // ---- B2. Pending human checkpoint enforcement (mustPauseForHuman: true) ----
    const cpReq = await mcp.callTool("request_human_approval", {
      agentRunId: runId,
      engagementId: engId,
      type: "materiality_proposal",
      phase: "02_planning_materiality",
      title: "Approve Materiality",
      summary: "Propose OM $15,000",
      proposal: { om: 15000, pm: 11250, ct: 750, benchmark: "Profit before tax", benchmarkAmount: 149800, pct: 10 },
    });
    assert.equal(cpReq.isError, false, `request_human_approval failed: ${JSON.stringify(cpReq.parsed)}`);
    const cpId = cpReq.parsed.checkpoint?.id;
    assert.ok(cpId);

    const blockedByCp = await mcp.callTool("update_planning", {
      agentRunId: runId,
      engagementId: engId,
      expectedRev: await currentRev(),
      planning: { strategy: "Should be blocked by pending checkpoint" },
    });
    assert.equal(blockedByCp.isError, true);
    assert.equal(blockedByCp.parsed.code, "ECHECKPOINT_PENDING");
    assert.equal(blockedByCp.parsed.mustPauseForHuman, true);

    const blockedReconByCp = await mcp.callTool("reconcile_tb_gl", {
      agentRunId: runId,
      engagementId: engId,
      expectedRev: await currentRev(),
      save: true,
    });
    assert.equal(blockedReconByCp.isError, true);
    assert.equal(blockedReconByCp.parsed.code, "ECHECKPOINT_PENDING");

    // Read-only & coordination tools remain allowed while checkpoint is pending
    const cpStatus = await mcp.callTool("get_checkpoint_status", { engagementId: engId, checkpointId: cpId, agentRunId: runId });
    assert.equal(cpStatus.isError, false);
    const excList = await mcp.callTool("manage_exception", { engagementId: engId, action: "list", agentRunId: runId });
    assert.equal(excList.isError, false);

    // Human decides the checkpoint -> mutations succeed again
    const decideHttp = await fetch(
      `${baseUrl}/api/engagements/${encodeURIComponent(engId)}/checkpoints/${encodeURIComponent(cpId)}/decide`,
      {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-EAF-Confirm-Role": "true" },
        body: JSON.stringify({
          decision: "approved",
          role: "partner",
          actor: "Human Partner",
          approvalSource: "Partner inbox approval",
          confirmed: true,
        }),
      },
    );
    assert.equal(decideHttp.status, 200, `decide failed: ${await decideHttp.text()}`);

    const afterDecide = await mcp.callTool("update_planning", {
      agentRunId: runId,
      engagementId: engId,
      expectedRev: await currentRev(),
      planning: { strategy: "Unlocked after human sign-off" },
    });
    assert.equal(afterDecide.isError, false, `update_planning after decide failed: ${JSON.stringify(afterDecide.parsed)}`);
  } finally {
    mcp.close();
    serverProc.kill("SIGTERM");
    await new Promise((r) => serverProc.once("exit", r));
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("MCP v1.1.1 fixes: FY2026 normalization, age-analysis subledger, propose_journal, and pure-MCP closeout to seal", async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "eaf-mcp-v111-"));
  const port = await getFreePort();
  const baseUrl = `http://127.0.0.1:${port}`;
  const serverProc = spawn(process.execPath, [SERVER], {
    cwd: REPO_ROOT,
    env: { ...process.env, EAF_DATA: tmp, EAF_PORT: String(port), EAF_NO_BROWSER: "1" },
    stdio: ["ignore", "pipe", "pipe"],
  });
  const mcp = new McpClient(tmp);
  try {
    await waitForHealth(baseUrl);
    await mcp.request("initialize", { protocolVersion: "2024-11-05", clientInfo: { name: "v111-test", version: "1.1.1" } });

    const currentRev = async (engId) => {
      const r = await mcp.callTool("get_engagement", { engagementId: engId });
      assert.equal(r.isError, false);
      return r.parsed.revision;
    };

    // Fix 4: create_engagement accepts "FY2026" and normalizes to "2026"
    const created = await mcp.callTool("create_engagement", {
      clientName: "Seal Ready Corp",
      shortName: "SealReady",
      fy: "FY2026",
      yearEnd: "2026-12-31",
      framework: "IFRS for SMEs",
      referenceScheme: "caseware",
      reviewer: "Jane Reviewer",
    });
    assert.equal(created.isError, false, "create_engagement(FY2026) failed: " + JSON.stringify(created.parsed));
    assert.equal(created.parsed.fy, "2026");
    const engId = created.parsed.id;

    // Import TB + GL
    const tbFile = path.join(tmp, "tb.csv");
    fs.writeFileSync(tbFile, "accountCode,accountName,debit,credit\n1200,Trade Receivables,10000.00,0.00\n4000,Revenue,0.00,10000.00\n");
    const glFile = path.join(tmp, "gl.csv");
    fs.writeFileSync(
      glFile,
      "accountCode,accountName,date,reference,description,debit,credit\n" +
      "1200,Trade Receivables,2026-06-30,INV-1,Sale,10000.00,0.00\n" +
      "4000,Revenue,2026-06-30,INV-1,Sale,0.00,10000.00\n",
    );
    const tbImp = await mcp.callTool("import_dataset", {
      engagementId: engId, kind: "tb", filePath: tbFile, period: "FY2026", currency: "USD", commit: true, expectedRev: await currentRev(engId),
    });
    assert.equal(tbImp.isError, false, "tb import failed: " + JSON.stringify(tbImp.parsed));
    const glImp = await mcp.callTool("import_dataset", {
      engagementId: engId, kind: "gl", filePath: glFile, period: "FY2026", currency: "USD", commit: true, expectedRev: await currentRev(engId),
    });
    assert.equal(glImp.isError, false, "gl import failed: " + JSON.stringify(glImp.parsed));

    // Fix 3: import_dataset(kind="subledger") accepts customer & supplier age-analysis CSVs for same FY2026
    const custAgeFile = path.join(REPO_ROOT, "examples", "apex-widgets-full-fy2026", "customer-age-analysis.csv");
    const suppAgeFile = path.join(REPO_ROOT, "examples", "apex-widgets-full-fy2026", "supplier-age-analysis.csv");
    const custImp = await mcp.callTool("import_dataset", {
      engagementId: engId, kind: "subledger", filePath: custAgeFile, period: "FY2026", currency: "USD", commit: true, expectedRev: await currentRev(engId),
    });
    assert.equal(custImp.isError, false, "customer age analysis failed: " + JSON.stringify(custImp.parsed));
    assert.equal(custImp.parsed.rowCount, 18);

    const suppImp = await mcp.callTool("import_dataset", {
      engagementId: engId, kind: "subledger", filePath: suppAgeFile, period: "FY2026", currency: "USD", commit: true, expectedRev: await currentRev(engId),
    });
    assert.equal(suppImp.isError, false, "supplier age analysis failed: " + JSON.stringify(suppImp.parsed));
    assert.equal(suppImp.parsed.rowCount, 14);

    // Upload & index evidence file
    const evFile = path.join(tmp, "ar-confirm.txt");
    fs.writeFileSync(evFile, "AR confirmation evidence for Seal Ready Corp FY2026");
    const evUp = await mcp.callTool("upload_and_index_evidence", {
      engagementId: engId, ref: "ar-confirm.txt", sourcePath: evFile, section: "430", type: "Confirmation", description: "AR confirmation", expectedRev: await currentRev(engId),
    });
    assert.equal(evUp.isError, false, "evidence upload failed: " + JSON.stringify(evUp.parsed));
    const evRef = "ar-confirm";

    // Propose materiality + human partner approval
    const matProp = await mcp.callTool("propose_materiality", {
      engagementId: engId, om: 5000, pm: 3750, ct: 250, basis: "5% of revenue", expectedRev: await currentRev(engId),
    });
    assert.equal(matProp.isError, false, "propose_materiality failed: " + JSON.stringify(matProp.parsed));
    const cpId = matProp.parsed.checkpoint.id;
    const decideRes = await fetch(
      baseUrl + "/api/engagements/" + encodeURIComponent(engId) + "/checkpoints/" + encodeURIComponent(cpId) + "/decide",
      {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-EAF-Confirm-Role": "true" },
        body: JSON.stringify({ decision: "approved", role: "partner", actor: "Human Partner", approvalSource: "Partner review", confirmed: true }),
      },
    );
    assert.equal(decideRes.status, 200, "partner decide failed: " + await decideRes.text());

    // Complete planning via MCP
    const planUp = await mcp.callTool("update_planning", {
      engagementId: engId,
      expectedRev: await currentRev(engId),
      planning: {
        acceptance: {
          "AC-01": { status: "Done", note: "Client integrity checked" },
          "AC-02": { status: "Done", note: "Competence confirmed" },
          "AC-03": { status: "Done", note: "Independence confirmed" },
          "AC-04": { status: "Done", note: "Engagement letter signed" },
          "AC-05": { status: "Done", note: "Preconditions confirmed" },
          "AC-06": { status: "Done", note: "Partner acceptance recorded" },
        },
        engagementProfile: {
          engagementType: "External audit",
          mandate: "Statutory FY2026 audit",
          continuanceOrAcceptance: "Accepted",
          teamResponsibilities: "Preparer + Reviewer + Partner",
          timetable: "FY2026 Q1",
          approvalEvidence: evRef,
        },
        independence: {
          threats: {},
          confirmed: "Independent — no threats",
          safeguards: "Annual independence declarations signed",
        },
        risks: [
          {
            id: "RSK-1",
            section: "430",
            assertion: "Existence",
            rating: "High",
            description: "Receivables existence risk",
            response: "Confirm balances and test subsequent receipts",
            procedureRef: "PROC-430-1",
          },
        ],
      },
    });
    assert.equal(planUp.isError, false, "update_planning failed: " + JSON.stringify(planUp.parsed));

    // Reconcile TB-GL
    const recon = await mcp.callTool("reconcile_tb_gl", {
      engagementId: engId, expectedRev: await currentRev(engId), save: true,
    });
    assert.equal(recon.isError, false, "reconcile_tb_gl failed: " + JSON.stringify(recon.parsed));

    // Fix 2: Populate full section coverage via update_schedule (assertions, procedures, leadSheet accounts & conclusion)
    const schedUp = await mcp.callTool("update_schedule", {
      engagementId: engId,
      areaId: "A05",
      code: "430",
      name: "Trade Receivables",
      scheduleRef: "A05.01",
      payload: { rows: [{ debtor: "Customer A", balance: 10000 }] },
      status: "COMPLETE",
      conclusion: "Trade receivables existence and valuation verified to confirmation evidence.",
      assertions: ["Existence"],
      procedures: [
        {
          id: "PROC-430-1",
          ref: "PROC-430-1",
          assertionId: "Existence",
          active: true,
          status: "Tested",
          evidenceRef: evRef,
        },
      ],
      accounts: [{ code: "1200", name: "Trade Receivables", balance: 10000 }],
      leadSheetConclusion: "Trade receivables are fairly stated at R10,000.",
      expectedRev: await currentRev(engId),
    });
    assert.equal(schedUp.isError, false, "update_schedule failed: " + JSON.stringify(schedUp.parsed));

    // Revenue is on the trial balance but in no section yet, so the file can't be ready.
    const uncovered = await mcp.callTool("get_closeout_readiness", { engagementId: engId });
    assert.equal(uncovered.parsed.ready, false);
    assert.match(uncovered.parsed.coverage.join("\n"), /1 trial balance account totalling 10,000\.00 in no section: 4000 Revenue/);

    const revFile = path.join(tmp, "revenue-invoices.txt");
    fs.writeFileSync(revFile, "Invoice evidence for Seal Ready Corp FY2026");
    const revUp = await mcp.callTool("upload_and_index_evidence", {
      engagementId: engId, ref: "revenue-invoices.txt", sourcePath: revFile, section: "700", type: "Invoice", description: "Revenue invoices", expectedRev: await currentRev(engId),
    });
    assert.equal(revUp.isError, false, "revenue evidence failed: " + JSON.stringify(revUp.parsed));
    const revenueUp = await mcp.callTool("update_schedule", {
      engagementId: engId,
      areaId: "700",
      code: "700",
      name: "Revenue",
      mode: "lead",
      assertions: ["Occurrence"],
      procedures: [{ id: "PROC-700-1", ref: "PROC-700-1", assertionId: "Occurrence", active: true, status: "Tested", evidenceRef: "revenue-invoices" }],
      accounts: [{ code: "4000", name: "Revenue", cy: -10000 }],
      leadSheetConclusion: "Revenue is fairly stated.",
      expectedRev: await currentRev(engId),
    });
    assert.equal(revenueUp.isError, false, "revenue section failed: " + JSON.stringify(revenueUp.parsed));

    // Fix 1: propose_journal succeeds both with explicit assertion/owner/basis and with defaults
    const jnlExplicit = await mcp.callTool("propose_journal", {
      engagementId: engId,
      type: "AUD",
      drAccount: "6100",
      drStmt: "IS",
      crAccount: "1200",
      crStmt: "BS",
      amount: 500,
      assertion: "Valuation",
      owner: "AI Preparer",
      basis: "WP 430.1 ECL provision assessment",
      description: "Provision for doubtful receivables",
      expectedRev: await currentRev(engId),
    });
    assert.equal(jnlExplicit.isError, false, "propose_journal explicit failed: " + JSON.stringify(jnlExplicit.parsed));
    assert.equal(jnlExplicit.parsed.journal.assertion, "Valuation");

    const jnlDefaults = await mcp.callTool("propose_journal", {
      engagementId: engId,
      type: "RCL",
      drAccount: "1200",
      crAccount: "1210",
      amount: 100,
      description: "Reclassify credit balance debtor",
      expectedRev: await currentRev(engId),
    });
    assert.equal(jnlDefaults.isError, false, "propose_journal defaults failed: " + JSON.stringify(jnlDefaults.parsed));
    assert.ok(jnlDefaults.parsed.journal.assertion);
    assert.ok(jnlDefaults.parsed.journal.owner);
    assert.ok(jnlDefaults.parsed.journal.basis);

    // Update completion via MCP
    const compUp = await mcp.callTool("update_completion", {
      engagementId: engId,
      expectedRev: await currentRev(engId),
      completion: {
        events: [],
        related: [],
        representations: {
          "RP-01": { status: "Obtained", reference: evRef },
          "RP-02": { status: "Obtained", reference: evRef },
          "RP-03": { status: "Obtained", reference: evRef },
          "RP-04": { status: "Obtained", reference: evRef },
          "RP-05": { status: "Obtained", reference: evRef },
          "RP-06": { status: "Obtained", reference: evRef },
        },
        afsTieOut: {
          adjustedTbTotal: 10000,
          statementTotal: 10000,
          notesTotal: 10000,
          variance: 0,
          comparativesAgreed: true,
          cashFlowAgreed: true,
          sourceRef: evRef,
        },
        goingConcern: {
          conclusion: "No material uncertainty",
          period: "12 months from AFS approval date",
          evidence: evRef,
        },
        reporting: {
          afsDate: "2026-12-31",
          checklist: { "0": true, "1": true, "2": true, "3": true, "4": true, "5": true },
          opinion: "Unmodified",
          opinionBasis: "Sufficient appropriate audit evidence obtained across all scoped areas.",
          opinionBy: "Human Partner",
          opinionDate: "2026-12-31",
        },
      },
    });
    assert.equal(compUp.isError, false, "update_completion failed: " + JSON.stringify(compUp.parsed));

    // Matching totals that aren't the trial balance's are refused.
    const typed = await mcp.callTool("get_engagement", { engagementId: engId });
    const wrongTie = await mcp.callTool("update_completion", {
      engagementId: engId, expectedRev: typed.parsed.revision,
      completion: { afsTieOut: { ...typed.parsed.completion.afsTieOut, adjustedTbTotal: 100, statementTotal: 100 } },
    });
    assert.equal(wrongTie.isError, false, "wrong tie-out failed: " + JSON.stringify(wrongTie.parsed));
    const untied = await mcp.callTool("get_closeout_readiness", { engagementId: engId });
    assert.match(untied.parsed.completion.join("\n"), /total entered \(100\.00\) is not the trial balance total after posted journals \(10,000\.00/);
    const rightTie = await mcp.callTool("update_completion", {
      engagementId: engId, expectedRev: await currentRev(engId),
      completion: { afsTieOut: typed.parsed.completion.afsTieOut },
    });
    assert.equal(rightTie.isError, false, "tie-out restore failed: " + JSON.stringify(rightTie.parsed));

    // Verify closeout readiness has ZERO blockers
    const readiness = await mcp.callTool("get_closeout_readiness", { engagementId: engId });
    assert.equal(readiness.isError, false, "get_closeout_readiness failed: " + JSON.stringify(readiness.parsed));
    assert.equal(readiness.parsed.ready, true, "not ready: " + JSON.stringify(readiness.parsed));
    assert.equal(readiness.parsed.planning.length, 0, "planning: " + JSON.stringify(readiness.parsed.planning));
    assert.equal(readiness.parsed.coverage.length, 0, "coverage: " + JSON.stringify(readiness.parsed.coverage));
    assert.equal(readiness.parsed.completion.length, 0, "completion: " + JSON.stringify(readiness.parsed.completion));

    // Complete human review & seal (prepared -> checklist -> reviewed -> final -> seal)
    let cmdSeq = 1;
    const sendCmd = async (role, by, command, approvalSource = "") => {
      const cmdId = "CMD-" + String(Date.now()) + "-" + String(cmdSeq++).padStart(4, "0");
      const res = await fetch(baseUrl + "/api/engagements/" + encodeURIComponent(engId) + "/command", {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-EAF-Confirm-Role": "true" },
        body: JSON.stringify({
          role,
          by,
          expectedRev: await currentRev(engId),
          ...(approvalSource ? { approvalSource } : {}),
          command: { id: cmdId, ...command },
        }),
      });
      const body = await res.json();
      assert.equal(res.status, 200, "cmd " + command.action + " failed (" + res.status + "): " + JSON.stringify(body));
      return body;
    };

    await sendCmd("preparer", "AI Preparer", { action: "prepared", actor: "AI Preparer", reference: "WP-430", note: "All workpapers prepared" }, "Preparer sign-off");
    for (let i = 1; i <= 14; i++) {
      const itemId = "SR-" + String(i).padStart(2, "0");
      await sendCmd(
        "reviewer",
        "Jane Reviewer",
        { action: "check", actor: "Jane Reviewer", item: itemId, result: "Passed", note: "Verified", reference: "WP-430", checkRef: "05_Evidence/ar-confirm.txt" },
        "Senior reviewer checklist pass",
      );
    }
    await sendCmd("reviewer", "Jane Reviewer", { action: "reviewed", actor: "Jane Reviewer", reference: "WP-430", note: "Senior review complete" }, "Senior reviewer sign-off");
    await sendCmd("partner", "Human Partner", { action: "final", actor: "Human Partner", reference: "WP-430", note: "Partner final sign-off" }, "Partner final sign-off");
    await sendCmd("partner", "Human Partner", { action: "seal", actor: "Human Partner", reference: "WP-430", note: "Final FY2026 seal" }, "Partner seal");

    // Confirm engagement is sealed and rejects further MCP mutation
    const sealedEng = await mcp.callTool("get_engagement", { engagementId: engId });
    assert.equal(sealedEng.parsed.sealed, true);
    const blockedAfterSeal = await mcp.callTool("update_planning", {
      engagementId: engId,
      expectedRev: sealedEng.parsed.revision,
      planning: { strategy: "Must be rejected after seal" },
    });
    assert.equal(blockedAfterSeal.isError, true);
  } finally {
    mcp.close();
    serverProc.kill("SIGTERM");
    await new Promise((r) => serverProc.once("exit", r));
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
