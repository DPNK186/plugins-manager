import fs from 'node:fs/promises';
import path from 'node:path';
import { createBackup } from './backups.mjs';
import { scanEnvironment } from './scanner.mjs';
import { PresetsStore, TagsStore, buildPresetItemsFromScan } from './tags-presets.mjs';
import {
  readPermissionsConfig,
  savePermissionsConfig,
  saveUserHooks,
  scanAllHooks,
} from './permissions-hooks.mjs';

export const SNAPSHOT_SCHEMA = 'agy-manager-snapshot-v1';

const SAFE_TOKEN_METRIC_KEYS = new Set([
  'tokens',
  'rulesTokenBudget',
  'customizationsTokenBudget',
  'estimatedRuleTokens',
  'tokenCount',
  'ruleWrapperTokens',
  'skillWrapperTokens',
  'tokenBudget',
]);

const SECRET_KEY_RE =
  /(?:^|_|-)(?:pat|secret|password|passwd|credential|credentials|authorization|bearer|cookie|client_secret|api[_-]?key|apikey|access[_-]?key|private[_-]?key|access[_-]?token|refresh[_-]?token|auth[_-]?token|github[_-]?token|oauth[_-]?token|token_value)$|(?:secret|password|passwd|private_?key|api_?key|credentials)/i;

const SECRET_VALUE_PATTERNS = [
  /github_pat_[A-Za-z0-9_]{12,}/g,
  /gh[pousr]_[A-Za-z0-9]{12,}/g,
  /sk-[A-Za-z0-9_-]{16,}/g,
  /AIza[0-9A-Za-z_-]{20,}/g,
  /AKIA[0-9A-Z]{16}/g,
  /-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z0-9 ]*PRIVATE KEY-----/g,
  /\bBearer\s+[A-Za-z0-9._-]{16,}/gi,
];

function redactSecretString(value) {
  let out = String(value);
  for (const pattern of SECRET_VALUE_PATTERNS) {
    out = out.replace(pattern, '[REDACTED]');
  }
  return out;
}

function isSensitiveKey(key, value) {
  if (!key || SAFE_TOKEN_METRIC_KEYS.has(key)) return false;
  if (/token/i.test(key) && typeof value === 'number') return false;
  if (key.toLowerCase() === 'token' && typeof value === 'string') return true;
  return SECRET_KEY_RE.test(key);
}

/**
 * Recursively strips secret keys and redacts credential-like strings from exported snapshots.
 */
export function stripSecretsFromObject(data) {
  if (data === null || data === undefined) return data;
  if (typeof data === 'string') return redactSecretString(data);
  if (typeof data !== 'object') return data;

  if (Array.isArray(data)) {
    return data.map((item) => stripSecretsFromObject(item));
  }

  const out = {};
  for (const [key, value] of Object.entries(data)) {
    if (isSensitiveKey(key, value)) {
      continue;
    }
    out[key] = stripSecretsFromObject(value);
  }
  return out;
}

async function readJsonSafe(filePath, fallback) {
  if (!filePath) return fallback;
  try {
    return JSON.parse(await fs.readFile(filePath, 'utf8'));
  } catch {
    return fallback;
  }
}

async function writeJsonWithBackup(filePath, payload, backupDir) {
  if (backupDir) {
    await createBackup(filePath, backupDir);
  }
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  await fs.writeFile(filePath, JSON.stringify(payload, null, 2), 'utf8');
}

async function readRuleTemplatesDir(rulesDir) {
  if (!rulesDir) return [];
  let entries = [];
  try {
    entries = await fs.readdir(rulesDir, { withFileTypes: true });
  } catch {
    return [];
  }
  const templates = [];
  for (const entry of entries.slice(0, 50)) {
    if (!entry.isFile() || !entry.name.endsWith('.md')) continue;
    const full = path.join(rulesDir, entry.name);
    try {
      const content = await fs.readFile(full, 'utf8');
      if (Buffer.byteLength(content, 'utf8') > 64 * 1024) continue;
      templates.push({ fileName: entry.name, content });
    } catch {
      // Skip unreadable file
    }
  }
  return templates;
}

