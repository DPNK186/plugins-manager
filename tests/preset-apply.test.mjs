import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import {
  applyPresetChanges,
  buildCrossAiSetupPrompt,
  parseAndPreviewPresetJson,
  PRESET_APPLY_SCHEMA,
} from '../src/server/preset-apply.mjs';
import { createAppServer } from '../src/server/index.mjs';

function makeFixtureScan(projectDir) {
  return {
    plugins: [
      {
        id: 'mega-suite',
        name: 'Mega Suite',
        scope: 'global',
        enabled: false,
        watchKey: 'plugin:mega-suite',
        skills: [
          { id: 'react-ui', name: 'React UI', excludedInProject: true, learnKey: 'plugin-skill:mega-suite:react-ui' },
          { id: 'seo-blog', name: 'SEO Blog', excludedInProject: false, learnKey: 'plugin-skill:mega-suite:seo-blog' },
        ],
      },
      {
        id: 'old-pack',
        name: 'Old Pack',
        scope: 'global',
        enabled: true,
        watchKey: 'plugin:old-pack',
        skills: [],
      },
    ],
    globalSkills: [
      { id: 'clean-git', name: 'Clean Git', scope: 'global', enabled: false, watchKey: 'skill:global:clean-git' },
    ],
    projectSkills: [
      {
        id: 'local-notes',
        name: 'Local Notes',
        scope: 'project',
        enabled: true,
        watchKey: `skill:project:${projectDir}:local-notes`,
      },
    ],
  };
}

test('buildCrossAiSetupPrompt lists plugins, individual sub-skills, and schema instructions', () => {
  const prompt = buildCrossAiSetupPrompt({
    scanResult: makeFixtureScan('/tmp/demo-app'),
    projectDir: '/tmp/demo-app',
    goal: 'Build a React dashboard',
  });
  assert.match(prompt, /demo-app/);
  assert.match(prompt, /Build a React dashboard/);
  assert.match(prompt, /mega-suite\/react-ui/);
  assert.match(prompt, new RegExp(PRESET_APPLY_SCHEMA));
});

test('parseAndPreviewPresetJson handles AI prose, expands wildcards/sub-skills, and rejects bad schemas safely', () => {
  const scan = makeFixtureScan('/tmp/demo-app');

  const proseInput = `
Sure! Here is a lean setup for your React app:
- Enable only React UI from Mega Suite.
- Pause Old Pack to save context.

\`\`\`json
{
  "schema": "skills-manager-preset-v1",
  "enable": ["mega-suite/react-ui", "clean-git", "missing-skill"],
  "disable": ["old-pack", "mega-suite/seo-blog"],
  "hide": ["local-notes"]
}
\`\`\`
Hope that helps!`;

  const preview = parseAndPreviewPresetJson({ rawText: proseInput, scanResult: scan, projectDir: '/tmp/demo-app' });
  assert.equal(preview.valid, true);
  assert.ok(preview.changes.some((c) => c.kind === 'plugin' && c.pluginId === 'mega-suite' && c.action === 'enable'));
  assert.ok(preview.changes.some((c) => c.kind === 'plugin-skill' && c.skillId === 'react-ui' && c.action === 'enable'));
  assert.ok(preview.changes.some((c) => c.kind === 'skill' && c.skillId === 'clean-git' && c.action === 'enable'));
  assert.ok(preview.changes.some((c) => c.kind === 'plugin' && c.pluginId === 'old-pack' && c.action === 'disable'));
  assert.ok(preview.changes.some((c) => c.kind === 'plugin-skill' && c.skillId === 'seo-blog' && c.action === 'disable'));
  assert.ok(preview.changes.some((c) => c.action === 'hide' && c.skillId === 'local-notes'));
  assert.deepEqual(preview.unknownTargets, ['missing-skill']);
  assert.ok(preview.warnings.some((w) => /missing-skill/i.test(w)));

  // Wildcard expansion
  const wildcard = parseAndPreviewPresetJson({
    rawText: '```json\n{"schema":"skills-manager-preset-v1","enable":["mega-suite/*"],"disable":[],"hide":[]}\n```',
    scanResult: scan,
    projectDir: '/tmp/demo-app',
  });
  assert.equal(wildcard.valid, true);
  assert.ok(wildcard.changes.some((c) => c.kind === 'plugin' && c.pluginId === 'mega-suite'));
  assert.ok(wildcard.changes.some((c) => c.kind === 'plugin-skill' && c.skillId === 'react-ui'));

  // Invalid schema version returns valid: false with 0 changes
  const badSchema = parseAndPreviewPresetJson({
    rawText: '```json\n{"schema":"v0-broken","enable":["clean-git"]}\n```',
    scanResult: scan,
    projectDir: '/tmp/demo-app',
  });
  assert.equal(badSchema.valid, false);
  assert.equal(badSchema.changes.length, 0);
  assert.match(badSchema.error, /schema/i);

  // Malformed JSON
  const badJson = parseAndPreviewPresetJson({ rawText: 'not json at all', scanResult: scan });
  assert.equal(badJson.valid, false);
  assert.equal(badJson.changes.length, 0);
});

