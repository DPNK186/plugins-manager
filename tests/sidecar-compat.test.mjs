import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import vm from 'node:vm';
import { createAppServer } from '../src/server/index.mjs';
import { matchesSidecarToken, validateMutatingRequestOrigin } from '../src/server/security.mjs';
import { buildWebBundle } from '../src/server/web-bundler.mjs';

function createMinimalDomContext({ href, protocol, search = '', sidecarConfig = null, fetchCalls = [] }) {
  const noop = () => {};
  const makeEl = (id = '') => ({
    id,
    textContent: id === 'envBadge' ? 'Checking env...' : '',
    innerHTML: '',
    value: '',
    checked: false,
    disabled: false,
    dataset: {},
    className: '',
    classList: {
      add: noop,
      remove: noop,
      toggle: noop,
      contains: () => false,
    },
    style: {},
    setAttribute: noop,
    getAttribute: () => null,
    removeAttribute: noop,
    addEventListener: noop,
    appendChild: noop,
    focus: noop,
    select: noop,
    closest: () => null,
    querySelector: () => makeEl(),
    querySelectorAll: () => [],
  });
  const elements = new Map([
    ['envBadge', makeEl('envBadge')],
    ['contentArea', makeEl('contentArea')],
  ]);

  const doc = {
    body: makeEl('body'),
    documentElement: {
      setAttribute: noop,
      getAttribute: () => 'dark',
      lang: 'en',
    },
    getElementById: (id) => {
      if (!elements.has(id)) elements.set(id, makeEl(id));
      return elements.get(id);
    },
    querySelectorAll: () => [],
    createElement: (tag) => makeEl(tag),
    addEventListener: noop,
  };

  const win = {
    location: {
      href,
      protocol,
      search,
      reload: noop,
    },
    __ANTIGRAVITY_SIDECAR_CONFIG__: sidecarConfig,
    __ANTIGRAVITY_SIDECAR_SEARCH__: search,
    fetch: async (url, init = {}) => {
      fetchCalls.push({ url, init });
      return {
        ok: true,
        status: 200,
        json: async () => ({
          ok: true,
          environment: { kind: 'ubuntu-wsl', label: 'Ubuntu WSL', badgeTone: 'ok', pathHint: 'WSL' },
          activePaths: { activeProjectDir: '/tmp/demo' },
          plugins: [],
          globalSkills: [],
          projectSkills: [],
          rules: [],
          preferences: { language: 'en', uiMode: 'simple' },
          items: [],
          detected: [],
        }),
      };
    },
    addEventListener: noop,
  };

  const ctx = {
    document: doc,
    URL,
    URLSearchParams,
    Headers,
    AbortController,
    Request: undefined,
    localStorage: { getItem: () => null, setItem: noop },
    setTimeout,
    clearTimeout,
    console,
    location: win.location,
    __ANTIGRAVITY_SIDECAR_CONFIG__: sidecarConfig,
    __ANTIGRAVITY_SIDECAR_SEARCH__: search,
    fetch: win.fetch,
    addEventListener: noop,
  };
  ctx.window = ctx;
  ctx.self = ctx;
  win.document = doc;
  return { ctx, win: ctx };
}

