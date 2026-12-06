import fs from 'node:fs/promises';
import path from 'node:path';
import { ts, normalizeLang } from './i18n-server.mjs';

/**
 * Deterministic compatibility classifier (zero AI).
 * Returns { id: 'native' | 'universal' | 'ported', label, tooltip }.
 */
export function classifyCompatibility(item, kind = 'skill', lang = 'en') {
  const raw = String(item.rawText || '');

  if (kind === 'plugin') {
    if (item.hasSidecars || item.hasHooks || item.hasMcp || (Array.isArray(item.suggestedPrompts) && item.suggestedPrompts.length > 0)) {
      return {
        id: 'native',
        label: ts(lang, 'server.compat.native', {}, 'Native Antigravity'),
        tooltip: ts(lang, 'server.compat.nativePluginTip', {}, 'Built specifically for Antigravity (includes sidecars, hooks, MCP tools, or suggested prompts).'),
      };
    }
    if (/\.claude-plugin|gemini-extension|claude/i.test(raw)) {
      return {
        id: 'ported',
        label: ts(lang, 'server.compat.ported', {}, 'Ported'),
        tooltip: ts(lang, 'server.compat.portedPluginTip', {}, 'Converted or adapted from another AI tool format.'),
      };
    }
    return {
      id: 'universal',
      label: ts(lang, 'server.compat.universal', {}, 'Universal'),
      tooltip: ts(lang, 'server.compat.universalPluginTip', {}, 'Standard folder bundle that works cleanly across Antigravity and other agent tools.'),
    };
  }

  if (/\.claude-plugin|CLAUDE\.md|gemini-extension|\.cursor/i.test(raw)) {
    return {
      id: 'ported',
      label: ts(lang, 'server.compat.ported', {}, 'Ported'),
      tooltip: ts(lang, 'server.compat.portedSkillTip', {}, 'Adapted from another assistant (like Claude Code or Cursor) — works here, though some tips may mention another tool.'),
    };
  }

  if (
    item.hasScripts ||
    item.hasReferences ||
    /\/browser|antigravity|sidecar|aux_pane/i.test(raw)
  ) {
    return {
      id: 'native',
      label: ts(lang, 'server.compat.native', {}, 'Native Antigravity'),
      tooltip: ts(lang, 'server.compat.nativeSkillTip', {}, 'Tailored for Antigravity workflows, helper scripts, or reference guides.'),
    };
  }

  if (item.hasSkillMd) {
    return {
      id: 'universal',
      label: ts(lang, 'server.compat.universal', {}, 'Universal'),
      tooltip: ts(lang, 'server.compat.universalSkillTip', {}, 'Standard SKILL.md format—portable and works across Antigravity and compatible tools.'),
    };
  }

  return {
    id: 'ported',
    label: ts(lang, 'server.compat.ported', {}, 'Ported'),
    tooltip: ts(lang, 'server.compat.portedMissingSkillTip', {}, 'Missing a standard SKILL.md header; may need a quick look before relying on it.'),
  };
}

const FUNCTION_GROUPS = [
  {
    id: 'ui-design',
    label: 'UI & Design',
    keywords: [
      'ui', 'ux', 'css', 'tailwind', 'design', 'figma', 'theme', 'a11y',
      'accessibility', 'visual', 'layout', 'canvas', 'scroll', '3d', 'mobile', 'shadcn', 'portfolio',
    ],
  },
  {
    id: 'debugging',
    label: 'Debugging',
    keywords: [
      'debug', 'debugger', 'test', 'tdd', 'bug', 'error', 'trace', 'diagnose',
      'verify', 'verification', 'playwright', 'browser-testing', 'lint', 'validate', 'fix',
    ],
  },
  {
    id: 'automation',
    label: 'Automation',
    keywords: [
      'automate', 'automation', 'workflow', 'cron', 'schedule', 'webhook', 'zapier',
      'make', 'n8n', 'slack', 'sheets', 'calendar', 'shopify', 'stripe', 'airtable', 'notion', 'hubspot',
    ],
  },
  {
    id: 'research',
    label: 'Research',
    keywords: [
      'research', 'explore', 'literature', 'market', 'seo', 'analytics', 'sizing',
      'benchmark', 'audit', 'inspect', 'docs', 'documentation', 'discover', 'search',
    ],
  },
  {
    id: 'productivity',
    label: 'Productivity',
    keywords: [
      'plan', 'brainstorm', 'bookmark', 'focus', 'compact', 'summary', 'token',
      'prompt', 'copywriting', 'writing', 'notes', 'presentation', 'onboard', 'launch',
      'pricing', 'productivity', 'caveman', 'ponytail', 'agy-fast', 'powertools', 'usage',
    ],
  },
  {
    id: 'coding',
    label: 'Coding',
    keywords: [
      'code', 'coding', 'refactor', 'review', 'typescript', 'javascript', 'nextjs',
      'react', 'api', 'sql', 'postgres', 'database', 'build', 'sdk', 'backend',
      'frontend', 'architecture', 'git', 'mcp',
    ],
  },
];

const GROUP_LABEL_KEYS = {
  'ui-design': 'server.group.uiDesign',
  debugging: 'server.group.debugging',
  automation: 'server.group.automation',
  research: 'server.group.research',
  productivity: 'server.group.productivity',
  coding: 'server.group.coding',
  general: 'server.group.general',
};

/**
 * Deterministically assigns a plain-English Function Group based on item text, tags, and bundled skills.
 */
export function classifyFunctionGroup(item, lang = 'en') {
  const parts = [
    item.id,
    item.name,
    item.description,
    item.autoInfo,
    Array.isArray(item.keywords) ? item.keywords.join(' ') : '',
    Array.isArray(item.slashCommands) ? item.slashCommands.join(' ') : '',
    Array.isArray(item.skills) ? item.skills.map((s) => `${s.name} ${s.description}`).join(' ') : '',
  ];
  const text = parts.filter(Boolean).join(' ').toLowerCase();

  let best = { id: 'general', label: ts(lang, 'server.group.general', {}, 'General') };
  let bestScore = 0;

  for (const group of FUNCTION_GROUPS) {
    let score = 0;
    for (const kw of group.keywords) {
      const escaped = kw.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      if (new RegExp(`(^|[^a-z0-9])${escaped}([^a-z0-9]|$)`, 'i').test(text)) {
        score += 1;
      }
    }
    if (score > bestScore) {
      bestScore = score;
      best = {
        id: group.id,
        label: ts(lang, GROUP_LABEL_KEYS[group.id] || 'server.group.general', {}, group.label),
      };
    }
  }

  return best;
}