function summarizeSnapshot(snapshot = {}) {
  const pluginsCount = Object.keys(snapshot?.plugins || {}).length;
  const presetsCount = Array.isArray(snapshot?.presets) ? snapshot.presets.length : 0;
  const hooksGlobal = Array.isArray(snapshot?.hooks?.global) ? snapshot.hooks.global.length : 0;
  const hooksProject = Array.isArray(snapshot?.hooks?.project) ? snapshot.hooks.project.length : 0;
  return {
    pluginsCount,
    presetsCount,
    hooksCount: hooksGlobal + hooksProject,
    customAgentsCount: Array.isArray(snapshot?.customAgents) ? snapshot.customAgents.length : 0,
    customRegistriesCount: Array.isArray(snapshot?.customRegistries) ? snapshot.customRegistries.length : 0,
  };
}

/**
 * Exports a clean, shareable `agy-manager-snapshot-v1` JSON object with zero secrets.
 */
export async function exportSnapshot({ paths, projectDir, scanResult = null } = {}) {
  const activeProjectDir = path.resolve(projectDir || paths.defaultProjectDir);
  const scan =
    scanResult ||
    (await scanEnvironment({
      geminiDir: paths.geminiDir,
      dataDir: paths.dataDir,
      defaultProjectDir: paths.defaultProjectDir,
      projectDir: activeProjectDir,
    }));

  const tagsStore = new TagsStore(paths.tagsFile);
  const presetsStore = new PresetsStore(paths.presetsFile);

  const [
    configJson,
    projectSkillsJson,
    tagsData,
    presetsList,
    permissionsData,
    hooksData,
    customRegistriesRaw,
    customAgentsRaw,
    prefsRaw,
    globalRules,
    projectRules,
  ] = await Promise.all([
    readJsonSafe(paths.configJsonPath, {}),
    readJsonSafe(path.join(activeProjectDir, '.agents', 'skills.json'), {}),
    tagsStore.getAll(),
    presetsStore.list(),
    readPermissionsConfig({ geminiDir: paths.geminiDir, projectDir: activeProjectDir }),
    scanAllHooks({ geminiDir: paths.geminiDir, pluginsDir: paths.pluginsDir, projectDir: activeProjectDir }),
    readJsonSafe(paths.customRegistriesFile, { sources: [] }),
    readJsonSafe(paths.customAgentsFile, { agents: [] }),
    readJsonSafe(paths.preferencesFile, {}),
    readRuleTemplatesDir(paths.globalRulesDir),
    readRuleTemplatesDir(path.join(activeProjectDir, '.agents', 'rules')),
  ]);

  const plugins = {};
  for (const [id, entry] of Object.entries(configJson?.plugins || {})) {
    plugins[id] = { enabled: entry?.enabled !== false };
  }

  const snapshot = {
    schema: SNAPSHOT_SCHEMA,
    exportedAt: new Date().toISOString(),
    projectDir: activeProjectDir,
    plugins,
    projectSkillsConfig: {
      projectOnly: Boolean(projectSkillsJson?.projectOnly),
      exclude: Array.isArray(projectSkillsJson?.exclude) ? projectSkillsJson.exclude : [],
    },
    skillsState: {
      global: (scan.globalSkills || []).map((s) => ({ id: s.id, enabled: Boolean(s.enabled) })),
      project: (scan.projectSkills || []).map((s) => ({ id: s.id, enabled: Boolean(s.enabled) })),
    },
    tags: tagsData,
    presets: presetsList,
    permissions: {
      global: permissionsData.global.config,
      project: permissionsData.project.config,
    },
    hooks: {
      global: hooksData.userHooks.global.map(({ event, matcher, command, description, enabled }) => ({
        event,
        matcher,
        command,
        description,
        enabled,
      })),
      project: hooksData.userHooks.project.map(({ event, matcher, command, description, enabled }) => ({
        event,
        matcher,
        command,
        description,
        enabled,
      })),
    },
    customRegistries: Array.isArray(customRegistriesRaw)
      ? customRegistriesRaw
      : customRegistriesRaw?.sources || [],
    customAgents: Array.isArray(customAgentsRaw) ? customAgentsRaw : customAgentsRaw?.agents || [],
    ruleTemplates: {
      global: globalRules,
      project: projectRules,
    },
    preferences: {
      uiMode: prefsRaw?.uiMode === 'advanced' ? 'advanced' : 'simple',
      tooltipsEnabled: prefsRaw?.tooltipsEnabled !== false,
      language: typeof prefsRaw?.language === 'string' ? prefsRaw.language : 'en',
      autoBackupEnabled: Boolean(prefsRaw?.autoBackupEnabled),
    },
  };

  return stripSecretsFromObject(snapshot);
}

