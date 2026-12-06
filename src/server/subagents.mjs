import fs from 'node:fs/promises';
import path from 'node:path';
import { createBackup } from './backups.mjs';
import { moveDirSafe } from './toggles.mjs';

export const VALID_SUBAGENT_MODELS = ['inherit', 'flash', 'pro'];

function assertSafeAgentId(rawId) {
  const cleanId = String(rawId || '').replace(/\.md$/i, '').trim();
  if (!cleanId || cleanId.includes('/') || cleanId.includes('\\') || cleanId === '.' || cleanId === '..' || cleanId === '_disabled') {
    throw new Error('Invalid subagent name.');
  }
  return cleanId;
}

/**
 * Enables or disables a static subagent markdown file using a sibling `_disabled/` folder.
 */
export async function toggleStaticSubagent({ agentsDir, agentId, enabled }) {
  const cleanId = assertSafeAgentId(agentId);
  const fileName = `${cleanId}.md`;
  const activePath = path.join(agentsDir, fileName);
  const disabledPath = path.join(agentsDir, '_disabled', fileName);

  if (enabled) {
    await moveDirSafe(disabledPath, activePath);
  } else {
    await moveDirSafe(activePath, disabledPath);
  }
  return { agentId: cleanId, enabled: Boolean(enabled) };
}

/**
 * Updates or inserts `model:` in a static subagent's YAML frontmatter with an automatic `.bak` backup.
 */
export async function updateSubagentModel({ filePath, model, backupDir }) {
  const cleanModel = String(model || '').trim();
  if (!VALID_SUBAGENT_MODELS.includes(cleanModel)) {
    throw new Error('Please choose a valid model tier: inherit, flash, or pro.');
  }

  const raw = await fs.readFile(filePath, 'utf8');
  await createBackup(filePath, backupDir);

  const eol = raw.includes('\r\n') ? '\r\n' : '\n';
  const fmMatch = raw.match(/^---\r?\n([\s\S]*?)\r?\n---(\r?\n[\s\S]*)?$/);

  let nextText;
  if (fmMatch) {
    const fmLines = fmMatch[1].split(/\r?\n/);
    let replaced = false;
    const nextFmLines = fmLines.map((line) => {
      if (/^model\s*:/.test(line)) {
        replaced = true;
        return `model: ${cleanModel}`;
      }
      return line;
    });
    if (!replaced) {
      nextFmLines.push(`model: ${cleanModel}`);
    }
    const rest = fmMatch[2] ?? '';
    nextText = `---${eol}${nextFmLines.join(eol)}${eol}---${rest}`;
  } else {
    const baseName = path.basename(filePath, '.md');
    const body = raw.replace(/^\r?\n+/, '');
    nextText = `---${eol}name: ${baseName}${eol}model: ${cleanModel}${eol}---${eol}${eol}${body}`;
  }

  await fs.writeFile(filePath, nextText, 'utf8');
  return { filePath, model: cleanModel };
}
