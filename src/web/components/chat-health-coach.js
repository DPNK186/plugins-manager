import { tr } from './i18n.js';
import { copyTextSafely, openPromptPopover } from './skill-drawer.js';

function escapeHtml(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function escapeText(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;');
}

function getDefaultHandoffPrompt() {
  return tr(
    'server.chatHealth.handoffPrompt',
    'Before I open a clean new chat, please summarize our current checkpoint into progress.md (or our active plan file): list completed steps, key decisions made so far, modified file paths, tests/checks already verified, and the exact next task to start in the new chat. Keep it concise so I can continue with a clean context.'
  );
}

/**
 * Formats an ISO timestamp or millisecond epoch into a compact relative age like `1m ago` / `1 phút trước`.
 */
export function formatRelativeTime(isoOrMs, nowMs = Date.now()) {
  const ms = typeof isoOrMs === 'number' ? isoOrMs : Date.parse(String(isoOrMs || ''));
  if (!Number.isFinite(ms) || ms <= 0) return tr('time.unknown', 'Unknown time');
  const diffSec = Math.max(0, Math.round((nowMs - ms) / 1000));
  if (diffSec < 45) return tr('time.justNow', 'just now');
  const mins = Math.floor(diffSec / 60);
  if (mins < 60) return tr('time.minsAgo', '{count}m ago', { count: mins });
  const hours = Math.floor(mins / 60);
  if (hours < 24) return tr('time.hoursAgo', '{count}h ago', { count: hours });
  const days = Math.floor(hours / 24);
  if (days < 30) return tr('time.daysAgo', '{count}d ago', { count: days });
  const months = Math.floor(days / 30);
  return tr('time.monthsAgo', '{count}mo ago', { count: months });
}

function verdictBadgeClass(tone) {
  if (tone === 'danger') return 'badge-danger';
  if (tone === 'warn') return 'badge-warn';
  if (tone === 'off') return 'badge-off';
  return 'badge-on';
}

function verdictBoxClass(status) {
  if (status === 'red') return 'verdict-box verdict-red';
  if (status === 'yellow') return 'verdict-box verdict-yellow';
  return 'verdict-box verdict-green';
}

export function renderVerdictMarkup(verdict, unverifiedReason = null) {
  const copyBtnLabel = tr('chatHealth.copyHandoffBtn', 'Copy Handoff Prompt');
  if (!verdict) {
    const defaultReason = tr('chatHealth.unverifiedTitle', "Live chat metrics couldn't be verified from local files.");
    const reasonText = unverifiedReason || defaultReason;
    return `
      <div class="chat-unverified-box" role="status">
        <div class="section-header" style="margin-bottom:4px;">
          <span class="badge badge-off">${escapeHtml(tr('chatHealth.unverifiedBadge', 'Unverified — Quick Check-In'))}</span>
          <button id="copyChatHandoffBtn" class="secondary-btn" type="button">${escapeHtml(copyBtnLabel)}</button>
        </div>
        <p class="helper-text" style="margin:0;">
          <strong>${escapeText(defaultReason)}</strong>
          ${reasonText !== defaultReason && reasonText !== "Live chat metrics couldn't be verified from local files." ? ` ${escapeText(reasonText)}` : ''}
          ${escapeText(tr('chatHealth.unverifiedUseManual', 'Use Manual Quick Check-In below to evaluate this chat.'))}
        </p>
      </div>
    `;
  }

  return `
    <div class="${verdictBoxClass(verdict.status)}">
      <div class="section-header" style="margin-bottom:6px;">
        <span class="badge ${verdictBadgeClass(verdict.tone)}">${escapeHtml(verdict.label)}</span>
        <button id="copyChatHandoffBtn" class="secondary-btn" type="button">${escapeHtml(copyBtnLabel)}</button>
      </div>
      <p class="helper-text" style="margin:0 0 6px;">${escapeHtml(verdict.summary)}</p>
      <ul class="academy-list">
        ${(verdict.actions || []).map((step) => `<li>${escapeHtml(step)}</li>`).join('')}
      </ul>
      ${verdict.quotaNote ? `<div class="warning-box" style="margin-top:8px;">${escapeHtml(verdict.quotaNote)}</div>` : ''}
    </div>
  `;
}

function renderSessionPickerHtml(sessions = [], activeSessionId = '') {
  if (!Array.isArray(sessions) || sessions.length === 0) return '';
  const optionsHtml = sessions
    .slice(0, 10)
    .map((s) => {
      const age = formatRelativeTime(s.updatedAtMs || s.updatedAtIso);
      const label = `${s.title || tr('chatHealth.chatPrefix', 'Chat {id}', { id: s.shortId || '' })} (${age})`;
      const selected = s.id === activeSessionId ? 'selected' : '';
      return `<option value="${escapeHtml(s.id)}" ${selected}>${escapeHtml(label)}</option>`;
    })
    .join('');

  return `
    <div class="chat-picker-row">
      <label class="field-label" for="chatHealthSessionSelect" style="margin:0;">${escapeHtml(tr('chatHealth.inspectingChat', 'Inspecting Chat'))}</label>
      <select id="chatHealthSessionSelect" class="select-input chat-picker-select" aria-label="${escapeHtml(tr('chatHealth.selectChatAria', 'Select chat to inspect'))}">
        ${optionsHtml}
      </select>
    </div>
  `;
}

function renderChatTargetMetaHtml(live, projectDir = '') {
  const titleText =
    live?.title ||
    (live?.shortSessionId
      ? tr('chatHealth.chatPrefix', 'Chat {id}', { id: live.shortSessionId })
      : tr('chatHealth.noMainChat', 'No main chat selected'));
  const shortId = live?.shortSessionId || (live?.sessionId ? String(live.sessionId).slice(0, 8) : '');
  const projectLabel =
    live?.projectName ||
    (projectDir ? projectDir.split(/[\\/]/).filter(Boolean).pop() : tr('chatHealth.activeProjectFallback', 'Active project'));
  const updatedText =
    live?.updatedAtIso || live?.updatedAtMs
      ? formatRelativeTime(live.updatedAtMs || live.updatedAtIso)
      : tr('chatHealth.notDetected', 'Not detected');
  const updatedTitle = live?.updatedAtIso || '';
  const sourceLabel = live?.sourceLabel || live?.source || tr('chatHealth.localCheckSource', 'Local check');

  return `
    <div class="chat-health-meta">
      <span class="chat-meta-item"><strong>${escapeHtml(tr('chatHealth.metaChat', 'Chat:'))}</strong> ${escapeHtml(titleText)}${shortId ? ` <code>#${escapeHtml(shortId)}</code>` : ''}</span>
      <span class="chat-meta-item"><strong>${escapeHtml(tr('chatHealth.metaProject', 'Project:'))}</strong> ${escapeHtml(projectLabel)}</span>
      <span class="chat-meta-item" title="${escapeHtml(updatedTitle)}"><strong>${escapeHtml(tr('chatHealth.metaUpdated', 'Updated:'))}</strong> ${escapeHtml(updatedText)}</span>
      <span class="chat-meta-item"><strong>${escapeHtml(tr('chatHealth.metaSource', 'Source:'))}</strong> ${escapeHtml(sourceLabel)}</span>
    </div>
  `;
}

function renderLiveStripHtml(chatHealth, projectDir = '') {
  const live = chatHealth?.live || { liveAvailable: false };
  const sessions = Array.isArray(chatHealth?.sessions) ? chatHealth.sessions : Array.isArray(live?.sessions) ? live.sessions : [];
  const pickerHtml = renderSessionPickerHtml(sessions, live?.sessionId || '');
  const metaHtml = renderChatTargetMetaHtml(live, projectDir);

  if (!live.liveAvailable || !live.verified) {
    return `
      ${pickerHtml}
      ${metaHtml}
    `;
  }

  const tokenTip =
    live.tokensUsed && live.contextWindow
      ? tr('chatHealth.tokensWindowTooltip', '{used} / {total} tokens ({model})', {
          used: Number(live.tokensUsed).toLocaleString(),
          total: Number(live.contextWindow).toLocaleString(),
          model: live.model || 'model',
        })
      : tr('chatHealth.verifiedWindowTooltip', 'Verified context window used');
  const pctLabel =
    live.contextPercentExact !== null && live.contextPercentExact !== undefined
      ? `${live.contextPercentExact}%`
      : `${live.contextPercent}%`;
  const compLabel =
    live.compactions > 0
      ? tr('chatHealth.compactedTimes', 'Compacted {count}x', { count: live.compactions })
      : tr('chatHealth.compactionsZero', 'Compactions: 0');

  return `
      ${pickerHtml}
      ${metaHtml}
      <div class="budget-breakdown" style="margin-bottom:8px;">
        <span class="badge badge-accent">${escapeHtml(tr('chatHealth.liveBadge', 'Live ({source})', { source: live.sourceLabel || live.source || 'local' }))}</span>
        <span class="badge badge-off" data-tooltip="${escapeHtml(tokenTip)}">${escapeHtml(tr('chatHealth.contextBadge', 'Context: {pct}', { pct: pctLabel }))}</span>
        <span class="badge ${live.compactions >= 2 ? 'badge-danger' : live.compactions === 1 ? 'badge-warn' : 'badge-off'}">${escapeHtml(compLabel)}</span>
        <span class="badge badge-off">${escapeHtml(tr('chatHealth.subagentsBadge', 'Subagents: {count}', { count: live.subagentCount ?? 0 }))}</span>
        ${
          live.cacheHitRate !== null && live.cacheHitRate !== undefined
            ? `<span class="badge badge-off">${escapeHtml(tr('chatHealth.cacheHitBadge', 'Cache Hit: {rate}%', { rate: live.cacheHitRate }))}</span>`
            : ''
        }
      </div>`;
}

/**
 * Renders the Hybrid Chat Health Coach (either embedded inside Context & Customization Budget or standalone).
 */
export function renderChatHealthCoachCard({
  chatHealth = null,
  checkinState = null,
  projectDir = '',
  collapsed = false,
  embedded = false,
} = {}) {
  const live = chatHealth?.live || { liveAvailable: false };
  const isVerifiedLive = Boolean(live.liveAvailable && live.verified);
  const companions = chatHealth?.companions?.monitors || [
    { id: 'agy-powertools', name: 'agy-powertools', installed: false },
    { id: 'antigravity-usage-monitor', name: 'antigravity-usage-monitor', installed: false },
  ];
  const hasLiveDetector = Boolean(
    isVerifiedLive || chatHealth?.companions?.anyInstalled || chatHealth?.companions?.sessionsDetected
  );
  const manualVerdict = checkinState?.verdict || null;
  const verdict = manualVerdict || (isVerifiedLive ? live.verdict : null);

  const ctxVal = checkinState?.contextPercent ?? (isVerifiedLive ? live.contextPercent : 50);
  const compVal = checkinState?.compactions ?? (isVerifiedLive ? live.compactions : 0);
  const subsVal = checkinState?.subagentCount ?? (isVerifiedLive ? (live.subagentCount ?? 0) : 0);

  const badgeText = verdict?.label || tr('chatHealth.unverifiedBadge', 'Unverified — Quick Check-In');
  const badgeTone = verdictBadgeClass(verdict?.tone || 'off');

  const companionHtml = companions
    .map(
      (m) => `
      <span class="badge ${m.installed ? 'badge-on' : 'badge-off'}" title="${escapeHtml(m.description || m.name)}">
        ${escapeHtml(m.name)}: ${escapeHtml(m.installed ? tr('chatHealth.detected', 'Detected') : tr('common.optional', 'Optional'))}
      </span>`
    )
    .join('');

  const liveStripHtml = renderLiveStripHtml(chatHealth, projectDir);
  const checkLiveBtnHtml = hasLiveDetector
    ? `<button id="checkCurrentChatBtn" class="primary-btn mini-btn" type="button" data-tooltip="${escapeHtml(tr('chatHealth.checkCurrentChatTooltip', 'Reads your selected main chat from local Antigravity files (read-only).'))}">${escapeHtml(tr('chatHealth.checkCurrentChat', 'Check Current Chat'))}</button>`
    : '';

  const manualBodyHtml = `
        <div class="checkin-grid">
          <div>
            <label class="field-label" for="chatCheckContext">${escapeHtml(tr('chatHealth.contextUsedLabel', 'Context Used (%)'))}</label>
            <input id="chatCheckContext" class="text-input compact-input" type="number" min="0" max="100" value="${escapeHtml(ctxVal)}" />
          </div>
          <div>
            <label class="field-label" for="chatCheckCompactions">${escapeHtml(tr('chatHealth.compactionsLabel', 'Compactions'))}</label>
            <select id="chatCheckCompactions" class="select-input">
              <option value="0" ${Number(compVal) === 0 ? 'selected' : ''}>${escapeHtml(tr('chatHealth.compOption0', '0 (Fresh)'))}</option>
              <option value="1" ${Number(compVal) === 1 ? 'selected' : ''}>${escapeHtml(tr('chatHealth.compOption1', '1 (Compacted 1x)'))}</option>
              <option value="2" ${Number(compVal) >= 2 ? 'selected' : ''}>${escapeHtml(tr('chatHealth.compOption2', '2+ (Compacted 2x+)'))}</option>
            </select>
          </div>
          <div>
            <label class="field-label" for="chatCheckSubagents">${escapeHtml(tr('chatHealth.subagentsRunLabel', 'Subagents Run'))}</label>
            <input id="chatCheckSubagents" class="text-input compact-input" type="number" min="0" max="200" value="${escapeHtml(subsVal)}" />
          </div>
          <div class="checkin-submit-cell">
            <button id="runChatCheckinBtn" class="secondary-btn" type="button">${escapeHtml(tr('chatHealth.checkBtn', 'Check Chat Health'))}</button>
          </div>
        </div>`;

  const shouldOpenManual = !isVerifiedLive;
  const innerHtml = `
        <div class="badge-row" style="margin-bottom:8px;">
          ${companionHtml}
          ${
            chatHealth?.companions?.sessionsDetected
              ? `<span class="badge badge-on">${escapeHtml(tr('chatHealth.localSessionsDetected', 'Local Sessions: Detected'))}</span>`
              : ''
          }
        </div>
        <div id="chatHealthLiveStrip">${liveStripHtml}</div>
        <div id="chatHealthVerdictBox" style="margin-top:8px;">
          ${renderVerdictMarkup(verdict, live?.unverifiedReason || null)}
        </div>
        <details id="chatHealthManualDetails" class="budget-details" style="margin-top:8px;" ${shouldOpenManual ? 'open' : ''}>
          <summary>${escapeHtml(isVerifiedLive ? tr('chatHealth.manualOverride', 'Manual Quick Check-In (override)') : tr('chatHealth.manualFallback', 'Manual Quick Check-In (1-click fallback)'))}</summary>
          <div style="margin-top:8px;">${manualBodyHtml}</div>
        </details>`;

  if (embedded) {
    return `
      <div class="chat-health-embedded" id="chatHealthEmbedded">
        <div class="chat-health-embedded-head">
          <div>
            <h3>${escapeHtml(tr('chatHealth.title', 'Chat Health Coach'))}</h3>
            <p class="helper-text">${escapeHtml(tr('chatHealth.desc', 'See when a chat is still crisp (Green), getting heavy (Yellow), or ready for a fresh handoff (Red).'))}</p>
          </div>
          <div class="card-actions" style="align-items:center;">
            ${checkLiveBtnHtml}
            <span id="chatHealthSummaryBadge" class="badge ${badgeTone}">${escapeHtml(badgeText)}</span>
          </div>
        </div>
        ${innerHtml}
      </div>
    `;
  }

  return `
    <details class="card dashboard-card" data-card-key="chatHealth" ${collapsed ? '' : 'open'}>
      <summary class="dashboard-summary">
        <div class="dashboard-summary-main">
          <span class="collapse-caret" aria-hidden="true"></span>
          <div>
            <h2>${escapeHtml(tr('chatHealth.title', 'Chat Health Coach'))}</h2>
            <p class="helper-text">${escapeHtml(tr('chatHealth.desc', 'See when a chat is still crisp (Green), getting heavy (Yellow), or ready for a fresh handoff (Red).'))}</p>
          </div>
        </div>
        <span id="chatHealthSummaryBadge" class="badge ${badgeTone}">${escapeHtml(badgeText)}</span>
      </summary>
      <div class="dashboard-card-body">
        ${checkLiveBtnHtml ? `<div class="card-actions" style="margin-bottom:8px;">${checkLiveBtnHtml}</div>` : ''}
        ${innerHtml}
      </div>
    </details>
  `;
}

/**
 * Wires 1-click live Chat Health check, recent main-chat picker, manual Quick Chat Check-In, and Handoff Prompt copying.
 */
export function wireChatHealthCoachHandlers({
  containerEl,
  popoverEl = null,
  projectDir = '',
  selectedSessionId = '',
  currentVerdict = null,
  onLiveResult = null,
  onSessionSelected = null,
  onCheckInResult = null,
  onToast = null,
} = {}) {
  if (!containerEl) return;

  let activeHandoffPrompt = currentVerdict?.handoffPrompt || getDefaultHandoffPrompt();
  let activeSessionId = selectedSessionId || '';
  const ctxInput = containerEl.querySelector('#chatCheckContext');
  const compSelect = containerEl.querySelector('#chatCheckCompactions');
  const subInput = containerEl.querySelector('#chatCheckSubagents');
  const checkBtn = containerEl.querySelector('#runChatCheckinBtn');
  const liveBtn = containerEl.querySelector('#checkCurrentChatBtn');
  const liveStrip = containerEl.querySelector('#chatHealthLiveStrip');
  const verdictBox = containerEl.querySelector('#chatHealthVerdictBox');
  const summaryBadge = containerEl.querySelector('#chatHealthSummaryBadge');
  const manualDetails = containerEl.querySelector('#chatHealthManualDetails');

  const wireCopyBtn = () => {
    const copyBtn = containerEl.querySelector('#copyChatHandoffBtn');
    copyBtn?.addEventListener('click', async () => {
      const copied = await copyTextSafely(activeHandoffPrompt);
      if (copied) {
        onToast?.(tr('chatHealth.toastCopiedHandoff', 'Copied Handoff Prompt! Paste it into your chat before starting a fresh one.'));
        return;
      }
      if (popoverEl) {
        openPromptPopover({
          popoverEl,
          title: tr('chatHealth.popoverTitle', 'Milestone Handoff Prompt'),
          subtitle: tr('chatHealth.popoverSubtitle', 'Clipboard permission was restricted—select and copy this prompt into Antigravity.'),
          promptText: activeHandoffPrompt,
          copyToast: tr('chatHealth.popoverCopyToast', 'Copied Handoff Prompt!'),
          rows: 6,
          onToast: (msg) => onToast?.(msg),
        });
      }
    });
  };

  function applyVerdictToDom(verdict, unverifiedReason = null) {
    activeHandoffPrompt = verdict?.handoffPrompt || getDefaultHandoffPrompt();
    if (verdictBox) {
      verdictBox.innerHTML = renderVerdictMarkup(verdict, unverifiedReason);
      wireCopyBtn();
    }
    if (summaryBadge) {
      if (verdict) {
        summaryBadge.className = `badge ${verdictBadgeClass(verdict.tone)}`;
        summaryBadge.textContent = verdict.label;
      } else {
        summaryBadge.className = 'badge badge-off';
        summaryBadge.textContent = tr('chatHealth.unverifiedBadge', 'Unverified — Quick Check-In');
      }
    }
  }

  async function fetchChatHealthForSession(targetSessionId, { showSuccessToast = true } = {}) {
    const params = new URLSearchParams();
    if (projectDir) params.set('projectDir', projectDir);
    if (targetSessionId) params.set('sessionId', targetSessionId);
    const qs = params.toString() ? `?${params.toString()}` : '';
    const r = await fetch(`/api/chat-health${qs}`);
    const data = await r.json();
    if (!r.ok) throw new Error(data.error || tr('chatHealth.errReadMetrics', 'Could not read current chat metrics.'));

    if (data.live?.sessionId) {
      activeSessionId = data.live.sessionId;
    }
    if (liveStrip) {
      liveStrip.innerHTML = renderLiveStripHtml(data, projectDir);
      wireSessionSelect();
    }
    onLiveResult?.(data);

    if (data.live?.liveAvailable && data.live?.verified && data.live.verdict) {
      if (ctxInput) ctxInput.value = String(data.live.contextPercent);
      if (compSelect) compSelect.value = String(Math.min(2, Number(data.live.compactions || 0)));
      if (subInput) subInput.value = String(data.live.subagentCount ?? 0);
      if (manualDetails) manualDetails.open = false;
      applyVerdictToDom(data.live.verdict, null);
      onCheckInResult?.({
        contextPercent: data.live.contextPercent,
        compactions: data.live.compactions,
        subagentCount: data.live.subagentCount ?? 0,
        verdict: data.live.verdict,
      });
      if (showSuccessToast) {
        onToast?.(
          tr('chatHealth.toastChecked', 'Checked "{title}": {label}', {
            title: data.live.title || 'chat',
            label: data.live.verdict.label,
          })
        );
      }
    } else {
      if (manualDetails) manualDetails.open = true;
      applyVerdictToDom(null, data.live?.unverifiedReason || null);
      onCheckInResult?.(null);
      if (showSuccessToast) {
        onToast?.(
          data.live?.unverifiedReason ||
            tr('chatHealth.toastUnverified', "Live chat metrics couldn't be verified — use Manual Quick Check-In.")
        );
      }
    }
  }

  function wireSessionSelect() {
    const sessionSelect = containerEl.querySelector('#chatHealthSessionSelect');
    sessionSelect?.addEventListener('change', async (e) => {
      const nextId = e.target.value;
      activeSessionId = nextId;
      onSessionSelected?.(nextId);
      sessionSelect.disabled = true;
      try {
        await fetchChatHealthForSession(nextId, { showSuccessToast: true });
      } catch (err) {
        onToast?.(err.message);
      } finally {
        const latestSelect = containerEl.querySelector('#chatHealthSessionSelect');
        if (latestSelect) latestSelect.disabled = false;
      }
    });
  }

  wireCopyBtn();
  wireSessionSelect();

  liveBtn?.addEventListener('click', async () => {
    liveBtn.disabled = true;
    liveBtn.textContent = tr('common.checking', 'Checking...');
    try {
      const currentSelect = containerEl.querySelector('#chatHealthSessionSelect');
      const targetId = currentSelect?.value || activeSessionId || '';
      await fetchChatHealthForSession(targetId, { showSuccessToast: true });
    } catch (err) {
      onToast?.(err.message);
    } finally {
      liveBtn.disabled = false;
      liveBtn.textContent = tr('chatHealth.checkCurrentChat', 'Check Current Chat');
    }
  });

  checkBtn?.addEventListener('click', async () => {
    const contextPercent = Number(ctxInput?.value ?? 0);
    const compactions = Number(compSelect?.value ?? 0);
    const subagentCount = Number(subInput?.value ?? 0);
    checkBtn.disabled = true;
    try {
      const r = await fetch('/api/chat-health/checkin', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ contextPercent, compactions, subagentCount }),
      });
      const out = await r.json();
      if (!r.ok || !out.verdict) throw new Error(out.error || tr('chatHealth.errEvaluate', 'Could not evaluate chat health.'));
      applyVerdictToDom(out.verdict, null);
      onCheckInResult?.({
        contextPercent,
        compactions,
        subagentCount,
        verdict: out.verdict,
      });
      onToast?.(tr('chatHealth.toastCheckinResult', 'Chat Check-In: {label}', { label: out.verdict.label }));
    } catch (err) {
      onToast?.(err.message);
    } finally {
      checkBtn.disabled = false;
    }
  });
}
