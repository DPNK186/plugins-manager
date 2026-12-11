import fs from 'node:fs/promises';
import path from 'node:path';
import { scanProjectCustomizations } from './scanner.mjs';
import { copyDirDereferencedSafe, copyItemToProject } from './toggles.mjs';
import { moveToTrash } from './trash.mjs';

function assertSafeFolderName(name) {
  if (!name || typeof name !== 'string' || /[\\/]/.test(name) || name === '.' || name === '..' || name.includes('..')) {
    throw new Error(`Invalid folder name: "${name}"`);
  }
}

function samePath(a, b) {
  if (!a || !b) return false;
  const na = path.resolve(a);
  const nb = path.resolve(b);
  return process.platform === 'win32' ? na.toLowerCase() === nb.toLowerCase() : na === nb;
}

function compareSemverLoose(a, b) {
  if (!a && !b) return 0;
  if (a && !b) return 1;
  if (!a && b) return -1;
  const pa = String(a).replace(/^v/i, '').split('.').map((n) => parseInt(n, 10) || 0);
  const pb = String(b).replace(/^v/i, '').split('.').map((n) => parseInt(n, 10) || 0);
  const len = Math.max(pa.length, pb.length);
  for (let i = 0; i < len; i++) {
    const diff = (pa[i] || 0) - (pb[i] || 0);
    if (diff !== 0) return diff;
  }
  return 0;
}

function pickNewerInstallation(list) {
  if (!Array.isArray(list) || list.length === 0) return null;
  return [...list].sort((a, b) => {
    const vDiff = compareSemverLoose(b.version, a.version);
    if (vDiff !== 0) return vDiff;
    return (b.mtimeMs || 0) - (a.mtimeMs || 0);
  })[0];
}

function detectVersionDrift(installations) {
  if (!Array.isArray(installations) || installations.length < 2) return false;
  const versions = new Set(installations.map((i) => i.version).filter(Boolean));
  if (versions.size > 1) return true;
  const sizes = new Set(installations.map((i) => i.bodyBytes).filter((b) => typeof b === 'number' && b > 0));
  if (sizes.size > 1) return true;
  return false;
}

/**
 * Scans all discovered projects (read-only) and builds a deduplicated cross-project catalog
 * of skills and plugins with normalized metadata and version-drift detection.
 */
