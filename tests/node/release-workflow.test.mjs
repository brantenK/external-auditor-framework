import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const WORKFLOW_PATH = path.join(REPO_ROOT, ".github", "workflows", "release.yml");

function readWorkflow() {
  assert.ok(fs.existsSync(WORKFLOW_PATH), ".github/workflows/release.yml does not exist");
  return fs.readFileSync(WORKFLOW_PATH, "utf8").replace(/\r\n/g, "\n");
}

function topLevelBlock(workflow, key) {
  const lines = workflow.split("\n");
  const start = lines.findIndex((line) => line === `${key}:` || line.startsWith(`${key}: `));
  if (start === -1) return null;
  const block = [];
  for (let i = start + 1; i < lines.length; i += 1) {
    const line = lines[i];
    if (line && !line.startsWith(" ") && !line.startsWith("\t") && !line.startsWith("#")) break;
    block.push(line);
  }
  return block.join("\n");
}

function indentedChildBlock(lines, parentIndex) {
  const parentIndent = lines[parentIndex].match(/^(\s*)/)[1].length;
  const children = [];
  for (let i = parentIndex + 1; i < lines.length; i += 1) {
    const line = lines[i];
    if (!line.trim()) {
      children.push(line);
      continue;
    }
    const indent = line.match(/^(\s*)/)[1].length;
    if (indent <= parentIndent) break;
    children.push(line);
  }
  return children.join("\n");
}

