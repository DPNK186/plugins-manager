import fs from 'node:fs/promises';
import path from 'node:path';
import { deleteActivityHistory, getHistoryFilePath, queryActivityHistory } from '../activity-history.mjs';
import { classifyFunctionGroup, classifyPublisherTier, matchGoalToItems, recommendSkillsForProject } from '../analyzer.mjs';
import { scanCrossProjectCatalog } from '../cross-project.mjs';
import { analyzePlacementAdvice, detectStaleConfigs } from '../dashboard-advisor.mjs';
import { detectConflictsAndDuplicates } from '../duplicates.mjs';
import { describePathMismatch, detectEnvironment } from '../environment.mjs';
import { analyzeHealth } from '../health.mjs';
import { ts } from '../i18n-server.mjs';
import { discoverProjects, scanEnvironment, scanProjectCustomizations } from '../scanner.mjs';
import {
  inspectPluginIdeUiStatus,
  isProtectedSelfPlugin,
  resolvePluginProjectOnlyExemption,
  resolveProtectedSelfIds,
} from '../self-protection.mjs';
import { detectCurrentWorkspace } from '../workspace-detect.mjs';
import {
  collectWatchKeys,
  getRequestLang,
  isInsideRealManagedRoots,
  pathsEqual,
  readJsonBody,
  resolveTrustedProjectDir,
  resolveUserPath,
  saveCustomProject,
  sendJson,
  sortPinnedFirst,
} from './shared.mjs';

