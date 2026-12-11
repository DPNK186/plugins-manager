import { els, state } from '../core/state.js';
import { escapeHtml, tr } from '../core/ui-utils.js';
import {
  loadCrossProjectCatalog,
  renderCrossProjectDrawerHtml,
  wireCrossProjectHandlers,
} from '../components/cross-project-panel.js';
import {
  loadActivityHistory,
  renderHistoryDrawerHtml,
  wireHistoryHandlers,
} from '../components/history-panel.js';
import { sortPluginsActiveFirst } from '../components/manage-search.js';
import {
  matchesItemFilters,
  matchesManageItem,
  renderRulesSection,
  renderSubagentsSection,
} from './manage-card-helpers.js';
import {
  renderPluginCard,
  renderPluginsSection,
  renderSkillCard,
  renderSkillsSection,
} from './manage-cards.js';
import {
  renderBrowseOtherResults,
  renderHiddenItemsDrawer,
} from './manage-controls.js';
import { wireManageHandlers } from './manage-handlers.js';

function renderGroupedManageSections({
  plugins,
  globalSkills,
  projectSkills,
  globalRules,
  projectRules,
  ctx,
  isAdvanced = false,
}) {
  const includePlugins = state.filterType === 'all' || state.filterType === 'plugins';
  const includeSkills = state.filterType === 'all' || state.filterType === 'skills';
  const includeRules = state.filterType === 'all' || state.filterType === 'rules';

  const scopedPlugins = plugins.filter((p) =>
    state.scope === 'global' ? p.scope !== 'project' : state.scope === 'project' ? p.scope === 'project' : true
  );
  const scopedSkills = [
    ...(state.scope === 'all' || state.scope === 'global' ? globalSkills.map((s) => ({ item: s, scope: 'global' })) : []),
    ...(state.scope === 'all' || state.scope === 'project' ? projectSkills.map((s) => ({ item: s, scope: 'project' })) : []),
  ];

  const entries = [];
  const hideProjectDupes = Boolean(ctx.hideInstalledInProject);
  if (includePlugins) {
    for (const p of sortPluginsActiveFirst(scopedPlugins)) {
      if (hideProjectDupes && p.scope !== 'project' && ctx.projectPluginIds?.has(p.id)) continue;
      if (matchesItemFilters(p) && matchesManageItem(p)) {
        entries.push({
          groupLabel:
            state.groupBy === 'publisher'
              ? p.publisherTier?.label || tr('server.tier.local', 'Local Custom')
              : p.functionGroup?.label || tr('server.group.general', 'General'),
          html: renderPluginCard(p, { ...ctx, isAdvanced }),
        });
      }
    }
  }
  if (includeSkills) {
    for (const { item: s, scope } of scopedSkills) {
      if (hideProjectDupes && scope === 'global' && ctx.projectSkillIds?.has(s.id)) continue;
      if (matchesItemFilters(s) && matchesManageItem(s)) {
        entries.push({
          groupLabel:
            state.groupBy === 'publisher'
              ? s.publisherTier?.label || tr('server.tier.local', 'Local Custom')
              : s.functionGroup?.label || tr('server.group.general', 'General'),
          html: renderSkillCard(s, scope, { ...ctx, isAdvanced }),
        });
      }
    }
  }

  const buckets = new Map();
  for (const entry of entries) {
    if (!buckets.has(entry.groupLabel)) buckets.set(entry.groupLabel, []);
    buckets.get(entry.groupLabel).push(entry.html);
  }

  const sections = [];
  for (const [label, cards] of buckets.entries()) {
    const countLabel =
      cards.length === 1
        ? tr('manage.itemCountOne', '1 item')
        : tr('manage.itemCountMany', '{count} items', { count: cards.length });
    sections.push(`
      <section>
        <div class="section-header">
          <h2>${escapeHtml(label)}</h2>
          <span class="section-count">${escapeHtml(countLabel)}</span>
        </div>
        <div class="cards-grid">${cards.join('')}</div>
      </section>
    `);
  }

  if (includeRules && state.filterGroup === 'all' && state.filterTier === 'all') {
    if (state.scope === 'all' || state.scope === 'global') {
      sections.push(
        renderRulesSection(
          tr('manage.sectionGlobalRules', 'Global Rules'),
          globalRules,
          tr('manage.emptyGlobalRules', 'You have no global rules yet—rules added here apply to every project automatically.')
        )
      );
    }
    if (state.scope === 'all' || state.scope === 'project') {
      sections.push(
        renderRulesSection(
          tr('manage.sectionProjectRules', 'This Project’s Rules'),
          projectRules,
          tr('manage.emptyProjectRules', 'No GEMINI.md or .agents/rules/*.md files found in this project.')
        )
      );
    }
  }

  if (sections.length === 0) {
    sections.push(
      `<div class="empty-state"><strong>${escapeHtml(tr('manage.emptyFiltersTitle', 'No items match these filters'))}</strong>${escapeHtml(tr('manage.emptyFiltersBody', 'Try resetting Type, Group, or Source filters above.'))}</div>`
    );
  }
  return sections;
}

