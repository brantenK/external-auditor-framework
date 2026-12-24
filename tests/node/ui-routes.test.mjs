import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");

function loadRoutes() {
  const code = fs.readFileSync(path.join(REPO_ROOT, "ui-routes.js"), "utf8");
  const sandbox = { window: {} };
  vm.runInNewContext(code, sandbox, { filename: "ui-routes.js" });
  return sandbox.window.EAF_UI_ROUTES;
}

// vm realm arrays/objects have different prototypes; normalize before deepEqual.
function plain(value) {
  return JSON.parse(JSON.stringify(value));
}

test("ui-routes exposes the five sidebar groups in order", () => {
  const routes = loadRoutes();
  assert.ok(routes, "window.EAF_UI_ROUTES should be attached");
  assert.deepEqual(plain(routes.GROUPS.map((group) => group.id)), ["home", "workpapers", "review", "data", "settings"]);
  for (const group of routes.GROUPS) {
    assert.ok(group.label, `${group.id} needs a label`);
    assert.ok(group.defaultTab, `${group.id} needs a defaultTab`);
    assert.ok(group.icon, `${group.id} needs an icon`);
    assert.ok(Array.isArray(group.hub), `${group.id} hub should be an array`);
  }
});

test("ui-routes maps legacy tabs to groups with a home fallback", () => {
  const routes = loadRoutes();
  assert.equal(routes.groupForTab("workpapers"), "workpapers");
  assert.equal(routes.groupForTab("exceptions"), "review");
  assert.equal(routes.groupForTab("monthly"), "data");
  assert.equal(routes.groupForTab("wizard"), "workpapers");
  assert.equal(routes.groupForTab("planning"), "workpapers");
  assert.equal(routes.groupForTab("allocation"), "workpapers");
  assert.equal(routes.groupForTab("sections"), "workpapers");
  assert.equal(routes.groupForTab("leadsheets"), "workpapers");
  assert.equal(routes.groupForTab("groups"), "workpapers");
  assert.equal(routes.groupForTab("standards"), "settings");
  assert.equal(routes.groupForTab("agent"), "home");
  assert.equal(routes.groupForTab("history"), "home");
  assert.equal(routes.groupForTab("not-a-real-tab"), "home");
  assert.equal(routes.groupForTab(""), "home");
});

test("ui-routes resolves group defaults and hub tabs", () => {
  const routes = loadRoutes();
  assert.equal(routes.defaultTabForGroup("home"), "home");
  assert.equal(routes.defaultTabForGroup("workpapers"), "workpapers");
  assert.equal(routes.defaultTabForGroup("review"), "exceptions");
  assert.equal(routes.defaultTabForGroup("data"), "data");
  assert.equal(routes.defaultTabForGroup("settings"), "setup");
  assert.deepEqual(plain(routes.hubTabsForGroup("home")), []);
  assert.deepEqual(
    plain(routes.hubTabsForGroup("workpapers")),
    [{ id: "workpapers", label: "Workpapers" }],
  );
  assert.deepEqual(
    plain(routes.hubTabsForGroup("review").map((tab) => tab.id)),
    ["exceptions", "completion", "review"],
  );
  assert.deepEqual(
    plain(routes.hubTabsForGroup("data").map((tab) => tab.id)),
    ["data", "monthly"],
  );
  assert.deepEqual(
    plain(routes.hubTabsForGroup("settings").map((tab) => tab.id)),
    ["setup", "standards"],
  );
  assert.deepEqual(plain(routes.hubTabsForGroup("unknown-group")), []);
});

test("ui-routes labels every legacy tab plus home and workpapers", () => {
  const routes = loadRoutes();
  const ids = [
    "home", "workpapers", "overview", "agent", "history", "wizard", "planning",
    "allocation", "sections", "leadsheets", "groups", "monthly", "data",
    "exceptions", "completion", "review", "setup", "standards",
  ];
  for (const id of ids) {
    assert.equal(typeof routes.TAB_LABELS[id], "string", `missing TAB_LABELS[${id}]`);
    assert.ok(routes.TAB_LABELS[id].length > 0, `empty TAB_LABELS[${id}]`);
  }
});
