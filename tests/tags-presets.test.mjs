import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { PresetsStore, TAG_COLORS, TagsStore, applyPreset } from '../src/server/tags-presets.mjs';
import {
  FEATURE_SYNONYMS,
  matchesFeatureQuery,
  sortPluginsActiveFirst,
} from '../src/web/components/manage-search.js';

test('TagsStore creates, validates, assigns, unassigns, and deletes tags cleanly', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'agy-tags-'));
  try {
    assert.ok(TAG_COLORS.includes('blue'));
    const store = new TagsStore(path.join(root, 'tags.json'));
    const initial = await store.getAll();
    assert.deepEqual(initial, { tags: [], assignments: {} });

    await assert.rejects(() => store.createTag({ name: '   ', color: 'blue' }), /tag name/i);

    const created = await store.createTag({ name: 'Frontend UI', color: 'emerald' });
    assert.equal(created.tag.name, 'Frontend UI');
    assert.equal(created.tag.color, 'emerald');

    const assigned = await store.assignTag({
      watchKey: 'plugin:design-studio',
      tagId: created.tag.id,
      assigned: true,
    });
    assert.deepEqual(assigned.assignments['plugin:design-studio'], [created.tag.id]);

    const unassigned = await store.assignTag({
      watchKey: 'plugin:design-studio',
      tagId: created.tag.id,
      assigned: false,
    });
    assert.equal(unassigned.assignments['plugin:design-studio'], undefined);

    await store.assignTag({ watchKey: 'skill:global:helper', tagId: created.tag.id, assigned: true });
    const afterDelete = await store.deleteTag(created.tag.id);
    assert.equal(afterDelete.tags.length, 0);
    assert.deepEqual(afterDelete.assignments, {});
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});

test('PresetsStore persists Global/Project presets and applyPreset applies them safely with .bak backups', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'agy-presets-'));
  try {
    const geminiDir = path.join(root, '.gemini');
    const configDir = path.join(geminiDir, 'config');
    const pluginsDir = path.join(configDir, 'plugins');
    const globalSkillsDir = path.join(configDir, 'skills');
    const configJsonPath = path.join(configDir, 'config.json');
    const backupDir = path.join(root, 'backups');
    const projectDir = path.join(root, 'proj');
    const paths = {
      geminiDir,
      configDir,
      pluginsDir,
      globalSkillsDir,
      configJsonPath,
      backupDir,
    };

    await fs.mkdir(path.join(pluginsDir, 'plug-a'), { recursive: true });
    await fs.mkdir(path.join(pluginsDir, 'plug-b'), { recursive: true });
    await fs.mkdir(path.join(globalSkillsDir, 'g-one'), { recursive: true });
    await fs.mkdir(path.join(globalSkillsDir, '_disabled', 'g-two'), { recursive: true });
    await fs.mkdir(path.join(projectDir, '.agents', 'skills', 'p-one'), { recursive: true });
    await fs.mkdir(path.join(projectDir, '.agents', 'skills', '_disabled', 'p-two'), { recursive: true });
    await fs.writeFile(
      configJsonPath,
      JSON.stringify({ plugins: { 'plug-a': { enabled: true }, 'plug-b': { enabled: false } } })
    );
    await fs.writeFile(
      path.join(projectDir, '.agents', 'skills.json'),
      JSON.stringify({ exclude: ['plug-a:sub-two'] })
    );

    const presets = new PresetsStore(path.join(root, 'presets.json'));
    const gPreset = await presets.savePreset({
      name: 'Lean Global',
      scope: 'global',
      items: {
        plugins: { 'plug-a': false, 'plug-b': true, 'missing-plug': true },
        globalSkills: { 'g-one': false, 'g-two': true, 'missing-skill': false },
      },
    });
    assert.equal(gPreset.scope, 'global');

    const pPreset = await presets.savePreset({
      name: 'Focus Mode',
      scope: 'project',
      projectDir,
      items: {
        projectSkills: { 'p-one': false, 'p-two': true },
        excludedPluginSkills: ['plug-a:sub-one'],
      },
    });
    assert.equal(pPreset.scope, 'project');
    assert.equal((await presets.list()).length, 2);

    const gApplied = await applyPreset({ preset: await presets.get(gPreset.id), paths, projectDir });
    assert.equal(gApplied.ok, true);
    const cfgAfter = JSON.parse(await fs.readFile(configJsonPath, 'utf8'));
    assert.equal(cfgAfter.plugins['plug-a'].enabled, false);
    assert.equal(cfgAfter.plugins['plug-b'].enabled, true);
    await assert.doesNotReject(() => fs.access(path.join(globalSkillsDir, '_disabled', 'g-one')));
    await assert.doesNotReject(() => fs.access(path.join(globalSkillsDir, 'g-two')));

    const pApplied = await applyPreset({ preset: await presets.get(pPreset.id), paths, projectDir });
    assert.equal(pApplied.ok, true);
    await assert.doesNotReject(() => fs.access(path.join(projectDir, '.agents', 'skills', '_disabled', 'p-one')));
    await assert.doesNotReject(() => fs.access(path.join(projectDir, '.agents', 'skills', 'p-two')));
    const projCfgAfter = JSON.parse(await fs.readFile(path.join(projectDir, '.agents', 'skills.json'), 'utf8'));
    assert.deepEqual(projCfgAfter.exclude, ['plug-a:sub-one']);

    const backups = await fs.readdir(backupDir);
    assert.ok(backups.length >= 2);

    await presets.deletePreset(gPreset.id);
    assert.equal((await presets.list()).length, 1);
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});

