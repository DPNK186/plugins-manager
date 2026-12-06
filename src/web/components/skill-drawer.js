import { tr, getCurrentLocale } from './i18n.js';

function escapeHtml(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

/**
 * Deterministically assembles a novice-friendly prompt users can paste into any AI chat (zero APIs).
 */
export function buildAskAiPrompt(item) {
  const isVi = getCurrentLocale() === 'vi';
  const name = item?.name || (isVi ? 'công cụ Antigravity này' : 'this Antigravity tool');
  const kind = item?.kindLabel || (isVi ? 'Skill hoặc Plugin' : 'Skill or Plugin');
  const lines = [
    isVi
      ? `Tôi đang dùng Google Antigravity và muốn hiểu rõ về ${kind.toLowerCase()} "${name}".`
      : `I am using Google Antigravity and want to understand the ${kind.toLowerCase()} "${name}".`,
  ];
  if (item?.github?.repoUrl) {
    lines.push(`${isVi ? 'Kho GitHub' : 'GitHub repository'}: ${item.github.repoUrl}`);
  }
  const summary = item?.autoInfo || item?.description || '';
  if (summary && !/No (short )?summary/i.test(summary)) {
    lines.push(`${isVi ? 'Tóm tắt từ thư mục' : 'Summary from folder'}: ${summary}`);
  }
  if (Array.isArray(item?.slashCommands) && item.slashCommands.length > 0) {
    lines.push(`${isVi ? 'Các lệnh phát hiện được' : 'Detected commands'}: ${item.slashCommands.join(', ')}`);
  }
  if (Array.isArray(item?.skills) && item.skills.length > 0) {
    lines.push(
      isVi
        ? `Các Skill đi kèm (${item.skills.length}): ${item.skills.slice(0, 8).map((s) => s.name).join(', ')}`
        : `Bundled skills (${item.skills.length}): ${item.skills.slice(0, 8).map((s) => s.name).join(', ')}`
    );
  }
  if (isVi) {
    lines.push(
      '',
      'Hãy giải thích cho người mới hoàn toàn bằng tiếng Việt dễ hiểu:',
      '1. Công cụ này giải quyết vấn đề gì một cách đơn giản?',
      '2. Khi nào nên Bật và khi nào nên Tắt?',
      '3. Cho 3 ví dụ thực tế khi nó hữu ích.',
      '4. Gợi ý 2 prompt ngắn dễ sao chép để tôi gõ thử trong Antigravity.'
    );
  } else {
    lines.push(
      '',
      'Please explain this in simple, everyday English for a complete beginner:',
      '1. What problem does it solve in plain words?',
      '2. When should I leave it On vs. turn it Off?',
      '3. Give 3 real-world examples of when it helps.',
      '4. Give 2 simple copy-paste prompts I can type into Antigravity to try it.'
    );
  }
  return lines.join('\n');
}

export async function copyTextSafely(text, textareaEl = null) {
  const value = String(text ?? '');
  try {
    if (typeof navigator !== 'undefined' && navigator?.clipboard?.writeText) {
      await navigator.clipboard.writeText(value);
      return true;
    }
  } catch {
    // Fall back to textarea selection copy below
  }
  if (typeof document === 'undefined') return false;
  if (textareaEl && typeof textareaEl.select === 'function') {
    textareaEl.focus();
    textareaEl.select();
    try {
      return Boolean(document.execCommand('copy'));
    } catch {
      return false;
    }
  }
  if (!document.body) return false;
  const temp = document.createElement('textarea');
  temp.value = value;
  temp.setAttribute('readonly', '');
  temp.style.position = 'fixed';
  temp.style.top = '0';
  temp.style.left = '0';
  temp.style.opacity = '0';
  document.body.appendChild(temp);
  try {
    temp.focus({ preventScroll: true });
  } catch {
    temp.focus();
  }
  temp.select();
  try {
    return Boolean(document.execCommand('copy'));
  } catch {
    return false;
  } finally {
    temp.remove();
  }
}

/**
 * Opens a zero-API copy-prompt popover with safe clipboard fallback.
 */
export function openPromptPopover({
  popoverEl,
  title,
  subtitle = tr('askAi.defaultSubtitle', 'No API key needed. Copy this pre-filled prompt and paste it into Gemini, ChatGPT, or Claude.'),
  promptText,
  copyToast = tr('askAi.defaultCopyToast', 'Copied prompt! Paste it into Gemini, ChatGPT, or Claude.'),
  extraActionHtml = '',
  rows = 8,
  onToast,
}) {
  const closeLabel = escapeHtml(tr('common.close', 'Close'));
  popoverEl.classList.remove('hidden');
  popoverEl.innerHTML = `
    <div class="section-header">
      <div>
        <h2>${escapeHtml(title)}</h2>
        <p class="helper-text">${escapeHtml(subtitle)}</p>
      </div>
      <button id="askAiCloseBtn" class="modal-close-btn" type="button" aria-label="${closeLabel}" title="${closeLabel}">✕</button>
    </div>
    <textarea id="askAiPromptBox" class="rule-textarea ask-ai-textarea" rows="${rows}" readonly>${escapeHtml(promptText)}</textarea>
    <div class="card-actions">
      <button id="askAiCopyBtn" class="primary-btn" type="button">${escapeHtml(tr('askAi.copyBtn', 'Copy Prompt'))}</button>
      ${extraActionHtml}
    </div>
  `;

  popoverEl.querySelector('#askAiCloseBtn').addEventListener('click', () => {
    popoverEl.classList.add('hidden');
  });

  const box = popoverEl.querySelector('#askAiPromptBox');
  popoverEl.querySelector('#askAiCopyBtn').addEventListener('click', async () => {
    const copied = await copyTextSafely(promptText, box);
    onToast(copied ? copyToast : tr('askAi.selectCopyFallback', 'Select and copy the prompt text directly.'));
  });

  popoverEl.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  return box;
}

/**
 * Opens the zero-API "Ask AI" copy-prompt popover for any skill, plugin, or sub-skill.
 */
export function openAskAiPopover({ popoverEl, item, onToast }) {
  const promptText = buildAskAiPrompt(item);
  const extraActionHtml = item?.github?.repoUrl
    ? `<a class="secondary-btn repo-btn-link" href="${escapeHtml(item.github.repoUrl)}" target="_blank" rel="noopener noreferrer">${escapeHtml(tr('askAi.openRepo', 'Open GitHub Repo'))}</a>`
    : '';
  openPromptPopover({
    popoverEl,
    title: tr('askAi.aboutTitle', 'Ask AI About "{name}"', { name: item?.name || tr('askAi.defaultTool', 'Tool') }),
    promptText,
    extraActionHtml,
    rows: 8,
    onToast,
  });
}

/**
 * Deterministically builds a novice-friendly prompt asking an external AI which installed skills fit this project.
 */
export function buildProjectSkillsAiPrompt({ stackSummary, fits = [], optional = [], unrelated = [] }) {
  const isVi = getCurrentLocale() === 'vi';
  const formatList = (list) =>
    list
      .slice(0, 15)
      .map((i) => {
        const scopeText = i.scope === 'project' ? (isVi ? 'Dự án' : 'Project') : 'Global';
        const stateText = i.enabled ? (isVi ? 'đang Bật' : 'currently On') : (isVi ? 'đang Tắt' : 'currently Off');
        return `- ${i.name} (${scopeText}, ${stateText}): ${i.reason || i.description || ''}`;
      })
      .join('\n') || (isVi ? '- (không có)' : '- (none)');

  if (isVi) {
    return [
      'Tôi đang dùng Google Antigravity và muốn nhờ gợi ý nên bật những Skill và Plugin nào cho dự án này để giữ Context gọn nhẹ dưới ngưỡng 20.000 Token.',
      '',
      `Tóm tắt dự án: ${stackSummary || 'Không gian làm việc lập trình chung'}`,
      '',
      'Các mục đã cài có vẻ phù hợp với dự án này:',
      formatList(fits),
      '',
      'Các công cụ chung / tùy chọn:',
      formatList(optional),
      '',
      'Các mục có vẻ không liên quan đến dự án này:',
      formatList(unrelated),
      '',
      'Hãy gợi ý cho tôi theo cách đơn giản, dễ hiểu cho người mới:',
      '1. Nên giữ bật những mục nào ngay lúc này.',
      '2. Nên tắt (hoặc loại trừ khỏi dự án này) những mục nào để tránh nặng Context.',
      '3. Các thói quen hoặc Rule đơn giản phù hợp với bộ công cụ này.',
    ].join('\n');
  }

  return [
    'I am using Google Antigravity and want help deciding which skills and plugins to keep active for this project so I stay comfortably inside my 20,000-token customization limit.',
    '',
    `Project snapshot: ${stackSummary || 'General coding workspace'}`,
    '',
    'Installed items that look relevant to this project:',
    formatList(fits),
    '',
    'General / optional helpers:',
    formatList(optional),
    '',
    'Items that look unrelated to this project:',
    formatList(unrelated),
    '',
    'Please give me a beginner-friendly recommendation:',
    '1. Which items I should keep active right now.',
    '2. Which items I should turn Off (or exclude for this project) to avoid context bloat.',
    '3. Any simple habits or rules that fit this stack.',
  ].join('\n');
}

export function openProjectSkillsAskAi({ popoverEl, recommendation, onToast }) {
  const promptText = buildProjectSkillsAiPrompt(recommendation || {});
  openPromptPopover({
    popoverEl,
    title: tr('askAi.projectSkillsTitle', 'Ask AI Which Skills to Enable'),
    subtitle: tr('askAi.projectSkillsSubtitle', 'No API key needed. Copy this workspace summary and paste it into Gemini, ChatGPT, or Claude.'),
    promptText,
    copyToast: tr('askAi.projectSkillsCopyToast', 'Copied checklist prompt! Paste it into Gemini, ChatGPT, or Claude.'),
    rows: 10,
    onToast,
  });
}

export async function openReadmePreview({ drawerEl, readmePath, title, githubUrl, projectDir, onToast }) {
  drawerEl.classList.remove('hidden');
  drawerEl.innerHTML = `<div class="helper-text">${escapeHtml(tr('readme.loading', 'Loading README for {title}...', { title: title || tr('readme.defaultTool', 'tool') }))}</div>`;
  try {
    const r = await fetch(`/api/readme?path=${encodeURIComponent(readmePath)}&projectDir=${encodeURIComponent(projectDir)}`);
    const data = await r.json();
    if (!r.ok) throw new Error(data.error || tr('readme.errLoad', 'Could not load README.'));
    const closeLabel = escapeHtml(tr('common.close', 'Close'));
    drawerEl.innerHTML = `
      <div class="section-header">
        <div>
          <h2>${escapeHtml(tr('readme.titlePrefix', 'README: {name}', { name: title || data.name }))}</h2>
          <p class="helper-text"><code>${escapeHtml(data.path)}</code></p>
        </div>
        <div class="card-actions">
          ${
            githubUrl
              ? `<a class="secondary-btn repo-btn-link" href="${escapeHtml(githubUrl)}" target="_blank" rel="noopener noreferrer">${escapeHtml(tr('docs.openOnGithub', 'Open on GitHub'))}</a>`
              : ''
          }
          <button id="readmeCloseBtn" class="modal-close-btn" type="button" aria-label="${closeLabel}" title="${closeLabel}">✕</button>
        </div>
      </div>
      <pre class="readme-pre">${escapeHtml(data.content || '')}</pre>
    `;
    drawerEl.querySelector('#readmeCloseBtn').addEventListener('click', () => drawerEl.classList.add('hidden'));
    drawerEl.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  } catch (err) {
    drawerEl.classList.add('hidden');
    onToast(err.message);
  }
}

/**
 * Opens and renders the Per-Skill / Plugin ELI5 Walkthrough Drawer with copy-paste prompts.
 */
export async function openWalkthroughDrawer({ drawerEl, askAiPopoverEl = null, item, projectDir, onLearnedChange, onToast }) {
  drawerEl.classList.remove('hidden');
  drawerEl.innerHTML = `<div class="helper-text">${escapeHtml(tr('walkthrough.loading', 'Loading plain-English walkthrough...'))}</div>`;

  const params = new URLSearchParams({
    path: item.skillPath || '',
    name: item.name || '',
    description: item.description || '',
    projectDir: projectDir || '',
    prompts: JSON.stringify(item.suggestedPrompts || []),
  });

  const res = await fetch(`/api/walkthrough?${params.toString()}`);
  const wt = await res.json();
  if (!res.ok) {
    drawerEl.innerHTML = `<div class="warning-box">${escapeHtml(wt.error || tr('walkthrough.errLoad', 'Could not load guide.'))}</div>`;
    return;
  }

  const ghHtml = item.github
    ? `<div class="wt-block">
        <strong>${escapeHtml(tr('walkthrough.sourceRepo', 'Source Repository'))}</strong>
        <a class="repo-link" href="${escapeHtml(item.github.repoUrl)}" target="_blank" rel="noopener noreferrer">
          ${escapeHtml(item.github.owner)}/${escapeHtml(item.github.repo)}${
            typeof item.github.stars === 'number' ? ` ★ ${item.github.stars.toLocaleString()}` : ''
          }
        </a>
      </div>`
    : `<div class="wt-block"><strong>${escapeHtml(tr('walkthrough.sourceRepo', 'Source Repository'))}</strong><span class="helper-text">${escapeHtml(tr('cards.localNoRepo', 'Local / No Repo Linked'))}</span></div>`;

  const closeLabel = escapeHtml(tr('common.close', 'Close'));
  drawerEl.innerHTML = `
    <div class="section-header">
      <div>
        <h2>${escapeHtml(tr('walkthrough.titleSuffix', '{name} — Plain-English Guide', { name: wt.name }))}</h2>
        <span class="helper-text">${escapeHtml(item.subtitle || tr('walkthrough.defaultSubtitle', 'Skill Walkthrough'))}</span>
      </div>
      <div class="header-actions">
        <button id="wtAskAiBtn" class="secondary-btn" type="button" data-tooltip="${escapeHtml(tr('walkthrough.askAiTooltip', 'Build a beginner prompt to paste into ChatGPT, Gemini, or Claude.'))}">${escapeHtml(tr('cards.askAi', 'Ask AI'))}</button>
        <button id="wtMarkLearnedBtn" class="${item.isLearned ? 'primary-btn' : 'secondary-btn'}" type="button">
          ${escapeHtml(item.isLearned ? tr('walkthrough.learnedBtn', 'Learned ✓') : tr('walkthrough.markLearnedBtn', 'Mark as Learned'))}
        </button>
        <button id="wtCloseBtn" class="modal-close-btn" type="button" aria-label="${closeLabel}" title="${closeLabel}">✕</button>
      </div>
    </div>

    ${ghHtml}

    <div class="wt-block">
      <strong>${escapeHtml(tr('walkthrough.whatItDoes', 'What it does'))}</strong>
      <p class="item-desc">${escapeHtml(wt.summary)}</p>
    </div>

    <div class="wt-block">
      <strong>${escapeHtml(tr('walkthrough.whenToUse', 'When to use it'))}</strong>
      <ul class="wt-list">
        ${wt.whenToUse.map((line) => `<li>${escapeHtml(line)}</li>`).join('')}
      </ul>
    </div>

    <div class="wt-block">
      <strong>${escapeHtml(tr('walkthrough.stepsTitle', 'What happens step-by-step'))}</strong>
      <ul class="wt-list">
        ${wt.stepsPreview.map((line) => `<li>${escapeHtml(line)}</li>`).join('')}
      </ul>
    </div>

    <div class="wt-block">
      <strong>${escapeHtml(tr('walkthrough.promptsTitle', 'Try saying this in Antigravity chat (click Copy)'))}</strong>
      <div class="prompts-list">
        ${wt.examplePrompts
          .map(
            (prompt, idx) => `
          <div class="prompt-row">
            <code>${escapeHtml(prompt)}</code>
            <button class="secondary-btn copy-prompt-btn" data-idx="${idx}" type="button">${escapeHtml(tr('common.copy', 'Copy'))}</button>
          </div>`
          )
          .join('')}
      </div>
    </div>
  `;

  drawerEl.querySelector('#wtCloseBtn').addEventListener('click', () => {
    drawerEl.classList.add('hidden');
  });

  drawerEl.querySelector('#wtAskAiBtn')?.addEventListener('click', () => {
    if (!askAiPopoverEl) return;
    openAskAiPopover({
      popoverEl: askAiPopoverEl,
      item: {
        name: wt.name,
        kindLabel: item.subtitle || tr('common.skill', 'Skill'),
        description: wt.summary,
        autoInfo: item.autoInfo || '',
        github: item.github,
        slashCommands: item.slashCommands || [],
        skills: item.skills || [],
      },
      onToast,
    });
  });

  drawerEl.querySelector('#wtMarkLearnedBtn').addEventListener('click', async () => {
    const nextLearned = !item.isLearned;
    const r = await fetch('/api/learned', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ key: item.learnKey, learned: nextLearned }),
    });
    if (r.ok) {
      item.isLearned = nextLearned;
      onToast(
        nextLearned
          ? tr('walkthrough.toastMarkedLearned', 'Marked as learned!')
          : tr('walkthrough.toastRemovedLearned', 'Removed from learned list.')
      );
      await openWalkthroughDrawer({ drawerEl, askAiPopoverEl, item, projectDir, onLearnedChange, onToast });
      onLearnedChange();
    }
  });

  drawerEl.querySelectorAll('.copy-prompt-btn').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const promptText = wt.examplePrompts[Number(btn.dataset.idx)] || '';
      const copied = await copyTextSafely(promptText);
      onToast(
        copied
          ? tr('walkthrough.toastCopiedPrompt', 'Copied prompt! Paste it into Antigravity chat.')
          : tr('askAi.selectCopyFallback', 'Select and copy the prompt text directly.')
      );
    });
  });

  drawerEl.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}
