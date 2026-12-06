import { tr } from './i18n.js';

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function linesToArray(raw) {
  return String(raw || '')
    .split(/\r?\n/)
    .map((s) => s.trim())
    .filter(Boolean);
}

function arrayToLines(arr) {
  return Array.isArray(arr) ? arr.join('\n') : '';
}

function riskBadgeClass(risk) {
  if (risk === 'high') return 'badge-danger';
  if (risk === 'medium') return 'badge-warn';
  return 'badge-on';
}

function riskLabel(risk) {
  if (risk === 'high') return tr('hooks.riskHigh', 'High Risk');
  if (risk === 'medium') return tr('hooks.riskMedium', 'Medium Risk');
  return tr('hooks.riskLow', 'Low Risk');
}

/**
 * Renders and wires the Visual Permissions & Hooks Center inside the Rules & Setup tab.
 */
export async function renderPermissionsHooksView({
  containerEl,
  projectDir,
  collapsed = false,
  onCardToggle = null,
  onToast,
  onChanged,
} = {}) {
  if (!containerEl) return;

  const state = {
    scope: 'project',
    hooksScope: 'project',
    presetsOpen: true,
    hooksOpen: true,
    data: null,
  };

  async function loadData() {
    const qs = projectDir ? `?projectDir=${encodeURIComponent(projectDir)}` : '';
    const res = await fetch(`/api/permissions-hooks${qs}`);
    const payload = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(payload.error || tr('permissions.errLoad', 'Could not load permissions and hooks.'));
      }
      state.data = payload;
    }

    function renderHtml() {
      const permissions = state.data?.permissions;
      const hooks = state.data?.hooks;
      if (!permissions || !hooks) {
        return `<section class="card perm-hooks-card"><p class="helper-text">${escapeHtml(tr('permissions.loading', 'Loading Permissions & Hooks...'))}</p></section>`;
      }

      const activeScopeData = state.scope === 'global' ? permissions.global : permissions.project;
      const cfg = activeScopeData?.config || {};
      const tools = cfg.tools || { deny: [], ask: [], allow: [] };
      const net = cfg.network || { mode: 'deny-by-default', allowDomains: [], denyDomains: [] };
      const presets = Array.isArray(permissions.presets) ? permissions.presets : [];
      const events = Array.isArray(hooks.events) ? hooks.events : [];
      const grouped = hooks.grouped || {};
      const userHooksForScope =
        state.hooksScope === 'global' ? hooks.userHooks?.global || [] : hooks.userHooks?.project || [];

      const totalHooks = hooks.summary?.totalHooks || 0;
      const hookCountText =
        totalHooks === 1
          ? tr('permissions.hookCountOne', '1 Hook')
          : tr('permissions.hookCountMany', '{count} Hooks', { count: totalHooks });
      const activeScopeLabel = state.scope === 'global' ? tr('common.global', 'Global') : tr('common.thisProject', 'This Project');

      return `
        <details class="card dashboard-card perm-hooks-card" id="permissionsHooksCard" data-card-key="permissionsHooks" ${collapsed ? '' : 'open'}>
          <summary class="dashboard-summary">
            <div class="dashboard-summary-main">
              <span class="collapse-caret" aria-hidden="true"></span>
              <div>
                <h2>${escapeHtml(tr('permissions.title', 'Permissions & Hooks Center'))}</h2>
                <p class="helper-text" style="margin-top:4px;">${escapeHtml(hooks.explainer || tr('permissions.defaultExplainer', 'Rules suggest; Hooks and Deny rules enforce. Permission precedence is always Deny > Ask > Allow.'))}</p>
              </div>
            </div>
            <span class="badge badge-off">${escapeHtml(hookCountText)}</span>
          </summary>
          <div class="dashboard-card-body">
            <div class="section-header" style="margin-bottom:8px;">
              <span class="helper-text" style="margin:0;">${escapeHtml(tr('permissions.editingFor', 'Editing permissions for'))} <strong>${escapeHtml(activeScopeLabel)}</strong></span>
              <div class="segmented" role="group" aria-label="${escapeHtml(tr('permissions.scopeAria', 'Permissions scope'))}">
                <button class="segmented-btn perm-scope-btn ${state.scope === 'project' ? 'active' : ''}" data-scope="project" type="button">${escapeHtml(tr('common.thisProject', 'This Project'))}</button>
                <button class="segmented-btn perm-scope-btn ${state.scope === 'global' ? 'active' : ''}" data-scope="global" type="button">${escapeHtml(tr('common.global', 'Global'))}</button>
              </div>
            </div>

            <details class="nested-collapsible perm-presets-box" data-nested-key="permPresets" ${state.presetsOpen ? 'open' : ''}>
              <summary class="nested-collapsible-summary">
                <span class="nested-collapsible-summary-main">
                  <span class="collapse-caret" aria-hidden="true"></span>
                  <strong>${escapeHtml(tr('permissions.presetsTitle', '1-Click Permission Presets'))}</strong>
                </span>
                <span class="muted small">${escapeHtml(tr('permissions.presetsBackupNote', '{scope} (.bak backup)', { scope: activeScopeLabel }))}</span>
              </summary>
              <div class="nested-collapsible-body">
                <div class="perm-presets-row">
                  ${presets
                    .map(
                      (p) => `
                        <button
                          class="secondary-btn perm-preset-btn ${cfg.presetId === p.id ? 'active-chip' : ''}"
                          type="button"
                          data-preset-id="${escapeHtml(p.id)}"
                          data-tooltip="${escapeHtml(p.description)}"
                        >${escapeHtml(p.name)}</button>
                      `
                    )
                    .join('')}
                </div>
              </div>
            </details>

          <form id="permissionsForm" class="perm-form">
            <div class="perm-default-row">
              <label class="agents-field">
                <span class="small muted">${escapeHtml(tr('permissions.fallbackModeLabel', 'Fallback when no rule matches'))}</span>
                <select class="select-input" id="permDefaultMode">
                  <option value="deny" ${cfg.defaultMode === 'deny' ? 'selected' : ''}>${escapeHtml(tr('permissions.modeDeny', 'Deny (Block)'))}</option>
                  <option value="ask" ${cfg.defaultMode === 'ask' ? 'selected' : ''}>${escapeHtml(tr('permissions.modeAsk', 'Ask Me First'))}</option>
                  <option value="allow" ${cfg.defaultMode === 'allow' ? 'selected' : ''}>${escapeHtml(tr('permissions.modeAllow', 'Allow'))}</option>
                </select>
              </label>
              <label class="agents-field">
                <span class="small muted">${escapeHtml(tr('permissions.networkPolicyLabel', 'Network access policy'))}</span>
                <select class="select-input" id="permNetworkMode">
                  <option value="deny-by-default" ${net.mode === 'deny-by-default' ? 'selected' : ''}>${escapeHtml(tr('permissions.netDenyByDefault', 'Deny by Default (Safest)'))}</option>
                  <option value="allow-listed" ${net.mode === 'allow-listed' ? 'selected' : ''}>${escapeHtml(tr('permissions.netAllowListed', 'Allow-Listed Domains Only'))}</option>
                  <option value="ask" ${net.mode === 'ask' ? 'selected' : ''}>${escapeHtml(tr('permissions.netAsk', 'Ask Before Connecting'))}</option>
                </select>
              </label>
            </div>

            <div class="perm-grid">
              <label class="agents-field">
                <span class="small"><strong>${escapeHtml(tr('permissions.denyTitle', '1. Deny'))}</strong> <span class="muted">${escapeHtml(tr('permissions.denyHint', '(Always blocked first)'))}</span></span>
                <textarea class="text-input perm-textarea" id="permDenyInput" rows="4" placeholder="rm -rf&#10;git push --force&#10;read:.env">${escapeHtml(arrayToLines(tools.deny))}</textarea>
              </label>
              <label class="agents-field">
                <span class="small"><strong>${escapeHtml(tr('permissions.askTitle', '2. Ask'))}</strong> <span class="muted">${escapeHtml(tr('permissions.askHint', '(Prompts before running)'))}</span></span>
                <textarea class="text-input perm-textarea" id="permAskInput" rows="4" placeholder="bash:*&#10;write:*">${escapeHtml(arrayToLines(tools.ask))}</textarea>
              </label>
              <label class="agents-field">
                <span class="small"><strong>${escapeHtml(tr('permissions.allowTitle', '3. Allow'))}</strong> <span class="muted">${escapeHtml(tr('permissions.allowHint', '(Allowed automatically)'))}</span></span>
                <textarea class="text-input perm-textarea" id="permAllowInput" rows="4" placeholder="read:*&#10;search:*">${escapeHtml(arrayToLines(tools.allow))}</textarea>
              </label>
            </div>

            <div class="perm-default-row">
              <label class="agents-field">
                <span class="small muted">${escapeHtml(tr('permissions.allowDomainsLabel', 'Allowed domains (one per line)'))}</span>
                <textarea class="text-input perm-textarea" id="permAllowDomains" rows="2" placeholder="github.com&#10;registry.npmjs.org">${escapeHtml(arrayToLines(net.allowDomains))}</textarea>
              </label>
              <label class="agents-field">
                <span class="small muted">${escapeHtml(tr('permissions.denyDomainsLabel', 'Blocked domains (one per line)'))}</span>
                <textarea class="text-input perm-textarea" id="permDenyDomains" rows="2" placeholder="*">${escapeHtml(arrayToLines(net.denyDomains))}</textarea>
              </label>
            </div>

            <div class="agents-sync-actions">
              <button class="primary-btn mini-btn" type="submit" id="savePermissionsBtn">${escapeHtml(state.scope === 'global' ? tr('permissions.saveGlobalBtn', 'Save Global Permissions (.bak)') : tr('permissions.saveProjectBtn', 'Save Project Permissions (.bak)'))}</button>
              <span class="muted small">${escapeHtml(tr('permissions.savesSafelyPrefix', 'Saves safely to'))} <code>${escapeHtml(activeScopeData?.path || '')}</code></span>
            </div>
          </form>

          <details class="nested-collapsible hooks-viewer-section" data-nested-key="hooksViewer" ${state.hooksOpen ? 'open' : ''}>
            <summary class="nested-collapsible-summary">
              <span class="nested-collapsible-summary-main">
                <span class="collapse-caret" aria-hidden="true"></span>
                <h3 style="margin:0;">${escapeHtml(tr('hooks.viewerTitle', 'Hooks Viewer ({count})', { count: totalHooks }))}</h3>
              </span>
              <span class="muted small">${escapeHtml(state.hooksScope === 'global' ? tr('hooks.scopeGlobal', 'Global Hooks') : tr('hooks.scopeProject', 'Project Hooks'))}</span>
            </summary>
            <div class="nested-collapsible-body">
              <div class="section-header">
                <p class="helper-text" style="margin:0;">${escapeHtml(tr('hooks.helperDesc', 'Hooks run automatically around Antigravity events. Plugin hooks are read-only; turn the plugin on or off to change them.'))}</p>
                <div class="segmented" role="group" aria-label="${escapeHtml(tr('hooks.scopeAria', 'Edit hooks scope'))}">
                  <button class="segmented-btn hooks-scope-btn ${state.hooksScope === 'project' ? 'active' : ''}" data-scope="project" type="button">${escapeHtml(tr('hooks.scopeProject', 'Project Hooks'))}</button>
                  <button class="segmented-btn hooks-scope-btn ${state.hooksScope === 'global' ? 'active' : ''}" data-scope="global" type="button">${escapeHtml(tr('hooks.scopeGlobal', 'Global Hooks'))}</button>
                </div>
              </div>

            <div class="hooks-events-list">
              ${events
                .map((ev) => {
                  const items = grouped[ev] || [];
                  const note = hooks.eventNotes?.[ev] || '';
                  return `
                    <details class="hook-event-group" ${items.length > 0 ? 'open' : ''}>
                      <summary class="hook-event-summary">
                        <span><strong>${escapeHtml(ev)}</strong> <span class="muted small">— ${escapeHtml(note)}</span></span>
                        <span class="badge ${items.length > 0 ? 'badge-accent' : 'badge-off'}">${items.length}</span>
                      </summary>
                      <div class="hook-event-body">
                        ${
                          items.length === 0
                            ? `<p class="muted small" style="margin:0;">${escapeHtml(tr('hooks.noneForEvent', 'No hooks configured for this event.'))}</p>`
                            : items
                                .map((h) => {
                                  const editableIdx =
                                    !h.readOnly && h.scope === state.hooksScope
                                      ? userHooksForScope.findIndex(
                                          (u) => u.event === h.event && u.command === h.command && u.matcher === h.matcher
                                        )
                                      : -1;
                                  const scopeBadgeText =
                                    h.scope === 'plugin'
                                      ? tr('hooks.pluginReadOnly', 'Plugin: {id} (Read-Only)', { id: h.pluginId || 'bundled' })
                                      : h.scope === 'global'
                                        ? tr('common.global', 'Global')
                                        : tr('common.project', 'Project');
                                  return `
                                    <div class="hook-row">
                                      <div class="hook-row-top">
                                        <div class="hook-badges">
                                          <span class="badge ${riskBadgeClass(h.risk)}" data-tooltip="${escapeHtml(h.riskReason || '')}">${escapeHtml(riskLabel(h.risk))}</span>
                                          <span class="badge badge-off">${escapeHtml(scopeBadgeText)}</span>
                                          <span class="badge badge-off">${escapeHtml(tr('hooks.matcherLabel', 'Matcher: {matcher}', { matcher: h.matcher || '*' }))}</span>
                                        </div>
                                        ${
                                          editableIdx >= 0
                                            ? `<button class="secondary-btn mini-btn delete-user-hook-btn" type="button" data-hook-idx="${editableIdx}">${escapeHtml(tr('common.remove', 'Remove'))}</button>`
                                            : ''
                                        }
                                    </div>
                                    <code class="hook-cmd">${escapeHtml(h.command)}</code>
                                    ${h.description ? `<p class="muted small" style="margin:4px 0 0;">${escapeHtml(h.description)}</p>` : ''}
                                  </div>
                                `;
                              })
                              .join('')
                      }
                    </div>
                  </details>
                `;
              })
              .join('')}
          </div>

          <form id="addUserHookForm" class="agents-custom-form">
            <strong class="small">${escapeHtml(state.hooksScope === 'global' ? tr('hooks.addGlobalTitle', 'Add Global Hook') : tr('hooks.addProjectTitle', 'Add Project Hook'))}</strong>
            <div class="agents-custom-grid">
              <label class="agents-field">
                <span class="small muted">${escapeHtml(tr('hooks.eventLabel', 'Event'))}</span>
                <select class="select-input" id="newHookEvent">
                  ${events.map((ev) => `<option value="${escapeHtml(ev)}">${escapeHtml(ev)}</option>`).join('')}
                </select>
              </label>
              <label class="agents-field">
                <span class="small muted">${escapeHtml(tr('hooks.matcherInputLabel', 'Matcher (optional)'))}</span>
                <input class="text-input" id="newHookMatcher" type="text" value="*" placeholder="${escapeHtml(tr('hooks.matcherPlaceholder', '* or Bash'))}" />
              </label>
              <label class="agents-field">
                <span class="small muted">${escapeHtml(tr('hooks.commandLabel', 'Command'))}</span>
                <input class="text-input" id="newHookCommand" type="text" placeholder="npm test" required />
              </label>
              <label class="agents-field">
                <span class="small muted">${escapeHtml(tr('hooks.descLabel', 'Plain-English note'))}</span>
                <input class="text-input" id="newHookDesc" type="text" placeholder="${escapeHtml(tr('hooks.descPlaceholder', 'Runs unit tests after edits'))}" />
              </label>
            </div>
            <div class="agents-sync-actions">
              <button class="secondary-btn mini-btn" type="submit">${escapeHtml(tr('hooks.addBtn', 'Add Hook (.bak)'))}</button>
            </div>
          </form>
          </div>
        </details>
        </div>
      </details>
    `;
  }

  function wireHandlers() {
    const outerDetails = containerEl.querySelector('#permissionsHooksCard');
    outerDetails?.addEventListener('toggle', () => {
      onCardToggle?.('permissionsHooks', !outerDetails.open);
    });
    const presetsDetails = containerEl.querySelector('details[data-nested-key="permPresets"]');
    presetsDetails?.addEventListener('toggle', () => {
      state.presetsOpen = presetsDetails.open;
    });
    const hooksDetails = containerEl.querySelector('details[data-nested-key="hooksViewer"]');
    hooksDetails?.addEventListener('toggle', () => {
      state.hooksOpen = hooksDetails.open;
    });
    containerEl.querySelectorAll('.perm-scope-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.scope = btn.dataset.scope === 'global' ? 'global' : 'project';
        paint();
      });
    });

    containerEl.querySelectorAll('.hooks-scope-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        state.hooksScope = btn.dataset.scope === 'global' ? 'global' : 'project';
        paint();
      });
    });

    containerEl.querySelectorAll('.perm-preset-btn').forEach((btn) => {
      btn.addEventListener('click', async () => {
        btn.disabled = true;
        try {
          const res = await fetch('/api/permissions/preset', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
              scope: state.scope,
              presetId: btn.dataset.presetId,
              projectDir,
            }),
          });
          const out = await res.json().catch(() => ({}));
          if (!res.ok) throw new Error(out.error || tr('permissions.errApplyPreset', 'Could not apply permission preset.'));
          onToast?.(out.message || tr('permissions.toastPresetApplied', 'Preset applied.'));
          await loadData();
          paint();
          onChanged?.();
        } catch (err) {
          btn.disabled = false;
          onToast?.(err.message);
        }
      });
    });

    containerEl.querySelector('#permissionsForm')?.addEventListener('submit', async (ev) => {
      ev.preventDefault();
      const saveBtn = containerEl.querySelector('#savePermissionsBtn');
      if (saveBtn) saveBtn.disabled = true;
      try {
        const config = {
          defaultMode: containerEl.querySelector('#permDefaultMode')?.value || 'ask',
          tools: {
            deny: linesToArray(containerEl.querySelector('#permDenyInput')?.value),
            ask: linesToArray(containerEl.querySelector('#permAskInput')?.value),
            allow: linesToArray(containerEl.querySelector('#permAllowInput')?.value),
          },
          network: {
            mode: containerEl.querySelector('#permNetworkMode')?.value || 'deny-by-default',
            allowDomains: linesToArray(containerEl.querySelector('#permAllowDomains')?.value),
            denyDomains: linesToArray(containerEl.querySelector('#permDenyDomains')?.value),
          },
        };
        const res = await fetch('/api/permissions/save', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ scope: state.scope, config, projectDir }),
        });
        const out = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(out.error || tr('permissions.errSave', 'Could not save permissions.'));
        onToast?.(out.message || tr('permissions.toastSaved', 'Permissions saved.'));
        await loadData();
        paint();
        onChanged?.();
      } catch (err) {
        onToast?.(err.message);
      } finally {
        if (saveBtn) saveBtn.disabled = false;
      }
    });

    const saveHooksList = async (nextHooks) => {
      const res = await fetch('/api/hooks/save', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          scope: state.hooksScope,
          hooks: nextHooks,
          projectDir,
        }),
      });
      const out = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(out.error || tr('hooks.errSave', 'Could not save hooks.'));
      onToast?.(out.message || tr('hooks.toastSaved', 'Hooks saved.'));
      await loadData();
      paint();
      onChanged?.();
    };

    containerEl.querySelector('#addUserHookForm')?.addEventListener('submit', async (ev) => {
      ev.preventDefault();
      const current =
        state.hooksScope === 'global'
          ? state.data?.hooks?.userHooks?.global || []
          : state.data?.hooks?.userHooks?.project || [];
      const next = [
        ...current.map(({ event, matcher, command, description, enabled }) => ({
          event,
          matcher,
          command,
          description,
          enabled,
        })),
        {
          event: containerEl.querySelector('#newHookEvent')?.value || 'PreToolUse',
          matcher: containerEl.querySelector('#newHookMatcher')?.value || '*',
          command: containerEl.querySelector('#newHookCommand')?.value || '',
          description: containerEl.querySelector('#newHookDesc')?.value || '',
          enabled: true,
        },
      ];
      try {
        await saveHooksList(next);
      } catch (err) {
        onToast?.(err.message);
      }
    });

    containerEl.querySelectorAll('.delete-user-hook-btn').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const idx = Number(btn.dataset.hookIdx);
        const current =
          state.hooksScope === 'global'
            ? state.data?.hooks?.userHooks?.global || []
            : state.data?.hooks?.userHooks?.project || [];
        const next = current
          .filter((_, i) => i !== idx)
          .map(({ event, matcher, command, description, enabled }) => ({
            event,
            matcher,
            command,
            description,
            enabled,
          }));
        try {
          await saveHooksList(next);
        } catch (err) {
          onToast?.(err.message);
        }
      });
    });
  }

  function paint() {
    const scrollY = typeof window !== 'undefined' ? window.scrollY || 0 : 0;
    containerEl.innerHTML = renderHtml();
    wireHandlers();
    if (typeof window !== 'undefined' && typeof window.scrollTo === 'function' && scrollY > 0) {
      window.scrollTo(0, scrollY);
    }
  }

  try {
    await loadData();
    paint();
  } catch (err) {
    containerEl.innerHTML = `<section class="card"><div class="empty-state"><strong>${escapeHtml(tr('permissions.errLoadTitle', 'Could not load Permissions & Hooks'))}</strong>${escapeHtml(err.message)}</div></section>`;
  }
}