/**
 * Validates a snapshot JSON object and computes a dry-run diff preview without modifying disk.
 */
export async function previewSnapshotImport({ snapshot, paths, projectDir } = {}) {
  if (!snapshot || typeof snapshot !== 'object' || Array.isArray(snapshot)) {
    throw new Error('Snapshot must be a valid JSON object.');
  }
  if (snapshot.schema !== SNAPSHOT_SCHEMA) {
    throw new Error(`Unsupported snapshot schema. Expected "${SNAPSHOT_SCHEMA}".`);
  }

  const activeProjectDir = path.resolve(projectDir || paths.defaultProjectDir);
  const tagsStore = new TagsStore(paths.tagsFile);
  const presetsStore = new PresetsStore(paths.presetsFile);

  const [configJson, currentTags, currentPresets, currentRegistries, currentAgents] = await Promise.all([
    readJsonSafe(paths.configJsonPath, {}),
    tagsStore.getAll(),
    presetsStore.list(),
    readJsonSafe(paths.customRegistriesFile, { sources: [] }),
    readJsonSafe(paths.customAgentsFile, { agents: [] }),
  ]);

  const pluginsChanges = [];
  for (const [id, entry] of Object.entries(snapshot.plugins || {})) {
    const nextEnabled = entry?.enabled !== false;
    const prevEnabled = configJson?.plugins?.[id]?.enabled;
    if (prevEnabled !== nextEnabled) {
      pluginsChanges.push({ id, from: prevEnabled ?? null, to: nextEnabled });
    }
  }

  const existingPresetIds = new Set(currentPresets.map((p) => p.id));
  const incomingPresets = Array.isArray(snapshot.presets) ? snapshot.presets : [];
  const presetsToAdd = incomingPresets.filter((p) => p?.id && !existingPresetIds.has(p.id));

  const existingTagIds = new Set((currentTags.tags || []).map((t) => t.id));
  const incomingTags = Array.isArray(snapshot.tags?.tags) ? snapshot.tags.tags : [];
  const tagsToAdd = incomingTags.filter((t) => t?.id && !existingTagIds.has(t.id));

  const regList = Array.isArray(currentRegistries) ? currentRegistries : currentRegistries?.sources || [];
  const existingRegSlugs = new Set(regList.map((r) => String(r.slug || `${r.owner}/${r.repo}`).toLowerCase()));
  const incomingRegs = Array.isArray(snapshot.customRegistries) ? snapshot.customRegistries : [];
  const customRegistriesToAdd = incomingRegs.filter(
    (r) => r && !existingRegSlugs.has(String(r.slug || `${r.owner}/${r.repo}`).toLowerCase())
  );

  const agentList = Array.isArray(currentAgents) ? currentAgents : currentAgents?.agents || [];
  const existingAgentIds = new Set(agentList.map((a) => a.id));
  const incomingAgents = Array.isArray(snapshot.customAgents) ? snapshot.customAgents : [];
  const customAgentsToAdd = incomingAgents.filter((a) => a?.id && !existingAgentIds.has(a.id));

  const globalRulesCount = Array.isArray(snapshot.ruleTemplates?.global) ? snapshot.ruleTemplates.global.length : 0;
  const projectRulesCount = Array.isArray(snapshot.ruleTemplates?.project) ? snapshot.ruleTemplates.project.length : 0;

  return {
    ok: true,
    valid: true,
    schema: snapshot.schema,
    exportedAt: snapshot.exportedAt || null,
    targetProjectDir: activeProjectDir,
    changes: {
      pluginsChanges,
      presetsToAdd: presetsToAdd.map((p) => ({ id: p.id, name: p.name })),
      tagsToAdd: tagsToAdd.map((t) => ({ id: t.id, name: t.name })),
      customRegistriesToAdd: customRegistriesToAdd.map((r) => r.slug || `${r.owner}/${r.repo}`),
      customAgentsToAdd: customAgentsToAdd.map((a) => ({ id: a.id, name: a.name })),
      hasGlobalPermissions: Boolean(snapshot.permissions?.global),
      hasProjectPermissions: Boolean(snapshot.permissions?.project),
      globalHooksCount: Array.isArray(snapshot.hooks?.global) ? snapshot.hooks.global.length : 0,
      projectHooksCount: Array.isArray(snapshot.hooks?.project) ? snapshot.hooks.project.length : 0,
      ruleTemplatesCount: globalRulesCount + projectRulesCount,
    },
    counts: {
      pluginsChanges: pluginsChanges.length,
      presetsToAdd: presetsToAdd.length,
      tagsToAdd: tagsToAdd.length,
      customRegistriesToAdd: customRegistriesToAdd.length,
      customAgentsToAdd: customAgentsToAdd.length,
      ruleTemplates: globalRulesCount + projectRulesCount,
    },
    warnings: [],
  };
}

