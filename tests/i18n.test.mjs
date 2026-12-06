import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { createAppServer } from '../src/server/index.mjs';
import { buildWebBundle } from '../src/server/web-bundler.mjs';
import {
  applyStaticTranslations,
  getCurrentLocale,
  loadBasicsLocale,
  loadLocale,
  setBasicsDictionary,
  setLocaleDictionaries,
  t,
  tb,
} from '../src/web/components/i18n.js';
import {
  ANTIGRAVITY_COMMANDS,
  COMMAND_GROUPS,
  LANGUAGES_CATALOG,
  PROMPT_POWER_UPS,
  buildLanguageAskAiPrompt,
  pickRecommendedLanguages,
  renderBasicsGuide,
} from '../src/web/components/basics-guide.js';

function extractPlaceholders(str) {
  return Array.from(String(str || '').matchAll(/\{([A-Za-z0-9_]+)\}/g))
    .map((m) => m[1])
    .sort();
}

async function collectFiles(dir, exts) {
  const out = [];
  const entries = await fs.readdir(dir, { withFileTypes: true });
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      out.push(...(await collectFiles(full, exts)));
    } else if (exts.some((ext) => entry.name.endsWith(ext))) {
      out.push(full);
    }
  }
  return out;
}

const IDENTICAL_VI_KEY_ALLOWLIST = new Set([
  'switcher.scopeGlobalTab',
  'common.global',
  'common.plugin',
  'common.skill',
  'manage.scopeGlobalCount',
  'manage.overflowHiddenSuffix',
  'manage.budgetStripFormat',
  'manage.kindPlugin',
  'manage.agentCountOne',
  'presets.scopeGlobalTag',
  'cards.skillCountOne',
  'cards.tokensShort',
  'cards.subagentPluginScope',
  'install.curatedSummarySuffix',
  'leaderboard.scopeGlobalDest',
  'smartSetup.typeMarketingShort',
  'quickApply.providers',
  'readme.titlePrefix',
  'budget.customBreakdownMcp',
  'chatHealth.chatPrefix',
  'chatHealth.metaChat',
  'chatHealth.contextBadge',
  'placement.suggestedGlobal',
  'duplicates.extrasMarkdown',
  'ruleEditor.globalPrefix',
  'permissions.hookCountOne',
  'agents.globalPrefix',
  'utilities.ghTokenLabel',
  'utilities.ghClientIdLabel',
  'server.projectType.marketingShort',
  'server.health.mcpCount',
  'server.duplicates.pluginSource',
  'server.projectSetup.visEnvLoc',
]);

test('locales/en.json and locales/vi.json have 100% key parity and matching placeholders', async () => {
  const en = JSON.parse(await fs.readFile(path.resolve('locales/en.json'), 'utf8'));
  const vi = JSON.parse(await fs.readFile(path.resolve('locales/vi.json'), 'utf8'));

  const enKeys = Object.keys(en).sort();
  const viKeys = Object.keys(vi).sort();
  assert.deepEqual(viKeys, enKeys);

  for (const key of enKeys) {
    assert.ok(typeof en[key] === 'string' && en[key].trim().length > 0, `Empty en key "${key}"`);
    assert.ok(typeof vi[key] === 'string' && vi[key].trim().length > 0, `Empty vi key "${key}"`);
    assert.deepEqual(
      extractPlaceholders(vi[key]),
      extractPlaceholders(en[key]),
      `Placeholder mismatch on "${key}"`
    );
  }
});

