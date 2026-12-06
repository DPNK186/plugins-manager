import { ts } from './i18n-server.mjs';

const DAY_MS = 86_400_000;
const MEGA_BUNDLE_THRESHOLD = 8;

const PROJECT_SPECIFIC_RE =
  /\b(react|vue|svelte|next\.?js|angular|nuxt|astro|django|flask|rails|laravel|spring|flutter|swift|kotlin|ios|android|unity|godot|three\.?js|webgl|stripe|supabase|firebase|shopify|wordpress|terraform|kubernetes|k8s|n8n|seo|marketing|figma|canva|prisma|postgres|mongodb|rust|c\+\+|arduino|embedded|3d|scroll|portfolio)\b/i;

const GENERAL_HELPER_RE =
  /\b(git|commit|review|debug|test|tdd|lint|format|plan|brainstorm|refactor|doc|markdown|bookmark|note|writing|copy|security|audit|clean|search|fast|memory|workflow|superpowers|ponytail|essentials|verif|prompt|focus)\b/i;

function itemSearchBlob(item) {
  return [item?.id, item?.name, item?.description, item?.autoInfo, item?.functionGroup]
    .filter(Boolean)
    .join(' ');
}

/**
 * Deterministically recommends whether enabled items fit better in Global or Project-Only scope.
 */
export function analyzePlacementAdvice(scanResult = {}, { lang = 'en' } = {}) {
  const globalCandidates = [];
  const projectCandidates = [];
  const seenKeys = new Set();

  const projectSkillIds = new Set((scanResult.projectSkills || []).map((s) => s.id));
  const globalSkillIds = new Set((scanResult.globalSkills || []).map((s) => s.id));
  const projectPluginIds = new Set(
    (scanResult.plugins || []).filter((p) => p.scope === 'project').map((p) => p.id)
  );
  const globalPluginIds = new Set(
    (scanResult.plugins || []).filter((p) => p.scope !== 'project').map((p) => p.id)
  );

  const pushCandidate = (target, item, kind, currentScope, suggestedScope, badge, reason) => {
    const key = item.watchKey || `${kind}:${currentScope}:${item.id}`;
    if (seenKeys.has(key)) return;
    seenKeys.add(key);
    const alreadyInTarget =
      kind === 'plugin'
        ? suggestedScope === 'project'
          ? projectPluginIds.has(item.id)
          : globalPluginIds.has(item.id)
        : suggestedScope === 'project'
          ? projectSkillIds.has(item.id)
          : globalSkillIds.has(item.id);

    target.push({
      key,
      id: item.id,
      name: item.name || item.id,
      kind,
      path: item.path || null,
      enabled: item.enabled !== false,
      currentScope,
      suggestedScope,
      alreadyInTarget,
      badge,
      reason,
    });
  };

  for (const p of scanResult.plugins || []) {
    if (!p?.enabled) continue;
    const scope = p.scope === 'project' ? 'project' : 'global';
    const skillsCount = (p.skills || []).length;
    const blob = itemSearchBlob(p);

    if (scope === 'global') {
      if (skillsCount >= MEGA_BUNDLE_THRESHOLD) {
        pushCandidate(
          projectCandidates,
          p,
          'plugin',
          'global',
          'project',
          ts(lang, 'server.placement.megaBadge', {}, 'Mega-Bundle'),
          ts(
            lang,
            'server.placement.megaReason',
            { count: skillsCount },
            `Bundles ${skillsCount} skills across every project. Move or scope it to specific projects to keep your 20,000-token budget light.`
          )
        );
      } else if (PROJECT_SPECIFIC_RE.test(blob)) {
        pushCandidate(
          projectCandidates,
          p,
          'plugin',
          'global',
          'project',
          ts(lang, 'server.placement.stackBadge', {}, 'Stack-Specific'),
          ts(
            lang,
            'server.placement.stackReason',
            {},
            'Looks tailored to a specific framework or workflow. Keeping it project-only avoids loading it in unrelated workspaces.'
          )
        );
      }
    } else if (skillsCount < MEGA_BUNDLE_THRESHOLD && !PROJECT_SPECIFIC_RE.test(blob) && GENERAL_HELPER_RE.test(blob)) {
      pushCandidate(
        globalCandidates,
        p,
        'plugin',
        'project',
        'global',
        ts(lang, 'server.placement.helperBadge', {}, 'Everyday Helper'),
        ts(
          lang,
          'server.placement.helperReason',
          {},
          'General everyday helper that can be useful across all your projects. Consider moving it to Global so you do not have to copy it everywhere.'
        )
      );
    }
  }

  for (const s of scanResult.globalSkills || []) {
    if (!s?.enabled) continue;
    if (PROJECT_SPECIFIC_RE.test(itemSearchBlob(s))) {
      pushCandidate(
        projectCandidates,
        s,
        'skill',
        'global',
        'project',
        ts(lang, 'server.placement.stackBadge', {}, 'Stack-Specific'),
        ts(
          lang,
          'server.placement.stackReason',
          {},
          'Looks tailored to a specific framework or workflow. Keeping it project-only avoids loading it in unrelated workspaces.'
        )
      );
    }
  }

  for (const s of scanResult.projectSkills || []) {
    if (!s?.enabled) continue;
    const blob = itemSearchBlob(s);
    if (!PROJECT_SPECIFIC_RE.test(blob) && GENERAL_HELPER_RE.test(blob)) {
      pushCandidate(
        globalCandidates,
        s,
        'skill',
        'project',
        'global',
        ts(lang, 'server.placement.helperBadge', {}, 'Everyday Helper'),
        ts(
          lang,
          'server.placement.helperReason',
          {},
          'General everyday helper that can be useful across all your projects. Consider moving it to Global so you do not have to copy it everywhere.'
        )
      );
    }
  }

  const byName = (a, b) => a.name.localeCompare(b.name);
  globalCandidates.sort(byName);
  projectCandidates.sort(byName);
  return { globalCandidates, projectCandidates };
}

