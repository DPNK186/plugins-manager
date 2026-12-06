import { renderBudgetAdvisor, wireBudgetAdvisorHandlers } from './budget-advisor.js';
import { renderChatHealthCoachCard, wireChatHealthCoachHandlers } from './chat-health-coach.js';
import { getCurrentLocale, tr } from './i18n.js';

function escapeHtml(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function localizedScopeName(scope) {
  return scope === 'project' ? tr('common.thisProject', 'This Project') : tr('common.global', 'Global');
}

function localizedKindName(kind) {
  return kind === 'plugin' ? tr('common.plugin', 'Plugin') : tr('common.skill', 'Skill');
}

function renderMissingRepoRows(missingItems) {
  if (missingItems.length === 0) {
    return `<div class="empty-state"><strong>${escapeHtml(tr('repoRecovery.emptyTitle', 'Every visible item has a GitHub repo link!'))}</strong>${escapeHtml(tr('repoRecovery.emptyBody', 'You can refresh GitHub stars anytime above or check Ignored local items below.'))}</div>`;
  }
  return missingItems
    .map(
      (item) => `
      <div class="hog-row recovery-row" data-watch-key="${escapeHtml(item.watchKey)}">
        <div class="hog-info">
          <strong>${escapeHtml(item.name)}</strong>
          <span>${escapeHtml(tr('repoRecovery.noRepoYet', '{scope} {kind} • No GitHub repo linked yet', {
            scope: localizedScopeName(item.scope),
            kind: localizedKindName(item.kind),
          }))}</span>
        </div>
        <div class="recovery-actions">
          <a class="secondary-btn repo-btn-link" href="https://github.com/search?q=${encodeURIComponent(`${item.name} antigravity`)}&type=repositories" target="_blank" rel="noopener noreferrer">${escapeHtml(tr('cards.searchOnGithub', 'Search on GitHub'))}</a>
          <input class="text-input compact-input repo-link-input" type="text" placeholder="${escapeHtml(tr('cards.repoInputPlaceholder', 'owner/repo or https://github.com/...'))}" aria-label="${escapeHtml(tr('repoRecovery.linkGithubAria', 'Link GitHub URL for {name}', { name: item.name }))}" />
          <button class="primary-btn save-repo-link-btn" type="button" data-key="${escapeHtml(item.watchKey)}">${escapeHtml(tr('cards.linkRepo', 'Link Repo'))}</button>
          <button class="secondary-btn ignore-missing-repo-btn" type="button" data-key="${escapeHtml(item.watchKey)}" data-name="${escapeHtml(item.name)}" data-kind="${escapeHtml(item.kind)}" data-scope="${escapeHtml(item.scope)}" data-tooltip="${escapeHtml(tr('repoRecovery.ignoreTooltip', 'Hide this local-only item from missing repo warnings.'))}">${escapeHtml(tr('repoRecovery.ignoreBtn', 'Ignore'))}</button>
        </div>
      </div>`
    )
    .join('');
}

/**
 * Shared markup builder for ignored duplicate groups and ignored missing-repo items
 * used in both the Dashboard tab and Settings Control Center.
 */
export function renderIgnoredListsHtml({
  ignoredDups = [],
  ignoredMissing = [],
  showEmpty = false,
  collapsible = true,
} = {}) {
  const unignoreLabel = tr('ignored.unignore', 'Un-ignore');
  const dupRows =
    ignoredDups.length === 0
      ? showEmpty
        ? `<div class="helper-text">${escapeHtml(tr('ignored.emptyDups', 'No ignored duplicate groups right now.'))}</div>`
        : ''
      : ignoredDups
          .map(
            (d) => `
          <div class="hog-row">
            <div class="hog-info">
              <strong>${escapeHtml(d.title || d.id || d)}</strong>
              <span>${escapeHtml(tr('ignored.hiddenDupsNote', 'Hidden from active duplicate warnings'))}</span>
            </div>
            <button class="secondary-btn unignore-dup-btn" type="button" data-dup-id="${escapeHtml(d.id || d)}">${escapeHtml(unignoreLabel)}</button>
          </div>`
          )
          .join('');

  const repoRows =
    ignoredMissing.length === 0
      ? showEmpty
        ? `<div class="helper-text">${escapeHtml(tr('ignored.emptyRepos', 'No ignored missing-repo items right now.'))}</div>`
        : ''
      : ignoredMissing
          .map(
            (item) => `
          <div class="hog-row">
            <div class="hog-info">
              <strong>${escapeHtml(item.name || item.key || item)}</strong>
              <span>${escapeHtml(localizedScopeName(item.scope || 'global'))} ${escapeHtml(localizedKindName(item.kind || 'item'))}</span>
            </div>
            <button class="secondary-btn unignore-missing-repo-btn" type="button" data-key="${escapeHtml(item.key || item)}">${escapeHtml(unignoreLabel)}</button>
          </div>`
          )
          .join('');

  const dupsTitle = tr('ignored.dupsHeading', 'Manage Ignored Duplicate Groups ({count})', {
    count: ignoredDups.length,
  });
  const reposTitle = tr('ignored.reposHeading', 'Manage Ignored Missing Repos ({count})', {
    count: ignoredMissing.length,
  });

  const duplicatesHtml = !dupRows
    ? ''
    : collapsible
      ? `<details class="settings-collapsible" style="margin-top:8px;">
           <summary>${escapeHtml(dupsTitle)}</summary>
           <div class="hog-list" style="margin-top:8px;">${dupRows}</div>
         </details>`
      : `<div class="settings-subsection">
           <strong>${escapeHtml(dupsTitle)}</strong>
           <div class="hog-list">${dupRows}</div>
         </div>`;

  const missingReposHtml = !repoRows
    ? ''
    : collapsible
      ? `<details class="settings-collapsible" style="margin-top:10px;">
           <summary>${escapeHtml(reposTitle)}</summary>
           <div class="hog-list" style="margin-top:8px;">${repoRows}</div>
         </details>`
      : `<div class="settings-subsection">
           <strong>${escapeHtml(reposTitle)}</strong>
           <div class="hog-list">${repoRows}</div>
         </div>`;

  return {
    duplicatesHtml,
    missingReposHtml,
    combinedHtml: `${duplicatesHtml}${missingReposHtml}`,
  };
}

/**
 * Shared Un-ignore click handlers for duplicate groups and missing-repo items.
 */
export function wireIgnoredHandlers({ containerEl, onResolved, onGithubRefreshed, onToast }) {
  containerEl.querySelectorAll('.unignore-missing-repo-btn').forEach((btn) => {
    btn.addEventListener('click', async () => {
      try {
        const r = await fetch('/api/github/ignore', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ key: btn.dataset.key, ignore: false }),
        });
        if (!r.ok) throw new Error(tr('ignored.errRestoreItem', 'Could not restore item.'));
        onToast(tr('ignored.toastRestoredItem', 'Restored item to repo recovery list.'));
        if (typeof onGithubRefreshed === 'function') onGithubRefreshed();
      } catch (err) {
        onToast(err.message);
      }
    });
  });

  containerEl.querySelectorAll('.unignore-dup-btn').forEach((btn) => {
    btn.addEventListener('click', async () => {
      try {
        const r = await fetch('/api/duplicates/ignore', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ id: btn.dataset.dupId, ignore: false }),
        });
        if (!r.ok) throw new Error(tr('ignored.errRestoreDup', 'Could not restore duplicate group.'));
        onToast(tr('ignored.toastRestoredDup', 'Restored duplicate group to active checks.'));
        if (typeof onResolved === 'function') onResolved();
      } catch (err) {
        onToast(err.message);
      }
    });
  });
}

