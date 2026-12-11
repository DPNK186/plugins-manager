import { fetchJson, postJson } from '../core/api.js';
import { state } from '../core/state.js';
import { escapeHtml, showToast, tr } from '../core/ui-utils.js';

function formatTimestamp(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return d.toISOString().replace('T', ' ').slice(0, 16);
}

function actionBadgeClass(action) {
  if (action === 'added' || action === 'cloned' || action === 'enabled') return 'badge-on';
  if (action === 'removed' || action === 'disabled') return 'badge-warn';
  return 'badge-off';
}

function actionLabel(action) {
  const map = {
    added: tr('history.actionAdded', 'Added'),
    cloned: tr('history.actionCloned', 'Cloned'),
    removed: tr('history.actionRemoved', 'Removed'),
    disabled: tr('history.actionDisabled', 'Disabled'),
    enabled: tr('history.actionEnabled', 'Enabled'),
    updated: tr('history.actionUpdated', 'Updated'),
    propagated: tr('history.actionPropagated', 'Synced All'),
  };
  return map[action] || action;
}

/**
 * Loads activity history from the server.
 */
export async function loadActivityHistory({ force = false } = {}) {
  if (!force && state.activityHistory) return state.activityHistory;
  if (state.activityHistoryLoading) return state.activityHistory;
  state.activityHistoryLoading = true;
  try {
    const data = await fetchJson('./api/history?limit=150');
    state.activityHistory = data;
    return data;
  } catch {
    return state.activityHistory;
  } finally {
    state.activityHistoryLoading = false;
  }
}

/**
 * Renders the collapsible Activity History card inside Manage.
 */
export function renderHistoryDrawerHtml({ preferences, activeProjectDir }) {
  const data = state.activityHistory;
  const entries = Array.isArray(data?.entries) ? data.entries : [];
  const filterAction = state.historyActionFilter || 'all';
  const query = String(state.query || '').trim().toLowerCase();
  const isOpen = preferences?.collapsedCards?.manageHistory === false;

  const catalogByKey = new Map((state.crossProjectCatalog?.items || []).map((it) => [it.key, it]));
  const activeSkillIds = new Set((state.scan?.projectSkills || []).map((s) => s.id));
  const activePluginIds = new Set((state.scan?.plugins || []).filter((p) => p.scope === 'project').map((p) => p.id));

  const filtered = entries.filter((e) => {
    if (filterAction !== 'all' && e.action !== filterAction) return false;
    if (query) {
      const hay = `${e.name || ''} ${e.itemId || ''} ${e.author || ''} ${e.projectName || ''} ${e.details || ''}`.toLowerCase();
      if (!hay.includes(query)) return false;
    }
    return true;
  });

  const actions = ['all', 'added', 'cloned', 'removed', 'disabled', 'updated', 'propagated'];

  const bodyHtml = !data
    ? `<div class="empty-note-muted">${escapeHtml(tr('history.loading', 'Loading activity history…'))}</div>`
    : `
      <div class="cross-project-toolbar">
        <div class="history-filter-pills">
          ${actions
            .map(
              (act) =>
                `<button type="button" class="filter-pill history-action-pill ${filterAction === act ? 'active' : ''}" data-action="${act}">${escapeHtml(act === 'all' ? tr('common.all', 'All') : actionLabel(act))}</button>`
            )
            .join('')}
        </div>
        <div class="subskill-actions">
          <button class="secondary-btn btn-subtle mini-btn" type="button" id="historyRefreshBtn">${escapeHtml(tr('common.refresh', 'Refresh'))}</button>
          ${
            entries.length > 0
              ? `<button class="secondary-btn btn-subtle mini-btn" type="button" id="historyClearBtn">${escapeHtml(tr('history.clearAll', 'Clear'))}</button>`
              : ''
          }
        </div>
      </div>
      <div class="cross-project-list">
        ${
          filtered.length === 0
            ? `<div class="empty-note-muted">${escapeHtml(tr('history.empty', 'No recorded skill/plugin activity yet. Adding, cloning, disabling, updating, or removing items will appear here.'))}</div>`
            : filtered
                .slice(0, 60)
                .map((e) => {
                  const key = `${e.kind}:${e.itemId}`;
                  const catalogItem = catalogByKey.get(key);
                  const inActive = e.kind === 'plugin' ? activePluginIds.has(e.itemId) : activeSkillIds.has(e.itemId);
                  const cloneSource = catalogItem?.latestInstallation || catalogItem?.installations?.[0] || null;
                  const metaBits = [
                    formatTimestamp(e.timestamp),
                    e.projectName || (e.scope === 'global' ? 'Global' : null),
                    e.author ? tr('crossProject.byAuthor', 'by {author}', { author: e.author }) : null,
                    e.version ? `v${String(e.version).replace(/^v/i, '')}` : null,
                  ].filter(Boolean);
                  return `
                    <div class="subskill-row cross-project-row">
                      <div class="subskill-head">
                        <div class="cross-item-title">
                          <span class="badge ${actionBadgeClass(e.action)}">${escapeHtml(actionLabel(e.action))}</span>
                          <span class="subskill-name">${escapeHtml(e.name || e.itemId)}</span>
                          <span class="badge badge-off">${escapeHtml(e.kind === 'plugin' ? tr('common.plugin', 'Plugin') : tr('common.skill', 'Skill'))}</span>
                        </div>
                        <div class="subskill-actions">
                          ${
                            e.sourceUrl
                              ? `<a class="secondary-btn btn-subtle mini-btn" href="${escapeHtml(e.sourceUrl)}" target="_blank" rel="noopener noreferrer">${escapeHtml(tr('crossProject.openLink', 'Link ↗'))}</a>`
                              : ''
                          }
                          ${
                            !inActive && cloneSource && activeProjectDir
                              ? `<button class="secondary-btn mini-btn history-quick-clone-btn" type="button" data-source-path="${escapeHtml(cloneSource.itemPath)}" data-source-project="${escapeHtml(cloneSource.projectName || '')}" data-kind="${escapeHtml(e.kind)}" data-item-id="${escapeHtml(e.itemId)}" data-name="${escapeHtml(e.name || e.itemId)}" data-author="${escapeHtml(e.author || '')}" data-version="${escapeHtml(e.version || '')}" data-source-url="${escapeHtml(e.sourceUrl || '')}">${escapeHtml(tr('crossProject.cloneToProject', 'Clone to Project'))}</button>`
                              : inActive
                                ? `<span class="badge badge-on">${escapeHtml(tr('cards.inProjectBtn', 'In Project ✓'))}</span>`
                                : ''
                          }
                        </div>
                      </div>
                      <div class="cross-meta-line">
                        <span class="cross-meta-text">${escapeHtml(metaBits.join(' · '))}</span>
                        ${e.details ? `<span class="cross-meta-text">— ${escapeHtml(e.details)}</span>` : ''}
                      </div>
                    </div>
                  `;
                })
                .join('')
        }
      </div>
    `;

  return `
    <details class="card dashboard-card history-drawer" data-card-key="manageHistory" ${isOpen ? 'open' : ''}>
      <summary class="dashboard-summary">
        <div class="dashboard-summary-main">
          <span class="collapse-caret" aria-hidden="true"></span>
          <div>
            <h2>${escapeHtml(tr('history.title', 'Activity History ({count})', { count: entries.length }))}</h2>
            <p class="helper-text">${escapeHtml(tr('history.helper', 'Track added, cloned, disabled, updated, and removed skills/plugins—and quickly re-clone them for new projects.'))}</p>
          </div>
        </div>
        <span class="badge badge-off">${escapeHtml(tr('history.countBadge', '{count} events', { count: entries.length }))}</span>
      </summary>
      <div class="dashboard-card-body">
        ${bodyHtml}
      </div>
    </details>
  `;
}

