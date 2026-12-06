import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { GithubMetaService } from '../src/server/github-meta.mjs';
import { applySelectedUpdates, checkForUpdates } from '../src/server/updater.mjs';
import { createAppServer } from '../src/server/index.mjs';

const execFileAsync = promisify(execFile);

async function git(args, cwd) {
  const { stdout } = await execFileAsync('git', args, { cwd });
  return stdout.trim();
}

async function createTempPluginWithRemote(root, pluginName = 'demo-plugin') {
  const bareRemote = path.join(root, `${pluginName}.git`);
  const seedDir = path.join(root, `${pluginName}-seed`);
  const geminiDir = path.join(root, '.gemini');
  const pluginDir = path.join(geminiDir, 'config', 'plugins', pluginName);

  await fs.mkdir(seedDir, { recursive: true });
  await fs.mkdir(path.dirname(pluginDir), { recursive: true });
  await git(['init', '--bare', bareRemote], root);

  await git(['init'], seedDir);
  await git(['config', 'user.email', 'test@example.com'], seedDir);
  await git(['config', 'user.name', 'Test User'], seedDir);
  await fs.writeFile(
    path.join(seedDir, 'plugin.json'),
    JSON.stringify({
      name: pluginName,
      version: '1.0.0',
      description: 'Demo git plugin.',
      repository: 'https://github.com/octocat/demo-plugin',
    })
  );
  await git(['add', '.'], seedDir);
  await git(['commit', '-m', 'initial commit'], seedDir);
  const firstSha = await git(['rev-parse', 'HEAD'], seedDir);
  await git(['remote', 'add', 'origin', bareRemote], seedDir);
  await git(['push', '-u', 'origin', 'HEAD'], seedDir);

  await git(['clone', bareRemote, pluginDir], root);
  await git(['config', 'user.email', 'test@example.com'], pluginDir);
  await git(['config', 'user.name', 'Test User'], pluginDir);

  await fs.writeFile(path.join(seedDir, 'README.md'), '# Demo Plugin v2\n');
  await git(['add', 'README.md'], seedDir);
  await git(['commit', '-m', 'second commit'], seedDir);
  const secondSha = await git(['rev-parse', 'HEAD'], seedDir);
  await git(['push', 'origin', 'HEAD'], seedDir);

  return { geminiDir, pluginDir, firstSha, secondSha };
}

test('checkForUpdates compares local git HEAD with mocked GitHub API and respects rate-limit cache', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'agy-updater-check-'));
  try {
    const { geminiDir, pluginDir, firstSha, secondSha } = await createTempPluginWithRemote(root);
    const cacheFile = path.join(root, 'github-cache.json');

    let fetchCalls = 0;
    const mockFetch = async () => {
      fetchCalls += 1;
      return {
        ok: true,
        status: 200,
        headers: new Map([['x-ratelimit-remaining', '59']]),
        json: async () => [{ sha: secondSha }],
      };
    };

    const githubService = new GithubMetaService(cacheFile, { fetchImpl: mockFetch });
    const scanResult = {
      plugins: [
        {
          id: 'demo-plugin',
          name: 'Demo Plugin',
          scope: 'global',
          watchKey: 'plugin:demo-plugin',
          path: pluginDir,
          realPath: pluginDir,
          github: { owner: 'octocat', repo: 'demo-plugin', repoUrl: 'https://github.com/octocat/demo-plugin' },
        },
      ],
      globalSkills: [],
      projectSkills: [],
    };

    const res1 = await checkForUpdates({ scanResult, githubMetaService: githubService });
    assert.equal(fetchCalls, 1);
    assert.equal(res1.rateLimited, false);
    assert.equal(res1.items[0].updateAvailable, true);
    assert.equal(res1.items[0].canAutoUpdate, true);
    assert.equal(res1.items[0].localRef, firstSha.slice(0, 7));
    assert.equal(res1.items[0].remoteRef, secondSha.slice(0, 7));

    // Dirty worktree blocks auto-update
    await fs.writeFile(path.join(pluginDir, 'uncommitted.txt'), 'dirty');
    const resDirty = await checkForUpdates({ scanResult, githubMetaService: githubService });
    assert.equal(resDirty.items[0].updateAvailable, true);
    assert.equal(resDirty.items[0].canAutoUpdate, false);
    assert.match(resDirty.items[0].reason, /unsaved local edits/i);
    await fs.rm(path.join(pluginDir, 'uncommitted.txt'));

    // Rate-limit response persists rateLimitedUntil and skips subsequent network calls
    let rateFetchCalls = 0;
    const resetEpochSec = Math.floor((Date.now() + 600_000) / 1000);
    const rateLimitedService = new GithubMetaService(cacheFile, {
      fetchImpl: async () => {
        rateFetchCalls += 1;
        return {
          ok: false,
          status: 403,
          headers: new Map([
            ['x-ratelimit-remaining', '0'],
            ['x-ratelimit-reset', String(resetEpochSec)],
          ]),
        };
      },
    });
    const resRate = await checkForUpdates({ scanResult, githubMetaService: rateLimitedService });
    assert.equal(rateFetchCalls, 1);
    assert.equal(resRate.rateLimited, true);
    assert.ok(resRate.rateLimitedUntil);

    const resCachedSkip = await checkForUpdates({ scanResult, githubMetaService: rateLimitedService });
    assert.equal(rateFetchCalls, 1);
    assert.equal(resCachedSkip.rateLimited, true);
    assert.match(resCachedSkip.warning, /rate limit/i);

    assert.ok(geminiDir);
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});