function renderUpdatesNoticeBar({ updatesState = null }) {
  const items = Array.isArray(updatesState?.items) ? updatesState.items : [];
  const availableCount = items.filter((i) => i.updateAvailable).length;

  let badgeClass = 'badge-off';
  let badgeText = tr('health.updatesBadge', 'Updates');
  let summaryText = tr('health.updatesSummaryDefault', 'Check your GitHub-linked plugins and skills for updates.');
  const btnText = tr('health.updatesViewBtn', 'View');

  if (updatesState?.rateLimited) {
    badgeClass = 'badge-warn';
    badgeText = tr('updates.rateLimitWait', 'Rate Limit Wait');
    summaryText = tr('health.updatesRateLimited', 'GitHub rate limit reached — view cached update status.');
  } else if (updatesState) {
    if (availableCount > 0) {
      badgeClass = 'badge-accent';
      badgeText =
        availableCount === 1
          ? tr('health.updatesAvailableBadgeOne', '1 Update Available')
          : tr('health.updatesAvailableBadgeMany', '{count} Updates Available', { count: availableCount });
      summaryText =
        availableCount === 1
          ? tr('health.updatesAvailableSummaryOne', '1 linked tool has newer commits on GitHub.')
          : tr('health.updatesAvailableSummaryMany', '{count} linked tools have newer commits on GitHub.', {
              count: availableCount,
            });
    } else {
      badgeClass = 'badge-on';
      badgeText = tr('health.updatesUpToDateBadge', 'Up to Date');
      summaryText = tr('health.updatesUpToDateSummary', 'All checked GitHub-linked tools are up to date.');
    }
  }

  return `
    <div class="updates-notice-bar ${availableCount > 0 ? 'has-updates' : ''}">
      <div class="updates-notice-left">
        <span class="badge ${badgeClass}">${escapeHtml(badgeText)}</span>
        <span>${escapeHtml(summaryText)}</span>
      </div>
      <button id="dashboardOpenUpdatesBtn" class="secondary-btn mini-btn" type="button">${escapeHtml(btnText)}</button>
    </div>
  `;
}

