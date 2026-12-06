import fs from 'node:fs/promises';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { ts } from './i18n-server.mjs';

const execFileAsync = promisify(execFile);
const GIT_TIMEOUT_MS = 15000;
const RATE_LIMIT_FALLBACK_MS = 15 * 60 * 1000;

async function defaultExecGit(args, cwd) {
  const { stdout } = await execFileAsync('git', args, {
    cwd,
    timeout: GIT_TIMEOUT_MS,
    maxBuffer: 1024 * 1024,
  });
  return String(stdout || '');
}

async function resolveGitDir(item, agentsReposDir = '') {
  const candidates = [
    item?.realPath,
    item?.path,
    agentsReposDir && item?.id ? path.join(agentsReposDir, item.id) : null,
  ].filter(Boolean);

  for (const dir of candidates) {
    try {
      await fs.stat(path.join(dir, '.git'));
      return dir;
    } catch {
      // Not a git root
    }
  }
  return null;
}

function normalizeVersion(raw) {
  return String(raw || '').trim().replace(/^v/i, '').toLowerCase();
}

function collectCandidateItems(scanResult = {}, linkedRepos = {}) {
  const out = [];
  const push = (item, kind, defaultScope) => {
    if (!item) return;
    const scope = item.scope || defaultScope;
    const key = item.watchKey || `${kind}:${scope}:${item.id}`;
    const github = item.github || linkedRepos[key] || null;
    if (!github?.owner || !github?.repo) return;
    out.push({ item, key, kind, scope, github });
  };

  for (const p of scanResult.plugins || []) push(p, 'plugin', 'global');
  for (const s of scanResult.globalSkills || []) push(s, 'skill', 'global');
  for (const s of scanResult.projectSkills || []) push(s, 'skill', 'project');
  return out;
}

function parseRateLimitUntil(res, nowMs) {
  const resetHeader = res?.headers?.get?.('x-ratelimit-reset');
  const resetSec = Number(resetHeader);
  if (Number.isFinite(resetSec) && resetSec > 0) {
    const ms = resetSec * 1000;
    if (ms > nowMs) return new Date(ms).toISOString();
  }
  return new Date(nowMs + RATE_LIMIT_FALLBACK_MS).toISOString();
}

async function fetchGithubRemoteRef({ owner, repo, needCommit, fetchFn, nowMs }) {
  const endpoint = needCommit
    ? `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/commits?per_page=1`
    : `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/releases/latest`;

  const res = await fetchFn(endpoint, {
    headers: {
      Accept: 'application/vnd.github+json',
      'User-Agent': 'antigravity-visual-manager',
    },
  });

  const remHeader = res.headers?.get?.('x-ratelimit-remaining');
  const remainingZero = remHeader !== null && remHeader !== undefined && Number(remHeader) === 0;

  if (res.status === 403 || res.status === 429 || remainingZero) {
    const rateLimitedUntil = parseRateLimitUntil(res, nowMs);
    if (!res.ok) {
      return { rateLimited: true, rateLimitedUntil, remoteFullSha: null, remoteTag: null };
    }
    const data = await res.json();
    return {
      rateLimited: true,
      rateLimitedUntil,
      remoteFullSha: needCommit ? data?.[0]?.sha || null : null,
      remoteTag: needCommit ? null : data?.tag_name || null,
    };
  }

  if (!res.ok) {
    return { rateLimited: false, httpStatus: res.status, remoteFullSha: null, remoteTag: null };
  }

  const data = await res.json();
  return {
    rateLimited: false,
    remoteFullSha: needCommit ? data?.[0]?.sha || null : null,
    remoteTag: needCommit ? null : data?.tag_name || null,
  };
}

/**
 * Checks linked GitHub repositories for updates while respecting GitHub rate limits.
 */
