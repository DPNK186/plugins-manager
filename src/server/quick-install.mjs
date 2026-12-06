import fs from 'node:fs/promises';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { parseGithubUrl } from './github-meta.mjs';
import { moveDirSafe } from './toggles.mjs';
import { ts } from './i18n-server.mjs';

const execFileAsync = promisify(execFile);

function tokenizeArgs(line) {
  const tokens = [];
  const regex = /"([^"]*)"|'([^']*)'|(\S+)/g;
  let match;
  while ((match = regex.exec(line)) !== null) {
    tokens.push(match[1] ?? match[2] ?? match[3]);
  }
  return tokens;
}

function hasUnsafeShellOperators(text) {
  return /[;&`$<>]|\|\|/.test(text);
}

/**
 * Parses a pasted README command or URL into a plain-English safety preview.
 */
export function parseQuickInstallInput(rawInput, { targetScope = 'global', projectDir, pluginsDir, globalSkillsDir, lang = 'en' }) {
  const input = String(rawInput || '').trim();
  if (!input) {
    return {
      canExecute: false,
      kind: 'empty',
      error: ts(lang, 'server.quickInstall.errEmpty', {}, 'Paste a GitHub URL or install command first.'),
    };
  }

  const scopeLabel = targetScope === 'project'
    ? ts(lang, 'common.thisProject', {}, 'This Project')
    : ts(lang, 'common.global', {}, 'Global');
  const projectSkillsDir = path.join(path.resolve(projectDir || '.'), '.agents', 'skills');

  // 1. Bare GitHub URL
  if (/^https?:\/\/github\.com\//i.test(input) && !/\s/.test(input)) {
    const gh = parseGithubUrl(input);
    if (!gh) {
      return {
        canExecute: false,
        kind: 'unknown',
        error: ts(lang, 'server.quickInstall.errInvalidGithubUrl', {}, 'That GitHub link does not look like a complete repository URL.'),
      };
    }
    const destBase = targetScope === 'project' ? projectSkillsDir : pluginsDir;
    const destDir = path.join(destBase, gh.repo);
    return {
      canExecute: true,
      kind: 'git-clone',
      repoName: gh.repo,
      repoUrl: gh.repoUrl,
      targetScope,
      destDir,
      commandLabel: `git clone --depth 1 ${gh.repoUrl}`,
      summary: ts(
        lang,
        'server.quickInstall.summaryGithub',
        { owner: gh.owner, repo: gh.repo, scope: scopeLabel, dest: destDir },
        `Downloads "${gh.owner}/${gh.repo}" from GitHub into your ${scopeLabel} folder (${destDir}).`
      ),
      caution: null,
    };
  }

  // 2. git clone <url>
  if (/^git\s+clone\s+/i.test(input)) {
    if (hasUnsafeShellOperators(input)) {
      return {
        canExecute: false,
        kind: 'unknown',
        error: ts(lang, 'server.quickInstall.errShellChars', {}, 'Extra shell chaining characters are not allowed for safety.'),
      };
    }
    const tokens = tokenizeArgs(input);
    const urlToken = tokens.find((t) => /^https?:\/\//i.test(t) || /^git@/i.test(t));
    const gh = parseGithubUrl(urlToken || '');
    if (!gh) {
      return {
        canExecute: false,
        kind: 'unknown',
        error: ts(lang, 'server.quickInstall.errGitCloneUrl', {}, 'Please include a valid GitHub repository URL after "git clone".'),
      };
    }
    const destBase = targetScope === 'project' ? projectSkillsDir : pluginsDir;
    const destDir = path.join(destBase, gh.repo);
    return {
      canExecute: true,
      kind: 'git-clone',
      repoName: gh.repo,
      repoUrl: gh.repoUrl,
      targetScope,
      destDir,
      commandLabel: `git clone --depth 1 ${gh.repoUrl}`,
      summary: ts(
        lang,
        'server.quickInstall.summaryGithub',
        { owner: gh.owner, repo: gh.repo, scope: scopeLabel, dest: destDir },
        `Downloads "${gh.owner}/${gh.repo}" from GitHub into your ${scopeLabel} folder (${destDir}).`
      ),
      caution: null,
    };
  }

  // 3. agy plugin install ...
  if (/^agy\s+plugin\s+install\s+/i.test(input)) {
    if (hasUnsafeShellOperators(input)) {
      return {
        canExecute: false,
        kind: 'unknown',
        error: ts(lang, 'server.quickInstall.errShellChars', {}, 'Extra shell chaining characters are not allowed for safety.'),
      };
    }
    const tokens = tokenizeArgs(input);
    const args = tokens.slice(1); // ["plugin", "install", ...]
    return {
      canExecute: true,
      kind: 'agy-plugin',
      args,
      targetScope,
      destDir: pluginsDir,
      commandLabel: `agy ${args.join(' ')}`,
      summary: ts(lang, 'server.quickInstall.summaryAgy', { args: args.slice(2).join(' ') }, `Runs Antigravity's built-in plugin installer (${args.slice(2).join(' ')}).`),
      caution: null,
    };
  }

  // 4. npx ...
  if (/^npx\s+/i.test(input)) {
    if (hasUnsafeShellOperators(input)) {
      return {
        canExecute: false,
        kind: 'unknown',
        error: ts(lang, 'server.quickInstall.errShellChars', {}, 'Extra shell chaining characters are not allowed for safety.'),
      };
    }
    const tokens = tokenizeArgs(input);
    const args = tokens.slice(1);
    const cwd = targetScope === 'project' ? path.resolve(projectDir || '.') : globalSkillsDir;
    return {
      canExecute: true,
      kind: 'npx',
      args,
      cwd,
      targetScope,
      destDir: cwd,
      commandLabel: `npx ${args.join(' ')}`,
      summary: ts(lang, 'server.quickInstall.summaryNpx', { scope: scopeLabel, cwd }, `Runs an npx tool installer inside your ${scopeLabel} folder (${cwd}).`),
      caution: ts(lang, 'server.quickInstall.cautionNpx', {}, 'Runs a Node.js package from the internet—only confirm if you trust this project’s README.'),
    };
  }

  // 5. PowerShell one-liners (e.g. irm https://... | iex or powershell -Command ...)
  if (/^(irm|iwr|powershell(\.exe)?|pwsh)\b/i.test(input)) {
    return {
      canExecute: true,
      kind: 'powershell',
      rawCommand: input,
      targetScope,
      destDir: targetScope === 'project' ? path.resolve(projectDir || '.') : pluginsDir,
      commandLabel: input,
      summary: ts(lang, 'server.quickInstall.summaryPwsh', { scope: scopeLabel }, `Runs a PowerShell command from Windows/WSL in your ${scopeLabel} folder.`),
      caution: ts(lang, 'server.quickInstall.cautionPwsh', {}, 'Runs a PowerShell script—only confirm if you copied it from an official README you trust.'),
    };
  }

  return {
    canExecute: false,
    kind: 'unknown',
    error: ts(
      lang,
      'server.quickInstall.errUnrecognized',
      {},
      'Could not recognize that command. Try pasting a GitHub URL, "git clone ...", "agy plugin install ...", "npx ...", or a PowerShell install command.'
    ),
  };
}

