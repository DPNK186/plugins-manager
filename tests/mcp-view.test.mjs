import test from 'node:test';
import assert from 'node:assert/strict';
import {
  inspectMcpConfigWarnings,
  parseMcpArgsInput,
  parseMcpEnvInput,
  renderMcpView,
  wireMcpViewHandlers,
} from '../src/web/components/mcp-view.js';

function createSampleScan({ projectOnly = false, empty = false } = {}) {
  return {
    projectOnly,
    health: {
      customizationsBudget: {
        tokens: empty ? 0 : 4500,
        limit: 20000,
        percent: empty ? 0 : 23,
        breakdown: {
          skills: { tokens: 1000, count: 4 },
          subagents: { tokens: 500, count: 1 },
          mcp: { tokens: empty ? 0 : 1500, count: empty ? 0 : 2 },
        },
      },
    },
    globalMcpServers: empty
      ? []
      : [
          {
            id: 'context7',
            scope: 'global',
            readOnly: false,
            disabled: false,
            transport: 'http',
            targetLabel: 'https://mcp.context7.com/mcp',
            legacyWarning: null,
            tools: [
              { name: 'resolve-library-id', sizeBytes: 1750, disabled: false },
              { name: 'query-docs', sizeBytes: 1750, disabled: true },
            ],
            disabledTools: ['query-docs'],
            totalToolCount: 2,
            toolCount: 1,
            schemaBytes: 3500,
            activeSchemaBytes: 1750,
          },
          {
            id: 'legacy-srv',
            scope: 'global',
            readOnly: false,
            disabled: true,
            transport: 'stdio',
            targetLabel: 'npx -y @demo/legacy-mcp --flag',
            legacyWarning: 'Uses legacy "httpUrl" — rename it to "serverUrl" for Streamable HTTP.',
            tools: [],
            disabledTools: [],
            totalToolCount: 0,
            toolCount: 0,
            schemaBytes: 1750,
            activeSchemaBytes: 0,
          },
        ],
    projectMcpServers: empty
      ? []
      : [
          {
            id: 'local-db',
            scope: 'project',
            readOnly: false,
            disabled: false,
            transport: 'stdio',
            targetLabel: 'node ./scripts/db-mcp.mjs',
            legacyWarning: null,
            tools: [{ name: 'query_db', sizeBytes: 3500, disabled: false }],
            disabledTools: [],
            totalToolCount: 1,
            toolCount: 1,
            schemaBytes: 3500,
            activeSchemaBytes: 3500,
          },
        ],
    plugins: empty
      ? []
      : [
          {
            id: 'plug-pack',
            name: 'Plug Pack',
            enabled: true,
            scope: 'global',
            mcpServers: [
              {
                id: 'plug-mcp',
                scope: 'plugin',
                readOnly: true,
                pluginId: 'plug-pack',
                pluginName: 'Plug Pack',
                disabled: false,
                transport: 'stdio',
                targetLabel: 'node plug.mjs',
                legacyWarning: null,
                tools: [{ name: 'plug_ping', sizeBytes: 700, disabled: false }],
                disabledTools: [],
                totalToolCount: 1,
                toolCount: 1,
                schemaBytes: 700,
                activeSchemaBytes: 700,
              },
            ],
          },
        ],
  };
}

function createElementStub({
  id = '',
  classes = [],
  dataset = {},
  value = '',
  textContent = '',
  checked = false,
  disabled = false,
  open = false,
} = {}) {
  const classSet = new Set(classes);
  const listeners = new Map();
  const attrs = new Map();
  return {
    id,
    dataset,
    value,
    textContent,
    checked,
    disabled,
    open,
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
    setAttribute(name, val) {
      attrs.set(name, String(val));
    },
    getAttribute(name) {
      return attrs.get(name) ?? null;
    },
    addEventListener(type, fn) {
      if (!listeners.has(type)) listeners.set(type, []);
      listeners.get(type).push(fn);
    },
    async trigger(type, eventOverrides = {}) {
      const event = {
        target: this,
        currentTarget: this,
        preventDefault() {},
        ...eventOverrides,
      };
      for (const fn of listeners.get(type) || []) {
        await fn(event);
      }
    },
    querySelector() {
      return null;
    },
    querySelectorAll() {
      return [];
    },
  };
}

