import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createBackup } from '../src/server/backups.mjs';
import {
  bulkToggleProjectSkills,
  copyItemToProject,
  moveStandaloneSkill,
  reconcilePluginExemptionInActiveIsolation,
  setProjectOnlyIsolation,
  syncProjectIsolationOnSwitch,
  togglePluginEnabled,
  toggleProjectPluginEnabled,
  toggleProjectPluginSkill,
  toggleStandaloneSkill,
} from '../src/server/toggles.mjs';
import { moveToTrash, listTrash, restoreFromTrash } from '../src/server/trash.mjs';

test('createBackup writes a timestamped .bak copy before overwrite', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'agy-bak-'));
  try {
    const file = path.join(root, 'GEMINI.md');
    const backupDir = path.join(root, 'backups');
    await fs.writeFile(file, '# Old Rules');
    const backupPath = await createBackup(file, backupDir);
    assert.ok(backupPath.endsWith('.bak'));
    const copied = await fs.readFile(backupPath, 'utf8');
    assert.equal(copied, '# Old Rules');
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});

test('toggleStandaloneSkill moves folder to/from _disabled', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'agy-tog-'));
  try {
    const skillsDir = path.join(root, 'skills');
    await fs.mkdir(path.join(skillsDir, 'helper'), { recursive: true });
    await fs.writeFile(path.join(skillsDir, 'helper', 'SKILL.md'), '---\nname: helper\n---\n');

    await toggleStandaloneSkill({ skillsDir, skillId: 'helper', enabled: false });
    await assert.doesNotReject(() => fs.access(path.join(skillsDir, '_disabled', 'helper', 'SKILL.md')));

    await toggleStandaloneSkill({ skillsDir, skillId: 'helper', enabled: true });
    await assert.doesNotReject(() => fs.access(path.join(skillsDir, 'helper', 'SKILL.md')));
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});

test('togglePluginEnabled updates config.json safely with .bak backup', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'agy-plug-'));
  try {
    const configPath = path.join(root, 'config.json');
    const backupDir = path.join(root, 'backups');
    await fs.writeFile(configPath, JSON.stringify({ plugins: { alpha: { enabled: true } }, other: 42 }));

    await togglePluginEnabled({ configJsonPath: configPath, backupDir, pluginId: 'alpha', enabled: false });
    const updated = JSON.parse(await fs.readFile(configPath, 'utf8'));
    assert.equal(updated.plugins.alpha.enabled, false);
    assert.equal(updated.other, 42);
    const backups = await fs.readdir(backupDir);
    assert.equal(backups.length, 1);
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});

test('toggleProjectPluginSkill updates .agents/skills.json exclude list', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'agy-proj-plug-'));
  try {
    const projectDir = path.join(root, 'proj');
    const backupDir = path.join(root, 'backups');
    await fs.mkdir(projectDir, { recursive: true });

    await toggleProjectPluginSkill({
      projectDir,
      backupDir,
      pluginId: 'superpowers',
      skillId: 'brainstorming',
      enabled: false,
    });
    const cfg1 = JSON.parse(await fs.readFile(path.join(projectDir, '.agents', 'skills.json'), 'utf8'));
    assert.ok(cfg1.exclude.includes('superpowers:brainstorming'));

    await toggleProjectPluginSkill({
      projectDir,
      backupDir,
      pluginId: 'superpowers',
      skillId: 'brainstorming',
      enabled: true,
    });
    const cfg2 = JSON.parse(await fs.readFile(path.join(projectDir, '.agents', 'skills.json'), 'utf8'));
    assert.equal(cfg2.exclude.includes('superpowers:brainstorming'), false);
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});

test('moveStandaloneSkill moves skill cleanly between Global and Project', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'agy-move-'));
  try {
    const globalSkillsDir = path.join(root, 'global', 'skills');
    const projectSkillsDir = path.join(root, 'project', '.agents', 'skills');
    await fs.mkdir(path.join(globalSkillsDir, 'mover'), { recursive: true });
    await fs.writeFile(path.join(globalSkillsDir, 'mover', 'SKILL.md'), '---\nname: mover\n---\n');

    await moveStandaloneSkill({ fromDir: globalSkillsDir, toDir: projectSkillsDir, skillId: 'mover', enabled: true });
    await assert.doesNotReject(() => fs.access(path.join(projectSkillsDir, 'mover', 'SKILL.md')));
    await assert.rejects(() => fs.access(path.join(globalSkillsDir, 'mover')));
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});

