import fs from 'node:fs/promises';
import path from 'node:path';
import { createBackup } from './backups.mjs';
import { ts, normalizeLang } from './i18n-server.mjs';

export const HOOK_EVENTS = [
  'SessionStart',
  'PreToolUse',
  'PostToolUse',
  'PreInvocation',
  'PostInvocation',
  'Stop',
];

export const HOOK_EVENT_NOTES = {
  SessionStart: 'Runs once when a chat session starts, before any prompt or tool runs.',
  PreToolUse: 'Runs right before a tool call (can inspect or block risky commands).',
  PostToolUse: 'Runs after a tool finishes (useful for formatting, logging, or checks).',
  PreInvocation: 'Runs right before an AI turn or skill invocation starts.',
  PostInvocation: 'Runs right after an AI turn or skill invocation completes.',
  Stop: 'Runs when the AI finishes responding or a session stops.',
};

export const HOOKS_SAFETY_EXPLAINER =
  'Rules suggest; Hooks and Deny rules enforce. Permission precedence is always Deny > Ask > Allow.';

export const PERMISSION_PRESETS = {
  'safe-beginner': {
    id: 'safe-beginner',
    name: 'Safe Beginner',
    description:
      'Blocks destructive deletes, force-pushes, and secret files; asks before running commands or writing files.',
    config: {
      presetId: 'safe-beginner',
      defaultMode: 'ask',
      tools: {
        deny: [
          'rm -rf',
          'del /s /q',
          'Remove-Item -Recurse -Force',
          'git push --force',
          'git reset --hard',
          'read:.env',
          'read:*.pem',
          'read:*.key',
          'read:*credentials*',
        ],
        ask: ['bash:*', 'write:*', 'edit:*'],
        allow: ['read:*', 'search:*', 'git status'],
      },
      network: {
        mode: 'deny-by-default',
        allowDomains: ['github.com', 'docs.npmjs.com'],
        denyDomains: [],
      },
    },
  },
  'balanced-coding': {
    id: 'balanced-coding',
    name: 'Balanced Coding',
    description:
      'Allows everyday file edits and test runs while protecting secrets and asking before publishing or pushing.',
    config: {
      presetId: 'balanced-coding',
      defaultMode: 'ask',
      tools: {
        deny: [
          'rm -rf',
          'del /s /q',
          'Remove-Item -Recurse -Force',
          'git push --force',
          'git reset --hard',
          'read:.env',
          'read:*.pem',
          'read:*.key',
          'read:*credentials*',
        ],
        ask: ['git push', 'npm publish', 'docker:*'],
        allow: ['read:*', 'search:*', 'write:*', 'edit:*', 'npm test', 'node --test'],
      },
      network: {
        mode: 'allow-listed',
        allowDomains: ['github.com', 'registry.npmjs.org', 'pypi.org', 'developer.mozilla.org'],
        denyDomains: [],
      },
    },
  },
  'strict-read-only': {
    id: 'strict-read-only',
    name: 'Strict Read-Only',
    description:
      'Safest audit mode: allows reading files and searching only, and blocks edits, shell commands, and network calls.',
    config: {
      presetId: 'strict-read-only',
      defaultMode: 'deny',
      tools: {
        deny: ['write:*', 'edit:*', 'bash:*', 'read:.env', 'read:*.pem', 'read:*.key', 'read:*credentials*'],
        ask: [],
        allow: ['read:*', 'search:*', 'git status', 'git log', 'git diff'],
      },
      network: {
        mode: 'deny-by-default',
        allowDomains: [],
        denyDomains: ['*'],
      },
    },
  },
};

const VALID_MODES = new Set(['deny', 'ask', 'allow']);
const VALID_NETWORK_MODES = new Set(['deny-by-default', 'allow-listed', 'ask']);
const MODE_RANK = { deny: 3, ask: 2, allow: 1 };
const NETWORK_RANK = { 'deny-by-default': 3, 'allow-listed': 2, ask: 1 };

function scopeDisplayWord(scope, lang = 'en') {
  if (normalizeLang(lang) === 'vi') {
    return scope === 'global' ? 'Global' : 'Dự án';
  }
  return scope;
}

