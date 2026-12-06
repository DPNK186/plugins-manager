import fs from 'node:fs/promises';
import path from 'node:path';
import { createBackup } from './backups.mjs';
import { APP_ROOT } from './config.mjs';
import { isProtectedSelfPlugin, resolveProtectedSelfIds } from './self-protection.mjs';
import { toggleProjectPluginEnabled, toggleStandaloneSkill } from './toggles.mjs';

export const TAG_COLORS = ['blue', 'emerald', 'amber', 'violet', 'rose', 'slate'];

async function readJsonSafe(filePath, fallback) {
  try {
    return JSON.parse(await fs.readFile(filePath, 'utf8'));
  } catch {
    return fallback;
  }
}

async function writeJsonSafe(filePath, data) {
  const resolved = path.resolve(filePath);
  await fs.mkdir(path.dirname(resolved), { recursive: true });
  await fs.writeFile(resolved, JSON.stringify(data, null, 2), 'utf8');
}

function slugify(value) {
  return String(value || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '') || 'item';
}

/**
 * Manages custom user-defined tags and item tag assignments in `.local-data/tags.json`.
 */
export class TagsStore {
  constructor(filePath) {
    this.filePath = filePath;
  }

  async getAll() {
    const raw = await readJsonSafe(this.filePath, { tags: [], assignments: {} });
    const tags = Array.isArray(raw.tags) ? raw.tags : [];
    const assignments =
      raw.assignments && typeof raw.assignments === 'object' && !Array.isArray(raw.assignments)
        ? raw.assignments
        : {};
    return { tags, assignments };
  }

  async createTag({ name, color = 'blue' }) {
    const cleanName = String(name || '').trim();
    if (!cleanName) {
      throw new Error('Please enter a tag name.');
    }
    const safeColor = TAG_COLORS.includes(color) ? color : 'blue';
    const data = await this.getAll();

    const dup = data.tags.find((t) => t.name.toLowerCase() === cleanName.toLowerCase());
    if (dup) {
      return { tag: dup, tags: data.tags, assignments: data.assignments };
    }

    const baseId = `tag:${slugify(cleanName)}`;
    let id = baseId;
    let suffix = 2;
    while (data.tags.some((t) => t.id === id)) {
      id = `${baseId}-${suffix}`;
      suffix += 1;
    }

    const tag = { id, name: cleanName, color: safeColor };
    data.tags.push(tag);
    await writeJsonSafe(this.filePath, data);
    return { tag, tags: data.tags, assignments: data.assignments };
  }

  async deleteTag(tagId) {
    const id = String(tagId || '').trim();
    const data = await this.getAll();
    data.tags = data.tags.filter((t) => t.id !== id);
    for (const [watchKey, list] of Object.entries(data.assignments)) {
      if (!Array.isArray(list)) {
        delete data.assignments[watchKey];
        continue;
      }
      const next = list.filter((x) => x !== id);
      if (next.length > 0) data.assignments[watchKey] = next;
      else delete data.assignments[watchKey];
    }
    await writeJsonSafe(this.filePath, data);
    return data;
  }

  async assignTag({ watchKey, tagId, assigned = true }) {
    const key = String(watchKey || '').trim();
    const id = String(tagId || '').trim();
    if (!key || !id) {
      throw new Error('Missing item key or tag id.');
    }
    const data = await this.getAll();
    if (assigned && !data.tags.some((t) => t.id === id)) {
      throw new Error('That tag no longer exists.');
    }
    const current = new Set(Array.isArray(data.assignments[key]) ? data.assignments[key] : []);
    if (assigned) current.add(id);
    else current.delete(id);

    if (current.size > 0) data.assignments[key] = Array.from(current);
    else delete data.assignments[key];

    await writeJsonSafe(this.filePath, data);
    return data;
  }
}

/**
 * Manages saved Global and Project scenario presets in `.local-data/presets.json`.
 */
export class PresetsStore {
  constructor(filePath) {
    this.filePath = filePath;
  }

  async list() {
    const raw = await readJsonSafe(this.filePath, { presets: [] });
    return Array.isArray(raw.presets) ? raw.presets : [];
  }

  async get(presetId) {
    const presets = await this.list();
    return presets.find((p) => p.id === presetId) || null;
  }

  async savePreset({ name, scope = 'global', projectDir = null, items = {} }) {
    const cleanName = String(name || '').trim();
    if (!cleanName) {
      throw new Error('Please enter a preset name.');
    }
    const cleanScope = scope === 'project' ? 'project' : 'global';
    const presets = await this.list();
    const baseId = `preset:${slugify(cleanName)}`;
    let id = baseId;
    let suffix = 2;
    while (presets.some((p) => p.id === id)) {
      id = `${baseId}-${suffix}`;
      suffix += 1;
    }

    const preset = {
      id,
      name: cleanName,
      scope: cleanScope,
      projectDir: cleanScope === 'project' && projectDir ? path.resolve(projectDir) : null,
      createdAt: new Date().toISOString(),
      items: items && typeof items === 'object' ? items : {},
    };
    presets.push(preset);
    await writeJsonSafe(this.filePath, { presets });
    return preset;
  }

  async deletePreset(presetId) {
    const id = String(presetId || '').trim();
    const presets = (await this.list()).filter((p) => p.id !== id);
    await writeJsonSafe(this.filePath, { presets });
    return presets;
  }
}

/**
 * Captures the active/paused state of Global or Project items from a scan payload.
 */