const OFFICIAL_OWNERS = new Set(['google', 'google-gemini', 'anthropics', 'anthropic', 'openai', 'antigravity']);
const POPULAR_SLUGS = new Set([
  'obra/superpowers',
  'roundpilot/superpowers-antigravity',
  'sickn33/agentic-awesome-skills',
  'juliusbrussee/caveman',
  'dietrichgebert/ponytail',
  'upstash/context7',
  'microsoft/playwright-mcp',
  'ink-q/agy-fast',
  'whitebr1ck/agy-powertools',
  'lnpandy/agy-bookmarks',
  'domush/antigravity-plugin-context-mode',
  'yuhuan-dev/antigravity-usage-monitor',
]);

/**
 * Classifies an item's publisher / source tier deterministically.
 */
export function classifyPublisherTier(item, lang = 'en') {
  const marketplace = String(item.installedFrom?.marketplace || '').toLowerCase();
  const installedId = String(item.installedFrom?.id || '').toLowerCase();
  const owner = String(item.github?.owner || '').toLowerCase();
  const repo = String(item.github?.repo || '').toLowerCase();
  const slug = owner && repo ? `${owner}/${repo}` : '';
  const authorText = `${typeof item.author === 'string' ? item.author : item.author?.name || ''} ${item.homepage || ''}`.toLowerCase();

  if (
    marketplace.includes('official') ||
    /google|anthropic|openai/.test(marketplace) ||
    /antigravity-plugins-official/.test(installedId) ||
    OFFICIAL_OWNERS.has(owner) ||
    /antigravity\.google|anthropic\.com|openai\.com/.test(authorText)
  ) {
    return {
      id: 'official',
      label: ts(lang, 'server.tier.official', {}, 'Official'),
      tooltip: ts(lang, 'server.tier.officialTip', {}, 'Built or published officially by Google Antigravity, Anthropic, or OpenAI.'),
    };
  }

  const stars = typeof item.github?.stars === 'number' ? item.github.stars : null;
  if (
    (stars !== null && stars >= 500) ||
    (slug && POPULAR_SLUGS.has(slug)) ||
    marketplace.includes('partners')
  ) {
    return {
      id: 'popular',
      label: ts(lang, 'server.tier.popular', {}, 'Popular Community'),
      tooltip: ts(lang, 'server.tier.popularTip', {}, 'Well-known community repository (500+ GitHub stars or curated ecosystem plugin).'),
    };
  }

  if (item.github?.repoUrl || (owner && repo)) {
    return {
      id: 'community',
      label: ts(lang, 'server.tier.community', {}, '3rd-Party / Solo Dev'),
      tooltip: ts(lang, 'server.tier.communityTip', {}, 'Community or independent developer repository linked from GitHub.'),
    };
  }

  return {
    id: 'local',
    label: ts(lang, 'server.tier.local', {}, 'Local Custom'),
    tooltip: ts(lang, 'server.tier.localTip', {}, 'Stored locally with no linked GitHub repository yet.'),
  };
}

const UNRELATED_DOMAIN_RE =
  /\b(seo|google-ads|shopify|hubspot|tiktok|instagram|newsletter|copywriting|grant-writing|podcast|mailchimp|adsense|salesforce)\b/i;

const MEGA_BUNDLE_SUBSKILL_THRESHOLD = 5;

const GOAL_SYNONYMS = {
  n8n: ['automation', 'workflow', 'webhook', 'zapier', 'make'],
  automation: ['automate', 'workflow', 'cron', 'schedule', 'webhook', 'n8n'],
  workflow: ['automation', 'automate', 'plan', 'pipeline'],
  seo: ['research', 'marketing', 'analytics', 'search', 'keyword', 'content'],
  marketing: ['seo', 'content', 'copywriting', 'ads', 'growth', 'newsletter'],
  content: ['writing', 'copywriting', 'marketing', 'blog', 'docs'],
  writing: ['content', 'copywriting', 'docs', 'markdown'],
  coding: ['code', 'refactor', 'review', 'build', 'api', 'backend', 'frontend', 'git'],
  review: ['code', 'audit', 'lint', 'quality', 'refactor'],
  debugging: ['debug', 'bug', 'error', 'trace', 'fix', 'test', 'testing', 'tdd'],
  bug: ['debug', 'debugging', 'error', 'fix', 'trace'],
  test: ['testing', 'tdd', 'playwright', 'vitest', 'jest', 'verify'],
  testing: ['test', 'tdd', 'playwright', 'vitest', 'jest', 'verify'],
  design: ['ui', 'ux', 'css', 'tailwind', 'layout', 'figma', 'visual'],
  ui: ['design', 'ux', 'css', 'tailwind', 'frontend', 'layout', 'a11y'],
  ux: ['ui', 'design', 'layout', 'accessibility', 'a11y'],
  frontend: ['ui', 'react', 'vue', 'css', 'tailwind', 'web', 'html'],
  backend: ['api', 'server', 'sql', 'database', 'postgres', 'node'],
  api: ['backend', 'server', 'rest', 'graphql', 'http'],
  database: ['sql', 'postgres', 'sqlite', 'prisma', 'schema'],
  sql: ['database', 'postgres', 'sqlite', 'query'],
  accessibility: ['a11y', 'aria', 'wcag', 'screen-reader', 'ui'],
  a11y: ['accessibility', 'aria', 'wcag', 'ui'],
  plan: ['planning', 'brainstorm', 'roadmap', 'spec', 'architect'],
  security: ['audit', 'auth', 'secrets', 'safe', 'vulnerability'],
  docs: ['documentation', 'readme', 'markdown', 'guide'],
  browser: ['playwright', 'web', 'e2e', 'screenshot'],
};

