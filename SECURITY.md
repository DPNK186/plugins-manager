# Security Policy

## Local Security Model
Plugin and Skill Manager edits configuration files on your machine, so safety and containment are built into every layer:

1. **Loopback-Only Binding:** The HTTP server strictly enforces loopback addresses (`127.0.0.1`, `localhost`, `::1`) via `assertLoopbackHost()` and refuses to bind to `0.0.0.0` or public interfaces.
2. **Cross-Origin (CSRF) Protection:** Mutating requests (`POST`, `PUT`, `DELETE`, `PATCH`) validate `Host`, `Origin`, `Referer`, and `Sec-Fetch-Site` headers via `validateMutatingRequestOrigin()`.
3. **Preview-Before-Run Tokens:** Quick-Install commands require a preview step (`/api/quick-install/preview`) that issues a short-lived single-use `previewToken` bound to the exact command and target scope before `/api/quick-install/run` can execute.
4. **Managed-Root & Symlink Guards:** File reads, cross-agent skill syncs, and Trash moves verify paths against trusted project and Antigravity roots (`resolveTrustedProjectDir`, `isInsideRealManagedRoots`) and skip `.git`, `.env*`, and escaping symlinks.
5. **Non-Destructive Edits:** Overwriting `config.json`, `GEMINI.md`, `AGENTS.md`, `CLAUDE.md`, `.agents/skills.json`, `mcp_config.json`, `permissions.json`, `hooks.json`, or synced skill directories creates timestamped `.bak` backups first. Removals move items to your OS Trash via `moveToTrash()` rather than permanently deleting them.
6. **Permission Precedence:** The Permissions & Hooks Center enforces **`Deny > Ask > Allow`**, and plugin-bundled hooks are always marked read-only.

## Reporting a Vulnerability
Please **do not** open a public GitHub issue for security vulnerabilities.
Instead, report security issues privately through GitHub Security Advisories ([Report a vulnerability](https://github.com/kentarovn-08/plugins-manager/security/advisories/new)) and include:
- Steps to reproduce the issue
- Affected file(s) or endpoint(s)
- Any suggested remediation if known

We aim to acknowledge reports within 72 hours and coordinate a fix before public disclosure.
