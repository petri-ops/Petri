#!/usr/bin/env node
/**
 * BLOCK-507+508 停滞恢复链 · 第二层真实腿（真实 deepseek + >100K token 上下文）
 *
 * 形态：在线 dev 后端（:3001，真实 deepseek 预设 deepseek-chat）上建临时项目，
 * 写入大文本（约 9 万 CJK 字符），让 agent 经 workspace_read 读入 → 第二轮 LLM 请求
 * 携带 10 万+ token 的 prefill。停摆是服务端偶发，本脚本只「观察 + 断言」：
 *   ① 任务未判 failed、未要求用户手动重试
 *   ② task_events 出现 stall_resume / provider_retry（reasonCode=stream_stalled_*）
 *   ③ 已出 content 不重复
 *   ④ 无「Python 依赖模块缺失」类误导文案
 * 未复现停摆时如实记录 stallObserved=false，不把「没出错」写成「通过」。
 *
 * 零产品代码改动；不触碰他包 WIP。
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..', '..');
const OUT = HERE;
const API = process.env.PETRI_LIVE_API || 'http://127.0.0.1:3001';
const DB = process.env.PETRI_LIVE_DB || path.join(ROOT, '.petri-dev-user-data', 'data', 'petri.db');
const AUTH = { 'Content-Type': 'application/json', Authorization: 'Bearer desktop-local' };
const MODEL_PRESET = process.env.PETRI_LIVE_PRESET || 'deepseek-chat';
const LINES = Number(process.env.BIG_LINES || 900);
const LINE_CHARS = Number(process.env.BIG_LINE_CHARS || 95);
const WAIT_TASK_MS = Number(process.env.WAIT_TASK_MS || 1_200_000); // 20 min

const safe = (fn) => { try { return fn(); } catch { return null; } };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const meta = {
  leg: 'real',
  block: 'BLOCK-507+508',
  scenario: '真实 deepseek + >100K token 上下文（prefill 长、生成中途静默为服务端偶发）',
  generatedAt: new Date().toISOString(),
  platform: `${os.platform()} ${os.release()} ${os.arch()} node ${process.version}`,
  sourceCommit: safe(() => execFileSync('git', ['rev-parse', 'HEAD'], { cwd: ROOT, encoding: 'utf8' }).trim()),
  command: 'node acceptance/stall-live-2026-11-19/run-live-leg.mjs',
  api: API,
  modelPreset: MODEL_PRESET,
  bigFile: { lines: LINES, charsPerLine: LINE_CHARS },
};

async function api(method, url, body) {
  const r = await fetch(API + url, { method, headers: AUTH, body: body === undefined ? undefined : JSON.stringify(body) });
  let json = null;
  try { json = await r.json(); } catch { /* non-json */ }
  return { status: r.status, json };
}

function buildBigText() {
  const out = [];
  const topics = ['流式传输协议', '服务端 prefill 排队', '前缀缓存命中', '首 token 延迟', '生成中途静默'];
  for (let i = 1; i <= LINES; i++) {
    const n = String(i).padStart(4, '0');
    const topic = topics[i % topics.length];
    let s = `第${n}段观测记录：本轮针对${topic}在长上下文条件下的行为做逐段采样，采样序号偏${i % 97}。`;
    while (s.length < LINE_CHARS) s += `观测项${s.length}号样本保持稳定。`;
    out.push(s.slice(0, LINE_CHARS));
  }
  return out.join('\n');
}

