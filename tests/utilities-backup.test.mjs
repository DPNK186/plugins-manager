import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { resolveManagerPaths } from '../src/server/config.mjs';
import { PreferencesStore } from '../src/server/preferences.mjs';
import {
  SNAPSHOT_SCHEMA,
  createLocalArchive,
  exportSnapshot,
  importSnapshot,
  listLocalArchives,
  migrateManualSetup,
  previewSnapshotImport,
  restoreLocalArchive,
  stripSecretsFromObject,
} from '../src/server/utilities.mjs';
import {
  connectWithPat,
  disconnectGithubBackup,
  getGithubBackupStatus,
  listGithubBackups,
  pollDeviceFlow,
  pushBackupToGithub,
  restoreGithubBackup,
  startDeviceFlow,
} from '../src/server/github-backup.mjs';
import { createAppServer } from '../src/server/index.mjs';

async function makeTempWorkspace() {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'agy-utilities-test-'));
  const geminiDir = path.join(root, '.gemini');
  const configDir = path.join(geminiDir, 'config');
  const dataDir = path.join(root, 'data');
  const projectDir = path.join(root, 'project');

  await fs.mkdir(path.join(configDir, 'plugins', 'demo-plugin'), { recursive: true });
  await fs.mkdir(path.join(configDir, 'rules'), { recursive: true });
  await fs.mkdir(path.join(projectDir, '.agents', 'rules'), { recursive: true });
  await fs.mkdir(dataDir, { recursive: true });

  await fs.writeFile(
    path.join(configDir, 'plugins', 'demo-plugin', 'plugin.json'),
    JSON.stringify({ name: 'Demo Plugin' }),
    'utf8'
  );
  await fs.writeFile(
    path.join(configDir, 'config.json'),
    JSON.stringify({ plugins: { 'demo-plugin': { enabled: true } } }, null, 2),
    'utf8'
  );
  await fs.writeFile(
    path.join(projectDir, '.agents', 'rules', 'safe.md'),
    '---\ntrigger: always_on\n---\nNever commit ghp_1234567890abcdef1234567890.\n',
    'utf8'
  );

  const paths = resolveManagerPaths({
    geminiDir,
    dataDir,
    defaultProjectDir: projectDir,
    trashDir: path.join(root, 'trash'),
    agentsReposDir: path.join(root, 'repos'),
  });

  return { root, geminiDir, configDir, dataDir, projectDir, paths };
}

test('stripSecretsFromObject removes secret keys and redacts tokens while keeping numeric token budgets', () => {
  const cleaned = stripSecretsFromObject({
    rulesTokenBudget: 20000,
    tokens: 1540,
    githubToken: 'ghp_secret123456789012345',
    nested: {
      apiKey: 'sk-supersecretkey1234567890',
      note: 'Bearer my-secret-bearer-token-123456',
      safeLabel: 'Demo',
    },
  });

  assert.equal(cleaned.rulesTokenBudget, 20000);
  assert.equal(cleaned.tokens, 1540);
  assert.equal('githubToken' in cleaned, false);
  assert.equal('apiKey' in cleaned.nested, false);
  assert.equal(cleaned.nested.safeLabel, 'Demo');
  assert.ok(!JSON.stringify(cleaned).includes('ghp_secret'));
  assert.ok(!JSON.stringify(cleaned).includes('sk-supersecret'));
  assert.ok(!JSON.stringify(cleaned).includes('my-secret-bearer-token'));
});