/**
 * Wires interactive handlers inside the Activity History drawer.
 */
export function wireHistoryHandlers(container, { activeProjectDir, onReload, onRerender }) {
  if (!container) return;
  const drawer = container.querySelector('.history-drawer');
  if (!drawer) return;

  drawer.querySelectorAll('.history-action-pill').forEach((pill) => {
    pill.addEventListener('click', () => {
      state.historyActionFilter = pill.dataset.action || 'all';
      onRerender?.();
    });
  });

  const refreshBtn = drawer.querySelector('#historyRefreshBtn');
  if (refreshBtn) {
    refreshBtn.addEventListener('click', async () => {
      refreshBtn.disabled = true;
      await loadActivityHistory({ force: true });
      onRerender?.();
    });
  }

  const clearBtn = drawer.querySelector('#historyClearBtn');
  if (clearBtn) {
    clearBtn.addEventListener('click', async () => {
      clearBtn.disabled = true;
      try {
        await fetch('./api/history?clearAll=true', { method: 'DELETE' });
        state.activityHistory = { total: 0, filteredTotal: 0, entries: [] };
        showToast(tr('history.clearedToast', 'Activity history cleared (backup saved).'));
        onRerender?.();
      } catch (err) {
        clearBtn.disabled = false;
        showToast(err.message);
      }
    });
  }

  drawer.querySelectorAll('.history-quick-clone-btn').forEach((btn) => {
    btn.addEventListener('click', async () => {
      btn.disabled = true;
      try {
        await postJson('./api/copy-to-project', {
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
        showToast(tr('crossProject.clonedToProject', 'Cloned "{name}" to this project.', { name: btn.dataset.name }));
        state.crossProjectCatalog = null;
        state.activityHistory = null;
        await onReload?.();
      } catch (err) {
        btn.disabled = false;
        showToast(err.message);
      }
    });
  });
}
