import { tr, getCurrentLocale } from './i18n.js';

function escapeHtml(value) {
  return String(value ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function getRuleStarters() {
  const isVi = getCurrentLocale() === 'vi';
  return [
    {
      label: tr('ruleEditor.starterNoviceLabel', 'Novice-Friendly Tone Rule'),
      kind: 'rule',
      trigger: 'always_on',
      description: tr('ruleEditor.starterNoviceDesc', 'Always explain changes in plain English without jargon.'),
      body: isVi
        ? '# Phong cách giải thích\n\n- Giải thích các thay đổi bằng ngôn ngữ đơn giản, dễ hiểu.\n- Nêu rõ những tệp đã tạo mới hoặc chỉnh sửa.\n'
        : '# Communication Style\n\n- Explain what changed in simple, everyday English.\n- Point out any file you created or modified.\n',
    },
    {
      label: tr('ruleEditor.starterSafetyLabel', 'Safety & Backups Rule'),
      kind: 'rule',
      trigger: 'always_on',
      description: tr('ruleEditor.starterSafetyDesc', 'Back up files before editing and never permanently delete.'),
      body: isVi
        ? '# Nguyên tắc an toàn\n\n- Luôn tạo bản sao lưu trước khi ghi đè tệp cấu hình.\n- Chuyển tệp không dùng vào Thùng rác thay vì xóa vĩnh viễn.\n'
        : '# Safety Guardrails\n\n- Save a backup before overwriting existing config files.\n- Move unwanted files to Trash instead of deleting forever.\n',
    },
    {
      label: tr('ruleEditor.starterCodingLabel', 'Coding Guidelines (When Needed)'),
      kind: 'rule',
      trigger: 'model_decision',
      description: tr('ruleEditor.starterCodingDesc', 'Keep functions clean, small, and covered by tests when coding.'),
      body: isVi
        ? '# Tiêu chuẩn viết code\n\n- Giữ mỗi hàm tập trung vào một nhiệm vụ rõ ràng.\n- Viết hoặc cập nhật test mỗi khi thêm tính năng.\n'
        : '# Coding Standards\n\n- Keep helper functions focused on one task.\n- Write or update tests whenever adding features.\n',
    },
  ];
}

/**
 * Renders the Visual Rule Editor for GEMINI.md, AGENTS.md, and rules/*.md.
 */
export function renderRuleEditor({
  containerEl,
  scan,
  projectDir,
  initialRulePath = '',
  collapsed = false,
  onCardToggle = null,
  onSaved,
  onBack,
  onToast,
}) {
  const starters = getRuleStarters();
  const allRules = [
    ...scan.projectRules.map((r) => ({
      ...r,
      label: r.name === 'CLAUDE.md'
        ? tr('ruleEditor.projectClaude', 'Project: CLAUDE.md (Claude Code)')
        : tr('ruleEditor.projectPrefix', 'Project: {name}', { name: r.name }),
    })),
    ...scan.globalRules.map((r) => ({
      ...r,
      label: tr('ruleEditor.globalPrefix', 'Global: {name}', { name: r.name }),
    })),
  ];

  const backLabel = escapeHtml(tr('common.back', 'Back'));
  const backBtnHtml =
    typeof onBack === 'function'
      ? `<button id="ruleBackBtn" class="modal-back-btn" type="button" aria-label="${backLabel}" title="${backLabel}">←</button>`
      : '';
  const fileCountText =
    allRules.length === 1
      ? tr('ruleEditor.fileCountOne', '1 File')
      : tr('ruleEditor.fileCountMany', '{count} Files', { count: allRules.length });

  containerEl.innerHTML = `
    <details class="card dashboard-card editor-card" data-card-key="ruleEditor" ${collapsed ? '' : 'open'}>
      <summary class="dashboard-summary">
        <div class="dashboard-summary-main">
          <span class="collapse-caret" aria-hidden="true"></span>
          <div class="modal-title-row">
            ${backBtnHtml}
            <div>
              <h2>${escapeHtml(tr('ruleEditor.title', 'Visual Rule Editor'))}</h2>
              <p class="helper-text">${escapeHtml(tr('ruleEditor.subtitlePrefix', 'Safely edit rules with automatic'))} <code>.bak</code> ${escapeHtml(tr('ruleEditor.subtitleSuffix', 'backups before saving.'))}</p>
            </div>
          </div>
        </div>
        <span class="badge badge-off">${escapeHtml(fileCountText)}</span>
      </summary>
      <div class="dashboard-card-body editor-card">
        <div class="card-actions" style="justify-content: flex-end;">
          <button id="newRuleBtn" class="secondary-btn" type="button">${escapeHtml(tr('ruleEditor.newRuleBtn', '+ New Rule File'))}</button>
        </div>

      <div class="advisor-ok">
        <span><strong>${escapeHtml(tr('ruleEditor.guideTitle', 'What is this for?'))}</strong> ${escapeHtml(tr('ruleEditor.guideBody', 'Use .agents/rules/*.md for focused topic rules (like coding style or UI rules), and edit GEMINI.md for your project’s overall instructions. Example: create plain-english.md so Antigravity always explains answers simply.'))}</span>
      </div>

      <div class="editor-grid">
        <div>
          <label class="field-label" for="rulePicker">${escapeHtml(tr('ruleEditor.chooseFileLabel', 'Choose an existing rule file'))}</label>
          <select id="rulePicker" class="select-input">
            <option value="">${escapeHtml(tr('ruleEditor.chooseFileOption', '-- Pick a file or click + New Rule File --'))}</option>
            ${allRules.map((r) => `<option value="${escapeHtml(r.path)}">${escapeHtml(r.label)}</option>`).join('')}
          </select>
        </div>

        <div>
          <label class="field-label" for="ruleStarterSelect">${escapeHtml(tr('ruleEditor.starterLabel', 'Or load a starter template'))}</label>
          <select id="ruleStarterSelect" class="select-input">
            <option value="">${escapeHtml(tr('ruleEditor.starterOption', '-- Choose a starter template --'))}</option>
            ${starters.map((s, idx) => `<option value="${idx}">${escapeHtml(s.label)}</option>`).join('')}
          </select>
        </div>
      </div>

      <div id="newRuleFields" class="editor-grid hidden">
        <div>
          <label class="field-label" for="ruleFileName">${escapeHtml(tr('ruleEditor.newFileNameLabel', 'New rule file name'))}</label>
          <input id="ruleFileName" class="text-input" type="text" placeholder="my-rule.md" />
        </div>
        <div>
          <label class="field-label" for="ruleScopeSelect">${escapeHtml(tr('ruleEditor.scopeLabel', 'Where should it apply?'))}</label>
          <select id="ruleScopeSelect" class="select-input">
            <option value="project">${escapeHtml(tr('ruleEditor.scopeProject', 'This Project (.agents/rules/)'))}</option>
            <option value="global">${escapeHtml(tr('ruleEditor.scopeGlobal', 'Global (All Projects)'))}</option>
          </select>
        </div>
      </div>

      <div id="triggerFields" class="editor-grid">
        <div>
          <label class="field-label" for="ruleTriggerSelect" data-tooltip="${escapeHtml(tr('ruleEditor.triggerTooltip', 'Controls when Antigravity loads this rule file.'))}">${escapeHtml(tr('ruleEditor.triggerLabel', 'When should Antigravity read this?'))}</label>
          <select id="ruleTriggerSelect" class="select-input">
            <option value="always_on">${escapeHtml(tr('ruleEditor.triggerAlwaysOn', 'Always active (every chat)'))}</option>
            <option value="model_decision">${escapeHtml(tr('ruleEditor.triggerModelDecision', 'Loads when helpful (saves space)'))}</option>
            <option value="glob">${escapeHtml(tr('ruleEditor.triggerGlob', 'Specific file types (e.g. *.css)'))}</option>
            <option value="manual">${escapeHtml(tr('ruleEditor.triggerManual', 'Manual only (@mention)'))}</option>
          </select>
        </div>
        <div>
          <label class="field-label" for="ruleDescInput">${escapeHtml(tr('ruleEditor.descLabel', 'Short plain-English summary'))}</label>
          <input id="ruleDescInput" class="text-input" type="text" placeholder="${escapeHtml(tr('ruleEditor.descPlaceholder', 'What this rule tells Antigravity to do'))}" />
        </div>
      </div>

      <div id="instructionNotice" class="helper-text hidden">
        <strong>${escapeHtml(tr('ruleEditor.plainNoticeTitle', 'Plain Markdown file:'))}</strong> ${escapeHtml(tr('ruleEditor.plainNoticeBody', 'GEMINI.md, AGENTS.md, and CLAUDE.md use plain Markdown without YAML trigger headers.'))}
      </div>

      <div>
        <div class="section-header" style="margin-bottom:4px;">
          <label class="field-label" for="ruleBodyInput" style="margin-bottom:0;">${escapeHtml(tr('ruleEditor.instructionsLabel', 'Rule Instructions'))}</label>
          <span id="ruleSizeBadge" class="badge badge-off">0.0 / 24 KB</span>
        </div>
        <textarea id="ruleBodyInput" class="rule-textarea" rows="8" placeholder="${escapeHtml(tr('ruleEditor.bodyPlaceholder', 'Write clear instructions in plain English...'))}"></textarea>
      </div>

      <div class="card-actions">
        <button id="saveRuleBtn" class="primary-btn" type="button" data-tooltip="${escapeHtml(tr('ruleEditor.saveTooltip', 'Creates a timestamped .bak backup of the old file before saving your changes.'))}">${escapeHtml(tr('ruleEditor.saveBtn', 'Save Safely'))}</button>
        <span id="ruleStatusMsg" class="helper-text"></span>
      </div>
      </div>
    </details>
  `;

  const rulePicker = containerEl.querySelector('#rulePicker');
  const starterSelect = containerEl.querySelector('#ruleStarterSelect');
  const newRuleFields = containerEl.querySelector('#newRuleFields');
  const ruleFileName = containerEl.querySelector('#ruleFileName');
  const ruleScopeSelect = containerEl.querySelector('#ruleScopeSelect');
  const triggerFields = containerEl.querySelector('#triggerFields');
  const instructionNotice = containerEl.querySelector('#instructionNotice');
  const ruleTriggerSelect = containerEl.querySelector('#ruleTriggerSelect');
  const ruleDescInput = containerEl.querySelector('#ruleDescInput');
  const ruleBodyInput = containerEl.querySelector('#ruleBodyInput');
  const ruleSizeBadge = containerEl.querySelector('#ruleSizeBadge');
  const ruleStatusMsg = containerEl.querySelector('#ruleStatusMsg');
  const saveRuleBtn = containerEl.querySelector('#saveRuleBtn');

  containerEl.querySelector('#ruleBackBtn')?.addEventListener('click', (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (typeof onBack === 'function') onBack();
  });

  const editorDetails = containerEl.querySelector('details[data-card-key="ruleEditor"]');
  editorDetails?.addEventListener('toggle', () => {
    onCardToggle?.('ruleEditor', !editorDetails.open);
  });

  let currentFilePath = '';
  let currentKind = 'rule';
  let isLoadingFile = false;

  function updateSizeBadge() {
    const kb = new Blob([ruleBodyInput.value || '']).size / 1024;
    ruleSizeBadge.textContent = `${kb.toFixed(1)} / 24 KB`;
    ruleSizeBadge.className = kb > 24 ? 'badge badge-warn' : 'badge badge-off';
  }

  function applyKindVisibility(kind) {
    currentKind = kind;
    const isInstruction = kind === 'instruction';
    triggerFields.classList.toggle('hidden', isInstruction);
    instructionNotice.classList.toggle('hidden', !isInstruction);
  }

  function resetToNewRuleDraft() {
    currentFilePath = '';
    newRuleFields.classList.remove('hidden');
    applyKindVisibility('rule');
    ruleFileName.value = '';
    ruleTriggerSelect.value = 'always_on';
    ruleDescInput.value = '';
    ruleBodyInput.value = '';
    ruleStatusMsg.textContent = '';
    updateSizeBadge();
  }

  async function loadRuleFile(filePath) {
    if (!filePath) {
      resetToNewRuleDraft();
      return;
    }
    isLoadingFile = true;
    try {
      const res = await fetch(`/api/rules/read?path=${encodeURIComponent(filePath)}&projectDir=${encodeURIComponent(projectDir)}`);
      const doc = await res.json();
      if (!res.ok) {
        onToast(doc.error || tr('ruleEditor.errOpen', 'Could not open that rule file.'));
        return;
      }
      currentFilePath = doc.filePath;
      newRuleFields.classList.add('hidden');
      applyKindVisibility(doc.kind);
      if (doc.trigger) ruleTriggerSelect.value = doc.trigger;
      ruleDescInput.value = doc.description || '';
      ruleBodyInput.value = doc.body || '';
      ruleStatusMsg.textContent = '';
      updateSizeBadge();
    } catch (err) {
      onToast(err?.message || tr('ruleEditor.errLoad', 'Could not load that rule file.'));
    } finally {
      isLoadingFile = false;
    }
  }

  rulePicker.addEventListener('change', () => loadRuleFile(rulePicker.value));

  containerEl.querySelector('#newRuleBtn').addEventListener('click', () => {
    currentFilePath = '';
    rulePicker.value = '';
    newRuleFields.classList.remove('hidden');
    applyKindVisibility('rule');
    ruleFileName.value = '';
    ruleTriggerSelect.value = 'always_on';
    ruleDescInput.value = '';
    ruleBodyInput.value = '';
    updateSizeBadge();
  });

  starterSelect.addEventListener('change', () => {
    const tpl = starters[Number(starterSelect.value)];
    if (!tpl) return;
    currentFilePath = '';
    rulePicker.value = '';
    newRuleFields.classList.remove('hidden');
    applyKindVisibility(tpl.kind);
    ruleTriggerSelect.value = tpl.trigger;
    ruleDescInput.value = tpl.description;
    ruleBodyInput.value = tpl.body;
    updateSizeBadge();
  });

  ruleBodyInput.addEventListener('input', updateSizeBadge);

  containerEl.querySelector('#saveRuleBtn').addEventListener('click', async () => {
    if (isLoadingFile) {
      onToast(tr('ruleEditor.stillLoadingToast', 'Still loading the selected file — wait a second and click Save again.'));
      return;
    }
    ruleStatusMsg.textContent = '';
    if (!currentFilePath && newRuleFields.classList.contains('hidden')) {
      newRuleFields.classList.remove('hidden');
      if (!ruleFileName.value.trim()) ruleFileName.value = 'custom-rule.md';
    }
    if (!currentFilePath && !ruleFileName.value.trim()) {
      ruleStatusMsg.textContent = tr('ruleEditor.needFileNameStatus', 'Please type a file name like my-rule.md before saving.');
      onToast(tr('ruleEditor.needFileNameToast', 'Please enter a rule file name first.'));
      ruleFileName.focus();
      return;
    }
    if (!ruleBodyInput.value.trim()) {
      ruleStatusMsg.textContent = tr('ruleEditor.needBodyStatus', 'Please add some instructions before saving.');
      onToast(tr('ruleEditor.needBodyToast', 'Rule instructions cannot be empty.'));
      ruleBodyInput.focus();
      return;
    }

    saveRuleBtn.disabled = true;
    saveRuleBtn.textContent = tr('common.saving', 'Saving...');
    try {
      const payload = {
        filePath: currentFilePath || undefined,
        projectDir,
        scope: ruleScopeSelect.value,
        name: ruleFileName.value.trim() || 'custom-rule.md',
        kind: currentKind,
        trigger: ruleTriggerSelect.value,
        description: ruleDescInput.value.trim(),
        body: ruleBodyInput.value,
      };
      const res = await fetch('/api/rules/save', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!res.ok) {
        const msg = data.error || tr('ruleEditor.errSave', 'Could not save rule.');
        ruleStatusMsg.textContent = msg;
        onToast(msg);
        return;
      }
      currentFilePath = data.filePath;
      const savedText = data.backupPath
        ? tr('ruleEditor.savedWithBackup', 'Saved safely (old version backed up).')
        : tr('ruleEditor.savedOk', 'Rule file saved!');
      ruleStatusMsg.textContent = savedText;
      onToast(savedText);
      onSaved(data.filePath);
    } catch (err) {
      const msg = err?.message || tr('ruleEditor.errSaveFile', 'Could not save rule file.');
      ruleStatusMsg.textContent = msg;
      onToast(msg);
    } finally {
      saveRuleBtn.disabled = false;
      saveRuleBtn.textContent = tr('ruleEditor.saveBtn', 'Save Safely');
    }
  });

  if (allRules.length > 0) {
    const picked = allRules.find((r) => r.path === initialRulePath) || allRules[0];
    rulePicker.value = picked.path;
    loadRuleFile(picked.path).catch(() => {});
  } else {
    resetToNewRuleDraft();
  }
}
