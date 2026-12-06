import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import {
  detectCompanionMonitors,
  evaluateChatCheckIn,
  probeLocalChatHealth,
} from '../src/server/chat-health.mjs';
import { createAppServer } from '../src/server/index.mjs';
import { renderChatHealthCoachCard } from '../src/web/components/chat-health-coach.js';

function encodeVarint(num) {
  let n = BigInt(num);
  const bytes = [];
  while (n >= 0x80n) {
    bytes.push(Number((n & 0x7fn) | 0x80n));
    n >>= 7n;
  }
  bytes.push(Number(n));
  return Buffer.from(bytes);
}

function fieldVarint(fieldNum, val) {
  return Buffer.concat([encodeVarint((fieldNum << 3) | 0), encodeVarint(val)]);
}

function fieldBytes(fieldNum, buf) {
  const b = Buffer.isBuffer(buf) ? buf : Buffer.from(String(buf), 'utf8');
  return Buffer.concat([encodeVarint((fieldNum << 3) | 2), encodeVarint(b.length), b]);
}

function encodeGenerationBlob({ modelName = 'Gemini 4 Neon (High)', inputTokens = 0, cacheReadTokens = 0, usedTokens = 0, maxTokens = 512000, stepIndex = 1 } = {}) {
  const usage = Buffer.concat([fieldVarint(2, inputTokens), fieldVarint(5, cacheReadTokens)]);
  const contextMeta = Buffer.concat([fieldVarint(1, usedTokens), fieldVarint(4, maxTokens)]);
  const startMeta = fieldBytes(10, contextMeta);
  const chatMeta = Buffer.concat([
    fieldVarint(3, 1532),
    fieldBytes(4, usage),
    fieldBytes(9, startMeta),
    fieldBytes(21, modelName),
  ]);
  return Buffer.concat([fieldBytes(1, chatMeta), fieldVarint(2, stepIndex)]);
}

function encodeCompactionPayload(summary = 'Checkpoint summary of work completed so far.') {
  const cp = fieldBytes(5, summary);
  return fieldBytes(30, cp);
}

function createConvDb(dbPath, generations = [], compactionSteps = []) {
  const db = new DatabaseSync(dbPath);
  db.exec(`
    CREATE TABLE gen_metadata (idx INTEGER PRIMARY KEY, data BLOB, size INTEGER NOT NULL DEFAULT 0);
    CREATE TABLE steps (idx INTEGER PRIMARY KEY, step_type INTEGER NOT NULL DEFAULT 0, status INTEGER NOT NULL DEFAULT 0, step_payload BLOB);
  `);
  const insertGen = db.prepare('INSERT INTO gen_metadata (idx, data, size) VALUES (?, ?, ?)');
  generations.forEach((g, idx) => {
    const blob = encodeGenerationBlob(g);
    insertGen.run(idx, blob, blob.length);
  });
  const insertStep = db.prepare('INSERT INTO steps (idx, step_type, status, step_payload) VALUES (?, ?, ?, ?)');
  for (const cp of compactionSteps) {
    insertStep.run(cp.idx, 23, cp.status ?? 3, cp.payload ?? null);
  }
  db.close();
}

test('evaluateChatCheckIn computes Green, Yellow, and Red thresholds and quota warning', () => {
  const green = evaluateChatCheckIn({ contextPercent: 32, compactions: 0, subagentCount: 1 });
  assert.equal(green.status, 'green');
  assert.equal(green.quotaNote, null);
  assert.match(green.handoffPrompt, /progress\.md/i);

  const yellowPct = evaluateChatCheckIn({ contextPercent: 45, compactions: 0, subagentCount: 2 });
  assert.equal(yellowPct.status, 'yellow');

  const yellowComp = evaluateChatCheckIn({ contextPercent: 20, compactions: 1, subagentCount: 0 });
  assert.equal(yellowComp.status, 'yellow');

  const redPct = evaluateChatCheckIn({ contextPercent: 60, compactions: 0, subagentCount: 6 });
  assert.equal(redPct.status, 'red');
  assert.match(redPct.quotaNote, /weekly quota/i);

  const redComp = evaluateChatCheckIn({ contextPercent: 30, compactions: 2, subagentCount: 0 });
  assert.equal(redComp.status, 'red');
});