function getLocalizedEventNotes(lang = 'en') {
  const out = {};
  for (const ev of HOOK_EVENTS) {
    out[ev] = ts(lang, `server.permissions.event.${ev}`, {}, HOOK_EVENT_NOTES[ev]);
  }
  return out;
}

function getLocalizedPresets(lang = 'en') {
  return Object.values(PERMISSION_PRESETS).map((p) => ({
    ...p,
    name: ts(lang, `server.permissions.preset.${p.id}.name`, {}, p.name),
    description: ts(lang, `server.permissions.preset.${p.id}.desc`, {}, p.description),
  }));
}

function cleanStringArray(input) {
  if (!Array.isArray(input)) {
    if (typeof input === 'string') {
      return Array.from(
        new Set(
          input
            .split(/[\n,]/)
            .map((s) => s.trim())
            .filter(Boolean)
        )
      );
    }
    return [];
  }
  return Array.from(new Set(input.map((s) => String(s ?? '').trim()).filter(Boolean)));
}

async function readJsonSafe(filePath) {
  try {
    const text = await fs.readFile(filePath, 'utf8');
    return { exists: true, data: JSON.parse(text) };
  } catch {
    return { exists: false, data: null };
  }
}

/**
 * Normalizes a permissions config object with safe defaults.
 */
export function normalizePermissionsConfig(raw = {}) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const tools = src.tools && typeof src.tools === 'object' ? src.tools : {};
  const net = src.network && typeof src.network === 'object' ? src.network : {};

  return {
    version: 1,
    presetId: typeof src.presetId === 'string' && src.presetId.trim() ? src.presetId.trim() : null,
    defaultMode: VALID_MODES.has(src.defaultMode) ? src.defaultMode : 'ask',
    tools: {
      deny: cleanStringArray(tools.deny),
      ask: cleanStringArray(tools.ask),
      allow: cleanStringArray(tools.allow),
    },
    network: {
      mode: VALID_NETWORK_MODES.has(net.mode) ? net.mode : 'deny-by-default',
      allowDomains: cleanStringArray(net.allowDomains),
      denyDomains: cleanStringArray(net.denyDomains),
    },
  };
}