const GOAL_STOP_WORDS = new Set([
  'want', 'need', 'help', 'with', 'for', 'the', 'and', 'that', 'this', 'from',
  'into', 'make', 'build', 'create', 'app', 'project', 'tool', 'tools', 'some',
]);

export const PROJECT_DOMAINS = {
  coding: { id: 'coding', label: 'Coding / Software', shortLabel: 'Coding' },
  career: { id: 'career', label: 'Career / Resume / Job Search', shortLabel: 'Career' },
  marketing: { id: 'marketing', label: 'Marketing / SEO / Content', shortLabel: 'Marketing' },
  ops: { id: 'ops', label: 'Operations / Business / Data', shortLabel: 'Ops' },
  general: { id: 'general', label: 'General / Writing', shortLabel: 'General' },
};

export const PROJECT_DOMAIN_LIST = Object.values(PROJECT_DOMAINS);

export function getProjectDomainList(lang = 'en') {
  return PROJECT_DOMAIN_LIST.map((d) => ({
    id: d.id,
    label: ts(lang, `server.projectType.${d.id}`, {}, d.label),
    shortLabel: ts(lang, `server.projectType.${d.id}Short`, {}, d.shortLabel),
  }));
}

const CODE_FILE_EXT_RE =
  /\.(js|mjs|cjs|ts|tsx|jsx|py|go|rs|java|kt|rb|php|cs|cpp|c|h|vue|svelte|swift|dart|sh|sql|html|css)$/i;
const STRONG_CODE_MANIFESTS = new Set([
  'package.json',
  'tsconfig.json',
  'pyproject.toml',
  'requirements.txt',
  'cargo.toml',
  'go.mod',
  'pom.xml',
  'build.gradle',
  'gemfile',
  'composer.json',
  'makefile',
  'dockerfile',
  'cmakelists.txt',
  'vite.config.js',
  'vite.config.ts',
  'next.config.js',
  'next.config.mjs',
]);
const DOMAIN_SCAN_SKIP_DIRS = new Set([
  '.git',
  'node_modules',
  '.agents',
  '_disabled',
  '.local-data',
  'dist',
  'build',
  '.venv',
  '__pycache__',
  '.cache',
]);
const CAREER_RE =
  /\b(career|resume|cv|cover[-_\s]?letter|job[-_\s]?search|job[-_\s]?application|interview|linkedin|recruiter|salary|offer|career[-_\s]?ops)\b/i;
const MARKETING_RE =
  /\b(marketing|seo|campaign|newsletter|copywriting|social[-_\s]?media|google[-_\s]?ads|brand|content[-_\s]?calendar|landing[-_\s]?page|funnel|shopify|outreach)\b/i;
const OPS_RE =
  /\b(operations|ops|business|finance|budget|invoice|accounting|spreadsheet|quarterly|kpi|metrics|sales|crm|hr|onboarding|sop|runbook|proposal|contract|clients)\b/i;
const OPS_FILE_EXT_RE = /\.(xlsx|xls|csv|pptx)$/i;
const CODING_ONLY_ITEM_RE =
  /\b(code|coding|refactor|debug|debugger|tdd|typescript|javascript|react|nextjs|tailwind|ui[-_\s]?design|playwright|git|sql|postgres|prisma|docker|lint|compiler|sdk|api|backend|frontend|subagent|superpowers|open-code-review|caveman|ponytail|agy-fast|context-mode|rtk|headroom)\b/i;

const STACK_MARKERS = [
  { file: 'package.json', label: 'Node.js', signals: ['coding', 'node', 'javascript', 'debugging'] },
  { file: 'tsconfig.json', label: 'TypeScript', signals: ['coding', 'typescript'] },
  { file: 'requirements.txt', label: 'Python', signals: ['coding', 'python', 'debugging'] },
  { file: 'pyproject.toml', label: 'Python', signals: ['coding', 'python', 'debugging'] },
  { file: 'Cargo.toml', label: 'Rust', signals: ['coding', 'rust', 'debugging'] },
  { file: 'go.mod', label: 'Go', signals: ['coding', 'go', 'debugging'] },
  { file: 'Dockerfile', label: 'Docker', signals: ['coding', 'automation', 'docker'] },
  { file: 'index.html', label: 'Web HTML/UI', signals: ['ui-design', 'web', 'frontend'] },
];

async function readTextHead(filePath, maxChars = 4000) {
  try {
    const raw = await fs.readFile(filePath, 'utf8');
    return raw.slice(0, maxChars);
  } catch {
    return '';
  }
}

async function pathExistsSafe(targetPath) {
  try {
    await fs.access(targetPath);
    return true;
  } catch {
    return false;
  }
}

/**
 * Detects whether non-Antigravity coding assistants (Claude Code, Cursor, Windsurf) are present in the project.
 */
export async function detectOtherIdes(projectDir) {
  if (!projectDir) {
    return { claudeDetected: false, cursorDetected: false, windsurfDetected: false };
  }
  const [hasClaudeMd, hasClaudeDir, hasCursorDir, hasCursorRules, hasWindsurfRules] = await Promise.all([
    pathExistsSafe(path.join(projectDir, 'CLAUDE.md')),
    pathExistsSafe(path.join(projectDir, '.claude')),
    pathExistsSafe(path.join(projectDir, '.cursor')),
    pathExistsSafe(path.join(projectDir, '.cursorrules')),
    pathExistsSafe(path.join(projectDir, '.windsurfrules')),
  ]);
  return {
    claudeDetected: hasClaudeMd || hasClaudeDir,
    cursorDetected: hasCursorDir || hasCursorRules,
    windsurfDetected: hasWindsurfRules,
  };
}

/**
 * Deterministically classifies workspace domain without defaulting non-coding folders to Coding.
 */