test("release workflow triggers only on v* tag pushes with minimal permissions", () => {
  const workflow = readWorkflow();
  const onBlock = topLevelBlock(workflow, "on");
  assert.ok(onBlock, "workflow must declare a top-level on trigger");
  const onLines = onBlock.split("\n");
  const pushIndex = onLines.findIndex((line) => /^\s+push:\s*$/.test(line));
  assert.ok(pushIndex >= 0, "trigger must include push");
  const pushBlock = indentedChildBlock(onLines, pushIndex);
  assert.match(pushBlock, /^\s+tags:\s*$/m, "push trigger must filter on tags");
  assert.match(pushBlock, /^\s+-\s+["']?v\*["']?\s*$/m, "push tags filter must match v*");
  assert.doesNotMatch(onBlock, /pull_request|branches:/, "release workflow must not trigger on branches or pull requests");
  assert.doesNotMatch(onBlock, /workflow_dispatch|schedule:/, "release workflow trigger must be tag pushes only");

  const permissionLines = workflow.split("\n").filter((line) => /^\s*permissions:/.test(line));
  assert.equal(permissionLines.length, 1, "workflow must declare permissions exactly once");
  const permissions = topLevelBlock(workflow, "permissions");
  assert.ok(permissions, "permissions must be a top-level block");
  const entries = permissions.split("\n").map((line) => line.trim()).filter((line) => line && !line.startsWith("#"));
  assert.deepEqual(entries, ["contents: write"], "permissions must grant only contents: write");
});

test("release workflow uses official setup actions on ubuntu with Node 22 and Python 3.12", () => {
  const workflow = readWorkflow();
  assert.match(workflow, /^\s*runs-on:\s*ubuntu-latest\s*$/m);

  const uses = workflow.split("\n")
    .map((line) => line.match(/^\s*(?:-\s+)?uses:\s*(\S+)/))
    .filter(Boolean)
    .map((match) => match[1]);
  for (const action of uses) {
    assert.match(action, /^actions\/(?:checkout|setup-node|setup-python)@/, `unexpected action: ${action}`);
  }
  assert.ok(uses.some((action) => /^actions\/checkout@v4$/.test(action)), "checkout action missing");
  assert.ok(uses.some((action) => /^actions\/setup-node@v4$/.test(action)), "setup-node action missing");
  assert.ok(uses.some((action) => /^actions\/setup-python@v5$/.test(action)), "setup-python action missing");
  assert.match(workflow, /uses:\s*actions\/setup-node@v4\s*\n\s+with:\s*\n\s+node-version:\s*["']?22["']?\s*$/m);
  assert.match(workflow, /uses:\s*actions\/setup-python@v5\s*\n\s+with:\s*\n\s+python-version:\s*["']?3\.12["']?\s*$/m);
});

test("release workflow installs dependencies and runs hygiene, Node and Python suites", () => {
  const workflow = readWorkflow();
  assert.match(workflow, /pip install\b[^\n]*-r requirements\.txt[^\n]*\bpytest\b/);
  assert.match(workflow, /^\s*run:\s*node tools\/hygiene-check\.mjs\s*$/m);
  assert.match(workflow, /^\s*run:\s*node --test tests\/node\/\*\.test\.mjs\s*$/m);
  assert.match(workflow, /^\s*run:\s*pytest tests\/python -v\s*$/m);
});

test("release workflow builds and verifies the self-contained bundle", () => {
  const workflow = readWorkflow();
  assert.ok(
    workflow.includes("node build.mjs --out release/stage/external-auditor-framework"),
    "workflow must build into release/stage/external-auditor-framework",
  );
  assert.match(workflow, /\bmanifest\.json\b/, "verification must read manifest.json");
  assert.match(workflow, /manifest\.complete\b/, "verification must require complete manifest");
  assert.match(workflow, /manifest\.scan\.pass\b/, "verification must require a passing scan");
  assert.match(workflow, /throw new Error/, "verification must fail clearly");
});

test("release workflow packages stable zip and SHA256SUMS assets with a single top-level folder", () => {
  const workflow = readWorkflow();
  const zips = workflow.match(/[A-Za-z0-9._/-]+\.zip\b/g) || [];
  assert.ok(zips.length > 0, "workflow must reference a zip asset");
  for (const zip of zips) {
    assert.match(zip, /(?:^|\/)external-auditor-framework\.zip$/, `unexpected zip asset name: ${zip}`);
  }
  assert.ok(workflow.includes("release/external-auditor-framework.zip"), "stable zip path missing");
  assert.ok(workflow.includes("release/SHA256SUMS.txt"), "stable checksum path missing");
  assert.match(workflow, /sha256sum\b[^\n]*external-auditor-framework\.zip[^\n]*SHA256SUMS\.txt/);
  assert.match(workflow, /cd release\/stage\b[^\n]*\bzip\b[^\n]*external-auditor-framework\.zip[^\n]*\bexternal-auditor-framework\b/);
  assert.match(workflow, /unzip\b[^\n]*-Z1|unzip\b[^\n]*-l/, "workflow should inspect zip layout");
  assert.ok(workflow.includes("^external-auditor-framework/"), "workflow must assert the single top-level folder");
});

test("release workflow extracts release notes for the tag version from CHANGELOG.md", () => {
  const workflow = readWorkflow();
  assert.ok(workflow.includes("CHANGELOG.md"), "workflow must read CHANGELOG.md");
  assert.match(workflow, /\.replace\(\s*\/\^v\/\s*,\s*["']{2}\s*\)/, "workflow must strip the leading v from the tag");
  assert.ok(workflow.includes("`## [${version}]`"), "workflow must locate the version section heading");
  assert.ok(workflow.includes('startsWith("## [")'), "workflow must stop at the next section heading");
  assert.ok(workflow.includes("release/release-notes.md"), "workflow must write extracted notes to a file");
  assert.ok(workflow.includes("--notes-file release/release-notes.md"), "gh release must use the extracted notes file");
  assert.match(workflow, /missing a "## \[\$\{version\}\]" section|missing a /, "workflow must fail when the section is absent");
  assert.match(workflow, /has no release notes|empty/i, "workflow must fail when the section is empty");
});

test("release notes extraction strips trailing link references and rejects empty sections", () => {
  const workflow = readWorkflow();
  const blocks = [];
  const pattern = /node --input-type=module <<'NODE'\n([\s\S]*?)\n\s*NODE/g;
  let match;
  while ((match = pattern.exec(workflow))) blocks.push(match[1]);
  const script = blocks.find((block) => block.includes("release-notes.md"));
  assert.ok(script, "workflow must contain the inline release notes extraction script");

  const runExtraction = (changelog, tag = "v1.0.0") => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), "eaf-release-notes-"));
    try {
      fs.writeFileSync(path.join(dir, "CHANGELOG.md"), changelog, "utf8");
      const result = spawnSync(process.execPath, ["--input-type=module"], {
        cwd: dir,
        input: script,
        encoding: "utf8",
        env: { ...process.env, RELEASE_TAG: tag },
        timeout: 30000,
        windowsHide: true,
      });
      const notesPath = path.join(dir, "release", "release-notes.md");
      const notes = fs.existsSync(notesPath) ? fs.readFileSync(notesPath, "utf8") : null;
      return { ...result, notes };
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  };

  const filled = runExtraction([
    "# Changelog",
    "",
    "## [1.0.0] - 2026-12-24",
    "",
    "### Added",
    "- First item.",
    "",
    "[1.0.0]: https://example.test/releases/tag/v1.0.0",
    "",
  ].join("\n"));
  assert.equal(filled.status, 0, `extraction failed:\n${filled.stdout}\n${filled.stderr}`);
  assert.ok(filled.notes, "release notes file was not written");
  assert.match(filled.notes, /^## \[1\.0\.0\]/);
  assert.match(filled.notes, /- First item\./);
  assert.doesNotMatch(filled.notes, /^\[1\.0\.0\]:/m, "link-reference definition must be stripped from notes");
  assert.doesNotMatch(filled.notes, /\n[ \t]*\n\s*$/, "notes must not end with trailing blank lines");
  assert.ok(filled.notes.trimEnd().endsWith("- First item."), "notes must end with the section body");

  const empty = runExtraction([
    "# Changelog",
    "",
    "## [1.0.0] - 2026-12-24",
    "[1.0.0]: https://example.test/releases/tag/v1.0.0",
    "",
  ].join("\n"));
  assert.notEqual(empty.status, 0, "empty section followed by a link reference must fail");
  assert.equal(empty.notes, null, "empty section must not write release notes");
});

test("release workflow publishes via gh CLI with safe reruns and no embedded tokens", () => {
  const workflow = readWorkflow();
  assert.ok(workflow.includes("GH_TOKEN: ${{ github.token }}"), "gh must authenticate with github.token");
  assert.doesNotMatch(workflow, /\bsecrets\./, "workflow must not reference repository secrets");
  assert.doesNotMatch(workflow, /\b(?:ghp|gho|ghu|ghs|ghr)_[0-9A-Za-z]{30,}\b/, "workflow must not embed a GitHub token");
  const tokenLines = workflow.split("\n").filter((line) => line.includes("github.token"));
  assert.equal(tokenLines.length, 1, "github.token should be used only for GH_TOKEN");
  assert.equal(tokenLines[0].trim(), "GH_TOKEN: ${{ github.token }}");

  assert.ok(workflow.includes("External Auditor Framework ${tag}"), "release title must be 'External Auditor Framework <tag>'");
  assert.match(workflow, /assets=\(release\/external-auditor-framework\.zip release\/SHA256SUMS\.txt\)/, "assets array must name both release files");
  assert.match(workflow, /gh release view\b/, "workflow must detect an existing release for reruns");
  assert.match(workflow, /gh release upload\b[^\n]*--clobber/, "rerun uploads must clobber existing assets");
  assert.match(workflow, /gh release edit\b[^\n]*--title[^\n]*--notes-file/, "reruns must update title and notes");
  assert.match(workflow, /gh release create\b[^\n]*--title[^\n]*--notes-file/, "first run must create the release with title and notes");
});
