import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  detectConflictsAndDuplicates,
  detectDuplicates,
  resolveDuplicateGroup,
} from '../src/server/duplicates.mjs';
import { analyzeHealth, ESTIMATOR_META } from '../src/server/health.mjs';
import { renderBudgetAdvisor } from '../src/web/components/budget-advisor.js';
import { renderIgnoredListsHtml } from '../src/web/components/health-view.js';

test('detectDuplicates finds overlapping skill names across sources and picks a winner', () => {
  const scan = {
    plugins: [
      {
        id: 'pack-a',
        name: 'Pack A',
        enabled: true,
        skills: [
          {
            id: 'code-review',
            name: 'code-review',
            description: 'Reviews pull requests and code diffs.',
            enabled: true,
            excludedInProject: false,
            hasScripts: false,
            compatibility: { id: 'universal', label: 'Universal' },
          },
        ],
      },
    ],
    globalSkills: [
      {
        id: 'code-review',
        name: 'code-review',
        description: 'Reviews pull requests and code diffs with checklists.',
        enabled: true,
        scope: 'global',
        hasScripts: true,
        compatibility: { id: 'native', label: 'Native Antigravity' },
      },
    ],
    projectSkills: [],
  };

  const groups = detectDuplicates(scan);
  assert.equal(groups.length, 1);
  assert.equal(groups[0].items.length, 2);
  assert.equal(groups[0].recommendedWinnerId, 'global:code-review');
});

test('resolveDuplicateGroup keeps winner and disables standalone/plugin duplicates safely', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'agy-dup-'));
  try {
    const geminiDir = path.join(root, '.gemini');
    const globalSkillsDir = path.join(geminiDir, 'config', 'skills');
    const projectDir = path.join(root, 'proj');
    const backupDir = path.join(root, 'backups');

    await fs.mkdir(path.join(globalSkillsDir, 'dup-skill'), { recursive: true });
    await fs.writeFile(path.join(globalSkillsDir, 'dup-skill', 'SKILL.md'), '---\nname: dup-skill\n---\n');
    await fs.mkdir(projectDir, { recursive: true });

    await resolveDuplicateGroup({
      winnerKey: 'plugin-skill:pack-a:dup-skill',
      items: [
        { key: 'plugin-skill:pack-a:dup-skill', kind: 'plugin-skill', pluginId: 'pack-a', skillId: 'dup-skill' },
        { key: 'global:dup-skill', kind: 'standalone', scope: 'global', skillId: 'dup-skill' },
      ],
      globalSkillsDir,
      projectDir,
      backupDir,
    });

    await assert.doesNotReject(() => fs.access(path.join(globalSkillsDir, '_disabled', 'dup-skill', 'SKILL.md')));
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});

test('analyzeHealth flags oversized rules, high token budget, and plugin context bloat', () => {
  const report = analyzeHealth({
    plugins: Array.from({ length: 12 }, (_, idx) => ({
      id: `p${idx}`,
      name: `Plugin ${idx}`,
      enabled: true,
      skills: [{ id: `s1` }, { id: `s2` }, { id: `s3` }, { id: `s4` }],
    })),
    globalSkills: [],
    projectSkills: [],
    globalRules: [
      { id: 'g:big', name: 'big.md', trigger: 'always_on', sizeBytes: 26000, warnings: ['Over 24 KB'] },
    ],
    projectRules: [],
  });

  assert.equal(report.ruleIssues.length, 1);
  assert.ok(report.estimatedRuleTokens > 6000);
  assert.ok(report.bloatWarnings.length >= 1);
});

