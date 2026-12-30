import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import readline from "node:readline";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { MCP_TOOLS, MCP_TOOL_ANNOTATIONS, isMutatingToolCall } from "../../tools/mcp-server.mjs";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const MCP_SERVER = path.join(REPO_ROOT, "tools", "mcp-server.mjs");
const FIXTURE_DIR = path.join(REPO_ROOT, "examples", "apex-widgets-fy2026");
const HINTS = ["readOnlyHint", "destructiveHint", "idempotentHint", "openWorldHint"];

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
    let parsed;
    try {
      parsed = JSON.parse(res?.content?.[0]?.text || "{}");
    } catch {
      parsed = {};
    }
    return { isError: Boolean(res?.isError), parsed };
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

test("tools/list returns all 29 tools with complete boolean MCP annotations", async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "eaf-mcp-annot-"));
  const mcp = new McpClient(tmp);
  try {
    await mcp.request("initialize", { protocolVersion: "2025-06-18", clientInfo: { name: "annot-test", version: "1.0.0" } });
    const { tools } = await mcp.request("tools/list");
    assert.equal(tools.length, 29, `expected 29 tools, got ${tools.length}`);
    const names = new Set(tools.map((t) => t.name));
    assert.equal(names.size, 29, "tool names must be unique");
    assert.deepEqual(Object.keys(MCP_TOOL_ANNOTATIONS).sort(), [...names].sort(), "annotation table must match the tool list exactly");

    for (const tool of tools) {
      assert.ok(tool.annotations && typeof tool.annotations === "object", `${tool.name} is missing annotations`);
      for (const hint of HINTS) {
        assert.equal(typeof tool.annotations[hint], "boolean", `${tool.name}.annotations.${hint} must be a boolean`);
      }
      assert.equal(tool.annotations.openWorldHint, false, `${tool.name} is local-first and must set openWorldHint: false`);
      if (tool.annotations.readOnlyHint) {
        assert.equal(tool.annotations.destructiveHint, false, `${tool.name} is read-only and cannot be destructive`);
      }
    }

    // readOnlyHint must match the guardrail classifier isMutatingToolCall(), plus the
    // coordination tools that write activity logs or checkpoint records without being
    // treated as engagement mutations by the pause / checkpoint guardrails.
    const activityLogWriteTools = new Set([
      "start_agent_run",
      "log_agent_step",
      "complete_agent_run",
      "request_human_approval",
    ]);
    for (const name of activityLogWriteTools) {
      assert.ok(names.has(name), `missing activity-log tool ${name}`);
    }
    const argVariants = [
      {},
      { save: true },
      { save: false },
      { action: "show" },
      { action: "preview" },
      { action: "export" },
      { action: "list" },
      { action: "raise" },
      { action: "clear" },
      { kind: "verify-archive" },
      { kind: "wp-xlsx" },
    ];
    for (const tool of tools) {
      const canMutate = argVariants.some((args) => isMutatingToolCall(tool.name, args));
      const writesActivityLog = activityLogWriteTools.has(tool.name);
      if (writesActivityLog) {
        assert.equal(canMutate, false, `${tool.name}: coordination writes must remain available under pause / checkpoint guardrails`);
        assert.equal(tool.annotations.destructiveHint, false, `${tool.name}: activity-log writes are non-destructive`);
      }
      assert.equal(
        tool.annotations.readOnlyHint,
        !(canMutate || writesActivityLog),
        `${tool.name}: readOnlyHint=${tool.annotations.readOnlyHint} disagrees with isMutatingToolCall (canMutate=${canMutate}, writesActivityLog=${writesActivityLog})`,
      );
    }

    const destructive = tools.filter((t) => t.annotations.destructiveHint).map((t) => t.name);
    assert.deepEqual(destructive, ["update_schedule"], "only update_schedule replaces a stored schedule payload wholesale");
  } finally {
    mcp.close();
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("initialize negotiates 2025-06-18, 2025-03-26 and 2024-11-05 and falls back to 2025-06-18", async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "eaf-mcp-proto-"));
  const mcp = new McpClient(tmp);
  try {
    for (const version of ["2025-06-18", "2025-03-26", "2024-11-05"]) {
      const init = await mcp.request("initialize", { protocolVersion: version, capabilities: {}, clientInfo: { name: "proto-test", version: "1.0.0" } });
      assert.equal(init.protocolVersion, version, `server should echo supported version ${version}`);
      assert.equal(init.serverInfo.name, "external-auditor-mcp");
      assert.equal(init.serverInfo.version, "2.0.0");
    }
    const future = await mcp.request("initialize", { protocolVersion: "2099-01-01", clientInfo: { name: "proto-test", version: "1.0.0" } });
    assert.equal(future.protocolVersion, "2025-06-18", "unsupported versions fall back to the latest supported version");
    const missing = await mcp.request("initialize", { clientInfo: { name: "proto-test", version: "1.0.0" } });
    assert.equal(missing.protocolVersion, "2025-06-18", "missing protocolVersion falls back to the latest supported version");
  } finally {
    mcp.close();
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("server.json is registry-ready and matches package.json without claiming an unpublished package", () => {
  const serverJson = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, "server.json"), "utf8"));
  const pkg = JSON.parse(fs.readFileSync(path.join(REPO_ROOT, "package.json"), "utf8"));
  assert.equal(serverJson.name, "io.github.brantenK/external-auditor-framework");
  assert.match(serverJson.name, /^[a-zA-Z0-9.-]+\/[a-zA-Z0-9._-]+$/);
  assert.equal(serverJson.version, pkg.version);
  assert.equal(serverJson.version, "2.0.0");
  assert.ok(serverJson.description.length >= 1 && serverJson.description.length <= 100);
  assert.equal(serverJson.repository.url, "https://github.com/brantenK/external-auditor-framework");
  assert.equal(serverJson.repository.source, "github");
  assert.equal(serverJson.packages, undefined, "no npm/PyPI package is published yet, so packages must be omitted");
});

