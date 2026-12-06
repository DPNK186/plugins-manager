import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import { runCli } from '../src/cli/index.mjs';
import { PresetsStore } from '../src/server/tags-presets.mjs';

const execFileAsync = promisify(execFile);

async function makeTempCliWorkspace() {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'agy-cli-test-'));
  const homeDir = path.join(root, 'home');
  const geminiDir = path.join(homeDir, '.gemini');
  const configDir = path.join(geminiDir, 'config');
  const dataDir = path.join(root, 'data');
  const projectDir = path.join(root, 'project');

  await fs.mkdir(path.join(configDir, 'plugins', 'demo-plugin', 'skills', 'bundled-one'), { recursive: true });
  await fs.mkdir(path.join(configDir, 'skills', 'global-skill'), { recursive: true });
  await fs.mkdir(path.join(projectDir, '.agents', 'skills', 'proj-skill'), { recursive: true });
  await fs.mkdir(path.join(projectDir, '.agents', 'rules'), { recursive: true });
  await fs.mkdir(path.join(homeDir, '.claude'), { recursive: true });
  await fs.mkdir(dataDir, { recursive: true });

  await fs.writeFile(
    path.join(configDir, 'plugins', 'demo-plugin', 'plugin.json'),
    JSON.stringify({ name: 'Demo Plugin', description: 'Demo plugin' }),
    'utf8'
  );
  await fs.writeFile(
    path.join(configDir, 'plugins', 'demo-plugin', 'skills', 'bundled-one', 'SKILL.md'),
    '# Bundled One\nHelps with tests.\n',
    'utf8'
  );
  await fs.writeFile(
    path.join(configDir, 'config.json'),
    JSON.stringify({ plugins: { 'demo-plugin': { enabled: true } } }, null, 2),
    'utf8'
  );
  await fs.writeFile(
    path.join(configDir, 'skills', 'global-skill', 'SKILL.md'),
    '# Global Skill\nGlobal helper.\n',
    'utf8'
  );
  await fs.writeFile(
    path.join(projectDir, '.agents', 'skills', 'proj-skill', 'SKILL.md'),
    '# Proj Skill\nProject helper.\n',
    'utf8'
  );

  // Stale rule > 90 days old for doctor test
  const staleRulePath = path.join(projectDir, '.agents', 'rules', 'old-rule.md');
  await fs.writeFile(staleRulePath, '---\ntrigger: always_on\n---\nKeep functions concise.\n', 'utf8');
  const oldDate = new Date(Date.now() - 120 * 24 * 60 * 60 * 1000);
  await fs.utimes(staleRulePath, oldDate, oldDate);

  return { root, homeDir, geminiDir, configDir, dataDir, projectDir };
}

async function runCaptured(argv, ctx, extraIo = {}) {
  let out = '';
  let err = '';
  const code = await runCli(argv, {
    stdout: (s) => {
      out += s;
    },
    stderr: (s) => {
      err += s;
    },
    homeDir: ctx.homeDir,
    env: {
      AGY_MANAGER_GEMINI_DIR: ctx.geminiDir,
      AGY_MANAGER_DATA_DIR: ctx.dataDir,
      AGY_MANAGER_PROJECT_DIR: ctx.projectDir,
    },
    ...extraIo,
  });
  return { code, out, err };
}

test('agy-manager list respects --scope and --json flags', async () => {
  const ctx = await makeTempCliWorkspace();
  try {
    const allRes = await runCaptured(['list', '--json'], ctx);
    assert.equal(allRes.code, 0, allRes.err);
    const allData = JSON.parse(allRes.out);
    assert.equal(allData.summary.plugins, 1);
    assert.equal(allData.summary.skills, 2);
    assert.equal(allData.summary.rules, 1);

    const projRes = await runCaptured(['list', '--scope', 'project', '--json'], ctx);
    assert.equal(projRes.code, 0);
    const projData = JSON.parse(projRes.out);
    assert.equal(projData.summary.plugins, 0);
    assert.equal(projData.summary.skills, 1);
    assert.equal(projData.skills[0].id, 'proj-skill');

    const textRes = await runCaptured(['list'], ctx);
    assert.equal(textRes.code, 0);
    assert.match(textRes.out, /demo-plugin/);
    assert.match(textRes.out, /global-skill/);
  } finally {
    await fs.rm(ctx.root, { recursive: true, force: true });
  }
});