export async function checkForUpdates({
  scanResult = {},
  githubMetaService = null,
  linkedReposStore = null,
  fetchImpl = null,
  execGit = null,
  nowMs = Date.now(),
  agentsReposDir = '',
  lang = 'en',
} = {}) {
  const fetchFn = fetchImpl || githubMetaService?.fetchImpl || globalThis.fetch;
  const gitFn = execGit || defaultExecGit;
  const cache = githubMetaService
    ? await githubMetaService.readCache()
    : { updatedAt: null, rateLimitedUntil: null, repos: {} };
  const linkedRepos = linkedReposStore ? await linkedReposStore.getAll() : {};
  const candidates = collectCandidateItems(scanResult, linkedRepos);

  const localStates = [];
  for (const c of candidates) {
    const gitDir = await resolveGitDir(c.item, agentsReposDir);
    let localFullSha = null;
    let localRef = c.item.version || null;
    let isDirty = false;

    if (gitDir) {
      try {
        localFullSha = (await gitFn(['rev-parse', 'HEAD'], gitDir)).trim();
        localRef = localFullSha ? localFullSha.slice(0, 7) : null;
        isDirty = (await gitFn(['status', '--porcelain'], gitDir)).trim().length > 0;
      } catch {
        localFullSha = null;
      }
    }
    localStates.push({ ...c, gitDir, localFullSha, localRef, isDirty });
  }

  if (cache.rateLimitedUntil && Date.parse(cache.rateLimitedUntil) > nowMs) {
    return {
      ok: true,
      checkedAt: new Date(nowMs).toISOString(),
      rateLimited: true,
      rateLimitedUntil: cache.rateLimitedUntil,
      warning: ts(lang, 'server.updater.rateLimitedWarning', {}, 'GitHub rate limit reached recently. Please wait until reset before checking again.'),
      items: localStates.map((st) => ({
        key: st.key,
        name: st.item.name || st.item.id,
        kind: st.kind,
        scope: st.scope,
        repo: `${st.github.owner}/${st.github.repo}`,
        repoUrl: st.github.repoUrl || `https://github.com/${st.github.owner}/${st.github.repo}`,
        localRef: st.localRef,
        remoteRef: null,
        updateAvailable: false,
        canAutoUpdate: false,
        isDirty: st.isDirty,
        gitDir: st.gitDir,
        reason: ts(lang, 'server.updater.rateLimitedItem', {}, 'Waiting for GitHub rate limit reset.'),
      })),
    };
  }

  const slugNeeds = new Map();
  for (const st of localStates) {
    const slug = `${st.github.owner}/${st.github.repo}`;
    const existing = slugNeeds.get(slug) || {
      owner: st.github.owner,
      repo: st.github.repo,
      needCommit: false,
      needRelease: false,
    };
    if (st.gitDir) existing.needCommit = true;
    else if (st.item.version) existing.needRelease = true;
    slugNeeds.set(slug, existing);
  }

  const remoteBySlug = new Map();
  let rateLimited = false;
  let rateLimitedUntil = null;
  let networkError = false;

  if (typeof fetchFn === 'function') {
    for (const [slug, reqInfo] of slugNeeds.entries()) {
      if (!reqInfo.needCommit && !reqInfo.needRelease) continue;
      try {
        const remote = await fetchGithubRemoteRef({
          owner: reqInfo.owner,
          repo: reqInfo.repo,
          needCommit: reqInfo.needCommit,
          fetchFn,
          nowMs,
        });
        remoteBySlug.set(slug, remote);
        if (remote.rateLimited) {
          rateLimited = true;
          rateLimitedUntil = remote.rateLimitedUntil;
          if (githubMetaService) {
            cache.rateLimitedUntil = rateLimitedUntil;
            await githubMetaService.writeCache(cache);
          }
          break;
        }
      } catch {
        networkError = true;
        remoteBySlug.set(slug, { error: true });
        break;
      }
    }
  }

  const items = localStates.map((st) => {
    const slug = `${st.github.owner}/${st.github.repo}`;
    const repoUrl = st.github.repoUrl || `https://github.com/${slug}`;
    const remote = remoteBySlug.get(slug);
    let remoteRef = null;
    let updateAvailable = false;
    let canAutoUpdate = false;
    let reason = ts(lang, 'server.updater.upToDate', {}, 'Up to date.');

    if (!st.gitDir && !st.item.version) {
      reason = ts(lang, 'server.updater.nonGitNoVersion', {}, 'Non-git folder without version info; reinstall via + Install if you want the latest copy.');
    } else if (remote?.error || (!remote && networkError)) {
      reason = ts(lang, 'server.updater.networkItem', {}, 'Could not reach GitHub right now.');
    } else if (!remote && rateLimited) {
      reason = ts(lang, 'server.updater.skippedRateLimit', {}, 'Skipped because GitHub rate limit was reached.');
    } else if (st.gitDir && st.localFullSha && remote?.remoteFullSha) {
      remoteRef = remote.remoteFullSha.slice(0, 7);
      if (st.localFullSha === remote.remoteFullSha) {
        reason = ts(lang, 'server.updater.latestCommit', {}, 'Already on the latest GitHub commit.');
      } else {
        updateAvailable = true;
        if (st.isDirty) {
          canAutoUpdate = false;
          reason = ts(lang, 'server.updater.dirtyUpdate', {}, 'Update available, but this folder has unsaved local edits. Commit or back them up first.');
        } else {
          canAutoUpdate = true;
          reason = ts(lang, 'server.updater.newerCommit', { localRef: st.localRef, remoteRef }, `Newer commit available on GitHub (${st.localRef} -> ${remoteRef}).`);
        }
      }
    } else if (!st.gitDir && st.item.version && remote?.remoteTag) {
      remoteRef = remote.remoteTag;
      if (normalizeVersion(st.item.version) !== normalizeVersion(remote.remoteTag)) {
        updateAvailable = true;
        canAutoUpdate = false;
        reason = ts(lang, 'server.updater.newerRelease', { tag: remote.remoteTag }, `Newer release (${remote.remoteTag}) on GitHub. Reinstall via + Install to update this non-git folder.`);
      } else {
        reason = ts(lang, 'server.updater.alreadyVersion', { version: st.item.version }, `Already on version ${st.item.version}.`);
      }
    } else if (remote?.httpStatus) {
      reason = ts(lang, 'server.updater.httpError', { status: remote.httpStatus }, `Could not inspect remote repo (HTTP ${remote.httpStatus}).`);
    } else if (st.gitDir && !st.localFullSha) {
      reason = ts(lang, 'server.updater.readLocalError', {}, 'Could not read local git commit.');
    }

    return {
      key: st.key,
      name: st.item.name || st.item.id,
      kind: st.kind,
      scope: st.scope,
      repo: slug,
      repoUrl,
      localRef: st.localRef,
      remoteRef,
      updateAvailable,
      canAutoUpdate,
      isDirty: st.isDirty,
      gitDir: st.gitDir,
      reason,
    };
  });

  const warning = rateLimited
    ? ts(lang, 'server.updater.warningRateLimited', {}, 'GitHub rate limit reached. Showing any checks completed so far—please try again after reset.')
    : networkError
      ? ts(lang, 'server.updater.warningNetwork', {}, 'Could not reach GitHub right now. Check your connection and try again.')
      : null;

  return {
    ok: true,
    checkedAt: new Date(nowMs).toISOString(),
    rateLimited,
    rateLimitedUntil,
    warning,
    items,
  };
}

