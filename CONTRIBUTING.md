# Contributing to Plugin and Skill Manager

Thank you for helping make Antigravity and multi-agent customization safer and easier for everyone! Repository: <https://github.com/kentarovn-08/plugins-manager>

## Project Principles
- **Zero Runtime Dependencies:** Keep the backend on standard Node.js ES modules (`node:http`, `node:fs/promises`, `node:test`) and the frontend in vanilla HTML/CSS/ES modules.
- **Zero AI / Zero Telemetry:** Never add LLM SDKs, API-key requirements, or analytics calls.
- **Novice-First Plain English:** Keep labels, tooltips, and errors calm, clear, and free of developer jargon.

## Local Development & Testing
```bash
# Start the local manager UI (http://127.0.0.1:4318)
npm start

# Run a targeted test file during development
node --test tests/<suite>.test.mjs

# Run the full test suite before opening a PR
npm test

# Verify zero leaked secrets or personal paths
npm run audit:public
```

## Common Ways to Contribute

### 1. Add a Supported AI Coding Agent
Edit `data/agents-registry.json` and add an entry with:
- `id`: unique kebab-case identifier
- `name`: display name
- `globalSkillsDir`, `projectSkillsDir`, `detectDirs`: standard locations
- `formatNotes`: one plain-English sentence explaining where the agent reads skills

### 2. Add a Curated Leaderboard Registry Source
Edit `data/registries.json` with a verified official or community repository (`owner`, `repo`, `name`, `category`, `kind`, `summary`).

### 3. Add or Improve a Translation (`locales/`)
1. Copy `locales/en.json` to `locales/<code>.json` (or update `locales/vi.json`).
2. Keep every dotted key and `{placeholder}` token identical to `locales/en.json`.
3. Add the language option to `src/web/index.html` and `SUPPORTED_LOCALES` in `src/web/components/i18n.js`.
4. Run `node --test tests/i18n.test.mjs` to confirm key and placeholder parity.

## Pull Request Checklist
- [ ] `npm test` passes cleanly
- [ ] `npm run audit:public` reports `[PASS]`
- [ ] UI changes work cleanly at both ~400px Side Panel width and desktop widths in Dark & Light modes
