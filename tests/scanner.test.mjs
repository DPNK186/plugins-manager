import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { scanEnvironment, scanProjectCustomizations } from '../src/server/scanner.mjs';
import { analyzeHealth } from '../src/server/health.mjs';
import { loadRecommendationsWithStatus } from '../src/server/recommendations.mjs';
import { classifyFunctionGroup, recommendSkillsForProject } from '../src/server/analyzer.mjs';

async function makeTempEnv() {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'agy-mgr-test-'));
  const geminiDir = path.join(root, '.gemini');
  const configDir = path.join(geminiDir, 'config');
  const projectDir = path.join(root, 'projects', 'demo-app');

  await fs.mkdir(path.join(configDir, 'plugins', 'alpha-pack', 'skills', 'alpha-one'), { recursive: true });
  await fs.mkdir(path.join(configDir, 'plugins', 'beta-pack', 'skills', 'beta-one'), { recursive: true });
  await fs.mkdir(path.join(configDir, 'skills', 'global-helper', 'scripts'), { recursive: true });
  await fs.mkdir(path.join(configDir, 'skills', '_disabled', 'paused-global'), { recursive: true });
  await fs.mkdir(path.join(configDir, 'projects'), { recursive: true });
  await fs.mkdir(path.join(projectDir, '.agents', 'skills', 'proj-helper'), { recursive: true });
  await fs.mkdir(path.join(projectDir, '.agents', 'rules'), { recursive: true });

  await fs.writeFile(
    path.join(configDir, 'config.json'),
    JSON.stringify({ plugins: { 'alpha-pack': { enabled: true }, 'beta-pack': { enabled: false } } })
  );

  await fs.writeFile(
    path.join(configDir, 'plugins', 'alpha-pack', 'plugin.json'),
    JSON.stringify({ name: 'alpha-pack', displayName: 'Alpha Pack', description: 'Helpful tools' })
  );
  await fs.writeFile(
    path.join(configDir, 'plugins', 'alpha-pack', 'skills', 'alpha-one', 'SKILL.md'),
    '---\nname: alpha-one\ndescription: First alpha skill\n---\n# Alpha One\n'
  );

  await fs.writeFile(
    path.join(configDir, 'plugins', 'beta-pack', 'plugin.json'),
    JSON.stringify({ name: 'beta-pack', description: 'Disabled pack' })
  );
  await fs.writeFile(
    path.join(configDir, 'plugins', 'beta-pack', 'skills', 'beta-one', 'SKILL.md'),
    '---\nname: beta-one\ndescription: Beta skill\n---\n# Beta One\n'
  );

  await fs.writeFile(
    path.join(configDir, 'skills', 'global-helper', 'SKILL.md'),
    '---\nname: global-helper\ndescription: Global skill\n---\n# Global Helper\n'
  );
  await fs.writeFile(
    path.join(configDir, 'skills', '_disabled', 'paused-global', 'SKILL.md'),
    '---\nname: paused-global\ndescription: Paused skill\n---\n# Paused Global\n'
  );

  await fs.writeFile(
    path.join(configDir, 'projects', 'p1.json'),
    JSON.stringify({
      id: 'p1',
      name: 'demo-app',
      projectResources: { resources: [{ gitFolder: { folderUri: pathToFileURL(projectDir).href } }] }
    })
  );

  await fs.writeFile(path.join(projectDir, 'GEMINI.md'), '# Demo Project Rules\nKeep it simple.\n');
  await fs.writeFile(
    path.join(projectDir, '.agents', 'rules', 'style.md'),
    '---\ntrigger: always_on\ndescription: Style guide\n---\nUse clean cards.\n'
  );
  await fs.writeFile(
    path.join(projectDir, '.agents', 'skills', 'proj-helper', 'SKILL.md'),
    '---\nname: proj-helper\ndescription: Project only skill\n---\n# Project Helper\n'
  );

  return { root, geminiDir, projectDir };
}

