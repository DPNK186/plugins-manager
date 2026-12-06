import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { JsonCollectionStore, PreferencesStore } from '../src/server/preferences.mjs';
import { buildSkillWalkthrough } from '../src/server/learning.mjs';
import { buildAskAiPrompt, buildProjectSkillsAiPrompt, copyTextSafely } from '../src/web/components/skill-drawer.js';
import {
  ACADEMY_LEVELS,
  ACADEMY_SECTIONS,
  ANTIGRAVITY_COMMANDS,
  COMMAND_GROUPS,
  LANGUAGES_CATALOG,
  PROMPT_POWER_UPS,
  buildLanguageAskAiPrompt,
  commandSearchText,
  matchesCommandFilter,
  pickRecommendedLanguages,
  renderBasicsGuide,
  wireBasicsGuideHandlers,
} from '../src/web/components/basics-guide.js';

test('JsonCollectionStore persists pinned and learned keys cleanly', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'agy-pins-'));
  try {
    const store = new JsonCollectionStore(path.join(root, 'pins.json'));
    assert.deepEqual(await store.list(), []);

    await store.set('plugin:superpowers', true);
    await store.set('skill:global:helper', true);
    assert.deepEqual(await store.list(), ['plugin:superpowers', 'skill:global:helper']);

    await store.set('plugin:superpowers', false);
    assert.deepEqual(await store.list(), ['skill:global:helper']);
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});

test('PreferencesStore persists tooltipsEnabled and playbook state', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'agy-prefs-'));
  try {
    const prefs = new PreferencesStore(path.join(root, 'prefs.json'));
    const initial = await prefs.get();
    assert.equal(initial.tooltipsEnabled, true);

    const updated = await prefs.update({
      tooltipsEnabled: false,
      ignoredDuplicates: [{ id: 'dup:foo', title: 'Foo' }],
      ignoredMissingRepos: [{ key: 'skill:global:local-one', name: 'Local One', kind: 'skill', scope: 'global' }],
      collapsedCards: { repoRecovery: true },
      pathOverrides: { geminiDir: '/tmp/custom-gem', projectDir: '/tmp/custom-proj' },
    });
    assert.equal(updated.tooltipsEnabled, false);
    assert.equal(updated.ignoredDuplicates.length, 1);
    assert.equal(updated.ignoredMissingRepos[0].key, 'skill:global:local-one');
    assert.equal(updated.collapsedCards.repoRecovery, true);
    assert.equal(updated.pathOverrides.geminiDir, '/tmp/custom-gem');

    const clearedPaths = await prefs.update({ pathOverrides: { geminiDir: null, projectDir: null } });
    assert.equal(clearedPaths.pathOverrides.geminiDir, undefined);
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});

test('PreferencesStore defaults uiMode, language, hiddenByProject, reviewedStale and ignores invalid uiMode', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'agy-prefs-v12a-'));
  try {
    const prefs = new PreferencesStore(path.join(root, 'prefs.json'));
    const initial = await prefs.get();
    assert.equal(initial.uiMode, 'simple');
    assert.equal(initial.theme, 'dark');
    assert.equal(initial.welcomeDismissed, false);
    assert.equal(initial.language, 'en');
    assert.deepEqual(initial.hiddenByProject, {});
    assert.deepEqual(initial.reviewedStale, {});

    const updated = await prefs.update({
      uiMode: 'advanced',
      theme: 'light',
      welcomeDismissed: true,
      language: 'en',
      hiddenByProject: { '/proj/a': ['skill:project:/proj/a:foo'] },
      reviewedStale: { 'rule:1': '2026-12-05T00:00:00.000Z' },
    });
    assert.equal(updated.uiMode, 'advanced');
    assert.equal(updated.theme, 'light');
    assert.equal(updated.welcomeDismissed, true);
    assert.deepEqual(updated.hiddenByProject, { '/proj/a': ['skill:project:/proj/a:foo'] });
    assert.deepEqual(updated.reviewedStale, { 'rule:1': '2026-12-05T00:00:00.000Z' });

    const sys = await prefs.update({ theme: 'system' });
    assert.equal(sys.theme, 'system');

    const ignored = await prefs.update({ uiMode: 'expert-hacker', theme: 'neon-pink' });
    assert.equal(ignored.uiMode, 'advanced');
    assert.equal(ignored.theme, 'system');
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});

