import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createAppServer } from '../src/server/index.mjs';

test('HTTP server handles Milestone 1 & 2 API endpoints end-to-end', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'agy-srv-test-'));
  const geminiDir = path.join(root, '.gemini');
  const projectDir = path.join(root, 'my-proj');
  const trashDir = path.join(root, 'Trash');
  await fs.mkdir(path.join(geminiDir, 'config', 'plugins', 'demo-plugin', 'skills', 'demo-sub'), { recursive: true });
  await fs.mkdir(path.join(geminiDir, 'config', 'projects'), { recursive: true });
  await fs.mkdir(projectDir, { recursive: true });
  await fs.writeFile(
    path.join(geminiDir, 'config', 'plugins', 'demo-plugin', 'plugin.json'),
    JSON.stringify({ name: 'demo-plugin', description: 'Demo' })
  );
  await fs.writeFile(
    path.join(geminiDir, 'config', 'plugins', 'demo-plugin', 'skills', 'demo-sub', 'SKILL.md'),
    '---\nname: demo-sub\ndescription: Sub skill\n---\n'
  );

  const srv = createAppServer({
    geminiDir,
    defaultProjectDir: projectDir,
    dataDir: path.join(root, 'data'),
    trashDir,
    port: 0,
  });

  await srv.start();
  try {
    const baseUrl = `http://127.0.0.1:${srv.port}`;

    const health = await (await fetch(`${baseUrl}/api/health`)).json();
    assert.equal(health.ok, true);

    // 1. Install a standalone skill into Global
    const installRes = await fetch(`${baseUrl}/api/install`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        targetScope: 'global',
        projectDir,
        files: [
          {
            relativePath: 'SKILL.md',
            contentBase64: Buffer.from('---\nname: test-drop\ndescription: Dropped skill\n---\n# Test').toString('base64'),
          },
        ],
      }),
    });
    assert.equal(installRes.status, 200);
    const installed = await installRes.json();
    assert.equal(installed.installedId, 'test-drop');

    // 2. Scan shows the newly installed skill with isNew: true
    const scan1 = await (await fetch(`${baseUrl}/api/scan?projectDir=${encodeURIComponent(projectDir)}`)).json();
    const gSkill = scan1.globalSkills.find((s) => s.id === 'test-drop');
    assert.ok(gSkill);
    assert.equal(gSkill.isNew, true);

    // 3. Toggle skill off -> moves to _disabled
    const togRes = await fetch(`${baseUrl}/api/toggle/skill`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ scope: 'global', projectDir, skillId: 'test-drop', enabled: false }),
    });
    assert.equal(togRes.status, 200);

    // 4. Move skill from Global to Project
    const moveRes = await fetch(`${baseUrl}/api/move/skill`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ fromScope: 'global', toScope: 'project', projectDir, skillId: 'test-drop', enabled: false }),
    });
    assert.equal(moveRes.status, 200);

    // 5. Toggle plugin off & customize bundled skill for project
    assert.equal(
      (
        await fetch(`${baseUrl}/api/toggle/plugin`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ pluginId: 'demo-plugin', enabled: false }),
        })
      ).status,
      200
    );
    assert.equal(
      (
        await fetch(`${baseUrl}/api/toggle/plugin-skill`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ projectDir, pluginId: 'demo-plugin', skillId: 'demo-sub', enabled: false }),
        })
      ).status,
      200
    );

    // 6. Delete skill to Trash and restore it
    const scan2 = await (await fetch(`${baseUrl}/api/scan?projectDir=${encodeURIComponent(projectDir)}`)).json();
    const movedSkill = scan2.projectSkills.find((s) => s.id === 'test-drop');
    assert.ok(movedSkill);

    const delRes = await (
      await fetch(`${baseUrl}/api/trash/delete`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ targetPath: movedSkill.path, label: movedSkill.name, kind: 'skill', projectDir }),
      })
    ).json();
    assert.equal(delRes.ok, true);

    const trashList = await (await fetch(`${baseUrl}/api/trash`)).json();
    assert.equal(trashList.items.length, 1);

    const restoreRes = await (
      await fetch(`${baseUrl}/api/trash/restore`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ trashId: trashList.items[0].id }),
      })
    ).json();
    assert.equal(restoreRes.ok, true);

    // 7. Milestone 3: Pins, Learned, Preferences, Walkthrough, Rules, and Project Setup
    const pinRes = await (
      await fetch(`${baseUrl}/api/pins`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ key: 'plugin:demo-plugin', pinned: true }),
      })
    ).json();
    assert.equal(pinRes.ok, true);

    const learnRes = await (
      await fetch(`${baseUrl}/api/learned`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ key: 'plugin:demo-plugin', learned: true }),
      })
    ).json();
    assert.equal(learnRes.ok, true);

    const prefRes = await (
      await fetch(`${baseUrl}/api/preferences`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ tooltipsEnabled: false }),
      })
    ).json();
    assert.equal(prefRes.preferences.tooltipsEnabled, false);

    const scan3 = await (await fetch(`${baseUrl}/api/scan?projectDir=${encodeURIComponent(projectDir)}`)).json();
    assert.equal(scan3.plugins[0].isPinned, true);
    assert.equal(scan3.plugins[0].isLearned, true);
    assert.equal(scan3.preferences.tooltipsEnabled, false);
    assert.ok(scan3.plugins[0].compatibility?.label);
    assert.ok(Array.isArray(scan3.duplicates));
    assert.ok(Array.isArray(scan3.conflicts));
    assert.equal(typeof scan3.health?.estimatedRuleTokens, 'number');
    assert.equal(scan3.health?.rulesBudget?.limit, 20000);
    assert.equal(scan3.health?.customizationsBudget?.limit, 20000);

    const wtRes = await (
      await fetch(
        `${baseUrl}/api/walkthrough?path=${encodeURIComponent(scan3.plugins[0].skills[0].path)}&name=demo-sub&projectDir=${encodeURIComponent(projectDir)}`
      )
    ).json();
    assert.equal(wtRes.name, 'demo-sub');

    const saveRuleRes = await (
      await fetch(`${baseUrl}/api/rules/save`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          projectDir,
          scope: 'project',
          name: 'coding-style.md',
          kind: 'rule',
          trigger: 'always_on',
          description: 'Clean helpers',
          body: '# Clean Code\nKeep functions focused.',
        }),
      })
    ).json();
    assert.equal(saveRuleRes.ok, true);

    const readRuleRes = await (
      await fetch(`${baseUrl}/api/rules/read?path=${encodeURIComponent(saveRuleRes.filePath)}&projectDir=${encodeURIComponent(projectDir)}`)
    ).json();
    assert.equal(readRuleRes.trigger, 'always_on');

    const setupRes = await (
      await fetch(`${baseUrl}/api/project-setup?projectDir=${encodeURIComponent(projectDir)}`)
    ).json();
    assert.ok(setupRes.recommendations.length >= 6);
    assert.ok(setupRes.playbook.length >= 5);

    const applySetup = await (
      await fetch(`${baseUrl}/api/project-setup/apply`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ projectDir, templateId: 'readme' }),
      })
    ).json();
    assert.equal(applySetup.ok, true);

    // 8. Milestone 5: Recommendations & Quick-Install preview
    const recRes = await (
      await fetch(`${baseUrl}/api/recommendations?projectDir=${encodeURIComponent(projectDir)}`)
    ).json();
    assert.ok(Array.isArray(recRes.items) && recRes.items.length >= 5);

    const previewRes = await (
      await fetch(`${baseUrl}/api/quick-install/preview`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          input: 'https://github.com/octocat/cool-plugin',
          targetScope: 'global',
          projectDir,
        }),
      })
    ).json();
    assert.equal(previewRes.canExecute, true);
    assert.equal(previewRes.kind, 'git-clone');

    // 9. Project-scoped plugin lifecycle: watchKey, toggle Off/On via _disabled/, and Trash allowed
    await fs.mkdir(path.join(projectDir, '.agents', 'plugins', 'proj-pack'), { recursive: true });
    await fs.writeFile(
      path.join(projectDir, '.agents', 'plugins', 'proj-pack', 'plugin.json'),
      JSON.stringify({ name: 'proj-pack', description: 'Project plugin' })
    );

    const scanProj1 = await (await fetch(`${baseUrl}/api/scan?projectDir=${encodeURIComponent(projectDir)}`)).json();
    const projPack1 = scanProj1.plugins.find((p) => p.id === 'proj-pack' && p.scope === 'project');
    assert.ok(projPack1);
    assert.equal(projPack1.isNew, true);
    assert.equal(projPack1.enabled, true);

    const togProjOff = await fetch(`${baseUrl}/api/toggle/plugin`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ pluginId: 'proj-pack', scope: 'project', projectDir, enabled: false }),
    });
    assert.equal(togProjOff.status, 200);

    const globalCfg = JSON.parse(await fs.readFile(path.join(geminiDir, 'config', 'config.json'), 'utf8'));
    assert.equal(globalCfg.plugins['proj-pack'], undefined);

    const scanProj2 = await (await fetch(`${baseUrl}/api/scan?projectDir=${encodeURIComponent(projectDir)}`)).json();
    const projPack2 = scanProj2.plugins.find((p) => p.id === 'proj-pack' && p.scope === 'project');
    assert.ok(projPack2);
    assert.equal(projPack2.enabled, false);

    const togProjOn = await fetch(`${baseUrl}/api/toggle/plugin`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ pluginId: 'proj-pack', scope: 'project', projectDir, enabled: true }),
    });
    assert.equal(togProjOn.status, 200);

    const scanProj3 = await (await fetch(`${baseUrl}/api/scan?projectDir=${encodeURIComponent(projectDir)}`)).json();
    const projPack3 = scanProj3.plugins.find((p) => p.id === 'proj-pack' && p.scope === 'project');
    const delProj = await fetch(`${baseUrl}/api/trash/delete`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ targetPath: projPack3.path, label: projPack3.name, kind: 'plugin', projectDir }),
    });
    assert.equal(delProj.status, 200);

    // 10. Manual GitHub link & Repo Recovery endpoints
    const recBefore = await (
      await fetch(`${baseUrl}/api/github/recover`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ projectDir }),
      })
    ).json();
    assert.equal(recBefore.ok, true);
    assert.ok(recBefore.stillMissingCount >= 1);

    const linkRes = await (
      await fetch(`${baseUrl}/api/github/link`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ key: 'plugin:demo-plugin', repoUrl: 'octocat/demo-plugin' }),
      })
    ).json();
    assert.equal(linkRes.ok, true);
    assert.equal(linkRes.github.repoUrl, 'https://github.com/octocat/demo-plugin');

    const scanLinked = await (await fetch(`${baseUrl}/api/scan?projectDir=${encodeURIComponent(projectDir)}`)).json();
    const linkedPlug = scanLinked.plugins.find((p) => p.id === 'demo-plugin');
    assert.equal(linkedPlug.github.repoUrl, 'https://github.com/octocat/demo-plugin');
    assert.equal(linkedPlug.publisherTier.id, 'community');
    assert.ok(linkedPlug.functionGroup.label);

    // 11. Copy-to-project, Browse Other Project, and Project-Only Isolation endpoints
    const otherProj = path.join(root, 'other-proj');
    await fs.mkdir(path.join(otherProj, '.agents', 'skills', 'borrowed-skill'), { recursive: true });
    await fs.writeFile(
      path.join(otherProj, '.agents', 'skills', 'borrowed-skill', 'SKILL.md'),
      '---\nname: borrowed-skill\ndescription: Borrowed from other project\n---\n'
    );
    await (
      await fetch(`${baseUrl}/api/projects`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ path: otherProj, name: 'other-proj' }),
      })
    ).json();

    const browseRes = await (
      await fetch(`${baseUrl}/api/projects/browse?projectDir=${encodeURIComponent(otherProj)}`)
    ).json();
    assert.equal(browseRes.skills.length, 1);

    const missingBrowse = await fetch(`${baseUrl}/api/projects/browse`);
    assert.equal(missingBrowse.status, 400);

    for (const badSource of [
      otherProj,
      geminiDir,
      path.join(geminiDir, 'config', 'skills'),
      path.join(otherProj, '.git'),
      path.join(otherProj, '.agents', 'skills', '.env'),
      path.join(os.tmpdir(), 'outside-folder'),
    ]) {
      const badCopy = await fetch(`${baseUrl}/api/copy-to-project`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sourcePath: badSource,
          kind: 'skill',
          itemId: 'bad-copy',
          projectDir,
        }),
      });
      assert.equal(badCopy.status, 400, `Expected 400 for ${badSource}`);
    }

    const unregisteredTargetCopy = await fetch(`${baseUrl}/api/copy-to-project`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        sourcePath: browseRes.skills[0].path,
        kind: 'skill',
        itemId: 'borrowed-skill',
        projectDir: path.join(root, 'unregistered-target'),
      }),
    });
    assert.equal(unregisteredTargetCopy.status, 400);

    const copyRes = await (
      await fetch(`${baseUrl}/api/copy-to-project`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          sourcePath: browseRes.skills[0].path,
          kind: 'skill',
          itemId: 'borrowed-skill',
          projectDir,
        }),
      })
    ).json();
    assert.equal(copyRes.ok, true);
    await assert.doesNotReject(() => fs.access(path.join(projectDir, '.agents', 'skills', 'borrowed-skill', 'SKILL.md')));

    const isoOn = await (
      await fetch(`${baseUrl}/api/project/isolation`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ projectDir, enabled: true }),
      })
    ).json();
    assert.equal(isoOn.ok, true);
    assert.equal(isoOn.projectOnly, true);

    const isoOff = await (
      await fetch(`${baseUrl}/api/project/isolation`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ projectDir, enabled: false }),
      })
    ).json();
    assert.equal(isoOff.ok, true);
    assert.equal(isoOff.projectOnly, false);

    // 12. Milestone v1.1c: sandbox detection, local README, project skill recommender, ignore toggles, and path overrides
    assert.equal(scanProj1.isSandboxMode, true);
    const pluginReadmePath = path.join(geminiDir, 'config', 'plugins', 'demo-plugin', 'README.md');
    await fs.writeFile(pluginReadmePath, '# Demo Plugin\nReads project docs.');
    const scanWithReadme = await (await fetch(`${baseUrl}/api/scan?projectDir=${encodeURIComponent(projectDir)}`)).json();
    const packWithReadme = scanWithReadme.plugins.find((p) => p.id === 'demo-plugin');
    assert.equal(packWithReadme.readmePath, pluginReadmePath);

    const readmeRes = await (
      await fetch(`${baseUrl}/api/readme?path=${encodeURIComponent(pluginReadmePath)}&projectDir=${encodeURIComponent(projectDir)}`)
    ).json();
    assert.match(readmeRes.content, /Reads project docs/);

    // Reject untrusted projectDir, non-README filenames, and outside symlinked READMEs
    const outsideDir = await fs.mkdtemp(path.join(os.tmpdir(), 'agy-outside-readme-'));
    try {
      const outsideReadme = path.join(outsideDir, 'README.md');
      await fs.writeFile(outsideReadme, 'SECRET OUTSIDE');
      const symlinkInsideReadme = path.join(geminiDir, 'config', 'skills', 'symlink-readme-escape');
      await fs.mkdir(symlinkInsideReadme, { recursive: true });
      await fs.symlink(outsideReadme, path.join(symlinkInsideReadme, 'README.md'));

      const badUntrusted = await fetch(
        `${baseUrl}/api/readme?path=${encodeURIComponent(outsideReadme)}&projectDir=${encodeURIComponent(outsideDir)}`
      );
      assert.equal(badUntrusted.status, 400);

      const badNonReadme = await fetch(
        `${baseUrl}/api/readme?path=${encodeURIComponent(path.join(geminiDir, 'config', 'config.json'))}&projectDir=${encodeURIComponent(projectDir)}`
      );
      assert.equal(badNonReadme.status, 400);

      const badSymlinkReadme = await fetch(
        `${baseUrl}/api/readme?path=${encodeURIComponent(path.join(symlinkInsideReadme, 'README.md'))}&projectDir=${encodeURIComponent(projectDir)}`
      );
      assert.equal(badSymlinkReadme.status, 400);
    } finally {
      await fs.rm(outsideDir, { recursive: true, force: true });
    }

    await fs.writeFile(
      path.join(projectDir, 'package.json'),
      JSON.stringify({ dependencies: { react: '^19.0.0' }, devDependencies: { playwright: '^1.50.0' } })
    );
    const projRecRes = await (
      await fetch(`${baseUrl}/api/project-recommendations?projectDir=${encodeURIComponent(projectDir)}`)
    ).json();
    assert.ok(projRecRes.stackSummary);
    assert.ok(Array.isArray(projRecRes.fits));
    assert.ok(Array.isArray(projRecRes.unrelated));

    // Duplicate group ignore/un-ignore actually filters /api/scan output
    await fs.mkdir(path.join(geminiDir, 'config', 'skills', 'dup-pair'), { recursive: true });
    await fs.writeFile(path.join(geminiDir, 'config', 'skills', 'dup-pair', 'SKILL.md'), '---\nname: dup-pair\n---\n');
    await fs.mkdir(path.join(projectDir, '.agents', 'skills', 'dup-pair'), { recursive: true });
    await fs.writeFile(path.join(projectDir, '.agents', 'skills', 'dup-pair', 'SKILL.md'), '---\nname: dup-pair\n---\n');
    const scanBeforeIgnore = await (await fetch(`${baseUrl}/api/scan?projectDir=${encodeURIComponent(projectDir)}`)).json();
    assert.ok(scanBeforeIgnore.duplicates.some((d) => d.id === 'dup:dup-pair'));

    const ignoreDup = await (
      await fetch(`${baseUrl}/api/duplicates/ignore`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: 'dup:dup-pair', title: 'dup-pair', ignore: true }),
      })
    ).json();
    assert.equal(ignoreDup.ok, true);
    const scanAfterIgnore = await (await fetch(`${baseUrl}/api/scan?projectDir=${encodeURIComponent(projectDir)}`)).json();
    assert.equal(scanAfterIgnore.duplicates.some((d) => d.id === 'dup:dup-pair'), false);

    await fetch(`${baseUrl}/api/duplicates/ignore`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id: 'dup:dup-pair', ignore: false }),
    });
    const scanUnignored = await (await fetch(`${baseUrl}/api/scan?projectDir=${encodeURIComponent(projectDir)}`)).json();
    assert.ok(scanUnignored.duplicates.some((d) => d.id === 'dup:dup-pair'));

    const ignoreRepo = await (
      await fetch(`${baseUrl}/api/github/ignore`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ key: 'plugin:demo-plugin', name: 'Demo', kind: 'plugin', scope: 'global', ignore: true }),
      })
    ).json();
    assert.equal(ignoreRepo.ok, true);

    const altProjectDir = path.join(root, 'alt-project');
    const altGeminiDir = path.join(root, 'alt-gemini');
    await fs.mkdir(altProjectDir, { recursive: true });
    await fs.mkdir(path.join(altGeminiDir, 'config', 'plugins'), { recursive: true });
    const setPathsRes = await (
      await fetch(`${baseUrl}/api/paths`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ geminiDir: altGeminiDir, projectDir: altProjectDir }),
      })
    ).json();
    assert.equal(setPathsRes.ok, true);
    const scanOverridden = await (await fetch(`${baseUrl}/api/scan`)).json();
    assert.equal(scanOverridden.activePaths.geminiDir, altGeminiDir);
    assert.equal(scanOverridden.activePaths.activeProjectDir, altProjectDir);

    const badPathRes = await fetch(`${baseUrl}/api/paths`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ geminiDir: path.join(root, 'nonexistent-folder') }),
    });
    assert.equal(badPathRes.status, 400);
    const resetPathRes = await (
      await fetch(`${baseUrl}/api/paths`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ reset: true }),
      })
    ).json();
    assert.equal(resetPathRes.ok, true);
    const scanReset = await (await fetch(`${baseUrl}/api/scan`)).json();
    assert.equal(scanReset.activePaths.geminiDir, geminiDir);

    // 13. Milestone v1.1d-1: project-setup visibilityMap + trusted projectDir + README basename after realpath + tilde rule paths
    await fs.writeFile(path.join(geminiDir, 'GEMINI.md'), '# Global Gemini Rules\n');
    const setupTrusted = await (
      await fetch(`${baseUrl}/api/project-setup?projectDir=${encodeURIComponent(projectDir)}`)
    ).json();
    assert.ok(setupTrusted.visibilityMap?.canRead?.length >= 4);
    assert.ok(setupTrusted.visibilityMap?.cannotTouch?.length >= 3);
    const setupGeminiRow = setupTrusted.visibilityMap.canRead.find((e) => /GEMINI\.md/i.test(e.name));
    assert.equal(setupGeminiRow.globalPresent, true);
    assert.equal(typeof setupTrusted.askAiSetupPrompt, 'string');

    const badSetupGet = await fetch(
      `${baseUrl}/api/project-setup?projectDir=${encodeURIComponent(path.join(root, 'untrusted-proj'))}`
    );
    assert.equal(badSetupGet.status, 400);

    const badSetupApply = await fetch(`${baseUrl}/api/project-setup/apply`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ projectDir: path.join(root, 'untrusted-proj'), templateId: 'claude' }),
    });
    assert.equal(badSetupApply.status, 400);

    const applyClaude = await (
      await fetch(`${baseUrl}/api/project-setup/apply`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ projectDir, templateId: 'claude' }),
      })
    ).json();
    assert.equal(applyClaude.ok, true);
    await assert.doesNotReject(() => fs.access(path.join(projectDir, 'CLAUDE.md')));

    // Reject an in-root symlink named README.md pointing to a non-README file
    const inRootTrickDir = path.join(geminiDir, 'config', 'skills', 'in-root-readme-trick');
    await fs.mkdir(inRootTrickDir, { recursive: true });
    await fs.symlink(path.join(geminiDir, 'config', 'config.json'), path.join(inRootTrickDir, 'README.md'));
    const badInRootSymlink = await fetch(
      `${baseUrl}/api/readme?path=${encodeURIComponent(path.join(inRootTrickDir, 'README.md'))}&projectDir=${encodeURIComponent(projectDir)}`
    );
    assert.equal(badInRootSymlink.status, 400);

    // Reject dangling symlink on write inside managed projectDir
    const outsideWriteTarget = path.join(root, 'outside-dangling-target.md');
    const danglingRulePath = path.join(projectDir, '.agents', 'rules', 'dangling-escape.md');
    await fs.mkdir(path.dirname(danglingRulePath), { recursive: true });
    await fs.symlink(outsideWriteTarget, danglingRulePath);
    const badDanglingWrite = await fetch(`${baseUrl}/api/rules/save`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        filePath: danglingRulePath,
        projectDir,
        kind: 'rule',
        trigger: 'always_on',
        body: '# Should not write outside',
      }),
    });
    assert.equal(badDanglingWrite.status, 400);
    await assert.rejects(() => fs.access(outsideWriteTarget));

    // 14. Milestone v1.1e-1: Local MCP Config APIs (/api/mcp/add, toggle-tool, toggle-server) & security checks
    const mcpCacheDir = path.join(geminiDir, 'antigravity', 'mcp', 'my-remote');
    await fs.mkdir(mcpCacheDir, { recursive: true });
    await fs.writeFile(
      path.join(mcpCacheDir, 'tool_one.json'),
      JSON.stringify({ name: 'tool_one', description: 'First remote tool', parameters: { type: 'object' } })
    );
    await fs.writeFile(
      path.join(mcpCacheDir, 'tool_two.json'),
      JSON.stringify({ name: 'tool_two', description: 'Second remote tool', parameters: { type: 'object' } })
    );

    const addGlobalMcp = await fetch(`${baseUrl}/api/mcp/add`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        scope: 'global',
        serverId: 'my-remote',
        transport: 'http',
        serverUrl: 'https://mcp.example.com/http',
      }),
    });
    assert.equal(addGlobalMcp.status, 200);
    const addGlobalBody = await addGlobalMcp.json();
    assert.equal(addGlobalBody.ok, true);

    // Project MCP add into project where .agents/mcp_config.json doesn't exist yet (and verify .agents works cleanly)
    const freshProj = path.join(root, 'fresh-mcp-proj');
    await fs.mkdir(freshProj, { recursive: true });
    await fetch(`${baseUrl}/api/projects`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ path: freshProj, name: 'fresh-mcp-proj' }),
    });
    const addProjMcp = await fetch(`${baseUrl}/api/mcp/add`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        scope: 'project',
        projectDir: freshProj,
        serverId: 'local-tool',
        transport: 'stdio',
        command: 'node',
        args: ['local-mcp.mjs'],
      }),
    });
    assert.equal(addProjMcp.status, 200);

    const scanMcp1 = await (await fetch(`${baseUrl}/api/scan?projectDir=${encodeURIComponent(freshProj)}`)).json();
    const globalSrv = scanMcp1.globalMcpServers.find((m) => m.id === 'my-remote');
    const projSrv = scanMcp1.projectMcpServers.find((m) => m.id === 'local-tool');
    assert.ok(globalSrv && projSrv);
    assert.equal(globalSrv.totalToolCount, 2);
    assert.equal(projSrv.transport, 'stdio');
    const initialMcpTokens = scanMcp1.health.customizationsBudget.breakdown.mcp.tokens;
    assert.ok(initialMcpTokens > 0);

    // Toggle individual tool off -> reduces MCP token budget
    const togToolRes = await fetch(`${baseUrl}/api/mcp/toggle-tool`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        scope: 'global',
        serverId: 'my-remote',
        toolName: 'tool_one',
        disabled: true,
      }),
    });
    assert.equal(togToolRes.status, 200);
    const scanMcp2 = await (await fetch(`${baseUrl}/api/scan?projectDir=${encodeURIComponent(freshProj)}`)).json();
    const afterToolTokens = scanMcp2.health.customizationsBudget.breakdown.mcp.tokens;
    assert.ok(afterToolTokens < initialMcpTokens);

    // Toggle server off -> drops server contribution completely
    const togSrvRes = await fetch(`${baseUrl}/api/mcp/toggle-server`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        scope: 'project',
        projectDir: freshProj,
        serverId: 'local-tool',
        disabled: true,
      }),
    });
    assert.equal(togSrvRes.status, 200);
    const scanMcp3 = await (await fetch(`${baseUrl}/api/scan?projectDir=${encodeURIComponent(freshProj)}`)).json();
    assert.ok(scanMcp3.health.customizationsBudget.breakdown.mcp.tokens < afterToolTokens);
    assert.equal(scanMcp3.projectMcpServers.find((m) => m.id === 'local-tool')?.disabled, true);

    // Reject legacy httpUrl, SSE, plugin read-only scope, untrusted projectDir, and dangling symlink escape
    const badHttpUrl = await fetch(`${baseUrl}/api/mcp/add`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ scope: 'global', rawJson: JSON.stringify({ bad: { httpUrl: 'https://x.test' } }) }),
    });
    assert.equal(badHttpUrl.status, 400);
    assert.match((await badHttpUrl.json()).error, /serverUrl/i);

    const badSse = await fetch(`${baseUrl}/api/mcp/add`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ scope: 'global', rawJson: JSON.stringify({ bad: { type: 'sse', serverUrl: 'https://x.test' } }) }),
    });
    assert.equal(badSse.status, 400);

    // Structured POST requests for legacy httpUrl and type: 'sse' must also reject with 400 plain-English errors
    const badStructuredHttpUrl = await fetch(`${baseUrl}/api/mcp/add`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ scope: 'global', serverId: 'legacy-http', httpUrl: 'https://example.com/mcp' }),
    });
    assert.equal(badStructuredHttpUrl.status, 400);
    assert.match((await badStructuredHttpUrl.json()).error, /serverUrl/i);

    const badStructuredSse = await fetch(`${baseUrl}/api/mcp/add`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        scope: 'global',
        serverId: 'legacy-sse',
        type: 'sse',
        serverUrl: 'https://example.com/mcp',
      }),
    });
    assert.equal(badStructuredSse.status, 400);
    assert.match((await badStructuredSse.json()).error, /Streamable HTTP/i);

    // Non-object JSON bodies ('null', '[]', '"str"') must return 400 plain-English error without TypeError jargon
    for (const nonObjectBody of ['null', '[]', '"str"']) {
      const badBodyRes = await fetch(`${baseUrl}/api/mcp/add`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: nonObjectBody,
      });
      assert.equal(badBodyRes.status, 400);
      const badBodyJson = await badBodyRes.json();
      assert.match(badBodyJson.error, /JSON object/i);
      assert.doesNotMatch(badBodyJson.error, /TypeError/i);
    }

    // Structured form payloads with null/empty optional fields succeed cleanly, and mixed stdio+serverUrl rejects with 400
    const addWithEmptyFields = await fetch(`${baseUrl}/api/mcp/add`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        scope: 'global',
        serverId: 'clean-form-srv',
        transport: 'http',
        serverUrl: 'https://clean-form.example.com/mcp',
        httpUrl: '',
        type: null,
        rawJson: null,
      }),
    });
    assert.equal(addWithEmptyFields.status, 200);

    const mixedStdioHttp = await fetch(`${baseUrl}/api/mcp/add`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        scope: 'global',
        serverId: 'mixed-srv',
        transport: 'stdio',
        command: 'npx',
        serverUrl: 'https://mixed.example.com/mcp',
      }),
    });
    assert.equal(mixedStdioHttp.status, 400);
    assert.match((await mixedStdioHttp.json()).error, /not both/i);

    // `enabled` boolean alias works on both /api/mcp/toggle-server and /api/mcp/toggle-tool
    const toggleSrvByEnabled = await fetch(`${baseUrl}/api/mcp/toggle-server`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ scope: 'global', serverId: 'clean-form-srv', enabled: false }),
    });
    assert.equal(toggleSrvByEnabled.status, 200);
    assert.equal((await toggleSrvByEnabled.json()).disabled, true);

    const toggleToolByEnabled = await fetch(`${baseUrl}/api/mcp/toggle-tool`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        scope: 'global',
        serverId: 'clean-form-srv',
        toolName: 'ping',
        enabled: false,
      }),
    });
    assert.equal(toggleToolByEnabled.status, 200);
    assert.equal((await toggleToolByEnabled.json()).disabled, true);

    // Fix Round 3 HTTP checks: stdio with httpUrl: '', http with empty url & httpUrl: '', and mismatched transport/field
    const stdioWithEmptyHttpUrl = await fetch(`${baseUrl}/api/mcp/add`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        scope: 'global',
        serverId: 'srv-stdio-clean',
        transport: 'stdio',
        command: 'node',
        args: ['srv.mjs'],
        httpUrl: '',
      }),
    });
    assert.equal(stdioWithEmptyHttpUrl.status, 200);

    const mismatchedHttpCmd = await fetch(`${baseUrl}/api/mcp/add`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        scope: 'global',
        serverId: 'srv-http-cmd',
        transport: 'http',
        command: 'npx',
      }),
    });
    assert.equal(mismatchedHttpCmd.status, 400);
    assert.match((await mismatchedHttpCmd.json()).error, /Server URL instead of a local command/i);

    const badPluginScope = await fetch(`${baseUrl}/api/mcp/toggle-server`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ scope: 'plugin', serverId: 'x', disabled: true }),
    });
    assert.equal(badPluginScope.status, 400);

    const badUntrustedProjMcp = await fetch(`${baseUrl}/api/mcp/add`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        scope: 'project',
        projectDir: path.join(root, 'not-a-trusted-project'),
        serverId: 'evil',
        transport: 'http',
        serverUrl: 'https://x.test',
      }),
    });
    assert.equal(badUntrustedProjMcp.status, 400);

    const symlinkEscapeProj = path.join(root, 'symlink-mcp-proj');
    const outsideMcpFile = path.join(root, 'outside-mcp.json');
    await fs.mkdir(path.join(symlinkEscapeProj, '.agents'), { recursive: true });
    await fs.symlink(outsideMcpFile, path.join(symlinkEscapeProj, '.agents', 'mcp_config.json'));
    await fetch(`${baseUrl}/api/projects`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ path: symlinkEscapeProj, name: 'symlink-mcp-proj' }),
    });
    const badDanglingMcp = await fetch(`${baseUrl}/api/mcp/add`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        scope: 'project',
        projectDir: symlinkEscapeProj,
        serverId: 'escape',
        transport: 'http',
        serverUrl: 'https://x.test',
      }),
    });
    assert.equal(badDanglingMcp.status, 400);
    await assert.rejects(() => fs.access(outsideMcpFile));
  } finally {
    await srv.stop();
    await fs.rm(root, { recursive: true, force: true });
  }
});