test('moveToTrash and restoreFromTrash safely round-trip without permanent deletion', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'agy-trash-'));
  try {
    const trashDir = path.join(root, 'Trash');
    const skillDir = path.join(root, 'skills', 'old-skill');
    await fs.mkdir(skillDir, { recursive: true });
    await fs.writeFile(path.join(skillDir, 'SKILL.md'), '# Old Skill');

    const entry = await moveToTrash({ targetPath: skillDir, trashDir, label: 'old-skill', kind: 'skill' });
    await assert.rejects(() => fs.access(skillDir));

    const items = await listTrash(trashDir);
    assert.equal(items.length, 1);
    assert.equal(items[0].id, entry.id);

    await restoreFromTrash({ trashDir, trashId: entry.id });
    await assert.doesNotReject(() => fs.access(path.join(skillDir, 'SKILL.md')));
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});

test('setProjectOnlyIsolation pauses only active globals and restores exact snapshot when turned off', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'agy-iso-'));
  try {
    const configDir = path.join(root, '.gemini', 'config');
    const pluginsDir = path.join(configDir, 'plugins');
    const globalSkillsDir = path.join(configDir, 'skills');
    const configJsonPath = path.join(configDir, 'config.json');
    const projectDir = path.join(root, 'proj-a');
    const backupDir = path.join(root, 'backups');
    const isolationFile = path.join(root, 'data', 'project-isolation.json');

    await fs.mkdir(path.join(pluginsDir, 'plug-a'), { recursive: true });
    await fs.mkdir(path.join(pluginsDir, 'plug-b'), { recursive: true });
    await fs.mkdir(path.join(pluginsDir, 'plug-implicit'), { recursive: true });
    await fs.mkdir(path.join(globalSkillsDir, 'g-active'), { recursive: true });
    await fs.mkdir(path.join(globalSkillsDir, '_disabled', 'g-paused'), { recursive: true });
    await fs.mkdir(projectDir, { recursive: true });

    await fs.writeFile(path.join(pluginsDir, 'plug-a', 'plugin.json'), JSON.stringify({ name: 'plug-a' }));
    await fs.writeFile(path.join(pluginsDir, 'plug-b', 'plugin.json'), JSON.stringify({ name: 'plug-b' }));
    await fs.writeFile(path.join(pluginsDir, 'plug-implicit', 'plugin.json'), JSON.stringify({ name: 'plug-implicit' }));
    await fs.writeFile(path.join(globalSkillsDir, 'g-active', 'SKILL.md'), '---\nname: g-active\n---\n');
    await fs.writeFile(path.join(globalSkillsDir, '_disabled', 'g-paused', 'SKILL.md'), '---\nname: g-paused\n---\n');
    await fs.writeFile(
      configJsonPath,
      JSON.stringify({ plugins: { 'plug-a': { enabled: true }, 'plug-b': { enabled: false } } })
    );

    const onRes = await setProjectOnlyIsolation({
      projectDir,
      enabled: true,
      configJsonPath,
      globalSkillsDir,
      pluginsDir,
      backupDir,
      isolationFile,
    });
    assert.equal(onRes.projectOnly, true);

    const cfgMid = JSON.parse(await fs.readFile(configJsonPath, 'utf8'));
    assert.equal(cfgMid.plugins['plug-a'].enabled, false);
    assert.equal(cfgMid.plugins['plug-b'].enabled, false);
    assert.equal(cfgMid.plugins['plug-implicit'].enabled, false);
    await assert.doesNotReject(() => fs.access(path.join(globalSkillsDir, '_disabled', 'g-active')));

    const skillsJson = JSON.parse(await fs.readFile(path.join(projectDir, '.agents', 'skills.json'), 'utf8'));
    assert.equal(skillsJson.projectOnly, true);

    const offRes = await setProjectOnlyIsolation({
      projectDir,
      enabled: false,
      configJsonPath,
      globalSkillsDir,
      pluginsDir,
      backupDir,
      isolationFile,
    });
    assert.equal(offRes.projectOnly, false);

    const cfgEnd = JSON.parse(await fs.readFile(configJsonPath, 'utf8'));
    assert.equal(cfgEnd.plugins['plug-a'].enabled, true);
    assert.equal(cfgEnd.plugins['plug-b'].enabled, false);
    assert.equal(cfgEnd.plugins['plug-implicit'].enabled, true);
    await assert.doesNotReject(() => fs.access(path.join(globalSkillsDir, 'g-active', 'SKILL.md')));
    await assert.doesNotReject(() => fs.access(path.join(globalSkillsDir, '_disabled', 'g-paused', 'SKILL.md')));
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});

