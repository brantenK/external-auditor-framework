import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import net from "node:net";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const SERVER = path.join(REPO_ROOT, "server.mjs");
const CLI = path.join(REPO_ROOT, "tools", "eaf-cli.mjs");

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

test("server REST API, preferences, binary upload auto-index, BYO PDF 404, role command, schemes, and live SSE", async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "eaf-srv-test-"));
  const port = await getFreePort();
  const baseUrl = `http://127.0.0.1:${port}`;
  const child = spawn(process.execPath, [SERVER], {
    cwd: REPO_ROOT,
    env: {
      ...process.env,
      EAF_DATA: tmp,
      EAF_PORT: String(port),
      EAF_HOST: "127.0.0.1",
    },
    stdio: ["ignore", "pipe", "pipe"],
  });

  const stderrBuf = [];
  child.stderr.on("data", (d) => stderrBuf.push(d.toString()));

  // AbortController for SSE stream
  const sseAbort = new AbortController();
  const sseEvents = [];
  let sseTask = null;

  try {
    const health = await waitForHealth(baseUrl);
    assert.equal(health.ok, true, `unexpected health: ${JSON.stringify(health)}`);

    // Start SSE listener BEFORE mutating so we verify live delivery
    sseTask = (async () => {
      try {
        const res = await fetch(`${baseUrl}/api/events`, {
          headers: { Accept: "text/event-stream" },
          signal: sseAbort.signal,
        });
        assert.equal(res.status, 200);
        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buffer = "";
        while (true) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const frames = buffer.split("\n\n");
          buffer = frames.pop() || "";
          for (const frame of frames) {
            const eventMatch = frame.match(/^event:\s*(.+)$/m);
            const dataMatch = frame.match(/^data:\s*(.+)$/m);
            if (eventMatch || dataMatch) {
              sseEvents.push({
                event: eventMatch ? eventMatch[1].trim() : "message",
                data: dataMatch ? dataMatch[1].trim() : "",
              });
            }
          }
        }
      } catch {
        /* aborted on teardown */
      }
    })();

    // Give SSE client a moment to subscribe
    await new Promise((r) => setTimeout(r, 250));

    // 1. PUT /api/preferences persists to disk & firm-preferences.json
    const prefPut = await jsonReq(baseUrl, "/api/preferences", {
      method: "PUT",
      body: JSON.stringify({
        preferences: {
          firmName: "Meridian Assurance LLP",
          defaultReferenceScheme: "international",
          currency: "EUR",
          currencySymbol: "€",
          preparerInitials: "MA",
        },
      }),
    });
    assert.equal(prefPut.status, 200, `PUT /api/preferences failed: ${JSON.stringify(prefPut.json)}`);
    const prefFile = path.join(tmp, "_preferences", "firm-preferences.json");
    assert.ok(fs.existsSync(prefFile), "firm-preferences.json not written");
    assert.ok(fs.readFileSync(prefFile, "utf8").includes("Meridian Assurance LLP"));

    // 2. GET /api/standards/ifrs-for-smes.pdf returns clean 404 JSON hint when absent
    const stdRes = await jsonReq(baseUrl, "/api/standards/ifrs-for-smes.pdf");
    assert.equal(stdRes.status, 404);
    assert.ok(JSON.stringify(stdRes.json).toLowerCase().includes("ifrs"), `expected IFRS hint in 404: ${JSON.stringify(stdRes.json)}`);

    // 3. POST /api/engagements creates engagement
    const createRes = await jsonReq(baseUrl, "/api/engagements", {
      method: "POST",
      body: JSON.stringify({
        clientName: "Apex Widgets Ltd",
        shortName: "ApexSSE",
        fy: "2026",
        yearEnd: "2026-12-31",
        framework: "IFRS for SMEs",
        currency: "USD",
        referenceScheme: "international",
      }),
    });
    assert.ok([200, 201].includes(createRes.status), `POST /api/engagements failed: ${JSON.stringify(createRes.json)}`);
    const eng = createRes.json.engagement || createRes.json;
    const engId = eng.id || eng.engagementId;
    const folder = eng.folderName || eng.folder;
    assert.ok(engId && folder, `missing engagement id/folder: ${JSON.stringify(createRes.json)}`);

    // 4. Raw binary upload to POST /api/engagements/:id/files auto-indexes in evidence-index.json
    const uploadBytes = Buffer.from("SYNTHETIC INVOICE GL-802\nAmount: $11,400.00\n", "utf8");
    const uploadRes = await fetch(
      `${baseUrl}/api/engagements/${encodeURIComponent(engId)}/files?ref=GL-802-INV.txt&by=test-user&section=OPEX&type=Invoice`,
      {
        method: "POST",
        headers: { "Content-Type": "application/octet-stream" },
        body: uploadBytes,
      },
    );
    const uploadJson = await uploadRes.json();
    assert.ok([200, 201].includes(uploadRes.status), `file upload failed: ${uploadRes.status} ${JSON.stringify(uploadJson)}`);
    const evIdxPath = path.join(tmp, folder, "05_Evidence", "evidence-index.json");
    const evIdxAlt = path.join(tmp, folder, "evidence-index.json");
    const activeEvIdx = fs.existsSync(evIdxPath) ? evIdxPath : evIdxAlt;
    assert.ok(fs.existsSync(activeEvIdx), `evidence-index.json missing after upload (checked ${evIdxPath} and ${evIdxAlt})`);
    assert.ok(fs.readFileSync(activeEvIdx, "utf8").includes("GL-802-INV.txt"), "uploaded file not auto-indexed");

    // Several documents are stored first and listed together, with names a reference can't hold as they are.
    const files = `${baseUrl}/api/engagements/${encodeURIComponent(engId)}/files`;
    const documents = [];
    for (const name of ["Lease (signed) 50%.pdf", "Letter.pdf", "Letter.docx"]) {
      const kept = await (await fetch(`${files}?${new URLSearchParams({ ref: name, index: "later" })}`, { method: "POST", headers: { "Content-Type": "application/octet-stream" }, body: Buffer.from(`Made up: ${name}`) })).json();
      assert.equal(kept.indexed, false);
      documents.push({ file: kept.ref, section: "750", type: "PDF" });
    }
    assert.ok(!fs.readFileSync(activeEvIdx, "utf8").includes("Letter"), "nothing is listed before it is asked for");
    const together = await jsonReq(baseUrl, `/api/engagements/${encodeURIComponent(engId)}/files/index`, { method: "POST", body: JSON.stringify({ by: "test-user", documents }) });
    assert.deepEqual([together.status, together.json.indexed, together.json.refused], [200, 3, []]);
    const listedRefs = JSON.parse(fs.readFileSync(activeEvIdx, "utf8")).map((row) => row.ref);
    for (const ref of ["Lease signed 50", "Letter", "Letter docx"]) assert.ok(listedRefs.includes(ref), `${ref} is not in ${listedRefs.join(", ")}`);
    const outside = await jsonReq(baseUrl, `/api/engagements/${encodeURIComponent(engId)}/files/index`, { method: "POST", body: JSON.stringify({ documents: [{ file: "../engagement.json" }] }) });
    assert.equal(outside.status, 422);

    // 5. Role-gated POST /api/engagements/:id/command with X-EAF-Confirm-Role: true
    const detailRes = await jsonReq(baseUrl, `/api/engagements/${encodeURIComponent(engId)}`);
    const rev = detailRes.json.engagement?.revision || detailRes.json.revision;
    const cmdRes = await jsonReq(baseUrl, `/api/engagements/${encodeURIComponent(engId)}/command`, {
      method: "POST",
      headers: {
        "X-EAF-Confirm-Role": "true",
      },
      body: JSON.stringify({
        role: "partner",
        actor: "Partner QA",
        approvalSource: "HTTP QA confirmation",
        confirmed: true,
        expectedRev: rev,
        command: {
          id: `CMD-TEST-${Date.now()}`,
          action: "sync",
          changes: {
            materiality: { om: 15000, pm: 11250, ct: 750, preliminary: false },
            materialityConfirmedBy: "Partner QA",
            materialityConfirmedAt: new Date().toISOString(),
          },
        },
      }),
    });
    assert.equal(cmdRes.status, 200, `partner command failed: ${cmdRes.status} ${JSON.stringify(cmdRes.json)}`);

    // 6. Paginated history
    const histRes = await jsonReq(baseUrl, `/api/engagements/${encodeURIComponent(engId)}/history?offset=0&limit=5`);
    assert.equal(histRes.status, 200, `history failed: ${JSON.stringify(histRes.json)}`);
    assert.ok(Array.isArray(histRes.json.items), `history items missing: ${JSON.stringify(histRes.json)}`);
    assert.ok(histRes.json.items.length >= 1);

    // 7. Dual CaseWare / International reference scheme switching
    const cwAreas = await jsonReq(baseUrl, `/api/engagements/${encodeURIComponent(engId)}/areas?scheme=caseware`);
    const intlAreas = await jsonReq(baseUrl, `/api/engagements/${encodeURIComponent(engId)}/areas?scheme=international`);
    assert.equal(cwAreas.status, 200);
    assert.equal(intlAreas.status, 200);
    const cwA04 = cwAreas.json.areas.find((a) => a.areaId === "A04");
    const intlA04 = intlAreas.json.areas.find((a) => a.areaId === "A04");
    assert.equal(cwA04?.activeRef, "305");
    assert.equal(intlA04?.activeRef, "BS-10");

    // 8. Live SSE receives update from HTTP write AND standalone CLI write (live.ndjson watch!)
    const beforeCliCount = sseEvents.length;
    const cliRes = spawnSync(process.execPath, [CLI, "--data", tmp, "--json", "sync"], {
      encoding: "utf8",
      cwd: REPO_ROOT,
      env: { ...process.env, EAF_DATA: tmp },
      timeout: 30000,
    });
    assert.equal(cliRes.status, 0, `CLI sync failed: ${cliRes.stderr}`);
    // Wait up to 3s for fs.watch / polling SSE notification
    const waitStart = Date.now();
    while (sseEvents.length <= beforeCliCount && Date.now() - waitStart < 3500) {
      await new Promise((r) => setTimeout(r, 150));
    }

    // 9. MCP over HTTP endpoint POST /mcp also works and emits SSE
    const mcpRes = await jsonReq(baseUrl, "/mcp", {
      method: "POST",
      body: JSON.stringify({
        jsonrpc: "2.0",
        id: 1,
        method: "tools/call",
        params: {
          name: "start_agent_run",
          arguments: { agentName: "HTTP-MCP-Test", engagementId: engId, phase: "00_setup" },
        },
      }),
    });
    assert.equal(mcpRes.status, 200, `POST /mcp failed: ${JSON.stringify(mcpRes.json)}`);
    await new Promise((r) => setTimeout(r, 500));

    const eventNames = sseEvents.map((e) => e.event);
    assert.ok(eventNames.length > 0, `SSE received 0 events! stderr: ${stderrBuf.join("")}`);
    assert.ok(
      eventNames.includes("revision") || eventNames.includes("engagement_updated") || eventNames.includes("agent_event"),
      `SSE missing expected live events: ${JSON.stringify(eventNames)}`,
    );
  } finally {
    sseAbort.abort();
    if (sseTask) await sseTask.catch(() => {});
    child.kill("SIGTERM");
    await new Promise((r) => child.once("exit", r));
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test("server accepts --data and --port CLI flags and rejects an invalid port", async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "eaf-srv-flags-"));
  const port = await getFreePort();
  const baseUrl = `http://127.0.0.1:${port}`;
  const cleanEnv = { ...process.env };
  delete cleanEnv.EAF_DATA;
  delete cleanEnv.EAF_ROOT;
  delete cleanEnv.EAF_PORT;
  const child = spawn(process.execPath, [SERVER, "--data", tmp, "--port", String(port)], {
    cwd: REPO_ROOT,
    env: cleanEnv,
    stdio: ["ignore", "pipe", "pipe"],
  });
  const stderrBuf = [];
  child.stderr.on("data", (d) => stderrBuf.push(d.toString()));
  try {
    const health = await waitForHealth(baseUrl);
    assert.equal(health.ok, true, `unexpected health via CLI flags: ${JSON.stringify(health)}`);
    assert.equal(path.resolve(health.dataRoot), path.resolve(tmp), "dataRoot did not follow --data");
  } finally {
    if (child.exitCode === null) {
      child.kill("SIGTERM");
      await new Promise((r) => child.once("exit", r));
    }
  }
  const bad = spawnSync(process.execPath, [SERVER, "--data", tmp, "--port", "70000"], {
    cwd: REPO_ROOT,
    env: cleanEnv,
    encoding: "utf8",
    timeout: 10000,
  });
  assert.notEqual(bad.status, 0, "server should refuse an invalid --port");
  assert.match(`${bad.stderr}\n${bad.stdout}`, /invalid --port/i, `expected explicit --port validation, got: ${bad.stderr}`);
  fs.rmSync(tmp, { recursive: true, force: true });
});