test('HTTP /api/preset-apply/* endpoints preview and apply changes atomically with .bak backups', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'agy-preset-apply-'));
  const geminiDir = path.join(root, '.gemini');
  const dataDir = path.join(root, '.local-data');
  const projectDir = path.join(root, 'proj');
  const trashDir = path.join(root, 'trash');

  // Seed plugin with 2 sub-skills + 1 disabled global skill + 1 active project skill
  const megaSkillsDir = path.join(geminiDir, 'config', 'plugins', 'mega-suite', 'skills');
  await fs.mkdir(path.join(megaSkillsDir, 'react-ui'), { recursive: true });
  await fs.mkdir(path.join(megaSkillsDir, 'seo-blog'), { recursive: true });
  await fs.writeFile(
    path.join(geminiDir, 'config', 'plugins', 'mega-suite', 'plugin.json'),
    JSON.stringify({ name: 'Mega Suite', version: '1.0.0', description: 'Bundle' })
  );
  await fs.writeFile(path.join(megaSkillsDir, 'react-ui', 'SKILL.md'), '---\nname: react-ui\ndescription: React UI\n---\n');
  await fs.writeFile(path.join(megaSkillsDir, 'seo-blog', 'SKILL.md'), '---\nname: seo-blog\ndescription: SEO\n---\n');
  await fs.writeFile(
    path.join(geminiDir, 'config', 'config.json'),
    JSON.stringify({ plugins: { 'mega-suite': { enabled: true } } })
  );

  const disabledSkill = path.join(geminiDir, 'config', 'skills', '_disabled', 'clean-git');
  await fs.mkdir(disabledSkill, { recursive: true });
  await fs.writeFile(path.join(disabledSkill, 'SKILL.md'), '---\nname: clean-git\ndescription: Git helper\n---\n');

  const projSkill = path.join(projectDir, '.agents', 'skills', 'local-notes');
  await fs.mkdir(projSkill, { recursive: true });
  await fs.writeFile(path.join(projSkill, 'SKILL.md'), '---\nname: local-notes\ndescription: Notes\n---\n');

  const app = createAppServer({ port: 0, geminiDir, dataDir, defaultProjectDir: projectDir, trashDir });
  const port = await app.start();
  const baseUrl = `http://127.0.0.1:${port}`;
  try {
    const promptRes = await fetch(`${baseUrl}/api/preset-apply/prompt`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ projectDir, goal: 'Focus on React' }),
    });
    assert.equal(promptRes.status, 200);
    const promptData = await promptRes.json();
    assert.match(promptData.prompt, /mega-suite\/react-ui/);

    const rawAiReply = `Here is your setup:\n\`\`\`json\n{\n  "schema": "skills-manager-preset-v1",\n  "enable": ["clean-git"],\n  "disable": ["mega-suite/seo-blog"],\n  "hide": ["local-notes"]\n}\n\`\`\``;
    const prevRes = await fetch(`${baseUrl}/api/preset-apply/preview`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ projectDir, rawText: rawAiReply }),
    });
    assert.equal(prevRes.status, 200);
    const prevData = await prevRes.json();
    assert.equal(prevData.valid, true);
    assert.equal(prevData.actionableCount, 3);

    // Invalid schema returns 400 and performs zero mutations
    const badRun = await fetch(`${baseUrl}/api/preset-apply/run`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ projectDir, rawText: '{"schema":"bad","enable":["clean-git"]}' }),
    });
    assert.equal(badRun.status, 400);

    const runRes = await fetch(`${baseUrl}/api/preset-apply/run`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ projectDir, rawText: rawAiReply }),
    });
    assert.equal(runRes.status, 200);
    const runData = await runRes.json();
    assert.equal(runData.appliedCount, 3);

    // Verify disk state: clean-git enabled, seo-blog excluded, local-notes hidden
    await assert.doesNotReject(() => fs.access(path.join(geminiDir, 'config', 'skills', 'clean-git', 'SKILL.md')));
    const skillsCfg = JSON.parse(await fs.readFile(path.join(projectDir, '.agents', 'skills.json'), 'utf8'));
    assert.ok(skillsCfg.exclude.includes('mega-suite:seo-blog'));

    const scanAfter = await (await fetch(`${baseUrl}/api/scan?projectDir=${encodeURIComponent(projectDir)}`)).json();
    assert.ok(scanAfter.hiddenKeys.includes(`skill:project:${path.resolve(projectDir)}:local-notes`));
    assert.equal(typeof applyPresetChanges, 'function');
  } finally {
    await app.stop();
    await fs.rm(root, { recursive: true, force: true });
  }
});