test('analyzeHealth computes dual 20k Rules and Customizations budgets broken down by Skills, Subagents, and MCP with hogs sorted descending', () => {
  const scan = {
    plugins: [
      {
        id: 'heavy-pack',
        name: 'Heavy Pack',
        watchKey: 'plugin:heavy-pack',
        enabled: true,
        scope: 'global',
        rulesBytes: 4000,
        skills: [
          { id: 's1', name: 's1', metaBytes: 2400, excludedInProject: false },
          { id: 's2', name: 's2', metaBytes: 2400, excludedInProject: false },
        ],
        subagents: [{ id: 'rev', name: 'reviewer', sizeBytes: 4000 }],
        mcpServers: [{ id: 'fast', toolCount: 3, schemaBytes: 8000 }],
      },
      {
        id: 'tiny-pack',
        name: 'Tiny Pack',
        watchKey: 'plugin:tiny-pack',
        enabled: true,
        scope: 'global',
        rulesBytes: 0,
        skills: [{ id: 't1', name: 't1', metaBytes: 200, excludedInProject: false }],
        subagents: [],
        mcpServers: [],
      },
    ],
    globalSkills: [
      { id: 'solo', name: 'solo', watchKey: 'skill:global:solo', enabled: true, scope: 'global', metaBytes: 400 },
    ],
    projectSkills: [],
    globalRules: [{ id: 'g:1', name: 'AGENTS.md', scope: 'global', trigger: 'directory_always_on', sizeBytes: 2000, warnings: [] }],
    projectRules: [{ id: 'p:1', name: 'GEMINI.md', scope: 'project', trigger: 'directory_always_on', sizeBytes: 4000, warnings: [] }],
    globalAgents: [],
    projectAgents: [],
    globalMcpServers: [],
  };

  const report = analyzeHealth(scan);
  assert.equal(report.rulesBudget.limit, 20000);
  assert.equal(report.rulesBudget.tokens, Math.round(2000 / 3.5) + Math.round(4000 / 3.5) + Math.round(4000 / 3.5) + 3 * ESTIMATOR_META.ruleWrapperTokens);
  assert.equal(report.customizationsBudget.limit, 20000);
  assert.equal(
    report.customizationsBudget.breakdown.skills.tokens,
    2 * (Math.round(2400 / 3.5) + ESTIMATOR_META.skillWrapperTokens) +
      (Math.round(200 / 3.5) + ESTIMATOR_META.skillWrapperTokens) +
      (Math.round(400 / 3.5) + ESTIMATOR_META.skillWrapperTokens)
  );
  assert.equal(report.customizationsBudget.breakdown.subagents.tokens, Math.round(4000 / 3.5) + ESTIMATOR_META.ruleWrapperTokens);
  assert.equal(report.customizationsBudget.breakdown.mcp.tokens, Math.round(8000 / 3.5));
  assert.ok(report.customizationsBudget.tokens > 4000);
  assert.ok(report.customizationsBudget.hogs[0].tokens >= report.customizationsBudget.hogs[1].tokens);
  assert.equal(report.customizationsBudget.hogs[0].id, 'heavy-pack');
  assert.ok(report.itemFlags['plugin:heavy-pack']?.includes('bloat'));
});

test('detectConflictsAndDuplicates flags shared slash commands, symlink aliases, and overlapping behavioral tools', () => {
  const scan = {
    plugins: [
      {
        id: 'alias-a',
        name: 'Alias A',
        watchKey: 'plugin:alias-a',
        enabled: true,
        realPath: '/shared/bundle',
        slashCommands: ['/review'],
        skills: [],
        compatibility: { id: 'universal', label: 'Universal' },
      },
      {
        id: 'alias-b',
        name: 'Alias B',
        watchKey: 'plugin:alias-b',
        enabled: true,
        realPath: '/shared/bundle',
        slashCommands: ['/review'],
        skills: [],
        compatibility: { id: 'universal', label: 'Universal' },
      },
      {
        id: 'caveman',
        name: 'Caveman',
        watchKey: 'plugin:caveman',
        enabled: true,
        realPath: '/plugins/caveman',
        slashCommands: ['/compact'],
        skills: [{ id: 'caveman', name: 'caveman', description: 'Terse output', excludedInProject: false, slashCommands: ['/compact'] }],
        compatibility: { id: 'universal', label: 'Universal' },
      },
      {
        id: 'headroom',
        name: 'Headroom',
        watchKey: 'plugin:headroom',
        enabled: true,
        realPath: '/plugins/headroom',
        slashCommands: ['/compact'],
        skills: [{ id: 'headroom', name: 'headroom', description: 'Context optimization proxy', excludedInProject: false, slashCommands: ['/compact'] }],
        compatibility: { id: 'native', label: 'Native Antigravity' },
      },
    ],
    globalSkills: [],
    projectSkills: [],
  };

  const { conflicts } = detectConflictsAndDuplicates(scan);
  assert.ok(conflicts.some((c) => c.kind === 'symlink-alias'));
  assert.ok(conflicts.some((c) => c.kind === 'slash-command'));
  assert.ok(conflicts.some((c) => c.kind === 'overlap'));

  const health = analyzeHealth(scan, conflicts);
  assert.ok(health.itemFlags['plugin:alias-a']?.includes('conflict'));
  assert.ok(health.itemFlags['plugin:caveman']?.includes('conflict'));
});

