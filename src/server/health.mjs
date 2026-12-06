import { ts } from './i18n-server.mjs';

const RULES_TOKEN_BUDGET = 20000;
const CUSTOMIZATIONS_TOKEN_BUDGET = 20000;
const PER_RULE_MAX_BYTES = 24000;
const BLOAT_ITEM_TOKENS = 2000;
const BLOAT_SKILL_TOKENS = 350;
const MEGA_BUNDLE_SKILL_THRESHOLD = 10;

export const ESTIMATOR_META = {
  charsPerToken: 3.5,
  skillWrapperTokens: 28,
  ruleWrapperTokens: 10,
  note: 'Offline estimate (~3.5 chars/token plus Antigravity prompt framing). Exact numbers can vary slightly from Antigravity’s internal tokenizer.',
};

function bytesToTokens(bytes, wrapperTokens = 0) {
  const n = Number(bytes || 0);
  if (!Number.isFinite(n) || n <= 0) return wrapperTokens;
  return Math.round(n / ESTIMATOR_META.charsPerToken) + wrapperTokens;
}

function isHijackyDescription(text) {
  return /\b(you must always|must always use|before any (?:response|action)|before doing anything|never skip|do not rationalize|non-negotiable|always invoke|at all times)\b/i.test(
    String(text || '')
  );
}

function addFlag(itemFlags, key, flag) {
  if (!key) return;
  if (!itemFlags[key]) itemFlags[key] = [];
  if (!itemFlags[key].includes(flag)) itemFlags[key].push(flag);
}

/**
 * Analyzes dual 20k context budgets (Rules + Skills/Subagents/MCP), oversized files,
 * token hogs, conflicts, and paused items without AI.
 */
