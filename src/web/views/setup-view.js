import { els, state } from '../core/state.js';
import { persistCollapsedCard } from '../core/api.js';
import { escapeHtml, showToast, tr } from '../core/ui-utils.js';
import { renderPermissionsHooksView } from '../components/permissions-hooks-view.js';
import { renderRuleEditor } from '../components/rule-editor.js';
import { renderProjectSetupHub } from '../components/project-setup.js';

export function renderSetupView({
  isAdvanced,
  onReload,
  onRender,
  onLoadProjectRecommendations,
  onDone,
}) {
  const { activePaths, preferences } = state.scan;
  const collapsedCards = preferences?.collapsedCards || {};
  const activeSubtab = isAdvanced && state.setupSubtab === 'permissions' ? 'permissions' : 'rules';
  const subnavHtml = isAdvanced
    ? `<div class="setup-subnav" role="tablist" aria-label="${escapeHtml(tr('setup.subnavAria', 'Setup sections'))}">
         <button class="filter-pill setup-subtab-btn ${activeSubtab === 'rules' ? 'active' : ''}" data-setup-tab="rules" type="button" role="tab" aria-selected="${activeSubtab === 'rules' ? 'true' : 'false'}">${escapeHtml(tr('setup.tabRules', 'Rules & .md'))}</button>
         <button class="filter-pill setup-subtab-btn ${activeSubtab === 'permissions' ? 'active' : ''}" data-setup-tab="permissions" type="button" role="tab" aria-selected="${activeSubtab === 'permissions' ? 'true' : 'false'}">${escapeHtml(tr('setup.tabPermissions', 'Permissions & Hooks'))}</button>
       </div>`
    : '';

  const bindSubtabs = () => {
    els.contentArea.querySelectorAll('.setup-subtab-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.setupSubtab = btn.dataset.setupTab || 'rules';
        onRender?.({ preserveScroll: false });
      });
    });
  };

  if (activeSubtab === 'permissions') {
    els.contentArea.innerHTML = `${subnavHtml}<div id="permissionsHooksHost"></div>`;
    bindSubtabs();
    renderPermissionsHooksView({
      containerEl: document.getElementById('permissionsHooksHost'),
      projectDir: activePaths.activeProjectDir,
      collapsed: Boolean(collapsedCards.permissionsHooks),
      onCardToggle: (key, collapsed) => persistCollapsedCard(key, collapsed, state.scan),
      onToast: showToast,
      onChanged: () => onReload?.(),
    }).finally(() => onDone?.());
    return;
  }

  els.contentArea.innerHTML = `${subnavHtml}<div id="ruleEditorHost"></div><div id="projectSetupHost"></div>`;
  bindSubtabs();
  renderRuleEditor({
    containerEl: document.getElementById('ruleEditorHost'),
    scan: state.scan,
    projectDir: activePaths.activeProjectDir,
    initialRulePath: state.selectedRulePath,
    collapsed: Boolean(collapsedCards.ruleEditor),
    onCardToggle: (key, collapsed) => persistCollapsedCard(key, collapsed, state.scan),
    onSaved: (savedPath) => {
      state.selectedRulePath = savedPath || '';
      onReload?.();
    },
    onToast: showToast,
  });
  renderProjectSetupHub({
    containerEl: document.getElementById('projectSetupHost'),
    askAiPopoverEl: els.askAiPopover,
    projectDir: activePaths.activeProjectDir,
    collapsedCards,
    onCardToggle: (key, collapsed) => persistCollapsedCard(key, collapsed, state.scan),
    onCreated: () => onReload?.(),
    onProjectTypeChange: async (nextType) => {
      if (state.scan?.preferences) {
        const nextMap = { ...(state.scan.preferences.projectTypeByProject || {}) };
        if (!nextType || nextType === 'auto') delete nextMap[activePaths.activeProjectDir];
        else nextMap[activePaths.activeProjectDir] = nextType;
        state.scan.preferences.projectTypeByProject = nextMap;
      }
      await onLoadProjectRecommendations?.(activePaths.activeProjectDir, nextType);
    },
    onToast: showToast,
  }).finally(() => onDone?.());
}
