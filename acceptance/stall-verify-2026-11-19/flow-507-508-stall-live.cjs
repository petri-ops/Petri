#!/usr/bin/env node
'use strict';

/**
 * 临时验证 flow — BLOCK-507/508 大上下文停滞恢复链「真实链行为腿」。
 *
 * 非产品代码：只在 acceptance/stall-verify-2026-11-19/ 留证，跑完即退出。
 * 形态：隔离后端（临时 DB + migrations 自举，evals-harness.spawnIsolatedBackend）
 *       + 自建 mock SSE provider（首帧 delta 后静默 > idle 阈值，模拟服务端流式停摆）
 *       + 真 agent loop / 真 model-gateway / 真 stall watchdog / 真 orchestrator。
 *
 * 与真实 deepseek 停摆的差异（诚实标注）：
 *  - 停摆是注入的（mock 连接保持静默），不是 deepseek 服务端偶发停摆；
 *  - idle 阈值用 PETRI_STREAM_STALL_IDLE_MS=3000 缩短（产品支持的 env，默认 60000），
 *    以便 3s 内判死而不是真等 60s；判据链路（看门狗→gateway→orchestrator→resume）完全真实。
 *
 * 断言：
 *  A. mock 首回合确已吐首帧 delta（emittedOutput=true 的先决条件）
 *  B. gateway 判出 stream_stalled(idle) 且 details 携带 estimatedTokens/firstTokenScaled（507 可观测）
 *  C. orchestrator 发出 agent_status/stall_resume 事件（SSE 用户侧可见）
 *  D. 该 stall_resume 事件已落 task_events（持久化真相）
 *  E. 任务未被判 failed（续跑成功收口）
 *  F. 用户侧正文零重复且与预期完整文本逐字一致
 */

const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');
const http = require('node:http');
const { execFileSync } = require('node:child_process');

const ROOT = process.cwd();
const OUT_DIR = path.join(ROOT, 'acceptance', 'stall-verify-2026-11-19');
const FULL_TEXT = '你好，这是自动续跑后的完整回答。';
const FIRST_DELTA = '你好';
const IDLE_MS = 3000;
const SILENT_HOLD_MS = 12_000; // 静默保持上限（网关应在 IDLE_MS 时判死并断开）

function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }

/** 自建 mock：首回合吐一帧后静默；续跑回合整段一次投递。 */
function startStallMock() {
  const requests = [];
  const server = http.createServer((req, res) => {
    if (!(req.method === 'POST' && String(req.url || '').includes('/chat/completions'))) {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end('{}');
      return;
    }
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => {
      let parsed = {};
      try { parsed = JSON.parse(body); } catch { /* 容忍 */ }
      const record = {
        index: requests.length,
        at: new Date().toISOString(),
        model: parsed.model ?? null,
        stream: parsed.stream ?? null,
        messageCount: Array.isArray(parsed.messages) ? parsed.messages.length : null,
        sentFirstDelta: false,
        silenceStartedAt: null,
      };
      requests.push(record);
      res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
      const send = (obj) => res.write(`data: ${JSON.stringify(obj)}\n\n`);

      if (record.index === 0) {
        // 首回合：先交付一帧可见正文（使 emittedOutput=true），随后静默（模拟服务端停摆）
        send({ choices: [{ delta: { content: FIRST_DELTA } }] });
        record.sentFirstDelta = true;
        record.silenceStartedAt = new Date().toISOString();
        const hold = setTimeout(() => { try { res.end(); } catch { /* closed */ } }, SILENT_HOLD_MS);
        res.on('close', () => clearTimeout(hold));
        return;
      }
      // 续跑回合：整段一次投递（配合已发文本游标剥离判据）
      send({ choices: [{ delta: { content: FULL_TEXT } }] });
      send({ choices: [{ delta: {}, finish_reason: 'stop' }] });
      res.write('data: [DONE]\n\n');
      res.end();
    });
  });
  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      resolve({
        port: server.address().port,
        requests,
        close: () => new Promise((r) => { try { server.closeAllConnections?.(); } catch { /* noop */ } server.close(() => r()); }),
      });
    });
  });
}

function sqliteScalar(dbPath, sql) {
  try {
    return String(execFileSync('sqlite3', [dbPath, sql], { encoding: 'utf8' })).trim();
  } catch (e) {
    return `SQLITE_ERROR: ${String(e && e.message).slice(0, 200)}`;
  }
}

