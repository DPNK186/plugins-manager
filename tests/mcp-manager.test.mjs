import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { scanEnvironment } from '../src/server/scanner.mjs';
import { analyzeHealth } from '../src/server/health.mjs';
import {
  addMcpServer,
  scanMcpConfig,
  toggleMcpServer,
  toggleMcpTool,
} from '../src/server/mcp-manager.mjs';

test('scanMcpConfig unifies cached tools, def.tools, and disabledTools with accurate activeSchemaBytes and edge handling', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'agy-mcp-scan-'));
  try {
    const cacheDir = path.join(root, 'antigravity', 'mcp');
    await fs.mkdir(path.join(cacheDir, 'context7'), { recursive: true });
    await fs.writeFile(
      path.join(cacheDir, 'context7', 'resolve-library-id.json'),
      JSON.stringify({ name: 'resolve-library-id', description: 'Find docs', parameters: { type: 'object' } })
    );
    await fs.writeFile(
      path.join(cacheDir, 'context7', 'get-library-docs.json'),
      JSON.stringify({ name: 'get-library-docs', description: 'Read library docs', properties: { a: { type: 'string' }, b: { type: 'string' } } })
    );

    const cfgPath = path.join(root, 'mcp_config.json');
    await fs.writeFile(
      cfgPath,
      JSON.stringify({
        mcpServers: {
          context7: {
            serverUrl: 'https://mcp.context7.com/mcp',
            tools: { extra_declared: {} },
            disabledTools: ['get-library-docs'],
          },
          pausedRemote: {
            serverUrl: 'https://example.com/mcp',
            disabled: true,
            tools: { tool_a: {}, tool_b: {} },
            disabledTools: ['tool_b'],
          },
          allDisabledLocal: {
            command: 'npx',
            args: ['-y', '@demo/mcp-server'],
            tools: { only_tool: {} },
            disabledTools: ['only_tool'],
          },
          proportionalFallback: {
            command: 'node',
            args: ['local.mjs'],
            tools: { alpha: {}, beta: {}, gamma: {} },
            disabledTools: ['gamma'],
          },
          bareLocal: {
            command: 'uvx',
            args: ['mcp-sqlite'],
          },
        },
      })
    );

    const servers = await scanMcpConfig(cfgPath, {
      scope: 'global',
      antigravityMcpDir: cacheDir,
    });
    assert.equal(servers.length, 5);

    const c7 = servers.find((s) => s.id === 'context7');
    assert.equal(c7.scope, 'global');
    assert.equal(c7.readOnly, false);
    assert.equal(c7.disabled, false);
    assert.equal(c7.transport, 'http');
    assert.equal(c7.targetLabel, 'https://mcp.context7.com/mcp');
    assert.equal(c7.totalToolCount, 3);
    assert.equal(c7.toolCount, 2);
    assert.deepEqual(c7.disabledTools, ['get-library-docs']);
    assert.equal(c7.tools.find((t) => t.name === 'get-library-docs')?.disabled, true);
    assert.equal(c7.tools.find((t) => t.name === 'resolve-library-id')?.disabled, false);
    assert.ok(c7.activeSchemaBytes > 0 && c7.activeSchemaBytes < c7.schemaBytes);

    const paused = servers.find((s) => s.id === 'pausedRemote');
    assert.equal(paused.disabled, true);
    assert.equal(paused.totalToolCount, 2);
    assert.equal(paused.toolCount, 0);
    assert.equal(paused.activeSchemaBytes, 0);
    assert.equal(paused.tools.find((t) => t.name === 'tool_b')?.disabled, true);
    assert.equal(paused.tools.find((t) => t.name === 'tool_a')?.disabled, false);

    const allOff = servers.find((s) => s.id === 'allDisabledLocal');
    assert.equal(allOff.transport, 'stdio');
    assert.equal(allOff.targetLabel, 'npx -y @demo/mcp-server');
    assert.equal(allOff.toolCount, 0);
    assert.equal(allOff.activeSchemaBytes, 0);

    const prop = servers.find((s) => s.id === 'proportionalFallback');
    assert.equal(prop.totalToolCount, 3);
    assert.equal(prop.toolCount, 2);
    assert.equal(prop.activeSchemaBytes, Math.round(prop.schemaBytes * (2 / 3)));

    const bare = servers.find((s) => s.id === 'bareLocal');
    assert.equal(bare.totalToolCount, 0);
    assert.equal(bare.toolCount, 1);
    assert.equal(bare.activeSchemaBytes, bare.schemaBytes);
    assert.equal(bare.legacyWarning, null);

    // Legacy config scanning should surface targetLabel fallback and legacyWarning
    const legacyCfgPath = path.join(root, 'legacy_mcp_config.json');
    await fs.writeFile(
      legacyCfgPath,
      JSON.stringify({
        mcpServers: {
          oldHttp: { httpUrl: 'https://legacy.example.com/mcp' },
          oldSse: { type: 'sse', url: 'https://legacy.example.com/events' },
          ssePath: { serverUrl: 'https://modern.example.com/sse' },
        },
      })
    );
    const legacyServers = await scanMcpConfig(legacyCfgPath, { scope: 'global' });
    const oldHttp = legacyServers.find((s) => s.id === 'oldHttp');
    const oldSse = legacyServers.find((s) => s.id === 'oldSse');
    const ssePath = legacyServers.find((s) => s.id === 'ssePath');
    assert.equal(oldHttp.targetLabel, 'https://legacy.example.com/mcp');
    assert.match(oldHttp.legacyWarning || '', /httpUrl.*serverUrl/i);
    assert.match(oldSse.legacyWarning || '', /Streamable HTTP/i);
    assert.match(ssePath.legacyWarning || '', /\/sse/i);

    // 0-byte and malformed files must return [] without throwing or NaN
    const zeroPath = path.join(root, 'empty.json');
    const badPath = path.join(root, 'bad.json');
    await fs.writeFile(zeroPath, '');
    await fs.writeFile(badPath, '{not valid');
    assert.deepEqual(await scanMcpConfig(zeroPath), []);
    assert.deepEqual(await scanMcpConfig(badPath), []);
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});