function assertSafeRuleFileName(fileName) {
  const clean = path.basename(String(fileName || '').trim());
  if (!clean || clean !== String(fileName || '').trim() || !clean.endsWith('.md') || clean.includes('..')) {
    throw new Error(`Unsafe rule template filename "${fileName}".`);
  }
  return clean;
}

/**
 * Imports a validated snapshot after automatically creating a local safety backup archive.
 */
export async function importSnapshot({
  snapshot,
  paths,
  projectDir,
  createSafetyArchive = true,
} = {}) {
  const sanitized = stripSecretsFromObject(snapshot);
  await previewSnapshotImport({ snapshot: sanitized, paths, projectDir });
  const activeProjectDir = path.resolve(projectDir || paths.defaultProjectDir);

  let safetyArchive = null;
  if (createSafetyArchive) {
    const created = await createLocalArchive({
      paths,
      projectDir: activeProjectDir,
      label: 'Pre-import safety backup',
    });
    safetyArchive = created.archive;
  }

  const appliedCounts = {
    plugins: 0,
    presets: 0,
    tags: 0,
    permissions: 0,
    hooks: 0,
    customRegistries: 0,
    customAgents: 0,
    ruleTemplates: 0,
  };

  if (sanitized.plugins && typeof sanitized.plugins === 'object') {
    const currentCfg = await readJsonSafe(paths.configJsonPath, {});
    if (!currentCfg.plugins || typeof currentCfg.plugins !== 'object') currentCfg.plugins = {};
    for (const [pluginId, entry] of Object.entries(sanitized.plugins)) {
      currentCfg.plugins[pluginId] = {
        ...(currentCfg.plugins[pluginId] || {}),
        enabled: entry?.enabled !== false,
      };
      appliedCounts.plugins += 1;
    }
    await writeJsonWithBackup(paths.configJsonPath, currentCfg, paths.backupDir);
  }

  if (sanitized.projectSkillsConfig && typeof sanitized.projectSkillsConfig === 'object') {
    const skillsJsonPath = path.join(activeProjectDir, '.agents', 'skills.json');
    const currentSkills = await readJsonSafe(skillsJsonPath, {});
    const nextSkills = {
      ...currentSkills,
      projectOnly: Boolean(sanitized.projectSkillsConfig.projectOnly),
      exclude: Array.isArray(sanitized.projectSkillsConfig.exclude)
        ? sanitized.projectSkillsConfig.exclude.map(String)
        : currentSkills.exclude || [],
    };
    await writeJsonWithBackup(skillsJsonPath, nextSkills, paths.backupDir);
  }

  if (sanitized.tags && typeof sanitized.tags === 'object') {
    const currentTags = await readJsonSafe(paths.tagsFile, { tags: [], assignments: {} });
    const mergedTags = [...(currentTags.tags || [])];
    const tagIds = new Set(mergedTags.map((t) => t.id));
    for (const t of sanitized.tags.tags || []) {
      if (t?.id && !tagIds.has(t.id)) {
        mergedTags.push(t);
        tagIds.add(t.id);
        appliedCounts.tags += 1;
      }
    }
    const mergedAssignments = { ...(currentTags.assignments || {}) };
    for (const [itemKey, ids] of Object.entries(sanitized.tags.assignments || {})) {
      const nextIds = Array.from(new Set([...(mergedAssignments[itemKey] || []), ...(Array.isArray(ids) ? ids : [])]));
      mergedAssignments[itemKey] = nextIds;
    }
    await writeJsonWithBackup(
      paths.tagsFile,
      { tags: mergedTags, assignments: mergedAssignments },
      paths.backupDir
    );
  }

  if (Array.isArray(sanitized.presets)) {
    const currentPresetsRaw = await readJsonSafe(paths.presetsFile, { presets: [] });
    const mergedPresets = [...(currentPresetsRaw.presets || [])];
    const presetIds = new Set(mergedPresets.map((p) => p.id));
    for (const p of sanitized.presets) {
      if (p?.id && !presetIds.has(p.id)) {
        mergedPresets.push(p);
        presetIds.add(p.id);
        appliedCounts.presets += 1;
      }
    }
    await writeJsonWithBackup(paths.presetsFile, { presets: mergedPresets }, paths.backupDir);
  }

  if (Array.isArray(sanitized.customRegistries)) {
    const currentRaw = await readJsonSafe(paths.customRegistriesFile, { sources: [] });
    const list = Array.isArray(currentRaw) ? currentRaw : currentRaw?.sources || [];
    const seen = new Set(list.map((r) => String(r.slug || `${r.owner}/${r.repo}`).toLowerCase()));
    for (const r of sanitized.customRegistries) {
      const slug = String(r?.slug || (r?.owner && r?.repo ? `${r.owner}/${r.repo}` : '')).toLowerCase();
      if (!slug || seen.has(slug)) continue;
      list.push(r);
      seen.add(slug);
      appliedCounts.customRegistries += 1;
    }
    await writeJsonWithBackup(paths.customRegistriesFile, { sources: list }, paths.backupDir);
  }

  if (Array.isArray(sanitized.customAgents)) {
    const currentRaw = await readJsonSafe(paths.customAgentsFile, { agents: [] });
    const list = Array.isArray(currentRaw) ? currentRaw : currentRaw?.agents || [];
    const seen = new Set(list.map((a) => a.id));
    for (const a of sanitized.customAgents) {
      if (!a?.id || seen.has(a.id)) continue;
      list.push(a);
      seen.add(a.id);
      appliedCounts.customAgents += 1;
    }
    await writeJsonWithBackup(paths.customAgentsFile, { version: 1, agents: list }, paths.backupDir);
  }

  if (sanitized.permissions?.global) {
    await savePermissionsConfig({
      scope: 'global',
      config: sanitized.permissions.global,
      geminiDir: paths.geminiDir,
      projectDir: activeProjectDir,
      backupDir: paths.backupDir,
    });
    appliedCounts.permissions += 1;
  }
  if (sanitized.permissions?.project) {
    await savePermissionsConfig({
      scope: 'project',
      config: sanitized.permissions.project,
      geminiDir: paths.geminiDir,
      projectDir: activeProjectDir,
      backupDir: paths.backupDir,
    });
    appliedCounts.permissions += 1;
  }

  if (Array.isArray(sanitized.hooks?.global)) {
    await saveUserHooks({
      scope: 'global',
      hooks: sanitized.hooks.global,
      geminiDir: paths.geminiDir,
      projectDir: activeProjectDir,
      backupDir: paths.backupDir,
    });
    appliedCounts.hooks += sanitized.hooks.global.length;
  }
  if (Array.isArray(sanitized.hooks?.project)) {
    await saveUserHooks({
      scope: 'project',
      hooks: sanitized.hooks.project,
      geminiDir: paths.geminiDir,
      projectDir: activeProjectDir,
      backupDir: paths.backupDir,
    });
    appliedCounts.hooks += sanitized.hooks.project.length;
  }

  if (sanitized.ruleTemplates && typeof sanitized.ruleTemplates === 'object') {
    for (const tpl of sanitized.ruleTemplates.global || []) {
      const safeName = assertSafeRuleFileName(tpl.fileName);
      const dest = path.join(paths.globalRulesDir, safeName);
      if (paths.backupDir) await createBackup(dest, paths.backupDir);
      await fs.mkdir(path.dirname(dest), { recursive: true });
      await fs.writeFile(dest, String(tpl.content || ''), 'utf8');
      appliedCounts.ruleTemplates += 1;
    }
    const projRulesDir = path.join(activeProjectDir, '.agents', 'rules');
    for (const tpl of sanitized.ruleTemplates.project || []) {
      const safeName = assertSafeRuleFileName(tpl.fileName);
      const dest = path.join(projRulesDir, safeName);
      if (paths.backupDir) await createBackup(dest, paths.backupDir);
      await fs.mkdir(path.dirname(dest), { recursive: true });
      await fs.writeFile(dest, String(tpl.content || ''), 'utf8');
      appliedCounts.ruleTemplates += 1;
    }
  }

  return {
    ok: true,
    safetyArchive,
    appliedCounts,
    message: 'Snapshot imported safely (previous configuration backed up first).',
  };
}