test('HTTP server expands ~/ paths cleanly on /api/rules/read and /api/rules/save', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'agy-tilde-srv-'));
  const prevHome = process.env.HOME;
  process.env.HOME = root;
  const geminiDir = path.join(root, '.gemini');
  const projectDir = path.join(root, 'proj');
  await fs.mkdir(path.join(geminiDir, 'config', 'rules'), { recursive: true });
  await fs.mkdir(projectDir, { recursive: true });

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
    const tildePath = '~/.gemini/config/rules/tilde-rule.md';
    const saveRes = await fetch(`${baseUrl}/api/rules/save`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        filePath: tildePath,
        projectDir,
        kind: 'rule',
        trigger: 'always_on',
        description: 'Tilde path rule',
        body: '# Tilde Rule\nWorks cleanly.',
      }),
    });
    assert.equal(saveRes.status, 200);
    const saved = await saveRes.json();
    assert.equal(saved.filePath, path.join(geminiDir, 'config', 'rules', 'tilde-rule.md'));

    const readRes = await fetch(
      `${baseUrl}/api/rules/read?path=${encodeURIComponent(tildePath)}&projectDir=${encodeURIComponent(projectDir)}`
    );
    assert.equal(readRes.status, 200);
    const doc = await readRes.json();
    assert.match(doc.body, /Works cleanly/);

    // Static web UI checks for Pass 2 nav tabs, MCP filter pill & component serving
    const indexRes = await fetch(`${baseUrl}/`);
    assert.equal(indexRes.status, 200);
    const indexHtml = await indexRes.text();
    assert.match(indexHtml, /data-view="manage"[^>]*>Manage<\/button>/);
    assert.match(indexHtml, /data-view="health"[^>]*>Health<\/button>/);
    assert.match(indexHtml, /data-view="setup"[^>]*>Setup<\/button>/);
    assert.match(indexHtml, /data-view="utilities"[^>]*>Utilities<\/button>/);
    assert.match(indexHtml, /data-filter-type="mcp"[^>]*>MCPs<\/button>/);

    const mcpViewRes = await fetch(`${baseUrl}/components/mcp-view.js`);
    assert.equal(mcpViewRes.status, 200);
    assert.match(mcpViewRes.headers.get('content-type') || '', /javascript/);
    const mcpViewJs = await mcpViewRes.text();
    assert.match(mcpViewJs, /export function renderMcpView/);
    assert.match(mcpViewJs, /export function wireMcpViewHandlers/);

    const appJsRes = await fetch(`${baseUrl}/app.js`);
    assert.equal(appJsRes.status, 200);
    const appJs = await appJsRes.text();
    assert.match(appJs, /\.\/components\/mcp-view\.js/);

    // Milestone v1.2a: Static UI checks for Top Bar, + Install modal, and Settings Hub
    assert.match(indexHtml, /id="openInstallModalBtn"/);
    assert.match(indexHtml, /id="envBadge"/);
    assert.match(indexHtml, /id="settingsTrashBtn"/);
    assert.match(indexHtml, /id="openSelfUninstallBtn"/);
    assert.doesNotMatch(indexHtml, /id="themeToggle"/);
    assert.doesNotMatch(indexHtml, /id="trashToggleBtn"/);

    const installModalRes = await fetch(`${baseUrl}/components/install-modal.js`);
    assert.equal(installModalRes.status, 200);
    assert.match(installModalRes.headers.get('content-type') || '', /javascript/);
    assert.match(await installModalRes.text(), /export function initInstallModal/);
  } finally {
    await srv.stop();
    if (prevHome === undefined) delete process.env.HOME;
    else process.env.HOME = prevHome;
    await fs.rm(root, { recursive: true, force: true });
  }
});

