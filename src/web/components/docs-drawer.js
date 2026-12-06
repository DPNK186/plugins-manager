import { tr } from './i18n.js';
import { copyTextSafely } from './skill-drawer.js';

const boundDrawers = new WeakSet();
const lastDrawerState = new WeakMap();

function escapeHtml(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function formatInlineStyles(escapedText) {
  return escapedText
    .replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>')
    .replace(/(^|[^*])\*([^*\n]+)\*(?!\*)/g, '$1<em>$2</em>');
}

function renderInlineMarkdown(rawText) {
  const source = String(rawText ?? '');
  const tokenRe = /`([^`]+)`|\[([^\]]+)\]\(([^)]+)\)/g;
  let out = '';
  let lastIndex = 0;
  let match;

  while ((match = tokenRe.exec(source)) !== null) {
    if (match.index > lastIndex) {
      out += formatInlineStyles(escapeHtml(source.slice(lastIndex, match.index)));
    }
    if (match[1] !== undefined) {
      out += `<code>${escapeHtml(match[1])}</code>`;
    } else {
      const label = match[2];
      const href = String(match[3] || '').trim();
      if (/^https:\/\/[^\s<>"]+$/i.test(href)) {
        out += `<a href="${escapeHtml(href)}" target="_blank" rel="noopener noreferrer">${formatInlineStyles(escapeHtml(label))}</a>`;
      } else {
        out += formatInlineStyles(escapeHtml(label));
      }
    }
    lastIndex = tokenRe.lastIndex;
  }

  if (lastIndex < source.length) {
    out += formatInlineStyles(escapeHtml(source.slice(lastIndex)));
  }
  return out;
}

/**
 * Safely converts Markdown (headings, lists, fenced code, inline code, and https:// links) to XSS-safe HTML.
 */
export function renderSafeMarkdown(markdown) {
  const withoutFm = String(markdown ?? '').replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n?/, '');
  const lines = withoutFm.split(/\r?\n/);
  const blocks = [];
  let paraLines = [];
  let listType = null;
  let listItems = [];
  let inCode = false;
  let codeLang = '';
  let codeLines = [];

  const flushPara = () => {
    if (paraLines.length === 0) return;
    blocks.push(`<p>${renderInlineMarkdown(paraLines.join(' '))}</p>`);
    paraLines = [];
  };

  const flushList = () => {
    if (!listType || listItems.length === 0) {
      listType = null;
      listItems = [];
      return;
    }
    blocks.push(`<${listType}>${listItems.map((item) => `<li>${renderInlineMarkdown(item)}</li>`).join('')}</${listType}>`);
    listType = null;
    listItems = [];
  };

  for (const rawLine of lines) {
    const trimmed = rawLine.trim();

    if (inCode) {
      if (trimmed.startsWith('```')) {
        const langClass = codeLang ? ` class="language-${escapeHtml(codeLang)}"` : '';
        blocks.push(`<pre class="docs-code-block"><code${langClass}>${escapeHtml(codeLines.join('\n'))}</code></pre>`);
        inCode = false;
        codeLang = '';
        codeLines = [];
      } else {
        codeLines.push(rawLine);
      }
      continue;
    }

    if (trimmed.startsWith('```')) {
      flushPara();
      flushList();
      inCode = true;
      codeLang = trimmed.slice(3).trim().replace(/[^a-zA-Z0-9_-]/g, '');
      codeLines = [];
      continue;
    }

    if (!trimmed) {
      flushPara();
      flushList();
      continue;
    }

    const headingMatch = trimmed.match(/^(#{1,4})\s+(.+)$/);
    if (headingMatch) {
      flushPara();
      flushList();
      const level = headingMatch[1].length;
      blocks.push(`<h${level}>${renderInlineMarkdown(headingMatch[2])}</h${level}>`);
      continue;
    }

    const ulMatch = trimmed.match(/^[-*+]\s+(.+)$/);
    if (ulMatch) {
      flushPara();
      if (listType && listType !== 'ul') flushList();
      listType = 'ul';
      listItems.push(ulMatch[1]);
      continue;
    }

    const olMatch = trimmed.match(/^\d+\.\s+(.+)$/);
    if (olMatch) {
      flushPara();
      if (listType && listType !== 'ol') flushList();
      listType = 'ol';
      listItems.push(olMatch[1]);
      continue;
    }

    flushList();
    paraLines.push(trimmed);
  }

  if (inCode) {
    blocks.push(`<pre class="docs-code-block"><code>${escapeHtml(codeLines.join('\n'))}</code></pre>`);
  }
  flushPara();
  flushList();

  return blocks.join('\n');
}

function closeDocsDrawer(drawerEl) {
  drawerEl.classList.add('hidden');
  drawerEl.setAttribute('aria-hidden', 'true');
}