function renderPlacementCard({ placementAdvice = {}, collapsed = false }) {
  const toProject = Array.isArray(placementAdvice?.projectCandidates) ? placementAdvice.projectCandidates : [];
  const toGlobal = Array.isArray(placementAdvice?.globalCandidates) ? placementAdvice.globalCandidates : [];
  const total = toProject.length + toGlobal.length;

  const renderRows = (list) =>
    list
      .map((item) => {
        const isToProject = item.suggestedScope === 'project';
        const hasPath = Boolean(item.path);
        const already = Boolean(item.alreadyInTarget);
        const alreadyProjTitle = tr('placement.alreadyInProjectTitle', 'Already exists in this project');
        const alreadyGlobTitle = tr('placement.alreadyInGlobalTitle', 'Already exists in Global');
        const actionButtonsHtml = isToProject
          ? `
            ${
              hasPath
                ? `<button class="secondary-btn mini-btn placement-action-btn" type="button" data-action="add-to-project" data-kind="${escapeHtml(item.kind)}" data-id="${escapeHtml(item.id)}" data-name="${escapeHtml(item.name)}" data-path="${escapeHtml(item.path)}" data-enabled="${item.enabled !== false ? 'true' : 'false'}" ${already ? `disabled title="${escapeHtml(alreadyProjTitle)}"` : ''}>${escapeHtml(already ? tr('placement.inProject', 'In Project') : tr('placement.addToProject', 'Add to Project'))}</button>`
                : ''
            }
            <button class="secondary-btn mini-btn placement-action-btn" type="button" data-action="move-to-project" data-kind="${escapeHtml(item.kind)}" data-id="${escapeHtml(item.id)}" data-name="${escapeHtml(item.name)}" data-path="${escapeHtml(item.path || '')}" data-enabled="${item.enabled !== false ? 'true' : 'false'}" ${already ? `disabled title="${escapeHtml(alreadyProjTitle)}"` : ''}>${escapeHtml(tr('cards.moveToProject', 'Move to Project'))}</button>
          `
          : `
            <button class="secondary-btn mini-btn placement-action-btn" type="button" data-action="move-to-global" data-kind="${escapeHtml(item.kind)}" data-id="${escapeHtml(item.id)}" data-name="${escapeHtml(item.name)}" data-path="${escapeHtml(item.path || '')}" data-enabled="${item.enabled !== false ? 'true' : 'false'}" ${already ? `disabled title="${escapeHtml(alreadyGlobTitle)}"` : ''}>${escapeHtml(already ? tr('placement.inGlobal', 'In Global') : tr('cards.moveToGlobal', 'Move to Global'))}</button>
          `;

        const suggestedText = isToProject
          ? tr('placement.suggestedProject', 'Project-Only')
          : tr('placement.suggestedGlobal', 'Global');
        return `
      <div class="hog-row placement-row" data-placement-key="${escapeHtml(item.key)}">
        <div class="hog-info">
          <strong>${escapeHtml(item.name)}</strong>
          <span>${escapeHtml(tr('placement.suggestedLine', '{scope} {kind} → Suggested:', {
            scope: localizedScopeName(item.currentScope),
            kind: localizedKindName(item.kind),
          }))} <strong>${escapeHtml(suggestedText)}</strong></span>
          <span class="muted">${escapeHtml(item.reason)}</span>
          <div class="placement-confirm-host"></div>
        </div>
        <div class="placement-row-actions">
          <span class="badge badge-accent">${escapeHtml(item.badge)}</span>
          ${actionButtonsHtml}
        </div>
      </div>`;
      })
      .join('');

  const bodyHtml =
    total === 0
      ? `<div class="empty-state"><strong>${escapeHtml(tr('placement.emptyTitle', 'Your Global vs. Project placement looks well-balanced!'))}</strong>${escapeHtml(tr('placement.emptyBody', 'General helpers are scoped cleanly and heavy stack tools are not crowding every workspace.'))}</div>`
      : `
        ${
          toProject.length > 0
            ? `<div class="advisor-subgroup">
                 <strong>${escapeHtml(tr('placement.toProjectHeader', 'Consider Moving or Scoping to Project-Only ({count})', { count: toProject.length }))}</strong>
                 <div class="hog-list">${renderRows(toProject)}</div>
               </div>`
            : ''
        }
        ${
          toGlobal.length > 0
            ? `<div class="advisor-subgroup" style="margin-top:10px;">
                 <strong>${escapeHtml(tr('placement.toGlobalHeader', 'Consider Moving to Global ({count})', { count: toGlobal.length }))}</strong>
                 <div class="hog-list">${renderRows(toGlobal)}</div>
               </div>`
            : ''
        }
      `;

  const tipBadge =
    total > 0
      ? total === 1
        ? tr('placement.tipOne', '1 Tip')
        : tr('placement.tipMany', '{count} Tips', { count: total })
      : tr('placement.balanced', 'Balanced');

  return `
    <details class="card dashboard-card" data-card-key="placement" ${collapsed ? '' : 'open'}>
      <summary class="dashboard-summary">
        <div class="dashboard-summary-main">
          <span class="collapse-caret" aria-hidden="true"></span>
          <div>
            <h2>${escapeHtml(tr('placement.title', 'Placement Advisor (Global vs. Project)'))}</h2>
            <p class="helper-text">${escapeHtml(tr('placement.desc', 'Spots heavy or stack-specific Global tools that belong in one project, and everyday Project helpers worth sharing globally.'))}</p>
          </div>
        </div>
        <span class="badge ${total > 0 ? 'badge-accent' : 'badge-on'}">${escapeHtml(tipBadge)}</span>
      </summary>
      <div class="dashboard-card-body">${bodyHtml}</div>
    </details>
  `;
}

