import { askAiRegistry, els, registerAskAi, state } from '../core/state.js';
import { deleteJson, postJson } from '../core/api.js';
import {
  closeAllPopovers,
  escapeHtml,
  formatCompactTokens,
  showToast,
  togglePopover,
  tr,
} from '../core/ui-utils.js';
import { openAskAiPopover } from '../components/skill-drawer.js';

export function renderTagAndPresetControls({ onRender } = {}) {
  const tags = state.scan?.tags || [];
  if (state.filterTag !== 'all' && !tags.some((t) => t.id === state.filterTag)) {
    state.filterTag = 'all';
  }
  if (els.tagFilterPills) {
    const allPill = `<button class="filter-pill filter-tag-pill ${state.filterTag === 'all' ? 'active' : ''}" data-filter-tag="all" type="button">${escapeHtml(tr('manage.all', 'All'))}</button>`;
    const tagPills = tags
      .map(
        (t) =>
          `<button class="filter-pill filter-tag-pill tag-color-${escapeHtml(t.color || 'blue')} ${state.filterTag === t.id ? 'active' : ''}" data-filter-tag="${escapeHtml(t.id)}" type="button">${escapeHtml(t.name)}</button>`
      )
      .join('');
    els.tagFilterPills.innerHTML = allPill + tagPills;
    els.tagFilterPills.querySelectorAll('.filter-tag-pill').forEach((pill) => {
      pill.addEventListener('click', () => {
        state.filterTag = pill.dataset.filterTag || 'all';
        onRender?.();
      });
    });
  }

  if (els.tagManagerDrawer) {
    els.tagManagerDrawer.classList.toggle('hidden', !state.tagManagerOpen);
  }
  if (els.existingTagsList) {
    els.existingTagsList.innerHTML =
      tags.length === 0
        ? `<span class="empty-note-muted">${escapeHtml(tr('tags.emptyList', 'No custom tags created yet.'))}</span>`
        : tags
            .map(
              (t) =>
                `<span class="badge tag-pill tag-color-${escapeHtml(t.color || 'blue')}">${escapeHtml(t.name)} <button class="tag-delete-x" type="button" data-tag-id="${escapeHtml(t.id)}" aria-label="${escapeHtml(tr('tags.deleteAria', 'Delete tag {name}', { name: t.name }))}">×</button></span>`
            )
            .join('');
  }

  const presets = state.scan?.presets || [];
  if (els.presetSelect) {
    const prev = els.presetSelect.value;
    const projTag = tr('presets.scopeProjectTag', 'Project');
    const globalTag = tr('presets.scopeGlobalTag', 'Global');
    els.presetSelect.innerHTML =
      `<option value="">${escapeHtml(tr('presets.choosePlaceholder', 'Choose a saved preset...'))}</option>` +
      presets
        .map(
          (p) =>
            `<option value="${escapeHtml(p.id)}" ${p.id === prev ? 'selected' : ''}>[${escapeHtml(p.scope === 'project' ? projTag : globalTag)}] ${escapeHtml(p.name)}</option>`
        )
        .join('');
  }
  if (els.savePresetForm) {
    els.savePresetForm.classList.toggle('hidden', !state.savePresetOpen);
  }
}

export function updateFilterButtonBadge() {
  if (!els.filtersPopoverBtn) return;
  let count = 0;
  if (state.filterType !== 'all') count += 1;
  if (state.filterGroup !== 'all') count += 1;
  if (state.filterTier !== 'all') count += 1;
  if (state.filterTag !== 'all') count += 1;
  if (state.groupBy !== 'location') count += 1;
  if (state.scope === 'global' && state.hideInstalledInProject) count += 1;
  els.filtersPopoverBtn.textContent =
    count > 0
      ? tr('manage.filtersBtnCount', 'Filters ({count}) ▾', { count })
      : tr('manage.filtersBtn', 'Filters ▾');
  els.filtersPopoverBtn.classList.toggle('active-filter-btn', count > 0);
}