test('scanEnvironment reads plugins, enabled/disabled skills, rules, and Antigravity projects', async () => {
  const { root, geminiDir, projectDir } = await makeTempEnv();
  try {
    const result = await scanEnvironment({ geminiDir, projectDir });

    assert.equal(result.projects.length, 1);
    assert.equal(result.projects[0].name, 'demo-app');
    assert.equal(result.projects[0].path, projectDir);

    assert.equal(result.plugins.length, 2);
    const alpha = result.plugins.find((p) => p.id === 'alpha-pack');
    const beta = result.plugins.find((p) => p.id === 'beta-pack');
    assert.equal(alpha.enabled, true);
    assert.equal(alpha.skills.length, 1);
    assert.equal(beta.enabled, false);

    assert.equal(result.globalSkills.length, 2);
    const gActive = result.globalSkills.find((s) => s.id === 'global-helper');
    const gPaused = result.globalSkills.find((s) => s.id === 'paused-global');
    assert.equal(gActive.enabled, true);
    assert.equal(gActive.hasScripts, true);
    assert.equal(gPaused.enabled, false);

    assert.equal(result.projectSkills.length, 1);
    assert.equal(result.projectSkills[0].id, 'proj-helper');

    assert.equal(result.projectRules.length, 2);
    const geminiRule = result.projectRules.find((r) => r.name === 'GEMINI.md');
    const styleRule = result.projectRules.find((r) => r.name === 'style.md');
    assert.equal(geminiRule.trigger, 'directory_always_on');
    assert.equal(styleRule.trigger, 'always_on');
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});

test('scanEnvironment follows symlinked plugins and symlinked skills while ignoring broken symlinks', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'agy-sym-test-'));
  try {
    const geminiDir = path.join(root, '.gemini');
    const configDir = path.join(geminiDir, 'config');
    const reposDir = path.join(root, '.agents-repos');
    const projectDir = path.join(root, 'proj');

    await fs.mkdir(path.join(configDir, 'plugins', 'wrap-pack'), { recursive: true });
    await fs.mkdir(path.join(configDir, 'projects'), { recursive: true });
    await fs.mkdir(path.join(reposDir, 'ext-plugin', 'skills', 'ext-skill'), { recursive: true });
    await fs.mkdir(path.join(reposDir, 'wrap-repo', 'skills', 'wrapped-skill'), { recursive: true });
    await fs.mkdir(projectDir, { recursive: true });

    await fs.writeFile(
      path.join(reposDir, 'ext-plugin', 'plugin.json'),
      JSON.stringify({ name: 'ext-plugin', description: 'Symlinked plugin' })
    );
    await fs.writeFile(
      path.join(reposDir, 'ext-plugin', 'skills', 'ext-skill', 'SKILL.md'),
      '---\nname: ext-skill\ndescription: External symlinked skill\n---\n'
    );
    await fs.symlink(
      path.join(reposDir, 'ext-plugin'),
      path.join(configDir, 'plugins', 'ext-plugin'),
      'dir'
    );

    await fs.writeFile(
      path.join(configDir, 'plugins', 'wrap-pack', 'plugin.json'),
      JSON.stringify({ name: 'wrap-pack' })
    );
    await fs.writeFile(
      path.join(reposDir, 'wrap-repo', 'skills', 'wrapped-skill', 'SKILL.md'),
      '---\nname: wrapped-skill\ndescription: Wrapped skill\n---\n'
    );
    await fs.symlink(
      path.join(reposDir, 'wrap-repo', 'skills'),
      path.join(configDir, 'plugins', 'wrap-pack', 'skills'),
      'dir'
    );

    await fs.symlink(
      path.join(root, 'does-not-exist'),
      path.join(configDir, 'plugins', 'broken-link'),
      'dir'
    );

    const result = await scanEnvironment({ geminiDir, projectDir, agentsReposDir: reposDir });
    assert.equal(result.plugins.length, 2);
    const ext = result.plugins.find((p) => p.id === 'ext-plugin');
    const wrap = result.plugins.find((p) => p.id === 'wrap-pack');
    assert.ok(ext);
    assert.equal(ext.skills.length, 1);
    assert.equal(ext.realPath, await fs.realpath(path.join(reposDir, 'ext-plugin')));
    assert.ok(wrap);
    assert.equal(wrap.skills.length, 1);
    assert.equal(wrap.skills[0].id, 'wrapped-skill');
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});

