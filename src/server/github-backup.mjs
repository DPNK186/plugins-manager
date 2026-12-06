import fs from 'node:fs/promises';
import path from 'node:path';
import { exportSnapshot, importSnapshot, stripSecretsFromObject } from './utilities.mjs';

const GITHUB_API_BASE = 'https://api.github.com';
const GITHUB_DEVICE_CODE_URL = 'https://github.com/login/device/code';
const GITHUB_OAUTH_TOKEN_URL = 'https://github.com/login/oauth/access_token';
const SAFE_REPO_SEGMENT = /^[A-Za-z0-9_.-]+$/;

function parseRepoInput(rawRepo) {
  const cleaned = String(rawRepo || '')
    .trim()
    .replace(/^https?:\/\/github\.com\//i, '')
    .replace(/\.git$/i, '')
    .replace(/^\/+|\/+$/g, '');
  const parts = cleaned.split('/').filter(Boolean);
  if (parts.length !== 2) {
    throw new Error('Please enter a GitHub repository in owner/repo format (for example, yourname/antigravity-backups).');
  }
  const [owner, repo] = parts;
  if (
    !SAFE_REPO_SEGMENT.test(owner) ||
    !SAFE_REPO_SEGMENT.test(repo) ||
    owner === '.' ||
    owner === '..' ||
    repo === '.' ||
    repo === '..' ||
    owner.includes('..') ||
    repo.includes('..')
  ) {
    throw new Error('Invalid GitHub repository owner or name.');
  }
  return { owner, repo, repoSlug: `${owner}/${repo}` };
}

function redactTokenPreview(token = '') {
  const s = String(token || '').trim();
  if (s.length <= 8) return '****';
  return `${s.slice(0, 4)}...${s.slice(-4)}`;
}

async function readAuthFile(authFile) {
  if (!authFile) return null;
  try {
    const parsed = JSON.parse(await fs.readFile(authFile, 'utf8'));
    if (!parsed || typeof parsed !== 'object' || !parsed.token) return null;
    return parsed;
  } catch {
    return null;
  }
}

async function writeAuthFileStrict(authFile, payload) {
  await fs.mkdir(path.dirname(authFile), { recursive: true });
  await fs.writeFile(authFile, JSON.stringify(payload, null, 2), { encoding: 'utf8', mode: 0o600 });
  await fs.chmod(authFile, 0o600).catch(() => {});
}

function githubHeaders(token) {
  return {
    Accept: 'application/vnd.github+json',
    Authorization: `Bearer ${token}`,
    'User-Agent': 'antigravity-visual-manager',
    'X-GitHub-Api-Version': '2022-11-28',
  };
}

async function verifyGithubUser(token, fetchImpl) {
  const res = await fetchImpl(`${GITHUB_API_BASE}/user`, {
    headers: githubHeaders(token),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data?.login) {
    throw new Error(data?.message || 'GitHub rejected this token. Check that it is valid and has repository Contents permission.');
  }
  return data;
}

/**
 * Returns non-sensitive connection status for local-only GitHub backup.
 */
export async function getGithubBackupStatus({ authFile } = {}) {
  const auth = await readAuthFile(authFile);
  if (!auth) {
    return { connected: false };
  }
  return {
    connected: true,
    method: auth.method || 'pat',
    login: auth.login || '',
    owner: auth.owner,
    repo: auth.repo,
    repoSlug: `${auth.owner}/${auth.repo}`,
    branch: auth.branch || 'main',
    connectedAt: auth.connectedAt || null,
    tokenPreview: redactTokenPreview(auth.token),
  };
}

/**
 * Connects local-only GitHub backup using a user-provided Fine-Grained Personal Access Token.
 */
export async function connectWithPat({
  authFile,
  token,
  repo,
  branch = 'main',
  fetchImpl = globalThis.fetch,
} = {}) {
  const cleanToken = String(token || '').trim();
  if (!cleanToken) {
    throw new Error('Please paste your GitHub Fine-Grained PAT first.');
  }
  if (typeof fetchImpl !== 'function') {
    throw new Error('Network fetch is unavailable in this environment.');
  }

  const parsedRepo = parseRepoInput(repo);
  const cleanBranch = String(branch || 'main').trim() || 'main';
  const user = await verifyGithubUser(cleanToken, fetchImpl);

  const authRecord = {
    version: 1,
    method: 'pat',
    token: cleanToken,
    login: user.login,
    owner: parsedRepo.owner,
    repo: parsedRepo.repo,
    branch: cleanBranch,
    connectedAt: new Date().toISOString(),
  };

  await writeAuthFileStrict(authFile, authRecord);
  return {
    ok: true,
    status: await getGithubBackupStatus({ authFile }),
    message: `Connected to ${parsedRepo.repoSlug} as @${user.login} (stored locally only).`,
  };
}

/**
 * Starts GitHub OAuth Device Flow directly against github.com using the user's OAuth App Client ID.
 */
export async function startDeviceFlow({
  clientId,
  scope = 'repo',
  fetchImpl = globalThis.fetch,
} = {}) {
  const cleanClientId = String(clientId || '').trim();
  if (!cleanClientId) {
    throw new Error('Please enter your GitHub OAuth App Client ID first.');
  }
  if (typeof fetchImpl !== 'function') {
    throw new Error('Network fetch is unavailable in this environment.');
  }

  const res = await fetchImpl(GITHUB_DEVICE_CODE_URL, {
    method: 'POST',
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/json',
      'User-Agent': 'antigravity-visual-manager',
    },
    body: JSON.stringify({ client_id: cleanClientId, scope }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data.device_code || !data.user_code) {
    throw new Error(data?.error_description || data?.error || 'Could not start GitHub Device Flow.');
  }

  return {
    ok: true,
    deviceCode: data.device_code,
    userCode: data.user_code,
    verificationUri: data.verification_uri || 'https://github.com/login/device',
    expiresIn: Number(data.expires_in || 900),
    interval: Number(data.interval || 5),
  };
}

/**
 * Polls GitHub OAuth Device Flow once and stores the token locally once authorized.
 */
export async function pollDeviceFlow({
  authFile,
  clientId,
  deviceCode,
  repo,
  branch = 'main',
  fetchImpl = globalThis.fetch,
} = {}) {
  const cleanClientId = String(clientId || '').trim();
  const cleanCode = String(deviceCode || '').trim();
  if (!cleanClientId || !cleanCode) {
    throw new Error('Missing GitHub Device Flow Client ID or device code.');
  }
  const parsedRepo = parseRepoInput(repo);
  const cleanBranch = String(branch || 'main').trim() || 'main';

  const res = await fetchImpl(GITHUB_OAUTH_TOKEN_URL, {
    method: 'POST',
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/json',
      'User-Agent': 'antigravity-visual-manager',
    },
    body: JSON.stringify({
      client_id: cleanClientId,
      device_code: cleanCode,
      grant_type: 'urn:ietf:params:oauth:grant-type:device_code',
    }),
  });
  const data = await res.json().catch(() => ({}));

  if (data?.error === 'authorization_pending' || data?.error === 'slow_down') {
    return {
      ok: false,
      pending: true,
      code: data.error,
      message: 'Waiting for you to finish authorizing the code in your browser...',
    };
  }
  if (!res.ok || !data?.access_token) {
    throw new Error(data?.error_description || data?.error || 'GitHub Device Flow authorization failed.');
  }

  const user = await verifyGithubUser(data.access_token, fetchImpl);
  const authRecord = {
    version: 1,
    method: 'device-flow',
    token: data.access_token,
    login: user.login,
    owner: parsedRepo.owner,
    repo: parsedRepo.repo,
    branch: cleanBranch,
    connectedAt: new Date().toISOString(),
  };

  await writeAuthFileStrict(authFile, authRecord);
  return {
    ok: true,
    connected: true,
    status: await getGithubBackupStatus({ authFile }),
    message: `Authorized and connected to ${parsedRepo.repoSlug} as @${user.login}.`,
  };
}

/**
 * Removes the locally stored GitHub backup token without touching remote backups.
 */
export async function disconnectGithubBackup({ authFile } = {}) {
  if (authFile) {
    await fs.rm(authFile, { force: true }).catch(() => {});
  }
  return { ok: true, connected: false, message: 'Disconnected local GitHub backup token.' };
}

/**
 * Exports a secret-stripped snapshot and pushes it directly to the user's GitHub repository.
 */
export async function pushBackupToGithub({
  authFile,
  paths,
  projectDir,
  label = 'GitHub backup',
  fetchImpl = globalThis.fetch,
} = {}) {
  const auth = await readAuthFile(authFile);
  if (!auth) {
    throw new Error('Connect a GitHub backup repository first.');
  }
  if (typeof fetchImpl !== 'function') {
    throw new Error('Network fetch is unavailable in this environment.');
  }

  const rawSnapshot = await exportSnapshot({ paths, projectDir });
  const safeSnapshot = stripSecretsFromObject(rawSnapshot);
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const filePath = `backups/agy-backup-${stamp}.json`;
  const payload = stripSecretsFromObject({
    label: String(label || 'GitHub backup').trim(),
    createdAt: new Date().toISOString(),
    snapshot: safeSnapshot,
  });

  const contentBase64 = Buffer.from(JSON.stringify(payload, null, 2), 'utf8').toString('base64');
  const url = `${GITHUB_API_BASE}/repos/${encodeURIComponent(auth.owner)}/${encodeURIComponent(auth.repo)}/contents/${filePath}`;

  const res = await fetchImpl(url, {
    method: 'PUT',
    headers: {
      ...githubHeaders(auth.token),
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      message: `backup: Antigravity snapshot (${stamp})`,
      content: contentBase64,
      branch: auth.branch || 'main',
    }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data?.message || `GitHub rejected backup upload (HTTP ${res.status}).`);
  }

  return {
    ok: true,
    path: data?.content?.path || filePath,
    commitSha: data?.commit?.sha || null,
    htmlUrl: data?.content?.html_url || null,
    message: `Pushed secret-stripped backup to ${auth.owner}/${auth.repo} (${filePath}).`,
  };
}

/**
 * Lists snapshot backup files stored under `backups/` in the user's GitHub repository.
 */
export async function listGithubBackups({ authFile, fetchImpl = globalThis.fetch } = {}) {
  const auth = await readAuthFile(authFile);
  if (!auth) {
    throw new Error('Connect a GitHub backup repository first.');
  }
  if (typeof fetchImpl !== 'function') {
    throw new Error('Network fetch is unavailable in this environment.');
  }

  const branch = auth.branch || 'main';
  const url = `${GITHUB_API_BASE}/repos/${encodeURIComponent(auth.owner)}/${encodeURIComponent(auth.repo)}/contents/backups?ref=${encodeURIComponent(branch)}`;
  const res = await fetchImpl(url, { headers: githubHeaders(auth.token) });
  if (res.status === 404) {
    return { ok: true, repoSlug: `${auth.owner}/${auth.repo}`, branch, backups: [] };
  }
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data?.message || `Could not list GitHub backups (HTTP ${res.status}).`);
  }

  const items = Array.isArray(data) ? data : [];
  const backups = items
    .filter((item) => item?.type === 'file' && String(item.name || '').endsWith('.json'))
    .map((item) => ({
      name: item.name,
      path: item.path,
      sha: item.sha,
      size: item.size,
      htmlUrl: item.html_url || null,
    }))
    .sort((a, b) => b.name.localeCompare(a.name));

  return {
    ok: true,
    repoSlug: `${auth.owner}/${auth.repo}`,
    branch,
    backups,
  };
}