async function apiCall(api, method, url, body) {
  const r = await fetch(api + url, {
    method,
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer desktop-local' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  let json = null;
  try { json = await r.json(); } catch { /* non-json */ }
  return { status: r.status, json };
}

function dig(obj, keys) {
  let cur = obj;
  for (const k of keys) {
    if (cur == null || typeof cur !== 'object') return undefined;
    cur = cur[k];
  }
  return cur;
}

(async () => {
  const assertions = [];
  const assert = (name, pass, detail) => {
    assertions.push({ name, pass: Boolean(pass), detail: String(detail == null ? '' : detail).slice(0, 400) });
    return Boolean(pass);
  };
  fs.mkdirSync(OUT_DIR, { recursive: true });

  const harness = await import(path.join(ROOT, 'scripts', 'lib', 'evals-harness.mjs'));

  let mock = null;
  let backend = null;
  let tmpDir = null;
  const payload = {};

  try {
    assert('no_onscreen_env', !process.env.PETRI_TEST_ONSCREEN, 'PETRI_TEST_ONSCREEN 必须不设（无窗纪律）');

    mock = await startStallMock();
    process.env.PETRI_EVALS_BASE_URL = `http://127.0.0.1:${mock.port}/v1`;
    assert('mock_provider_up', Number.isFinite(mock.port), `自有 mock SSE provider :${mock.port}（零外网）`);

    // idle 阈值缩短到 3s（产品 env 旋钮，默认 60000；下限 1000 由 watchdog 保护）
    process.env.PETRI_STREAM_STALL_IDLE_MS = String(IDLE_MS);

    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'stall-507-508-'));
    backend = await harness.spawnIsolatedBackend({ root: ROOT, tmpDir, mode: 'mock' });
    assert('isolated_backend_health', backend.ok === true, `隔离后端 :${backend.port}（临时 DB + migrations 自举 + 凭据 file 隔离）`);
    if (!backend.ok) { throw new Error('isolated backend not healthy'); }
    payload.backendPort = backend.port;
    payload.mockPort = mock.port;
    payload.idleThresholdMs = IDLE_MS;

    const project = await apiCall(backend.api, 'POST', '/api/data/projects', { name: 'stall-507-508' });
    const pj = project.json || {};
    const projectId = dig(pj, ['project', 'id']) || dig(pj, ['data', 'id']) || dig(pj, ['data', 'project', 'id']);
    assert('project_created', Boolean(projectId), `projectId=${projectId}`);

    const conv = await apiCall(backend.api, 'POST', '/api/ai/conversations', { title: 'stall-507-508', project_id: projectId });
    const cj = conv.json || {};
    const conversationId = dig(cj, ['conversation', 'id']) || dig(cj, ['data', 'conversation', 'id']) || dig(cj, ['data', 'id']);
    assert('conversation_created', Boolean(conversationId), `conversationId=${conversationId}`);
    if (!projectId || !conversationId) { throw new Error('project/conversation not created'); }

    const start = await apiCall(backend.api, 'POST', '/api/ai/agent', {
      conversationId,
      modelPresetId: 'evals-provider',
      messages: [{ role: 'user', content: '请简短回一句问候语。' }],
      context: { accessMode: 'full', projectId },
    });
    const taskId = dig(start.json, ['taskId']) || dig(start.json, ['data', 'taskId']);
    assert('live_task_started', Boolean(taskId), `taskId=${taskId}（HTTP ${start.status}）`);
    if (!taskId) { throw new Error('task not started'); }
    payload.taskId = taskId;
    payload.conversationId = conversationId;

    const events = await harness.collectTaskEvents(backend.api, taskId, { timeoutMs: 120_000 });
    payload.eventCount = events.length;
    payload.eventKinds = events.map((e) => e && (e.event || e._eventType)).filter(Boolean);

    // A. mock 首回合吐过首帧 delta
    const first = mock.requests[0] || {};
    assert('mock_first_turn_emitted_delta', first.sentFirstDelta === true, `mock 请求 #1 sentFirstDelta=${first.sentFirstDelta} @${first.silenceStartedAt}`);

    // B. gateway 判出 stream_stalled(idle)，且 details 携带 507 观测量
    const stallEv = events.find((e) => JSON.stringify(e).includes('stream_stalled'));
    const stallDetails = stallEv ? (dig(stallEv, ['details']) || dig(stallEv, ['error', 'details']) || {}) : {};
    payload.stallEvent = stallEv || null;
    assert('gateway_stall_detected_idle', Boolean(stallEv), stallEv ? `phase=${stallEv.phase || dig(stallDetails, ['phase']) || '?'}` : '未在事件流中看到 stream_stalled');
    const estTok = dig(stallEv || {}, ['details', 'estimatedTokens']) ?? dig(stallEv || {}, ['error', 'details', 'estimatedTokens']);
    const scaled = dig(stallEv || {}, ['details', 'firstTokenScaled']) ?? dig(stallEv || {}, ['error', 'details', 'firstTokenScaled']);
    assert('stall_details_observable_507', Number.isFinite(estTok) && Number.isFinite(scaled), `estimatedTokens=${estTok} firstTokenScaled=${scaled}`);

    // C. stall_resume 事件（agent_status/phase=stall_resume）
    const resumeEv = events.find((e) => e && e.event === 'agent_status' && e.phase === 'stall_resume');
    payload.resumeEvent = resumeEv || null;
    assert('stall_resume_event_emitted', Boolean(resumeEv), resumeEv ? `attempt=${resumeEv.attempt} message=${String(resumeEv.message || '').slice(0, 60)}` : '未出现 agent_status/stall_resume');

    // D. task_events 持久化
    const dbPath = path.join(tmpDir, 'petri.db');
    const persisted = sqliteScalar(dbPath, `SELECT COUNT(*) FROM task_events WHERE task_id='${String(taskId).replace(/'/g, "''")}' AND payload LIKE '%stall_resume%'`);
    payload.taskEventsStallResumeCount = persisted;
    assert('stall_resume_persisted_in_task_events', Number(persisted) > 0, `task_events 命中 stall_resume 行数=${persisted}`);

    // E. 任务未被判 failed
    const status = sqliteScalar(dbPath, `SELECT status || '|' || COALESCE(agent_status,'') FROM tasks WHERE id='${String(taskId).replace(/'/g, "''")}'`);
    payload.taskStatus = status;
    const statusMain = String(status).split('|')[0];
    assert('task_not_failed', statusMain !== 'failed', `tasks.status|agent_status=${status}`);

    // F. 用户侧正文零重复且逐字等于完整文本
    const finalText = harness.lastAnswerText(events);
    payload.finalText = finalText;
    payload.mockRequestCount = mock.requests.length;
    assert('resume_request_reached_mock', mock.requests.length >= 2, `mock 收到请求数=${mock.requests.length}`);
    assert('final_text_exact_once', finalText === FULL_TEXT, `finalText=${JSON.stringify(finalText)} expected=${JSON.stringify(FULL_TEXT)}`);
    assert('no_duplicated_prefix', !String(finalText).includes(FIRST_DELTA + FIRST_DELTA), `重复前缀检查：${JSON.stringify(FIRST_DELTA + FIRST_DELTA)} 未出现=${!String(finalText).includes(FIRST_DELTA + FIRST_DELTA)}`);
  } catch (e) {
    assert('flow_completed_without_exception', false, (e && e.message) || String(e));
  } finally {
    try { if (backend) await backend.cleanup(); } catch { /* already dead */ }
    try { if (mock) await mock.close(); } catch { /* already */ }
    // 证据落盘
    const evidence = {
      name: 'block507-508-stall-resume-chain',
      generatedAt: new Date().toISOString(),
      sourceCommit: (() => { try { return execFileSync('git', ['rev-parse', 'HEAD'], { cwd: ROOT, encoding: 'utf8' }).trim(); } catch { return null; } })(),
      platform: `${process.platform}/${process.arch} node ${process.version}`,
      command: 'node acceptance/stall-verify-2026-11-19/flow-507-508-stall-live.cjs',
      injection: { mode: 'mock-sse-silence-after-first-delta', idleThresholdMs: IDLE_MS, silentHoldMs: SILENT_HOLD_MS, firstDelta: FIRST_DELTA, fullText: FULL_TEXT },
      assertions,
      payload,
      mockRequests: mock ? mock.requests : [],
      pass: assertions.every((a) => a.pass),
    };
    const file = path.join(OUT_DIR, `live-${process.platform}.json`);
    fs.writeFileSync(file, JSON.stringify(evidence, null, 2), 'utf8');
    console.log(JSON.stringify({ pass: evidence.pass, file, assertions: assertions.map((a) => `${a.pass ? 'PASS' : 'FAIL'} ${a.name} — ${a.detail}`) }, null, 2));
    if (tmpDir) { try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch { /* tmp */ } }
    process.exit(evidence.pass ? 0 : 1);
  }
})();
