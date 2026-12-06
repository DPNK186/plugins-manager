import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  detectInstalledAgents,
  loadAgentsRegistry,
  removeCustomAgent,
  saveCustomAgent,
  syncSkillToAgent,
} from '../src/server/agents-registry.mjs';
import { resolveManagerPaths } from '../src/server/config.mjs';
import { detectEnvironment } from '../src/server/environment.mjs';
import { createAppServer } from '../src/server/index.mjs';

async function makeTempSandbox() {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'agy-agents-test-'));
  const homeDir = path.join(root, 'home');
  const geminiDir = path.join(homeDir, '.gemini');
  const configDir = path.join(geminiDir, 'config');
  const dataDir = path.join(root, 'data');
  const projectDir = path.join(root, 'project');
  const outsideDir = path.join(root, 'outside');

  await fs.mkdir(path.join(configDir, 'skills'), { recursive: true });
  await fs.mkdir(path.join(configDir, 'plugins'), { recursive: true });
  await fs.mkdir(path.join(projectDir, '.agents', 'skills'), { recursive: true });
  await fs.mkdir(dataDir, { recursive: true });
  await fs.mkdir(outsideDir, { recursive: true });

  return { root, homeDir, geminiDir, configDir, dataDir, projectDir, outsideDir };
}

test('data/agents-registry.json loads 26 built-in agents with valid fields', async () => {
  const paths = resolveManagerPaths();
  const reg = await loadAgentsRegistry({
    registryFile: paths.agentsRegistryFile,
    customAgentsFile: path.join(os.tmpdir(), `nonexistent-${Date.now()}.json`),
  });

  assert.equal(reg.builtInCount, 26);
  assert.equal(reg.totalSupported, 26);
  const ids = new Set(reg.agents.map((a) => a.id));
  for (const expected of [
    'antigravity',
    'claude-code',
    'codex',
    'gemini-cli',
    'cursor',
    'github-copilot',
    'windsurf',
    'opencode',
    'cline',
    'roo-code',
  ]) {
    assert.ok(ids.has(expected), `Expected built-in agent "${expected}"`);
  }
  for (const agent of reg.agents) {
    assert.ok(agent.id && agent.name);
    assert.ok(agent.globalSkillsDir && agent.projectSkillsDir);
    assert.ok(Array.isArray(agent.detectDirs) && agent.detectDirs.length > 0);
    assert.ok(agent.formatNotes);
  }
});

test('detectInstalledAgents returns only agents detected on disk and avoids Gemini CLI false positive', async () => {
  const sb = await makeTempSandbox();
  try {
    await fs.mkdir(path.join(sb.homeDir, '.claude'), { recursive: true });
    await fs.mkdir(path.join(sb.projectDir, '.cursor'), { recursive: true });

    const paths = resolveManagerPaths({
      geminiDir: sb.geminiDir,
      dataDir: sb.dataDir,
      defaultProjectDir: sb.projectDir,
    });
    const reg = await loadAgentsRegistry({
      registryFile: paths.agentsRegistryFile,
      customAgentsFile: paths.customAgentsFile,
    });

    const detectedRes = await detectInstalledAgents({
      registry: reg,
      homeDir: sb.homeDir,
      projectDir: sb.projectDir,
    });

    const detectedIds = detectedRes.detected.map((a) => a.id);
    assert.ok(detectedIds.includes('antigravity'));
    assert.ok(detectedIds.includes('claude-code'));
    assert.ok(detectedIds.includes('cursor'));
    assert.ok(!detectedIds.includes('gemini-cli'), 'Antigravity ~/.gemini alone must not match Gemini CLI');
    assert.ok(!detectedIds.includes('windsurf'));
    assert.equal(detectedRes.totalSupported, 26);
    assert.equal(detectedRes.detectedCount, 3);
  } finally {
    await fs.rm(sb.root, { recursive: true, force: true });
  }
});

