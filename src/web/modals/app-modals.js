import { els, state } from '../core/state.js';
import { fetchJson, postJson } from '../core/api.js';
import { closeAllPopovers, showToast, tr } from '../core/ui-utils.js';
import { initInstallModal } from '../components/install-modal.js';
import { initSmartSetupModal } from '../components/smart-setup-modal.js';

export function initAppModals({ onReload, onRender, onRefreshRecommendations }) {
  const installModal = initInstallModal({
    modalEl: els.installModal,
    getProjectDir: () => state.selectedProjectDir,
    getUpdatesState: () => state.updatesState,
    onUpdatesChanged: (next) => {
      state.updatesState = next;
      if (state.view === 'dashboard' || state.view === 'health') {
        onRender?.({ preserveScroll: true });
      }
    },
    onInstalled: async (res) => {
      const label = res?.installedId
        ? tr('toast.installedItem', 'Installed "{id}" safely!', { id: res.installedId })
        : res?.message || tr('common.done', 'Done!');
      showToast(label);
      await onReload?.();
    },
    onToast: showToast,
  });

  els.openInstallModalBtn?.addEventListener('click', () => {
    installModal.open('local');
  });

  window.addEventListener('agy:open-updates-tab', () => {
    installModal.open('updates');
  });

  const browseLoadBtnEl = document.getElementById('browseProjectLoadBtn');
  browseLoadBtnEl?.addEventListener('click', async () => {
    const sel = document.getElementById('browseProjectSelect');
    const targetDir = sel?.value;
    if (!targetDir) {
      showToast(tr('toast.chooseAnotherProject', 'Choose another project first.'));
      return;
    }
    browseLoadBtnEl.disabled = true;
    try {
      const data = await fetchJson(`./api/projects/browse?projectDir=${encodeURIComponent(targetDir)}`);
      state.browseProjectData = data;
      onRender?.();
    } catch (err) {
      showToast(err.message);
    } finally {
      browseLoadBtnEl.disabled = false;
    }
  });

  const smartSetupModal = initSmartSetupModal({
    modalEl: els.smartSetupModal,
    popoverEl: els.askAiPopover,
    getProjectDir: () => state.selectedProjectDir,
    getRecommenderData: () => state.projectRecommenderData,
    getGoalState: () => state.goalFinderState,
    getQuickApplyState: () => state.quickApplyState,
    onRefreshRecommendations: (projectType = null) =>
      onRefreshRecommendations?.(state.selectedProjectDir, projectType),
    onProjectTypeChange: async (nextType) => {
      const projectDir = state.selectedProjectDir;
      const prefVal = nextType === 'auto' ? null : nextType;
      await postJson('./api/preferences', {
        projectTypeByProject: { [projectDir]: prefVal },
      });
      if (state.scan?.preferences) {
        const nextMap = { ...(state.scan.preferences.projectTypeByProject || {}) };
        if (!prefVal) delete nextMap[projectDir];
        else nextMap[projectDir] = prefVal;
        state.scan.preferences.projectTypeByProject = nextMap;
      }
      await onRefreshRecommendations?.(projectDir, nextType);
    },
    onGoalStateChange: (next) => {
      state.goalFinderState = next;
    },
    onQuickApplyStateChange: (next) => {
      state.quickApplyState = next;
    },
    onChanged: () => onReload?.(),
    onToast: showToast,
  });

  els.openSmartSetupBtn?.addEventListener('click', () => {
    closeAllPopovers();
    smartSetupModal?.open('picks');
  });

  return { installModal, smartSetupModal };
}
