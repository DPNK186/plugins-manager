import { tr, applyStaticTranslations } from './i18n.js';
import { openProjectSkillsAskAi } from './skill-drawer.js';
import {
  renderGoalFinderCard,
  renderQuickApplyCard,
  wireGoalFinderHandlers,
  wireQuickApplyHandlers,
} from './quick-apply.js';

export const SMART_SETUP_TABS = [
  { id: 'picks', label: 'Project Picks', labelKey: 'smartSetup.tabPicks' },
  { id: 'goal', label: 'Describe Goal', labelKey: 'smartSetup.tabGoal' },
  { id: 'quick-apply', label: 'Quick-Apply JSON', labelKey: 'smartSetup.tabQuickApply' },
];

function escapeHtml(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

const DEFAULT_PROJECT_TYPES = [
  { id: 'coding', label: 'Coding / Software', shortLabel: 'Coding', labelKey: 'smartSetup.typeCoding', shortKey: 'smartSetup.typeCodingShort' },
  { id: 'career', label: 'Career / Resume / Job Search', shortLabel: 'Career', labelKey: 'smartSetup.typeCareer', shortKey: 'smartSetup.typeCareerShort' },
  { id: 'marketing', label: 'Marketing / SEO / Content', shortLabel: 'Marketing', labelKey: 'smartSetup.typeMarketing', shortKey: 'smartSetup.typeMarketingShort' },
  { id: 'ops', label: 'Operations / Business / Data', shortLabel: 'Ops', labelKey: 'smartSetup.typeOps', shortKey: 'smartSetup.typeOpsShort' },
  { id: 'general', label: 'General / Writing', shortLabel: 'General', labelKey: 'smartSetup.typeGeneral', shortKey: 'smartSetup.typeGeneralShort' },
];

const PROJECT_TYPE_META = Object.fromEntries(DEFAULT_PROJECT_TYPES.map((t) => [t.id, t]));

function renderProjectTypeSelectorHtml(rec) {
  const types = Array.isArray(rec?.availableProjectTypes) && rec.availableProjectTypes.length > 0
    ? rec.availableProjectTypes
    : DEFAULT_PROJECT_TYPES;
  const effectiveType = rec?.projectType || 'general';
  const detectedType = rec?.detectedProjectType || effectiveType;
  const detectedMeta = PROJECT_TYPE_META[detectedType];
  const fallbackDetected = rec?.detectedTypeLabel || rec?.detectedProjectTypeLabel || detectedMeta?.shortLabel || 'General';
  const detectedLabel = detectedMeta ? tr(detectedMeta.shortKey, fallbackDetected) : fallbackDetected;
  const isOverridden = Boolean(rec?.isTypeOverridden);

  return `
    <div class="project-type-bar">
      <div class="project-type-meta">
        <span class="filter-label">${escapeHtml(tr('smartSetup.projectTypeLabel', 'Project Type'))}</span>
        <span class="helper-text" style="margin:0;">${escapeHtml(tr('smartSetup.autoDetectedPrefix', 'Auto-detected:'))} <strong>${escapeHtml(detectedLabel)}</strong>${isOverridden ? escapeHtml(tr('smartSetup.overriddenSuffix', ' (overridden)')) : ''}</span>
      </div>
      <div class="filter-pills project-type-pills" role="group" aria-label="${escapeHtml(tr('smartSetup.domainAria', 'Choose project domain'))}">
        <button class="filter-pill project-type-pill ${!isOverridden ? 'active' : ''}" type="button" data-project-type="auto" data-tooltip="${escapeHtml(tr('smartSetup.autoTooltip', 'Use automatic folder detection ({label}).', { label: detectedLabel }))}">${escapeHtml(tr('smartSetup.autoBtn', 'Auto'))}</button>
        ${types
          .map((t) => {
            const meta = PROJECT_TYPE_META[t.id];
            const fullLabel = meta ? tr(meta.labelKey, t.label || meta.label) : (t.label || t.id);
            const shortLabel = meta ? tr(meta.shortKey, t.shortLabel || meta.shortLabel) : (t.shortLabel || t.label || t.id);
            return `<button class="filter-pill project-type-pill ${isOverridden && effectiveType === t.id ? 'active' : ''}" type="button" data-project-type="${escapeHtml(t.id)}" title="${escapeHtml(fullLabel)}">${escapeHtml(shortLabel)}</button>`;
          })
          .join('')}
      </div>
    </div>
  `;
}

function renderPicksBodyHtml(rec) {
  if (!rec) {
    return `<div class="empty-state"><strong>${escapeHtml(tr('smartSetup.scanningTitle', 'Scanning your project stack...'))}</strong>${escapeHtml(tr('smartSetup.scanningBody', 'Click Re-scan Workspace to detect skills matching this project.'))}</div>`;
  }
  const fits = Array.isArray(rec.fits) ? rec.fits : [];
  const unrelated = Array.isArray(rec.unrelated) ? rec.unrelated : [];
  const activeUnrelated = unrelated.filter((u) => u.enabled);
  const emptyFitsMsg =
    rec.emptyFitsMessage ||
    tr('smartSetup.defaultEmptyFits', 'No installed plugins specifically match this workspace yet — keep unrelated Global tools off or use Cross-AI Setup.');
  const effectiveMeta = PROJECT_TYPE_META[rec.projectType];
  const typeLabel = effectiveMeta
    ? tr(effectiveMeta.labelKey, rec.projectTypeLabel || effectiveMeta.label)
    : (rec.projectTypeLabel || tr('smartSetup.thisWorkspace', 'this workspace'));

  return `
    <div class="smart-picks-wrap">
      <div class="section-header" style="margin-bottom:8px;">
        <div>
          <strong>${escapeHtml(tr('smartSetup.picksHeader', 'Recommend Skills for This Project ({fits} fit · {unrelated} unrelated active)', { fits: fits.length, unrelated: activeUnrelated.length }))}</strong>
          <p class="helper-text">${escapeHtml(rec.stackSummary || tr('smartSetup.picksDefaultSummary', 'Matches your workspace files against your installed skills.'))}</p>
        </div>
        <div class="card-actions">
          <button id="askProjectSkillsAiBtn" class="primary-btn mini-btn" type="button" data-tooltip="${escapeHtml(tr('smartSetup.askAiTooltip', 'Copy a workspace + skills checklist prompt to paste into Gemini, ChatGPT, or Claude.'))}">${escapeHtml(tr('smartSetup.askAiBtn', 'Ask AI Which Skills to Enable'))}</button>
          <button id="refreshProjRecBtn" class="secondary-btn mini-btn" type="button">${escapeHtml(tr('smartSetup.rescanBtn', 'Re-scan Workspace'))}</button>
        </div>
      </div>

      ${renderProjectTypeSelectorHtml(rec)}

      <div class="hog-list">
        ${
          fits.length === 0
            ? `<div class="empty-state">
                <strong>${escapeHtml(tr('smartSetup.noFitsTitle', 'No matching installed plugins for {type}', { type: typeLabel }))}</strong>
                <p class="helper-text" style="margin:4px 0 8px;">${escapeHtml(emptyFitsMsg)}</p>
                <button id="jumpToCrossAiSetupBtn" class="secondary-btn mini-btn" type="button">${escapeHtml(tr('smartSetup.openCrossAi', 'Open Cross-AI Setup →'))}</button>
              </div>`
            : fits
                .slice(0, 10)
                .map((f) => {
                  const isSub = f.kind === 'plugin-skill';
                  const scopeBadge = isSub
                    ? tr('smartSetup.fromPlugin', 'From {plugin}', { plugin: f.pluginName || f.pluginId })
                    : (f.scope === 'project' ? tr('common.thisProject', 'This Project') : f.scope === 'global' ? tr('common.global', 'Global') : f.scope);
                  return `
                    <div class="hog-row">
                      <div class="hog-info">
                        <strong>${escapeHtml(f.name)}</strong>
                        <span>
                          <span class="badge ${f.enabled ? 'badge-on' : 'badge-off'}">${escapeHtml(f.enabled ? tr('common.on', 'On') : tr('common.paused', 'Paused'))}</span>
                          <span class="badge badge-accent">${escapeHtml(scopeBadge)}</span>
                          ${escapeHtml(f.reason)}
                        </span>
                      </div>
                      <button
                        class="${f.enabled ? 'secondary-btn' : 'primary-btn'} mini-btn rec-toggle-fit-btn"
                        type="button"
                        data-kind="${escapeHtml(f.kind)}"
                        data-id="${escapeHtml(f.id)}"
                        data-plugin-id="${escapeHtml(f.pluginId || '')}"
                        data-skill-id="${escapeHtml(f.skillId || '')}"
                        data-scope="${escapeHtml(f.scope || 'global')}"
                        data-next-enabled="${f.enabled ? 'false' : 'true'}"
                      >
                        ${escapeHtml(f.enabled ? tr('common.turnOff', 'Turn Off') : tr('common.enable', 'Enable'))}
                      </button>
                    </div>`;
                })
                .join('')
        }
        ${
          activeUnrelated.length > 0
            ? `<div class="scope-divider"><span>${escapeHtml(tr('smartSetup.unrelatedDivider', 'Unrelated Active Tools (Safe to Pause Here)'))}</span></div>` +
              activeUnrelated
                .slice(0, 8)
                .map(
                  (u) => `
                  <div class="hog-row">
                    <div class="hog-info">
                      <strong>${escapeHtml(u.name)}</strong>
                      <span>${escapeHtml(u.scope === 'project' ? tr('common.thisProject', 'This Project') : u.scope === 'global' ? tr('common.global', 'Global') : u.scope)} &bull; ${escapeHtml(u.reason)}</span>
                    </div>
                    <button class="secondary-btn mini-btn rec-disable-btn" type="button" data-kind="${escapeHtml(u.kind)}" data-id="${escapeHtml(u.id)}" data-scope="${escapeHtml(u.scope)}">${escapeHtml(tr('common.turnOff', 'Turn Off'))}</button>
                  </div>`
                )
                .join('')
            : ''
        }
      </div>
    </div>
  `;
}

/**
 * Renders the unified Smart Setup modal shell (Project Picks, Describe Goal, Quick-Apply JSON).
 */
export function renderSmartSetupModalHtml() {
  const tabsHtml = SMART_SETUP_TABS.map((tab, idx) => {
    const active = idx === 0;
    return `<button class="modal-tab${active ? ' active' : ''}" type="button" role="tab" aria-selected="${active ? 'true' : 'false'}" data-smart-tab="${escapeHtml(tab.id)}" data-i18n="${escapeHtml(tab.labelKey)}">${escapeHtml(tr(tab.labelKey, tab.label))}</button>`;
  }).join('');

  return `
    <div class="modal-dialog modal-dialog-wide card" role="dialog" aria-modal="true" aria-labelledby="smartSetupModalTitle">
      <div class="modal-header-bar">
        <div>
          <h2 id="smartSetupModalTitle" data-i18n="smartSetup.title">${escapeHtml(tr('smartSetup.title', '✨ Smart Setup'))}</h2>
          <p class="helper-text" data-i18n="smartSetup.subtitle">${escapeHtml(tr('smartSetup.subtitle', 'Get tailored skill picks for this project, search by plain-English goal, or apply a Cross-AI JSON preset.'))}</p>
        </div>
        <button id="closeSmartSetupBtn" class="modal-close-btn" type="button" aria-label="${escapeHtml(tr('common.close', 'Close'))}" title="${escapeHtml(tr('common.close', 'Close'))}" data-i18n-aria="common.close" data-i18n-title="common.close">✕</button>
      </div>

      <div class="modal-tabs" role="tablist" aria-label="${escapeHtml(tr('smartSetup.tabsAria', 'Smart Setup tools'))}" data-i18n-aria="smartSetup.tabsAria">
        ${tabsHtml}
      </div>

      <div id="smartTabPicks" class="modal-tab-panel smart-setup-panel" data-smart-panel="picks"></div>
      <div id="smartTabGoal" class="modal-tab-panel smart-setup-panel hidden" data-smart-panel="goal"></div>
      <div id="smartTabQuickApply" class="modal-tab-panel smart-setup-panel hidden" data-smart-panel="quick-apply"></div>
    </div>
  `;
}

/**
 * Mounts and wires the unified Smart Setup modal dialog.
 */
export function initSmartSetupModal({
  modalEl,
  popoverEl = null,
  getProjectDir,
  getRecommenderData,
  getGoalState,
  getQuickApplyState,
  onRefreshRecommendations,
  onProjectTypeChange,
  onGoalStateChange,
  onQuickApplyStateChange,
  onChanged,
  onToast,
}) {
  if (!modalEl) return null;
  modalEl.innerHTML = renderSmartSetupModalHtml();

  const closeBtn = modalEl.querySelector('#closeSmartSetupBtn');
  const tabButtons = Array.from(modalEl.querySelectorAll('[data-smart-tab]'));
  const panels = Array.from(modalEl.querySelectorAll('[data-smart-panel]'));
  const picksPanel = modalEl.querySelector('#smartTabPicks');
  const goalPanel = modalEl.querySelector('#smartTabGoal');
  const qaPanel = modalEl.querySelector('#smartTabQuickApply');

  let activeTab = 'picks';

  async function toggleTool({ kind, id, pluginId, skillId, scope, nextEnabled }) {
    const projectDir = getProjectDir?.() || '';
    const url =
      kind === 'plugin-skill'
        ? '/api/toggle/plugin-skill'
        : kind === 'plugin'
          ? '/api/toggle/plugin'
          : '/api/toggle/skill';
    const body =
      kind === 'plugin-skill'
        ? { projectDir, pluginId, skillId, enabled: nextEnabled }
        : kind === 'plugin'
          ? { pluginId: id, scope: scope || 'global', projectDir, enabled: nextEnabled }
          : { skillId: id, scope: scope || 'global', projectDir, enabled: nextEnabled };
    const r = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    const out = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(out.error || tr('smartSetup.errUpdateTool', 'Could not update tool.'));
  }

  function renderPicksPanel() {
    if (!picksPanel) return;
    const rec = getRecommenderData?.() || null;
    picksPanel.innerHTML = renderPicksBodyHtml(rec);

    picksPanel.querySelector('#askProjectSkillsAiBtn')?.addEventListener('click', () => {
      openProjectSkillsAskAi({
        popoverEl,
        recommendation: rec,
        onToast,
      });
    });

    picksPanel.querySelector('#refreshProjRecBtn')?.addEventListener('click', async () => {
      await onRefreshRecommendations?.();
      renderPicksPanel();
      onToast?.(tr('smartSetup.toastUpdatedRecs', 'Updated workspace skill recommendations.'));
    });

    picksPanel.querySelector('#jumpToCrossAiSetupBtn')?.addEventListener('click', () => {
      switchTab('quick-apply');
    });

    picksPanel.querySelectorAll('.project-type-pill').forEach((pill) => {
      pill.addEventListener('click', async () => {
        const nextType = pill.dataset.projectType || 'auto';
        pill.disabled = true;
        try {
          if (typeof onProjectTypeChange === 'function') {
            await onProjectTypeChange(nextType);
          } else {
            await onRefreshRecommendations?.(nextType);
          }
          renderPicksPanel();
        } catch (err) {
          onToast?.(err?.message || tr('smartSetup.errUpdateProjectType', 'Could not update project type.'));
        } finally {
          pill.disabled = false;
        }
      });
    });

    picksPanel.querySelectorAll('.rec-toggle-fit-btn').forEach((btn) => {
      btn.addEventListener('click', async () => {
        btn.disabled = true;
        const nextEnabled = btn.dataset.nextEnabled === 'true';
        try {
          await toggleTool({
            kind: btn.dataset.kind,
            id: btn.dataset.id,
            pluginId: btn.dataset.pluginId,
            skillId: btn.dataset.skillId,
            scope: btn.dataset.scope,
            nextEnabled,
          });
          onToast?.(
            nextEnabled
              ? tr('smartSetup.toastEnabled', 'Enabled "{id}" for this project.', { id: btn.dataset.id })
              : tr('smartSetup.toastPaused', 'Paused "{id}".', { id: btn.dataset.id })
          );
          await onChanged?.();
          renderPicksPanel();
        } catch (err) {
          onToast?.(err.message);
          btn.disabled = false;
        }
      });
    });

    picksPanel.querySelectorAll('.rec-disable-btn').forEach((btn) => {
      btn.addEventListener('click', async () => {
        btn.disabled = true;
        try {
          await toggleTool({
            kind: btn.dataset.kind,
            id: btn.dataset.id,
            scope: btn.dataset.scope,
            nextEnabled: false,
          });
          onToast?.(tr('smartSetup.toastPausedClean', 'Paused "{id}" for a cleaner project context.', { id: btn.dataset.id }));
          await onChanged?.();
          renderPicksPanel();
        } catch (err) {
          onToast?.(err.message);
          btn.disabled = false;
        }
      });
    });
  }

  function renderGoalPanel() {
    if (!goalPanel) return;
    goalPanel.innerHTML = renderGoalFinderCard({ goalState: getGoalState?.() || {}, open: true });
    wireGoalFinderHandlers({
      containerEl: goalPanel,
      projectDir: getProjectDir?.() || '',
      popoverEl,
      goalState: getGoalState?.() || {},
      onStateChange: onGoalStateChange,
      onToggleDone: async () => {
        await onChanged?.();
      },
      onToast,
    });
  }

  function renderQuickApplyPanel() {
    if (!qaPanel) return;
    qaPanel.innerHTML = renderQuickApplyCard({ quickApplyState: getQuickApplyState?.() || {}, open: true });
    wireQuickApplyHandlers({
      containerEl: qaPanel,
      projectDir: getProjectDir?.() || '',
      popoverEl,
      quickApplyState: getQuickApplyState?.() || {},
      onStateChange: onQuickApplyStateChange,
      onApplied: async () => {
        await onChanged?.();
      },
      onToast,
    });
  }

  function switchTab(tabId = 'picks') {
    activeTab = tabId;
    for (const btn of tabButtons) {
      const isActive = btn.dataset.smartTab === tabId;
      btn.classList.toggle('active', isActive);
      btn.setAttribute('aria-selected', isActive ? 'true' : 'false');
    }
    for (const panel of panels) {
      panel.classList.toggle('hidden', panel.dataset.smartPanel !== tabId);
    }
    if (tabId === 'picks') renderPicksPanel();
    if (tabId === 'goal') renderGoalPanel();
    if (tabId === 'quick-apply') renderQuickApplyPanel();
  }

  function open(tabId = 'picks') {
    switchTab(tabId);
    modalEl.classList.remove('hidden');
    modalEl.setAttribute('aria-hidden', 'false');
  }

  function close() {
    modalEl.classList.add('hidden');
    modalEl.setAttribute('aria-hidden', 'true');
  }

  tabButtons.forEach((btn) => {
    btn.addEventListener('click', () => switchTab(btn.dataset.smartTab));
  });

  closeBtn?.addEventListener('click', close);
  modalEl.addEventListener('click', (e) => {
    if (e.target === modalEl) close();
  });

  if (typeof document !== 'undefined') {
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && !modalEl.classList.contains('hidden')) {
        close();
      }
    });
  }

  return {
    open,
    close,
    refresh() {
      if (!modalEl.classList.contains('hidden')) {
        switchTab(activeTab);
      }
    },
    rerender() {
      applyStaticTranslations(modalEl);
      renderPicksPanel();
      renderGoalPanel();
      renderQuickApplyPanel();
    },
  };
}