test('scanEnvironment returns globalMcpServers, projectMcpServers, and readOnly plugin MCPs', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'agy-env-mcp-'));
  try {
    const geminiDir = path.join(root, '.gemini');
    const configDir = path.join(geminiDir, 'config');
    const projectDir = path.join(root, 'proj');
    await fs.mkdir(path.join(configDir, 'plugins', 'plug-a'), { recursive: true });
    await fs.mkdir(path.join(projectDir, '.agents'), { recursive: true });

    await fs.writeFile(
      path.join(configDir, 'mcp_config.json'),
      JSON.stringify({ mcpServers: { globalHttp: { serverUrl: 'https://global.example.com/mcp' } } })
    );
    await fs.writeFile(
      path.join(projectDir, '.agents', 'mcp_config.json'),
      JSON.stringify({ mcpServers: { projStdio: { command: 'node', args: ['proj.mjs'] } } })
    );
    await fs.writeFile(
      path.join(configDir, 'plugins', 'plug-a', 'plugin.json'),
      JSON.stringify({ name: 'plug-a', displayName: 'Plug A' })
    );
    await fs.writeFile(
      path.join(configDir, 'plugins', 'plug-a', 'mcp_config.json'),
      JSON.stringify({ mcpServers: { plugSrv: { command: 'node', args: ['plug.mjs'] } } })
    );

    const env = await scanEnvironment({ geminiDir, projectDir });
    assert.equal(env.globalMcpServers.length, 1);
    assert.equal(env.globalMcpServers[0].scope, 'global');
    assert.equal(env.globalMcpServers[0].readOnly, false);

    assert.equal(env.projectMcpServers.length, 1);
    assert.equal(env.projectMcpServers[0].id, 'projStdio');
    assert.equal(env.projectMcpServers[0].scope, 'project');
    assert.equal(env.projectMcpServers[0].readOnly, false);

    const plug = env.plugins.find((p) => p.id === 'plug-a');
    assert.equal(plug.mcpServers.length, 1);
    assert.equal(plug.mcpServers[0].scope, 'plugin');
    assert.equal(plug.mcpServers[0].readOnly, true);
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});