test('renderMcpView renders all 3 MCP sections, badges, tool drawers, token weights, legacy warnings, and projectOnly notice', () => {
  const openToolDrawers = new Set(['global:context7']);
  const html = renderMcpView({
    scan: createSampleScan(),
    projectDir: '/tmp/proj',
    openToolDrawers,
  });

  // Summary card & reminder
  assert.match(html, /MCP tool schemas stay loaded in every prompt/i);
  assert.match(html, /1,500/);
  assert.match(html, /20,000/);

  // 3 required sections
  assert.match(html, /Global MCP Servers/);
  assert.match(html, /This Project['’]s MCP Servers/);
  assert.match(html, /Bundled in Plugins \(Read-Only\)/);

  // Transport badges
  assert.match(html, /Remote HTTP/);
  assert.match(html, /Local Command/);

  // Active vs total tools & token weights
  assert.match(html, /Tools \(1 active \/ 2 total\)/);
  assert.match(html, /~500 tokens/);
  assert.match(html, /~0 tokens/);
  assert.match(html, /~1,000 tokens/);

  // Legacy warning & uncached-tools plain-English note
  assert.match(html, /Uses legacy &quot;httpUrl&quot;/);
  assert.match(html, /after Antigravity connects to this server once/i);

  // Open drawer persisted for global:context7 while closed for project:local-db
  assert.match(html, /data-drawer-id="global:context7"[^>]*open/);
  assert.doesNotMatch(html, /data-drawer-id="project:local-db"[^>]*open/);

  // Plugin-bundled MCP is read-only without server/tool mutation switches
  assert.match(html, /Plug Pack/);
  assert.match(html, /Read-Only/);
  assert.doesNotMatch(html, /class="mcp-server-toggle"[^>]*data-server-id="plug-mcp"/);
  assert.doesNotMatch(html, /class="mcp-tool-toggle"[^>]*data-server-id="plug-mcp"/);

  // Project-Only Mode notice AND paused state on Global + Global-Plugin cards (0 tokens, badge-off, 0 active tools)
  const projectOnlyHtml = renderMcpView({ scan: createSampleScan({ projectOnly: true }), openToolDrawers: new Set() });
  assert.match(projectOnlyHtml, /Project-Only Mode is On/i);

  const projOnlyGlobalCard = projectOnlyHtml.slice(
    projectOnlyHtml.indexOf('<div class="item-title">context7</div>'),
    projectOnlyHtml.indexOf('<div class="item-title">legacy-srv</div>')
  );
  assert.match(projOnlyGlobalCard, /~0 tokens/);
  assert.match(projOnlyGlobalCard, /<span class="badge badge-off">0\/2 active<\/span>/);
  assert.doesNotMatch(projOnlyGlobalCard, /<span class="badge badge-on">/);
  assert.match(projOnlyGlobalCard, /Tools \(0 active \/ 2 total\)/);
  assert.match(projOnlyGlobalCard, /Project-Only Mode is On, so global MCP tools are paused here/i);

  // Project-scoped MCP server stays active even in Project-Only Mode
  const projOnlyProjectCard = projectOnlyHtml.slice(
    projectOnlyHtml.indexOf('<div class="item-title">local-db</div>'),
    projectOnlyHtml.indexOf('Bundled in Plugins (Read-Only)')
  );
  assert.match(projOnlyProjectCard, /~1,000 tokens/);
  assert.match(projOnlyProjectCard, /<span class="badge badge-on">1\/1 active<\/span>/);
  assert.match(projOnlyProjectCard, /Tools \(1 active \/ 1 total\)/);

  // Global-plugin MCP in Project-Only Mode also drops to ~0 tokens and badge-off
  const projOnlyPluginCard = projectOnlyHtml.slice(projectOnlyHtml.indexOf('<div class="item-title">plug-mcp</div>'));
  assert.match(projOnlyPluginCard, /~0 tokens/);
  assert.match(projOnlyPluginCard, /<span class="badge badge-off">0\/1 active<\/span>/);
  assert.doesNotMatch(projOnlyPluginCard, /<span class="badge badge-on">/);
  assert.match(projOnlyPluginCard, /Tools \(0 active \/ 1 total\)/);

  // Empty states for all 3 sections
  const emptyHtml = renderMcpView({ scan: createSampleScan({ empty: true }), openToolDrawers: new Set() });
  assert.match(emptyHtml, /No Global MCP servers/i);
  assert.match(emptyHtml, /No MCP servers in this project/i);
  assert.match(emptyHtml, /No plugin-bundled MCP servers/i);

  // openAddForm option opens Add panel directly, and disabled plugin MCP shows ~0 tokens + badge-off + 0/1 active + Tools (0 active / 1 total)
  const openAddScan = createSampleScan();
  openAddScan.plugins[0].enabled = false;
  const openAddHtml = renderMcpView({ scan: openAddScan, openAddForm: true });
  assert.match(openAddHtml, /id="mcpAddPanel" class="card mcp-add-panel "/);
  const disabledPluginCard = openAddHtml.slice(openAddHtml.indexOf('<div class="item-title">plug-mcp</div>'));
  assert.match(disabledPluginCard, /Plugin Off/);
  assert.match(disabledPluginCard, /~0 tokens/);
  assert.match(disabledPluginCard, /<span class="badge badge-off">0\/1 active<\/span>/);
  assert.doesNotMatch(disabledPluginCard, /<span class="badge badge-on">/);
  assert.match(disabledPluginCard, /Tools \(0 active \/ 1 total\)/);

  // Fallback mcpTokens sum when scan.health.customizationsBudget.breakdown.mcp is omitted
  const noBreakdownScan = createSampleScan();
  noBreakdownScan.health = {};
  const fallbackBudgetHtml = renderMcpView({ scan: noBreakdownScan });
  // context7 (500) + legacy-srv (0) + local-db (1000) + plug-mcp (200) = 1,700 tokens
  assert.match(fallbackBudgetHtml, /MCP: ~1,700 tokens/);
  assert.match(fallbackBudgetHtml, /3 active servers/);

  // addDraft restores active mode, scope, typed inputs, and initial live warning on re-render
  const draftHtml = renderMcpView({
    scan: createSampleScan({ empty: true }),
    addFormOpen: true,
    addDraft: {
      mode: 'json',
      scope: 'project',
      serverId: 'draft-srv',
      serverUrl: '',
      command: 'npx',
      args: '-y demo',
      env: 'KEY=1',
      rawJson: '{"draft-srv":{"httpUrl":"https://legacy.test/mcp"}}',
    },
  });
  assert.match(draftHtml, /data-mode="json"[^>]*aria-pressed="true"/);
  assert.match(draftHtml, /data-mode="http"[^>]*aria-pressed="false"/);
  assert.match(draftHtml, /id="mcpModeFieldsHttp" class="mcp-mode-fields hidden"/);
  assert.match(draftHtml, /id="mcpModeFieldsJson" class="mcp-mode-fields"/);
  assert.match(draftHtml, /<option value="project" selected>/);
  assert.match(draftHtml, /id="mcpAddServerId"[^>]*value="draft-srv"/);
  assert.match(draftHtml, /id="mcpAddLiveWarning" class="warning-box "[^>]*>[^<]*serverUrl/);
});

test('renderMcpView escapes dynamic server IDs, URLs, and warnings against HTML injection', () => {
  const scan = createSampleScan({ empty: true });
  scan.globalMcpServers = [
    {
      id: 'bad<img src=x onerror=alert(1)>',
      scope: 'global',
      readOnly: false,
      disabled: false,
      transport: 'http',
      targetLabel: 'https://example.com/?q=<script>alert(1)</script>',
      legacyWarning: 'Warn <b>bold</b>',
      tools: [{ name: '<tool>', sizeBytes: 350, disabled: false }],
      disabledTools: [],
      totalToolCount: 1,
      toolCount: 1,
      schemaBytes: 350,
      activeSchemaBytes: 350,
    },
  ];

  const html = renderMcpView({ scan, openToolDrawers: new Set() });
  assert.doesNotMatch(html, /<img src=x/);
  assert.doesNotMatch(html, /<script>/);
  assert.doesNotMatch(html, /<b>bold<\/b>/);
  assert.match(html, /&lt;img src=x/);
});

test('inspectMcpConfigWarnings detects legacy httpUrl and deprecated sse in form fields and raw JSON', () => {
  assert.deepEqual(inspectMcpConfigWarnings({ mode: 'http', serverUrl: 'https://mcp.example.com/mcp' }), []);
  assert.deepEqual(inspectMcpConfigWarnings({ mode: 'json', rawJson: '{"srv":{"serverUrl":"https://ok.test/mcp"}}' }), []);

  const httpUrlWarn = inspectMcpConfigWarnings({ httpUrl: 'https://legacy.example.com/mcp' });
  assert.equal(httpUrlWarn.length, 1);
  assert.match(httpUrlWarn[0], /serverUrl/i);

  const typeSseWarn = inspectMcpConfigWarnings({ type: 'sse', serverUrl: 'https://legacy.example.com/mcp' });
  assert.equal(typeSseWarn.length, 1);
  assert.match(typeSseWarn[0], /Streamable HTTP/i);

  const transportSseWarn = inspectMcpConfigWarnings({ transport: 'sse' });
  assert.equal(transportSseWarn.length, 1);
  assert.match(transportSseWarn[0], /Streamable HTTP/i);

  const slashSseWarn = inspectMcpConfigWarnings({ mode: 'http', serverUrl: 'https://example.com/sse' });
  assert.equal(slashSseWarn.length, 1);
  assert.match(slashSseWarn[0], /\/sse/);

  const rawComboWarns = inspectMcpConfigWarnings({
    mode: 'json',
    rawJson: JSON.stringify({ mcpServers: { bad: { httpUrl: 'https://example.com/sse', type: 'sse' } } }),
  });
  assert.ok(rawComboWarns.some((w) => /serverUrl/i.test(w)));
  assert.ok(rawComboWarns.some((w) => /Streamable HTTP/i.test(w)));

  const partialJsonWarns = inspectMcpConfigWarnings({
    mode: 'json',
    rawJson: '{"bad": { "httpUrl": "https://example.com/sse"',
  });
  assert.ok(partialJsonWarns.some((w) => /serverUrl/i.test(w)));
  assert.ok(partialJsonWarns.some((w) => /\/sse/.test(w)));
});

test('parseMcpArgsInput and parseMcpEnvInput handle JSON, KEY=VALUE lines, and malformed input cleanly', () => {
  assert.equal(parseMcpArgsInput('   '), undefined);
  assert.equal(parseMcpArgsInput('-y @scope/mcp'), '-y @scope/mcp');
  assert.deepEqual(parseMcpArgsInput('["-y", "@scope/mcp"]'), ['-y', '@scope/mcp']);
  assert.throws(() => parseMcpArgsInput('["-y", broken'), /valid JSON list/i);
  assert.throws(() => parseMcpArgsInput('[123]'), /only text items/i);

  assert.equal(parseMcpEnvInput('  '), undefined);
  assert.deepEqual(parseMcpEnvInput('TOKEN=abc==\nPORT=3000'), { TOKEN: 'abc==', PORT: '3000' });
  assert.deepEqual(parseMcpEnvInput('{"TOKEN":"abc","NUM":42}'), { TOKEN: 'abc', NUM: '42' });
  assert.throws(() => parseMcpEnvInput('BAD_LINE'), /KEY=VALUE/i);
  assert.throws(() => parseMcpEnvInput('{bad json'), /syntax error/i);
  assert.throws(() => parseMcpEnvInput('["not-object"]'), /JSON object/i);
});

function buildWiringHarness({ addFormOpen = false } = {}) {
  const toggleAddBtn = createElementStub({ id: 'mcpToggleAddBtn' });
  const addPanel = createElementStub({
    id: 'mcpAddPanel',
    classes: addFormOpen ? ['card', 'mcp-add-panel'] : ['card', 'mcp-add-panel', 'hidden'],
  });
  const addCancelBtn = createElementStub({ id: 'mcpAddCancelBtn' });
  const addForm = createElementStub({ id: 'mcpAddForm' });
  const scopeSelect = createElementStub({ id: 'mcpAddScope', value: 'global' });
  const serverIdInput = createElementStub({ id: 'mcpAddServerId', value: '' });
  const serverUrlInput = createElementStub({ id: 'mcpAddServerUrl', value: '' });
  const commandInput = createElementStub({ id: 'mcpAddCommand', value: '' });
  const argsInput = createElementStub({ id: 'mcpAddArgs', value: '' });
  const envInput = createElementStub({ id: 'mcpAddEnv', value: '' });
  const rawJsonInput = createElementStub({ id: 'mcpAddRawJson', value: '' });
  const liveWarningBox = createElementStub({ id: 'mcpAddLiveWarning', classes: ['warning-box', 'hidden'] });
  const errorBox = createElementStub({ id: 'mcpAddError', classes: ['warning-box', 'mcp-error-box', 'hidden'] });
  const submitBtn = createElementStub({ id: 'mcpAddSubmitBtn', textContent: 'Add MCP Server' });

  const modeFieldsHttp = createElementStub({ id: 'mcpModeFieldsHttp', classes: ['mcp-mode-fields'] });
  const modeFieldsStdio = createElementStub({ id: 'mcpModeFieldsStdio', classes: ['mcp-mode-fields', 'hidden'] });
  const modeFieldsJson = createElementStub({ id: 'mcpModeFieldsJson', classes: ['mcp-mode-fields', 'hidden'] });

  const modeButtons = ['http', 'stdio', 'json'].map((mode) =>
    createElementStub({
      classes: mode === 'http' ? ['scope-tab', 'mcp-mode-btn', 'active'] : ['scope-tab', 'mcp-mode-btn'],
      dataset: { mode },
    })
  );

  const serverToggle = createElementStub({
    classes: ['mcp-server-toggle'],
    dataset: { scope: 'global', serverId: 'context7' },
    checked: true,
  });
  const toolToggle = createElementStub({
    classes: ['mcp-tool-toggle'],
    dataset: { scope: 'global', serverId: 'context7', toolName: 'resolve-library-id', drawerId: 'global:context7' },
    checked: true,
  });
  const toolDrawer = createElementStub({
    classes: ['bundled-drawer', 'mcp-tools-drawer'],
    dataset: { drawerId: 'global:context7' },
    open: true,
  });

  const containerEl = {
    querySelector(selector) {
      const map = {
        '#mcpToggleAddBtn': toggleAddBtn,
        '#mcpAddPanel': addPanel,
        '#mcpAddCancelBtn': addCancelBtn,
        '#mcpAddForm': addForm,
        '#mcpAddScope': scopeSelect,
        '#mcpAddServerId': serverIdInput,
        '#mcpAddServerUrl': serverUrlInput,
        '#mcpAddCommand': commandInput,
        '#mcpAddArgs': argsInput,
        '#mcpAddEnv': envInput,
        '#mcpAddRawJson': rawJsonInput,
        '#mcpAddLiveWarning': liveWarningBox,
        '#mcpAddError': errorBox,
        '#mcpAddSubmitBtn': submitBtn,
        '#mcpModeFieldsHttp': modeFieldsHttp,
        '#mcpModeFieldsStdio': modeFieldsStdio,
        '#mcpModeFieldsJson': modeFieldsJson,
      };
      return map[selector] || null;
    },
    querySelectorAll(selector) {
      if (selector === '.mcp-mode-btn') return modeButtons;
      if (selector === '.mcp-server-toggle') return [serverToggle];
      if (selector === '.mcp-tool-toggle') return [toolToggle];
      if (selector === '.mcp-tools-drawer') return [toolDrawer];
      return [];
    },
  };

  return {
    containerEl,
    els: {
      toggleAddBtn,
      addPanel,
      addCancelBtn,
      addForm,
      scopeSelect,
      serverIdInput,
      serverUrlInput,
      commandInput,
      argsInput,
      envInput,
      rawJsonInput,
      liveWarningBox,
      errorBox,
      submitBtn,
      modeFieldsHttp,
      modeFieldsStdio,
      modeFieldsJson,
      modeButtons,
      serverToggle,
      toolToggle,
      toolDrawer,
    },
  };
}

test('wireMcpViewHandlers toggles servers and tools and preserves openToolDrawers Set across re-renders', async () => {
  const prevFetch = globalThis.fetch;
  const calls = [];
  let nextResponse = { status: 200, body: { ok: true } };

  globalThis.fetch = async (url, init) => {
    calls.push({ url, payload: JSON.parse(init.body) });
    return {
      ok: nextResponse.status >= 200 && nextResponse.status < 300,
      status: nextResponse.status,
      json: async () => nextResponse.body,
    };
  };

  try {
    const { containerEl, els } = buildWiringHarness();
    const openToolDrawers = new Set();
    const toasts = [];
    let updatedCount = 0;

    wireMcpViewHandlers({
      containerEl,
      projectDir: '/proj/app',
      openToolDrawers,
      onUpdated: () => {
        updatedCount += 1;
      },
      onToast: (msg) => toasts.push(msg),
    });

    // 1. Server toggle off posts to /api/mcp/toggle-server and calls onUpdated
    els.serverToggle.checked = false;
    await els.serverToggle.trigger('change');
    assert.equal(calls.length, 1);
    assert.equal(calls[0].url, '/api/mcp/toggle-server');
    assert.deepEqual(calls[0].payload, {
      scope: 'global',
      projectDir: '/proj/app',
      serverId: 'context7',
      disabled: true,
    });
    assert.equal(updatedCount, 1);

    // 2. Failed server toggle reverts checked state and shows toast without calling onUpdated
    nextResponse = { status: 400, body: { error: 'Could not update MCP server.' } };
    els.serverToggle.checked = true;
    await els.serverToggle.trigger('change');
    assert.equal(els.serverToggle.checked, false);
    assert.equal(updatedCount, 1);
    assert.match(toasts.at(-1), /Could not update MCP server/);

    // 3. Tool toggle posts to /api/mcp/toggle-tool, keeps drawer in openToolDrawers Set, and awaits onUpdated before re-enabling
    let disabledDuringOnUpdated = null;
    nextResponse = { status: 200, body: { ok: true } };
    const { containerEl: asyncContainer, els: asyncEls } = buildWiringHarness();
    wireMcpViewHandlers({
      containerEl: asyncContainer,
      projectDir: '/proj/app',
      openToolDrawers,
      onUpdated: async () => {
        disabledDuringOnUpdated = asyncEls.toolToggle.disabled;
        updatedCount += 1;
      },
      onToast: (msg) => toasts.push(msg),
    });
    asyncEls.toolToggle.checked = false;
    await asyncEls.toolToggle.trigger('change');
    assert.equal(calls[2].url, '/api/mcp/toggle-tool');
    assert.deepEqual(calls[2].payload, {
      scope: 'global',
      projectDir: '/proj/app',
      serverId: 'context7',
      toolName: 'resolve-library-id',
      disabled: true,
    });
    assert.equal(disabledDuringOnUpdated, true);
    assert.equal(asyncEls.toolToggle.disabled, false);
    assert.equal(openToolDrawers.has('global:context7'), true);
    assert.equal(updatedCount, 2);

    // 4. Failed tool toggle (400 / network error) rolls back checkbox and re-enables without calling onUpdated
    nextResponse = { status: 400, body: { error: 'Tool toggle rejected by config.' } };
    asyncEls.toolToggle.checked = true;
    await asyncEls.toolToggle.trigger('change');
    assert.equal(asyncEls.toolToggle.checked, false);
    assert.equal(asyncEls.toolToggle.disabled, false);
    assert.equal(updatedCount, 2);
    assert.match(toasts.at(-1), /Tool toggle rejected by config/);

    // 5. Closing details drawer removes drawerId from openToolDrawers Set
    els.toolDrawer.open = false;
    await els.toolDrawer.trigger('toggle');
    assert.equal(openToolDrawers.has('global:context7'), false);
  } finally {
    globalThis.fetch = prevFetch;
  }
});

test('wireMcpViewHandlers Add MCP form switches modes, checks live warnings, handles 400 errors, and resets on 200', async () => {
  const prevFetch = globalThis.fetch;
  const calls = [];
  let responder = async () => ({ ok: true, status: 200, json: async () => ({ ok: true, serverId: 'ctx' }) });

  globalThis.fetch = async (url, init) => {
    calls.push({ url, payload: JSON.parse(init.body) });
    return responder(url, JSON.parse(init.body));
  };

  try {
    const { containerEl, els } = buildWiringHarness();
    const openStates = [];
    const toasts = [];
    let updatedCount = 0;

    wireMcpViewHandlers({
      containerEl,
      projectDir: '/proj/app',
      openToolDrawers: new Set(),
      onToggleAddForm: (isOpen) => openStates.push(isOpen),
      onUpdated: () => {
        updatedCount += 1;
      },
      onToast: (msg) => toasts.push(msg),
    });

    // Open Add MCP panel
    await els.toggleAddBtn.trigger('click');
    assert.equal(els.addPanel.classList.contains('hidden'), false);
    assert.deepEqual(openStates, [true]);

    // HTTP mode: typing /sse triggers live warning; submitting sends clean HTTP payload (no httpUrl/rawJson)
    els.serverIdInput.value = 'ctx-http';
    els.serverUrlInput.value = 'https://example.com/sse';
    await els.serverUrlInput.trigger('input');
    assert.equal(els.liveWarningBox.classList.contains('hidden'), false);
    assert.match(els.liveWarningBox.textContent, /\/sse/);

    let disabledDuringFetch = null;
    responder = async () => {
      disabledDuringFetch = els.submitBtn.disabled;
      return {
        ok: true,
        status: 200,
        json: async () => ({
          ok: true,
          serverId: 'ctx-http',
          warnings: ['This URL ends with "/sse".'],
        }),
      };
    };
    await els.addForm.trigger('submit');
    assert.equal(disabledDuringFetch, true);
    assert.equal(els.submitBtn.disabled, false);
    assert.equal(calls[0].url, '/api/mcp/add');
    assert.deepEqual(calls[0].payload, {
      scope: 'global',
      projectDir: '/proj/app',
      serverId: 'ctx-http',
      transport: 'http',
      serverUrl: 'https://example.com/sse',
    });
    assert.equal(Object.hasOwn(calls[0].payload, 'httpUrl'), false);
    assert.equal(Object.hasOwn(calls[0].payload, 'rawJson'), false);
    assert.equal(els.serverIdInput.value, '');
    assert.equal(els.addPanel.classList.contains('hidden'), true);
    assert.equal(updatedCount, 1);

    // Re-open and switch to Stdio mode: malformed env blocks fetch with inline warning-box error
    await els.toggleAddBtn.trigger('click');
    await els.modeButtons.find((b) => b.dataset.mode === 'stdio').trigger('click');
    assert.equal(els.modeFieldsHttp.classList.contains('hidden'), true);
    assert.equal(els.modeFieldsStdio.classList.contains('hidden'), false);
    assert.equal(els.liveWarningBox.classList.contains('hidden'), true);

    els.scopeSelect.value = 'project';
    els.serverIdInput.value = 'local-cli';
    els.commandInput.value = 'npx';
    els.argsInput.value = '-y @demo/mcp';
    els.envInput.value = 'NOT_A_KEY_VALUE_LINE';
    await els.addForm.trigger('submit');
    assert.equal(calls.length, 1);
    assert.equal(els.errorBox.classList.contains('hidden'), false);
    assert.match(els.errorBox.textContent, /KEY=VALUE/i);

    // Valid KEY=VALUE env submits clean Stdio payload
    els.envInput.value = 'API_KEY=sec==1\nDEBUG=true';
    await els.addForm.trigger('submit');
    assert.equal(calls.length, 2);
    assert.deepEqual(calls[1].payload, {
      scope: 'project',
      projectDir: '/proj/app',
      serverId: 'local-cli',
      transport: 'stdio',
      command: 'npx',
      args: '-y @demo/mcp',
      env: { API_KEY: 'sec==1', DEBUG: 'true' },
    });
    assert.equal(Object.hasOwn(calls[1].payload, 'serverUrl'), false);
    assert.equal(Object.hasOwn(calls[1].payload, 'rawJson'), false);
    assert.equal(els.scopeSelect.value, 'global');
    assert.equal(updatedCount, 2);

    // Re-open and switch to JSON mode: live warning detects httpUrl, 400 error shows inline without crashing
    await els.toggleAddBtn.trigger('click');
    await els.modeButtons.find((b) => b.dataset.mode === 'json').trigger('click');
    assert.equal(els.modeFieldsStdio.classList.contains('hidden'), true);
    assert.equal(els.modeFieldsJson.classList.contains('hidden'), false);

    els.rawJsonInput.value = JSON.stringify({ bad: { httpUrl: 'https://legacy.test/mcp' } });
    await els.rawJsonInput.trigger('input');
    assert.equal(els.liveWarningBox.classList.contains('hidden'), false);
    assert.match(els.liveWarningBox.textContent, /serverUrl/i);

    responder = async () => ({
      ok: false,
      status: 400,
      json: async () => ({
        error: 'Antigravity uses "serverUrl" instead of "httpUrl" for remote MCP servers.',
      }),
    });
    await els.addForm.trigger('submit');
    assert.equal(calls.length, 3);
    assert.deepEqual(calls[2].payload, {
      scope: 'global',
      projectDir: '/proj/app',
      rawJson: JSON.stringify({ bad: { httpUrl: 'https://legacy.test/mcp' } }),
    });
    assert.equal(els.errorBox.classList.contains('hidden'), false);
    assert.match(els.errorBox.textContent, /serverUrl/i);
    assert.equal(els.addPanel.classList.contains('hidden'), false);
    assert.equal(updatedCount, 2);

    // Network/fetch exception displays plain-English error without TypeError jargon
    responder = async () => {
      throw new TypeError('Failed to fetch');
    };
    await els.addForm.trigger('submit');
    assert.equal(els.errorBox.classList.contains('hidden'), false);
    assert.doesNotMatch(els.errorBox.textContent, /TypeError|Failed to fetch/i);

    // Cancel closes the add panel and clears errors
    await els.addCancelBtn.trigger('click');
    assert.equal(els.addPanel.classList.contains('hidden'), true);
    assert.equal(els.errorBox.classList.contains('hidden'), true);
    assert.equal(openStates.at(-1), false);
  } finally {
    globalThis.fetch = prevFetch;
  }
});

test('addDraft preserves mode, scope, and typed values across re-renders and resets cleanly on JSON 200 success', async () => {
  const prevFetch = globalThis.fetch;
  globalThis.fetch = async () => ({
    ok: true,
    status: 200,
    json: async () => ({ ok: true }),
  });

  try {
    const addDraft = {
      mode: 'http',
      scope: 'global',
      serverId: '',
      serverUrl: '',
      command: '',
      args: '',
      env: '',
      rawJson: '',
    };

    // 1. User switches to stdio, changes scope & inputs -> addDraft updates in-place
    const h1 = buildWiringHarness({ addFormOpen: true });
    wireMcpViewHandlers({
      containerEl: h1.containerEl,
      projectDir: '/proj/app',
      openToolDrawers: new Set(),
      addDraft,
    });
    await h1.els.modeButtons.find((b) => b.dataset.mode === 'stdio').trigger('click');
    h1.els.scopeSelect.value = 'project';
    await h1.els.scopeSelect.trigger('change');
    h1.els.commandInput.value = 'node';
    await h1.els.commandInput.trigger('input');
    h1.els.argsInput.value = 'server.mjs';
    await h1.els.argsInput.trigger('input');

    assert.equal(addDraft.mode, 'stdio');
    assert.equal(addDraft.scope, 'project');
    assert.equal(addDraft.command, 'node');
    assert.equal(addDraft.args, 'server.mjs');

    // Re-rendering HTML from addDraft preserves stdio mode, project scope, and typed values
    const rerenderedHtml = renderMcpView({
      scan: createSampleScan({ empty: true }),
      addFormOpen: true,
      addDraft,
    });
    assert.match(rerenderedHtml, /data-mode="stdio"[^>]*aria-pressed="true"/);
    assert.match(rerenderedHtml, /<option value="project" selected>/);
    assert.match(rerenderedHtml, /id="mcpAddCommand"[^>]*value="node"/);
    assert.match(rerenderedHtml, /id="mcpAddArgs"[^>]*value="server\.mjs"/);

    // 2. Switching to JSON mode and getting 200 (even without serverId in body) extracts server ID into toast and resets addDraft BEFORE onUpdated
    const h2 = buildWiringHarness({ addFormOpen: true });
    const toasts = [];
    let draftModeDuringUpdate = null;
    let draftRawDuringUpdate = null;
    wireMcpViewHandlers({
      containerEl: h2.containerEl,
      projectDir: '/proj/app',
      openToolDrawers: new Set(),
      addDraft,
      onToast: (m) => toasts.push(m),
      onUpdated: async () => {
        draftModeDuringUpdate = addDraft.mode;
        draftRawDuringUpdate = addDraft.rawJson;
      },
    });
    await h2.els.modeButtons.find((b) => b.dataset.mode === 'json').trigger('click');
    h2.els.rawJsonInput.value = JSON.stringify({ mcpServers: { 'json-picked': { serverUrl: 'https://ok.test/mcp' } } });
    await h2.els.rawJsonInput.trigger('input');
    assert.equal(addDraft.mode, 'json');

    await h2.els.addForm.trigger('submit');
    assert.equal(draftModeDuringUpdate, 'http');
    assert.equal(draftRawDuringUpdate, '');
    assert.equal(addDraft.scope, 'global');
    assert.equal(addDraft.command, '');
    assert.match(toasts.at(-1), /Added "json-picked" safely/);
  } finally {
    globalThis.fetch = prevFetch;
  }
});
