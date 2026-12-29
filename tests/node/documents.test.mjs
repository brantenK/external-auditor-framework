import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import fs from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");

test("a document the app wrote can be opened, and nothing else in the client's folder", async () => {
  const data = fs.mkdtempSync(path.join(os.tmpdir(), "eaf-doc-test-"));
  const probe = net.createServer();
  const port = await new Promise((resolve) => probe.listen(0, "127.0.0.1", () => { const { port: free } = probe.address(); probe.close(() => resolve(free)); }));
  const url = `http://127.0.0.1:${port}`;
  const child = spawn(process.execPath, [path.join(ROOT, "server.mjs")], { cwd: ROOT, env: { ...process.env, EAF_DATA: data, EAF_PORT: String(port), EAF_HOST: "127.0.0.1" }, stdio: "ignore" });
  try {
    for (const end = Date.now() + 20000; ;) {
      if (await fetch(`${url}/api/health`).then((res) => res.ok, () => false)) break;
      assert.ok(Date.now() < end, "the server did not start");
      await new Promise((resolve) => setTimeout(resolve, 150));
    }
    const made = await fetch(`${url}/api/engagements`, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ clientName: "Apex Widgets Ltd", shortName: "Apex", fy: "2026", yearEnd: "2026-12-31" }),
    }).then((res) => res.json());
    assert.equal(made.ok, true, JSON.stringify(made));
    const [eng] = (await fetch(`${url}/api/engagements`).then((res) => res.json())).engagements;
    const folder = path.join(data, eng.folderName);
    fs.writeFileSync(path.join(folder, "04_Working_Papers", "Bank & cash.xlsx"), "paper");
    fs.writeFileSync(path.join(data, "outside.xlsx"), "other");
    const get = (ref) => fetch(`${url}/api/engagements/${eng.id}/documents/${ref}`);
    const paper = await get("04_Working_Papers/Bank%20%26%20cash.xlsx");
    assert.equal(paper.status, 200);
    assert.match(paper.headers.get("content-disposition"), /^attachment; filename\*=UTF-8''Bank%20%26%20cash\.xlsx$/);
    assert.equal(await paper.text(), "paper");
    for (const ref of ["ENGAGEMENT.md", "checkpoints.json", "04_Working_Papers%2F..%2F..%2Foutside.xlsx", "04_Working_Papers/%2e%2e%2f%2e%2e%2foutside.xlsx", "04_Working_Papers/none.xlsx"]) {
      const res = await get(ref);
      assert.equal(res.status, 404, `${ref} should not be served`);
    }
  } finally {
    const gone = new Promise((resolve) => child.once("exit", resolve));
    child.kill();
    await gone;
    fs.rmSync(data, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  }
});