/**
 * Captures an existing manual `.gemini` / `.agents` setup into a clean baseline archive and saved preset.
 */
export async function migrateManualSetup({ paths, projectDir, scanResult = null } = {}) {
  const activeProjectDir = path.resolve(projectDir || paths.defaultProjectDir);
  const scan =
    scanResult ||
    (await scanEnvironment({
      geminiDir: paths.geminiDir,
      dataDir: paths.dataDir,
      defaultProjectDir: paths.defaultProjectDir,
      projectDir: activeProjectDir,
    }));

  const archiveResult = await createLocalArchive({
    paths,
    projectDir: activeProjectDir,
    label: 'Migrated manual setup baseline',
    scanResult: scan,
  });

  const presetsStore = new PresetsStore(paths.presetsFile);
  const existing = await presetsStore.list();
  const baseName = 'Migrated Baseline';
  let name = baseName;
  let n = 2;
  while (existing.some((p) => String(p.name || '').toLowerCase() === name.toLowerCase())) {
    name = `${baseName} ${n}`;
    n += 1;
  }

  const preset = await presetsStore.savePreset({
    name,
    scope: 'global',
    items: buildPresetItemsFromScan({ scanResult: scan, scope: 'global' }),
  });

  return {
    ok: true,
    archive: archiveResult.archive,
    preset,
    summary: archiveResult.archive.summary,
    message: `Captured your existing setup into archive "${archiveResult.archive.id}" and saved preset "${preset.name}".`,
  };
}

