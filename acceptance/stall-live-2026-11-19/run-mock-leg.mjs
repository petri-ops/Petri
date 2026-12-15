#!/usr/bin/env node
/**
 * BLOCK-507+508 停滞恢复链 · 第二层 mock 腿（隔离后端 + 脚本化 mock provider）
 *
 * 目的：真实 deepseek 停摆是服务端偶发、不可按需触发；当真实腿没复现时，
 * 用 m7-longtask-resume-live 同款「隔离后端 + 本地 mock OpenAI SSE provider」
 * 形态注入「首 delta 后静默 >60s 的流」，验证循环层续跑链真实行为：
 *   ① 任务不判 failed、不要求用户手动重试
 *   ② task_events 出现 stall_resume（reasonCode=stream_stalled_no_output）或 provider_retry
 *   ③ 已出 content 不重复（续跑重放的重复帧被吞）
 *   ④ 事件文案不含「Python 依赖模块缺失」类误导文案
 *
 * 零产品代码改动：mock provider 为本次验证自建（不改 scripts/lib/evals-harness.mjs），
 * 隔离后端复用既有 spawnIsolatedBackend（临时 DB + 文件凭据 + 独立端口）。
 */
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { spawnIsolatedBackend, freePort, AUTH } from '../../scripts/lib/evals-harness.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..', '..');
const OUT = HERE;

// 前缀/后缀取等长、字符可辨：续跑时 mock 先重放前缀再给新内容，制造「重复机会」。
const PREFIX = '甲乙丙丁戊己庚辛壬癸'; // 10 字符 = 首 delta（已交付）
const SUFFIX = '子丑寅卯辰巳午未申酉'; // 10 字符 = 续跑新增
const STALL_SILENCE_MS = Number(process.env.STALL_SILENCE_MS || 68_000); // > 看门狗 idle 60s
const WAIT_TASK_MS = Number(process.env.WAIT_TASK_MS || 240_000);

const meta = {
  leg: 'mock',
  block: 'BLOCK-507+508',
  scenario: '首 delta 后静默 >60s（看门狗 idle 段）→ 循环层自动续跑 + delta 去重',
  generatedAt: new Date().toISOString(),
  platform: `${os.platform()} ${os.release()} ${os.arch()} node ${process.version}`,
  sourceCommit: safe(() => execFileSync('git', ['rev-parse', 'HEAD'], { cwd: ROOT, encoding: 'utf8' }).trim()),
  command: `node acceptance/stall-live-2026-11-19/run-mock-leg.mjs`,
  mock: { prefix: PREFIX, suffix: SUFFIX, stallSilenceMs: STALL_SILENCE_MS },
  thresholds: { idleDefaultMs: 60_000, note: '未覆写 PETRI_STREAM_STALL_*，用产品默认阈值' },
};

function safe(fn) { try { return fn(); } catch { return null; } }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------- mock OpenAI SSE provider（自建，含静默注入） ----------
const calls = [];
async function startStallMock() {
  const port = await freePort();
  let index = 0;
  const server = http.createServer((req, res) => {
    if (!/chat\/completions/.test(String(req.url || ''))) {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end('{}');
      return;
    }
    let body = '';
    req.on('data', (c) => { body += c; });
    req.on('end', () => {
      const idx = index++;
      const rec = { idx, startedAt: Date.now(), requestBytes: body.length, stalled: idx === 0 };
      calls.push(rec);
      res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
      const send = (obj) => { try { res.write(`data: ${JSON.stringify(obj)}\n\n`); } catch { /* 已关闭 */ } };
      res.on('close', () => {
        rec.closedAt = Date.now();
        if (rec.firstDeltaAt) rec.silenceUntilCloseMs = rec.closedAt - rec.firstDeltaAt;
      });
      if (idx === 0) {
        // 首 delta 后完全静默（不写心跳）：看门狗 idle 60s 命中 → stream_stalled
        send({ choices: [{ delta: { content: PREFIX } }] });
        rec.firstDeltaAt = Date.now();
        setTimeout(() => { try { res.end(); } catch { /* ignore */ } }, STALL_SILENCE_MS);
      } else {
        // 续跑：先重放已交付前缀（模拟服务端从头重生），再给新内容
        send({ choices: [{ delta: { content: PREFIX } }] });
        setTimeout(() => {
          send({ choices: [{ delta: { content: SUFFIX } }] });
          send({ choices: [{ delta: {}, finish_reason: 'stop' }] });
          try { res.write('data: [DONE]\n\n'); res.end(); } catch { /* ignore */ }
        }, 250);
      }
    });
  });
  await new Promise((resolve) => server.listen(port, '127.0.0.1', resolve));
  return { port, calls, close: () => new Promise((r) => { server.closeAllConnections?.(); server.close(r); }) };
}