export function renderManageBudgetStrip() {
  if (!els.manageBudgetStrip || !els.manageBudgetStripText || !els.budgetStripFixBtn || !state.scan) return;
  const health = state.scan.health || {};
  const custom = health.customizationsBudget || { tokens: 0, limit: 20000, percent: 0 };
  const rules = health.rulesBudget || { tokens: 0, limit: 20000, percent: 0 };
  const useRules = rules.percent > custom.percent;
  const active = useRules ? rules : custom;
  const labelPrefix = useRules
    ? tr('manage.rulesBudgetPrefix', 'Rules Budget')
    : tr('manage.budgetPrefix', 'Budget');
  const alertCount =
    (state.scan.conflicts?.length || 0) +
    (state.scan.duplicates?.length || 0) +
    (health.ruleIssues?.length || 0) +
    (health.bloatWarnings?.length || 0);

  const pct = Number(active.percent || 0);
  const tone = pct >= 95 ? 'danger' : pct > 75 || alertCount > 0 ? 'warn' : 'ok';
  els.manageBudgetStrip.dataset.tone = tone;
  const alertLabel =
    alertCount > 0
      ? alertCount === 1
        ? tr('manage.budgetAlertOne', '1 alert')
        : tr('manage.budgetAlertMany', '{count} alerts', { count: alertCount })
      : tr('manage.budgetHealthy', 'Healthy');
  els.manageBudgetStripText.textContent = tr(
    'manage.budgetStripFormat',
    '{prefix}: ~{tokens} / {limit} ({percent}%) · {status}',
    {
      prefix: labelPrefix,
      tokens: formatCompactTokens(active.tokens),
      limit: formatCompactTokens(active.limit || 20000),
      percent: pct,
      status: alertLabel,
    }
  );
  els.budgetStripFixBtn.textContent =
    alertCount > 0 ? tr('common.fixArrow', 'Fix →') : tr('common.viewArrow', 'View →');
}

export function renderHiddenItemsDrawer(hiddenItems = [], { onReload } = {}) {
  if (!els.hiddenItemsDrawer) return;
  if (els.overflowHiddenCount) {
    els.overflowHiddenCount.textContent = String(hiddenItems.length);
  }
  if (!state.hiddenDrawerOpen) {
    els.hiddenItemsDrawer.classList.add('hidden');
    return;
  }
  els.hiddenItemsDrawer.classList.remove('hidden');
  els.hiddenItemsDrawer.innerHTML = `
    <div class="section-header" style="margin-bottom:6px;">
      <div>
        <strong>${escapeHtml(tr('manage.hiddenTitle', 'Hidden in this project ({count})', { count: hiddenItems.length }))}</strong>
        <p class="helper-text">${escapeHtml(tr('manage.hiddenHelper', 'Hidden items stay installed on disk and can be restored anytime.'))}</p>
      </div>
      <button id="closeHiddenDrawerBtn" class="modal-close-btn" type="button" aria-label="${escapeHtml(tr('common.close', 'Close'))}" title="${escapeHtml(tr('common.close', 'Close'))}">✕</button>
    </div>
    ${
      hiddenItems.length === 0
        ? `<div class="helper-text">${escapeHtml(tr('manage.hiddenEmpty', 'No hidden items in this project.'))}</div>`
        : `<div class="hog-list">
            ${hiddenItems
              .map(
                (item) => `
              <div class="hog-row">
                <div class="hog-info">
                  <strong>${escapeHtml(item.name)}</strong>
                  <span>${escapeHtml(item.kindLabel)}</span>
                </div>
                <button class="secondary-btn mini-btn unhide-item-btn" type="button" data-watch-key="${escapeHtml(item.watchKey)}">${escapeHtml(tr('manage.unhide', 'Unhide'))}</button>
              </div>`
              )
              .join('')}
          </div>`
    }
  `;
  els.hiddenItemsDrawer.querySelector('#closeHiddenDrawerBtn')?.addEventListener('click', () => {
    state.hiddenDrawerOpen = false;
    renderHiddenItemsDrawer(hiddenItems, { onReload });
  });
  els.hiddenItemsDrawer.querySelectorAll('.unhide-item-btn').forEach((btn) => {
    btn.addEventListener('click', async () => {
      try {
        await postJson('./api/hidden', {
          projectDir: state.selectedProjectDir,
          watchKey: btn.dataset.watchKey,
          hidden: false,
        });
        showToast(tr('toast.restoredActiveView', 'Restored to active view.'));
        await onReload?.();
      } catch (err) {
        showToast(err.message);
      }
    });
  });
}

export function wireAskAiButtons(rootEl) {
  rootEl.querySelectorAll('.ask-ai-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      const item = askAiRegistry.get(btn.dataset.askKey);
      if (!item) return;
      openAskAiPopover({
        popoverEl: els.askAiPopover,
        item,
        onToast: showToast,
      });
    });
  });
}

