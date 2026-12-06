import fs from 'node:fs/promises';
import path from 'node:path';
import { createBackup } from './backups.mjs';
import { parseFrontmatter } from './yaml-lite.mjs';

export const VALID_TRIGGERS = ['always_on', 'model_decision', 'glob', 'manual'];
const INSTRUCTION_FILENAMES = new Set(['GEMINI.md', 'AGENTS.md', 'CLAUDE.md']);

export async function readRuleDocument(filePath) {
  const raw = await fs.readFile(filePath, 'utf8');
  const baseName = path.basename(filePath);
  const isInstruction = INSTRUCTION_FILENAMES.has(baseName);
  const parsed = parseFrontmatter(raw);

  return {
    filePath,
    name: baseName,
    kind: isInstruction ? 'instruction' : 'rule',
    trigger: isInstruction ? null : parsed.frontmatter.trigger || 'always_on',
    description: isInstruction ? '' : parsed.frontmatter.description || '',
    globs: isInstruction ? '' : parsed.frontmatter.globs || '',
    body: isInstruction && !parsed.hasFrontmatter ? raw : parsed.body,
    sizeBytes: Buffer.byteLength(raw, 'utf8'),
  };
}

/**
 * Validates and safely saves a rule or instruction file with an automatic `.bak` backup.
 */
export async function saveRuleDocument({ filePath, kind, trigger, description, globs, body, backupDir }) {
  const baseName = path.basename(filePath);
  const isInstruction = kind === 'instruction' || INSTRUCTION_FILENAMES.has(baseName);
  const cleanBody = String(body ?? '').replace(/^\r?\n+/, '');

  let finalText;
  if (isInstruction) {
    if (/^---\r?\n[\s\S]*?\r?\n---/.test(cleanBody.trimStart())) {
      throw new Error(`${baseName} must stay plain Markdown without a "---" YAML header block.`);
    }
    finalText = cleanBody.endsWith('\n') ? cleanBody : `${cleanBody}\n`;
  } else {
    if (!VALID_TRIGGERS.includes(trigger)) {
      throw new Error('Please choose a valid trigger: always_on, model_decision, glob, or manual.');
    }
    const headerLines = ['---', `trigger: ${trigger}`];
    if (description && String(description).trim()) {
      headerLines.push(`description: ${String(description).trim().replace(/\r?\n/g, ' ')}`);
    }
    if (trigger === 'glob' && globs && String(globs).trim()) {
      headerLines.push(`globs: ${String(globs).trim().replace(/\r?\n/g, ' ')}`);
    }
    headerLines.push('---', '');
    finalText = `${headerLines.join('\n')}${cleanBody.endsWith('\n') ? cleanBody : `${cleanBody}\n`}`;
  }

  const backupPath = await createBackup(filePath, backupDir);
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  await fs.writeFile(filePath, finalText, 'utf8');

  return {
    filePath,
    backupPath,
    sizeBytes: Buffer.byteLength(finalText, 'utf8'),
  };
}
