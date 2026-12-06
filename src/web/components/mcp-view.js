import { tr } from './i18n.js';

function getMcpWarningMessages() {
  return {
    httpUrl: tr(
      'mcp.warnHttpUrl',
      'Antigravity uses "serverUrl" instead of "httpUrl" for remote MCP servers. Please rename "httpUrl" to "serverUrl".'
    ),
    sseTransport: tr(
      'mcp.warnSseTransport',
      'Legacy SSE transport ("sse") is deprecated in Antigravity. Please switch to Streamable HTTP using "serverUrl" (without type: "sse").'
    ),
    sseUrlPath: tr(
      'mcp.warnSseUrlPath',
      'This URL ends with "/sse". Make sure the server supports Antigravity\'s Streamable HTTP transport, because legacy SSE-only endpoints will not connect.'
    ),
  };
}

const DEFAULT_ADD_DRAFT = {
  mode: 'http',
  scope: 'global',
  serverId: '',
  serverUrl: '',
  command: '',
  args: '',
  env: '',
  rawJson: '',
};

const BARE_DEF_KEYS = new Set(['command', 'serverUrl', 'url', 'httpUrl', 'type', 'transport']);

function escapeHtml(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function isPlainObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function friendlyErrorMessage(err, fallback) {
  const msg = String(err?.message || '').trim();
  if (
    !msg ||
    /^(TypeError|SyntaxError|ReferenceError):/i.test(msg) ||
    /Failed to fetch|NetworkError|Load failed|fetch failed/i.test(msg)
  ) {
    return fallback;
  }
  return msg;
}

function estimateTokensFromBytes(bytes) {
  const n = Number(bytes || 0);
  if (!Number.isFinite(n) || n <= 0) return 0;
  return Math.round(n / 3.5);
}

function isMcpServerPaused(srv, projectOnly) {
  return (
    Boolean(srv?.disabled) ||
    (srv?.scope === 'plugin' && srv?.pluginEnabled === false) ||
    (Boolean(projectOnly) && (srv?.scope === 'global' || (srv?.scope === 'plugin' && srv?.pluginScope !== 'project')))
  );
}

function estimateMcpTokens(srv, projectOnly = false) {
  if (isMcpServerPaused(srv, projectOnly)) return 0;
  return estimateTokensFromBytes(srv?.activeSchemaBytes ?? srv?.schemaBytes ?? 0);
}

function getDrawerKey(srv) {
  if (srv.scope === 'plugin') {
    return `plugin:${srv.pluginId || ''}:${srv.id}`;
  }
  return `${srv.scope || 'global'}:${srv.id}`;
}

function isSsePathname(rawUrl) {
  try {
    return new URL(String(rawUrl || '').trim()).pathname.toLowerCase().endsWith('/sse');
  } catch {
    return /\/sse(?:[?#]|$)/i.test(String(rawUrl || '').trim());
  }
}

function normalizeMcpAddDraft(draft) {
  return {
    mode: ['http', 'stdio', 'json'].includes(draft?.mode) ? draft.mode : 'http',
    scope: draft?.scope === 'project' ? 'project' : 'global',
    serverId: String(draft?.serverId ?? ''),
    serverUrl: String(draft?.serverUrl ?? ''),
    command: String(draft?.command ?? ''),
    args: String(draft?.args ?? ''),
    env: String(draft?.env ?? ''),
    rawJson: String(draft?.rawJson ?? ''),
  };
}

function buildLiveWarningInput(mode, fields) {
  if (mode === 'json') return { mode: 'json', rawJson: fields.rawJson || '' };
  if (mode === 'http') return { mode: 'http', serverUrl: fields.serverUrl || '' };
  return { mode: 'stdio', command: fields.command || '' };
}

function extractDefsFromRawJson(rawJson) {
  const trimmed = String(rawJson || '').trim();
  if (!trimmed) return { defs: [], parsed: false, serverId: '' };
  try {
    const parsed = JSON.parse(trimmed);
    if (!isPlainObject(parsed)) return { defs: [], parsed: true, serverId: '' };
    if (isPlainObject(parsed.mcpServers)) {
      const entries = Object.entries(parsed.mcpServers);
      return {
        defs: entries.map(([, v]) => v).filter(isPlainObject),
        parsed: true,
        serverId: entries.length === 1 ? entries[0][0] : '',
      };
    }
    const looksLikeBareDef = Array.from(BARE_DEF_KEYS).some((k) => Object.hasOwn(parsed, k));
    if (looksLikeBareDef) return { defs: [parsed], parsed: true, serverId: '' };
    const entries = Object.entries(parsed);
    return {
      defs: entries.map(([, v]) => v).filter(isPlainObject),
      parsed: true,
      serverId: entries.length === 1 ? entries[0][0] : '',
    };
  } catch {
    return { defs: [], parsed: false, serverId: '' };
  }
}

function collectObjectWarnings(obj, addWarning, msgs, { checkOwnHttpUrl = false } = {}) {
  const hasHttpUrl = checkOwnHttpUrl
    ? Object.hasOwn(obj, 'httpUrl')
    : obj.httpUrl !== undefined && obj.httpUrl !== null && String(obj.httpUrl).trim() !== '';
  if (hasHttpUrl) addWarning(msgs.httpUrl);

  const declaredType = String(obj.type || '').trim().toLowerCase();
  const declaredTransport = String(obj.transport || '').trim().toLowerCase();
  if (declaredType === 'sse' || declaredTransport === 'sse') {
    addWarning(msgs.sseTransport);
  }

  const url = [obj.serverUrl, obj.url, obj.httpUrl].find((v) => typeof v === 'string' && v.trim());
  if (url && isSsePathname(url)) addWarning(msgs.sseUrlPath);
}

/**
 * Inspects structured MCP form inputs or a pasted JSON snippet for legacy `httpUrl`
 * or deprecated `sse` settings, returning plain-English warning messages.
 */
export function inspectMcpConfigWarnings(input = {}) {
  const msgs = getMcpWarningMessages();
  const warnings = [];
  const addWarning = (msg) => {
    if (!warnings.includes(msg)) warnings.push(msg);
  };

  const mode = String(input.mode || '').trim().toLowerCase();
  const hasRawJson = typeof input.rawJson === 'string' && input.rawJson.trim() !== '';

  if (mode === 'json' || (!mode && hasRawJson)) {
    const raw = String(input.rawJson || '');
    const { defs, parsed } = extractDefsFromRawJson(raw);
    if (parsed) {
      for (const def of defs) collectObjectWarnings(def, addWarning, msgs, { checkOwnHttpUrl: true });
      return warnings;
    }
    if (/"httpUrl"\s*:/i.test(raw)) addWarning(msgs.httpUrl);
    if (/"(?:type|transport)"\s*:\s*"sse"/i.test(raw)) addWarning(msgs.sseTransport);
    if (/https?:\/\/[^\s"']*\/sse(?:["'?#\s]|$)/i.test(raw)) addWarning(msgs.sseUrlPath);
    return warnings;
  }

  collectObjectWarnings(input, addWarning, msgs);
  return warnings;
}

/**
 * Parses Stdio arguments either as a JSON string array or space-separated CLI flags.
 */
export function parseMcpArgsInput(rawText) {
  const trimmed = String(rawText || '').trim();
  if (!trimmed) return undefined;
  if (trimmed.startsWith('[')) {
    let parsed;
    try {
      parsed = JSON.parse(trimmed);
    } catch {
      throw new Error(
        tr(
          'mcp.errArgsInvalidJson',
          'Arguments starting with "[" must be a valid JSON list like ["-y", "server-name"], or enter plain command flags separated by spaces.'
        )
      );
    }
    if (!Array.isArray(parsed) || parsed.some((item) => typeof item !== 'string')) {
      throw new Error(
        tr('mcp.errArgsNotStrings', 'Arguments JSON list must contain only text items (for example: ["-y", "server-name"]).')
      );
    }
    return parsed.length > 0 ? parsed : undefined;
  }
  return trimmed;
}

/**
 * Parses Stdio environment variables from either KEY=VALUE lines or a JSON object.
 */
export function parseMcpEnvInput(rawText) {
  const trimmed = String(rawText || '').trim();
  if (!trimmed) return undefined;

  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    let parsed;
    try {
      parsed = JSON.parse(trimmed);
    } catch {
      throw new Error(
        tr(
          'mcp.errEnvInvalidJson',
          'Environment variables look like JSON, but have a syntax error. Use valid JSON like {"API_KEY": "value"} or KEY=VALUE lines.'
        )
      );
    }
    if (!isPlainObject(parsed)) {
      throw new Error(
        tr(
          'mcp.errEnvNotObject',
          'Environment variables must be a JSON object of key-value pairs (for example: {"API_KEY": "value"}).'
        )
      );
    }
    const clean = {};
    for (const [rawKey, rawVal] of Object.entries(parsed)) {
      const key = String(rawKey).trim();
      if (!key) continue;
      if (rawVal !== null && rawVal !== undefined && typeof rawVal === 'object') {
        throw new Error(tr('mcp.errEnvNested', 'Each environment variable value must be simple text or a number.'));
      }
      clean[key] = String(rawVal ?? '');
    }
    return Object.keys(clean).length > 0 ? clean : undefined;
  }

  const clean = {};
  for (const rawLine of trimmed.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) continue;
    const eqIdx = line.indexOf('=');
    if (eqIdx <= 0) {
      throw new Error(
        tr('mcp.errEnvLineFormat', 'Each environment variable line must use KEY=VALUE format (for example: API_KEY=my-secret).')
      );
    }
    const key = line.slice(0, eqIdx).trim();
    if (!key || /\s/.test(key)) {
      throw new Error(tr('mcp.errEnvKeyName', 'Environment variable names cannot be empty or contain spaces (use KEY=VALUE).'));
    }
    clean[key] = line.slice(eqIdx + 1).trim();
  }
  return Object.keys(clean).length > 0 ? clean : undefined;
}

function renderTransportBadge(transport) {
  if (transport === 'http') {
    return `<span class="badge badge-accent" data-tooltip="${escapeHtml(tr('mcp.transportHttpTip', 'Connects to a remote MCP service over Streamable HTTP.'))}">${escapeHtml(tr('mcp.transportHttp', 'Remote HTTP'))}</span>`;
  }
  if (transport === 'stdio') {
    return `<span class="badge badge-accent" data-tooltip="${escapeHtml(tr('mcp.transportStdioTip', 'Runs a local MCP tool process on your computer.'))}">${escapeHtml(tr('mcp.transportStdio', 'Local Command'))}</span>`;
  }
  return `<span class="badge badge-off">${escapeHtml(tr('mcp.transportCustom', 'Custom'))}</span>`;
}

function renderScopeBadge(srv, projectOnly) {
  const pausedBadge = `<span class="badge badge-warn">${escapeHtml(tr('mcp.pausedByProjectOnly', 'Paused by Project-Only'))}</span>`;
  if (srv.scope === 'plugin') {
    const label = srv.pluginName
      ? tr('mcp.bundledInPlugin', 'Bundled in {name}', { name: srv.pluginName })
      : tr('mcp.bundledInPluginFallback', 'Bundled in Plugin');
    const extra = srv.pluginEnabled === false
      ? `<span class="badge badge-off">${escapeHtml(tr('mcp.pluginOff', 'Plugin Off'))}</span>`
      : projectOnly && srv.pluginScope !== 'project'
        ? pausedBadge
        : '';
    return `<span class="badge badge-off">${escapeHtml(label)}</span>${extra}`;
  }
  if (srv.scope === 'project') {
    return `<span class="badge badge-on">${escapeHtml(tr('common.thisProject', 'This Project'))}</span>`;
  }
  return `<span class="badge badge-accent">${escapeHtml(tr('common.global', 'Global'))}</span>${projectOnly ? pausedBadge : ''}`;
}

function renderToolsDrawer(srv, openToolDrawers, projectOnly) {
  const tools = Array.isArray(srv.tools) ? srv.tools : [];
  const totalToolCount = Number(srv.totalToolCount ?? tools.length);

  if (totalToolCount === 0) {
    return `<p class="helper-text mcp-no-tools-note">${escapeHtml(tr('mcp.noCachedTools', 'No cached tool list yet — individual tool toggles appear automatically after Antigravity connects to this server once.'))}</p>`;
  }

  const effectivelyPaused = isMcpServerPaused(srv, projectOnly);
  const enabledCount = tools.filter((t) => !t.disabled).length;
  const activeCount = effectivelyPaused ? 0 : enabledCount;
  const drawerKey = getDrawerKey(srv);
  const isOpen =
    openToolDrawers instanceof Set
      ? openToolDrawers.has(drawerKey)
      : Array.isArray(openToolDrawers) && openToolDrawers.includes(drawerKey);

  let pausedNote = '';
  if (srv.scope === 'plugin' && srv.pluginEnabled === false) {
    pausedNote = tr('mcp.pausedPluginNote', 'This plugin is turned Off right now, so its MCP tools are paused and use 0 context tokens.');
  } else if (projectOnly && (srv.scope === 'global' || (srv.scope === 'plugin' && srv.pluginScope !== 'project'))) {
    pausedNote = tr('mcp.pausedProjectOnlyNote', 'Project-Only Mode is On, so global MCP tools are paused here and use 0 context tokens.');
  } else if (srv.disabled && !srv.readOnly) {
    pausedNote = tr('mcp.pausedServerNote', 'This server is paused right now. Your tool switches below are saved for when you turn it back On.');
  }

  return `
    <details class="bundled-drawer mcp-tools-drawer" data-drawer-id="${escapeHtml(drawerKey)}" ${isOpen ? 'open' : ''}>
      <summary data-tooltip="${escapeHtml(tr('mcp.toolsSummaryTip', 'Turn individual tools On or Off so Antigravity only loads what you need.'))}">${escapeHtml(tr('mcp.toolsSummary', 'Tools ({active} active / {total} total)', { active: activeCount, total: totalToolCount }))}</summary>
      <div class="bundled-list mcp-tools-list">
        ${pausedNote ? `<div class="helper-text" style="margin-top:0;">${escapeHtml(pausedNote)}</div>` : ''}
        ${tools
          .map((tool) => {
            const tok = estimateTokensFromBytes(tool.sizeBytes);
            const readOnlyPaused = effectivelyPaused || tool.disabled;
            const controlHtml = srv.readOnly
              ? `<span class="badge ${readOnlyPaused ? 'badge-off' : 'badge-on'}">${escapeHtml(readOnlyPaused ? tr('common.paused', 'Paused') : tr('common.active', 'Active'))}</span>`
              : `<label class="switch" data-tooltip="${escapeHtml(tr('mcp.toolToggleTip', 'Enable or pause just this tool to trim prompt context.'))}">
                   <input
                     type="checkbox"
                     role="switch"
                     class="mcp-tool-toggle"
                     data-scope="${escapeHtml(srv.scope || 'global')}"
                     data-server-id="${escapeHtml(srv.id)}"
                     data-tool-name="${escapeHtml(tool.name)}"
                     data-drawer-id="${escapeHtml(drawerKey)}"
                     aria-label="${escapeHtml(tr('mcp.toolToggleAria', 'Toggle tool {tool} on {server}', { tool: tool.name, server: srv.id }))}"
                     ${tool.disabled ? '' : 'checked'}
                   />
                   <span class="switch-slider"></span>
                   <span class="switch-label-text">${escapeHtml(tool.disabled ? tr('common.off', 'Off') : tr('common.on', 'On'))}</span>
                 </label>`;

            return `
              <div class="mcp-tool-row">
                <div class="mcp-tool-info">
                  <span class="mcp-tool-name">${escapeHtml(tool.name)}</span>
                  <span class="mcp-tool-meta">${escapeHtml(tr('mcp.tokensEst', '~{tokens} tokens', { tokens: tok.toLocaleString() }))}</span>
                </div>
                ${controlHtml}
              </div>`;
          })
          .join('')}
      </div>
    </details>`;
}

function renderMcpServerCard(srv, { openToolDrawers, projectOnly }) {
  const effectivelyPaused = isMcpServerPaused(srv, projectOnly);
  const tokens = estimateMcpTokens(srv, projectOnly);
  const tools = Array.isArray(srv.tools) ? srv.tools : [];
  const totalToolCount = Number(srv.totalToolCount ?? tools.length);
  const activeCount = effectivelyPaused ? 0 : tools.filter((t) => !t.disabled).length;
  const toolsBadgeText =
    totalToolCount > 0
      ? tr('mcp.cardToolsActive', '{active}/{total} active', { active: activeCount, total: totalToolCount })
      : effectivelyPaused
        ? tr('common.paused', 'Paused')
        : tr('mcp.cardUncached', 'Uncached');

  const switchHtml = srv.readOnly
    ? `<span class="badge badge-off" data-tooltip="${escapeHtml(tr('mcp.readOnlyTip', 'Bundled inside a plugin. Turn the whole plugin On or Off in the Manage tab.'))}">${escapeHtml(tr('mcp.readOnlyBadge', 'Read-Only'))}</span>`
    : `<label class="switch" data-tooltip="${escapeHtml(tr('mcp.serverToggleTip', 'Turn this MCP server On or Off safely without deleting its setup.'))}">
         <input
           type="checkbox"
           role="switch"
           class="mcp-server-toggle"
           data-scope="${escapeHtml(srv.scope || 'global')}"
           data-server-id="${escapeHtml(srv.id)}"
           aria-label="${escapeHtml(tr('mcp.serverToggleAria', 'Toggle {id} MCP server', { id: srv.id }))}"
           ${srv.disabled ? '' : 'checked'}
         />
         <span class="switch-slider"></span>
         <span class="switch-label-text">${escapeHtml(srv.disabled ? tr('common.off', 'Off') : tr('common.on', 'On'))}</span>
       </label>`;

  return `
    <article class="item-card mcp-card">
      <div class="item-top">
        <div class="item-title">${escapeHtml(srv.id)}</div>
        <div class="badge-row">
          ${renderScopeBadge(srv, projectOnly)}
          ${renderTransportBadge(srv.transport)}
          <span class="badge ${effectivelyPaused ? 'badge-off' : 'badge-on'}">${escapeHtml(toolsBadgeText)}</span>
          <span class="badge badge-off" data-tooltip="${escapeHtml(tr('mcp.cardTokensTip', "Estimated context space this server's active tool schemas load into every chat."))}">${escapeHtml(tr('mcp.tokensEst', '~{tokens} tokens', { tokens: tokens.toLocaleString() }))}</span>
        </div>
      </div>

      <div class="card-controls-row">
        ${switchHtml}
      </div>

      ${srv.targetLabel ? `<code class="mcp-target-label">${escapeHtml(srv.targetLabel)}</code>` : ''}
      ${srv.legacyWarning ? `<div class="warning-box mcp-legacy-warning">${escapeHtml(srv.legacyWarning)}</div>` : ''}

      <div class="card-footer">
        ${renderToolsDrawer(srv, openToolDrawers, projectOnly)}
      </div>
    </article>`;
}

function renderMcpSection({ title, count, noticeHtml = '', servers, emptyTitle, emptyBody, openToolDrawers, projectOnly }) {
  const bodyHtml =
    servers.length === 0
      ? `<div class="empty-state"><strong>${escapeHtml(emptyTitle)}</strong>${emptyBody}</div>`
      : `<div class="mcp-cards-grid">${servers
          .map((srv) => renderMcpServerCard(srv, { openToolDrawers, projectOnly }))
          .join('')}</div>`;

  const countLabel =
    count === 1
      ? tr('manage.serverCountOne', '1 server')
      : tr('manage.serverCountMany', '{count} servers', { count });

  return `
    <section class="mcp-section">
      <div class="section-header">
        <h2>${escapeHtml(title)}</h2>
        <span class="section-count">${escapeHtml(countLabel)}</span>
      </div>
      ${noticeHtml}
      ${bodyHtml}
    </section>`;
}

function renderAddMcpForm({ isAddOpen, addDraft }) {
  const draft = normalizeMcpAddDraft(addDraft);
  const initialWarnings = isAddOpen ? inspectMcpConfigWarnings(buildLiveWarningInput(draft.mode, draft)) : [];
  const modeButton = (mode, label) => {
    const active = draft.mode === mode;
    return `<button class="scope-tab mcp-mode-btn${active ? ' active' : ''}" data-mode="${mode}" type="button" aria-pressed="${active ? 'true' : 'false'}">${escapeHtml(label)}</button>`;
  };

  return `
      <section id="mcpAddPanel" class="card mcp-add-panel ${isAddOpen ? '' : 'hidden'}" aria-label="${escapeHtml(tr('mcp.addAria', 'Add MCP Server'))}">
        <div class="section-header" style="margin-bottom: 0;">
          <div>
            <h2>${escapeHtml(tr('mcp.addTitle', 'Add MCP Server'))}</h2>
            <p class="helper-text">${escapeHtml(tr('mcp.addSubtitle', 'Safely writes to Global or Project mcp_config.json with an automatic .bak backup first.'))}</p>
          </div>
          <button id="mcpAddCancelBtn" class="modal-close-btn" type="button" aria-label="${escapeHtml(tr('common.close', 'Close'))}" title="${escapeHtml(tr('common.close', 'Close'))}">✕</button>
        </div>

        <form id="mcpAddForm" class="mcp-add-form" novalidate>
          <div class="mcp-mode-tabs" role="group" aria-label="${escapeHtml(tr('mcp.connTypeAria', 'Connection Type'))}">
            ${modeButton('http', tr('mcp.modeHttp', 'Remote Streamable HTTP'))}
            ${modeButton('stdio', tr('mcp.modeStdio', 'Local Command (Stdio)'))}
            ${modeButton('json', tr('mcp.modeJson', 'Paste JSON Snippet'))}
          </div>

          <div class="mcp-add-grid">
            <div>
              <label class="field-label" for="mcpAddScope">${escapeHtml(tr('mcp.whereLiveLabel', 'Where should this server live?'))}</label>
              <select id="mcpAddScope" class="select-input">
                <option value="global"${draft.scope === 'global' ? ' selected' : ''}>${escapeHtml(tr('mcp.scopeGlobalOpt', 'Global (All Projects)'))}</option>
                <option value="project"${draft.scope === 'project' ? ' selected' : ''}>${escapeHtml(tr('mcp.scopeProjectOpt', 'This Project (.agents/mcp_config.json)'))}</option>
              </select>
            </div>
            <div>
              <label class="field-label" for="mcpAddServerId">${escapeHtml(tr('mcp.serverIdLabel', 'Server ID (short name)'))}</label>
              <input id="mcpAddServerId" class="text-input" type="text" value="${escapeHtml(draft.serverId)}" placeholder="${escapeHtml(tr('mcp.serverIdPlaceholder', 'e.g. context7 (optional if included in JSON)'))}" />
            </div>
          </div>

          <div id="mcpModeFieldsHttp" class="mcp-mode-fields${draft.mode === 'http' ? '' : ' hidden'}">
            <div>
              <label class="field-label" for="mcpAddServerUrl">${escapeHtml(tr('mcp.serverUrlLabel', 'Remote Server URL (serverUrl)'))}</label>
              <input id="mcpAddServerUrl" class="text-input" type="url" value="${escapeHtml(draft.serverUrl)}" placeholder="https://mcp.example.com/mcp" />
              <p class="helper-text">${escapeHtml(tr('mcp.serverUrlHelp', 'Antigravity connects to remote MCP servers using Streamable HTTP (serverUrl).'))}</p>
            </div>
          </div>

          <div id="mcpModeFieldsStdio" class="mcp-mode-fields${draft.mode === 'stdio' ? '' : ' hidden'}">
            <div class="mcp-add-grid">
              <div>
                <label class="field-label" for="mcpAddCommand">${escapeHtml(tr('mcp.commandLabel', 'Command to Run'))}</label>
                <input id="mcpAddCommand" class="text-input" type="text" value="${escapeHtml(draft.command)}" placeholder="npx" />
              </div>
              <div>
                <label class="field-label" for="mcpAddArgs">${escapeHtml(tr('mcp.argsLabel', 'Command Arguments (optional)'))}</label>
                <input id="mcpAddArgs" class="text-input" type="text" value="${escapeHtml(draft.args)}" placeholder="-y @upstash/context7-mcp" />
              </div>
            </div>
            <div>
              <label class="field-label" for="mcpAddEnv">${escapeHtml(tr('mcp.envLabel', 'Environment Variables (optional)'))}</label>
              <textarea id="mcpAddEnv" class="rule-textarea mcp-env-textarea" rows="3" placeholder="${escapeHtml(tr('mcp.envPlaceholder', 'API_KEY=your-secret\nor {"API_KEY": "your-secret"}'))}">${escapeHtml(draft.env)}</textarea>
            </div>
          </div>

          <div id="mcpModeFieldsJson" class="mcp-mode-fields${draft.mode === 'json' ? '' : ' hidden'}">
            <div>
              <label class="field-label" for="mcpAddRawJson">${escapeHtml(tr('mcp.rawJsonLabel', 'Paste JSON Snippet'))}</label>
              <textarea id="mcpAddRawJson" class="rule-textarea mcp-json-textarea" rows="5" placeholder="{&#10;  &quot;context7&quot;: {&#10;    &quot;serverUrl&quot;: &quot;https://mcp.context7.com/mcp&quot;&#10;  }&#10;}">${escapeHtml(draft.rawJson)}</textarea>
              <p class="helper-text">${escapeHtml(tr('mcp.rawJsonHelp', 'Paste a README snippet wrapped with mcpServers, with the server name, or a bare config block with a Server ID above.'))}</p>
            </div>
          </div>

          <div id="mcpAddLiveWarning" class="warning-box ${initialWarnings.length > 0 ? '' : 'hidden'}" role="status">${escapeHtml(initialWarnings.join(' '))}</div>
          <div id="mcpAddError" class="warning-box mcp-error-box hidden" role="alert"></div>

          <div class="card-actions">
            <button id="mcpAddSubmitBtn" class="primary-btn" type="submit">${escapeHtml(tr('mcp.addTitle', 'Add MCP Server'))}</button>
          </div>
        </form>
      </section>`;
}

/**
 * Renders the visual MCP Servers tab with live budget summary, collapsible "Add MCP Server" form,
 * and Global, Project, and Read-Only Plugin MCP server groups.
 */
export function renderMcpView({
  scan,
  openToolDrawers = new Set(),
  addFormOpen,
  openAddForm,
  addDraft,
} = {}) {
  const projectOnly = Boolean(scan?.projectOnly);
  const globalServers = Array.isArray(scan?.globalMcpServers) ? scan.globalMcpServers : [];
  const projectServers = Array.isArray(scan?.projectMcpServers) ? scan.projectMcpServers : [];

  const pluginServers = [];
  for (const plugin of scan?.plugins || []) {
    for (const srv of plugin.mcpServers || []) {
      pluginServers.push({
        ...srv,
        scope: 'plugin',
        readOnly: true,
        pluginId: srv.pluginId || plugin.id,
        pluginName: srv.pluginName || plugin.name || plugin.id,
        pluginEnabled: plugin.enabled !== false,
        pluginScope: plugin.scope || 'global',
      });
    }
  }

  const allServers = [...globalServers, ...projectServers, ...pluginServers];
  const customBudget = scan?.health?.customizationsBudget || {};
  const mcpBreakdown = customBudget.breakdown?.mcp;
  const computedActiveCount = allServers.filter((s) => !isMcpServerPaused(s, projectOnly)).length;
  const computedMcpTokens = allServers.reduce((sum, s) => sum + estimateMcpTokens(s, projectOnly), 0);

  const activeServerCount = Number(mcpBreakdown?.count ?? computedActiveCount);
  const mcpTokens = Number(mcpBreakdown?.tokens ?? computedMcpTokens);
  const budgetLimit = Number(customBudget.limit || 20000);
  const totalCustomTokens = Number(customBudget.tokens ?? mcpTokens);
  const customPercent = Number(customBudget.percent ?? Math.round((totalCustomTokens / budgetLimit) * 100));
  const fillTone = totalCustomTokens > budgetLimit || customPercent >= 95 ? 'danger' : customPercent > 75 ? 'warn' : '';
  const isAddOpen = Boolean(addFormOpen ?? openAddForm);

  const projectOnlyNotice = projectOnly
    ? `<div class="warning-box mcp-project-only-notice"><strong>${escapeHtml(tr('mcp.projectOnlyNoticeTitle', 'Project-Only Mode is On:'))}</strong> ${escapeHtml(tr('mcp.projectOnlyNoticeBody', 'Global MCP servers are paused for this project right now and do not count toward your context budget.'))}</div>`
    : '';

  const activeServerLabel =
    activeServerCount === 1
      ? tr('mcp.activeServersOne', '1 active server')
      : tr('mcp.activeServersMany', '{count} active servers', { count: activeServerCount });

  return `
    <section class="basics-stack mcp-view-stack">
      <article class="card mcp-summary-card" aria-label="${escapeHtml(tr('mcp.summaryAria', 'MCP Context Summary'))}">
        <div class="section-header" style="margin-bottom: 4px;">
          <div>
            <h2>${escapeHtml(tr('mcp.summaryTitle', 'MCP Servers & Tool Context'))}</h2>
            <p class="helper-text">${escapeHtml(tr('mcp.summaryDesc', 'MCP tool schemas stay loaded in every prompt — pause unused servers or specific tools below to free context immediately.'))}</p>
          </div>
          <button id="mcpToggleAddBtn" class="primary-btn" type="button" aria-expanded="${isAddOpen ? 'true' : 'false'}">${escapeHtml(tr('mcp.addBtn', '+ Add MCP Server'))}</button>
        </div>

        <div class="budget-bar-block">
          <div class="budget-label-row">
            <strong>${escapeHtml(tr('mcp.weightLabel', 'MCP Context Weight'))}</strong>
            <div class="mcp-summary-stats">
              <span class="badge badge-on">${escapeHtml(activeServerLabel)}</span>
              <span class="badge badge-accent">${escapeHtml(tr('mcp.mcpTokensBadge', 'MCP: ~{tokens} tokens', { tokens: mcpTokens.toLocaleString() }))}</span>
              <span class="badge ${fillTone ? `badge-${fillTone}` : 'badge-off'}">${escapeHtml(tr('mcp.allCustomTokensBadge', 'All Customizations: ~{tokens} / {limit} ({percent}%)', {
                tokens: totalCustomTokens.toLocaleString(),
                limit: budgetLimit.toLocaleString(),
                percent: customPercent,
              }))}</span>
            </div>
          </div>
          <div class="progress-track" aria-hidden="true">
            <div class="progress-fill ${fillTone}" style="width: ${Math.min(100, Math.max(0, customPercent))}%"></div>
          </div>
        </div>
      </article>

      ${renderAddMcpForm({ isAddOpen, addDraft })}

      ${renderMcpSection({
        title: tr('mcp.sectionGlobal', 'Global MCP Servers'),
        count: globalServers.length,
        noticeHtml: projectOnlyNotice,
        servers: globalServers,
        emptyTitle: tr('mcp.emptyGlobalTitle', 'No Global MCP servers configured yet'),
        emptyBody: escapeHtml(tr('mcp.emptyGlobalBody', 'Click "+ Add MCP Server" above to connect a remote HTTP or local command server across all projects.')),
        openToolDrawers,
        projectOnly,
      })}

      ${renderMcpSection({
        title: tr('mcp.sectionProject', 'This Project’s MCP Servers'),
        count: projectServers.length,
        servers: projectServers,
        emptyTitle: tr('mcp.emptyProjectTitle', 'No MCP servers in this project yet'),
        emptyBody: escapeHtml(tr('mcp.emptyProjectBody', 'Add a project-scoped server above to save it into .agents/mcp_config.json for this workspace only.')),
        openToolDrawers,
        projectOnly,
      })}

      ${renderMcpSection({
        title: tr('mcp.sectionPlugin', 'Bundled in Plugins (Read-Only)'),
        count: pluginServers.length,
        servers: pluginServers,
        emptyTitle: tr('mcp.emptyPluginTitle', 'No plugin-bundled MCP servers found'),
        emptyBody: escapeHtml(tr('mcp.emptyPluginBody', 'Plugins that include their own mcp_config.json will show up here automatically.')),
        openToolDrawers,
        projectOnly,
      })}
    </section>
  `;
}

function bindMcpSwitchToggles({
  containerEl,
  selector,
  endpoint,
  buildPayload,
  onBeforeRequest,
  formatToast,
  fallbackError,
  postMcpAction,
  onUpdated,
  onToast,
}) {
  containerEl.querySelectorAll(selector).forEach((input) => {
    input.addEventListener('change', async () => {
      const nextDisabled = !input.checked;
      onBeforeRequest?.(input);
      input.disabled = true;
      try {
        await postMcpAction(endpoint, buildPayload(input, nextDisabled), fallbackError);
        onToast(formatToast(input, nextDisabled));
        await onUpdated?.();
      } catch (err) {
        input.checked = nextDisabled;
        onToast(friendlyErrorMessage(err, fallbackError));
      } finally {
        input.disabled = false;
      }
    });
  });
}

function wireAddMcpForm({
  containerEl,
  withProjectDir,
  addDraft,
  postMcpAction,
  onToggleAddForm,
  onUpdated,
  onToast,
}) {
  const toggleAddBtn = containerEl.querySelector('#mcpToggleAddBtn');
  const addPanel = containerEl.querySelector('#mcpAddPanel');
  const addCancelBtn = containerEl.querySelector('#mcpAddCancelBtn');
  const addForm = containerEl.querySelector('#mcpAddForm');
  const scopeSelect = containerEl.querySelector('#mcpAddScope');
  const serverIdInput = containerEl.querySelector('#mcpAddServerId');
  const serverUrlInput = containerEl.querySelector('#mcpAddServerUrl');
  const commandInput = containerEl.querySelector('#mcpAddCommand');
  const argsInput = containerEl.querySelector('#mcpAddArgs');
  const envInput = containerEl.querySelector('#mcpAddEnv');
  const rawJsonInput = containerEl.querySelector('#mcpAddRawJson');
  const liveWarningBox = containerEl.querySelector('#mcpAddLiveWarning');
  const errorBox = containerEl.querySelector('#mcpAddError');
  const submitBtn = containerEl.querySelector('#mcpAddSubmitBtn');
  const modeButtons = Array.from(containerEl.querySelectorAll('.mcp-mode-btn'));
  const modePanels = {
    http: containerEl.querySelector('#mcpModeFieldsHttp'),
    stdio: containerEl.querySelector('#mcpModeFieldsStdio'),
    json: containerEl.querySelector('#mcpModeFieldsJson'),
  };

  let activeMode = modeButtons.find((btn) => btn.classList.contains('active'))?.dataset.mode || addDraft?.mode || 'http';

  const syncDraft = () => {
    if (!addDraft || typeof addDraft !== 'object') return;
    addDraft.mode = activeMode;
    addDraft.scope = scopeSelect?.value === 'project' ? 'project' : 'global';
    addDraft.serverId = String(serverIdInput?.value ?? '');
    addDraft.serverUrl = String(serverUrlInput?.value ?? '');
    addDraft.command = String(commandInput?.value ?? '');
    addDraft.args = String(argsInput?.value ?? '');
    addDraft.env = String(envInput?.value ?? '');
    addDraft.rawJson = String(rawJsonInput?.value ?? '');
  };

  const setAddPanelOpen = (isOpen) => {
    if (!addPanel) return;
    addPanel.classList.toggle('hidden', !isOpen);
    toggleAddBtn?.setAttribute('aria-expanded', isOpen ? 'true' : 'false');
    onToggleAddForm?.(Boolean(isOpen));
  };

  const clearError = () => {
    if (!errorBox) return;
    errorBox.textContent = '';
    errorBox.classList.add('hidden');
  };

  const showError = (msg) => {
    if (!errorBox) return;
    errorBox.textContent = msg;
    errorBox.classList.remove('hidden');
  };

  const updateLiveWarnings = () => {
    if (!liveWarningBox) return;
    const warnings = inspectMcpConfigWarnings(
      buildLiveWarningInput(activeMode, {
        serverUrl: serverUrlInput?.value || '',
        command: commandInput?.value || '',
        rawJson: rawJsonInput?.value || '',
      })
    );
    liveWarningBox.textContent = warnings.join(' ');
    liveWarningBox.classList.toggle('hidden', warnings.length === 0);
  };

  const setMode = (nextMode) => {
    if (!modePanels[nextMode]) return;
    activeMode = nextMode;
    for (const btn of modeButtons) {
      const isMatch = btn.dataset.mode === nextMode;
      btn.classList.toggle('active', isMatch);
      btn.setAttribute('aria-pressed', isMatch ? 'true' : 'false');
    }
    for (const [key, panel] of Object.entries(modePanels)) {
      panel?.classList.toggle('hidden', key !== nextMode);
    }
    syncDraft();
    clearError();
    updateLiveWarnings();
  };

  toggleAddBtn?.addEventListener('click', () => {
    const currentlyHidden = addPanel ? addPanel.classList.contains('hidden') : true;
    setAddPanelOpen(currentlyHidden);
  });

  addCancelBtn?.addEventListener('click', () => {
    setAddPanelOpen(false);
    clearError();
  });

  scopeSelect?.addEventListener('change', syncDraft);

  for (const btn of modeButtons) {
    btn.addEventListener('click', () => setMode(btn.dataset.mode || 'http'));
  }

  for (const el of [serverIdInput, serverUrlInput, commandInput, argsInput, envInput, rawJsonInput]) {
    el?.addEventListener('input', () => {
      syncDraft();
      clearError();
      updateLiveWarnings();
    });
  }

  addForm?.addEventListener('submit', async (e) => {
    e?.preventDefault?.();
    clearError();

    const scope = scopeSelect?.value === 'project' ? 'project' : 'global';
    const serverId = String(serverIdInput?.value || '').trim();
    const rawJson = String(rawJsonInput?.value || '');
    let payload;

    try {
      if (activeMode === 'http') {
        payload = withProjectDir({
          scope,
          serverId,
          transport: 'http',
          serverUrl: String(serverUrlInput?.value || '').trim(),
        });
      } else if (activeMode === 'stdio') {
        const args = parseMcpArgsInput(argsInput?.value || '');
        const env = parseMcpEnvInput(envInput?.value || '');
        payload = withProjectDir({
          scope,
          serverId,
          transport: 'stdio',
          command: String(commandInput?.value || '').trim(),
          ...(args !== undefined ? { args } : {}),
          ...(env !== undefined ? { env } : {}),
        });
      } else {
        payload = withProjectDir({
          scope,
          ...(serverId ? { serverId } : {}),
          rawJson,
        });
      }
    } catch (validationErr) {
      showError(
        friendlyErrorMessage(
          validationErr,
          tr('mcp.errValidationFallback', 'Please check your MCP server settings and try again.')
        )
      );
      return;
    }

    const prevText = submitBtn?.textContent || tr('mcp.addTitle', 'Add MCP Server');
    if (submitBtn) {
      submitBtn.disabled = true;
      submitBtn.textContent = tr('common.saving', 'Saving...');
    }

    try {
      const result = await postMcpAction(
        '/api/mcp/add',
        payload,
        tr('mcp.errSaveFallback', 'Could not save this MCP server. Please check your settings and try again.')
      );
      const wasJsonMode = activeMode === 'json';
      if (scopeSelect) scopeSelect.value = 'global';
      for (const el of [serverIdInput, serverUrlInput, commandInput, argsInput, envInput, rawJsonInput]) {
        if (el) el.value = '';
      }
      if (addDraft && typeof addDraft === 'object') Object.assign(addDraft, DEFAULT_ADD_DRAFT);
      setMode('http');
      setAddPanelOpen(false);

      const jsonFallbackId = wasJsonMode ? extractDefsFromRawJson(rawJson).serverId : '';
      const savedId = result.serverId || serverId || jsonFallbackId || 'MCP server';
      const warningNote =
        Array.isArray(result.warnings) && result.warnings.length > 0
          ? tr('mcp.toastAddedNote', ' Note: {warning}', { warning: result.warnings[0] })
          : '';
      onToast(tr('mcp.toastAdded', 'Added "{id}" safely.{note}', { id: savedId, note: warningNote }));
      await onUpdated?.();
    } catch (err) {
      showError(
        friendlyErrorMessage(
          err,
          tr('mcp.errSaveFallback', 'Could not save this MCP server. Please check your settings and try again.')
        )
      );
    } finally {
      if (submitBtn) {
        submitBtn.disabled = false;
        submitBtn.textContent = prevText;
      }
    }
  });
}

/**
 * Wires interactive handlers inside the rendered MCP Servers view (server/tool switches,
 * persistent tool drawer state, draft state, mode switching, live warnings, and Add MCP Server submission).
 */
export function wireMcpViewHandlers({
  containerEl,
  projectDir = '',
  openToolDrawers,
  addDraft,
  onToggleAddForm,
  onUpdated,
  onToast = () => {},
} = {}) {
  if (!containerEl) return;

  const withProjectDir = (extra) => (projectDir ? { projectDir, ...extra } : extra);

  async function postMcpAction(url, payload, fallbackError) {
    let res;
    try {
      res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
    } catch (err) {
      throw new Error(friendlyErrorMessage(err, fallbackError));
    }
    let data = {};
    try {
      data = await res.json();
    } catch {
      data = {};
    }
    if (!res.ok) throw new Error(data.error || fallbackError);
    return data;
  }

  containerEl.querySelectorAll('.mcp-tools-drawer').forEach((drawer) => {
    drawer.addEventListener('toggle', () => {
      const id = drawer.dataset.drawerId;
      if (!id || !(openToolDrawers instanceof Set)) return;
      if (drawer.open) openToolDrawers.add(id);
      else openToolDrawers.delete(id);
    });
  });

  bindMcpSwitchToggles({
    containerEl,
    selector: '.mcp-server-toggle',
    endpoint: '/api/mcp/toggle-server',
    buildPayload: (input, disabled) =>
      withProjectDir({
        scope: input.dataset.scope || 'global',
        serverId: input.dataset.serverId,
        disabled,
      }),
    formatToast: (input, disabled) =>
      tr('mcp.toastServerToggled', 'Turned "{id}" {state} safely.', {
        id: input.dataset.serverId,
        state: disabled ? tr('common.off', 'Off') : tr('common.on', 'On'),
      }),
    fallbackError: tr('mcp.errToggleServer', 'Could not update that MCP server right now.'),
    postMcpAction,
    onUpdated,
    onToast,
  });

  bindMcpSwitchToggles({
    containerEl,
    selector: '.mcp-tool-toggle',
    endpoint: '/api/mcp/toggle-tool',
    onBeforeRequest: (input) => {
      const drawerId = input.dataset.drawerId;
      if (drawerId && openToolDrawers instanceof Set) openToolDrawers.add(drawerId);
    },
    buildPayload: (input, disabled) =>
      withProjectDir({
        scope: input.dataset.scope || 'global',
        serverId: input.dataset.serverId,
        toolName: input.dataset.toolName,
        disabled,
      }),
    formatToast: (input, disabled) =>
      disabled
        ? tr('mcp.toastToolPaused', 'Paused tool "{tool}".', { tool: input.dataset.toolName })
        : tr('mcp.toastToolEnabled', 'Enabled tool "{tool}".', { tool: input.dataset.toolName }),
    fallbackError: tr('mcp.errToggleTool', 'Could not update that MCP tool right now.'),
    postMcpAction,
    onUpdated,
    onToast,
  });

  wireAddMcpForm({
    containerEl,
    withProjectDir,
    addDraft,
    postMcpAction,
    onToggleAddForm,
    onUpdated,
    onToast,
  });
}
