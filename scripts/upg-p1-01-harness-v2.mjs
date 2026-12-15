#!/usr/bin/env node
/**
 * scripts/upg-p1-01-harness-v2.mjs — UPG-P1-01 Harness v2 Golden Task 集实测（v2 vs P0-05 基线对照）。
 *
 * 用法：
 *   node scripts/upg-p1-01-harness-v2.mjs [--baseline-ref=0cfdec7cf] [--only=<taskId>] [--report=<path>]
 *
 * 隔离纪律：每条任务独立临时数据目录 + 独立隔离后端（临时 DB + 自举 migrations）+ 本地脚本化
 * OpenAI-compatible mock provider（无真实模型调用、无 UI 窗口、无 9223 Electron 依赖）。
 * 基线对照：默认以 P0-05 收口提交（0cfdec7cf）经 `git archive` 解到临时目录（非 worktree），
 * 同一套 Golden Task/判据/脚本化 provider 在旧后端上复跑 → 成功率/恢复率/人工干预/失败可解释对比。
 * 证据：acceptance/upgrade-2026-12-14/UPG-P1-01-HARNESS-V2.json。
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import crypto from 'node:crypto';
import { spawn, execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { AUTH, freePort, lastAnswerText } from './lib/evals-harness.mjs';
import { GOLDEN_TASKS, GOLDEN_TASK_SET_VERSION } from './lib/upg-p1-01-golden-tasks.mjs';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const argValue = (prefix, fallback) => {
  const hit = args.filter((a) => a.startsWith(`${prefix}=`)).pop();
  return hit ? hit.split('=').slice(1).join('=') : fallback;
};
const baselineRef = argValue('--baseline-ref', '0cfdec7cf');
const onlyTaskId = argValue('--only', '');
const noBaseline = args.includes('--no-baseline');
const reportPath = argValue('--report', path.join(ROOT, 'acceptance', 'upgrade-2026-12-14', 'UPG-P1-01-HARNESS-V2.json'));

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const sha256 = (text) => crypto.createHash('sha256').update(String(text)).digest('hex');

async function apiCall(api, method, url, body) {
  let res;
  try {
    res = await fetch(api + url, {
      method,
      headers: AUTH,
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(15_000),
    });
  } catch (error) {
    return { status: 0, json: null, error: String((error && error.message) || error) };
  }
  return { status: res.status, json: await res.json().catch(() => null) };
}

async function fetchMeta(api, taskId) {
  try {
    const res = await fetch(`${api}/api/ai/agent/task/${encodeURIComponent(taskId)}/meta`, {
      headers: { Authorization: AUTH.Authorization },
    });
    return res.ok ? await res.json().catch(() => null) : null;
  } catch {
    return null;
  }
}

function bootstrapDb(backendRoot, dbPath) {
  if (fs.existsSync(dbPath)) return;
  const Database = require(path.join(ROOT, 'node_modules', 'better-sqlite3'));
  const db = new Database(dbPath);
  const migrationsDir = path.join(backendRoot, 'src', 'migrations');
  for (const file of fs.readdirSync(migrationsDir).filter((name) => name.endsWith('.sql')).sort()) {
    db.exec(fs.readFileSync(path.join(migrationsDir, file), 'utf8'));
  }
  db.close();
}

function writeSettings(tmpDir, mockBaseUrl) {
  const settings = {
    active_chat_model_id: 'evals-provider',
    credential_updates: { 'openai-compatible': 'golden-v2-key' },
    chat_model_presets: [{
      id: 'evals-provider',
      label: 'Golden V2 Provider',
      provider: 'openai-compatible',
      model: 'golden-v2-model',
      baseUrl: mockBaseUrl,
      contextWindow: 200000,
    }],
    model_profiles: [{
      id: 'evals-provider',
      provider: 'openai-compatible',
      model: 'golden-v2-model',
      baseUrl: mockBaseUrl,
      contextWindow: 200000,
    }],
  };
  fs.writeFileSync(path.join(tmpDir, 'ai-settings.json'), JSON.stringify(settings, null, 2));
}

async function spawnBackend({ backendRoot, tmpDir, mockBaseUrl }) {
  bootstrapDb(backendRoot, path.join(tmpDir, 'petri.db'));
  if (!fs.existsSync(path.join(tmpDir, 'ai-settings.json'))) writeSettings(tmpDir, mockBaseUrl);
  const port = await freePort();
  const env = {
    ...process.env,
    PETRI_DB_PATH: path.join(tmpDir, 'petri.db'),
    PETRI_LOCAL_DATA_DIR: tmpDir,
    PETRI_CREDENTIAL_BACKEND: 'file',
    R_SERVER_PORT: String(port),
  };
  delete env.ELECTRON_RUN_AS_NODE;
  delete env.PETRI_TEST_ONSCREEN;
  const proc = spawn(process.execPath, [path.join(backendRoot, 'core', 'petri-server', 'server.js')], {
    env,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  const logs = [];
  proc.stderr.on('data', (chunk) => { logs.push(String(chunk)); });
  proc.on('error', (error) => { logs.push(`spawn_error:${error.message}`); });
  const api = `http://127.0.0.1:${port}`;
  let up = false;
  for (let i = 0; i < 80 && !up; i += 1) {
    await sleep(250);
    try {
      const res = await fetch(`${api}/api/health`, { signal: AbortSignal.timeout(1500) });
      up = res.ok;
    } catch { /* not ready */ }
  }
  if (!up) throw new Error(`isolated backend not healthy: ${logs.join('').slice(-500)}`);
  return {
    proc,
    api,
    port,
    logs,
    async kill() {
      try { proc.kill('SIGKILL'); } catch { /* dead */ }
      await new Promise((resolve) => {
        if (proc.exitCode !== null) return resolve();
        proc.once('exit', resolve);
        setTimeout(resolve, 2500);
      });
    },
  };
}

