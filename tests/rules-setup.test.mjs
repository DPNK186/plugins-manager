import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { readRuleDocument, saveRuleDocument } from '../src/server/rules-editor.mjs';
import {
  SETUP_TEMPLATES,
  applyLeanStarterPack,
  applyProjectSetupTemplate,
  buildTrimExistingProjectPrompt,
  detectOversizedDocs,
  getProjectSetupStatus,
} from '../src/server/project-setup.mjs';
import { scanRules } from '../src/server/scanner.mjs';
import { createAppServer } from '../src/server/index.mjs';

test('saveRuleDocument enforces YAML trigger on rules/*.md and creates .bak backup', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'agy-rule-ed-'));
  try {
    const projectDir = path.join(root, 'proj');
    const backupDir = path.join(root, 'backups');
    const rulePath = path.join(projectDir, '.agents', 'rules', 'coding.md');

    await saveRuleDocument({
      filePath: rulePath,
      kind: 'rule',
      trigger: 'always_on',
      description: 'Keep functions short',
      body: '# Coding Style\nUse small helpers.',
      backupDir,
    });

    const doc1 = await readRuleDocument(rulePath);
    assert.equal(doc1.trigger, 'always_on');
    assert.equal(doc1.description, 'Keep functions short');
    assert.match(doc1.body, /Use small helpers/);

    await saveRuleDocument({
      filePath: rulePath,
      kind: 'rule',
      trigger: 'manual',
      description: 'Updated rule',
      body: '# Updated',
      backupDir,
    });

    const backups = await fs.readdir(backupDir);
    assert.equal(backups.length, 1);
    assert.ok(backups[0].endsWith('.bak'));
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});

test('saveRuleDocument forbids YAML frontmatter inside GEMINI.md and AGENTS.md', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'agy-gem-ed-'));
  try {
    const projectDir = path.join(root, 'proj');
    const backupDir = path.join(root, 'backups');
    const geminiPath = path.join(projectDir, 'GEMINI.md');

    await assert.rejects(
      () =>
        saveRuleDocument({
          filePath: geminiPath,
          kind: 'instruction',
          body: '---\ntrigger: always_on\n---\n# Bad',
          backupDir,
        }),
      /plain Markdown/i
    );

    await saveRuleDocument({
      filePath: geminiPath,
      kind: 'instruction',
      body: '# Project Mission\nStay local.',
      backupDir,
    });
    const raw = await fs.readFile(geminiPath, 'utf8');
    assert.equal(raw.startsWith('---'), false);
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});

test('getProjectSetupStatus and applyProjectSetupTemplate inspect and create starter project files', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'agy-setup-'));
  try {
    const projectDir = path.join(root, 'proj');
    const backupDir = path.join(root, 'backups');
    await fs.mkdir(projectDir, { recursive: true });

    const before = await getProjectSetupStatus(projectDir);
    const geminiCard = before.recommendations.find((r) => r.id === 'gemini');
    assert.equal(geminiCard.exists, false);

    await applyProjectSetupTemplate({
      projectDir,
      templateId: 'gemini',
      backupDir,
    });

    const after = await getProjectSetupStatus(projectDir);
    assert.equal(after.recommendations.find((r) => r.id === 'gemini').exists, true);
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});

test('saveRuleDocument and readRuleDocument treat CLAUDE.md as plain-Markdown instruction with .bak backups', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'agy-claude-ed-'));
  try {
    const projectDir = path.join(root, 'proj');
    const backupDir = path.join(root, 'backups');
    const claudePath = path.join(projectDir, 'CLAUDE.md');

    await assert.rejects(
      () =>
        saveRuleDocument({
          filePath: claudePath,
          body: '---\ntrigger: always_on\n---\n# Invalid frontmatter',
          backupDir,
        }),
      /plain Markdown/i
    );

    await saveRuleDocument({
      filePath: claudePath,
      body: '# Claude Guide\nRun npm test first.',
      backupDir,
    });

    const doc = await readRuleDocument(claudePath);
    assert.equal(doc.kind, 'instruction');
    assert.equal(doc.trigger, null);
    assert.match(doc.body, /Run npm test first/);

    await saveRuleDocument({
      filePath: claudePath,
      body: '# Claude Guide\nUpdated notes.',
      backupDir,
    });
    const backups = await fs.readdir(backupDir);
    assert.equal(backups.length, 1);
    assert.ok(backups[0].endsWith('.bak'));
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});