export async function buildEnrichedScan(ctx, runtimePaths, requestedProjectDir, lang = 'en') {
  const {
    options,
    envInfo,
    recommendedDefaults,
    pinsStore,
    learnedStore,
    prefsStore,
    githubService,
    linkedReposStore,
    tagsStore,
    presetsStore,
    watcherTracker,
  } = ctx;
  const projectDir = requestedProjectDir || runtimePaths.defaultProjectDir;
  const protectedSelf = await resolveProtectedSelfIds({
    appRoot: runtimePaths.appRoot,
    pluginsDir: runtimePaths.pluginsDir,
    sidecarDir: runtimePaths.sidecarDir,
  });

  const [result, pinnedList, learnedList, preferences, githubCache, linkedRepos, tagsData, presetsList] =
    await Promise.all([
      scanEnvironment({
        ...options,
        environment: envInfo,
        geminiDir: runtimePaths.geminiDir,
        dataDir: runtimePaths.dataDir,
        defaultProjectDir: runtimePaths.defaultProjectDir,
        projectDir,
        lang,
      }),
      pinsStore.list(),
      learnedStore.list(),
      prefsStore.get(),
      githubService.readCache(),
      linkedReposStore.getAll(),
      tagsStore.getAll(),
      presetsStore.list(),
    ]);

  const enrichItemMeta = (item, watchKey) => {
    const baseGithub = linkedRepos[watchKey] || item.github;
    let github = null;
    let summarySource = item.summarySource;
    let autoInfo = item.autoInfo;
    if (baseGithub) {
      const slug = `${baseGithub.owner}/${baseGithub.repo}`;
      const cached = githubCache.repos?.[slug];
      github = {
        ...baseGithub,
        stars: cached?.stars ?? null,
        description: cached?.description || null,
        fetchedAt: cached?.fetchedAt ?? null,
      };
      if (summarySource === 'missing' && cached?.description) {
        summarySource = 'auto';
        autoInfo = cached.description;
      }
    }
    const enriched = {
      ...item,
      watchKey,
      github,
      summarySource,
      autoInfo,
      tags: tagsData.assignments?.[watchKey] || [],
    };
    return {
      ...enriched,
      functionGroup: classifyFunctionGroup(enriched, lang),
      publisherTier: classifyPublisherTier(enriched, lang),
    };
  };

  const keys = collectWatchKeys(result);
  const newKeys = await watcherTracker.evaluate(keys);
  const pinnedSet = new Set(pinnedList);
  const learnedSet = new Set(learnedList);

  const exemptionOverrides = preferences.projectOnlyExemptions || {};
  result.plugins = sortPinnedFirst(
    await Promise.all(
      result.plugins.map(async (p) => {
        const watchKey =
          p.scope === 'project'
            ? `plugin:project:${result.activePaths.activeProjectDir}:${p.id}`
            : `plugin:${p.id}`;
        const enriched = enrichItemMeta(p, watchKey);
        const isProtectedSelf = p.scope !== 'project' && isProtectedSelfPlugin(p.id, protectedSelf);
        const ideUiStatus =
          p.scope !== 'project'
            ? await inspectPluginIdeUiStatus(p.path, p.id)
            : { isIdeUiPlugin: false };
        const exemption =
          p.scope !== 'project'
            ? resolvePluginProjectOnlyExemption({
                pluginId: p.id,
                isProtectedSelf,
                isIdeUiPlugin: ideUiStatus.isIdeUiPlugin,
                overrides: exemptionOverrides,
              })
            : { exempt: false, reason: 'none' };
        return {
          ...enriched,
          isProtectedSelf,
          isIdeUiPlugin: p.scope !== 'project' && ideUiStatus.isIdeUiPlugin,
          keepActiveInProjectOnly: p.scope !== 'project' && exemption.exempt,
          projectOnlyExemptionReason: p.scope !== 'project' ? exemption.reason : 'none',
          isNew: newKeys.has(watchKey),
          isPinned: pinnedSet.has(watchKey),
          isLearned: learnedSet.has(watchKey),
          skills: p.skills.map((s) => {
            const learnKey =
              p.scope === 'project'
                ? `plugin-skill:project:${result.activePaths.activeProjectDir}:${p.id}:${s.id}`
                : `plugin-skill:${p.id}:${s.id}`;
            return {
              ...s,
              learnKey,
              isLearned: learnedSet.has(learnKey),
              functionGroup: classifyFunctionGroup(s, lang),
            };
          }),
        };
      })
    )
  );

  result.globalSkills = sortPinnedFirst(
    result.globalSkills.map((s) => {
      const watchKey = `skill:global:${s.id}`;
      const enriched = enrichItemMeta(s, watchKey);
      return {
        ...enriched,
        learnKey: watchKey,
        isNew: newKeys.has(watchKey),
        isPinned: pinnedSet.has(watchKey),
        isLearned: learnedSet.has(watchKey),
      };
    })
  );

  result.projectSkills = sortPinnedFirst(
    result.projectSkills.map((s) => {
      const watchKey = `skill:project:${result.activePaths.activeProjectDir}:${s.id}`;
      const enriched = enrichItemMeta(s, watchKey);
      return {
        ...enriched,
        learnKey: watchKey,
        isNew: newKeys.has(watchKey),
        isPinned: pinnedSet.has(watchKey),
        isLearned: learnedSet.has(watchKey),
      };
    })
  );

  result.activePaths = {
    ...result.activePaths,
    recommendedGeminiDir: recommendedDefaults.geminiDir,
    recommendedProjectDir: recommendedDefaults.defaultProjectDir,
  };
  result.newCount = newKeys.size;
  result.preferences = preferences;
  result.hiddenKeys = Array.isArray(preferences.hiddenByProject?.[result.activePaths.activeProjectDir])
    ? preferences.hiddenByProject[result.activePaths.activeProjectDir]
    : [];
  result.learnedCount = learnedSet.size;
  result.tags = tagsData.tags;
  result.tagAssignments = tagsData.assignments;
  result.presets = presetsList;
  result.githubCacheUpdatedAt = githubCache.updatedAt;

  const ignoredDupIds = new Set((preferences.ignoredDuplicates || []).map((d) => (typeof d === 'string' ? d : d.id)));
  const { duplicates: allDuplicates, conflicts } = detectConflictsAndDuplicates(result, { lang });
  result.allDuplicatesCount = allDuplicates.length;
  result.duplicates = allDuplicates.filter((d) => !ignoredDupIds.has(d.id));
  result.ignoredDuplicates = preferences.ignoredDuplicates || [];
  result.ignoredMissingRepos = preferences.ignoredMissingRepos || [];
  result.conflicts = conflicts;
  result.health = analyzeHealth(result, conflicts, { lang });
  result.placementAdvice = analyzePlacementAdvice(result, { lang });
  result.staleConfigs = detectStaleConfigs(result, {
    reviewedMap: preferences.reviewedStale || {},
    lang,
  });
  const savedProjectType = preferences.projectTypeByProject?.[result.activePaths.activeProjectDir] || null;
  result.projectRecommendations = await recommendSkillsForProject({
    projectDir: result.activePaths.activeProjectDir,
    scanResult: result,
    projectType: savedProjectType,
    lang,
  });
  return result;
}

