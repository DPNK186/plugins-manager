import { tr, getCurrentLocale } from './i18n.js';
import { copyTextSafely, openPromptPopover } from './skill-drawer.js';

function escapeHtml(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

async function copyPromptWithFallback({ text, title, subtitle, popoverEl, onToast, successMsg }) {
  let box = null;
  if (popoverEl) {
    box = openPromptPopover({
      popoverEl,
      title,
      subtitle,
      promptText: text,
      copyToast: successMsg,
      rows: 10,
      onToast: (msg) => onToast?.(msg),
    });
  }
  const copied = await copyTextSafely(text, box);
  if (copied) {
    onToast?.(successMsg);
    return;
  }
  onToast?.(
    popoverEl
      ? tr('quickApply.promptOpenedFallback', 'Prompt opened above—select and copy it directly.')
      : tr('quickApply.promptOpenedDirect', 'Select and copy the prompt directly.')
  );
}

async function toggleRecommendedTarget({ kind, id, pluginId, skillId, scope, nextEnabled, projectDir }) {
  if (kind === 'plugin-skill') {
    const r = await fetch('/api/toggle/plugin-skill', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ projectDir, pluginId, skillId, enabled: nextEnabled }),
    });
    const out = await r.json();
    if (!r.ok) throw new Error(out.error || tr('goalFinder.errSubskill', 'Could not update sub-skill.'));
    return;
  }
  if (kind === 'plugin') {
    const r = await fetch('/api/toggle/plugin', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ pluginId: id || pluginId, scope: scope || 'global', projectDir, enabled: nextEnabled }),
    });
    const out = await r.json();
    if (!r.ok) throw new Error(out.error || tr('goalFinder.errPlugin', 'Could not update plugin.'));
    return;
  }
  const r = await fetch('/api/toggle/skill', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ skillId: id || skillId, scope: scope || 'global', projectDir, enabled: nextEnabled }),
  });
  const out = await r.json();
  if (!r.ok) throw new Error(out.error || tr('goalFinder.errSkill', 'Could not update skill.'));
}

function renderGoalMatchesHtml(result) {
  if (!result) {
    return `<div class="helper-text">${escapeHtml(tr('goalFinder.exampleHint', 'Example: "fix UI contrast and accessibility", "n8n webhook workflow", or "write unit tests".'))}</div>`;
  }
  const matches = Array.isArray(result.matches) ? result.matches : [];
  const askAiWord = escapeHtml(tr('cards.askAi', 'Ask AI'));
  if (matches.length === 0) {
    return `
      <div class="warning-box">
        <strong>${escapeHtml(tr('goalFinder.noDirectMatch', 'No direct local match for "{goal}".', { goal: result.goalText }))}</strong>
        ${escapeHtml(tr('goalFinder.noDirectMatchHelpBefore', 'Click'))} <strong>${askAiWord}</strong> ${escapeHtml(tr('goalFinder.noDirectMatchHelpAfter', 'above to copy a tailored prompt with your installed tools so ChatGPT, Gemini, or Claude can recommend what to enable or install.'))}
      </div>`;
  }

  const weakNote =
    result.strength === 'weak'
      ? `<div class="warning-box" style="margin-bottom:8px;">${escapeHtml(tr('goalFinder.weakMatchesBefore', 'Partial matches found below. You can also click'))} <strong>${askAiWord}</strong> ${escapeHtml(tr('goalFinder.weakMatchesAfter', 'for a second opinion.'))}</div>`
      : '';

  return `
    ${weakNote}
    <div class="hog-list">
      ${matches
        .map((m) => {
          const scopeLabel = m.kind === 'plugin-skill'
            ? tr('smartSetup.fromPlugin', 'From {plugin}', { plugin: m.pluginName })
            : m.scope === 'project'
              ? tr('common.thisProject', 'This Project')
              : tr('common.global', 'Global');
          return `
            <div class="hog-row">
              <div class="hog-info">
                <strong>${escapeHtml(m.name)}</strong>
                <span>
                  <span class="badge ${m.enabled ? 'badge-on' : 'badge-off'}">${escapeHtml(m.enabled ? tr('common.on', 'On') : tr('common.paused', 'Paused'))}</span>
                  <span class="badge badge-accent">${escapeHtml(scopeLabel)}</span>
                  ${escapeHtml(m.reason)}
                </span>
              </div>
              <button
                class="${m.enabled ? 'secondary-btn' : 'primary-btn'} mini-btn goal-match-toggle-btn"
                type="button"
                data-kind="${escapeHtml(m.kind)}"
                data-id="${escapeHtml(m.id)}"
                data-plugin-id="${escapeHtml(m.pluginId || '')}"
                data-skill-id="${escapeHtml(m.skillId || '')}"
                data-scope="${escapeHtml(m.scope || 'global')}"
                data-next-enabled="${m.enabled ? 'false' : 'true'}"
              >
                ${escapeHtml(m.enabled ? tr('common.turnOff', 'Turn Off') : tr('common.enable', 'Enable'))}
              </button>
            </div>`;
        })
        .join('')}
    </div>
  `;
}

