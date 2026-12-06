# Project: Antigravity Visual Skills, Plugins & Rules Manager

## Core Mission
Build a 100% local, zero-AI, zero-API-key visual manager for Google Antigravity skills, plugins, MCP servers, and rule files. It must work cleanly inside the Antigravity Side Panel (380px–500px wide and maximized) for a novice, non-developer user.

## Non-Negotiable Constraints
1. **No AI / No External APIs:** Never call LLM APIs or require API keys. All scanning, duplicate detection, health checks, and recommendations must use deterministic local code.
2. **Novice-First Language:** All UI labels, tooltips, error messages, and guides must use calm, plain English. Never expose raw stack traces or developer jargon in the UI.
3. **One-Interface Experience:** Target the Antigravity Side Panel (Sidecar + built-in Side Panel Browser).
4. **Build in Milestones:** Implement and verify one milestone at a time, update `progress.md`, and visually verify every UI milestone using `/browser`.

## Stack & Layout Map
- **Runtime:** Node.js ES modules (`node:http`, `node:fs/promises`, `node:test`) with zero runtime npm dependencies; vanilla HTML/CSS/ES-module JS in the browser.
- `src/server/` — Thin HTTP bootstrap/router (`index.mjs`), route modules (`routes/`: `shared.mjs`, `scan.mjs`, `toggles.mjs`, `install-updates.mjs`, `rules-setup.mjs`, `health-sessions.mjs`, `utilities-backup.mjs`), environment & path normalization (`environment.mjs`), scanner (`scanner.mjs`), safety/toggles/backups/trash, rules/setup, health/budgets, and `.local-data/*.json` stores.
- `src/server/routes/` — Modular API route handlers:
  - `shared.mjs` — Shared JSON response, body parsing, path/root validation, and scan-key helpers.
  - `scan.mjs` — Health/env, change-seq, projects/workspace, enriched scan builder, paths, README, and goal-finder routes.
  - `toggles.mjs` — Skill/plugin/MCP/subagent toggles, project-only isolation & exemptions, and copy/move routes.
  - `install-updates.mjs` — GitHub link/recover/refresh, updates check/apply, recommendations, leaderboard, quick-install, and upload install routes.
  - `rules-setup.mjs` — External agents registry/sync, permissions/hooks, rule document read/save, and project setup routes.
  - `health-sessions.mjs` — Duplicates, seen/pins/learned/hidden, tags, presets, preset-apply, preferences, stale review, chat-health, and walkthrough routes.
  - `utilities-backup.mjs` — Snapshot export/import/migrate, local archives, GitHub backup, trash, and self-uninstall routes.
- `src/web/` — Side Panel UI (`index.html`, `styles/*.css`, thin entry `app.js`, `core/*.js`, `views/*.js`, `modals/*.js`, `components/*.js`).
- `src/web/styles/` — Modular stylesheets loaded in exact cascade order:
  - `tokens.css` — CSS theme tokens (Dark/Light), base reset, `.card` surfaces, inputs, buttons, and core utility classes.
  - `layout.css` — Top header bar, main navigation tabs, slim budget strip, 2-row Manage bar, banners, and shell responsive rules.
  - `cards.css` — Switches, scope tabs, skill/plugin/rule cards, flex footers, badges, tags, sub-skills, and filter pills.
  - `modals.css` — Install/Settings/Smart Setup modals, slide-over docs drawer, popovers, overflow menus, toasts, and modal responsive rules.
  - `views.css` — Health Dashboard, Chat Health Coach, Rules/Setup/Permissions/Hooks, Basics 101 Academy, MCP Servers, Agents Sync, and Utilities.
- `src/web/core/` — Shared frontend plumbing (strictly relative imports, zero circular deps):
  - `state.js` — Centralized shared UI state, registries, DOM element map, and theme `localStorage` helpers.
  - `api.js` — Relative `./api/...` fetch wrapper, `AbortController` timeouts, JSON helpers, and card-collapse persistence.
  - `ui-utils.js` — Scroll-position preservation (`beginScrollLock`), deduplicated floating toasts, popovers, badge/token/HTML/tooltip helpers.
  - `workspace.js` — Shell chrome sync, environment/chat-health/recommendations/agents loaders, and project switcher controls.