test('scanEnvironment scans subagents, MCP servers, project plugins, and auto-detected README/file fallback summaries', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'agy-meta-test-'));
  try {
    const geminiDir = path.join(root, '.gemini');
    const configDir = path.join(geminiDir, 'config');
    const mcpCacheDir = path.join(geminiDir, 'antigravity', 'mcp');
    const projectDir = path.join(root, 'proj');

    const pluginDir = path.join(configDir, 'plugins', 'power-pack');
    await fs.mkdir(path.join(pluginDir, 'agents'), { recursive: true });
    await fs.mkdir(path.join(pluginDir, 'skills', 'auto-skill', 'scripts'), { recursive: true });
    await fs.mkdir(path.join(pluginDir, 'rules'), { recursive: true });
    await fs.mkdir(path.join(mcpCacheDir, 'power-pack_fast'), { recursive: true });
    await fs.mkdir(path.join(projectDir, '.agents', 'plugins', 'local-pack'), { recursive: true });

    await fs.writeFile(path.join(pluginDir, 'plugin.json'), JSON.stringify({ name: 'power-pack' }));
    await fs.writeFile(
      path.join(pluginDir, 'README.md'),
      '# Power Pack\n\n[![badge](https://img.shields.io/badge/x-y-blue)](https://example.com)\n\nSpeeds up workspace search and runs automated checks with /fast-check.\n'
    );
    await fs.writeFile(
      path.join(pluginDir, 'agents', 'reviewer.md'),
      '---\nname: reviewer\ndescription: Reviews diffs\n---\nDetailed reviewer instructions.\n'
    );
    await fs.writeFile(
      path.join(pluginDir, 'mcp_config.json'),
      JSON.stringify({ mcpServers: { fast: { command: 'node', args: ['server.mjs'] } } })
    );
    await fs.writeFile(
      path.join(mcpCacheDir, 'power-pack_fast', 'batch_search.json'),
      JSON.stringify({ name: 'batch_search', description: 'Search files fast', parameters: { type: 'object' } })
    );
    await fs.writeFile(path.join(pluginDir, 'rules', 'AGENTS.md'), '# Pack Rules\nAlways verify outputs.\n');
    await fs.writeFile(
      path.join(pluginDir, 'skills', 'auto-skill', 'SKILL.md'),
      '# Auto Skill\n\nRun /audit-code before committing changes.\n'
    );
    await fs.writeFile(path.join(pluginDir, 'skills', 'auto-skill', 'scripts', 'check.sh'), '#!/bin/sh\n');

    await fs.writeFile(
      path.join(projectDir, '.agents', 'plugins', 'local-pack', 'plugin.json'),
      JSON.stringify({ name: 'local-pack', description: 'Project scoped plugin' })
    );
    await fs.writeFile(
      path.join(projectDir, '.agents', 'skills.json'),
      JSON.stringify({ projectOnly: true, exclude: [] })
    );

    const result = await scanEnvironment({ geminiDir, projectDir });
    assert.equal(result.projectOnly, true);

    const power = result.plugins.find((p) => p.id === 'power-pack');
    const localPack = result.plugins.find((p) => p.id === 'local-pack');
    assert.ok(power);
    assert.equal(power.scope, 'global');
    assert.equal(power.subagents.length, 1);
    assert.equal(power.subagents[0].name, 'reviewer');
    assert.equal(power.mcpServers.length, 1);
    assert.equal(power.mcpServers[0].toolCount, 1);
    assert.ok(power.mcpServers[0].schemaBytes > 0);
    assert.ok(power.rulesBytes > 0);
    assert.equal(power.summarySource, 'auto');
    assert.match(power.autoInfo, /Speeds up workspace search/i);
    assert.ok(power.slashCommands.includes('/fast-check'));

    const autoSkill = power.skills.find((s) => s.id === 'auto-skill');
    assert.equal(autoSkill.summarySource, 'auto');
    assert.match(autoSkill.autoInfo, /audit-code|check\.sh/i);
    assert.ok(autoSkill.metaBytes > 0);

    assert.ok(localPack);
    assert.equal(localPack.scope, 'project');
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});