test('copyItemToProject copies symlinked skill or plugin into .agents/ without .git and prevents overwrite', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'agy-copy-'));
  try {
    const repoSkill = path.join(root, 'repo', 'my-skill');
    const symlinkSkill = path.join(root, 'global', 'skills', 'my-skill');
    const projectDir = path.join(root, 'active-proj');

    await fs.mkdir(path.join(repoSkill, '.git'), { recursive: true });
    await fs.writeFile(path.join(repoSkill, 'SKILL.md'), '---\nname: my-skill\n---\n# Copied');
    await fs.writeFile(path.join(repoSkill, '.git', 'config'), '[core]');
    await fs.mkdir(path.dirname(symlinkSkill), { recursive: true });
    await fs.symlink(repoSkill, symlinkSkill, 'dir');
    await fs.mkdir(projectDir, { recursive: true });

    const out = await copyItemToProject({
      sourcePath: symlinkSkill,
      kind: 'skill',
      itemId: 'my-skill',
      activeProjectDir: projectDir,
    });
    assert.equal(out.destDir, path.join(projectDir, '.agents', 'skills', 'my-skill'));
    await assert.doesNotReject(() => fs.access(path.join(out.destDir, 'SKILL.md')));
    await assert.rejects(() => fs.access(path.join(out.destDir, '.git')));
    await assert.doesNotReject(() => fs.access(path.join(symlinkSkill, 'SKILL.md')));

    await assert.rejects(
      () =>
        copyItemToProject({
          sourcePath: symlinkSkill,
          kind: 'skill',
          itemId: 'my-skill',
          activeProjectDir: projectDir,
        }),
      /already exists/i
    );

    // Broken internal symlinks should be skipped cleanly without failing the copy
    const withBroken = path.join(root, 'global', 'skills', 'broken-ok');
    await fs.mkdir(withBroken, { recursive: true });
    await fs.writeFile(path.join(withBroken, 'SKILL.md'), '---\nname: broken-ok\n---\n');
    await fs.symlink(path.join(root, 'does-not-exist'), path.join(withBroken, 'dangling-ref'));
    const safeOut = await copyItemToProject({
      sourcePath: withBroken,
      kind: 'skill',
      itemId: 'broken-ok',
      activeProjectDir: projectDir,
    });
    await assert.doesNotReject(() => fs.access(path.join(safeOut.destDir, 'SKILL.md')));
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});

test('syncProjectIsolationOnSwitch handles project switches, pre-existing projectOnly, and concurrent scans', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'agy-iso-switch-'));
  try {
    const configDir = path.join(root, '.gemini', 'config');
    const pluginsDir = path.join(configDir, 'plugins');
    const globalSkillsDir = path.join(configDir, 'skills');
    const configJsonPath = path.join(configDir, 'config.json');
    const backupDir = path.join(root, 'backups');
    const isolationFile = path.join(root, 'data', 'project-isolation.json');
    const projA = path.join(root, 'proj-a');
    const projB = path.join(root, 'proj-b');

    await fs.mkdir(path.join(pluginsDir, 'plug-a'), { recursive: true });
    await fs.mkdir(path.join(globalSkillsDir, 'g-skill'), { recursive: true });
    await fs.mkdir(path.join(projA, '.agents'), { recursive: true });
    await fs.mkdir(projB, { recursive: true });
    await fs.writeFile(path.join(pluginsDir, 'plug-a', 'plugin.json'), JSON.stringify({ name: 'plug-a' }));
    await fs.writeFile(path.join(globalSkillsDir, 'g-skill', 'SKILL.md'), '---\nname: g-skill\n---\n');
    await fs.writeFile(configJsonPath, JSON.stringify({ plugins: { 'plug-a': { enabled: true } } }));

    // Pre-existing .agents/skills.json with projectOnly: true even before isolationFile exists
    await fs.writeFile(path.join(projA, '.agents', 'skills.json'), JSON.stringify({ projectOnly: true }));

    // Overlapping concurrent sync calls must not corrupt snapshot or duplicate work
    await Promise.all([
      syncProjectIsolationOnSwitch({
        nextProjectDir: projA,
        configJsonPath,
        globalSkillsDir,
        pluginsDir,
        backupDir,
        isolationFile,
      }),
      syncProjectIsolationOnSwitch({
        nextProjectDir: projA,
        configJsonPath,
        globalSkillsDir,
        pluginsDir,
        backupDir,
        isolationFile,
      }),
    ]);

    const cfgLocked = JSON.parse(await fs.readFile(configJsonPath, 'utf8'));
    assert.equal(cfgLocked.plugins['plug-a'].enabled, false);
    await assert.doesNotReject(() => fs.access(path.join(globalSkillsDir, '_disabled', 'g-skill')));

    // Switch to non-isolated projB -> globals restore cleanly
    await syncProjectIsolationOnSwitch({
      nextProjectDir: projB,
      configJsonPath,
      globalSkillsDir,
      pluginsDir,
      backupDir,
      isolationFile,
    });

    const cfgRestored = JSON.parse(await fs.readFile(configJsonPath, 'utf8'));
    assert.equal(cfgRestored.plugins['plug-a'].enabled, true);
    await assert.doesNotReject(() => fs.access(path.join(globalSkillsDir, 'g-skill', 'SKILL.md')));

    // Switch back to isolated projA -> globals pause cleanly again
    await syncProjectIsolationOnSwitch({
      nextProjectDir: projA,
      configJsonPath,
      globalSkillsDir,
      pluginsDir,
      backupDir,
      isolationFile,
    });

    const cfgReLocked = JSON.parse(await fs.readFile(configJsonPath, 'utf8'));
    assert.equal(cfgReLocked.plugins['plug-a'].enabled, false);
    await assert.doesNotReject(() => fs.access(path.join(globalSkillsDir, '_disabled', 'g-skill')));

    // A failing lock callback must reject only to its caller (no UnhandledPromiseRejection crash) and keep the queue usable
    await assert.rejects(() =>
      setProjectOnlyIsolation({
        projectDir: path.join(root, 'bad-file-as-dir'),
        enabled: true,
        configJsonPath,
        globalSkillsDir,
        pluginsDir,
        backupDir,
        isolationFile: path.join(root, 'data'), // directory path makes writeFile/rename throw EISDIR
      })
    );
    await syncProjectIsolationOnSwitch({
      nextProjectDir: projB,
      configJsonPath,
      globalSkillsDir,
      pluginsDir,
      backupDir,
      isolationFile,
    });
    const cfgAfterRecover = JSON.parse(await fs.readFile(configJsonPath, 'utf8'));
    assert.equal(cfgAfterRecover.plugins['plug-a'].enabled, true);
    const leftTmp = (await fs.readdir(root)).filter((f) => f.endsWith('.tmp'));
    assert.deepEqual(leftTmp, []);
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});