test('buildWebBundle emits valid classic JS without ES module syntax and resolves URLs across root, subpath, and blob frames', async () => {
  const webDir = path.resolve('src/web');
  const bundle = await buildWebBundle(webDir);

  assert.ok(bundle.length > 50_000, 'Expected non-empty bundled script');
  assert.doesNotMatch(bundle, /^(?:import|export)\s/m, 'Bundle must not contain top-level ES import/export syntax');
  assert.doesNotThrow(() => new vm.Script(bundle), 'Bundle must parse as classic non-module JavaScript');

  // 1. Subpath proxy mode
  const subpathCalls = [];
  const sub = createMinimalDomContext({
    href: 'http://127.0.0.1:8080/sidecar/kt08/manager/',
    protocol: 'http:',
    search: '?token=sub-tok',
    fetchCalls: subpathCalls,
  });
  vm.runInNewContext(bundle, sub.ctx);
  assert.equal(sub.win.__AGY_RESOLVE_URL__('/api/scan?projectDir=a'), '/sidecar/kt08/manager/api/scan?projectDir=a');
  assert.equal(sub.win.__AGY_RESOLVE_URL__('/locales/en.json'), '/sidecar/kt08/manager/locales/en.json');
  assert.equal(sub.win.__AGY_RESOLVE_URL__('./styles/tokens.css'), '/sidecar/kt08/manager/styles/tokens.css');
  await sub.win.fetch('/api/env', { method: 'POST', body: '{}' });
  const envCall = subpathCalls.find((c) => c.url === '/sidecar/kt08/manager/api/env' && c.init?.method === 'POST');
  assert.ok(envCall, 'Expected POST /sidecar/kt08/manager/api/env call');
  assert.equal(envCall.init.headers.get('X-Sidecar-Token'), 'sub-tok');

  // 2. SafeContentFrame blob: / remoteHost mode
  const blobCalls = [];
  const blob = createMinimalDomContext({
    href: 'blob:null/12345678-1234-1234-1234-1234567890ab',
    protocol: 'blob:',
    search: '?token=blob-tok',
    sidecarConfig: { token: 'blob-tok', remoteHost: true },
    fetchCalls: blobCalls,
  });
  vm.runInNewContext(bundle, blob.ctx);
  assert.equal(blob.win.__AGY_IS_REMOTE_SIDECAR__, true);
  assert.equal(blob.win.__AGY_RESOLVE_URL__('./api/scan'), '/api/scan');
  assert.equal(blob.win.__AGY_RESOLVE_URL__('/locales/vi.json'), '/locales/vi.json');
  assert.equal(blob.win.__AGY_RESOLVE_URL__('./styles/tokens.css'), '/styles/tokens.css');
  await blob.win.fetch('./api/preferences', { method: 'POST', body: '{}' });
  const prefCall = blobCalls.find((c) => c.url === '/api/preferences' && c.init?.method === 'POST');
  assert.ok(prefCall, 'Expected POST /api/preferences call');
  assert.equal(prefCall.init.headers.get('X-Sidecar-Token'), 'blob-tok');
  await new Promise((resolve) => setTimeout(resolve, 25));
});

test('validateMutatingRequestOrigin allows sidecar token and vscode-webview while blocking untrusted cross-site requests', () => {
  const token = 'secret-sidecar-token-123';

  assert.equal(
    matchesSidecarToken({ headers: { 'x-sidecar-token': token } }, token),
    true
  );
  assert.equal(
    matchesSidecarToken({ headers: {}, url: `/api/preferences?token=${token}` }, token),
    true
  );

  // Blob iframe Origin: null + valid X-Sidecar-Token -> allowed
  assert.equal(
    validateMutatingRequestOrigin(
      {
        headers: {
          host: '127.0.0.1:44625',
          origin: 'null',
          'sec-fetch-site': 'cross-site',
          'x-sidecar-token': token,
        },
      },
      44625,
      { sidecarToken: token }
    ).ok,
    true
  );

  // Valid token with non-loopback Host header -> still blocked
  assert.equal(
    validateMutatingRequestOrigin(
      {
        headers: {
          host: 'attacker.example:44625',
          'x-sidecar-token': token,
        },
      },
      44625,
      { sidecarToken: token }
    ).ok,
    false
  );

  // Missing/wrong token with Origin: null -> blocked
  assert.equal(
    validateMutatingRequestOrigin(
      {
        headers: {
          host: '127.0.0.1:44625',
          origin: 'null',
          'x-sidecar-token': 'wrong',
        },
      },
      44625,
      { sidecarToken: token }
    ).ok,
    false
  );

  // VS Code / Antigravity webview origin on loopback host -> allowed
  assert.equal(
    validateMutatingRequestOrigin(
      {
        headers: {
          host: '127.0.0.1:44625',
          origin: 'vscode-webview://1a2b3c4d',
        },
      },
      44625
    ).ok,
    true
  );
});

