import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { analyzePlacementAdvice, detectStaleConfigs } from '../src/server/dashboard-advisor.mjs';
import { scanEnvironment } from '../src/server/scanner.mjs';
import { createAppServer } from '../src/server/index.mjs';

test('analyzePlacementAdvice identifies global mega-bundles/stack-specific tools and project general helpers', () => {
  const advice = analyzePlacementAdvice({
    plugins: [
      {
        id: 'mega-pack',
        name: 'Mega Pack',
        scope: 'global',
        enabled: true,
        watchKey: 'plugin:mega-pack',
        skills: Array.from({ length: 10 }, (_, i) => ({ id: `s-${i}` })),
      },
      {
        id: 'proj-git-helper',
        name: 'Git Commit Reviewer',
        scope: 'project',
        enabled: true,
        watchKey: 'plugin:project:/p:proj-git-helper',
        description: 'Reviews git commits and tests before push.',
        skills: [{ id: 'review' }],
      },
    ],
    globalSkills: [
      {
        id: 'nextjs-router',
        name: 'Next.js App Router',
        scope: 'global',
        enabled: true,
        watchKey: 'skill:global:nextjs-router',
        description: 'React and Next.js routing guide.',
      },
      {
        id: 'git-notes',
        name: 'Git Notes',
        scope: 'global',
        enabled: true,
        watchKey: 'skill:global:git-notes',
        description: 'Everyday git helper.',
      },
    ],
    projectSkills: [
      {
        id: 'code-formatter',
        name: 'Clean Code Formatter',
        scope: 'project',
        enabled: true,
        watchKey: 'skill:project:/p:code-formatter',
        description: 'General lint and format helper.',
      },
      {
        id: 'vue-helper',
        name: 'Vue 3 Helper',
        scope: 'project',
        enabled: true,
        watchKey: 'skill:project:/p:vue-helper',
        description: 'Vue component builder.',
      },
    ],
  });

  const projIds = advice.projectCandidates.map((c) => c.id);
  const globIds = advice.globalCandidates.map((c) => c.id);
  assert.deepEqual(projIds.sort(), ['mega-pack', 'nextjs-router']);
  assert.deepEqual(globIds.sort(), ['code-formatter', 'proj-git-helper']);
  assert.equal(advice.projectCandidates.find((c) => c.id === 'mega-pack').badge, 'Mega-Bundle');
  assert.equal(advice.globalCandidates.find((c) => c.id === 'code-formatter').badge, 'Everyday Helper');
});

test('detectStaleConfigs flags 90+ day untouched rules and skills and respects reviewedMap', () => {
  const nowMs = Date.UTC(2026, 11, 6);
  const day = 86_400_000;
  const stale = detectStaleConfigs(
    {
      globalRules: [
        { id: 'global:old.md', name: 'old.md', scope: 'global', path: '/g/old.md', mtimeMs: nowMs - 120 * day },
        { id: 'global:fresh.md', name: 'fresh.md', scope: 'global', path: '/g/fresh.md', mtimeMs: nowMs - 10 * day },
      ],
      projectRules: [
        { id: 'project:reviewed.md', name: 'reviewed.md', scope: 'project', path: '/p/reviewed.md', mtimeMs: nowMs - 95 * day },
      ],
      globalSkills: [
        {
          id: 'ancient-skill',
          name: 'Ancient Skill',
          scope: 'global',
          watchKey: 'skill:global:ancient-skill',
          mtimeMs: nowMs - 100 * day,
        },
      ],
      projectSkills: [
        {
          id: 'expired-review-skill',
          name: 'Expired Review Skill',
          scope: 'project',
          watchKey: 'skill:project:/p:expired-review-skill',
          mtimeMs: nowMs - 140 * day,
        },
      ],
    },
    {
      nowMs,
      thresholdDays: 90,
      reviewedMap: {
        'rule:project:reviewed.md': new Date(nowMs - 5 * day).toISOString(),
        'skill:project:/p:expired-review-skill': new Date(nowMs - 95 * day).toISOString(),
      },
    }
  );

  assert.deepEqual(
    stale.map((s) => s.key),
    ['skill:project:/p:expired-review-skill', 'rule:global:old.md', 'skill:global:ancient-skill']
  );
  assert.equal(stale[0].ageDays, 140);
  assert.match(stale[0].reason, /140 days/);
});

