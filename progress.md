# Release v1.3 Progress

Plan: [v1.3-plan.md](docs/plans/v1.3-plan.md)

Start each milestone in a fresh chat:
`/goal @docs/plans/v1.3-plan.md — implement Milestone v1.3b only`

## Milestones

- [x] **Milestone v1.3a** — Online Registry Leaderboard & Direct Zero-Telemetry Install
  - Added editable `data/registries.json` (7 verified official/community repos) + custom sources store in `.local-data/custom-registries.json`.
  - Built `src/server/leaderboard.mjs` with 24-hour GitHub cache, `x-ratelimit-remaining` guard, All Time / Trending / Hot ranking, local install status badges, and direct zero-telemetry `git clone` / zipball install.
  - Activated the 3rd Online Leaderboard sub-tab inside `+ Install` (`leaderboard-tab.js`, `install-modal.js`, `styles.css`) and verified with `node --check` + `tests/leaderboard.test.mjs` (`24/24` passing).
- [x] **Milestone v1.3b** — Multi-Agent Engine (25+ Agents) & Companion CLI
  - Added `data/agents-registry.json` covering 26 AI coding agents plus `.local-data/custom-agents.json` support (`src/server/agents-registry.mjs`, `src/server/config.mjs`) with disk auto-detection (`GET /api/agents`), custom agent CRUD (`POST/DELETE /api/agents/custom`), and safe dereferenced cross-agent skill sync with `.bak` overwrite backups (`POST /api/agents/sync`).
  - Added the collapsible **"Detected AI Agents (N)"** panel, 1-click skill sync picker, overwrite confirmation, custom path form, and skill-card **"Sync to Agent"** button (`src/web/components/agents-sync.js`, `src/web/app.js`, `src/web/styles.css`).
  - Built the `agy-manager` Node.js companion CLI (`src/cli/index.mjs`, registered in `package.json` `bin`) sharing backend modules for `list`, `enable`/`disable`, `preset list|apply`, preview-first `install`, and `doctor`, verified via `node --check`, `tests/agents-registry.test.mjs` (`5/5`), and `tests/cli.test.mjs` (`5/5`).
- [x] **Milestone v1.3c** — Permissions & Hooks Center + Advanced Utilities Tab
  - Built `src/server/permissions-hooks.mjs` with deterministic `Deny > Ask > Allow` precedence (`evaluatePermissionPrecedence()`), 1-click presets (`Safe Beginner`, `Balanced Coding`, `Strict Read-Only`), hooks scanner across `.agents/hooks.json`, `~/.gemini/config/hooks.json`, and read-only plugin hooks with risk badges, plus `.bak` safety on every save (`permissions-hooks-view.js`, integrated inside Rules & Setup).
  - Built `src/server/utilities.mjs` and `src/server/github-backup.mjs` (`stripSecretsFromObject()`, `agy-manager-snapshot-v1` export/dry-run preview/import, `migrateManualSetup()`, `.local-data/archives/` local backups with `autoBackupEnabled`, and optional local-only GitHub PAT & Device Flow backup stored in `0o600` `.local-data/github-backup-auth.json`).
  - Wired `/api/permissions*`, `/api/hooks/save`, `/api/utilities/*`, and `/api/github-backup/*` routes in `src/server/index.mjs`, added the Advanced-Mode **Utilities** tab (`utilities-view.js`, `index.html`, `app.js`, `styles.css`), and verified via `node --check`, `tests/permissions-hooks.test.mjs` (`4/4`), and `tests/utilities-backup.test.mjs` (`4/4`).
- [x] **Milestone v1.3d** — Vietnamese Localization (`vi`), Security Hardening & GitHub Launch Kit (**Release v1.3 Ready**)
  - Built `src/web/components/i18n.js` with `locales/en.json` and `locales/vi.json` (`Tiếng Việt` live toggle in Settings, English fallback, `{var}` interpolation, and `/locales/<lang>.json` serving).
  - Created `src/server/security.mjs` enforcing loopback-only binding (`assertLoopbackHost`), Origin/Referer/`Sec-Fetch-Site` CSRF protection (`validateMutatingRequestOrigin`), single-use `QuickInstallPreviewStore` `previewToken`s, and trusted project-root checks across `/api/install`, `/api/toggle/*`, `/api/duplicates/resolve`, and static/locale routes.
  - Added `scripts/audit-public.mjs` (`npm run audit:public`), bumped `package.json` to `1.3.0` (MIT), sanitized tracked personal paths, and created the open-source Launch Kit (`LICENSE`, `PRIVACY.md`, `SECURITY.md`, `CONTRIBUTING.md`, `.github/ISSUE_TEMPLATE/`, `README.md`).
  - Final Consolidated QA Pass: `node --test tests/i18n.test.mjs tests/security-audit.test.mjs` (`8/8`), full `npm test` (`149/149`), `npm run audit:public` (`PASS`), and `/browser` QA at `400x800` & `1200x850` in Dark & Light modes (`0` console errors, `0` overflow).