test('install-modal exports tabs, renders modal HTML, switches tabs, and opens command preview', async () => {
  const mod = await import('../src/web/components/install-modal.js');
  assert.equal(mod.INSTALL_MODAL_TABS.length, 4);
  const html = mod.renderInstallModalHtml();
  assert.match(html, />Local \/ Command</);
  assert.match(html, />Online</);
  assert.match(html, />From Project</);
  assert.match(html, />Updates</);
  assert.match(html, /id="lbRefreshBtn"/);
  assert.match(html, /id="lbHideInstalledToggle"/);
  assert.match(html, /id="dropzoneCard"/);
  assert.match(html, /id="quickInstallInput"/);
  assert.match(html, /id="browseProjectSelect"/);
  assert.match(html, /id="checkUpdatesBtn"/);

  const smartMod = await import('../src/web/components/smart-setup-modal.js');
  assert.equal(smartMod.SMART_SETUP_TABS.length, 3);
  const smartHtml = smartMod.renderSmartSetupModalHtml();
  assert.match(smartHtml, />Project Picks</);
  assert.match(smartHtml, />Describe Goal</);
  assert.match(smartHtml, />Quick-Apply JSON</);

  const tabButtons = mod.INSTALL_MODAL_TABS.map((t) =>
    createElementStub({
      classes: t.id === 'local' ? ['modal-tab', 'active'] : ['modal-tab'],
      dataset: { installTab: t.id },
    })
  );
  const panels = mod.INSTALL_MODAL_TABS.map((t) =>
    createElementStub({
      classes: t.id === 'local' ? ['modal-tab-panel'] : ['modal-tab-panel', 'hidden'],
      dataset: { installPanel: t.id },
    })
  );
  const closeBtn = createElementStub({ id: 'closeInstallModalBtn' });
  const targetSelect = createElementStub({ id: 'installTargetSelect', value: 'global', dataset: {} });
  const dropzoneCard = createElementStub({ id: 'dropzoneCard' });
  const pickFileBtn = createElementStub({ id: 'pickFileBtn' });
  const pickFolderBtn = createElementStub({ id: 'pickFolderBtn' });
  const fileInput = createElementStub({ id: 'fileInput' });
  const folderInput = createElementStub({ id: 'folderInput' });
  const qiInput = createElementStub({ id: 'quickInstallInput' });
  const qiScope = createElementStub({ id: 'quickInstallScope', value: 'global' });
  const qiPreviewBtn = createElementStub({ id: 'quickInstallPreviewBtn' });
  const qiPreview = createElementStub({ id: 'quickInstallPreview', classes: ['qi-preview', 'hidden'] });
  const qiConfirmBtn = createElementStub({ id: 'qiConfirmBtn' });
  const qiCancelBtn = createElementStub({ id: 'qiCancelBtn' });
  qiPreview.innerHTML = '';
  qiPreview.querySelector = (sel) => {
    if (sel === '#qiConfirmBtn') return qiConfirmBtn;
    if (sel === '#qiCancelBtn') return qiCancelBtn;
    return null;
  };
  qiInput.scrollIntoView = () => {};

  const modalEl = createElementStub({ id: 'installModal', classes: ['modal-backdrop', 'hidden'] });
  modalEl.innerHTML = '';
  modalEl.querySelector = (sel) => {
    const map = {
      '#closeInstallModalBtn': closeBtn,
      '#installTargetSelect': targetSelect,
      '#dropzoneCard': dropzoneCard,
      '#pickFileBtn': pickFileBtn,
      '#pickFolderBtn': pickFolderBtn,
      '#fileInput': fileInput,
      '#folderInput': folderInput,
      '#quickInstallInput': qiInput,
      '#quickInstallScope': qiScope,
      '#quickInstallPreviewBtn': qiPreviewBtn,
      '#quickInstallPreview': qiPreview,
    };
    return map[sel] || null;
  };
  modalEl.querySelectorAll = (sel) => {
    if (sel === '[data-install-tab]') return tabButtons;
    if (sel === '[data-install-panel]') return panels;
    return [];
  };

  const prevFetch = globalThis.fetch;
  globalThis.fetch = async () => ({
    ok: true,
    json: async () => ({ canExecute: true, summary: 'Safe preview', commandLabel: 'git clone ...' }),
  });
  try {
    const ctrl = mod.initInstallModal({
      modalEl,
      getProjectDir: () => '/tmp/proj',
      onInstalled: () => {},
      onToast: () => {},
    });

    ctrl.open('local');
    assert.equal(modalEl.classList.contains('hidden'), false);
    assert.equal(panels.find((p) => p.dataset.installPanel === 'local').classList.contains('hidden'), false);

    ctrl.switchTab('leaderboard');
    assert.equal(panels.find((p) => p.dataset.installPanel === 'leaderboard').classList.contains('hidden'), false);
    assert.equal(panels.find((p) => p.dataset.installPanel === 'local').classList.contains('hidden'), true);

    ctrl.openCommandPreview('https://github.com/octocat/demo', 'project');
    await new Promise((r) => setTimeout(r, 10));
    assert.equal(panels.find((p) => p.dataset.installPanel === 'local').classList.contains('hidden'), false);
    assert.equal(qiInput.value, 'https://github.com/octocat/demo');
    assert.equal(qiScope.value, 'project');
    assert.equal(qiPreview.classList.contains('hidden'), false);

    ctrl.close();
    assert.equal(modalEl.classList.contains('hidden'), true);
  } finally {
    globalThis.fetch = prevFetch;
  }
});