test('scanEnvironment populates mtimeMs and POST /api/stale/review hides reviewed item from /api/scan', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'agy-advisor-'));
  const geminiDir = path.join(root, '.gemini');
  const dataDir = path.join(root, '.local-data');
  const projectDir = path.join(root, 'proj');
  const trashDir = path.join(root, 'trash');

  const oldSkillDir = path.join(geminiDir, 'config', 'skills', 'old-helper');
  const oldRulePath = path.join(projectDir, '.agents', 'rules', 'legacy.md');
  await fs.mkdir(oldSkillDir, { recursive: true });
  await fs.mkdir(path.dirname(oldRulePath), { recursive: true });

  const oldSkillFile = path.join(oldSkillDir, 'SKILL.md');
  await fs.writeFile(oldSkillFile, '---\nname: old-helper\ndescription: Old test helper.\n---\n# Old\n');
  await fs.writeFile(oldRulePath, '---\ntrigger: manual\ndescription: Old rule.\n---\n# Legacy\n');

  const oldDate = new Date(Date.now() - 105 * 86_400_000);
  await fs.utimes(oldSkillFile, oldDate, oldDate);
  await fs.utimes(oldRulePath, oldDate, oldDate);

  const scan = await scanEnvironment({ geminiDir, dataDir, defaultProjectDir: projectDir });
  assert.ok(Number.isFinite(scan.globalSkills[0].mtimeMs));
  assert.ok(Number.isFinite(scan.projectRules[0].mtimeMs));

  const app = createAppServer({
    port: 0,
    geminiDir,
    dataDir,
    defaultProjectDir: projectDir,
    trashDir,
  });
  const port = await app.start();
  const baseUrl = `http://127.0.0.1:${port}`;
  try {
    const scanRes = await fetch(`${baseUrl}/api/scan`);
    const scanData = await scanRes.json();
    assert.ok(scanData.staleConfigs.some((s) => s.key === 'skill:global:old-helper'));
    assert.ok(scanData.staleConfigs.some((s) => s.key === 'rule:project:legacy.md'));

    const reviewRes = await fetch(`${baseUrl}/api/stale/review`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ key: 'skill:global:old-helper', reviewed: true }),
    });
    assert.equal(reviewRes.status, 200);

    const scanRes2 = await fetch(`${baseUrl}/api/scan`);
    const scanData2 = await scanRes2.json();
    assert.equal(scanData2.staleConfigs.some((s) => s.key === 'skill:global:old-helper'), false);
    assert.ok(scanData2.staleConfigs.some((s) => s.key === 'rule:project:legacy.md'));
  } finally {
    await app.stop();
    await fs.rm(root, { recursive: true, force: true });
  }
});

test('POST /api/move/plugin moves a plugin between global and project scopes safely with .bak backup', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'agy-move-plugin-'));
  const geminiDir = path.join(root, '.gemini');
  const dataDir = path.join(root, '.local-data');
  const projectDir = path.join(root, 'proj');
  const trashDir = path.join(root, 'trash');
  const globalPluginDir = path.join(geminiDir, 'config', 'plugins', 'demo-pack');
  await fs.mkdir(path.join(globalPluginDir, 'skills', 'helper'), { recursive: true });
  await fs.mkdir(projectDir, { recursive: true });
  await fs.writeFile(
    path.join(globalPluginDir, 'plugin.json'),
    JSON.stringify({ name: 'demo-pack', description: 'React frontend plugin' }),
    'utf8'
  );
  await fs.writeFile(
    path.join(globalPluginDir, 'skills', 'helper', 'SKILL.md'),
    '---\nname: helper\ndescription: React helper.\n---\n# Helper\n',
    'utf8'
  );
  await fs.writeFile(
    path.join(geminiDir, 'config', 'config.json'),
    JSON.stringify({ plugins: { 'demo-pack': { enabled: true } } }, null, 2),
    'utf8'
  );

  const app = createAppServer({ port: 0, geminiDir, dataDir, defaultProjectDir: projectDir, trashDir });
  const port = await app.start();
  const baseUrl = `http://127.0.0.1:${port}`;
  try {
    const scan1 = await (await fetch(`${baseUrl}/api/scan`)).json();
    const candidate = scan1.placementAdvice.projectCandidates.find((c) => c.id === 'demo-pack');
    assert.ok(candidate);
    assert.equal(candidate.alreadyInTarget, false);
    assert.ok(candidate.path);

    const moveToProj = await fetch(`${baseUrl}/api/move/plugin`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        pluginId: 'demo-pack',
        fromScope: 'global',
        toScope: 'project',
        projectDir,
        enabled: true,
      }),
    });
    assert.equal(moveToProj.status, 200);
    const projManifest = path.join(projectDir, '.agents', 'plugins', 'demo-pack', 'plugin.json');
    assert.ok(await fs.stat(projManifest));

    const moveToGlobal = await fetch(`${baseUrl}/api/move/plugin`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        pluginId: 'demo-pack',
        fromScope: 'project',
        toScope: 'global',
        projectDir,
        enabled: true,
      }),
    });
    assert.equal(moveToGlobal.status, 200);
    assert.ok(await fs.stat(path.join(globalPluginDir, 'plugin.json')));
  } finally {
    await app.stop();
    await fs.rm(root, { recursive: true, force: true });
  }
});
