import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { scanEnvironment } from '../src/server/scanner.mjs';
import { analyzeHealth } from '../src/server/health.mjs';
import { createAppServer } from '../src/server/index.mjs';
import {
  VALID_SUBAGENT_MODELS,
  toggleStaticSubagent,
  updateSubagentModel,
} from '../src/server/subagents.mjs';

test('scanEnvironment returns enhanced static and plugin-bundled subagents, and analyzeHealth excludes disabled ones', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'agy-subagents-scan-'));
  try {
    const geminiDir = path.join(root, '.gemini');
    const configDir = path.join(geminiDir, 'config');
    const projectDir = path.join(root, 'proj');
    const pluginAgentsDir = path.join(configDir, 'plugins', 'qa-pack', 'agents');
    const globalAgentsDir = path.join(configDir, 'agents');
    const projectAgentsDir = path.join(projectDir, '.agents', 'agents');

    await fs.mkdir(pluginAgentsDir, { recursive: true });
    await fs.mkdir(path.join(globalAgentsDir, '_disabled'), { recursive: true });
    await fs.mkdir(path.join(projectAgentsDir, '_disabled'), { recursive: true });

    await fs.writeFile(path.join(configDir, 'plugins', 'qa-pack', 'plugin.json'), JSON.stringify({ name: 'QA Pack' }));
    await fs.writeFile(
      path.join(pluginAgentsDir, 'bundled-auditor.md'),
      '---\nname: bundled-auditor\ndescription: Audits code\nmodel: flash\n---\nCheck edge cases.'
    );
    await fs.writeFile(
      path.join(globalAgentsDir, 'global-helper.md'),
      '---\nname: global-helper\ndescription: Global research subagent\nmodel: pro\n---\nResearch carefully.'
    );
    await fs.writeFile(
      path.join(globalAgentsDir, '_disabled', 'paused-global.md'),
      '---\nname: paused-global\ndescription: Paused global subagent\n---\nPaused.'
    );
    await fs.writeFile(
      path.join(projectAgentsDir, 'proj-tester.md'),
      '---\nname: proj-tester\ndescription: Project test runner\n---\nRun tests.'
    );

    const scan = await scanEnvironment({ geminiDir, projectDir });
    const plugAgent = scan.plugins.find((p) => p.id === 'qa-pack')?.subagents?.[0];
    assert.ok(plugAgent);
    assert.equal(plugAgent.sourcePlugin, 'qa-pack');
    assert.equal(plugAgent.readOnly, true);
    assert.equal(plugAgent.model, 'flash');
    assert.equal(plugAgent.scope, 'plugin');
    assert.equal(plugAgent.enabled, true);
    assert.ok(typeof plugAgent.mtimeMs === 'number' && plugAgent.mtimeMs > 0);

    const gActive = scan.globalAgents.find((a) => a.id === 'global-helper');
    const gPaused = scan.globalAgents.find((a) => a.id === 'paused-global');
    const pActive = scan.projectAgents.find((a) => a.id === 'proj-tester');
    assert.equal(gActive.enabled, true);
    assert.equal(gActive.readOnly, false);
    assert.equal(gActive.model, 'pro');
    assert.equal(gActive.scope, 'global');
    assert.equal(gPaused.enabled, false);
    assert.equal(pActive.enabled, true);
    assert.equal(pActive.model, 'inherit');
    assert.equal(pActive.scope, 'project');

    const health = analyzeHealth(scan);
    // Active subagents: 1 plugin + 1 global + 1 project = 3 (paused-global excluded)
    assert.equal(health.customizationsBudget.breakdown.subagents.count, 3);
    assert.ok(health.pausedItems.some((item) => item.kind === 'subagent' && item.name === 'paused-global'));
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});

