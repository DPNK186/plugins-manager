import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { createBackup } from './backups.mjs';

async function readJsonSafe(filePath, fallback = null) {
  try {
    const raw = await fs.readFile(filePath, 'utf8');
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

async function writeJsonAtomic(filePath, data) {
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  const tmpPath = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  await fs.writeFile(tmpPath, `${JSON.stringify(data, null, 2)}\n`, 'utf8');
  await fs.rename(tmpPath, filePath);
}

const MAX_HISTORY_ENTRIES = 500;
const VALID_ACTIONS = new Set([
  'added',
  'cloned',
  'removed',
  'disabled',
  'enabled',
  'updated',
  'propagated',
]);

/**
 * Resolves the persistent activity history JSON path under `.local-data/`.
 */
export function getHistoryFilePath(localDataDir) {
  return path.join(localDataDir, 'activity-history.json');
}

/**
 * Reads the persisted activity history (newest first).
 */
export async function readActivityHistory(historyFile) {
  const data = await readJsonSafe(historyFile, null);
  const entries = Array.isArray(data?.entries) ? data.entries : [];
  return { entries };
}

/**
 * Appends a single activity event to `.local-data/activity-history.json`.
 */
export async function recordActivityEvent(historyFile, event = {}) {
  if (!historyFile) return { recorded: false, error: 'Missing historyFile path.' };
  const action = VALID_ACTIONS.has(event.action) ? event.action : 'updated';
  const kind = event.kind === 'plugin' ? 'plugin' : 'skill';
  const itemId = String(event.itemId || '').trim();
  if (!itemId) return { recorded: false, error: 'Missing itemId.' };

  const entry = {
    id: `evt_${Date.now()}_${crypto.randomBytes(3).toString('hex')}`,
    timestamp: event.timestamp || new Date().toISOString(),
    action,
    kind,
    itemId,
    name: String(event.name || itemId).trim(),
    author: event.author ? String(event.author).trim() : null,
    version: event.version ? String(event.version).trim() : null,
    sourceUrl: event.sourceUrl && /^https?:\/\//i.test(String(event.sourceUrl)) ? String(event.sourceUrl).trim() : null,
    scope: event.scope === 'global' ? 'global' : 'project',
    projectName: event.projectName ? String(event.projectName).trim() : null,
    projectDir: event.projectDir ? String(event.projectDir).trim() : null,
    details: event.details ? String(event.details).trim() : null,
  };

  try {
    const current = await readActivityHistory(historyFile);
    const nextEntries = [entry, ...current.entries].slice(0, MAX_HISTORY_ENTRIES);
    await writeJsonAtomic(historyFile, { updatedAt: entry.timestamp, entries: nextEntries });
    return { recorded: true, entry };
  } catch (err) {
    return { recorded: false, error: err.message };
  }
}

/**
 * Filters and queries activity history entries.
 */
export async function queryActivityHistory(historyFile, { action = 'all', kind = 'all', q = '', limit = 150 } = {}) {
  const { entries } = await readActivityHistory(historyFile);
  const query = String(q || '').trim().toLowerCase();
  const safeLimit = Math.max(1, Math.min(500, Number(limit) || 150));

  const filtered = entries.filter((e) => {
    if (action && action !== 'all' && e.action !== action) return false;
    if (kind && kind !== 'all' && e.kind !== kind) return false;
    if (query) {
      const hay = `${e.name || ''} ${e.itemId || ''} ${e.author || ''} ${e.projectName || ''} ${e.details || ''}`.toLowerCase();
      if (!hay.includes(query)) return false;
    }
    return true;
  });

  return {
    total: entries.length,
    filteredTotal: filtered.length,
    entries: filtered.slice(0, safeLimit),
  };
}

/**
 * Deletes a single history entry by id, or clears all entries with backup.
 */
export async function deleteActivityHistory(historyFile, { id = null, clearAll = false, backupDir = null } = {}) {
  const current = await readActivityHistory(historyFile);
  if (clearAll) {
    if (backupDir) await createBackup(historyFile, backupDir).catch(() => {});
    await writeJsonAtomic(historyFile, { updatedAt: new Date().toISOString(), entries: [] });
    return { removed: current.entries.length, remaining: 0 };
  }
  if (!id) {
    throw new Error('Specify an entry id or clearAll=true.');
  }
  const next = current.entries.filter((e) => e.id !== id);
  const removed = current.entries.length - next.length;
  if (removed > 0) {
    await writeJsonAtomic(historyFile, { updatedAt: new Date().toISOString(), entries: next });
  }
  return { removed, remaining: next.length };
}
