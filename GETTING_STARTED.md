<div align="center">

[Back to README (English)](README.md) · [README (Tiếng Việt)](README.vi.md)

# First 5 Minutes with Plugin and Skill Manager

**Never touched AI plugins or hidden config folders before? You're in the right place.**

</div>

No terminal wizardry required. No raw JSON surgery. This short walkthrough gets you from *"Wait, where did it go?"* to a faster, cleaner Antigravity setup in about five minutes.

---

## Wait, what even are these things? (30-Second Cheat Sheet)

Before flipping switches, here is what those five words actually mean in plain English:

- **Plugin:** A packaged toolbox that can bundle skills, rules, MCP tools, or a Side Panel screen into a single install.
- **Skill:** A reusable instruction recipe (`SKILL.md`) that teaches your AI how to handle a specific job—like reviewing code or writing tests.
- **Rule (`.md`):** Standing house rules (like `GEMINI.md` or `.agents/rules/*.md`) that tell your AI how to behave in a project.
- **MCP:** A connector that lets your AI talk to external apps, databases, or local tools.
- **Token Budget:** Every tool you leave turned on takes up space in your AI's short-term memory—even when you aren't using it. Antigravity gives **Rules** and **Other Customizations** separate **20,000-token budgets**.

---

## Step 1: Where did it go after I installed it?

Installing an Antigravity plugin does not pop up a giant desktop icon, so it's normal to wonder where it went.

### If you installed it as an Antigravity Plugin
*(via `agy plugin install https://github.com/kentarovn-08/plugins-manager` or `node scripts/install-sidecar.mjs`)*

1. Look at Antigravity's **Side Panel** (the auxiliary pane on the right side of the editor) and open the panel switcher.
2. Select **Plugin and Skill Manager**.
3. Don't see it yet? Reload Antigravity once, or simply ask Antigravity in chat:
   > *"Open the Plugin and Skill Manager side panel"*

### If you are running it locally via Node.js
1. Start the local server with `npm start` inside the repo folder.
2. Open **`http://127.0.0.1:4318`** in your regular web browser—or paste that URL into Antigravity's built-in Side Panel browser.

---

## Step 2: Your first 60 seconds (`Manage` tab)

You land on the **`Manage`** tab. Think of this as a circuit breaker box for your AI tools.

1. **Pick your project in the top bar:** Use the project dropdown at the top to choose which folder you are working in. Click **`↻`** to auto-sync with the workspace currently open in Antigravity, or click **`+`** to paste a project folder path.
2. **Glance at the 1-line Budget Strip:** Right under the main tabs, a slim bar tells you how full your customization budget is. If it turns yellow or red, click **`View →`** to jump straight to what's taking up room.
3. **Flip unused tools Off:** See 10 skills you installed out of curiosity last week? Flip their switches **Off**. You do not need to touch a single hidden JSON file.
4. **Read `Docs` without opening 8 GitHub tabs:** Forgot what `some-mystery-skill` actually does? Click any card title or its **`Docs`** button to read its README and instructions right inside the app.
5. **Not sure what to turn on?** You don't have to guess:
   - Click **`Presets ▾`** to apply a saved setup (or save your own once things feel just right).
   - Click **`✨ Smart Setup`** to get suggestions tailored to your current project folder—or just type your goal in plain English and let it suggest matching tools.

---

## Step 3: Working on two different projects?

Writing a resume or organizing notes shouldn't load your 24 coding tools.

When you switch to a non-coding project (or a totally different codebase), look at the **`Manage`** bar and flip **`Project-Only`** to **On**:

- **What it does:** It safely pauses your **Global** skills, skill plugins, and MCPs while you work in this project—and automatically restores them when you turn **`Project-Only`** back **Off**.
- **Why IDE helpers stay On:** Visual helpers like **`agy-powertools`**, **`agy-bookmarks`**, **`usage-monitor`**, and **Plugin and Skill Manager** itself stay active automatically. They power your Side Panel UI rather than stuffing coding prompts into your AI's context.
- **What `Exempt from Project-Only` means:** Have one favorite Global plugin you *always* want active, even when `Project-Only` pauses everything else? Click **`Exempt from Project-Only`** on that Global plugin's card to pin it On.

---

## Step 4: "Why does my AI suddenly feel forgetful?" (`Health` tab)

If your AI starts ignoring rules halfway through a conversation, burning through weekly quota, or feeling sluggish, open the **`Health`** tab.

1. **Check both 20,000-token budgets:** See your live **Rules** budget and **Other Customizations** budget side by side, plus clear warnings if one big plugin or always-on rule is hogging the room.
2. **Fix duplicate tools:** Have the same skill installed both Globally and inside your Project? **`Health`** flags duplicates so you aren't paying the memory cost twice (it also highlights stale configs older than 90 days and checks linked GitHub repos for updates).
3. **Use Chat Health Coach:** Click **`Check Chat Health`** to check if your *current conversation* itself has grown too bloated. It tells you when it's time to run `/compact` or start a fresh chat—and gives you a **1-click handoff prompt** so you don't lose your place.

---

## Step 5: "What if I accidentally break something?"

Take a deep breath—this app is built to be forgiving.

- **Automatic `.bak` backups:** Every time the manager edits a config file for you, it saves a timestamped `.bak` backup first in `.local-data/backups/`.
- **Non-destructive Trash Bin:** Deleted a skill or plugin by mistake? Nothing is permanently erased. Open **`Settings` → `Open Trash`** to bring it back in one click.
- **100% local & zero telemetry:** Everything runs strictly on your own computer (`127.0.0.1`) with zero AI calls, zero external API keys, and zero tracking.
- **Stay in Simple Mode as long as you want:** Out of the box, the app starts in **Simple Mode** (`Manage`, `Health`, and `Setup`). You never *have* to leave it. Only switch to **Advanced Mode** (**`Settings` → Workspace Mode**) if you later decide you want **`Setup` Permissions & Hooks**, **`Utilities`** (syncing across 25+ AI coding agents, archives, and migration), the **`Online`** skill directory, or the `agy-manager` CLI.

---

## Need more help inside the app?

Look at the top bar and click **`Basics 101`** anytime for quick plain-English explanations, copy-paste starter prompts, and a cheat sheet of Antigravity basics.

You can also hover your mouse over almost any button or badge for a plain-English tooltip, or switch instantly between **English** and **Tiếng Việt** in **`Settings`**.