test('HTTP server serves relative-asset index.html, /app.bundle.js, /preload.js, /api/env, and accepts token-authenticated mutations', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'agy-sidecar-compat-'));
  const geminiDir = path.join(root, '.gemini');
  const dataDir = path.join(root, 'data');
  const projectDir = path.join(root, 'project');
  await fs.mkdir(path.join(geminiDir, 'config'), { recursive: true });
  await fs.mkdir(dataDir, { recursive: true });
  await fs.mkdir(projectDir, { recursive: true });

  const sidecarUiToken = 'unit-test-sidecar-token';
  const srv = createAppServer({
    port: 0,
    geminiDir,
    dataDir,
    defaultProjectDir: projectDir,
    trashDir: path.join(root, 'trash'),
    agentsReposDir: path.join(root, 'repos'),
    sidecarUiToken,
  });

  try {
    const port = await srv.start();
    const base = `http://127.0.0.1:${port}`;

    const [htmlRes, bundleRes, preloadRes, envRes] = await Promise.all([
      fetch(`${base}/`),
      fetch(`${base}/app.bundle.js`),
      fetch(`${base}/preload.js`),
      fetch(`${base}/api/env`),
    ]);

    assert.equal(htmlRes.status, 200);
    const html = await htmlRes.text();
    assert.ok(html.includes('./preload.js'));
    const styleRefs = [
      './styles/tokens.css',
      './styles/layout.css',
      './styles/cards.css',
      './styles/modals.css',
      './styles/views.css',
    ];
    let prevStyleIdx = -1;
    for (const ref of styleRefs) {
      const idx = html.indexOf(ref);
      assert.ok(idx > prevStyleIdx, `Expected ${ref} in exact cascade order in index.html`);
      prevStyleIdx = idx;
    }
    assert.ok(!html.includes('href="/styles/'), 'Must use relative ./styles/ links for Sidecar proxy');
    assert.ok(!html.includes('@import'), 'Must not chain @import waterfalls in index.html');
    assert.ok(html.includes('./app.bundle.js'));
    assert.ok(!html.includes('type="module"'));

    const cssResponses = await Promise.all(
      ['tokens.css', 'layout.css', 'cards.css', 'modals.css', 'views.css'].map((name) =>
        fetch(`${base}/styles/${name}`)
      )
    );
    for (const cssRes of cssResponses) {
      assert.equal(cssRes.status, 200);
      assert.ok(String(cssRes.headers.get('content-type') || '').includes('text/css'));
      const cssBody = await cssRes.text();
      assert.ok(cssBody.length > 0);
    }

    const traversalRes = await fetch(`${base}/styles/..%2f..%2f..%2fpackage.json`);
    assert.equal(traversalRes.status, 403);

    assert.equal(bundleRes.status, 200);
    const js = await bundleRes.text();
    assert.doesNotThrow(() => new vm.Script(js));

    assert.equal(preloadRes.status, 200);
    assert.equal(envRes.status, 200);
    const envJson = await envRes.json();
    assert.equal(envJson.ok, true);
    assert.ok(envJson.environment?.kind);

    // Without token + external Origin -> 403
    const blockedRes = await fetch(`${base}/api/preferences`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: 'https://evil.example' },
      body: JSON.stringify({ language: 'en' }),
    });
    assert.equal(blockedRes.status, 403);

    // With valid X-Sidecar-Token + external Origin (simulating proxy/webview bridge) -> 200
    const allowedRes = await fetch(`${base}/api/preferences`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: 'https://evil.example',
        'X-Sidecar-Token': sidecarUiToken,
      },
      body: JSON.stringify({ language: 'en' }),
    });
    assert.equal(allowedRes.status, 200);
  } finally {
    await srv.stop();
    await fs.rm(root, { recursive: true, force: true });
  }
});