test('buildSkillWalkthrough extracts ELI5 summary, usage hints, and copyable prompts', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'agy-learn-'));
  try {
    const skillDir = path.join(root, 'my-skill');
    await fs.mkdir(skillDir, { recursive: true });
    await fs.writeFile(
      path.join(skillDir, 'SKILL.md'),
      `---
name: my-skill
description: Helps write clean unit tests before coding.
---

# My Skill

Use this when adding a new feature or fixing a bug.

## Steps
1. Write a failing test first.
2. Make it pass with simple code.
`
    );

    const walkthrough = await buildSkillWalkthrough({
      skillDir,
      name: 'my-skill',
      description: 'Helps write clean unit tests before coding.',
      suggestedPrompts: ['Write unit tests for my login helper using my-skill'],
    });

    assert.equal(walkthrough.name, 'my-skill');
    assert.match(walkthrough.summary, /clean unit tests/i);
    assert.ok(walkthrough.stepsPreview.length >= 2);
    assert.ok(walkthrough.examplePrompts.length >= 1);
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});

test('buildAskAiPrompt creates a novice-friendly copyable prompt with title, repo URL, commands, and snippet', () => {
  const prompt = buildAskAiPrompt({
    name: 'Agy Bookmarks',
    kindLabel: 'Plugin',
    description: 'Bookmark messages across long sessions.',
    autoInfo: 'Commands: /bookmark',
    slashCommands: ['/bookmark'],
    github: { repoUrl: 'https://github.com/LNPANDY/agy-bookmarks' },
    skills: [{ name: 'bm-list' }],
  });
  assert.match(prompt, /Agy Bookmarks/);
  assert.match(prompt, /https:\/\/github\.com\/LNPANDY\/agy-bookmarks/);
  assert.match(prompt, /\/bookmark/);
  assert.match(prompt, /beginner|everyday English/i);
});

test('buildProjectSkillsAiPrompt creates a novice checklist prompt with project stack and installed tools', () => {
  const prompt = buildProjectSkillsAiPrompt({
    stackSummary: 'Detected Node.js, Frontend UI in this project folder.',
    fits: [{ name: 'Design Studio', scope: 'global', enabled: true, reason: 'Matches Frontend UI' }],
    optional: [],
    unrelated: [{ name: 'SEO Growth', scope: 'global', enabled: true, reason: 'Marketing focus' }],
  });
  assert.match(prompt, /Frontend UI/);
  assert.match(prompt, /Design Studio/);
  assert.match(prompt, /SEO Growth/);
  assert.match(prompt, /keep active|turn off/i);
});

test('renderBasicsGuide covers Level 1 foundations, golden chat rule, security, disabling mid-project, and handoff checklist', () => {
  assert.equal(ACADEMY_LEVELS.length, 3);
  assert.equal(ACADEMY_SECTIONS.length, 6);

  const html = renderBasicsGuide(4, 20);
  assert.match(html, /Level 1/i);
  assert.match(html, /Level 2/i);
  assert.match(html, /Level 3/i);
  assert.match(html, /20,000-token/i);
  assert.match(html, /two active chats/i);
  assert.match(html, /4318/);
  assert.match(html, /\.gitignore/);
  assert.match(html, /\.geminiignore/);
  assert.match(html, /\.env/);
  assert.match(html, /Terminal Sandbox/i);
  assert.match(html, /Auto vs\. Turbo/i);
  assert.match(html, /WSL|Docker/i);
  assert.match(html, /Disable a Skill or Plugin Mid-Project/i);
  assert.match(html, /What Is Kept/i);
  assert.match(html, /What Is Lost/i);
});