export async function scanCrossProjectCatalog({
  projects = [],
  activeProjectDir = '',
  globalSkills = [],
  globalPlugins = [],
  projectSkills = [],
  projectPlugins = [],
  options = {},
} = {}) {
  const activeSkillIds = new Set((projectSkills || []).map((s) => s.id));
  const activePluginIds = new Set((projectPlugins || []).map((p) => p.id));
  const globalSkillIds = new Set((globalSkills || []).map((s) => s.id));
  const globalPluginIds = new Set((globalPlugins || []).map((p) => p.id));

  const otherProjectList = (projects || []).filter((p) => p?.path && !samePath(p.path, activeProjectDir));
  const scannedOthers = await Promise.all(
    otherProjectList.map(async (proj) => {
      try {
        const res = await scanProjectCustomizations(proj.path, options);
        return {
          projectName: proj.name || path.basename(proj.path),
          projectDir: path.resolve(proj.path),
          skills: res.skills || [],
          plugins: res.plugins || [],
        };
      } catch {
        return {
          projectName: proj.name || path.basename(proj.path),
          projectDir: path.resolve(proj.path),
          skills: [],
          plugins: [],
        };
      }
    })
  );

  const catalogMap = new Map();

  function upsertItem(kind, raw, instMeta) {
    const key = `${kind}:${raw.id}`;
    if (!catalogMap.has(key)) {
      catalogMap.set(key, {
        key,
        kind,
        id: raw.id,
        name: raw.name || raw.id,
        description: raw.description || '',
        autoInfo: raw.autoInfo || '',
        author: raw.author || null,
        version: raw.version || null,
        sourceUrl: raw.sourceUrl || raw.github?.repoUrl || null,
        mtimeMs: raw.mtimeMs || null,
        updatedAt: raw.updatedAt || (raw.mtimeMs ? new Date(raw.mtimeMs).toISOString() : null),
        inActiveProject: kind === 'plugin' ? activePluginIds.has(raw.id) : activeSkillIds.has(raw.id),
        inGlobal: kind === 'plugin' ? globalPluginIds.has(raw.id) : globalSkillIds.has(raw.id),
        installations: [],
      });
    }
    const entry = catalogMap.get(key);
    if (!entry.author && raw.author) entry.author = raw.author;
    if (!entry.version && raw.version) entry.version = raw.version;
    if (!entry.sourceUrl && (raw.sourceUrl || raw.github?.repoUrl)) {
      entry.sourceUrl = raw.sourceUrl || raw.github?.repoUrl;
    }
    if ((raw.mtimeMs || 0) > (entry.mtimeMs || 0)) {
      entry.mtimeMs = raw.mtimeMs;
      entry.updatedAt = raw.updatedAt || new Date(raw.mtimeMs).toISOString();
    }
    entry.installations.push({
      scope: instMeta.scope,
      projectName: instMeta.projectName,
      projectDir: instMeta.projectDir,
      itemPath: raw.path,
      version: raw.version || null,
      bodyBytes: typeof raw.bodyBytes === 'number' ? raw.bodyBytes : null,
      mtimeMs: raw.mtimeMs || null,
      updatedAt: raw.updatedAt || (raw.mtimeMs ? new Date(raw.mtimeMs).toISOString() : null),
      enabled: raw.enabled !== false,
    });
  }

  // Record active project items
  const activeName = activeProjectDir ? path.basename(activeProjectDir) : null;
  for (const s of projectSkills || []) {
    upsertItem('skill', s, { scope: 'project', projectName: activeName, projectDir: path.resolve(activeProjectDir) });
  }
  for (const p of projectPlugins || []) {
    upsertItem('plugin', p, { scope: 'project', projectName: activeName, projectDir: path.resolve(activeProjectDir) });
  }

  // Record global items (only when also present or to enable propagation)
  for (const s of globalSkills || []) {
    upsertItem('skill', s, { scope: 'global', projectName: 'Global', projectDir: null });
  }
  for (const p of globalPlugins || []) {
    upsertItem('plugin', p, { scope: 'global', projectName: 'Global', projectDir: null });
  }

  // Record all other projects + build project summaries for batch clone
  const projectSummaries = [];
  for (const proj of scannedOthers) {
    const missingItems = [];
    for (const s of proj.skills) {
      upsertItem('skill', s, { scope: 'project', projectName: proj.projectName, projectDir: proj.projectDir });
      if (!activeSkillIds.has(s.id)) {
        missingItems.push({ kind: 'skill', id: s.id, name: s.name || s.id, sourcePath: s.path });
      }
    }
    for (const p of proj.plugins) {
      upsertItem('plugin', p, { scope: 'project', projectName: proj.projectName, projectDir: proj.projectDir });
      if (!activePluginIds.has(p.id)) {
        missingItems.push({ kind: 'plugin', id: p.id, name: p.name || p.id, sourcePath: p.path });
      }
    }
    if (proj.skills.length > 0 || proj.plugins.length > 0) {
      projectSummaries.push({
        projectName: proj.projectName,
        projectDir: proj.projectDir,
        totalSkills: proj.skills.length,
        totalPlugins: proj.plugins.length,
        missingCount: missingItems.length,
        missingItems,
      });
    }
  }

  // Keep only items that exist in at least one project (not built-in / global-only noise)
  const items = [];
  for (const entry of catalogMap.values()) {
    const projectInstalls = entry.installations.filter((i) => i.scope === 'project');
    if (projectInstalls.length === 0) continue;
    const otherProjects = projectInstalls.filter((i) => !samePath(i.projectDir, activeProjectDir));
    const latestInstallation = pickNewerInstallation(entry.installations);
    items.push({
      ...entry,
      version: latestInstallation?.version || entry.version,
      updatedAt: latestInstallation?.updatedAt || entry.updatedAt,
      latestInstallation,
      otherProjects,
      projectCount: projectInstalls.length,
      hasVersionDrift: detectVersionDrift(entry.installations),
    });
  }

  items.sort((a, b) => {
    // Missing in active project first, then by number of projects desc, then name
    if (a.inActiveProject !== b.inActiveProject) return a.inActiveProject ? 1 : -1;
    if (b.projectCount !== a.projectCount) return b.projectCount - a.projectCount;
    return a.name.localeCompare(b.name);
  });

  return {
    activeProjectDir: activeProjectDir ? path.resolve(activeProjectDir) : null,
    totalScannedProjects: scannedOthers.length,
    projectSummaries: projectSummaries.sort((a, b) => b.missingCount - a.missingCount),
    items,
  };
}

/**
 * Safely copies a skill or plugin from a project into Global (`globalSkillsDir` or `globalPluginsDir`).
 */
export async function copyItemToGlobal({
  sourcePath,
  kind = 'skill',
  itemId,
  globalSkillsDir,
  globalPluginsDir,
}) {
  assertSafeFolderName(itemId);
  const safeKind = kind === 'plugin' ? 'plugin' : 'skill';
  const resolvedSource = path.resolve(sourcePath);
  const srcStat = await fs.stat(resolvedSource).catch(() => null);
  if (!srcStat?.isDirectory()) {
    throw new Error('The source folder could not be found.');
  }

  const realSource = await fs.realpath(resolvedSource);
  const targetBase = safeKind === 'plugin' ? path.resolve(globalPluginsDir) : path.resolve(globalSkillsDir);
  const destDir = path.join(targetBase, itemId);

  if (samePath(destDir, realSource) || destDir.startsWith(realSource + path.sep)) {
    throw new Error('Cannot copy a folder into itself.');
  }

  const exists = await fs.access(destDir).then(() => true).catch(() => false);
  if (exists) {
    throw new Error(`"${itemId}" already exists in Global.`);
  }

  await fs.mkdir(targetBase, { recursive: true });
  try {
    await copyDirDereferencedSafe(realSource, destDir);
  } catch (err) {
    await fs.rm(destDir, { recursive: true, force: true }).catch(() => {});
    throw err;
  }
  return { itemId, kind: safeKind, destDir, scope: 'global' };
}

