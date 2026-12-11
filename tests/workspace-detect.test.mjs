import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { createAppServer } from '../src/server/index.mjs';
import { resolveTrustedProjectDir } from '../src/server/routes/shared.mjs';
import { detectCurrentWorkspace, parseWorkspaceUriToPath } from '../src/server/workspace-detect.mjs';

function createSummaryDb(dbPath, rows) {
  const db = new DatabaseSync(dbPath);
  db.exec(`
    CREATE TABLE conversation_summaries (
      conversation_id TEXT PRIMARY KEY,
      title TEXT NOT NULL DEFAULT '',
      step_count INTEGER NOT NULL DEFAULT 0,
      last_modified_time DATETIME NOT NULL,
      workspace_uris TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT '',
      agent_name TEXT NOT NULL DEFAULT '',
      parent_conversation_id TEXT NOT NULL DEFAULT '',
      nesting_depth INTEGER NOT NULL DEFAULT 0
    );
  `);
  const insert = db.prepare(`
    INSERT INTO conversation_summaries (
      conversation_id, title, step_count, last_modified_time, workspace_uris,
      status, agent_name, parent_conversation_id, nesting_depth
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `);
  for (const r of rows) {
    insert.run(
      r.id,
      r.title || '',
      r.stepCount || 1,
      r.updatedAt,
      JSON.stringify(r.uris || []),
      r.status || 'CASCADE_RUN_STATUS_IDLE',
      r.agentName || '',
      r.parentId || '',
      r.depth || 0
    );
  }
  db.close();
}

test('parseWorkspaceUriToPath normalizes file:// and vscode-remote:// URIs cleanly', () => {
  const linuxEnv = { kind: 'linux', label: 'Linux' };
  assert.equal(parseWorkspaceUriToPath('file:///home/user/my%20app/', linuxEnv), '/home/user/my app');
  assert.equal(
    parseWorkspaceUriToPath('vscode-remote://wsl+Ubuntu/home/user/proj', linuxEnv),
    '/home/user/proj'
  );
});