test('renderBasicsGuide covers Level 2 MCP vs Skills comparison, Start From Zero, creation walkthrough, and vetting checklist', () => {
  const html = renderBasicsGuide(2, 10);
  assert.match(html, /Platform Built-Ins/i);
  assert.match(html, /progressive disclosure/i);
  assert.match(html, /always-loaded/i);
  assert.match(html, /When to Have/i);
  assert.match(html, /When NOT to Have/i);
  assert.match(html, /Start From Zero/i);
  assert.match(html, /1st-party/i);
  assert.match(html, /SKILL\.md/);
  assert.match(html, /plugin\.json/);
  assert.match(html, /recent commits/i);
  assert.match(html, /scripts/i);
});

test('renderBasicsGuide covers Level 3 quotas, Hydrogen/Neon guidance, Conductor, Progressive Builder Stages 1-3, and Server PC hygiene', () => {
  const html = renderBasicsGuide(2, 10);
  assert.match(html, /Hydrogen.*Low thinking/i);
  assert.match(html, /meat proxy/i);
  assert.match(html, /Neon/i);
  assert.match(html, /Conductor/i);
  assert.match(html, /Stage 1/i);
  assert.match(html, /Stage 2/i);
  assert.match(html, /Stage 3/i);
  assert.match(html, /Claude Code/i);
  assert.match(html, /AGENTS\.md/);
  assert.match(html, /CLAUDE\.md/);
  assert.match(html, /antigravity-mcp/);
  assert.match(html, /antigravity-claude-mcp/);
  assert.match(html, /neohive/);
  assert.match(html, /Server PC/i);
  assert.match(html, /Traffic-Light Context Guide/i);
  assert.match(html, /Messages/i);
  assert.match(html, /Cached context/i);
  assert.match(html, /Compacted 1x/i);
  assert.match(html, /spawning dozens of subagents burns weekly quota/i);
  assert.match(html, /Keep Every Chat Clean &amp; Milestone Handoff Playbook/i);
  assert.match(html, /\/goal @docs\/plans\//i);
  assert.match(html, /copy-handoff-prompt-btn/);
  assert.match(html, /Dec 2026 Antigravity ToS Note/i);
  assert.match(html, /agy -p/);
  assert.match(html, /third-party OAuth proxies/i);
  for (const lang of ['Python', 'JavaScript/TypeScript', 'Rust', 'C++', 'C']) {
    assert.ok(html.includes(lang), `Expected language ${lang} in basics guide`);
  }
});

test('PROMPT_POWER_UPS includes all 5 cards in plain English with zero Caveman jargon', () => {
  assert.equal(PROMPT_POWER_UPS.length, 5);
  const html = renderBasicsGuide(0, 5);
  for (const expectedTitle of [
    'Anti-XY Problem Reality Check',
    '1 Question + 2 Options Starter',
    'Turn This Win Into a Skill',
    'Screenshot UX Prompt',
    'Simple SDD/TDD Kickstart',
  ]) {
    assert.ok(html.includes(expectedTitle), `Missing Prompt Power-Up: ${expectedTitle}`);
  }
  for (const card of PROMPT_POWER_UPS) {
    assert.ok(card.prompt.length > 40, `Expected full prompt copy on ${card.id}`);
  }
  assert.equal(/\bcaveman\b/i.test(html), false);
});

test('Commands Cheat Sheet covers all 6 groups and all 26 required Antigravity commands with tags and examples', () => {
  assert.equal(COMMAND_GROUPS.length, 6);
  const requiredCommands = [
    '/plan',
    '/grill-me',
    '/goal',
    '/swarm',
    '/teamwork',
    '/boost',
    '/run-workflow',
    '/schedule',
    '/automation',
    '/compact',
    '/btw',
    '/browser',
    '/generative_ui',
    '/learn',
    '/context',
    '/agy-customizations',
    '/skills',
    '/plugin',
    '/mcp',
    '/permissions',
    '/antigravity-guide',
    '/diff',
    '/artifact',
    '/fork',
    '/rewind',
    '/rename',
  ];
  const byName = new Map(ANTIGRAVITY_COMMANDS.map((c) => [c.command, c]));
  for (const cmd of requiredCommands) {
    const entry = byName.get(cmd);
    assert.ok(entry, `Missing command ${cmd}`);
    assert.ok(['App Only', 'CLI / App'].includes(entry.availability), `Invalid availability on ${cmd}`);
    assert.ok(entry.examplePrompt && entry.examplePrompt.includes(cmd), `Missing examplePrompt for ${cmd}`);
    assert.ok(entry.what && entry.when, `Missing plain-English explanation on ${cmd}`);
  }
  const html = renderBasicsGuide(1, 5);
  for (const cmd of requiredCommands) {
    assert.ok(html.includes(cmd), `Rendered HTML missing command ${cmd}`);
  }
  assert.match(html, /App Only/);
  assert.match(html, /CLI \/ App/);
  assert.match(html, /Quota \/ Plan Tip/);
});

test('pickRecommendedLanguages deterministically ranks all 5 languages and buildLanguageAskAiPrompt builds novice prompt', () => {
  assert.equal(LANGUAGES_CATALOG.length, 5);

  const aiPick = pickRecommendedLanguages({ goal: 'ai-data', priority: 'beginner-friendly', experience: 'beginner' });
  assert.equal(aiPick.length, 5);
  assert.equal(aiPick[0].name, 'Python');
  assert.ok(aiPick[0].reason.length > 15);

  const webPick = pickRecommendedLanguages({ goal: 'web', priority: 'fast-shipping', experience: 'beginner' });
  assert.equal(webPick[0].name, 'JavaScript/TypeScript');

  const cliPick = pickRecommendedLanguages({ goal: 'cli-backend', priority: 'max-speed', experience: 'experienced' });
  assert.equal(cliPick[0].name, 'Rust');

  const gamePick = pickRecommendedLanguages({ goal: 'games-3d', priority: 'max-speed', experience: 'experienced' });
  assert.equal(gamePick[0].name, 'C++');

  const embeddedPick = pickRecommendedLanguages({ goal: 'embedded', priority: 'low-footprint', experience: 'experienced' });
  assert.equal(embeddedPick[0].name, 'C');

  const defaultPick = pickRecommendedLanguages();
  assert.equal(defaultPick.length, 5);

  const prompt = buildLanguageAskAiPrompt({
    goal: 'web',
    priority: 'beginner-friendly',
    experience: 'beginner',
    ranked: webPick,
  });
  assert.match(prompt, /JavaScript\/TypeScript/);
  assert.match(prompt, /plain/i);
});

test('renderBasicsGuide respects activeSection filtering, showBack flag, and copyTextSafely resolves cleanly without DOM', async () => {
  const filteredHtml = renderBasicsGuide(2, 10, 'commands', { showBack: true });
  assert.match(filteredHtml, /data-academy-section="commands"/);
  assert.match(filteredHtml, /class="academy-section hidden" data-academy-section="level1"/);
  assert.match(filteredHtml, /id="basicsBackBtn" class="modal-back-btn" type="button" aria-label="Back" title="Back">←</);
  assert.equal(await copyTextSafely('hello world'), false);
});

test('command search includes quota tips, group tips, and availability tags for rendered and filtered queries', () => {
  const groupsById = new Map(COMMAND_GROUPS.map((g) => [g.id, g]));
  const filterBy = (query, groupId = 'all') =>
    ANTIGRAVITY_COMMANDS.filter((cmd) =>
      matchesCommandFilter(cmd, { query, groupId, group: groupsById.get(cmd.group) })
    );

  const quotaMatches = filterBy('quota').map((c) => c.command);
  assert.deepEqual(quotaMatches, ['/swarm', '/teamwork', '/boost']);

  const undoMatches = filterBy('undo').map((c) => c.command);
  assert.ok(undoMatches.includes('/rewind'));
  assert.ok(undoMatches.includes('/fork'));
  assert.equal(undoMatches.length, 6);

  const appOnlyMatches = filterBy('app only').map((c) => c.command);
  assert.deepEqual(appOnlyMatches, [
    '/schedule',
    '/automation',
    '/browser',
    '/generative_ui',
    '/agy-customizations',
    '/artifact',
  ]);

  assert.equal(filterBy('zzzz-no-such-command').length, 0);

  const html = renderBasicsGuide(0, 5, 'commands');
  const searchAttrs = Array.from(html.matchAll(/data-cmd-search="([^"]*)"/g), (m) => m[1]);
  assert.equal(searchAttrs.length, ANTIGRAVITY_COMMANDS.length);
  assert.equal(searchAttrs.filter((s) => s.includes('quota')).length, 3);
  assert.equal(searchAttrs.filter((s) => s.includes('app only')).length, 6);
  assert.ok(commandSearchText(ANTIGRAVITY_COMMANDS[0], groupsById.get('planning')).includes('cli / app'));
  assert.equal(
    matchesCommandFilter({ group: 'execution', searchText: '/swarm quota / plan tip' }, { query: 'quota', groupId: 'all' }),
    true
  );
  assert.equal(
    matchesCommandFilter({ group: 'execution', searchText: '/swarm quota / plan tip' }, { query: 'quota', groupId: 'planning' }),
    false
  );
});

function createElementStub({ id = '', classes = [], dataset = {}, value = '', textContent = '' } = {}) {
  const classSet = new Set(classes);
  const listeners = new Map();
  return {
    id,
    dataset,
    value,
    textContent,
    classList: {
      add: (...names) => names.forEach((n) => classSet.add(n)),
      remove: (...names) => names.forEach((n) => classSet.delete(n)),
      toggle: (name, force) => {
        const shouldAdd = force === undefined ? !classSet.has(name) : Boolean(force);
        if (shouldAdd) classSet.add(name);
        else classSet.delete(name);
        return shouldAdd;
      },
      contains: (name) => classSet.has(name),
    },
    setAttribute() {},
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
    },
    trigger(type) {
      for (const fn of listeners.get(type) || []) fn({ target: this, currentTarget: this });
    },
    querySelectorAll() {
      return [];
    },
  };
}