test('agy-manager enable and disable toggle plugins (with .bak) and skills', async () => {
  const ctx = await makeTempCliWorkspace();
  try {
    const disPlugin = await runCaptured(['disable', 'demo-plugin', '--json'], ctx);
    assert.equal(disPlugin.code, 0, disPlugin.err);
    assert.equal(JSON.parse(disPlugin.out).enabled, false);

    const backups = await fs.readdir(path.join(ctx.dataDir, 'backups'));
    assert.ok(backups.some((f) => f.startsWith('config.json.') && f.endsWith('.bak')));

    const enPlugin = await runCaptured(['enable', 'demo-plugin', '--json'], ctx);
    assert.equal(enPlugin.code, 0);
    assert.equal(JSON.parse(enPlugin.out).enabled, true);

    const disSkill = await runCaptured(['disable', 'proj-skill', '--kind', 'skill', '--scope', 'project', '--json'], ctx);
    assert.equal(disSkill.code, 0, disSkill.err);
    await fs.access(path.join(ctx.projectDir, '.agents', 'skills', '_disabled', 'proj-skill'));

    const enSkill = await runCaptured(['enable', 'proj-skill', '--kind', 'skill', '--scope', 'project', '--json'], ctx);
    assert.equal(enSkill.code, 0, enSkill.err);
    await fs.access(path.join(ctx.projectDir, '.agents', 'skills', 'proj-skill'));

    const missing = await runCaptured(['enable', 'does-not-exist'], ctx);
    assert.equal(missing.code, 1);
    assert.match(missing.err, /Could not find/);
  } finally {
    await fs.rm(ctx.root, { recursive: true, force: true });
  }
});

test('agy-manager preset list and preset apply work cleanly', async () => {
  const ctx = await makeTempCliWorkspace();
  try {
    const store = new PresetsStore(path.join(ctx.dataDir, 'presets.json'));
    await store.savePreset({
      name: 'Focus Mode',
      scope: 'global',
      items: {
        plugins: { 'demo-plugin': false },
        globalSkills: { 'global-skill': false },
      },
    });

    const listRes = await runCaptured(['preset', 'list', '--json'], ctx);
    assert.equal(listRes.code, 0);
    const listData = JSON.parse(listRes.out);
    assert.equal(listData.presets.length, 1);
    assert.equal(listData.presets[0].name, 'Focus Mode');

    const applyRes = await runCaptured(['preset', 'apply', 'Focus Mode', '--json'], ctx);
    assert.equal(applyRes.code, 0, applyRes.err);
    const applyData = JSON.parse(applyRes.out);
    assert.equal(applyData.appliedCount, 2);

    const cfg = JSON.parse(await fs.readFile(path.join(ctx.configDir, 'config.json'), 'utf8'));
    assert.equal(cfg.plugins['demo-plugin'].enabled, false);
  } finally {
    await fs.rm(ctx.root, { recursive: true, force: true });
  }
});

test('agy-manager install previews by default and installs with --yes', async () => {
  const ctx = await makeTempCliWorkspace();
  try {
    const previewRes = await runCaptured(['install', 'vercel-labs/agent-skills', '--json'], ctx);
    assert.equal(previewRes.code, 0, previewRes.err);
    const previewData = JSON.parse(previewRes.out);
    assert.equal(previewData.preview, true);
    assert.equal(previewData.slug, 'vercel-labs/agent-skills');
    await assert.rejects(() => fs.access(path.join(ctx.configDir, 'plugins', 'agent-skills')));

    const installCalls = [];
    const installRes = await runCaptured(['install', 'https://github.com/vercel-labs/agent-skills', '--yes', '--json'], ctx, {
      execFileImpl: async (cmd, args) => {
        installCalls.push({ cmd, args });
        const destDir = args[args.length - 1];
        await fs.mkdir(destDir, { recursive: true });
        await fs.writeFile(path.join(destDir, 'plugin.json'), '{"name":"agent-skills"}', 'utf8');
        return { stdout: '', stderr: '' };
      },
    });
    assert.equal(installRes.code, 0, installRes.err);
    const installData = JSON.parse(installRes.out);
    assert.equal(installData.ok, true);
    assert.equal(installCalls.length, 1);
    await fs.access(path.join(ctx.configDir, 'plugins', 'agent-skills', 'plugin.json'));
  } finally {
    await fs.rm(ctx.root, { recursive: true, force: true });
  }
});

test('agy-manager doctor summarizes budgets, duplicates, stale configs, and detected agents', async () => {
  const ctx = await makeTempCliWorkspace();
  try {
    const res = await runCaptured(['doctor', '--json'], ctx);
    assert.equal(res.code, 0, res.err);
    const report = JSON.parse(res.out);
    assert.equal(report.ok, true);
    assert.ok(report.rulesBudget.tokens > 0);
    assert.equal(report.staleCount, 1);
    assert.equal(report.totalSupportedAgents, 26);
    assert.ok(report.detectedAgents.some((a) => a.id === 'claude-code'));

    // Also verify running the bin script as a child process
    const cliBin = path.resolve('src/cli/index.mjs');
    const child = await execFileAsync(process.execPath, [cliBin, 'doctor'], {
      env: {
        ...process.env,
        AGY_MANAGER_GEMINI_DIR: ctx.geminiDir,
        AGY_MANAGER_DATA_DIR: ctx.dataDir,
        AGY_MANAGER_PROJECT_DIR: ctx.projectDir,
      },
    });
    assert.match(child.stdout, /Antigravity Doctor Report/);
    assert.match(child.stdout, /Detected AI Agents/);
  } finally {
    await fs.rm(ctx.root, { recursive: true, force: true });
  }
});