function isReviewedRecently(reviewedValue, nowMs, thresholdDays) {
  if (reviewedValue === true) return true;
  if (typeof reviewedValue !== 'string' || !reviewedValue.trim()) return false;
  const parsed = Date.parse(reviewedValue);
  if (!Number.isFinite(parsed)) return false;
  return nowMs - parsed < thresholdDays * DAY_MS;
}

/**
 * Flags rules and standalone skills untouched for thresholdDays (default 90 days) unless recently reviewed.
 */
export function detectStaleConfigs(scanResult = {}, { nowMs = Date.now(), thresholdDays = 90, reviewedMap = {}, lang = 'en' } = {}) {
  const stale = [];
  const collectItem = (item, kind, defaultScope) => {
    if (!item || !Number.isFinite(item.mtimeMs) || item.mtimeMs <= 0) return;
    const ageDays = Math.floor((nowMs - item.mtimeMs) / DAY_MS);
    if (ageDays < thresholdDays) return;

    const scope = item.scope || defaultScope;
    const key = kind === 'rule' ? `rule:${item.id || item.path}` : item.watchKey || `skill:${scope}:${item.id}`;
    if (isReviewedRecently(reviewedMap[key], nowMs, thresholdDays)) return;

    stale.push({
      key,
      id: item.id,
      name: item.name || item.id,
      kind,
      scope,
      path: item.path || null,
      mtimeMs: item.mtimeMs,
      ageDays,
      lastModifiedIso: new Date(item.mtimeMs).toISOString(),
      reason: ts(
        lang,
        'server.stale.reason',
        { days: ageDays },
        `Untouched for ${ageDays} days — take a quick look to confirm it still fits your workflow.`
      ),
    });
  };

  for (const r of scanResult.globalRules || []) collectItem(r, 'rule', 'global');
  for (const r of scanResult.projectRules || []) collectItem(r, 'rule', 'project');
  for (const s of scanResult.globalSkills || []) collectItem(s, 'skill', 'global');
  for (const s of scanResult.projectSkills || []) collectItem(s, 'skill', 'project');

  stale.sort((a, b) => b.ageDays - a.ageDays || a.name.localeCompare(b.name));
  return stale;
}