/**
 * Renders the "Describe What You Want to Do" Goal Finder card.
 */
export function renderGoalFinderCard({ goalState = {}, open = false } = {}) {
  const result = goalState?.result || null;
  const matchesCount = Array.isArray(result?.matches) ? result.matches.length : 0;
  const badgeHtml = result
    ? `<span class="badge ${matchesCount > 0 ? 'badge-on' : 'badge-warn'}">${escapeHtml(
        matchesCount === 1
          ? tr('goalFinder.matchOne', '1 Match')
          : tr('goalFinder.matchMany', '{count} Matches', { count: matchesCount })
      )}</span>`
    : `<span class="badge badge-accent">${escapeHtml(tr('goalFinder.offlineBadge', 'Offline Finder'))}</span>`;

  return `
    <details id="goalFinderCard" class="card dashboard-card" ${open ? 'open' : ''}>
      <summary class="dashboard-summary">
        <div class="dashboard-summary-main">
          <span class="collapse-caret" aria-hidden="true"></span>
          <div>
            <h2>${escapeHtml(tr('goalFinder.title', 'Describe What You Want to Do'))}</h2>
            <p class="helper-text">${escapeHtml(tr('goalFinder.subtitle', 'Find matching plugins, sub-skills, or standalone skills in plain English—with 1-click Ask AI fallback.'))}</p>
          </div>
        </div>
        ${badgeHtml}
      </summary>
      <div class="dashboard-card-body">
        <div class="inline-control-row">
          <input
            id="goalFinderInput"
            class="text-input"
            type="text"
            value="${escapeHtml(goalState?.goalText || '')}"
            placeholder="${escapeHtml(tr('goalFinder.inputPlaceholder', 'e.g. build an n8n workflow, check accessibility, or review code...'))}"
            aria-label="${escapeHtml(tr('goalFinder.inputAria', 'Describe what you want to do'))}"
          />
          <button id="goalFinderBtn" class="primary-btn" type="button">${escapeHtml(tr('goalFinder.findBtn', 'Find Matching Tools'))}</button>
          <button id="goalFinderAskAiBtn" class="secondary-btn" type="button">${escapeHtml(tr('cards.askAi', 'Ask AI'))}</button>
        </div>
        <div id="goalFinderResults" style="margin-top:10px;">
          ${renderGoalMatchesHtml(result)}
        </div>
      </div>
    </details>
  `;
}