test('bulkToggleProjectSkills toggles standalone project skills and plugin excludes idempotently with .bak backup', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'agy-bulk-tog-'));
  try {
    const projectDir = path.join(root, 'proj');
    const backupDir = path.join(root, 'backups');
    const skillsDir = path.join(projectDir, '.agents', 'skills');
    await fs.mkdir(path.join(skillsDir, 'proj-one'), { recursive: true });
    await fs.mkdir(path.join(skillsDir, 'proj-two'), { recursive: true });
    await fs.writeFile(path.join(skillsDir, 'proj-one', 'SKILL.md'), '---\nname: proj-one\n---\n');
    await fs.writeFile(path.join(skillsDir, 'proj-two', 'SKILL.md'), '---\nname: proj-two\n---\n');
    await fs.writeFile(
      path.join(projectDir, '.agents', 'skills.json'),
      JSON.stringify({ projectOnly: false, exclude: [] })
    );

    const offRes = await bulkToggleProjectSkills({
      projectDir,
      backupDir,
      skills: ['proj-one', 'proj-two'],
      pluginSkills: [{ pluginId: 'superpowers', skillId: 'brainstorming' }],
      enabled: false,
    });
    assert.equal(offRes.ok, true);
    assert.equal(offRes.enabled, false);
    assert.equal(offRes.toggledSkillsCount, 2);
    assert.equal(offRes.updatedPluginSkillsCount, 1);

    await assert.doesNotReject(() => fs.access(path.join(skillsDir, '_disabled', 'proj-one', 'SKILL.md')));
    await assert.doesNotReject(() => fs.access(path.join(skillsDir, '_disabled', 'proj-two', 'SKILL.md')));
    const cfgOff = JSON.parse(await fs.readFile(path.join(projectDir, '.agents', 'skills.json'), 'utf8'));
    assert.deepEqual(cfgOff.exclude, ['superpowers:brainstorming']);
    const backups = await fs.readdir(backupDir);
    assert.ok(backups.length >= 1 && backups[0].endsWith('.bak'));

    // Calling again in the same target state succeeds idempotently
    const offAgain = await bulkToggleProjectSkills({
      projectDir,
      backupDir,
      skills: ['proj-one', 'proj-two'],
      pluginSkills: [{ pluginId: 'superpowers', skillId: 'brainstorming' }],
      enabled: false,
    });
    assert.equal(offAgain.ok, true);
    assert.equal(offAgain.toggledSkillsCount, 0);

    const onRes = await bulkToggleProjectSkills({
      projectDir,
      backupDir,
      skills: ['proj-one', 'proj-two'],
      pluginSkills: [{ pluginId: 'superpowers', skillId: 'brainstorming' }],
      enabled: true,
    });
    assert.equal(onRes.ok, true);
    assert.equal(onRes.enabled, true);
    assert.equal(onRes.toggledSkillsCount, 2);
    await assert.doesNotReject(() => fs.access(path.join(skillsDir, 'proj-one', 'SKILL.md')));
    await assert.doesNotReject(() => fs.access(path.join(skillsDir, 'proj-two', 'SKILL.md')));
    const cfgOn = JSON.parse(await fs.readFile(path.join(projectDir, '.agents', 'skills.json'), 'utf8'));
    assert.deepEqual(cfgOn.exclude, []);
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});