test('detectCurrentWorkspace follows strict priority order and ignores subagents and self appRoot', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'agy-ws-detect-'));
  try {
    const geminiDir = path.join(root, '.gemini');
    const registryDir = path.join(geminiDir, 'config', 'projects');
    const agyDir = path.join(geminiDir, 'antigravity');
    await fs.mkdir(registryDir, { recursive: true });
    await fs.mkdir(agyDir, { recursive: true });

    const appRoot = path.join(root, 'self-plugin');
    const hostWs = path.join(root, 'host-ws');
    const envWs = path.join(root, 'env-ws');
    const runningMainWs = path.join(root, 'running-main-ws');
    const latestMainWs = path.join(root, 'latest-main-ws');
    const subagentWs = path.join(root, 'subagent-ws');
    const cwdWs = path.join(root, 'cwd-ws');
    const fallbackWs = path.join(root, 'fallback-ws');

    for (const dir of [
      path.join(appRoot, 'sidecars', 'manager'),
      hostWs,
      envWs,
      runningMainWs,
      latestMainWs,
      subagentWs,
      cwdWs,
      fallbackWs,
    ]) {
      await fs.mkdir(dir, { recursive: true });
    }

    // Sidecar pseudo-project should be ignored even if ANTIGRAVITY_PROJECT_ID points to it
    await fs.writeFile(
      path.join(registryDir, 'sidecar-id.json'),
      JSON.stringify({ id: 'sidecar-id', sidecar: { sidecarId: 'mgr/manager' }, projectResources: {} })
    );
    await fs.writeFile(
      path.join(registryDir, 'real-proj-id.json'),
      JSON.stringify({
        id: 'real-proj-id',
        projectResources: { resources: [{ gitFolder: { folderUri: `file://${envWs}` } }] },
      })
    );

    createSummaryDb(path.join(agyDir, 'conversation_summaries.db'), [
      {
        id: 'sub-newest',
        title: '',
        updatedAt: '2026-12-06 07:10:00.000000+00:00',
        uris: [`file://${subagentWs}`],
        status: 'CASCADE_RUN_STATUS_RUNNING',
        agentName: 'browser',
        parentId: 'main-idle',
        depth: 1,
      },
      {
        id: 'main-idle',
        title: 'Idle newer main chat',
        updatedAt: '2026-12-06 07:05:00.000000+00:00',
        uris: [`file://${latestMainWs}`],
        status: 'CASCADE_RUN_STATUS_IDLE',
      },
      {
        id: 'main-running',
        title: 'Running main chat',
        updatedAt: '2026-12-06 07:02:00.000000+00:00',
        uris: [`file://${runningMainWs}`],
        status: 'CASCADE_RUN_STATUS_RUNNING',
      },
    ]);

    // Priority 1: hostWorkspaceUris wins over everything
    const p1 = await detectCurrentWorkspace({
      hostWorkspaceUris: [`file://${hostWs}`],
      env: { ANTIGRAVITY_WORKSPACE_DIR: envWs },
      cwd: cwdWs,
      geminiDir,
      projectsRegistryDir: registryDir,
      appRoot,
      defaultProjectDir: fallbackWs,
    });
    assert.equal(p1.path, hostWs);
    assert.equal(p1.source, 'host-webview');
    assert.equal(p1.detected, true);

    // Priority 2: env wins over DB and cwd
    const p2 = await detectCurrentWorkspace({
      hostWorkspaceUris: [],
      env: { ANTIGRAVITY_PROJECT_ID: 'real-proj-id' },
      cwd: cwdWs,
      geminiDir,
      projectsRegistryDir: registryDir,
      appRoot,
      defaultProjectDir: fallbackWs,
    });
    assert.equal(p2.path, envWs);
    assert.equal(p2.source, 'env');

    // Priority 3: running main chat wins over newer idle main chat and newest subagent
    const p3 = await detectCurrentWorkspace({
      hostWorkspaceUris: [],
      env: { ANTIGRAVITY_PROJECT_ID: 'sidecar-id' },
      cwd: cwdWs,
      geminiDir,
      projectsRegistryDir: registryDir,
      appRoot,
      defaultProjectDir: fallbackWs,
    });
    assert.equal(p3.path, runningMainWs);
    assert.equal(p3.source, 'active-conversation');

    // Priority 3b: explicit conversationId selects that conversation's workspace
    const p3b = await detectCurrentWorkspace({
      conversationId: 'main-idle',
      env: {},
      cwd: cwdWs,
      geminiDir,
      projectsRegistryDir: registryDir,
      appRoot,
      defaultProjectDir: fallbackWs,
    });
    assert.equal(p3b.path, latestMainWs);
    assert.equal(p3b.source, 'active-conversation');

    // Priority 4: non-self cwd when DB is absent
    const emptyGemini = path.join(root, 'empty-gemini');
    const p4 = await detectCurrentWorkspace({
      env: {},
      cwd: cwdWs,
      geminiDir: emptyGemini,
      projectsRegistryDir: registryDir,
      appRoot,
      defaultProjectDir: fallbackWs,
    });
    assert.equal(p4.path, cwdWs);
    assert.equal(p4.source, 'cwd');

    // Priority 5: skips self appRoot/sidecar cwd and returns fallback with detected:false
    const p5 = await detectCurrentWorkspace({
      env: {},
      cwd: path.join(appRoot, 'sidecars', 'manager'),
      geminiDir: emptyGemini,
      projectsRegistryDir: registryDir,
      appRoot,
      defaultProjectDir: fallbackWs,
    });
    assert.equal(p5.path, fallbackWs);
    assert.equal(p5.source, 'fallback');
    assert.equal(p5.detected, false);
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});

test('GET /api/workspace/current auto-registers an unknown open project into custom-projects.json', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'agy-ws-http-'));
  const geminiDir = path.join(root, '.gemini');
  const dataDir = path.join(root, '.local-data');
  const defaultProjectDir = path.join(root, 'default-proj');
  const openProjectDir = path.join(root, 'brand-new-workspace');
  const trashDir = path.join(root, 'trash');
  await fs.mkdir(defaultProjectDir, { recursive: true });
  await fs.mkdir(openProjectDir, { recursive: true });

  const app = createAppServer({ port: 0, geminiDir, dataDir, defaultProjectDir, trashDir });
  const port = await app.start();
  try {
    const res = await fetch(
      `http://127.0.0.1:${port}/api/workspace/current?workspaceUri=${encodeURIComponent(`file://${openProjectDir}`)}`
    );
    assert.equal(res.status, 200);
    const data = await res.json();
    assert.equal(data.ok, true);
    assert.equal(data.workspace.path, openProjectDir);
    assert.equal(data.workspace.autoAdded, true);
    assert.ok(data.projects.some((p) => p.path === openProjectDir));

    const saved = JSON.parse(await fs.readFile(path.join(dataDir, 'custom-projects.json'), 'utf8'));
    assert.ok(saved.some((p) => p.path === openProjectDir));
  } finally {
    await app.stop();
    await fs.rm(root, { recursive: true, force: true });
  }
});