export async function detectProjectDomain(projectDir, { overrideType = null, lang = 'en' } = {}) {
  const detectedMarkers = [];
  const addMarker = (m) => {
    if (!detectedMarkers.includes(m)) detectedMarkers.push(m);
  };
  const signals = new Set();
  const folderName = path.basename(projectDir || '').toLowerCase();
  const topNames = [];
  let hasCodeManifest = false;
  let hasCodeFiles = false;
  let hasGit = false;
  let careerScore = CAREER_RE.test(folderName) ? 3 : 0;
  let marketingScore = MARKETING_RE.test(folderName) ? 3 : 0;
  let opsScore = OPS_RE.test(folderName) ? 3 : 0;

  try {
    const topEntries = await fs.readdir(projectDir, { withFileTypes: true });
    for (const entry of topEntries) {
      if (entry.name === '.git') {
        hasGit = true;
        continue;
      }
      if (entry.isDirectory() && DOMAIN_SCAN_SKIP_DIRS.has(entry.name)) continue;
      if (entry.name.startsWith('.') && entry.name !== '.env') continue;
      topNames.push(entry.name);
      const lower = entry.name.toLowerCase();

      if (entry.isFile()) {
        if (STRONG_CODE_MANIFESTS.has(lower)) {
          hasCodeManifest = true;
          hasCodeFiles = true;
        }
        if (CODE_FILE_EXT_RE.test(lower)) hasCodeFiles = true;
        if (OPS_FILE_EXT_RE.test(lower)) opsScore += 2;
      } else if (entry.isDirectory()) {
        if (lower === 'src' || lower === 'lib' || lower === 'tests' || lower === 'app') {
          // Only count src/lib/tests/app if they actually contain code files
        }
        try {
          const children = await fs.readdir(path.join(projectDir, entry.name), { withFileTypes: true });
          for (const child of children.slice(0, 40)) {
            if (child.isDirectory() && DOMAIN_SCAN_SKIP_DIRS.has(child.name)) continue;
            topNames.push(`${entry.name}/${child.name}`);
            const childLower = child.name.toLowerCase();
            if (child.isFile()) {
              if (STRONG_CODE_MANIFESTS.has(childLower)) {
                hasCodeManifest = true;
                hasCodeFiles = true;
              }
              if (CODE_FILE_EXT_RE.test(childLower)) hasCodeFiles = true;
              if (OPS_FILE_EXT_RE.test(childLower)) opsScore += 1;
            }
          }
        } catch {
          // Ignore unreadable subdir
        }
      }
    }
  } catch {
    // Missing or unreadable projectDir
  }

  for (const name of topNames) {
    if (CAREER_RE.test(name)) careerScore += 2;
    if (MARKETING_RE.test(name)) marketingScore += 2;
    if (OPS_RE.test(name)) opsScore += 2;
  }

  const pkgRaw = await readTextHead(path.join(projectDir, 'package.json'));
  if (pkgRaw) {
    hasCodeManifest = true;
    hasCodeFiles = true;
    detectedMarkers.push('Node.js');
    signals.add('coding');
    signals.add('debugging');
    signals.add('node');
    signals.add('javascript');
    try {
      const pkg = JSON.parse(pkgRaw);
      const deps = Object.keys({ ...(pkg.dependencies || {}), ...(pkg.devDependencies || {}) }).join(' ').toLowerCase();
      if (/\b(react|next|vue|svelte|tailwind|three|vite)\b/.test(deps)) {
        addMarker(ts(lang, 'server.markers.frontendUi', {}, 'Frontend UI'));
        signals.add('ui-design');
        signals.add('frontend');
        signals.add('react');
      }
      if (/\b(playwright|vitest|jest|cypress|mocha)\b/.test(deps)) {
        addMarker(ts(lang, 'server.markers.automatedTests', {}, 'Automated Tests'));
        signals.add('playwright');
        signals.add('testing');
      }
      if (/\b(express|fastify|prisma|pg|sqlite|postgres)\b/.test(deps)) {
        addMarker(ts(lang, 'server.markers.backendApiDb', {}, 'Backend API / DB'));
        signals.add('api');
        signals.add('sql');
      }
    } catch {
      // Ignore malformed package.json
    }
  }

  for (const m of STACK_MARKERS) {
    if (m.file === 'package.json') continue;
    const exists = await pathExistsSafe(path.join(projectDir, m.file));
    if (exists) {
      hasCodeManifest = true;
      hasCodeFiles = true;
      if (!detectedMarkers.includes(m.label)) detectedMarkers.push(m.label);
      for (const s of m.signals) signals.add(s);
    }
  }

  const docsText = [
    await readTextHead(path.join(projectDir, 'GEMINI.md'), 2500),
    await readTextHead(path.join(projectDir, 'README.md'), 2500),
  ]
    .join('\n')
    .toLowerCase();

  if (CAREER_RE.test(docsText)) careerScore += 2;
  if (MARKETING_RE.test(docsText)) marketingScore += 2;
  if (OPS_RE.test(docsText)) opsScore += 2;

  const codingScore = (hasCodeManifest ? 5 : 0) + (hasCodeFiles ? 3 : 0);
  if (hasCodeFiles) {
    signals.add('coding');
    signals.add('debugging');
    if (/\b(ui|css|web|dashboard|browser|frontend)\b/.test(docsText)) {
      signals.add('ui-design');
      addMarker(ts(lang, 'server.markers.webUi', {}, 'Web UI'));
    }
    if (/\b(test|vitest|node --test|playwright)\b/.test(docsText)) signals.add('testing');
    if (detectedMarkers.length === 0) addMarker(ts(lang, 'server.markers.sourceCode', {}, 'Source Code'));
  }

  if (careerScore > 0) {
    addMarker(ts(lang, 'server.markers.careerFiles', {}, 'Career / Resume files'));
  }
  if (marketingScore > 0) {
    addMarker(ts(lang, 'server.markers.marketingFiles', {}, 'Marketing / Content files'));
  }
  if (opsScore > 0) {
    addMarker(ts(lang, 'server.markers.opsFiles', {}, 'Operations / Business files'));
  }

  let detectedType = 'general';
  const maxNonCode = Math.max(careerScore, marketingScore, opsScore);
  if (hasCodeFiles && (hasCodeManifest || codingScore >= maxNonCode)) {
    detectedType = 'coding';
  } else if (careerScore >= 2 && careerScore >= marketingScore && careerScore >= opsScore) {
    detectedType = 'career';
  } else if (marketingScore >= 2 && marketingScore >= opsScore) {
    detectedType = 'marketing';
  } else if (opsScore >= 2) {
    detectedType = 'ops';
  }

  const validOverride = typeof overrideType === 'string' && PROJECT_DOMAINS[overrideType] ? overrideType : null;
  const projectType = validOverride || detectedType;

  // Replace signals cleanly when the effective domain is non-coding
  if (projectType !== 'coding') {
    signals.clear();
    if (projectType === 'career') {
      for (const s of [
        'career', 'resume', 'cv', 'interview', 'job', 'cover-letter',
        'linkedin', 'salary', 'portfolio', 'writing', 'documents', 'presentations', 'humanizer', 'gdocs',
      ]) {
        signals.add(s);
      }
    } else if (projectType === 'marketing') {
      for (const s of [
        'marketing', 'seo', 'copywriting', 'content', 'growth', 'newsletter',
        'ads', 'analytics', 'social', 'localization', 'brand', 'writing', 'humanizer', 'email',
      ]) {
        signals.add(s);
      }
    } else if (projectType === 'ops') {
      for (const s of [
        'ops', 'operations', 'automation', 'workflow', 'sheets', 'gsheets', 'gdocs', 'gdrive',
        'gmail', 'calendar', 'notion', 'airtable', 'slack', 'stripe', 'data', 'analytics',
        'spreadsheet', 'documents', 'presentations', 'crm', 'finance', 'business',
      ]) {
        signals.add(s);
      }
    } else {
      for (const s of [
        'writing', 'notes', 'documents', 'presentations', 'summary', 'humanizer',
        'gdocs', 'gdrive', 'gmail', 'research', 'brainstorm', 'bookmark',
      ]) {
        signals.add(s);
      }
    }
  } else if (!signals.has('coding')) {
    signals.add('coding');
    signals.add('debugging');
  }

  return {
    projectType,
    detectedType,
    projectTypeLabel: ts(lang, `server.projectType.${projectType}`, {}, PROJECT_DOMAINS[projectType].label),
    detectedTypeLabel: ts(lang, `server.projectType.${detectedType}`, {}, PROJECT_DOMAINS[detectedType].label),
    isTypeOverridden: Boolean(validOverride && validOverride !== detectedType),
    detectedMarkers: Array.from(new Set(detectedMarkers)),
    signals,
    docsText,
    hasCodeFiles,
    hasGit,
  };
}