test('toggleMcpServer toggles disabled state with .bak backup while preserving sibling servers and keys', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'agy-mcp-tog-srv-'));
  try {
    const configPath = path.join(root, 'mcp_config.json');
    const backupDir = path.join(root, 'backups');
    await fs.writeFile(
      configPath,
      JSON.stringify({
        mcpServers: {
          alpha: { command: 'npx', args: ['-y', 'alpha-mcp'], env: { DEMO: '1' }, disabledTools: ['noisy'] },
          beta: { serverUrl: 'https://beta.example.com/mcp' },
        },
      })
    );

    const off = await toggleMcpServer({ configPath, backupDir, serverId: 'alpha', disabled: true });
    assert.equal(off.disabled, true);
    assert.ok(off.backupPath);
    await assert.doesNotReject(() => fs.access(off.backupPath));

    let cfg = JSON.parse(await fs.readFile(configPath, 'utf8'));
    assert.equal(cfg.mcpServers.alpha.disabled, true);
    assert.deepEqual(cfg.mcpServers.alpha.args, ['-y', 'alpha-mcp']);
    assert.deepEqual(cfg.mcpServers.alpha.env, { DEMO: '1' });
    assert.deepEqual(cfg.mcpServers.alpha.disabledTools, ['noisy']);
    assert.equal(cfg.mcpServers.beta.serverUrl, 'https://beta.example.com/mcp');

    const on = await toggleMcpServer({ configPath, backupDir, serverId: 'alpha', disabled: false });
    assert.equal(on.disabled, false);
    cfg = JSON.parse(await fs.readFile(configPath, 'utf8'));
    assert.equal(cfg.mcpServers.alpha.disabled, false);

    await assert.rejects(
      () => toggleMcpServer({ configPath, backupDir, serverId: 'missing', disabled: true }),
      /could not find/i
    );
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});

test('toggleMcpTool updates disabledTools without duplicates and removes empty array cleanly', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'agy-mcp-tog-tool-'));
  try {
    const configPath = path.join(root, 'mcp_config.json');
    const backupDir = path.join(root, 'backups');
    await fs.writeFile(
      configPath,
      JSON.stringify({ mcpServers: { docs: { serverUrl: 'https://docs.example.com/mcp' } } })
    );

    await toggleMcpTool({ configPath, backupDir, serverId: 'docs', toolName: 'search_docs', disabled: true });
    const second = await toggleMcpTool({ configPath, backupDir, serverId: 'docs', toolName: 'search_docs', disabled: true });
    assert.deepEqual(second.disabledTools, ['search_docs']);
    assert.ok(second.backupPath);

    let cfg = JSON.parse(await fs.readFile(configPath, 'utf8'));
    assert.deepEqual(cfg.mcpServers.docs.disabledTools, ['search_docs']);

    const reEnabled = await toggleMcpTool({ configPath, backupDir, serverId: 'docs', toolName: 'search_docs', disabled: false });
    assert.deepEqual(reEnabled.disabledTools, []);
    cfg = JSON.parse(await fs.readFile(configPath, 'utf8'));
    assert.equal(cfg.mcpServers.docs.disabledTools, undefined);
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});