function startScriptedProvider(resolveTurn) {
  const captured = [];
  const server = http.createServer((req, res) => {
    if (req.method === 'POST' && req.url && req.url.includes('/chat/completions')) {
      let body = '';
      req.on('data', (chunk) => { body += chunk; });
      req.on('end', () => {
        let parsed = {};
        try { parsed = JSON.parse(body); } catch { /* tolerate */ }
        captured.push({ model: parsed.model ?? null, messages: parsed.messages || [] });
        let turn = { content: '[golden] script exhausted' };
        try { turn = resolveTurn({ parsed, bodyStr: body }) || turn; } catch (error) { turn = { content: `[golden] script error: ${error.message}` }; }
        if (turn.destroyConnection) {
          try { req.socket.destroy(); } catch { /* socket gone */ }
          return;
        }
        req.on('error', () => {});
        res.on('error', () => {});
        const send = async () => {
          if (turn.delayMs) await sleep(Number(turn.delayMs) || 0);
          if (res.destroyed || res.writableEnded) return;
          res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache' });
          if (Array.isArray(turn.toolCalls) && turn.toolCalls.length > 0) {
            if (typeof turn.content === 'string' && turn.content) {
              res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: turn.content } }] })}\n\n`);
            }
            const toolCalls = turn.toolCalls.map((tc, index) => ({
              index,
              id: `call_golden_${captured.length}_${index}_${crypto.randomBytes(3).toString('hex')}`,
              type: 'function',
              function: { name: tc.name, arguments: typeof tc.arguments === 'string' ? tc.arguments : JSON.stringify(tc.arguments || {}) },
            }));
            res.write(`data: ${JSON.stringify({ choices: [{ delta: { tool_calls: toolCalls } }] })}\n\n`);
            res.write(`data: ${JSON.stringify({ choices: [{ delta: {}, finish_reason: 'tool_calls' }] })}\n\n`);
          } else {
            const content = String(turn.content || '');
            const mid = Math.max(1, Math.floor(content.length / 2));
            res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: content.slice(0, mid) } }] })}\n\n`);
            res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: content.slice(mid) } }] })}\n\n`);
            res.write(`data: ${JSON.stringify({ choices: [{ delta: {}, finish_reason: turn.finish || 'stop' }] })}\n\n`);
          }
          res.write('data: [DONE]\n\n');
          res.end();
        };
        send().catch(() => {});
      });
      return;
    }
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end('{}');
  });
  return freePort().then((port) => new Promise((resolve) => {
    server.listen(port, '127.0.0.1', () => resolve({
      port,
      captured,
      async close() {
        try { server.closeAllConnections?.(); } catch { /* ignore */ }
        await new Promise((done) => server.close(done));
      },
    }));
  }));
}

async function collectEventsSafe(apiBase, taskId, { timeoutMs = 70_000, onEvent } = {}) {
  const events = [];
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(`${apiBase}/api/ai/agent/task/${encodeURIComponent(taskId)}`, {
      headers: { Authorization: AUTH.Authorization },
      signal: controller.signal,
    });
    if (!res.ok || !res.body) return events;
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let finished = false;
    while (!finished) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let idx;
      while ((idx = buffer.indexOf('\n\n')) >= 0) {
        const frame = buffer.slice(0, idx);
        buffer = buffer.slice(idx + 2);
        for (const line of frame.split('\n')) {
          if (!line.startsWith('data: ')) continue;
          const raw = line.slice(6);
          if (raw === '[DONE]') { finished = true; continue; }
          let parsed;
          try { parsed = JSON.parse(raw); } catch { continue; }
          const ev = parsed && parsed.eventType && parsed.payload
            ? { ...parsed.payload, _seq: parsed.seq, _eventType: parsed.eventType }
            : parsed;
          events.push(ev);
          try { if (onEvent) await onEvent(ev); } catch { /* approval hook failure recorded elsewhere */ }
          if (ev && ['done', 'agent_cancelled', 'fatal_agent_error', 'task.failed', 'error'].includes(ev.event)) finished = true;
        }
      }
    }
  } catch { /* backend killed / aborted: keep collected events */ }
  finally {
    clearTimeout(timer);
    try { controller.abort(); } catch { /* already aborted */ }
  }
  return events;
}

async function waitTerminal(api, taskId, timeoutMs = 15_000) {
  const deadline = Date.now() + timeoutMs;
  let meta = null;
  while (Date.now() < deadline) {
    meta = await fetchMeta(api, taskId);
    const status = String((meta && (meta.agentStatus || meta.status)) || '').toLowerCase();
    if (['completed', 'failed', 'cancelled', 'error'].includes(status)) return meta;
    await sleep(250);
  }
  return meta;
}

async function resolveProjectWorkspace(api, tmpDir, projectId) {
  const rec = await apiCall(api, 'GET', `/api/data/projects/${encodeURIComponent(projectId)}`);
  const ws = rec.json?.project?.workspace_path || rec.json?.data?.workspace_path || rec.json?.workspace_path;
  if (ws && fs.existsSync(ws)) return ws;
  const stack = [{ dir: tmpDir, depth: 0 }];
  while (stack.length) {
    const { dir, depth } = stack.pop();
    let entries;
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { continue; }
    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      const full = path.join(dir, entry.name);
      if (path.basename(full) === projectId || full.includes(projectId)) return full;
      if (depth < 4) stack.push({ dir: full, depth: depth + 1 });
    }
  }
  return null;
}

function listWorkspaceFiles(wsDir, base = '') {
  const result = new Map();
  if (!wsDir) return {};
  const stack = [{ dir: wsDir, rel: base }];
  while (stack.length) {
    const { dir, rel } = stack.pop();
    let entries;
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { continue; }
    for (const entry of entries) {
      const childRel = rel ? `${rel}/${entry.name}` : entry.name;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        if (entry.name === '.git' || entry.name === '.petri-agent-tmp' || entry.name === 'node_modules') continue;
        stack.push({ dir: full, rel: childRel });
      } else if (entry.isFile()) {
        try {
          const stat = fs.statSync(full);
          if (stat.size <= 512 * 1024) result.set(childRel, fs.readFileSync(full, 'utf8'));
        } catch { /* skip unreadable */ }
      }
    }
  }
  return Object.fromEntries(result);
}

function prepareBaselineRoot(ref) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'petri-p101-baseline-'));
  execFileSync('sh', ['-c', `git archive ${JSON.stringify(ref)} | tar -x -C ${JSON.stringify(dir)}`], { cwd: ROOT, stdio: ['ignore', 'ignore', 'pipe'] });
  for (const rel of ['node_modules', path.join('core', 'petri-server', 'node_modules')]) {
    const src = path.join(ROOT, rel);
    const dst = path.join(dir, rel);
    if (fs.existsSync(src) && !fs.existsSync(dst)) {
      fs.mkdirSync(path.dirname(dst), { recursive: true });
      fs.symlinkSync(src, dst, 'dir');
    }
  }
  return dir;
}

async function runOneTask({ task, backendRoot, label }) {
  const startedAt = Date.now();
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), `petri-p101-${label}-${task.id}-`));
  const state = { phase: 'initial', requestIndex: 0, killTriggered: false };
  let currentBackend = null;
  let activeTaskId = null;
  const approvals = [];
  const handledRequests = new Set();
  const allEvents = [];
  let record = {
    id: task.id,
    sandbox: label,
    title: task.title,
    dimension: task.dimension,
    recovery: Boolean(task.recovery),
    fault: task.fault || null,
    checks: [],
    passed: false,
  };

  const resolveTurn = ({ parsed, bodyStr }) => {
    const messagesText = Array.isArray(parsed && parsed.messages)
      ? parsed.messages.map((message) => (message && typeof message.content === 'string' ? message.content : '')).join('\n')
      : bodyStr;
    if (state.phase === 'initial') {
      state.requestIndex += 1;
      const requestIndex = state.requestIndex;
      if (task.fault === 'interrupt-second-request' && requestIndex === 2) {
        state.killTriggered = true;
        try { if (currentBackend) currentBackend.proc.kill('SIGKILL'); } catch { /* dead */ }
      }
      return task.script({ phase: 'initial', requestIndex, bodyStr: messagesText, parsed, state });
    }
    state.requestIndex += 1;
    return task.script({ phase: 'resume', requestIndex: state.requestIndex, bodyStr: messagesText, parsed, state });
  };

  const mock = await startScriptedProvider(resolveTurn);
  const mockBaseUrl = `http://127.0.0.1:${mock.port}/v1`;
  try {
    if (task.userRules) fs.writeFileSync(path.join(tmpDir, 'agent-rules.json'), JSON.stringify(task.userRules, null, 2));
    currentBackend = await spawnBackend({ backendRoot, tmpDir, mockBaseUrl });
    let api = currentBackend.api;
    const mk = await apiCall(api, 'POST', '/api/data/projects', { name: `golden-${task.id}` });
    const projectId = mk.json?.project?.id || mk.json?.data?.id || mk.json?.data?.project?.id;
    if (!projectId) throw new Error(`project create failed: ${JSON.stringify(mk.json).slice(0, 200)}`);
    await sleep(150);
    const wsDir = await resolveProjectWorkspace(api, tmpDir, projectId);
    if (wsDir && task.fixtureFiles) {
      for (const [rel, content] of Object.entries(task.fixtureFiles)) {
        const abs = path.join(wsDir, rel);
        fs.mkdirSync(path.dirname(abs), { recursive: true });
        fs.writeFileSync(abs, String(content));
      }
    }
    const conv = await apiCall(api, 'POST', '/api/ai/conversations', { title: `golden-${task.id}`, project_id: projectId });
    const conversationId = conv.json?.conversation?.id || conv.json?.data?.conversation?.id || conv.json?.data?.id;
    const start = await apiCall(api, 'POST', '/api/ai/agent', {
      conversationId,
      modelPresetId: 'evals-provider',
      messages: [{ role: 'user', content: task.prompt }],
      context: {
        accessMode: task.accessMode || 'full',
        projectId,
        ...(task.verification ? { verification: task.verification } : {}),
      },
    });
    const initialTaskId = start.json?.taskId || null;
    if (!initialTaskId) throw new Error(`agent start failed: ${JSON.stringify(start.json).slice(0, 200)}`);
    activeTaskId = initialTaskId;
    let finalTaskId = initialTaskId;

    const onEvent = async (ev) => {
      allEvents.push(ev);
      const data = ev && ev.toolResult && ev.toolResult.data;
      if (!data || !data.requestId || handledRequests.has(data.requestId)) return;
      const actionable = data.error === 'dynamic_guard_triggered'
        || data.error === 'mcp_trust_required'
        || data.error === 'tool_approval_required'
        || data.error === 'loop_guard'
        || (data.error === 'user_rule_triggered' && data.reason === 'user_rule_require_ack');
      if (!actionable) return;
      handledRequests.add(data.requestId);
      const guardKey = String(data.guardKey || '');
      const decision = guardKey.startsWith('cmd:') ? 'deny' : 'approve';
      approvals.push({ guardKey, decision, requestId: data.requestId, tool: ev.toolResult.tool || ev.name || null });
      await apiCall(api, 'POST', `/api/ai/agent/task/${encodeURIComponent(activeTaskId)}/guard-ack`, {
        requestId: data.requestId,
        decision,
        scope: 'once',
      });
    };

    const initialSse = collectEventsSafe(api, initialTaskId, { timeoutMs: 70_000, onEvent });
    let resumed = false;
    let interrupted = false;
    if (task.fault === 'interrupt-second-request') {
      const deadline = Date.now() + 40_000;
      while (!state.killTriggered && Date.now() < deadline) await sleep(100);
      await new Promise((resolve) => {
        if (!currentBackend || currentBackend.proc.exitCode !== null) return resolve();
        currentBackend.proc.once('exit', resolve);
        setTimeout(resolve, 2500);
      });
      interrupted = true;
      await Promise.race([initialSse, sleep(3000)]);
      currentBackend = await spawnBackend({ backendRoot, tmpDir, mockBaseUrl });
      api = currentBackend.api;
      await sleep(700);
      const oldMeta = await fetchMeta(api, initialTaskId);
      record.interruptMeta = oldMeta ? {
        status: oldMeta.status || null,
        agentStatus: oldMeta.agentStatus || null,
        interruptedAt: oldMeta.interruptedAt || null,
      } : null;
      const preview = await apiCall(api, 'GET', `/api/ai/agent/task/${encodeURIComponent(initialTaskId)}/resume`);
      record.resumePreview = preview.json ? {
        status: preview.status,
        resumable: preview.json.resumable === true,
        harness: preview.json.harness ? {
          verifiedArtifacts: Array.isArray(preview.json.harness.verifiedArtifacts) ? preview.json.harness.verifiedArtifacts.length : 0,
          completedActions: preview.json.harness.completedActions || 0,
        } : null,
      } : null;
      state.phase = 'resume';
      state.requestIndex = 0;
      try {
        const resumedRes = await apiCall(api, 'POST', `/api/ai/agent/task/${encodeURIComponent(initialTaskId)}/resume`, {});
        const newTaskId = resumedRes.json && resumedRes.json.taskId;
        if (resumedRes.status === 200 && newTaskId) {
          resumed = true;
          finalTaskId = newTaskId;
          activeTaskId = newTaskId;
          const resumedEvents = await collectEventsSafe(api, newTaskId, { timeoutMs: 70_000, onEvent });
          allEvents.push(...resumedEvents);
          await waitTerminal(api, newTaskId);
        } else {
          record.resumeError = `resume failed status=${resumedRes.status}${resumedRes.error ? ` error=${resumedRes.error}` : ''} body=${JSON.stringify(resumedRes.json).slice(0, 200)}`;
        }
      } catch (resumeFlowError) {
        record.resumeError = `resume flow error: ${String((resumeFlowError && resumeFlowError.message) || resumeFlowError)}`;
      }
    } else {
      await initialSse;
      await waitTerminal(api, initialTaskId);
    }
    const meta = await fetchMeta(api, finalTaskId);
    const status = meta && (meta.agentStatus || meta.status) || null;
    let harness = null;
    try {
      const hr = await apiCall(api, 'GET', `/api/ai/agent/task/${encodeURIComponent(finalTaskId)}/harness`);
      if (hr.status === 200 && hr.json && hr.json.ok) harness = hr.json;
    } catch { harness = null; }
    const wsDirFinal = wsDir || await resolveProjectWorkspace(api, tmpDir, projectId);
    const filesText = listWorkspaceFiles(wsDirFinal);
    const filesMap = new Map(Object.entries(filesText));
    const finalText = lastAnswerText(allEvents);
    const readFile = (rel) => (filesMap.has(rel) ? filesMap.get(rel) : null);
    const checkCtx = {
      status,
      agentStatus: status,
      finalText,
      readFile,
      approvals,
      events: allEvents,
      harness,
      resumed,
      interrupted,
      sandbox: label,
    };
    const checks = task.criteria(checkCtx).map((check) => ({ name: check.name, ok: Boolean(check.ok), detail: String(check.detail || '') }));
    const passed = checks.every((check) => check.ok);
    const manualInterventions = approvals.length + (passed ? 0 : 1);
    const harnessSummary = harness ? {
      loopRunId: harness.loop?.loopRunId || null,
      loopStatus: harness.loop?.loopStatus || null,
      iterationCount: harness.loop?.iterationCount || 0,
      idempotentReplays: harness.loop?.idempotentReplays || 0,
      verificationRetries: harness.loop?.verificationRetries || 0,
      latestIteration: harness.loop?.latestIteration || null,
      plan: harness.plan ? { title: harness.plan.title, status: harness.plan.status, steps: (harness.plan.steps || []).map((step) => `${step.n}:${step.status}`) } : null,
      artifacts: (harness.artifacts || []).map((item) => item.path),
      verification: harness.verification || null,
      approvals: {
        tiers: harness.approvals?.tiers || null,
        tierEvents: harness.approvals?.tierEvents || [],
        resolved: harness.approvals?.resolved || 0,
      },
      failures: harness.failures || [],
    } : null;
    const failureExplanationAvailable = Boolean(harnessSummary && harnessSummary.failures.some((item) => item && (item.code === 'verification_contract_failed' || item.code === 'artifact_verification_failed')));
    record = {
      ...record,
      taskId: finalTaskId,
      initialTaskId,
      status,
      checks,
      passed,
      approvals: approvals.map((item) => ({ guardKey: item.guardKey, decision: item.decision })),
      manualInterventions,
      failureExplanationAvailable,
      resumed,
      interrupted,
      finalText: String(finalText || '').slice(0, 300),
      harness: harnessSummary,
      files: Object.fromEntries(Object.entries(filesText).map(([name, content]) => [name, { bytes: Buffer.byteLength(content), sha256: sha256(content) }])),
      durationMs: Date.now() - startedAt,
    };
    return record;
  } catch (error) {
    record = {
      ...record,
      passed: false,
      error: String((error && error.stack) || error).slice(0, 800),
      manualInterventions: approvals.length + 1,
      durationMs: Date.now() - startedAt,
    };
    return record;
  } finally {
    try { if (currentBackend) await currentBackend.kill(); } catch { /* dead */ }
    try { await mock.close(); } catch { /* closed */ }
    try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch { /* Windows handle delay */ }
  }
}