test('saveCustomAgent and removeCustomAgent validate paths, reject OS mismatch, and persist JSON', async () => {
  const sb = await makeTempSandbox();
  try {
    const paths = resolveManagerPaths({
      geminiDir: sb.geminiDir,
      dataDir: sb.dataDir,
      defaultProjectDir: sb.projectDir,
    });
    const linuxEnv = detectEnvironment({ platform: 'linux', env: {}, procVersion: '' });

    await assert.rejects(
      () =>
        saveCustomAgent({
          customAgentsFile: paths.customAgentsFile,
          registryFile: paths.agentsRegistryFile,
          name: 'Win Agent',
          globalSkillsDir: 'C:\\Users\\demo\\.agent\\skills',
          envInfo: linuxEnv,
          homeDir: sb.homeDir,
        }),
      /Windows folder path/i
    );

    await assert.rejects(
      () =>
        saveCustomAgent({
          customAgentsFile: paths.customAgentsFile,
          registryFile: paths.agentsRegistryFile,
          name: 'Bad Traversal',
          projectSkillsDir: '../escape/skills',
          envInfo: linuxEnv,
          homeDir: sb.homeDir,
        }),
      /outside the project folder/i
    );

    const saved = await saveCustomAgent({
      customAgentsFile: paths.customAgentsFile,
      registryFile: paths.agentsRegistryFile,
      name: 'My Custom Tool',
      globalSkillsDir: '~/.my-tool/skills',
      projectSkillsDir: '.my-tool/skills',
      envInfo: linuxEnv,
      homeDir: sb.homeDir,
    });

    assert.equal(saved.ok, true);
    assert.equal(saved.agent.id, 'custom-my-custom-tool');
    assert.equal(saved.agent.globalSkillsDir, path.join(sb.homeDir, '.my-tool', 'skills'));

    const reg = await loadAgentsRegistry({
      registryFile: paths.agentsRegistryFile,
      customAgentsFile: paths.customAgentsFile,
    });
    assert.equal(reg.customCount, 1);
    assert.equal(reg.totalSupported, 27);

    const removed = await removeCustomAgent({
      customAgentsFile: paths.customAgentsFile,
      id: saved.agent.id,
    });
    assert.equal(removed.ok, true);
    assert.equal(removed.customAgents.length, 0);
  } finally {
    await fs.rm(sb.root, { recursive: true, force: true });
  }
});

test('syncSkillToAgent dereferences safely, skips .git/.env/escaping symlinks, rejects traversal, and backs up overwrites', async () => {
  const sb = await makeTempSandbox();
  try {
    const paths = resolveManagerPaths({
      geminiDir: sb.geminiDir,
      dataDir: sb.dataDir,
      defaultProjectDir: sb.projectDir,
    });
    const skillSrc = path.join(sb.configDir, 'skills', 'demo-skill');
    await fs.mkdir(path.join(skillSrc, '.git'), { recursive: true });
    await fs.mkdir(path.join(skillSrc, 'references'), { recursive: true });
    await fs.writeFile(path.join(skillSrc, 'SKILL.md'), '# Demo Skill v2\n', 'utf8');
    await fs.writeFile(path.join(skillSrc, 'references', 'guide.md'), 'Guide content\n', 'utf8');
    await fs.writeFile(path.join(skillSrc, '.git', 'HEAD'), 'ref: refs/heads/main\n', 'utf8');
    await fs.writeFile(path.join(skillSrc, '.env'), 'SECRET=123\n', 'utf8');
    await fs.writeFile(path.join(skillSrc, '.env.local'), 'SECRET=456\n', 'utf8');
    await fs.writeFile(path.join(sb.outsideDir, 'secret.txt'), 'top-secret', 'utf8');
    await fs.symlink(path.join(sb.outsideDir, 'secret.txt'), path.join(skillSrc, 'escape-link.txt'));

    const reg = await loadAgentsRegistry({
      registryFile: paths.agentsRegistryFile,
      customAgentsFile: paths.customAgentsFile,
    });

    await assert.rejects(
      () =>
        syncSkillToAgent({
          sourcePath: skillSrc,
          skillId: '../evil',
          targetAgentId: 'claude-code',
          targetScope: 'global',
          registry: reg,
          backupDir: paths.backupDir,
          homeDir: sb.homeDir,
        }),
      /Invalid skill folder name/i
    );

    const firstSync = await syncSkillToAgent({
      sourcePath: skillSrc,
      skillId: 'demo-skill',
      targetAgentId: 'claude-code',
      targetScope: 'global',
      registry: reg,
      backupDir: paths.backupDir,
      homeDir: sb.homeDir,
    });
    assert.equal(firstSync.ok, true);
    const claudeSkillDir = path.join(sb.homeDir, '.claude', 'skills', 'demo-skill');
    assert.equal(await fs.readFile(path.join(claudeSkillDir, 'SKILL.md'), 'utf8'), '# Demo Skill v2\n');
    assert.equal(await fs.readFile(path.join(claudeSkillDir, 'references', 'guide.md'), 'utf8'), 'Guide content\n');
    await assert.rejects(() => fs.access(path.join(claudeSkillDir, '.git')));
    await assert.rejects(() => fs.access(path.join(claudeSkillDir, '.env')));
    await assert.rejects(() => fs.access(path.join(claudeSkillDir, '.env.local')));
    await assert.rejects(() => fs.access(path.join(claudeSkillDir, 'escape-link.txt')));

    // Modify target so backup verification can see old content
    await fs.writeFile(path.join(claudeSkillDir, 'SKILL.md'), '# Old Copy\n', 'utf8');

    const conflict = await syncSkillToAgent({
      sourcePath: skillSrc,
      skillId: 'demo-skill',
      targetAgentId: 'claude-code',
      targetScope: 'global',
      registry: reg,
      backupDir: paths.backupDir,
      homeDir: sb.homeDir,
      overwrite: false,
    });
    assert.equal(conflict.ok, false);
    assert.equal(conflict.needsOverwriteConfirm, true);

    const overwritten = await syncSkillToAgent({
      sourcePath: skillSrc,
      skillId: 'demo-skill',
      targetAgentId: 'claude-code',
      targetScope: 'global',
      registry: reg,
      backupDir: paths.backupDir,
      homeDir: sb.homeDir,
      overwrite: true,
    });
    assert.equal(overwritten.ok, true);
    assert.ok(overwritten.backupPath);
    assert.equal(await fs.readFile(path.join(overwritten.backupPath, 'SKILL.md'), 'utf8'), '# Old Copy\n');
    assert.equal(await fs.readFile(path.join(claudeSkillDir, 'SKILL.md'), 'utf8'), '# Demo Skill v2\n');
  } finally {
    await fs.rm(sb.root, { recursive: true, force: true });
  }
});

