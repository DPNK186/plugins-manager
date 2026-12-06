import {
  togglePluginEnabled,
  toggleProjectPluginEnabled,
  toggleProjectPluginSkill,
  toggleStandaloneSkill,
} from './toggles.mjs';
import { ts } from './i18n-server.mjs';

function normalizeSkillName(name) {
  return String(name || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function scoreCandidate(entry) {
  let score = 0;
  if (entry.compatibility?.id === 'native') score += 30;
  else if (entry.compatibility?.id === 'universal') score += 20;
  if (entry.kind === 'standalone') score += 15;
  if (entry.scope === 'project') score += 10;
  if (entry.hasScripts) score += 8;
  if (entry.hasReferences) score += 5;
  if (entry.isPinned) score += 12;
  return score;
}

const OVERLAP_DOMAINS = [
  {
    id: 'context-compression',
    keyPrefix: 'server.duplicates.overlapCompress',
    title: 'Multiple output/context compressors active',
    reason: 'Running more than one token or output compressor at once can conflict in tone or hook behavior.',
    recommendation: 'Keep the compressor plugin you prefer active and turn the others Off.',
    match: (text) => /\b(caveman|headroom|rtk|context-mode)\b/.test(text),
  },
  {
    id: 'code-review',
    keyPrefix: 'server.duplicates.overlapReview',
    title: 'Overlapping code review tools active',
    reason: 'Having separate code-review plugins active together can trigger competing review instructions.',
    recommendation: 'Keep one code-review workflow active and pause the extra copy.',
    match: (text) => /\b(open-code-review|code-reviewer|code-review)\b/.test(text),
  },
  {
    id: 'browser-automation',
    keyPrefix: 'server.duplicates.overlapBrowser',
    title: 'Overlapping browser automation tools active',
    reason: 'Multiple browser automation tools can fight over which driver to open when testing pages.',
    recommendation: 'Keep one browser automation tool active for this project.',
    match: (text) => /\b(playwright|puppeteer|browser-testing|browser-automation)\b/.test(text),
  },
];

function summarizePurpose(item, lang = 'en') {
  const raw = String(item.autoInfo || item.description || '').replace(/\s+/g, ' ').trim();
  if (!raw || /^No (short )?summary/i.test(raw)) {
    const kindLabel = item.kind === 'plugin' ? ts(lang, 'common.plugin', {}, 'Plugin') : ts(lang, 'common.skill', {}, 'Skill');
    return `${item.compatibility?.label || ts(lang, 'server.compat.universal', {}, 'Universal')} ${kindLabel.toLowerCase()}`;
  }
  const sentence = raw.split(/(?<=[.!?])\s+/)[0] || raw;
  return sentence.length > 110 ? `${sentence.slice(0, 107).trimEnd()}...` : sentence;
}

function buildWhyChooseComparison(items, lang = 'en') {
  const names = items.map((i) => `${i.name} (${i.scopeLabel})`);
  const hasNative = items.some((i) => i.compatibility?.id === 'native');
  const hasProject = items.some((i) => i.scope === 'project');
  const hasScripts = items.some((i) => i.hasScripts);

  const laymanParts = [];
  if (hasProject) {
    laymanParts.push(
      ts(lang, 'server.duplicates.whyProject', {}, 'Project copies only affect this workspace, while Global copies apply everywhere.')
    );
  } else {
    laymanParts.push(
      ts(
        lang,
        'server.duplicates.whyBothCopies',
        { names: names.join(' vs. ') },
        `Both copies (${names.join(' vs. ')}) provide a similar feature in different places.`
      )
    );
  }
  if (hasNative) {
    laymanParts.push(
      ts(
        lang,
        'server.duplicates.whyNative',
        {},
        'Pick the Native Antigravity version if you want features built specifically for Antigravity rather than a ported tool.'
      )
    );
  } else if (hasScripts) {
    laymanParts.push(
      ts(lang, 'server.duplicates.whyScripts', {}, 'Prefer the copy with helper Scripts or Guides when available.')
    );
  } else {
    laymanParts.push(
      ts(
        lang,
        'server.duplicates.whyFallback',
        {},
        'Keep the one you recognize or already customized, and pause extra duplicates to save tokens.'
      )
    );
  }

  const techParts = items.map((i) => {
    const extras = [i.hasScripts ? 'scripts' : null, i.hasReferences ? 'references' : null].filter(Boolean).join('+') || 'markdown-only';
    const cmds = Array.isArray(i.slashCommands) && i.slashCommands.length > 0 ? `, cmds: ${i.slashCommands.join(' ')}` : '';
    return `${i.sourceLabel}: scope=${i.scope || 'global'}, compat=${i.compatibility?.id || 'universal'}, extras=${extras}${cmds}`;
  });

  return {
    layman: laymanParts.join(' '),
    technical: techParts.join(' | '),
  };
}

function enrichConflictItem(item, lang = 'en') {
  const scope = item.scope === 'project' ? 'project' : 'global';
  const scopeLabel = scope === 'project' ? ts(lang, 'common.thisProject', {}, 'This Project') : ts(lang, 'common.global', {}, 'Global');
  return {
    ...item,
    scope,
    scopeLabel,
    purpose: summarizePurpose({ ...item, scopeLabel }, lang),
  };
}

function collectActivePluginEntries(scanResult, lang = 'en') {
  return (scanResult.plugins || [])
    .filter((p) => p.enabled && !(scanResult.projectOnly && p.scope === 'global' && !p.keepActiveInProjectOnly))
    .map((p) =>
      enrichConflictItem({
        key: p.watchKey || `plugin:${p.id}`,
        kind: 'plugin',
        scope: p.scope || 'global',
        pluginId: p.id,
        name: p.name || p.id,
        sourceLabel: p.scope === 'project'
          ? ts(lang, 'server.duplicates.projectPlugin', {}, 'Project Plugin')
          : ts(lang, 'server.duplicates.globalPlugin', {}, 'Global Plugin'),
        description: p.description || '',
        autoInfo: p.autoInfo || '',
        realPath: p.realPath || p.path || null,
        slashCommands: Array.from(
          new Set([
            ...(p.slashCommands || []),
            ...(p.skills || []).filter((s) => !s.excludedInProject).flatMap((s) => s.slashCommands || []),
          ])
        ),
        compatibility: p.compatibility || { id: 'universal', label: ts(lang, 'server.compat.universal', {}, 'Universal') },
        isPinned: Boolean(p.isPinned),
        hasScripts: (p.skills || []).some((s) => s.hasScripts),
        hasReferences: (p.skills || []).some((s) => s.hasReferences),
      }, lang)
    );
}

/**
 * Finds active skills that share the same normalized name across plugins or standalone folders.
 */
export function detectDuplicates(scanResult, { lang = 'en' } = {}) {
  const candidates = [];

  for (const plugin of scanResult.plugins || []) {
    if (!plugin.enabled) continue;
    if (scanResult.projectOnly && plugin.scope === 'global' && !plugin.keepActiveInProjectOnly) continue;
    for (const s of plugin.skills || []) {
      if (s.excludedInProject) continue;
      const skillKey =
        plugin.scope === 'project'
          ? `plugin-skill:project:${plugin.id}:${s.id}`
          : `plugin-skill:${plugin.id}:${s.id}`;
      candidates.push(
        enrichConflictItem({
          key: skillKey,
          kind: 'plugin-skill',
          scope: plugin.scope || 'global',
          pluginId: plugin.id,
          pluginName: plugin.name,
          skillId: s.id,
          name: s.name || s.id,
          sourceLabel: plugin.scope === 'project'
            ? ts(lang, 'server.duplicates.projectPluginSource', { name: plugin.name }, `Project Plugin: ${plugin.name}`)
            : ts(lang, 'server.duplicates.pluginSource', { name: plugin.name }, `Plugin: ${plugin.name}`),
          description: s.description || '',
          autoInfo: s.autoInfo || '',
          slashCommands: s.slashCommands || [],
          hasScripts: Boolean(s.hasScripts),
          hasReferences: Boolean(s.hasReferences),
          compatibility: s.compatibility || { id: 'universal', label: ts(lang, 'server.compat.universal', {}, 'Universal') },
        }, lang)
      );
    }
  }

  for (const s of scanResult.globalSkills || []) {
    if (!s.enabled || scanResult.projectOnly) continue;
    candidates.push(
      enrichConflictItem({
        key: `global:${s.id}`,
        kind: 'standalone',
        scope: 'global',
        skillId: s.id,
        name: s.name || s.id,
        sourceLabel: ts(lang, 'server.duplicates.globalSkill', {}, 'Global Skill'),
        description: s.description || '',
        autoInfo: s.autoInfo || '',
        slashCommands: s.slashCommands || [],
        hasScripts: Boolean(s.hasScripts),
        hasReferences: Boolean(s.hasReferences),
        compatibility: s.compatibility || { id: 'universal', label: ts(lang, 'server.compat.universal', {}, 'Universal') },
      }, lang)
    );
  }

  for (const s of scanResult.projectSkills || []) {
    if (!s.enabled) continue;
    candidates.push(
      enrichConflictItem({
        key: `project:${s.id}`,
        kind: 'standalone',
        scope: 'project',
        skillId: s.id,
        name: s.name || s.id,
        sourceLabel: ts(lang, 'server.duplicates.thisProjectSkill', {}, 'This Project Skill'),
        description: s.description || '',
        autoInfo: s.autoInfo || '',
        slashCommands: s.slashCommands || [],
        hasScripts: Boolean(s.hasScripts),
        hasReferences: Boolean(s.hasReferences),
        compatibility: s.compatibility || { id: 'universal', label: ts(lang, 'server.compat.universal', {}, 'Universal') },
      }, lang)
    );
  }

  const bySlug = new Map();
  for (const c of candidates) {
    const slug = normalizeSkillName(c.name || c.skillId);
    if (!slug) continue;
    if (!bySlug.has(slug)) bySlug.set(slug, []);
    bySlug.get(slug).push(c);
  }

  const groups = [];
  for (const [slug, items] of bySlug.entries()) {
    if (items.length < 2) continue;
    const sorted = [...items].sort((a, b) => scoreCandidate(b) - scoreCandidate(a));
    groups.push({
      id: `dup:${slug}`,
      slug,
      title: sorted[0].name,
      recommendedWinnerId: sorted[0].key,
      whyChoose: buildWhyChooseComparison(sorted, lang),
      items: sorted,
    });
  }

  return groups;
}

/**
 * Detects exact duplicates, cross-scope duplicates, command collisions, symlink aliases, and overlapping domains.
 */
export function detectConflictsAndDuplicates(scanResult, { lang = 'en' } = {}) {
  const duplicates = detectDuplicates(scanResult, { lang });
  const conflicts = [];

  const activePlugins = collectActivePluginEntries(scanResult, lang);
  const activeSkills = [
    ...(scanResult.globalSkills || [])
      .filter((s) => s.enabled && !scanResult.projectOnly)
      .map((s) =>
        enrichConflictItem({
          key: s.watchKey || `skill:global:${s.id}`,
          kind: 'standalone',
          scope: 'global',
          skillId: s.id,
          name: s.name || s.id,
          sourceLabel: ts(lang, 'server.duplicates.globalSkill', {}, 'Global Skill'),
          description: s.description || '',
          autoInfo: s.autoInfo || '',
          slashCommands: s.slashCommands || [],
          compatibility: s.compatibility || { id: 'universal', label: ts(lang, 'server.compat.universal', {}, 'Universal') },
          isPinned: Boolean(s.isPinned),
          hasScripts: Boolean(s.hasScripts),
          hasReferences: Boolean(s.hasReferences),
        }, lang)
      ),
    ...(scanResult.projectSkills || [])
      .filter((s) => s.enabled)
      .map((s) =>
        enrichConflictItem({
          key: s.watchKey || `skill:project:${s.id}`,
          kind: 'standalone',
          scope: 'project',
          skillId: s.id,
          name: s.name || s.id,
          sourceLabel: ts(lang, 'server.duplicates.projectSkill', {}, 'Project Skill'),
          description: s.description || '',
          autoInfo: s.autoInfo || '',
          slashCommands: s.slashCommands || [],
          compatibility: s.compatibility || { id: 'universal', label: ts(lang, 'server.compat.universal', {}, 'Universal') },
          isPinned: Boolean(s.isPinned),
          hasScripts: Boolean(s.hasScripts),
          hasReferences: Boolean(s.hasReferences),
        }, lang)
      ),
  ];

  // 0. Cross-Scope Conflicts (same plugin or skill active in both Global and Active Project)
  const crossKeysCovered = new Set();
  const pluginsById = new Map();
  for (const p of activePlugins) {
    const slug = normalizeSkillName(p.pluginId || p.name);
    if (!pluginsById.has(slug)) pluginsById.set(slug, []);
    pluginsById.get(slug).push(p);
  }
  for (const [slug, items] of pluginsById.entries()) {
    const scopes = new Set(items.map((i) => i.scope));
    if (items.length >= 2 && scopes.has('global') && scopes.has('project')) {
      const sorted = [...items].sort((a, b) => scoreCandidate(b) - scoreCandidate(a));
      const sig = sorted.map((i) => i.key).sort().join('|');
      crossKeysCovered.add(sig);
      conflicts.push({
        id: `cross-scope:plugin:${slug}`,
        kind: 'cross-scope',
        title: ts(lang, 'server.duplicates.crossPluginTitle', { name: sorted[0].name }, `Cross-Scope Conflict: "${sorted[0].name}" installed in both Global & This Project`),
        reason: ts(lang, 'server.duplicates.crossPluginReason', { name: sorted[0].name }, `You have "${sorted[0].name}" active in both your Global folder and This Project's .agents/ folder at the same time, loading duplicate tools and commands.`),
        recommendation: ts(lang, 'server.duplicates.crossPluginRec', {}, 'Keep "This Project" copy if you are customizing it locally, or keep the Global copy and pause the extra copy.'),
        itemKeys: sorted.map((i) => i.key),
        winnerKey: sorted[0].key,
        items: sorted,
      });
    }
  }

  const skillsBySlug = new Map();
  for (const s of activeSkills) {
    const slug = normalizeSkillName(s.skillId || s.name);
    if (!skillsBySlug.has(slug)) skillsBySlug.set(slug, []);
    skillsBySlug.get(slug).push(s);
  }
  for (const [slug, items] of skillsBySlug.entries()) {
    const scopes = new Set(items.map((i) => i.scope));
    if (items.length >= 2 && scopes.has('global') && scopes.has('project')) {
      const sorted = [...items].sort((a, b) => scoreCandidate(b) - scoreCandidate(a));
      const sig = sorted.map((i) => i.key).sort().join('|');
      crossKeysCovered.add(sig);
      conflicts.push({
        id: `cross-scope:skill:${slug}`,
        kind: 'cross-scope',
        title: ts(lang, 'server.duplicates.crossSkillTitle', { name: sorted[0].name }, `Cross-Scope Conflict: Skill "${sorted[0].name}" active in Global & This Project`),
        reason: ts(lang, 'server.duplicates.crossSkillReason', { name: sorted[0].name }, `The same skill "${sorted[0].name}" exists in both Global and This Project, doubling its prompt cost.`),
        recommendation: ts(lang, 'server.duplicates.crossSkillRec', {}, 'Keep This Project copy if customized locally, and pause the Global copy (or vice versa).'),
        itemKeys: sorted.map((i) => i.key),
        winnerKey: sorted[0].key,
        items: sorted,
      });
    }
  }

  // 1. Symlink aliases pointing to the exact same folder
  const byRealPath = new Map();
  for (const p of activePlugins) {
    if (!p.realPath) continue;
    if (!byRealPath.has(p.realPath)) byRealPath.set(p.realPath, []);
    byRealPath.get(p.realPath).push(p);
  }
  for (const [realPath, items] of byRealPath.entries()) {
    if (items.length < 2) continue;
    const sorted = [...items].sort((a, b) => scoreCandidate(b) - scoreCandidate(a));
    const names = sorted.map((i) => `${i.name} (${i.scopeLabel})`).join(' & ');
    conflicts.push({
      id: `alias:${realPath}`,
      kind: 'symlink-alias',
      title: ts(lang, 'server.duplicates.aliasTitle', { names }, `Duplicate folder link: ${names}`),
      reason: ts(lang, 'server.duplicates.aliasReason', {}, 'These active plugins point to the exact same folder on disk, loading duplicate tools.'),
      recommendation: ts(lang, 'server.duplicates.keepRec', { name: sorted[0].name, scope: sorted[0].scopeLabel }, `Keep "${sorted[0].name} (${sorted[0].scopeLabel})" active and turn the duplicate link Off.`),
      itemKeys: sorted.map((i) => i.key),
      winnerKey: sorted[0].key,
      items: sorted,
    });
  }

  // 2. Shared slash commands across active plugins / standalone skills (skip pairs already reported as Cross-Scope)
  const allTopActive = [...activePlugins, ...activeSkills];
  const byCommand = new Map();
  for (const item of allTopActive) {
    for (const cmd of item.slashCommands || []) {
      if (!byCommand.has(cmd)) byCommand.set(cmd, []);
      byCommand.get(cmd).push(item);
    }
  }
  const groupedCmdConflicts = new Map();
  for (const [cmd, items] of byCommand.entries()) {
    if (items.length < 2) continue;
    const sorted = [...items].sort((a, b) => scoreCandidate(b) - scoreCandidate(a));
    const sig = sorted.map((i) => i.key).sort().join('|');
    if (crossKeysCovered.has(sig)) continue;
    if (!groupedCmdConflicts.has(sig)) {
      groupedCmdConflicts.set(sig, { cmds: [], sorted });
    }
    groupedCmdConflicts.get(sig).cmds.push(cmd);
  }
  for (const [sig, { cmds, sorted }] of groupedCmdConflicts.entries()) {
    const more = cmds.length > 3 ? ts(lang, 'server.health.hijackyMore', { count: cmds.length - 3 }, ` (+${cmds.length - 3} more)`) : '';
    const cmdList = cmds.slice(0, 3).join(', ') + more;
    const namedList = sorted.map((i) => `${i.name} (${i.scopeLabel})`).join(' & ');
    conflicts.push({
      id: `cmd:${sig}`,
      kind: 'slash-command',
      title: cmds.length > 1
        ? ts(lang, 'server.duplicates.cmdTitleMany', { cmds: cmdList, names: namedList }, `Shared commands (${cmdList}): ${namedList}`)
        : ts(lang, 'server.duplicates.cmdTitleOne', { cmds: cmdList, names: namedList }, `Shared command (${cmdList}): ${namedList}`),
      reason: ts(lang, 'server.duplicates.cmdReason', { names: namedList, cmds: cmdList }, `${namedList} both register ${cmdList}, which can confuse Antigravity about which workflow to run.`),
      recommendation: ts(lang, 'server.duplicates.cmdRec', { name: sorted[0].name, scope: sorted[0].scopeLabel }, `Keep "${sorted[0].name} (${sorted[0].scopeLabel})" or pause the overlapping copy.`),
      itemKeys: sorted.map((i) => i.key),
      winnerKey: sorted[0].key,
      items: sorted,
    });
  }

  // 3. Behavioral/domain overlap (always name exact tools & purposes)
  for (const domain of OVERLAP_DOMAINS) {
    const matched = allTopActive.filter((item) =>
      domain.match(`${item.pluginId || item.skillId || ''} ${item.name} ${item.description}`.toLowerCase())
    );
    if (matched.length < 2) continue;
    const sorted = [...matched].sort((a, b) => scoreCandidate(b) - scoreCandidate(a));
    const sig = sorted.map((i) => i.key).sort().join('|');
    if (crossKeysCovered.has(sig)) continue;
    const namedList = sorted.map((i) => `${i.name} (${i.scopeLabel})`).join(' vs. ');
    const domainTitle = ts(lang, `${domain.keyPrefix}Title`, {}, domain.title);
    const domainReason = ts(lang, `${domain.keyPrefix}Reason`, {}, domain.reason);
    const domainRec = ts(lang, `${domain.keyPrefix}Rec`, {}, domain.recommendation);
    conflicts.push({
      id: `overlap:${domain.id}`,
      kind: 'overlap',
      title: `${domainTitle}: ${namedList}`,
      reason: ts(lang, 'server.duplicates.overlapReasonFull', { names: namedList, domain: domain.id.replace('-', ' '), reason: domainReason }, `${namedList} overlap in the same job (${domain.id.replace('-', ' ')}): ${domainReason}`),
      recommendation: domainRec,
      itemKeys: sorted.map((i) => i.key),
      winnerKey: sorted[0].key,
      items: sorted,
    });
  }

  return { duplicates, conflicts };
}

/**
 * Keeps the user-selected item(s) (`keepKeys` or legacy `winnerKey`) active and safely disables the rest.
 */
export async function resolveDuplicateGroup({
  winnerKey,
  keepKeys,
  items,
  globalSkillsDir,
  projectDir,
  backupDir,
  configJsonPath = null,
  lang = 'en',
}) {
  const keepList = Array.isArray(keepKeys) && keepKeys.length > 0 ? keepKeys : winnerKey ? [winnerKey] : [];
  const keepSet = new Set(keepList.filter(Boolean));
  if (keepSet.size === 0) {
    throw new Error(ts(lang, 'server.duplicates.errChooseOne', {}, 'Choose at least one copy to keep before disabling duplicates.'));
  }

  const disabled = [];
  for (const item of items) {
    if (keepSet.has(item.key)) continue;
    if (item.kind === 'standalone') {
      const skillsDir = item.scope === 'project' ? `${projectDir}/.agents/skills` : globalSkillsDir;
      await toggleStandaloneSkill({ skillsDir, skillId: item.skillId, enabled: false });
      disabled.push(item.key);
    } else if (item.kind === 'plugin-skill') {
      await toggleProjectPluginSkill({
        projectDir,
        backupDir,
        pluginId: item.pluginId,
        skillId: item.skillId,
        enabled: false,
      });
      disabled.push(item.key);
    } else if (item.kind === 'plugin') {
      if (item.scope === 'project') {
        await toggleProjectPluginEnabled({
          projectDir,
          pluginId: item.pluginId,
          enabled: false,
          backupDir,
        });
        disabled.push(item.key);
      } else if (configJsonPath) {
        await togglePluginEnabled({
          configJsonPath,
          backupDir,
          pluginId: item.pluginId,
          enabled: false,
        });
        disabled.push(item.key);
      }
    }
  }
  return { winnerKey: keepList[0] || winnerKey, keepKeys: Array.from(keepSet), disabled };
}