export function wireGoalFinderHandlers({
  containerEl,
  projectDir,
  popoverEl = null,
  goalState = {},
  onOpenChange = null,
  onStateChange = null,
  onToggleDone = null,
  onToast = null,
} = {}) {
  if (!containerEl) return;
  const cardEl = containerEl.querySelector('#goalFinderCard');
  const inputEl = containerEl.querySelector('#goalFinderInput');
  const findBtn = containerEl.querySelector('#goalFinderBtn');
  const askBtn = containerEl.querySelector('#goalFinderAskAiBtn');
  const resultsEl = containerEl.querySelector('#goalFinderResults');

  cardEl?.addEventListener('toggle', () => {
    onOpenChange?.(cardEl.open);
  });

  const wireMatchButtons = () => {
    resultsEl?.querySelectorAll('.goal-match-toggle-btn').forEach((btn) => {
      btn.addEventListener('click', async () => {
        btn.disabled = true;
        try {
          const nextEnabled = btn.dataset.nextEnabled === 'true';
          await toggleRecommendedTarget({
            kind: btn.dataset.kind,
            id: btn.dataset.id,
            pluginId: btn.dataset.pluginId,
            skillId: btn.dataset.skillId,
            scope: btn.dataset.scope,
            nextEnabled,
            projectDir,
          });
          onToast?.(nextEnabled
            ? tr('goalFinder.toastEnabled', 'Enabled tool in this workspace.')
            : tr('goalFinder.toastPaused', 'Paused tool safely.'));
          onToggleDone?.();
        } catch (err) {
          onToast?.(err.message);
          btn.disabled = false;
        }
      });
    });
  };
  wireMatchButtons();

  const runSearch = async () => {
    const goalText = inputEl?.value?.trim() || '';
    if (!goalText) {
      onToast?.(tr('goalFinder.typeGoalToast', 'Type a short goal first.'));
      inputEl?.focus?.();
      return null;
    }
    if (findBtn) {
      findBtn.disabled = true;
      findBtn.textContent = tr('common.searching', 'Searching...');
    }
    try {
      const r = await fetch('/api/goal-finder', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ goalText, projectDir }),
      });
      const out = await r.json();
      if (!r.ok) throw new Error(out.error || tr('goalFinder.errSearch', 'Could not search tools.'));
      const nextState = { goalText, result: out };
      onStateChange?.(nextState);
      if (resultsEl) {
        resultsEl.innerHTML = renderGoalMatchesHtml(out);
        wireMatchButtons();
      }
      return out;
    } catch (err) {
      onToast?.(err.message);
      return null;
    } finally {
      if (findBtn) {
        findBtn.disabled = false;
        findBtn.textContent = tr('goalFinder.findBtn', 'Find Matching Tools');
      }
    }
  };

  findBtn?.addEventListener('click', runSearch);
  inputEl?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      runSearch();
    }
  });

  askBtn?.addEventListener('click', async () => {
    let result = goalState?.result;
    const typed = inputEl?.value?.trim() || '';
    if (!result || (typed && typed !== result.goalText)) {
      if (typed) {
        result = await runSearch();
      }
    }
    const fallbackGoal = typed || (getCurrentLocale() === 'vi' ? 'Giúp tôi chọn skill phù hợp' : 'Help me pick the right skills');
    const promptText =
      result?.askAiFallbackPrompt ||
      tr('goalFinder.fallbackPrompt', 'I want to accomplish this in Google Antigravity: "{goal}". Please recommend 1–3 lightweight tools or built-in commands in plain English.', { goal: fallbackGoal });
    await copyPromptWithFallback({
      text: promptText,
      title: tr('goalFinder.askAiTitle', 'Ask AI About Your Goal'),
      subtitle: tr('goalFinder.askAiSubtitle', 'Paste this prompt into ChatGPT, Gemini, or Claude (zero API key needed).'),
      popoverEl,
      onToast,
      successMsg: tr('goalFinder.askAiSuccess', 'Copied goal prompt! Paste it into ChatGPT, Gemini, or Claude.'),
    });
  });
}