export function wireCopyToProjectButtons(rootEl, { onReload } = {}) {
  rootEl.querySelectorAll('.copy-to-project-btn').forEach((btn) => {
    btn.addEventListener('click', async () => {
      btn.disabled = true;
      try {
        await postJson('./api/copy-to-project', {
          sourcePath: btn.dataset.sourcePath,
          kind: btn.dataset.kind,
          itemId: btn.dataset.itemId,
          projectDir: state.selectedProjectDir,
        });
        showToast(tr('toast.copiedToProject', "Copied into this project's .agents/ folder!"));
        await onReload?.();
      } catch (err) {
        btn.disabled = false;
        showToast(err.message);
      }
    });
  });
}

export function renderBrowseOtherResults(
  { projectSkillIds = new Set(), projectPluginIds = new Set() } = {},
  { onReload } = {}
) {
  const resultsEl = document.getElementById('browseOtherResults') || els.browseOtherResults;
  if (!resultsEl) return;
  const data = state.browseProjectData;
  if (!data || data.projectDir === state.scan?.activePaths?.activeProjectDir) {
    resultsEl.innerHTML = '';
    resultsEl.classList.add('hidden');
    return;
  }
  resultsEl.classList.remove('hidden');

  const rows = [
    ...(data.plugins || []).map((p) => {
      const askKey = registerAskAi(`browse:plugin:${p.id}`, {
        name: p.name,
        kindLabel: tr('install.otherProjectPluginKind', 'Other Project Plugin'),
        description: p.description,
        autoInfo: p.autoInfo,
        slashCommands: p.slashCommands,
        github: p.github,
        skills: p.skills,
      });
      return {
        item: p,
        kind: 'plugin',
        badge: tr('common.plugin', 'Plugin'),
        copied: projectPluginIds.has(p.id),
        askKey,
      };
    }),
    ...(data.skills || []).map((s) => {
      const askKey = registerAskAi(`browse:skill:${s.id}`, {
        name: s.name,
        kindLabel: tr('install.otherProjectSkillKind', 'Other Project Skill'),
        description: s.description,
        autoInfo: s.autoInfo,
        slashCommands: s.slashCommands,
        github: s.github,
      });
      return {
        item: s,
        kind: 'skill',
        badge: tr('common.skill', 'Skill'),
        copied: projectSkillIds.has(s.id),
        askKey,
      };
    }),
  ];

  if (rows.length === 0) {
    resultsEl.innerHTML = `<div class="empty-note-muted">${escapeHtml(tr('install.otherProjectEmpty', 'No project-specific skills or plugins found in that project yet.'))}</div>`;
    return;
  }

  resultsEl.innerHTML = rows
    .map(
      ({ item, kind, badge, copied, askKey }) => `
        <div class="subskill-row">
          <div class="subskill-head">
            <span class="subskill-name">${escapeHtml(item.name)} <span class="badge badge-off">${escapeHtml(badge)}</span></span>
            <div class="subskill-actions">
              <button class="secondary-btn btn-subtle mini-btn ask-ai-btn" type="button" data-ask-key="${escapeHtml(askKey)}">${escapeHtml(tr('cards.askAi', 'Ask AI'))}</button>
              ${
                copied
                  ? `<span class="badge badge-on">${escapeHtml(tr('cards.inProjectBtn', 'In Project ✓'))}</span>`
                  : `<button class="secondary-btn mini-btn copy-to-project-btn" type="button" data-source-path="${escapeHtml(item.path)}" data-kind="${kind}" data-item-id="${escapeHtml(item.id)}">${escapeHtml(tr('cards.installToActiveProject', 'Install to Active Project'))}</button>`
              }
            </div>
          </div>
          <p class="subskill-desc ${item.summarySource === 'missing' ? 'empty-note-muted' : ''}">${escapeHtml(item.autoInfo || item.description)}</p>
        </div>
      `
    )
    .join('');

  wireAskAiButtons(resultsEl);
  wireCopyToProjectButtons(resultsEl, { onReload });
}

export async function handleBulkProjectSkills(enabled, { onReload } = {}) {
  if (!state.scan) return;
  const skills = (state.scan.projectSkills || []).map((s) => s.id);
  const pluginSkills = [];
  for (const p of state.scan.plugins || []) {
    for (const s of p.skills || []) {
      pluginSkills.push({ pluginId: p.id, skillId: s.id });
    }
  }
  try {
    await postJson('./api/toggle/project-skills-bulk', {
      projectDir: state.selectedProjectDir,
      skills,
      pluginSkills,
      enabled,
    });
    showToast(
      enabled
        ? tr('toast.allProjectSkillsOn', 'All project skills turned On.')
        : tr('toast.allProjectSkillsOff', 'All project skills paused.')
    );
    await onReload?.();
  } catch (err) {
    showToast(err.message);
  }
}

