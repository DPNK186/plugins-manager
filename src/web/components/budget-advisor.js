import { tr } from './i18n.js';

function escapeHtml(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function progressTone(tokens, limit, percent) {
  if (tokens > limit || percent >= 95) return 'danger';
  if (percent > 75) return 'warn';
  return '';
}

function badgeTone(tokens, limit, percent) {
  if (tokens > limit || percent >= 95) return 'badge-danger';
  if (percent > 75) return 'badge-warn';
  return 'badge-on';
}

function renderHogAction(hog) {
  if (hog.actionKind === 'toggle-plugin') {
    return `<button class="secondary-btn hog-disable-btn" type="button" data-kind="plugin" data-scope="${escapeHtml(hog.actionPayload?.scope || 'global')}" data-plugin-id="${escapeHtml(hog.actionPayload?.pluginId || '')}">${escapeHtml(tr('common.turnOff', 'Turn Off'))}</button>`;
  }
  if (hog.actionKind === 'toggle-skill') {
    return `<button class="secondary-btn hog-disable-btn" type="button" data-kind="skill" data-scope="${escapeHtml(hog.actionPayload?.scope || 'global')}" data-skill-id="${escapeHtml(hog.actionPayload?.skillId || '')}">${escapeHtml(tr('common.pause', 'Pause'))}</button>`;
  }
  if (hog.actionKind === 'open-rule') {
    return `<button class="secondary-btn hog-open-rule-btn" type="button" data-rule-path="${escapeHtml(hog.actionPayload?.path || '')}">${escapeHtml(tr('stale.editRule', 'Edit Rule'))}</button>`;
  }
  return `<span class="badge badge-off">${escapeHtml(tr('budget.configBadge', 'Config'))}</span>`;
}

/**
 * Shared live Context & Customization Budget + Conflict/Health Advisor panel
 * used in both the Manage tab and Health tab.
 */
export function renderBudgetAdvisor({ scan, compact = false }) {
  const health = scan?.health || {};
  const rulesBudget = health.rulesBudget || {
    tokens: health.estimatedRuleTokens || 0,
    limit: health.rulesTokenBudget || 20000,
    percent: health.budgetPercent || 0,
    hogs: [],
  };
  const customBudget = health.customizationsBudget || {
    tokens: 0,
    limit: 20000,
    percent: 0,
    breakdown: {
      skills: { tokens: 0, count: 0 },
      subagents: { tokens: 0, count: 0 },
      mcp: { tokens: 0, count: 0 },
    },
    hogs: [],
  };
  const conflicts = Array.isArray(scan?.conflicts) ? scan.conflicts : [];
  const duplicates = Array.isArray(scan?.duplicates) ? scan.duplicates : [];
  const ruleIssues = Array.isArray(health.ruleIssues) ? health.ruleIssues : [];
  const bloatWarnings = Array.isArray(health.bloatWarnings) ? health.bloatWarnings : [];

  const rulesTone = progressTone(rulesBudget.tokens, rulesBudget.limit, rulesBudget.percent);
  const customTone = progressTone(customBudget.tokens, customBudget.limit, customBudget.percent);

  const scopeLabel = (sc) => (sc === 'project' ? tr('common.thisProject', 'This Project') : tr('common.global', 'Global'));

  const rulesHogsHtml =
    rulesBudget.hogs.length === 0
      ? `<div class="helper-text">${escapeHtml(tr('budget.noAlwaysOnRules', 'No always-on rules loaded right now.'))}</div>`
      : rulesBudget.hogs
          .slice(0, 8)
          .map(
            (h) => `
          <div class="hog-row">
            <div class="hog-info">
              <strong>${escapeHtml(h.name)}</strong>
              <span>${escapeHtml(tr('budget.hogTokens', '{scope} • ~{tokens} tokens', {
                scope: scopeLabel(h.scope),
                tokens: h.tokens.toLocaleString(),
              }))}</span>
            </div>
            ${renderHogAction(h)}
          </div>`
          )
          .join('');

  const customHogsHtml =
    customBudget.hogs.length === 0
      ? `<div class="helper-text">${escapeHtml(tr('budget.noActiveCustom', 'No active skills, subagents, or MCP servers right now.'))}</div>`
      : customBudget.hogs
          .slice(0, 10)
          .map(
            (h) => `
          <div class="hog-row">
            <div class="hog-info">
              <strong>${escapeHtml(h.name)}</strong>
              <span>${escapeHtml(tr('budget.hogTokens', '{scope} • ~{tokens} tokens', {
                scope: h.detail || h.category,
                tokens: h.tokens.toLocaleString(),
              }))}</span>
            </div>
            ${renderHogAction(h)}
          </div>`
          )
          .join('');

  const estimatorNote =
    health.estimatorMeta?.note ||
    tr(
      'settings.tokenCalibDefaultNote',
      'Offline estimate (~3.5 chars/token plus Antigravity prompt framing). Exact numbers may vary slightly from Antigravity’s internal tokenizer.'
    );

  const conflictCards = conflicts.map((c, idx) => {
    const itemsListHtml =
      Array.isArray(c.items) && c.items.length > 0
        ? `<ul class="conflict-items-list">${c.items
            .map(
              (item) => `
            <li>
              <strong>${escapeHtml(item.name)}</strong>
              <span class="badge badge-off">${escapeHtml(item.scopeLabel || scopeLabel(item.scope))}</span>
              ${item.purpose ? `— <span class="muted">${escapeHtml(item.purpose)}</span>` : ''}
            </li>`
            )
            .join('')}</ul>`
        : '';

    return `
      <div class="conflict-box">
        <div class="conflict-head">
          <div class="badge-row">
            <span class="badge badge-danger">${escapeHtml(tr('budget.conflictBadge', 'Conflict'))}</span>
            ${c.kind === 'cross-scope' ? `<span class="badge badge-warn">${escapeHtml(tr('budget.crossScopeBadge', 'Cross-Scope'))}</span>` : ''}
            <strong>${escapeHtml(c.title)}</strong>
          </div>
          ${
            c.items?.length >= 2
              ? `<button class="secondary-btn advisor-resolve-conflict-btn" type="button" data-conflict-idx="${idx}">${escapeHtml(tr('budget.keepRecommended', 'Keep Recommended'))}</button>`
              : ''
          }
        </div>
        ${itemsListHtml}
        <p class="helper-text">${escapeHtml(c.reason)} <strong>${escapeHtml(tr('budget.tipLabel', 'Tip:'))}</strong> ${escapeHtml(c.recommendation)}</p>
      </div>`;
  });
  const visibleConflicts = compact ? conflictCards.slice(0, 3).join('') : conflictCards.join('');
  const extraCount = conflictCards.length - 3;
  const extraConflicts =
    compact && extraCount > 0
      ? `<details class="budget-details"><summary>${escapeHtml(
          extraCount === 1
            ? tr('budget.showMoreConflictsOne', 'Show 1 more conflict')
            : tr('budget.showMoreConflictsMany', 'Show {count} more conflicts', { count: extraCount })
        )}</summary><div class="issues-stack">${conflictCards.slice(3).join('')}</div></details>`
      : '';
  const conflictsHtml = `${visibleConflicts}${extraConflicts}`;

  const warningsHtml = [
    ...ruleIssues.map((issue) => `<div class="warning-box">${escapeHtml(issue.message)}</div>`),
    ...bloatWarnings.map(
      (w) => `<div class="warning-box"><strong>${escapeHtml(w.title)}:</strong> ${escapeHtml(w.advice)}</div>`
    ),
  ].join('');

  const duplicateBanner =
    compact && duplicates.length > 0
      ? `<div class="warning-box"><strong>${escapeHtml(
          duplicates.length === 1
            ? tr('budget.duplicateBannerOne', '1 exact duplicate skill group active.')
            : tr('budget.duplicateBannerMany', '{count} exact duplicate skill groups active.', { count: duplicates.length })
        )}</strong> ${escapeHtml(tr('budget.duplicateBannerTail', 'Open the Health tab to compare plain-English & technical differences and pick which copies to keep.'))}</div>`
      : '';

  const advisorBody =
    !conflictsHtml && !warningsHtml && !duplicateBanner
      ? `<div class="advisor-ok"><span class="badge badge-on">${escapeHtml(tr('budget.healthyBadge', 'Healthy'))}</span> <span>${escapeHtml(tr('budget.healthyMsg', 'No conflicts, oversized rules, or context bloat detected.'))}</span></div>`
      : `<div class="issues-stack">${conflictsHtml}${warningsHtml}${duplicateBanner}</div>`;

  const rulesBreakdownLabel =
    rulesBudget.hogs.length === 1
      ? tr('budget.rulesBreakdownOne', 'Breakdown (1 active always-on rule)')
      : tr('budget.rulesBreakdown', 'Breakdown ({count} active always-on rules)', { count: rulesBudget.hogs.length });

  return `
    <article class="card budget-panel" aria-label="${escapeHtml(tr('budget.aria', 'Context and Customization Budget'))}">
      <div class="section-header" style="margin-bottom: 4px;">
        <div>
          <h2>${escapeHtml(tr('budget.title', 'Context & Customization Budget'))}</h2>
          <p class="helper-text">${escapeHtml(tr('budget.desc', 'Updates live when you toggle items. Antigravity gives Rules and Other Customizations separate 20,000-token budgets.'))}</p>
        </div>
        ${
          scan?.projectOnly
            ? `<span class="badge badge-accent" data-tooltip="${escapeHtml(tr('budget.projectOnlyTooltip', "Global skills and plugins are excluded from this project's budget."))}">${escapeHtml(tr('budget.projectOnlyActive', 'Project-Only Active'))}</span>`
            : ''
        }
      </div>

      <div class="budget-grid">
        <div class="budget-bar-block">
          <div class="budget-label-row">
            <strong>${escapeHtml(tr('budget.rulesTitle', 'Rules Budget'))}</strong>
            <span class="badge ${badgeTone(rulesBudget.tokens, rulesBudget.limit, rulesBudget.percent)}" data-tooltip="${escapeHtml(estimatorNote)}">
              ${escapeHtml(tr('budget.tokensLine', '~{tokens} / {limit} tokens ({percent}%) ⓘ', {
                tokens: rulesBudget.tokens.toLocaleString(),
                limit: rulesBudget.limit.toLocaleString(),
                percent: rulesBudget.percent,
              }))}
            </span>
          </div>
          <div class="progress-track" aria-hidden="true">
            <div class="progress-fill ${rulesTone}" style="width: ${Math.min(100, rulesBudget.percent)}%"></div>
          </div>
          <details class="budget-details">
            <summary>${escapeHtml(rulesBreakdownLabel)}</summary>
            <div class="hog-list">${rulesHogsHtml}</div>
          </details>
        </div>

        <div class="budget-bar-block">
          <div class="budget-label-row">
            <strong>${escapeHtml(tr('budget.customTitle', 'Other Customizations Budget'))}</strong>
            <span class="badge ${badgeTone(customBudget.tokens, customBudget.limit, customBudget.percent)}" data-tooltip="${escapeHtml(estimatorNote)}">
              ${escapeHtml(tr('budget.tokensLine', '~{tokens} / {limit} tokens ({percent}%) ⓘ', {
                tokens: customBudget.tokens.toLocaleString(),
                limit: customBudget.limit.toLocaleString(),
                percent: customBudget.percent,
              }))}
            </span>
          </div>
          <div class="progress-track" aria-hidden="true">
            <div class="progress-fill ${customTone}" style="width: ${Math.min(100, customBudget.percent)}%"></div>
          </div>
          <div class="budget-breakdown">
            <span class="badge badge-off">${escapeHtml(tr('budget.customBreakdownSkills', 'Skills: ~{tokens} ({count})', { tokens: customBudget.breakdown.skills.tokens.toLocaleString(), count: customBudget.breakdown.skills.count }))}</span>
            <span class="badge badge-off">${escapeHtml(tr('budget.customBreakdownSubagents', 'Subagents: ~{tokens} ({count})', { tokens: customBudget.breakdown.subagents.tokens.toLocaleString(), count: customBudget.breakdown.subagents.count }))}</span>
            <span class="badge badge-off">${escapeHtml(tr('budget.customBreakdownMcp', 'MCP: ~{tokens} ({count})', { tokens: customBudget.breakdown.mcp.tokens.toLocaleString(), count: customBudget.breakdown.mcp.count }))}</span>
          </div>
          <details class="budget-details">
            <summary>${escapeHtml(tr('budget.heaviestHogs', 'Heaviest token hogs ({count} active)', { count: customBudget.hogs.length }))}</summary>
            <div class="hog-list">${customHogsHtml}</div>
          </details>
        </div>
      </div>

      ${advisorBody}
    </article>
  `;
}

/**
 * Wires interactive actions inside the shared Context & Customization Budget panel.
 */
export function wireBudgetAdvisorHandlers({ containerEl, scan, projectDir, onActionDone, onOpenRules, onToast }) {
  containerEl.querySelectorAll('.hog-disable-btn').forEach((btn) => {
    btn.addEventListener('click', async () => {
      try {
        if (btn.dataset.kind === 'plugin') {
          const r = await fetch('/api/toggle/plugin', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              pluginId: btn.dataset.pluginId,
              scope: btn.dataset.scope || 'global',
              projectDir,
              enabled: false,
            }),
          });
          if (!r.ok) throw new Error((await r.json()).error || tr('budget.errUpdatePlugin', 'Could not update plugin.'));
          onToast(tr('budget.toastPluginOff', 'Turned plugin Off to save context space.'));
        } else {
          const r = await fetch('/api/toggle/skill', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              scope: btn.dataset.scope,
              projectDir,
              skillId: btn.dataset.skillId,
              enabled: false,
            }),
          });
          if (!r.ok) throw new Error((await r.json()).error || tr('budget.errPauseSkill', 'Could not pause skill.'));
          onToast(tr('budget.toastSkillPaused', 'Paused skill safely.'));
        }
        onActionDone();
      } catch (err) {
        onToast(err.message);
      }
    });
  });

  containerEl.querySelectorAll('.hog-open-rule-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (typeof onOpenRules === 'function') onOpenRules(btn.dataset.rulePath || '');
    });
  });

  const conflicts = Array.isArray(scan?.conflicts) ? scan.conflicts : [];
  containerEl.querySelectorAll('.advisor-resolve-conflict-btn').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const conflict = conflicts[Number(btn.dataset.conflictIdx)];
      if (!conflict) return;
      try {
        const r = await fetch('/api/duplicates/resolve', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            winnerKey: conflict.winnerKey,
            items: conflict.items,
            projectDir,
          }),
        });
        const out = await r.json();
        if (!r.ok) throw new Error(out.error || tr('budget.errResolveConflict', 'Could not resolve conflict.'));
        const count = out.disabled.length;
        onToast(
          count === 1
            ? tr('budget.toastResolvedConflictOne', 'Kept recommended tool and paused 1 conflicting copy.')
            : tr('budget.toastResolvedConflictMany', 'Kept recommended tool and paused {count} conflicting copies.', { count })
        );
        onActionDone();
      } catch (err) {
        onToast(err.message);
      }
    });
  });
}
