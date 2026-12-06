export const FEATURE_SYNONYMS = {
  n8n: ['n8n', 'workflow', 'automation', 'webhook', 'trigger', 'pipeline'],
  seo: ['seo', 'search engine', 'keyword', 'ranking', 'meta', 'traffic', 'marketing', 'copywriting'],
  content: ['content', 'copywriting', 'writing', 'article', 'blog', 'newsletter', 'draft'],
  marketing: ['marketing', 'seo', 'growth', 'ads', 'campaign', 'conversion', 'copywriting'],
  coding: ['coding', 'code', 'refactor', 'typescript', 'javascript', 'python', 'rust', 'build', 'implement'],
  'code review': ['code review', 'review', 'diff', 'pr', 'audit', 'lint', 'quality'],
  debugging: ['debugging', 'debug', 'bug', 'error', 'trace', 'breakpoint', 'troubleshoot', 'fix'],
  design: ['design', 'ui', 'ux', 'css', 'layout', 'theme', 'accessibility', 'a11y', 'responsive'],
  automation: ['automation', 'automate', 'workflow', 'schedule', 'cron', 'script', 'pipeline', 'n8n'],
  testing: ['testing', 'test', 'tdd', 'unit test', 'e2e', 'playwright', 'assert', 'verify'],
};

/**
 * Sorts plugins with active (`enabled === true`) first, preserving pinned-first and alphabetical order within each group.
 */
export function sortPluginsActiveFirst(plugins = []) {
  return [...plugins].sort((a, b) => {
    const activeDiff = Number(Boolean(b.enabled)) - Number(Boolean(a.enabled));
    if (activeDiff !== 0) return activeDiff;
    const pinDiff = Number(Boolean(b.isPinned)) - Number(Boolean(a.isPinned));
    if (pinDiff !== 0) return pinDiff;
    return String(a.name || a.id || '').localeCompare(String(b.name || b.id || ''));
  });
}

function expandSearchTerms(query) {
  const clean = String(query || '').trim().toLowerCase();
  if (!clean) return [];
  const terms = new Set([clean]);
  for (const [key, group] of Object.entries(FEATURE_SYNONYMS)) {
    if (key.includes(clean) || clean.includes(key) || group.some((word) => word === clean)) {
      for (const word of group) terms.add(word);
    }
  }
  return Array.from(terms);
}

/**
 * Matches a search query (including capability/feature synonyms) across names, descriptions, tags, commands, and bundled skills.
 */
export function matchesFeatureQuery(item, rawQuery, tagsById = new Map()) {
  const q = String(rawQuery || '').trim().toLowerCase();
  if (!q) return true;

  const tagNames = (Array.isArray(item?.tags) ? item.tags : [])
    .map((id) => tagsById.get(id)?.name || id)
    .filter(Boolean);

  const subSkillText = (Array.isArray(item?.skills) ? item.skills : [])
    .map((s) => `${s.name || ''} ${s.id || ''} ${s.description || ''} ${s.autoInfo || ''} ${(s.slashCommands || []).join(' ')}`)
    .join(' ');

  const haystack = [
    item?.name,
    item?.id,
    item?.description,
    item?.autoInfo,
    item?.functionGroup?.label,
    ...(Array.isArray(item?.slashCommands) ? item.slashCommands : []),
    ...tagNames,
    subSkillText,
  ]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();

  const terms = expandSearchTerms(q);
  return terms.some((term) => haystack.includes(term));
}