function renderStaleConfigsCard({ staleConfigs = [], collapsed = false }) {
  const list = Array.isArray(staleConfigs) ? staleConfigs : [];
  const bodyHtml =
    list.length === 0
      ? `<div class="empty-state"><strong>${escapeHtml(tr('stale.emptyTitle', 'All rules and standalone skills look fresh'))}</strong>${escapeHtml(tr('stale.emptyBody', 'Everything has been updated or reviewed within the last 90 days.'))}</div>`
      : `<div class="hog-list">
          ${list
            .map(
              (item) => `
            <div class="hog-row">
              <div class="hog-info">
                <strong>${escapeHtml(item.name)}</strong>
                <span>${escapeHtml(tr('stale.untouchedDays', '{scope} {kind} • {days} days untouched', {
                  scope: localizedScopeName(item.scope),
                  kind: item.kind === 'rule' ? tr('manage.rules', 'Rule') : tr('common.skill', 'Skill'),
                  days: item.ageDays,
                }))}</span>
                <span class="muted">${escapeHtml(item.reason)}</span>
              </div>
              <div class="card-actions">
                ${
                  item.kind === 'rule' && item.path
                    ? `<button class="secondary-btn stale-edit-rule-btn" type="button" data-rule-path="${escapeHtml(item.path)}">${escapeHtml(tr('stale.editRule', 'Edit Rule'))}</button>`
                    : ''
                }
                <button class="primary-btn mark-stale-reviewed-btn" type="button" data-stale-key="${escapeHtml(item.key)}">${escapeHtml(tr('stale.markReviewed', 'Mark Reviewed'))}</button>
              </div>
            </div>`
            )
            .join('')}
        </div>`;

  const staleBadge =
    list.length > 0
      ? tr('stale.toReview', '{count} To Review', { count: list.length })
      : tr('stale.allFresh', 'All Fresh');

  return `
    <details class="card dashboard-card" data-card-key="staleConfigs" ${collapsed ? '' : 'open'}>
      <summary class="dashboard-summary">
        <div class="dashboard-summary-main">
          <span class="collapse-caret" aria-hidden="true"></span>
          <div>
            <h2>${escapeHtml(tr('stale.title', '90-Day Stale Config Check'))}</h2>
            <p class="helper-text">${escapeHtml(tr('stale.desc', 'Highlights older rules and standalone skills untouched for 90+ days so you can trim or confirm them.'))}</p>
          </div>
        </div>
        <span class="badge ${list.length > 0 ? 'badge-warn' : 'badge-on'}">${escapeHtml(staleBadge)}</span>
      </summary>
      <div class="dashboard-card-body">${bodyHtml}</div>
    </details>
  `;
}

/**
 * Renders the collapsible Dashboard view (Budgets, Chat Health Coach, Updates, Placement Advisor,
 * 90-Day Stale Configs, Duplicate Detector, and GitHub Source / Repo Recovery).
 */