export function buildPresetItemsFromScan({ scanResult, scope = 'global' }) {
  if (scope === 'project') {
    const projectPlugins = {};
    for (const p of scanResult.plugins || []) {
      if (p.scope === 'project') projectPlugins[p.id] = Boolean(p.enabled);
    }
    const projectSkills = {};
    for (const s of scanResult.projectSkills || []) {
      projectSkills[s.id] = Boolean(s.enabled);
    }
    const excludedPluginSkills = [];
    for (const p of scanResult.plugins || []) {
      for (const s of p.skills || []) {
        if (s.excludedInProject) excludedPluginSkills.push(`${p.id}:${s.id}`);
      }
    }
    return { projectPlugins, projectSkills, excludedPluginSkills: excludedPluginSkills.sort() };
  }

  const plugins = {};
  for (const p of scanResult.plugins || []) {
    if (p.scope !== 'project') plugins[p.id] = Boolean(p.enabled);
  }
  const globalSkills = {};
  for (const s of scanResult.globalSkills || []) {
    globalSkills[s.id] = Boolean(s.enabled);
  }
  return { plugins, globalSkills };
}

async function toggleSkillIfPresent(skillsDir, skillId, targetEnabled) {
  const activePath = path.join(skillsDir, skillId);
  const disabledPath = path.join(skillsDir, '_disabled', skillId);
  const srcPath = targetEnabled ? disabledPath : activePath;
  const destPath = targetEnabled ? activePath : disabledPath;
  const srcExists = await fs.access(srcPath).then(() => true).catch(() => false);
  const destExists = await fs.access(destPath).then(() => true).catch(() => false);
  if (srcExists && !destExists) {
    await toggleStandaloneSkill({ skillsDir, skillId, enabled: Boolean(targetEnabled) });
    return true;
  }
  return false;
}

async function toggleProjectPluginIfPresent(projectDir, pluginId, targetEnabled) {
  const pluginsDir = path.join(projectDir, '.agents', 'plugins');
  const activePath = path.join(pluginsDir, pluginId);
  const disabledPath = path.join(pluginsDir, '_disabled', pluginId);
  const srcPath = targetEnabled ? disabledPath : activePath;
  const destPath = targetEnabled ? activePath : disabledPath;
  const srcExists = await fs.access(srcPath).then(() => true).catch(() => false);
  const destExists = await fs.access(destPath).then(() => true).catch(() => false);
  if (srcExists && !destExists) {
    await toggleProjectPluginEnabled({ projectDir, pluginId, enabled: Boolean(targetEnabled) });
    return true;
  }
  return false;
}

/**
 * Applies a saved Global or Project preset safely with automatic `.bak` backups.
 */
export async function applyPreset({ preset, paths, projectDir }) {
  if (!preset || typeof preset !== 'object') {
    throw new Error('Preset not found.');
  }

  let appliedCount = 0;
  const items = preset.items || {};

  if (preset.scope === 'global') {
    const config = await readJsonSafe(paths.configJsonPath, {});
    const desiredPlugins = Object.entries(items.plugins || {});
    if (desiredPlugins.length > 0) {
      const protectedInfo = await resolveProtectedSelfIds({
        appRoot: paths.appRoot || APP_ROOT,
        pluginsDir: paths.pluginsDir,
        sidecarDir: paths.sidecarDir,
      });
      let configDirty = false;
      if (!config.plugins || typeof config.plugins !== 'object') config.plugins = {};
      for (const [pluginId, enabled] of desiredPlugins) {
        if (!enabled && isProtectedSelfPlugin(pluginId, protectedInfo)) continue;
        const pluginDirExists = await fs
          .access(path.join(paths.pluginsDir, pluginId))
          .then(() => true)
          .catch(() => false);
        if (!pluginDirExists && !config.plugins[pluginId]) continue;
        if (config.plugins[pluginId]?.enabled !== Boolean(enabled)) {
          config.plugins[pluginId] = { ...(config.plugins[pluginId] || {}), enabled: Boolean(enabled) };
          configDirty = true;
          appliedCount += 1;
        }
      }
      if (configDirty) {
        await createBackup(paths.configJsonPath, paths.backupDir);
        await writeJsonSafe(paths.configJsonPath, config);
      }
    }

    for (const [skillId, enabled] of Object.entries(items.globalSkills || {})) {
      if (await toggleSkillIfPresent(paths.globalSkillsDir, skillId, enabled)) {
        appliedCount += 1;
      }
    }

    return { ok: true, appliedCount, preset };
  }

  const targetProject = path.resolve(projectDir || preset.projectDir || '');
  if (!targetProject) {
    throw new Error('Please choose a valid project folder first.');
  }

  const projSkillsDir = path.join(targetProject, '.agents', 'skills');
  for (const [skillId, enabled] of Object.entries(items.projectSkills || {})) {
    if (await toggleSkillIfPresent(projSkillsDir, skillId, enabled)) {
      appliedCount += 1;
    }
  }

  for (const [pluginId, enabled] of Object.entries(items.projectPlugins || {})) {
    if (await toggleProjectPluginIfPresent(targetProject, pluginId, enabled)) {
      appliedCount += 1;
    }
  }

  if (Array.isArray(items.excludedPluginSkills)) {
    const skillsJsonPath = path.join(targetProject, '.agents', 'skills.json');
    await createBackup(skillsJsonPath, paths.backupDir);
    const cfg = await readJsonSafe(skillsJsonPath, {});
    cfg.exclude = Array.from(new Set(items.excludedPluginSkills.map(String))).sort();
    await writeJsonSafe(skillsJsonPath, cfg);
    appliedCount += 1;
  }

  return { ok: true, appliedCount, preset };
}