test('self-protection dynamically detects manager IDs and keeps own plugin enabled in Project-Only Mode', async () => {
  const { resolveProtectedSelfIds, isProtectedSelfPlugin, PROTECTED_SELF_ERROR } = await import(
    '../src/server/self-protection.mjs'
  );
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'agy-self-prot-'));
  try {
    const fakeAppRoot = path.join(root, 'manager-repo');
    const pluginsDir = path.join(root, 'plugins');
    const globalSkillsDir = path.join(root, 'skills');
    const projectDir = path.join(root, 'proj');
    const backupDir = path.join(root, 'backups');
    const isolationFile = path.join(root, 'data', 'project-isolation.json');
    const configJsonPath = path.join(root, 'config.json');

    await fs.mkdir(path.join(fakeAppRoot, 'sidecars', 'manager'), { recursive: true });
    await fs.writeFile(
      path.join(fakeAppRoot, 'plugin.json'),
      JSON.stringify({ name: 'custom-manager-plugin', displayName: 'Manager' })
    );
    await fs.writeFile(
      path.join(fakeAppRoot, 'sidecars', 'manager', 'sidecar.json'),
      JSON.stringify({ command: 'node', args: ['main.mjs'] })
    );

    await fs.mkdir(pluginsDir, { recursive: true });
    await fs.symlink(fakeAppRoot, path.join(pluginsDir, 'symlinked-manager'), 'dir');

    for (const id of ['alpha', 'beta']) {
      await fs.mkdir(path.join(pluginsDir, id), { recursive: true });
      await fs.writeFile(path.join(pluginsDir, id, 'plugin.json'), JSON.stringify({ name: id }));
    }
    await fs.mkdir(globalSkillsDir, { recursive: true });
    await fs.mkdir(projectDir, { recursive: true });
    await fs.writeFile(
      configJsonPath,
      JSON.stringify({
        plugins: {
          alpha: { enabled: true },
          beta: { enabled: true },
          'custom-manager-plugin': { enabled: true },
          'symlinked-manager': { enabled: true },
        },
      })
    );

    const protectedInfo = await resolveProtectedSelfIds({
      appRoot: fakeAppRoot,
      pluginsDir,
      sidecarDir: path.join(root, 'sidecars', 'manager'),
    });
    assert.equal(isProtectedSelfPlugin('custom-manager-plugin', protectedInfo), true);
    assert.equal(isProtectedSelfPlugin('symlinked-manager', protectedInfo), true);
    assert.equal(isProtectedSelfPlugin('custom-manager-plugin/manager', protectedInfo), true);
    assert.equal(isProtectedSelfPlugin('alpha', protectedInfo), false);

    // Direct toggle off must reject with calm guidance and leave config untouched
    await assert.rejects(
      () =>
        togglePluginEnabled({
          configJsonPath,
          backupDir,
          pluginId: 'custom-manager-plugin',
          enabled: false,
          appRoot: fakeAppRoot,
          pluginsDir,
        }),
      (err) => err.message === PROTECTED_SELF_ERROR
    );

    // Activating Project-Only Mode pauses alpha & beta but leaves protected manager plugins enabled
    const isoRes = await setProjectOnlyIsolation({
      projectDir,
      enabled: true,
      configJsonPath,
      globalSkillsDir,
      pluginsDir,
      backupDir,
      isolationFile,
      appRoot: fakeAppRoot,
    });
    assert.equal(isoRes.projectOnly, true);
    assert.equal(isoRes.pausedPluginsCount, 2);

    const cfgAfter = JSON.parse(await fs.readFile(configJsonPath, 'utf8'));
    assert.equal(cfgAfter.plugins.alpha.enabled, false);
    assert.equal(cfgAfter.plugins.beta.enabled, false);
    assert.equal(cfgAfter.plugins['custom-manager-plugin'].enabled, true);
    assert.equal(cfgAfter.plugins['symlinked-manager'].enabled, true);

    const isoState = JSON.parse(await fs.readFile(isolationFile, 'utf8'));
    assert.deepEqual(isoState.pausedPlugins, ['alpha', 'beta']);
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});