test('locales/vi.json has no unexpected untranslated English UI strings and obeys glossary', async () => {
  const en = JSON.parse(await fs.readFile(path.resolve('locales/en.json'), 'utf8'));
  const vi = JSON.parse(await fs.readFile(path.resolve('locales/vi.json'), 'utf8'));

  const suspicious = Object.keys(en).filter(
    (key) => vi[key] === en[key] && !IDENTICAL_VI_KEY_ALLOWLIST.has(key)
  );
  assert.deepEqual(suspicious, [], `Unexpected verbatim English keys in vi.json: ${suspicious.join(', ')}`);

  assert.equal(vi['topBar.install'], 'Cài thêm');
  assert.notEqual(vi['topBar.install'], 'Cài đặt');
  assert.equal(vi['topBar.settings'], 'Cài đặt');
  assert.equal(vi['topBar.basics'], 'Hướng dẫn');
  assert.equal(vi['topBar.refresh'], 'Làm mới');
  assert.equal(vi['nav.manage'], 'Quản lý');
  assert.equal(vi['nav.health'], 'Tình trạng');
  assert.equal(vi['nav.setup'], 'Thiết lập');
  assert.equal(vi['nav.utilities'], 'Tiện ích');
  assert.equal(vi['switcher.scopeGlobalTab'], 'Global');
  assert.ok(vi['manage.scopeAllCount'].startsWith('Tất cả'));
  assert.ok(vi['manage.scopeProjectCount'].startsWith('Dự án này'));
  assert.ok(vi['manage.scopeGlobalCount'].startsWith('Global'));
  assert.equal(vi['settings.simpleMode'], 'Cơ bản');
  assert.equal(vi['settings.advancedMode'], 'Nâng cao');
  assert.equal(vi['settings.themeSystem'], 'Hệ thống');
  assert.equal(vi['settings.themeLight'], 'Sáng');
  assert.equal(vi['settings.themeDark'], 'Tối');
  assert.equal(vi['switcher.projectOnlyShort'], 'Chỉ dự án này');
  assert.equal(vi['cards.exemptBadge'], 'Luôn bật (ngoại lệ)');
  assert.ok(vi['manage.smartSetupBtn'].includes('Gợi ý thông minh'));
  assert.equal(vi['manage.filtersTitle'], 'Bộ lọc');
  assert.equal(vi['leaderboard.hideInstalled'], 'Ẩn mục đã cài');
  assert.equal(vi['switcher.activeProject'], 'Dự án hiện tại');
  assert.equal(vi['switcher.autoDetected'], 'Tự nhận diện');
  assert.equal(vi['cards.installedInProject'], 'Đã cài trong dự án ✓');
  assert.equal(vi['cards.inThisProject'], 'Có trong dự án này ✓');
});