export function analyzeHealth(scanResult, conflicts = [], { lang = 'en' } = {}) {
  const projectOnly = Boolean(scanResult.projectOnly);
  const globalRules = projectOnly ? [] : scanResult.globalRules || [];
  const projectRules = scanResult.projectRules || [];
  const allRules = [...globalRules, ...projectRules];

  const alwaysOnRules = allRules.filter(
    (r) => !r.excludeFromBudget && (r.trigger === 'always_on' || r.trigger === 'directory_always_on')
  );

  const ruleHogs = alwaysOnRules.map((r) => ({
    id: r.id,
    name: r.name,
    scope: r.scope || 'project',
    tokens: bytesToTokens(r.sizeBytes, ESTIMATOR_META.ruleWrapperTokens),
    actionKind: 'open-rule',
    actionPayload: { path: r.path },
  }));

  const activePlugins = (scanResult.plugins || []).filter(
    (p) => p.enabled && !(projectOnly && p.scope === 'global' && !p.keepActiveInProjectOnly)
  );

  for (const p of activePlugins) {
    const rTokens = p.rulesBytes > 0 ? bytesToTokens(p.rulesBytes, ESTIMATOR_META.ruleWrapperTokens) : 0;
    if (rTokens > 0) {
      ruleHogs.push({
        id: `plugin-rule:${p.id}`,
        name: ts(lang, 'server.health.pluginRulesSuffix', { name: p.name }, `${p.name} (plugin rules)`),
        scope: p.scope || 'global',
        tokens: rTokens,
        actionKind: 'toggle-plugin',
        actionPayload: { pluginId: p.id, scope: p.scope || 'global' },
      });
    }
  }

  ruleHogs.sort((a, b) => b.tokens - a.tokens);
  const estimatedRuleTokens = ruleHogs.reduce((sum, h) => sum + h.tokens, 0);
  const budgetPercent = Math.round((estimatedRuleTokens / RULES_TOKEN_BUDGET) * 100);

  const ruleIssues = [];
  for (const r of allRules) {
    if (r.excludeFromBudget) continue;
    if (Number(r.sizeBytes || 0) > PER_RULE_MAX_BYTES) {
      ruleIssues.push({
        id: r.id,
        name: r.name,
        severity: 'warn',
        message: ts(
          lang,
          'server.health.ruleOverLimit',
          { name: r.name, kb: (r.sizeBytes / 1024).toFixed(1) },
          `${r.name} is ${(r.sizeBytes / 1024).toFixed(1)} KB (over Antigravity's 24 KB per-file limit). Split it into smaller rules.`
        ),
      });
    } else if (Array.isArray(r.warnings) && r.warnings.length > 0) {
      ruleIssues.push({
        id: r.id,
        name: r.name,
        severity: 'warn',
        message: `${r.name}: ${r.warnings.join(' ')}`,
      });
    }
  }

  if (estimatedRuleTokens > RULES_TOKEN_BUDGET) {
    ruleIssues.push({
      id: 'budget-over',
      name: ts(lang, 'server.health.combinedRules', {}, 'Combined Always-On Rules'),
      severity: 'warn',
      message: ts(
        lang,
        'server.health.rulesBudgetOver',
        { tokens: estimatedRuleTokens.toLocaleString() },
        `Your always-on rules use roughly ${estimatedRuleTokens.toLocaleString()} tokens (over the 20,000-token budget). Switch some rules to "Loads when helpful" (model_decision).`
      ),
    });
  }

  // Other Customizations Budget (Skills + Subagents + MCP)
  let skillTokens = 0;
  let skillCount = 0;
  let subagentTokens = 0;
  let subagentCount = 0;
  let mcpTokens = 0;
  let mcpCount = 0;
  const customHogs = [];
  const itemFlags = {};
  const skillTokensByKey = {};
  const subagentTokensByKey = {};
  const megaBundlePlugins = [];
  const hijackyItems = [];

  for (const p of activePlugins) {
    const activeSkills = (p.skills || []).filter((s) => !s.excludedInProject);
    const pSkillTokens = activeSkills.reduce((sum, s) => {
      const rawBytes = Number(s.metaBytes || 0) || Buffer.byteLength(`${s.name}: ${s.description || ''}`);
      const tok = bytesToTokens(rawBytes, ESTIMATOR_META.skillWrapperTokens);
      const sKey = s.learnKey || `plugin-skill:${p.id}:${s.id}`;
      skillTokensByKey[sKey] = tok;
      if (tok >= BLOAT_SKILL_TOKENS) addFlag(itemFlags, sKey, 'bloat');
      if (isHijackyDescription(s.description)) {
        addFlag(itemFlags, sKey, 'hijacky');
        hijackyItems.push({ name: `${s.name} (${p.name})`, key: sKey });
      }
      return sum + tok;
    }, 0);
    const pAgentTokens = (p.subagents || []).reduce((sum, a) => {
      const tok = bytesToTokens(a.metaBytes ?? a.sizeBytes, ESTIMATOR_META.ruleWrapperTokens);
      subagentTokensByKey[`plugin-agent:${p.id}:${a.id}`] = tok;
      return sum + tok;
    }, 0);
    const activePluginMcps = (p.mcpServers || []).filter((m) => !m.disabled);
    const pMcpTokens = activePluginMcps.reduce(
      (sum, m) => sum + bytesToTokens(m.activeSchemaBytes ?? m.schemaBytes),
      0
    );

    skillTokens += pSkillTokens;
    skillCount += activeSkills.length;
    subagentTokens += pAgentTokens;
    subagentCount += (p.subagents || []).length;
    mcpTokens += pMcpTokens;
    mcpCount += activePluginMcps.length;

    const totalPluginTokens = pSkillTokens + pAgentTokens + pMcpTokens;
    const watchKey = p.watchKey || `plugin:${p.id}`;
    if (totalPluginTokens > 0) {
      const parts = [];
      if (activeSkills.length > 0) {
        parts.push(
          activeSkills.length === 1
            ? ts(lang, 'server.health.skillCountOne', {}, '1 skill')
            : ts(lang, 'server.health.skillCountMany', { count: activeSkills.length }, `${activeSkills.length} skills`)
        );
      }
      if ((p.subagents || []).length > 0) {
        parts.push(
          p.subagents.length === 1
            ? ts(lang, 'server.health.subagentCountOne', {}, '1 subagent')
            : ts(lang, 'server.health.subagentCountMany', { count: p.subagents.length }, `${p.subagents.length} subagents`)
        );
      }
      if (activePluginMcps.length > 0) {
        parts.push(ts(lang, 'server.health.mcpCount', { count: activePluginMcps.length }, `${activePluginMcps.length} MCP`));
      }
      customHogs.push({
        id: p.id,
        watchKey,
        name: p.name,
        category: 'plugin',
        scope: p.scope || 'global',
        tokens: totalPluginTokens,
        detail: parts.join(', '),
        actionKind: 'toggle-plugin',
        actionPayload: { pluginId: p.id, scope: p.scope || 'global' },
      });
    }

    if (totalPluginTokens >= BLOAT_ITEM_TOKENS || activeSkills.length > 15) {
      addFlag(itemFlags, watchKey, 'bloat');
    }
    if (activeSkills.length >= MEGA_BUNDLE_SKILL_THRESHOLD) {
      addFlag(itemFlags, watchKey, 'mega-bundle');
      megaBundlePlugins.push({ id: p.id, name: p.name, count: activeSkills.length });
    }
  }

  const standaloneActive = [
    ...(projectOnly ? [] : scanResult.globalSkills || []).filter((s) => s.enabled),
    ...(scanResult.projectSkills || []).filter((s) => s.enabled),
  ];

  for (const s of standaloneActive) {
    const rawBytes = Number(s.metaBytes || 0) || Buffer.byteLength(`${s.name}: ${s.description || ''}`);
    const tokens = bytesToTokens(rawBytes, ESTIMATOR_META.skillWrapperTokens);
    skillTokens += tokens;
    skillCount += 1;
    const watchKey = s.watchKey || `skill:${s.scope || 'global'}:${s.id}`;
    skillTokensByKey[watchKey] = tokens;
    customHogs.push({
      id: s.id,
      watchKey,
      name: s.name,
      category: 'skill',
      scope: s.scope || 'global',
      tokens,
      detail: s.scope === 'project'
        ? ts(lang, 'server.health.projectSkill', {}, 'Project Skill')
        : ts(lang, 'server.health.globalSkill', {}, 'Global Skill'),
      actionKind: 'toggle-skill',
      actionPayload: { skillId: s.id, scope: s.scope || 'global' },
    });
    if (tokens >= BLOAT_ITEM_TOKENS || tokens >= BLOAT_SKILL_TOKENS) {
      addFlag(itemFlags, watchKey, 'bloat');
    }
    if (isHijackyDescription(s.description)) {
      addFlag(itemFlags, watchKey, 'hijacky');
      hijackyItems.push({ name: s.name, key: watchKey });
    }
  }

  const standaloneAgents = [
    ...(projectOnly ? [] : (scanResult.globalAgents || []).map((a) => ({ ...a, scope: 'global' }))),
    ...(scanResult.projectAgents || []).map((a) => ({ ...a, scope: 'project' })),
  ];
  for (const a of standaloneAgents) {
    const tokens = bytesToTokens(a.metaBytes ?? a.sizeBytes, ESTIMATOR_META.ruleWrapperTokens);
    subagentTokensByKey[`agent:${a.scope}:${a.id}`] = tokens;
    if (a.enabled === false) continue;
    subagentTokens += tokens;
    subagentCount += 1;
    if (tokens > 0) {
      customHogs.push({
        id: `agent:${a.scope}:${a.id}`,
        watchKey: null,
        name: ts(lang, 'server.health.subagentLabel', { name: a.name }, `${a.name} (subagent)`),
        category: 'subagent',
        scope: a.scope,
        tokens,
        detail: a.scope === 'project'
          ? ts(lang, 'server.health.projectSubagent', {}, 'Project subagent')
          : ts(lang, 'server.health.globalSubagent', {}, 'Global subagent'),
        actionKind: 'info-only',
        actionPayload: null,
      });
    }
  }

  const standaloneMcps = [
    ...(projectOnly ? [] : (scanResult.globalMcpServers || []).map((m) => ({ ...m, scope: m.scope || 'global' }))),
    ...(scanResult.projectMcpServers || []).map((m) => ({ ...m, scope: m.scope || 'project' })),
  ].filter((m) => !m.disabled);

  for (const m of standaloneMcps) {
    const tokens = bytesToTokens(m.activeSchemaBytes ?? m.schemaBytes);
    mcpTokens += tokens;
    mcpCount += 1;
    if (tokens > 0) {
      customHogs.push({
        id: `mcp:${m.scope}:${m.id}`,
        watchKey: null,
        name: m.scope === 'project'
          ? ts(lang, 'server.health.projectMcp', { id: m.id }, `${m.id} (project MCP)`)
          : ts(lang, 'server.health.globalMcp', { id: m.id }, `${m.id} (global MCP)`),
        category: 'mcp',
        scope: m.scope,
        tokens,
        detail: m.toolCount === 1
          ? ts(lang, 'server.health.toolCountOne', {}, '1 tool')
          : ts(lang, 'server.health.toolCountMany', { count: m.toolCount }, `${m.toolCount} tools`),
        actionKind: 'info-only',
        actionPayload: null,
      });
    }
  }

  customHogs.sort((a, b) => b.tokens - a.tokens);
  const totalCustomTokens = skillTokens + subagentTokens + mcpTokens;
  const customPercent = Math.round((totalCustomTokens / CUSTOMIZATIONS_TOKEN_BUDGET) * 100);

  for (const conflict of conflicts || []) {
    for (const key of conflict.itemKeys || []) {
      addFlag(itemFlags, key, 'conflict');
    }
  }

  const bloatWarnings = [];
  if (totalCustomTokens > CUSTOMIZATIONS_TOKEN_BUDGET) {
    bloatWarnings.push({
      id: 'custom-budget-over',
      title: ts(
        lang,
        'server.health.customOverTitle',
        { tokens: totalCustomTokens.toLocaleString() },
        `Customizations use ~${totalCustomTokens.toLocaleString()} / 20,000 tokens`
      ),
      advice: ts(
        lang,
        'server.health.customOverAdvice',
        {},
        'Expand the heaviest token hogs above and turn off plugins or sub-skills you do not need right now.'
      ),
    });
  }
  for (const mega of megaBundlePlugins) {
    bloatWarnings.push({
      id: `mega-bundle:${mega.id}`,
      title: ts(
        lang,
        'server.health.megaTitle',
        { name: mega.name, count: mega.count },
        `Mega-Bundle warning: ${mega.name} loads ${mega.count} active skills`
      ),
      advice: ts(
        lang,
        'server.health.megaAdvice',
        { name: mega.name },
        `Plugins bundling 10+ skills fill your budget fast. Expand "${mega.name}" and keep only the 1–2 skills you actually use.`
      ),
    });
  }
  if (hijackyItems.length > 0) {
    const singular = hijackyItems.length === 1;
    const previewNames = hijackyItems.slice(0, 4).map((h) => h.name).join(', ');
    const more = hijackyItems.length > 4
      ? ts(lang, 'server.health.hijackyMore', { count: hijackyItems.length - 4 }, ` (+${hijackyItems.length - 4} more)`)
      : '';
    bloatWarnings.push({
      id: 'hijacky-triggers',
      title: singular
        ? ts(lang, 'server.health.hijackyTitleOne', {}, '1 active skill uses aggressive trigger wording')
        : ts(lang, 'server.health.hijackyTitleMany', { count: hijackyItems.length }, `${hijackyItems.length} active skills use aggressive trigger wording`),
      advice: singular
        ? ts(
            lang,
            'server.health.hijackyAdviceOne',
            { names: `${previewNames}${more}` },
            `${previewNames}${more} includes strict commands like "MUST ALWAYS use" or "never skip", which can override Antigravity's judgment unexpectedly.`
          )
        : ts(
            lang,
            'server.health.hijackyAdviceMany',
            { names: `${previewNames}${more}` },
            `${previewNames}${more} include strict commands like "MUST ALWAYS use" or "never skip", which can override Antigravity's judgment unexpectedly.`
          ),
    });
  }
  if (activePlugins.length > 8) {
    bloatWarnings.push({
      id: 'many-plugins',
      title: ts(lang, 'server.health.manyPluginsTitle', { count: activePlugins.length }, `${activePlugins.length} plugins turned On at once`),
      advice: ts(
        lang,
        'server.health.manyPluginsAdvice',
        {},
        'Turning off plugins you are not using for this project keeps Antigravity fast and focused.'
      ),
    });
  }
  if (skillCount > 30) {
    bloatWarnings.push({
      id: 'many-skills',
      title: ts(lang, 'server.health.manySkillsTitle', { count: skillCount }, `${skillCount} skills active in this project`),
      advice: ts(
        lang,
        'server.health.manySkillsAdvice',
        {},
        'Expand your larger plugins and switch off individual sub-skills you do not need in this project.'
      ),
    });
  }

  const pausedItems = [
    ...(scanResult.plugins || []).filter((p) => !p.enabled).map((p) => ({ kind: 'plugin', name: p.name })),
    ...(scanResult.globalSkills || []).filter((s) => !s.enabled).map((s) => ({ kind: 'skill', name: s.name })),
    ...(scanResult.projectSkills || []).filter((s) => !s.enabled).map((s) => ({ kind: 'skill', name: s.name })),
    ...(scanResult.globalAgents || []).filter((a) => a.enabled === false).map((a) => ({ kind: 'subagent', name: a.name })),
    ...(scanResult.projectAgents || []).filter((a) => a.enabled === false).map((a) => ({ kind: 'subagent', name: a.name })),
  ];

  const activeBundledSkills = activePlugins.reduce(
    (sum, p) => sum + (p.skills || []).filter((s) => !s.excludedInProject).length,
    0
  );

  return {
    estimatorMeta: {
      ...ESTIMATOR_META,
      note: ts(lang, 'server.health.estimatorNote', {}, ESTIMATOR_META.note),
    },
    skillTokensByKey,
    subagentTokensByKey,
    estimatedRuleTokens,
    rulesTokenBudget: RULES_TOKEN_BUDGET,
    budgetPercent,
    rulesBudget: {
      tokens: estimatedRuleTokens,
      limit: RULES_TOKEN_BUDGET,
      percent: budgetPercent,
      hogs: ruleHogs,
    },
    customizationsBudget: {
      tokens: totalCustomTokens,
      limit: CUSTOMIZATIONS_TOKEN_BUDGET,
      percent: customPercent,
      breakdown: {
        skills: { tokens: skillTokens, count: skillCount },
        subagents: { tokens: subagentTokens, count: subagentCount },
        mcp: { tokens: mcpTokens, count: mcpCount },
      },
      hogs: customHogs,
    },
    itemFlags,
    enabledPluginsCount: activePlugins.length,
    activeBundledSkills,
    ruleIssues,
    bloatWarnings,
    pausedCount: pausedItems.length,
    pausedItems: pausedItems.slice(0, 12),
  };
}