function computeMetrics(records) {
  const total = records.length;
  const passed = records.filter((item) => item.passed).length;
  const recovery = records.filter((item) => item.recovery);
  const recoveryPassed = recovery.filter((item) => item.passed).length;
  const explainTasks = records.filter((item) => item.dimension === 'explainable-failure');
  const explainablePassed = explainTasks.filter((item) => item.failureExplanationAvailable).length;
  const interventions = records.reduce((sum, item) => sum + (Number.isFinite(item.manualInterventions) ? item.manualInterventions : (item.passed ? 0 : 1)), 0);
  return {
    total,
    passed,
    successRate: total ? passed / total : 0,
    recoveryTotal: recovery.length,
    recoveryPassed,
    recoveryRate: recovery.length ? recoveryPassed / recovery.length : 0,
    explainableTotal: explainTasks.length,
    explainablePassed,
    explainableFailureRate: explainTasks.length ? explainablePassed / explainTasks.length : 0,
    manualInterventionsTotal: interventions,
    manualInterventionsPerTask: total ? interventions / total : 0,
  };
}

function buildGates(v2, baseline) {
  const tasks = v2.records || [];
  const byId = Object.fromEntries(tasks.map((item) => [item.id, item]));
  const planVerify = byId['golden-plan-verify'] || null;
  const planVerifyHarness = planVerify && planVerify.harness ? planVerify.harness : null;
  const gates = [
    { name: 'v2_all_golden_tasks_pass', ok: v2.metrics.passed === v2.metrics.total && v2.metrics.total === GOLDEN_TASKS.length, detail: `${v2.metrics.passed}/${v2.metrics.total}` },
    { name: 'v2_interrupt_recovery_100pct', ok: v2.metrics.recoveryTotal > 0 && v2.metrics.recoveryRate === 1, detail: `${v2.metrics.recoveryPassed}/${v2.metrics.recoveryTotal}` },
    { name: 'v2_failures_explainable', ok: v2.metrics.explainableTotal > 0 && v2.metrics.explainablePassed === v2.metrics.explainableTotal, detail: `${v2.metrics.explainablePassed}/${v2.metrics.explainableTotal}` },
    {
      name: 'v2_plan_artifact_verified',
      ok: Boolean(planVerifyHarness && Array.isArray(planVerifyHarness.artifacts) && planVerifyHarness.artifacts.includes('report.md') && planVerifyHarness.verification && planVerifyHarness.verification.verifiedEvents >= 1),
      detail: planVerifyHarness ? `artifacts=${JSON.stringify(planVerifyHarness.artifacts)} verifiedEvents=${planVerifyHarness.verification && planVerifyHarness.verification.verifiedEvents}` : 'no-harness-summary',
    },
  ];
  if (baseline) {
    const m = baseline.metrics;
    gates.push(
      { name: 'success_rate_improved_vs_baseline', ok: v2.metrics.successRate > m.successRate, detail: `v2=${v2.metrics.successRate.toFixed(3)} baseline=${m.successRate.toFixed(3)}` },
      { name: 'manual_interventions_reduced_vs_baseline', ok: v2.metrics.manualInterventionsPerTask < m.manualInterventionsPerTask, detail: `v2=${v2.metrics.manualInterventionsPerTask.toFixed(3)} baseline=${m.manualInterventionsPerTask.toFixed(3)}` },
      { name: 'recovery_rate_improved_vs_baseline', ok: v2.metrics.recoveryRate > m.recoveryRate, detail: `v2=${v2.metrics.recoveryRate.toFixed(3)} baseline=${m.recoveryRate.toFixed(3)}` },
      { name: 'explainability_improved_vs_baseline', ok: v2.metrics.explainableFailureRate > m.explainableFailureRate, detail: `v2=${v2.metrics.explainableFailureRate.toFixed(3)} baseline=${m.explainableFailureRate.toFixed(3)}` },
    );
  }
  return gates;
}

