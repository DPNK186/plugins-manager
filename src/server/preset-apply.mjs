import path from 'node:path';
import { APP_ROOT } from './config.mjs';
import { isProtectedSelfPlugin, resolveProtectedSelfIds } from './self-protection.mjs';
import {
  togglePluginEnabled,
  toggleProjectPluginEnabled,
  toggleProjectPluginSkill,
  toggleStandaloneSkill,
} from './toggles.mjs';
import { ts, normalizeLang } from './i18n-server.mjs';

export const PRESET_APPLY_SCHEMA = 'skills-manager-preset-v1';

/**
 * Builds a copy-paste prompt for ChatGPT, Gemini, Claude, or DeepSeek that asks for
 * plain-English advice plus a strict `skills-manager-preset-v1` fenced JSON block.
 */
export function buildCrossAiSetupPrompt({ scanResult = {}, projectDir = '', goal = '', lang = 'en' } = {}) {
  const isVi = normalizeLang(lang) === 'vi';
  const onWord = ts(lang, 'common.on', {}, 'On');
  const pausedWord = ts(lang, 'common.paused', {}, 'Paused');
  const folderLabel = path.basename(projectDir || '') || projectDir || 'current-project';
  const pluginLines = (scanResult.plugins || []).map((p) => {
    const subIds = (p.skills || []).map((s) => `${p.id}/${s.id}${s.excludedInProject ? (isVi ? ' (đã loại trừ)' : ' (excluded)') : ''}`);
    const subPreview =
      subIds.length > 0 ? ` — ${isVi ? 'sub-skill' : 'sub-skills'}: ${subIds.slice(0, 12).join(', ')}${subIds.length > 12 ? ` (+${subIds.length - 12}${isVi ? ' nữa' : ' more'})` : ''}` : '';
    return `- Plugin "${p.id}" [${p.scope || 'global'}, ${p.enabled ? onWord : pausedWord}]${subPreview}`;
  });
  const skillLines = [
    ...(scanResult.globalSkills || []).map((s) => `- Global skill "${s.id}" [${s.enabled ? onWord : pausedWord}]: ${s.description || ''}`),
    ...(scanResult.projectSkills || []).map((s) => `- ${isVi ? 'Project skill' : 'Project skill'} "${s.id}" [${s.enabled ? onWord : pausedWord}]: ${s.description || ''}`),
  ];

  if (isVi) {
    return [
      `Tôi đang thiết lập không gian làm việc Antigravity cho dự án "${folderLabel}".`,
      goal ? `Mục tiêu của tôi cho dự án này: ${String(goal).trim()}` : 'Hãy gợi ý một cấu hình công cụ gọn nhẹ, ít xao nhãng cho không gian làm việc này.',
      '',
      'Dưới đây là các Plugin, sub-skill đi kèm và Skill riêng lẻ hiện đang cài:',
      ...(pluginLines.length > 0 ? pluginLines : ['- (Chưa cài Plugin nào)']),
      ...(skillLines.length > 0 ? skillLines : ['- (Chưa cài Skill riêng lẻ nào)']),
      '',
      'Hãy trả lời thành 2 phần bằng tiếng Việt:',
      '1. Giải thích ngắn gọn, dễ hiểu nên giữ Bật mục nào và Tắt mục nào để nằm gọn dưới ngân sách 20.000 Token (chọn đích danh từng mục "plugin/sub-skill" trong các gói lớn thay vì bật nguyên cả gói cồng kềnh).',
      '2. Một khối JSON duy nhất theo đúng schema sau (chỉ tham chiếu đúng các ID trong danh sách trên):',
      '```json',
      '{',
      `  "schema": "${PRESET_APPLY_SCHEMA}",`,
      '  "enable": ["plugin/sub-skill", "standalone-skill-id"],',
      '  "disable": ["unused-plugin-id", "mega-bundle/unused-sub-skill"],',
      '  "hide": ["unrelated-item-id"]',
      '}',
      '```',
    ].join('\n');
  }

  return [
    `I am setting up my Antigravity workspace for project "${folderLabel}".`,
    goal ? `My goal for this project: ${String(goal).trim()}` : 'Please recommend a lean, distraction-free tool setup for this workspace.',
    '',
    'Here are the plugins, bundled sub-skills, and standalone skills currently installed:',
    ...(pluginLines.length > 0 ? pluginLines : ['- (No plugins installed)']),
    ...(skillLines.length > 0 ? skillLines : ['- (No standalone skills installed)']),
    '',
    'Please reply in two parts:',
    '1. A short plain-English explanation of what to keep On vs. Off so I stay well below the 20,000-token customization budget (handpick specific "plugin/sub-skill" items from large bundles instead of enabling whole mega-bundles).',
    '2. A single fenced JSON block using this exact schema (only reference IDs from the list above):',
    '```json',
    '{',
    `  "schema": "${PRESET_APPLY_SCHEMA}",`,
    '  "enable": ["plugin/sub-skill", "standalone-skill-id"],',
    '  "disable": ["unused-plugin-id", "mega-bundle/unused-sub-skill"],',
    '  "hide": ["unrelated-item-id"]',
    '}',
    '```',
  ].join('\n');
}