- [x] **Polish Pass 3** — Sidecar Bugfixes & UX Polish
  - Fixed `ENOENT` crash when toggling project plugins (`caveman`/`ponytail`) by checking actual resolved paths (`_disabled/` vs active) and clearing/setting `plugin.json` `disabled` flags in `src/server/toggles.mjs` (plus `copyItemToProject`), and deduplicated identical active toasts in `showToast()`.
  - Added `In This Project ✓` badge on Global cards also installed in the active project and a `Hide Installed in Project` filter in both `Filters ▾` and an inline Global toggle pill.
  - Restricted `Exempt from Project-Only` strictly to Global cards, clarified helper text (`Stays On when Project-Only Mode pauses your other Global tools`), fixed `health.mjs` / `duplicates.mjs` / `reconcilePluginExemptionInActiveIsolation` so exemptions take effect live on the budget bar, and surfaced `0 skills` budget-unchanged feedback.
  - Upgraded `src/server/analyzer.mjs` and `src/server/project-setup.mjs` to distinguish `Coding`, `Career`, `Marketing`, `Ops`, and `General` domains without defaulting non-coding folders to Coding, added Project Type override pills (`projectTypeByProject`) in Smart Setup & Smart `.md` Recommender, added non-coding rule templates (`writing-tone.md`, `project-context.md`, `privacy-rules.md`), and hid `CLAUDE.md` behind `"Show templates for other AI agents"` unless Claude Code is detected.
  - Pinned `.usage-snippet` (`How to use:`) directly above `.card-footer`, added consistent `12px` card spacing in `#projectSetupHost`, removed the redundant Playbook checklist card from `Setup`, and added `white-space: nowrap` to `.scope-tab` pills.
  - Verified with `node --check`, `npm test` (`166/166`), and `/browser` QA at `400x800` & `1200x850`.

---

# Release v1.2 Progress

Plan: [v1.2-plan.md](docs/plans/v1.2-plan.md)

Start each milestone in a fresh chat:
`/goal @docs/plans/v1.2-plan.md — implement Milestone v1.2a only`

## Milestones

- [x] **Milestone v1.2a** — Repo Context Diet, Top Bar & Consolidated Settings Hub (`GEMINI.md` < 150 lines, `glob`-scoped rules, `.geminiignore`, `environment.mjs` WSL/Windows detection & path normalization, `+ Install` modal, Simple/Advanced Settings Hub, and `/api/self-uninstall` guardrails)
- [x] **Milestone v1.2b** — Manage Tab UX, Tags, Presets & Static Subagents (Active-first sorting, project bulk toggles, Hide/Unhide tray, in-app Docs slide-over drawer, custom tags & scenario presets, capability synonym search, and static subagents management)
- [x] **Milestone v1.2c** — Dashboard, Selective Updater, Chat Health Coach & Clean Chat Playbook (Collapsible Dashboard refactor, Global vs. Project Placement Advisor, 90-day stale config check + `/api/stale/review`, selective GitHub updater with dirty-tree guard & `.bak` snapshots, Hybrid Chat Health Coach with companion probe + Quick Chat Check-In, and Basics 101 Traffic-Light Context Guide, Clean Chat & Milestone Handoff Playbook, and Dec 2026 ToS Note)
- [x] **Milestone v1.2d** — Smart AI Workflows & "Lean From Day 1" Project Setup (Mega-bundle sub-skill handpicking + per-skill toggles, "Describe What You Want to Do" Goal Finder + Ask AI fallback, Cross-AI Quick-Apply `skills-manager-preset-v1` JSON preview & atomic apply, "Lean From Day 1" Starter Pack with glob-scoped rules, Large `.md` Splitter, Existing Project Context Diet prompt, and unified 34px/30px control sizing)