test('renderBudgetAdvisor outputs dual 20k bars, Skills/Subagents/MCP breakdown, hogs, and conflicts in novice English', () => {
  const html = renderBudgetAdvisor({
    scan: {
      health: {
        rulesBudget: { tokens: 1200, limit: 20000, percent: 6, hogs: [{ id: 'r1', name: 'GEMINI.md', scope: 'project', tokens: 1200, actionKind: 'open-rule', actionPayload: {} }] },
        customizationsBudget: {
          tokens: 5500,
          limit: 20000,
          percent: 28,
          breakdown: {
            skills: { tokens: 2000, count: 12 },
            subagents: { tokens: 1500, count: 3 },
            mcp: { tokens: 2000, count: 1 },
          },
          hogs: [{ id: 'heavy-pack', watchKey: 'plugin:heavy-pack', name: 'Heavy Pack', category: 'plugin', scope: 'global', tokens: 5500, detail: '12 skills, 1 MCP', actionKind: 'toggle-plugin', actionPayload: { pluginId: 'heavy-pack' } }],
        },
        ruleIssues: [],
        bloatWarnings: [],
      },
      conflicts: [
        {
          id: 'overlap:ctx',
          title: 'Multiple output/context compressors active',
          reason: 'Running two compressors at once can clash.',
          recommendation: 'Keep one compressor active.',
          winnerKey: 'plugin:caveman',
          items: [{ key: 'plugin:caveman' }, { key: 'plugin:headroom' }],
        },
      ],
      duplicates: [],
    },
  });
  assert.match(html, /Rules Budget/);
  assert.match(html, /Other Customizations Budget/);
  assert.match(html, /Skills/);
  assert.match(html, /Subagents/);
  assert.match(html, /MCP/);
  assert.match(html, /Heavy Pack/);
  assert.match(html, /Conflict/);
});

test('excluding a conflicting bundled skill clears its plugin slash-command conflict', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'agy-excl-cmd-'));
  try {
    const geminiDir = path.join(root, '.gemini');
    const configDir = path.join(geminiDir, 'config');
    const projectDir = path.join(root, 'proj');
    await fs.mkdir(path.join(configDir, 'plugins', 'pack-a', 'skills', 's-a'), { recursive: true });
    await fs.mkdir(path.join(configDir, 'plugins', 'pack-b', 'skills', 's-b'), { recursive: true });
    await fs.mkdir(path.join(projectDir, '.agents'), { recursive: true });

    await fs.writeFile(path.join(configDir, 'plugins', 'pack-a', 'plugin.json'), JSON.stringify({ name: 'pack-a' }));
    await fs.writeFile(
      path.join(configDir, 'plugins', 'pack-a', 'skills', 's-a', 'SKILL.md'),
      '---\nname: s-a\ndescription: Trigger /ship\n---\n'
    );
    await fs.writeFile(path.join(configDir, 'plugins', 'pack-b', 'plugin.json'), JSON.stringify({ name: 'pack-b' }));
    await fs.writeFile(
      path.join(configDir, 'plugins', 'pack-b', 'skills', 's-b', 'SKILL.md'),
      '---\nname: s-b\ndescription: Trigger /ship\n---\n'
    );
    await fs.writeFile(
      path.join(projectDir, '.agents', 'skills.json'),
      JSON.stringify({ exclude: ['pack-b:s-b'] })
    );

    const { scanEnvironment } = await import('../src/server/scanner.mjs');
    const scan = await scanEnvironment({ geminiDir, projectDir });
    const { conflicts } = detectConflictsAndDuplicates(scan);
    assert.equal(conflicts.filter((c) => c.kind === 'slash-command').length, 0);
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});

test('resolveDuplicateGroup disables global and project plugins cleanly without corrupting config.json', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'agy-res-plug-'));
  try {
    const geminiDir = path.join(root, '.gemini');
    const configJsonPath = path.join(geminiDir, 'config', 'config.json');
    const projectDir = path.join(root, 'proj');
    const backupDir = path.join(root, 'backups');

    await fs.mkdir(path.join(geminiDir, 'config', 'plugins', 'g-pack'), { recursive: true });
    await fs.mkdir(path.join(projectDir, '.agents', 'plugins', 'p-pack'), { recursive: true });
    await fs.writeFile(configJsonPath, JSON.stringify({ plugins: { 'g-pack': { enabled: true } } }));

    await resolveDuplicateGroup({
      winnerKey: 'plugin:winner',
      items: [
        { key: 'plugin:winner', kind: 'plugin', scope: 'global', pluginId: 'winner' },
        { key: 'plugin:g-pack', kind: 'plugin', scope: 'global', pluginId: 'g-pack' },
        { key: 'plugin:project:p-pack', kind: 'plugin', scope: 'project', pluginId: 'p-pack' },
      ],
      globalSkillsDir: path.join(geminiDir, 'config', 'skills'),
      projectDir,
      backupDir,
      configJsonPath,
    });

    const cfg = JSON.parse(await fs.readFile(configJsonPath, 'utf8'));
    assert.equal(cfg.plugins['g-pack'].enabled, false);
    assert.equal(cfg.plugins['p-pack'], undefined);
    await assert.doesNotReject(() => fs.access(path.join(projectDir, '.agents', 'plugins', '_disabled', 'p-pack')));
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});

