import { fetchJson, postJson } from '../core/api.js';
import { state } from '../core/state.js';
import { escapeHtml, showToast, tr } from '../core/ui-utils.js';

function formatShortDate(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toISOString().slice(0, 10);
}

/**
 * Loads the deduplicated cross-project catalog asynchronously for the active project.
 */
export async function loadCrossProjectCatalog(projectDir, { force = false } = {}) {
  const key = projectDir || '';
  if (!force && state.crossProjectCatalog && state.crossProjectCatalogKey === key) {
    return state.crossProjectCatalog;
  }
  if (state.crossProjectLoading) return state.crossProjectCatalog;
  state.crossProjectLoading = true;
  try {
    const qs = key ? `?projectDir=${encodeURIComponent(key)}` : '';
    const data = await fetchJson(`./api/projects/cross-catalog${qs}`);
    state.crossProjectCatalog = data;
    state.crossProjectCatalogKey = key;
    return data;
  } catch {
    return state.crossProjectCatalog;
  } finally {
    state.crossProjectLoading = false;
  }
}

/**
 * Renders the collapsible Cross-Project Discovery & Multi-Project Update card inside Manage.
 */
export function renderCrossProjectDrawerHtml({ preferences, activeProjectDir }) {
  const catalog = state.crossProjectCatalog;
  const isGlobalView = state.scope === 'global';
  const items = Array.isArray(catalog?.items) ? catalog.items : [];
  const summaries = Array.isArray(catalog?.projectSummaries) ? catalog.projectSummaries : [];

  const relevantItems = items.filter((item) => {
    if (isGlobalView) {
      return item.installations.some((i) => i.scope === 'project');
    }
    return item.otherProjects.length > 0 || item.projectCount >= 2;
  });

  const missingCount = relevantItems.filter((item) => (isGlobalView ? !item.inGlobal : !item.inActiveProject)).length;
  const isOpen = preferences?.collapsedCards?.manageCrossProject === false;

  const selectedSource = state.crossProjectSource || 'all';
  const query = String(state.query || '').trim().toLowerCase();

  const filteredItems = relevantItems.filter((item) => {
    if (selectedSource !== 'all') {
      const hasProj = item.installations.some((i) => i.projectDir === selectedSource);
      if (!hasProj) return false;
    }
    if (query) {
      const hay = `${item.name} ${item.id} ${item.author || ''} ${item.description || ''} ${item.installations.map((i) => i.projectName).join(' ')}`.toLowerCase();
      if (!hay.includes(query)) return false;
    }
    return true;
  });

  const selectedSummary = selectedSource !== 'all' ? summaries.find((s) => s.projectDir === selectedSource) : null;

  const badgeText = !catalog
    ? tr('crossProject.loading', 'Scanning…')
    : missingCount > 0
      ? tr('crossProject.missingBadge', '{count} available', { count: missingCount })
      : tr('crossProject.allSyncedBadge', 'All synced');

  const bodyHtml = !catalog
    ? `<div class="empty-note-muted">${escapeHtml(tr('crossProject.scanningHint', 'Scanning other projects for shareable skills and plugins…'))}</div>`
    : relevantItems.length === 0
      ? `<div class="empty-note-muted">${escapeHtml(tr('crossProject.empty', 'No skills or plugins found in other registered projects yet.'))}</div>`
      : `
        <div class="cross-project-toolbar">
          <select id="crossProjectSourceSelect" class="select-compact" aria-label="${escapeHtml(tr('crossProject.filterByProject', 'Filter by source project'))}">
            <option value="all" ${selectedSource === 'all' ? 'selected' : ''}>${escapeHtml(tr('crossProject.allProjects', 'All other projects ({count})', { count: summaries.length }))}</option>
            ${summaries
              .map(
                (s) =>
                  `<option value="${escapeHtml(s.projectDir)}" ${selectedSource === s.projectDir ? 'selected' : ''}>${escapeHtml(s.projectName)} (${s.missingCount > 0 ? tr('crossProject.missingShort', '{count} new', { count: s.missingCount }) : tr('crossProject.syncedShort', 'synced')})</option>`
              )
              .join('')}
          </select>
          ${
            !isGlobalView && selectedSummary && selectedSummary.missingCount > 0
              ? `<button class="primary-btn mini-btn" type="button" id="crossBatchCloneBtn" data-project-dir="${escapeHtml(selectedSummary.projectDir)}" data-project-name="${escapeHtml(selectedSummary.projectName)}">${escapeHtml(tr('crossProject.cloneAllMissing', 'Clone All Missing ({count})', { count: selectedSummary.missingCount }))}</button>`
              : ''
          }
          <button class="secondary-btn btn-subtle mini-btn" type="button" id="crossCheckGithubBtn">${escapeHtml(tr('crossProject.checkGithubUpdates', 'Check GitHub Updates'))}</button>
          <button class="secondary-btn btn-subtle mini-btn" type="button" id="crossRefreshBtn">${escapeHtml(tr('common.refresh', 'Refresh'))}</button>
        </div>
        <div class="cross-project-list">
          ${
            filteredItems.length === 0
              ? `<div class="empty-note-muted">${escapeHtml(tr('crossProject.noMatches', 'No items match the current project filter or search.'))}</div>`
              : filteredItems
                  .map((item) => {
                    const sourceInst = item.latestInstallation || item.otherProjects[0] || item.installations[0];
                    const alreadyThere = isGlobalView ? item.inGlobal : item.inActiveProject;
                    const metaBits = [
                      item.author ? `${tr('crossProject.byAuthor', 'by {author}', { author: item.author })}` : null,
                      item.version ? `v${String(item.version).replace(/^v/i, '')}` : null,
                      item.updatedAt ? formatShortDate(item.updatedAt) : null,
                    ].filter(Boolean);
                    const projNames = item.installations
                      .filter((i) => i.scope === 'project')
                      .map((i) => i.projectName);
                    const canPropagate = item.projectCount >= 2;
                    return `
                      <div class="subskill-row cross-project-row">
                        <div class="subskill-head">
                          <div class="cross-item-title">
                            <span class="subskill-name">${escapeHtml(item.name)}</span>
                            <span class="badge badge-off">${escapeHtml(item.kind === 'plugin' ? tr('common.plugin', 'Plugin') : tr('common.skill', 'Skill'))}</span>
                            ${item.hasVersionDrift ? `<span class="badge badge-warn">${escapeHtml(tr('crossProject.versionDrift', 'Version differs'))}</span>` : ''}
                          </div>
                          <div class="subskill-actions">
                            ${
                              item.sourceUrl
                                ? `<a class="secondary-btn btn-subtle mini-btn" href="${escapeHtml(item.sourceUrl)}" target="_blank" rel="noopener noreferrer">${escapeHtml(tr('crossProject.openLink', 'Link ↗'))}</a>`
                                : ''
                            }
                            ${
                              canPropagate && sourceInst
                                ? `<button class="secondary-btn btn-subtle mini-btn cross-propagate-btn" type="button" data-source-path="${escapeHtml(sourceInst.itemPath)}" data-kind="${escapeHtml(item.kind)}" data-item-id="${escapeHtml(item.id)}" data-name="${escapeHtml(item.name)}" data-author="${escapeHtml(item.author || '')}" data-version="${escapeHtml(item.version || '')}" data-source-url="${escapeHtml(item.sourceUrl || '')}" title="${escapeHtml(tr('crossProject.propagateHint', 'Copy the newest version to all projects using this item (old copies backed up to Trash)'))}">${escapeHtml(tr('crossProject.updateAll', 'Update All ({count})', { count: item.projectCount }))}</button>`
                                : ''
                            }
                            ${
                              alreadyThere
                                ? `<span class="badge badge-on">${escapeHtml(isGlobalView ? tr('crossProject.inGlobal', 'In Global ✓') : tr('cards.inProjectBtn', 'In Project ✓'))}</span>`
                                : sourceInst
                                  ? `<button class="secondary-btn mini-btn cross-clone-btn" type="button" data-target="${isGlobalView ? 'global' : 'project'}" data-source-path="${escapeHtml(sourceInst.itemPath)}" data-source-project="${escapeHtml(sourceInst.projectName || '')}" data-kind="${escapeHtml(item.kind)}" data-item-id="${escapeHtml(item.id)}" data-name="${escapeHtml(item.name)}" data-author="${escapeHtml(item.author || '')}" data-version="${escapeHtml(item.version || '')}" data-source-url="${escapeHtml(item.sourceUrl || '')}">${escapeHtml(isGlobalView ? tr('crossProject.cloneToGlobal', 'Clone to Global') : tr('crossProject.cloneToProject', 'Clone to Project'))}</button>`
                                  : ''
                            }
                          </div>
                        </div>
                        <div class="cross-meta-line">
                          ${metaBits.length > 0 ? `<span class="cross-meta-text">${escapeHtml(metaBits.join(' · '))}</span>` : ''}
                          <span class="cross-proj-badges">${projNames.map((n) => `<span class="tag-chip">${escapeHtml(n)}</span>`).join('')}</span>
                        </div>
                        ${item.autoInfo || item.description ? `<p class="subskill-desc">${escapeHtml(item.autoInfo || item.description)}</p>` : ''}
                      </div>
                    `;
                  })
                  .join('')
          }
        </div>
      `;

  return `
    <details class="card dashboard-card cross-project-drawer" data-card-key="manageCrossProject" ${isOpen ? 'open' : ''}>
      <summary class="dashboard-summary">
        <div class="dashboard-summary-main">
          <span class="collapse-caret" aria-hidden="true"></span>
          <div>
            <h2>${escapeHtml(tr('crossProject.title', 'Available in Other Projects'))}</h2>
            <p class="helper-text">${escapeHtml(isGlobalView ? tr('crossProject.helperGlobal', 'Skills and plugins found in your projects—clone any to Global or sync updates across projects.') : tr('crossProject.helperProject', 'Discover skills and plugins from your other projects, clone them here, or propagate updates across all projects.'))}</p>
          </div>
        </div>
        <span class="badge ${missingCount > 0 ? 'badge-on' : 'badge-off'}">${escapeHtml(badgeText)}</span>
      </summary>
      <div class="dashboard-card-body" data-active-project="${escapeHtml(activeProjectDir || '')}">
        ${bodyHtml}
      </div>
    </details>
  `;
}