function isCodingOnlyCandidate(text, groupId) {
  if (groupId === 'coding' || groupId === 'debugging' || groupId === 'ui-design') return true;
  return CODING_ONLY_ITEM_RE.test(text);
}

/**
 * Deterministically inspects workspace files to match installed plugins/skills that fit this project vs look unrelated.
 */
export async function recommendSkillsForProject({ projectDir, scanResult, projectType = null, lang = 'en' }) {
  const domain = await detectProjectDomain(projectDir, { overrideType: projectType, lang });
  const {
    projectType: activeType,
    detectedType,
    projectTypeLabel,
    detectedTypeLabel,
    isTypeOverridden,
    detectedMarkers,
    signals,
    docsText,
  } = domain;

  const stackSummary =
    activeType === 'coding'
      ? detectedMarkers.length > 0
        ? ts(lang, 'server.smartSetup.stackCodingWithMarkers', { markers: detectedMarkers.join(', ') }, `Coding / Software workspace — detected ${detectedMarkers.join(', ')}.`)
        : ts(lang, 'server.smartSetup.stackCoding', {}, 'Coding / Software workspace.')
      : detectedMarkers.length > 0
        ? ts(lang, 'server.smartSetup.stackOtherWithMarkers', { typeLabel: projectTypeLabel, markers: detectedMarkers.join(', ') }, `${projectTypeLabel} workspace (detected ${detectedMarkers.join(', ')}).`)
        : ts(lang, 'server.smartSetup.stackOther', { typeLabel: projectTypeLabel }, `${projectTypeLabel} workspace (no code files detected).`);

  const candidates = [
    ...(scanResult?.plugins || []).map((p) => ({
      id: p.id,
      name: p.name,
      kind: 'plugin',
      scope: p.scope || 'global',
      enabled: Boolean(p.enabled),
      description: p.autoInfo || p.description || '',
      functionGroup: p.functionGroup || classifyFunctionGroup(p, lang),
      watchKey: p.watchKey || `plugin:${p.id}`,
      text: `${p.id} ${p.name} ${p.description} ${p.autoInfo || ''} ${(p.skills || []).map((s) => s.name).join(' ')}`.toLowerCase(),
    })),
    ...(scanResult?.globalSkills || []).map((s) => ({
      id: s.id,
      name: s.name,
      kind: 'skill',
      scope: 'global',
      enabled: Boolean(s.enabled),
      description: s.autoInfo || s.description || '',
      functionGroup: s.functionGroup || classifyFunctionGroup(s, lang),
      watchKey: s.watchKey || `skill:global:${s.id}`,
      text: `${s.id} ${s.name} ${s.description} ${s.autoInfo || ''}`.toLowerCase(),
    })),
    ...(scanResult?.projectSkills || []).map((s) => ({
      id: s.id,
      name: s.name,
      kind: 'skill',
      scope: 'project',
      enabled: Boolean(s.enabled),
      description: s.autoInfo || s.description || '',
      functionGroup: s.functionGroup || classifyFunctionGroup(s, lang),
      watchKey: s.watchKey || `skill:project:${projectDir}:${s.id}`,
      text: `${s.id} ${s.name} ${s.description} ${s.autoInfo || ''}`.toLowerCase(),
    })),
  ];

  const fits = [];
  const optional = [];
  const unrelated = [];

  const matchSignalsForText = (text) =>
    Array.from(signals).filter((sig) =>
      new RegExp(`(^|[^a-z0-9])${sig.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}([^a-z0-9]|$)`, 'i').test(text)
    );

  // Handpick individual sub-skills inside mega-bundles (skills.length >= 5)
  for (const p of scanResult?.plugins || []) {
    const bundleSkills = Array.isArray(p.skills) ? p.skills : [];
    if (bundleSkills.length < MEGA_BUNDLE_SUBSKILL_THRESHOLD) continue;

    const scoredSubs = [];
    for (const s of bundleSkills) {
      const subText = `${s.id} ${s.name} ${s.description || ''} ${s.autoInfo || ''}`.toLowerCase();
      const subGroup = s.functionGroup || classifyFunctionGroup(s, lang);
      if (activeType === 'coding' && UNRELATED_DOMAIN_RE.test(subText) && !docsText.includes(String(s.id).toLowerCase())) {
        continue;
      }
      const matchedKeywords = matchSignalsForText(subText);
      if (activeType !== 'coding') {
        if (matchedKeywords.length === 0) continue;
        if (isCodingOnlyCandidate(subText, subGroup.id) && matchedKeywords.length < 2) continue;
      }
      const groupBonus =
        activeType === 'coding' &&
        ((subGroup.id === 'ui-design' && signals.has('ui-design')) ||
          subGroup.id === 'coding' ||
          subGroup.id === 'debugging')
          ? 2
          : 0;
      const score = matchedKeywords.length * 3 + groupBonus;
      if (score <= 0) continue;

      scoredSubs.push({
        score,
        entry: {
          id: s.id,
          skillId: s.id,
          pluginId: p.id,
          pluginName: p.name,
          name: s.name || s.id,
          kind: 'plugin-skill',
          scope: p.scope || 'global',
          enabled: Boolean(p.enabled && !s.excludedInProject),
          excludedInProject: Boolean(s.excludedInProject),
          bundleSize: bundleSkills.length,
          description: s.autoInfo || s.description || '',
          functionGroup: subGroup,
          watchKey: s.learnKey || `plugin-skill:${p.id}:${s.id}`,
          fit: 'recommended',
          reason:
            matchedKeywords.length > 0
              ? ts(lang, 'server.smartSetup.handpickedKeywords', { plugin: p.name, count: bundleSkills.length, keywords: matchedKeywords.slice(0, 3).join(', ') }, `Handpicked from ${p.name} (${bundleSkills.length} skills): matches ${matchedKeywords.slice(0, 3).join(', ')}.`)
              : ts(lang, 'server.smartSetup.handpickedGroup', { plugin: p.name, group: subGroup.label }, `Handpicked from ${p.name}: fits your ${subGroup.label} workflow in this workspace.`),
        },
      });
    }

    scoredSubs.sort((a, b) => b.score - a.score || a.entry.name.localeCompare(b.entry.name));
    for (const pick of scoredSubs.slice(0, 4)) {
      fits.push(pick.entry);
    }

    if (scoredSubs.length === 0) {
      const bundleText = `${p.id} ${p.name} ${p.description} ${p.autoInfo || ''} ${bundleSkills.map((s) => s.name).join(' ')}`.toLowerCase();
      const bundleGroup = p.functionGroup || classifyFunctionGroup(p, lang);
      const bundleWatchKey = p.watchKey || `plugin:${p.id}`;
      if (
        (activeType === 'coding' && (UNRELATED_DOMAIN_RE.test(bundleText) || bundleGroup.id === 'research' || bundleGroup.id === 'automation')) ||
        (activeType !== 'coding' && isCodingOnlyCandidate(bundleText, bundleGroup.id))
      ) {
        unrelated.push({
          id: p.id,
          name: p.name,
          kind: 'plugin',
          scope: p.scope || 'global',
          enabled: Boolean(p.enabled),
          description: p.autoInfo || p.description || '',
          functionGroup: bundleGroup,
          watchKey: bundleWatchKey,
          fit: 'unrelated',
          reason:
            activeType === 'coding'
              ? ts(lang, 'server.smartSetup.megaUnrelatedCoding', { count: bundleSkills.length, group: bundleGroup.label }, `Mega-bundle (${bundleSkills.length} skills) focused on ${bundleGroup.label} — turn off unless needed here.`)
              : ts(lang, 'server.smartSetup.megaUnrelatedOther', { count: bundleSkills.length, typeLabel: projectTypeLabel }, `Coding/dev bundle (${bundleSkills.length} skills) — pause in a ${projectTypeLabel} workspace to keep context clean.`),
        });
      } else {
        optional.push({
          id: p.id,
          name: p.name,
          kind: 'plugin',
          scope: p.scope || 'global',
          enabled: Boolean(p.enabled),
          description: p.autoInfo || p.description || '',
          functionGroup: bundleGroup,
          watchKey: bundleWatchKey,
          fit: 'optional',
          reason: ts(lang, 'server.smartSetup.megaOptional', { count: bundleSkills.length }, `Large bundle (${bundleSkills.length} skills) — expand it and enable only the 1–2 sub-skills you need.`),
        });
      }
    }
  }

  for (const c of candidates) {
    if (c.kind === 'plugin') {
      const srcPlugin = (scanResult?.plugins || []).find((p) => p.id === c.id && (p.scope || 'global') === c.scope);
      if ((srcPlugin?.skills || []).length >= MEGA_BUNDLE_SUBSKILL_THRESHOLD) {
        continue;
      }
    }

    const groupId = c.functionGroup?.id || 'general';
    const matchedKeywords = matchSignalsForText(c.text);

    if (activeType !== 'coding') {
      const domainMatch = matchedKeywords.length > 0;
      const codingOnly = isCodingOnlyCandidate(c.text, groupId);
      if (domainMatch && (!codingOnly || matchedKeywords.some((kw) => ['career', 'resume', 'cv', 'marketing', 'seo', 'ops', 'gsheets', 'gdocs', 'gdrive', 'gmail', 'humanizer'].includes(kw)))) {
        fits.push({
          ...c,
          fit: 'recommended',
          reason: ts(lang, 'server.smartSetup.matchNonCoding', { typeLabel: projectTypeLabel, keywords: matchedKeywords.slice(0, 3).join(', ') }, `Matches your ${projectTypeLabel} workspace (${matchedKeywords.slice(0, 3).join(', ')}).`),
        });
      } else if (codingOnly || (activeType !== 'marketing' && UNRELATED_DOMAIN_RE.test(c.text))) {
        unrelated.push({
          ...c,
          fit: 'unrelated',
          reason: codingOnly
            ? ts(lang, 'server.smartSetup.unrelatedCodingTool', { typeLabel: projectTypeLabel }, `Software/coding tool — not needed inside a ${projectTypeLabel} workspace.`)
            : ts(lang, 'server.smartSetup.unrelatedOtherDomain', { typeLabel: projectTypeLabel }, `Focused on another domain — safe to keep Off in this ${projectTypeLabel} workspace.`),
        });
      } else {
        optional.push({
          ...c,
          fit: 'optional',
          reason: ts(lang, 'server.smartSetup.optionalHelper', {}, 'General helper — optional depending on how you like to work.'),
        });
      }
      continue;
    }

    if (UNRELATED_DOMAIN_RE.test(c.text) && !docsText.includes(c.id.toLowerCase())) {
      unrelated.push({
        ...c,
        fit: 'unrelated',
        reason: ts(lang, 'server.smartSetup.unrelatedMarketing', {}, 'Focused on marketing, SEO, or e-commerce workflows that were not found in this project.'),
      });
      continue;
    }

    const groupLabel = c.functionGroup?.label || ts(lang, 'server.group.coding', {}, 'Coding');
    if (matchedKeywords.length > 0 || (groupId === 'ui-design' && signals.has('ui-design')) || groupId === 'coding' || groupId === 'debugging') {
      fits.push({
        ...c,
        fit: 'recommended',
        reason:
          matchedKeywords.length > 0
            ? ts(lang, 'server.smartSetup.matchCodingKeywords', { group: groupLabel, keywords: matchedKeywords.slice(0, 3).join(', ') }, `Fits your ${groupLabel} workflow (${matchedKeywords.slice(0, 3).join(', ')}).`)
            : ts(lang, 'server.smartSetup.matchCodingGroup', { group: groupLabel }, `Fits your ${groupLabel} workflow in this workspace.`),
      });
    } else if (groupId === 'research' || groupId === 'automation') {
      unrelated.push({
        ...c,
        fit: 'unrelated',
        reason: ts(lang, 'server.smartSetup.unrelatedResearchAuto', { group: c.functionGroup?.label || groupId }, `Focused on ${c.functionGroup?.label || groupId} — likely unnecessary clutter unless you need it right now.`),
      });
    } else {
      optional.push({
        ...c,
        fit: 'optional',
        reason: ts(lang, 'server.smartSetup.optionalProductivity', {}, 'General productivity helper — optional depending on how you like to work.'),
      });
    }
  }

  const emptyFitsMessage =
    activeType === 'coding'
      ? ts(lang, 'server.smartSetup.emptyFitsCoding', {}, 'No stack-matched plugins/skills detected yet. Turn on a coding helper or use Cross-AI Setup below.')
      : ts(lang, 'server.smartSetup.emptyFitsOther', { typeLabel: projectTypeLabel }, `No installed plugins specifically match a ${projectTypeLabel} workspace — keep Global coding tools off or use Cross-AI Setup.`);

  return {
    projectType: activeType,
    detectedProjectType: detectedType,
    projectTypeLabel,
    detectedProjectTypeLabel: detectedTypeLabel,
    isTypeOverridden,
    availableProjectTypes: getProjectDomainList(lang),
    stackSummary,
    emptyFitsMessage,
    detectedMarkers,
    fits,
    optional,
    unrelated,
  };
}

