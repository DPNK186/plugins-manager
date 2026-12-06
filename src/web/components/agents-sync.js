import { tr } from './i18n.js';

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function getAgentById(agentsData, agentId) {
  return (agentsData?.detected || []).find((a) => a.id === agentId) || null;
}

function pickDefaultTargetAgent(detected = [], preferredId = '') {
  if (preferredId && detected.some((a) => a.id === preferredId)) return preferredId;
  const nonAntigravity = detected.find((a) => a.id !== 'antigravity');
  return (nonAntigravity || detected[0] || {}).id || '';
}

function pickValidScope(agent, preferredScope = 'global') {
  if (!agent) return preferredScope === 'project' ? 'project' : 'global';
  const scopes = agent.availableScopes || [];
  if (scopes.includes(preferredScope)) return preferredScope;
  return scopes[0] || 'global';
}

/**
 * Renders the collapsible Detected AI Agents panel with 1-click skill sync and custom path form.
 */
export function renderDetectedAgentsPanel({
  agentsData,
  skills = [],
  panelOpen = false,
  addFormOpen = false,
  syncDraft = null,
  overwritePrompt = null,
} = {}) {
  if (!agentsData) return '';

  const detected = Array.isArray(agentsData.detected) ? agentsData.detected : [];
  const detectedCount = Number(agentsData.detectedCount ?? detected.length);
  const totalSupported = Number(agentsData.totalSupported ?? detectedCount);

  const selectedSkill =
    skills.find((s) => s.path && s.path === syncDraft?.sourcePath) || skills[0] || null;
  const selectedAgentId = pickDefaultTargetAgent(detected, syncDraft?.targetAgentId);
  const selectedAgent = getAgentById(agentsData, selectedAgentId);
  const selectedScope = pickValidScope(selectedAgent, syncDraft?.targetScope || 'global');

  const hasGlobalScope = !selectedAgent || (selectedAgent.availableScopes || []).includes('global');
  const hasProjectScope = !selectedAgent || (selectedAgent.availableScopes || []).includes('project');

  return `
    <details class="agents-panel" id="detectedAgentsPanel" ${panelOpen ? 'open' : ''}>
      <summary class="agents-panel-summary">
        <span class="agents-summary-left">
          <strong>${escapeHtml(tr('agents.title', 'Detected AI Agents ({count})', { count: detectedCount }))}</strong>
          <span class="muted small">${escapeHtml(tr('agents.subtitle', 'Cross-agent skill sync'))}</span>
        </span>
        <span class="badge badge-off">${escapeHtml(tr('agents.supportedCount', '{count} supported', { count: totalSupported }))}</span>
      </summary>
      <div class="agents-panel-body">
        <p class="muted small agents-helper">
          ${escapeHtml(tr('agents.helper', 'Only AI coding tools detected on your computer are shown here so your workspace stays uncluttered.'))}
        </p>

        ${
          detected.length === 0
            ? `<div class="empty-state"><strong>${escapeHtml(tr('agents.emptyTitle', 'No AI coding agent folders found yet'))}</strong>${escapeHtml(tr('agents.emptyBody', 'Add a custom agent folder below to sync skills anywhere on your computer.'))}</div>`
            : `
              <div class="agents-list">
                ${detected
                  .map((agent) => {
                    const globalPath = agent.resolvedGlobalSkillsDir || agent.globalSkillsDir;
                    const projectPath = agent.resolvedProjectSkillsDir || agent.projectSkillsDir;
                    return `
                      <div class="agent-row" data-agent-id="${escapeHtml(agent.id)}">
                        <div class="agent-row-top">
                          <div class="agent-row-title">
                            <strong>${escapeHtml(agent.name)}</strong>
                            ${agent.custom ? `<span class="badge badge-accent">${escapeHtml(tr('agents.customBadge', 'Custom'))}</span>` : ''}
                            <span class="badge ${agent.existsOnDisk ? 'badge-on' : 'badge-off'}">${escapeHtml(agent.existsOnDisk ? tr('agents.onDiskBadge', 'On disk') : tr('agents.customPathBadge', 'Custom path'))}</span>
                          </div>
                          ${
                            agent.custom
                              ? `<button class="secondary-btn mini-btn remove-custom-agent-btn" type="button" data-agent-id="${escapeHtml(agent.id)}">${escapeHtml(tr('common.remove', 'Remove'))}</button>`
                              : ''
                          }
                        </div>
                        ${
                          agent.formatNotes
                            ? `<p class="muted small agent-note">${escapeHtml(
                                agent.custom ? agent.formatNotes : tr(`agents.note.${agent.id}`, agent.formatNotes)
                              )}</p>`
                            : ''
                        }
                        <div class="agent-paths">
                          ${globalPath ? `<span class="agent-path-pill" title="${escapeHtml(globalPath)}">${escapeHtml(tr('agents.globalPrefix', 'Global:'))} <code>${escapeHtml(globalPath)}</code></span>` : ''}
                          ${projectPath ? `<span class="agent-path-pill" title="${escapeHtml(projectPath)}">${escapeHtml(tr('agents.projectPrefix', 'Project:'))} <code>${escapeHtml(projectPath)}</code></span>` : ''}
                        </div>
                      </div>
                    `;
                  })
                  .join('')}
              </div>
            `
        }

        ${
          skills.length > 0 && detected.length > 0
            ? `
              <form class="agents-sync-form" id="agentSyncForm">
                <div class="agents-sync-grid">
                  <label class="agents-field">
                    <span class="small muted">${escapeHtml(tr('agents.skillToCopy', 'Skill to copy'))}</span>
                    <select class="select-input" id="agentSyncSkillSelect">
                      ${skills
                        .map((s) => {
                          const isSel = selectedSkill && s.path === selectedSkill.path;
                          const scopeTag = s.scope === 'project' ? tr('common.project', 'Project') : tr('common.global', 'Global');
                          return `<option value="${escapeHtml(s.path)}" data-skill-id="${escapeHtml(s.id)}" ${isSel ? 'selected' : ''}>${escapeHtml(s.name || s.id)} (${escapeHtml(scopeTag)})</option>`;
                        })
                        .join('')}
                    </select>
                  </label>
                  <label class="agents-field">
                    <span class="small muted">${escapeHtml(tr('agents.targetAgent', 'Target agent'))}</span>
                    <select class="select-input" id="agentSyncTargetSelect">
                      ${detected
                        .map(
                          (a) =>
                            `<option value="${escapeHtml(a.id)}" ${a.id === selectedAgentId ? 'selected' : ''}>${escapeHtml(a.name)}</option>`
                        )
                        .join('')}
                    </select>
                  </label>
                  <label class="agents-field">
                    <span class="small muted">${escapeHtml(tr('agents.destination', 'Destination'))}</span>
                    <select class="select-input" id="agentSyncScopeSelect">
                      <option value="global" ${selectedScope === 'global' ? 'selected' : ''} ${hasGlobalScope ? '' : 'disabled'}>${escapeHtml(tr('common.global', 'Global'))}</option>
                      <option value="project" ${selectedScope === 'project' ? 'selected' : ''} ${hasProjectScope ? '' : 'disabled'}>${escapeHtml(tr('common.thisProject', 'This Project'))}</option>
                    </select>
                  </label>
                </div>
                <div class="agents-sync-actions">
                  <button class="primary-btn mini-btn" type="submit" id="agentSyncSubmitBtn">${escapeHtml(tr('agents.syncBtn', 'Sync Skill'))}</button>
                  <span class="muted small">${escapeHtml(tr('agents.syncNote', 'Copies safely (skips .git and .env files).'))}</span>
                </div>
              </form>
            `
            : ''
        }

        ${
          overwritePrompt
            ? `
              <div class="agents-overwrite-box" id="agentOverwritePrompt">
                <p class="small"><strong>${escapeHtml(tr('agents.alreadyExists', 'Already exists:'))}</strong> ${escapeHtml(overwritePrompt.message)}</p>
                <div class="agents-overwrite-actions">
                  <button class="primary-btn mini-btn" type="button" id="confirmAgentOverwriteBtn">${escapeHtml(tr('agents.backupReplace', 'Backup & Replace'))}</button>
                  <button class="secondary-btn mini-btn" type="button" id="cancelAgentOverwriteBtn">${escapeHtml(tr('common.cancel', 'Cancel'))}</button>
                </div>
              </div>
            `
            : ''
        }

        <div class="agents-footer">
          <button class="secondary-btn mini-btn" type="button" id="toggleCustomAgentFormBtn">
            ${escapeHtml(addFormOpen ? tr('agents.hideCustomForm', 'Hide Custom Agent Form') : tr('agents.showCustomForm', '+ Add Custom Agent Path'))}
          </button>
        </div>

        ${
          addFormOpen
            ? `
              <form class="agents-custom-form" id="customAgentForm">
                <div class="agents-custom-grid">
                  <label class="agents-field">
                    <span class="small muted">${escapeHtml(tr('agents.nameLabel', 'Agent name'))}</span>
                    <input class="text-input" id="customAgentName" type="text" placeholder="${escapeHtml(tr('agents.namePlaceholder', 'e.g. My Custom Agent'))}" required />
                  </label>
                  <label class="agents-field">
                    <span class="small muted">${escapeHtml(tr('agents.globalDirLabel', 'Global skills folder (optional)'))}</span>
                    <input class="text-input" id="customAgentGlobalDir" type="text" placeholder="~/.my-agent/skills" />
                  </label>
                  <label class="agents-field">
                    <span class="small muted">${escapeHtml(tr('agents.projectDirLabel', 'Project skills folder (optional)'))}</span>
                    <input class="text-input" id="customAgentProjectDir" type="text" placeholder=".my-agent/skills" />
                  </label>
                  <label class="agents-field">
                    <span class="small muted">${escapeHtml(tr('agents.notesLabel', 'Notes (optional)'))}</span>
                    <input class="text-input" id="customAgentNotes" type="text" placeholder="${escapeHtml(tr('agents.notesPlaceholder', 'Reads SKILL.md folders'))}" />
                  </label>
                </div>
                <div class="agents-overwrite-actions">
                  <button class="primary-btn mini-btn" type="submit">${escapeHtml(tr('agents.saveCustomBtn', 'Save Custom Agent'))}</button>
                  <button class="secondary-btn mini-btn" type="button" id="cancelCustomAgentFormBtn">${escapeHtml(tr('common.cancel', 'Cancel'))}</button>
                </div>
              </form>
            `
            : ''
        }
      </div>
    </details>
  `;
}