/**
 * Executes a validated Quick-Install preview safely without blind shell evaluation for structured commands.
 */
export async function executeQuickInstall(preview, { globalSkillsDir, lang = 'en' }) {
  if (!preview?.canExecute) {
    throw new Error(preview?.error || ts(lang, 'server.quickInstall.errCannotRun', {}, 'Cannot run this command.'));
  }

  const nodeBinDir = path.dirname(process.execPath);
  const env = {
    ...process.env,
    PATH: `${nodeBinDir}:${process.env.PATH || ''}`,
  };

  if (preview.kind === 'git-clone') {
    try {
      await fs.access(preview.destDir);
      throw new Error(`"${preview.repoName}" already exists at ${preview.destDir}.`);
    } catch (err) {
      if (err.message.includes('already exists')) throw err;
    }

    await fs.mkdir(path.dirname(preview.destDir), { recursive: true });
    await execFileAsync('git', ['clone', '--depth', '1', preview.repoUrl, preview.destDir], { env, timeout: 60000 });

    // If installed globally into pluginsDir but it's actually a single skill without plugin.json, route it to globalSkillsDir
    if (preview.targetScope === 'global') {
      const hasPlugin = await fs.access(path.join(preview.destDir, 'plugin.json')).then(() => true).catch(() => false);
      const hasSkill = await fs.access(path.join(preview.destDir, 'SKILL.md')).then(() => true).catch(() => false);
      if (!hasPlugin && hasSkill) {
        const skillDest = path.join(globalSkillsDir, preview.repoName);
        await moveDirSafe(preview.destDir, skillDest);
        return {
          ok: true,
          installedTo: skillDest,
          message: ts(lang, 'server.quickInstall.msgSkillInstalled', { repo: preview.repoName }, `Installed skill "${preview.repoName}" into Global skills.`),
        };
      }
    }

    return {
      ok: true,
      installedTo: preview.destDir,
      message: ts(lang, 'server.quickInstall.msgCloned', { repo: preview.repoName }, `Cloned "${preview.repoName}" successfully!`),
    };
  }

  if (preview.kind === 'agy-plugin') {
    const { stdout } = await execFileAsync('agy', preview.args, { env, timeout: 60000 });
    return {
      ok: true,
      output: stdout.trim(),
      message: ts(lang, 'server.quickInstall.msgAgyDone', {}, 'Plugin installer finished.'),
    };
  }

  if (preview.kind === 'npx') {
    await fs.mkdir(preview.cwd, { recursive: true });
    const npxBin = path.join(nodeBinDir, 'npx');
    const { stdout } = await execFileAsync(npxBin, preview.args, { cwd: preview.cwd, env, timeout: 90000 });
    return {
      ok: true,
      output: stdout.trim(),
      message: ts(lang, 'server.quickInstall.msgNpxDone', {}, 'npx command completed.'),
    };
  }

  if (preview.kind === 'powershell') {
    const { stdout } = await execFileAsync(
      'powershell.exe',
      ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-Command', preview.rawCommand],
      { cwd: preview.destDir, env, timeout: 90000 }
    );
    return {
      ok: true,
      output: stdout.trim(),
      message: ts(lang, 'server.quickInstall.msgPwshDone', {}, 'PowerShell installer completed.'),
    };
  }

  throw new Error('Unsupported quick-install mode.');
}