test('analyzeHealth excludes disabled MCPs, scales disabledTools tokens, and respects projectOnly for project/global MCPs', () => {
  const baseScan = {
    projectOnly: false,
    plugins: [
      {
        id: 'plug-mcp',
        name: 'Plug MCP',
        enabled: true,
        scope: 'global',
        rulesBytes: 0,
        skills: [],
        subagents: [],
        mcpServers: [
          { id: 'plug-on', toolCount: 1, totalToolCount: 2, schemaBytes: 3500, activeSchemaBytes: 1750, disabled: false },
          { id: 'plug-off', toolCount: 0, totalToolCount: 2, schemaBytes: 3500, activeSchemaBytes: 0, disabled: true },
        ],
      },
    ],
    globalSkills: [],
    projectSkills: [],
    globalRules: [],
    projectRules: [],
    globalAgents: [],
    projectAgents: [],
    globalMcpServers: [
      { id: 'g-active', scope: 'global', toolCount: 1, totalToolCount: 2, schemaBytes: 1400, activeSchemaBytes: 700, disabled: false },
      { id: 'g-disabled', scope: 'global', toolCount: 0, totalToolCount: 1, schemaBytes: 2100, activeSchemaBytes: 0, disabled: true },
    ],
    projectMcpServers: [
      { id: 'p-active', scope: 'project', toolCount: 1, totalToolCount: 1, schemaBytes: 1050, activeSchemaBytes: 1050, disabled: false },
      { id: 'p-disabled', scope: 'project', toolCount: 0, totalToolCount: 1, schemaBytes: 1400, activeSchemaBytes: 0, disabled: true },
    ],
  };

  const healthAll = analyzeHealth(baseScan);
  assert.equal(healthAll.customizationsBudget.breakdown.mcp.count, 3);
  assert.equal(
    healthAll.customizationsBudget.breakdown.mcp.tokens,
    Math.round(1750 / 3.5) + Math.round(700 / 3.5) + Math.round(1050 / 3.5)
  );
  assert.ok(healthAll.customizationsBudget.hogs.some((h) => h.id === 'mcp:project:p-active'));
  assert.equal(healthAll.customizationsBudget.hogs.some((h) => /disabled/.test(h.id)), false);

  const healthProjectOnly = analyzeHealth({ ...baseScan, projectOnly: true });
  assert.equal(healthProjectOnly.customizationsBudget.breakdown.mcp.count, 1);
  assert.equal(healthProjectOnly.customizationsBudget.breakdown.mcp.tokens, Math.round(1050 / 3.5));
});