function extractFencedJsonText(rawText) {
  const text = String(rawText || '').trim();
  if (!text) return null;

  const jsonFence = text.match(/```json\s*([\s\S]*?)```/i);
  if (jsonFence?.[1]) return jsonFence[1].trim();

  const anyFence = text.match(/```\s*([\s\S]*?)```/);
  if (anyFence?.[1]) return anyFence[1].trim();

  const firstBrace = text.indexOf('{');
  const lastBrace = text.lastIndexOf('}');
  if (firstBrace !== -1 && lastBrace > firstBrace) {
    return text.slice(firstBrace, lastBrace + 1).trim();
  }
  return text;
}

function normalizeIdList(val) {
  if (!Array.isArray(val)) return [];
  return Array.from(
    new Set(
      val
        .map((v) => String(v ?? '').trim())
        .filter(Boolean)
    )
  );
}

function buildLookup(scanResult = {}, projectDir = '') {
  const pluginsById = new Map();
  const subSkillsByKey = new Map();
  const skillsById = new Map();
  const resolvedProject = projectDir ? path.resolve(projectDir) : '';

  for (const p of scanResult.plugins || []) {
    const scope = p.scope === 'project' ? 'project' : 'global';
    const watchKey = p.watchKey || (scope === 'project' ? `plugin:project:${resolvedProject}:${p.id}` : `plugin:${p.id}`);
    const entry = { ...p, scope, watchKey };
    if (!pluginsById.has(p.id) || scope === 'project') {
      pluginsById.set(p.id, entry);
    }
    for (const s of p.skills || []) {
      const subEntry = {
        plugin: entry,
        skill: s,
        pluginId: p.id,
        pluginName: p.name,
        skillId: s.id,
        name: s.name || s.id,
        scope,
        enabled: Boolean(p.enabled && !s.excludedInProject),
        excludedInProject: Boolean(s.excludedInProject),
        watchKey: s.learnKey || (scope === 'project' ? `plugin-skill:project:${resolvedProject}:${p.id}:${s.id}` : `plugin-skill:${p.id}:${s.id}`),
      };
      subSkillsByKey.set(`${p.id}/${s.id}`, subEntry);
      subSkillsByKey.set(`${p.id}:${s.id}`, subEntry);
    }
  }

  for (const s of scanResult.globalSkills || []) {
    const watchKey = s.watchKey || `skill:global:${s.id}`;
    skillsById.set(s.id, { ...s, scope: 'global', watchKey });
    skillsById.set(watchKey, { ...s, scope: 'global', watchKey });
  }
  for (const s of scanResult.projectSkills || []) {
    const watchKey = s.watchKey || `skill:project:${resolvedProject}:${s.id}`;
    skillsById.set(s.id, { ...s, scope: 'project', watchKey });
    skillsById.set(watchKey, { ...s, scope: 'project', watchKey });
  }

  return { pluginsById, subSkillsByKey, skillsById };
}

/**
 * Extracts and validates a `skills-manager-preset-v1` JSON block (even when surrounded by AI prose)
 * and expands `"plugin/*"` and `"plugin/sub-skill"` targets into a deterministic diff preview.
 */
