// What the app hands the engine goes through a file: macOS can lose the wake-up of a large pipe and leave a save waiting.
import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { engineInput, runEngine } from "../../tools/command.mjs";
import { runEngine as runSync } from "../../tools/cli-engine.mjs";

const folder = (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "eaf-input-test-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
};
const inputs = (root) => fs.readdirSync(path.join(root, "_engine")).filter((name) => name.startsWith("input-"));

test("a large input arrives whole, and nothing of it stays behind", async (t) => {
  const root = folder(t);
  const engineDir = path.join(root, "stand-in");
  fs.mkdirSync(path.join(root, "_engine"));
  fs.mkdirSync(engineDir);
  // A stand-in for the engine that gives back what it was given.
  fs.writeFileSync(path.join(engineDir, "audit_engine.py"), "import sys\nsys.stdout.buffer.write(sys.stdin.buffer.read())\n");
  const input = JSON.stringify({ text: "Café é ü € ".repeat(200_000) });
  const paths = { engineDir, dataRoot: root, appDir: root, syncDir: root, liveFile: path.join(root, "live.ndjson") };
  const result = await runEngine(paths, ["anything"], { input });
  assert.equal(result.code, 0, result.stderr);
  assert.ok(result.stdout === input, "the same text comes back, accents included");
  assert.deepEqual(inputs(root), []);
});

test("an input left by an interrupted run is cleared later, one in use is not", (t) => {
  const root = folder(t);
  for (const name of ["input-aaaaaa", "input-bbbbbb"]) fs.mkdirSync(path.join(root, "_engine", name), { recursive: true });
  const old = new Date(Date.now() - 2 * 3_600_000);
  fs.utimesSync(path.join(root, "_engine", "input-aaaaaa"), old, old);
  engineInput(root, "{}").close();
  assert.deepEqual(inputs(root), ["input-bbbbbb"]);
});

test("a command that is refused leaves no input behind", (t) => {
  const root = folder(t);
  fs.mkdirSync(path.join(root, "_engine"));
  const result = runSync(root, ["apply-app-command", "--approved-role", "preparer"], { input: { folder: "None", id: "x" } });
  assert.equal(result.ok, false);
  assert.ok(result.message);
  assert.deepEqual(inputs(root), []);
});