test('addMcpServer creates HTTP, Stdio, and rawJson entries with .bak backups and novice-friendly validation errors', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'agy-mcp-add-'));
  try {
    const configPath = path.join(root, '.agents', 'mcp_config.json');
    const backupDir = path.join(root, 'backups');

    // 1. Add Remote Streamable HTTP (file does not exist yet -> no backup needed; undefined optional fields ignored)
    const httpRes = await addMcpServer({
      configPath,
      backupDir,
      serverId: 'context7',
      transport: 'http',
      serverUrl: 'https://mcp.context7.com/mcp',
      httpUrl: undefined,
      type: undefined,
    });
    assert.equal(httpRes.serverId, 'context7');
    assert.equal(httpRes.backupPath, null);

    // 2. Add Local Stdio (file now exists -> .bak backup created)
    const stdioRes = await addMcpServer({
      configPath,
      backupDir,
      serverId: 'filesystem',
      transport: 'stdio',
      command: 'npx',
      args: '-y @modelcontextprotocol/server-filesystem /tmp/demo',
      env: { LOG_LEVEL: 'info' },
    });
    assert.equal(stdioRes.serverId, 'filesystem');
    assert.ok(stdioRes.backupPath);
    await assert.doesNotReject(() => fs.access(stdioRes.backupPath));

    // 3. Add via rawJson (wrapped { mcpServers: { ... } } and direct { id: { ... } })
    await addMcpServer({
      configPath,
      backupDir,
      rawJson: JSON.stringify({ mcpServers: { wrapped_srv: { command: 'node', args: ['srv.mjs'] } } }),
    });
    const ssePathWarn = await addMcpServer({
      configPath,
      backupDir,
      rawJson: JSON.stringify({ direct_srv: { serverUrl: 'https://example.com/sse' } }),
    });
    assert.ok(Array.isArray(ssePathWarn.warnings) && ssePathWarn.warnings.length > 0);

    const saved = JSON.parse(await fs.readFile(configPath, 'utf8'));
    assert.equal(saved.mcpServers.context7.serverUrl, 'https://mcp.context7.com/mcp');
    assert.deepEqual(saved.mcpServers.filesystem.args, ['-y', '@modelcontextprotocol/server-filesystem', '/tmp/demo']);
    assert.deepEqual(saved.mcpServers.filesystem.env, { LOG_LEVEL: 'info' });
    assert.equal(saved.mcpServers.wrapped_srv.command, 'node');
    assert.equal(saved.mcpServers.direct_srv.serverUrl, 'https://example.com/sse');

    // Validation errors in clear, plain English
    await assert.rejects(
      () =>
        addMcpServer({
          configPath,
          backupDir,
          rawJson: JSON.stringify({ bad_http_key: { httpUrl: 'https://example.com/mcp' } }),
        }),
      /serverUrl.*httpUrl|httpUrl.*serverUrl/i
    );

    await assert.rejects(
      () =>
        addMcpServer({
          configPath,
          backupDir,
          rawJson: JSON.stringify({ bad_sse_type: { type: 'sse', serverUrl: 'https://example.com/mcp' } }),
        }),
      /Streamable HTTP/i
    );

    await assert.rejects(
      () =>
        addMcpServer({
          configPath,
          backupDir,
          rawJson: JSON.stringify({ bad_sse_transport: { transport: 'sse', url: 'https://example.com/mcp' } }),
        }),
      /Streamable HTTP/i
    );

    await assert.rejects(
      () => addMcpServer({ configPath, backupDir, rawJson: '{broken json' }),
      /JSON/i
    );

    await assert.rejects(
      () => addMcpServer({ configPath, backupDir, serverId: '', transport: 'http', serverUrl: 'https://ok.test' }),
      /server ID/i
    );

    await assert.rejects(
      () => addMcpServer({ configPath, backupDir, serverId: '../bad id!', transport: 'http', serverUrl: 'https://ok.test' }),
      /letters, numbers/i
    );

    await assert.rejects(
      () => addMcpServer({ configPath, backupDir, serverId: '__proto__', transport: 'http', serverUrl: 'https://ok.test' }),
      /letters, numbers/i
    );

    await assert.rejects(
      () => addMcpServer({ configPath, backupDir, serverId: 'missing-url', transport: 'http' }),
      /http:\/\/ or https:\/\//i
    );

    // Fix Round 2 edge cases: null/empty form fields, mixed stdio+serverUrl, quoted mid-token args, normalization
    await addMcpServer({
      configPath,
      backupDir,
      serverId: 'form-empty-fields',
      transport: 'http',
      serverUrl: 'https://clean.example.com/mcp',
      httpUrl: '',
      type: null,
      rawJson: '',
    });
    await addMcpServer({
      configPath,
      backupDir,
      serverId: 'form-null-raw',
      transport: 'stdio',
      command: 'npx',
      args: '--dir="my folder" -y "@scope/pkg name"',
      httpUrl: null,
      type: '',
      rawJson: null,
    });
    await addMcpServer({
      configPath,
      backupDir,
      rawJson: JSON.stringify({
        normalized_http: { url: 'https://norm.example.com/mcp', command: '', headers: null },
      }),
    });
    await addMcpServer({
      configPath,
      backupDir,
      rawJson: JSON.stringify({
        dedup_url: { serverUrl: 'https://primary.example.com/mcp', url: 'https://stale.example.com/mcp' },
      }),
    });

    const afterRound2 = JSON.parse(await fs.readFile(configPath, 'utf8'));
    assert.equal(afterRound2.mcpServers['form-empty-fields'].httpUrl, undefined);
    assert.equal(afterRound2.mcpServers['form-empty-fields'].type, undefined);
    assert.deepEqual(afterRound2.mcpServers['form-null-raw'].args, [
      '--dir=my folder',
      '-y',
      '@scope/pkg name',
    ]);
    assert.equal(afterRound2.mcpServers.normalized_http.serverUrl, 'https://norm.example.com/mcp');
    assert.equal(afterRound2.mcpServers.normalized_http.url, undefined);
    assert.equal(afterRound2.mcpServers.normalized_http.command, undefined);
    assert.equal(afterRound2.mcpServers.normalized_http.headers, undefined);
    assert.equal(afterRound2.mcpServers.dedup_url.url, undefined);

    await assert.rejects(
      () =>
        addMcpServer({
          configPath,
          backupDir,
          serverId: 'mixed-stdio-http',
          transport: 'stdio',
          command: 'npx',
          serverUrl: 'https://both.example.com/mcp',
        }),
      /not both/i
    );

    await assert.rejects(
      () =>
        addMcpServer({
          configPath,
          backupDir,
          serverId: 'non-string-args',
          transport: 'stdio',
          command: 'node',
          args: [123],
        }),
      /list of text items/i
    );

    await assert.rejects(
      () => addMcpServer({ configPath, backupDir, rawJson: '' }),
      /paste a JSON server snippet/i
    );

    // Fix Round 3 edge cases:
    // 1. httpUrl: "" on stdio/empty-http and type: "" in rawJson
    await addMcpServer({
      configPath,
      backupDir,
      serverId: 'stdio-empty-httpurl',
      transport: 'stdio',
      command: 'npx',
      httpUrl: '',
    });
    await assert.rejects(
      () =>
        addMcpServer({
          configPath,
          backupDir,
          serverId: 'empty-http-with-empty-httpurl',
          transport: 'http',
          serverUrl: '',
          httpUrl: '',
        }),
      /http:\/\/ or https:\/\//i
    );
    await addMcpServer({
      configPath,
      backupDir,
      rawJson: JSON.stringify({
        blank_type_http: { type: '', serverUrl: 'https://blank-type.example.com/mcp' },
      }),
    });

    // 2. args/env must not leak onto HTTP servers (both structured empty env/args and rawJson)
    await addMcpServer({
      configPath,
      backupDir,
      serverId: 'http-no-stdio-leak',
      transport: 'http',
      serverUrl: 'https://no-leak.example.com/mcp',
      args: ['--ignored'],
      env: {},
    });
    await addMcpServer({
      configPath,
      backupDir,
      rawJson: JSON.stringify({
        raw_http_no_leak: {
          serverUrl: 'https://raw-no-leak.example.com/mcp',
          args: [],
          env: {},
          command: '',
        },
      }),
    });

    // 4. Empty serverUrl: "" falls back to valid url in rawJson
    await addMcpServer({
      configPath,
      backupDir,
      rawJson: JSON.stringify({
        empty_serverurl_fallback: {
          serverUrl: '',
          url: 'https://fallback-url.example.com/mcp',
        },
      }),
    });

    const afterRound3 = JSON.parse(await fs.readFile(configPath, 'utf8'));
    assert.equal(afterRound3.mcpServers['stdio-empty-httpurl'].command, 'npx');
    assert.equal(afterRound3.mcpServers['stdio-empty-httpurl'].httpUrl, undefined);
    assert.equal(afterRound3.mcpServers.blank_type_http.type, undefined);
    assert.equal(afterRound3.mcpServers['http-no-stdio-leak'].args, undefined);
    assert.equal(afterRound3.mcpServers['http-no-stdio-leak'].env, undefined);
    assert.equal(afterRound3.mcpServers.raw_http_no_leak.args, undefined);
    assert.equal(afterRound3.mcpServers.raw_http_no_leak.env, undefined);
    assert.equal(afterRound3.mcpServers.raw_http_no_leak.command, undefined);
    assert.equal(
      afterRound3.mcpServers.empty_serverurl_fallback.serverUrl,
      'https://fallback-url.example.com/mcp'
    );
    assert.equal(afterRound3.mcpServers.empty_serverurl_fallback.url, undefined);

    // 3. Explicit transport mismatched with opposite field gives tailored plain-English guidance
    await assert.rejects(
      () =>
        addMcpServer({
          configPath,
          backupDir,
          serverId: 'http-with-cmd',
          transport: 'http',
          command: 'npx',
        }),
      /Remote Streamable HTTP.*Server URL instead of a local command/i
    );
    await assert.rejects(
      () =>
        addMcpServer({
          configPath,
          backupDir,
          serverId: 'stdio-with-url',
          transport: 'stdio',
          serverUrl: 'https://only-url.example.com/mcp',
        }),
      /Local Command \(Stdio\).*local command instead of a Server URL/i
    );

    await assert.rejects(
      () => addMcpServer({ configPath, backupDir, serverId: 'context7', transport: 'http', serverUrl: 'https://ok.test' }),
      /already exists/i
    );

    await assert.rejects(
      () => addMcpServer({ configPath, backupDir, serverId: 'empty-cmd', transport: 'stdio', command: '   ' }),
      /command/i
    );

    await assert.rejects(
      () => addMcpServer({ configPath, backupDir, serverId: 'bad-url', transport: 'http', serverUrl: 'ftp://example.com' }),
      /http:\/\/ or https:\/\//i
    );
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});
