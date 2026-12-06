import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createAppServer } from '../src/server/index.mjs';
import {
  QuickInstallPreviewStore,
  assertLoopbackHost,
  validateMutatingRequestOrigin,
} from '../src/server/security.mjs';
import { auditContent, auditFilePaths } from '../scripts/audit-public.mjs';

test('assertLoopbackHost allows loopback hosts and rejects public interfaces', () => {
  assert.equal(assertLoopbackHost('127.0.0.1'), '127.0.0.1');
  assert.equal(assertLoopbackHost('localhost'), 'localhost');
  assert.equal(assertLoopbackHost('::1'), '::1');

  assert.throws(() => assertLoopbackHost('0.0.0.0'), /loopback/i);
  assert.throws(() => assertLoopbackHost('192.168.1.20'), /loopback/i);
  assert.throws(() => assertLoopbackHost('::'), /loopback/i);
  assert.throws(() => createAppServer({ port: 0, host: '0.0.0.0' }), /loopback/i);
});

test('validateMutatingRequestOrigin blocks cross-origin and mismatched-host requests', () => {
  assert.equal(
    validateMutatingRequestOrigin({ headers: { host: '127.0.0.1:4318', origin: 'http://127.0.0.1:4318' } }, 4318).ok,
    true
  );
  assert.equal(
    validateMutatingRequestOrigin({ headers: { host: '127.0.0.1:4318', origin: 'https://evil.example' } }, 4318).ok,
    false
  );
  assert.equal(
    validateMutatingRequestOrigin({ headers: { host: '127.0.0.1:4318', 'sec-fetch-site': 'cross-site' } }, 4318).ok,
    false
  );
  assert.equal(
    validateMutatingRequestOrigin({ headers: { host: 'evil.example:4318' } }, 4318).ok,
    false
  );
  assert.equal(
    validateMutatingRequestOrigin({ headers: { host: '127.0.0.1:4318', origin: 'null' } }, 4318).ok,
    false
  );
});

test('QuickInstallPreviewStore issues single-use payload-bound preview tokens', () => {
  const store = new QuickInstallPreviewStore({ ttlMs: 10_000 });
  const now = 1_000_000;
  const token = store.issue({ input: 'https://github.com/vercel-labs/agent-skills', targetScope: 'global', projectDir: '/tmp/proj' }, now);

  const wrongCmd = store.consume(token, { input: 'https://github.com/other/repo', targetScope: 'global', projectDir: '/tmp/proj' }, now + 50);
  assert.equal(wrongCmd.ok, false);

  const token2 = store.issue({ input: 'https://github.com/vercel-labs/agent-skills', targetScope: 'global', projectDir: '/tmp/proj' }, now);
  const okFirst = store.consume(token2, { input: 'https://github.com/vercel-labs/agent-skills', targetScope: 'global', projectDir: '/tmp/proj' }, now + 50);
  assert.equal(okFirst.ok, true);

  const replay = store.consume(token2, { input: 'https://github.com/vercel-labs/agent-skills', targetScope: 'global', projectDir: '/tmp/proj' }, now + 60);
  assert.equal(replay.ok, false);
});