function findItemByKey(scanResult = {}, key) {
  const all = [
    ...(scanResult.plugins || []).map((p) => ({ ...p, kind: 'plugin', scope: p.scope || 'global' })),
    ...(scanResult.globalSkills || []).map((s) => ({ ...s, kind: 'skill', scope: 'global' })),
    ...(scanResult.projectSkills || []).map((s) => ({ ...s, kind: 'skill', scope: 'project' })),
  ];
  return (
    all.find((item) => item.watchKey === key) ||
    all.find((item) => `${item.kind}:${item.scope}:${item.id}` === key || item.id === key) ||
    null
  );
}

/**
 * Safely updates selected git-backed plugins/skills after checking for clean worktrees and creating .bak snapshots.
 */
export async function applySelectedUpdates({
  keys = [],
  scanResult = {},
  backupDir,
  execGit = null,
  agentsReposDir = '',
  lang = 'en',
} = {}) {
  if (!Array.isArray(keys) || keys.length === 0) {
    throw new Error(ts(lang, 'server.updater.errSelectOne', {}, 'Please select at least one item to update.'));
  }
  if (!backupDir) {
    throw new Error(ts(lang, 'server.updater.errMissingBackup', {}, 'Missing backup directory for safe updates.'));
  }

  const gitFn = execGit || defaultExecGit;
  const results = [];
  let updatedCount = 0;
  let blockedCount = 0;
  let failedCount = 0;

  for (const key of keys) {
    const item = findItemByKey(scanResult, key);
    if (!item) {
      failedCount += 1;
      results.push({
        key,
        name: key,
        ok: false,
        status: 'not-found',
        message: ts(lang, 'server.updater.notFound', {}, 'Item was not found in the current scan.'),
      });
      continue;
    }

    const name = item.name || item.id;
    const gitDir = await resolveGitDir(item, agentsReposDir);
    if (!gitDir) {
      results.push({
        key,
        name,
        ok: false,
        status: 'skipped',
        message: ts(lang, 'server.updater.skippedNonGit', {}, 'Skipped: this item is not a git folder, so it cannot be auto-updated.'),
      });
      continue;
    }

    let dirtyOutput = '';
    try {
      dirtyOutput = (await gitFn(['status', '--porcelain'], gitDir)).trim();
    } catch {
      failedCount += 1;
      results.push({
        key,
        name,
        ok: false,
        status: 'failed',
        message: ts(lang, 'server.updater.errGitStatus', {}, 'Could not verify git working tree status before updating.'),
      });
      continue;
    }

    if (dirtyOutput.length > 0) {
      blockedCount += 1;
      results.push({
        key,
        name,
        ok: false,
        status: 'blocked-dirty',
        message: ts(lang, 'server.updater.blockedDirty', {}, 'Blocked update: this folder has unsaved local changes. Commit or back up your edits first.'),
      });
      continue;
    }

    let previousRef = '';
    let snapshotDir = '';
    try {
      previousRef = (await gitFn(['rev-parse', '--short', 'HEAD'], gitDir)).trim();
      const stamp = new Date().toISOString().replace(/[:.]/g, '-');
      const safeKey = String(key).replace(/[^a-zA-Z0-9._-]+/g, '_');
      snapshotDir = path.join(backupDir, 'updates', `${safeKey}.${stamp}.bak`);
      await fs.mkdir(snapshotDir, { recursive: true });
      await fs.cp(gitDir, snapshotDir, {
        recursive: true,
        filter: (src) => path.basename(src) !== '.git',
      });
      const fullHead = (await gitFn(['rev-parse', 'HEAD'], gitDir)).trim();
      await fs.writeFile(path.join(snapshotDir, 'pre-update-head.txt'), `${fullHead}\n`, 'utf8');
    } catch {
      failedCount += 1;
      results.push({
        key,
        name,
        ok: false,
        status: 'failed',
        message: ts(lang, 'server.updater.errBackup', {}, 'Could not create a safety backup before updating, so no changes were made.'),
      });
      continue;
    }

    try {
      await gitFn(['pull', '--ff-only'], gitDir);
      const currentRef = (await gitFn(['rev-parse', '--short', 'HEAD'], gitDir)).trim();
      updatedCount += 1;
      results.push({
        key,
        name,
        ok: true,
        status: 'updated',
        previousRef,
        currentRef,
        backupPath: snapshotDir,
        message: ts(lang, 'server.updater.updatedClean', { prev: previousRef, curr: currentRef }, `Updated cleanly (${previousRef} -> ${currentRef}).`),
      });
    } catch {
      failedCount += 1;
      results.push({
        key,
        name,
        ok: false,
        status: 'failed',
        backupPath: snapshotDir,
        message: ts(lang, 'server.updater.errPull', {}, 'Could not fast-forward cleanly. Your files were backed up and not overwritten.'),
      });
    }
  }

  return {
    ok: true,
    updatedCount,
    blockedCount,
    failedCount,
    results,
  };
}
