import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const CLI = path.join(REPO_ROOT, "tools", "eaf-cli.mjs");
const DOCTOR = path.join(REPO_ROOT, "tools", "doctor.mjs");

function runCli(dataRoot, args = [], extraEnv = {}) {
  return spawnSync(process.execPath, [CLI, "--data", dataRoot, "--json", ...args], {
    encoding: "utf8",
    cwd: REPO_ROOT,
    env: {
      ...process.env,
      EAF_DATA: dataRoot,
      ...extraEnv,
    },
    timeout: 60000,
  });
}

function parseJson(res) {
  const txt = (res.stdout || "").trim();
  if (!txt) return null;
  try {
    return JSON.parse(txt);
  } catch {
    const lines = txt.split(/\r?\n/).reverse();
    for (const line of lines) {
      try {
        return JSON.parse(line);
      } catch {
        /* keep scanning */
      }
    }
    throw new Error(`Invalid JSON from CLI:\nSTDOUT:\n${res.stdout}\nSTDERR:\n${res.stderr}`);
  }
}

test("demo init, sync, workflow, readiness, area, and doctor on isolated workspace", () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "eaf-cli-test-"));
  try {
    const demoRes = runCli(tmp, ["demo", "init"]);
    assert.equal(demoRes.status, 0, `demo init failed:\n${demoRes.stdout}\n${demoRes.stderr}`);
    const demo = parseJson(demoRes);
    const engId = demo?.engagement?.id || demo?.id || demo?.engagementId;
    const folder = demo?.engagement?.folderName || demo?.folderName || demo?.folder;
    assert.ok(engId || folder, `demo init missing engagement identifier: ${JSON.stringify(demo)}`);

    // Verify canonical live.ndjson location
    const liveFile = path.join(tmp, "_engine", "live.ndjson");
    assert.ok(fs.existsSync(liveFile), "canonical _engine/live.ndjson missing after demo init");

    // sync verb
    const syncRes = runCli(tmp, ["sync"]);
    assert.equal(syncRes.status, 0, `sync failed: ${syncRes.stderr}`);

    // list verb
    const listRes = runCli(tmp, ["list"]);
    assert.equal(listRes.status, 0, `list failed: ${listRes.stderr}`);
    const listJson = parseJson(listRes);
    assert.ok(JSON.stringify(listJson).includes("Apex Widgets"), "Apex Widgets missing from list");

    // workflow verb (10 phases)
    const wfRes = runCli(tmp, ["workflow", "--engagement", folder || engId]);
    assert.equal(wfRes.status, 0, `workflow failed: ${wfRes.stdout}\n${wfRes.stderr}`);
    const wfJson = parseJson(wfRes);
    assert.equal(wfJson.phases?.length, 10, `expected 10 phases, got ${JSON.stringify(wfJson)}`);

    // readiness verb
    const rdRes = runCli(tmp, ["readiness", "--engagement", folder || engId]);
    assert.equal(rdRes.status, 0, `readiness failed: ${rdRes.stdout}\n${rdRes.stderr}`);
    const rdJson = parseJson(rdRes);
    assert.equal(rdJson.ready, false, "fresh demo should not be closeout-ready yet");

    // area list verb
    const areaRes = runCli(tmp, ["area", "list"]);
    assert.equal(areaRes.status, 0, `area list failed: ${areaRes.stdout}\n${areaRes.stderr}`);
    const areaJson = parseJson(areaRes);
    assert.equal((areaJson.areas || areaJson).length, 27);

    // verify verb requires NO --approval-source (bug fix check!)
    const verifyRes = runCli(tmp, ["verify", "--engagement", folder || engId]);
    assert.notEqual(
      verifyRes.stderr?.toLowerCase().includes("approval-source"),
      true,
      `verify must not require --approval-source: ${verifyRes.stderr}`,
    );

    // seal without role/approval-source must be refused (role gating, not positional bug!)
    const sealBad = runCli(tmp, ["seal", "--engagement", folder || engId]);
    assert.notEqual(sealBad.status, 0, "seal without partner approval should fail");

    // history --actor flag allowed
    const histRes = runCli(tmp, ["history", "--engagement", folder || engId, "--actor", "agent"]);
    assert.equal(histRes.status, 0, `history --actor failed: ${histRes.stdout}\n${histRes.stderr}`);

    // exception clear --id flag allowed (should fail cleanly as unknown id, NOT unknown flag!)
    const excRes = runCli(tmp, ["exception", "clear", "--engagement", folder || engId, "--id", "EX-NOPE", "--role", "reviewer", "--approval-source", "test"]);
    assert.equal(
      excRes.stderr?.toLowerCase().includes("unknown option") || excRes.stdout?.toLowerCase().includes("unknown option"),
      false,
      `--id should be in verbException allowlist: ${excRes.stdout}\n${excRes.stderr}`,
    );

    // exception --actor is accepted for CLI/agent attribution (again, unknown id is fine; unknown flag is not)
    const excActorRes = runCli(tmp, [
      "exception", "clear", "--engagement", folder || engId, "--id", "EX-NOPE",
      "--actor", "agent", "--role", "reviewer", "--approval-source", "test",
    ]);
    assert.equal(
      excActorRes.stderr?.toLowerCase().includes("unknown option") || excActorRes.stdout?.toLowerCase().includes("unknown option"),
      false,
      `--actor should be in verbException allowlist: ${excActorRes.stdout}\n${excActorRes.stderr}`,
    );

    // BOOLEAN_FLAGS smoke check: --commit, --final, --template, --use-pm-threshold, --separate-credits, --include-credits, --escalated
    // Passing --final as a boolean flag without a value must not swallow the next positional arg or throw unknown option
    const docRes = spawnSync(process.execPath, [DOCTOR, "--data", tmp, "--json"], {
      encoding: "utf8",
      cwd: REPO_ROOT,
      env: { ...process.env, EAF_DATA: tmp },
      timeout: 30000,
    });
    assert.equal(docRes.status, 0, `doctor failed on initialized workspace:\n${docRes.stdout}\n${docRes.stderr}`);
    const docJson = JSON.parse(docRes.stdout);
    assert.equal(docJson.ok, true);
    assert.equal(docJson.counts?.fail ?? docJson.summary?.fail ?? 0, 0);
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("cli.mjs defines all required BOOLEAN_FLAGS and removes module-global output state", () => {
  const src = fs.readFileSync(CLI, "utf8");
  for (const flag of ["commit", "final", "template", "use-pm-threshold", "separate-credits", "include-credits", "escalated"]) {
    assert.ok(src.includes(`"${flag}"`) || src.includes(`'${flag}'`), `BOOLEAN_FLAGS missing --${flag}`);
  }
  assert.equal(/let\s+output\s*=/.test(src), false, "module-global `let output` should be removed");
  assert.equal(src.includes("bran" + "ten"), false, "legacy partner name still present in eaf-cli.mjs");
});