export function parseAndPreviewPresetJson({
  rawText = '',
  scanResult = {},
  projectDir = '',
  hiddenByProject = {},
  lang = 'en',
} = {}) {
  const jsonCandidate = extractFencedJsonText(rawText);
  if (!jsonCandidate) {
    return {
      valid: false,
      error: ts(lang, 'server.presetApply.errEmpty', {}, 'Paste an AI response containing a ```json``` block first.'),
      changes: [],
      actionableCount: 0,
      unknownTargets: [],
      warnings: [],
    };
  }

  let parsed;
  try {
    parsed = JSON.parse(jsonCandidate);
  } catch {
    return {
      valid: false,
      error: ts(lang, 'server.presetApply.errNoJson', {}, 'Could not find valid JSON inside the pasted text. Ask your AI for a clean ```json``` block.'),
      changes: [],
      actionableCount: 0,
      unknownTargets: [],
      warnings: [],
    };
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return {
      valid: false,
      error: ts(lang, 'server.presetApply.errNotObject', {}, 'The pasted JSON must be an object with schema, enable, disable, and hide fields.'),
      changes: [],
      actionableCount: 0,
      unknownTargets: [],
      warnings: [],
    };
  }

  if (parsed.schema !== PRESET_APPLY_SCHEMA) {
    return {
      valid: false,
      error: ts(
        lang,
        'server.presetApply.errSchema',
        { schema: parsed.schema || 'none', expected: PRESET_APPLY_SCHEMA },
        `Unsupported or missing schema version "${parsed.schema || 'none'}" (expected "${PRESET_APPLY_SCHEMA}").`
      ),
      changes: [],
      actionableCount: 0,
      unknownTargets: [],
      warnings: [],
    };
  }

  const stateOn = ts(lang, 'server.presetApply.stateOn', {}, 'On');
  const statePaused = ts(lang, 'server.presetApply.statePaused', {}, 'Paused');
  const stateExcluded = ts(lang, 'server.presetApply.stateExcluded', {}, 'Excluded');
  const statePluginPaused = ts(lang, 'server.presetApply.statePluginPaused', {}, 'Plugin Paused');
  const stateVisible = ts(lang, 'server.presetApply.stateVisible', {}, 'Visible');
  const stateHidden = ts(lang, 'server.presetApply.stateHidden', {}, 'Hidden');
  const stateHiddenProject = ts(lang, 'server.presetApply.stateHiddenProject', {}, 'Hidden in Project');

  const enableList = normalizeIdList(parsed.enable);
  const disableList = normalizeIdList(parsed.disable);
  const hideList = normalizeIdList(parsed.hide);

  const enableSet = new Set(enableList);
  const disableSet = new Set(disableList);
  const warnings = [];
  const unknownTargets = [];
  const changes = [];
  const seenChangeKeys = new Set();

  const resolvedProject = projectDir ? path.resolve(projectDir) : '';
  const hiddenSet = new Set(Array.isArray(hiddenByProject?.[resolvedProject]) ? hiddenByProject[resolvedProject] : []);
  const { pluginsById, subSkillsByKey, skillsById } = buildLookup(scanResult, projectDir);

  const addChange = (change) => {
    const dedupeKey = `${change.action}:${change.kind}:${change.pluginId || ''}:${change.skillId || ''}:${change.scope}:${change.watchKey || ''}`;
    if (seenChangeKeys.has(dedupeKey)) return;
    seenChangeKeys.add(dedupeKey);
    changes.push(change);
  };

  const resolveToggleTarget = (target, action) => {
    const wantEnabled = action === 'enable';
    const oppositeSet = wantEnabled ? disableSet : enableSet;
    if (oppositeSet.has(target)) {
      warnings.push(ts(lang, 'server.presetApply.warnBoth', { target }, `Skipped "${target}" because it appeared in both enable and disable.`));
      return;
    }

    if (target.endsWith('/*')) {
      const pluginId = target.slice(0, -2);
      const plugin = pluginsById.get(pluginId);
      if (!plugin) {
        unknownTargets.push(target);
        warnings.push(ts(lang, 'server.presetApply.warnUnknownPlugin', { id: pluginId, target }, `Unknown plugin "${pluginId}" in "${target}".`));
        return;
      }
      if (!wantEnabled && plugin.isProtectedSelf) {
        warnings.push(ts(lang, 'server.presetApply.warnProtectedSelf', { name: plugin.name }, `Skipped disabling "${plugin.name}" because it is this active manager plugin.`));
        return;
      }
      addChange({
        action,
        kind: 'plugin',
        target,
        label: plugin.name,
        pluginId: plugin.id,
        skillId: null,
        scope: plugin.scope,
        watchKey: plugin.watchKey,
        currentState: plugin.enabled ? stateOn : statePaused,
        nextState: wantEnabled ? stateOn : statePaused,
        alreadyMatches: Boolean(plugin.enabled) === wantEnabled,
      });
      if (wantEnabled) {
        for (const s of plugin.skills || []) {
          if (s.excludedInProject) {
            addChange({
              action: 'enable',
              kind: 'plugin-skill',
              target: `${plugin.id}/${s.id}`,
              label: `${plugin.name} / ${s.name || s.id}`,
              pluginId: plugin.id,
              skillId: s.id,
              scope: plugin.scope,
              watchKey: s.learnKey || `plugin-skill:${plugin.id}:${s.id}`,
              currentState: stateExcluded,
              nextState: stateOn,
              alreadyMatches: false,
            });
          }
        }
      }
      return;
    }

    if (target.includes('/') || (target.includes(':') && !target.startsWith('skill:'))) {
      const sub = subSkillsByKey.get(target);
      if (!sub) {
        unknownTargets.push(target);
        warnings.push(ts(lang, 'server.presetApply.warnUnknownSubskill', { target }, `Unknown plugin sub-skill "${target}".`));
        return;
      }
      if (wantEnabled && !sub.plugin.enabled) {
        addChange({
          action: 'enable',
          kind: 'plugin',
          target: sub.plugin.id,
          label: sub.plugin.name,
          pluginId: sub.plugin.id,
          skillId: null,
          scope: sub.plugin.scope,
          watchKey: sub.plugin.watchKey,
          currentState: statePaused,
          nextState: stateOn,
          alreadyMatches: false,
        });
      }
      const currentlyOnInProject = !sub.excludedInProject;
      addChange({
        action,
        kind: 'plugin-skill',
        target,
        label: `${sub.pluginName} / ${sub.name}`,
        pluginId: sub.pluginId,
        skillId: sub.skillId,
        scope: sub.scope,
        watchKey: sub.watchKey,
        currentState: currentlyOnInProject ? (sub.plugin.enabled ? stateOn : statePluginPaused) : stateExcluded,
        nextState: wantEnabled ? stateOn : stateExcluded,
        alreadyMatches: wantEnabled ? currentlyOnInProject && sub.plugin.enabled : !currentlyOnInProject,
      });
      return;
    }

    const plugin = pluginsById.get(target);
    if (plugin) {
      if (!wantEnabled && plugin.isProtectedSelf) {
        warnings.push(ts(lang, 'server.presetApply.warnProtectedSelf', { name: plugin.name }, `Skipped disabling "${plugin.name}" because it is this active manager plugin.`));
        return;
      }
      addChange({
        action,
        kind: 'plugin',
        target,
        label: plugin.name,
        pluginId: plugin.id,
        skillId: null,
        scope: plugin.scope,
        watchKey: plugin.watchKey,
        currentState: plugin.enabled ? stateOn : statePaused,
        nextState: wantEnabled ? stateOn : statePaused,
        alreadyMatches: Boolean(plugin.enabled) === wantEnabled,
      });
      return;
    }

    const skill = skillsById.get(target);
    if (skill) {
      addChange({
        action,
        kind: 'skill',
        target,
        label: skill.name || skill.id,
        pluginId: null,
        skillId: skill.id,
        scope: skill.scope,
        watchKey: skill.watchKey,
        currentState: skill.enabled ? stateOn : statePaused,
        nextState: wantEnabled ? stateOn : statePaused,
        alreadyMatches: Boolean(skill.enabled) === wantEnabled,
      });
      return;
    }

    unknownTargets.push(target);
    warnings.push(ts(lang, 'server.presetApply.warnUnknownId', { target }, `Unknown plugin or skill ID "${target}".`));
  };

  for (const target of enableList) resolveToggleTarget(target, 'enable');
  for (const target of disableList) resolveToggleTarget(target, 'disable');

  for (const target of hideList) {
    const cleanId = target.endsWith('/*') ? target.slice(0, -2) : target;
    const sub = subSkillsByKey.get(cleanId);
    const plugin = pluginsById.get(cleanId);
    const skill = skillsById.get(cleanId);
    const resolved = sub || plugin || skill;
    if (!resolved || !resolved.watchKey) {
      unknownTargets.push(target);
      warnings.push(ts(lang, 'server.presetApply.warnUnknownHide', { target }, `Could not find "${target}" to hide.`));
      continue;
    }
    const alreadyHidden = hiddenSet.has(resolved.watchKey);
    addChange({
      action: 'hide',
      kind: sub ? 'plugin-skill' : plugin ? 'plugin' : 'skill',
      target,
      label: sub ? `${sub.pluginName} / ${sub.name}` : resolved.name || resolved.id,
      pluginId: sub ? sub.pluginId : plugin ? plugin.id : null,
      skillId: sub ? sub.skillId : skill ? skill.id : null,
      scope: resolved.scope || 'global',
      watchKey: resolved.watchKey,
      currentState: alreadyHidden ? stateHidden : stateVisible,
      nextState: stateHiddenProject,
      alreadyMatches: alreadyHidden,
    });
  }

  const actionableCount = changes.filter((c) => !c.alreadyMatches).length;
  return {
    valid: true,
    schema: PRESET_APPLY_SCHEMA,
    changes,
    actionableCount,
    unknownTargets,
    warnings,
  };
}