test('detectDuplicates scopes project-plugin bundled skills separately from same-ID global plugins', () => {
  const groups = detectDuplicates({
    plugins: [
      {
        id: 'shared-pack',
        name: 'Shared Pack',
        scope: 'global',
        enabled: true,
        skills: [{ id: 'helper', name: 'helper', description: 'Global helper skill', excludedInProject: false }],
      },
      {
        id: 'shared-pack',
        name: 'Shared Pack (Project)',
        scope: 'project',
        enabled: true,
        skills: [{ id: 'helper', name: 'helper', description: 'Project helper skill', excludedInProject: false }],
      },
    ],
    globalSkills: [],
    projectSkills: [],
  });

  assert.equal(groups.length, 1);
  assert.ok(groups[0].whyChoose?.layman && groups[0].whyChoose?.technical);
  const keys = groups[0].items.map((i) => i.key).sort();
  assert.deepEqual(keys, ['plugin-skill:project:shared-pack:helper', 'plugin-skill:shared-pack:helper']);
});

test('analyzeHealth exposes calibrated estimatorMeta, mega-bundle >=10, hijacky trigger flags, and per-skill token weight', () => {
  const megaSkills = Array.from({ length: 10 }, (_, idx) => ({
    id: `m-${idx}`,
    name: `m-${idx}`,
    learnKey: `plugin-skill:mega:${idx}`,
    metaBytes: idx === 0 ? 1800 : 120,
    description: idx === 0 ? 'You MUST ALWAYS use this before ANY response. Non-negotiable.' : 'Helper tool.',
    excludedInProject: false,
  }));
  const report = analyzeHealth({
    plugins: [
      {
        id: 'mega',
        name: 'Mega Pack',
        watchKey: 'plugin:mega',
        enabled: true,
        scope: 'global',
        rulesBytes: 0,
        skills: megaSkills,
        subagents: [],
        mcpServers: [],
      },
    ],
    globalSkills: [],
    projectSkills: [],
    globalRules: [],
    projectRules: [],
    globalAgents: [],
    projectAgents: [],
    globalMcpServers: [],
  });

  assert.ok(ESTIMATOR_META.charsPerToken < 4);
  assert.equal(report.estimatorMeta.charsPerToken, ESTIMATOR_META.charsPerToken);
  assert.ok(report.bloatWarnings.some((w) => /Mega-Bundle/i.test(w.title)));
  assert.ok(report.itemFlags['plugin:mega']?.includes('mega-bundle'));
  assert.ok(report.itemFlags['plugin-skill:mega:0']?.includes('hijacky'));
  assert.ok(report.skillTokensByKey['plugin-skill:mega:0'] > report.skillTokensByKey['plugin-skill:mega:1']);

  // Harmless "before any commit" phrasing should NOT falsely flag hijacky
  const benignReport = analyzeHealth({
    plugins: [],
    globalSkills: [
      { id: 'pre-commit', name: 'Pre-Commit Check', watchKey: 'skill:global:pre-commit', enabled: true, scope: 'global', description: 'Run tests before any commit.', metaBytes: 120 },
    ],
    projectSkills: [],
    globalRules: [],
    projectRules: [],
    globalAgents: [],
    projectAgents: [],
    globalMcpServers: [],
  });
  assert.ok(!benignReport.itemFlags['skill:global:pre-commit']?.includes('hijacky'));
});

