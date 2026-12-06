import { tr } from './i18n.js';
import {
  renderGoalFinderCard,
  renderQuickApplyCard,
  wireGoalFinderHandlers,
  wireQuickApplyHandlers,
} from './quick-apply.js';

function escapeHtml(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function renderInstallStateBadges(item) {
  const st = item.installStates || {};
  const badges = [];
  if (st.global === 'active') badges.push(`<span class="badge badge-on">${escapeHtml(tr('recommended.globalActive', 'Global: Active'))}</span>`);
  else if (st.global === 'disabled') badges.push(`<span class="badge badge-warn">${escapeHtml(tr('recommended.globalDisabled', 'Global: Disabled'))}</span>`);
  if (st.project === 'active') badges.push(`<span class="badge badge-on">${escapeHtml(tr('recommended.projectActive', 'Project: Active'))}</span>`);
  else if (st.project === 'disabled') badges.push(`<span class="badge badge-warn">${escapeHtml(tr('recommended.projectDisabled', 'Project: Disabled'))}</span>`);
  if (badges.length === 0 && item.installed) {
    badges.push(`<span class="badge badge-on">${escapeHtml(tr('install.installedBadge', 'Installed'))}</span>`);
  }
  return badges.join('');
}

/**
 * Renders the Milestone 5 "Recommended / Discover" catalog tab.
 */
export async function renderRecommendedView({
  containerEl,
  projectDir,
  popoverEl = null,
  goalState = {},
  goalOpen = true,
  quickApplyState = {},
  quickApplyOpen = false,
  onGoalOpenChange = null,
  onGoalStateChange = null,
  onQuickApplyOpenChange = null,
  onQuickApplyStateChange = null,
  onToggleDone = null,
  onPrepareInstall,
  onToast,
}) {
  containerEl.innerHTML = `<div class="helper-text">${escapeHtml(tr('recommended.loading', 'Loading curated recommendations...'))}</div>`;
  const res = await fetch(`/api/recommendations?projectDir=${encodeURIComponent(projectDir)}`);
  const data = await res.json();
  if (!res.ok) {
    containerEl.innerHTML = `<div class="warning-box">${escapeHtml(data.error || tr('recommended.errLoad', 'Could not load recommendations.'))}</div>`;
    return;
  }

  const items = Array.isArray(data.items) ? data.items : [];
  const categories = ['All', ...new Set(items.map((i) => i.category).filter(Boolean))];
  let activeCategory = 'All';

  function draw() {
    const visible = activeCategory === 'All' ? items : items.filter((i) => i.category === activeCategory);
    containerEl.innerHTML = `
      <section class="basics-stack">
        ${renderGoalFinderCard({ goalState, open: goalOpen })}
        ${renderQuickApplyCard({ quickApplyState, open: quickApplyOpen })}

        <article class="card">
          <div class="section-header">
            <div>
              <h2>${escapeHtml(tr('recommended.title', 'Recommended Tools & Plugins'))}</h2>
              <p class="helper-text">${escapeHtml(tr('recommended.subtitlePrefix', 'Hand-picked from your local editable'))} <code>data/recommendations.json</code> ${escapeHtml(tr('recommended.subtitleSuffix', 'catalog.'))}</p>
            </div>
            <button id="refreshCatalogStarsBtn" class="secondary-btn" type="button" data-tooltip="${escapeHtml(tr('recommended.refreshStarsTooltip', 'Check GitHub stars for these tools (respects 24h cache & 60/hr limit).'))}">
              ${escapeHtml(tr('recommended.refreshStars', 'Refresh Catalog Stars'))}
            </button>
          </div>
          <div class="scope-tabs" style="margin-top:8px;">
            ${categories
              .map(
                (cat) => `
              <button class="scope-tab rec-cat-btn ${cat === activeCategory ? 'active' : ''}" data-cat="${escapeHtml(cat)}" type="button">
                ${escapeHtml(cat === 'All' ? tr('recommended.allCategory', 'All') : cat)}
              </button>`
              )
              .join('')}
          </div>
        </article>

        <div class="cards-grid">
          ${visible
            .map((item) => {
              const starsText = typeof item.stars === 'number' ? `★ ${item.stars.toLocaleString()}` : '';
              const st = item.installStates || {};
              const fullyActiveBoth = st.global === 'active' && st.project === 'active';
              const preferredScope = !st.global ? 'global' : !st.project ? 'project' : 'global';
              const actionBtn = fullyActiveBoth
                ? `<span class="tooltip-wrap" data-tooltip="${escapeHtml(tr('recommended.activeBothTooltip', 'Already active in both Global and This Project.'))}">
                     <button class="primary-btn rec-prepare-btn" type="button" disabled>${escapeHtml(tr('recommended.activeBoth', 'Active in Both ✓'))}</button>
                   </span>`
                : `<button class="primary-btn rec-prepare-btn" type="button" data-scope="${preferredScope}" data-cmd="${escapeHtml(item.installCommand || item.repoUrl || '')}">
                     ${escapeHtml(item.installed ? tr('install.installAnotherCopy', 'Install Another Copy') : tr('install.prepareInstall', 'Prepare Install'))}
                   </button>`;

              return `
                <article class="item-card">
                  <div class="item-top">
                    <div class="item-title">${escapeHtml(item.name)}</div>
                    <div class="badge-row">
                      ${renderInstallStateBadges(item)}
                      <span class="badge badge-accent">${escapeHtml(item.category || tr('recommended.toolBadge', 'Tool'))}</span>
                    </div>
                  </div>
                  <div class="badge-row">
                    <span class="badge badge-off">${escapeHtml(item.level || tr('common.recommended', 'Recommended'))}</span>
                    ${
                      item.repoUrl
                        ? `<a class="repo-link" href="${escapeHtml(item.repoUrl)}" target="_blank" rel="noopener noreferrer">
                            ${escapeHtml(item.owner)}/${escapeHtml(item.repo)}
                          </a>`
                        : ''
                    }
                    ${starsText ? `<span class="badge badge-accent">${starsText}</span>` : ''}
                  </div>
                  <p class="item-desc">${escapeHtml(item.whyImportant)}</p>
                  <div class="card-footer">
                    <div class="card-controls-row">
                      ${actionBtn}
                      <span class="helper-text" style="margin:0;">${escapeHtml(item.owner || '')}</span>
                    </div>
                  </div>
                </article>
              `;
            })
            .join('')}
        </div>
      </section>
    `;

    containerEl.querySelectorAll('.rec-cat-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        activeCategory = btn.dataset.cat;
        draw();
      });
    });

    containerEl.querySelector('#refreshCatalogStarsBtn').addEventListener('click', async (e) => {
      const btn = e.currentTarget;
      btn.disabled = true;
      btn.textContent = tr('common.refreshing', 'Refreshing...');
      try {
        const r = await fetch('/api/github/refresh', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ projectDir }),
        });
        const out = await r.json();
        onToast(out.warning || tr('recommended.toastRefreshedStars', 'Updated stars for {count} repo(s).', { count: out.fetchedCount }));
        await renderRecommendedView({
          containerEl,
          projectDir,
          popoverEl,
          goalState,
          goalOpen,
          quickApplyState,
          quickApplyOpen,
          onGoalOpenChange,
          onGoalStateChange,
          onQuickApplyOpenChange,
          onQuickApplyStateChange,
          onToggleDone,
          onPrepareInstall,
          onToast,
        });
      } catch {
        onToast(tr('recommended.errRefreshStars', 'Could not refresh GitHub stars right now.'));
        btn.disabled = false;
        btn.textContent = tr('recommended.refreshStars', 'Refresh Catalog Stars');
      }
    });

    containerEl.querySelectorAll('.rec-prepare-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        const cmd = btn.dataset.cmd;
        if (cmd) onPrepareInstall(cmd, btn.dataset.scope || 'global');
      });
    });

    wireGoalFinderHandlers({
      containerEl,
      projectDir,
      popoverEl,
      goalState,
      onOpenChange: (isOpen) => {
        goalOpen = isOpen;
        onGoalOpenChange?.(isOpen);
      },
      onStateChange: (next) => {
        goalState = next;
        onGoalStateChange?.(next);
      },
      onToggleDone,
      onToast,
    });

    wireQuickApplyHandlers({
      containerEl,
      projectDir,
      popoverEl,
      quickApplyState,
      onOpenChange: (isOpen) => {
        quickApplyOpen = isOpen;
        onQuickApplyOpenChange?.(isOpen);
      },
      onStateChange: (next) => {
        quickApplyState = next;
        onQuickApplyStateChange?.(next);
      },
      onApplied: onToggleDone,
      onToast,
    });
  }

  draw();
}
