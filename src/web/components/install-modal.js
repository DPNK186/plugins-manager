import { tr, applyStaticTranslations } from './i18n.js';
import { initDropzone } from './dropzone.js';
import { initQuickInstallBar } from './quick-install.js';
import { initLeaderboardTab, renderLeaderboardTabShell } from './leaderboard-tab.js';
import { initUpdatesTab, renderUpdatesTabShell } from './updates-tab.js';

export const INSTALL_MODAL_TABS = [
  { id: 'local', label: 'Local / Command', labelKey: 'install.tabLocal' },
  { id: 'leaderboard', label: 'Online', labelKey: 'install.tabLeaderboard' },
  { id: 'from-project', label: 'From Project', labelKey: 'install.tabFromProject' },
  { id: 'updates', label: 'Updates', labelKey: 'install.tabUpdates' },
];

function escapeHtml(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

/**
 * Renders the unified + Install modal HTML with Local File, Command/URL, and v1.3a Leaderboard preview tabs.
 */
export function renderInstallModalHtml() {
  const tabsHtml = INSTALL_MODAL_TABS.map((tab, idx) => {
    const activeClass = idx === 0 ? ' active' : '';
    const previewClass = tab.preview ? ' preview-tab' : '';
    return `<button class="modal-tab${activeClass}${previewClass}" type="button" role="tab" aria-selected="${idx === 0 ? 'true' : 'false'}" data-install-tab="${escapeHtml(tab.id)}" data-i18n="${escapeHtml(tab.labelKey)}">${escapeHtml(tr(tab.labelKey, tab.label))}</button>`;
  }).join('');

  return `
    <div class="modal-dialog modal-dialog-wide card" role="dialog" aria-modal="true" aria-labelledby="installModalTitle">
      <div class="modal-header-bar">
        <div>
          <h2 id="installModalTitle" data-i18n="install.title">${escapeHtml(tr('install.title', 'Install or Update Skills & Plugins'))}</h2>
          <p class="helper-text" data-i18n="install.subtitle">${escapeHtml(tr('install.subtitle', 'Choose a local folder/.zip, paste a GitHub link or command, browse online repositories, or check updates.'))}</p>
        </div>
        <button id="closeInstallModalBtn" class="modal-close-btn" type="button" aria-label="${escapeHtml(tr('common.close', 'Close'))}" title="${escapeHtml(tr('common.close', 'Close'))}" data-i18n-aria="common.close" data-i18n-title="common.close">✕</button>
      </div>

      <div class="modal-tabs" role="tablist" aria-label="${escapeHtml(tr('install.sourceAria', 'Install source'))}" data-i18n-aria="install.sourceAria">
        ${tabsHtml}
      </div>

      <div id="installTabLocal" class="modal-tab-panel" data-install-panel="local">
        <div id="dropzoneCard" class="card dropzone-card" aria-label="${escapeHtml(tr('install.dropzoneAria', 'Install skills or plugins from local files'))}" data-i18n-aria="install.dropzoneAria">
          <div class="dropzone-header">
            <div>
              <strong data-i18n="install.dropzoneTitle">${escapeHtml(tr('install.dropzoneTitle', 'Drag & drop a folder, .zip, or SKILL.md'))}</strong>
              <p class="helper-text" data-i18n="install.dropzoneDesc">${escapeHtml(tr('install.dropzoneDesc', 'Nothing runs automatically—files are copied safely into your chosen Antigravity folder.'))}</p>
            </div>
            <select id="installTargetSelect" class="select-input compact-select" aria-label="${escapeHtml(tr('install.destAria', 'Install destination'))}" data-i18n-aria="install.destAria">
              <option value="global" data-i18n="install.toGlobal">${escapeHtml(tr('install.toGlobal', 'Install to Global'))}</option>
              <option value="project" data-i18n="install.toProject">${escapeHtml(tr('install.toProject', 'Install to This Project'))}</option>
            </select>
          </div>
          <div class="dropzone-actions">
            <button id="pickFileBtn" class="primary-btn" type="button" data-i18n="install.pickFile">${escapeHtml(tr('install.pickFile', 'Pick File / .zip'))}</button>
            <button id="pickFolderBtn" class="secondary-btn" type="button" data-i18n="install.pickFolder">${escapeHtml(tr('install.pickFolder', 'Pick Folder'))}</button>
            <input id="fileInput" type="file" class="hidden" accept=".md,.zip" multiple />
            <input id="folderInput" type="file" class="hidden" webkitdirectory directory multiple />
          </div>
        </div>

        <div class="modal-section-divider">
          <strong style="font-size:13px;" data-i18n="install.orPasteTitle">${escapeHtml(tr('install.orPasteTitle', 'Or Paste a GitHub URL or Command'))}</strong>
          <p class="helper-text" style="margin-bottom:8px;"><span data-i18n="install.orPastePrefix">${escapeHtml(tr('install.orPastePrefix', 'Paste a GitHub repository URL,'))}</span> <code>agy plugin install ...</code>, <code>npx ...</code>, <span data-i18n="install.orPasteOr">${escapeHtml(tr('install.orPasteOr', 'or PowerShell command. Click'))}</span> <strong data-i18n="install.orPastePreviewWord">${escapeHtml(tr('install.orPastePreviewWord', 'Preview'))}</strong> <span data-i18n="install.orPasteSuffix">${escapeHtml(tr('install.orPasteSuffix', 'first—nothing runs until you confirm.'))}</span></p>
          <div class="quick-install-row">
            <input id="quickInstallInput" class="text-input" type="text" placeholder="${escapeHtml(tr('install.quickInputPlaceholder', 'Paste GitHub URL, agy plugin install ..., npx ..., or PowerShell'))}" data-i18n-placeholder="install.quickInputPlaceholder" />
            <select id="quickInstallScope" class="select-input compact-select" aria-label="${escapeHtml(tr('install.quickScopeAria', 'Quick install target'))}" data-i18n-aria="install.quickScopeAria">
              <option value="global" data-i18n="common.global">${escapeHtml(tr('common.global', 'Global'))}</option>
              <option value="project" data-i18n="common.thisProject">${escapeHtml(tr('common.thisProject', 'This Project'))}</option>
            </select>
            <button id="quickInstallPreviewBtn" class="primary-btn" type="button" data-i18n="install.previewBtn">${escapeHtml(tr('install.previewBtn', 'Preview'))}</button>
          </div>
          <div id="quickInstallPreview" class="qi-preview hidden" style="margin-top:8px;"></div>
        </div>
      </div>

      <div id="installTabLeaderboard" class="modal-tab-panel hidden" data-install-panel="leaderboard">
        ${renderLeaderboardTabShell()}
        <details id="lbCuratedDrawer" class="lb-sources-drawer" style="margin-top:10px;">
          <summary><span data-i18n="install.curatedSummaryPrefix">${escapeHtml(tr('install.curatedSummaryPrefix', 'Curated Starter Picks ('))}</span><code>data/recommendations.json</code><span data-i18n="install.curatedSummarySuffix">${escapeHtml(tr('install.curatedSummarySuffix', ')'))}</span></summary>
          <div id="lbCuratedList" class="lb-results-list" style="margin-top:8px;">
            <div class="helper-text" data-i18n="install.curatedPlaceholder">${escapeHtml(tr('install.curatedPlaceholder', 'Open to load curated starter recommendations.'))}</div>
          </div>
        </details>
      </div>

      <div id="installTabFromProject" class="modal-tab-panel hidden" data-install-panel="from-project">
        <div class="modal-body">
          <p class="helper-text"><span data-i18n="install.fromProjectDescPrefix">${escapeHtml(tr('install.fromProjectDescPrefix', 'Inspect skills and plugins from another added project and copy any item safely into your active project’s'))}</span> <code>.agents/</code> <span data-i18n="install.fromProjectDescSuffix">${escapeHtml(tr('install.fromProjectDescSuffix', 'folder.'))}</span></p>
          <div class="drawer-row">
            <select id="browseProjectSelect" class="select-input"></select>
            <button id="browseProjectLoadBtn" class="secondary-btn" type="button" data-i18n="install.loadItems">${escapeHtml(tr('install.loadItems', 'Load Items'))}</button>
          </div>
          <div id="browseOtherResults" class="browse-results-list"></div>
        </div>
      </div>

      <div id="installTabUpdates" class="modal-tab-panel hidden" data-install-panel="updates">
        ${renderUpdatesTabShell()}
      </div>
    </div>
  `;
}

/**
 * Mounts and wires the unified Install modal dialog.
 */
export function initInstallModal({
  modalEl,
  getProjectDir,
  getUpdatesState = null,
  onUpdatesChanged = null,
  onInstalled,
  onToast,
}) {
  modalEl.innerHTML = renderInstallModalHtml();

  const closeBtn = modalEl.querySelector('#closeInstallModalBtn');
  const tabButtons = Array.from(modalEl.querySelectorAll('[data-install-tab]'));
  const panels = Array.from(modalEl.querySelectorAll('[data-install-panel]'));
  const targetSelect = modalEl.querySelector('#installTargetSelect');
  const dropzoneCard = modalEl.querySelector('#dropzoneCard');
  const pickFileBtn = modalEl.querySelector('#pickFileBtn');
  const pickFolderBtn = modalEl.querySelector('#pickFolderBtn');
  const fileInput = modalEl.querySelector('#fileInput');
  const folderInput = modalEl.querySelector('#folderInput');
  const quickInstallInput = modalEl.querySelector('#quickInstallInput');
  const quickInstallScope = modalEl.querySelector('#quickInstallScope');
  const quickInstallPreviewBtn = modalEl.querySelector('#quickInstallPreviewBtn');
  const quickInstallPreview = modalEl.querySelector('#quickInstallPreview');
  const leaderboardPanel = modalEl.querySelector('#installTabLeaderboard');
  const curatedDrawer = modalEl.querySelector('#lbCuratedDrawer');
  const curatedList = modalEl.querySelector('#lbCuratedList');
  const updatesPanel = modalEl.querySelector('#installTabUpdates');

  let leaderboardTab = null;
  let updatesTab = null;
  let curatedLoaded = false;
  let cachedCuratedItems = null;

  function renderCuratedItems(items) {
    if (!curatedList) return;
    if (!items || items.length === 0) {
      curatedList.innerHTML = `<div class="helper-text">${escapeHtml(tr('install.curatedEmpty', 'No curated picks found.'))}</div>`;
      return;
    }
    curatedList.innerHTML = items
      .map((item) => {
        const cmd = escapeHtml(item.installCommand || item.repoUrl || '');
        const st = item.installStates || {};
        const scope = !st.global ? 'global' : !st.project ? 'project' : 'global';
        return `
          <article class="lb-card">
            <div class="lb-card-top">
              <div>
                <strong>${escapeHtml(item.name)}</strong>
                <span class="badge badge-accent" style="margin-left:6px;">${escapeHtml(item.category || tr('recommended.toolBadge', 'Tool'))}</span>
                ${item.installed ? `<span class="badge badge-on" style="margin-left:4px;">${escapeHtml(tr('install.installedBadge', 'Installed'))}</span>` : ''}
              </div>
              <button class="secondary-btn mini-btn curated-prepare-btn" type="button" data-cmd="${cmd}" data-scope="${scope}">
                ${escapeHtml(item.installed ? tr('install.installAnotherCopy', 'Install Another Copy') : tr('install.prepareInstall', 'Prepare Install'))}
              </button>
            </div>
            <p class="item-desc" style="margin:6px 0 0;">${escapeHtml(item.whyImportant || '')}</p>
          </article>`;
      })
      .join('');
    curatedList.querySelectorAll('.curated-prepare-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        open('local');
        quickInstaller.prefillAndPreview(btn.dataset.cmd || '', btn.dataset.scope || 'global');
      });
    });
  }

  function switchTab(tabId) {
    for (const btn of tabButtons) {
      const isActive = btn.dataset.installTab === tabId;
      btn.classList.toggle('active', isActive);
      btn.setAttribute('aria-selected', isActive ? 'true' : 'false');
    }
    for (const panel of panels) {
      panel.classList.toggle('hidden', panel.dataset.installPanel !== tabId);
    }
    if (tabId === 'leaderboard') {
      leaderboardTab?.ensureLoaded();
    }
    if (tabId === 'updates') {
      updatesTab?.refreshView();
    }
  }

  function open(tabId = 'local') {
    switchTab(tabId);
    modalEl.classList.remove('hidden');
    modalEl.setAttribute('aria-hidden', 'false');
  }

  function close() {
    modalEl.classList.add('hidden');
    modalEl.setAttribute('aria-hidden', 'true');
  }

  tabButtons.forEach((btn) => {
    btn.addEventListener('click', () => switchTab(btn.dataset.installTab));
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

  initDropzone({
    zoneEl: dropzoneCard,
    fileInput,
    folderInput,
    pickFileBtn,
    pickFolderBtn,
    targetSelect,
    onInstalled: async (res) => {
      close();
      await onInstalled?.(res);
    },
    onError: (msg) => onToast?.(msg),
  });

  const quickInstaller = initQuickInstallBar({
    inputEl: quickInstallInput,
    scopeEl: quickInstallScope,
    previewBtnEl: quickInstallPreviewBtn,
    previewBoxEl: quickInstallPreview,
    getProjectDir,
    onInstalled: async (res) => {
      close();
      await onInstalled?.(res);
    },
    onToast: (msg) => onToast?.(msg),
  });

  if (leaderboardPanel) {
    leaderboardTab = initLeaderboardTab({
      containerEl: leaderboardPanel,
      getProjectDir,
      onInstalled: async (res) => {
        close();
        await onInstalled?.(res);
      },
      onToast: (msg) => onToast?.(msg),
    });
  }

  if (updatesPanel) {
    updatesTab = initUpdatesTab({
      containerEl: updatesPanel,
      getProjectDir,
      getUpdatesState,
      onUpdatesChanged,
      onUpdated: async (res) => {
        await onInstalled?.(res);
      },
      onToast: (msg) => onToast?.(msg),
    });
  }

  curatedDrawer?.addEventListener('toggle', async () => {
    if (!curatedDrawer.open || curatedLoaded || !curatedList) return;
    curatedLoaded = true;
    curatedList.innerHTML = `<div class="helper-text">${escapeHtml(tr('install.curatedLoading', 'Loading curated starter picks...'))}</div>`;
    try {
      const proj = encodeURIComponent(getProjectDir?.() || '');
      const r = await fetch(`/api/recommendations?projectDir=${proj}`);
      const data = await r.json();
      const items = Array.isArray(data.items) ? data.items : [];
      cachedCuratedItems = items;
      renderCuratedItems(items);
    } catch {
      curatedLoaded = false;
      curatedList.innerHTML = `<div class="warning-box">${escapeHtml(tr('install.curatedError', 'Could not load curated recommendations right now.'))}</div>`;
    }
  });

  return {
    open,
    close,
    switchTab,
    rerender() {
      applyStaticTranslations(modalEl);
      leaderboardTab?.rerender?.();
      updatesTab?.refreshView?.();
      if (curatedLoaded && cachedCuratedItems) {
        renderCuratedItems(cachedCuratedItems);
      }
    },
    setProjectDir(dir) {
      if (targetSelect) {
        targetSelect.dataset.projectDir = dir || '';
      }
    },
    openCommandPreview(command, targetScope = 'global') {
      open('local');
      quickInstaller.prefillAndPreview(command, targetScope);
    },
  };
}
