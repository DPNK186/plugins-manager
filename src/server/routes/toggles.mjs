import path from 'node:path';
import { getHistoryFilePath, recordActivityEvent } from '../activity-history.mjs';
import { batchCopyToProject, copyItemToGlobal, propagateUpdateAcrossProjects } from '../cross-project.mjs';
import { ts } from '../i18n-server.mjs';
import { addMcpServer, toggleMcpServer, toggleMcpTool } from '../mcp-manager.mjs';
import { discoverProjects } from '../scanner.mjs';
import {
  inspectPluginIdeUiStatus,
  isProtectedSelfPlugin,
  resolveProtectedSelfIds,
} from '../self-protection.mjs';
import { toggleStaticSubagent, updateSubagentModel } from '../subagents.mjs';
import {
  bulkToggleProjectSkills,
  copyItemToProject,
  movePluginScope,
  moveStandaloneSkill,
  reconcilePluginExemptionInActiveIsolation,
  setProjectOnlyIsolation,
  syncProjectIsolationOnSwitch,
  togglePluginEnabled,
  toggleProjectPluginEnabled,
  toggleProjectPluginSkill,
  toggleStandaloneSkill,
} from '../toggles.mjs';
import {
  getRequestLang,
  isCopyableManagedSource,
  isInsideRealManagedRoots,
  pathsEqual,
  readJsonBody,
  resolveTrustedProjectDir,
  resolveUserPath,
  sendJson,
} from './shared.mjs';

async function resolveMcpMutationTarget(paths, body, envInfo, lang = 'en') {
  const rawScope = body?.scope;
  if (rawScope === 'plugin') {
    return {
      ok: false,
      error: ts(lang, 'server.errors.mcpPluginReadOnly'),
    };
  }
  const scope = rawScope === undefined || rawScope === '' ? 'global' : rawScope;
  if (scope !== 'global' && scope !== 'project') {
    return { ok: false, error: ts(lang, 'server.errors.scopeGlobalOrProject') };
  }

  let trustedProjectDir = paths.defaultProjectDir;
  let configPath = paths.globalMcpConfigPath;
  if (scope === 'project') {
    trustedProjectDir = await resolveTrustedProjectDir(paths, body?.projectDir, envInfo);
    if (!trustedProjectDir) {
      return { ok: false, error: ts(lang, 'server.errors.chooseValidProject') };
    }
    configPath = path.join(trustedProjectDir, '.agents', 'mcp_config.json');
  }

  const allowed = await isInsideRealManagedRoots(configPath, paths, trustedProjectDir, {
    allowNonexistentFile: true,
    envInfo,
  });
  if (!allowed) {
    return { ok: false, error: ts(lang, 'server.errors.mcpOutsideRoot') };
  }

  return { ok: true, scope, configPath };
}

function parseDisabledFlag(body) {
  if (typeof body?.disabled === 'boolean') return body.disabled;
  if (typeof body?.enabled === 'boolean') return !body.enabled;
  return null;
}

