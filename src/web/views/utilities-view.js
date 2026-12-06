import { els, state } from '../core/state.js';
import { showToast } from '../core/ui-utils.js';
import {
  renderDetectedAgentsPanel,
  wireDetectedAgentsHandlers,
} from '../components/agents-sync.js';
import { renderUtilitiesView as renderUtilitiesMainView } from '../components/utilities-view.js';

export function renderUtilitiesTabView({ onReload, onLoadDetectedAgents, onDone }) {
  const { activePaths, globalSkills, projectSkills, preferences } = state.scan;
  els.contentArea.innerHTML = '<div id="utilitiesAgentsHost"></div><div id="utilitiesMainHost"></div>';
  const agentsHost = document.getElementById('utilitiesAgentsHost');
  if (agentsHost && state.agentsData) {
    const syncableSkills = [
      ...projectSkills.map((s) => ({ ...s, scope: 'project' })),
      ...globalSkills.map((s) => ({ ...s, scope: 'global' })),
    ];
    const paintAgentsHost = () => {
      agentsHost.innerHTML = renderDetectedAgentsPanel({
        agentsData: state.agentsData,
        skills: syncableSkills,
        panelOpen: true,
        addFormOpen: state.agentsAddFormOpen,
        syncDraft: state.agentsSyncDraft,
        overwritePrompt: state.agentsOverwritePrompt,
      });
      wireDetectedAgentsHandlers({
        containerEl: agentsHost,
        projectDir: activePaths.activeProjectDir,
        agentsData: state.agentsData,
        skills: syncableSkills,
        onOpenChange: (isOpen) => {
          state.agentsPanelOpen = Boolean(isOpen);
        },
        onAddFormToggle: (force) => {
          state.agentsAddFormOpen = typeof force === 'boolean' ? force : !state.agentsAddFormOpen;
          paintAgentsHost();
        },
        onSyncDraftChange: (next) => {
          state.agentsSyncDraft = next;
        },
        onOverwritePromptChange: (prompt) => {
          state.agentsOverwritePrompt = prompt;
          paintAgentsHost();
        },
        onAgentsReload: async (nextAgentsData, { closeForm = false } = {}) => {
          if (nextAgentsData) {
            state.agentsData = nextAgentsData;
          } else {
            await onLoadDetectedAgents?.(state.selectedProjectDir);
          }
          if (closeForm) state.agentsAddFormOpen = false;
          paintAgentsHost();
        },
        onScanReload: () => onReload?.(),
        onToast: showToast,
      });
    };
    paintAgentsHost();
  }
  renderUtilitiesMainView({
    containerEl: document.getElementById('utilitiesMainHost'),
    projectDir: activePaths.activeProjectDir,
    preferences,
    onToast: showToast,
    onScanReload: () => onReload?.(),
  });
  onDone?.();
}
