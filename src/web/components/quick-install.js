import { tr } from './i18n.js';

function escapeHtml(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

/**
 * Sets up the compact top Quick-Install Command & URL Bar with plain-English safety preview.
 */
export function initQuickInstallBar({
  inputEl,
  scopeEl,
  previewBtnEl,
  previewBoxEl,
  getProjectDir,
  onInstalled,
  onToast,
}) {
  async function showPreview() {
    const raw = inputEl.value.trim();
    if (!raw) {
      previewBoxEl.classList.add('hidden');
      onToast(tr('quickInstall.emptyInputToast', 'Paste a GitHub URL or install command first.'));
      return;
    }

    const res = await fetch('/api/quick-install/preview', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        input: raw,
        targetScope: scopeEl.value,
        projectDir: getProjectDir(),
      }),
    });
    const preview = await res.json();

    previewBoxEl.classList.remove('hidden');
    if (!preview.canExecute) {
      const closeLabel = escapeHtml(tr('common.close', 'Close'));
      previewBoxEl.innerHTML = `
        <div class="modal-header-bar" style="margin-bottom:6px;">
          <div class="warning-box" style="flex:1;">${escapeHtml(preview.error || tr('quickInstall.unrecognized', 'Could not recognize that command.'))}</div>
          <button id="qiCancelBtn" class="modal-close-btn" type="button" aria-label="${closeLabel}" title="${closeLabel}">✕</button>
        </div>
      `;
      previewBoxEl.querySelector('#qiCancelBtn').addEventListener('click', () => {
        previewBoxEl.classList.add('hidden');
      });
      return;
    }

    previewBoxEl.innerHTML = `
      <div class="qi-preview-body">
        <strong>${escapeHtml(tr('quickInstall.safePreviewTitle', 'Safe Preview — Nothing has run yet'))}</strong>
        <p class="item-desc">${escapeHtml(preview.summary)}</p>
        <div class="paths-list" style="margin:6px 0;">
          <div><span class="muted">${escapeHtml(tr('quickInstall.commandLabel', 'Command:'))}</span> <code>${escapeHtml(preview.commandLabel)}</code></div>
        </div>
        ${preview.caution ? `<div class="warning-box">${escapeHtml(preview.caution)}</div>` : ''}
        <div class="card-actions" style="margin-top:8px;">
          <button id="qiConfirmBtn" class="primary-btn" type="button">${escapeHtml(tr('quickInstall.confirmBtn', 'Confirm & Install'))}</button>
          <button id="qiCancelBtn" class="secondary-btn" type="button">${escapeHtml(tr('common.cancel', 'Cancel'))}</button>
        </div>
      </div>
    `;

    previewBoxEl.querySelector('#qiCancelBtn').addEventListener('click', () => {
      previewBoxEl.classList.add('hidden');
    });

    previewBoxEl.querySelector('#qiConfirmBtn').addEventListener('click', async (e) => {
      const btn = e.currentTarget;
      btn.disabled = true;
      btn.textContent = tr('common.installing', 'Installing...');
      try {
        const r = await fetch('/api/quick-install/run', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            input: raw,
            targetScope: scopeEl.value,
            projectDir: getProjectDir(),
            previewToken: preview.previewToken,
            confirmed: true,
          }),
        });
        const out = await r.json();
        if (!r.ok) {
          onToast(out.error || tr('quickInstall.installFailed', 'Install could not complete.'));
          btn.disabled = false;
          btn.textContent = tr('quickInstall.confirmBtn', 'Confirm & Install');
          return;
        }
        inputEl.value = '';
        previewBoxEl.classList.add('hidden');
        onToast(out.message || tr('quickInstall.installedOk', 'Installed successfully!'));
        onInstalled();
      } catch {
        onToast(tr('quickInstall.networkError', 'Could not finish running that installer.'));
        btn.disabled = false;
        btn.textContent = tr('quickInstall.confirmBtn', 'Confirm & Install');
      }
    });
  }

  previewBtnEl.addEventListener('click', showPreview);
  inputEl.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      showPreview();
    }
  });

  return {
    prefillAndPreview(command, targetScope = 'global') {
      inputEl.value = command;
      scopeEl.value = targetScope;
      showPreview();
      inputEl.scrollIntoView({ behavior: 'smooth', block: 'center' });
    },
  };
}