function renderQuickApplyPreviewHtml(preview, lastRun = null) {
  const runHtml = lastRun
    ? `<div class="advisor-ok" style="margin-bottom:8px;">${escapeHtml(tr('quickApply.appliedBanner', 'Applied {count} change(s) safely with .bak backups.', { count: lastRun.appliedCount }))}</div>`
    : '';

  if (!preview) return runHtml;

  if (!preview.valid) {
    return `${runHtml}<div class="warning-box"><strong>${escapeHtml(tr('quickApply.couldNotApply', 'Could not apply yet:'))}</strong> ${escapeHtml(preview.error)}</div>`;
  }

  const warningsHtml =
    Array.isArray(preview.warnings) && preview.warnings.length > 0
      ? `<div class="warning-box" style="margin-bottom:8px;">
           <strong>${escapeHtml(tr('quickApply.skippedTitle', 'Skipped / Unrecognized items:'))}</strong>
           <ul class="academy-list">${preview.warnings.map((w) => `<li>${escapeHtml(w)}</li>`).join('')}</ul>
         </div>`
      : '';

  const rows = Array.isArray(preview.changes) ? preview.changes : [];
  if (rows.length === 0) {
    return `${runHtml}${warningsHtml}<div class="empty-state"><strong>${escapeHtml(tr('quickApply.noChangesTitle', 'No matching changes to apply'))}</strong>${escapeHtml(tr('quickApply.noChangesBody', 'Double-check the tool IDs in the JSON block.'))}</div>`;
  }

  const colAction = escapeHtml(tr('quickApply.colAction', 'Action'));
  const colTool = escapeHtml(tr('quickApply.colTool', 'Tool / Sub-skill'));
  const colScope = escapeHtml(tr('quickApply.colScope', 'Scope'));
  const colChange = escapeHtml(tr('quickApply.colChange', 'Change'));

  return `
    ${runHtml}
    ${warningsHtml}
    <div class="compare-table-wrap">
      <table class="compare-table compare-table-responsive">
        <thead>
          <tr>
            <th>${colAction}</th>
            <th>${colTool}</th>
            <th>${colScope}</th>
            <th>${colChange}</th>
          </tr>
        </thead>
        <tbody>
          ${rows
            .map((ch) => {
              const badgeCls =
                ch.action === 'enable' ? 'badge-on' : ch.action === 'disable' ? 'badge-warn' : 'badge-off';
              const actionText = ch.action === 'enable'
                ? tr('common.enable', 'Enable')
                : ch.action === 'disable'
                  ? tr('common.turnOff', 'Turn Off')
                  : ch.action;
              const scopeText = ch.scope === 'project'
                ? tr('common.thisProject', 'This Project')
                : ch.scope === 'global'
                  ? tr('common.global', 'Global')
                  : ch.scope;
              return `
                <tr>
                  <td data-label="${colAction}"><span class="badge ${badgeCls}">${escapeHtml(actionText)}</span></td>
                  <td data-label="${colTool}"><strong>${escapeHtml(ch.label)}</strong><div class="helper-text muted">${escapeHtml(ch.target)}</div></td>
                  <td data-label="${colScope}">${escapeHtml(scopeText)}</td>
                  <td data-label="${colChange}">${
                    ch.alreadyMatches
                      ? `<span class="badge badge-off">${escapeHtml(tr('quickApply.alreadyState', 'Already {state}', { state: ch.nextState }))}</span>`
                      : `${escapeHtml(ch.currentState)} &rarr; <strong>${escapeHtml(ch.nextState)}</strong>`
                  }</td>
                </tr>`;
            })
            .join('')}
        </tbody>
      </table>
    </div>
  `;
}

/**
 * Renders the Cross-AI Quick-Apply Setup (`skills-manager-preset-v1`) card.
 */