test('detectConflictsAndDuplicates detects cross-scope plugin duplicates and names every conflicting tool + purpose', () => {
  const { conflicts } = detectConflictsAndDuplicates({
    plugins: [
      {
        id: 'superpowers',
        name: 'Superpowers',
        watchKey: 'plugin:superpowers',
        scope: 'global',
        enabled: true,
        description: 'Structured planning & debugging workflow.',
        slashCommands: ['/plan'],
        skills: [],
      },
      {
        id: 'superpowers',
        name: 'Superpowers',
        watchKey: 'plugin:project:/repo:superpowers',
        scope: 'project',
        enabled: true,
        description: 'Structured planning & debugging workflow.',
        slashCommands: ['/plan'],
        skills: [],
      },
      {
        id: 'caveman',
        name: 'Caveman',
        watchKey: 'plugin:caveman',
        scope: 'global',
        enabled: true,
        description: 'Terse concise reply mode.',
        slashCommands: [],
        skills: [],
      },
      {
        id: 'rtk',
        name: 'RTK Proxy',
        watchKey: 'plugin:rtk',
        scope: 'global',
        enabled: true,
        description: 'Compresses terminal command outputs.',
        slashCommands: [],
        skills: [],
      },
    ],
    globalSkills: [
      {
        id: 'browser-automation',
        name: 'browser-automation',
        watchKey: 'skill:global:browser-automation',
        enabled: true,
        description: 'Run Playwright tests with /check',
        slashCommands: ['/check'],
      },
    ],
    projectSkills: [
      {
        id: 'browser-automation',
        name: 'browser-automation',
        watchKey: 'skill:project:/repo:browser-automation',
        enabled: true,
        description: 'Run Playwright tests with /check',
        slashCommands: ['/check'],
      },
    ],
  });

  const cross = conflicts.find((c) => c.kind === 'cross-scope');
  assert.ok(cross);
  assert.match(cross.title, /Superpowers/i);
  assert.match(cross.reason, /Global.*This Project|both/i);

  const crossSkill = conflicts.find((c) => c.id === 'cross-scope:skill:browser-automation');
  assert.ok(crossSkill);
  assert.equal(conflicts.filter((c) => c.kind === 'slash-command' && c.itemKeys.includes('skill:global:browser-automation')).length, 0);

  const overlap = conflicts.find((c) => c.kind === 'overlap');
  assert.ok(overlap);
  assert.match(overlap.title, /Caveman/i);
  assert.match(overlap.title, /RTK Proxy/i);
  assert.ok(overlap.items.every((i) => i.purpose && i.scopeLabel));
});

test('resolveDuplicateGroup keeps multi-selected keepKeys and pauses only unselected items', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'agy-multikeep-'));
  try {
    const geminiDir = path.join(root, '.gemini');
    const globalSkillsDir = path.join(geminiDir, 'config', 'skills');
    const projectDir = path.join(root, 'proj');
    const backupDir = path.join(root, 'backups');

    await fs.mkdir(path.join(globalSkillsDir, 'keep-me'), { recursive: true });
    await fs.mkdir(path.join(globalSkillsDir, 'pause-me'), { recursive: true });
    await fs.mkdir(path.join(projectDir, '.agents', 'skills', 'keep-proj'), { recursive: true });
    await fs.writeFile(path.join(globalSkillsDir, 'keep-me', 'SKILL.md'), '# A');
    await fs.writeFile(path.join(globalSkillsDir, 'pause-me', 'SKILL.md'), '# B');
    await fs.writeFile(path.join(projectDir, '.agents', 'skills', 'keep-proj', 'SKILL.md'), '# C');

    const out = await resolveDuplicateGroup({
      keepKeys: ['global:keep-me', 'project:keep-proj'],
      items: [
        { key: 'global:keep-me', kind: 'standalone', scope: 'global', skillId: 'keep-me' },
        { key: 'project:keep-proj', kind: 'standalone', scope: 'project', skillId: 'keep-proj' },
        { key: 'global:pause-me', kind: 'standalone', scope: 'global', skillId: 'pause-me' },
      ],
      globalSkillsDir,
      projectDir,
      backupDir,
    });

    assert.deepEqual(out.disabled, ['global:pause-me']);
    await assert.doesNotReject(() => fs.access(path.join(globalSkillsDir, 'keep-me', 'SKILL.md')));
    await assert.doesNotReject(() => fs.access(path.join(projectDir, '.agents', 'skills', 'keep-proj', 'SKILL.md')));
    await assert.doesNotReject(() => fs.access(path.join(globalSkillsDir, '_disabled', 'pause-me', 'SKILL.md')));
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});

