import { tr, getCurrentLocale } from './i18n.js';

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function formatBytes(bytes) {
  const n = Number(bytes || 0);
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(1)} MB`;
}

/**
 * Renders and wires the Advanced-Mode Utilities tab (Snapshots, Migration, Local Archives, and Optional GitHub Backup).
 */
export async function renderUtilitiesView({
  containerEl,
  projectDir,
  preferences = {},
  onToast,
  onScanReload,
} = {}) {
  if (!containerEl) return;

  const state = {
    archives: [],
    ghStatus: { connected: false },
    ghBackups: [],
    importRawText: '',
    importPreview: null,
    deviceSession: null,
    autoBackupEnabled: Boolean(preferences?.autoBackupEnabled),
  };

  async function loadUtilitiesState() {
    const [archRes, ghRes] = await Promise.all([
      fetch('/api/utilities/archives'),
      fetch('/api/github-backup/status'),
    ]);
    const archData = await archRes.json().catch(() => ({}));
    const ghData = await ghRes.json().catch(() => ({}));
    state.archives = Array.isArray(archData.archives) ? archData.archives : [];
    state.ghStatus = ghData.status || { connected: false };

    if (state.ghStatus.connected) {
      const listRes = await fetch('/api/github-backup/list');
      if (listRes.ok) {
        const listData = await listRes.json().catch(() => ({}));
        state.ghBackups = Array.isArray(listData.backups) ? listData.backups : [];
      }
    } else {
      state.ghBackups = [];
    }
  }

  function renderHtml() {
    const gh = state.ghStatus || { connected: false };
    const preview = state.importPreview;

    return `
      <div class="utilities-grid" id="utilitiesViewRoot">
        <section class="card util-card">
          <div class="section-header">
            <div>
              <h2>${escapeHtml(tr('utilities.exportTitle', 'Snapshot Export & Import'))}</h2>
              <p class="helper-text" style="margin-top:4px;">${escapeHtml(tr('utilities.exportDesc', 'Share or move your skills, plugins, tags, presets, permissions, and rules cleanly. All tokens and secrets are stripped automatically.'))}</p>
            </div>
            <button class="primary-btn mini-btn" type="button" id="utilExportBtn">${escapeHtml(tr('utilities.exportBtn', 'Export Snapshot (.json)'))}</button>
          </div>

          <label class="agents-field" style="margin-top:8px;">
            <span class="small muted">${escapeHtml(tr('utilities.importPrompt', 'Paste snapshot JSON or choose a .json file to preview before applying'))}</span>
            <input class="text-input" type="file" id="utilImportFileInput" accept=".json,application/json" />
            <textarea class="text-input perm-textarea" id="utilImportTextarea" rows="4" placeholder='{"schema":"agy-manager-snapshot-v1", ...}'>${escapeHtml(state.importRawText)}</textarea>
          </label>
          <div class="agents-sync-actions" style="margin-top:8px;">
            <button class="secondary-btn mini-btn" type="button" id="utilPreviewImportBtn">${escapeHtml(tr('utilities.previewImportBtn', 'Preview Import'))}</button>
            ${
              preview
                ? `<button class="primary-btn mini-btn" type="button" id="utilApplyImportBtn">${escapeHtml(tr('utilities.applyImportBtn', 'Apply Snapshot (Auto-Backup First)'))}</button>`
                : ''
            }
          </div>
          ${
            preview
              ? `
                <div class="util-preview-box">
                  <strong>${escapeHtml(tr('utilities.previewTitle', 'Dry-Run Preview ({schema})', { schema: preview.schema }))}</strong>
                  <ul class="small" style="margin:6px 0 0;padding-left:18px;">
                    <li>${escapeHtml(tr('utilities.previewPlugins', 'Plugin state changes: {count}', { count: preview.counts?.pluginsChanges || 0 }))}</li>
                    <li>${escapeHtml(tr('utilities.previewPresets', 'New presets to add: {count}', { count: preview.counts?.presetsToAdd || 0 }))}</li>
                    <li>${escapeHtml(tr('utilities.previewTags', 'New tags to add: {count}', { count: preview.counts?.tagsToAdd || 0 }))}</li>
                    <li>${escapeHtml(tr('utilities.previewCustom', 'New custom agents / registries: {count}', { count: (preview.counts?.customAgentsToAdd || 0) + (preview.counts?.customRegistriesToAdd || 0) }))}</li>
                    <li>${escapeHtml(tr('utilities.previewRules', 'Rule templates: {count}', { count: preview.counts?.ruleTemplates || 0 }))}</li>
                  </ul>
                </div>
              `
              : ''
          }
        </section>

        <section class="card util-card">
          <div class="section-header">
            <div>
              <h2>${escapeHtml(tr('utilities.migrateTitle', 'Migrate Existing Manual Setup'))}</h2>
              <p class="helper-text" style="margin-top:4px;">${escapeHtml(tr('utilities.migrateDescPrefix', 'Already customized'))} <code>~/.gemini</code> ${escapeHtml(tr('utilities.migrateDescMid', 'or'))} <code>.agents/</code> ${escapeHtml(tr('utilities.migrateDescSuffix', 'manually? Capture everything into a clean baseline backup archive and preset with one click.'))}</p>
            </div>
            <button class="secondary-btn mini-btn" type="button" id="utilMigrateBtn">${escapeHtml(tr('utilities.migrateBtn', 'Capture Baseline Snapshot & Preset'))}</button>
          </div>
        </section>

        <section class="card util-card">
          <div class="section-header">
            <div>
              <h2>${escapeHtml(tr('utilities.archivesTitle', 'Local Backup Archive'))}</h2>
              <p class="helper-text" style="margin-top:4px;">${escapeHtml(tr('utilities.archivesDescPrefix', 'Saved locally in'))} <code>.local-data/archives/</code>. ${escapeHtml(tr('utilities.archivesDescSuffix', 'Restoring always creates a safety backup first.'))}</p>
            </div>
            <button class="primary-btn mini-btn" type="button" id="utilCreateArchiveBtn">${escapeHtml(tr('utilities.createBackupBtn', 'Create Backup Now'))}</button>
          </div>

          <div class="setting-row" style="margin-top:8px;">
            <div>
              <strong class="small">${escapeHtml(tr('utilities.autoBackupTitle', 'Auto-Backup Before Risky Changes'))}</strong>
              <p class="helper-text">${escapeHtml(tr('utilities.autoBackupDesc', 'Remember preference to keep automatic safety archives enabled.'))}</p>
            </div>
            <label class="switch" aria-label="${escapeHtml(tr('utilities.autoBackupAria', 'Toggle auto-backup'))}">
              <input id="utilAutoBackupToggle" type="checkbox" role="switch" ${state.autoBackupEnabled ? 'checked' : ''} />
              <span class="switch-slider"></span>
            </label>
          </div>

          <div class="util-archives-list">
            ${
              state.archives.length === 0
                ? `<p class="muted small" style="margin:6px 0 0;">${escapeHtml(tr('utilities.noArchives', 'No local archives yet. Click "Create Backup Now" to save one.'))}</p>`
                : state.archives
                    .map(
                      (a) => `
                        <div class="util-archive-row">
                          <div class="util-archive-meta">
                            <strong>${escapeHtml(a.label)}</strong>
                            <span class="muted small">${escapeHtml(a.createdAt)} · ${formatBytes(a.sizeBytes)}</span>
                          </div>
                          <button class="secondary-btn mini-btn util-restore-archive-btn" type="button" data-archive-id="${escapeHtml(a.id)}">${escapeHtml(tr('common.restore', 'Restore'))}</button>
                        </div>
                      `
                    )
                    .join('')
            }
          </div>
        </section>

        <section class="card util-card">
          <div class="section-header">
            <div>
              <h2>${escapeHtml(tr('utilities.ghTitle', 'Optional Local-Only GitHub Backup'))}</h2>
              <p class="helper-text" style="margin-top:4px;">${escapeHtml(tr('utilities.ghDescPrefix', 'Talks directly to'))} <code>api.github.com</code> ${escapeHtml(tr('utilities.ghDescMid', 'from your computer—no central server. Tokens stay in'))} <code>.local-data/github-backup-auth.json</code> ${escapeHtml(tr('utilities.ghDescSuffix', '(0600, never exported).'))}</p>
            </div>
            ${
              gh.connected
                ? `<span class="badge badge-on">${escapeHtml(tr('utilities.ghConnectedBadge', 'Connected: {repo}', { repo: gh.repoSlug }))}</span>`
                : `<span class="badge badge-off">${escapeHtml(tr('utilities.ghNotConnected', 'Not connected'))}</span>`
            }
          </div>

          ${
            gh.connected
              ? `
                <div class="util-gh-connected">
                  <p class="small">${escapeHtml(tr('utilities.ghSignedInPrefix', 'Signed in as'))} <strong>@${escapeHtml(gh.login)}</strong> (${escapeHtml(gh.method)}) · ${escapeHtml(tr('utilities.ghBranchLabel', 'Branch'))} <code>${escapeHtml(gh.branch)}</code> · ${escapeHtml(tr('utilities.ghTokenLabel', 'Token'))} <code>${escapeHtml(gh.tokenPreview)}</code></p>
                  <div class="agents-sync-actions">
                    <button class="primary-btn mini-btn" type="button" id="ghPushBackupBtn">${escapeHtml(tr('utilities.ghPushBtn', 'Push Backup to GitHub'))}</button>
                    <button class="secondary-btn mini-btn" type="button" id="ghRefreshListBtn">${escapeHtml(tr('utilities.ghRefreshBtn', 'Refresh Backups'))}</button>
                    <button class="secondary-btn mini-btn danger-outline-btn" type="button" id="ghDisconnectBtn">${escapeHtml(tr('utilities.ghDisconnectBtn', 'Disconnect'))}</button>
                  </div>
                  <div class="util-archives-list" style="margin-top:8px;">
                    ${
                      state.ghBackups.length === 0
                        ? `<p class="muted small" style="margin:0;">${escapeHtml(tr('utilities.ghNoBackups', 'No backups pushed to this repo yet.'))}</p>`
                        : state.ghBackups
                            .map(
                              (b) => `
                                <div class="util-archive-row">
                                  <div class="util-archive-meta">
                                    <strong>${escapeHtml(b.name)}</strong>
                                    <span class="muted small">${formatBytes(b.size)}</span>
                                  </div>
                                  <button class="secondary-btn mini-btn gh-restore-btn" type="button" data-backup-path="${escapeHtml(b.path)}">${escapeHtml(tr('common.restore', 'Restore'))}</button>
                                </div>
                              `
                            )
                            .join('')
                    }
                  </div>
                </div>
              `
              : `
                <form id="ghPatConnectForm" class="agents-custom-form" style="margin-top:8px;">
                  <strong class="small">${escapeHtml(tr('utilities.ghPatTitle', 'Option A: Fine-Grained Personal Access Token (PAT)'))}</strong>
                  <div class="agents-custom-grid">
                    <label class="agents-field">
                      <span class="small muted">${escapeHtml(tr('utilities.ghRepoLabel', 'GitHub Repository (owner/repo)'))}</span>
                      <input class="text-input" id="ghRepoInput" type="text" placeholder="${escapeHtml(tr('utilities.ghRepoPlaceholder', 'yourname/antigravity-backups'))}" required />
                    </label>
                    <label class="agents-field">
                      <span class="small muted">${escapeHtml(tr('utilities.ghBranchInputLabel', 'Branch'))}</span>
                      <input class="text-input" id="ghBranchInput" type="text" value="main" />
                    </label>
                    <label class="agents-field">
                      <span class="small muted">${escapeHtml(tr('utilities.ghPatLabel', 'Fine-Grained PAT (Contents: Read & Write)'))}</span>
                      <input class="text-input" id="ghPatInput" type="password" placeholder="github_pat_..." required />
                    </label>
                  </div>
                  <div class="agents-sync-actions">
                    <button class="primary-btn mini-btn" type="submit">${escapeHtml(tr('utilities.ghConnectPatBtn', 'Connect with PAT'))}</button>
                  </div>
                </form>

                <form id="ghDeviceStartForm" class="agents-custom-form" style="margin-top:8px;">
                  <strong class="small">${escapeHtml(tr('utilities.ghDeviceTitle', 'Option B: GitHub Device Flow (OAuth App Client ID)'))}</strong>
                  <div class="agents-custom-grid">
                    <label class="agents-field">
                      <span class="small muted">${escapeHtml(tr('utilities.ghClientIdLabel', 'OAuth App Client ID'))}</span>
                      <input class="text-input" id="ghDeviceClientId" type="text" placeholder="Iv1.xxxxxxxx" required />
                    </label>
                    <label class="agents-field">
                      <span class="small muted">${escapeHtml(tr('utilities.ghRepoLabel', 'GitHub Repository (owner/repo)'))}</span>
                      <input class="text-input" id="ghDeviceRepo" type="text" placeholder="${escapeHtml(tr('utilities.ghRepoPlaceholder', 'yourname/antigravity-backups'))}" required />
                    </label>
                  </div>
                  <div class="agents-sync-actions">
                    <button class="secondary-btn mini-btn" type="submit">${escapeHtml(tr('utilities.ghStartDeviceBtn', 'Start Device Sign-In'))}</button>
                  </div>
                  ${
                    state.deviceSession
                      ? `
                        <div class="gh-device-box">
                          <p class="small" style="margin:0;">${escapeHtml(tr('utilities.ghDeviceEnterCodePrefix', 'Enter code'))} <strong><code>${escapeHtml(state.deviceSession.userCode)}</code></strong> ${escapeHtml(tr('utilities.ghDeviceEnterCodeMid', 'at'))} <a href="${escapeHtml(state.deviceSession.verificationUri)}" target="_blank" rel="noreferrer">${escapeHtml(state.deviceSession.verificationUri)}</a>${escapeHtml(tr('utilities.ghDeviceEnterCodeSuffix', ', then click Check Sign-In.'))}</p>
                          <button class="primary-btn mini-btn" type="button" id="ghDevicePollBtn" style="margin-top:6px;">${escapeHtml(tr('utilities.ghCheckSignInBtn', 'Check Sign-In'))}</button>
                        </div>
                      `
                      : ''
                  }
                </form>
              `
          }
        </section>
      </div>
    `;
  }

  function wireHandlers() {
    containerEl.querySelector('#utilExportBtn')?.addEventListener('click', async () => {
      try {
        const qs = projectDir ? `?projectDir=${encodeURIComponent(projectDir)}` : '';
        const res = await fetch(`/api/utilities/export${qs}`);
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || tr('utilities.errExport', 'Could not export snapshot.'));
        const blob = new Blob([JSON.stringify(data.snapshot, null, 2)], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `agy-manager-snapshot-${new Date().toISOString().slice(0, 10)}.json`;
        a.click();
        URL.revokeObjectURL(url);
        onToast?.(tr('utilities.toastExported', 'Exported clean snapshot (zero secrets included).'));
      } catch (err) {
        onToast?.(err.message);
      }
    });

    containerEl.querySelector('#utilImportFileInput')?.addEventListener('change', async (ev) => {
      const file = ev.target.files?.[0];
      if (!file) return;
      state.importRawText = await file.text();
      state.importPreview = null;
      paint();
    });

    const parseTextareaSnapshot = () => {
      const raw = containerEl.querySelector('#utilImportTextarea')?.value || '';
      state.importRawText = raw;
      try {
        return JSON.parse(raw);
      } catch {
        throw new Error(tr('utilities.errInvalidSnapshot', 'Please paste valid snapshot JSON first.'));
      }
    };

    containerEl.querySelector('#utilPreviewImportBtn')?.addEventListener('click', async () => {
      try {
        const snapshot = parseTextareaSnapshot();
        const res = await fetch('/api/utilities/import/preview', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ snapshot, projectDir }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || tr('utilities.errPreview', 'Snapshot preview failed.'));
        state.importPreview = data;
        paint();
      } catch (err) {
        onToast?.(err.message);
      }
    });

    containerEl.querySelector('#utilApplyImportBtn')?.addEventListener('click', async () => {
      try {
        const snapshot = parseTextareaSnapshot();
        const res = await fetch('/api/utilities/import/apply', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ snapshot, projectDir, createSafetyArchive: true }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || tr('utilities.errImport', 'Could not import snapshot.'));
        state.importPreview = null;
        onToast?.(data.message || tr('utilities.toastImported', 'Snapshot imported safely.'));
        await loadUtilitiesState();
        paint();
        onScanReload?.();
      } catch (err) {
        onToast?.(err.message);
      }
    });

    containerEl.querySelector('#utilMigrateBtn')?.addEventListener('click', async () => {
      try {
        const res = await fetch('/api/utilities/migrate', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ projectDir }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || tr('utilities.errMigrate', 'Migration failed.'));
        onToast?.(data.message || tr('utilities.toastMigrated', 'Captured manual setup baseline.'));
        await loadUtilitiesState();
        paint();
        onScanReload?.();
      } catch (err) {
        onToast?.(err.message);
      }
    });

    containerEl.querySelector('#utilAutoBackupToggle')?.addEventListener('change', async (ev) => {
      const enabled = Boolean(ev.target.checked);
      state.autoBackupEnabled = enabled;
      try {
        const res = await fetch('/api/preferences', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ autoBackupEnabled: enabled }),
        });
        if (!res.ok) throw new Error(tr('utilities.errAutoBackup', 'Could not update Auto-Backup setting.'));
        onToast?.(enabled
          ? tr('utilities.toastAutoBackupOn', 'Auto-Backup enabled.')
          : tr('utilities.toastAutoBackupOff', 'Auto-Backup turned off.'));
      } catch (err) {
        onToast?.(err.message);
      }
    });

    containerEl.querySelector('#utilCreateArchiveBtn')?.addEventListener('click', async () => {
      try {
        const res = await fetch('/api/utilities/archives/create', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ projectDir, label: tr('utilities.manualBackupLabel', 'Manual backup') }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || tr('utilities.errCreateArchive', 'Could not create backup archive.'));
        onToast?.(tr('utilities.toastArchiveCreated', 'Saved backup "{id}".', { id: data.archive?.id }));
        await loadUtilitiesState();
        paint();
      } catch (err) {
        onToast?.(err.message);
      }
    });

    containerEl.querySelectorAll('.util-restore-archive-btn').forEach((btn) => {
      btn.addEventListener('click', async () => {
        btn.disabled = true;
        try {
          const res = await fetch('/api/utilities/archives/restore', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ archiveId: btn.dataset.archiveId, projectDir }),
          });
          const data = await res.json().catch(() => ({}));
          if (!res.ok) throw new Error(data.error || tr('utilities.errRestoreArchive', 'Could not restore backup archive.'));
          onToast?.(data.message || tr('utilities.toastArchiveRestored', 'Restored backup archive.'));
          await loadUtilitiesState();
          paint();
          onScanReload?.();
        } catch (err) {
          btn.disabled = false;
          onToast?.(err.message);
        }
      });
    });

    containerEl.querySelector('#ghPatConnectForm')?.addEventListener('submit', async (ev) => {
      ev.preventDefault();
      try {
        const res = await fetch('/api/github-backup/connect-pat', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            repo: containerEl.querySelector('#ghRepoInput')?.value || '',
            branch: containerEl.querySelector('#ghBranchInput')?.value || 'main',
            token: containerEl.querySelector('#ghPatInput')?.value || '',
          }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || tr('utilities.errConnectGh', 'Could not connect GitHub backup.'));
        onToast?.(data.message || tr('utilities.toastGhConnected', 'Connected to GitHub.'));
        await loadUtilitiesState();
        paint();
      } catch (err) {
        onToast?.(err.message);
      }
    });

    containerEl.querySelector('#ghDeviceStartForm')?.addEventListener('submit', async (ev) => {
      ev.preventDefault();
      const clientId = containerEl.querySelector('#ghDeviceClientId')?.value || '';
      const repo = containerEl.querySelector('#ghDeviceRepo')?.value || '';
      try {
        const res = await fetch('/api/github-backup/device/start', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ clientId }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || tr('utilities.errDeviceStart', 'Could not start Device Flow.'));
        state.deviceSession = { ...data, clientId, repo };
        paint();
      } catch (err) {
        onToast?.(err.message);
      }
    });

    containerEl.querySelector('#ghDevicePollBtn')?.addEventListener('click', async () => {
      if (!state.deviceSession) return;
      try {
        const res = await fetch('/api/github-backup/device/poll', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            clientId: state.deviceSession.clientId,
            deviceCode: state.deviceSession.deviceCode,
            repo: state.deviceSession.repo,
          }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || tr('utilities.errDevicePoll', 'Device Flow poll failed.'));
        if (data.pending) {
          onToast?.(data.message);
          return;
        }
        state.deviceSession = null;
        onToast?.(data.message || tr('utilities.toastGhConnected', 'Connected to GitHub.'));
        await loadUtilitiesState();
        paint();
      } catch (err) {
        onToast?.(err.message);
      }
    });

    containerEl.querySelector('#ghPushBackupBtn')?.addEventListener('click', async () => {
      try {
        const res = await fetch('/api/github-backup/push', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ projectDir, label: getCurrentLocale() === 'vi' ? 'Sao lưu GitHub' : 'GitHub backup' }),
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(data.error || tr('utilities.errPushGh', 'Could not push backup to GitHub.'));
        onToast?.(data.message || tr('utilities.toastGhPushed', 'Pushed backup to GitHub.'));
        await loadUtilitiesState();
        paint();
      } catch (err) {
        onToast?.(err.message);
      }
    });

    containerEl.querySelector('#ghRefreshListBtn')?.addEventListener('click', async () => {
      await loadUtilitiesState();
      paint();
    });

    containerEl.querySelector('#ghDisconnectBtn')?.addEventListener('click', async () => {
      await fetch('/api/github-backup/disconnect', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
      state.deviceSession = null;
      onToast?.(tr('utilities.toastGhDisconnected', 'Disconnected local GitHub backup token.'));
      await loadUtilitiesState();
      paint();
    });

    containerEl.querySelectorAll('.gh-restore-btn').forEach((btn) => {
      btn.addEventListener('click', async () => {
        btn.disabled = true;
        try {
          const res = await fetch('/api/github-backup/restore', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ backupPath: btn.dataset.backupPath, projectDir }),
          });
          const data = await res.json().catch(() => ({}));
          if (!res.ok) throw new Error(data.error || tr('utilities.errRestoreGh', 'Could not restore GitHub backup.'));
          onToast?.(data.message || tr('utilities.toastGhRestored', 'Restored from GitHub.'));
          await loadUtilitiesState();
          paint();
          onScanReload?.();
        } catch (err) {
          btn.disabled = false;
          onToast?.(err.message);
        }
      });
    });
  }

  function paint() {
    containerEl.innerHTML = renderHtml();
    wireHandlers();
  }

  try {
    await loadUtilitiesState();
    paint();
  } catch (err) {
    containerEl.innerHTML = `<section class="card"><div class="empty-state"><strong>${escapeHtml(tr('utilities.errLoad', 'Could not load Utilities'))}</strong>${escapeHtml(err.message)}</div></section>`;
  }
}