export function renderQuickApplyCard({ quickApplyState = {}, open = false } = {}) {
  const preview = quickApplyState?.preview || null;
  const lastRun = quickApplyState?.lastRun || null;
  const canApply = Boolean(preview?.valid && preview.actionableCount > 0);
  const badgeText = canApply
    ? tr('quickApply.readyBadge', '{count} Ready', { count: preview.actionableCount })
    : tr('quickApply.providers', 'ChatGPT • Gemini • Claude • DeepSeek');

  return `
    <details id="quickApplyCard" class="card dashboard-card" ${open ? 'open' : ''}>
      <summary class="dashboard-summary">
        <div class="dashboard-summary-main">
          <span class="collapse-caret" aria-hidden="true"></span>
          <div>
            <h2>${escapeHtml(tr('quickApply.title', 'Cross-AI Quick-Apply Setup'))}</h2>
            <p class="helper-text">${escapeHtml(tr('quickApply.subtitle', 'Ask any external AI for a lean setup, paste its JSON reply below, preview the diff, and apply in 1 click.'))}</p>
          </div>
        </div>
        <span class="badge badge-accent">${escapeHtml(badgeText)}</span>
      </summary>
      <div class="dashboard-card-body">
        <div class="inline-control-row" style="margin-bottom:8px;">
          <input
            id="qaGoalInput"
            class="text-input"
            type="text"
            value="${escapeHtml(quickApplyState?.goal || '')}"
            placeholder="${escapeHtml(tr('quickApply.goalPlaceholder', 'Optional goal (e.g. React + Playwright testing app)...'))}"
            aria-label="${escapeHtml(tr('quickApply.goalAria', 'Project goal for Cross-AI setup prompt'))}"
          />
          <button id="qaCopyPromptBtn" class="secondary-btn" type="button">${escapeHtml(tr('quickApply.copyPromptBtn', 'Copy Prompt for Any AI'))}</button>
        </div>

        <label class="field-label" for="qaPasteInput">${escapeHtml(tr('quickApply.pasteLabelPrefix', 'Paste AI Response ('))}<code>skills-manager-preset-v1</code>${escapeHtml(tr('quickApply.pasteLabelSuffix', ' JSON block)'))}</label>
        <textarea
          id="qaPasteInput"
          class="rule-textarea qa-textarea"
          rows="5"
          placeholder='${escapeHtml(tr('quickApply.pastePlaceholder', 'Paste the full AI reply here — extra explanation around the ```json``` block is automatically ignored.'))}'
        >${escapeHtml(quickApplyState?.rawText || '')}</textarea>

        <div class="inline-control-row" style="margin-top:8px;">
          <button id="qaPreviewBtn" class="primary-btn" type="button">${escapeHtml(tr('quickApply.previewBtn', 'Preview Changes'))}</button>
          <button id="qaApplyBtn" class="primary-btn" type="button" ${canApply ? '' : 'disabled'}>${escapeHtml(tr('quickApply.applyBtn', 'Apply All Changes'))}</button>
          <button id="qaClearBtn" class="secondary-btn" type="button">${escapeHtml(tr('quickApply.clearBtn', 'Clear'))}</button>
        </div>

        <div id="qaPreviewBox" style="margin-top:10px;">
          ${renderQuickApplyPreviewHtml(preview, lastRun)}
        </div>
      </div>
    </details>
  `;
}

