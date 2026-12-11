import { tr, applyStaticTranslations } from './i18n.js';

function escapeHtml(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

/**
 * Renders the initial shell for the Updates tab inside the Install modal.
 */
export function renderUpdatesTabShell() {
  return `
    <div class="lb-shell">
      <p class="helper-text">
        <span data-i18n="updates.descPrefix">${escapeHtml(tr('updates.descPrefix', 'Checks linked GitHub repositories on demand, creates a'))}</span> <code>.bak</code> <span data-i18n="updates.descSuffix">${escapeHtml(tr('updates.descSuffix', 'safety copy first, and blocks pulls if you have unsaved local edits.'))}</span>
      </p>
      <div class="card-actions" style="justify-content: space-between; align-items: center;">
        <div class="card-actions">
          <button id="checkUpdatesBtn" class="secondary-btn" type="button" data-i18n="updates.checkBtn">${escapeHtml(tr('updates.checkBtn', 'Check for Updates'))}</button>
          <button id="selectAllUpdatesBtn" class="secondary-btn btn-subtle mini-btn" type="button" disabled data-i18n="updates.selectAllBtn">${escapeHtml(tr('updates.selectAllBtn', 'Select All'))}</button>
          <button id="applyUpdatesBtn" class="primary-btn" type="button" disabled data-i18n="updates.applyBtn">${escapeHtml(tr('updates.applyBtn', 'Update Selected'))}</button>
        </div>
        <span id="updatesTabStatusBadge" class="badge badge-off" data-i18n="updates.notCheckedYet">${escapeHtml(tr('updates.notCheckedYet', 'Not Checked Yet'))}</span>
      </div>
      <div id="updatesTabResults">
        <div class="empty-state">
          <strong>${escapeHtml(tr('updates.emptyTitle', 'Check your linked GitHub tools selectively'))}</strong>
          ${escapeHtml(tr('updates.emptyBodyPrefix', 'Click'))} <strong>${escapeHtml(tr('updates.checkBtn', 'Check for Updates'))}</strong> ${escapeHtml(tr('updates.emptyBodySuffix', 'to compare local folders with GitHub without touching anything automatically.'))}
        </div>
      </div>
    </div>
  `;
}

/**
 * Mounts and wires the Updates sub-tab inside the Install modal.
 */
export function initUpdatesTab({
  containerEl,
  getProjectDir,
  getUpdatesState = null,
  onUpdatesChanged = null,
  onUpdated = null,
  onToast = null,
}) {
  if (!containerEl) return null;

  const checkBtn = containerEl.querySelector('#checkUpdatesBtn');
  const selectAllBtn = containerEl.querySelector('#selectAllUpdatesBtn');
  const applyBtn = containerEl.querySelector('#applyUpdatesBtn');
  const statusBadge = containerEl.querySelector('#updatesTabStatusBadge');
  const resultsEl = containerEl.querySelector('#updatesTabResults');

  let localUpdatesState = getUpdatesState?.() || null;

  function syncApplyBtn() {
    if (!applyBtn) return;
    const enabledBoxes = Array.from(containerEl.querySelectorAll('.update-select-check:not(:disabled)'));
    const checkedCount = enabledBoxes.filter((cb) => cb.checked).length;
    applyBtn.disabled = checkedCount === 0;
    if (selectAllBtn) {
      selectAllBtn.disabled = enabledBoxes.length === 0;
      const allSelected = enabledBoxes.length > 0 && checkedCount === enabledBoxes.length;
      selectAllBtn.textContent = allSelected
        ? tr('updates.clearSelectionBtn', 'Clear Selection')
        : tr('updates.selectAllBtn', 'Select All');
    }
  }

  function renderResults(stateOverride = undefined) {
    if (stateOverride !== undefined) {
      localUpdatesState = stateOverride;
    } else if (typeof getUpdatesState === 'function') {
      localUpdatesState = getUpdatesState();
    }
    const updatesState = localUpdatesState;
    const items = Array.isArray(updatesState?.items) ? updatesState.items : [];
    const availableCount = items.filter((i) => i.updateAvailable).length;
    const autoUpdatableCount = items.filter((i) => i.updateAvailable && i.canAutoUpdate).length;

    if (statusBadge) {
      let badgeText = tr('updates.notCheckedYet', 'Not Checked Yet');
      let badgeClass = 'badge-off';
      if (updatesState?.rateLimited) {
        badgeText = tr('updates.rateLimitWait', 'Rate Limit Wait');
        badgeClass = 'badge-warn';
      } else if (updatesState) {
        badgeText = availableCount === 1
          ? tr('updates.countOne', '1 Update')
          : availableCount > 1
            ? tr('updates.countMany', '{count} Updates', { count: availableCount })
            : tr('updates.allUpToDate', 'All Up to Date');
        badgeClass = availableCount > 0 ? 'badge-accent' : 'badge-on';
      }
      statusBadge.className = `badge ${badgeClass}`;
      statusBadge.textContent = badgeText;
    }

    if (!resultsEl) return;
    if (!updatesState) {
      resultsEl.innerHTML = `
        <div class="empty-state">
          <strong>${escapeHtml(tr('updates.emptyTitle', 'Check your linked GitHub tools selectively'))}</strong>
          ${escapeHtml(tr('updates.emptyBodyPrefix', 'Click'))} <strong>${escapeHtml(tr('updates.checkBtn', 'Check for Updates'))}</strong> ${escapeHtml(tr('updates.emptyBodySuffix', 'to compare local folders with GitHub without touching anything automatically.'))}
        </div>`;
      syncApplyBtn();
      return;
    }

    const warningHtml = updatesState.warning
      ? `<div class="warning-box" style="margin-bottom:8px;">${escapeHtml(updatesState.warning)}</div>`
      : '';
    const applySummaryHtml = updatesState.applyResult
      ? `<div class="advisor-ok" style="margin-bottom:8px;flex-direction:column;align-items:flex-start;">
           <strong>${escapeHtml(tr('updates.runSummary', 'Update run complete: {updated} updated, {blocked} blocked, {failed} failed.', { updated: updatesState.applyResult.updatedCount, blocked: updatesState.applyResult.blockedCount, failed: updatesState.applyResult.failedCount }))}</strong>
           <ul class="academy-list">
             ${(updatesState.applyResult.results || [])
               .map((r) => `<li><strong>${escapeHtml(r.name)}:</strong> ${escapeHtml(r.message)}</li>`)
               .join('')}
           </ul>
         </div>`
      : '';

    const manualOnlyHintHtml =
      availableCount > 0 && autoUpdatableCount === 0
        ? `<div class="warning-box" style="margin-bottom:8px;">${escapeHtml(tr('updates.manualOnlyHint', 'All {count} available update(s) are in non-git folders (installed via Marketplace or ZIP), so checkboxes for automatic git pull are locked. Open their GitHub link or reinstall via Local / Online tab.', { count: availableCount }))}</div>`
        : '';

    const rowsHtml =
      items.length === 0
        ? `<div class="empty-state"><strong>${escapeHtml(tr('updates.noLinkedTitle', 'No GitHub-linked plugins or skills found yet.'))}</strong>${escapeHtml(tr('updates.noLinkedBody', 'Link a GitHub repo from the Health Repo Recovery panel to check updates here.'))}</div>`
        : `<div class="hog-list">
            ${items
              .map((item) => {
                const statusLabel = item.updateAvailable
                  ? item.canAutoUpdate
                    ? `<span class="badge badge-accent">${escapeHtml(tr('updates.statusReady', 'Update Ready'))}</span>`
                    : `<span class="badge badge-warn">${escapeHtml(tr('updates.statusDirty', 'Manual / Dirty'))}</span>`
                  : `<span class="badge badge-on">${escapeHtml(tr('updates.statusUpToDate', 'Up to Date'))}</span>`;
                const scopeBadge = item.scope
                  ? `<span class="badge badge-off">${escapeHtml(item.scope === 'project' ? tr('switcher.scopeProject', 'This Project') : tr('common.global', 'Global'))}</span>`
                  : '';
                const refsText = item.localRef
                  ? item.remoteRef && item.remoteRef !== item.localRef
                    ? `${item.localRef} -> ${item.remoteRef}`
                    : `${item.localRef}`
                  : item.remoteRef || tr('updates.noGitRef', 'No git ref');
                const repoLinkHtml = item.repoUrl
                  ? `<a class="repo-link" href="${escapeHtml(item.repoUrl)}" target="_blank" rel="noopener noreferrer">${escapeHtml(item.repo)} ↗</a>`
                  : escapeHtml(item.repo);
                return `
                  <div class="hog-row update-row">
                    <label class="update-check-label">
                      <input
                        type="checkbox"
                        class="update-select-check"
                        value="${escapeHtml(item.key)}"
                        ${item.canAutoUpdate && item.updateAvailable ? 'checked' : ''}
                        ${item.canAutoUpdate && item.updateAvailable ? '' : 'disabled'}
                      />
                      <span class="hog-info">
                        <strong>${escapeHtml(item.name)} ${scopeBadge}</strong>
                        <span>${repoLinkHtml} • ${escapeHtml(refsText)}</span>
                        <span class="muted">${escapeHtml(item.reason)}</span>
                      </span>
                    </label>
                    <div class="subskill-actions">
                      ${
                        item.updateAvailable && !item.canAutoUpdate && item.repoUrl
                          ? `<a class="secondary-btn btn-subtle mini-btn" href="${escapeHtml(item.repoUrl)}" target="_blank" rel="noopener noreferrer">${escapeHtml(tr('crossProject.openLink', 'Link ↗'))}</a>`
                          : ''
                      }
                      ${statusLabel}
                    </div>
                  </div>`;
              })
              .join('')}
          </div>`;

    const dialogEl = containerEl.closest?.('.modal-dialog');
    const prevTop = dialogEl ? dialogEl.scrollTop : 0;
    resultsEl.innerHTML = `${warningHtml}${manualOnlyHintHtml}${applySummaryHtml}${rowsHtml}`;
    resultsEl.querySelectorAll('.update-select-check').forEach((cb) => {
      cb.addEventListener('change', syncApplyBtn);
    });
    syncApplyBtn();
    if (dialogEl) dialogEl.scrollTop = prevTop;
  }

  async function runCheck() {
    if (!checkBtn) return;
    checkBtn.disabled = true;
    checkBtn.textContent = tr('common.checking', 'Checking...');
    try {
      const projectDir = getProjectDir?.() || '';
      const r = await fetch('/api/updates/check', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ projectDir }),
      });
      const out = await r.json();
      if (!r.ok) throw new Error(out.error || tr('updates.errCheck', 'Could not check GitHub updates.'));
      onUpdatesChanged?.(out);
      renderResults(out);
      const avail = (out.items || []).filter((i) => i.updateAvailable).length;
      if (out.warning) onToast?.(out.warning);
      else onToast?.(
        avail === 1
          ? tr('updates.toastFoundOne', 'Found 1 available update.')
          : avail > 1
            ? tr('updates.toastFoundMany', 'Found {count} available updates.', { count: avail })
            : tr('updates.toastAllUpToDate', 'All checked GitHub items are up to date.')
      );
    } catch (err) {
      onToast?.(err.message);
    } finally {
      checkBtn.disabled = false;
      checkBtn.textContent = tr('updates.checkBtn', 'Check for Updates');
    }
  }

  checkBtn?.addEventListener('click', runCheck);

  applyBtn?.addEventListener('click', async () => {
    const keys = Array.from(containerEl.querySelectorAll('.update-select-check:checked')).map((el) => el.value);
    if (keys.length === 0) {
      onToast?.(tr('updates.toastSelectOne', 'Tick at least one update to apply.'));
      return;
    }
    applyBtn.disabled = true;
    applyBtn.textContent = tr('common.updating', 'Updating...');
    try {
      const projectDir = getProjectDir?.() || '';
      const r = await fetch('/api/updates/apply', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ keys, projectDir }),
      });
      const out = await r.json();
      if (!r.ok) throw new Error(out.error || tr('updates.errApply', 'Could not apply selected updates.'));
      const nextUpdates = { ...(localUpdatesState || {}), applyResult: out };
      onUpdatesChanged?.(nextUpdates);
      renderResults(nextUpdates);
      onToast?.(
        out.blockedCount
          ? tr('updates.toastAppliedBlocked', 'Updated {updated} item(s), {blocked} blocked (local edits).', { updated: out.updatedCount, blocked: out.blockedCount })
          : tr('updates.toastApplied', 'Updated {updated} item(s).', { updated: out.updatedCount })
      );
      if (out.updatedCount > 0) {
        await onUpdated?.(out);
      }
    } catch (err) {
      onToast?.(err.message);
    } finally {
      applyBtn.textContent = tr('updates.applyBtn', 'Update Selected');
      syncApplyBtn();
    }
  });

  selectAllBtn?.addEventListener('click', () => {
    const enabledBoxes = Array.from(containerEl.querySelectorAll('.update-select-check:not(:disabled)'));
    const allSelected = enabledBoxes.length > 0 && enabledBoxes.every((cb) => cb.checked);
    enabledBoxes.forEach((cb) => {
      cb.checked = !allSelected;
    });
    syncApplyBtn();
  });

  renderResults();

  return {
    refreshView() {
      applyStaticTranslations(containerEl);
      selectAllBtn?.addEventListener('click', () => {
    const enabledBoxes = Array.from(containerEl.querySelectorAll('.update-select-check:not(:disabled)'));
    const allSelected = enabledBoxes.length > 0 && enabledBoxes.every((cb) => cb.checked);
    enabledBoxes.forEach((cb) => {
      cb.checked = !allSelected;
    });
    syncApplyBtn();
  });

  renderResults();
    },
    checkUpdates: runCheck,
  };
}