test('all literal i18n keys across web UI (except basics-guide.js) and server exist in en.json and vi.json', async () => {
  const en = JSON.parse(await fs.readFile(path.resolve('locales/en.json'), 'utf8'));
  const vi = JSON.parse(await fs.readFile(path.resolve('locales/vi.json'), 'utf8'));
  const missing = [];

  const recordKey = (key, source) => {
    if (!Object.prototype.hasOwnProperty.call(en, key) || !Object.prototype.hasOwnProperty.call(vi, key)) {
      missing.push(`${source} -> ${key}`);
    }
  };

  const html = await fs.readFile(path.resolve('src/web/index.html'), 'utf8');
  for (const m of html.matchAll(/data-i18n(?:-[a-z-]+)?="([A-Za-z0-9_.-]+)"/g)) {
    recordKey(m[1], 'src/web/index.html');
  }

  const webFiles = await collectFiles(path.resolve('src/web'), ['.js']);
  for (const file of webFiles) {
    if (file.endsWith(`${path.sep}basics-guide.js`)) continue;
    const rel = path.relative(process.cwd(), file);
    const src = await fs.readFile(file, 'utf8');
    for (const m of src.matchAll(/\b(?:t|tr)\(\s*['"]([A-Za-z0-9_-]+\.[A-Za-z0-9_.-]+)['"]/g)) {
      recordKey(m[1], rel);
    }
  }

  const serverFiles = await collectFiles(path.resolve('src/server'), ['.mjs']);
  for (const file of serverFiles) {
    const rel = path.relative(process.cwd(), file);
    const src = await fs.readFile(file, 'utf8');
    for (const m of src.matchAll(/\bts\(\s*[^,]+,\s*['"]([A-Za-z0-9_-]+\.[A-Za-z0-9_.-]+)['"]/g)) {
      recordKey(m[1], rel);
    }
  }

  assert.deepEqual(missing, [], `Missing i18n keys referenced in code:\n${missing.join('\n')}`);
});

test('i18n engine interpolates variables and falls back cleanly to English when key is missing in vi', () => {
  setLocaleDictionaries({
    en: {
      'greeting.user': 'Hello {name}!',
      'only.english': 'English fallback text',
    },
    active: {
      'greeting.user': 'Xin chào {name}!',
    },
    lang: 'vi',
  });

  assert.equal(getCurrentLocale(), 'vi');
  assert.equal(t('greeting.user', { name: 'Antigravity' }), 'Xin chào Antigravity!');
  assert.equal(t('only.english'), 'English fallback text');
  assert.equal(t('unknown.missing.key'), 'unknown.missing.key');
});

test('applyStaticTranslations updates text, placeholder, title, tooltip, and aria-label on live DOM nodes', async () => {
  const en = JSON.parse(await fs.readFile(path.resolve('locales/en.json'), 'utf8'));
  const vi = JSON.parse(await fs.readFile(path.resolve('locales/vi.json'), 'utf8'));

  const makeMockNode = (attrs) => ({
    attrs: { ...attrs },
    textContent: '',
    getAttribute(name) {
      return Object.prototype.hasOwnProperty.call(this.attrs, name) ? this.attrs[name] : null;
    },
    setAttribute(name, val) {
      this.attrs[name] = String(val);
    },
  });

  const nodesByAttr = {
    '[data-i18n]': [makeMockNode({ 'data-i18n': 'nav.manage' })],
    '[data-i18n-placeholder]': [makeMockNode({ 'data-i18n-placeholder': 'manage.searchPlaceholder' })],
    '[data-i18n-title]': [makeMockNode({ 'data-i18n-title': 'topBar.refreshTooltip' })],
    '[data-i18n-tooltip]': [makeMockNode({ 'data-i18n-tooltip': 'nav.healthTooltip' })],
    '[data-i18n-aria]': [makeMockNode({ 'data-i18n-aria': 'nav.mainAria' })],
    '[data-i18n-aria-label]': [makeMockNode({ 'data-i18n-aria-label': 'cards.uninstallViaSettingsAria' })],
  };

  const mockRoot = {
    querySelectorAll(selector) {
      return nodesByAttr[selector] || [];
    },
  };

  setLocaleDictionaries({ en, active: vi, lang: 'vi' });
  applyStaticTranslations(mockRoot);
  assert.equal(nodesByAttr['[data-i18n]'][0].textContent, vi['nav.manage']);
  assert.equal(nodesByAttr['[data-i18n-placeholder]'][0].attrs.placeholder, vi['manage.searchPlaceholder']);
  assert.equal(nodesByAttr['[data-i18n-title]'][0].attrs.title, vi['topBar.refreshTooltip']);
  assert.equal(nodesByAttr['[data-i18n-tooltip]'][0].attrs['data-tooltip'], vi['nav.healthTooltip']);
  assert.equal(nodesByAttr['[data-i18n-aria]'][0].attrs['aria-label'], vi['nav.mainAria']);
  assert.equal(nodesByAttr['[data-i18n-aria-label]'][0].attrs['aria-label'], vi['cards.uninstallViaSettingsAria']);

  setLocaleDictionaries({ en, active: en, lang: 'en' });
  applyStaticTranslations(mockRoot);
  assert.equal(nodesByAttr['[data-i18n]'][0].textContent, en['nav.manage']);
  assert.equal(nodesByAttr['[data-i18n-placeholder]'][0].attrs.placeholder, en['manage.searchPlaceholder']);
  assert.equal(nodesByAttr['[data-i18n-title]'][0].attrs.title, en['topBar.refreshTooltip']);
  assert.equal(nodesByAttr['[data-i18n-aria]'][0].attrs['aria-label'], en['nav.mainAria']);
});

test('buildWebBundle emits syntactically valid classic JavaScript', async () => {
  const code = await buildWebBundle(path.resolve('src/web'));
  assert.ok(typeof code === 'string' && code.length > 1000);
  assert.doesNotThrow(() => new vm.Script(code));
});

test('HTTP server serves /locales/en.json & /locales/vi.json and honors ?lang=vi and X-App-Lang headers', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'agy-i18n-srv-'));
  const geminiDir = path.join(root, '.gemini');
  const dataDir = path.join(root, 'data');
  const projectDir = path.join(root, 'project');
  await fs.mkdir(path.join(geminiDir, 'config'), { recursive: true });
  await fs.mkdir(dataDir, { recursive: true });
  await fs.mkdir(projectDir, { recursive: true });

  const enDict = JSON.parse(await fs.readFile(path.resolve('locales/en.json'), 'utf8'));
  const viDict = JSON.parse(await fs.readFile(path.resolve('locales/vi.json'), 'utf8'));

  const srv = createAppServer({
    port: 0,
    geminiDir,
    dataDir,
    defaultProjectDir: projectDir,
    trashDir: path.join(root, 'trash'),
    agentsReposDir: path.join(root, 'repos'),
  });

  try {
    const port = await srv.start();
    const base = `http://127.0.0.1:${port}`;

    const enRes = await fetch(`${base}/locales/en.json`);
    assert.equal(enRes.status, 200);
    const enData = await enRes.json();
    assert.equal(enData['nav.manage'], 'Manage');

    const viRes = await fetch(`${base}/locales/vi.json`);
    assert.equal(viRes.status, 200);
    const viData = await viRes.json();
    assert.equal(viData['nav.manage'], 'Quản lý');

    const loaded = await loadLocale('vi', {
      fetchImpl: (u) => fetch(`${base}${u}`),
    });
    assert.equal(loaded.lang, 'vi');
    assert.equal(t('nav.manage'), 'Quản lý');

    const travRes = await fetch(`${base}/locales/..%2Fpackage.json`);
    assert.equal(travRes.status, 403);

    const [scanEn, scanViQuery, scanViHeader] = await Promise.all([
      fetch(`${base}/api/scan`).then((r) => r.json()),
      fetch(`${base}/api/scan?lang=vi`).then((r) => r.json()),
      fetch(`${base}/api/scan`, { headers: { 'X-App-Lang': 'vi' } }).then((r) => r.json()),
    ]);
    assert.notEqual(
      JSON.stringify(scanViQuery.projectRecommendations),
      JSON.stringify(scanEn.projectRecommendations)
    );
    assert.equal(
      JSON.stringify(scanViHeader.projectRecommendations),
      JSON.stringify(scanViQuery.projectRecommendations)
    );
    assert.ok(JSON.stringify(scanViQuery).includes(viDict['server.health.adviceGlobalOk'] || viDict['server.projectType.coding']));

    const chatVi = await fetch(`${base}/api/chat-health?lang=vi`).then((r) => r.json());
    assert.equal(chatVi.ok, true);
    assert.ok(JSON.stringify(chatVi).includes(viDict['server.chatHealth.compPowertools']));
    assert.equal(chatVi.live?.unverifiedReason, viDict['server.chatHealth.unverifiedDefault']);

    const checkinVi = await fetch(`${base}/api/chat-health/checkin`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: base,
        'X-App-Lang': 'vi',
      },
      body: JSON.stringify({ contextPercent: 50, compactions: 0, subagentCount: 1 }),
    }).then((r) => r.json());
    assert.equal(checkinVi.ok, true);
    assert.equal(checkinVi.verdict.label, viDict['server.chatHealth.yellowLabel']);

    const setupVi = await fetch(`${base}/api/project-setup?lang=vi`).then((r) => r.json());
    assert.ok(JSON.stringify(setupVi).includes(viDict['server.projectSetup.visGeminiWhy']));
    assert.ok(JSON.stringify(setupVi).includes(viDict['server.projectSetup.deny1Why']));

    const permVi = await fetch(`${base}/api/permissions-hooks?lang=vi`).then((r) => r.json());
    assert.equal(permVi.ok, true);
    assert.ok(JSON.stringify(permVi).includes(viDict['server.permissions.preset.balanced-coding.desc']));

    const emptyGoalRes = await fetch(`${base}/api/goal-finder`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: base,
        'X-App-Lang': 'vi',
      },
      body: JSON.stringify({ goalText: '' }),
    });
    assert.equal(emptyGoalRes.status, 400);
    const emptyGoalJson = await emptyGoalRes.json();
    assert.equal(emptyGoalJson.error, viDict['server.errors.goalRequired']);
    assert.notEqual(emptyGoalJson.error, enDict['server.errors.goalRequired']);

    const validGoalRes = await fetch(`${base}/api/goal-finder`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: base,
        'X-App-Lang': 'vi',
      },
      body: JSON.stringify({ goalText: 'help me debug a test' }),
    });
    assert.equal(validGoalRes.status, 200);
    const validGoalJson = await validGoalRes.json();
    assert.ok(validGoalJson && typeof validGoalJson === 'object');

    const methodRes = await fetch(`${base}/api/unknown?lang=vi`, {
      method: 'PUT',
      headers: { Origin: base },
    });
    assert.equal(methodRes.status, 405);
    const methodJson = await methodRes.json();
    assert.equal(methodJson.error, viDict['server.errors.methodNotAllowed']);

    const basicsViRes = await fetch(`${base}/locales/basics-vi.json`);
    assert.equal(basicsViRes.status, 200);
    const basicsViJson = await basicsViRes.json();
    assert.equal(basicsViJson['basics.traffic.zone0.badge'], 'Xanh (<40%)');

    const loadedBasics = await loadBasicsLocale('vi', {
      fetchImpl: (u) => fetch(`${base}${u}`),
    });
    assert.equal(loadedBasics.lang, 'vi');
    assert.equal(tb('basics.tos.badge', 'Account Safety'), 'An toàn tài khoản');
  } finally {
    await srv.stop();
    await fs.rm(root, { recursive: true, force: true });
  }
});

