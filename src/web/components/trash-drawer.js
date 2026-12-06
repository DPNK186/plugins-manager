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
 * Renders the Recently Deleted drawer with 1-click Restore and Show in File Explorer.
 */
export async function renderTrashDrawer({ listEl, countBadgeEl, onRestored, onToast }) {
  const res = await fetch('/api/trash');
  const data = await res.json();
  const items = Array.isArray(data.items) ? data.items : [];

  countBadgeEl.textContent = String(items.length);

  if (items.length === 0) {
    listEl.innerHTML = `<div class="empty-state"><strong>${escapeHtml(tr('trash.emptyTitle', 'Trash is empty'))}</strong>${escapeHtml(tr('trash.emptyBody', 'Items you remove are kept safely here until you decide to restore or empty them.'))}</div>`;
    return;
  }

  listEl.innerHTML = items
    .map(
      (item) => `
      <div class="trash-row">
        <div class="trash-info">
          <strong>${escapeHtml(item.label)}</strong>
          <span class="muted">${escapeHtml(item.kind)} &middot; ${escapeHtml(tr('trash.wasIn', 'Was in {path}', { path: item.originalPath }))}</span>
        </div>
        <button class="secondary-btn restore-btn" data-trash-id="${escapeHtml(item.id)}" type="button">${escapeHtml(tr('common.restore', 'Restore'))}</button>
      </div>
    `
    )
    .join('');

  listEl.querySelectorAll('.restore-btn').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const trashId = btn.dataset.trashId;
      const r = await fetch('/api/trash/restore', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ trashId }),
      });
      const out = await r.json();
      if (!r.ok) {
        onToast(out.error || tr('trash.restoreError', 'Could not restore that item.'));
        return;
      }
      onToast(tr('toast.restoredTrash', 'Restored back to its original folder.'));
      await renderTrashDrawer({ listEl, countBadgeEl, onRestored, onToast });
      onRestored();
    });
  });
}