// ---------- SSE 收集（记录每帧到达时间，用于证明静默窗口真实存在） ----------
async function collect(api, taskId, { timeoutMs = WAIT_TASK_MS } = {}) {
  const frames = [];
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(`${api}/api/ai/agent/task/${encodeURIComponent(taskId)}`, {
      headers: { Authorization: AUTH.Authorization }, signal: controller.signal,
    });
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buf = '';
    let stop = false;
    while (!stop) {
      const { value, done } = await reader.read();
      if (done) break;
      buf += decoder.decode(value, { stream: true });
      let i;
      while ((i = buf.indexOf('\n\n')) >= 0) {
        const frame = buf.slice(0, i); buf = buf.slice(i + 2);
        for (const line of frame.split('\n')) {
          if (!line.startsWith('data: ')) continue;
          const raw = line.slice(6);
          if (raw === '[DONE]') { stop = true; continue; }
          try {
            const parsed = JSON.parse(raw);
            const ev = parsed && parsed.eventType && parsed.payload
              ? { ...parsed.payload, _seq: parsed.seq, _eventType: parsed.eventType }
              : parsed;
            frames.push({ at: Date.now(), ev });
            if (ev && ['done', 'error', 'agent_cancelled', 'fatal_agent_error'].includes(ev.event)) stop = true;
          } catch { /* 心跳 */ }
        }
      }
    }
  } catch (e) { if (!(e && e.name === 'AbortError')) throw e; }
  finally { clearTimeout(timer); try { controller.abort(); } catch { /* ignore */ } }
  return frames;
}

