---
trigger: glob
globs: src/server/**
description: Safe local file operations, non-destructive toggles, and strict Antigravity rule validation.
---

# File Safety & Antigravity Schema Rules

- **Never Permanently Delete:** Deleting a skill or plugin from the UI must move it to the OS Recycle Bin (never `rm -rf` or permanent unlink).
- **Safe On/Off Toggling:** Disabling a skill or plugin moves it into a sibling `_disabled/` directory and restores it cleanly when re-enabled.
- **Rule File Validation:** When creating or editing files inside `.agents/rules/` or `~/.gemini/config/rules/`, always preserve and validate required YAML frontmatter (`trigger: always_on | model_decision | glob | manual`). Never add YAML frontmatter to `GEMINI.md` or `AGENTS.md`.
- **Automatic Backups:** Before overwriting any existing `GEMINI.md`, `AGENTS.md`, or `sidecar.json`, save a timestamped `.bak` copy in a local backup folder so the user can undo mistakes with one click.