test('HTTP endpoints expose /api/agents, custom agents CRUD, and safe /api/agents/sync', async () => {
  const sb = await makeTempSandbox();
  const skillSrc = path.join(sb.configDir, 'skills', 'http-skill');
  await fs.mkdir(skillSrc, { recursive: true });
  await fs.writeFile(path.join(skillSrc, 'SKILL.md'), '# HTTP Skill\n', 'utf8');
  await fs.mkdir(path.join(sb.homeDir, '.codex'), { recursive: true });

  const srv = createAppServer({
    port: 0,
    homeDir: sb.homeDir,
    geminiDir: sb.geminiDir,
    dataDir: sb.dataDir,
    defaultProjectDir: sb.projectDir,
    trashDir: path.join(sb.root, 'trash'),
    agentsReposDir: path.join(sb.root, 'repos'),
  });

  try {
    const port = await srv.start();
    const base = `http://127.0.0.1:${port}`;

    const listRes = await fetch(`${base}/api/agents?projectDir=${encodeURIComponent(sb.projectDir)}`);
    assert.equal(listRes.status, 200);
    const listData = await listRes.json();
    assert.equal(listData.totalSupported, 26);
    assert.ok(listData.detected.some((a) => a.id === 'codex'));

    const addRes = await fetch(`${base}/api/agents/custom`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Custom IDE',
        projectSkillsDir: '.custom-ide/skills',
        projectDir: sb.projectDir,
      }),
    });
    assert.equal(addRes.status, 200);
    const addData = await addRes.json();
    assert.equal(addData.agent.id, 'custom-custom-ide');

    // Reject syncing unmanaged outside directory
    const badSyncRes = await fetch(`${base}/api/agents/sync`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        sourcePath: sb.outsideDir,
        skillId: 'outside',
        targetAgentId: 'codex',
        targetScope: 'global',
        projectDir: sb.projectDir,
      }),
    });
    assert.equal(badSyncRes.status, 400);

    // Sync managed skill to project custom agent
    const syncRes = await fetch(`${base}/api/agents/sync`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        sourcePath: skillSrc,
        skillId: 'http-skill',
        targetAgentId: 'custom-custom-ide',
        targetScope: 'project',
        projectDir: sb.projectDir,
      }),
    });
    assert.equal(syncRes.status, 200);
    const syncData = await syncRes.json();
    assert.equal(syncData.ok, true);
    assert.equal(
      await fs.readFile(path.join(sb.projectDir, '.custom-ide', 'skills', 'http-skill', 'SKILL.md'), 'utf8'),
      '# HTTP Skill\n'
    );

    // Second sync returns 409 overwrite prompt
    const conflictRes = await fetch(`${base}/api/agents/sync`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        sourcePath: skillSrc,
        skillId: 'http-skill',
        targetAgentId: 'custom-custom-ide',
        targetScope: 'project',
        projectDir: sb.projectDir,
      }),
    });
    assert.equal(conflictRes.status, 409);

    // Confirmed overwrite returns 200
    const overwriteRes = await fetch(`${base}/api/agents/sync`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        sourcePath: skillSrc,
        skillId: 'http-skill',
        targetAgentId: 'custom-custom-ide',
        targetScope: 'project',
        projectDir: sb.projectDir,
        overwrite: true,
      }),
    });
    assert.equal(overwriteRes.status, 200);

    const delRes = await fetch(
      `${base}/api/agents/custom?id=${encodeURIComponent('custom-custom-ide')}&projectDir=${encodeURIComponent(sb.projectDir)}`,
      { method: 'DELETE' }
    );
    assert.equal(delRes.status, 200);
    const delData = await delRes.json();
    assert.ok(!delData.detected.some((a) => a.id === 'custom-custom-ide'));
  } finally {
    await srv.stop();
    await fs.rm(sb.root, { recursive: true, force: true });
  }
});