test('HTTP server exposes environment metadata, normalizes WSL/Windows paths, and enforces self-uninstall guardrails', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'agy-v12a-srv-'));
  const geminiDir = path.join(root, '.gemini');
  const projectDir = path.join(root, 'proj');
  const trashDir = path.join(root, 'Trash');
  const sidecarDir = path.join(geminiDir, 'config', 'sidecars', 'kt08-skills-manager');
  const skillDir = path.join(geminiDir, 'config', 'skills', 'keep-me');
  await fs.mkdir(sidecarDir, { recursive: true });
  await fs.mkdir(skillDir, { recursive: true });
  await fs.mkdir(projectDir, { recursive: true });
  await fs.writeFile(path.join(sidecarDir, 'sidecar.json'), JSON.stringify({ display_name: 'Skills Manager' }));
  await fs.writeFile(path.join(skillDir, 'SKILL.md'), '---\nname: keep-me\ndescription: User skill\n---\n');

  const srv = createAppServer({
    geminiDir,
    defaultProjectDir: projectDir,
    dataDir: path.join(root, 'data'),
    trashDir,
    port: 0,
    environment: {
      kind: 'ubuntu-wsl',
      label: 'Ubuntu WSL',
      badgeTone: 'ok',
      distro: 'Ubuntu-24.04',
      pathHint: 'Supports Linux and Windows paths.',
    },
  });

  await srv.start();
  try {
    const baseUrl = `http://127.0.0.1:${srv.port}`;

    // 1. /api/scan returns environment metadata
    const scan = await (await fetch(`${baseUrl}/api/scan`)).json();
    assert.equal(scan.environment?.kind, 'ubuntu-wsl');
    assert.equal(scan.environment?.label, 'Ubuntu WSL');
    assert.equal(scan.environment?.badgeTone, 'ok');
    assert.ok(scan.environment?.pathHint);

    // 2. Windows path pasted on Ubuntu WSL normalizes to /mnt/c/... with plain-English 400 (not ENOENT)
    const missingWinPath = await fetch(`${baseUrl}/api/projects`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ path: 'C:\\Users\\NoSuchUser\\DemoApp' }),
    });
    assert.equal(missingWinPath.status, 400);
    const missingWinJson = await missingWinPath.json();
    assert.match(missingWinJson.error, /\/mnt\/c\/Users\/NoSuchUser\/DemoApp/);
    assert.doesNotMatch(missingWinJson.error, /ENOENT/);

    const badPathsRes = await fetch(`${baseUrl}/api/paths`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ projectDir: 'C:\\Users\\NoSuchUser\\BadProj' }),
    });
    assert.equal(badPathsRes.status, 400);
    assert.match((await badPathsRes.json()).error, /\/mnt\/c\/Users\/NoSuchUser\/BadProj/);

    // 3. Self-uninstall rejects missing/invalid confirmation
    for (const badBody of [
      {},
      { confirmed: false, confirmText: 'UNINSTALL' },
      { confirmed: true, confirmText: 'uninstall' },
      { confirmed: true, confirmText: 'DELETE' },
    ]) {
      const badUninstall = await fetch(`${baseUrl}/api/self-uninstall`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(badBody),
      });
      assert.equal(badUninstall.status, 400);
      assert.match((await badUninstall.json()).error, /UNINSTALL/);
    }
    await assert.doesNotReject(() => fs.access(path.join(sidecarDir, 'sidecar.json')));

    // 4. Valid self-uninstall moves only sidecar registration to Trash, leaving user skills intact
    const goodUninstall = await fetch(`${baseUrl}/api/self-uninstall`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ confirmed: true, confirmText: 'UNINSTALL' }),
    });
    assert.equal(goodUninstall.status, 200);
    const goodJson = await goodUninstall.json();
    assert.equal(goodJson.ok, true);
    assert.equal(goodJson.alreadyRemoved, false);
    await assert.rejects(() => fs.access(sidecarDir));
    await assert.doesNotReject(() => fs.access(path.join(skillDir, 'SKILL.md')));

    const trash = await (await fetch(`${baseUrl}/api/trash`)).json();
    assert.ok(trash.items.some((t) => t.kind === 'sidecar'));

    // 5. Repeating self-uninstall when already removed returns ok + alreadyRemoved: true
    const secondUninstall = await fetch(`${baseUrl}/api/self-uninstall`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ confirmed: true, confirmText: 'UNINSTALL' }),
    });
    assert.equal(secondUninstall.status, 200);
    const secondJson = await secondUninstall.json();
    assert.equal(secondJson.ok, true);
    assert.equal(secondJson.alreadyRemoved, true);
  } finally {
    await srv.stop();
    await fs.rm(root, { recursive: true, force: true });
  }
});