test('SETUP_TEMPLATES provides bestFor guidance and includes CLAUDE.md, .gitignore, .geminiignore, and .antigravityignore', async () => {
  for (const tpl of SETUP_TEMPLATES) {
    assert.equal(typeof tpl.bestFor, 'string');
    assert.ok(tpl.bestFor.trim().length > 10, `Expected bestFor text on template ${tpl.id}`);
  }
  const relPaths = new Set(SETUP_TEMPLATES.map((t) => t.relativePath));
  for (const required of ['CLAUDE.md', '.gitignore', '.geminiignore', '.antigravityignore']) {
    assert.ok(relPaths.has(required), `Expected SETUP_TEMPLATES to include ${required}`);
  }

  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'agy-ignore-tpl-'));
  try {
    const projectDir = path.join(root, 'proj');
    const backupDir = path.join(root, 'backups');
    await fs.mkdir(projectDir, { recursive: true });

    await applyProjectSetupTemplate({ projectDir, templateId: 'claude', backupDir });
    await applyProjectSetupTemplate({ projectDir, templateId: 'geminiignore', backupDir });
    await applyProjectSetupTemplate({ projectDir, templateId: 'antigravityignore', backupDir });

    const claudeRaw = await fs.readFile(path.join(projectDir, 'CLAUDE.md'), 'utf8');
    assert.equal(claudeRaw.startsWith('---'), false);
    await assert.doesNotReject(() => fs.access(path.join(projectDir, '.geminiignore')));
    await assert.doesNotReject(() => fs.access(path.join(projectDir, '.antigravityignore')));
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});

test('getProjectSetupStatus computes Global+Project visibilityMap and deterministic askAiSetupPrompt', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'agy-vismap-'));
  try {
    const geminiDir = path.join(root, '.gemini');
    const projectDir = path.join(root, 'my-app');
    await fs.mkdir(path.join(geminiDir, 'config', 'rules'), { recursive: true });
    await fs.writeFile(path.join(geminiDir, 'GEMINI.md'), '# Global Gemini Rules');
    await fs.writeFile(path.join(geminiDir, 'config', 'rules', 'global-tone.md'), '---\ntrigger: always_on\n---\nTone');

    await fs.mkdir(path.join(projectDir, 'src', 'web'), { recursive: true });
    await fs.mkdir(path.join(projectDir, 'node_modules', 'secret-pkg'), { recursive: true });
    await fs.writeFile(
      path.join(projectDir, 'package.json'),
      JSON.stringify({ dependencies: { react: '^19.0.0' } })
    );
    await fs.writeFile(path.join(projectDir, 'GEMINI.md'), '# Project Mission');
    await fs.writeFile(path.join(projectDir, '.geminiignore'), 'dist/\n.env\n');
    await fs.writeFile(path.join(projectDir, '.env'), 'SECRET=123\n');

    const status = await getProjectSetupStatus(projectDir, { geminiDir });
    assert.ok(status.visibilityMap);
    assert.ok(Array.isArray(status.visibilityMap.canRead) && status.visibilityMap.canRead.length >= 4);
    assert.ok(Array.isArray(status.visibilityMap.cannotTouch) && status.visibilityMap.cannotTouch.length >= 3);

    const geminiEntry = status.visibilityMap.canRead.find((e) => /GEMINI\.md/i.test(e.name));
    assert.ok(geminiEntry);
    assert.equal(geminiEntry.globalPresent, true);
    assert.equal(geminiEntry.projectPresent, true);
    assert.equal(geminiEntry.present, true);
    assert.ok(geminiEntry.statusLabel);
    assert.ok(geminiEntry.why && geminiEntry.why.length > 10);

    const globalRulesEntry = status.visibilityMap.canRead.find((e) => /Global Rules/i.test(e.name));
    assert.ok(globalRulesEntry);
    assert.equal(globalRulesEntry.globalPresent, true);

    const gemIgnoreEntry = status.visibilityMap.cannotTouch.find((e) => /\.geminiignore/i.test(e.name));
    assert.ok(gemIgnoreEntry);
    assert.equal(gemIgnoreEntry.projectPresent, true);
    assert.ok(gemIgnoreEntry.why && gemIgnoreEntry.why.length > 10);

    const envEntry = status.visibilityMap.cannotTouch.find((e) => /\.env/i.test(e.name));
    assert.ok(envEntry);
    assert.equal(envEntry.projectPresent, true);

    assert.equal(typeof status.askAiSetupPrompt, 'string');
    assert.match(status.askAiSetupPrompt, /src\//);
    assert.match(status.askAiSetupPrompt, /Node\.js/i);
    assert.match(status.askAiSetupPrompt, /GEMINI\.md/);
    assert.match(status.askAiSetupPrompt, /\.antigravityignore/);
    assert.equal(status.askAiSetupPrompt.includes('secret-pkg'), false);

    // Filtered TREE_SKIP_DIRS must not steal top-level slots or inflate (+N more)
    for (let i = 1; i <= 15; i += 1) {
      await fs.writeFile(path.join(projectDir, `file-${String(i).padStart(2, '0')}.txt`), 'ok');
    }
    await fs.mkdir(path.join(projectDir, '.git'), { recursive: true });
    await fs.mkdir(path.join(projectDir, 'dist'), { recursive: true });
    await fs.mkdir(path.join(projectDir, 'build'), { recursive: true });
    // Total visible top-level items = 20 (src/, .env, .geminiignore, GEMINI.md, package.json, file-01..15)
    const statusWithIgnored = await getProjectSetupStatus(projectDir, { geminiDir });
    assert.equal(statusWithIgnored.askAiSetupPrompt.includes('more top-level items'), false);
    assert.match(statusWithIgnored.askAiSetupPrompt, /file-15\.txt/);
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});

