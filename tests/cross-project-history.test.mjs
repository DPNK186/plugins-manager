import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import {
  deleteActivityHistory,
  getHistoryFilePath,
  queryActivityHistory,
  recordActivityEvent,
} from '../src/server/activity-history.mjs';
import {
  batchCopyToProject,
  copyItemToGlobal,
  propagateUpdateAcrossProjects,
  scanCrossProjectCatalog,
} from '../src/server/cross-project.mjs';
import { scanStandaloneSkills } from '../src/server/scanner.mjs';
import { createAppServer } from '../src/server/index.mjs';
import { listTrash } from '../src/server/trash.mjs';

async function makeTempDir(prefix) {
  return fs.mkdtemp(path.join(os.tmpdir(), prefix));
}

async function writeSkill(baseDir, id, { name, author, version, homepage, body = 'Hello' }) {
  const dir = path.join(baseDir, id);
  await fs.mkdir(dir, { recursive: true });
  const fm = [
    '---',
    `name: ${name || id}`,
    `description: Skill ${id}`,
    author ? `author: ${author}` : null,
    version ? `version: ${version}` : null,
    homepage ? `homepage: ${homepage}` : null,
    '---',
    body,
  ]
    .filter(Boolean)
    .join('\n');
  await fs.writeFile(path.join(dir, 'SKILL.md'), fm, 'utf8');
  return dir;
}

test('scanCrossProjectCatalog deduplicates skills, extracts metadata, and detects version drift', async (t) => {
  const root = await makeTempDir('pm-cross-');
  t.after(() => fs.rm(root, { recursive: true, force: true }));

  const projA = path.join(root, 'ProjA');
  const projB = path.join(root, 'ProjB');
  await writeSkill(path.join(projA, '.agents', 'skills'), 'shared-ui', {
    name: 'Shared UI',
    author: 'DPNE03',
    version: '1.0.0',
    homepage: 'https://example.com/shared-ui',
  });
  await writeSkill(path.join(projB, '.agents', 'skills'), 'shared-ui', {
    name: 'Shared UI',
    author: 'DPNE03',
    version: '2.0.0',
    homepage: 'https://example.com/shared-ui',
  });
  await writeSkill(path.join(projB, '.agents', 'skills'), 'only-in-b', {
    name: 'Only In B',
    author: 'Alice',
    version: '0.5.0',
  });

  const projASkills = await scanStandaloneSkills(path.join(projA, '.agents', 'skills'), 'project');
  const catalog = await scanCrossProjectCatalog({
    projects: [
      { name: 'ProjA', path: projA },
      { name: 'ProjB', path: projB },
    ],
    activeProjectDir: projA,
    projectSkills: projASkills,
    projectPlugins: [],
  });

  assert.equal(catalog.totalScannedProjects, 1);
  assert.equal(catalog.items.length, 2);

  const onlyB = catalog.items.find((i) => i.id === 'only-in-b');
  assert.equal(onlyB.inActiveProject, false);
  assert.equal(onlyB.author, 'Alice');
  assert.equal(onlyB.version, '0.5.0');

  const shared = catalog.items.find((i) => i.id === 'shared-ui');
  assert.equal(shared.inActiveProject, true);
  assert.equal(shared.projectCount, 2);
  assert.equal(shared.hasVersionDrift, true);
  assert.equal(shared.version, '2.0.0');
  assert.equal(shared.sourceUrl, 'https://example.com/shared-ui');

  assert.equal(catalog.projectSummaries.length, 1);
  assert.equal(catalog.projectSummaries[0].missingCount, 1);
  assert.equal(catalog.projectSummaries[0].missingItems[0].id, 'only-in-b');
});

test('copyItemToGlobal and batchCopyToProject copy safely and skip existing items', async (t) => {
  const root = await makeTempDir('pm-copy-');
  t.after(() => fs.rm(root, { recursive: true, force: true }));

  const projSrc = path.join(root, 'ProjSrc');
  const projDst = path.join(root, 'ProjDst');
  const globalSkills = path.join(root, 'global-skills');
  const globalPlugins = path.join(root, 'global-plugins');

  const s1 = await writeSkill(path.join(projSrc, '.agents', 'skills'), 'skill-one', { version: '1.0.0' });
  const s2 = await writeSkill(path.join(projSrc, '.agents', 'skills'), 'skill-two', { version: '1.1.0' });
  await writeSkill(path.join(projDst, '.agents', 'skills'), 'skill-one', { version: '1.0.0' });

  const gRes = await copyItemToGlobal({
    sourcePath: s1,
    kind: 'skill',
    itemId: 'skill-one',
    globalSkillsDir: globalSkills,
    globalPluginsDir: globalPlugins,
  });
  assert.equal(gRes.scope, 'global');
  await assert.rejects(
    () =>
      copyItemToGlobal({
        sourcePath: s1,
        kind: 'skill',
        itemId: 'skill-one',
        globalSkillsDir: globalSkills,
        globalPluginsDir: globalPlugins,
      }),
    /already exists in Global/
  );

  const batch = await batchCopyToProject({
    items: [
      { kind: 'skill', itemId: 'skill-one', sourcePath: s1 },
      { kind: 'skill', itemId: 'skill-two', sourcePath: s2 },
    ],
    activeProjectDir: projDst,
    isAllowedSource: () => true,
  });
  assert.equal(batch.copied.length, 1);
  assert.equal(batch.copied[0].itemId, 'skill-two');
  assert.equal(batch.skipped.length, 1);
  assert.equal(batch.errors.length, 0);
});