function ensureDrawerCloseBindings(drawerEl) {
  if (boundDrawers.has(drawerEl)) return;
  boundDrawers.add(drawerEl);

  drawerEl.addEventListener('click', (e) => {
    if (e.target === drawerEl) closeDocsDrawer(drawerEl);
  });

  if (typeof document !== 'undefined') {
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && !drawerEl.classList.contains('hidden')) {
        closeDocsDrawer(drawerEl);
      }
    });
  }
}

function renderDocsDrawerContent(drawerEl, state) {
  const { data, resolvedPath, title, githubUrl, onOpenWalkthrough, onToast } = state;
  const closeLabel = escapeHtml(tr('common.close', 'Close'));
  drawerEl.innerHTML = `
    <div class="slideover-panel card" role="dialog" aria-modal="true" aria-labelledby="docsDrawerTitle">
      <div class="section-header">
        <div style="min-width:0;">
          <h2 id="docsDrawerTitle">${escapeHtml(title || data.name || tr('docs.defaultTitle', 'Documentation'))}</h2>
          <p class="helper-text"><code>${escapeHtml(resolvedPath)}</code></p>
        </div>
        <div class="card-actions">
          <button id="docsCopyPathBtn" class="secondary-btn mini-btn" type="button">${escapeHtml(tr('docs.copyPath', 'Copy Path'))}</button>
          ${
            typeof onOpenWalkthrough === 'function'
              ? `<button id="docsOpenWalkthroughBtn" class="secondary-btn mini-btn" type="button">${escapeHtml(tr('docs.openWalkthrough', 'Open Walkthrough'))}</button>`
              : ''
          }
          ${
            githubUrl
              ? `<a class="secondary-btn mini-btn repo-btn-link" href="${escapeHtml(githubUrl)}" target="_blank" rel="noopener noreferrer">${escapeHtml(tr('docs.openOnGithub', 'Open on GitHub'))}</a>`
              : ''
          }
          <button id="docsCloseBtn" class="modal-close-btn" type="button" aria-label="${closeLabel}" title="${closeLabel}">✕</button>
        </div>
      </div>
      <div class="docs-markdown-body">
        ${renderSafeMarkdown(data.content || '') || `<div class="empty-note-muted">${escapeHtml(tr('docs.emptyFile', 'This documentation file is empty.'))}</div>`}
      </div>
    </div>
  `;

  drawerEl.querySelector('#docsCloseBtn')?.addEventListener('click', () => closeDocsDrawer(drawerEl));
  drawerEl.querySelector('#docsCopyPathBtn')?.addEventListener('click', async () => {
    const copied = await copyTextSafely(resolvedPath);
    onToast(copied ? tr('docs.toastCopiedPath', 'Copied file path.') : tr('docs.toastCopyPathFailed', 'Could not copy path automatically.'));
  });
  drawerEl.querySelector('#docsOpenWalkthroughBtn')?.addEventListener('click', () => {
    closeDocsDrawer(drawerEl);
    onOpenWalkthrough();
  });
}

/**
 * Re-renders an open Docs / README slide-over drawer when language changes.
 */
export function rerenderDocsDrawerIfOpen(drawerEl) {
  if (!drawerEl || drawerEl.classList.contains('hidden')) return;
  const st = lastDrawerState.get(drawerEl);
  if (st) renderDocsDrawerContent(drawerEl, st);
}

/**
 * Opens the in-app Docs / README slide-over drawer for a local SKILL.md or README.md file.
 */
export async function openDocsDrawer({
  drawerEl,
  docPath,
  title,
  githubUrl = '',
  projectDir = '',
  onOpenWalkthrough = null,
  onToast = () => {},
}) {
  if (!drawerEl || !docPath) return;
  ensureDrawerCloseBindings(drawerEl);

  drawerEl.classList.remove('hidden');
  drawerEl.setAttribute('aria-hidden', 'false');
  drawerEl.innerHTML = `
    <div class="slideover-panel card" role="dialog" aria-modal="true" aria-label="${escapeHtml(tr('docs.previewAria', 'Documentation preview'))}">
      <div class="helper-text">${escapeHtml(tr('docs.loading', 'Loading docs for {title}...', { title: title || tr('docs.itemFallback', 'item') }))}</div>
    </div>
  `;

  try {
    const r = await fetch(`/api/readme?path=${encodeURIComponent(docPath)}&projectDir=${encodeURIComponent(projectDir)}`);
    const data = await r.json();
    if (!r.ok) throw new Error(data.error || tr('docs.errLoad', 'Could not load documentation.'));

    const resolvedPath = data.path || docPath;
    const state = { data, resolvedPath, title, githubUrl, onOpenWalkthrough, onToast };
    lastDrawerState.set(drawerEl, state);
    renderDocsDrawerContent(drawerEl, state);
  } catch (err) {
    closeDocsDrawer(drawerEl);
    onToast(err.message);
  }
}
