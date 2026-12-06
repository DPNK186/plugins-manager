<div align="center">

**English** | [Tiếng Việt](README.vi.md)

<img src="docs/assets/social-preview.png" alt="Plugin and Skill Manager Banner" width="100%" />

# Plugin and Skill Manager

**Calm, plain-English control over your Antigravity plugins, skills, rules & token budgets — 100% local.**

[![License: MIT](https://img.shields.io/badge/License-MIT-38BDF8.svg)](LICENSE)
[![100% Local · Zero Telemetry](https://img.shields.io/badge/100%25%20Local-Zero%20Telemetry-34D399.svg)](PRIVACY.md)
[![Node.js 20+](https://img.shields.io/badge/Node.js-20%2B-339933.svg?logo=node.js&logoColor=white)](package.json)
[![Languages: EN / VI](https://img.shields.io/badge/Languages-English%20%7C%20Ti%E1%BA%BFng%20Vi%E1%BB%87t-818CF8.svg)](locales/)
[![Plugin Footprint: 0 skills · 0 rules · 1 sidecar](https://img.shields.io/badge/0--Token%20Plugin-0%20skills%20%C2%B7%200%20rules%20%C2%B7%201%20sidecar-F59E0B.svg)](plugin.json)

</div>

> **New to Antigravity or AI plugins?** Start with the **[5-Minute Beginner's Guide (`GETTING_STARTED.md`)](GETTING_STARTED.md)** — plain English, zero jargon, click-by-click.

---

## Why This Exists

If you use Antigravity for more than a week, at least one of these has probably happened to you:

- **You installed 12 cool plugins you saw online.** Now your AI feels slower, forgets your instructions, and your weekly quota somehow vanished by Tuesday.
- **You're working on a writing or career project,** yet 30 coding skills are still quietly loading in the background.
- **You want to turn just one thing off,** so you're told to dig into hidden `~/.gemini/config/` and `.agents/` folders and edit raw JSON without breaking everything.
- **Every time you wonder what a skill actually does,** you end up opening 8 GitHub tabs just to read its README.

**Plugin and Skill Manager** replaces that guesswork with one calm Side Panel (and optional CLI). Flip switches On/Off per project, see what's eating your **20,000-token customization budget**, spot bloated chats early, and keep your setup clean—with **zero AI calls**, **zero external API keys**, and **zero runtime npm dependencies**.

> **Yes, we noticed the irony (`0 skills · 0 rules · 1 sidecar`):** A plugin manager shouldn't add to your context bloat. When installed as an Antigravity plugin, Plugin and Skill Manager runs purely as a local Sidecar UI with zero bundled skills, rules, hooks, or MCP servers—adding **0 context tokens** to your chats.

---

## What Problem Does It Solve?

Start in **Simple Mode** with just **`Manage`** and **`Health`** (plus **`Setup`** when you want to edit rules). Unlock **Advanced Mode** in **`Settings`** only if and when you want power-user tools.

### Simple Mode (Everyday Workflow — Start Here)
- **Flip switches instead of editing JSON (`Manage`):** Turn global and project plugins, standalone skills, bundled plugin sub-skills, and MCP servers On/Off with one click. Every edit makes a timestamped `.bak` backup first, and deleted items go to a safe, recoverable Trash Bin.
- **Keep coding tools out of non-coding projects (`Project-Only` Mode):** Working on notes or a resume? Flip **`Project-Only`** On to pause Global skills, skill plugins, and MCPs for that folder and restore them automatically when you leave—while IDE UI helpers (like `agy-powertools` or this Side Panel) stay active, and any favorite Global plugin can be marked **`Exempt from Project-Only`**.
- **Read docs in-app & stop guessing what to enable:** Click **`Docs`** on any card to read its local README without leaving your editor, apply or save **`Presets`**, or open **`✨ Smart Setup`** for project-aware recommendations, a plain-English goal finder, and Cross-AI Quick-Apply JSON.
- **Catch bloated budgets & chats before they burn your quota (`Health` & Chat Health Coach):** Watch Antigravity's dual **20,000-token budgets** (**Rules** vs. **Other Customizations**), clear out duplicate or stale (>90 days) tools, check linked GitHub repos for updates, and run **Chat Health Coach** to know when to `/compact` or start fresh with a 1-click handoff prompt.
- **Edit rules without breaking frontmatter (`Setup`):** Visually edit `GEMINI.md`, `AGENTS.md`, `CLAUDE.md`, and `.agents/rules/*.md` with built-in YAML trigger checks (`always_on`, `model_decision`, `glob`, `manual`) and `.geminiignore` presets.
- **Built-in beginner help & instant `EN / VI`:** Open **`Basics 101`** in the top bar anytime for plain-English guides and copy-paste prompts, or switch between **English** and **Tiếng Việt** in **`Settings`**. Built to fit cleanly in a ~400px Side Panel or a full browser window.

### Advanced Mode (Unlock Whenever You're Ready)
- **Try new skills without sending telemetry anywhere (`Online` Directory):** Browse curated official and community skill packs via public GitHub APIs, inspect files before installing, or paste any GitHub URL/shorthand behind a single-use `previewToken`.
- **Add guardrails before an AI runs risky commands (`Setup` Permissions & Hooks):** Manage **`Deny > Ask > Allow`** rules with 1-click safety presets (`Safe Beginner`, `Balanced Coding`, `Strict Read-Only`) and inspect or edit hooks across all 6 lifecycle events.
- **Manage 25+ AI coding agents & use the CLI (`Utilities` & `agy-manager`):** Auto-detect installed agents (`Claude Code`, `Codex`, `Gemini CLI`, `Cursor`, `Copilot`, `Windsurf`, `OpenCode`, `Cline`, `Roo Code`, and more), sync skills safely across them, or script toggles with `agy-manager`.
- **Back up & move setups safely:** Export/import secret-stripped `agy-manager-snapshot-v1` bundles, migrate existing `.gemini`/`.agents` folders, create local `.local-data/archives/` snapshots, or opt in to local-only GitHub backups via PAT or Device Flow.

---

## Installation (3 Ways)

### 1. Native Antigravity Plugin (Recommended — `0 skills · 0 rules · 1 sidecar`)
```bash
agy plugin install https://github.com/kentarovn-08/plugins-manager
```
*(After installing, check the [5-Minute Beginner's Guide](GETTING_STARTED.md#step-1-where-did-it-go-after-i-installed-it) to open the Side Panel.)*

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