export async function handleScanRoutes(req, res, url, paths, ctx) {
  const {
    options,
    envInfo,
    isSidecar,
    prefsStore,
    getChangeSeq,
    getRuntimePaths,
    broadcastChange,
    restartFolderWatcher,
    buildEnrichedScan: runEnrichedScan,
  } = ctx;
  const lang = await getRequestLang(ctx, req, url);

  if (req.method === 'GET' && (url.pathname === '/api/health' || url.pathname === '/api/env')) {
    const localizedEnv = lang === 'en' ? envInfo : detectEnvironment({ lang });
    return sendJson(res, 200, {
      ok: true,
      mode: isSidecar ? 'sidecar' : 'local-preview',
      environment: localizedEnv,
      geminiDir: paths.geminiDir,
      defaultProjectDir: paths.defaultProjectDir,
      nodeVersion: process.version,
    });
  }

  if (req.method === 'GET' && url.pathname === '/api/change-seq') {
    return sendJson(res, 200, { ok: true, seq: getChangeSeq() });
  }

  if (req.method === 'GET' && url.pathname === '/api/projects') {
    const projects = await discoverProjects({
      projectsRegistryDir: paths.projectsRegistryDir,
      customProjectsFile: paths.customProjectsFile,
      fallbackProjectDir: paths.defaultProjectDir,
    });
    return sendJson(res, 200, { projects, defaultProjectDir: paths.defaultProjectDir });
  }

  if (req.method === 'POST' && url.pathname === '/api/projects') {
    const body = await readJsonBody(req, undefined, lang);
    const saved = await saveCustomProject(paths.customProjectsFile, body?.path || '', body?.name, envInfo, { lang });
    if (!saved.ok) return sendJson(res, saved.status, { error: saved.error });
    const projects = await discoverProjects({
      projectsRegistryDir: paths.projectsRegistryDir,
      customProjectsFile: paths.customProjectsFile,
      fallbackProjectDir: paths.defaultProjectDir,
    });
    return sendJson(res, 200, { ok: true, addedPath: saved.path, projects });
  }

  if (req.method === 'GET' && url.pathname === '/api/workspace/current') {
    const headerWs = typeof req.headers['x-antigravity-workspace'] === 'string'
      ? req.headers['x-antigravity-workspace'].trim()
      : '';
    const hostWorkspaceUris = [
      ...url.searchParams.getAll('workspaceUri'),
      ...url.searchParams.getAll('workspace'),
      ...(headerWs ? [headerWs] : []),
    ].filter(Boolean);
    const conversationId = url.searchParams.get('conversationId') || '';
    const detected = await detectCurrentWorkspace({
      hostWorkspaceUris,
      conversationId,
      env: process.env,
      cwd: options.cwd ?? process.cwd(),
      geminiDir: paths.geminiDir,
      projectsRegistryDir: paths.projectsRegistryDir,
      appRoot: paths.appRoot,
      defaultProjectDir: paths.defaultProjectDir,
      envInfo,
    });
    let projects = await discoverProjects({
      projectsRegistryDir: paths.projectsRegistryDir,
      customProjectsFile: paths.customProjectsFile,
      fallbackProjectDir: paths.defaultProjectDir,
    });
    let autoAdded = false;
    if (
      detected.detected &&
      detected.path &&
      !projects.some((p) => pathsEqual(p.path, detected.path, envInfo))
    ) {
      const saved = await saveCustomProject(paths.customProjectsFile, detected.path, detected.name, envInfo, { lang });
      if (saved.ok) {
        autoAdded = true;
        projects = await discoverProjects({
          projectsRegistryDir: paths.projectsRegistryDir,
          customProjectsFile: paths.customProjectsFile,
          fallbackProjectDir: paths.defaultProjectDir,
        });
      }
    }
    return sendJson(res, 200, { ok: true, workspace: { ...detected, autoAdded }, projects });
  }

  if (req.method === 'GET' && url.pathname === '/api/scan') {
    const rawProjectDir = url.searchParams.get('projectDir');
    const normalizedProjectDir = rawProjectDir ? resolveUserPath(rawProjectDir, envInfo) : null;
    const result = await runEnrichedScan(paths, normalizedProjectDir, lang);
    return sendJson(res, 200, result);
  }

  if (req.method === 'GET' && url.pathname === '/api/projects/browse') {
    const rawProjectDir = url.searchParams.get('projectDir');
    if (!rawProjectDir || !rawProjectDir.trim()) {
      return sendJson(res, 400, { error: ts(lang, 'server.errors.chooseProjectInspect') });
    }
    const targetDir = resolveUserPath(rawProjectDir, envInfo);
    const projects = await discoverProjects({
      projectsRegistryDir: paths.projectsRegistryDir,
      customProjectsFile: paths.customProjectsFile,
      fallbackProjectDir: paths.defaultProjectDir,
    });
    const allowed = Boolean(targetDir) && projects.some((p) => pathsEqual(p.path, targetDir, envInfo));
    if (!allowed) {
      return sendJson(res, 400, { error: ts(lang, 'server.errors.chooseFromList') });
    }
    const out = await scanProjectCustomizations(targetDir, { ...options, lang });
    return sendJson(res, 200, out);
  }

  if (req.method === 'GET' && url.pathname === '/api/projects/cross-catalog') {
    const rawProjectDir = url.searchParams.get('projectDir');
    const activeProjectDir = rawProjectDir
      ? resolveUserPath(rawProjectDir, envInfo) || paths.defaultProjectDir
      : paths.defaultProjectDir;
    const [projects, envScan] = await Promise.all([
      discoverProjects({
        projectsRegistryDir: paths.projectsRegistryDir,
        customProjectsFile: paths.customProjectsFile,
        fallbackProjectDir: paths.defaultProjectDir,
      }),
      scanEnvironment({
        ...options,
        geminiDir: paths.geminiDir,
        dataDir: paths.dataDir,
        defaultProjectDir: paths.defaultProjectDir,
        projectDir: activeProjectDir,
        lang,
      }),
    ]);
    const catalog = await scanCrossProjectCatalog({
      projects,
      activeProjectDir: envScan.activePaths?.activeProjectDir || activeProjectDir,
      globalSkills: envScan.globalSkills || [],
      globalPlugins: (envScan.plugins || []).filter((p) => p.scope !== 'project'),
      projectSkills: envScan.projectSkills || [],
      projectPlugins: (envScan.plugins || []).filter((p) => p.scope === 'project'),
      options: { ...options, agentsReposDir: paths.agentsReposDir, lang },
    });
    return sendJson(res, 200, catalog);
  }

  if (req.method === 'GET' && url.pathname === '/api/history') {
    const historyFile = getHistoryFilePath(paths.dataDir);
    const action = url.searchParams.get('action') || 'all';
    const kind = url.searchParams.get('kind') || 'all';
    const q = url.searchParams.get('q') || '';
    const limit = Number(url.searchParams.get('limit')) || 150;
    const result = await queryActivityHistory(historyFile, { action, kind, q, limit });
    return sendJson(res, 200, result);
  }

  if (req.method === 'DELETE' && url.pathname === '/api/history') {
    const historyFile = getHistoryFilePath(paths.dataDir);
    const id = url.searchParams.get('id');
    const clearAll = url.searchParams.get('clearAll') === 'true';
    const result = await deleteActivityHistory(historyFile, {
      id: id || null,
      clearAll,
      backupDir: paths.backupDir,
    });
    return sendJson(res, 200, { ok: true, ...result });
  }

  if (req.method === 'POST' && url.pathname === '/api/paths') {
    const body = await readJsonBody(req, undefined, lang);
    if (body.reset) {
      await prefsStore.update({ pathOverrides: { geminiDir: null, projectDir: null } });
      await restartFolderWatcher();
      broadcastChange();
      const resetPaths = await getRuntimePaths();
      return sendJson(res, 200, {
        ok: true,
        geminiDir: resetPaths.geminiDir,
        projectDir: resetPaths.defaultProjectDir,
      });
    }

    const overridePatch = {};
    for (const [field, rawVal] of [
      ['geminiDir', body.geminiDir],
      ['projectDir', body.projectDir],
    ]) {
      if (typeof rawVal !== 'string' || !rawVal.trim()) continue;
      const mismatch = describePathMismatch(rawVal, envInfo, { lang });
      if (mismatch) {
        return sendJson(res, 400, { error: mismatch });
      }
      const resolvedDir = resolveUserPath(rawVal, envInfo);
      const stat = await fs.stat(resolvedDir).catch(() => null);
      if (!stat?.isDirectory()) {
        return sendJson(res, 400, {
          error: ts(lang, 'server.errors.folderNotFoundColon', { path: resolvedDir }),
        });
      }
      overridePatch[field] = resolvedDir;
    }
    await prefsStore.update({ pathOverrides: overridePatch });
    await restartFolderWatcher();
    broadcastChange();
    const nextPaths = await getRuntimePaths();
    return sendJson(res, 200, {
      ok: true,
      geminiDir: nextPaths.geminiDir,
      projectDir: nextPaths.defaultProjectDir,
    });
  }

  if (req.method === 'GET' && url.pathname === '/api/readme') {
    const filePath = url.searchParams.get('path') || '';
    const projectDir = url.searchParams.get('projectDir') || '';
    const allowed = await isInsideRealManagedRoots(filePath, paths, projectDir, { envInfo });
    if (!allowed) {
      return sendJson(res, 400, { error: ts(lang, 'server.errors.readmeScope') });
    }
    try {
      const resolved = await fs.realpath(resolveUserPath(filePath, envInfo));
      if (!/^(readme.*|skill)\.md$/i.test(path.basename(resolved))) {
        return sendJson(res, 400, { error: ts(lang, 'server.errors.readmeScope') });
      }
      const stat = await fs.stat(resolved);
      const MAX_README_BYTES = 512 * 1024;
      const raw = await fs.readFile(resolved, 'utf8');
      const content =
        stat.size > MAX_README_BYTES
          ? `${raw.slice(0, MAX_README_BYTES)}\n\n${ts(lang, 'server.errors.readmeTruncated')}`
          : raw;
      return sendJson(res, 200, { path: resolved, name: path.basename(resolved), content });
    } catch {
      return sendJson(res, 404, { error: ts(lang, 'server.errors.readmeNotFound') });
    }
  }

  if (req.method === 'GET' && url.pathname === '/api/project-recommendations') {
    const rawProjectDir = url.searchParams.get('projectDir') || '';
    const trustedProjectDir = await resolveTrustedProjectDir(paths, rawProjectDir, envInfo);
    if (!trustedProjectDir) {
      return sendJson(res, 400, { error: ts(lang, 'server.errors.chooseValidProject') });
    }
    const [rawScan, prefs] = await Promise.all([
      scanEnvironment({
        ...options,
        geminiDir: paths.geminiDir,
        dataDir: paths.dataDir,
        defaultProjectDir: paths.defaultProjectDir,
        projectDir: trustedProjectDir,
        lang,
      }),
      prefsStore.get(),
    ]);
    const requestedType = url.searchParams.get('projectType');
    const effectiveType =
      requestedType === 'auto'
        ? null
        : requestedType || prefs.projectTypeByProject?.[trustedProjectDir] || null;
    const rec = await recommendSkillsForProject({
      projectDir: trustedProjectDir,
      scanResult: rawScan,
      projectType: effectiveType,
      lang,
    });
    return sendJson(res, 200, { projectDir: trustedProjectDir, ...rec });
  }

  if (req.method === 'POST' && url.pathname === '/api/goal-finder') {
    const body = await readJsonBody(req, undefined, lang);
    const goalText = String(body?.goalText || '').trim();
    if (!goalText) {
      return sendJson(res, 400, { error: ts(lang, 'server.errors.goalRequired') });
    }
    const rawProjectDir = body.projectDir ? resolveUserPath(body.projectDir, envInfo) : null;
    const scanResult = await runEnrichedScan(paths, rawProjectDir, lang);
    return sendJson(res, 200, matchGoalToItems({ goalText, scanResult, lang }));
  }

  return false;
}
