import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const html = fs.readFileSync(path.join(REPO_ROOT, "index.html"), "utf8");
const server = fs.readFileSync(path.join(REPO_ROOT, "server.mjs"), "utf8");
const styles = fs.readFileSync(path.join(REPO_ROOT, "styles.css"), "utf8");

function hasId(id) {
  return new RegExp(`\\bid=["']${id}["']`).test(html);
}

test("shell loads ui-routes.js before app.js in the required script order", () => {
  const srcs = [...html.matchAll(/<script\s+[^>]*src=["']([^"']+)["']/g)].map((match) => match[1]);
  assert.deepEqual(srcs, [
    "catalog.js",
    "boot.js",
    "catalog-sections.js",
    "wp-templates.js",
    "area-calculators.js",
    "ui-routes.js",
    "ui-kit.js",
    "file-records.js",
    "workbook.js",
    "app.js",
  ]);
  assert.ok(html.indexOf("ui-routes.js") < html.indexOf("app.js"));
});

test("sidebar exposes five data-group nav buttons in order", () => {
  const buttons = [...html.matchAll(/<button\b[^>]*\bdata-group=["']([^"']+)["'][^>]*>/g)];
  assert.deepEqual(buttons.map((match) => match[1]), ["home", "workpapers", "review", "data", "settings"]);
  for (const match of buttons) {
    assert.match(match[0], /\bnav-tab\b/, `data-group button ${match[1]} needs the nav-tab class`);
  }
  assert.match(html, /data-tab=["']standards["']/, "footer Standards library link must exist");
});

// Static IDs from the legacy shell that app.js still queries on every render,
// including the eight tab counters restored as compact nav badges.
const LEGACY_SHELL_IDS = [
  "app", "sidebarEngagement", "toggleNavigation", "auditNavigation",
  "engStatusBadge", "syncPill", "syncText", "agentPill", "agentDot", "agentPillText",
  "btnAgentPauseResume", "btnInboxBadge", "inboxBadgeCount", "btnRoleSwitcher",
  "roleSwitcherText", "btnSendChanges", "btnRefreshSync", "engagementSwitcher",
  "btnNewCompany", "contextStrip", "modeBannerWrap", "modeBanner",
  "agentRevBannerWrap", "agentRevBanner", "mainContent", "toast", "modalBackdrop",
  "modalCard", "countInbox", "countHistory", "countPlanning", "countAllocation",
  "countSections", "countExceptions", "countCompletion", "countReview", "countData",
];

test("shell preserves every legacy ID and has no duplicate IDs", () => {
  const ids = [...html.matchAll(/\bid=["']([^"']+)["']/g)].map((match) => match[1]);
  const duplicates = [...new Set(ids.filter((id, index) => ids.indexOf(id) !== index))];
  assert.deepEqual(duplicates, [], `duplicate IDs in index.html: ${duplicates.join(", ")}`);
  const present = new Set(ids);
  for (const id of [...LEGACY_SHELL_IDS, "hubBar"]) {
    assert.ok(present.has(id), `index.html is missing legacy id="${id}"`);
  }
});

test("shell preserves required IDs and places context strip and hub bar above main content", () => {
  const requiredIds = [
    "mainContent", "auditNavigation", "engagementSwitcher", "btnNewCompany",
    "agentPill", "btnInboxBadge", "hubBar", "contextStrip", "modalBackdrop",
    "engStatusBadge", "syncPill", "btnAgentPauseResume", "btnRoleSwitcher",
    "btnSendChanges", "btnRefreshSync", "toggleNavigation", "toast", "inboxBadgeCount",
  ];
  for (const id of requiredIds) {
    assert.ok(hasId(id), `index.html is missing id="${id}"`);
  }
  assert.ok(html.indexOf('id="contextStrip"') < html.indexOf('id="mainContent"'));
  assert.ok(html.indexOf('id="hubBar"') < html.indexOf('id="mainContent"'));
});

test("server allowlists /ui-routes.js and styles use the sans display stack", () => {
  const allowBlock = server.match(/const STATIC_ALLOWLIST = new Map\(\[([\s\S]*?)\]\);/);
  assert.ok(allowBlock, "STATIC_ALLOWLIST map not found in server.mjs");
  assert.match(allowBlock[1], /\["\/ui-routes\.js",\s*"ui-routes\.js"\]/);
  assert.ok(!styles.includes("Instrument Serif"), "styles.css must not reference Instrument Serif");
  assert.ok(styles.includes('"Segoe UI Variable"'), "styles.css should use the system sans stack");
});

test("Workpapers master-detail embeds legacy renderers behind a searchable section index", () => {
  const app = fs.readFileSync(path.join(REPO_ROOT, "app.js"), "utf8");
  assert.match(app, /function renderWorkpapersTab\(container\)/, "app.js should define renderWorkpapersTab");
  assert.match(app, /\blet wpSelectedKey = /, "app.js should track wpSelectedKey");
  assert.match(app, /\blet wpIndexSearch = /, "app.js should track wpIndexSearch");
  assert.match(app, /function renderLeadSheetsTab\(container, opts = \{\}\)/, "renderLeadSheetsTab should accept an embedded opts argument");
  assert.match(app, /const embedded = Boolean\(opts\.embedded\)/, "renderLeadSheetsTab should read opts.embedded");
  assert.match(app, /renderLeadSheetsTab\([^)]*\{\s*embedded:\s*true\s*\}\)/, "renderWorkpapersTab should embed renderLeadSheetsTab");
  assert.match(app, /class="workpapers-layout/);
  assert.match(app, /class="wp-index"/);
  assert.match(app, /class="wp-detail"/);
  assert.match(app, /id="wpIndexSearch"/);
  assert.match(app, /data-wp-select="planning"/);
  assert.match(app, /data-wp-select="allocation"/);
  assert.match(app, /data-wp-action="groups"/);
  assert.match(app, /data-wp-action="wizard"/);
});

test("Workpapers styles define the two-pane workspace and stack under 1000px", () => {
  assert.match(styles, /\.workpapers-layout\s*\{/);
  assert.match(styles, /\.wp-index\s*\{/);
  assert.match(styles, /\.wp-detail\s*\{/);
  assert.match(styles, /@media\s*\(max-width:\s*1000px\)\s*\{[\s\S]*?\.workpapers-layout/);
});

test("Home exposes a secondary entry point to the legacy Agent Live mission control", () => {
  const app = fs.readFileSync(path.join(REPO_ROOT, "app.js"), "utf8");
  assert.match(app, /id=["']btnHomeMissionControl["']/, "Home should render a Mission control button");
  assert.match(
    app,
    /getElementById\(["']btnHomeMissionControl["']\)\?\.addEventListener\(["']click["'],\s*\(\)\s*=>\s*switchTab\(["']agent["'],\s*true\)\)/,
    "Mission control button should switch to the legacy agent tab",
  );
});

test("sidebar shows at most one primary count per destination while keeping secondary counters in the DOM", () => {
  const buttons = [...html.matchAll(/<button\b[^>]*\bdata-group=["']([^"']+)["'][^>]*>([\s\S]*?)<\/button>/g)];
  const byGroup = Object.fromEntries(buttons.map((match) => [match[1], match[2]]));
  const primary = {
    home: "countInbox",
    workpapers: "countSections",
    review: "countReview",
    data: "countData",
  };
  for (const [group, expectedId] of Object.entries(primary)) {
    const groupHtml = byGroup[group];
    assert.ok(groupHtml, `missing nav button for ${group}`);
    const counters = [...groupHtml.matchAll(/<span\b[^>]*\bid="(count[A-Za-z]+)"[^>]*>/g)];
    const visible = counters.filter((match) => !/\btab-count-secondary\b/.test(match[0]));
    assert.deepEqual(
      visible.map((match) => match[1]),
      [expectedId],
      `${group} should expose exactly one primary counter`,
    );
  }
  for (const secondaryId of ["countHistory", "countPlanning", "countAllocation", "countExceptions", "countCompletion"]) {
    const tag = html.match(new RegExp(`<span\\b[^>]*\\bid=["']${secondaryId}["'][^>]*>`));
    assert.ok(tag, `${secondaryId} ID must be preserved`);
    assert.match(tag[0], /\btab-count-secondary\b/, `${secondaryId} must be marked as a secondary counter`);
  }
  assert.match(styles, /\.tab-counts\s+\.tab-count-secondary\s*\{[^}]*display:\s*none/, "secondary sidebar counters must be visually hidden");
  assert.match(styles, /\.tab-count\.is-zero\s*\{[^}]*display:\s*none/, "zero primary counts must be hidden");
  const app = fs.readFileSync(path.join(REPO_ROOT, "app.js"), "utf8");
  assert.match(app, /function setSidebarCount\(id, value\)/, "app.js should centralise sidebar count updates");
  assert.match(app, /setSidebarCount\("countSections"/);
  assert.match(app, /setSidebarCount\("countInbox", pendingCount\)/);
});

test("form controls use a high-contrast focus ring and the pending inbox badge uses contrast tokens", () => {
  const focusBlocks = [...styles.matchAll(/\.input:focus,\s*\.select-input:focus,\s*\.textarea:focus\s*\{([^}]*)\}/g)].map((match) => match[1]);
  assert.ok(focusBlocks.length >= 2, "expected both legacy and design-system form focus rules");
  for (const block of focusBlocks) {
    assert.doesNotMatch(block, /outline:\s*none/, "form focus must not remove the outline");
    assert.match(block, /outline:\s*2px solid var\(--accent\)/, "form focus outline must use the solid accent token");
    assert.doesNotMatch(block, /outline:[^;]*var\(--accent-soft\)/, "form focus outline must not rely on low-contrast accent-soft");
  }
  assert.match(styles, /--on-amber:\s*#ffffff/i, "light-on-amber token should be defined");
  assert.match(styles, /@media\s*\(prefers-color-scheme:\s*dark\)\s*\{[\s\S]*?--on-amber:\s*#[0-9a-fA-F]{6}/, "dark-on-amber token should be defined for dark mode");
  const pendingRules = [...styles.matchAll(/\.inbox-badge-btn\.has-pending\s+\.inbox-count\s*\{([^}]*)\}/g)].map((match) => match[1]);
  assert.ok(pendingRules.length >= 2, "expected both legacy and design-system pending inbox rules");
  for (const block of pendingRules) {
    assert.match(block, /background:\s*var\(--amber\)/);
    assert.match(block, /color:\s*var\(--on-amber\)/);
    assert.doesNotMatch(block, /#fff/i, "pending inbox count must not hardcode white text");
  }
  assert.match(
    styles,
    /\.step-pill\.active \.step-num,\s*\.step-pill\.done \.step-num\s*\{\s*color:\s*var\(--primary-ink\)/,
    "wizard step numbers must use the dark-mode-safe primary ink token",
  );
});

test("Workpapers polish: repeated row clicks keep the sheet, library adds select the new section, and no-match hides the empty card", () => {
  const app = fs.readFileSync(path.join(REPO_ROOT, "app.js"), "utf8");
  const selectFn = app.match(/function selectWorkpapersKey\(key\) \{([\s\S]*?)\n  \}/);
  assert.ok(selectFn, "selectWorkpapersKey not found");
  assert.match(selectFn[1], /if \(key === wpSelectedKey\) return;/, "selecting the active section row should early-return");
  assert.doesNotMatch(selectFn[1], /key === wpSelectedKey && \(key === "planning"/, "early return should cover section rows too");

  const filterFn = app.match(/function applyWpIndexFilter\(container\) \{([\s\S]*?)\n  \}/);
  assert.ok(filterFn, "applyWpIndexFilter not found");
  assert.match(filterFn[1], /\[data-wp-empty-sections\]/);
  assert.match(filterFn[1], /emptyMatches/, "empty sections card should be matched against the active search query");
  assert.match(filterFn[1], /emptySections\.hidden\s*=\s*Boolean\(query\)/, "empty sections card should hide whenever a query does not match it");

  assert.match(app, /function wpSelectActivatedSectionInWorkpapers\(sec\)/, "workpapers library activation helper should exist");
  const helperRefs = app.match(/wpSelectActivatedSectionInWorkpapers\(sec\)/g) || [];
  assert.ok(helperRefs.length >= 3, "both Area/Schedule Library add paths should route through the workpapers selection helper");
});

test("Home polish: pending Next action stays visible, phase track is dynamic, and a focused note is not wiped", () => {
  const app = fs.readFileSync(path.join(REPO_ROOT, "app.js"), "utf8");
  const detailFn = app.match(/function renderHomeContextDetailHtml\(eng\) \{([\s\S]*?)\n  \}/);
  assert.ok(detailFn, "renderHomeContextDetailHtml not found");
  assert.match(detailFn[1], /homePendingCheckpoints\(\)\.length/, "context detail should branch on pending checkpoints");
  assert.match(detailFn[1], /renderHomeStepDetailHtml\(eng, selected\)[\s\S]*?renderHomeNextActionHtml\(\)/, "step detail with a pending checkpoint should keep Next action");
  assert.match(detailFn[1], /renderHomeMaterialityHtml\(eng\) \+ renderHomeNextActionHtml\(\)/, "pending overview should show materiality then Next action");
  assert.match(app, /function homeNoteFieldFocused\(\)/);
  assert.match(app, /if \(homeNoteFieldFocused\(\)\) \{/, "Home should skip rerender while a checkpoint note is focused");

  const phaseRule = styles.match(/\.home-phase-track\s*\{([^}]*)\}/);
  assert.ok(phaseRule, ".home-phase-track rule not found");
  assert.doesNotMatch(phaseRule[1], /repeat\(\s*10\b/, "phase track must not hardcode ten columns");
  assert.match(phaseRule[1], /grid-auto-flow:\s*column/);
  assert.match(phaseRule[1], /grid-auto-columns:\s*minmax\(0,\s*1fr\)/);
});

test("every shell script is shipped by build, allowlisted by server and required by doctor", () => {
  const build = fs.readFileSync(path.join(REPO_ROOT, "build.mjs"), "utf8");
  const doctor = fs.readFileSync(path.join(REPO_ROOT, "tools", "doctor.mjs"), "utf8");
  const srcs = [...html.matchAll(/<script\s+[^>]*src=["']([^"']+)["']/g)].map((match) => match[1]);
  assert.ok(srcs.includes("ui-routes.js"), "index.html should load ui-routes.js");
  const requiredBlock = build.match(/const REQUIRED = \[([\s\S]*?)\n\];/);
  const buildRelease = build.match(/function buildRelease\(\) \{([\s\S]*?)\n\}/);
  const allowBlock = server.match(/const STATIC_ALLOWLIST = new Map\(\[([\s\S]*?)\]\);/);
  const doctorBlock = doctor.match(/const REQUIRED_BUILD_FILES = \[([\s\S]*?)\];/);
  assert.ok(requiredBlock, "build.mjs REQUIRED block not found");
  assert.ok(buildRelease, "build.mjs buildRelease() not found");
  assert.ok(allowBlock, "server.mjs STATIC_ALLOWLIST not found");
  assert.ok(doctorBlock, "doctor.mjs REQUIRED_BUILD_FILES not found");
  for (const src of srcs) {
    const escaped = src.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    assert.match(requiredBlock[1], new RegExp(`\\["${escaped}",`), `build.mjs REQUIRED must list ${src}`);
    assert.match(buildRelease[1], new RegExp(`emitCopy\\("${escaped}"\\)`), `buildRelease() must copy ${src}`);
    assert.match(allowBlock[1], new RegExp(`\\["/${escaped}",\\s*"${escaped}"\\]`), `STATIC_ALLOWLIST must serve /${src}`);
    assert.match(doctorBlock[1], new RegExp(`"${escaped}"`), `doctor.mjs REQUIRED_BUILD_FILES must require ${src}`);
  }
});

test("Home SSE refresh updates run header and phase progress while preserving focused notes", () => {
  const app = fs.readFileSync(path.join(REPO_ROOT, "app.js"), "utf8");
  assert.match(app, /id=["']homeRunHeader["']/, "Home needs a stable run header container");
  assert.match(app, /id=["']homePhaseProgress["']/, "Home needs a stable phase progress container");
  const streamFn = app.match(/function renderAgentActivityStreamOnly\(\) \{([\s\S]*?)\n  \}/);
  assert.ok(streamFn, "renderAgentActivityStreamOnly not found");
  assert.match(streamFn[1], /homeRunHeader/);
  assert.match(streamFn[1], /renderHomeRunHeaderHtml/);
  assert.match(streamFn[1], /homePhaseProgress/);
  assert.match(streamFn[1], /renderHomePhaseProgressHtml/);
  assert.match(app, /function bindHomeRunHeaderActions\(\)/, "Home header buttons should rebind after refresh");
  assert.match(app, /let homeDeferredRefresh = false/);
  assert.match(app, /homeDeferredRefresh = true/, "skipped Home refresh should set a deferred flag");
  const homeFn = app.match(/function renderHomeTab\(container\) \{([\s\S]*?)\n  \}/);
  assert.ok(homeFn, "renderHomeTab not found");
  assert.match(homeFn[1], /focusout/, "Home should rerender on focusout after a skipped refresh");
  assert.match(homeFn[1], /homeDeferredRefresh/);
});

test("Home timeline keys are stable and success step statuses use the green border", () => {
  const app = fs.readFileSync(path.join(REPO_ROOT, "app.js"), "utf8");
  const keyFn = app.match(/function homeEventKey\(ev\) \{([\s\S]*?)\n  \}/);
  assert.ok(keyFn, "homeEventKey not found");
  for (const part of ["ev.runId", "ev.at", "ev.tool", "ev.summary"]) {
    assert.match(keyFn[1], new RegExp(part.replace(".", "\\.")));
  }
  const rowsFn = app.match(/function homeTimelineRows\(eng\) \{([\s\S]*?)\n  \}/);
  assert.ok(rowsFn, "homeTimelineRows not found");
  assert.doesNotMatch(rowsFn[1], /index\}-/, "fallback step keys must not depend on array index");
  for (const status of ["completed", "complete", "success", "succeeded", "approved"]) {
    assert.match(
      styles,
      new RegExp(`\\.home-step\\.is-${status}[^{]*\\{[^}]*border-left-color:\\s*var\\(--green\\)`),
      `home step status ${status} should show the green border`,
    );
  }
});

test("Home scopes active runs to the active engagement and clears stale state on switch", () => {
  const app = fs.readFileSync(path.join(REPO_ROOT, "app.js"), "utf8");
  const runFn = app.match(/function currentActiveRun\(\) \{([\s\S]*?)\n  \}/);
  assert.ok(runFn, "currentActiveRun not found");
  assert.match(runFn[1], /r\.engagementId === eng\.id/, "active run selection must filter by engagement id");
  const switchFn = app.match(/getElementById\("engagementSwitcher"\)\.addEventListener\("change",[\s\S]*?\n  \}\);/);
  assert.ok(switchFn, "engagement switch handler not found");
  for (const reset of [
    "checkpointsList = []",
    "workflowData = null",
    "agentRuns = []",
    "agentEvents = []",
    "checkpointsRefreshSeq += 1",
    "renderAll();",
    "refreshAgentTelemetry();",
  ]) {
    assert.ok(switchFn[0].includes(reset), `engagement switch handler should include ${reset}`);
  }
  assert.ok(
    switchFn[0].indexOf("checkpointsList = []") < switchFn[0].indexOf("renderAll();"),
    "stale checkpoints must clear before renderAll()",
  );
});

test("Workpapers removes the unreachable empty detail branch and drops sticky detail header under 1000px", () => {
  const app = fs.readFileSync(path.join(REPO_ROOT, "app.js"), "utf8");
  assert.doesNotMatch(app, /Select a workpaper to begin\./, "dead empty-detail branch should be removed");
  const media = styles.match(/@media\s*\(max-width:\s*1000px\)\s*\{([\s\S]*?)\n\}/);
  assert.ok(media, "@media (max-width: 1000px) block not found");
  assert.match(media[1], /\.wp-detail-head\s*\{[^}]*position:\s*static/, "tablet detail header must not overlap the sticky hub bar");
});