test('renderBudgetAdvisor renders cross-scope conflict tags, named conflicting tools, purposes, and estimator tooltip', () => {
  const html = renderBudgetAdvisor({
    scan: {
      conflicts: [
        {
          id: 'cross-scope:plugin:superpowers',
          kind: 'cross-scope',
          title: 'Cross-Scope Conflict: "Superpowers" installed in both Global & This Project',
          reason: 'Active in both places.',
          recommendation: 'Pause the extra copy.',
          items: [
            { key: 'plugin:superpowers', name: 'Superpowers', scope: 'global', scopeLabel: 'Global', purpose: 'Structured planning.' },
            { key: 'plugin:project:/p:superpowers', name: 'Superpowers', scope: 'project', scopeLabel: 'This Project', purpose: 'Structured planning.' },
          ],
        },
      ],
      duplicates: [],
      health: {
        estimatorMeta: { note: 'Offline estimate (~3.5 chars/token).' },
        rulesBudget: { tokens: 1200, limit: 20000, percent: 6, hogs: [] },
        customizationsBudget: {
          tokens: 3400,
          limit: 20000,
          percent: 17,
          breakdown: { skills: { tokens: 3000, count: 5 }, subagents: { tokens: 400, count: 1 }, mcp: { tokens: 0, count: 0 } },
          hogs: [],
        },
        ruleIssues: [],
        bloatWarnings: [{ id: 'mega-bundle:x', title: 'Mega-Bundle warning: X', advice: 'Keep 1-2 skills.' }],
      },
    },
    compact: true,
  });

  assert.match(html, /Cross-Scope/i);
  assert.match(html, /This Project/);
  assert.match(html, /Structured planning/);
  assert.match(html, /Offline estimate/i);
  assert.match(html, /Mega-Bundle warning/i);
});

test('renderIgnoredListsHtml supports both collapsible Health drawers and Settings empty/active lists', () => {
  const emptyHealth = renderIgnoredListsHtml({ ignoredDups: [], ignoredMissing: [], showEmpty: false, collapsible: true });
  assert.equal(emptyHealth.combinedHtml, '');

  const emptySettings = renderIgnoredListsHtml({ ignoredDups: [], ignoredMissing: [], showEmpty: true, collapsible: false });
  assert.match(emptySettings.duplicatesHtml, /No ignored duplicate groups/);
  assert.match(emptySettings.missingReposHtml, /No ignored missing-repo items/);

  const populated = renderIgnoredListsHtml({
    ignoredDups: [{ id: 'dup:tdd', title: 'tdd' }],
    ignoredMissing: [
      { key: 'skill:global:local-helper', name: 'local-helper', kind: 'skill', scope: 'global' },
      'plugin:legacy-local',
    ],
    showEmpty: true,
    collapsible: false,
  });
  assert.match(populated.duplicatesHtml, /unignore-dup-btn/);
  assert.match(populated.duplicatesHtml, /data-dup-id="dup:tdd"/);
  assert.match(populated.missingReposHtml, /unignore-missing-repo-btn/);
  assert.match(populated.missingReposHtml, /data-key="skill:global:local-helper"/);
  assert.match(populated.missingReposHtml, /plugin:legacy-local/);
});

test('analyzeHealth includes exempted global plugins in budget when projectOnly is true', () => {
  const baseScan = {
    projectOnly: true,
    plugins: [
      {
        id: 'exempt-pack',
        name: 'Exempt Pack',
        watchKey: 'plugin:exempt-pack',
        scope: 'global',
        enabled: true,
        keepActiveInProjectOnly: true,
        skills: [{ id: 's1', name: 's1', metaBytes: 350, excludedInProject: false }],
      },
      {
        id: 'paused-global',
        name: 'Paused Global',
        watchKey: 'plugin:paused-global',
        scope: 'global',
        enabled: true,
        keepActiveInProjectOnly: false,
        skills: [{ id: 's2', name: 's2', metaBytes: 350, excludedInProject: false }],
      },
    ],
    globalSkills: [],
    projectSkills: [],
    globalRules: [],
    projectRules: [],
  };

  const withExempt = analyzeHealth(baseScan);
  assert.equal(withExempt.enabledPluginsCount, 1);
  assert.equal(withExempt.customizationsBudget.breakdown.skills.count, 1);
  assert.ok(withExempt.customizationsBudget.tokens > 0);

  baseScan.plugins[0].keepActiveInProjectOnly = false;
  baseScan.plugins[0].enabled = false;
  const withoutExempt = analyzeHealth(baseScan);
  assert.equal(withoutExempt.enabledPluginsCount, 0);
  assert.equal(withoutExempt.customizationsBudget.tokens, 0);
});
