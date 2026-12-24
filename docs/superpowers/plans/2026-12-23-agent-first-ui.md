# Agent-First Audit UI Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Redesign the External Auditor Framework frontend into a calm, agent-first workspace with five destinations, an agent run timeline home, and master-detail workpapers, without changing audit behaviour.

**Architecture:** Keep existing `activeTab` renderers and engine/API untouched. Introduce a small UMD routing helper (`ui-routes.js`) that maps five sidebar groups to existing tab IDs plus new `home` and `workpapers` tabs. Rebuild `index.html` and append a design-system layer in `styles.css` that reuses existing DOM hooks. Home becomes a two-column timeline + context panel; Workpapers becomes a two-column section index + detail pane that embeds existing renderers.

**Tech Stack:** Vanilla HTML, CSS, JavaScript (classic scripts, no build step), Node 22 tests, Python/pytest unchanged, SSE and loopback server unchanged.

**Spec:** `docs/superpowers/specs/2026-12-23-agent-first-ui-design.md`

## Global Constraints

- Work only inside the `feat/agent-first-ui` worktree; never modify the live copy outside the repo.
- Zero runtime npm dependencies; keep the existing CSP and `script-src 'self'` (no inline scripts, no remote font/asset URLs).
- Do not change audit engine, calculations, workflow, MCP, CLI, persistence, or SSE payloads.
- Keep every existing element ID that `app.js` queries (`mainContent`, `auditNavigation`, `engagementSwitcher`, `agentPill`, `btnInboxBadge`, `engStatusBadge`, `syncPill`, `contextStrip`, `toast`, `modalBackdrop`, etc.).
- Use the system sans stack `"Segoe UI Variable", "Segoe UI", system-ui, sans-serif`; remove Instrument Serif from headings and `--display-font`.
- Clean-room hygiene: `node tools/hygiene-check.mjs` passes after every change.
- Existing suites stay green: `node --test tests/node/*.test.mjs` and `python -m pytest tests/python -q`.
- Do not merge, push or configure a remote. Commit every task on `feat/agent-first-ui`.

## Review Focus

- Rewriting `index.html` must not drop IDs or listeners that `app.js` still queries.
- Hub-bar buttons and sidebar buttons must not both bind duplicate click handlers or leave old tabs unreachable.
- SSE `agent_event` updates must refresh the Home timeline without wiping a reviewer's in-progress checkpoint note.
- Home at `1440×900` must not gain page-level scrolling for the active run plus a pending checkpoint.
- Embedding legacy renderers inside Workpapers must not duplicate page headings, lose Export WP, or break `activeLeadSheet` selection.
- Dark-mode tokens and keyboard focus must remain usable after the global CSS overrides.

---

### Task 1: Design foundation, shell and hub navigation

**Files:**
- Create: `ui-routes.js`
- Create: `tests/node/ui-routes.test.mjs`
- Create: `tests/node/ui-shell.test.mjs`
- Modify: `server.mjs` (allow `/ui-routes.js` in `STATIC_ALLOWLIST`)
- Modify: `index.html`
- Modify: `styles.css`
- Modify: `app.js` (`renderTopChrome`, `updateNavTabs`, nav listeners, initial `activeTab`)

**Interfaces:**
- `ui-routes.js` attaches `window.EAF_UI_ROUTES` (classic script) with:
  - `GROUPS`: five objects `{id,label,defaultTab,icon,hub}`. Task 1 values: `home → agent [agent]`, `workpapers → sections [planning, allocation, sections, leadsheets, wizard, groups]`, `review → exceptions [exceptions, completion, review]`, `data → data [data, monthly]`, `settings → setup [setup, standards]`. `hub` is the list of `{id,label}` buttons shown in the hub bar; Task 1 workpapers hub shows Planning & risk, Team & allocation, Sections, Lead sheets, Group planning; review hub shows Findings, Completion, Sign-off; data hub shows TB-to-GL, Monthly; settings hub shows Engagement profile, Standards library.
  - `TAB_LABELS`: human labels for all legacy tab ids plus `home` and `workpapers`.
  - `groupForTab(tab)` → group id (unknown → `"home"`).
  - `defaultTabForGroup(groupId)` → default tab id.
  - `hubTabsForGroup(groupId)` → array of visible hub `{id,label}` (empty for single-surface groups such as Home).
- `index.html` sidebar contains five `.nav-tab[data-group]` buttons (Home, Workpapers, Review, Data, Settings), brand, engagement switcher (`#engagementSwitcher`), `+ New Engagement` (`#btnNewCompany`), and a footer Standards library link `[data-tab="standards"]`. Topbar keeps status/agent/pause/inbox/scheme/role/refresh/hidden save controls; `contextStrip` and `#hubBar` sit above `#mainContent`.
- `app.js` binds sidebar group clicks to `switchTab(UI_ROUTES.defaultTabForGroup(group))`, renders `#hubBar` from `hubTabsForGroup`, and highlights the active sidebar group with `groupForTab(activeTab)`.