function unescapeAttr(raw) {
  return raw
    .replaceAll('&quot;', '"')
    .replaceAll('&#39;', "'")
    .replaceAll('&lt;', '<')
    .replaceAll('&gt;', '>')
    .replaceAll('&amp;', '&');
}

test('wireBasicsGuideHandlers filters live command cards, group blocks, count badge, and empty state from rendered HTML', () => {
  const html = renderBasicsGuide(0, 5, 'commands');

  const searchInput = createElementStub({ id: 'commandSearchInput' });
  const matchCount = createElementStub({ id: 'commandMatchCount', textContent: `${ANTIGRAVITY_COMMANDS.length} commands` });
  const emptyState = createElementStub({ id: 'commandEmptyState', classes: ['empty-state', 'hidden'] });

  const pillMatches = Array.from(
    html.matchAll(/<button class="filter-pill cmd-group-pill([^"]*)" type="button" data-cmd-group="([^"]*)">/g)
  );
  const groupPills = pillMatches.map((m) =>
    createElementStub({
      classes: m[1].includes('active') ? ['filter-pill', 'cmd-group-pill', 'active'] : ['filter-pill', 'cmd-group-pill'],
      dataset: { cmdGroup: unescapeAttr(m[2]) },
    })
  );

  const blockParts = html.split('<div class="card command-group-block" data-cmd-group-block="').slice(1);
  const allCards = [];
  const groupBlocks = blockParts.map((part) => {
    const groupId = unescapeAttr(part.slice(0, part.indexOf('"')));
    const cardMatches = Array.from(
      part.matchAll(/<article[\s\S]*?class="item-card command-card"[\s\S]*?data-cmd-group="([^"]*)"[\s\S]*?data-cmd-search="([^"]*)"[\s\S]*?data-command-id="([^"]*)"/g)
    );
    const cards = cardMatches.map((cm) =>
      createElementStub({
        classes: ['item-card', 'command-card'],
        dataset: {
          cmdGroup: unescapeAttr(cm[1]),
          cmdSearch: unescapeAttr(cm[2]),
          commandId: unescapeAttr(cm[3]),
        },
      })
    );
    allCards.push(...cards);
    const block = createElementStub({ classes: ['card', 'command-group-block'], dataset: { cmdGroupBlock: groupId } });
    block.querySelectorAll = (selector) => (selector === '.command-card' ? cards : []);
    return block;
  });

  assert.equal(allCards.length, 26);
  assert.equal(groupBlocks.length, 6);
  assert.equal(groupPills.length, 7);

  const containerEl = {
    querySelector(selector) {
      if (selector === '#commandSearchInput') return searchInput;
      if (selector === '#commandMatchCount') return matchCount;
      if (selector === '#commandEmptyState') return emptyState;
      return null;
    },
    querySelectorAll(selector) {
      if (selector === '.command-group-block') return groupBlocks;
      if (selector === '.cmd-group-pill') return groupPills;
      return [];
    },
  };

  wireBasicsGuideHandlers({ containerEl });

  // 1. Typing "quota" shows the 3 quota commands, hides the other 23, hides empty group blocks, updates count, keeps empty state hidden
  searchInput.value = 'quota';
  searchInput.trigger('input');
  const visibleAfterQuota = allCards.filter((c) => !c.classList.contains('hidden')).map((c) => c.dataset.commandId);
  assert.deepEqual(visibleAfterQuota, ['/swarm', '/teamwork', '/boost']);
  assert.equal(allCards.filter((c) => c.classList.contains('hidden')).length, 23);
  assert.deepEqual(
    groupBlocks.filter((b) => !b.classList.contains('hidden')).map((b) => b.dataset.cmdGroupBlock),
    ['execution']
  );
  assert.equal(matchCount.textContent, '3 of 26 commands');
  assert.equal(emptyState.classList.contains('hidden'), true);

  // 2. Clicking a group pill combines cleanly with search input
  const safetyPill = groupPills.find((p) => p.dataset.cmdGroup === 'safety');
  safetyPill.trigger('click');
  assert.equal(safetyPill.classList.contains('active'), true);
  assert.equal(matchCount.textContent, '0 of 26 commands');
  assert.equal(emptyState.classList.contains('hidden'), false);

  searchInput.value = 'rewind';
  searchInput.trigger('input');
  const visibleAfterSafetyAndSearch = allCards.filter((c) => !c.classList.contains('hidden')).map((c) => c.dataset.commandId);
  assert.deepEqual(visibleAfterSafetyAndSearch, ['/rewind']);
  assert.equal(matchCount.textContent, '1 of 26 commands');
  assert.equal(emptyState.classList.contains('hidden'), true);

  // 3. Switching back to All Groups and typing unmatched query shows 0 matches and unhides empty state
  groupPills.find((p) => p.dataset.cmdGroup === 'all').trigger('click');
  searchInput.value = 'zzzz-nope';
  searchInput.trigger('input');
  assert.equal(allCards.filter((c) => !c.classList.contains('hidden')).length, 0);
  assert.equal(groupBlocks.filter((b) => !b.classList.contains('hidden')).length, 0);
  assert.equal(matchCount.textContent, '0 of 26 commands');
  assert.equal(emptyState.classList.contains('hidden'), false);
});