export function renderManageView({
  isAdvanced,
  renderMcpHtml,
  wireMcpHandlers,
  onReload,
  onRender,
  onSwitchView,
  onRefreshTrash,
}) {
  const {
    activePaths,
    plugins,
    globalSkills,
    projectSkills,
    globalRules,
    projectRules,
    preferences,
  } = state.scan;

  const hiddenSet = new Set(state.scan.hiddenKeys || []);
  const hiddenItems = [];
  const collectVisible = (list, kindLabel) =>
    list.filter((item) => {
      if (item.watchKey && hiddenSet.has(item.watchKey)) {
        hiddenItems.push({ watchKey: item.watchKey, name: item.name, kindLabel });
        return false;
      }
      return true;
    });

  const visiblePlugins = collectVisible(plugins, tr('manage.kindPlugin', 'Plugin'));
  const visibleGlobalSkills = collectVisible(globalSkills, tr('manage.kindGlobalSkill', 'Global Skill'));
  const visibleProjectSkills = collectVisible(projectSkills, tr('manage.kindProjectSkill', 'Project Skill'));

  const globalPlugins = visiblePlugins.filter((p) => p.scope !== 'project');
  const projectPlugins = visiblePlugins.filter((p) => p.scope === 'project');
  const projectSkillIds = new Set(projectSkills.map((s) => s.id));
  const projectPluginIds = new Set(plugins.filter((p) => p.scope === 'project').map((p) => p.id));
  const ctx = {
    projectSkillIds,
    projectPluginIds,
    globalSkillIds: new Set(globalSkills.map((s) => s.id)),
    hideInstalledInProject: state.scope === 'global' && Boolean(state.hideInstalledInProject),
    isAdvanced,
  };

  renderBrowseOtherResults(ctx, { onReload });
  renderHiddenItemsDrawer(hiddenItems, { onReload });

  const globalMcpCount = (state.scan.globalMcpServers || []).length;
  const projectMcpCount = (state.scan.projectMcpServers || []).length;
  const pluginMcpCount = plugins.reduce((acc, p) => acc + (p.mcpServers?.length || 0), 0);
  const totalMcpCount = globalMcpCount + projectMcpCount + pluginMcpCount;

  const projectCountTotal =
    projectPlugins.length + visibleProjectSkills.length + projectRules.length + projectMcpCount;
  const globalCountTotal =
    globalPlugins.length + visibleGlobalSkills.length + globalRules.length + globalMcpCount + pluginMcpCount;
  const allCountTotal = projectCountTotal + globalCountTotal;

  els.scopeTabs.forEach((tab) => {
    const sc = tab.dataset.scope;
    if (sc === 'all') tab.textContent = tr('manage.scopeAllCount', 'All ({count})', { count: allCountTotal });
    else if (sc === 'project') {
      tab.textContent = tr('manage.scopeProjectCount', 'This Project ({count})', { count: projectCountTotal });
    } else if (sc === 'global') {
      tab.textContent = tr('manage.scopeGlobalCount', 'Global ({count})', { count: globalCountTotal });
    }
  });

  const handlerOpts = {
    onReload,
    onRender,
    onSwitchView,
    onRefreshTrash,
    wireMcpHandlers,
  };

  if (state.filterType === 'mcp') {
    els.contentArea.innerHTML = renderMcpHtml({
      scan: state.scan,
      projectDir: activePaths.activeProjectDir,
      openToolDrawers: state.openMcpTools,
      addFormOpen: state.mcpAddFormOpen,
      addDraft: state.mcpAddDraft,
    });
    wireManageHandlers(handlerOpts);
    return;
  }

  const sections = [];
  if (state.scope === 'global') {
    const installedInProjectCount =
      globalPlugins.filter((p) => projectPluginIds.has(p.id)).length +
      visibleGlobalSkills.filter((s) => projectSkillIds.has(s.id)).length;
    const hideLabel =
      installedInProjectCount > 0
        ? tr('manage.hideInstalledInProjectCount', 'Hide Installed in Project ({count})', {
            count: installedInProjectCount,
          })
        : tr('manage.hideInstalledInProject', 'Hide Installed in Project');
    sections.push(`
      <div class="global-filter-strip">
        <label class="filter-pill global-hide-installed-pill ${state.hideInstalledInProject ? 'active' : ''}" data-tooltip="${escapeHtml(tr('manage.hideInstalledInProjectTooltip', 'Hide Global plugins and skills that are already installed in your active project.'))}">
          <input type="checkbox" class="inline-hide-installed-toggle" ${state.hideInstalledInProject ? 'checked' : ''} />
          <span>${escapeHtml(hideLabel)}</span>
        </label>
      </div>
    `);
  }
  const includeSubagents = isAdvanced && (state.filterType === 'all' || state.filterType === 'subagents');
  const scopedAgents = isAdvanced
    ? [
        ...(state.scope === 'all' || state.scope === 'global'
          ? (state.scan.globalAgents || []).map((a) => ({ ...a, scope: 'global' }))
          : []),
        ...(state.scope === 'all' || state.scope === 'project'
          ? (state.scan.projectAgents || []).map((a) => ({ ...a, scope: 'project' }))
          : []),
        ...plugins
          .filter((p) =>
            state.scope === 'global' ? p.scope !== 'project' : state.scope === 'project' ? p.scope === 'project' : true
          )
          .flatMap((p) =>
            (p.subagents || []).map((a) => ({
              ...a,
              pluginName: p.name,
              scope: p.scope || 'global',
              readOnly: true,
            }))
          ),
      ]
    : [];

  if (state.groupBy !== 'location') {
    sections.push(
      ...renderGroupedManageSections({
        plugins: visiblePlugins,
        globalSkills: visibleGlobalSkills,
        projectSkills: visibleProjectSkills,
        globalRules,
        projectRules,
        ctx,
        isAdvanced,
      })
    );
    if (includeSubagents && scopedAgents.length > 0) {
      sections.push(renderSubagentsSection(scopedAgents, { isAdvanced }));
    }
  } else {
    const includePlugins = state.filterType === 'all' || state.filterType === 'plugins';
    const includeSkills = state.filterType === 'all' || state.filterType === 'skills';
    const includeRules =
      (state.filterType === 'all' || state.filterType === 'rules') &&
      state.filterGroup === 'all' &&
      state.filterTier === 'all';

    const projSections = [];
    if (state.scope === 'all' || state.scope === 'project') {
      if (includePlugins && (projectPlugins.length > 0 || (state.scope === 'project' && state.filterType === 'plugins'))) {
        projSections.push(
          renderPluginsSection(projectPlugins, tr('manage.sectionProjectPlugins', 'This Project’s Plugins'), ctx)
        );
      }
      if (includeSkills) {
        projSections.push(
          renderSkillsSection(
            tr('manage.sectionProjectSkills', 'This Project’s Skills'),
            'project',
            visibleProjectSkills,
            tr('manage.emptyProjectSkills', 'Click Install above or drag a Global skill here to keep it only in this project.'),
            ctx
          )
        );
      }
      if (includeRules && projectRules.length > 0) {
        projSections.push(
          renderRulesSection(
            tr('manage.sectionProjectRules', 'This Project’s Rules'),
            projectRules,
            tr('manage.emptyProjectRules', 'No GEMINI.md or .agents/rules/*.md files found in this project.')
          )
        );
      }
    }

    const globalSections = [];
    if (state.scope === 'all' || state.scope === 'global') {
      if (includePlugins) {
        globalSections.push(
          renderPluginsSection(globalPlugins, tr('manage.sectionGlobalPlugins', 'Installed Plugins (Global)'), ctx)
        );
      }
      if (includeSkills) {
        globalSections.push(
          renderSkillsSection(
            tr('manage.sectionGlobalSkills', 'Standalone Global Skills'),
            'global',
            visibleGlobalSkills,
            tr('manage.emptyGlobalSkills', 'Click Install above to add your first global skill from a folder, .zip, or URL.'),
            ctx
          )
        );
      }
      if (includeRules && globalRules.length > 0) {
        globalSections.push(
          renderRulesSection(
            tr('manage.sectionGlobalRules', 'Global Rules'),
            globalRules,
            tr('manage.emptyGlobalRules', 'You have no global rules yet—rules added here apply to every project automatically.')
          )
        );
      }
    }

    if (projSections.length > 0) {
      if (state.scope === 'all') {
        sections.push(`<div class="scope-divider"><span>${escapeHtml(tr('manage.dividerProject', 'This Project Only'))}</span></div>`);
      }
      sections.push(...projSections);
    }
    if (globalSections.length > 0) {
      if (state.scope === 'all') {
        sections.push(`<div class="scope-divider"><span>${escapeHtml(tr('manage.dividerGlobal', 'Global Customizations'))}</span></div>`);
      }
      sections.push(...globalSections);
    }

    if (includeSubagents && (state.filterType === 'subagents' || scopedAgents.length > 0)) {
      sections.push(renderSubagentsSection(scopedAgents, { isAdvanced }));
    }

    if (
      state.filterType === 'all' &&
      (totalMcpCount > 0 || isAdvanced) &&
      state.filterGroup === 'all' &&
      state.filterTier === 'all'
    ) {
      const mcpOpen = preferences?.collapsedCards?.manageMcp === false;
      const serverCountText =
        totalMcpCount === 1
          ? tr('manage.serverCountOne', '1 server')
          : tr('manage.serverCountMany', '{count} servers', { count: totalMcpCount });
      sections.push(`
        <details class="card dashboard-card mcp-manage-drawer" data-card-key="manageMcp" ${mcpOpen ? 'open' : ''}>
          <summary class="dashboard-summary">
            <div class="dashboard-summary-main">
              <span class="collapse-caret" aria-hidden="true"></span>
              <div>
                <h2>${escapeHtml(tr('manage.mcpDrawerTitle', 'MCP Servers ({count})', { count: totalMcpCount }))}</h2>
                <p class="helper-text">${escapeHtml(tr('manage.mcpDrawerHelper', 'Turn MCP servers or individual tools On/Off without leaving Manage.'))}</p>
              </div>
            </div>
            <span class="badge badge-off">${escapeHtml(serverCountText)}</span>
          </summary>
          <div class="dashboard-card-body">
            ${renderMcpHtml({
              scan: state.scan,
              projectDir: activePaths.activeProjectDir,
              openToolDrawers: state.openMcpTools,
              addFormOpen: state.mcpAddFormOpen,
              addDraft: state.mcpAddDraft,
            })}
          </div>
        </details>
      `);
    }

    if (projSections.length === 0 && globalSections.length === 0 && (!includeSubagents || scopedAgents.length === 0)) {
      sections.push(
        state.filterType === 'rules'
          ? `<div class="empty-state"><strong>${escapeHtml(tr('manage.emptyRulesFiltersTitle', 'No rules match Function Group or Source filters'))}</strong>${escapeHtml(tr('manage.emptyRulesFiltersBody', 'Switch Type back to All, Plugins, or Skills—or set Group and Source filters to All.'))}</div>`
          : `<div class="empty-state"><strong>${escapeHtml(tr('manage.emptyFiltersTitle', 'No items match these filters'))}</strong>${escapeHtml(tr('manage.emptyFiltersBody', 'Try resetting Type, Group, or Source filters above.'))}</div>`
      );
    }
  }

  if (state.filterType === 'all' || state.filterType === 'skills' || state.filterType === 'plugins') {
    sections.push(
      renderCrossProjectDrawerHtml({
        preferences,
        activeProjectDir: activePaths.activeProjectDir,
      })
    );
    sections.push(
      renderHistoryDrawerHtml({
        preferences,
        activeProjectDir: activePaths.activeProjectDir,
      })
    );
  }

  els.contentArea.innerHTML = sections.join('');
  wireManageHandlers(handlerOpts);
  wireCrossProjectHandlers(els.contentArea, {
    activeProjectDir: activePaths.activeProjectDir,
    onReload,
    onRerender: () => renderManageView(handlerOpts),
  });
  wireHistoryHandlers(els.contentArea, {
    activeProjectDir: activePaths.activeProjectDir,
    onReload,
    onRerender: () => renderManageView(handlerOpts),
  });

  if (state.crossProjectCatalogKey !== (activePaths.activeProjectDir || '') && !state.crossProjectLoading) {
    loadCrossProjectCatalog(activePaths.activeProjectDir).then(() => {
      if (state.view === 'manage') renderManageView(handlerOpts);
    });
  }
  if (!state.activityHistory && !state.activityHistoryLoading) {
    loadActivityHistory().then(() => {
      if (state.view === 'manage') renderManageView(handlerOpts);
    });
  }
}
