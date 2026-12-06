<div align="center">

**English** | [Tiếng Việt](README.vi.md)

<img src="docs/assets/social-preview.png" alt="Plugin and Skill Manager Banner" width="100%" />

# Plugin and Skill Manager

**Visual, 100% local control over AI plugins, skills, rules & context budgets**

[![License: MIT](https://img.shields.io/badge/License-MIT-38BDF8.svg)](LICENSE)
[![100% Local · Zero Telemetry](https://img.shields.io/badge/100%25%20Local-Zero%20Telemetry-34D399.svg)](PRIVACY.md)
[![Node.js 20+](https://img.shields.io/badge/Node.js-20%2B-339933.svg?logo=node.js&logoColor=white)](package.json)
[![Languages: EN / VI](https://img.shields.io/badge/Languages-English%20%7C%20Ti%E1%BA%BFng%20Vi%E1%BB%87t-818CF8.svg)](locales/)
[![Plugin Footprint: 0 skills · 0 rules · 1 sidecar](https://img.shields.io/badge/0--Token%20Plugin-0%20skills%20%C2%B7%200%20rules%20%C2%B7%201%20sidecar-F59E0B.svg)](plugin.json)

</div>

---

## The Problem & Solution (30-Second Overview)

Every always-on skill, rule file, subagent, and MCP schema you leave enabled consumes part of Antigravity's **20,000-token customization budget**—slowing down responses, crowding chat context, and burning through quota faster.

**Plugin and Skill Manager** gives you one calm, plain-English Side Panel (and companion CLI) to toggle tools On/Off per project, inspect live token budgets, resolve duplicates, and keep your workspace lean—with **zero AI calls**, **zero external API keys**, and **zero runtime npm dependencies**.

> **0-Token Plugin Footprint (`0 skills · 0 rules · 1 sidecar`):** When installed as an Antigravity plugin, Plugin and Skill Manager ships exclusively as a local Sidecar UI with zero bundled skills, rules, hooks, or MCP servers—adding **0 context tokens** to your chats.

---

## Key Features

### Simple Mode (Everyday Workflow)
- **`Manage`:** Toggle global and project plugins, standalone skills, bundled plugin sub-skills, MCP servers, and **Project-Only Mode** isolation—always with timestamped `.bak` backups and non-destructive OS Trash.
- **`Health` & Chat Health Coach:** Track dual 20,000-token budgets (**Rules** vs. **Other Customizations**), spot duplicate tools, review stale configs (>90 days), check linked GitHub repos for updates, and monitor live chat context health with 1-click handoff prompts.
- **`Setup`:** Guided visual editor for `GEMINI.md`, `AGENTS.md`, `CLAUDE.md`, and `.agents/rules/*.md` with frontmatter trigger validation (`always_on`, `model_decision`, `glob`, `manual`) and `.geminiignore` presets.
- **`Smart Setup`:** Workspace-aware tool recommendations, plain-English goal finder, and Cross-AI Quick-Apply JSON presets.
- **`Basics 101`:** Interactive beginner academy with plain-English guides, copy-paste prompts, and command reference.
- **`EN / VI`:** Instant **English** and **Tiếng Việt** switching in Settings, designed to fit cleanly inside a ~400px Side Panel as well as full desktop browsers.

### Advanced Mode (Power & Multi-Agent Tools)
- **`Online` Zero-Telemetry Directory:** Browse curated official and community skill packs directly via public GitHub APIs, inspect files safely before installing, or paste any GitHub URL/shorthand with a preview token first.
- **25+ AI Agent Adapter & `agy-manager` CLI:** Auto-detects installed AI coding agents (`Claude Code`, `Codex`, `Gemini CLI`, `Cursor`, `Copilot`, `Windsurf`, `OpenCode`, `Cline`, `Roo Code`, and more), safely syncs skills across agents, and exposes the shared `agy-manager` CLI.
- **Visual Permissions & Hooks Center:** Manage **`Deny > Ask > Allow`** rules with 1-click safety presets (`Safe Beginner`, `Balanced Coding`, `Strict Read-Only`) and inspect/edit hooks across all 6 lifecycle events.
- **Local & GitHub Backups:** Export/import secret-stripped `agy-manager-snapshot-v1` bundles, migrate existing `.gemini`/`.agents` setups, create local `.local-data/archives/` snapshots, or opt in to local-only GitHub backups via PAT or Device Flow.

---

## Installation (3 Ways)

### 1. Native Antigravity Plugin (Recommended — `0 skills · 0 rules · 1 sidecar`)
```bash
agy plugin install https://github.com/kentarovn-08/plugins-manager
```

### 2. Local Node.js Web UI
Requires **Node.js 20+** (zero external npm dependencies; `git` optional for direct clones/updates):
```bash
git clone https://github.com/kentarovn-08/plugins-manager.git
cd plugins-manager
npm start
# Open http://127.0.0.1:4318 in your browser or Antigravity Side Panel
```
To register the Sidecar inside Antigravity manually:
```bash
node scripts/install-sidecar.mjs
```

### 3. Companion CLI (`agy-manager`)
Link locally with `npm link` (or run `node src/cli/index.mjs`):
```bash
agy-manager list --scope all
agy-manager enable <id> --kind skill --scope project
agy-manager disable <id> --kind plugin
agy-manager preset apply "Safe Focus"
agy-manager doctor
```

---

## Screenshots Gallery

<table>
  <tr>
    <td width="50%" valign="top">
      <strong>Manage Tab (Dark Mode)</strong><br />
      <img src="docs/assets/preview-manage.png" alt="Manage tab showing budget strip, search, scope pills, and cards" />
    </td>
    <td width="50%" valign="top">
      <strong>Health &amp; Chat Health Coach</strong><br />
      <img src="docs/assets/preview-health.png" alt="Health tab showing dual 20k token budgets and Chat Health Coach" />
    </td>
  </tr>
  <tr>
    <td width="50%" valign="top">
      <strong>Install Modal (Online Directory)</strong><br />
      <img src="docs/assets/preview-install.png" alt="Install modal showing curated Online directory tab" />
    </td>
    <td width="50%" valign="top">
      <strong>400px Side Panel (Tiếng Việt)</strong><br />
      <img src="docs/assets/preview-vi.png" alt="Narrow 400px Side Panel view in Vietnamese" width="320" />
    </td>
  </tr>
</table>

---

## Privacy, Terms of Use & Non-Affiliation Disclaimer

- **MIT License ("AS IS"):** Released under the [MIT License](LICENSE). This software is provided **"AS IS"**, without warranty of any kind, express or implied, and without liability for data or configuration changes.
- **Independent Community Project (Non-Affiliation):** Plugin and Skill Manager is an independent open-source project and is **not affiliated with, endorsed by, or sponsored by** Google (Antigravity / Gemini), Anthropic, OpenAI, Vercel, Microsoft, or any other vendor or tool listed in the built-in directories. All product names, logos, and trademarks belong to their respective owners.
- **Third-Party Skills, Plugins & MCP Servers:** Community repositories, skills, plugins, hooks, and MCP servers installed through the Online directory or Quick-Install are authored and maintained by their respective creators. Users are solely responsible for reviewing third-party `SKILL.md` instructions, scripts, hooks, and permissions before enabling them.
- **100% Local Execution & Zero Telemetry:** Runs strictly on `127.0.0.1` with Origin/CSRF checks, single-use Quick-Install `previewToken`s, managed-root path validation, zero telemetry, and zero external analytics. See [PRIVACY.md](PRIVACY.md) and [SECURITY.md](SECURITY.md) for full details.