function createPopoverStub() {
  const classSet = new Set(['card', 'drawer-panel', 'hidden']);
  let closeBtn = createElementStub({ id: 'askAiCloseBtn' });
  let copyBtn = createElementStub({ id: 'askAiCopyBtn' });
  let promptBox = createElementStub({ id: 'askAiPromptBox' });
  let html = '';

  return {
    scrollCalls: 0,
    get innerHTML() {
      return html;
    },
    set innerHTML(next) {
      html = next;
      closeBtn = createElementStub({ id: 'askAiCloseBtn' });
      copyBtn = createElementStub({ id: 'askAiCopyBtn' });
      promptBox = createElementStub({ id: 'askAiPromptBox' });
    },
    classList: {
      add: (...names) => names.forEach((n) => classSet.add(n)),
      remove: (...names) => names.forEach((n) => classSet.delete(n)),
      contains: (name) => classSet.has(name),
    },
    querySelector(selector) {
      if (selector === '#askAiCloseBtn') return closeBtn;
      if (selector === '#askAiCopyBtn') return copyBtn;
      if (selector === '#askAiPromptBox') return promptBox;
      return null;
    },
    scrollIntoView() {
      this.scrollCalls += 1;
    },
  };
}

test('wireBasicsGuideHandlers wires nav pills, jump buttons, back button, language picker, and clipboard-denied fallbacks', async () => {
  const html = renderBasicsGuide(2, 10, 'all');

  const backBtn = createElementStub({ id: 'basicsBackBtn', classes: ['secondary-btn', 'hidden'] });
  const navPills = Array.from(
    html.matchAll(/data-academy-tab="([^"]*)"/g),
    (m) =>
      createElementStub({
        classes: m[1] === 'all' ? ['filter-pill', 'academy-nav-pill', 'active'] : ['filter-pill', 'academy-nav-pill'],
        dataset: { academyTab: unescapeAttr(m[1]) },
      })
  );
  const sections = Array.from(html.matchAll(/data-academy-section="([^"]*)"/g), (m) => {
    const id = unescapeAttr(m[1]);
    const el = createElementStub({
      classes: ['academy-section'],
      dataset: { academySection: id },
    });
    if (id === 'languages') {
      el.scrolled = 0;
      el.scrollIntoView = (opts) => {
        el.scrolled += 1;
        el.scrollOpts = opts;
      };
    }
    return el;
  });
  const jumpBtn = createElementStub({
    classes: ['secondary-btn', 'academy-jump-btn'],
    dataset: { jumpSection: 'languages' },
  });
  const noScrollTargetBtn = createElementStub({
    classes: ['secondary-btn', 'academy-jump-btn'],
    dataset: { jumpSection: 'powerups' },
  });

  const powerupBtn = createElementStub({
    classes: ['primary-btn', 'copy-powerup-btn'],
    dataset: { powerupId: 'anti-xy' },
  });
  const commandBtn = createElementStub({
    classes: ['secondary-btn', 'copy-command-btn'],
    dataset: { commandId: '/plan' },
  });
  const handoffBtn = createElementStub({
    classes: ['primary-btn', 'copy-handoff-prompt-btn'],
  });

  const goalSelect = createElementStub({ id: 'langGoalSelect', value: 'web' });
  const prioritySelect = createElementStub({ id: 'langPrioritySelect', value: 'beginner-friendly' });
  const expSelect = createElementStub({ id: 'langExperienceSelect', value: 'beginner' });
  const langResults = createElementStub({ id: 'languagePickerResults' });
  const langAskAiBtn = createElementStub({ id: 'langAskAiBtn' });
  langResults.innerHTML = '';

  const popoverEl = createPopoverStub();
  const sectionHistory = [];
  const toasts = [];
  let backClicks = 0;

  const containerEl = {
    querySelector(selector) {
      if (selector === '#basicsBackBtn') return backBtn;
      if (selector === '#langGoalSelect') return goalSelect;
      if (selector === '#langPrioritySelect') return prioritySelect;
      if (selector === '#langExperienceSelect') return expSelect;
      if (selector === '#languagePickerResults') return langResults;
      if (selector === '#langAskAiBtn') return langAskAiBtn;
      return null;
    },
    querySelectorAll(selector) {
      if (selector === '.academy-nav-pill') return navPills;
      if (selector === '.academy-section' || selector === '[data-academy-section]') return sections;
      if (selector === '.academy-jump-btn') return [jumpBtn, noScrollTargetBtn];
      if (selector === '.copy-powerup-btn') return [powerupBtn];
      if (selector === '.copy-command-btn') return [commandBtn];
      if (selector === '.copy-handoff-prompt-btn') return [handoffBtn];
      return [];
    },
  };

  wireBasicsGuideHandlers({
    containerEl,
    popoverEl,
    onBack: () => {
      backClicks += 1;
    },
    onSectionChange: (sec) => sectionHistory.push(sec),
    onToast: (msg) => toasts.push(msg),
  });

  // Back button is unhidden and invokes onBack
  assert.equal(backBtn.classList.contains('hidden'), false);
  backBtn.trigger('click');
  assert.equal(backClicks, 1);

  // Nav pill switches visible sections and emits onSectionChange
  navPills.find((p) => p.dataset.academyTab === 'level2').trigger('click');
  assert.deepEqual(sectionHistory, ['level2']);
  assert.equal(sections.find((s) => s.dataset.academySection === 'level2').classList.contains('hidden'), false);
  assert.equal(sections.find((s) => s.dataset.academySection === 'level1').classList.contains('hidden'), true);

  // Jump button switches to languages section and scrolls safely, including when target omits scrollIntoView
  jumpBtn.trigger('click');
  assert.deepEqual(sectionHistory, ['level2', 'languages']);
  const langSec = sections.find((s) => s.dataset.academySection === 'languages');
  assert.equal(langSec.scrolled, 1);
  assert.equal(langSec.classList.contains('hidden'), false);
  noScrollTargetBtn.trigger('click');
  assert.deepEqual(sectionHistory, ['level2', 'languages', 'powerups']);

  // Language picker select changes update results live and Ask AI opens popoverEl
  goalSelect.value = 'ai-data';
  prioritySelect.value = 'beginner-friendly';
  expSelect.value = 'beginner';
  goalSelect.trigger('change');
  assert.match(langResults.innerHTML, /#1 Recommended: Python/);

  goalSelect.value = 'cli-backend';
  prioritySelect.value = 'max-speed';
  prioritySelect.trigger('change');
  expSelect.value = 'experienced';
  expSelect.trigger('change');
  assert.match(langResults.innerHTML, /#1 Recommended: Rust/);

  langAskAiBtn.trigger('click');
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(popoverEl.classList.contains('hidden'), false);
  assert.match(popoverEl.innerHTML, /Ask AI About Rust/);
  popoverEl.querySelector('#askAiCloseBtn').trigger('click');
  assert.equal(popoverEl.classList.contains('hidden'), true);

  // Clipboard-denied fallback on Prompt Power-Up and Command Cheat Sheet opens popoverEl + toast
  await powerupBtn.trigger('click');
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(popoverEl.classList.contains('hidden'), false);
  assert.match(popoverEl.innerHTML, /Anti-XY Problem Reality Check/);
  assert.ok(toasts.some((t) => /Prompt box opened/i.test(t)));

  popoverEl.querySelector('#askAiCloseBtn').trigger('click');
  await commandBtn.trigger('click');
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(popoverEl.classList.contains('hidden'), false);
  assert.match(popoverEl.innerHTML, /Command Example: \/plan/);

  popoverEl.querySelector('#askAiCloseBtn').trigger('click');
  await handoffBtn.trigger('click');
  await new Promise((r) => setTimeout(r, 0));
  assert.equal(popoverEl.classList.contains('hidden'), false);
  assert.match(popoverEl.innerHTML, /Milestone Handoff Prompt/);
});