test('propagateUpdateAcrossProjects updates active and _disabled targets and backs up old copies to Trash', async (t) => {
  const root = await makeTempDir('pm-prop-');
  t.after(() => fs.rm(root, { recursive: true, force: true }));

  const projA = path.join(root, 'ProjA');
  const projB = path.join(root, 'ProjB');
  const projC = path.join(root, 'ProjC');
  const trashDir = path.join(root, 'trash');

  const srcNew = await writeSkill(path.join(projA, '.agents', 'skills'), 'my-skill', {
    version: '2.0.0',
    body: 'NEW-CONTENT-V2',
  });
  await writeSkill(path.join(projB, '.agents', 'skills'), 'my-skill', {
    version: '1.0.0',
    body: 'OLD-CONTENT-V1',
  });
  await writeSkill(path.join(projC, '.agents', 'skills', '_disabled'), 'my-skill', {
    version: '1.0.0',
    body: 'OLD-DISABLED-V1',
  });

  const res = await propagateUpdateAcrossProjects({
    sourcePath: srcNew,
    kind: 'skill',
    itemId: 'my-skill',
    projects: [
      { name: 'ProjA', path: projA },
      { name: 'ProjB', path: projB },
      { name: 'ProjC', path: projC },
    ],
    trashDir,
    isAllowedSource: () => true,
  });

  assert.equal(res.updated.length, 2);
  assert.equal(res.skipped.length, 1);
  assert.equal(res.errors.length, 0);

  const bContent = await fs.readFile(path.join(projB, '.agents', 'skills', 'my-skill', 'SKILL.md'), 'utf8');
  const cContent = await fs.readFile(path.join(projC, '.agents', 'skills', '_disabled', 'my-skill', 'SKILL.md'), 'utf8');
  assert.match(bContent, /NEW-CONTENT-V2/);
  assert.match(cContent, /NEW-CONTENT-V2/);

  const trashItems = await listTrash(trashDir);
  assert.equal(trashItems.length, 2);
});

test('activity-history records, filters, deletes, and clears events with backup', async (t) => {
  const root = await makeTempDir('pm-hist-');
  t.after(() => fs.rm(root, { recursive: true, force: true }));

  const historyFile = getHistoryFilePath(root);
  const backupDir = path.join(root, 'backups');

  const e1 = await recordActivityEvent(historyFile, {
    action: 'added',
    kind: 'skill',
    itemId: 'ui-ux-pro-max',
    name: 'UI UX Pro Max',
    author: 'DPNE03',
    version: '1.2.0',
    sourceUrl: 'https://github.com/example/ui-ux-pro-max',
    scope: 'project',
    projectName: 'AI-PhancongCongviec',
  });
  assert.equal(e1.recorded, true);

  await recordActivityEvent(historyFile, {
    action: 'disabled',
    kind: 'plugin',
    itemId: 'firebase',
    name: 'Firebase',
    scope: 'global',
    projectName: 'Global',
  });

  const all = await queryActivityHistory(historyFile, {});
  assert.equal(all.total, 2);

  const onlyDisabled = await queryActivityHistory(historyFile, { action: 'disabled' });
  assert.equal(onlyDisabled.entries.length, 1);
  assert.equal(onlyDisabled.entries[0].itemId, 'firebase');

  const searchAuthor = await queryActivityHistory(historyFile, { q: 'DPNE03' });
  assert.equal(searchAuthor.entries.length, 1);
  assert.equal(searchAuthor.entries[0].sourceUrl, 'https://github.com/example/ui-ux-pro-max');

  const delOne = await deleteActivityHistory(historyFile, { id: e1.entry.id });
  assert.equal(delOne.removed, 1);
  assert.equal(delOne.remaining, 1);

  const cleared = await deleteActivityHistory(historyFile, { clearAll: true, backupDir });
  assert.equal(cleared.remaining, 0);
});