test('scanEnvironment handles 0-byte/malformed mcp_config.json and avoids multi-server MCP double counting', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'agy-mcp-edge-'));
  try {
    const geminiDir = path.join(root, '.gemini');
    const configDir = path.join(geminiDir, 'config');
    const mcpCacheDir = path.join(geminiDir, 'antigravity', 'mcp');
    const projectDir = path.join(root, 'proj');

    const emptyMcpPack = path.join(configDir, 'plugins', 'empty-mcp');
    const badMcpPack = path.join(configDir, 'plugins', 'bad-mcp');
    const multiMcpPack = path.join(configDir, 'plugins', 'multi-mcp');
    await fs.mkdir(emptyMcpPack, { recursive: true });
    await fs.mkdir(badMcpPack, { recursive: true });
    await fs.mkdir(multiMcpPack, { recursive: true });
    await fs.mkdir(path.join(mcpCacheDir, 'multi-mcp_alpha'), { recursive: true });
    await fs.mkdir(projectDir, { recursive: true });

    await fs.writeFile(path.join(emptyMcpPack, 'plugin.json'), JSON.stringify({ name: 'empty-mcp' }));
    await fs.writeFile(path.join(emptyMcpPack, 'mcp_config.json'), '');

    await fs.writeFile(path.join(badMcpPack, 'plugin.json'), JSON.stringify({ name: 'bad-mcp' }));
    await fs.writeFile(path.join(badMcpPack, 'mcp_config.json'), '{not-valid-json');

    await fs.writeFile(path.join(multiMcpPack, 'plugin.json'), JSON.stringify({ name: 'multi-mcp' }));
    await fs.writeFile(
      path.join(multiMcpPack, 'mcp_config.json'),
      JSON.stringify({ mcpServers: { alpha: { command: 'node' }, beta: { command: 'node' } } })
    );
    await fs.writeFile(
      path.join(mcpCacheDir, 'multi-mcp_alpha', 'tool_a.json'),
      JSON.stringify({ name: 'tool_a', description: 'Alpha tool' })
    );

    const result = await scanEnvironment({ geminiDir, projectDir });
    const emptyP = result.plugins.find((p) => p.id === 'empty-mcp');
    const badP = result.plugins.find((p) => p.id === 'bad-mcp');
    const multiP = result.plugins.find((p) => p.id === 'multi-mcp');

    assert.deepEqual(emptyP.mcpServers, []);
    assert.deepEqual(badP.mcpServers, []);
    assert.equal(multiP.mcpServers.length, 2);
    const alpha = multiP.mcpServers.find((m) => m.id === 'alpha');
    const beta = multiP.mcpServers.find((m) => m.id === 'beta');
    assert.equal(alpha.toolCount, 1);
    assert.ok(alpha.schemaBytes < 500);
    assert.notEqual(beta.schemaBytes, alpha.schemaBytes);
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});

