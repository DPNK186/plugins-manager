import fs from 'node:fs/promises';
import path from 'node:path';

/**
 * Creates a timestamped `.bak` copy of a file before overwriting it.
 * Returns the backup path, or null if the source file did not exist.
 */
export async function createBackup(filePath, backupDir) {
  try {
    await fs.access(filePath);
  } catch {
    return null;
  }

  await fs.mkdir(backupDir, { recursive: true });
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  const baseName = path.basename(filePath);
  const backupPath = path.join(backupDir, `${baseName}.${stamp}.bak`);
  await fs.copyFile(filePath, backupPath);
  return backupPath;
}