/**
 * Applies previewed changes cleanly using safe `.bak`-backed toggles and project preferences.
 */
export async function applyPresetChanges({
  changes = [],
  paths,
  projectDir,
  preferencesStore,
} = {}) {
  const resolvedProject = path.resolve(projectDir);
  const protectedInfo = await resolveProtectedSelfIds({
    appRoot: paths?.appRoot || APP_ROOT,
    pluginsDir: paths?.pluginsDir || '',
    sidecarDir: paths?.sidecarDir || '',
  });
  let appliedCount = 0;
  let skippedCount = 0;
  const results = [];
  const keysToHide = [];

  for (const ch of Array.isArray(changes) ? changes : []) {
    if (ch.alreadyMatches) {
      skippedCount += 1;
      continue;
    }

    if (ch.action === 'hide') {
      if (ch.watchKey) keysToHide.push(ch.watchKey);
      continue;
    }

    const enabled = ch.action === 'enable';
    if (ch.kind === 'plugin') {
      if (!enabled && ch.scope !== 'project' && isProtectedSelfPlugin(ch.pluginId, protectedInfo)) {
        skippedCount += 1;
        continue;
      }
      if (ch.scope === 'project') {
        await toggleProjectPluginEnabled({
          projectDir: resolvedProject,
          pluginId: ch.pluginId,
          enabled,
          backupDir: paths.backupDir,
        });
      } else {
        await togglePluginEnabled({
          configJsonPath: paths.configJsonPath,
          backupDir: paths.backupDir,
          pluginId: ch.pluginId,
          enabled,
          protectedPluginIds: protectedInfo,
          appRoot: paths?.appRoot || APP_ROOT,
          pluginsDir: paths?.pluginsDir || '',
        });
      }
      appliedCount += 1;
      results.push({ label: ch.label, action: ch.action, nextState: ch.nextState });
    } else if (ch.kind === 'plugin-skill') {
      await toggleProjectPluginSkill({
        projectDir: resolvedProject,
        backupDir: paths.backupDir,
        pluginId: ch.pluginId,
        skillId: ch.skillId,
        enabled,
      });
      appliedCount += 1;
      results.push({ label: ch.label, action: ch.action, nextState: ch.nextState });
    } else if (ch.kind === 'skill') {
      const skillsDir =
        ch.scope === 'project' ? path.join(resolvedProject, '.agents', 'skills') : paths.globalSkillsDir;
      await toggleStandaloneSkill({
        skillsDir,
        skillId: ch.skillId,
        enabled,
      });
      appliedCount += 1;
      results.push({ label: ch.label, action: ch.action, nextState: ch.nextState });
    }
  }

  if (keysToHide.length > 0 && preferencesStore) {
    const prefs = await preferencesStore.get();
    const current = new Set(Array.isArray(prefs.hiddenByProject?.[resolvedProject]) ? prefs.hiddenByProject[resolvedProject] : []);
    let addedHide = 0;
    for (const k of keysToHide) {
      if (!current.has(k)) {
        current.add(k);
        addedHide += 1;
      }
    }
    if (addedHide > 0) {
      await preferencesStore.update({
        hiddenByProject: { [resolvedProject]: Array.from(current) },
      });
      appliedCount += addedHide;
      results.push({ label: `${addedHide} item(s)`, action: 'hide', nextState: 'Hidden in Project' });
    }
  }

  return {
    ok: true,
    appliedCount,
    skippedCount,
    results,
  };
}