/**
 * Batch-copies multiple skills/plugins into the active project safely.
 */
export async function batchCopyToProject({
  items = [],
  activeProjectDir,
  isAllowedSource,
}) {
  const copied = [];
  const skipped = [];
  const errors = [];

  for (const item of items) {
    const kind = item?.kind === 'plugin' ? 'plugin' : 'skill';
    const itemId = String(item?.itemId || item?.id || '').trim();
    const sourcePath = String(item?.sourcePath || '').trim();
    if (!itemId || !sourcePath) {
      errors.push({ itemId: itemId || 'unknown', kind, error: 'Missing itemId or sourcePath.' });
      continue;
    }
    if (typeof isAllowedSource === 'function' && !isAllowedSource(sourcePath)) {
      errors.push({ itemId, kind, error: 'Source path is outside managed locations.' });
      continue;
    }
    try {
      const res = await copyItemToProject({ sourcePath, kind, itemId, activeProjectDir });
      copied.push(res);
    } catch (err) {
      if (err.message && err.message.includes('already exists')) {
        skipped.push({ itemId, kind, reason: err.message });
      } else {
        errors.push({ itemId, kind, error: err.message });
      }
    }
  }

  return { copied, skipped, errors };
}

/**
 * Propagates an updated skill or plugin from a managed source to all other projects (and optionally Global)
 * that currently have that same item installed. Always moves old target copies to Trash before overwriting.
 */
export async function propagateUpdateAcrossProjects({
  sourcePath,
  kind = 'skill',
  itemId,
  projects = [],
  globalSkillsDir = null,
  globalPluginsDir = null,
  includeGlobal = false,
  trashDir,
  isAllowedSource,
}) {
  assertSafeFolderName(itemId);
  const safeKind = kind === 'plugin' ? 'plugin' : 'skill';
  const resolvedSource = path.resolve(sourcePath);

  if (typeof isAllowedSource === 'function' && !isAllowedSource(resolvedSource)) {
    throw new Error('Source path is outside managed locations.');
  }
  const srcStat = await fs.stat(resolvedSource).catch(() => null);
  if (!srcStat?.isDirectory()) {
    throw new Error('The source folder could not be found.');
  }
  const realSource = await fs.realpath(resolvedSource);

  const candidates = [];
  for (const proj of projects || []) {
    if (!proj?.path) continue;
    const baseDir =
      safeKind === 'plugin'
        ? path.join(path.resolve(proj.path), '.agents', 'plugins')
        : path.join(path.resolve(proj.path), '.agents', 'skills');
    candidates.push({
      scope: 'project',
      projectName: proj.name || path.basename(proj.path),
      projectDir: path.resolve(proj.path),
      activePath: path.join(baseDir, itemId),
      disabledPath: path.join(baseDir, '_disabled', itemId),
    });
  }

  if (includeGlobal) {
    const gBase = safeKind === 'plugin' ? globalPluginsDir : globalSkillsDir;
    if (gBase) {
      candidates.push({
        scope: 'global',
        projectName: 'Global',
        projectDir: null,
        activePath: path.join(path.resolve(gBase), itemId),
        disabledPath: path.join(path.resolve(gBase), '_disabled', itemId),
      });
    }
  }

  const updated = [];
  const skipped = [];
  const errors = [];

  for (const target of candidates) {
    const activeExists = await fs.access(target.activePath).then(() => true).catch(() => false);
    const disabledExists = !activeExists && (await fs.access(target.disabledPath).then(() => true).catch(() => false));
    if (!activeExists && !disabledExists) continue;

    const destPath = activeExists ? target.activePath : target.disabledPath;
    const realDest = await fs.realpath(destPath).catch(() => path.resolve(destPath));
    if (samePath(realDest, realSource)) {
      skipped.push({ projectName: target.projectName, scope: target.scope, reason: 'Source installation' });
      continue;
    }

    try {
      await moveToTrash({
        targetPath: destPath,
        trashDir,
        label: `${itemId} (${target.projectName} backup before update)`,
        kind: safeKind,
      });
      await copyDirDereferencedSafe(realSource, destPath);
      updated.push({
        scope: target.scope,
        projectName: target.projectName,
        projectDir: target.projectDir,
        destPath,
        wasDisabled: disabledExists,
      });
    } catch (err) {
      errors.push({ projectName: target.projectName, scope: target.scope, error: err.message });
    }
  }

  return { itemId, kind: safeKind, sourcePath: resolvedSource, updated, skipped, errors };
}