test('Project-Only switch between isolated projects is atomic with zero config.json writes and idempotent toggles skip backups', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'agy-iso-atomic-'));
  try {
    const configDir = path.join(root, '.gemini', 'config');
    const pluginsDir = path.join(configDir, 'plugins');
    const globalSkillsDir = path.join(configDir, 'skills');
    const configJsonPath = path.join(configDir, 'config.json');
    const backupDir = path.join(root, 'backups');
    const isolationFile = path.join(root, 'data', 'project-isolation.json');
    const projA = path.join(root, 'proj-a');
    const projB = path.join(root, 'proj-b');
    const projC = path.join(root, 'proj-c');

    await fs.mkdir(path.join(pluginsDir, 'plug-a'), { recursive: true });
    await fs.writeFile(path.join(pluginsDir, 'plug-a', 'plugin.json'), JSON.stringify({ name: 'plug-a' }));
    await fs.mkdir(globalSkillsDir, { recursive: true });
    await fs.mkdir(path.join(projA, '.agents'), { recursive: true });
    await fs.mkdir(path.join(projB, '.agents'), { recursive: true });
    await fs.mkdir(projC, { recursive: true });
    await fs.writeFile(path.join(projA, '.agents', 'skills.json'), JSON.stringify({ projectOnly: true }));
    await fs.writeFile(path.join(projB, '.agents', 'skills.json'), JSON.stringify({ projectOnly: true }));
    await fs.writeFile(configJsonPath, JSON.stringify({ plugins: { 'plug-a': { enabled: true } } }));

    // Idempotent togglePluginEnabled with same state creates 0 backups and skips disk write
    await togglePluginEnabled({
      configJsonPath,
      backupDir,
      pluginId: 'plug-a',
      enabled: true,
    });
    const backupsBefore = await fs.readdir(backupDir).catch(() => []);
    assert.equal(backupsBefore.length, 0);

    // Enable Project-Only on projA -> 1 backup + config write
    await setProjectOnlyIsolation({
      projectDir: projA,
      enabled: true,
      configJsonPath,
      globalSkillsDir,
      pluginsDir,
      backupDir,
      isolationFile,
    });
    const backupsAfterA = (await fs.readdir(backupDir)).filter((f) => f.startsWith('config.json.'));
    assert.equal(backupsAfterA.length, 1);
    const statAfterA = await fs.stat(configJsonPath);

    // Switch from isolated projA -> isolated projB: ZERO writes to config.json and ZERO extra backups
    const switchAB = await syncProjectIsolationOnSwitch({
      nextProjectDir: projB,
      configJsonPath,
      globalSkillsDir,
      pluginsDir,
      backupDir,
      isolationFile,
    });
    assert.equal(switchAB.projectOnly, true);
    assert.equal(switchAB.configWritten, false);
    const statAfterB = await fs.stat(configJsonPath);
    assert.equal(statAfterB.mtimeMs, statAfterA.mtimeMs);
    const backupsAfterB = (await fs.readdir(backupDir)).filter((f) => f.startsWith('config.json.'));
    assert.equal(backupsAfterB.length, 1);

    // Repeat switch to projB: completely idempotent (changed: false, configWritten: false)
    const switchBB = await syncProjectIsolationOnSwitch({
      nextProjectDir: projB,
      configJsonPath,
      globalSkillsDir,
      pluginsDir,
      backupDir,
      isolationFile,
    });
    assert.equal(switchBB.changed, false);
    assert.equal(switchBB.configWritten, false);

    // Switch to non-isolated projC -> exactly 1 restore write
    const switchBC = await syncProjectIsolationOnSwitch({
      nextProjectDir: projC,
      configJsonPath,
      globalSkillsDir,
      pluginsDir,
      backupDir,
      isolationFile,
    });
    assert.equal(switchBC.projectOnly, false);
    assert.equal(switchBC.configWritten, true);
    assert.equal(switchBC.restoredPluginsCount, 1);
    const backupsAfterC = (await fs.readdir(backupDir)).filter((f) => f.startsWith('config.json.'));
    assert.equal(backupsAfterC.length, 2);

    // Repeat switch to projC -> 0 additional writes or backups
    const switchCC = await syncProjectIsolationOnSwitch({
      nextProjectDir: projC,
      configJsonPath,
      globalSkillsDir,
      pluginsDir,
      backupDir,
      isolationFile,
    });
    assert.equal(switchCC.changed, false);
    assert.equal(switchCC.configWritten, false);
    const backupsAfterCC = (await fs.readdir(backupDir)).filter((f) => f.startsWith('config.json.'));
    assert.equal(backupsAfterCC.length, 2);
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});