test('locales/basics-vi.json covers all Basics 101 keys, placeholders, commands, and live-switches between vi and en', async () => {
  const en = JSON.parse(await fs.readFile(path.resolve('locales/en.json'), 'utf8'));
  const vi = JSON.parse(await fs.readFile(path.resolve('locales/vi.json'), 'utf8'));
  const basicsVi = JSON.parse(await fs.readFile(path.resolve('locales/basics-vi.json'), 'utf8'));

  for (const [key, val] of Object.entries(basicsVi)) {
    assert.ok(key.startsWith('basics.'), `Unexpected key namespace in basics-vi.json: ${key}`);
    assert.ok(typeof val === 'string' && val.trim().length > 0, `Empty basics-vi key "${key}"`);
  }

  const basicsSrc = await fs.readFile(path.resolve('src/web/components/basics-guide.js'), 'utf8');
  for (const m of basicsSrc.matchAll(/\btb\(\s*['"]([A-Za-z0-9_.-]+)['"]/g)) {
    const key = m[1];
    assert.ok(
      Object.prototype.hasOwnProperty.call(basicsVi, key) || Object.prototype.hasOwnProperty.call(vi, key),
      `Missing Basics 101 key in basics-vi.json/vi.json: ${key}`
    );
  }

  for (let i = 0; i < 4; i++) {
    assert.ok(basicsVi[`basics.compare.row${i}.name`]);
    assert.ok(basicsVi[`basics.compare.row${i}.whenNotToHave`]);
  }
  for (const grp of COMMAND_GROUPS) {
    assert.ok(basicsVi[`basics.commands.group.${grp.id}.title`], `Missing group title for ${grp.id}`);
    assert.ok(basicsVi[`basics.commands.group.${grp.id}.tip`], `Missing group tip for ${grp.id}`);
  }
  for (const cmd of ANTIGRAVITY_COMMANDS) {
    assert.ok(basicsVi[`basics.commands.cmd.${cmd.command}.what`], `Missing cmd what for ${cmd.command}`);
    assert.ok(basicsVi[`basics.commands.cmd.${cmd.command}.when`], `Missing cmd when for ${cmd.command}`);
    const ex = basicsVi[`basics.commands.cmd.${cmd.command}.examplePrompt`];
    assert.ok(ex && ex.includes(cmd.command), `Missing/invalid examplePrompt for ${cmd.command}`);
    if (cmd.quotaTip) {
      assert.ok(basicsVi[`basics.commands.cmd.${cmd.command}.quotaTip`], `Missing quotaTip for ${cmd.command}`);
    }
  }
  for (const card of PROMPT_POWER_UPS) {
    assert.ok(basicsVi[`basics.powerups.${card.id}.title`]);
    assert.ok(basicsVi[`basics.powerups.${card.id}.prompt`]);
  }
  for (const lang of LANGUAGES_CATALOG) {
    assert.ok(basicsVi[`basics.langPicker.lang.${lang.id}.tagline`]);
    assert.ok(basicsVi[`basics.langPicker.lang.${lang.id}.reason.web`]);
  }

  try {
    setLocaleDictionaries({ en, active: vi, lang: 'vi' });
    setBasicsDictionary('vi', basicsVi);

    const viHtml = renderBasicsGuide(3, 12, 'all', { showBack: true });
    assert.match(viHtml, /Antigravity Cơ bản 101/);
    assert.match(viHtml, /Hướng dẫn Đèn giao thông cho Context/);
    assert.match(viHtml, /Xanh \(&lt;40%\)/);
    assert.match(viHtml, /Vàng \(40%–55% hoặc Đã nén 1 lần\)/);
    assert.match(viHtml, /Đỏ \(55%\+ hoặc Đã nén 2 lần\)/);
    assert.match(viHtml, /Quy trình giữ mọi cuộc chat gọn gàng/);
    assert.match(viHtml, /Chép Prompt bàn giao/);
    assert.match(viHtml, /Lưu ý Điều khoản Antigravity Tháng 12\/2026/);
    assert.match(viHtml, /agy -p/);
    assert.match(viHtml, /data-label="Khi nào KHÔNG nên dùng"/);
    assert.match(viHtml, /Bộ công cụ Prompt hữu ích 1 chạm/);
    assert.match(viHtml, /Bảng tra cứu các lệnh Antigravity cần nhớ/);
    assert.match(viHtml, /Chỉ trên App/);
    assert.match(viHtml, /Mẹo hạn mức/);
    assert.match(viHtml, /Ngôn ngữ nào hợp với dự án của tôi/);
    for (const keptToken of ['/plan', '/goal', '/compact', '/btw', 'GEMINI.md', '.agents/rules/', 'progress.md', 'Token', 'Context', 'MCP']) {
      assert.ok(viHtml.includes(keptToken), `Vietnamese Basics 101 missing preserved term: ${keptToken}`);
    }

    const viRanked = pickRecommendedLanguages({ goal: 'web', priority: 'beginner-friendly', experience: 'beginner' });
    assert.equal(viRanked[0].rankLabel, 'Phù hợp nhất');
    const viPrompt = buildLanguageAskAiPrompt({ goal: 'web', priority: 'beginner-friendly', experience: 'beginner', ranked: viRanked });
    assert.match(viPrompt, /bằng tiếng Việt/);
    assert.match(viPrompt, /GEMINI\.md/);

    // Switching back to English must live-update immediately
    setLocaleDictionaries({ en, active: en, lang: 'en' });
    const enHtml = renderBasicsGuide(3, 12, 'all', { showBack: true });
    assert.match(enHtml, /Traffic-Light Context Guide/);
    assert.match(enHtml, /data-label="When NOT to Have It"/);
    assert.match(enHtml, /Copy Handoff Prompt/);
    const enRanked = pickRecommendedLanguages({ goal: 'web', priority: 'beginner-friendly', experience: 'beginner' });
    assert.equal(enRanked[0].rankLabel, 'Best Fit');
  } finally {
    setLocaleDictionaries({ en, active: en, lang: 'en' });
    setBasicsDictionary('vi', null);
  }
});