test('snapshot export/preview/import, migration, and local archive restore work with safety backups', async () => {
  const ws = await makeTempWorkspace();
  try {
    // Also place a fake auth file that must NEVER appear in exported snapshots
    await fs.writeFile(
      ws.paths.githubBackupAuthFile,
      JSON.stringify({ token: 'ghp_mustneverexport987654321', owner: 'u', repo: 'r' }),
      'utf8'
    );

    const snapshot = await exportSnapshot({ paths: ws.paths, projectDir: ws.projectDir });
    assert.equal(snapshot.schema, SNAPSHOT_SCHEMA);
    assert.equal(snapshot.plugins['demo-plugin'].enabled, true);
    const exportedText = JSON.stringify(snapshot);
    assert.ok(!exportedText.includes('ghp_1234567890abcdef1234567890'));
    assert.ok(!exportedText.includes('ghp_mustneverexport987654321'));

    // Mutate plugin state so preview detects a diff
    snapshot.plugins['demo-plugin'].enabled = false;
    snapshot.presets.push({
      id: 'preset:imported-focus',
      name: 'Imported Focus',
      scope: 'global',
      items: { plugins: { 'demo-plugin': false } },
    });

    const preview = await previewSnapshotImport({
      snapshot,
      paths: ws.paths,
      projectDir: ws.projectDir,
    });
    assert.equal(preview.valid, true);
    assert.equal(preview.counts.pluginsChanges, 1);
    assert.equal(preview.counts.presetsToAdd, 1);

    const imported = await importSnapshot({
      snapshot,
      paths: ws.paths,
      projectDir: ws.projectDir,
      createSafetyArchive: true,
    });
    assert.equal(imported.ok, true);
    assert.ok(imported.safetyArchive?.id);

    const updatedConfig = JSON.parse(await fs.readFile(ws.paths.configJsonPath, 'utf8'));
    assert.equal(updatedConfig.plugins['demo-plugin'].enabled, false);

    // Local archive list + restore back to safety archive
    const archives = await listLocalArchives({ archivesDir: ws.paths.archivesDir });
    assert.equal(archives.length, 1);

    const restored = await restoreLocalArchive({
      archiveId: archives[0].id,
      paths: ws.paths,
      projectDir: ws.projectDir,
    });
    assert.equal(restored.ok, true);
    const restoredConfig = JSON.parse(await fs.readFile(ws.paths.configJsonPath, 'utf8'));
    assert.equal(restoredConfig.plugins['demo-plugin'].enabled, true);

    // Migrate manual setup
    const migrated = await migrateManualSetup({ paths: ws.paths, projectDir: ws.projectDir });
    assert.equal(migrated.ok, true);
    assert.ok(migrated.preset.name.startsWith('Migrated Baseline'));

    // autoBackupEnabled preference
    const prefsStore = new PreferencesStore(ws.paths.preferencesFile);
    const updatedPrefs = await prefsStore.update({ autoBackupEnabled: true });
    assert.equal(updatedPrefs.autoBackupEnabled, true);
  } finally {
    await fs.rm(ws.root, { recursive: true, force: true });
  }
});

test('github-backup supports PAT, Device Flow, secret-stripped push, list, restore, and disconnect using mocked fetch', async () => {
  const ws = await makeTempWorkspace();
  const repoFiles = new Map();

  const mockFetch = async (url, init = {}) => {
    const u = String(url);
    if (u === 'https://api.github.com/user') {
      return new Response(JSON.stringify({ login: 'demo-user' }), { status: 200 });
    }
    if (u === 'https://github.com/login/device/code') {
      return new Response(
        JSON.stringify({
          device_code: 'dev-code-1',
          user_code: 'ABCD-1234',
          verification_uri: 'https://github.com/login/device',
          expires_in: 900,
          interval: 5,
        }),
        { status: 200 }
      );
    }
    if (u === 'https://github.com/login/oauth/access_token') {
      const parsed = JSON.parse(init.body || '{}');
      if (parsed.device_code === 'pending-code') {
        return new Response(JSON.stringify({ error: 'authorization_pending' }), { status: 200 });
      }
      return new Response(JSON.stringify({ access_token: 'gho_device_token_123456' }), { status: 200 });
    }
    if (u.includes('/contents/backups/agy-backup-') && init.method === 'PUT') {
      const body = JSON.parse(init.body);
      const filePath = u.split('/contents/')[1];
      repoFiles.set(filePath, body.content);
      return new Response(
        JSON.stringify({
          content: { path: filePath, html_url: `https://github.com/demo-user/backup-repo/blob/main/${filePath}` },
          commit: { sha: 'abc123def' },
        }),
        { status: 201 }
      );
    }
    if (u.includes('/contents/backups?ref=')) {
      const entries = Array.from(repoFiles.entries()).map(([p, content]) => ({
        type: 'file',
        name: path.basename(p),
        path: p,
        sha: 'sha1',
        size: Buffer.from(content, 'base64').length,
      }));
      return new Response(JSON.stringify(entries), { status: 200 });
    }
    if (u.includes('/contents/backups/') && (!init.method || init.method === 'GET')) {
      const filePath = u.split('/contents/')[1].split('?')[0];
      const content = repoFiles.get(filePath);
      if (!content) return new Response(JSON.stringify({ message: 'Not Found' }), { status: 404 });
      return new Response(JSON.stringify({ path: filePath, content }), { status: 200 });
    }
    return new Response(JSON.stringify({ message: `Unhandled URL ${u}` }), { status: 404 });
  };

  try {
    // Device Flow start + pending + success
    const started = await startDeviceFlow({ clientId: 'Iv1.test', fetchImpl: mockFetch });
    assert.equal(started.userCode, 'ABCD-1234');

    const pending = await pollDeviceFlow({
      authFile: ws.paths.githubBackupAuthFile,
      clientId: 'Iv1.test',
      deviceCode: 'pending-code',
      repo: 'demo-user/backup-repo',
      fetchImpl: mockFetch,
    });
    assert.equal(pending.pending, true);

    const authed = await pollDeviceFlow({
      authFile: ws.paths.githubBackupAuthFile,
      clientId: 'Iv1.test',
      deviceCode: started.deviceCode,
      repo: 'demo-user/backup-repo',
      fetchImpl: mockFetch,
    });
    assert.equal(authed.connected, true);

    // Connect with PAT overwrites with PAT auth and 0600 permissions
    const patRes = await connectWithPat({
      authFile: ws.paths.githubBackupAuthFile,
      token: 'github_pat_mocktoken1234567890',
      repo: 'demo-user/backup-repo',
      fetchImpl: mockFetch,
    });
    assert.equal(patRes.ok, true);
    assert.equal(patRes.status.login, 'demo-user');

    if (process.platform !== 'win32') {
      const st = await fs.stat(ws.paths.githubBackupAuthFile);
      assert.equal(st.mode & 0o777, 0o600);
    }

    // Status never exposes full PAT
    const status = await getGithubBackupStatus({ authFile: ws.paths.githubBackupAuthFile });
    assert.ok(!JSON.stringify(status).includes('github_pat_mocktoken1234567890'));

    // Push backup and verify secrets were stripped from uploaded payload
    const pushed = await pushBackupToGithub({
      authFile: ws.paths.githubBackupAuthFile,
      paths: ws.paths,
      projectDir: ws.projectDir,
      fetchImpl: mockFetch,
    });
    assert.equal(pushed.ok, true);
    const uploadedText = Buffer.from(repoFiles.get(pushed.path), 'base64').toString('utf8');
    assert.ok(!uploadedText.includes('github_pat_mocktoken1234567890'));
    assert.ok(!uploadedText.includes('ghp_1234567890abcdef1234567890'));

    const listed = await listGithubBackups({ authFile: ws.paths.githubBackupAuthFile, fetchImpl: mockFetch });
    assert.equal(listed.backups.length, 1);

    // Modify config locally, then restore from GitHub
    await fs.writeFile(
      ws.paths.configJsonPath,
      JSON.stringify({ plugins: { 'demo-plugin': { enabled: false } } }),
      'utf8'
    );
    const restored = await restoreGithubBackup({
      authFile: ws.paths.githubBackupAuthFile,
      backupPath: pushed.path,
      paths: ws.paths,
      projectDir: ws.projectDir,
      fetchImpl: mockFetch,
    });
    assert.equal(restored.ok, true);
    assert.ok(restored.safetyArchive?.id);
    const restoredCfg = JSON.parse(await fs.readFile(ws.paths.configJsonPath, 'utf8'));
    assert.equal(restoredCfg.plugins['demo-plugin'].enabled, true);

    const disc = await disconnectGithubBackup({ authFile: ws.paths.githubBackupAuthFile });
    assert.equal(disc.connected, false);
  } finally {
    await fs.rm(ws.root, { recursive: true, force: true });
  }
});