test('HTTP server handles Milestone v1.2b project bulk toggles and per-project hidden items', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'agy-v12b-t4-'));
  const geminiDir = path.join(root, '.gemini');
  const projectDir = path.join(root, 'proj');
  const trashDir = path.join(root, 'Trash');
  await fs.mkdir(path.join(geminiDir, 'config', 'plugins', 'demo-pack', 'skills', 'sub-a'), { recursive: true });
  await fs.mkdir(path.join(projectDir, '.agents', 'skills', 'local-one'), { recursive: true });
  await fs.writeFile(
    path.join(geminiDir, 'config', 'plugins', 'demo-pack', 'plugin.json'),
    JSON.stringify({ name: 'Demo Pack' })
  );
  await fs.writeFile(
    path.join(geminiDir, 'config', 'plugins', 'demo-pack', 'skills', 'sub-a', 'SKILL.md'),
    '---\nname: sub-a\ndescription: Sub skill\n---\n'
  );
  await fs.writeFile(
    path.join(projectDir, '.agents', 'skills', 'local-one', 'SKILL.md'),
    '---\nname: local-one\ndescription: Local skill\n---\n'
  );

  const srv = createAppServer({
    geminiDir,
    defaultProjectDir: projectDir,
    dataDir: path.join(root, 'data'),
    trashDir,
    port: 0,
  });

  await srv.start();
  try {
    const baseUrl = `http://127.0.0.1:${srv.port}`;

    // Reject untrusted projectDir on bulk toggle
    const badBulk = await fetch(`${baseUrl}/api/toggle/project-skills-bulk`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        projectDir: path.join(root, 'untrusted-proj'),
        skills: ['local-one'],
        enabled: false,
      }),
    });
    assert.equal(badBulk.status, 400);

    // Bulk disable standalone + plugin sub-skill
    const bulkOff = await fetch(`${baseUrl}/api/toggle/project-skills-bulk`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        projectDir,
        skills: ['local-one'],
        pluginSkills: [{ pluginId: 'demo-pack', skillId: 'sub-a' }],
        enabled: false,
      }),
    });
    assert.equal(bulkOff.status, 200);

    const scanOff = await (await fetch(`${baseUrl}/api/scan?projectDir=${encodeURIComponent(projectDir)}`)).json();
    assert.equal(scanOff.projectSkills.find((s) => s.id === 'local-one')?.enabled, false);
    assert.equal(
      scanOff.plugins.find((p) => p.id === 'demo-pack')?.skills.find((s) => s.id === 'sub-a')?.excludedInProject,
      true
    );

    // Bulk enable again
    const bulkOn = await fetch(`${baseUrl}/api/toggle/project-skills-bulk`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        projectDir,
        skills: ['local-one'],
        pluginSkills: [{ pluginId: 'demo-pack', skillId: 'sub-a' }],
        enabled: true,
      }),
    });
    assert.equal(bulkOn.status, 200);

    // Hide & Unhide per project
    const hideRes = await (
      await fetch(`${baseUrl}/api/hidden`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          projectDir,
          watchKey: 'plugin:demo-pack',
          hidden: true,
        }),
      })
    ).json();
    assert.equal(hideRes.ok, true);
    assert.deepEqual(hideRes.hiddenKeys, ['plugin:demo-pack']);

    const scanHidden = await (await fetch(`${baseUrl}/api/scan?projectDir=${encodeURIComponent(projectDir)}`)).json();
    assert.deepEqual(scanHidden.hiddenKeys, ['plugin:demo-pack']);

    const unhideRes = await (
      await fetch(`${baseUrl}/api/hidden`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          projectDir,
          watchKey: 'plugin:demo-pack',
          hidden: false,
        }),
      })
    ).json();
    assert.equal(unhideRes.ok, true);
    assert.deepEqual(unhideRes.hiddenKeys, []);

    // Tags CRUD + assign + scan enrichment
    const tagCreate = await (
      await fetch(`${baseUrl}/api/tags`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: 'Testing & QA', color: 'emerald' }),
      })
    ).json();
    assert.equal(tagCreate.ok, true);
    const tagId = tagCreate.tag.id;

    const tagAssign = await (
      await fetch(`${baseUrl}/api/tags/assign`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ watchKey: 'plugin:demo-pack', tagId, assigned: true }),
      })
    ).json();
    assert.equal(tagAssign.ok, true);

    const scanTagged = await (await fetch(`${baseUrl}/api/scan?projectDir=${encodeURIComponent(projectDir)}`)).json();
    assert.ok(scanTagged.plugins.find((p) => p.id === 'demo-pack')?.tags.includes(tagId));

    // Presets capture + apply + delete
    const presetSave = await (
      await fetch(`${baseUrl}/api/presets`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: 'Baseline Project', scope: 'project', projectDir }),
      })
    ).json();
    assert.equal(presetSave.ok, true);

    const presetApply = await (
      await fetch(`${baseUrl}/api/presets/apply`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ presetId: presetSave.preset.id, projectDir }),
      })
    ).json();
    assert.equal(presetApply.ok, true);

    const presetDel = await (
      await fetch(`${baseUrl}/api/presets?id=${encodeURIComponent(presetSave.preset.id)}`, { method: 'DELETE' })
    ).json();
    assert.equal(presetDel.ok, true);

    const tagDel = await (
      await fetch(`${baseUrl}/api/tags?id=${encodeURIComponent(tagId)}`, { method: 'DELETE' })
    ).json();
    assert.equal(tagDel.ok, true);

    // /api/readme supports SKILL.md inside managed folders
    const skillDocPath = scanTagged.projectSkills.find((s) => s.id === 'local-one')?.docPath;
    assert.ok(skillDocPath && skillDocPath.endsWith('SKILL.md'));
    const skillDocRes = await fetch(
      `${baseUrl}/api/readme?path=${encodeURIComponent(skillDocPath)}&projectDir=${encodeURIComponent(projectDir)}`
    );
    assert.equal(skillDocRes.status, 200);
    assert.match((await skillDocRes.json()).content, /local-one/);

    // New v1.2b frontend modules served cleanly
    for (const asset of ['/components/docs-drawer.js', '/components/manage-search.js']) {
      const r = await fetch(`${baseUrl}${asset}`);
      assert.equal(r.status, 200);
      assert.match(r.headers.get('content-type') || '', /javascript/);
    }
  } finally {
    await srv.stop();
    await fs.rm(root, { recursive: true, force: true });
  }
});