export function wireQuickApplyHandlers({
  containerEl,
  projectDir,
  popoverEl = null,
  quickApplyState = {},
  onOpenChange = null,
  onStateChange = null,
  onApplied = null,
  onToast = null,
} = {}) {
  if (!containerEl) return;
  const cardEl = containerEl.querySelector('#quickApplyCard');
  const goalInput = containerEl.querySelector('#qaGoalInput');
  const copyPromptBtn = containerEl.querySelector('#qaCopyPromptBtn');
  const pasteInput = containerEl.querySelector('#qaPasteInput');
  const previewBtn = containerEl.querySelector('#qaPreviewBtn');
  const applyBtn = containerEl.querySelector('#qaApplyBtn');
  const clearBtn = containerEl.querySelector('#qaClearBtn');
  const previewBox = containerEl.querySelector('#qaPreviewBox');

  cardEl?.addEventListener('toggle', () => {
    onOpenChange?.(cardEl.open);
  });

  const syncDraft = (patch = {}) => {
    const next = {
      goal: goalInput?.value ?? quickApplyState?.goal ?? '',
      rawText: pasteInput?.value ?? quickApplyState?.rawText ?? '',
      preview: quickApplyState?.preview || null,
      lastRun: quickApplyState?.lastRun || null,
      ...patch,
    };
    quickApplyState = next;
    onStateChange?.(next);
    return next;
  };

  goalInput?.addEventListener('input', () => syncDraft());
  pasteInput?.addEventListener('input', () => syncDraft({ preview: null, lastRun: null }));

  copyPromptBtn?.addEventListener('click', async () => {
    copyPromptBtn.disabled = true;
    try {
      const r = await fetch('/api/preset-apply/prompt', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ projectDir, goal: goalInput?.value?.trim() || '' }),
      });
      const out = await r.json();
      if (!r.ok || !out.prompt) throw new Error(out.error || tr('quickApply.errBuildPrompt', 'Could not build setup prompt.'));
      await copyPromptWithFallback({
        text: out.prompt,
        title: tr('quickApply.promptTitle', 'Cross-AI Quick-Apply Prompt'),
        subtitle: tr('quickApply.promptSubtitle', 'Paste into ChatGPT, Gemini, Claude, or DeepSeek, then paste its reply below.'),
        popoverEl,
        onToast,
        successMsg: tr('quickApply.promptCopied', 'Copied prompt! Paste it into any AI, then paste its JSON reply below.'),
      });
    } catch (err) {
      onToast?.(err.message);
    } finally {
      copyPromptBtn.disabled = false;
    }
  });

  previewBtn?.addEventListener('click', async () => {
    const rawText = pasteInput?.value || '';
    previewBtn.disabled = true;
    try {
      const r = await fetch('/api/preset-apply/preview', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ projectDir, rawText }),
      });
      const out = await r.json();
      if (!r.ok) throw new Error(out.error || tr('quickApply.errPreview', 'Could not preview changes.'));
      syncDraft({ rawText, preview: out, lastRun: null });
      if (previewBox) previewBox.innerHTML = renderQuickApplyPreviewHtml(out, null);
      if (applyBtn) applyBtn.disabled = !(out.valid && out.actionableCount > 0);
      if (out.valid) {
        onToast?.(
          out.actionableCount > 0
            ? tr('quickApply.toastPreviewReady', 'Preview ready: {count} change(s) to apply.', { count: out.actionableCount })
            : tr('quickApply.toastAlreadyMatches', 'Everything in that preset already matches your current setup.')
        );
      } else {
        onToast?.(out.error || tr('quickApply.errInvalidJson', 'Invalid preset JSON.'));
      }
    } catch (err) {
      onToast?.(err.message);
    } finally {
      previewBtn.disabled = false;
    }
  });

  applyBtn?.addEventListener('click', async () => {
    const rawText = pasteInput?.value || '';
    applyBtn.disabled = true;
    applyBtn.textContent = tr('common.applying', 'Applying...');
    try {
      const r = await fetch('/api/preset-apply/run', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ projectDir, rawText }),
      });
      const out = await r.json();
      if (!r.ok) throw new Error(out.error || tr('quickApply.errApply', 'Could not apply changes.'));
      const next = syncDraft({ rawText, preview: out.preview || null, lastRun: out });
      if (previewBox) previewBox.innerHTML = renderQuickApplyPreviewHtml(next.preview, out);
      onToast?.(tr('quickApply.toastApplied', 'Applied {count} change(s) safely!', { count: out.appliedCount }));
      onApplied?.();
    } catch (err) {
      onToast?.(err.message);
      applyBtn.disabled = false;
    } finally {
      applyBtn.textContent = tr('quickApply.applyBtn', 'Apply All Changes');
    }
  });

  clearBtn?.addEventListener('click', () => {
    if (pasteInput) pasteInput.value = '';
    syncDraft({ rawText: '', preview: null, lastRun: null });
    if (previewBox) previewBox.innerHTML = '';
    if (applyBtn) applyBtn.disabled = true;
  });
}
