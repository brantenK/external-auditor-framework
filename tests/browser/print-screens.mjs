// Writes the saved pictures into the job log as text, so a reviewer who cannot download the
// artifact can still rebuild them. Runs only on pull requests that carry the "print-screens" label.
import fs from "node:fs";
import path from "node:path";

import { OUT } from "./harness.mjs";

const files = [];
const walk = (dir) => {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walk(full);
    else files.push(full);
  }
};
walk(OUT);
for (const file of files.sort()) {
  console.log(`@@FILE ${path.relative(OUT, file).split(path.sep).join("/")}`);
  for (const line of fs.readFileSync(file).toString("base64").match(/.{1,16000}/g) || []) console.log(line);
}
console.log("@@END");
