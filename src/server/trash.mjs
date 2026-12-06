import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { moveDirSafe } from './toggles.mjs';

const execFileAsync = promisify(execFile);

export function getDefaultTrashDir() {
  return path.join(os.homedir(), '.local', 'share', 'Trash');
}

function encodeTrashInfo({ originalPath, deletedAt, label, kind }) {
  return [
    '[Trash Info]',
    `Path=${originalPath}`,
    `DeletionDate=${deletedAt}`,
    `X-Agy-Label=${label || path.basename(originalPath)}`,
    `X-Agy-Kind=${kind || 'item'}`,
    '',
  ].join('\n');
}

function parseTrashInfo(raw) {
  const info = {};
  for (const line of raw.split(/\r?\n/)) {
    const idx = line.indexOf('=');
    if (idx === -1) continue;
    info[line.slice(0, idx).trim()] = line.slice(idx + 1).trim();
  }
  return info;
}

/**
 * Safely moves a skill or plugin directory to the Trash (never permanently deletes).
 */
export async function moveToTrash({ targetPath, trashDir = getDefaultTrashDir(), label, kind = 'skill' }) {
  const resolved = path.resolve(targetPath);
  await fs.access(resolved);

  const filesDir = path.join(trashDir, 'files');
  const infoDir = path.join(trashDir, 'info');
  await fs.mkdir(filesDir, { recursive: true });
  await fs.mkdir(infoDir, { recursive: true });

  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const baseName = path.basename(resolved);
  const trashId = `${baseName}__${stamp}`;
  const destFilesPath = path.join(filesDir, trashId);
  const destInfoPath = path.join(infoDir, `${trashId}.trashinfo`);

  await moveDirSafe(resolved, destFilesPath);
  const deletedAt = new Date().toISOString();
  await fs.writeFile(
    destInfoPath,
    encodeTrashInfo({ originalPath: resolved, deletedAt, label: label || baseName, kind }),
    'utf8'
  );

  return { id: trashId, label: label || baseName, kind, originalPath: resolved, deletedAt };
}

/**
 * Lists all items currently in the Trash folder that were managed safely.
 */
export async function listTrash(trashDir = getDefaultTrashDir()) {
  const infoDir = path.join(trashDir, 'info');
  let entries = [];
  try {
    entries = await fs.readdir(infoDir);
  } catch {
    return [];
  }

  const items = [];
  for (const file of entries.sort().reverse()) {
    if (!file.endsWith('.trashinfo')) continue;
    const id = file.slice(0, -'.trashinfo'.length);
    const raw = await fs.readFile(path.join(infoDir, file), 'utf8');
    const info = parseTrashInfo(raw);
    if (!info.Path) continue;
    items.push({
      id,
      label: info['X-Agy-Label'] || path.basename(info.Path),
      kind: info['X-Agy-Kind'] || 'item',
      originalPath: info.Path,
      deletedAt: info.DeletionDate || '',
    });
  }
  return items;
}

/**
 * Restores a trashed item back to its original folder with 1 click.
 */
export async function restoreFromTrash({ trashDir = getDefaultTrashDir(), trashId }) {
  if (!trashId || trashId.includes('/') || trashId.includes('\\')) {
    throw new Error('Invalid trash item.');
  }
  const filesPath = path.join(trashDir, 'files', trashId);
  const infoPath = path.join(trashDir, 'info', `${trashId}.trashinfo`);

  const info = parseTrashInfo(await fs.readFile(infoPath, 'utf8'));
  if (!info.Path) {
    throw new Error('Could not find the original folder location for this item.');
  }

  try {
    await fs.access(info.Path);
    throw new Error('An item with the same name already exists in the original folder.');
  } catch (err) {
    if (err.message.includes('already exists')) throw err;
  }

  await moveDirSafe(filesPath, info.Path);
  await fs.rm(infoPath, { force: true });
  return { restoredTo: info.Path };
}

/**
 * Opens the WSL Trash folder in Windows 11 File Explorer so the user can empty it manually.
 */
export async function openTrashInExplorer(trashDir = getDefaultTrashDir()) {
  const filesDir = path.join(trashDir, 'files');
  await fs.mkdir(filesDir, { recursive: true });
  const { stdout } = await execFileAsync('wslpath', ['-w', filesDir], { timeout: 3000 });
  const winPath = stdout.trim();
  await execFileAsync('explorer.exe', [winPath], { timeout: 3000 }).catch(() => {
    // explorer.exe often exits with code 1 even when the window opens successfully
  });
  return { winPath };
}
