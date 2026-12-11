import path from 'node:path';
import { getHistoryFilePath, recordActivityEvent } from '../activity-history.mjs';
import { ts } from '../i18n-server.mjs';
import { installUploadedFiles } from '../installer.mjs';
import {
  addCustomRegistrySource,
  installRegistryRepo,
  loadRegistrySources,
  removeCustomRegistrySource,
} from '../leaderboard.mjs';
import { executeQuickInstall, parseQuickInstallInput } from '../quick-install.mjs';
import { loadRecommendationsWithStatus } from '../recommendations.mjs';
import { scanEnvironment } from '../scanner.mjs';
import { applySelectedUpdates, checkForUpdates } from '../updater.mjs';
import { getRequestLang, readJsonBody, resolveTrustedProjectDir, resolveUserPath, sendJson } from './shared.mjs';

export async function handleInstallUpdateRoutes(req, res, url, paths, ctx) {
  const {
    options,
    envInfo,
    prefsStore,
    githubService,
    leaderboardService,
    linkedReposStore,
    quickInstallPreviewStore,
    broadcastChange,
    buildEnrichedScan,
  } = ctx;
  const lang = await getRequestLang(ctx, req, url);

  if (req.method === 'POST' && url.pathname === '/api/github/link') {
    const body = await readJsonBody(req, undefined, lang);
    if (!body.key) return sendJson(res, 400, { error: ts(lang, 'server.errors.missingItemKey') });
    if (body.remove) {
      await linkedReposStore.remove(body.key);
      broadcastChange();
      return sendJson(res, 200, { ok: true, github: null });
    }
    const github = await linkedReposStore.set(body.key, body.repoUrl || '');
    broadcastChange();
    return sendJson(res, 200, { ok: true, github });
  }

  if (req.method === 'POST' && url.pathname === '/api/github/recover') {
    const body = await readJsonBody(req, undefined, lang);
    const projectDir = body.projectDir || paths.defaultProjectDir;
    const [scan, linkedRepos] = await Promise.all([
      scanEnvironment({
        ...options,
        geminiDir: paths.geminiDir,
        dataDir: paths.dataDir,
        defaultProjectDir: paths.defaultProjectDir,
        projectDir,
        lang,
      }),
      linkedReposStore.getAll(),
    ]);

    let recoveredCount = 0;
    const missingItems = [];
    const checkItem = (item, watchKey, kind) => {
      const gh = linkedRepos[watchKey] || item.github;
      if (gh) recoveredCount += 1;
      else missingItems.push({ watchKey, id: item.id, name: item.name, kind, scope: item.scope || 'global' });
    };
    for (const p of scan.plugins) {
      const wk = p.scope === 'project' ? `plugin:project:${scan.activePaths.activeProjectDir}:${p.id}` : `plugin:${p.id}`;
      checkItem(p, wk, 'plugin');
    }
    for (const s of scan.globalSkills) checkItem(s, `skill:global:${s.id}`, 'skill');
    for (const s of scan.projectSkills) checkItem(s, `skill:project:${scan.activePaths.activeProjectDir}:${s.id}`, 'skill');

    return sendJson(res, 200, {
      ok: true,
      recoveredCount,
      stillMissingCount: missingItems.length,
      missingItems,
    });
  }

  if (req.method === 'POST' && url.pathname === '/api/github/refresh') {
    const body = await readJsonBody(req, undefined, lang);
    const projectDir = body.projectDir || paths.defaultProjectDir;
    const [scan, catalog, linkedRepos] = await Promise.all([
      scanEnvironment({
        ...options,
        geminiDir: paths.geminiDir,
        dataDir: paths.dataDir,
        defaultProjectDir: paths.defaultProjectDir,
        projectDir,
        lang,
      }),
      loadRecommendationsWithStatus({
        catalogFile: paths.recommendationsFile,
        scanResult: null,
        githubCache: null,
      }),
      linkedReposStore.getAll(),
    ]);
    const repos = [
      ...scan.plugins.map((p) => {
        const wk = p.scope === 'project' ? `plugin:project:${scan.activePaths.activeProjectDir}:${p.id}` : `plugin:${p.id}`;
        return linkedRepos[wk] || p.github;
      }),
      ...scan.globalSkills.map((s) => linkedRepos[`skill:global:${s.id}`] || s.github),
      ...scan.projectSkills.map((s) => linkedRepos[`skill:project:${scan.activePaths.activeProjectDir}:${s.id}`] || s.github),
      ...Object.values(linkedRepos),
      ...catalog.map((c) => (c.owner && c.repo ? { owner: c.owner, repo: c.repo } : null)),
    ].filter(Boolean);

    const refreshResult = await githubService.refreshRepos(repos, { force: Boolean(body.force) });
    return sendJson(res, 200, {
      ...refreshResult,
      warning: refreshResult.rateLimited
        ? ts(lang, 'server.errors.githubRateRefresh')
        : null,
    });
  }

  if (req.method === 'POST' && url.pathname === '/api/github/ignore') {
    const body = await readJsonBody(req, undefined, lang);
    if (!body.key) return sendJson(res, 400, { error: ts(lang, 'server.errors.missingItemKey') });
    const prefs = await prefsStore.get();
    const existing = Array.isArray(prefs.ignoredMissingRepos) ? prefs.ignoredMissingRepos : [];
    const filtered = existing.filter((d) => (typeof d === 'string' ? d !== body.key : d?.key !== body.key));
    const ignoredMissingRepos =
      body.ignore !== false
        ? [
            ...filtered,
            {
              key: String(body.key),
              name: String(body.name || body.key),
              kind: String(body.kind || 'skill'),
              scope: String(body.scope || 'global'),
            },
          ]
        : filtered;
    const updated = await prefsStore.update({ ignoredMissingRepos });
    return sendJson(res, 200, { ok: true, ignoredMissingRepos: updated.ignoredMissingRepos });
  }

  if (req.method === 'POST' && url.pathname === '/api/updates/check') {
    const body = await readJsonBody(req, undefined, lang);
    const rawProjectDir = body.projectDir ? resolveUserPath(body.projectDir, envInfo) : null;
    const scanResult = await buildEnrichedScan(paths, rawProjectDir, lang);
    const result = await checkForUpdates({
      scanResult,
      githubMetaService: githubService,
      linkedReposStore,
      fetchImpl: options.fetchImpl,
      agentsReposDir: paths.agentsReposDir,
      lang,
    });
    return sendJson(res, 200, result);
  }

  if (req.method === 'POST' && url.pathname === '/api/updates/apply') {
    const body = await readJsonBody(req, undefined, lang);
    if (!Array.isArray(body.keys) || body.keys.length === 0) {
      return sendJson(res, 400, { error: ts(lang, 'server.updater.errSelectOne') });
    }
    const rawProjectDir = body.projectDir ? resolveUserPath(body.projectDir, envInfo) : null;
    const scanResult = await buildEnrichedScan(paths, rawProjectDir, lang);
    const result = await applySelectedUpdates({
      keys: body.keys,
      scanResult,
      backupDir: paths.backupDir,
      agentsReposDir: paths.agentsReposDir,
      lang,
    });
    if (result.updatedCount > 0) {
      const historyFile = getHistoryFilePath(paths.dataDir);
      for (const r of result.results || []) {
        if (r.status === 'updated') {
          await recordActivityEvent(historyFile, {
            action: 'updated',
            kind: r.kind === 'plugin' ? 'plugin' : 'skill',
            itemId: r.id || r.name || 'item',
            name: r.name || r.id || 'item',
            version: r.newVersion || null,
            sourceUrl: r.repoUrl || null,
            scope: r.scope === 'global' ? 'global' : 'project',
            projectName: r.scope === 'global' ? 'Global' : path.basename(rawProjectDir || paths.defaultProjectDir),
            projectDir: r.scope === 'global' ? null : (rawProjectDir || paths.defaultProjectDir),
            details: r.message || 'Updated from GitHub',
          });
        }
      }
      broadcastChange();
    }
    return sendJson(res, 200, result);
  }

  if (req.method === 'GET' && url.pathname === '/api/recommendations') {
    const projectDir = url.searchParams.get('projectDir') || paths.defaultProjectDir;
    const [scanResult, githubCache] = await Promise.all([
      scanEnvironment({
        ...options,
        geminiDir: paths.geminiDir,
        dataDir: paths.dataDir,
        defaultProjectDir: paths.defaultProjectDir,
        projectDir,
        lang,
      }),
      githubService.readCache(),
    ]);
    const items = await loadRecommendationsWithStatus({
      catalogFile: paths.recommendationsFile,
      scanResult,
      githubCache,
    });
    return sendJson(res, 200, { items, updatedAt: githubCache.updatedAt });
  }

  if (req.method === 'GET' && url.pathname === '/api/leaderboard') {
    const rawProjectDir = url.searchParams.get('projectDir');
    const trustedProjectDir = rawProjectDir
      ? await resolveTrustedProjectDir(paths, rawProjectDir, envInfo)
      : paths.defaultProjectDir;
    if (!trustedProjectDir) {
      return sendJson(res, 400, { error: ts(lang, 'server.errors.chooseValidProject') });
    }
    const view = url.searchParams.get('view') || 'all-time';
    const sources = await loadRegistrySources({
      registriesFile: paths.registriesFile,
      customRegistriesFile: paths.customRegistriesFile,
    });
    let refreshNotice = null;
    if (url.searchParams.get('refresh') === '1') {
      const refreshed = await leaderboardService.refresh(sources, { force: false, lang });
      refreshNotice = refreshed.notice || null;
    }
    const scanResult = await scanEnvironment({
      ...options,
      environment: envInfo,
      geminiDir: paths.geminiDir,
      dataDir: paths.dataDir,
      defaultProjectDir: paths.defaultProjectDir,
      projectDir: trustedProjectDir,
      lang,
    });
    const board = await leaderboardService.getLeaderboard({
      sources,
      view,
      scanResult,
      notice: refreshNotice,
      lang,
    });
    return sendJson(res, 200, { ...board, sources });
  }

  if (req.method === 'POST' && url.pathname === '/api/leaderboard/refresh') {
    const body = await readJsonBody(req, undefined, lang);
    const trustedProjectDir = body.projectDir
      ? await resolveTrustedProjectDir(paths, body.projectDir, envInfo)
      : paths.defaultProjectDir;
    if (!trustedProjectDir) {
      return sendJson(res, 400, { error: ts(lang, 'server.errors.chooseValidProject') });
    }
    const sources = await loadRegistrySources({
      registriesFile: paths.registriesFile,
      customRegistriesFile: paths.customRegistriesFile,
    });
    const refreshed = await leaderboardService.refresh(sources, { force: body.force !== false, lang });
    const scanResult = await scanEnvironment({
      ...options,
      environment: envInfo,
      geminiDir: paths.geminiDir,
      dataDir: paths.dataDir,
      defaultProjectDir: paths.defaultProjectDir,
      projectDir: trustedProjectDir,
      lang,
    });
    const board = await leaderboardService.getLeaderboard({
      sources,
      view: body.view || 'all-time',
      scanResult,
      notice: refreshed.notice || null,
      lang,
    });
    return sendJson(res, 200, {
      ok: true,
      fetchedCount: refreshed.fetchedCount,
      rateLimited: refreshed.rateLimited,
      ...board,
      sources,
    });
  }

  if (req.method === 'POST' && url.pathname === '/api/leaderboard/sources') {
    const body = await readJsonBody(req, undefined, lang);
    const added = await addCustomRegistrySource({
      customRegistriesFile: paths.customRegistriesFile,
      registriesFile: paths.registriesFile,
      repoInput: body.repoUrl || body.repo || body.input || '',
      name: body.name || '',
      category: body.category || 'Custom',
      summary: body.summary || '',
      kind: body.kind || 'skill-pack',
    });
    return sendJson(res, 200, { ok: true, ...added });
  }

  if (req.method === 'DELETE' && url.pathname === '/api/leaderboard/sources') {
    const idFromQuery = url.searchParams.get('id');
    const body = idFromQuery ? {} : await readJsonBody(req, undefined, lang).catch(() => ({}));
    const removed = await removeCustomRegistrySource({
      customRegistriesFile: paths.customRegistriesFile,
      registriesFile: paths.registriesFile,
      idOrSlug: idFromQuery || body.id || body.slug || '',
    });
    return sendJson(res, 200, { ok: true, ...removed });
  }

  if (req.method === 'POST' && url.pathname === '/api/leaderboard/install') {
    const body = await readJsonBody(req, undefined, lang);
    const targetScope = body.targetScope === 'project' ? 'project' : 'global';
    let trustedProjectDir = paths.defaultProjectDir;
    if (targetScope === 'project') {
      trustedProjectDir = await resolveTrustedProjectDir(paths, body.projectDir, envInfo);
      if (!trustedProjectDir) {
        return sendJson(res, 400, { error: ts(lang, 'server.errors.chooseValidProject') });
      }
    }
    const out = await installRegistryRepo({
      owner: body.owner,
      repo: body.repo,
      defaultBranch: body.defaultBranch || 'main',
      targetScope,
      projectDir: trustedProjectDir,
      paths,
      execFileImpl: options.execFileImpl,
      fetchImpl: options.fetchImpl,
      lang,
    });
    broadcastChange();
    return sendJson(res, 200, out);
  }

  if (req.method === 'POST' && url.pathname === '/api/quick-install/preview') {
    const body = await readJsonBody(req, undefined, lang);
    const trustedProjectDir = await resolveTrustedProjectDir(paths, body.projectDir, envInfo);
    if (!trustedProjectDir) {
      return sendJson(res, 400, { error: ts(lang, 'server.errors.chooseValidProject') });
    }
    const preview = parseQuickInstallInput(body.input, {
      targetScope: body.targetScope || 'global',
      projectDir: trustedProjectDir,
      pluginsDir: paths.pluginsDir,
      globalSkillsDir: paths.globalSkillsDir,
      lang,
    });
    if (preview.canExecute) {
      preview.previewToken = quickInstallPreviewStore.issue({
        input: body.input,
        targetScope: body.targetScope || 'global',
        projectDir: trustedProjectDir,
      });
    }
    return sendJson(res, 200, preview);
  }

  if (req.method === 'POST' && url.pathname === '/api/quick-install/run') {
    const body = await readJsonBody(req, undefined, lang);
    if (body.confirmed !== true) {
      return sendJson(res, 400, { error: ts(lang, 'server.errors.quickInstallConfirm') });
    }
    const trustedProjectDir = await resolveTrustedProjectDir(paths, body.projectDir, envInfo);
    if (!trustedProjectDir) {
      return sendJson(res, 400, { error: ts(lang, 'server.errors.chooseValidProject') });
    }
    const tokenCheck = quickInstallPreviewStore.consume(body.previewToken, {
      input: body.input,
      targetScope: body.targetScope || 'global',
      projectDir: trustedProjectDir,
    });
    if (!tokenCheck.ok) {
      return sendJson(res, 400, { error: tokenCheck.error });
    }
    const preview = parseQuickInstallInput(body.input, {
      targetScope: body.targetScope || 'global',
      projectDir: trustedProjectDir,
      pluginsDir: paths.pluginsDir,
      globalSkillsDir: paths.globalSkillsDir,
      lang,
    });
    if (!preview.canExecute) {
      return sendJson(res, 400, { error: preview.error || ts(lang, 'server.quickInstall.errCannotRun') });
    }
    const out = await executeQuickInstall(preview, { globalSkillsDir: paths.globalSkillsDir, lang });
    if (out?.ok !== false) {
      await recordActivityEvent(getHistoryFilePath(paths.dataDir), {
        action: 'added',
        kind: preview.kind === 'plugin' ? 'plugin' : 'skill',
        itemId: preview.itemName || preview.repo || 'item',
        name: preview.itemName || preview.repo || 'item',
        author: preview.owner || null,
        sourceUrl: preview.repoUrl || (preview.owner && preview.repo ? `https://github.com/${preview.owner}/${preview.repo}` : null),
        scope: body.targetScope === 'project' ? 'project' : 'global',
        projectName: body.targetScope === 'project' ? path.basename(trustedProjectDir) : 'Global',
        projectDir: body.targetScope === 'project' ? trustedProjectDir : null,
        details: 'Quick Install',
      });
    }
    broadcastChange();
    return sendJson(res, 200, out);
  }

  if (req.method === 'POST' && url.pathname === '/api/install') {
    const body = await readJsonBody(req, undefined, lang);
    const trustedProjectDir = await resolveTrustedProjectDir(paths, body.projectDir, envInfo);
    if (!trustedProjectDir) {
      return sendJson(res, 400, { error: ts(lang, 'server.errors.chooseValidProject') });
    }
    const targetSkillsDir =
      body.targetScope === 'project' ? path.join(trustedProjectDir, '.agents', 'skills') : paths.globalSkillsDir;
    const targetPluginsDir = body.targetScope === 'global' ? paths.pluginsDir : null;
    const result = await installUploadedFiles({
      targetSkillsDir,
      targetPluginsDir,
      files: body.files,
    });
    await recordActivityEvent(getHistoryFilePath(paths.dataDir), {
      action: 'added',
      kind: result.kind === 'plugin' ? 'plugin' : 'skill',
      itemId: result.installedName || result.name || 'uploaded-item',
      name: result.installedName || result.name || 'uploaded-item',
      scope: body.targetScope === 'project' ? 'project' : 'global',
      projectName: body.targetScope === 'project' ? path.basename(trustedProjectDir) : 'Global',
      projectDir: body.targetScope === 'project' ? trustedProjectDir : null,
      details: 'Installed from upload',
    });
    broadcastChange();
    return sendJson(res, 200, { ok: true, ...result });
  }

  return false;
}