/**
 * Downloads a backup JSON from the user's GitHub repository and restores it after taking a local safety archive.
 */
export async function restoreGithubBackup({
  authFile,
  backupPath,
  paths,
  projectDir,
  fetchImpl = globalThis.fetch,
} = {}) {
  const auth = await readAuthFile(authFile);
  if (!auth) {
    throw new Error('Connect a GitHub backup repository first.');
  }
  const cleanPath = String(backupPath || '').trim().replace(/^\/+/, '');
  if (!cleanPath.startsWith('backups/') || !cleanPath.endsWith('.json') || cleanPath.includes('..')) {
    throw new Error('Invalid GitHub backup file path.');
  }
  if (typeof fetchImpl !== 'function') {
    throw new Error('Network fetch is unavailable in this environment.');
  }

  const branch = auth.branch || 'main';
  const encodedPath = cleanPath.split('/').map(encodeURIComponent).join('/');
  const url = `${GITHUB_API_BASE}/repos/${encodeURIComponent(auth.owner)}/${encodeURIComponent(auth.repo)}/contents/${encodedPath}?ref=${encodeURIComponent(branch)}`;
  const res = await fetchImpl(url, { headers: githubHeaders(auth.token) });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data?.content) {
    throw new Error(data?.message || `Could not download backup "${cleanPath}" from GitHub.`);
  }

  const rawText = Buffer.from(String(data.content).replace(/\s+/g, ''), 'base64').toString('utf8');
  let parsed;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    throw new Error('The selected GitHub backup file does not contain valid JSON.');
  }

  const snapshot = parsed?.snapshot || parsed;
  const imported = await importSnapshot({
    snapshot,
    paths,
    projectDir,
    createSafetyArchive: true,
  });

  return {
    ok: true,
    restoredFrom: cleanPath,
    ...imported,
    message: `Restored backup "${cleanPath}" from ${auth.owner}/${auth.repo} (local safety archive created first).`,
  };
}