test('HTTP endpoints /api/projects/cross-catalog, /api/copy-to-global, /api/copy-batch-to-project, /api/projects/propagate-update, and /api/history work end-to-end', async (t) => {
  const root = await makeTempDir('pm-http-cross-');
  const geminiDir = path.join(root, '.gemini');
  const dataDir = path.join(root, '.local-data');
  const trashDir = path.join(root, 'trash');
  const projA = path.join(root, 'ProjectAlpha');
  const projB = path.join(root, 'ProjectBeta');

  await fs.mkdir(path.join(geminiDir, 'config', 'skills'), { recursive: true });
  await fs.mkdir(path.join(geminiDir, 'config', 'plugins'), { recursive: true });
  await fs.mkdir(projA, { recursive: true });
  await fs.mkdir(projB, { recursive: true });

  await writeSkill(path.join(projA, '.agents', 'skills'), 'shared-kit', {
    name: 'Shared Kit',
    author: 'DPNE03',
    version: '1.0.0',
    homepage: 'https://github.com/DPNK186/shared-kit',
    body: 'V1',
  });
  const srcB = await writeSkill(path.join(projB, '.agents', 'skills'), 'shared-kit', {
    name: 'Shared Kit',
    author: 'DPNE03',
    version: '2.0.0',
    homepage: 'https://github.com/DPNK186/shared-kit',
    body: 'V2-LATEST',
  });
  const onlyB = await writeSkill(path.join(projB, '.agents', 'skills'), 'extra-tool', {
    name: 'Extra Tool',
    author: 'DPNE03',
    version: '1.0.0',
    body: 'EXTRA',
  });

  const app = createAppServer({
    port: 0,
    geminiDir,
    dataDir,
    trashDir,
    defaultProjectDir: projA,
  });
  const port = await app.start();
  const baseUrl = `http://127.0.0.1:${port}`;
  t.after(async () => {
    await app.stop();
    await fs.rm(root, { recursive: true, force: true });
  });

  // Register ProjectBeta
  const addProjRes = await fetch(`${baseUrl}/api/projects`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ path: projB, name: 'ProjectBeta' }),
  });
  assert.equal(addProjRes.status, 200);

  // 1. GET /api/projects/cross-catalog
  const catRes = await fetch(`${baseUrl}/api/projects/cross-catalog?projectDir=${encodeURIComponent(projA)}`);
  assert.equal(catRes.status, 200);
  const cat = await catRes.json();
  assert.equal(cat.items.length, 2);
  assert.equal(cat.projectSummaries[0].missingCount, 1);

  // 2. POST /api/copy-batch-to-project
  const batchRes = await fetch(`${baseUrl}/api/copy-batch-to-project`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      projectDir: projA,
      sourceProjectName: 'ProjectBeta',
      items: [{ kind: 'skill', itemId: 'extra-tool', name: 'Extra Tool', sourcePath: onlyB }],
    }),
  });
  assert.equal(batchRes.status, 200);
  const batchData = await batchRes.json();
  assert.equal(batchData.copied.length, 1);

  // 3. POST /api/copy-to-global
  const globalRes = await fetch(`${baseUrl}/api/copy-to-global`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      projectDir: projA,
      sourcePath: onlyB,
      sourceProjectName: 'ProjectBeta',
      kind: 'skill',
      itemId: 'extra-tool',
      name: 'Extra Tool',
    }),
  });
  assert.equal(globalRes.status, 200);

  // 4. POST /api/projects/propagate-update
  const propRes = await fetch(`${baseUrl}/api/projects/propagate-update`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      projectDir: projA,
      sourcePath: srcB,
      kind: 'skill',
      itemId: 'shared-kit',
      name: 'Shared Kit',
      version: '2.0.0',
    }),
  });
  assert.equal(propRes.status, 200);
  const propData = await propRes.json();
  assert.equal(propData.updated.length, 1);
  const updatedText = await fs.readFile(path.join(projA, '.agents', 'skills', 'shared-kit', 'SKILL.md'), 'utf8');
  assert.match(updatedText, /V2-LATEST/);

  // 5. GET /api/history verifies recorded events
  const histRes = await fetch(`${baseUrl}/api/history`);
  assert.equal(histRes.status, 200);
  const hist = await histRes.json();
  assert.ok(hist.total >= 3);
  assert.ok(hist.entries.some((e) => e.action === 'propagated' && e.itemId === 'shared-kit'));
  assert.ok(hist.entries.some((e) => e.action === 'cloned' && e.scope === 'global'));

  // 6. DELETE /api/history?clearAll=true
  const delRes = await fetch(`${baseUrl}/api/history?clearAll=true`, { method: 'DELETE' });
  assert.equal(delRes.status, 200);
  const histAfter = await (await fetch(`${baseUrl}/api/history`)).json();
  assert.equal(histAfter.total, 0);
});