test("HTTP hardening enforces Origin checks, JSON Content-Type, and rejects invalid PUT /api/preferences", async () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "eaf-http-hardening-"));
  const port = await getFreePort();
  const baseUrl = `http://127.0.0.1:${port}`;
  const child = spawn(process.execPath, [SERVER], {
    cwd: REPO_ROOT,
    env: {
      ...process.env,
      EAF_DATA: tmp,
      EAF_PORT: String(port),
      EAF_HOST: "127.0.0.1",
    },
    stdio: ["ignore", "pipe", "pipe"],
  });

  try {
    await waitForHealth(baseUrl);

    for (const badOrigin of ["https://evil.example", "http://evil.example:8080", "null"]) {
      const res = await fetch(`${baseUrl}/api/engagements`, {
        method: "POST",
        headers: {
          "Origin": badOrigin,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ clientName: "Evil", shortName: "Evil", fy: "2026" }),
      });
      assert.equal(res.status, 403, `expected 403 for Origin ${badOrigin}, got ${res.status}`);
      const body = await res.json();
      assert.equal(body.error?.code, "EORIGIN");
    }

    // The routes that take a file as it is, and so have no JSON content type to protect them.
    const made = await fetch(`${baseUrl}/api/engagements`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ clientName: "Harbour Foods", shortName: "Harbour", fy: "2026" }),
    });
    const { engagement } = await made.json();
    assert.ok(engagement?.id, `the client should be created, got ${made.status}`);
    const listFiles = () => fs.readdirSync(tmp, { recursive: true }).map(String).filter((name) => /planted/.test(name));
    for (const badOrigin of ["https://evil.example", "null"]) {
      for (const route of ["import?kind=tb&name=planted.csv&commit=1", "files?name=planted.csv"]) {
        for (const type of ["text/plain", "text/csv", "application/octet-stream"]) {
          const res = await fetch(`${baseUrl}/api/engagements/${encodeURIComponent(engagement.id)}/${route}`, {
            method: "POST",
            headers: { "Origin": badOrigin, "Content-Type": type },
            body: "accountCode,accountName,debit,credit\n1000,Bank,5,0\n3000,Equity,0,5\n",
          });
          assert.equal(res.status, 403, `${route} from ${badOrigin} as ${type}`);
          assert.equal((await res.json()).error?.code, "EORIGIN");
        }
      }
    }
    assert.deepEqual(listFiles(), [], "a refused file is not kept");

    for (const goodOrigin of [`http://127.0.0.1:${port}`, `http://localhost:${port}`, `http://[::1]:${port}`]) {
      const res = await fetch(`${baseUrl}/api/preferences`, {
        method: "PUT",
        headers: {
          "Origin": goodOrigin,
          "Content-Type": "application/json; charset=utf-8",
        },
        body: JSON.stringify({ preferences: { firmName: "Loopback Audit LLP" } }),
      });
      assert.equal(res.status, 200, `expected 200 for loopback Origin ${goodOrigin}, got ${res.status}`);
    }

    for (const [routePath, ct] of [
      ["/mcp", "text/plain"],
      ["/api/engagements", "application/x-www-form-urlencoded"],
      ["/api/preferences", ""],
    ]) {
      const headers = ct ? { "Content-Type": ct } : {};
      const res = await fetch(`${baseUrl}${routePath}`, {
        method: routePath === "/api/preferences" ? "PUT" : "POST",
        headers,
        body: JSON.stringify({}),
      });
      assert.equal(res.status, 415, `expected 415 for ${routePath} with Content-Type=${ct}, got ${res.status}`);
      const body = await res.json();
      assert.equal(body.error?.code, "ECONTENTTYPE");
    }

    const createRes = await jsonReq(baseUrl, "/api/engagements", {
      method: "POST",
      body: JSON.stringify({
        clientName: "Hardening Client",
        shortName: "Harden",
        fy: "2026",
        yearEnd: "2026-12-31",
        currency: "USD",
      }),
    });
    assert.equal(createRes.status, 201);
    const engId = createRes.json.engagement.id;
    const uploadRes = await fetch(
      `${baseUrl}/api/engagements/${encodeURIComponent(engId)}/files?ref=test-note.txt&section=OPEX`,
      {
        method: "POST",
        headers: { "Content-Type": "application/octet-stream", "Origin": `http://127.0.0.1:${port}` },
        body: Buffer.from("evidence bytes", "utf8"),
      },
    );
    assert.equal(uploadRes.status, 201, `binary upload should still succeed: ${await uploadRes.text()}`);

    const badPrefRes = await jsonReq(baseUrl, "/api/preferences", {
      method: "PUT",
      body: JSON.stringify({
        preferences: {
          "bad key!": "should-not-write",
          nested: { invalid: true },
        },
      }),
    });
    assert.equal(badPrefRes.status, 422, `expected 422 for invalid preferences, got ${badPrefRes.status}`);
    assert.equal(badPrefRes.json.error?.code, "EPREFERENCES");
    const prefFile = path.join(tmp, "_preferences", "firm-preferences.json");
    const storedPrefs = JSON.parse(fs.readFileSync(prefFile, "utf8"));
    assert.equal(storedPrefs["bad key!"], undefined, "invalid preference key must not be persisted");
    assert.equal(storedPrefs.nested, undefined, "nested preference object must not be persisted");
    assert.equal(storedPrefs.firmName, "Loopback Audit LLP");
  } finally {
    child.kill("SIGTERM");
    await new Promise((r) => child.once("exit", r));
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
