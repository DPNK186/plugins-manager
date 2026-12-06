import { tr, applyStaticTranslations } from './i18n.js';

function escapeHtml(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function formatStars(count) {
  const num = Number(count || 0);
  if (!Number.isFinite(num) || num <= 0) return '0';
  if (num >= 1000) return `${(num / 1000).toFixed(num >= 10000 ? 0 : 1)}k`;
  return String(num);
}

function formatDateShort(isoString) {
  if (!isoString) return null;
  const ts = Date.parse(isoString);
  if (!Number.isFinite(ts)) return null;
  return new Date(ts).toISOString().slice(0, 10);
}

function formatCacheAge(updatedAt) {
  if (!updatedAt) return tr('leaderboard.notRefreshed', 'Not refreshed yet');
  const ms = Date.now() - Date.parse(updatedAt);
  if (!Number.isFinite(ms) || ms < 0) return tr('leaderboard.updatedJustNow', 'Updated just now');
  const mins = Math.floor(ms / 60000);
  if (mins < 1) return tr('leaderboard.updatedJustNow', 'Updated just now');
  if (mins < 60) return tr('leaderboard.cachedMinsAgo', 'Cached {mins}m ago', { mins });
  const hrs = Math.floor(mins / 60);
  return tr('leaderboard.cachedHoursAgo', 'Cached {hrs}h ago', { hrs });
}

/**
 * Renders the initial shell for the Online Leaderboard sub-tab inside + Install.
 */
export function renderLeaderboardTabShell() {
  return `
    <div class="lb-shell">
      <p class="helper-text" data-i18n="leaderboard.desc">
        ${escapeHtml(tr('leaderboard.desc', 'Browse verified official and community skill repositories ranked by GitHub stars and recent activity. Downloads directly from GitHub with zero third-party tracking.'))}
      </p>

      <div class="lb-controls-row">
        <div class="lb-view-pills" role="group" aria-label="${escapeHtml(tr('leaderboard.viewAria', 'Online ranking view'))}" data-i18n-aria="leaderboard.viewAria">
          <button class="modal-tab active" type="button" data-lb-view="all-time" aria-pressed="true" data-i18n="leaderboard.allTime">${escapeHtml(tr('leaderboard.allTime', 'All Time'))}</button>
          <button class="modal-tab" type="button" data-lb-view="trending" aria-pressed="false" data-i18n="leaderboard.trending">${escapeHtml(tr('leaderboard.trending', 'Trending'))}</button>
          <button class="modal-tab" type="button" data-lb-view="hot" aria-pressed="false" data-i18n="leaderboard.hot">${escapeHtml(tr('leaderboard.hot', 'Hot'))}</button>
        </div>
        <div class="card-actions" style="align-items: center;">
          <label class="lb-hide-installed-toggle">
            <input id="lbHideInstalledToggle" type="checkbox" />
            <span data-i18n="leaderboard.hideInstalled">${escapeHtml(tr('leaderboard.hideInstalled', 'Hide Installed'))}</span>
          </label>
          <select id="lbInstallScope" class="select-input compact-select" aria-label="${escapeHtml(tr('leaderboard.scopeAria', 'Online install scope'))}" data-i18n-aria="leaderboard.scopeAria">
            <option value="global" data-i18n="install.toGlobal">${escapeHtml(tr('install.toGlobal', 'Install to Global'))}</option>
            <option value="project" data-i18n="install.toProject">${escapeHtml(tr('install.toProject', 'Install to This Project'))}</option>
          </select>
        </div>
      </div>

      <div class="lb-search-row">
        <input id="lbSearchInput" class="text-input" type="search" placeholder="${escapeHtml(tr('leaderboard.searchPlaceholder', 'Search repos, categories, or tags...'))}" data-i18n-placeholder="leaderboard.searchPlaceholder" />
        <button id="lbRefreshBtn" class="secondary-btn" type="button" data-i18n="leaderboard.refresh">${escapeHtml(tr('leaderboard.refresh', 'Refresh'))}</button>
      </div>

      <div id="lbStatusBar" class="lb-status-bar helper-text" data-i18n="leaderboard.initialStatus">${escapeHtml(tr('leaderboard.initialStatus', 'Open this tab to load cached rankings.'))}</div>

      <details id="lbSourcesDrawer" class="lb-sources-drawer">
        <summary><span data-i18n="leaderboard.sourcesSummaryPrefix">${escapeHtml(tr('leaderboard.sourcesSummaryPrefix', 'Manage Registry Sources ('))}</span><code>data/registries.json</code><span data-i18n="leaderboard.sourcesSummarySuffix">${escapeHtml(tr('leaderboard.sourcesSummarySuffix', ' + custom)'))}</span></summary>
        <div class="lb-sources-body">
          <p class="helper-text"><span data-i18n="leaderboard.sourcesHelpPrefix">${escapeHtml(tr('leaderboard.sourcesHelpPrefix', 'Add any public GitHub repo ('))}</span><code>owner/repo</code><span data-i18n="leaderboard.sourcesHelpSuffix">${escapeHtml(tr('leaderboard.sourcesHelpSuffix', ' or URL) to track and install it here.'))}</span></p>
          <div class="lb-search-row">
            <input id="lbCustomRepoInput" class="text-input" type="text" placeholder="${escapeHtml(tr('leaderboard.customRepoPlaceholder', 'owner/repo or https://github.com/owner/repo'))}" data-i18n-placeholder="leaderboard.customRepoPlaceholder" />
            <button id="lbAddSourceBtn" class="secondary-btn" type="button" data-i18n="leaderboard.addSource">${escapeHtml(tr('leaderboard.addSource', 'Add Source'))}</button>
          </div>
          <div id="lbCustomSourcesList" class="lb-custom-sources-list"></div>
        </div>
      </details>

      <div id="lbResultsList" class="lb-results-list"></div>
    </div>
  `;
}

/**
 * Mounts and wires the Online Leaderboard sub-tab inside the + Install modal.
 */
export function initLeaderboardTab({ containerEl, getProjectDir, onInstalled, onToast }) {
  if (!containerEl) return null;

  const state = {
    loaded: false,
    loading: false,
    view: 'all-time',
    query: '',
    hideInstalled: false,
    confirmSlug: null,
    items: [],
    sources: [],
    cacheMeta: null,
  };

  const viewBtns = Array.from(containerEl.querySelectorAll('[data-lb-view]'));
  const hideInstalledToggle = containerEl.querySelector('#lbHideInstalledToggle');
  const scopeSelect = containerEl.querySelector('#lbInstallScope');
  const searchInput = containerEl.querySelector('#lbSearchInput');
  const refreshBtn = containerEl.querySelector('#lbRefreshBtn');
  const statusBar = containerEl.querySelector('#lbStatusBar');
  const customRepoInput = containerEl.querySelector('#lbCustomRepoInput');
  const addSourceBtn = containerEl.querySelector('#lbAddSourceBtn');
  const customSourcesList = containerEl.querySelector('#lbCustomSourcesList');
  const resultsList = containerEl.querySelector('#lbResultsList');

  function updateViewButtons() {
    for (const btn of viewBtns) {
      const active = btn.dataset.lbView === state.view;
      btn.classList.toggle('active', active);
      btn.setAttribute('aria-pressed', active ? 'true' : 'false');
    }
  }

  function renderStatusBar() {
    if (!statusBar) return;
    if (state.loading) {
      statusBar.textContent = tr('leaderboard.refreshingStatus', 'Refreshing online rankings...');
      return;
    }
    const meta = state.cacheMeta || {};
    const partsHtml = [escapeHtml(formatCacheAge(meta.updatedAt))];
    if (typeof meta.remaining === 'number') {
      const apiTip = tr(
        'leaderboard.apiTooltip',
        'GitHub allows 60 free unauthenticated API requests per hour per network. Cached rankings still work if this reaches 0.'
      );
      partsHtml.push(
        `<span class="lb-rate-hint" data-tooltip="${escapeHtml(apiTip)}" title="${escapeHtml(apiTip)}">${escapeHtml(tr('leaderboard.apiLeft', 'GitHub API left: {remaining}/60', { remaining: meta.remaining }))}</span>`
      );
    }
    const joined = partsHtml.join(' · ');
    if (meta.notice) {
      statusBar.innerHTML = `<span class="lb-notice-warn">${escapeHtml(meta.notice)}</span> (${joined})`;
      return;
    }
    statusBar.innerHTML = joined;
  }

  function renderCustomSources() {
    if (!customSourcesList) return;
    const custom = (state.sources || []).filter((s) => s.custom);
    if (custom.length === 0) {
      customSourcesList.innerHTML = `<span class="helper-text">${escapeHtml(tr('leaderboard.noCustomSourcesPrefix', 'No custom sources added yet. Built-in sources live in'))} <code>data/registries.json</code>.</span>`;
      return;
    }
    customSourcesList.innerHTML = custom
      .map(
        (s) => `
      <div class="lb-custom-source-row">
        <span><strong>${escapeHtml(s.slug)}</strong></span>
        <button class="secondary-btn compact-btn" type="button" data-remove-source="${escapeHtml(s.slug)}">${escapeHtml(tr('common.remove', 'Remove'))}</button>
      </div>`
      )
      .join('');
  }

  function filteredItems() {
    const q = state.query.trim().toLowerCase();
    return state.items.filter((item) => {
      if (state.hideInstalled && item.installedStatus?.installed) {
        return false;
      }
      if (!q) return true;
      const haystack = [
        item.name,
        item.slug,
        item.category,
        item.summary,
        item.githubDescription,
        ...(item.tags || []),
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return haystack.includes(q);
    });
  }

  function renderList() {
    if (!resultsList) return;
    const dialogEl = containerEl.closest?.('.modal-dialog');
    const prevTop = dialogEl ? dialogEl.scrollTop : 0;
    renderStatusBar();
    renderCustomSources();

    if (state.loading && state.items.length === 0) {
      resultsList.innerHTML = `<div class="empty-state">${escapeHtml(tr('leaderboard.loading', 'Loading online repositories...'))}</div>`;
      return;
    }

    const items = filteredItems();
    if (items.length === 0) {
      const msg =
        state.hideInstalled && state.items.length > 0 && !state.query.trim()
          ? tr('leaderboard.allInstalledEmpty', 'All listed repositories are already installed locally. Untick Hide Installed to show them.')
          : tr('leaderboard.noMatchEmpty', 'No repositories match that filter. Clear the search or untick Hide Installed above.');
      resultsList.innerHTML = `<div class="empty-state">${escapeHtml(msg)}</div>`;
      if (dialogEl) dialogEl.scrollTop = prevTop;
      return;
    }

    const scope = scopeSelect?.value === 'project' ? 'project' : 'global';
    const scopeLabel = scope === 'project'
      ? tr('leaderboard.scopeProjectDest', 'This Project (.agents/skills)')
      : tr('leaderboard.scopeGlobalDest', 'Global (~/.gemini/config)');

    resultsList.innerHTML = items
      .map((item) => {
        const installed = item.installedStatus?.installed;
        const active = item.installedStatus?.active;
        const badgeText = item.installedStatus?.badgeText;
        const pushed = formatDateShort(item.pushedAt);
        const starLabel = `${formatStars(item.effectiveStars)}${item.starsSource === 'catalog' ? tr('leaderboard.starsEst', ' est.') : ''}`;
        const deltaHtml =
          typeof item.starsDelta === 'number' && item.starsDelta > 0
            ? `<span class="badge badge-on">+${escapeHtml(item.starsDelta)}</span>`
            : '';
        const isConfirming = state.confirmSlug === item.slug;

        return `
        <article class="lb-card" data-lb-slug="${escapeHtml(item.slug)}">
          <div class="lb-card-top">
            <div class="lb-card-title-group">
              <span class="lb-rank">#${escapeHtml(item.rank)}</span>
              <div>
                <strong>${escapeHtml(item.name)}</strong>
                <div class="lb-repo-slug">
                  <a href="${escapeHtml(item.repoUrl)}" target="_blank" rel="noopener noreferrer">${escapeHtml(item.slug)}</a>
                </div>
              </div>
            </div>
            <div class="badge-row">
              <span class="badge ${item.badge === 'Official' || item.official ? 'badge-accent' : 'badge-off'}">${escapeHtml(item.badge)}</span>
              <span class="badge badge-off">&#9733; ${escapeHtml(starLabel)}</span>
              ${deltaHtml}
            </div>
          </div>

          <p class="item-desc" style="margin:6px 0;">${escapeHtml(item.summary || item.githubDescription || '')}</p>

          <div class="lb-card-meta">
            <div class="badge-row">
              <span class="badge badge-off">${escapeHtml(item.category)}</span>
              ${pushed ? `<span class="badge badge-off">${escapeHtml(tr('leaderboard.updatedDate', 'Updated {date}', { date: pushed }))}</span>` : ''}
              ${
                installed
                  ? `<span class="badge ${active ? 'badge-on' : 'badge-warn'}">${escapeHtml(badgeText)}</span>`
                  : ''
              }
            </div>
            <button
              class="${installed ? 'secondary-btn' : 'primary-btn'} compact-btn"
              type="button"
              data-lb-install-slug="${escapeHtml(item.slug)}"
            >${escapeHtml(installed ? tr('leaderboard.installOtherScope', 'Install to Other Scope') : tr('leaderboard.installDirect', 'Install Direct'))}</button>
          </div>

          ${
            isConfirming
              ? `
            <div class="qi-preview lb-confirm-box">
              <strong>${escapeHtml(tr('leaderboard.confirmTitle', 'Zero-Telemetry Direct Install'))}</strong>
              <p class="helper-text" style="margin:4px 0;">
                ${escapeHtml(tr('leaderboard.confirmBodyPrefix', 'Downloads'))} <code>${escapeHtml(item.slug)}</code> ${escapeHtml(tr('leaderboard.confirmBodyMiddle', 'directly from GitHub into'))} <strong>${escapeHtml(scopeLabel)}</strong>.
                ${escapeHtml(tr('leaderboard.confirmBodySuffix', 'No third-party analytics or extra scripts run automatically.'))}
              </p>
              <div class="card-actions" style="margin-top:6px;">
                <button class="primary-btn compact-btn" type="button" data-lb-confirm-slug="${escapeHtml(item.slug)}">${escapeHtml(tr('quickInstall.confirmBtn', 'Confirm & Install'))}</button>
                <button class="secondary-btn compact-btn" type="button" data-lb-cancel-slug="${escapeHtml(item.slug)}">${escapeHtml(tr('common.cancel', 'Cancel'))}</button>
              </div>
            </div>`
              : ''
          }
        </article>`;
      })
      .join('');
    if (dialogEl) dialogEl.scrollTop = prevTop;
  }

  async function load({ forceRefresh = false, autoRefresh = true } = {}) {
    state.loading = true;
    renderStatusBar();
    try {
      const projectDir = getProjectDir?.() || '';
      let data;
      if (forceRefresh) {
        const res = await fetch('/api/leaderboard/refresh', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ view: state.view, projectDir, force: true }),
        });
        data = await res.json();
        if (!res.ok) throw new Error(data.error || tr('leaderboard.errRefresh', 'Could not refresh leaderboard.'));
      } else {
        const params = new URLSearchParams({
          view: state.view,
          projectDir,
          refresh: autoRefresh ? '1' : '0',
        });
        const res = await fetch(`/api/leaderboard?${params.toString()}`);
        data = await res.json();
        if (!res.ok) throw new Error(data.error || tr('leaderboard.errLoad', 'Could not load leaderboard.'));
      }
      state.loaded = true;
      state.items = Array.isArray(data.items) ? data.items : [];
      state.sources = Array.isArray(data.sources) ? data.sources : [];
      state.cacheMeta = data.cacheMeta || null;
    } catch (err) {
      onToast?.(err.message || tr('leaderboard.errLoad', 'Could not load leaderboard.'));
    } finally {
      state.loading = false;
      renderList();
    }
  }

  viewBtns.forEach((btn) => {
    btn.addEventListener('click', () => {
      state.view = btn.dataset.lbView || 'all-time';
      state.confirmSlug = null;
      updateViewButtons();
      load({ forceRefresh: false, autoRefresh: false });
    });
  });

  scopeSelect?.addEventListener('change', () => {
    if (state.confirmSlug) renderList();
  });

  hideInstalledToggle?.addEventListener('change', () => {
    state.hideInstalled = Boolean(hideInstalledToggle.checked);
    renderList();
  });

  searchInput?.addEventListener('input', () => {
    state.query = searchInput.value || '';
    renderList();
  });

  refreshBtn?.addEventListener('click', () => {
    load({ forceRefresh: true });
  });

  addSourceBtn?.addEventListener('click', async () => {
    const repoInput = customRepoInput?.value.trim() || '';
    if (!repoInput) {
      onToast?.(tr('leaderboard.errEnterRepo', 'Enter a GitHub repository URL or owner/repo first.'));
      return;
    }
    addSourceBtn.disabled = true;
    try {
      const res = await fetch('/api/leaderboard/sources', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ repoUrl: repoInput }),
      });
      const out = await res.json();
      if (!res.ok) throw new Error(out.error || tr('leaderboard.errAddSource', 'Could not add custom source.'));
      customRepoInput.value = '';
      onToast?.(tr('leaderboard.toastAddedSource', 'Added {slug} to Leaderboard.', { slug: out.entry?.slug || 'custom source' }));
      await load({ forceRefresh: true });
    } catch (err) {
      onToast?.(err.message);
    } finally {
      addSourceBtn.disabled = false;
    }
  });

  customSourcesList?.addEventListener('click', async (e) => {
    const btn = e.target.closest?.('[data-remove-source]');
    if (!btn) return;
    const slug = btn.dataset.removeSource;
    btn.disabled = true;
    try {
      const res = await fetch(`/api/leaderboard/sources?id=${encodeURIComponent(slug)}`, {
        method: 'DELETE',
      });
      const out = await res.json();
      if (!res.ok) throw new Error(out.error || tr('leaderboard.errRemoveSource', 'Could not remove source.'));
      onToast?.(tr('leaderboard.toastRemovedSource', 'Removed {slug} from custom sources.', { slug }));
      await load({ forceRefresh: false, autoRefresh: false });
    } catch (err) {
      onToast?.(err.message);
      btn.disabled = false;
    }
  });

  resultsList?.addEventListener('click', async (e) => {
    const startBtn = e.target.closest?.('[data-lb-install-slug]');
    if (startBtn) {
      const slug = startBtn.dataset.lbInstallSlug;
      state.confirmSlug = state.confirmSlug === slug ? null : slug;
      renderList();
      return;
    }

    const cancelBtn = e.target.closest?.('[data-lb-cancel-slug]');
    if (cancelBtn) {
      state.confirmSlug = null;
      renderList();
      return;
    }

    const confirmBtn = e.target.closest?.('[data-lb-confirm-slug]');
    if (confirmBtn) {
      const slug = confirmBtn.dataset.lbConfirmSlug;
      const item = state.items.find((i) => i.slug === slug);
      if (!item) return;

      confirmBtn.disabled = true;
      confirmBtn.textContent = tr('common.installing', 'Installing...');
      try {
        const res = await fetch('/api/leaderboard/install', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            owner: item.owner,
            repo: item.repo,
            defaultBranch: item.defaultBranch || 'main',
            targetScope: scopeSelect?.value === 'project' ? 'project' : 'global',
            projectDir: getProjectDir?.() || '',
          }),
        });
        const out = await res.json();
        if (!res.ok) {
          onToast?.(out.error || tr('leaderboard.errDirectInstall', 'Direct install could not complete.'));
          confirmBtn.disabled = false;
          confirmBtn.textContent = tr('quickInstall.confirmBtn', 'Confirm & Install');
          return;
        }
        state.confirmSlug = null;
        onToast?.(out.message || tr('leaderboard.toastInstalled', 'Installed {slug} safely!', { slug: item.slug }));
        await onInstalled?.(out);
      } catch {
        onToast?.(tr('leaderboard.errDirectInstallNetwork', 'Could not finish direct install from GitHub.'));
        confirmBtn.disabled = false;
        confirmBtn.textContent = tr('quickInstall.confirmBtn', 'Confirm & Install');
      }
    }
  });

  return {
    ensureLoaded() {
      if (!state.loaded && !state.loading) {
        load({ forceRefresh: false, autoRefresh: true });
      }
    },
    reload() {
      return load({ forceRefresh: false, autoRefresh: false });
    },
    rerender() {
      applyStaticTranslations(containerEl);
      if (state.loaded) {
        load({ forceRefresh: false, autoRefresh: false });
      } else {
        renderStatusBar();
        renderCustomSources();
      }
    },
  };
}