test('repo context diet keeps GEMINI.md < 150 lines, scopes rules with glob triggers, and defines .geminiignore', async () => {
  const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

  const geminiPath = path.join(repoRoot, 'GEMINI.md');
  const geminiRaw = await fs.readFile(geminiPath, 'utf8');
  assert.equal(geminiRaw.startsWith('---'), false);
  const geminiLines = geminiRaw.split(/\r?\n/).length;
  assert.ok(geminiLines < 150, `Expected GEMINI.md < 150 lines, got ${geminiLines}`);
  assert.match(geminiRaw, /node --test/);
  assert.match(geminiRaw, /npm test/);

  const geminiDoc = await readRuleDocument(geminiPath);
  assert.equal(geminiDoc.kind, 'instruction');
  assert.equal(geminiDoc.trigger, null);

  const uiRule = await readRuleDocument(path.join(repoRoot, '.agents', 'rules', 'ui-design.md'));
  assert.equal(uiRule.trigger, 'glob');
  assert.equal(uiRule.globs, 'src/web/**');

  const safetyRule = await readRuleDocument(path.join(repoRoot, '.agents', 'rules', 'safety-and-files.md'));
  assert.equal(safetyRule.trigger, 'glob');
  assert.equal(safetyRule.globs, 'src/server/**');

  const geminiIgnore = await fs.readFile(path.join(repoRoot, '.geminiignore'), 'utf8');
  for (const entry of ['node_modules/', '.local-data/backups/', '*.bak', 'package-lock.json', '.superpowers/']) {
    assert.ok(geminiIgnore.includes(entry), `Expected .geminiignore to include ${entry}`);
  }

  const scanned = await scanRules({
    instructionDirs: [repoRoot],
    rulesDir: path.join(repoRoot, '.agents', 'rules'),
    scope: 'project',
  });
  for (const name of ['GEMINI.md', 'ui-design.md', 'safety-and-files.md']) {
    const rule = scanned.find((r) => r.name === name);
    assert.ok(rule, `Expected scanRules to include ${name}`);
    assert.deepEqual(rule.warnings, [], `Expected zero warnings on ${name}: ${rule.warnings.join('; ')}`);
  }
});