export async function handleToggleRoutes(req, res, url, paths, ctx) {
  const { envInfo, prefsStore, broadcastChange } = ctx;
  const lang = await getRequestLang(ctx, req, url);

  if (req.method === 'POST' && url.pathname === '/api/toggle/skill') {
    const body = await readJsonBody(req, undefined, lang);
    const trustedProjectDir = await resolveTrustedProjectDir(paths, body.projectDir, envInfo);
    if (!trustedProjectDir) {
      return sendJson(res, 400, { error: ts(lang, 'server.errors.chooseValidProject') });
    }
    const skillsDir = body.scope === 'project' ? path.join(trustedProjectDir, '.agents', 'skills') : paths.globalSkillsDir;
    const result = await toggleStandaloneSkill({ skillsDir, skillId: body.skillId, enabled: Boolean(body.enabled) });
    await recordActivityEvent(getHistoryFilePath(paths.dataDir), {
      action: body.enabled ? 'enabled' : 'disabled',
      kind: 'skill',
      itemId: body.skillId,
      name: body.name || body.skillId,
      author: body.author || null,
      version: body.version || null,
      sourceUrl: body.sourceUrl || null,
      scope: body.scope === 'project' ? 'project' : 'global',
      projectName: body.scope === 'project' ? path.basename(trustedProjectDir) : 'Global',
      projectDir: body.scope === 'project' ? trustedProjectDir : null,
    });
    broadcastChange();
    return sendJson(res, 200, { ok: true, ...result });
  }

  if (req.method === 'POST' && url.pathname === '/api/toggle/plugin') {
    const body = await readJsonBody(req, undefined, lang);
    const trustedProjectDir = await resolveTrustedProjectDir(paths, body.projectDir, envInfo);
    if (!trustedProjectDir) {
      return sendJson(res, 400, { error: ts(lang, 'server.errors.chooseValidProject') });
    }
    const result =
      body.scope === 'project'
        ? await toggleProjectPluginEnabled({
            projectDir: trustedProjectDir,
            pluginId: body.pluginId,
            enabled: Boolean(body.enabled),
            backupDir: paths.backupDir,
          })
        : await togglePluginEnabled({
            configJsonPath: paths.configJsonPath,
            backupDir: paths.backupDir,
            pluginId: body.pluginId,
            enabled: Boolean(body.enabled),
            appRoot: paths.appRoot,
            pluginsDir: paths.pluginsDir,
          });
    await recordActivityEvent(getHistoryFilePath(paths.dataDir), {
      action: body.enabled ? 'enabled' : 'disabled',
      kind: 'plugin',
      itemId: body.pluginId,
      name: body.name || body.pluginId,
      author: body.author || null,
      version: body.version || null,
      sourceUrl: body.sourceUrl || null,
      scope: body.scope === 'project' ? 'project' : 'global',
      projectName: body.scope === 'project' ? path.basename(trustedProjectDir) : 'Global',
      projectDir: body.scope === 'project' ? trustedProjectDir : null,
    });
    broadcastChange();
    return sendJson(res, 200, { ok: true, ...result });
  }

  if (req.method === 'POST' && url.pathname === '/api/toggle/plugin-skill') {
    const body = await readJsonBody(req, undefined, lang);
    const trustedProjectDir = await resolveTrustedProjectDir(paths, body.projectDir, envInfo);
    if (!trustedProjectDir) {
      return sendJson(res, 400, { error: ts(lang, 'server.errors.chooseValidProject') });
    }
    const result = await toggleProjectPluginSkill({
      projectDir: trustedProjectDir,
      backupDir: paths.backupDir,
      pluginId: body.pluginId,
      skillId: body.skillId,
      enabled: Boolean(body.enabled),
    });
    broadcastChange();
    return sendJson(res, 200, { ok: true, ...result });
  }

  if (req.method === 'POST' && url.pathname === '/api/toggle/project-skills-bulk') {
    const body = await readJsonBody(req, undefined, lang);
    const trustedProjectDir = await resolveTrustedProjectDir(paths, body.projectDir, envInfo);
    if (!trustedProjectDir) {
      return sendJson(res, 400, { error: ts(lang, 'server.errors.chooseValidProject') });
    }
    if (typeof body.enabled !== 'boolean') {
      return sendJson(res, 400, { error: ts(lang, 'server.errors.specifyToggleBulk') });
    }
    const result = await bulkToggleProjectSkills({
      projectDir: trustedProjectDir,
      backupDir: paths.backupDir,
      skills: Array.isArray(body.skills) ? body.skills : [],
      pluginSkills: Array.isArray(body.pluginSkills) ? body.pluginSkills : [],
      enabled: body.enabled,
    });
    broadcastChange();
    return sendJson(res, 200, result);
  }

  if (req.method === 'POST' && url.pathname === '/api/mcp/toggle-server') {
    const body = await readJsonBody(req, undefined, lang);
    const target = await resolveMcpMutationTarget(paths, body, envInfo, lang);
    if (!target.ok) return sendJson(res, 400, { error: target.error });
    const disabled = parseDisabledFlag(body);
    if (disabled === null) {
      return sendJson(res, 400, { error: ts(lang, 'server.errors.specifyMcpToggle') });
    }
    const result = await toggleMcpServer({
      configPath: target.configPath,
      backupDir: paths.backupDir,
      serverId: body.serverId,
      disabled,
    });
    broadcastChange();
    return sendJson(res, 200, { ok: true, scope: target.scope, ...result });
  }

  if (req.method === 'POST' && url.pathname === '/api/mcp/toggle-tool') {
    const body = await readJsonBody(req, undefined, lang);
    const target = await resolveMcpMutationTarget(paths, body, envInfo, lang);
    if (!target.ok) return sendJson(res, 400, { error: target.error });
    const disabled = parseDisabledFlag(body);
    if (disabled === null) {
      return sendJson(res, 400, { error: ts(lang, 'server.errors.specifyToolToggle') });
    }
    const result = await toggleMcpTool({
      configPath: target.configPath,
      backupDir: paths.backupDir,
      serverId: body.serverId,
      toolName: body.toolName,
      disabled,
    });
    broadcastChange();
    return sendJson(res, 200, { ok: true, scope: target.scope, ...result });
  }

  if (req.method === 'POST' && url.pathname === '/api/mcp/add') {
    const body = await readJsonBody(req, undefined, lang);
    const target = await resolveMcpMutationTarget(paths, body, envInfo, lang);
    if (!target.ok) return sendJson(res, 400, { error: target.error });
    const result = await addMcpServer({
      configPath: target.configPath,
      backupDir: paths.backupDir,
      serverId: body.serverId,
      transport: body.transport,
      type: body.type,
      serverUrl: body.serverUrl,
      url: body.url,
      httpUrl: body.httpUrl,
      command: body.command,
      args: body.args,
      env: body.env,
      rawJson: body.rawJson,
    });
    broadcastChange();
    return sendJson(res, 200, { ok: true, scope: target.scope, ...result });
  }

  if (req.method === 'POST' && url.pathname === '/api/subagents/toggle') {
    const body = await readJsonBody(req, undefined, lang);
    if (body.scope === 'plugin') {
      return sendJson(res, 400, {
        error: ts(lang, 'server.errors.subagentPluginToggle'),
      });
    }
    const scope = body.scope === 'project' ? 'project' : body.scope === 'global' ? 'global' : null;
    if (!scope) {
      return sendJson(res, 400, { error: ts(lang, 'server.errors.scopeGlobalOrProject') });
    }
    let agentsDir = paths.globalAgentsDir;
    if (scope === 'project') {
      const trustedProjectDir = await resolveTrustedProjectDir(paths, body.projectDir, envInfo);
      if (!trustedProjectDir) {
        return sendJson(res, 400, { error: ts(lang, 'server.errors.chooseValidProject') });
      }
      agentsDir = path.join(trustedProjectDir, '.agents', 'agents');
    }
    const result = await toggleStaticSubagent({
      agentsDir,
      agentId: body.agentId,
      enabled: Boolean(body.enabled),
    });
    broadcastChange();
    return sendJson(res, 200, { ok: true, scope, ...result });
  }

  if (req.method === 'POST' && url.pathname === '/api/subagents/model') {
    const body = await readJsonBody(req, undefined, lang);
    if (body.scope === 'plugin') {
      return sendJson(res, 400, {
        error: ts(lang, 'server.errors.subagentPluginModel'),
      });
    }
    const scope = body.scope === 'project' ? 'project' : body.scope === 'global' ? 'global' : null;
    if (!scope) {
      return sendJson(res, 400, { error: ts(lang, 'server.errors.scopeGlobalOrProject') });
    }
    let trustedProjectDir = paths.defaultProjectDir;
    let expectedAgentsBase = path.resolve(paths.globalAgentsDir);
    if (scope === 'project') {
      trustedProjectDir = await resolveTrustedProjectDir(paths, body.projectDir, envInfo);
      if (!trustedProjectDir) {
        return sendJson(res, 400, { error: ts(lang, 'server.errors.chooseValidProject') });
      }
      expectedAgentsBase = path.join(trustedProjectDir, '.agents', 'agents');
    }
    const resolvedFile = resolveUserPath(body.filePath, envInfo);
    if (
      !resolvedFile ||
      !resolvedFile.endsWith('.md') ||
      !resolvedFile.startsWith(expectedAgentsBase + path.sep) ||
      !(await isInsideRealManagedRoots(resolvedFile, paths, trustedProjectDir, { envInfo }))
    ) {
      return sendJson(res, 400, {
        error: ts(lang, 'server.errors.subagentOutside'),
      });
    }
    const result = await updateSubagentModel({
      filePath: resolvedFile,
      model: body.model,
      backupDir: paths.backupDir,
    });
    broadcastChange();
    return sendJson(res, 200, { ok: true, scope, ...result });
  }

  if (req.method === 'POST' && url.pathname === '/api/project/switch') {
    const body = await readJsonBody(req, undefined, lang);
    const trustedProjectDir = await resolveTrustedProjectDir(paths, body.projectDir, envInfo);
    if (!trustedProjectDir) {
      return sendJson(res, 400, { error: ts(lang, 'server.errors.chooseValidProject') });
    }
    const [protectedSelf, prefs] = await Promise.all([
      resolveProtectedSelfIds({
        appRoot: paths.appRoot,
        pluginsDir: paths.pluginsDir,
        sidecarDir: paths.sidecarDir,
      }),
      prefsStore.get(),
    ]);
    const result = await syncProjectIsolationOnSwitch({
      nextProjectDir: trustedProjectDir,
      configJsonPath: paths.configJsonPath,
      globalSkillsDir: paths.globalSkillsDir,
      pluginsDir: paths.pluginsDir,
      backupDir: paths.backupDir,
      isolationFile: paths.isolationFile,
      protectedPluginIds: protectedSelf.pluginIds,
      appRoot: paths.appRoot,
      projectOnlyExemptions: prefs.projectOnlyExemptions || {},
    });
    if (result.changed || result.configWritten) {
      broadcastChange();
    }
    return sendJson(res, 200, { ok: true, ...result });
  }

  if (req.method === 'POST' && url.pathname === '/api/project/isolation') {
    const body = await readJsonBody(req, undefined, lang);
    const projectDir = path.resolve(body.projectDir || paths.defaultProjectDir);
    const [protectedSelf, prefs] = await Promise.all([
      resolveProtectedSelfIds({
        appRoot: paths.appRoot,
        pluginsDir: paths.pluginsDir,
        sidecarDir: paths.sidecarDir,
      }),
      prefsStore.get(),
    ]);
    const result = await setProjectOnlyIsolation({
      projectDir,
      enabled: Boolean(body.enabled),
      configJsonPath: paths.configJsonPath,
      globalSkillsDir: paths.globalSkillsDir,
      pluginsDir: paths.pluginsDir,
      backupDir: paths.backupDir,
      isolationFile: paths.isolationFile,
      protectedPluginIds: protectedSelf.pluginIds,
      appRoot: paths.appRoot,
      projectOnlyExemptions: prefs.projectOnlyExemptions || {},
    });
    broadcastChange();
    return sendJson(res, 200, { ok: true, ...result });
  }

  if (req.method === 'POST' && url.pathname === '/api/project-only/exemptions') {
    const body = await readJsonBody(req, undefined, lang);
    const pluginId = typeof body.pluginId === 'string' ? body.pluginId.trim() : '';
    if (!pluginId || pluginId.includes('/') || pluginId.includes('\\') || pluginId === '.' || pluginId === '..') {
      return sendJson(res, 400, { error: ts(lang, 'server.errors.invalidPluginName') });
    }
    const keepActive = Boolean(body.keepActive);
    const protectedSelf = await resolveProtectedSelfIds({
      appRoot: paths.appRoot,
      pluginsDir: paths.pluginsDir,
      sidecarDir: paths.sidecarDir,
    });
    if (!keepActive && isProtectedSelfPlugin(pluginId, protectedSelf)) {
      return sendJson(res, 400, { error: ts(lang, 'server.errors.protectedSelf') });
    }
    const trustedProjectDir = body.projectDir
      ? await resolveTrustedProjectDir(paths, body.projectDir, envInfo)
      : null;
    const ideUiStatus = await inspectPluginIdeUiStatus(path.join(paths.pluginsDir, pluginId), pluginId);
    const overrideVal = keepActive === Boolean(ideUiStatus.isIdeUiPlugin) ? null : keepActive;
    const updated = await prefsStore.update({ projectOnlyExemptions: { [pluginId]: overrideVal } });
    const reconcile = await reconcilePluginExemptionInActiveIsolation({
      pluginId,
      keepActive,
      projectDir: trustedProjectDir,
      configJsonPath: paths.configJsonPath,
      pluginsDir: paths.pluginsDir,
      backupDir: paths.backupDir,
      isolationFile: paths.isolationFile,
      protectedPluginIds: protectedSelf.pluginIds,
      appRoot: paths.appRoot,
    });
    broadcastChange();
    return sendJson(res, 200, {
      ok: true,
      pluginId,
      keepActive,
      isIdeUiPlugin: ideUiStatus.isIdeUiPlugin,
      projectOnlyExemptions: updated.projectOnlyExemptions,
      ...reconcile,
    });
  }

  if (req.method === 'POST' && url.pathname === '/api/copy-to-project') {
    const body = await readJsonBody(req, undefined, lang);
    const projectDir = resolveUserPath(body.projectDir || paths.defaultProjectDir, envInfo);
    const projects = await discoverProjects({
      projectsRegistryDir: paths.projectsRegistryDir,
      customProjectsFile: paths.customProjectsFile,
      fallbackProjectDir: paths.defaultProjectDir,
    });
    if (!projectDir || !projects.some((p) => pathsEqual(p.path, projectDir, envInfo))) {
      return sendJson(res, 400, { error: ts(lang, 'server.errors.chooseFromList') });
    }
    if (!isCopyableManagedSource(body.sourcePath, paths, projectDir, projects)) {
      return sendJson(res, 400, {
        error: ts(lang, 'server.errors.copyOutside'),
      });
    }
    const result = await copyItemToProject({
      sourcePath: body.sourcePath,
      kind: body.kind === 'plugin' ? 'plugin' : 'skill',
      itemId: body.itemId,
      activeProjectDir: projectDir,
    });
    await recordActivityEvent(getHistoryFilePath(paths.dataDir), {
      action: 'cloned',
      kind: body.kind === 'plugin' ? 'plugin' : 'skill',
      itemId: body.itemId,
      name: body.name || body.itemId,
      author: body.author || null,
      version: body.version || null,
      sourceUrl: body.sourceUrl || null,
      scope: 'project',
      projectName: path.basename(projectDir),
      projectDir,
      details: body.sourceProjectName ? `Cloned from ${body.sourceProjectName}` : 'Cloned to project',
    });
    broadcastChange();
    return sendJson(res, 200, { ok: true, ...result });
  }

  if (req.method === 'POST' && url.pathname === '/api/copy-to-global') {
    const body = await readJsonBody(req, undefined, lang);
    const projectDir = resolveUserPath(body.projectDir || paths.defaultProjectDir, envInfo);
    const projects = await discoverProjects({
      projectsRegistryDir: paths.projectsRegistryDir,
      customProjectsFile: paths.customProjectsFile,
      fallbackProjectDir: paths.defaultProjectDir,
    });
    if (!isCopyableManagedSource(body.sourcePath, paths, projectDir || paths.defaultProjectDir, projects)) {
      return sendJson(res, 400, { error: ts(lang, 'server.errors.copyOutside') });
    }
    const result = await copyItemToGlobal({
      sourcePath: body.sourcePath,
      kind: body.kind === 'plugin' ? 'plugin' : 'skill',
      itemId: body.itemId,
      globalSkillsDir: paths.globalSkillsDir,
      globalPluginsDir: paths.pluginsDir,
    });
    await recordActivityEvent(getHistoryFilePath(paths.dataDir), {
      action: 'cloned',
      kind: body.kind === 'plugin' ? 'plugin' : 'skill',
      itemId: body.itemId,
      name: body.name || body.itemId,
      author: body.author || null,
      version: body.version || null,
      sourceUrl: body.sourceUrl || null,
      scope: 'global',
      projectName: 'Global',
      projectDir: null,
      details: body.sourceProjectName ? `Cloned to Global from ${body.sourceProjectName}` : 'Cloned to Global',
    });
    broadcastChange();
    return sendJson(res, 200, { ok: true, ...result });
  }

  if (req.method === 'POST' && url.pathname === '/api/copy-batch-to-project') {
    const body = await readJsonBody(req, undefined, lang);
    const projectDir = resolveUserPath(body.projectDir || paths.defaultProjectDir, envInfo);
    const projects = await discoverProjects({
      projectsRegistryDir: paths.projectsRegistryDir,
      customProjectsFile: paths.customProjectsFile,
      fallbackProjectDir: paths.defaultProjectDir,
    });
    if (!projectDir || !projects.some((p) => pathsEqual(p.path, projectDir, envInfo))) {
      return sendJson(res, 400, { error: ts(lang, 'server.errors.chooseFromList') });
    }
    const items = Array.isArray(body.items) ? body.items : [];
    const result = await batchCopyToProject({
      items,
      activeProjectDir: projectDir,
      isAllowedSource: (src) => isCopyableManagedSource(src, paths, projectDir, projects),
    });
    const historyFile = getHistoryFilePath(paths.dataDir);
    for (const c of result.copied) {
      const orig = items.find((i) => (i.itemId || i.id) === c.itemId && (i.kind || 'skill') === c.kind);
      await recordActivityEvent(historyFile, {
        action: 'cloned',
        kind: c.kind,
        itemId: c.itemId,
        name: orig?.name || c.itemId,
        author: orig?.author || null,
        version: orig?.version || null,
        sourceUrl: orig?.sourceUrl || null,
        scope: 'project',
        projectName: path.basename(projectDir),
        projectDir,
        details: body.sourceProjectName ? `Batch cloned from ${body.sourceProjectName}` : 'Batch cloned',
      });
    }
    if (result.copied.length > 0) broadcastChange();
    return sendJson(res, 200, { ok: true, ...result });
  }

  if (req.method === 'POST' && url.pathname === '/api/projects/propagate-update') {
    const body = await readJsonBody(req, undefined, lang);
    const projectDir = resolveUserPath(body.projectDir || paths.defaultProjectDir, envInfo);
    const projects = await discoverProjects({
      projectsRegistryDir: paths.projectsRegistryDir,
      customProjectsFile: paths.customProjectsFile,
      fallbackProjectDir: paths.defaultProjectDir,
    });
    const result = await propagateUpdateAcrossProjects({
      sourcePath: body.sourcePath,
      kind: body.kind === 'plugin' ? 'plugin' : 'skill',
      itemId: body.itemId,
      projects,
      globalSkillsDir: paths.globalSkillsDir,
      globalPluginsDir: paths.pluginsDir,
      includeGlobal: Boolean(body.includeGlobal),
      trashDir: paths.trashDir,
      isAllowedSource: (src) => isCopyableManagedSource(src, paths, projectDir || paths.defaultProjectDir, projects),
    });
    if (result.updated.length > 0) {
      await recordActivityEvent(getHistoryFilePath(paths.dataDir), {
        action: 'propagated',
        kind: result.kind,
        itemId: result.itemId,
        name: body.name || result.itemId,
        author: body.author || null,
        version: body.version || null,
        sourceUrl: body.sourceUrl || null,
        scope: 'project',
        projectName: result.updated.map((u) => u.projectName).join(', '),
        projectDir: null,
        details: `Updated across ${result.updated.length} project(s)`,
      });
      broadcastChange();
    }
    return sendJson(res, 200, { ok: true, ...result });
  }

  if (req.method === 'POST' && url.pathname === '/api/move/skill') {
    const body = await readJsonBody(req, undefined, lang);
    const projectDir = path.resolve(body.projectDir || paths.defaultProjectDir);
    const globalDir = paths.globalSkillsDir;
    const projSkillsDir = path.join(projectDir, '.agents', 'skills');
    const fromDir = body.fromScope === 'global' ? globalDir : projSkillsDir;
    const toDir = body.toScope === 'global' ? globalDir : projSkillsDir;
    const result = await moveStandaloneSkill({
      fromDir,
      toDir,
      skillId: body.skillId,
      enabled: body.enabled !== false,
    });
    broadcastChange();
    return sendJson(res, 200, { ok: true, ...result });
  }

  if (req.method === 'POST' && url.pathname === '/api/move/plugin') {
    const body = await readJsonBody(req, undefined, lang);
    const projectDir = resolveUserPath(body.projectDir || paths.defaultProjectDir, envInfo);
    const projects = await discoverProjects({
      projectsRegistryDir: paths.projectsRegistryDir,
      customProjectsFile: paths.customProjectsFile,
      fallbackProjectDir: paths.defaultProjectDir,
    });
    if (!projectDir || !projects.some((p) => pathsEqual(p.path, projectDir, envInfo))) {
      return sendJson(res, 400, { error: ts(lang, 'server.errors.chooseFromList') });
    }
    const result = await movePluginScope({
      fromScope: body.fromScope,
      toScope: body.toScope,
      pluginId: body.pluginId,
      pluginsDir: paths.pluginsDir,
      projectDir,
      configJsonPath: paths.configJsonPath,
      backupDir: paths.backupDir,
      enabled: body.enabled !== false,
      appRoot: paths.appRoot,
    });
    broadcastChange();
    return sendJson(res, 200, { ok: true, ...result });
  }

  return false;
}