function openSseStream(urlStr) {
  return new Promise((resolve, reject) => {
    let settled = false;
    const req = http.get(urlStr, (res) => {
      const state = { req, res, closed: false };
      res.on('end', () => {
        state.closed = true;
      });
      res.on('close', () => {
        state.closed = true;
      });
      res.resume();
      if (!settled) {
        settled = true;
        resolve(state);
      }
    });
    req.on('error', (err) => {
      if (!settled) {
        settled = true;
        reject(err);
      }
    });
  });
}

test('caps concurrent /api/events SSE clients, exposes /api/change-seq, and keeps sidecar client polling leak-free', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'agy-sidecar-sse-'));
  const geminiDir = path.join(root, '.gemini');
  const dataDir = path.join(root, 'data');
  const projectDir = path.join(root, 'project');
  await fs.mkdir(path.join(geminiDir, 'config'), { recursive: true });
  await fs.mkdir(dataDir, { recursive: true });
  await fs.mkdir(projectDir, { recursive: true });

  const sidecarUiToken = 'unit-test-sse-token';
  const srv = createAppServer({
    port: 0,
    geminiDir,
    dataDir,
    defaultProjectDir: projectDir,
    trashDir: path.join(root, 'trash'),
    agentsReposDir: path.join(root, 'repos'),
    sidecarUiToken,
  });

  const streams = [];
  try {
    const port = await srv.start();
    const base = `http://127.0.0.1:${port}`;

    for (let i = 0; i < 6; i += 1) {
      streams.push(await openSseStream(`${base}/api/events`));
    }
    await new Promise((r) => setTimeout(r, 80));

    const openCount = streams.filter((s) => !s.closed && !s.res.complete && !s.req.destroyed).length;
    assert.ok(openCount <= 2, `Expected at most 2 open SSE streams, got ${openCount}`);

    const [healthRes, seqBeforeRes] = await Promise.all([
      fetch(`${base}/api/health`),
      fetch(`${base}/api/change-seq`),
    ]);
    assert.equal(healthRes.status, 200);
    assert.equal(seqBeforeRes.status, 200);
    const seqBefore = await seqBeforeRes.json();
    assert.equal(seqBefore.ok, true);
    assert.equal(typeof seqBefore.seq, 'number');
    assert.ok(Number.isInteger(seqBefore.seq) && seqBefore.seq >= 0);

    const tagRes = await fetch(`${base}/api/tags`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Sidecar-Token': sidecarUiToken,
      },
      body: JSON.stringify({ name: 'test-tag', color: '#60a5fa' }),
    });
    assert.equal(tagRes.status, 200);

    const seqAfterRes = await fetch(`${base}/api/change-seq`);
    assert.equal(seqAfterRes.status, 200);
    const seqAfter = await seqAfterRes.json();
    assert.ok(seqAfter.seq > seqBefore.seq, `Expected seq (${seqAfter.seq}) > ${seqBefore.seq}`);

    const repoRoot = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
    const appSource = await fs.readFile(path.join(repoRoot, 'src', 'web', 'app.js'), 'utf8');
    const bundleRes = await fetch(`${base}/app.bundle.js`);
    assert.equal(bundleRes.status, 200);
    const bundleJs = await bundleRes.text();

    for (const code of [appSource, bundleJs]) {
      assert.ok(code.includes('/api/change-seq'), 'Expected /api/change-seq polling in client JS');
      assert.ok(code.includes('/api/project/switch'), 'Expected explicit /api/project/switch call in client JS');
      assert.equal(
        code.includes('onWorkspaceFocusSync'),
        false,
        'Focus/visibility events must never auto-override manual project selection'
      );
      assert.ok(
        code.includes('window.__AGY_SIDECAR_TOKEN__') && code.includes('window.parent !== window'),
        'Expected embedded sidecar detection in client JS'
      );
      assert.ok(
        code.includes('pagehide') && code.includes('beforeunload'),
        'Expected pagehide/beforeunload cleanup for EventSource'
      );
    }
  } finally {
    for (const s of streams) {
      try {
        s.res?.destroy();
        s.req?.destroy();
      } catch {
        // Ignore cleanup errors
      }
    }
    await srv.stop();
    await fs.rm(root, { recursive: true, force: true });
  }
});