test('Project-Only Mode auto-exempts IDE UI sidecar plugins and honors user pin/unpin exemptions', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'agy-iso-ide-ui-'));
  try {
    const configDir = path.join(root, '.gemini', 'config');
    const pluginsDir = path.join(configDir, 'plugins');
    const globalSkillsDir = path.join(configDir, 'skills');
    const configJsonPath = path.join(configDir, 'config.json');
    const backupDir = path.join(root, 'backups');
    const isolationFile = path.join(root, 'data', 'project-isolation.json');
    const projectDir = path.join(root, 'proj');
    await fs.mkdir(globalSkillsDir, { recursive: true });
    await fs.mkdir(projectDir, { recursive: true });

    // 1. Zero-skill IDE UI sidecar plugin (e.g. agy-bookmarks / usage-monitor)
    await fs.mkdir(path.join(pluginsDir, 'agy-bookmarks', 'sidecars', 'bookmarks'), { recursive: true });
    await fs.writeFile(path.join(pluginsDir, 'agy-bookmarks', 'plugin.json'), JSON.stringify({ name: 'agy-bookmarks' }));
    await fs.writeFile(
      path.join(pluginsDir, 'agy-bookmarks', 'sidecars', 'bookmarks', 'sidecar.json'),
      JSON.stringify({ has_web_ui: true, ui_config: { views: [{ path: '/' }] } })
    );

    // 2. Real-world agy-powertools shape (sidecar + ui/ + 1 utility skill, 0 rules/agents/mcp)
    await fs.mkdir(path.join(pluginsDir, 'agy-powertools', 'sidecars', 'inspector'), { recursive: true });
    await fs.mkdir(path.join(pluginsDir, 'agy-powertools', 'ui'), { recursive: true });
    await fs.mkdir(path.join(pluginsDir, 'agy-powertools', 'skills', 'branch-session'), { recursive: true });
    await fs.writeFile(path.join(pluginsDir, 'agy-powertools', 'plugin.json'), JSON.stringify({ name: 'agy-powertools' }));
    await fs.writeFile(
      path.join(pluginsDir, 'agy-powertools', 'sidecars', 'inspector', 'sidecar.json'),
      JSON.stringify({ has_web_ui: true, ui_config: { views: [{ path: '/' }] } })
    );

    // 3. Context-consuming skill-bearing + rule/MCP plugin with sidecar (should STILL pause by default)
    await fs.mkdir(path.join(pluginsDir, 'context-mode', 'sidecars', 'dashboard'), { recursive: true });
    await fs.mkdir(path.join(pluginsDir, 'context-mode', 'skills', 'ctx'), { recursive: true });
    await fs.mkdir(path.join(pluginsDir, 'context-mode', 'rules'), { recursive: true });
    await fs.writeFile(path.join(pluginsDir, 'context-mode', 'rules', 'r.md'), '# rule');
    await fs.writeFile(
      path.join(pluginsDir, 'context-mode', 'mcp_config.json'),
      JSON.stringify({ mcpServers: { ctx: { command: 'node' } } })
    );
    await fs.writeFile(path.join(pluginsDir, 'context-mode', 'plugin.json'), JSON.stringify({ name: 'context-mode' }));
    await fs.writeFile(
      path.join(pluginsDir, 'context-mode', 'sidecars', 'dashboard', 'sidecar.json'),
      JSON.stringify({ has_web_ui: true })
    );

    // 4. Normal skill plugin (should pause unless user pins it)
    await fs.mkdir(path.join(pluginsDir, 'superpowers', 'skills', 'brainstorming'), { recursive: true });
    await fs.writeFile(path.join(pluginsDir, 'superpowers', 'plugin.json'), JSON.stringify({ name: 'superpowers' }));

    await fs.writeFile(
      configJsonPath,
      JSON.stringify({
        plugins: {
          'agy-bookmarks': { enabled: true },
          'agy-powertools': { enabled: true },
          'context-mode': { enabled: true },
          superpowers: { enabled: true },
        },
      })
    );

    // Enable Project-Only with user pin on superpowers & user unpin on agy-bookmarks
    await setProjectOnlyIsolation({
      projectDir,
      enabled: true,
      configJsonPath,
      globalSkillsDir,
      pluginsDir,
      backupDir,
      isolationFile,
      projectOnlyExemptions: {
        superpowers: true,
        'agy-bookmarks': false,
      },
    });

    const cfgMid = JSON.parse(await fs.readFile(configJsonPath, 'utf8'));
    assert.equal(cfgMid.plugins['agy-powertools'].enabled, true, 'agy-powertools must stay enabled');
    assert.equal(cfgMid.plugins.superpowers.enabled, true, 'user-pinned plugin must stay enabled');
    assert.equal(cfgMid.plugins['context-mode'].enabled, false, 'context-heavy plugin must pause');
    assert.equal(cfgMid.plugins['agy-bookmarks'].enabled, false, 'user-unpinned IDE UI plugin should pause');

    // Reconcile live while Project-Only is ON: re-pin agy-bookmarks -> immediately re-enabled
    const recPin = await reconcilePluginExemptionInActiveIsolation({
      pluginId: 'agy-bookmarks',
      keepActive: true,
      configJsonPath,
      pluginsDir,
      backupDir,
      isolationFile,
    });
    assert.equal(recPin.activeIsolation, true);
    assert.equal(recPin.configWritten, true);
    const cfgRePinned = JSON.parse(await fs.readFile(configJsonPath, 'utf8'));
    assert.equal(cfgRePinned.plugins['agy-bookmarks'].enabled, true);

    // Reconcile live: unpin superpowers -> immediately paused
    const recUnpin = await reconcilePluginExemptionInActiveIsolation({
      pluginId: 'superpowers',
      keepActive: false,
      configJsonPath,
      pluginsDir,
      backupDir,
      isolationFile,
    });
    assert.equal(recUnpin.configWritten, true);
    const cfgUnpinned = JSON.parse(await fs.readFile(configJsonPath, 'utf8'));
    assert.equal(cfgUnpinned.plugins.superpowers.enabled, false);
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});

