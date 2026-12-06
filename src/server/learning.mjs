import fs from 'node:fs/promises';
import path from 'node:path';
import { parseFrontmatter } from './yaml-lite.mjs';
import { ts } from './i18n-server.mjs';

function cleanMarkdownLine(line) {
  return line
    .replace(/^[-*+]\s+/, '')
    .replace(/^\d+\.\s+/, '')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .trim();
}

function extractSections(body) {
  const paragraphs = [];
  const steps = [];
  const usageHints = [];
  let inUsageSection = false;
  let inStepsSection = false;

  for (const rawLine of body.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) continue;

    if (line.startsWith('#')) {
      const heading = line.replace(/^#+\s*/, '').toLowerCase();
      inUsageSection = /when to use|overview|purpose|about/.test(heading);
      inStepsSection = /step|workflow|how it works|process|checklist/.test(heading);
      continue;
    }

    if (/^(\d+\.|[-*+])\s+/.test(line)) {
      const cleaned = cleanMarkdownLine(line);
      if (cleaned) {
        if (inUsageSection) usageHints.push(cleaned);
        else if (inStepsSection || steps.length < 5) steps.push(cleaned);
      }
      continue;
    }

    if (!line.startsWith('```') && !line.startsWith('>')) {
      const cleaned = cleanMarkdownLine(line);
      if (cleaned) {
        if (inUsageSection) usageHints.push(cleaned);
        else paragraphs.push(cleaned);
      }
    }
  }

  return { paragraphs, steps: steps.slice(0, 5), usageHints: usageHints.slice(0, 4) };
}

/**
 * Builds a deterministic, plain-English walkthrough and copy-paste prompts from SKILL.md.
 */
export async function buildSkillWalkthrough({ skillDir, name, description, suggestedPrompts = [], lang = 'en' }) {
  let raw = '';
  try {
    raw = await fs.readFile(path.join(skillDir, 'SKILL.md'), 'utf8');
  } catch {
    // Missing SKILL.md
  }

  const parsed = parseFrontmatter(raw);
  const effectiveName = parsed.frontmatter.name || name || path.basename(skillDir || 'skill');
  const summary =
    parsed.frontmatter.description ||
    description ||
    ts(lang, 'server.learning.defaultSummary', {}, 'A specialized helper guide that teaches Antigravity how to handle a task cleanly.');

  const { paragraphs, steps, usageHints } = extractSections(parsed.body || '');

  const whenToUse =
    usageHints.length > 0
      ? usageHints
      : paragraphs.length > 0
        ? [paragraphs[0]]
        : [summary];

  const prompts = [];
  for (const p of suggestedPrompts) {
    if (typeof p === 'string' && p.trim()) prompts.push(p.trim());
  }
  if (prompts.length === 0) {
    prompts.push(ts(lang, 'server.learning.promptUse', { name: effectiveName }, `Use the ${effectiveName} skill to help me with this task in my project.`));
    prompts.push(ts(lang, 'server.learning.promptExplain', { name: effectiveName }, `Explain what ${effectiveName} checks before making any changes.`));
  }

  return {
    name: String(effectiveName),
    summary: String(summary),
    whenToUse,
    stepsPreview: steps.length > 0 ? steps : [ts(lang, 'server.learning.defaultStep', {}, 'Antigravity reads this guide automatically when your request matches its description.')],
    examplePrompts: prompts.slice(0, 3),
  };
}
