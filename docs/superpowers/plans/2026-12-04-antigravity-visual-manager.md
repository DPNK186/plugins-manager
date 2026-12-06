# Antigravity Visual Skills, Plugins & Rules Manager — Implementation Plan

> **For agentic workers:** Implement and verify **one milestone at a time**. Before marking any UI milestone complete, verify it visually using `/browser`.

**Goal:** Build a 100% local, zero-AI, zero-API-key visual manager for Antigravity skills, plugins, and rule files that runs in the Antigravity Side Panel (previewed locally in the project first, then registered as a native UI Sidecar in `~/.gemini/config/sidecars/` with a Side Panel Browser fallback).

**Architecture:** A lightweight Node.js ESM backend (`src/server/` using built-in `node:http`, `node:fs`, `node:zlib`, `sidecar_sdk`) serves a responsive Dark/Light Web UI (`src/web/` vanilla HTML/CSS/JS—zero build step, zero external CDN dependencies) and performs all deterministic file scanning, YAML/JSON parsing, `.bak` backups, `_disabled/` & `config.json` toggling, Trash management, optional manual unauthenticated GitHub metadata caching, and previewed Quick-Install execution.

```mermaid
graph TD
    subgraph "Antigravity Desktop (Windows 11 + WSL)"
        UI["Side Panel Web UI (380-500px & Maximized)"]
        Browser["Side Panel Browser Fallback"]
    end

    subgraph "Local Node.js Sidecar Backend"
        API["HTTP + Sidecar API (127.0.0.1)"]
        Scanner["Deterministic Scanner (Skills, Plugins, Rules, Projects)"]
        Safety["Safety Engine (.bak Backups, _disabled, WSL Trash)"]
        Intel["Zero-AI Analyzer (Compat Badges, Duplicates, Health, GitHub Cache)"]
        Installer["Quick-Install Previewer & Local Catalog"]
    end

    subgraph "WSL Filesystem (/home/your-user)"
        Global[".gemini/config/ (plugins, skills, rules, config.json, projects)"]
        Project["Active Project (.agents/, GEMINI.md, AGENTS.md, README/PLAN)"]
        Trash["~/.local/share/Trash + Windows Explorer Link"]
    end

    UI <--> API
    Browser <--> API
    API --> Scanner
    API --> Safety
    API --> Intel
    API --> Installer
    Scanner --> Global
    Scanner --> Project
    Safety --> Global
    Safety --> Project
    Safety --> Trash
```

**Tech Stack:** Node.js (`v26.13.0` ESM, built-in `http`/`fs`/`path`/`zlib`/`child_process`), `sidecar_sdk`, plain HTML5/CSS3/ES2022 JS (no build step, CSP-safe), `node:test` for unit/integration tests.

## Global Constraints
- **Zero AI / Zero API Keys:** No LLM calls and no API keys required anywhere. Public unauthenticated GitHub metadata lookups are strictly manual ("Refresh GitHub Data"), cached locally for 24 hours, and rate-limit aware.
- **Novice-First Language (ELI5):** Plain English labels, delayed hover tooltips (with Settings toggle), and friendly error messages; never expose raw stack traces or developer jargon in the UI.
- **UI Palette & Layout:** Default Dark Mode (`#0F1117` background, `#171A23` cards, `#262B38` borders, `#F3F4F6` text, `#9CA3AF` secondary, `#60A5FA` accent) + Dark/Light toggle; responsive for `380–500px` Side Panel and maximized view with zero horizontal scrolling; uniform card heights with 2–3 line description clamps ("Show more / Show less") and flush bottom-aligned card footers.
- **File Safety:** Never permanently delete (move to `~/.local/share/Trash` with 1-click Restore + "Show in File Explorer"); toggle standalone skills via `_disabled/`; toggle plugins via `config.json` + per-project `.agents/skills.json` skill filtering; auto-save timestamped `.bak` backups before overwriting `GEMINI.md`, `AGENTS.md`, `config.json`, `sidecar.json`, or generated project docs; validate `trigger:` YAML frontmatter on `rules/*.md` (and never add frontmatter to `GEMINI.md` / `AGENTS.md`).

## Review Focus
1. **WSL + Windows Path Boundary:** Dragging files from Windows Explorer, opening Trash in `explorer.exe`, or running Quick-Install commands across WSL/Windows must cleanly resolve paths.
2. **Corrupt or Missing Configs:** Missing `.agents/` folders, empty `skills/`, missing `.git/config`, or malformed `SKILL.md` YAML must show a friendly empty state or warning badge—never crash the scanner.
3. **Safe Config & Doc Edits:** Toggling plugins, customizing project sub-skills, saving rules, or generating Project Setup `.md` files must preserve unrelated keys and create a `.bak` backup first.
4. **Uniform Narrow Side Panel Layout:** Compact title-row controls (Toggle Switch + Trash icon + Pin icon), clamped descriptions, bottom-pinned card footers, and delayed tooltips must fit `380px` width without horizontal scrollbars.
5. **Rate-Limit & Command Safety:** GitHub refreshes must never run automatically on load, must respect `x-ratelimit-remaining` + 24h cache, and Quick-Install commands must show a plain-English preview before executing.

