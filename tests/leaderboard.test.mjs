import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';
import {
  LeaderboardService,
  ONE_DAY_MS,
  addCustomRegistrySource,
  attachLocalInstallStatus,
  installRegistryRepo,
  loadRegistrySources,
  rankLeaderboardItems,
  removeCustomRegistrySource,
} from '../src/server/leaderboard.mjs';
import { resolveManagerPaths } from '../src/server/config.mjs';
import { createAppServer } from '../src/server/index.mjs';

function buildMinimalZip(filename, contentStr) {
  const nameBuf = Buffer.from(filename, 'utf8');
  const dataBuf = Buffer.from(contentStr, 'utf8');
  const compressed = zlib.deflateRawSync(dataBuf);

  const localHeader = Buffer.alloc(30 + nameBuf.length);
  localHeader.writeUInt32LE(0x04034b50, 0);
  localHeader.writeUInt16LE(20, 4);
  localHeader.writeUInt16LE(0, 6);
  localHeader.writeUInt16LE(8, 8);
  localHeader.writeUInt32LE(0, 14);
  localHeader.writeUInt32LE(compressed.length, 18);
  localHeader.writeUInt32LE(dataBuf.length, 22);
  localHeader.writeUInt16LE(nameBuf.length, 26);
  localHeader.writeUInt16LE(0, 28);
  nameBuf.copy(localHeader, 30);

  const centralHeader = Buffer.alloc(46 + nameBuf.length);
  centralHeader.writeUInt32LE(0x02014b50, 0);
  centralHeader.writeUInt16LE(20, 4);
  centralHeader.writeUInt16LE(20, 6);
  centralHeader.writeUInt16LE(8, 10);
  centralHeader.writeUInt32LE(compressed.length, 20);
  centralHeader.writeUInt32LE(dataBuf.length, 24);
  centralHeader.writeUInt16LE(nameBuf.length, 28);
  centralHeader.writeUInt32LE(0, 42);
  nameBuf.copy(centralHeader, 46);

  const cdOffset = localHeader.length + compressed.length;
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(1, 8);
  eocd.writeUInt16LE(1, 10);
  eocd.writeUInt32LE(centralHeader.length, 12);
  eocd.writeUInt32LE(cdOffset, 16);

  return Buffer.concat([localHeader, compressed, centralHeader, eocd]);
}

test('data/registries.json includes all 17 verified official and community repositories', async () => {
  const paths = resolveManagerPaths();
  const sources = await loadRegistrySources({ registriesFile: paths.registriesFile });
  const slugs = new Set(sources.map((s) => s.slug));
  assert.equal(sources.length, 17);

  for (const expected of [
    'vercel-labs/agent-skills',
    'vercel-labs/skills',
    'vercel-labs/agent-browser',
    'anthropics/skills',
    'MicrosoftDocs/Agent-Skills',
    'google-gemini/gemini-skills',
    'VoltAgent/awesome-agent-skills',
    'obra/superpowers',
    'roundpilot/superpowers-antigravity',
    'openai/skills',
    'mattpocock/skills',
    'garrytan/gstack',
    'K-Dense-AI/scientific-agent-skills',
    'LNPANDY/agy-bookmarks',
    'yuhuan-dev/antigravity-usage-monitor',
    'INK-Q/agy-fast',
    'WhiteBr1ck/agy-powertools',
  ]) {
    assert.ok(slugs.has(expected), `Expected ${expected} in data/registries.json`);
  }
});

test('addCustomRegistrySource and removeCustomRegistrySource validate URLs and persist cleanly', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'agy-lb-src-'));
  try {
    const customFile = path.join(root, 'custom-registries.json');
    await assert.rejects(
      () => addCustomRegistrySource({ customRegistriesFile: customFile, repoInput: 'not a valid repo' }),
      /valid GitHub repository/i
    );

    const added = await addCustomRegistrySource({
      customRegistriesFile: customFile,
      repoInput: 'example-org/cool-skills',
      name: 'Cool Skills',
    });
    assert.equal(added.entry.slug, 'example-org/cool-skills');
    assert.equal(added.entry.custom, true);
    assert.equal(added.sources.length, 1);

    const removed = await removeCustomRegistrySource({
      customRegistriesFile: customFile,
      idOrSlug: 'example-org/cool-skills',
    });
    assert.equal(removed.removed, true);
    assert.equal(removed.sources.length, 0);
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});