test('scanProjectCustomizations lists another project skills and plugins cleanly', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'agy-browse-proj-'));
  try {
    const otherDir = path.join(root, 'other-proj');
    await fs.mkdir(path.join(otherDir, '.agents', 'skills', 'other-skill'), { recursive: true });
    await fs.mkdir(path.join(otherDir, '.agents', 'plugins', 'other-pack'), { recursive: true });
    await fs.writeFile(
      path.join(otherDir, '.agents', 'skills', 'other-skill', 'SKILL.md'),
      '---\nname: other-skill\ndescription: From other project\n---\n'
    );
    await fs.writeFile(
      path.join(otherDir, '.agents', 'plugins', 'other-pack', 'plugin.json'),
      JSON.stringify({ name: 'other-pack', description: 'Other pack' })
    );

    const out = await scanProjectCustomizations(otherDir);
    assert.equal(out.skills.length, 1);
    assert.equal(out.skills[0].id, 'other-skill');
    assert.equal(out.plugins.length, 1);
    assert.equal(out.plugins[0].id, 'other-pack');
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});

test('extractFirstParagraph strips inline HTML, sponsor ads, and i18n switchers; scanner detects sandbox & readmePath', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'agy-clean-readme-'));
  try {
    const geminiDir = path.join(root, '.gemini');
    const skillsDir = path.join(geminiDir, 'config', 'skills');
    const skillA = path.join(skillsDir, 'open-code-review');
    const skillB = path.join(skillsDir, 'humanizer');
    const projectDir = path.join(root, 'proj');
    await fs.mkdir(skillA, { recursive: true });
    await fs.mkdir(skillB, { recursive: true });
    await fs.mkdir(projectDir, { recursive: true });

    await fs.writeFile(
      path.join(skillA, 'README.md'),
      `<p align="center"><a href="docs/i18n/README.zh.md">中文</a> | <a href="README.md">English</a></p>

<a href="docs/i18n/README.ja.md">日本語</a>

Automated structured pull-request reviewer using local git diffs.`
    );
    await fs.writeFile(
      path.join(skillB, 'README.md'),
      `[![badge](https://img.shields.io/badge/ok-green)](https://example.com)

This project is proudly sponsored by cfo.ai for enterprise teams.

Rewrites robotic AI drafts into clear, natural human writing.`
    );

    const scan = await scanEnvironment({ geminiDir, projectDir });
    assert.equal(scan.isSandboxMode, true);
    const a = scan.globalSkills.find((s) => s.id === 'open-code-review');
    const b = scan.globalSkills.find((s) => s.id === 'humanizer');
    assert.equal(a.readmePath, path.join(skillA, 'README.md'));
    assert.match(a.autoInfo, /Automated structured pull-request reviewer/i);
    assert.doesNotMatch(a.autoInfo, /<a href|docs\/i18n/);
    assert.match(b.autoInfo, /natural human writing/i);
    assert.doesNotMatch(b.autoInfo, /sponsored by/i);
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});

test('loadRecommendationsWithStatus reports Global and Project Active/Disabled installStates cleanly', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'agy-rec-states-'));
  try {
    const catalogFile = path.join(root, 'recommendations.json');
    await fs.writeFile(
      catalogFile,
      JSON.stringify([
        { id: 'design-studio', name: 'Design Studio', owner: 'g', repo: 'design-studio', category: 'UI' },
        { id: 'superpowers', name: 'Superpowers', owner: 'obra', repo: 'superpowers', category: 'Workflow' },
        { id: 'fresh-tool', name: 'Fresh Tool', owner: 'x', repo: 'fresh-tool', category: 'Coding' },
      ])
    );
    const items = await loadRecommendationsWithStatus({
      catalogFile,
      scanResult: {
        plugins: [
          { id: 'design-studio', name: 'Design Studio', scope: 'global', enabled: false, skills: [] },
          { id: 'superpowers', name: 'Superpowers', scope: 'global', enabled: true, skills: [] },
          { id: 'superpowers', name: 'Superpowers', scope: 'project', enabled: true, skills: [] },
        ],
        globalSkills: [],
        projectSkills: [{ id: 'design-studio', name: 'Design Studio', enabled: true }],
      },
      githubCache: { repos: {} },
    });

    const ds = items.find((i) => i.id === 'design-studio');
    const sp = items.find((i) => i.id === 'superpowers');
    const fr = items.find((i) => i.id === 'fresh-tool');
    assert.deepEqual(ds.installStates, { global: 'disabled', project: 'active' });
    assert.deepEqual(sp.installStates, { global: 'active', project: 'active' });
    assert.deepEqual(fr.installStates, { global: null, project: null });
    assert.equal(fr.installed, false);
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});

