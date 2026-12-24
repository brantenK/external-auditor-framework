import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import { isInvokedDirectly } from "../../tools/entrypoint.mjs";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");

test("isInvokedDirectly handles missing argv and missing files safely", () => {
  const moduleUrl = pathToFileURL(path.join(REPO_ROOT, "tools", "eaf-cli.mjs")).href;
  assert.equal(isInvokedDirectly(moduleUrl, ["node"]), false);
  assert.equal(isInvokedDirectly(moduleUrl, ["node", path.join(REPO_ROOT, "tools", "does-not-exist.mjs")]), false);
  assert.equal(isInvokedDirectly(undefined, ["node", path.join(REPO_ROOT, "tools", "eaf-cli.mjs")]), false);
});

test("entrypoints run when invoked through a symlinked path", (t) => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "eaf-entrypoint-"));
  const linkRoot = path.join(tmp, "repo-link");
  try {
    let linked = true;
    try {
      fs.symlinkSync(REPO_ROOT, linkRoot, process.platform === "win32" ? "junction" : "dir");
    } catch (error) {
      if (["EPERM", "EACCES", "ENOTSUP", "UNKNOWN"].includes(error?.code)) {
        linked = false;
      } else {
        throw error;
      }
    }
    if (!linked) {
      t.skip("symlink creation is not permitted in this environment");
      return;
    }

    const cases = [
      {
        name: "eaf-cli",
        script: path.join(linkRoot, "tools", "eaf-cli.mjs"),
        expected: "usage: eaf",
      },
      {
        name: "doctor",
        script: path.join(linkRoot, "tools", "doctor.mjs"),
        expected: "Usage: node tools/doctor.mjs",
      },
      {
        name: "server",
        script: path.join(linkRoot, "server.mjs"),
        expected: "Usage: node server.mjs",
      },
    ];

    for (const entry of cases) {
      const res = spawnSync(process.execPath, [entry.script, "--help"], {
        cwd: REPO_ROOT,
        encoding: "utf8",
        timeout: 30000,
        windowsHide: true,
      });
      assert.equal(res.status, 0, `${entry.name} --help failed via symlink:\n${res.stdout}\n${res.stderr}`);
      assert.ok(
        `${res.stdout}\n${res.stderr}`.includes(entry.expected),
        `${entry.name} did not run when invoked via symlinked path:\nSTDOUT: ${res.stdout}\nSTDERR: ${res.stderr}`,
      );
    }
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});