---

## Milestone 1: Shell, Scanner & Project Switcher ✅ (Completed & Committed `c203f1e`)
- Local HTTP server (`src/server/index.mjs`), YAML frontmatter parser (`src/server/yaml-lite.mjs`), deterministic scanner & Antigravity project auto-discovery (`src/server/scanner.mjs`), Dark/Light Side Panel UI (`src/web/`), and `sidecar.json` + `scripts/install-sidecar.mjs`.

## Milestone 2: Core Management ✅ (Completed & Committed `30a63b8`)
- Drag-and-drop & file/folder picker installer (`.zip`, folders, `SKILL.md`), Global ↔ Project skill moves, standalone `_disabled/` toggles, plugin `config.json` toggles + per-project `.agents/skills.json` sub-skill filtering, safe WSL Trash with 1-click Restore & "Show in File Explorer", and live SSE "New" install watcher badges.

---

## Milestone 3: Card Polish, Pins, Learning Mode, Rule Editor & Pro Project Setup Hub

### Task 3.1: Card Layout Cleanup, Aligned Footers, Pinning & Hover Tooltips
- **Files:** `src/server/preferences.mjs`, `src/server/scanner.mjs`, `src/server/index.mjs`, `src/web/styles.css`, `src/web/app.js`, `src/web/components/tooltips.js`, `tests/preferences.test.mjs`
- **Deliverable:**
  - **Pin/Unpin Persistence:** Pin/Unpin icon button on every skill and plugin card (Global & Project). Pinned items sort to the top of their section and persist in `<dataDir>/pins.json`.
  - **Compact, Uniform Card Controls:** Replace `"Turn On"`/`"Turn Off"` text buttons with a clean **Toggle Switch**, replace `"Move to Trash"` with a compact **Trash Bin icon button**, and place both (+ Pin icon) in a consistent action row directly below the title (above the description).
  - **Uniform Card Heights & Aligned Footers:** Flex-column card layout (`margin-top: auto` on footer) so `"Customize X skills for this project"` stays flush at the bottom of every card; clamp descriptions to 2–3 lines with a **"Show more / Show less"** toggle.
  - **Sub-Skill Card Cleanup:** Inside expanded plugin cards, move the per-project control to the top row next to the sub-skill title and rename it to a plain-English **"Use in this project"** On/Off toggle switch.
  - **Learn-on-the-Go Delayed Hover Tooltips & Settings Toggle:** Delayed hover tooltips (`~450ms` hover pause) explaining technical/abbreviated terms, buttons, and badges in ELI5 plain English, plus a Settings toggle (`<dataDir>/preferences.json`) to turn tooltips On/Off.
- **Verify:** Unit tests for pin/preferences persistence + `/browser` visual check verifying uniform card alignment, toggle switches, clamped descriptions, and 400px Side Panel responsiveness.

### Task 3.2: Beginner "Basics 101" Guide & Per-Skill ELI5 Walkthroughs
- **Files:** `src/server/learning.mjs`, `src/web/components/basics-guide.js`, `src/web/components/skill-drawer.js`, `tests/learning.test.mjs`
- **Deliverable:**
  - **"Basics 101" Tab:** Plain-English interactive guide explaining what **Skills**, **Plugins**, and **Rules** are, how people managed them manually before this app, and Global vs. Project scope.
  - **Per-Skill ELI5 Walkthroughs & Learned Tracker:** Deterministic parser extracts plain-English summary, "When to use it", and copy-paste example prompts from `SKILL.md` / `plugin.json` into a clean drawer, with a persistent **"Mark as Learned"** progress tracker (`<dataDir>/learned.json`).
- **Verify:** Unit tests for deterministic prompt/summary extraction + `/browser` walkthrough check.

### Task 3.3: Visual Rule Editor & Pro Project Setup Hub (`.md` Recommender + Beginner Playbook)
- **Files:** `src/server/rules-editor.mjs`, `src/server/project-setup.mjs`, `src/web/components/rule-editor.js`, `src/web/components/project-setup.js`, `tests/rules-setup.test.mjs`
- **Deliverable:**
  - **Visual Rule Editor:** Edit `GEMINI.md`, `AGENTS.md`, and `.agents/rules/*.md` visually with a `trigger:` dropdown (`always_on`, `model_decision`, `glob`, `manual`) for `rules/*.md` only, strict validation (forbidding YAML frontmatter on `GEMINI.md`/`AGENTS.md`), and automatic `.bak` backup before every save.
  - **Smart `.md` File Recommender & Creator:** Plain-English explanations and customizable starter templates for `GEMINI.md`, `AGENTS.md`, `.agents/rules/*.md` (UI, safety, coding style), `README.md`, `ARCHITECTURE.md` / `PLAN.md`, and `.gitignore`, showing which files already exist vs. are recommended for the active project.
  - **Interactive "How to Start a Project Properly" Playbook:** Step-by-step beginner checklist modeled on our own workflow (`tool check & git init` → `.gitignore` & project `.md` rules → `/plan /grill-me` → milestone-by-milestone `/goal`, `/browser` visual verification, and Git checkpoint commits).