test('rankLeaderboardItems deterministically ranks all-time, trending, and hot views', () => {
  const nowMs = Date.parse('2026-12-06T00:00:00.000Z');
  const items = [
    {
      id: 'giant-old',
      name: 'Giant Old Repo',
      stars: 25000,
      starsDelta: 5,
      pushedAt: '2026-08-01T00:00:00.000Z',
    },
    {
      id: 'fast-rising',
      name: 'Fast Rising Repo',
      stars: 3500,
      starsDelta: 120,
      pushedAt: '2026-12-04T00:00:00.000Z',
    },
    {
      id: 'fresh-hot',
      name: 'Fresh Hot Repo',
      stars: 800,
      starsDelta: 60,
      pushedAt: '2026-12-05T20:00:00.000Z',
    },
  ];

  const allTime = rankLeaderboardItems(items, 'all-time', { nowMs });
  assert.deepEqual(
    allTime.map((i) => i.id),
    ['giant-old', 'fast-rising', 'fresh-hot']
  );
  assert.equal(allTime[0].rank, 1);

  const trending = rankLeaderboardItems(items, 'trending', { nowMs });
  assert.equal(trending[0].id, 'fast-rising');

  const hot = rankLeaderboardItems(items, 'hot', { nowMs });
  assert.equal(hot[0].id, 'fast-rising');
  assert.equal(hot[2].id, 'giant-old');
});

test('LeaderboardService respects 24h TTL, force refresh, starsDelta, rate-limit guard, and offline fallback', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'agy-lb-cache-'));
  try {
    const cacheFile = path.join(root, 'leaderboard-cache.json');
    const sources = [
      {
        id: 'repo-a',
        name: 'Repo A',
        owner: 'acme',
        repo: 'repo-a',
        slug: 'acme/repo-a',
        slugKey: 'acme/repo-a',
        repoUrl: 'https://github.com/acme/repo-a',
        category: 'Test',
        kind: 'skill-pack',
        badge: 'Official',
        summary: 'Test A',
        defaultBranch: 'main',
        fallbackStars: 100,
      },
      {
        id: 'repo-b',
        name: 'Repo B',
        owner: 'acme',
        repo: 'repo-b',
        slug: 'acme/repo-b',
        slugKey: 'acme/repo-b',
        repoUrl: 'https://github.com/acme/repo-b',
        category: 'Test',
        kind: 'plugin',
        badge: 'Community',
        summary: 'Test B',
        defaultBranch: 'main',
        fallbackStars: 50,
      },
    ];

    let fetchCalls = 0;
    let mode = 'normal';
    const service = new LeaderboardService(cacheFile, {
      fetchImpl: async (url) => {
        fetchCalls += 1;
        if (mode === 'offline') {
          throw new Error('ENOTFOUND');
        }
        if (mode === 'ratelimit') {
          return {
            ok: false,
            status: 403,
            headers: new Map([
              ['x-ratelimit-remaining', '0'],
              ['x-ratelimit-reset', String(Math.floor((Date.now() + 1800000) / 1000))],
            ]),
          };
        }
        const isA = url.includes('repo-a');
        return {
          ok: true,
          status: 200,
          headers: new Map([['x-ratelimit-remaining', '58']]),
          async json() {
            return {
              owner: { login: 'acme' },
              name: isA ? 'repo-a' : 'repo-b',
              stargazers_count: mode === 'bump' ? (isA ? 1050 : 210) : isA ? 1000 : 200,
              forks_count: 10,
              pushed_at: '2026-12-05T00:00:00.000Z',
              updated_at: '2026-12-05T00:00:00.000Z',
              default_branch: 'main',
              description: 'Live description',
            };
          },
        };
      },
    });

    const t0 = Date.parse('2026-12-05T12:00:00.000Z');
    const first = await service.refresh(sources, { force: false, nowMs: t0 });
    assert.equal(first.fetchedCount, 2);
    assert.equal(fetchCalls, 2);

    // Within 24h TTL -> zero extra network calls
    const cachedSkip = await service.refresh(sources, { force: false, nowMs: t0 + ONE_DAY_MS / 2 });
    assert.equal(cachedSkip.fetchedCount, 0);
    assert.equal(fetchCalls, 2);

    // Force refresh computes starsDelta
    mode = 'bump';
    const bumped = await service.refresh(sources, { force: true, nowMs: t0 + 1000 });
    assert.equal(bumped.fetchedCount, 2);
    assert.equal(bumped.repos['acme/repo-a'].starsDelta, 50);

    // Rate-limit preserves cached repos and emits plain-English notice
    mode = 'ratelimit';
    const limited = await service.refresh(sources, { force: true, nowMs: t0 + 2000 });
    assert.equal(limited.rateLimited, true);
    assert.match(limited.notice, /rate limit/i);
    assert.equal(limited.repos['acme/repo-a'].stars, 1050);

    // Offline preserves cached repos too
    mode = 'offline';
    const offline = await service.refresh(sources, { force: true, nowMs: t0 + 3000 });
    assert.equal(offline.offlineError, true);
    assert.match(offline.notice, /offline|cached/i);
    assert.equal(offline.repos['acme/repo-a'].stars, 1050);
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});