test('recommendSkillsForProject matches project stack markers against installed skills deterministically', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'agy-stack-rec-'));
  try {
    await fs.writeFile(
      path.join(root, 'package.json'),
      JSON.stringify({ dependencies: { react: '^19.0.0' }, devDependencies: { playwright: '^1.50.0' } })
    );
    await fs.writeFile(path.join(root, 'GEMINI.md'), '# Project Rules\nBuild a clean React web app.');

    const scanResult = {
      plugins: [
        {
          id: 'ui-pack',
          name: 'UI Design Studio',
          enabled: true,
          scope: 'global',
          description: 'React & Tailwind UI design kit',
          functionGroup: classifyFunctionGroup({ name: 'ui-pack', description: 'React Tailwind UI layout' }),
          skills: [],
        },
        {
          id: 'seo-marketing',
          name: 'SEO Keyword Growth',
          enabled: true,
          scope: 'global',
          description: 'Google Ads keyword research and blog copywriting',
          functionGroup: classifyFunctionGroup({ name: 'seo-marketing', description: 'SEO keyword market blog' }),
          skills: [],
        },
      ],
      globalSkills: [
        {
          id: 'pw-tester',
          name: 'Playwright Tester',
          enabled: true,
          scope: 'global',
          description: 'Run automated Playwright end-to-end tests',
          functionGroup: classifyFunctionGroup({ name: 'pw-tester', description: 'Playwright debug test verify' }),
        },
      ],
      projectSkills: [],
    };

    const rec = await recommendSkillsForProject({ projectDir: root, scanResult });
    assert.match(rec.stackSummary, /React|Node\.js/i);
    assert.ok(rec.fits.some((f) => f.id === 'ui-pack'));
    assert.ok(rec.fits.some((f) => f.id === 'pw-tester'));
    assert.ok(rec.unrelated.some((u) => u.id === 'seo-marketing'));
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});

test('scanEnvironment scans project CLAUDE.md as cross_tool excluded from Antigravity 20k rules budget and ruleIssues', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'agy-claude-scan-'));
  try {
    const geminiDir = path.join(root, '.gemini');
    const projectDir = path.join(root, 'proj');
    await fs.mkdir(geminiDir, { recursive: true });
    await fs.mkdir(projectDir, { recursive: true });
    await fs.writeFile(path.join(projectDir, 'GEMINI.md'), '# Project Rules\nStay concise.');
    // Oversized CLAUDE.md (>24 KB) should still be excluded from Antigravity rulesBudget and ruleIssues
    await fs.writeFile(path.join(projectDir, 'CLAUDE.md'), `# Claude Guide\n${'x'.repeat(26000)}\n`);

    const scan = await scanEnvironment({ geminiDir, projectDir });
    const claudeRule = scan.projectRules.find((r) => r.name === 'CLAUDE.md');
    assert.ok(claudeRule, 'Expected projectRules to include CLAUDE.md for Rule Editor visibility');
    assert.equal(claudeRule.trigger, 'cross_tool');
    assert.equal(claudeRule.excludeFromBudget, true);

    const health = analyzeHealth(scan);
    assert.equal(health.rulesBudget.hogs.some((h) => h.name === 'CLAUDE.md'), false);
    assert.equal(health.ruleIssues.some((i) => i.name === 'CLAUDE.md'), false);
    assert.ok(health.rulesBudget.tokens < 500);
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});