test('sortPluginsActiveFirst sorts enabled first, pinned first within group, then alphabetical', () => {
  const sorted = sortPluginsActiveFirst([
    { id: 'z-off', name: 'Zeta Off', enabled: false, isPinned: true },
    { id: 'b-on', name: 'Beta On', enabled: true, isPinned: false },
    { id: 'a-on-pin', name: 'Alpha Pin', enabled: true, isPinned: true },
    { id: 'a-on', name: 'Alpha On', enabled: true, isPinned: false },
    { id: 'm-off', name: 'Middle Off', enabled: false, isPinned: false },
    { id: 'a-off', name: 'Alpha Off', enabled: false, isPinned: false },
  ]);
  assert.deepEqual(
    sorted.map((p) => p.id),
    ['a-on-pin', 'a-on', 'b-on', 'z-off', 'a-off', 'm-off']
  );
});

test('matchesFeatureQuery matches capability synonyms across descriptions, tags, commands, and bundled skills', () => {
  assert.ok(FEATURE_SYNONYMS.seo);
  assert.ok(FEATURE_SYNONYMS.n8n);
  const tagsById = new Map([['tag-1', { id: 'tag-1', name: 'Copywriting & SEO' }]]);

  const workflowPlugin = {
    id: 'flow-kit',
    name: 'Flow Kit',
    description: 'Automate webhook pipelines and trigger nodes',
    slashCommands: ['/run-flow'],
    tags: [],
    skills: [{ name: 'tdd-helper', description: 'Verify code with unit tests and breakpoints' }],
  };
  const taggedSkill = {
    id: 'blog-writer',
    name: 'Blog Writer',
    description: 'Draft articles cleanly',
    tags: ['tag-1'],
  };

  assert.equal(matchesFeatureQuery(workflowPlugin, 'n8n', tagsById), true);
  assert.equal(matchesFeatureQuery(workflowPlugin, 'debugging', tagsById), true);
  assert.equal(matchesFeatureQuery(workflowPlugin, 'testing', tagsById), true);
  assert.equal(matchesFeatureQuery(workflowPlugin, '/run-flow', tagsById), true);
  assert.equal(matchesFeatureQuery(taggedSkill, 'seo', tagsById), true);
  assert.equal(matchesFeatureQuery(taggedSkill, 'marketing', tagsById), true);
  assert.equal(matchesFeatureQuery(taggedSkill, 'zzz-nonexistent', tagsById), false);
});