test('HTTP security hardening blocks CSRF origins, enforces previewToken, and rejects path traversal', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'agy-sec-http-'));
  const geminiDir = path.join(root, '.gemini');
  const dataDir = path.join(root, 'data');
  const projectDir = path.join(root, 'project');
  const outsideDir = path.join(root, 'outside');

  await fs.mkdir(path.join(geminiDir, 'config', 'skills'), { recursive: true });
  await fs.mkdir(path.join(projectDir, '.agents', 'skills'), { recursive: true });
  await fs.mkdir(dataDir, { recursive: true });
  await fs.mkdir(outsideDir, { recursive: true });
  await fs.writeFile(path.join(outsideDir, 'README.md'), '# Secret outside', 'utf8');

  const srv = createAppServer({
    port: 0,
    geminiDir,
    dataDir,
    defaultProjectDir: projectDir,
    trashDir: path.join(root, 'trash'),
    agentsReposDir: path.join(root, 'repos'),
  });

  try {
    const port = await srv.start();
    const base = `http://127.0.0.1:${port}`;

    // Cross-origin POST blocked with 403
    const csrfRes = await fetch(`${base}/api/preferences`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Origin: 'https://attacker.example',
      },
      body: JSON.stringify({ language: 'vi' }),
    });
    assert.equal(csrfRes.status, 403);

    // Quick-Install run without previewToken / confirmed rejected
    const unconfirmedRun = await fetch(`${base}/api/quick-install/run`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        input: 'https://github.com/vercel-labs/agent-skills',
        targetScope: 'global',
        projectDir,
      }),
    });
    assert.equal(unconfirmedRun.status, 400);

    // Preview issues token, confirmed run without valid token fails
    const previewRes = await fetch(`${base}/api/quick-install/preview`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        input: 'https://github.com/vercel-labs/agent-skills',
        targetScope: 'global',
        projectDir,
      }),
    });
    assert.equal(previewRes.status, 200);
    const previewData = await previewRes.json();
    assert.ok(previewData.previewToken);

    const badTokenRun = await fetch(`${base}/api/quick-install/run`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        input: 'https://github.com/vercel-labs/agent-skills',
        targetScope: 'global',
        projectDir,
        confirmed: true,
        previewToken: 'forged-token',
      }),
    });
    assert.equal(badTokenRun.status, 400);

    // Untrusted projectDir rejected on /api/install and /api/toggle/skill
    const badInstall = await fetch(`${base}/api/install`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        targetScope: 'project',
        projectDir: outsideDir,
        files: [{ path: 'evil/SKILL.md', content: '# Evil' }],
      }),
    });
    assert.equal(badInstall.status, 400);

    const badToggle = await fetch(`${base}/api/toggle/skill`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        scope: 'project',
        projectDir: outsideDir,
        skillId: '../escape',
        enabled: false,
      }),
    });
    assert.equal(badToggle.status, 400);

    // Outside README rejected
    const badReadme = await fetch(
      `${base}/api/readme?path=${encodeURIComponent(path.join(outsideDir, 'README.md'))}&projectDir=${encodeURIComponent(projectDir)}`
    );
    assert.equal(badReadme.status, 400);
  } finally {
    await srv.stop();
    await fs.rm(root, { recursive: true, force: true });
  }
});

test('audit-public.mjs detects .env files, tokens, private keys, personal emails, and personal paths', () => {
  const fileFindings = auditFilePaths(['.env', '.env.local', 'secret.pem', 'src/app.js', 'docs/assets/demo.png']);
  assert.equal(fileFindings.length, 3);

  const leakyContent = [
    ['TOKEN=ghp_', '1234567890abcdef123456'].join(''),
    ['PAT=github_pat_', '1234567890abcdef'].join(''),
    ['OAUTH=gho_', 'abcdef1234567890'].join(''),
    ['KEY=sk-', '1234567890abcdef123456'].join(''),
    ['-----BEGIN RSA ', 'PRIVATE KEY-----'].join(''),
    ['author: realperson@', 'gmail.com'].join(''),
    ['path: /ho', 'me/realperson/secret-repo'].join(''),
    ['win: C:\\Us', 'ers\\RealPerson\\Documents'].join(''),
  ].join('\n');

  const contentFindings = auditContent(leakyContent, 'src/leaky.js', { allowTestFixtures: false });
  assert.ok(contentFindings.some((f) => f.label.includes('GitHub OAuth/PAT')));
  assert.ok(contentFindings.some((f) => f.label.includes('Fine-Grained PAT')));
  assert.ok(contentFindings.some((f) => f.label.includes('sk-')));
  assert.ok(contentFindings.some((f) => f.kind === 'personal-email'));
  assert.ok(contentFindings.some((f) => f.kind === 'personal-path'));

  const cleanFindings = auditContent(
    'const demo = "/home/your-user/projects/my-app"; // contact user@example.com\n',
    'README.md',
    { allowTestFixtures: false }
  );
  assert.equal(cleanFindings.length, 0);
});
