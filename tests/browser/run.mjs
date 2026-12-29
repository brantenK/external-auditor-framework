// Runs every flow, or those named on the command line, and fails if any step failed.
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import { OUT } from "./harness.mjs";

const flowsDir = path.join(path.dirname(fileURLToPath(import.meta.url)), "flows");
const wanted = process.argv.slice(2);
const names = fs.readdirSync(flowsDir).filter((name) => name.endsWith(".mjs")).map((name) => name.slice(0, -4))
  .filter((name) => !wanted.length || wanted.includes(name)).sort();
fs.mkdirSync(OUT, { recursive: true });

const runOne = async (name) => {
  const flow = await import(pathToFileURL(path.join(flowsDir, `${name}.mjs`)).href);
  try {
    return await flow.default();
  } catch (error) {
    console.log(`FAIL ${name} · did not finish: ${error.stack || error}`);
    return { name, steps: [{ label: "did not finish", ok: false }], problems: [], timings: {} };
  }
};
// The large ledger is timed, so it runs before the others and has the machine to itself.
const runs = [];
if (names.includes("large")) runs.push(await runOne("large"));
runs.push(...await Promise.all(names.filter((name) => name !== "large").map(runOne)));

let failed = 0;
for (const run of runs) {
  const bad = run.steps.filter((entry) => !entry.ok);
  failed += bad.length + run.problems.length;
  console.log(`\n${run.name}: ${run.steps.length - bad.length} of ${run.steps.length} steps passed`);
  for (const problem of run.problems) console.log(`  ${problem}`);
  for (const [label, ms] of Object.entries(run.timings)) console.log(`  ${label}: ${ms} ms`);
}
process.exitCode = failed ? 1 : 0;