test('attachLocalInstallStatus marks installed global/project items and active/paused status', () => {
  const entries = [
    { id: 'agent-browser', owner: 'vercel-labs', repo: 'agent-browser', slug: 'vercel-labs/agent-browser' },
    { id: 'gemini-skills', owner: 'google-gemini', repo: 'gemini-skills', slug: 'google-gemini/gemini-skills' },
    { id: 'other', owner: 'foo', repo: 'bar', slug: 'foo/bar' },
  ];
  const scanResult = {
    plugins: [
      { id: 'agent-browser', enabled: true, scope: 'global', github: { owner: 'vercel-labs', repo: 'agent-browser' } },
    ],
    globalSkills: [],
    projectSkills: [
      { id: 'gemini-skills', enabled: false, scope: 'project', github: null },
    ],
  };

  const out = attachLocalInstallStatus(entries, scanResult);
  assert.equal(out[0].installedStatus.installed, true);
  assert.equal(out[0].installedStatus.active, true);
  assert.deepEqual(out[0].installedStatus.scopes, ['global']);
  assert.match(out[0].installedStatus.badgeText, /Global · Active/);

  assert.equal(out[1].installedStatus.installed, true);
  assert.equal(out[1].installedStatus.active, false);
  assert.deepEqual(out[1].installedStatus.scopes, ['project']);

  assert.equal(out[2].installedStatus.installed, false);
});

test('installRegistryRepo installs via git clone, routes single-skill to globalSkillsDir, and falls back to zipball', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'agy-lb-inst-'));
  try {
    const paths = resolveManagerPaths({
      geminiDir: path.join(root, '.gemini'),
      dataDir: path.join(root, '.local-data'),
      defaultProjectDir: path.join(root, 'proj'),
    });
    await fs.mkdir(paths.pluginsDir, { recursive: true });
    await fs.mkdir(paths.globalSkillsDir, { recursive: true });

    // 1. Direct git clone of a single skill -> routed into globalSkillsDir
    const clonedCalls = [];
    const res1 = await installRegistryRepo({
      owner: 'acme',
      repo: 'solo-skill',
      targetScope: 'global',
      paths,
      execFileImpl: async (cmd, args) => {
        clonedCalls.push([cmd, args]);
        const dest = args[args.length - 1];
        await fs.mkdir(dest, { recursive: true });
        await fs.writeFile(path.join(dest, 'SKILL.md'), '---\nname: solo-skill\n---\nSolo', 'utf8');
        return { stdout: '', stderr: '' };
      },
    });
    assert.equal(clonedCalls[0][0], 'git');
    assert.equal(res1.method, 'git-clone');
    assert.equal(res1.installedTo, path.join(paths.globalSkillsDir, 'solo-skill'));

    // Duplicate refusal
    await assert.rejects(
      () => installRegistryRepo({ owner: 'acme', repo: 'solo-skill', targetScope: 'global', paths }),
      /already installed/i
    );

    // 2. Zipball fallback when git is missing (ENOENT)
    const zipBuf = buildMinimalZip('repo-pack-main/plugin.json', JSON.stringify({ name: 'repo-pack' }));
    const res2 = await installRegistryRepo({
      owner: 'acme',
      repo: 'repo-pack',
      defaultBranch: 'main',
      targetScope: 'global',
      paths,
      execFileImpl: async () => {
        const err = new Error('spawn git ENOENT');
        err.code = 'ENOENT';
        throw err;
      },
      fetchImpl: async (url) => {
        assert.match(url, /codeload\.github\.com\/acme\/repo-pack\/zip\/refs\/heads\/main/);
        return {
          ok: true,
          status: 200,
          async arrayBuffer() {
            return zipBuf;
          },
        };
      },
    });
    assert.equal(res2.method, 'zipball');
    const installedManifest = await fs.readFile(path.join(paths.pluginsDir, 'repo-pack', 'plugin.json'), 'utf8');
    assert.match(installedManifest, /repo-pack/);

    // 3. Unsafe slug rejection
    await assert.rejects(
      () => installRegistryRepo({ owner: '../bad', repo: 'repo', targetScope: 'global', paths }),
      /Invalid GitHub repository/i
    );
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});