test('resolveTrustedProjectDir matches Windows project paths regardless of drive letter casing', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'agy-trusted-case-'));
  try {
    const customProjectsFile = path.join(root, 'custom-projects.json');
    const projectsRegistryDir = path.join(root, 'projects');
    await fs.mkdir(projectsRegistryDir, { recursive: true });
    await fs.writeFile(
      customProjectsFile,
      JSON.stringify([{ path: 'd:\\DemoWorkspace', name: 'DemoWorkspace' }]),
      'utf8'
    );

    const resolved = await resolveTrustedProjectDir(
      {
        defaultProjectDir: 'c:\\DefaultWorkspace',
        projectsRegistryDir,
        customProjectsFile,
      },
      'd:\\DemoWorkspace',
      { kind: 'windows-local', label: 'Windows Local' }
    );
    assert.equal(resolved, 'D:\\DemoWorkspace');

    const defaultResolved = await resolveTrustedProjectDir(
      {
        defaultProjectDir: 'c:\\DefaultWorkspace',
        projectsRegistryDir,
        customProjectsFile,
      },
      'C:\\DefaultWorkspace',
      { kind: 'windows-local', label: 'Windows Local' }
    );
    assert.equal(defaultResolved, 'C:\\DefaultWorkspace');
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});

test('GET /api/scan is strictly read-only while POST /api/project/switch and /api/project-only/exemptions manage isolation cleanly', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'agy-ws-switch-http-'));
  const geminiDir = path.join(root, '.gemini');
  const configDir = path.join(geminiDir, 'config');
  const pluginsDir = path.join(configDir, 'plugins');
  const globalSkillsDir = path.join(configDir, 'skills');
  const dataDir = path.join(root, '.local-data');
  const projA = path.join(root, 'proj-a');
  const projB = path.join(root, 'proj-b');
  const trashDir = path.join(root, 'trash');
  const configJsonPath = path.join(configDir, 'config.json');

  await fs.mkdir(path.join(pluginsDir, 'agy-powertools', 'sidecars', 'inspector'), { recursive: true });
  await fs.mkdir(path.join(pluginsDir, 'agy-powertools', 'ui'), { recursive: true });
  await fs.mkdir(path.join(pluginsDir, 'normal-plug', 'skills', 's1'), { recursive: true });
  await fs.mkdir(globalSkillsDir, { recursive: true });
  await fs.mkdir(path.join(projA, '.agents'), { recursive: true });
  await fs.mkdir(path.join(projB, '.agents'), { recursive: true });
  await fs.writeFile(path.join(pluginsDir, 'agy-powertools', 'plugin.json'), JSON.stringify({ name: 'agy-powertools' }));
  await fs.writeFile(
    path.join(pluginsDir, 'agy-powertools', 'sidecars', 'inspector', 'sidecar.json'),
    JSON.stringify({ has_web_ui: true })
  );
  await fs.writeFile(path.join(pluginsDir, 'normal-plug', 'plugin.json'), JSON.stringify({ name: 'normal-plug' }));
  await fs.writeFile(path.join(projA, '.agents', 'skills.json'), JSON.stringify({ projectOnly: true }));
  await fs.writeFile(path.join(projB, '.agents', 'skills.json'), JSON.stringify({ projectOnly: false }));
  await fs.writeFile(
    configJsonPath,
    JSON.stringify({ plugins: { 'agy-powertools': { enabled: true }, 'normal-plug': { enabled: true } } })
  );

  const sidecarUiToken = 'switch-test-token';
  const app = createAppServer({
    port: 0,
    geminiDir,
    dataDir,
    defaultProjectDir: projB,
    trashDir,
    sidecarUiToken,
  });
  const port = await app.start();
  const base = `http://127.0.0.1:${port}`;
  try {
    // Register projA so resolveTrustedProjectDir trusts it
    await fetch(`${base}/api/projects`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Sidecar-Token': sidecarUiToken },
      body: JSON.stringify({ path: projA }),
    });

    const statBefore = await fs.stat(configJsonPath);
    // Repeated GET /api/scan for isolated projA must NEVER write config.json
    const scanReadOnly = await (await fetch(`${base}/api/scan?projectDir=${encodeURIComponent(projA)}`)).json();
    const statAfterGet = await fs.stat(configJsonPath);
    assert.equal(statAfterGet.mtimeMs, statBefore.mtimeMs);
    const powertoolsMeta = scanReadOnly.plugins.find((p) => p.id === 'agy-powertools');
    assert.equal(powertoolsMeta.isIdeUiPlugin, true);
    assert.equal(powertoolsMeta.keepActiveInProjectOnly, true);
    assert.equal(powertoolsMeta.projectOnlyExemptionReason, 'ide-ui');

    // Explicit POST /api/project/switch to isolated projA pauses normal-plug but keeps agy-powertools enabled
    const swRes = await fetch(`${base}/api/project/switch`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Sidecar-Token': sidecarUiToken },
      body: JSON.stringify({ projectDir: projA }),
    });
    assert.equal(swRes.status, 200);
    const swJson = await swRes.json();
    assert.equal(swJson.projectOnly, true);
    const cfgLocked = JSON.parse(await fs.readFile(configJsonPath, 'utf8'));
    assert.equal(cfgLocked.plugins['agy-powertools'].enabled, true);
    assert.equal(cfgLocked.plugins['normal-plug'].enabled, false);

    // Pin normal-plug via /api/project-only/exemptions while Project-Only is ON -> immediately re-enabled
    const exRes = await fetch(`${base}/api/project-only/exemptions`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Sidecar-Token': sidecarUiToken },
      body: JSON.stringify({ pluginId: 'normal-plug', keepActive: true }),
    });
    assert.equal(exRes.status, 200);
    const cfgPinned = JSON.parse(await fs.readFile(configJsonPath, 'utf8'));
    assert.equal(cfgPinned.plugins['normal-plug'].enabled, true);

    // Switch to projB -> restores cleanly; subsequent /api/scan writes nothing
    const swBRes = await fetch(`${base}/api/project/switch`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'X-Sidecar-Token': sidecarUiToken },
      body: JSON.stringify({ projectDir: projB }),
    });
    assert.equal(swBRes.status, 200);
    const statAfterSwitchB = await fs.stat(configJsonPath);
    await fetch(`${base}/api/scan?projectDir=${encodeURIComponent(projB)}`);
    const statAfterScanB = await fs.stat(configJsonPath);
    assert.equal(statAfterScanB.mtimeMs, statAfterSwitchB.mtimeMs);
  } finally {
    await app.stop();
    await fs.rm(root, { recursive: true, force: true });
  }
});

test('resolveTrustedProjectDir matches Windows project paths regardless of drive letter casing', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'agy-trusted-case-'));
  try {
    const customProjectsFile = path.join(root, 'custom-projects.json');
    const projectsRegistryDir = path.join(root, 'projects');
    await fs.mkdir(projectsRegistryDir, { recursive: true });
    await fs.writeFile(
      customProjectsFile,
      JSON.stringify([{ path: 'd:\\DemoWorkspace', name: 'DemoWorkspace' }]),
      'utf8'
    );

    const resolved = await resolveTrustedProjectDir(
      {
        defaultProjectDir: 'c:\\DefaultWorkspace',
        projectsRegistryDir,
        customProjectsFile,
      },
      'd:\\DemoWorkspace',
      { kind: 'windows-local', label: 'Windows Local' }
    );
    assert.equal(resolved, 'D:\\DemoWorkspace');

    const defaultResolved = await resolveTrustedProjectDir(
      {
        defaultProjectDir: 'c:\\DefaultWorkspace',
        projectsRegistryDir,
        customProjectsFile,
      },
      'C:\\DefaultWorkspace',
      { kind: 'windows-local', label: 'Windows Local' }
    );
    assert.equal(defaultResolved, 'C:\\DefaultWorkspace');
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});