function tokenizeGoalQuery(goalText) {
  const rawTokens = String(goalText || '')
    .toLowerCase()
    .split(/[^a-z0-9+_-]+/)
    .map((t) => t.trim())
    .filter((t) => t.length >= 2 && !GOAL_STOP_WORDS.has(t));

  const primary = Array.from(new Set(rawTokens));
  const expanded = new Set(primary);
  for (const tok of primary) {
    for (const syn of GOAL_SYNONYMS[tok] || []) {
      expanded.add(syn);
    }
  }
  return { primary, expanded: Array.from(expanded) };
}

function scoreGoalCandidate(haystack, primaryTerms, expandedTerms, isMegaBundle = false) {
  let score = 0;
  const matchedTerms = [];
  for (const term of expandedTerms) {
    const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp(`(^|[^a-z0-9])${escaped}([^a-z0-9]|$)`, 'i');
    if (re.test(haystack) || (term.length >= 3 && haystack.includes(term))) {
      const weight = primaryTerms.includes(term) ? 3 : 1;
      score += weight;
      if (!matchedTerms.includes(term)) matchedTerms.push(term);
    }
  }
  if (isMegaBundle && score > 0) {
    score = Math.max(1, score - 1);
  }
  return { score, matchedTerms };
}

/**
 * Matches a plain-English user goal against installed plugins, individual sub-skills, and standalone skills.
 */