test('HTTP /api/leaderboard endpoints serve rankings, refresh, manage sources, and install directly', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'agy-lb-srv-'));
  const geminiDir = path.join(root, '.gemini');
  const dataDir = path.join(root, '.local-data');
  const projectDir = path.join(root, 'project');
  await fs.mkdir(path.join(geminiDir, 'config', 'plugins'), { recursive: true });
  await fs.mkdir(path.join(geminiDir, 'config', 'skills'), { recursive: true });
  await fs.mkdir(path.join(projectDir, '.agents', 'skills'), { recursive: true });

  const srv = createAppServer({
    port: 0,
    geminiDir,
    dataDir,
    defaultProjectDir: projectDir,
    fetchImpl: async (url) => {
      const repoName = url.split('/').pop();
      return {
        ok: true,
        status: 200,
        headers: new Map([['x-ratelimit-remaining', '59']]),
        async json() {
          return {
            owner: { login: 'vercel-labs' },
            name: repoName,
            stargazers_count: 19000,
            forks_count: 300,
            pushed_at: '2026-12-05T10:00:00.000Z',
            updated_at: '2026-12-05T10:00:00.000Z',
            default_branch: 'main',
          };
        },
      };
    },
    execFileImpl: async (_cmd, args) => {
      const dest = args[args.length - 1];
      await fs.mkdir(dest, { recursive: true });
      await fs.writeFile(path.join(dest, 'SKILL.md'), '---\nname: direct-skill\n---\nHi', 'utf8');
      return { stdout: '', stderr: '' };
    },
  });

  const port = await srv.start();
  const baseUrl = `http://127.0.0.1:${port}`;
  try {
    const getRes = await fetch(`${baseUrl}/api/leaderboard?view=all-time`);
    assert.equal(getRes.status, 200);
    const board = await getRes.json();
    assert.ok(board.items.length >= 7);

    const refRes = await fetch(`${baseUrl}/api/leaderboard/refresh`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ view: 'trending', force: true }),
    });
    assert.equal(refRes.status, 200);
    const refData = await refRes.json();
    assert.ok(refData.fetchedCount >= 7);

    const addRes = await fetch(`${baseUrl}/api/leaderboard/sources`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ repoUrl: 'custom-owner/direct-skill' }),
    });
    assert.equal(addRes.status, 200);

    const instRes = await fetch(`${baseUrl}/api/leaderboard/install`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ owner: 'custom-owner', repo: 'direct-skill', targetScope: 'project', projectDir }),
    });
    assert.equal(instRes.status, 200);
    const instData = await instRes.json();
    assert.equal(instData.ok, true);
    const skillExists = await fs
      .access(path.join(projectDir, '.agents', 'skills', 'direct-skill', 'SKILL.md'))
      .then(() => true)
      .catch(() => false);
    assert.equal(skillExists, true);

    const delRes = await fetch(`${baseUrl}/api/leaderboard/sources?id=${encodeURIComponent('custom-owner/direct-skill')}`, {
      method: 'DELETE',
    });
    assert.equal(delRes.status, 200);
  } finally {
    await srv.stop();
    await fs.rm(root, { recursive: true, force: true });
  }
});