test('applySelectedUpdates blocks dirty trees, creates .bak snapshots, and fast-forwards clean git repos', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'agy-updater-apply-'));
  try {
    const { pluginDir, firstSha, secondSha } = await createTempPluginWithRemote(root);
    const backupDir = path.join(root, 'backups');
    const scanResult = {
      plugins: [
        {
          id: 'demo-plugin',
          name: 'Demo Plugin',
          scope: 'global',
          watchKey: 'plugin:demo-plugin',
          path: pluginDir,
          realPath: pluginDir,
        },
      ],
      globalSkills: [],
      projectSkills: [],
    };

    // Dirty tree is blocked with plain-English message and HEAD does not move
    await fs.writeFile(path.join(pluginDir, 'local-edit.txt'), 'unsaved');
    const blocked = await applySelectedUpdates({
      keys: ['plugin:demo-plugin'],
      scanResult,
      backupDir,
    });
    assert.equal(blocked.updatedCount, 0);
    assert.equal(blocked.blockedCount, 1);
    assert.equal(blocked.results[0].status, 'blocked-dirty');
    assert.equal(await git(['rev-parse', 'HEAD'], pluginDir), firstSha);

    // Clean tree creates backup and fast-forwards to secondSha
    await fs.rm(path.join(pluginDir, 'local-edit.txt'));
    const applied = await applySelectedUpdates({
      keys: ['plugin:demo-plugin'],
      scanResult,
      backupDir,
    });
    assert.equal(applied.updatedCount, 1);
    assert.equal(applied.results[0].status, 'updated');
    assert.equal(await git(['rev-parse', 'HEAD'], pluginDir), secondSha);
    assert.ok(applied.results[0].backupPath);
    const backedUpHead = await fs.readFile(path.join(applied.results[0].backupPath, 'pre-update-head.txt'), 'utf8');
    assert.equal(backedUpHead.trim(), firstSha);
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});

test('HTTP /api/updates/check and /api/updates/apply work end-to-end', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'agy-updater-http-'));
  const { geminiDir, pluginDir, secondSha } = await createTempPluginWithRemote(root);
  const dataDir = path.join(root, '.local-data');
  const projectDir = path.join(root, 'proj');
  const trashDir = path.join(root, 'trash');
  await fs.mkdir(projectDir, { recursive: true });

  const app = createAppServer({
    port: 0,
    geminiDir,
    dataDir,
    defaultProjectDir: projectDir,
    trashDir,
    fetchImpl: async () => ({
      ok: true,
      status: 200,
      headers: new Map([['x-ratelimit-remaining', '58']]),
      json: async () => [{ sha: secondSha }],
    }),
  });
  const port = await app.start();
  const baseUrl = `http://127.0.0.1:${port}`;
  try {
    const checkRes = await fetch(`${baseUrl}/api/updates/check`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ projectDir }),
    });
    assert.equal(checkRes.status, 200);
    const checkData = await checkRes.json();
    assert.equal(checkData.items.length, 1);
    assert.equal(checkData.items[0].canAutoUpdate, true);

    const applyRes = await fetch(`${baseUrl}/api/updates/apply`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ keys: ['plugin:demo-plugin'], projectDir }),
    });
    assert.equal(applyRes.status, 200);
    const applyData = await applyRes.json();
    assert.equal(applyData.updatedCount, 1);
    assert.equal(await git(['rev-parse', 'HEAD'], pluginDir), secondSha);
  } finally {
    await app.stop();
    await fs.rm(root, { recursive: true, force: true });
  }
});