test('HTTP routes /api/utilities/* and /api/github-backup/* operate cleanly with temporary fixtures', async () => {
  const ws = await makeTempWorkspace();
  const mockFetch = async (url) => {
    if (String(url) === 'https://api.github.com/user') {
      return new Response(JSON.stringify({ login: 'http-user' }), { status: 200 });
    }
    return new Response(JSON.stringify([]), { status: 404 });
  };

  const srv = createAppServer({
    port: 0,
    geminiDir: ws.geminiDir,
    dataDir: ws.dataDir,
    defaultProjectDir: ws.projectDir,
    trashDir: path.join(ws.root, 'trash'),
    agentsReposDir: path.join(ws.root, 'repos'),
    fetchImpl: mockFetch,
  });

  try {
    const port = await srv.start();
    const base = `http://127.0.0.1:${port}`;

    const exportRes = await fetch(`${base}/api/utilities/export?projectDir=${encodeURIComponent(ws.projectDir)}`);
    assert.equal(exportRes.status, 200);
    const exportData = await exportRes.json();
    assert.equal(exportData.snapshot.schema, SNAPSHOT_SCHEMA);

    const createArchRes = await fetch(`${base}/api/utilities/archives/create`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ projectDir: ws.projectDir, label: 'HTTP Test Backup' }),
    });
    assert.equal(createArchRes.status, 200);

    const listArchRes = await fetch(`${base}/api/utilities/archives`);
    const listArchData = await listArchRes.json();
    assert.equal(listArchData.archives.length, 1);

    const patRes = await fetch(`${base}/api/github-backup/connect-pat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ token: 'ghp_httptest123456', repo: 'http-user/backups' }),
    });
    assert.equal(patRes.status, 200);

    const statusRes = await fetch(`${base}/api/github-backup/status`);
    const statusData = await statusRes.json();
    assert.equal(statusData.status.connected, true);
    assert.equal(statusData.status.login, 'http-user');
  } finally {
    await srv.stop();
    await fs.rm(ws.root, { recursive: true, force: true });
  }
});