export function renderHealthView({
  containerEl,
  scan,
  projectDir,
  chatHealth = null,
  selectedChatSessionId = '',
  chatCheckinState = null,
  updatesState = null,
  popoverEl = null,
  onOpenUpdates = null,
  onChatLiveUpdated = null,
  onChatSessionSelected = null,
  onCheckInResult = null,
  onResolved,
  onGithubRefreshed,
  onOpenRules,
  onToast,
}) {
  const { duplicates = [], githubCacheUpdatedAt } = scan;
  const ignoredMissing = Array.isArray(scan.ignoredMissingRepos) ? scan.ignoredMissingRepos : [];
  const ignoredDups = Array.isArray(scan.ignoredDuplicates) ? scan.ignoredDuplicates : [];
  const ignoredMissingKeys = new Set(ignoredMissing.map((i) => (typeof i === 'string' ? i : i.key)));
  const collapsedCards = scan.preferences?.collapsedCards || {};
  const staleConfigs = Array.isArray(scan.staleConfigs) ? scan.staleConfigs : [];
  const placementAdvice = scan.placementAdvice || { globalCandidates: [], projectCandidates: [] };

  const localeTag = getCurrentLocale() === 'vi' ? 'vi-VN' : undefined;
  const updatedText = githubCacheUpdatedAt
    ? tr('repoRecovery.lastRefreshed', 'Last refreshed: {date}', {
        date: new Date(githubCacheUpdatedAt).toLocaleString(localeTag),
      })
    : tr('repoRecovery.notRefreshedYet', 'Not refreshed yet (cached 24h after first check)');

  const allRepoItems = [
    ...(scan.plugins || []).map((p) => ({ ...p, kind: 'plugin' })),
    ...(scan.globalSkills || []).map((s) => ({ ...s, kind: 'skill' })),
    ...(scan.projectSkills || []).map((s) => ({ ...s, kind: 'skill' })),
  ];
  const unlinkedAll = allRepoItems.filter((item) => !item.github);
  const missingRepoItems = unlinkedAll.filter((item) => !ignoredMissingKeys.has(item.watchKey));
  const linkedCount = allRepoItems.length - unlinkedAll.length;

  const rulesPct = scan.health?.rulesBudget?.percent || 0;
  const customPct = scan.health?.customizationsBudget?.percent || 0;
  const maxPct = Math.max(rulesPct, customPct);
  const budgetSummaryBadge =
    maxPct >= 95
      ? `<span class="badge badge-danger">${escapeHtml(tr('health.peakBadge', '{percent}% Peak', { percent: maxPct }))}</span>`
      : maxPct > 75
        ? `<span class="badge badge-warn">${escapeHtml(tr('health.peakBadge', '{percent}% Peak', { percent: maxPct }))}</span>`
        : `<span class="badge badge-on">${escapeHtml(tr('health.rulesToolsBadge', 'Rules {rules}% • Tools {tools}%', { rules: rulesPct, tools: customPct }))}</span>`;

  const dupHtml =
    duplicates.length === 0
      ? `<div class="empty-state"><strong>${escapeHtml(tr('duplicates.emptyTitle', 'No active duplicate skills detected'))}</strong>${escapeHtml(tr('duplicates.emptyBody', 'Every visible active skill has a unique role (or is hidden in your Ignored list below).'))}</div>`
      : duplicates
          .map(
            (grp, idx) => `
          <article class="card dup-card">
            <div class="section-header">
              <div>
                <strong>${escapeHtml(tr('duplicates.groupTitle', 'Duplicate: {title}', { title: grp.title }))}</strong>
                <p class="helper-text">${escapeHtml(tr('duplicates.groupDesc', 'Found in {count} places at once. Choose which copy or copies you want to keep active.', { count: grp.items.length }))}</p>
              </div>
              <div class="card-actions">
                <button class="primary-btn resolve-dup-btn" type="button" data-grp-idx="${idx}">
                  ${escapeHtml(tr('duplicates.keepSelectedBtn', 'Keep Selected & Pause Others'))}
                </button>
                <button class="secondary-btn ignore-dup-btn" type="button" data-dup-id="${escapeHtml(grp.id)}" data-dup-title="${escapeHtml(grp.title)}" data-tooltip="${escapeHtml(tr('duplicates.ignoreGroupTooltip', 'Hide this group if you intentionally want both copies.'))}">
                  ${escapeHtml(tr('duplicates.ignoreGroupBtn', 'Ignore This Group'))}
                </button>
              </div>
            </div>

            ${
              grp.whyChoose
                ? `<div class="why-choose-box">
                     <div><strong>${escapeHtml(tr('duplicates.whyChooseTitle', 'Why Choose One Over the Other?'))}</strong></div>
                     <p class="helper-text"><strong>${escapeHtml(tr('duplicates.whyPlainLabel', 'Plain-English summary:'))}</strong> ${escapeHtml(grp.whyChoose.layman)}</p>
                     <p class="helper-text muted"><strong>${escapeHtml(tr('duplicates.whyTechLabel', 'Technical differences:'))}</strong> ${escapeHtml(grp.whyChoose.technical)}</p>
                   </div>`
                : ''
            }

            <div class="compare-table-wrap">
              <table class="compare-table">
                <thead>
                  <tr>
                    <th>${escapeHtml(tr('duplicates.colKeep', 'Keep'))}</th>
                    <th>${escapeHtml(tr('duplicates.colLocation', 'Location'))}</th>
                    <th>${escapeHtml(tr('duplicates.colType', 'Type'))}</th>
                    <th>${escapeHtml(tr('duplicates.colExtras', 'Extras'))}</th>
                    <th>${escapeHtml(tr('duplicates.colSuggested', 'Suggested'))}</th>
                  </tr>
                </thead>
                <tbody>
                  ${grp.items
                    .map(
                      (item) => `
                    <tr>
                      <td>
                        <label class="switch-inline" style="display:inline-flex;align-items:center;gap:6px;cursor:pointer;">
                          <input type="checkbox" class="dup-keep-check" data-grp-idx="${idx}" value="${escapeHtml(item.key)}" ${item.key === grp.recommendedWinnerId ? 'checked' : ''} />
                          <span>${escapeHtml(tr('duplicates.colKeep', 'Keep'))}</span>
                        </label>
                      </td>
                      <td>
                        <strong>${escapeHtml(item.sourceLabel)}</strong>
                        ${item.purpose ? `<div class="helper-text" style="margin:2px 0 0;">${escapeHtml(item.purpose)}</div>` : ''}
                      </td>
                      <td>${escapeHtml(item.compatibility?.label || tr('server.compat.universal', 'Universal'))}</td>
                      <td>${escapeHtml(item.hasScripts ? tr('duplicates.extrasScripts', 'Scripts') : item.hasReferences ? tr('duplicates.extrasGuides', 'Guides') : tr('duplicates.extrasMarkdown', 'Markdown'))}</td>
                      <td>${
                        item.key === grp.recommendedWinnerId
                          ? `<span class="badge badge-on">${escapeHtml(tr('common.recommended', 'Recommended'))}</span>`
                          : `<span class="badge badge-off">${escapeHtml(tr('common.optional', 'Optional'))}</span>`
                      }</td>
                    </tr>`
                    )
                    .join('')}
                </tbody>
              </table>
            </div>
          </article>
        `
          )
          .join('');

  const { duplicatesHtml: ignoredDupsDrawer, missingReposHtml: ignoredReposDrawer } = renderIgnoredListsHtml({
    ignoredDups,
    ignoredMissing,
    showEmpty: false,
    collapsible: true,
  });

  containerEl.innerHTML = `
    <section class="basics-stack">
      ${renderUpdatesNoticeBar({ updatesState })}

      <details class="card dashboard-card" data-card-key="budgets" ${collapsedCards.budgets ? '' : 'open'}>
        <summary class="dashboard-summary">
          <div class="dashboard-summary-main">
            <span class="collapse-caret" aria-hidden="true"></span>
            <div>
              <h2>${escapeHtml(tr('health.budgetsCardTitle', 'Context & Customization Budget'))}</h2>
              <p class="helper-text">${escapeHtml(tr('health.budgetsCardDesc', 'Live 20,000-token budgets for Rules and Other Customizations, conflict & bloat warnings, and Chat Health Coach.'))}</p>
            </div>
          </div>
          ${budgetSummaryBadge}
        </summary>
        <div class="dashboard-card-body budget-embedded">
          ${renderBudgetAdvisor({ scan, compact: false })}
          ${renderChatHealthCoachCard({
            chatHealth,
            checkinState: chatCheckinState,
            projectDir,
            embedded: true,
          })}
        </div>
      </details>

      ${renderPlacementCard({
        placementAdvice,
        collapsed: Boolean(collapsedCards.placement),
      })}

      ${renderStaleConfigsCard({
        staleConfigs,
        collapsed: Boolean(collapsedCards.staleConfigs),
      })}

      <details class="card dashboard-card" data-card-key="duplicates" ${collapsedCards.duplicates ? '' : 'open'}>
        <summary class="dashboard-summary">
          <div class="dashboard-summary-main">
            <span class="collapse-caret" aria-hidden="true"></span>
            <div>
              <h2>${escapeHtml(tr('duplicates.title', 'Duplicate Detector'))}</h2>
              <p class="helper-text">${escapeHtml(tr('duplicates.desc', 'Compare overlapping skills side by side and pause extra copies with one click.'))}</p>
            </div>
          </div>
          <span class="badge ${duplicates.length > 0 ? 'badge-warn' : 'badge-on'}">${escapeHtml(tr('duplicates.activeBadge', '{count} Active', { count: duplicates.length }))}</span>
        </summary>
        <div class="dashboard-card-body">
          <div class="basics-stack">${dupHtml}</div>
          ${ignoredDupsDrawer}
        </div>
      </details>

      <details id="repoRecoveryPanel" class="card dashboard-card" data-card-key="repoRecovery" ${collapsedCards.repoRecovery === false ? 'open' : ''}>
        <summary class="dashboard-summary">
          <div class="dashboard-summary-main">
            <span class="collapse-caret" aria-hidden="true"></span>
            <div>
              <h2>${escapeHtml(tr('repoRecovery.title', 'GitHub Stars & Repo Recovery'))}</h2>
              <p class="helper-text">${escapeHtml(tr('repoRecovery.summary', '{linked} of {total} items linked ({missing} unlinked, {ignored} ignored).', {
                linked: linkedCount,
                total: allRepoItems.length,
                missing: missingRepoItems.length,
                ignored: ignoredMissing.length,
              }))}</p>
            </div>
          </div>
          <span class="badge ${missingRepoItems.length > 0 ? 'badge-off' : 'badge-on'}">${escapeHtml(missingRepoItems.length > 0 ? tr('repoRecovery.unlinkedBadge', '{count} Unlinked', { count: missingRepoItems.length }) : tr('repoRecovery.allLinkedBadge', 'All Linked'))}</span>
        </summary>
        <div class="dashboard-card-body">
          <div class="section-header" style="margin-bottom:8px;">
            <div>
              <div class="helper-text">${escapeHtml(updatedText)}</div>
              <p class="helper-text">${escapeHtml(tr('repoRecovery.rateNote', "Checks public GitHub repos only when you click Refresh (respects GitHub's 60 free checks/hour limit)."))}</p>
            </div>
            <div class="card-actions">
              <button id="refreshGithubBtn" class="primary-btn" type="button">${escapeHtml(tr('repoRecovery.refreshBtn', 'Refresh GitHub Data'))}</button>
              <button id="runRepoRecoveryBtn" class="secondary-btn" type="button">${escapeHtml(tr('repoRecovery.deepScanBtn', 'Run Deep Scan'))}</button>
            </div>
          </div>
          <div class="hog-list">${renderMissingRepoRows(missingRepoItems.slice(0, 12))}</div>
          ${
            missingRepoItems.length > 12
              ? `<details class="budget-details" style="margin-top:8px;"><summary>${escapeHtml(tr('repoRecovery.showMoreUnlinked', 'Show {count} more unlinked items', { count: missingRepoItems.length - 12 }))}</summary><div class="hog-list">${renderMissingRepoRows(missingRepoItems.slice(12))}</div></details>`
              : ''
          }
          ${ignoredReposDrawer}
        </div>
      </details>
    </section>
  `;

  containerEl.querySelectorAll('details.dashboard-card[data-card-key]').forEach((detailsEl) => {
    detailsEl.addEventListener('toggle', () => {
      const key = detailsEl.dataset.cardKey;
      if (!key) return;
      const isCollapsed = !detailsEl.open;
      if (!scan.preferences) scan.preferences = {};
      scan.preferences.collapsedCards = { ...(scan.preferences.collapsedCards || {}), [key]: isCollapsed };
      fetch('/api/preferences', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ collapsedCards: { [key]: isCollapsed } }),
      }).catch(() => {});
    });
  });

  wireBudgetAdvisorHandlers({
    containerEl,
    scan,
    projectDir,
    onActionDone: onResolved,
    onOpenRules,
    onToast,
  });

  const activeVerdict =
    chatCheckinState?.verdict || (chatHealth?.live?.liveAvailable && chatHealth?.live?.verified ? chatHealth.live.verdict : null);
  wireChatHealthCoachHandlers({
    containerEl,
    popoverEl,
    projectDir,
    selectedSessionId: selectedChatSessionId || chatHealth?.live?.sessionId || '',
    currentVerdict: activeVerdict,
    onLiveResult: onChatLiveUpdated,
    onSessionSelected: onChatSessionSelected,
    onCheckInResult,
    onToast,
  });

  containerEl.querySelector('#dashboardOpenUpdatesBtn')?.addEventListener('click', () => {
    onOpenUpdates?.();
  });

  async function runPlacementMove({ action, kind, id, name, sourcePath, enabled }) {
    const isPlugin = kind === 'plugin';
    const endpoint =
      action === 'add-to-project'
        ? '/api/copy-to-project'
        : isPlugin
          ? '/api/move/plugin'
          : '/api/move/skill';
    const fromScope = action === 'move-to-global' ? 'project' : 'global';
    const toScope = action === 'move-to-global' ? 'global' : 'project';

    const payload =
      action === 'add-to-project'
        ? { sourcePath, kind, itemId: id, projectDir }
        : isPlugin
          ? { pluginId: id, fromScope, toScope, projectDir, enabled }
          : { skillId: id, fromScope, toScope, projectDir, enabled };

    const r = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
    const out = await r.json();
    if (!r.ok) throw new Error(out.error || tr('placement.errUpdate', 'Could not update placement.'));

    const undoLabel = tr('placement.undoLabel', 'Undo');
    if (action === 'add-to-project') {
      onToast?.(tr('placement.toastCopied', 'Copied "{name}" to This Project.', { name }), {
        actionLabel: undoLabel,
        durationMs: 6000,
        onAction: async () => {
          if (!out.destDir) return;
          const trRes = await fetch('/api/trash/delete', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ targetPath: out.destDir, label: name, kind, projectDir }),
          });
          if (trRes.ok) {
            onToast?.(tr('placement.toastUndidCopy', 'Undid copy of "{name}" (moved copy to Trash).', { name }));
            onResolved?.();
          }
        },
      });
    } else {
      const destLabel = localizedScopeName(toScope);
      onToast?.(tr('placement.toastMoved', 'Moved "{name}" to {dest}.', { name, dest: destLabel }), {
        actionLabel: undoLabel,
        durationMs: 6000,
        onAction: async () => {
          const undoPayload = isPlugin
            ? { pluginId: id, fromScope: toScope, toScope: fromScope, projectDir, enabled }
            : { skillId: id, fromScope: toScope, toScope: fromScope, projectDir, enabled };
          const undoRes = await fetch(endpoint, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(undoPayload),
          });
          if (undoRes.ok) {
            onToast?.(
              tr('placement.toastRestored', 'Restored "{name}" back to {dest}.', {
                name,
                dest: localizedScopeName(fromScope),
              })
            );
            onResolved?.();
          }
        },
      });
    }
    onResolved?.();
  }

  containerEl.querySelectorAll('.placement-action-btn').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const action = btn.dataset.action;
      const kind = btn.dataset.kind;
      const id = btn.dataset.id;
      const name = btn.dataset.name || id;
      const sourcePath = btn.dataset.path || '';
      const enabled = btn.dataset.enabled !== 'false';

      if (action === 'add-to-project') {
        btn.disabled = true;
        try {
          await runPlacementMove({ action, kind, id, name, sourcePath, enabled });
        } catch (err) {
          onToast?.(err.message);
          btn.disabled = false;
        }
        return;
      }

      const row = btn.closest('.placement-row');
      const host = row?.querySelector('.placement-confirm-host');
      if (!host) return;
      const destLabel = action === 'move-to-global' ? tr('common.global', 'Global') : tr('common.thisProject', 'This Project');
      const promptHtml = escapeHtml(
        tr('placement.confirmPrompt', 'Move {name} to {dest}?', { name: '__NAME__', dest: '__DEST__' })
      )
        .replace('__NAME__', `<strong>${escapeHtml(name)}</strong>`)
        .replace('__DEST__', `<strong>${escapeHtml(destLabel)}</strong>`);
      host.innerHTML = `
        <div class="placement-confirm-box">
          <span>${promptHtml}</span>
          <div class="card-actions">
            <button class="primary-btn mini-btn confirm-placement-move-btn" type="button">${escapeHtml(tr('placement.confirmMoveBtn', 'Confirm Move'))}</button>
            <button class="secondary-btn mini-btn cancel-placement-move-btn" type="button">${escapeHtml(tr('common.cancel', 'Cancel'))}</button>
          </div>
        </div>
      `;
      host.querySelector('.cancel-placement-move-btn')?.addEventListener('click', () => {
        host.innerHTML = '';
      });
      host.querySelector('.confirm-placement-move-btn')?.addEventListener('click', async (confirmEvt) => {
        const cBtn = confirmEvt.currentTarget;
        cBtn.disabled = true;
        cBtn.textContent = tr('common.moving', 'Moving...');
        try {
          await runPlacementMove({ action, kind, id, name, sourcePath, enabled });
        } catch (err) {
          onToast?.(err.message);
          host.innerHTML = '';
        }
      });
    });
  });

  containerEl.querySelectorAll('.stale-edit-rule-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (typeof onOpenRules === 'function') onOpenRules(btn.dataset.rulePath || '');
    });
  });

  containerEl.querySelectorAll('.mark-stale-reviewed-btn').forEach((btn) => {
    btn.addEventListener('click', async () => {
      try {
        const r = await fetch('/api/stale/review', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ key: btn.dataset.staleKey, reviewed: true }),
        });
        const out = await r.json();
        if (!r.ok) throw new Error(out.error || tr('stale.errReview', 'Could not mark item reviewed.'));
        onToast(tr('stale.toastReviewed', 'Marked as reviewed for 90 days.'));
        onResolved?.();
      } catch (err) {
        onToast(err.message);
      }
    });
  });

  containerEl.querySelector('#refreshGithubBtn')?.addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    btn.disabled = true;
    btn.textContent = tr('common.refreshing', 'Refreshing...');
    try {
      const res = await fetch('/api/github/refresh', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ projectDir }),
      });
      const data = await res.json();
      if (data.warning) {
        onToast(data.warning);
      } else {
        onToast(tr('repoRecovery.toastUpdatedStars', 'Updated GitHub stars for {count} repo(s).', { count: data.fetchedCount }));
      }
      onGithubRefreshed?.();
    } catch {
      onToast(tr('repoRecovery.errGithubNetwork', 'Could not reach GitHub right now—cached data was kept.'));
    } finally {
      btn.disabled = false;
      btn.textContent = tr('repoRecovery.refreshBtn', 'Refresh GitHub Data');
    }
  });

  containerEl.querySelector('#runRepoRecoveryBtn')?.addEventListener('click', async (e) => {
    e.preventDefault();
    e.stopPropagation();
    try {
      const r = await fetch('/api/github/recover', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ projectDir }),
      });
      const out = await r.json();
      if (!r.ok) throw new Error(out.error || tr('repoRecovery.errScanFolders', 'Could not scan folders.'));
      onToast(
        tr('repoRecovery.toastDeepScan', 'Deep scan found {recovered} linked repo(s); {missing} still unlinked.', {
          recovered: out.recoveredCount,
          missing: out.stillMissingCount,
        })
      );
      onGithubRefreshed?.();
    } catch (err) {
      onToast(err.message);
    }
  });

  containerEl.querySelectorAll('.ignore-missing-repo-btn').forEach((btn) => {
    btn.addEventListener('click', async () => {
      try {
        const r = await fetch('/api/github/ignore', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            key: btn.dataset.key,
            name: btn.dataset.name,
            kind: btn.dataset.kind,
            scope: btn.dataset.scope,
            ignore: true,
          }),
        });
        if (!r.ok) throw new Error(tr('repoRecovery.errIgnore', 'Could not ignore item.'));
        onToast(tr('repoRecovery.toastIgnored', 'Ignored "{name}" from missing repo warnings.', { name: btn.dataset.name }));
        onGithubRefreshed?.();
      } catch (err) {
        onToast(err.message);
      }
    });
  });

  wireIgnoredHandlers({ containerEl, onResolved, onGithubRefreshed, onToast });

  containerEl.querySelectorAll('.save-repo-link-btn').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const row = btn.closest('.recovery-row');
      const input = row?.querySelector('.repo-link-input');
      const repoUrl = input?.value?.trim() || '';
      try {
        const r = await fetch('/api/github/link', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ key: btn.dataset.key, repoUrl }),
        });
        const out = await r.json();
        if (!r.ok) throw new Error(out.error || tr('repoRecovery.errSaveLink', 'Could not save repo link.'));
        onToast(
          tr('repoRecovery.toastLinked', 'Linked {owner}/{repo}!', {
            owner: out.github.owner,
            repo: out.github.repo,
          })
        );
        onGithubRefreshed?.();
      } catch (err) {
        onToast(err.message);
      }
    });
  });

  containerEl.querySelectorAll('.resolve-dup-btn').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const grpIdx = Number(btn.dataset.grpIdx);
      const grp = duplicates[grpIdx];
      if (!grp) return;
      const checked = Array.from(containerEl.querySelectorAll(`.dup-keep-check[data-grp-idx="${grpIdx}"]:checked`)).map(
        (el) => el.value
      );
      if (checked.length === 0) {
        onToast(tr('duplicates.tickOneToast', 'Tick at least one copy to keep active.'));
        return;
      }
      try {
        const res = await fetch('/api/duplicates/resolve', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            keepKeys: checked,
            items: grp.items,
            projectDir,
          }),
        });
        const out = await res.json();
        if (!res.ok) {
          onToast(out.error || tr('duplicates.errResolve', 'Could not resolve duplicates.'));
          return;
        }
        onToast(
          tr('duplicates.toastResolved', 'Kept {kept} selected copy/copies and paused {paused} duplicate(s).', {
            kept: checked.length,
            paused: out.disabled.length,
          })
        );
        onResolved?.();
      } catch (err) {
        onToast(err?.message || tr('duplicates.errResolve', 'Could not resolve duplicates.'));
      }
    });
  });

  containerEl.querySelectorAll('.ignore-dup-btn').forEach((btn) => {
    btn.addEventListener('click', async () => {
      try {
        const r = await fetch('/api/duplicates/ignore', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            id: btn.dataset.dupId,
            title: btn.dataset.dupTitle,
            ignore: true,
          }),
        });
        if (!r.ok) throw new Error(tr('duplicates.errIgnore', 'Could not ignore duplicate group.'));
        onToast(tr('duplicates.toastIgnored', 'Ignored duplicate group "{title}".', { title: btn.dataset.dupTitle }));
        onResolved?.();
      } catch (err) {
        onToast(err.message);
      }
    });
  });
}

export const renderDashboardView = renderHealthView;