test('detectCompanionMonitors and probeLocalChatHealth fall back safely without fake percentages', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'agy-chat-health-'));
  try {
    const geminiDir = path.join(root, '.gemini');
    const pluginsDir = path.join(geminiDir, 'config', 'plugins');
    const sidecarsDir = path.join(geminiDir, 'config', 'sidecars');
    await fs.mkdir(pluginsDir, { recursive: true });
    await fs.mkdir(sidecarsDir, { recursive: true });

    const missingCompanions = await detectCompanionMonitors({ pluginsDir, sidecarsDir });
    assert.equal(missingCompanions.anyInstalled, false);

    const missingProbe = await probeLocalChatHealth({ geminiDir });
    assert.equal(missingProbe.liveAvailable, false);
    assert.equal(missingProbe.verified, false);
    assert.equal(missingProbe.contextPercent, null);
    assert.equal(missingProbe.verdict, null);

    // Malformed JSON never throws
    const powertoolsDir = path.join(pluginsDir, 'agy-powertools');
    await fs.mkdir(powertoolsDir, { recursive: true });
    await fs.writeFile(path.join(powertoolsDir, 'chat-health.json'), '{not-valid-json');
    const badProbe = await probeLocalChatHealth({ geminiDir });
    assert.equal(badProbe.liveAvailable, false);
    assert.equal(badProbe.verified, false);

    // Unexpected schema (non-numeric contextPercent) falls back cleanly
    await fs.writeFile(path.join(powertoolsDir, 'chat-health.json'), JSON.stringify({ contextPercent: 'unknown' }));
    const schemaProbe = await probeLocalChatHealth({ geminiDir });
    assert.equal(schemaProbe.liveAvailable, false);

    // Valid companion + telemetry
    await fs.writeFile(
      path.join(powertoolsDir, 'chat-health.json'),
      JSON.stringify({ contextPercent: 48, compactions: 1, subagentCount: 3, cacheHitRate: 88 })
    );
    const companions = await detectCompanionMonitors({ pluginsDir, sidecarsDir });
    assert.equal(companions.anyInstalled, true);
    assert.equal(companions.monitors.find((m) => m.id === 'agy-powertools').installed, true);

    const live = await probeLocalChatHealth({ geminiDir });
    assert.equal(live.liveAvailable, true);
    assert.equal(live.verified, true);
    assert.equal(live.contextPercent, 48);
    assert.equal(live.cacheHitRate, 88);
    assert.equal(live.verdict.status, 'yellow');
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});