/**
 * Wires interactive handlers inside the Cross-Project drawer.
 */
export function wireCrossProjectHandlers(container, { activeProjectDir, onReload, onRerender }) {
  if (!container) return;
  const drawer = container.querySelector('.cross-project-drawer');
  if (!drawer) return;

  const sel = drawer.querySelector('#crossProjectSourceSelect');
  if (sel) {
    sel.addEventListener('change', () => {
      state.crossProjectSource = sel.value || 'all';
      onRerender?.();
    });
  }

  const checkGhBtn = drawer.querySelector('#crossCheckGithubBtn');
  if (checkGhBtn) {
    checkGhBtn.addEventListener('click', () => {
      window.dispatchEvent(new CustomEvent('agy:open-updates-tab'));
    });
  }

  const refreshBtn = drawer.querySelector('#crossRefreshBtn');
  if (refreshBtn) {
    refreshBtn.addEventListener('click', async () => {
      refreshBtn.disabled = true;
      await loadCrossProjectCatalog(activeProjectDir, { force: true });
      onRerender?.();
    });
  }

  const batchBtn = drawer.querySelector('#crossBatchCloneBtn');
  if (batchBtn) {
    batchBtn.addEventListener('click', async () => {
      const srcDir = batchBtn.dataset.projectDir;
      const srcName = batchBtn.dataset.projectName;
      const summary = (state.crossProjectCatalog?.projectSummaries || []).find((s) => s.projectDir === srcDir);
      if (!summary || summary.missingItems.length === 0) return;
      batchBtn.disabled = true;
      try {
        const res = await postJson('./api/copy-batch-to-project', {
          projectDir: activeProjectDir,
          sourceProjectName: srcName,
          items: summary.missingItems.map((m) => ({
            kind: m.kind,
            itemId: m.id,
            name: m.name,
            sourcePath: m.sourcePath,
          })),
        });
        showToast(
          tr('crossProject.batchDone', 'Cloned {copied} item(s) from {project}.', {
            copied: res.copied?.length || 0,
            project: srcName,
          })
        );
        state.crossProjectCatalog = null;
        await onReload?.();
      } catch (err) {
        batchBtn.disabled = false;
        showToast(err.message);
      }
    });
  }

  drawer.querySelectorAll('.cross-clone-btn').forEach((btn) => {
    btn.addEventListener('click', async () => {
      btn.disabled = true;
      const target = btn.dataset.target;
      const endpoint = target === 'global' ? './api/copy-to-global' : './api/copy-to-project';
      try {
        await postJson(endpoint, {
          projectDir: activeProjectDir,
          sourcePath: btn.dataset.sourcePath,
          sourceProjectName: btn.dataset.sourceProject,
          kind: btn.dataset.kind,
          itemId: btn.dataset.itemId,
          name: btn.dataset.name,
          author: btn.dataset.author || null,
          version: btn.dataset.version || null,
          sourceUrl: btn.dataset.sourceUrl || null,
        });
        showToast(
          target === 'global'
            ? tr('crossProject.clonedToGlobal', 'Cloned "{name}" to Global.', { name: btn.dataset.name })
            : tr('crossProject.clonedToProject', 'Cloned "{name}" to this project.', { name: btn.dataset.name })
        );
        state.crossProjectCatalog = null;
        await onReload?.();
      } catch (err) {
        btn.disabled = false;
        showToast(err.message);
      }
    });
  });

  drawer.querySelectorAll('.cross-propagate-btn').forEach((btn) => {
    btn.addEventListener('click', async () => {
      btn.disabled = true;
      try {
        const res = await postJson('./api/projects/propagate-update', {
          projectDir: activeProjectDir,
          sourcePath: btn.dataset.sourcePath,
          kind: btn.dataset.kind,
          itemId: btn.dataset.itemId,
          name: btn.dataset.name,
          author: btn.dataset.author || null,
          version: btn.dataset.version || null,
          sourceUrl: btn.dataset.sourceUrl || null,
        });
        const count = res.updated?.length || 0;
        showToast(
          count > 0
            ? tr('crossProject.propagatedDone', 'Updated "{name}" across {count} project(s). Old copies saved to Trash.', {
                name: btn.dataset.name,
                count,
              })
            : tr('crossProject.propagatedNone', 'No other project copies needed updating.')
        );
        state.crossProjectCatalog = null;
        await onReload?.();
      } catch (err) {
        btn.disabled = false;
        showToast(err.message);
      }
    });
  });
}