- [ ] **Step 1: Write failing routing test** in `tests/node/ui-routes.test.mjs` that loads `ui-routes.js` in a `vm` sandbox with `window = {}` and asserts: groups ids `["home","workpapers","review","data","settings"]`; `groupForTab("exceptions") === "review"`, `groupForTab("monthly") === "data"`, `defaultTabForGroup("workpapers") === "sections"`, `hubTabsForGroup("home")` is empty, and unknown tab falls back to `"home"`.
- [ ] **Step 2: Write failing shell test** in `tests/node/ui-shell.test.mjs` that reads `index.html` and `server.mjs` and asserts: `ui-routes.js` appears before `app.js`; five `data-group=` nav buttons exist in order; required IDs (`mainContent`, `auditNavigation`, `engagementSwitcher`, `btnNewCompany`, `agentPill`, `btnInboxBadge`, `hubBar`, `contextStrip`, `modalBackdrop`) exist; `/ui-routes.js` is in `STATIC_ALLOWLIST`; `styles.css` does not contain `Instrument Serif`.
- [ ] **Step 3: Run the new tests and confirm they fail** because `ui-routes.js` and the new shell do not exist yet.
- [ ] **Step 4: Implement `ui-routes.js`, allowlist it in `server.mjs`, and verify routing tests pass.**
- [ ] **Step 5: Rewrite `index.html` shell** with the new sidebar/topbar/hub bar while preserving every ID referenced by `app.js`. Keep script order: `catalog.js`, `boot.js`, `catalog-sections.js`, `wp-templates.js`, `area-calculators.js`, `ui-routes.js`, `app.js`.
- [ ] **Step 6: Update `app.js` chrome wiring** (`UI_ROUTES` loading, initial tab to home group's default, group-based sidebar handlers, `renderHubBar`, group-based active highlight, inbox/agent jump still working). Remove old duplicate `.nav-tab` bindings for the replaced nav.
- [ ] **Step 7: Restyle `styles.css`** with the new token layer and shell: neutral light/dark tokens, system sans `--font`, remove serif headings, compact 228px sidebar, slim topbar, sticky hub bar, restyled buttons/inputs/cards/badges/tables/empty states; keep legacy selectors functional.
- [ ] **Step 8: Run `node --test tests/node/ui-routes.test.mjs tests/node/ui-shell.test.mjs`, `node tools/hygiene-check.mjs`, and start the app against a synthetic workspace to confirm the shell loads without console errors.**
- [ ] **Step 9: Commit** with `feat: rebuild app shell and hub navigation`.

### Task 2: Agent Home timeline and context panel

**Files:**
- Modify: `ui-routes.js` (home group becomes `defaultTab:"home"`, `hub: []`; add `home` to labels)
- Modify: `tests/node/ui-routes.test.mjs` (expect home defaultTab `"home"`)
- Modify: `app.js` (`activeTab = "home"`, `renderMainContent` home route, new `renderHomeTab` + helpers, inbox/agent pill target, SSE/refresh home handling)
- Modify: `styles.css` (Home layout and components)

**Interfaces:**
- `renderHomeTab(container)` renders `.home-layout` with `.home-main` (run header + timeline) and `.home-context` (selected step/checkpoint detail).
- Timeline rows carry `data-home-step="<event id>"`; context panel shows pending checkpoints first (approve / approve with edits / reject using existing endpoint and role checks), otherwise selected step details (summary, tool, targetRef, before/after, evidence refs, duration), otherwise next action from `workflowData` plus materiality summary.
- `#agentPill` and `#btnInboxBadge` call `switchTab("home", true)`. `refreshCheckpointsAndWorkflow` rerenders Home when active; `onAgentEvent` refreshes only the timeline body (`#agentActivityStream`) when Home is active so an in-progress checkpoint note is not lost.
- A "Work history" button opens the existing history tab (`switchTab("history")`); sidebar still highlights Home via `groupForTab("history") === "home"`.

- [ ] **Step 1: Update `ui-routes.test.mjs` for home → `home` and confirm it fails.**
- [ ] **Step 2: Implement Home in `app.js`** using existing `currentActiveRun`, `agentEvents`, `checkpointsList`, `workflowData`, `renderActivityRowsHtml` patterns and existing decision endpoint. Avoid a KPI dashboard; use run header, compact phase progress, timeline, context panel.
- [ ] **Step 3: Add Home CSS** (two-column grid with sidebar 228px, main flexible, context 340px; internal scrolling; pending checkpoint accent; step selection/focus states; mobile collapse under 1080px).
- [ ] **Step 4: Run routing tests, hygiene and Node/Python suites.**
- [ ] **Step 5: Browser check at 1440×900** against the synthetic full workspace: Home opens by default, timeline shows run steps, pending checkpoint is visible without page scroll, approve/reject controls present, Work history and role switching still work.
- [ ] **Step 6: Commit** with `feat: add agent run timeline home`.

### Task 3: Workpapers master-detail workspace

**Files:**
- Modify: `ui-routes.js` (workpapers group defaultTab `"workpapers"`, tabs include `workpapers`, hub shows a single Workpapers button plus legacy access kept)
- Modify: `tests/node/ui-routes.test.mjs`
- Modify: `app.js` (new `renderWorkpapersTab`, `wpSelectedKey`/`wpIndexSearch` state, optional embedded flag for `renderLeadSheetsTab`)
- Modify: `styles.css` (Workpapers layout)

**Interfaces:**
- `activeTab = "workpapers"` renders `.workpapers-layout`: `.wp-index` (search input, pinned Planning & risk, Team & allocation, Group planning, `+ Audit setup`, then scoped sections from `wpActiveScopedSections`) and `.wp-detail` (sticky header + embedded content).
- Selecting Planning calls `renderPlanningTab(detail)`, Team & allocation calls `renderAllocationTab(detail)`, a section sets `activeLeadSheet = code; activeLeadSheetSheet = "lead"` then calls `renderLeadSheetsTab(detail, { embedded: true })`. `renderLeadSheetsTab(container, opts = {})` keeps its existing behaviour when called from legacy `switchTab("leadsheets")`, and in embedded mode omits its outer page heading while preserving Export WP, section rail, schedule tabs and all handlers.
- Empty state when no sections are configured offers the existing Area/Schedule Library and Audit setup actions.
- `groups`, `wizard`, `planning`, `allocation`, `sections`, `leadsheets` remain reachable and highlight Workpapers in the sidebar; hub bar shows a Workpapers back button while inside legacy routes.

- [ ] **Step 1: Update routing tests for workpapers default `"workpapers"` and confirm fail.**
- [ ] **Step 2: Add embedded option to `renderLeadSheetsTab` without breaking direct legacy calls; move any heading actions into Workpapers detail header.**
- [ ] **Step 3: Implement `renderWorkpapersTab` with searchable index, pinned planning items, section list grouped by statement area, detail header and embedded rendering.**
- [ ] **Step 4: Add Workpapers CSS** (two-pane layout, sticky index/detail header, selected row, compact search field, internal scrolling, responsive stack under 1000px).
- [ ] **Step 5: Run tests and browser check** at 1440×900: Workpapers opens from sidebar; Planning & risk renders in detail; selecting a scoped section shows lead sheet without duplicate page heading; Export WP action works; legacy direct links to planning/lead sheets still work.
- [ ] **Step 6: Commit** with `feat: add master-detail workpapers workspace`.

### Task 4: Review/Data/Settings polish and responsive QA

**Files:**
- Modify: `styles.css` (legacy hub polish, responsive breakpoints, focus/contrast fixes)
- Modify: `app.js` only if a concrete bug is found during browser checks
- Modify: `index.html` only if a concrete shell defect is found

**Interfaces:**
- Hub-bar routes for Review (Findings, Completion, Sign-off), Data (TB-to-GL, Monthly), Settings (Engagement profile, Standards library) are reachable and active states match.
- At 1440×900 and 1280×800 there is no page-level horizontal scroll; at 390px the sidebar collapses behind the existing Menu toggle and main content stacks.

- [ ] **Step 1: Browser-walk Overview→Home, Workpapers, Review, Data, Settings, Auditor setup, Group planning, Standards library at 1440×900; record concrete defects only.**
- [ ] **Step 2: Fix recorded defects** in `styles.css`/`app.js` and verify dark-mode tokens and keyboard focus visibility. Do not redesign unrelated legacy internals.
- [ ] **Step 3: Add/keep regression coverage for routes/shell; run hygiene, `node --test`, and `pytest`.**
- [ ] **Step 4: Commit** with `fix: polish hub pages and responsive layout`.

## Final gate
- `node tools/hygiene-check.mjs`
- `node --test tests/node/*.test.mjs`
- `python -m pytest tests/python -q`
- Browser screenshots at 1440×900 for Home, Workpapers, Review, Data, Settings and 390px Home.
- No remote, no push, no merge to `main`.