test('probeLocalChatHealth filters to active-project main chats, ignores 15% subagents, and detects 82% Compacted 2x Red chats', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'agy-chat-sqlite-'));
  try {
    const geminiDir = path.join(root, '.gemini');
    const appDataDir = path.join(geminiDir, 'antigravity');
    const convDir = path.join(appDataDir, 'conversations');
    const activeProject = path.join(root, 'projects', 'active-app');
    const otherProject = path.join(root, 'projects', 'other-app');
    await fs.mkdir(convDir, { recursive: true });
    await fs.mkdir(activeProject, { recursive: true });
    await fs.mkdir(otherProject, { recursive: true });

    const mainChatA = 'aaaa1111-1111-1111-1111-111111111111';
    const mainChatOlder = 'aaaa0000-0000-0000-0000-000000000000';
    const subagentB = 'bbbb2222-2222-2222-2222-222222222222';
    const subagentB2 = 'bbbb3333-3333-3333-3333-333333333333';
    const otherProjMainC = 'cccc4444-4444-4444-4444-444444444444';

    const sumDb = new DatabaseSync(path.join(appDataDir, 'conversation_summaries.db'));
    sumDb.exec(`
      CREATE TABLE conversation_summaries (
        conversation_id TEXT PRIMARY KEY,
        title TEXT NOT NULL DEFAULT '',
        step_count INTEGER NOT NULL DEFAULT 0,
        last_modified_time DATETIME NOT NULL,
        workspace_uris TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT '',
        agent_name TEXT NOT NULL DEFAULT '',
        parent_conversation_id TEXT NOT NULL DEFAULT '',
        nesting_depth INTEGER NOT NULL DEFAULT 0
      );
    `);
    const ins = sumDb.prepare(`
      INSERT INTO conversation_summaries (
        conversation_id, title, step_count, last_modified_time, workspace_uris,
        status, agent_name, parent_conversation_id, nesting_depth
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
    `);

    // Newer subagent run (15%) belonging to Main chat A — MUST be ignored as main target
    ins.run(
      subagentB,
      '',
      12,
      '2026-12-06 07:05:00.123456789+00:00',
      JSON.stringify([`file://${activeProject}`]),
      'CASCADE_RUN_STATUS_IDLE',
      'browser',
      mainChatA,
      1
    );
    ins.run(
      subagentB2,
      '',
      8,
      '2026-12-06 07:04:00.000000+00:00',
      JSON.stringify([`file://${activeProject}`]),
      'CASCADE_RUN_STATUS_IDLE',
      'research',
      mainChatA,
      1
    );
    // Newer main chat in a DIFFERENT project — MUST be filtered out for activeProject
    ins.run(
      otherProjMainC,
      'Other Project Chat',
      10,
      '2026-12-06 07:06:00.000000+00:00',
      JSON.stringify([`file://${otherProject}`]),
      'CASCADE_RUN_STATUS_IDLE',
      '',
      '',
      0
    );
    // Main chat A in activeProject (82% context = 419,840 / 512,000, Compacted 2x)
    ins.run(
      mainChatA,
      'Heavy Refactor Main Chat',
      240,
      '2026-12-06 07:03:00.113216024+00:00',
      JSON.stringify([`file://${activeProject}`]),
      'CASCADE_RUN_STATUS_IDLE',
      '',
      '',
      0
    );
    // Older healthy main chat in activeProject (20% context)
    ins.run(
      mainChatOlder,
      'Fresh Setup Chat',
      15,
      '2026-12-06 06:10:00.000000+00:00',
      JSON.stringify([`file://${activeProject}`]),
      'CASCADE_RUN_STATUS_IDLE',
      '',
      '',
      0
    );
    sumDb.close();

    // Main chat A DB: 419,840 / 512,000 = 82.0%, 2 compaction checkpoints
    createConvDb(
      path.join(convDir, `${mainChatA}.db`),
      [
        { inputTokens: 80_000, cacheReadTokens: 320_000, usedTokens: 400_000, maxTokens: 512_000, stepIndex: 10 },
        { inputTokens: 19_840, cacheReadTokens: 400_000, usedTokens: 419_840, maxTokens: 512_000, stepIndex: 120 },
      ],
      [
        { idx: 60, status: 5, payload: null }, // superseded compaction
        { idx: 110, status: 3, payload: encodeCompactionPayload() }, // active compaction
      ]
    );
    // Subagent B DB: tiny 15% (76,800 / 512,000)
    createConvDb(path.join(convDir, `${subagentB}.db`), [
      { inputTokens: 16_800, cacheReadTokens: 60_000, usedTokens: 76_800, maxTokens: 512_000, stepIndex: 2 },
    ]);
    // Older main chat DB: 20%
    createConvDb(path.join(convDir, `${mainChatOlder}.db`), [
      { inputTokens: 20_000, cacheReadTokens: 82_400, usedTokens: 102_400, maxTokens: 512_000, stepIndex: 3 },
    ]);

    const probe = await probeLocalChatHealth({ geminiDir, projectDir: activeProject });
    assert.equal(probe.liveAvailable, true);
    assert.equal(probe.verified, true);
    assert.equal(probe.sessionId, mainChatA);
    assert.equal(probe.title, 'Heavy Refactor Main Chat');
    assert.equal(probe.projectName, 'active-app');
    assert.equal(probe.contextPercent, 82);
    assert.equal(probe.compactions, 2);
    assert.equal(probe.subagentCount, 2);
    assert.equal(probe.verdict.status, 'red');
    assert.equal(probe.sessions.length, 2);
    assert.deepEqual(
      probe.sessions.map((s) => s.id),
      [mainChatA, mainChatOlder]
    );

    // Switching to older main chat via sessionId inspects that chat cleanly
    const olderProbe = await probeLocalChatHealth({
      geminiDir,
      projectDir: activeProject,
      sessionId: mainChatOlder,
    });
    assert.equal(olderProbe.sessionId, mainChatOlder);
    assert.equal(olderProbe.contextPercent, 20);
    assert.equal(olderProbe.compactions, 0);
    assert.equal(olderProbe.verdict.status, 'green');

    // UI markup displays Chat Title, Project Name, Updated age, Source, and Chat Picker
    const html = renderChatHealthCoachCard({
      chatHealth: { ok: true, companions: { monitors: [], sessionsDetected: true }, live: probe, sessions: probe.sessions },
      projectDir: activeProject,
    });
    assert.match(html, /Heavy Refactor Main Chat/);
    assert.match(html, /active-app/);
    assert.match(html, /Antigravity Session DB/);
    assert.match(html, /id="chatHealthSessionSelect"/);
    assert.match(html, /Compacted 2x/);
    assert.match(html, /Red — Start a Fresh Chat/);
  } finally {
    await fs.rm(root, { recursive: true, force: true });
  }
});