export function wireManageBarControls({ onReload, onRender, onSwitchView }) {
  els.markAllSeenBtn?.addEventListener('click', async () => {
    if (!state.scan) return;
    const keys = [
      ...state.scan.plugins.map((p) => p.watchKey),
      ...state.scan.globalSkills.map((s) => s.watchKey),
      ...state.scan.projectSkills.map((s) => s.watchKey),
    ].filter(Boolean);
    await postJson('./api/seen', { keys });
    await onReload?.();
    showToast(tr('toast.markedAllSeen', 'Marked all items as seen.'));
  });

  els.dismissWelcomeBtn?.addEventListener('click', () => {
    state.welcomeDismissedLocal = true;
    if (state.scan?.preferences) state.scan.preferences.welcomeDismissed = true;
    els.welcomeStrip?.classList.add('hidden');
    postJson('./api/preferences', { welcomeDismissed: true }).catch(() => {});
  });

  els.budgetStripFixBtn?.addEventListener('click', () => {
    onSwitchView?.('health');
  });

  els.filtersPopoverBtn?.addEventListener('click', (e) => {
    e.stopPropagation();
    togglePopover(els.filtersPopover, els.filtersPopoverBtn);
  });
  els.closeFiltersPopoverBtn?.addEventListener('click', closeAllPopovers);
  els.resetFiltersBtn?.addEventListener('click', () => {
    state.filterType = 'all';
    state.filterGroup = 'all';
    state.filterTier = 'all';
    state.filterTag = 'all';
    state.groupBy = 'location';
    state.hideInstalledInProject = false;
    document.querySelectorAll('.filter-pill[data-filter-type]').forEach((p) => {
      p.classList.toggle('active', p.dataset.filterType === 'all');
    });
    document.querySelectorAll('.filter-pill[data-filter-group]').forEach((p) => {
      p.classList.toggle('active', p.dataset.filterGroup === 'all');
    });
    document.querySelectorAll('.filter-pill[data-filter-tier]').forEach((p) => {
      p.classList.toggle('active', p.dataset.filterTier === 'all');
    });
    if (els.groupBySelect) els.groupBySelect.value = 'location';
    if (els.hideInstalledInProjectToggle) els.hideInstalledInProjectToggle.checked = false;
    onRender?.();
  });

  els.hideInstalledInProjectToggle?.addEventListener('change', () => {
    state.hideInstalledInProject = Boolean(els.hideInstalledInProjectToggle.checked);
    onRender?.();
  });

  els.presetsPopoverBtn?.addEventListener('click', (e) => {
    e.stopPropagation();
    togglePopover(els.presetsPopover, els.presetsPopoverBtn);
  });
  els.closePresetsPopoverBtn?.addEventListener('click', closeAllPopovers);

  els.manageOverflowBtn?.addEventListener('click', (e) => {
    e.stopPropagation();
    togglePopover(els.manageOverflowMenu, els.manageOverflowBtn);
  });
  els.overflowToggleAllOnBtn?.addEventListener('click', async () => {
    closeAllPopovers();
    await handleBulkProjectSkills(true, { onReload });
  });
  els.overflowToggleAllOffBtn?.addEventListener('click', async () => {
    closeAllPopovers();
    await handleBulkProjectSkills(false, { onReload });
  });
  els.overflowHiddenItemsBtn?.addEventListener('click', () => {
    closeAllPopovers();
    state.hiddenDrawerOpen = !state.hiddenDrawerOpen;
    onRender?.();
  });
  els.overflowManageTagsBtn?.addEventListener('click', () => {
    closeAllPopovers();
    state.tagManagerOpen = !state.tagManagerOpen;
    renderTagAndPresetControls({ onRender });
  });
  els.closeTagManagerBtn?.addEventListener('click', () => {
    state.tagManagerOpen = false;
    renderTagAndPresetControls({ onRender });
  });

  if (typeof document !== 'undefined') {
    document.addEventListener('click', (e) => {
      if (!e.target?.closest?.('.popover-anchor')) {
        closeAllPopovers();
      }
    });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') {
        closeAllPopovers();
      }
    });
  }

  els.projectOnlyToggle?.addEventListener('change', async (e) => {
    const enabled = e.target.checked;
    els.projectOnlyToggle.disabled = true;
    try {
      await postJson('./api/project/isolation', {
        projectDir: state.selectedProjectDir,
        enabled,
      });
      showToast(
        enabled
          ? tr('toast.projectOnlyOn', 'Project-Only Mode enabled: global plugins & skills paused for this project.')
          : tr('toast.projectOnlyOff', 'Project-Only Mode off: global plugins & skills restored.')
      );
      await onReload?.();
    } catch (err) {
      e.target.checked = !enabled;
      showToast(err.message);
    } finally {
      els.projectOnlyToggle.disabled = false;
    }
  });

  els.scopeTabs.forEach((tab) => {
    tab.addEventListener('click', () => {
      state.scope = tab.dataset.scope;
      els.scopeTabs.forEach((t) => t.classList.toggle('active', t === tab));
      onRender?.();
    });
  });

  for (const { prop, attr } of [
    { prop: 'filterType', attr: 'data-filter-type' },
    { prop: 'filterGroup', attr: 'data-filter-group' },
    { prop: 'filterTier', attr: 'data-filter-tier' },
  ]) {
    const pills = Array.from(document.querySelectorAll(`.filter-pill[${attr}]`));
    pills.forEach((pill) => {
      pill.addEventListener('click', () => {
        state[prop] = pill.getAttribute(attr);
        pills.forEach((p) => p.classList.toggle('active', p === pill));
        onRender?.();
      });
    });
  }

  els.groupBySelect?.addEventListener('change', (e) => {
    state.groupBy = e.target.value || 'location';
    onRender?.();
  });

  els.createTagBtn?.addEventListener('click', async () => {
    const name = els.newTagNameInput?.value.trim() || '';
    if (!name) {
      showToast(tr('toast.enterTagName', 'Please enter a tag name first.'));
      return;
    }
    try {
      await postJson('./api/tags', { name, color: els.newTagColorSelect?.value || 'blue' });
      els.newTagNameInput.value = '';
      showToast(tr('toast.tagCreated', 'Created tag "{name}".', { name }));
      await onReload?.();
    } catch (err) {
      showToast(err.message);
    }
  });

  els.existingTagsList?.addEventListener('click', async (e) => {
    const btn = e.target.closest('.tag-delete-x');
    if (!btn) return;
    try {
      await deleteJson(
        `./api/tags?id=${encodeURIComponent(btn.dataset.tagId)}`,
        tr('toast.tagDeleteError', 'Could not delete tag.')
      );
      showToast(tr('toast.tagDeleted', 'Tag deleted.'));
      await onReload?.();
    } catch (err) {
      showToast(err.message);
    }
  });

  els.savePresetToggleBtn?.addEventListener('click', () => {
    state.savePresetOpen = !state.savePresetOpen;
    renderTagAndPresetControls({ onRender });
  });

  els.savePresetCancelBtn?.addEventListener('click', () => {
    state.savePresetOpen = false;
    renderTagAndPresetControls({ onRender });
  });

  els.savePresetConfirmBtn?.addEventListener('click', async () => {
    const name = els.presetNameInput?.value.trim() || '';
    if (!name) {
      showToast(tr('toast.enterPresetName', 'Please enter a preset name.'));
      return;
    }
    const scope = els.presetScopeSelect?.value === 'global' ? 'global' : 'project';
    try {
      await postJson('./api/presets', { name, scope, projectDir: state.selectedProjectDir });
      els.presetNameInput.value = '';
      state.savePresetOpen = false;
      showToast(tr('toast.presetSaved', 'Saved "{name}" preset.', { name }));
      await onReload?.();
    } catch (err) {
      showToast(err.message);
    }
  });

  els.applyPresetBtn?.addEventListener('click', async () => {
    const presetId = els.presetSelect?.value;
    if (!presetId) {
      showToast(tr('toast.choosePresetFirst', 'Choose a saved preset first.'));
      return;
    }
    try {
      await postJson('./api/presets/apply', { presetId, projectDir: state.selectedProjectDir });
      showToast(tr('toast.presetApplied', 'Preset applied cleanly.'));
      await onReload?.();
    } catch (err) {
      showToast(err.message);
    }
  });

  els.deletePresetBtn?.addEventListener('click', async () => {
    const presetId = els.presetSelect?.value;
    if (!presetId) {
      showToast(tr('toast.choosePresetDelete', 'Choose a saved preset to delete.'));
      return;
    }
    try {
      await deleteJson(
        `./api/presets?id=${encodeURIComponent(presetId)}`,
        tr('toast.presetDeleteError', 'Could not delete preset.')
      );
      showToast(tr('toast.presetDeleted', 'Preset deleted.'));
      await onReload?.();
    } catch (err) {
      showToast(err.message);
    }
  });

  els.searchInput?.addEventListener('input', (e) => {
    state.query = e.target.value.trim().toLowerCase();
    onRender?.();
  });
}