test('toggleProjectPluginEnabled handles caveman/ponytail disabled manifest states without ENOENT', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'agy-proj-plug-'));
  try {
    const projectDir = path.join(root, 'proj');
    const backupDir = path.join(root, 'backups');
    const pluginsDir = path.join(projectDir, '.agents', 'plugins');

    // Case A: plugin is active on disk (not inside _disabled/) but plugin.json has disabled: true
    await fs.mkdir(path.join(pluginsDir, 'ponytail', 'skills', 's1'), { recursive: true });
    await fs.writeFile(
      path.join(pluginsDir, 'ponytail', 'plugin.json'),
      JSON.stringify({ name: 'ponytail', disabled: true })
    );

    const resA = await toggleProjectPluginEnabled({ projectDir, pluginId: 'ponytail', enabled: true, backupDir });
    assert.equal(resA.enabled, true);
    const ponytailManifest = JSON.parse(await fs.readFile(path.join(pluginsDir, 'ponytail', 'plugin.json'), 'utf8'));
    assert.equal(ponytailManifest.disabled, undefined);

    // Case B: plugin is inside _disabled/ AND plugin.json has disabled: true (caveman style)
    await fs.mkdir(path.join(pluginsDir, '_disabled', 'caveman', 'skills', 'c1'), { recursive: true });
    await fs.writeFile(
      path.join(pluginsDir, '_disabled', 'caveman', 'plugin.json'),
      JSON.stringify({ name: 'caveman', disabled: true })
    );

    await toggleProjectPluginEnabled({ projectDir, pluginId: 'caveman', enabled: true, backupDir });
    await assert.doesNotReject(() => fs.access(path.join(pluginsDir, 'caveman', 'plugin.json')));
    const cavemanManifest = JSON.parse(await fs.readFile(path.join(pluginsDir, 'caveman', 'plugin.json'), 'utf8'));
    assert.equal(cavemanManifest.disabled, undefined);

    // Idempotent re-enable and disable must never throw ENOENT
    await assert.doesNotReject(() => toggleProjectPluginEnabled({ projectDir, pluginId: 'caveman', enabled: true, backupDir }));
    await toggleProjectPluginEnabled({ projectDir, pluginId: 'caveman', enabled: false, backupDir });
    await assert.doesNotReject(() => fs.access(path.join(pluginsDir, '_disabled', 'caveman', 'plugin.json')));
    await assert.doesNotReject(() => toggleProjectPluginEnabled({ projectDir, pluginId: 'caveman', enabled: false, backupDir }));

    // Missing plugin gives calm plain-English message instead of raw rename ENOENT
    await assert.rejects(
      () => toggleProjectPluginEnabled({ projectDir, pluginId: 'missing-plug', enabled: true, backupDir }),
      /Could not find project plugin/i
    );

    // copyItemToProject clears disabled: true so copied plugins are immediately ready
    const globalCaveman = path.join(root, 'global', 'plugins', 'caveman-src');
    await fs.mkdir(path.join(globalCaveman, 'skills', 's1'), { recursive: true });
    await fs.writeFile(path.join(globalCaveman, 'plugin.json'), JSON.stringify({ name: 'caveman-src', disabled: true }));
    await copyItemToProject({ sourcePath: globalCaveman, kind: 'plugin', itemId: 'caveman-src', activeProjectDir: projectDir });
    const copiedManifest = JSON.parse(await fs.readFile(path.join(pluginsDir, 'caveman-src', 'plugin.json'), 'utf8'));
    assert.equal(copiedManifest.disabled, undefined);

    // Live exemption reconciliation works when projectOnly is active in skills.json even if isolationFile wasn't created yet
    const configDir = path.join(root, '.gemini', 'config');
    const globalPluginsDir = path.join(configDir, 'plugins');
    const configJsonPath = path.join(configDir, 'config.json');
    const isolationFile = path.join(root, 'data', 'isolation.json');
    await fs.mkdir(path.join(globalPluginsDir, 'helper-plug'), { recursive: true });
    await fs.writeFile(path.join(globalPluginsDir, 'helper-plug', 'plugin.json'), JSON.stringify({ name: 'helper-plug' }));
    await fs.writeFile(configJsonPath, JSON.stringify({ plugins: { 'helper-plug': { enabled: false } } }));
    await fs.mkdir(path.join(projectDir, '.agents'), { recursive: true });
    await fs.writeFile(path.join(projectDir, '.agents', 'skills.json'), JSON.stringify({ projectOnly: true }));

    const recLive = await reconcilePluginExemptionInActiveIsolation({
      pluginId: 'helper-plug',
      keepActive: true,
      projectDir,
      configJsonPath,
      pluginsDir: globalPluginsDir,
      backupDir,
      isolationFile,
    });
    assert.equal(recLive.activeIsolation, true);
    assert.equal(recLive.configWritten, true);
    const cfgAfter = JSON.parse(await fs.readFile(configJsonPath, 'utf8'));
    assert.equal(cfgAfter.plugins['helper-plug'].enabled, true);
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});