test('Lean Starter Pack defaults to glob-scoped rules, scaffolds safely, and detects oversized docs + trim prompt', async () => {
  const uiTpl = SETUP_TEMPLATES.find((t) => t.id === 'rule-ui');
  const safetyTpl = SETUP_TEMPLATES.find((t) => t.id === 'rule-safety');
  const geminiTpl = SETUP_TEMPLATES.find((t) => t.id === 'gemini');
  assert.equal(uiTpl.trigger, 'glob');
  assert.equal(uiTpl.globs, 'src/web/**');
  assert.equal(safetyTpl.trigger, 'glob');
  assert.equal(safetyTpl.globs, 'src/server/**');
  assert.ok(geminiTpl.template.split(/\r?\n/).length < 150);

  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'agy-lean-pack-'));
  const geminiDir = path.join(root, '.gemini');
  const dataDir = path.join(root, '.local-data');
  const projectDir = path.join(root, 'proj');
  const trashDir = path.join(root, 'trash');
  const backupDir = path.join(dataDir, 'backups');

  await fs.mkdir(path.join(projectDir, 'node_modules', 'pkg'), { recursive: true });
  const bigLines = Array.from({ length: 180 }, (_, i) => `Line ${i + 1}: detailed notes`).join('\n');
  await fs.writeFile(path.join(projectDir, 'README.md'), `# Big Doc\n${bigLines}\n`);
  await fs.writeFile(path.join(projectDir, 'GEMINI.md'), '# Existing Custom Mission\nKeep me safe.\n');

  try {
    // applyLeanStarterPack skips existing GEMINI.md unless overwriteExisting is true
    const pack1 = await applyLeanStarterPack({ projectDir, backupDir, overwriteExisting: false });
    assert.ok(pack1.skipped.includes('GEMINI.md'));
    assert.ok(pack1.created.includes('.agents/rules/ui-design.md'));
    assert.ok(pack1.created.includes('.agents/rules/safety-and-files.md'));
    assert.ok(pack1.created.includes('.geminiignore'));
    assert.match(await fs.readFile(path.join(projectDir, 'GEMINI.md'), 'utf8'), /Existing Custom Mission/);

    const uiDoc = await readRuleDocument(path.join(projectDir, '.agents', 'rules', 'ui-design.md'));
    assert.equal(uiDoc.trigger, 'glob');
    assert.equal(uiDoc.globs, 'src/web/**');

    const oversized = await detectOversizedDocs(projectDir);
    assert.ok(oversized.some((d) => d.relativePath === 'README.md' && d.lineCount > 150));
    assert.match(oversized[0].splitPrompt, /150 lines/);

    const trimPrompt = await buildTrimExistingProjectPrompt({
      projectDir,
      scanResult: { globalRules: [], projectRules: [{ name: 'extra.md', scope: 'project', trigger: 'always_on' }] },
      oversizedDocs: oversized,
    });
    assert.match(trimPrompt, /README\.md/);
    assert.match(trimPrompt, /extra\.md/);

    // HTTP GET /api/project-setup + POST /api/project-setup/lean-pack
    const app = createAppServer({ port: 0, geminiDir, dataDir, defaultProjectDir: projectDir, trashDir });
    const port = await app.start();
    const baseUrl = `http://127.0.0.1:${port}`;
    try {
      const setupRes = await fetch(`${baseUrl}/api/project-setup?projectDir=${encodeURIComponent(projectDir)}`);
      assert.equal(setupRes.status, 200);
      const setupData = await setupRes.json();
      assert.ok(Array.isArray(setupData.oversizedDocs) && setupData.oversizedDocs.length >= 1);
      assert.match(setupData.trimProjectPrompt, /README\.md/);
      assert.equal(setupData.leanStarterPack.length, 4);

      const leanRes = await fetch(`${baseUrl}/api/project-setup/lean-pack`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ projectDir, overwriteExisting: true }),
      });
      assert.equal(leanRes.status, 200);
      const leanData = await leanRes.json();
      assert.equal(leanData.created.length, 4);
      assert.ok(leanData.backedUp.length >= 1);
    } finally {
      await app.stop();
    }
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});

test('getProjectSetupStatus hides CLAUDE.md and coding-style.md in non-coding Career workspace', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'agy-career-setup-'));
  try {
    const careerDir = path.join(root, 'career-search');
    await fs.mkdir(careerDir, { recursive: true });
    await fs.writeFile(path.join(careerDir, 'resume.pdf'), 'pdf');
    await fs.writeFile(path.join(careerDir, 'job-applications.md'), '# Job Search Notes');

    const status = await getProjectSetupStatus(careerDir);
    assert.equal(status.projectType, 'career');
    assert.equal(status.claudeDetected, false);
    const recIds = new Set(status.recommendations.map((r) => r.id));
    assert.equal(recIds.has('rule-style'), false, 'coding-style.md must not be recommended in Career workspace');
    assert.equal(recIds.has('claude'), false, 'CLAUDE.md must be hidden unless Claude Code is detected');
    assert.ok(recIds.has('rule-writing-tone'));
    assert.ok(recIds.has('rule-project-context'));
    assert.ok(recIds.has('rule-privacy'));
    assert.ok(status.otherAgentTemplates.some((t) => t.id === 'claude'));
    assert.ok(status.leanStarterPack.some((i) => i.id === 'rule-writing-tone'));

    // When CLAUDE.md or .claude/ exists, CLAUDE.md appears in recommendations
    await fs.mkdir(path.join(careerDir, '.claude'), { recursive: true });
    const withClaude = await getProjectSetupStatus(careerDir);
    assert.equal(withClaude.claudeDetected, true);
    assert.ok(withClaude.recommendations.some((r) => r.id === 'claude'));
    assert.equal(withClaude.otherAgentTemplates.length, 0);
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});