export function matchGoalToItems({ goalText = '', scanResult = {}, lang = 'en' } = {}) {
  const cleanedGoal = String(goalText || '').trim();
  const { primary, expanded } = tokenizeGoalQuery(cleanedGoal);
  const matches = [];
  const inventoryLines = [];
  const isVi = normalizeLang(lang) === 'vi';
  const onWord = ts(lang, 'common.on', {}, 'On');
  const pausedWord = ts(lang, 'common.paused', {}, 'Paused');

  for (const p of scanResult?.plugins || []) {
    const bundleSkills = Array.isArray(p.skills) ? p.skills : [];
    const isMega = bundleSkills.length >= MEGA_BUNDLE_SUBSKILL_THRESHOLD;
    const pluginTags = Array.isArray(p.tags) ? p.tags.join(' ') : '';
    const pluginCmds = Array.isArray(p.slashCommands) ? p.slashCommands.join(' ') : '';
    const pluginHaystack = [
      p.id,
      p.name,
      p.description,
      p.autoInfo,
      pluginTags,
      pluginCmds,
      p.functionGroup?.label,
      isMega ? '' : bundleSkills.map((s) => `${s.name} ${s.description || ''}`).join(' '),
    ]
      .filter(Boolean)
      .join(' ')
      .toLowerCase();

    inventoryLines.push(`- Plugin: ${p.name} (${p.id}, ${p.enabled ? onWord : pausedWord})${bundleSkills.length ? ` [skills: ${bundleSkills.slice(0, 8).map((s) => s.id).join(', ')}]` : ''}`);

    const pRes = scoreGoalCandidate(pluginHaystack, primary, expanded, isMega);
    if (pRes.score > 0) {
      matches.push({
        kind: 'plugin',
        id: p.id,
        name: p.name,
        pluginId: p.id,
        pluginName: p.name,
        skillId: null,
        scope: p.scope || 'global',
        enabled: Boolean(p.enabled),
        watchKey: p.watchKey || `plugin:${p.id}`,
        score: pRes.score,
        matchedTerms: pRes.matchedTerms.slice(0, 4),
        reason: isMega
          ? ts(lang, 'server.goalFinder.megaReason', { count: bundleSkills.length, keywords: pRes.matchedTerms.slice(0, 3).join(', ') }, `Plugin bundle (${bundleSkills.length} skills) matches: ${pRes.matchedTerms.slice(0, 3).join(', ')}. Prefer enabling only the matching sub-skill below.`)
          : ts(lang, 'server.goalFinder.pluginReason', { keywords: pRes.matchedTerms.slice(0, 3).join(', ') }, `Matches your goal keywords: ${pRes.matchedTerms.slice(0, 3).join(', ')}.`),
      });
    }

    for (const s of bundleSkills) {
      const subCmds = Array.isArray(s.slashCommands) ? s.slashCommands.join(' ') : '';
      const subHaystack = [s.id, s.name, s.description, s.autoInfo, subCmds, s.functionGroup?.label]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      const sRes = scoreGoalCandidate(subHaystack, primary, expanded, false);
      if (sRes.score > 0) {
        matches.push({
          kind: 'plugin-skill',
          id: s.id,
          name: s.name || s.id,
          pluginId: p.id,
          pluginName: p.name,
          skillId: s.id,
          scope: p.scope || 'global',
          enabled: Boolean(p.enabled && !s.excludedInProject),
          watchKey: s.learnKey || `plugin-skill:${p.id}:${s.id}`,
          score: sRes.score + 1,
          matchedTerms: sRes.matchedTerms.slice(0, 4),
          reason: ts(lang, 'server.goalFinder.subskillReason', { plugin: p.name, keywords: sRes.matchedTerms.slice(0, 3).join(', ') }, `Sub-skill inside ${p.name}: matches ${sRes.matchedTerms.slice(0, 3).join(', ')}.`),
        });
      }
    }
  }

  for (const s of [...(scanResult?.globalSkills || []), ...(scanResult?.projectSkills || [])]) {
    const scope = s.scope || 'global';
    const scopeWord = scope === 'project' ? ts(lang, 'common.project', {}, 'Project') : ts(lang, 'common.global', {}, 'Global');
    const tagsText = Array.isArray(s.tags) ? s.tags.join(' ') : '';
    const cmdsText = Array.isArray(s.slashCommands) ? s.slashCommands.join(' ') : '';
    const haystack = [s.id, s.name, s.description, s.autoInfo, tagsText, cmdsText, s.functionGroup?.label]
      .filter(Boolean)
      .join(' ')
      .toLowerCase();

    inventoryLines.push(`- Skill: ${s.name} (${s.id}, ${scopeWord}, ${s.enabled ? onWord : pausedWord})`);

    const sRes = scoreGoalCandidate(haystack, primary, expanded, false);
    if (sRes.score > 0) {
      matches.push({
        kind: 'skill',
        id: s.id,
        name: s.name || s.id,
        pluginId: null,
        pluginName: null,
        skillId: s.id,
        scope,
        enabled: Boolean(s.enabled),
        watchKey: s.watchKey || `skill:${scope}:${s.id}`,
        score: sRes.score + 1,
        matchedTerms: sRes.matchedTerms.slice(0, 4),
        reason: ts(lang, 'server.goalFinder.skillReason', { scope: scopeWord, keywords: sRes.matchedTerms.slice(0, 3).join(', ') }, `${scopeWord} skill matches ${sRes.matchedTerms.slice(0, 3).join(', ')}.`),
      });
    }
  }

  matches.sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    const rank = (k) => (k === 'plugin-skill' ? 0 : k === 'skill' ? 1 : 2);
    if (rank(a.kind) !== rank(b.kind)) return rank(a.kind) - rank(b.kind);
    return a.name.localeCompare(b.name);
  });

  const topMatches = matches.slice(0, 8);
  const strength = topMatches.length === 0 ? 'empty' : topMatches[0].score < 4 ? 'weak' : 'strong';
  const askAiFallbackPrompt = isVi
    ? [
        `Tôi muốn thực hiện việc này trong Google Antigravity: "${cleanedGoal || 'Mô tả mục tiêu của tôi'}"`,
        '',
        'Đây là danh sách các Plugin và Skill đang cài trong không gian làm việc của tôi:',
        ...(inventoryLines.length > 0 ? inventoryLines.slice(0, 25) : ['- (Chưa có Plugin hoặc Skill riêng lẻ nào được cài)']),
        '',
        'Hãy giải thích nhẹ nhàng, dễ hiểu bằng tiếng Việt:',
        '1. Nên Bật 1–3 công cụ hoặc sub-skill nào có sẵn (và nên Tắt những mục nào không liên quan để tiết kiệm Context).',
        '2. Nếu chưa có mục nào thật sự khớp, hãy gợi ý 1–2 Skill chính thức hoặc cộng đồng gọn nhẹ mà tôi có thể tìm — hoặc cho biết Antigravity có sẵn lệnh tích hợp nào làm được mà không cần cài thêm Plugin.',
      ].join('\n')
    : [
        `I want to accomplish this in Google Antigravity: "${cleanedGoal || 'Describe my goal'}"`,
        '',
        'Here are the plugins and skills currently installed in my workspace:',
        ...(inventoryLines.length > 0 ? inventoryLines.slice(0, 25) : ['- (No plugins or standalone skills installed yet)']),
        '',
        'Please explain in calm, plain English:',
        '1. Which 1–3 installed tools or sub-skills I should turn On (and which unrelated ones I should leave Off to save context).',
        '2. If nothing installed fits well, recommend 1–2 lightweight official or community skills I can look for—or tell me if Antigravity built-ins can do it with zero extra plugins.',
      ].join('\n');

  return {
    goalText: cleanedGoal,
    strength,
    matches: topMatches,
    askAiFallbackPrompt,
  };
}
