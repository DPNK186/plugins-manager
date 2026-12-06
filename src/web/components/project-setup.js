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

function renderVisibilityBadges(entry, isProtected) {
  if (isProtected) {
    const tone =
      entry.name.startsWith('.env') && entry.projectPresent
        ? 'badge-warn'
        : entry.present
          ? 'badge-on'
          : 'badge-off';
    return `<span class="badge ${tone}">${escapeHtml(entry.statusLabel || (entry.present ? tr('common.active', 'Active') : tr('common.optional', 'Optional')))}</span>`;
  }
  const badges = [];
  if (entry.supportsGlobal) {
    badges.push(
      `<span class="badge ${entry.globalPresent ? 'badge-on' : 'badge-off'}">${escapeHtml(entry.globalPresent ? tr('projectSetup.visGlobalPresent', 'Global: Present') : tr('projectSetup.visGlobalNone', 'Global: None'))}</span>`
    );
  }
  if (entry.supportsProject) {
    badges.push(
      `<span class="badge ${entry.projectPresent ? 'badge-on' : 'badge-off'}">${escapeHtml(entry.projectPresent ? tr('projectSetup.visProjectPresent', 'Project: Present') : tr('projectSetup.visProjectNone', 'Project: None'))}</span>`
    );
  }
  if (badges.length === 0) {
    badges.push(`<span class="badge badge-off">${escapeHtml(entry.statusLabel || tr('projectSetup.visAuto', 'Auto'))}</span>`);
  }
  return badges.join('');
}

function renderVisibilityColumn(entries, isProtected) {
  return entries
    .map(
      (entry) => `
      <div class="hog-row visibility-row">
        <div class="visibility-row-top">
          <div class="hog-info">
            <strong>${escapeHtml(entry.name)}</strong>
            <span class="visibility-location">${escapeHtml(entry.location)}</span>
          </div>
          <div class="badge-row">${renderVisibilityBadges(entry, isProtected)}</div>
        </div>
        <p class="helper-text" style="margin:0;">${escapeHtml(entry.why)}</p>
      </div>`
    )
    .join('');
}

const DEFAULT_SETUP_DOMAINS = [
  { id: 'coding', label: 'Coding / Software', shortLabel: 'Coding', labelKey: 'smartSetup.typeCoding', shortKey: 'smartSetup.typeCodingShort' },
  { id: 'career', label: 'Career / Resume / Job Search', shortLabel: 'Career', labelKey: 'smartSetup.typeCareer', shortKey: 'smartSetup.typeCareerShort' },
  { id: 'marketing', label: 'Marketing / SEO / Content', shortLabel: 'Marketing', labelKey: 'smartSetup.typeMarketing', shortKey: 'smartSetup.typeMarketingShort' },
  { id: 'ops', label: 'Operations / Business / Data', shortLabel: 'Ops', labelKey: 'smartSetup.typeOps', shortKey: 'smartSetup.typeOpsShort' },
  { id: 'general', label: 'General / Writing', shortLabel: 'General', labelKey: 'smartSetup.typeGeneral', shortKey: 'smartSetup.typeGeneralShort' },
];

const SETUP_DOMAIN_META = Object.fromEntries(DEFAULT_SETUP_DOMAINS.map((d) => [d.id, d]));

function renderTemplateCardHtml(tpl) {
  return `
    <div class="item-card">
      <div class="item-top">
        <div class="item-title">${escapeHtml(tpl.name)}</div>
        <span class="badge ${tpl.exists ? 'badge-on' : 'badge-warn'}">${escapeHtml(tpl.exists ? tr('projectSetup.present', 'Present') : tr('common.recommended', 'Recommended'))}</span>
      </div>
      <div class="card-actions">
        <span class="badge badge-accent">${escapeHtml(tpl.category)}</span>
      </div>
      ${tpl.bestFor ? `<p class="template-best-for"><strong>${escapeHtml(tr('projectSetup.bestFor', 'Best for:'))}</strong> ${escapeHtml(tpl.bestFor)}</p>` : ''}
      <p class="item-desc">${escapeHtml(tpl.whyImportant)}</p>
      <div class="card-footer">
        <button class="secondary-btn apply-template-btn" type="button" data-tpl-id="${escapeHtml(tpl.id)}" data-exists="${tpl.exists}">
          ${escapeHtml(tpl.exists ? tr('projectSetup.resetToStarter', 'Reset to Starter (.bak backup)') : tr('projectSetup.createStarterFile', 'Create Starter File'))}
        </button>
      </div>
    </div>
  `;
}