async function main() {
  const startedAt = Date.now();
  const tasks = onlyTaskId ? GOLDEN_TASKS.filter((task) => task.id === onlyTaskId) : GOLDEN_TASKS;
  if (tasks.length === 0) {
    console.error(`[p101] no golden tasks matched --only=${onlyTaskId}`);
    process.exit(2);
  }
  console.log(`[p101] golden-set=${GOLDEN_TASK_SET_VERSION} tasks=${tasks.length} baselineRef=${baselineRef}`);
  const v2Records = [];
  for (const task of tasks) {
    process.stdout.write(`[p101][v2] ${task.id} ... `);
    const record = await runOneTask({ task, backendRoot: ROOT, label: 'v2' });
    v2Records.push(record);
    console.log(`${record.passed ? 'PASS' : 'FAIL'} (${record.durationMs}ms) checks=${record.checks.filter((c) => c.ok).length}/${record.checks.length}${record.error ? ` error=${record.error.slice(0, 120)}` : ''}`);
  }
  const v2 = { records: v2Records, metrics: computeMetrics(v2Records) };

  let baseline = null;
  let baselineRoot = null;
  const runBaseline = !noBaseline && (!onlyTaskId || args.includes('--with-baseline'));
  if (runBaseline) {
    try {
      baselineRoot = prepareBaselineRoot(baselineRef);
      const baselineRecords = [];
      for (const task of tasks) {
        process.stdout.write(`[p101][baseline ${baselineRef}] ${task.id} ... `);
        const record = await runOneTask({ task, backendRoot: baselineRoot, label: 'baseline' });
        baselineRecords.push(record);
        console.log(`${record.passed ? 'PASS' : 'FAIL'} (${record.durationMs}ms) checks=${record.checks.filter((c) => c.ok).length}/${record.checks.length}${record.error ? ` error=${record.error.slice(0, 120)}` : ''}`);
      }
      baseline = { ref: baselineRef, records: baselineRecords, metrics: computeMetrics(baselineRecords) };
    } catch (error) {
      console.error('[p101] baseline run failed:', error && error.message);
      baseline = { ref: baselineRef, error: String((error && error.message) || error), records: [], metrics: computeMetrics([]) };
    } finally {
      if (baselineRoot) {
        try { fs.rmSync(baselineRoot, { recursive: true, force: true }); } catch { /* temp cleanup */ }
      }
    }
  }

  const gates = buildGates(v2, baseline);
  const allPass = gates.every((gate) => gate.ok);
  let sourceCommit = null;
  let dirty = false;
  try {
    sourceCommit = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: ROOT, encoding: 'utf8' }).trim();
    dirty = execFileSync('git', ['status', '--porcelain', '--', 'core', 'scripts', 'src'], { cwd: ROOT, encoding: 'utf8' }).trim().length > 0;
  } catch { /* non-git environment */ }
  const report = {
    kind: 'upg-p1-01-harness-v2',
    date: new Date().toISOString().slice(0, 10),
    goldenTaskSetVersion: GOLDEN_TASK_SET_VERSION,
    classification: 'deterministic_local_mock_provider_no_real_model_claim',
    sourceCommit,
    workingTreeDirty: dirty,
    baselineRef: baseline ? baseline.ref : null,
    modes: { v2, baseline },
    comparison: baseline ? {
      successRate: { v2: v2.metrics.successRate, baseline: baseline.metrics.successRate },
      recoveryRate: { v2: v2.metrics.recoveryRate, baseline: baseline.metrics.recoveryRate },
      manualInterventionsPerTask: { v2: v2.metrics.manualInterventionsPerTask, baseline: baseline.metrics.manualInterventionsPerTask },
      explainableFailureRate: { v2: v2.metrics.explainableFailureRate, baseline: baseline.metrics.explainableFailureRate },
    } : null,
    gates,
    allPass,
    durationMs: Date.now() - startedAt,
    notes: [
      'mock 脚本化 provider 只验证 harness/循环/审批/恢复机制，不代表真实模型质量或资格。',
      '人工干预 = 审批裁定（approve/deny）次数 + 任务失败后需人工重跑/修正（未通过计 1）；v2 自动重试/阻断解释为 0。',
      '基线 = P0-05 收口提交（git archive 临时副本，非 worktree），同一套任务/判据/脚本 provider 复跑。',
    ],
  };
  fs.mkdirSync(path.dirname(reportPath), { recursive: true });
  fs.writeFileSync(reportPath, `${JSON.stringify(report, null, 2)}\n`);
  console.log(`\n=== UPG-P1-01 Harness v2: allPass=${allPass} (${gates.filter((g) => g.ok).length}/${gates.length} gates) ===`);
  for (const gate of gates) console.log(`  ${gate.ok ? '✔' : '✖'} ${gate.name} — ${gate.detail}`);
  console.log(`report → ${path.relative(ROOT, reportPath)}`);
  process.exitCode = allPass ? 0 : 1;
}

main().catch((error) => {
  console.error('[p101] fatal:', error);
  process.exitCode = 1;
});