- `src/web/modals/` — Top-bar modal controllers (`settings-modal.js`, `app-modals.js`).
- `src/web/views/` — View controllers & card renderers (`manage-view.js`, `manage-cards.js`, `manage-card-helpers.js`, `manage-controls.js`, `manage-handlers.js`, `setup-view.js`, `utilities-view.js`).
- `src/web/components/` — Reusable UI widgets, drawers, i18n, and feature modules (`install-modal.js`, `smart-setup-modal.js`, `docs-drawer.js`, `health-view.js`, `mcp-view.js`, `basics-guide.js`, `rule-editor.js`, `project-setup.js`, `permissions-hooks-view.js`, `agents-sync.js`, `utilities-view.js`, `trash-drawer.js`, `skill-drawer.js`, `tooltips.js`, `i18n.js`, `manage-search.js`).
- `data/recommendations.json` — Local curated tool catalog.
- `tests/*.test.mjs` — Automated Node test suites.

## Targeted Test Workflow
- **During development:** Run only the relevant suite for fast feedback:
  `node --test tests/<file>.test.mjs`
- **Before milestone sign-off:** Run the full suite (`npm test`), verify UI changes visually with `/browser` at both Side Panel (~420px) and wide widths, and update `progress.md`.

## Critical Gotchas
- **Rule Frontmatter:** Always preserve valid YAML frontmatter (`trigger: always_on | model_decision | glob | manual`, optional `globs:`) in `.agents/rules/*.md`. Never add YAML frontmatter to `GEMINI.md`, `AGENTS.md`, or `CLAUDE.md`.
- **Safe Backups & Trash:** Always create timestamped `.bak` backups in `.local-data/backups/` before overwriting `config.json`, `GEMINI.md`, `AGENTS.md`, `CLAUDE.md`, `.agents/skills.json`, `mcp_config.json`, or `sidecar.json`. Never `rm -rf` user items—always move them to Trash via `moveToTrash()`.
- **Cross-Environment Paths:** Always normalize user-entered paths with `normalizeUserPath()` (`src/server/environment.mjs`) so `Windows Local` and `Ubuntu WSL` paths work or return plain-English guidance.
- **No Unapproved Scope:** Implement only the active milestone in `docs/plans/v1.2-plan.md`.

## Recommended Antigravity Deny Rules
Configure Antigravity terminal/tool Deny rules in your environment to guard against accidental damage:
- Deny destructive shell deletes: `rm -rf`, `del /s /q`, `Remove-Item -Recurse -Force`
- Deny reading secrets: `.env`, `*.pem`, `*.key`, `*credentials*`
- Deny history-rewriting git commands: `git push --force`, `git reset --hard`

## Modular Project Rules
- UI & dark mode design (`src/web/**`): see `.agents/rules/ui-design.md`
- File safety & schema rules (`src/server/**`): see `.agents/rules/safety-and-files.md`
- Clean modular code practices: see `.agents/rules/coding-style.md`

## Context Efficiency Rules (Large Files)
- Keep all files concise and modular—target under ~500 lines for every new module across `src/server/routes/`, `src/web/core/`, `src/web/views/`, `src/web/modals/`, `src/web/components/`, and `src/web/styles/`.
- `src/server/index.mjs` is a thin HTTP router dispatching to `src/server/routes/`, `src/web/app.js` is a thin entry controller dispatching to `src/web/core/`, `src/web/views/`, `src/web/modals/`, and `src/web/components/`, and CSS is modularized under `src/web/styles/` (`tokens.css`, `layout.css`, `cards.css`, `modals.css`, `views.css` in cascade order). Keep new styles in the matching `src/web/styles/*.css` module, new frontend code in focused `src/web/core|views|modals|components/*.js` modules (using only relative `./` and `../` imports and `web-bundler.mjs`-safe named exports), and new API endpoints in the appropriate `src/server/routes/*.mjs` module.
- Run targeted tests with `node --test --test-reporter=dot tests/<file>.test.mjs` during edits.