test('toggleStaticSubagent and updateSubagentModel preserve YAML frontmatter, create .bak backup, and reject invalid models', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'agy-subagents-mut-'));
  try {
    assert.deepEqual(VALID_SUBAGENT_MODELS, ['inherit', 'flash', 'pro']);
    const agentsDir = path.join(root, 'agents');
    const backupDir = path.join(root, 'backups');
    await fs.mkdir(agentsDir, { recursive: true });
    const agentFile = path.join(agentsDir, 'reviewer.md');
    await fs.writeFile(
      agentFile,
      '---\nname: reviewer\ndescription: Reviews code diffs\ntools: Read, Grep\n---\n# Reviewer\nCheck correctness.\n'
    );

    const off = await toggleStaticSubagent({ agentsDir, agentId: 'reviewer', enabled: false });
    assert.equal(off.enabled, false);
    const disabledFile = path.join(agentsDir, '_disabled', 'reviewer.md');
    await assert.doesNotReject(() => fs.access(disabledFile));

    const modelRes = await updateSubagentModel({ filePath: disabledFile, model: 'flash', backupDir });
    assert.equal(modelRes.model, 'flash');
    const updatedRaw = await fs.readFile(disabledFile, 'utf8');
    assert.match(updatedRaw, /name: reviewer/);
    assert.match(updatedRaw, /description: Reviews code diffs/);
    assert.match(updatedRaw, /tools: Read, Grep/);
    assert.match(updatedRaw, /model: flash/);
    assert.match(updatedRaw, /# Reviewer\nCheck correctness\./);

    const modelRes2 = await updateSubagentModel({ filePath: disabledFile, model: 'pro', backupDir });
    assert.equal(modelRes2.model, 'pro');
    const updatedRaw2 = await fs.readFile(disabledFile, 'utf8');
    assert.match(updatedRaw2, /model: pro/);
    assert.equal((updatedRaw2.match(/^model:/gm) || []).length, 1);

    const backups = await fs.readdir(backupDir);
    assert.equal(backups.length, 2);

    await assert.rejects(
      () => updateSubagentModel({ filePath: disabledFile, model: 'ultra-fake', backupDir }),
      /inherit, flash, or pro/i
    );

    const on = await toggleStaticSubagent({ agentsDir, agentId: 'reviewer', enabled: true });
    assert.equal(on.enabled, true);
    await assert.doesNotReject(() => fs.access(agentFile));
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});

test('HTTP /api/subagents/toggle and /api/subagents/model mutate static subagents and reject plugin/outside targets', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'agy-subagents-http-'));
  const geminiDir = path.join(root, '.gemini');
  const projectDir = path.join(root, 'proj');
  const pluginAgentDir = path.join(geminiDir, 'config', 'plugins', 'pack', 'agents');
  const projAgentDir = path.join(projectDir, '.agents', 'agents');
  const outsideFile = path.join(root, 'outside-agent.md');
  await fs.mkdir(pluginAgentDir, { recursive: true });
  await fs.mkdir(projAgentDir, { recursive: true });
  await fs.writeFile(path.join(geminiDir, 'config', 'plugins', 'pack', 'plugin.json'), JSON.stringify({ name: 'Pack' }));
  await fs.writeFile(path.join(pluginAgentDir, 'plug-agent.md'), '---\nname: plug-agent\ndescription: Bundled\n---\n');
  const projAgentPath = path.join(projAgentDir, 'proj-agent.md');
  await fs.writeFile(projAgentPath, '---\nname: proj-agent\ndescription: Project agent\n---\nBody.');
  await fs.writeFile(outsideFile, '---\nname: outside\n---\n');

  const srv = createAppServer({
    geminiDir,
    defaultProjectDir: projectDir,
    dataDir: path.join(root, 'data'),
    trashDir: path.join(root, 'Trash'),
    port: 0,
  });

  await srv.start();
  try {
    const baseUrl = `http://127.0.0.1:${srv.port}`;

    // Reject plugin-bundled scope
    const badPlugToggle = await fetch(`${baseUrl}/api/subagents/toggle`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ scope: 'plugin', agentId: 'plug-agent', enabled: false }),
    });
    assert.equal(badPlugToggle.status, 400);

    const badPlugModel = await fetch(`${baseUrl}/api/subagents/model`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        scope: 'plugin',
        filePath: path.join(pluginAgentDir, 'plug-agent.md'),
        model: 'flash',
      }),
    });
    assert.equal(badPlugModel.status, 400);

    // Reject outside file path
    const badOutside = await fetch(`${baseUrl}/api/subagents/model`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ scope: 'project', projectDir, filePath: outsideFile, model: 'flash' }),
    });
    assert.equal(badOutside.status, 400);

    // Update model on project static subagent
    const modelOk = await fetch(`${baseUrl}/api/subagents/model`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ scope: 'project', projectDir, filePath: projAgentPath, model: 'flash' }),
    });
    assert.equal(modelOk.status, 200);

    // Toggle project static subagent off then on
    const togOff = await fetch(`${baseUrl}/api/subagents/toggle`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ scope: 'project', projectDir, agentId: 'proj-agent', enabled: false }),
    });
    assert.equal(togOff.status, 200);

    const scan1 = await (await fetch(`${baseUrl}/api/scan?projectDir=${encodeURIComponent(projectDir)}`)).json();
    const projAgent = scan1.projectAgents.find((a) => a.id === 'proj-agent');
    assert.equal(projAgent.enabled, false);
    assert.equal(projAgent.model, 'flash');

    const togOn = await fetch(`${baseUrl}/api/subagents/toggle`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ scope: 'project', projectDir, agentId: 'proj-agent', enabled: true }),
    });
    assert.equal(togOn.status, 200);
  } finally {
    await srv.stop();
    await fs.rm(root, { recursive: true, force: true });
  }
});
