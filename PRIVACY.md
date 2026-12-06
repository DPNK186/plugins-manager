# Privacy Policy & Zero-Telemetry Guarantee

Plugin and Skill Manager is designed to run **100% locally on your computer** with **zero AI API calls**, **zero analytics**, and **zero central servers**.

## What Stays on Your Computer
- **No AI / LLM Calls:** All folder scanning, token estimation, duplicate detection, health checks, and preset matching run offline in Node.js using deterministic rules.
- **No Telemetry or Tracking:** The app never sends usage analytics, crash reports, file paths, or skill lists to any third-party telemetry service.
- **Local Runtime Data (`.local-data/`):** Preferences, tags, presets, backups (`.bak`), archives, and optional GitHub auth tokens are stored only on your local disk inside `.local-data/` (which is gitignored).
- **Automatic Secret Stripping:** Exporting snapshots (`agy-manager-snapshot-v1`) or pushing a backup automatically removes secret keys and redacts credential-like strings (`ghp_`, `github_pat_`, `sk-`, `AIza`, `AKIA`, private keys).

## Opt-In Network Calls (Directly to GitHub Only)
By default, Plugin and Skill Manager makes **zero outbound network requests** until you explicitly trigger one of these optional features:

| Feature | Destination | Purpose | Trigger |
| :--- | :--- | :--- | :--- |
| Online Registry Leaderboard | `api.github.com` | Reads public repository stars, descriptions, and update dates for listed skill packs (cached locally for 24 hours). | Opening or refreshing the Online Leaderboard tab |
| Direct GitHub Install | `github.com` / `codeload.github.com` | Clones or downloads a zipball of a repository you explicitly choose to install. | Clicking **Install** or running `agy-manager install --yes` |
| GitHub Metadata Check / Updates | `api.github.com` / `github.com` | Checks linked repo commit dates or runs `git pull` when you ask to check/update. | Clicking **Check for Updates** or **Refresh GitHub Info** |
| Optional Local-Only GitHub Backup | `api.github.com` / `github.com/login/device/*` | Authenticates directly with GitHub via your own PAT or OAuth App Client ID and stores snapshots in your own repository under `backups/`. | Connecting & clicking **Push** / **Restore** in the Utilities tab |

## Credential Storage (`github-backup-auth.json`)
If you opt in to GitHub Backup, your token is saved only at `.local-data/github-backup-auth.json` with restrictive file permissions (`0o600` on Linux/macOS), is excluded from all snapshot exports, and can be deleted anytime via **Disconnect**.