test('GET /api/chat-health never guesses fake Healthy percentage when metrics are unverified', async () => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), 'agy-chat-http-'));
  const geminiDir = path.join(root, '.gemini');
  const dataDir = path.join(root, '.local-data');
  const projectDir = path.join(root, 'proj');
  const trashDir = path.join(root, 'trash');
  await fs.mkdir(projectDir, { recursive: true });

  // Transcript without max_tokens / context_window must remain unverified (never fake 45% or Green 25%)
  const logsDir = path.join(geminiDir, 'antigravity', 'brain', 'sess-12345678', '.system_generated', 'logs');
  await fs.mkdir(logsDir, { recursive: true });
  await fs.writeFile(
    path.join(logsDir, 'transcript.jsonl'),
    [
      JSON.stringify({ type: 'USER_INPUT', source: 'USER_EXPLICIT', content: 'Hello' }),
      JSON.stringify({ type: 'PLANNER_RESPONSE', source: 'MODEL', model: 'gemini-4-neon-high', input_tokens: 150000, cache_read_tokens: 300000 }),
    ].join('\n') + '\n',
    'utf8'
  );

  const app = createAppServer({ port: 0, geminiDir, dataDir, defaultProjectDir: projectDir, trashDir });
  const port = await app.start();
  const baseUrl = `http://127.0.0.1:${port}`;
  try {
    const getRes = await fetch(`${baseUrl}/api/chat-health?projectDir=${encodeURIComponent(projectDir)}`);
    assert.equal(getRes.status, 200);
    const getData = await getRes.json();
    assert.equal(getData.ok, true);
    assert.equal(getData.live.liveAvailable, false);
    assert.equal(getData.live.verified, false);
    assert.equal(getData.live.contextPercent, null);
    assert.equal(getData.defaultVerdict, null);

    // Unverified UI must NOT show fake Green — Healthy & Focused; must surface Quick Check-In open
    const unverifiedHtml = renderChatHealthCoachCard({
      chatHealth: getData,
      checkinState: null,
      projectDir,
    });
    assert.match(unverifiedHtml, /Live chat metrics couldn't be verified from local files\./);
    assert.match(unverifiedHtml, /Unverified — Quick Check-In/);
    assert.match(unverifiedHtml, /id="chatHealthManualDetails"[^>]*\bopen\b/);
    assert.equal(/Green — Healthy &amp; Focused/.test(unverifiedHtml), false);

    // Manual Check-In works offline
    const postRes = await fetch(`${baseUrl}/api/chat-health/checkin`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ contextPercent: 62, compactions: 2, subagentCount: 7 }),
    });
    assert.equal(postRes.status, 200);
    const postData = await postRes.json();
    assert.equal(postData.verdict.status, 'red');
    assert.match(postData.verdict.quotaNote, /weekly quota/i);

    const manualHtml = renderChatHealthCoachCard({
      chatHealth: getData,
      checkinState: { contextPercent: 62, compactions: 2, subagentCount: 7, verdict: postData.verdict },
      projectDir,
    });
    assert.match(manualHtml, /Chat Health Coach/);
    assert.match(manualHtml, /Red — Start a Fresh Chat/);
    assert.match(manualHtml, /Copy Handoff Prompt/);

    // Explicit context_window in transcript IS verified accurately
    await fs.writeFile(
      path.join(logsDir, 'transcript.jsonl'),
      JSON.stringify({
        type: 'PLANNER_RESPONSE',
        source: 'MODEL',
        model: 'gemini-4-neon-high',
        context_window: 512000,
        input_tokens: 109600,
        cache_read_tokens: 300000,
      }) + '\n',
      'utf8'
    );
    const verifiedTranscript = await probeLocalChatHealth({ geminiDir });
    assert.equal(verifiedTranscript.liveAvailable, true);
    assert.equal(verifiedTranscript.verified, true);
    assert.equal(verifiedTranscript.contextPercent, 80);
    assert.equal(verifiedTranscript.verdict.status, 'red');
  } finally {
    await app.stop();
    await fs.rm(root, { recursive: true, force: true });
  }
});