/**
 * Wires interactions for the Detected AI Agents panel.
 */
export function wireDetectedAgentsHandlers({
  containerEl,
  projectDir,
  agentsData,
  skills = [],
  onOpenChange,
  onAddFormToggle,
  onSyncDraftChange,
  onOverwritePromptChange,
  onAgentsReload,
  onScanReload,
  onToast,
} = {}) {
  const panel = containerEl?.querySelector('#detectedAgentsPanel');
  if (!panel) return;

  panel.addEventListener('toggle', () => {
    onOpenChange?.(panel.open);
  });

  const skillSelect = panel.querySelector('#agentSyncSkillSelect');
  const targetSelect = panel.querySelector('#agentSyncTargetSelect');
  const scopeSelect = panel.querySelector('#agentSyncScopeSelect');

  const readCurrentDraft = () => {
    const selectedOpt = skillSelect?.selectedOptions?.[0];
    const sourcePath = skillSelect?.value || '';
    const skillId =
      selectedOpt?.dataset?.skillId ||
      skills.find((s) => s.path === sourcePath)?.id ||
      '';
    return {
      sourcePath,
      skillId,
      targetAgentId: targetSelect?.value || '',
      targetScope: scopeSelect?.value === 'project' ? 'project' : 'global',
    };
  };

  const syncScopeAvailability = () => {
    if (!targetSelect || !scopeSelect) return;
    const agent = getAgentById(agentsData, targetSelect.value);
    if (!agent) return;
    const scopes = agent.availableScopes || [];
    const globalOpt = scopeSelect.querySelector('option[value="global"]');
    const projectOpt = scopeSelect.querySelector('option[value="project"]');
    if (globalOpt) globalOpt.disabled = !scopes.includes('global');
    if (projectOpt) projectOpt.disabled = !scopes.includes('project');
    if (!scopes.includes(scopeSelect.value) && scopes.length > 0) {
      scopeSelect.value = scopes[0];
    }
  };

  skillSelect?.addEventListener('change', () => {
    onSyncDraftChange?.(readCurrentDraft());
  });
  targetSelect?.addEventListener('change', () => {
    syncScopeAvailability();
    onSyncDraftChange?.(readCurrentDraft());
  });
  scopeSelect?.addEventListener('change', () => {
    onSyncDraftChange?.(readCurrentDraft());
  });

  const executeSync = async ({ sourcePath, skillId, targetAgentId, targetScope, overwrite = false }) => {
    const res = await fetch('/api/agents/sync', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        sourcePath,
        skillId,
        targetAgentId,
        targetScope,
        projectDir,
        overwrite,
      }),
    });
    const data = await res.json().catch(() => ({}));
    if (res.status === 409 && data.needsOverwriteConfirm) {
      onOverwritePromptChange?.({ ...data, sourcePath });
      return;
    }
    if (!res.ok) {
      throw new Error(data.error || tr('agents.errSync', 'Could not sync this skill right now.'));
    }
    onOverwritePromptChange?.(null);
    onToast?.(data.message || tr('agents.toastSynced', 'Skill synced!'));
    await onScanReload?.();
  };

  const syncForm = panel.querySelector('#agentSyncForm');
  syncForm?.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const draft = readCurrentDraft();
    onSyncDraftChange?.(draft);
    const btn = panel.querySelector('#agentSyncSubmitBtn');
    if (btn) btn.disabled = true;
    try {
      await executeSync({ ...draft, overwrite: false });
    } catch (err) {
      onToast?.(err.message);
    } finally {
      if (btn) btn.disabled = false;
    }
  });

  panel.querySelector('#confirmAgentOverwriteBtn')?.addEventListener('click', async () => {
    const draft = readCurrentDraft();
    try {
      await executeSync({ ...draft, overwrite: true });
    } catch (err) {
      onToast?.(err.message);
    }
  });

  panel.querySelector('#cancelAgentOverwriteBtn')?.addEventListener('click', () => {
    onOverwritePromptChange?.(null);
  });

  panel.querySelector('#toggleCustomAgentFormBtn')?.addEventListener('click', () => {
    onAddFormToggle?.();
  });

  panel.querySelector('#cancelCustomAgentFormBtn')?.addEventListener('click', () => {
    onAddFormToggle?.(false);
  });

  panel.querySelector('#customAgentForm')?.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const name = panel.querySelector('#customAgentName')?.value || '';
    const globalSkillsDir = panel.querySelector('#customAgentGlobalDir')?.value || '';
    const projectSkillsDir = panel.querySelector('#customAgentProjectDir')?.value || '';
    const formatNotes = panel.querySelector('#customAgentNotes')?.value || '';
    try {
      const res = await fetch('/api/agents/custom', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name,
          globalSkillsDir,
          projectSkillsDir,
          formatNotes,
          projectDir,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(data.error || tr('agents.errSaveCustom', 'Could not save custom agent path.'));
      }
      onToast?.(tr('agents.toastAddedCustom', 'Added "{name}" to Detected AI Agents.', { name: data.agent?.name || name }));
      await onAgentsReload?.(data, { closeForm: true });
    } catch (err) {
      onToast?.(err.message);
    }
  });

  panel.querySelectorAll('.remove-custom-agent-btn').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const id = btn.dataset.agentId;
      if (!id) return;
      btn.disabled = true;
      try {
        const res = await fetch(
          `/api/agents/custom?id=${encodeURIComponent(id)}&projectDir=${encodeURIComponent(projectDir || '')}`,
          { method: 'DELETE' }
        );
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          throw new Error(data.error || tr('agents.errRemoveCustom', 'Could not remove custom agent.'));
        }
        onToast?.(tr('agents.toastRemovedCustom', 'Removed custom agent path.'));
        await onAgentsReload?.(data);
      } catch (err) {
        btn.disabled = false;
        onToast?.(err.message);
      }
    });
  });
}