test("previously uncovered MCP tools: list_engagements, list_evidence, manage_allocation, reperform_sample, list_audit_areas, get_schedule_schema", async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "eaf-mcp-coverage-"));
  const mcp = new McpClient(tmp);
  try {
    await mcp.request("initialize", { protocolVersion: "2025-03-26", clientInfo: { name: "coverage-test", version: "1.0.0" } });

    const created = await mcp.callTool("create_engagement", {
      clientName: "Coverage Widgets Ltd",
      shortName: "CoverageW",
      fy: "2026",
      yearEnd: "2026-12-31",
      framework: "IFRS for SMEs",
      referenceScheme: "international",
    });
    assert.equal(created.isError, false, JSON.stringify(created.parsed));
    const engId = created.parsed.engagement?.id || created.parsed.id;
    assert.ok(engId, JSON.stringify(created.parsed));

    // list_engagements
    const listed = await mcp.callTool("list_engagements", {});
    assert.equal(listed.isError, false, JSON.stringify(listed.parsed));
    assert.ok(listed.parsed.engagements.some((e) => e.id === engId), "created engagement should be listed");
    assert.equal(listed.parsed.count, listed.parsed.engagements.length);

    // list_evidence (empty before upload, populated after)
    const evBefore = await mcp.callTool("list_evidence", { engagementId: engId });
    assert.equal(evBefore.isError, false, JSON.stringify(evBefore.parsed));
    assert.equal(evBefore.parsed.count, 0);
    const upload = await mcp.callTool("upload_and_index_evidence", {
      engagementId: engId,
      ref: "coverage-note.txt",
      contentText: "Synthetic coverage evidence note.",
      section: "OPEX",
    });
    assert.equal(upload.isError, false, JSON.stringify(upload.parsed));
    const evAfter = await mcp.callTool("list_evidence", { engagementId: engId });
    assert.equal(evAfter.isError, false, JSON.stringify(evAfter.parsed));
    assert.equal(evAfter.parsed.count, 1);
    assert.match(JSON.stringify(evAfter.parsed.entries[0]), /coverage-note/);

    // manage_allocation: show + preview are read-only views
    const allocShow = await mcp.callTool("manage_allocation", { engagementId: engId, action: "show" });
    assert.equal(allocShow.isError, false, JSON.stringify(allocShow.parsed));
    assert.equal(allocShow.parsed.engagementId, engId);
    assert.equal(allocShow.parsed.allocation, null);
    const allocBad = await mcp.callTool("manage_allocation", { engagementId: engId, action: "preview" });
    assert.equal(allocBad.isError, true, "preview without a readable allocation file should fail cleanly");

    // select_sample (saved) -> reperform_sample
    const rev = await mcp.callTool("get_engagement", { engagementId: engId });
    const population = parseCsvRows(path.join(FIXTURE_DIR, "general-ledger.csv"))
      .filter((r) => r.accountCode === "6200")
      .map((r) => ({ reference: r.reference, date: r.date, description: r.description, amount: Number(r.debit) }));
    assert.equal(population.length, 8);
    const sample = await mcp.callTool("select_sample", {
      engagementId: engId,
      expectedRev: rev.parsed.revision,
      section: "OPEX",
      approvedMethod: "systematic_count",
      population,
      size: 2,
      start: 2,
      save: true,
    });
    assert.equal(sample.isError, false, JSON.stringify(sample.parsed));
    const designId = sample.parsed.designId || sample.parsed.design?.designId;
    assert.ok(designId, `missing designId: ${JSON.stringify(sample.parsed)}`);
    const reperform = await mcp.callTool("reperform_sample", { engagementId: engId, designId, population });
    assert.equal(reperform.isError, false, JSON.stringify(reperform.parsed));
    assert.equal(reperform.parsed.matches, true, JSON.stringify(reperform.parsed));
    const missingDesign = await mcp.callTool("reperform_sample", { engagementId: engId, designId: "DES-DOES-NOT-EXIST", population });
    assert.equal(missingDesign.isError, true);

    // list_audit_areas (both reference schemes)
    const areasIntl = await mcp.callTool("list_audit_areas", { scheme: "international" });
    assert.equal(areasIntl.isError, false, JSON.stringify(areasIntl.parsed));
    assert.equal(areasIntl.parsed.scheme, "international");
    assert.ok(areasIntl.parsed.count >= 27, `expected canonical areas, got ${areasIntl.parsed.count}`);
    const areasCw = await mcp.callTool("list_audit_areas", { scheme: "caseware" });
    assert.equal(areasCw.isError, false, JSON.stringify(areasCw.parsed));
    assert.equal(areasCw.parsed.scheme, "caseware");
    assert.equal(areasCw.parsed.count, areasIntl.parsed.count);

    // get_schedule_schema
    const schema = await mcp.callTool("get_schedule_schema", { scheduleRef: "A04.01" });
    assert.equal(schema.isError, false, JSON.stringify(schema.parsed));
    assert.ok(schema.parsed && typeof schema.parsed === "object");
    const unknownSchema = await mcp.callTool("get_schedule_schema", { scheduleRef: "ZZ99.99" });
    assert.equal(unknownSchema.isError, true);

    // Every one of the 29 tools is referenced by name somewhere in tests/node.
    const testDir = path.join(REPO_ROOT, "tests", "node");
    const testSource = fs.readdirSync(testDir)
      .filter((f) => f.endsWith(".test.mjs"))
      .map((f) => fs.readFileSync(path.join(testDir, f), "utf8"))
      .join("\n");
    const uncovered = MCP_TOOLS.map((t) => t.name).filter((name) => !testSource.includes(`"${name}"`));
    assert.deepEqual(uncovered, [], `MCP tools not referenced in tests: ${uncovered.join(", ")}`);
  } finally {
    mcp.close();
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
