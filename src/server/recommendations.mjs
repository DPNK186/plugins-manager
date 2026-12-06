import fs from 'node:fs/promises';

function normalizeId(value) {
  return String(value || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function mergeScopeState(prev, enabled) {
  const next = enabled ? 'active' : 'disabled';
  if (prev === 'active') return 'active';
  return next;
}

function recordEntry(byKey, keys, scope, enabled) {
  for (const key of keys) {
    if (!key) continue;
    const prev = byKey.get(key) || { global: null, project: null };
    prev[scope] = mergeScopeState(prev[scope], enabled);
    byKey.set(key, prev);
  }
}

/**
 * Loads the curated local recommendations catalog, detects per-scope (Global/Project) Active/Disabled state,
 * and enriches each entry with cached GitHub star counts.
 */
export async function loadRecommendationsWithStatus({ catalogFile, scanResult, githubCache }) {
  let rawCatalog = [];
  try {
    rawCatalog = JSON.parse(await fs.readFile(catalogFile, 'utf8'));
  } catch {
    rawCatalog = [];
  }
  if (!Array.isArray(rawCatalog)) return [];

  const statesById = new Map();
  const statesByRepo = new Map();

  for (const p of scanResult?.plugins || []) {
    const scope = p.scope === 'project' ? 'project' : 'global';
    recordEntry(statesById, [normalizeId(p.id), normalizeId(p.name)], scope, Boolean(p.enabled));
    if (p.github?.owner && p.github?.repo) {
      recordEntry(statesByRepo, [`${p.github.owner}/${p.github.repo}`.toLowerCase()], scope, Boolean(p.enabled));
    }
    for (const s of p.skills || []) {
      const subActive = Boolean(p.enabled && !s.excludedInProject);
      const subScope = s.excludedInProject ? 'project' : scope;
      recordEntry(statesById, [normalizeId(s.id), normalizeId(s.name)], subScope, subActive);
    }
  }

  for (const s of scanResult?.globalSkills || []) {
    recordEntry(statesById, [normalizeId(s.id), normalizeId(s.name)], 'global', Boolean(s.enabled));
    if (s.github?.owner && s.github?.repo) {
      recordEntry(statesByRepo, [`${s.github.owner}/${s.github.repo}`.toLowerCase()], 'global', Boolean(s.enabled));
    }
  }

  for (const s of scanResult?.projectSkills || []) {
    recordEntry(statesById, [normalizeId(s.id), normalizeId(s.name)], 'project', Boolean(s.enabled));
    if (s.github?.owner && s.github?.repo) {
      recordEntry(statesByRepo, [`${s.github.owner}/${s.github.repo}`.toLowerCase()], 'project', Boolean(s.enabled));
    }
  }

  const cacheRepos = githubCache?.repos || {};

  return rawCatalog.map((item) => {
    const slug = item.owner && item.repo ? `${item.owner}/${item.repo}` : '';
    const cached = slug ? cacheRepos[slug] : null;

    const merged = { global: null, project: null };
    for (const mapHit of [
      statesById.get(normalizeId(item.id)),
      statesById.get(normalizeId(item.repo)),
      slug ? statesByRepo.get(slug.toLowerCase()) : null,
    ]) {
      if (!mapHit) continue;
      if (mapHit.global) merged.global = mergeScopeState(merged.global, mapHit.global === 'active');
      if (mapHit.project) merged.project = mergeScopeState(merged.project, mapHit.project === 'active');
    }

    return {
      ...item,
      installed: Boolean(merged.global || merged.project),
      installStates: merged,
      stars: typeof cached?.stars === 'number' ? cached.stars : item.stars ?? null,
    };
  });
}