async function collect(taskId) {
  const frames = [];
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), WAIT_TASK_MS);
  try {
    const res = await fetch(`${API}/api/ai/agent/task/${encodeURIComponent(taskId)}`, {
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

function dbEvents(taskId) {
  const rows = execFileSync('sqlite3', ['-json', DB,
    `SELECT seq, event_type, payload, created_at FROM task_events WHERE task_id='${taskId}' ORDER BY seq`],
  { encoding: 'utf8' });
  return JSON.parse(rows || '[]').map((r) => ({
    seq: r.seq, eventType: r.event_type, createdAt: r.created_at,
    payload: safe(() => JSON.parse(r.payload)) || r.payload,
  }));
}

/** 已交付正文里最长重复片段（≥40 字符判可疑重复） */
function longestRepeat(text) {
  const n = text.length;
  let best = '';
  const seen = new Map();
  for (let i = 0; i + 40 <= n; i++) {
    const key = text.slice(i, i + 40);
    if (seen.has(key)) { best = key; break; }
    seen.set(key, i);
  }
  return best;
}

const results = [];
function check(id, desc, pass, detail) {
  results.push({ id, desc, pass: Boolean(pass), detail });
  console.log(`${pass ? 'PASS' : 'FAIL'} ${id} ${desc} :: ${detail}`);
}

async function main() {
  const bigText = buildBigText();
  console.log('[live] api', API, 'bigText chars', bigText.length);

  const proj = await api('POST', '/api/data/projects', { name: 'stall-508-live' });
  const pj = proj.json || {};
  const project = pj.project || pj.data?.project || pj.data || {};
  const projectId = project.id || null;
  if (!projectId) {
    fs.writeFileSync(path.join(OUT, 'live-leg-result.json'), JSON.stringify({ meta, ok: false, reason: 'project_create_failed', http: proj }, null, 2));
    console.error('项目创建失败', JSON.stringify(proj).slice(0, 400));
    return 2;
  }
  const rec = await api('GET', `/api/data/projects/${encodeURIComponent(projectId)}`);
  const ws = rec.json?.project?.workspace_path || rec.json?.data?.workspace_path || rec.json?.workspace_path || null;
  if (!ws) {
    fs.writeFileSync(path.join(OUT, 'live-leg-result.json'), JSON.stringify({ meta, ok: false, reason: 'workspace_unresolved', projectId, http: rec }, null, 2));
    console.error('workspace 未解析', JSON.stringify(rec).slice(0, 400));
    return 2;
  }
  fs.mkdirSync(ws, { recursive: true });
  fs.writeFileSync(path.join(ws, 'big-context.txt'), bigText, 'utf8');
  console.log('[live] workspace', ws, 'file bytes', Buffer.byteLength(bigText));

  const conv = await api('POST', '/api/ai/conversations', { title: 'stall-508-live', project_id: projectId });
  const conversationId = conv.json?.conversation?.id || conv.json?.data?.conversation?.id || conv.json?.data?.id || null;
  check('R0_setup', '临时项目/大文本/会话就绪', Boolean(conversationId), `projectId=${projectId} conversationId=${conversationId} chars=${bigText.length}`);

  const started = await api('POST', '/api/ai/agent', {
    conversationId,
    modelPresetId: MODEL_PRESET,
    messages: [{
      role: 'user',
      content: '请用 workspace_read 一次性读取 big-context.txt（传 maxLines=1000，不要分段读），'
        + '然后输出 300 字以内的要点总结（5 条），不要逐行复述原文。',
    }],
    context: { accessMode: 'full', projectId },
  });
  const taskId = started.json?.taskId || started.json?.data?.taskId || null;
  check('R0_task', '真实任务已启动', Boolean(taskId), `taskId=${taskId} httpStatus=${started.status} body=${JSON.stringify(started.json).slice(0, 200)}`);
  if (!taskId) return 2;

  const t0 = Date.now();
  const frames = await collect(taskId);
  const elapsedMs = Date.now() - t0;
  const metaRes = await api('GET', `/api/ai/agent/task/${encodeURIComponent(taskId)}/meta`);
  const terminal = metaRes.json?.agentStatus || metaRes.json?.status || null;

  let text = '';
  const statusEvents = [];
  const errorEvents = [];
  const usageEvents = [];
  for (const f of frames) {
    const ev = f.ev || {};
    const d = ev.choices?.[0]?.delta?.content;
    if (typeof d === 'string') text += d;
    if (ev.event === 'agent_status') statusEvents.push({ tRelMs: f.at - t0, phase: ev.phase, reasonCode: ev.reasonCode, message: ev.message, attempt: ev.attempt });
    if (['error', 'fatal_agent_error', 'agent_cancelled'].includes(ev.event)) errorEvents.push({ tRelMs: f.at - t0, event: ev.event, message: ev.message, code: ev.code || ev.error });
    if (ev.event === 'usage' || ev.usage || ev.promptTokens) usageEvents.push({ tRelMs: f.at - t0, usage: ev.usage || ev.payload || ev });
  }

  const dbEv = dbEvents(taskId);
  const resumeEv = dbEv.filter((r) => r.payload && r.payload.phase === 'stall_resume');
  const retryEv = dbEv.filter((r) => r.payload && r.payload.phase === 'provider_retry');
  const exhaustedEv = dbEv.filter((r) => r.payload && r.payload.phase === 'stall_resume_exhausted');
  const allPayloadText = JSON.stringify(dbEv);
  const stallObserved = (resumeEv.length + retryEv.length) > 0;
  const repeat = longestRepeat(text);
  const misleading = /Python 依赖模块缺失|ModuleNotFoundError|请安装 Python 运行时/i.test(allPayloadText + text);

  check('R1_no_failed', '① 任务未判 failed', ['done', 'completed'].includes(String(terminal)) && errorEvents.length === 0,
    `terminal=${terminal} errorEvents=${errorEvents.length} elapsedMs=${elapsedMs}`);
  check('R2_stall', '② 出现 stall_resume/provider_retry', stallObserved,
    `stall_resume=${resumeEv.length} provider_retry=${retryEv.length} exhausted=${exhaustedEv.length}（false=本次未复现停摆，服务端偶发不可控）`);
  check('R3_no_duplicate', '③ 已出 content 不重复', !repeat,
    `deliveredLength=${text.length} longestRepeatedChunk=${repeat ? JSON.stringify(repeat) : 'none'}`);
  check('R4_copy_clean', '④ 无「Python 依赖模块缺失」类误导文案', !misleading,
    `misleadingHit=${misleading} stallResumeMessages=${JSON.stringify(resumeEv.map((r) => r.payload.message))}`);

  const promptTokens = usageEvents
    .map((u) => Number(u.usage?.prompt_tokens ?? u.usage?.promptTokens ?? u.promptTokens ?? 0))
    .filter((n) => Number.isFinite(n) && n > 0);
  const maxPromptTokens = promptTokens.length ? Math.max(...promptTokens) : null;
  check('R5_context_scale', '上下文量级 >100K token（真实请求）', maxPromptTokens != null && maxPromptTokens > 100_000,
    `maxPromptTokens=${maxPromptTokens} usageEvents=${usageEvents.length}`);

  const payload = {
    meta,
    ok: results.every((r) => r.pass) && stallObserved,
    stallObserved,
    env: { projectId, workspace: ws, conversationId, taskId, preset: MODEL_PRESET },
    bigFile: { path: path.join(ws, 'big-context.txt'), chars: bigText.length, bytes: Buffer.byteLength(bigText), lines: LINES },
    terminal: { agentStatus: terminal, elapsedMs },
    summary: {
      deliveredTextHead: text.slice(0, 800),
      deliveredLength: text.length,
      longestRepeatedChunk: repeat || null,
      statusEvents,
      errorEvents,
      usageEvents: usageEvents.slice(0, 8),
      maxPromptTokens,
      dbEventCount: dbEv.length,
      stallResume: resumeEv.map((r) => ({ seq: r.seq, createdAt: r.createdAt, payload: r.payload })),
      providerRetry: retryEv.map((r) => ({ seq: r.seq, createdAt: r.createdAt, payload: r.payload })),
      stallResumeExhausted: exhaustedEv.map((r) => ({ seq: r.seq, payload: r.payload })),
      dbEventTypes: dbEv.map((r) => `${r.seq}:${r.eventType}`),
    },
    results,
    note: stallObserved
      ? '真实停摆自然发生，断言按 live 证据判定'
      : '本次未复现停摆（服务端偶发不可控）：②无 stall 事件属预期，不构成通过；恢复链行为由 mock 腿覆盖',
  };
  fs.writeFileSync(path.join(OUT, 'live-leg-result.json'), JSON.stringify(payload, null, 2));
  fs.writeFileSync(path.join(OUT, 'live-leg-events.ndjson'),
    dbEv.map((r) => JSON.stringify({ seq: r.seq, eventType: r.eventType, createdAt: r.createdAt, payload: r.payload })).join('\n') + '\n');
  fs.writeFileSync(path.join(OUT, 'live-leg-sse.ndjson'),
    frames.map((f) => JSON.stringify({ tRelMs: f.at - t0, ev: { event: f.ev.event, phase: f.ev.phase, reasonCode: f.ev.reasonCode, message: f.ev.message, delta: f.ev.choices?.[0]?.delta?.content ?? undefined } })).join('\n') + '\n');
  console.log('summary', JSON.stringify({ ok: payload.ok, stallObserved, terminal, deliveredLength: text.length, maxPromptTokens, resume: resumeEv.length, retry: retryEv.length }));
  return 0;
}

main().then((c) => process.exit(c)).catch((e) => {
  console.error('live leg 异常：', e && e.stack || e);
  fs.writeFileSync(path.join(OUT, 'live-leg-result.json'), JSON.stringify({ meta, ok: false, reason: String(e && e.message || e), results }, null, 2));
  process.exit(3);
});
