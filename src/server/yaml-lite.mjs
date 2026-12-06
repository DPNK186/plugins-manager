/**
 * Deterministic, zero-dependency YAML frontmatter parser for SKILL.md and rules/*.md.
 */

function stripQuotes(value) {
  const trimmed = value.trim();
  if (
    (trimmed.startsWith('"') && trimmed.endsWith('"')) ||
    (trimmed.startsWith("'") && trimmed.endsWith("'"))
  ) {
    return trimmed.slice(1, -1);
  }
  return trimmed;
}

/**
 * Parses leading `--- ... ---` YAML frontmatter from Markdown content.
 * Supports single-line `key: value` and block scalars (`>`, `>-`, `|`, `|-`).
 */
export function parseFrontmatter(markdown) {
  const text = typeof markdown === 'string' ? markdown : '';
  const match = text.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/);
  if (!match) {
    return {
      hasFrontmatter: false,
      frontmatter: {},
      body: text,
      warnings: [],
    };
  }

  const rawYaml = match[1];
  const body = match[2].replace(/^\r?\n+/, '');
  const frontmatter = {};
  const warnings = [];
  const lines = rawYaml.split(/\r?\n/);

  let activeBlockKey = null;
  let activeBlockStyle = null;
  let activeBlockLines = [];

  const flushBlock = () => {
    if (!activeBlockKey) return;
    const cleaned = activeBlockLines.map((line) => line.trim()).filter(Boolean);
    frontmatter[activeBlockKey] =
      activeBlockStyle && activeBlockStyle.startsWith('|')
        ? cleaned.join('\n')
        : cleaned.join(' ');
    activeBlockKey = null;
    activeBlockStyle = null;
    activeBlockLines = [];
  };

  for (const line of lines) {
    if (activeBlockKey) {
      if (/^\s+/.test(line) || line.trim() === '') {
        activeBlockLines.push(line);
        continue;
      }
      flushBlock();
    }

    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;

    const kvMatch = line.match(/^([A-Za-z0-9_.-]+)\s*:\s*(.*)$/);
    if (!kvMatch) continue;

    const key = kvMatch[1];
    const rawVal = kvMatch[2].trim();

    if (/^[>|][+-]?$/.test(rawVal)) {
      activeBlockKey = key;
      activeBlockStyle = rawVal;
      activeBlockLines = [];
    } else if (rawVal === 'true') {
      frontmatter[key] = true;
    } else if (rawVal === 'false') {
      frontmatter[key] = false;
    } else {
      frontmatter[key] = stripQuotes(rawVal);
    }
  }

  flushBlock();

  return {
    hasFrontmatter: true,
    frontmatter,
    body,
    warnings,
  };
}