function escapeRegExp(str) {
  return str.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function ruleMatchesValue(pattern, value) {
  const p = String(pattern || '').trim().toLowerCase();
  const v = String(value || '').trim().toLowerCase();
  if (!p || !v) return false;
  if (p === '*' || p === v) return true;
  if (p.includes('*')) {
    const regexStr = `^${p.split('*').map(escapeRegExp).join('.*')}$`;
    return new RegExp(regexStr, 'i').test(v);
  }
  if (v.startsWith(p) || v.includes(p)) return true;
  return false;
}

function domainMatchesRule(pattern, domain) {
  const p = String(pattern || '').trim().toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, '');
  const d = String(domain || '').trim().toLowerCase().replace(/^https?:\/\//, '').replace(/\/.*$/, '');
  if (!p || !d) return false;
  if (p === '*' || p === d) return true;
  if (p.startsWith('*.')) {
    const suffix = p.slice(1);
    return d === p.slice(2) || d.endsWith(suffix);
  }
  if (p.includes('*')) {
    const regexStr = `^${p.split('*').map(escapeRegExp).join('.*')}$`;
    return new RegExp(regexStr, 'i').test(d);
  }
  return d === p || d.endsWith(`.${p}`);
}

function findMatchingRule(rulesWithScope = [], target, matcher) {
  for (const entry of rulesWithScope) {
    if (matcher(entry.rule, target)) {
      return entry;
    }
  }
  return null;
}

/**
 * Evaluates permission precedence deterministically using Deny > Ask > Allow across Global and Project configs.
 */
export function evaluatePermissionPrecedence({
  globalConfig = {},
  projectConfig = {},
  action = '',
  domain = '',
} = {}) {
  const g = normalizePermissionsConfig(globalConfig);
  const p = normalizePermissionsConfig(projectConfig);

  if (domain && String(domain).trim()) {
    const denyDomains = [
      ...g.network.denyDomains.map((rule) => ({ rule, scope: 'global' })),
      ...p.network.denyDomains.map((rule) => ({ rule, scope: 'project' })),
    ];
    const denied = findMatchingRule(denyDomains, domain, domainMatchesRule);
    if (denied) {
      return {
        decision: 'deny',
        matchedRule: denied.rule,
        matchedScope: denied.scope,
        precedence: 'Deny > Ask > Allow',
        reason: `Domain "${domain}" matched a Deny rule (${denied.rule} in ${denied.scope}).`,
      };
    }

    const strictNetMode =
      NETWORK_RANK[g.network.mode] >= NETWORK_RANK[p.network.mode] ? g.network.mode : p.network.mode;
    const allowDomains = [
      ...g.network.allowDomains.map((rule) => ({ rule, scope: 'global' })),
      ...p.network.allowDomains.map((rule) => ({ rule, scope: 'project' })),
    ];
    const allowedDomain = findMatchingRule(allowDomains, domain, domainMatchesRule);

    if (strictNetMode === 'ask') {
      return {
        decision: allowedDomain ? 'allow' : 'ask',
        matchedRule: allowedDomain?.rule || null,
        matchedScope: allowedDomain?.scope || null,
        precedence: 'Deny > Ask > Allow',
        reason: allowedDomain
          ? `Domain "${domain}" is explicitly allow-listed (${allowedDomain.rule}).`
          : `Network mode is Ask before connecting to "${domain}".`,
      };
    }

    if (allowedDomain) {
      return {
        decision: 'allow',
        matchedRule: allowedDomain.rule,
        matchedScope: allowedDomain.scope,
        precedence: 'Deny > Ask > Allow',
        reason: `Domain "${domain}" is allow-listed (${allowedDomain.rule} in ${allowedDomain.scope}).`,
      };
    }

    return {
      decision: 'deny',
      matchedRule: strictNetMode,
      matchedScope: NETWORK_RANK[g.network.mode] >= NETWORK_RANK[p.network.mode] ? 'global' : 'project',
      precedence: 'Deny > Ask > Allow',
      reason: `Domain "${domain}" is blocked by ${strictNetMode} network policy.`,
    };
  }

  const cleanAction = String(action || '').trim();
  const denyRules = [
    ...g.tools.deny.map((rule) => ({ rule, scope: 'global' })),
    ...p.tools.deny.map((rule) => ({ rule, scope: 'project' })),
  ];
  const askRules = [
    ...g.tools.ask.map((rule) => ({ rule, scope: 'global' })),
    ...p.tools.ask.map((rule) => ({ rule, scope: 'project' })),
  ];
  const allowRules = [
    ...g.tools.allow.map((rule) => ({ rule, scope: 'global' })),
    ...p.tools.allow.map((rule) => ({ rule, scope: 'project' })),
  ];

  const denied = findMatchingRule(denyRules, cleanAction, ruleMatchesValue);
  if (denied) {
    return {
      decision: 'deny',
      matchedRule: denied.rule,
      matchedScope: denied.scope,
      precedence: 'Deny > Ask > Allow',
      reason: `Blocked because "${cleanAction}" matched Deny rule "${denied.rule}" (${denied.scope}).`,
    };
  }

  const asked = findMatchingRule(askRules, cleanAction, ruleMatchesValue);
  if (asked) {
    return {
      decision: 'ask',
      matchedRule: asked.rule,
      matchedScope: asked.scope,
      precedence: 'Deny > Ask > Allow',
      reason: `Prompts for approval because "${cleanAction}" matched Ask rule "${asked.rule}" (${asked.scope}).`,
    };
  }

  const allowed = findMatchingRule(allowRules, cleanAction, ruleMatchesValue);
  if (allowed) {
    return {
      decision: 'allow',
      matchedRule: allowed.rule,
      matchedScope: allowed.scope,
      precedence: 'Deny > Ask > Allow',
      reason: `Allowed because "${cleanAction}" matched Allow rule "${allowed.rule}" (${allowed.scope}).`,
    };
  }

  const strictDefault = MODE_RANK[g.defaultMode] >= MODE_RANK[p.defaultMode] ? g.defaultMode : p.defaultMode;
  return {
    decision: strictDefault,
    matchedRule: null,
    matchedScope: MODE_RANK[g.defaultMode] >= MODE_RANK[p.defaultMode] ? 'global' : 'project',
    precedence: 'Deny > Ask > Allow',
    reason: `No explicit rule matched "${cleanAction || 'action'}"; using default mode "${strictDefault}".`,
  };
}

function getPermissionsPaths({ geminiDir, projectDir }) {
  const resolvedGemini = path.resolve(geminiDir);
  const resolvedProject = projectDir ? path.resolve(projectDir) : '';
  return {
    globalPath: path.join(resolvedGemini, 'config', 'permissions.json'),
    projectPath: resolvedProject ? path.join(resolvedProject, '.agents', 'permissions.json') : '',
  };
}

/**
 * Reads both global and project permissions.json files safely.
 */
export async function readPermissionsConfig({ geminiDir, projectDir, lang = 'en' } = {}) {
  const { globalPath, projectPath } = getPermissionsPaths({ geminiDir, projectDir });
  const [globalRead, projectRead] = await Promise.all([
    readJsonSafe(globalPath),
    projectPath ? readJsonSafe(projectPath) : Promise.resolve({ exists: false, data: null }),
  ]);

  return {
    global: {
      path: globalPath,
      exists: globalRead.exists,
      config: normalizePermissionsConfig(globalRead.data || {}),
    },
    project: {
      path: projectPath,
      exists: projectRead.exists,
      config: normalizePermissionsConfig(projectRead.data || {}),
    },
    presets: getLocalizedPresets(lang),
    precedenceNote: 'Deny > Ask > Allow',
  };
}

/**
 * Validates and saves permissions.json with an automatic `.bak` backup.
 */
export async function savePermissionsConfig({
  scope = 'project',
  config,
  geminiDir,
  projectDir,
  backupDir,
  lang = 'en',
} = {}) {
  if (scope !== 'global' && scope !== 'project') {
    throw new Error(ts(lang, 'server.permissions.errScope', {}, 'Permissions scope must be "global" or "project".'));
  }
  const { globalPath, projectPath } = getPermissionsPaths({ geminiDir, projectDir });
  const targetPath = scope === 'global' ? globalPath : projectPath;
  if (!targetPath) {
    throw new Error(ts(lang, 'server.permissions.errProject', {}, 'Please choose a valid project folder first.'));
  }

  const normalized = normalizePermissionsConfig(config);
  const backupPath = backupDir ? await createBackup(targetPath, backupDir) : null;

  await fs.mkdir(path.dirname(targetPath), { recursive: true });
  await fs.writeFile(
    targetPath,
    JSON.stringify({ ...normalized, updatedAt: new Date().toISOString() }, null, 2),
    'utf8'
  );

  const scopeWord = scopeDisplayWord(scope, lang);
  return {
    ok: true,
    scope,
    path: targetPath,
    backupPath,
    config: normalized,
    message: backupPath
      ? ts(lang, 'server.permissions.savedBackup', { scope: scopeWord }, `Saved ${scopeWord} permissions safely (previous copy backed up as .bak).`)
      : ts(lang, 'server.permissions.saved', { scope: scopeWord }, `Saved ${scopeWord} permissions safely.`),
  };
}

/**
 * Applies one of the built-in 1-click permission presets safely with `.bak` backup.
 */
export async function applyPermissionPreset({
  scope = 'project',
  presetId,
  geminiDir,
  projectDir,
  backupDir,
  lang = 'en',
} = {}) {
  const preset = PERMISSION_PRESETS[String(presetId || '').trim()];
  if (!preset) {
    throw new Error(ts(lang, 'server.permissions.errUnknownPreset', {}, 'Unknown permission preset. Choose Safe Beginner, Balanced Coding, or Strict Read-Only.'));
  }
  const localizedPreset = {
    ...preset,
    name: ts(lang, `server.permissions.preset.${preset.id}.name`, {}, preset.name),
    description: ts(lang, `server.permissions.preset.${preset.id}.desc`, {}, preset.description),
  };
  const saved = await savePermissionsConfig({
    scope,
    config: preset.config,
    geminiDir,
    projectDir,
    backupDir,
    lang,
  });
  const scopeWord = scopeDisplayWord(scope, lang);
  return {
    ...saved,
    preset: localizedPreset,
    message: ts(lang, 'server.permissions.presetApplied', { name: localizedPreset.name, scope: scopeWord }, `Applied "${localizedPreset.name}" permissions to ${scopeWord} scope.`),
  };
}

/**
 * Classifies a shell/hook command by potential security/safety risk.
 */
export function classifyHookRisk(command = '', lang = 'en') {
  const cmd = String(command || '').trim();
  const lower = cmd.toLowerCase();
  if (!cmd) {
    return { risk: 'low', riskReason: ts(lang, 'server.permissions.riskEmpty', {}, 'Empty command.') };
  }

  if (
    /(?:curl|wget)[^|]*\|\s*(?:sh|bash|zsh|pwsh|python)/i.test(cmd) ||
    /\brm\s+-rf\b|\bdel\s+\/s\s+\/q\b|remove-item\s+-recurse\s+-force/i.test(cmd) ||
    /(?:\.env\b|id_rsa|credentials|\.pem\b|\.key\b)/i.test(cmd) ||
    /\bsudo\b|\beval\s*\(/i.test(lower)
  ) {
    return {
      risk: 'high',
      riskReason: ts(lang, 'server.permissions.riskHigh', {}, 'Touches sensitive files, elevates privileges, deletes recursively, or pipes remote output to a shell.'),
    };
  }

  if (
    /\b(?:curl|wget)\b|https?:\/\/|\bgit\s+push\b|\bgit\s+reset\b|\bnpm\s+publish\b/i.test(cmd)
  ) {
    return {
      risk: 'medium',
      riskReason: ts(lang, 'server.permissions.riskMedium', {}, 'Makes a network request or performs a remote/history-changing git or package operation.'),
    };
  }

  return {
    risk: 'low',
    riskReason: ts(lang, 'server.permissions.riskLow', {}, 'Local script or check with no obvious destructive or network-pipe pattern.'),
  };
}

function normalizeHookEventName(rawEvent) {
  const cleaned = String(rawEvent || '').trim();
  if (!cleaned) return null;
  const exact = HOOK_EVENTS.find((ev) => ev.toLowerCase() === cleaned.toLowerCase());
  return exact || null;
}

function pushParsedHookEntry(out, rawEntry, { eventName, scope, readOnly, sourcePath, pluginId = null, lang = 'en', eventNotes = HOOK_EVENT_NOTES }) {
  const ev = normalizeHookEventName(eventName || rawEntry?.event || rawEntry?.hookEventName);
  if (!ev) return;

  if (typeof rawEntry === 'string') {
    const command = rawEntry.trim();
    if (!command) return;
    const riskInfo = classifyHookRisk(command, lang);
    out.push({
      event: ev,
      matcher: '*',
      command,
      description: '',
      enabled: true,
      scope,
      readOnly,
      pluginId,
      sourcePath,
      eventNote: eventNotes[ev],
      ...riskInfo,
    });
    return;
  }

  if (!rawEntry || typeof rawEntry !== 'object') return;

  // Support nested matcher blocks: { matcher: "Bash", hooks: [{ type: "command", command: "..." }] }
  if (Array.isArray(rawEntry.hooks)) {
    const parentMatcher = String(rawEntry.matcher || '*').trim() || '*';
    for (const inner of rawEntry.hooks) {
      pushParsedHookEntry(
        out,
        typeof inner === 'string'
          ? { matcher: parentMatcher, command: inner }
          : { matcher: parentMatcher, ...inner },
        { eventName: ev, scope, readOnly, sourcePath, pluginId, lang, eventNotes }
      );
    }
    return;
  }

  const command = String(rawEntry.command || rawEntry.cmd || '').trim();
  if (!command) return;
  const riskInfo = classifyHookRisk(command, lang);
  out.push({
    event: ev,
    matcher: String(rawEntry.matcher || '*').trim() || '*',
    command,
    description: String(rawEntry.description || '').trim(),
    enabled: rawEntry.enabled !== false,
    scope,
    readOnly,
    pluginId,
    sourcePath,
    eventNote: eventNotes[ev],
    ...riskInfo,
  });
}

function parseHooksDocument(rawDoc, meta) {
  const entries = [];
  if (!rawDoc || typeof rawDoc !== 'object') return entries;

  const hooksContainer = rawDoc.hooks !== undefined ? rawDoc.hooks : rawDoc;
  if (Array.isArray(hooksContainer)) {
    for (const item of hooksContainer) {
      pushParsedHookEntry(entries, item, meta);
    }
    return entries;
  }

  if (hooksContainer && typeof hooksContainer === 'object') {
    for (const [key, value] of Object.entries(hooksContainer)) {
      const ev = normalizeHookEventName(key);
      if (!ev) continue;
      const arr = Array.isArray(value) ? value : [value];
      for (const item of arr) {
        pushParsedHookEntry(entries, item, { ...meta, eventName: ev });
      }
    }
  }
  return entries;
}

async function scanPluginHookFiles(pluginsRoot, out, { lang = 'en', eventNotes = HOOK_EVENT_NOTES } = {}) {
  if (!pluginsRoot) return;
  let dirs = [];
  try {
    dirs = await fs.readdir(pluginsRoot, { withFileTypes: true });
  } catch {
    return;
  }

  for (const dirent of dirs) {
    if ((!dirent.isDirectory() && !dirent.isSymbolicLink()) || dirent.name.startsWith('.') || dirent.name === '_disabled') {
      continue;
    }
    const pluginDir = path.join(pluginsRoot, dirent.name);
    for (const rel of ['hooks.json', path.join('hooks', 'hooks.json')]) {
      const hookFile = path.join(pluginDir, rel);
      const read = await readJsonSafe(hookFile);
      if (read.exists && read.data) {
        out.push(
          ...parseHooksDocument(read.data, {
            scope: 'plugin',
            readOnly: true,
            sourcePath: hookFile,
            pluginId: dirent.name,
            lang,
            eventNotes,
          })
        );
      }
    }
  }
}

/**
 * Scans user global hooks, project hooks, and read-only plugin-bundled hooks grouped across lifecycle events.
 */
export async function scanAllHooks({ geminiDir, pluginsDir, projectDir, lang = 'en' } = {}) {
  const resolvedGemini = path.resolve(geminiDir);
  const globalHooksPath = path.join(resolvedGemini, 'config', 'hooks.json');
  const effectivePluginsDir = pluginsDir ? path.resolve(pluginsDir) : path.join(resolvedGemini, 'config', 'plugins');
  const resolvedProject = projectDir ? path.resolve(projectDir) : '';
  const projectHooksPath = resolvedProject ? path.join(resolvedProject, '.agents', 'hooks.json') : '';
  const projectPluginsDir = resolvedProject ? path.join(resolvedProject, '.agents', 'plugins') : '';
  const eventNotes = getLocalizedEventNotes(lang);

  const [globalRead, projectRead] = await Promise.all([
    readJsonSafe(globalHooksPath),
    projectHooksPath ? readJsonSafe(projectHooksPath) : Promise.resolve({ exists: false, data: null }),
  ]);

  const globalEntries = globalRead.exists
    ? parseHooksDocument(globalRead.data, {
        scope: 'global',
        readOnly: false,
        sourcePath: globalHooksPath,
        lang,
        eventNotes,
      })
    : [];
  const projectEntries = projectRead.exists
    ? parseHooksDocument(projectRead.data, {
        scope: 'project',
        readOnly: false,
        sourcePath: projectHooksPath,
        lang,
        eventNotes,
      })
    : [];

  const pluginEntries = [];
  await scanPluginHookFiles(effectivePluginsDir, pluginEntries, { lang, eventNotes });
  await scanPluginHookFiles(projectPluginsDir, pluginEntries, { lang, eventNotes });

  const entries = [...projectEntries, ...globalEntries, ...pluginEntries];
  const grouped = {};
  for (const ev of HOOK_EVENTS) {
    grouped[ev] = entries.filter((item) => item.event === ev);
  }

  return {
    explainer: ts(lang, 'server.permissions.explainer', {}, HOOKS_SAFETY_EXPLAINER),
    events: HOOK_EVENTS,
    eventNotes,
    grouped,
    entries,
    userHooks: {
      global: globalEntries,
      project: projectEntries,
    },
    paths: {
      global: globalHooksPath,
      project: projectHooksPath,
    },
    summary: {
      totalHooks: entries.length,
      globalCount: globalEntries.length,
      projectCount: projectEntries.length,
      pluginCount: pluginEntries.length,
      highRiskCount: entries.filter((e) => e.risk === 'high').length,
    },
  };
}

/**
 * Validates and saves Global or Project hooks.json with automatic `.bak` backup.
 */
export async function saveUserHooks({
  scope = 'project',
  hooks = [],
  geminiDir,
  projectDir,
  backupDir,
  lang = 'en',
} = {}) {
  if (scope === 'plugin') {
    throw new Error(ts(lang, 'server.permissions.errHooksPlugin', {}, 'Plugin-bundled hooks are read-only. Turn the plugin on or off instead.'));
  }
  if (scope !== 'global' && scope !== 'project') {
    throw new Error(ts(lang, 'server.permissions.errHooksScope', {}, 'Hooks scope must be "global" or "project".'));
  }

  const resolvedGemini = path.resolve(geminiDir);
  const targetPath =
    scope === 'global'
      ? path.join(resolvedGemini, 'config', 'hooks.json')
      : projectDir
        ? path.join(path.resolve(projectDir), '.agents', 'hooks.json')
        : '';

  if (!targetPath) {
    throw new Error(ts(lang, 'server.permissions.errProject', {}, 'Please choose a valid project folder first.'));
  }

  const rawList = Array.isArray(hooks) ? hooks : [];
  const byEvent = {};
  let count = 0;

  for (const rawItem of rawList) {
    const ev = normalizeHookEventName(rawItem?.event);
    if (!ev) {
      throw new Error(ts(lang, 'server.permissions.errHookEvent', { event: rawItem?.event || '' }, `Unsupported hook event "${rawItem?.event || ''}".`));
    }
    const command = String(rawItem?.command || '').trim();
    if (!command) {
      throw new Error(ts(lang, 'server.permissions.errHookCommand', { event: ev }, `Please provide a command for the ${ev} hook.`));
    }
    if (!byEvent[ev]) byEvent[ev] = [];
    byEvent[ev].push({
      matcher: String(rawItem?.matcher || '*').trim() || '*',
      command,
      description: String(rawItem?.description || '').trim(),
      enabled: rawItem?.enabled !== false,
    });
    count += 1;
  }

  const backupPath = backupDir ? await createBackup(targetPath, backupDir) : null;
  await fs.mkdir(path.dirname(targetPath), { recursive: true });
  await fs.writeFile(
    targetPath,
    JSON.stringify({ version: 1, updatedAt: new Date().toISOString(), hooks: byEvent }, null, 2),
    'utf8'
  );

  const scopeWord = scopeDisplayWord(scope, lang);
  const msgKey = count === 1
    ? (backupPath ? 'server.permissions.hooksSavedOneBackup' : 'server.permissions.hooksSavedOne')
    : (backupPath ? 'server.permissions.hooksSavedManyBackup' : 'server.permissions.hooksSavedMany');
  const fallback = `Saved ${count} ${scopeWord} hook${count === 1 ? '' : 's'} safely${backupPath ? ' (previous copy backed up as .bak)' : ''}.`;

  return {
    ok: true,
    scope,
    path: targetPath,
    backupPath,
    count,
    hooks: byEvent,
    message: ts(lang, msgKey, { count, scope: scopeWord }, fallback),
  };
}