/**
 * Creates a timestamped local backup archive in `.local-data/archives/`.
 */
export async function createLocalArchive({
  paths,
  projectDir,
  label = 'Manual backup',
  scanResult = null,
} = {}) {
  const snapshot = await exportSnapshot({ paths, projectDir, scanResult });
  const createdAt = new Date().toISOString();
  const stamp = createdAt.replace(/[:.]/g, '-');
  const id = `archive-${stamp}`;
  const filePath = path.join(paths.archivesDir, `${id}.json`);
  const record = {
    id,
    label: String(label || 'Manual backup').trim(),
    createdAt,
    snapshot,
  };

  const serialized = JSON.stringify(record, null, 2);
  await fs.mkdir(paths.archivesDir, { recursive: true });
  await fs.writeFile(filePath, serialized, 'utf8');

  return {
    ok: true,
    archive: {
      id,
      label: record.label,
      createdAt,
      filePath,
      sizeBytes: Buffer.byteLength(serialized, 'utf8'),
      summary: summarizeSnapshot(snapshot),
    },
  };
}

/**
 * Lists local backup archives in `.local-data/archives/`, newest first.
 */
export async function listLocalArchives({ archivesDir } = {}) {
  if (!archivesDir) return [];
  let entries = [];
  try {
    entries = await fs.readdir(archivesDir, { withFileTypes: true });
  } catch {
    return [];
  }

  const archives = [];
  for (const entry of entries) {
    if (!entry.isFile() || !entry.name.endsWith('.json')) continue;
    const full = path.join(archivesDir, entry.name);
    try {
      const stat = await fs.stat(full);
      const parsed = JSON.parse(await fs.readFile(full, 'utf8'));
      const id = String(parsed.id || entry.name.replace(/\.json$/, ''));
      archives.push({
        id,
        label: parsed.label || 'Backup archive',
        createdAt: parsed.createdAt || stat.mtime.toISOString(),
        sizeBytes: stat.size,
        summary: summarizeSnapshot(parsed.snapshot || {}),
      });
    } catch {
      // Skip corrupt archive
    }
  }

  archives.sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
  return archives;
}

/**
 * Restores a saved local archive after taking a safety backup of the current setup.
 */
export async function restoreLocalArchive({ archiveId, paths, projectDir } = {}) {
  const cleanId = String(archiveId || '').trim().replace(/\.json$/, '');
  if (!cleanId || !/^[A-Za-z0-9_.-]+$/.test(cleanId) || cleanId.includes('..')) {
    throw new Error('Invalid backup archive ID.');
  }

  const filePath = path.join(paths.archivesDir, `${cleanId}.json`);
  let parsed;
  try {
    parsed = JSON.parse(await fs.readFile(filePath, 'utf8'));
  } catch {
    throw new Error('Could not find that local backup archive.');
  }

  const snapshot = parsed?.snapshot;
  const imported = await importSnapshot({
    snapshot,
    paths,
    projectDir,
    createSafetyArchive: true,
  });

  return {
    ok: true,
    restoredArchiveId: cleanId,
    label: parsed.label || cleanId,
    ...imported,
    message: `Restored local backup "${parsed.label || cleanId}" safely.`,
  };
}