/**
 * Renders the Pro Project Setup Hub:
 * 1) Lean Starter Pack
 * 2) Large .md Splitter & Context Diet
 * 3) Antigravity File Access & Safety Map
 * 4) Smart .md File Recommender & Creator + "Copy 'Ask AI' Setup Prompt"
 */
export async function renderProjectSetupHub({
  containerEl,
  askAiPopoverEl = null,
  projectDir,
  collapsedCards = {},
  onCardToggle = null,
  onCreated,
  onProjectTypeChange = null,
  onToast,
}) {
  if (!containerEl.innerHTML.trim()) {
    containerEl.innerHTML = `<div class="helper-text">${escapeHtml(tr('projectSetup.loading', 'Inspecting recommended project files...'))}</div>`;
  }
  let data;
  try {
    const res = await fetch(`/api/project-setup?projectDir=${encodeURIComponent(projectDir)}`);
    data = await res.json();
    if (!res.ok) {
      containerEl.innerHTML = `<div class="warning-box">${escapeHtml(data?.error || tr('projectSetup.errInspect', 'Could not inspect project files.'))}</div>`;
      return;
    }
  } catch {
    containerEl.innerHTML =
      `<div class="warning-box">${escapeHtml(tr('projectSetup.errNetwork', 'Could not reach the local server to inspect project files. Click Refresh to try again.'))}</div>`;
    return;
  }

  const canRead = Array.isArray(data.visibilityMap?.canRead) ? data.visibilityMap.canRead : [];
  const cannotTouch = Array.isArray(data.visibilityMap?.cannotTouch) ? data.visibilityMap.cannotTouch : [];
  const leanPack = Array.isArray(data.leanStarterPack) ? data.leanStarterPack : [];
  const denyRules = Array.isArray(data.recommendedDenyRules) ? data.recommendedDenyRules : [];
  const oversizedDocs = Array.isArray(data.oversizedDocs) ? data.oversizedDocs : [];
  const otherAgentTemplates = Array.isArray(data.otherAgentTemplates) ? data.otherAgentTemplates : [];
  const leanReadyCount = leanPack.filter((i) => i.exists).length;

  const projectTypes =
    Array.isArray(data.availableProjectTypes) && data.availableProjectTypes.length > 0
      ? data.availableProjectTypes
      : DEFAULT_SETUP_DOMAINS;
  const effectiveType = data.projectType || 'general';
  const detectedType = data.detectedProjectType || effectiveType;
  const detectedMeta = SETUP_DOMAIN_META[detectedType];
  const fallbackDetectedShort =
    projectTypes.find((t) => t.id === detectedType)?.shortLabel || data.detectedProjectTypeLabel || 'General';
  const detectedShort = detectedMeta ? tr(detectedMeta.shortKey, fallbackDetectedShort) : fallbackDetectedShort;
  const isOverridden = Boolean(data.isTypeOverridden);
  const showOtherAgentsDefault = Boolean(containerEl.dataset.showOtherAgents === 'true');

  const scrollY = typeof window !== 'undefined' ? window.scrollY || 0 : 0;
  containerEl.innerHTML = `
    <details id="leanStarterCard" class="card dashboard-card setup-card" data-card-key="leanStarter" ${collapsedCards.leanStarter ? '' : 'open'}>
      <summary class="dashboard-summary">
        <div class="dashboard-summary-main">
          <span class="collapse-caret" aria-hidden="true"></span>
          <div>
            <h2>${escapeHtml(tr('projectSetup.leanTitle', '"Lean From Day 1" Starter Pack'))}</h2>
            <p class="helper-text">${escapeHtml(
              effectiveType === 'coding'
                ? tr('projectSetup.leanDescCoding', 'Scaffolds a lean GEMINI.md (<150 lines), scoped UI & safety rules, and .geminiignore in one click—without overwriting existing files.')
                : tr('projectSetup.leanDescNonCoding', 'Scaffolds a lean GEMINI.md (<150 lines), scoped tone & privacy rules, and .geminiignore in one click—without overwriting existing files.')
            )}</p>
          </div>
        </div>
        <span class="badge ${leanReadyCount === leanPack.length ? 'badge-on' : 'badge-off'}">${escapeHtml(tr('projectSetup.readyBadge', '{ready}/{total} Ready', { ready: leanReadyCount, total: leanPack.length }))}</span>
      </summary>
      <div class="dashboard-card-body setup-card">
        <div class="card-actions" style="justify-content: flex-end;">
          <button id="scaffoldLeanPackBtn" class="primary-btn" type="button">${escapeHtml(tr('projectSetup.scaffoldBtn', 'Scaffold Lean Starter Pack'))}</button>
        </div>
        <div class="lean-pack-grid">
        ${leanPack
          .map(
            (item) => `
          <div class="hog-row">
            <div class="hog-info">
              <strong>${escapeHtml(item.relativePath)}</strong>
              <span>${escapeHtml(
                item.trigger === 'glob' && item.globs
                  ? tr('projectSetup.globScoped', 'Glob-scoped ({globs})', { globs: item.globs })
                  : item.relativePath === 'GEMINI.md'
                    ? tr('projectSetup.leanBriefDesc', 'Lean brief (<150 lines, plain Markdown)')
                    : item.description
                      ? item.description
                      : tr('projectSetup.ignoreDefaultDesc', 'Hides node_modules, backups, lockfiles & temp folders')
              )}</span>
            </div>
            <span class="badge ${item.exists ? 'badge-on' : 'badge-off'}">${escapeHtml(item.exists ? tr('projectSetup.present', 'Present') : tr('projectSetup.missing', 'Missing'))}</span>
          </div>`
          )
          .join('')}
        </div>
        <details class="budget-details">
          <summary>${escapeHtml(tr('projectSetup.denyRulesSummary', 'Recommended Antigravity Deny Rules ({denyCount} safety guards • {ready}/{total} starter files present)', { denyCount: denyRules.length, ready: leanReadyCount, total: leanPack.length }))}</summary>
          <ul class="academy-list deny-rules-list">
            ${denyRules
              .map((r) => `<li><code>${escapeHtml(r.pattern)}</code> &mdash; ${escapeHtml(r.why)}</li>`)
              .join('')}
          </ul>
        </details>
      </div>
    </details>

    <details id="oversizedDocsCard" class="card dashboard-card setup-card" data-card-key="oversizedDocs" ${collapsedCards.oversizedDocs ? '' : 'open'}>
      <summary class="dashboard-summary">
        <div class="dashboard-summary-main">
          <span class="collapse-caret" aria-hidden="true"></span>
          <div>
            <h2>${escapeHtml(tr('projectSetup.splitterTitle', 'Large .md Splitter & Context Diet'))}</h2>
            <p class="helper-text">${escapeHtml(tr('projectSetup.splitterDesc', 'Flags Markdown docs over 150 lines or threatening your 20,000-token budget, plus a 1-click audit prompt for existing projects.'))}</p>
          </div>
        </div>
        <span class="badge ${oversizedDocs.length > 0 ? 'badge-warn' : 'badge-on'}">
          ${escapeHtml(
            oversizedDocs.length > 0
              ? tr('projectSetup.oversizedCount', '{count} Oversized', { count: oversizedDocs.length })
              : tr('projectSetup.allDocsLean', 'All Docs Lean')
          )}
        </span>
      </summary>
      <div class="dashboard-card-body setup-card">
      ${
        oversizedDocs.length === 0
          ? `<div class="empty-state"><strong>${escapeHtml(tr('projectSetup.allDocsLeanTitle', 'All inspected Markdown files are lean!'))}</strong>${escapeHtml(tr('projectSetup.allDocsLeanBody', 'None exceed 150 lines or threaten your 20,000-token budget.'))}</div>`
          : `<div class="hog-list">
              ${oversizedDocs
                .map(
                  (doc, idx) => `
                <div class="hog-row oversized-doc-row">
                  <div class="hog-info">
                    <strong>${escapeHtml(doc.relativePath)}</strong>
                    <span>${escapeHtml(doc.reason)}</span>
                  </div>
                  <button class="secondary-btn copy-split-doc-btn" type="button" data-doc-idx="${idx}">${escapeHtml(tr('projectSetup.copySplitPrompt', 'Copy Split Prompt'))}</button>
                </div>`
                )
                .join('')}
            </div>`
      }
      <div class="playbook-box">
        <div class="section-header" style="margin-bottom:4px;">
          <div>
            <strong>${escapeHtml(tr('projectSetup.trimTitle', 'Trim Existing Project (Context Diet Audit)'))}</strong>
            <p class="helper-text" style="margin:2px 0 0;">${escapeHtml(tr('projectSetup.trimDesc', 'Pre-filled with your heavy .md files, always_on rules, and unignored junk folders.'))}</p>
          </div>
          <button id="copyTrimProjectPromptBtn" class="primary-btn" type="button">${escapeHtml(tr('projectSetup.copyTrimBtn', 'Copy Trim Project Prompt'))}</button>
        </div>
      </div>
      </div>
    </details>

    <details class="card dashboard-card setup-card" data-card-key="safetyMap" ${collapsedCards.safetyMap ? '' : 'open'}>
      <summary class="dashboard-summary">
        <div class="dashboard-summary-main">
          <span class="collapse-caret" aria-hidden="true"></span>
          <div>
            <h2>${escapeHtml(tr('projectSetup.safetyMapTitle', 'Antigravity File Access & Safety Map'))}</h2>
            <p class="helper-text">${escapeHtml(tr('projectSetup.safetyMapDesc', 'See which setup files Antigravity reads automatically vs. which sensitive or noisy files stay shielded.'))}</p>
          </div>
        </div>
        <span class="badge badge-off">${escapeHtml(tr('projectSetup.visibleCount', '{count} Visible', { count: canRead.length }))}</span>
      </summary>
      <div class="dashboard-card-body setup-card">
      <div class="visibility-map-grid">
        <div class="visibility-col">
          <div class="visibility-col-head">
            <span class="badge badge-on">${escapeHtml(tr('projectSetup.canReadBadge', 'Can Read'))}</span>
            <strong>${escapeHtml(tr('projectSetup.canReadTitle', 'What Antigravity Can Read'))}</strong>
          </div>
          <div class="hog-list">${renderVisibilityColumn(canRead, false)}</div>
        </div>
        <div class="visibility-col">
          <div class="visibility-col-head">
            <span class="badge badge-warn">${escapeHtml(tr('projectSetup.protectedBadge', 'Protected'))}</span>
            <strong>${escapeHtml(tr('projectSetup.protectedTitle', 'Protected / Ignored Files'))}</strong>
          </div>
          <div class="hog-list">${renderVisibilityColumn(cannotTouch, true)}</div>
        </div>
      </div>
      </div>
    </details>

    <details class="card dashboard-card setup-card" data-card-key="mdRecommender" ${collapsedCards.mdRecommender ? '' : 'open'}>
      <summary class="dashboard-summary">
        <div class="dashboard-summary-main">
          <span class="collapse-caret" aria-hidden="true"></span>
          <div>
            <h2>${escapeHtml(tr('projectSetup.recommenderTitle', 'Smart .md File Recommender & Creator'))}</h2>
            <p class="helper-text">${escapeHtml(tr('projectSetup.recommenderDesc', 'Tailored templates for your workspace domain — create Antigravity starter files safely with automatic backups.'))}</p>
          </div>
        </div>
        <span class="badge badge-off">${escapeHtml(tr('projectSetup.templatesCount', '{count} Templates', { count: data.recommendations.length }))}</span>
      </summary>
      <div class="dashboard-card-body setup-card">
      <div class="project-type-bar">
        <div class="project-type-meta">
          <span class="filter-label">${escapeHtml(tr('smartSetup.projectTypeLabel', 'Project Type'))}</span>
          <span class="helper-text" style="margin:0;">${escapeHtml(tr('smartSetup.autoDetectedPrefix', 'Auto-detected:'))} <strong>${escapeHtml(detectedShort)}</strong>${isOverridden ? escapeHtml(tr('smartSetup.overriddenSuffix', ' (overridden)')) : ''}</span>
        </div>
        <div class="filter-pills project-type-pills" role="group" aria-label="${escapeHtml(tr('projectSetup.domainAria', 'Select project domain for templates'))}">
          <button class="filter-pill setup-project-type-pill ${!isOverridden ? 'active' : ''}" type="button" data-project-type="auto" data-tooltip="${escapeHtml(tr('smartSetup.autoTooltip', 'Use automatic folder detection ({label}).', { label: detectedShort }))}">${escapeHtml(tr('smartSetup.autoBtn', 'Auto'))}</button>
          ${projectTypes
            .map((t) => {
              const meta = SETUP_DOMAIN_META[t.id];
              const fullLabel = meta ? tr(meta.labelKey, t.label || meta.label) : (t.label || t.id);
              const shortLabel = meta ? tr(meta.shortKey, t.shortLabel || meta.shortLabel) : (t.shortLabel || t.label || t.id);
              return `<button class="filter-pill setup-project-type-pill ${isOverridden && effectiveType === t.id ? 'active' : ''}" type="button" data-project-type="${escapeHtml(t.id)}" title="${escapeHtml(fullLabel)}">${escapeHtml(shortLabel)}</button>`;
            })
            .join('')}
        </div>
      </div>
      ${
        data.askAiSetupPrompt
          ? `<div class="card-actions" style="justify-content: flex-end;">
               <button id="copyAskAiSetupBtn" class="primary-btn" type="button" data-tooltip="${escapeHtml(tr('projectSetup.copyAskAiSetupTip', 'Copy a plain-English workspace summary to paste into Gemini, ChatGPT, or Claude for setup recommendations.'))}">${escapeHtml(tr('projectSetup.copyAskAiSetup', "Copy 'Ask AI' Setup Prompt"))}</button>
             </div>`
          : ''
      }
      <div class="cards-grid">
        ${data.recommendations.map((tpl) => renderTemplateCardHtml(tpl)).join('')}
      </div>
      ${
        otherAgentTemplates.length > 0
          ? `<div class="other-agent-templates-wrap">
               <button id="toggleOtherAgentTemplatesBtn" class="secondary-btn mini-btn" type="button" aria-expanded="${showOtherAgentsDefault ? 'true' : 'false'}">
                 ${escapeHtml(showOtherAgentsDefault
                   ? tr('projectSetup.hideOtherAgents', 'Hide templates for other AI agents')
                   : tr('projectSetup.showOtherAgents', 'Show templates for other AI agents ({count})', { count: otherAgentTemplates.length }))}
               </button>
               <div id="otherAgentTemplatesGrid" class="cards-grid ${showOtherAgentsDefault ? '' : 'hidden'}" style="margin-top:10px;">
                 ${otherAgentTemplates.map((tpl) => renderTemplateCardHtml(tpl)).join('')}
               </div>
             </div>`
          : ''
      }
      </div>
    </details>
  `;

  if (typeof window !== 'undefined' && typeof window.scrollTo === 'function' && scrollY > 0) {
    window.scrollTo(0, scrollY);
  }

  containerEl.querySelectorAll('details.dashboard-card[data-card-key]').forEach((detailsEl) => {
    detailsEl.addEventListener('toggle', () => {
      const key = detailsEl.dataset.cardKey;
      if (key) onCardToggle?.(key, !detailsEl.open);
    });
  });

  containerEl.querySelectorAll('.setup-project-type-pill').forEach((pill) => {
    pill.addEventListener('click', async () => {
      const nextType = pill.dataset.projectType || 'auto';
      pill.disabled = true;
      try {
        const prefVal = nextType === 'auto' ? null : nextType;
        const prefRes = await fetch('/api/preferences', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ projectTypeByProject: { [projectDir]: prefVal } }),
        });
        if (!prefRes.ok) throw new Error(tr('projectSetup.errSaveType', 'Could not save project type.'));
        await onProjectTypeChange?.(nextType);
        await renderProjectSetupHub({
          containerEl,
          askAiPopoverEl,
          projectDir,
          collapsedCards,
          onCardToggle,
          onCreated,
          onProjectTypeChange,
          onToast,
        });
        const nextMeta = SETUP_DOMAIN_META[nextType];
        const label = nextType === 'auto'
          ? `${tr('smartSetup.autoBtn', 'Auto')} (${detectedShort})`
          : nextMeta
            ? tr(nextMeta.shortKey, projectTypes.find((t) => t.id === nextType)?.shortLabel || nextType)
            : (projectTypes.find((t) => t.id === nextType)?.shortLabel || nextType);
        onToast?.(tr('projectSetup.toastTypeUpdated', 'Workspace templates updated for {label}.', { label }));
      } catch (err) {
        onToast?.(err?.message || tr('smartSetup.errUpdateProjectType', 'Could not update project type.'));
      } finally {
        pill.disabled = false;
      }
    });
  });

  const toggleOtherBtn = containerEl.querySelector('#toggleOtherAgentTemplatesBtn');
  const otherGrid = containerEl.querySelector('#otherAgentTemplatesGrid');
  toggleOtherBtn?.addEventListener('click', () => {
    const nextOpen = otherGrid?.classList.contains('hidden');
    containerEl.dataset.showOtherAgents = nextOpen ? 'true' : 'false';
    otherGrid?.classList.toggle('hidden', !nextOpen);
    toggleOtherBtn.setAttribute('aria-expanded', nextOpen ? 'true' : 'false');
    toggleOtherBtn.textContent = nextOpen
      ? tr('projectSetup.hideOtherAgents', 'Hide templates for other AI agents')
      : tr('projectSetup.showOtherAgents', 'Show templates for other AI agents ({count})', { count: otherAgentTemplates.length });
  });

  containerEl.querySelector('#scaffoldLeanPackBtn')?.addEventListener('click', async (e) => {
    const btn = e.currentTarget;
    btn.disabled = true;
    btn.textContent = tr('projectSetup.scaffoldingBtn', 'Scaffolding...');
    try {
      const r = await fetch('/api/project-setup/lean-pack', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ projectDir, overwriteExisting: false, projectType: effectiveType }),
      });
      const out = await r.json();
      if (!r.ok) throw new Error(out.error || tr('projectSetup.errScaffold', 'Could not scaffold starter pack.'));
      if (out.created.length > 0) {
        onToast(
          out.skipped.length
            ? tr('projectSetup.toastScaffoldCreatedWithSkip', 'Created {created} lean starter file(s) ({skipped} existing kept)!', { created: out.created.length, skipped: out.skipped.length })
            : tr('projectSetup.toastScaffoldCreated', 'Created {created} lean starter file(s)!', { created: out.created.length })
        );
      } else {
        onToast(tr('projectSetup.toastScaffoldAllPresent', 'All {total} Lean Starter Pack files are already present (existing files untouched).', { total: leanPack.length }));
      }
      onCreated();
    } catch (err) {
      onToast(err.message);
    } finally {
      btn.disabled = false;
      btn.textContent = tr('projectSetup.scaffoldBtn', 'Scaffold Lean Starter Pack');
    }
  });

  const openCopyPrompt = async (title, subtitle, promptText, copyToast) => {
    let box = null;
    if (askAiPopoverEl) {
      box = openPromptPopover({
        popoverEl: askAiPopoverEl,
        title,
        subtitle,
        promptText,
        copyToast,
        rows: 10,
        onToast,
      });
    }
    const copied = await copyTextSafely(promptText, box);
    onToast(copied ? copyToast : tr('quickApply.promptOpenedFallback', 'Prompt opened above—select and copy it directly.'));
  };

  containerEl.querySelectorAll('.copy-split-doc-btn').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const doc = oversizedDocs[Number(btn.dataset.docIdx)];
      if (!doc?.splitPrompt) return;
      await openCopyPrompt(
        tr('projectSetup.splitPromptTitle', 'Split {path} Into Modular Rules', { path: doc.relativePath }),
        tr('projectSetup.splitPromptSubtitle', 'Paste into Antigravity chat to split this oversized file into scoped .agents/rules/*.md files.'),
        doc.splitPrompt,
        tr('projectSetup.splitPromptToast', 'Copied split prompt for {path}!', { path: doc.relativePath })
      );
    });
  });

  containerEl.querySelector('#copyTrimProjectPromptBtn')?.addEventListener('click', async () => {
    if (!data.trimProjectPrompt) return;
    await openCopyPrompt(
      tr('projectSetup.trimPromptTitle', 'Trim Existing Project — Context Diet Prompt'),
      tr('projectSetup.trimPromptSubtitle', 'Paste into Antigravity chat to audit always_on rules, heavy docs, and .geminiignore.'),
      data.trimProjectPrompt,
      tr('projectSetup.trimPromptToast', 'Copied Trim Project prompt! Paste it into Antigravity chat.')
    );
  });

  containerEl.querySelector('#copyAskAiSetupBtn')?.addEventListener('click', async () => {
    const promptText = data.askAiSetupPrompt || '';
    if (!promptText) return;
    let box = null;
    const toastMsg = tr('projectSetup.askAiSetupToast', 'Copied setup prompt! Paste it into Gemini, ChatGPT, or Claude.');
    if (askAiPopoverEl) {
      box = openPromptPopover({
        popoverEl: askAiPopoverEl,
        title: tr('projectSetup.askAiSetupTitle', 'Ask Architect — Project Setup Prompt'),
        subtitle: tr('projectSetup.askAiSetupSubtitle', 'No API key needed. Paste this workspace summary into Gemini, ChatGPT, or Claude to get tailored .md and .ignore advice.'),
        promptText,
        copyToast: toastMsg,
        rows: 10,
        onToast,
      });
    }
    const copied = await copyTextSafely(promptText, box);
    onToast(
      copied
        ? toastMsg
        : tr('quickApply.promptOpenedFallback', 'Prompt opened above—select and copy it directly.')
    );
  });

  containerEl.querySelectorAll('.apply-template-btn').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const templateId = btn.dataset.tplId;
      btn.disabled = true;
      try {
        const r = await fetch('/api/project-setup/apply', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ projectDir, templateId, projectType: effectiveType }),
        });
        const out = await r.json();
        if (!r.ok) {
          onToast(out.error || tr('projectSetup.errCreateTemplate', 'Could not create starter file.'));
          return;
        }
        onToast(
          out.backupPath
            ? tr('projectSetup.toastTemplateUpdated', 'Updated starter file (old copy backed up).')
            : tr('projectSetup.toastTemplateCreated', 'Created starter file!')
        );
        onCreated();
      } catch (err) {
        onToast(err?.message || tr('projectSetup.errCreateTemplate', 'Could not create starter file.'));
      } finally {
        btn.disabled = false;
      }
    });
  });
}