async function api(apiBase, method, url, body) {
  const r = await fetch(apiBase + url, {
    method,
    headers: AUTH,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  let json = null;
  try { json = await r.json(); } catch { /* non-json */ }
  return { status: r.status, json };
}

function dbEvents(dbPath, taskId) {
  const rows = execFileSync('sqlite3', ['-json', dbPath,
    `SELECT seq, event_type, payload, created_at FROM task_events WHERE task_id='${taskId}' ORDER BY seq`],
  { encoding: 'utf8' });
  return JSON.parse(rows || '[]').map((r) => ({
    seq: r.seq,
    eventType: r.event_type,
    createdAt: r.created_at,
    payload: safe(() => JSON.parse(r.payload)) || r.payload,
  }));
}

const results = [];
function check(id, desc, pass, detail) {
  results.push({ id, desc, pass: Boolean(pass), detail });
  console.log(`${pass ? 'PASS' : 'FAIL'} ${id} ${desc} :: ${detail}`);
}

async function main() {
  const mock = await startStallMock();
  process.env.PETRI_EVALS_BASE_URL = `http://127.0.0.1:${mock.port}/v1`;
  process.env.PETRI_EVALS_MODEL = 'stall-mock-model';
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'petri-508-live-'));
  console.log('[mock] port', mock.port, 'tmp', tmpDir);

  const backend = await spawnIsolatedBackend({ root: ROOT, tmpDir, mode: 'mock' });
  if (!backend.ok) {
    console.error('隔离后端未起来，如实失败');
    await mock.close();
    fs.writeFileSync(path.join(OUT, 'mock-leg-result.json'), JSON.stringify({ meta, ok: false, reason: 'isolated_backend_unavailable', results }, null, 2));
    process.exit(2);
  }
  console.log('[backend]', backend.api);

  try {
    const proj = await api(backend.api, 'POST', '/api/data/projects', { name: 'stall-508-mock' });
    const pj = proj.json || {};
    const projectId = pj.project?.id || pj.data?.id || pj.data?.project?.id || null;
    const conv = await api(backend.api, 'POST', '/api/ai/conversations', { title: 'stall-508-mock', project_id: projectId });
    const cj = conv.json || {};
    const conversationId = cj.conversation?.id || cj.data?.conversation?.id || cj.data?.id || null;
    check('M0_setup', '隔离后端建项目/会话', Boolean(projectId && conversationId), `projectId=${projectId} conversationId=${conversationId}`);

    const started = await api(backend.api, 'POST', '/api/ai/agent', {
      conversationId,
      modelPresetId: 'evals-provider',
      messages: [{ role: 'user', content: '请写一段短说明文本。' }],
      context: { accessMode: 'full', projectId },
    });
    const taskId = started.json?.taskId || started.json?.data?.taskId || null;
    check('M0_task', '任务已启动', Boolean(taskId), `taskId=${taskId} httpStatus=${started.status}`);
    if (!taskId) throw new Error('task_not_started');

    const t0 = Date.now();
    const frames = await collect(backend.api, taskId);
    const elapsedMs = Date.now() - t0;

    const metaRes = await api(backend.api, 'GET', `/api/ai/agent/task/${encodeURIComponent(taskId)}/meta`);
    const terminal = metaRes.json?.agentStatus || metaRes.json?.status || null;

    // 事件文本与内容装配（前端可见侧 = SSE 帧）
    let text = '';
    const statusEvents = [];
    const errorEvents = [];
    for (const f of frames) {
      const ev = f.ev || {};
      const delta = ev.choices?.[0]?.delta?.content;
      if (typeof delta === 'string') text += delta;
      if (ev.event === 'agent_status') statusEvents.push({ at: f.at, phase: ev.phase, reasonCode: ev.reasonCode, message: ev.message, attempt: ev.attempt });
      if (ev.event === 'error' || ev.event === 'fatal_agent_error' || ev.event === 'agent_cancelled') errorEvents.push({ at: f.at, ...ev });
    }

    const dbEv = dbEvents(path.join(tmpDir, 'petri.db'), taskId);
    const resumeEv = dbEv.filter((r) => r.payload && r.payload.phase === 'stall_resume');
    const retryEv = dbEv.filter((r) => r.payload && r.payload.phase === 'provider_retry');
    const exhaustedEv = dbEv.filter((r) => r.payload && r.payload.phase === 'stall_resume_exhausted');
    const allPayloadText = JSON.stringify(dbEv);

    // 静默窗口实测：mock 第 1 次请求从首 delta 到连接关闭的间隔
    const stalledCall = mock.calls.find((c) => c.stalled) || {};

    // ①②③④ 判据
    check('M1_no_failed', '① 任务未判 failed', ['done', 'completed'].includes(String(terminal)) && errorEvents.length === 0,
      `terminal=${terminal} errorEvents=${errorEvents.length} elapsedMs=${elapsedMs}`);
    check('M2_stall_signal', '② task_events 出现 stall_resume/provider_retry',
      resumeEv.length > 0 || retryEv.length > 0,
      `stall_resume=${resumeEv.length} provider_retry=${retryEv.length} exhausted=${exhaustedEv.length} mockCalls=${mock.calls.length}`);
    const reasonCodes = [...resumeEv, ...retryEv].map((r) => r.payload.reasonCode);
    check('M2b_reason_code', '② reasonCode ∈ {stream_stalled_no_output, stream_stalled_first_token}',
      reasonCodes.some((c) => ['stream_stalled_no_output', 'stream_stalled_first_token'].includes(String(c))),
      `reasonCodes=${JSON.stringify(reasonCodes)}`);
    check('M3_no_duplicate', '③ 已出 content 不重复（续跑重放前缀被吞）',
      text === PREFIX + SUFFIX,
      `deliveredText=${JSON.stringify(text)} len=${text.length} expected=${PREFIX.length + SUFFIX.length}`);
    const misleading = /Python 依赖模块缺失|ModuleNotFoundError|请安装 Python 运行时|enotfound/i.test(allPayloadText);
    check('M4_copy_clean', '④ 文案不含「Python 依赖模块缺失」类误导',
      !misleading && resumeEv.every((r) => !/Python/i.test(String(r.payload.message || ''))),
      `misleadingHit=${misleading} stallResumeMessage=${JSON.stringify(resumeEv[0]?.payload?.message || null)}`);
    check('M5_silence_real', '注：注入的静默窗口真实 >60s（看门狗 idle 命中前提）',
      Number(stalledCall.silenceUntilCloseMs) >= 60_000,
      `silenceUntilCloseMs=${stalledCall.silenceUntilCloseMs} mockCalls=${mock.calls.length}`);

    const payload = {
      meta,
      ok: results.every((r) => r.pass),
      env: { tmpDir, backendPort: backend.port, mockPort: mock.port, taskId, projectId, conversationId },
      terminal: { agentStatus: terminal, elapsedMs },
      mockCalls: mock.calls,
      summary: {
        deliveredText: text,
        deliveredLength: text.length,
        statusEvents,
        errorEvents,
        dbEventCount: dbEv.length,
        stallResume: resumeEv.map((r) => ({ seq: r.seq, createdAt: r.createdAt, payload: r.payload })),
        providerRetry: retryEv.map((r) => ({ seq: r.seq, createdAt: r.createdAt, payload: r.payload })),
        stallResumeExhausted: exhaustedEv.map((r) => ({ seq: r.seq, payload: r.payload })),
        dbEventTypes: dbEv.map((r) => `${r.seq}:${r.eventType}`),
      },
      results,
    };
    fs.writeFileSync(path.join(OUT, 'mock-leg-result.json'), JSON.stringify(payload, null, 2));
    // 事件原文摘录（不裁剪关键帧）
    const excerpt = dbEv.map((r) => JSON.stringify({ seq: r.seq, eventType: r.eventType, createdAt: r.createdAt, payload: r.payload }));
    fs.writeFileSync(path.join(OUT, 'mock-leg-events.ndjson'), excerpt.join('\n') + '\n');
    const sseExcerpt = frames.map((f) => JSON.stringify({ tRelMs: f.at - t0, ev: { event: f.ev.event, phase: f.ev.phase, reasonCode: f.ev.reasonCode, message: f.ev.message, delta: f.ev.choices?.[0]?.delta?.content ?? undefined } }));
    fs.writeFileSync(path.join(OUT, 'mock-leg-sse.ndjson'), sseExcerpt.join('\n') + '\n');

    console.log('summary', JSON.stringify({ ok: payload.ok, terminal, text, resume: resumeEv.length, retry: retryEv.length }));
    return payload.ok ? 0 : 1;
  } finally {
    await backend.cleanup().catch(() => {});
    await mock.close().catch(() => {});
  }
}

main().then((code) => process.exit(code)).catch((e) => {
  console.error('mock leg 异常：', e && e.stack || e);
  fs.writeFileSync(path.join(OUT, 'mock-leg-result.json'), JSON.stringify({ meta, ok: false, reason: String(e && e.message || e), results }, null, 2));
  process.exit(3);
});
