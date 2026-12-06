import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { loadRecommendationsWithStatus } from '../src/server/recommendations.mjs';
import { parseQuickInstallInput } from '../src/server/quick-install.mjs';

test('loadRecommendationsWithStatus matches installed plugins/skills and merges cached GitHub stars', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'agy-rec-'));
  try {
    const catalogFile = path.join(root, 'recommendations.json');
    await fs.writeFile(
      catalogFile,
      JSON.stringify([
        {
          id: 'superpowers',
          name: 'Superpowers',
          category: 'Workflow',
          level: 'Beginner Friendly',
          whyImportant: 'Teaches structured planning and testing.',
          owner: 'roundpilot',
          repo: 'superpowers-antigravity',
          repoUrl: 'https://github.com/roundpilot/superpowers-antigravity',
          installCommand: 'https://github.com/roundpilot/superpowers-antigravity',
        },
        {
          id: 'context7',
          name: 'Context7 MCP',
          category: 'MCP Server',
          level: 'Power User',
          whyImportant: 'Fetches up-to-date library docs.',
          owner: 'upstash',
          repo: 'context7',
          repoUrl: 'https://github.com/upstash/context7',
          installCommand: 'npx -y @upstash/context7-mcp',
        },
      ])
    );

    const items = await loadRecommendationsWithStatus({
      catalogFile,
      scanResult: {
        plugins: [{ id: 'superpowers', name: 'Superpowers', skills: [] }],
        globalSkills: [],
        projectSkills: [],
      },
      githubCache: {
        repos: {
          'roundpilot/superpowers-antigravity': { stars: 950, owner: 'roundpilot' },
        },
      },
    });

    assert.equal(items.length, 2);
    assert.equal(items[0].installed, true);
    assert.equal(items[0].stars, 950);
    assert.equal(items[1].installed, false);
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});

test('parseQuickInstallInput safely classifies GitHub URLs, git clone, agy plugin, npx, and PowerShell', () => {
  const ctx = {
    targetScope: 'global',
    projectDir: '/tmp/my-proj',
    pluginsDir: '/tmp/.gemini/config/plugins',
    globalSkillsDir: '/tmp/.gemini/config/skills',
  };

  const gh = parseQuickInstallInput('https://github.com/octocat/cool-skill', ctx);
  assert.equal(gh.kind, 'git-clone');
  assert.equal(gh.canExecute, true);
  assert.equal(gh.repoName, 'cool-skill');
  assert.match(gh.summary, /GitHub/i);

  const agy = parseQuickInstallInput('agy plugin install https://github.com/octocat/my-plug', ctx);
  assert.equal(agy.kind, 'agy-plugin');
  assert.equal(agy.canExecute, true);

  const npx = parseQuickInstallInput('npx -y @upstash/context7-mcp', { ...ctx, targetScope: 'project' });
  assert.equal(npx.kind, 'npx');
  assert.equal(npx.canExecute, true);
  assert.ok(npx.caution);

  const ps = parseQuickInstallInput('irm https://example.com/install.ps1 | iex', ctx);
  assert.equal(ps.kind, 'powershell');
  assert.equal(ps.canExecute, true);
  assert.ok(ps.caution);

  const bad = parseQuickInstallInput('rm -rf /', ctx);
  assert.equal(bad.canExecute, false);
});