- **Verify:** Unit tests for YAML validation, `.bak` backups, and template creation + `/browser` visual verification.

---

## Milestone 4: Intelligence Without AI & GitHub Metadata

### Task 4.1: Native Compatibility Badges
- **Files:** `src/server/analyzer.mjs`, `tests/analyzer.test.mjs`
- **Deliverable:** Deterministic classifier tagging every item as **Native Antigravity**, **Universal**, or **Ported** based on manifest/frontmatter/hook layout, with delayed ELI5 hover tooltips explaining each badge.
- **Verify:** Unit tests covering each classification rule.

### Task 4.2: GitHub Source, Owner & Star Counter (24h Cached, Rate-Limit Safe)
- **Files:** `src/server/github-meta.mjs`, `src/web/app.js`, `tests/github-meta.test.mjs`
- **Deliverable:**
  - Automatically detects GitHub repo URLs locally from each skill/plugin's `.git/config`, `plugin.json`, `package.json`, or `SKILL.md` links.
  - Displays clickable **GitHub Repo link**, **Owner/Author**, and cached **Star count** right on the card and handbook drawer (or a clean **"Local / No Repo Linked"** badge if none exists).
  - **24-Hour Cache & Rate-Limit Protection:** Never auto-fetches GitHub on page load; provides a manual **"Refresh GitHub Data"** button that caches results locally for 24 hours (`<dataDir>/github-cache.json`) and gracefully stops with an ELI5 notice if `x-ratelimit-remaining` hits `0` (60 req/hr unauthenticated limit).
- **Verify:** Unit tests with mocked GitHub responses + rate-limit header test + local repo URL extraction tests.

### Task 4.3: Duplicate Detector & Context-Bloat Health Advisor
- **Files:** `src/server/duplicates.mjs`, `src/server/health.mjs`, `src/web/components/health-view.js`, `tests/duplicates-health.test.mjs`
- **Deliverable:**
  - **Duplicate Detector:** Finds overlapping skill names/descriptions across plugins and standalone folders, displays an ELI5 side-by-side comparison table, and provides a 1-click **"Keep Winner & Disable Duplicates"** button.
  - **Health Advisor:** Checks rule file sizes against Antigravity's `24 KB` per-file cap and `20,000`-token aggregate rules budget, flags stale/unused items, and offers 1-click cleanup suggestions.
- **Verify:** Full unit test suite + `/browser` visual verification of cards, comparison tables, and 400px Side Panel responsiveness.

---

## Milestone 5: Recommended / Discover Tab & Quick-Install Command Box

### Task 5.1: Curated "Recommended" Catalog & Discover Tab
- **Files:** `data/recommendations.json`, `src/server/recommendations.mjs`, `src/web/components/recommended-view.js`, `tests/recommendations.test.mjs`
- **Deliverable:**
  - Local, user-editable `data/recommendations.json` catalog featuring high-value Antigravity skills, plugins, MCP servers, and tools for beginners and power users.
  - **"Recommended" Tab:** Displays each entry's ELI5 "Why it's useful" summary, category tag, clickable GitHub repo link, project owner, cached star count, **"Already Installed"** badge when matched against local scans, and a 1-click **"Prepare Install"** button that pre-fills the Quick-Install bar or opens its install guide.
- **Verify:** Unit tests for local installation matching and catalog loading + `/browser` visual check.

### Task 5.2: Quick-Install Command & URL Box (With Safe Preview)
- **Files:** `src/server/quick-install.mjs`, `src/web/components/quick-install.js`, `tests/quick-install.test.mjs`
- **Deliverable:**
  - Compact **"Quick Install"** bar at the top of the manager accepting pasted README commands or links (`agy plugin install <url>`, `git clone <github-url>`, `npx ...`, or PowerShell/CLI install commands).
  - **Safe Preview Before Running:** Deterministically parses what was pasted, shows a plain-English preview card explaining exactly what command/URL will run and whether it targets Global or This Project, and executes cleanly only when the user clicks **"Confirm & Install"**, refreshing the scan and flagging the result as **"New"**.
- **Verify:** Unit tests for command/URL parser & preview generation + `/browser` visual check + native Sidecar installation check (`node scripts/install-sidecar.mjs` when ready).
