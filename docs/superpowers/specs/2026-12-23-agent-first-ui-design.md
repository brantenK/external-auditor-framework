# Agent-First Audit Workspace — Design Brief

## Intent
Make External Auditor Framework feel like a calm, AI-native audit workspace: one screen, one job. The agent's work is the home surface; workpapers are focused master-detail views. It should feel authored and quiet while exposing the full audit trail behind every agent action.

## Goals
- Five sidebar destinations: Home, Workpapers, Review, Data, Settings. Standards library is a footer utility.
- Home is an agent run timeline with a right-hand context panel for the selected step or pending human checkpoint.
- Workpapers is master-detail: section index on the left, one selected section or planning view on the right.
- One visual system: single sans typeface, neutral surfaces, restrained accent, consistent spacing/radius, light and dark support.
- Keep every existing capability and all audit/engine behaviour unchanged.

## Non-goals
- No audit engine, calculation, workflow, MCP, CLI or persistence changes.
- No fake chat input or in-browser LLM call.
- No new runtime framework or npm dependency; keep vanilla HTML/CSS/JS, zero runtime deps and the existing CSP.

## Information architecture
| Destination | Contents |
|---|---|
| Home | Agent run timeline, pending HITL checkpoint, selected step detail, next action, full work history link |
| Workpapers | Planning & risk, Team & allocation, Sections & lead sheets, Audit setup action, Group planning link |
| Review | Findings (exceptions & journals), Completion & reporting, Senior review / sign-off |
| Data | TB-to-GL reconciliation, Sampling, Monthly analysis, Imports & evidence |
| Settings | Engagement profile, firm preferences, standards library |
| Sidebar footer | Standards library, role / scheme controls moved out of the cluttered topbar |

## Screen behaviour
- **Home:** left sidebar; centre run thread grouped by run with step rows; 340px context panel. Pending checkpoint pinned; clicking a step selects it in the context panel. No KPI dashboard cards. Pending approval reachable in one click from any page via the header indicator.
- **Workpapers:** left index with search and pinned planning items, then scoped sections. Right detail with sticky header and the existing lead-sheet / schedule experience embedded in the detail pane.
- **Review / Data / Settings:** hub sub-navigation plus the existing functional views, restyled and reduced in visual density.

## Visual system
- One sans typeface using system-available `"Segoe UI Variable", "Segoe UI", system-ui, sans-serif` (no remote font, no new asset).
- Light canvas `#f6f6f3`, white surfaces, ink `#171717`, muted `#6b6b66`, hairline borders, one muted moss accent `#2f5d50`; amber only for human decisions, red errors, green verified.
- Spacing on 4/8/12/16/24/32; radii 8/12/16; flat surfaces; no gradients; no serif headings.
- Status always pairs colour with icon/label. Buttons have hover/focus/active/disabled states; inputs have focus/error/disabled states.

## Acceptance
- At `1440×900`, Home shows header, active run and pending checkpoint without page-level scrolling.
- Sidebar shows five primary destinations; all old capabilities remain reachable.
- Workpapers shows one section or planning view at a time via a left index.
- No page-level horizontal scroll at `1280px`.
- Existing Node/Python tests, hygiene, engine/MCP/CLI behaviour, zero dependencies and CSP remain intact.
