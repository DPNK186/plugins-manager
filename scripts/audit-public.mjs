#!/usr/bin/env node
import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';

const execFileAsync = promisify(execFile);

const SAFE_PLACEHOLDER_USERS = new Set([
  'user',
  'your-user',
  'username',
  'example',
  'demo',
  'alice',
  'bob',
  'foo',
  'bar',
  'nosuchuser',
  'test',
  'runner',
  'vscode',
  'admin',
  '<user>',
]);

const SAFE_EMAIL_DOMAINS = new Set([
  'example.com',
  'example.org',
  'example.net',
  'localhost',
  'noreply.github.com',
  'users.noreply.github.com',
]);

const BLOCKED_FILENAME_PATTERNS = [
  { label: 'Environment secret file (.env)', re: /(^|\/)\.env(\.(?!example$)[^/]+)?$/i },
  { label: 'Private key / certificate (.pem/.key)', re: /\.(pem|key|p12|pfx)$/i },
  { label: 'Credentials file', re: /(^|\/).*credentials.*\.(json|txt|ya?ml)$/i },
  { label: 'Local GitHub backup auth file', re: /(^|\/)github-backup-auth\.json$/i },
  { label: 'Local runtime data directory', re: /(^|\/)\.local-data\//i },
  {
    label: 'Private screenshot outside docs/assets',
    re: /^(?!docs\/assets\/|assets\/).*\.(png|jpe?g|webp)$/i,
  },
];

const SECRET_CONTENT_PATTERNS = [
  { label: 'GitHub Fine-Grained PAT', re: /github_pat_[A-Za-z0-9_]{12,}/g },
  { label: 'GitHub OAuth/PAT token', re: /gh[pousr]_[A-Za-z0-9]{12,}/g },
  { label: 'API secret key (sk-)', re: /\bsk-[A-Za-z0-9_-]{16,}/g },
  { label: 'Google API key (AIza)', re: /AIza[0-9A-Za-z_-]{20,}/g },
  { label: 'AWS Access Key ID', re: /AKIA[0-9A-Z]{16}/g },
  { label: 'Private key block', re: /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----/g },
];

/**
 * Checks file paths for blocked secret, runtime, or private screenshot artifacts.
 */
export function auditFilePaths(files = []) {
  const findings = [];
  for (const rawFile of files) {
    const file = String(rawFile || '').replace(/\\/g, '/');
    if (!file) continue;
    for (const rule of BLOCKED_FILENAME_PATTERNS) {
      if (rule.re.test(file)) {
        findings.push({
          kind: 'blocked-file',
          file,
          label: rule.label,
          detail: `Blocked tracked path "${file}" (${rule.label}).`,
        });
      }
    }
  }
  return findings;
}

/**
 * Scans text content for tokens, private keys, personal emails, and hardcoded local user paths.
 */
export function auditContent(text, filePath = '<input>', { allowTestFixtures = false } = {}) {
  const findings = [];
  const normalizedPath = String(filePath || '').replace(/\\/g, '/');
  const isTestFile = allowTestFixtures && /^tests\/.+\.test\.mjs$/.test(normalizedPath);
  const isSelfAuditScript = allowTestFixtures && normalizedPath === 'scripts/audit-public.mjs';

  if (isSelfAuditScript) {
    return findings;
  }

  const lines = String(text || '').split(/\r?\n/);

  lines.forEach((line, idx) => {
    const lineNum = idx + 1;

    if (!isTestFile) {
      for (const rule of SECRET_CONTENT_PATTERNS) {
        rule.re.lastIndex = 0;
        if (rule.re.test(line)) {
          findings.push({
            kind: 'secret',
            file: normalizedPath,
            line: lineNum,
            label: rule.label,
            detail: `${normalizedPath}:${lineNum} matched ${rule.label}.`,
          });
        }
      }
    }

    const emailMatches = line.match(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g) || [];
    for (const email of emailMatches) {
      const domain = email.split('@')[1]?.toLowerCase() || '';
      if (!SAFE_EMAIL_DOMAINS.has(domain) && !isTestFile) {
        findings.push({
          kind: 'personal-email',
          file: normalizedPath,
          line: lineNum,
          label: 'Personal email address',
          detail: `${normalizedPath}:${lineNum} contains email "${email}".`,
        });
      }
    }

    const unixHomeRe = /(?:^|[^A-Za-z0-9_])\/(?:home|Users)\/([A-Za-z0-9._<>-]+)/g;
    let m;
    while ((m = unixHomeRe.exec(line)) !== null) {
      const user = String(m[1] || '').toLowerCase();
      if (!SAFE_PLACEHOLDER_USERS.has(user) && user !== '...') {
        findings.push({
          kind: 'personal-path',
          file: normalizedPath,
          line: lineNum,
          label: 'Hardcoded local user path',
          detail: `${normalizedPath}:${lineNum} references local user path "/.../${m[1]}".`,
        });
      }
    }

    const winHomeRe = /\b[A-Za-z]:\\Users\\([A-Za-z0-9._<>-]+)/gi;
    while ((m = winHomeRe.exec(line)) !== null) {
      const user = String(m[1] || '').toLowerCase();
      if (!SAFE_PLACEHOLDER_USERS.has(user) && user !== '...') {
        findings.push({
          kind: 'personal-path',
          file: normalizedPath,
          line: lineNum,
          label: 'Hardcoded Windows user path',
          detail: `${normalizedPath}:${lineNum} references Windows user path "C:\\Users\\${m[1]}".`,
        });
      }
    }
  });

  return findings;
}

async function listTrackedFiles(cwd) {
  const { stdout } = await execFileAsync('git', ['ls-files', '-z'], { cwd });
  return stdout.split('\0').filter(Boolean);
}

async function scanGitHistory(cwd) {
  const findings = [];
  const { stdout: histFilesOut } = await execFileAsync(
    'git',
    ['log', '--all', '--name-only', '--pretty=format:'],
    { cwd, maxBuffer: 10 * 1024 * 1024 }
  );
  const uniqueHistFiles = Array.from(new Set(histFilesOut.split(/\r?\n/).filter(Boolean)));
  for (const f of auditFilePaths(uniqueHistFiles)) {
    findings.push({
      ...f,
      kind: 'history-blocked-file',
      detail: `Git history contains blocked file "${f.file}" (${f.label}).`,
    });
  }

  for (const rule of [
    { label: 'GitHub PAT in git history', regex: '(github_pat_[A-Za-z0-9_]{12,}|gh[pousr]_[A-Za-z0-9]{12,})' },
    { label: 'Private key in git history', regex: '-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----' },
  ]) {
    const { stdout } = await execFileAsync(
      'git',
      ['log', '--all', '-G', rule.regex, '--name-only', '--pretty=format:%h'],
      { cwd, maxBuffer: 10 * 1024 * 1024 }
    );
    const lines = stdout.split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
    for (const ln of lines) {
      if (ln.endsWith('.test.mjs') || ln === 'scripts/audit-public.mjs' || ln === 'src/server/utilities.mjs') {
        continue;
      }
      if (ln.includes('/') || ln.includes('.')) {
        findings.push({
          kind: 'history-secret',
          file: ln,
          label: rule.label,
          detail: `${rule.label} detected in history for "${ln}".`,
        });
      }
    }
  }

  return findings;
}

/**
 * Runs the full pre-publish personal data & secret audit across tracked files and git history.
 */
export async function runPublicAudit({ cwd = process.cwd(), includeHistory = true } = {}) {
  const trackedFiles = await listTrackedFiles(cwd);
  const findings = [...auditFilePaths(trackedFiles)];

  for (const rel of trackedFiles) {
    const full = path.join(cwd, rel);
    let content = '';
    try {
      const buf = await fs.readFile(full);
      if (buf.includes(0)) continue;
      content = buf.toString('utf8');
    } catch {
      continue;
    }
    findings.push(...auditContent(content, rel, { allowTestFixtures: true }));
  }

  if (includeHistory) {
    findings.push(...(await scanGitHistory(cwd)));
  }

  return {
    ok: findings.length === 0,
    checkedFiles: trackedFiles.length,
    findings,
  };
}

const isMain = process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url;
if (isMain) {
  const result = await runPublicAudit();
  console.log('=== Public Release Personal-Data & Secret Audit ===');
  console.log(`Tracked files scanned: ${result.checkedFiles}`);
  if (result.ok) {
    console.log('[PASS] No .env files, tokens, private keys, personal emails, or hardcoded local paths found.');
    console.log('[PASS] Git history clean of blocked secret artifacts.');
    process.exitCode = 0;
  } else {
    console.error(`[FAIL] Found ${result.findings.length} issue(s):`);
    for (const f of result.findings) {
      console.error(`  - [${f.kind}] ${f.detail}`);
    }
    process.exitCode = 1;
  }
}
