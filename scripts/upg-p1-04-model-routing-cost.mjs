#!/usr/bin/env node
/**
 * scripts/upg-p1-04-model-routing-cost.mjs — UPG-P1-04 模型路由与成本账本 Golden 实测。
 *
 * 用法：node scripts/upg-p1-04-model-routing-cost.mjs [--baseline-ref=121f9c7f6] [--no-baseline] [--report=<path>]
 *
 * ① 响应缓存成本：12 次重复摘要任务（4 输入×3 轮），v2 命中进程内缓存 vs 基线（git archive 临时副本）
 *    同探针 → 外呼次数/token 下降；
 * ② 任务路由（plan→planner 强模型；execute/summary→agent/summary 便宜模型）与失败回退（主 503 → 备成功）；
 * ③ 任务级账本端到端（隔离后端 + mock provider 返回 usage）：/api/ai/usage-task 与 /api/ai/usage-mine.tasks
 *    可见 taskId 归因、tokens、估算成本（¥）与状态。
 * 证据：acceptance/upgrade-2026-12-14/UPG-P1-04-MODEL-ROUTING-COST.json。
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { spawn, execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const argValue = (prefix, fallback) => {
  const hit = args.filter((a) => a.startsWith(`${prefix}=`)).pop();
  return hit ? hit.split('=').slice(1).join('=') : fallback;
};
const baselineRef = argValue('--baseline-ref', '121f9c7f6');
const noBaseline = args.includes('--no-baseline');
const reportPath = argValue('--report', path.join(ROOT, 'acceptance', 'upgrade-2026-12-14', 'UPG-P1-04-MODEL-ROUTING-COST.json'));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const AUTH = { 'Content-Type': 'application/json', Authorization: 'Bearer desktop-local' };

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

function bootstrapDb(backendRoot, dbPath) {
  if (fs.existsSync(dbPath)) return;
  const Database = require(path.join(ROOT, 'node_modules', 'better-sqlite3'));
  const db = new Database(dbPath);
  const migrationsDir = path.join(backendRoot, 'src', 'migrations');
  for (const file of fs.readdirSync(migrationsDir).filter((n) => n.endsWith('.sql')).sort()) {
    db.exec(fs.readFileSync(path.join(migrationsDir, file), 'utf8'));
  }
  db.close();
}

function writeSettings(tmpDir, mockBaseUrl) {
  const settings = {
    active_chat_model_id: 'golden-p104',
    credential_updates: { 'openai-compatible': 'golden-p104-key' },
    chat_model_presets: [{ id: 'golden-p104', label: 'P104', provider: 'openai-compatible', model: 'golden-p104-model', baseUrl: mockBaseUrl, contextWindow: 128000 }],
    model_profiles: [{ id: 'golden-p104', label: 'P104', provider: 'openai-compatible', model: 'golden-p104-model', baseUrl: mockBaseUrl, contextWindow: 128000, capabilities: ['tools'] }],
    model_role_bindings: { chat: 'golden-p104', agent: 'golden-p104', summary: 'golden-p104' },
  };
  fs.writeFileSync(path.join(tmpDir, 'ai-settings.json'), JSON.stringify(settings, null, 2));
}

async function freePort() {
  return new Promise((resolve, reject) => {
    const srv = http.createServer();
    srv.once('error', reject);
    srv.listen(0, '127.0.0.1', () => { const port = srv.address().port; srv.close(() => resolve(port)); });
  });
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
  const proc = spawn(process.execPath, [path.join(backendRoot, 'core', 'petri-server', 'server.js')], { env, stdio: ['ignore', 'pipe', 'pipe'] });
  const logs = [];
  proc.stderr.on('data', (c) => logs.push(String(c)));
  proc.stdout.on('data', (c) => logs.push(String(c)));
  const api = `http://127.0.0.1:${port}`;
  const deadline = Date.now() + 60_000;
  while (Date.now() < deadline) {
    if (proc.exitCode !== null) throw new Error(`backend exited ${proc.exitCode}: ${logs.join('').slice(-500)}`);
    try {
      const r = await fetch(`${api}/api/health`, { headers: { Authorization: AUTH.Authorization } });
      if (r.ok) return { api, proc, kill: async () => { try { proc.kill('SIGTERM'); } catch {} await new Promise((res) => { if (proc.exitCode !== null) return res(); proc.once('exit', res); setTimeout(res, 2500); }); try { proc.kill('SIGKILL'); } catch {} } };
    } catch { /* retry */ }
    await sleep(200);
  }
  try { proc.kill('SIGKILL'); } catch {}
  throw new Error(`backend not ready: ${logs.join('').slice(-500)}`);
}

function startMockProvider() {
  const captured = [];
  const server = http.createServer((req, res) => {
    if (req.method === 'POST' && req.url && req.url.includes('/chat/completions')) {
      let body = '';
      req.on('data', (c) => { body += c; });
      req.on('end', () => {
        let parsed = {};
        try { parsed = JSON.parse(body); } catch {}
        captured.push({ model: parsed.model || null, messages: parsed.messages || [] });
        req.on('error', () => {});
        res.on('error', () => {});
        res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache' });
        res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: 'P104 任务完成。' } }] })}\n\n`);
        res.write(`data: ${JSON.stringify({ choices: [{ delta: {}, finish_reason: 'stop' }] })}\n\n`);
        res.write(`data: ${JSON.stringify({ choices: [], usage: { prompt_tokens: 120, completion_tokens: 30 } })}\n\n`);
        res.write('data: [DONE]\n\n');
        res.end();
      });
      return;
    }
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end('{}');
  });
  return freePort().then((port) => new Promise((resolve) => {
    server.listen(port, '127.0.0.1', () => resolve({
      port, captured,
      async close() { try { server.closeAllConnections?.(); } catch {} await new Promise((done) => server.close(done)); },
    }));
  }));
}

async function waitTerminal(api, taskId, timeoutMs = 25_000) {
  const deadline = Date.now() + timeoutMs;
  let meta = null;
  while (Date.now() < deadline) {
    const r = await apiCall(api, 'GET', `/api/ai/agent/task/${encodeURIComponent(taskId)}/meta`);
    meta = r.json;
    const status = String((meta && (meta.agentStatus || meta.status)) || '').toLowerCase();
    if (['completed', 'failed', 'cancelled', 'error', 'done'].includes(status)) return meta;
    await sleep(250);
  }
  return meta;
}

function runCacheProbe(rootDir) {
  const out = execFileSync(process.execPath, [path.join(ROOT, 'scripts', 'lib', 'upg-p1-04-cache-probe.mjs'), `--root=${rootDir}`], {
    cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'],
  });
  const lines = out.trim().split('\n').filter(Boolean);
  return JSON.parse(lines[lines.length - 1]);
}

function prepareBaselineRoot(ref) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'petri-p104-baseline-'));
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

async function runRoutingChecks() {
  const { ModelGateway } = require(path.join(ROOT, 'core/shared-backend/llm-providers/model-gateway.js'));
  const { resolveTaskRoute } = require(path.join(ROOT, 'core/petri-server/helpers/model/task-routing.js'));
  const { callModelTask } = require(path.join(ROOT, 'core/petri-server/helpers/model/model-tasks.js'));
  const calls = [];
  const makeProvider = (name, reply) => ({
    async chat(_apiKey, body) { calls.push({ provider: name, model: body.model }); return { choices: [{ message: { role: 'assistant', content: reply } }] }; },
  });
  const profiles = [
    { id: 'strong-p', label: 'Strong', provider: 'strong', model: 'strong-model', capabilities: ['tools'] },
    { id: 'cheap-p', label: 'Cheap', provider: 'cheap', model: 'cheap-model', capabilities: ['tools'] },
  ];
  const routingSettings = {
    model_profiles: profiles,
    model_role_bindings: { chat: 'strong-p', planner: 'strong-p', agent: 'cheap-p', summary: 'cheap-p', report: 'strong-p', explanation: 'cheap-p', vision: 'cheap-p', embedding: 'cheap-p' },
    model_fallback_enabled: true,
    model_fallback_bindings: { summary: ['strong-p'] },
  };
  const gateway = new ModelGateway({
    getSettings: () => routingSettings,
    getCredential: () => 'key',
    getProvider: (name) => (name === 'strong' ? makeProvider('strong', 'strong-reply') : makeProvider('cheap', 'cheap-reply')),
  });
  const planRoute = resolveTaskRoute('plan', { gateway });
  const executeRoute = resolveTaskRoute('execute', { gateway });
  const summaryRoute = resolveTaskRoute('summary', { gateway });
  calls.length = 0;
  const planResult = await callModelTask({ taskKind: 'plan', messages: [{ role: 'user', content: '规划任务' }], telemetry: { userId: 'u-route', cache: false }, gateway });
  const summaryResult = await callModelTask({ taskKind: 'summary', messages: [{ role: 'user', content: '总结内容' }], telemetry: { userId: 'u-route', cache: false }, gateway });

  // fallback：主 503 → 备成功
  const fallbackCalls = [];
  const failingProvider = { async chat() { fallbackCalls.push('failing'); return { error: 'http_error', message: 'busy', status: 503 }; } };
  const okProvider = { async chat() { fallbackCalls.push('ok'); return { choices: [{ message: { role: 'assistant', content: 'fallback-reply' } }] }; } };
  const fallbackSettings = {
    model_profiles: [
      { id: 'fail-p', label: 'Fail Primary', provider: 'failing', model: 'expensive-model', capabilities: ['tools'] },
      { id: 'ok-p', label: 'Backup Cheap', provider: 'ok', model: 'cheap-backup-model', capabilities: ['tools'] },
    ],
    model_role_bindings: { summary: 'fail-p', chat: 'fail-p' },
    model_fallback_enabled: true,
    model_fallback_bindings: { summary: ['ok-p'] },
  };
  const fallbackGateway = new ModelGateway({
    getSettings: () => fallbackSettings,
    getCredential: () => 'key',
    getProvider: (name) => (name === 'failing' ? failingProvider : okProvider),
  });
  const fallbackResult = await callModelTask({ taskKind: 'summary', messages: [{ role: 'user', content: '需要回退的摘要' }], telemetry: { userId: 'u-route', cache: false }, gateway: fallbackGateway });
  const fallbackRouting = fallbackResult.response && fallbackResult.response.modelRouting;

  return {
    routes: {
      plan: planRoute.ok ? { role: planRoute.role, model: planRoute.primary.model, profileId: planRoute.primary.profileId, fallbacks: planRoute.fallbacks.map((f) => f.profileId) } : planRoute,
      execute: executeRoute.ok ? { role: executeRoute.role, model: executeRoute.primary.model, profileId: executeRoute.primary.profileId } : executeRoute,
      summary: summaryRoute.ok ? { role: summaryRoute.role, model: summaryRoute.primary.model, profileId: summaryRoute.primary.profileId, fallbacks: summaryRoute.fallbacks.map((f) => f.profileId) } : summaryRoute,
    },
    actualCalls: calls.slice(),
    planText: planResult.text,
    summaryText: summaryResult.text,
    fallback: {
      calls: fallbackCalls,
      text: fallbackResult.text,
      error: fallbackResult.error || null,
      routing: fallbackRouting || null,
    },
    checks: {
      planStrong: planRoute.ok && planRoute.role === 'planner' && planRoute.primary.model === 'strong-model',
      executeCheap: executeRoute.ok && executeRoute.role === 'agent' && executeRoute.primary.model === 'cheap-model',
      summaryCheap: summaryRoute.ok && summaryRoute.role === 'summary' && summaryRoute.primary.model === 'cheap-model',
      actualPlanStrong: calls.some((c) => c.provider === 'strong' && c.model === 'strong-model'),
      actualSummaryCheap: calls.some((c) => c.provider === 'cheap' && c.model === 'cheap-model'),
      fallbackRecovered: fallbackCalls.join(',') === 'failing,ok'
        && fallbackResult.error == null
        && fallbackResult.text === 'fallback-reply'
        && fallbackRouting && fallbackRouting.fallbackFrom === 'fail-p' && fallbackRouting.profileId === 'ok-p',
    },
  };
}

async function runTaskLedger() {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'petri-p104-ledger-'));
  const mock = await startMockProvider();
  let backend = null;
  try {
    backend = await spawnBackend({ backendRoot: ROOT, tmpDir, mockBaseUrl: `http://127.0.0.1:${mock.port}/v1` });
    const api = backend.api;
    const conv = await apiCall(api, 'POST', '/api/ai/conversations', { title: 'p104-ledger' });
    const conversationId = conv.json?.conversation?.id || conv.json?.data?.conversation?.id || conv.json?.data?.id;
    const start = await apiCall(api, 'POST', '/api/ai/agent', {
      conversationId,
      modelPresetId: 'golden-p104',
      messages: [{ role: 'user', content: 'P104-LEDGER 请直接回答完成。' }],
      context: { accessMode: 'read' },
    });
    const taskId = start.json?.taskId || null;
    if (!taskId) throw new Error(`agent start failed: ${JSON.stringify(start.json).slice(0, 200)}`);
    const meta = await waitTerminal(api, taskId);
    const usageRes = await apiCall(api, 'GET', `/api/ai/usage-task?taskId=${encodeURIComponent(taskId)}`);
    const mineRes = await apiCall(api, 'GET', '/api/ai/usage-mine?days=30');
    const usage = usageRes.json || {};
    const tasks = Array.isArray(mineRes.json?.tasks) ? mineRes.json.tasks : [];
    const ledgerRow = tasks.find((t) => t.taskId === taskId) || null;
    return {
      taskId,
      status: meta && (meta.agentStatus || meta.status) || null,
      providerCalls: mock.captured.length,
      usageTask: {
        status: usageRes.status, calls: usage.calls || 0, inputTokens: usage.inputTokens || 0, outputTokens: usage.outputTokens || 0,
        totalTokens: usage.totalTokens || 0, estimatedCostCny: usage.estimatedCostCny || 0, costStatus: usage.costStatus || null,
        models: Array.isArray(usage.models) ? usage.models : [], rounds: usage.rounds || 0,
      },
      usageMine: {
        status: mineRes.status, estimatedCostCny: mineRes.json?.estimated_cost_cny || 0,
        taskCount: tasks.length, ledgerRow,
      },
      checks: {
        completed: ['completed', 'done'].includes(String((meta && (meta.agentStatus || meta.status)) || '').toLowerCase()),
        attributed: (usage.calls || 0) >= 1 && (usage.inputTokens || 0) >= 100 && (usage.outputTokens || 0) >= 20,
        costPositive: Number(usage.estimatedCostCny) > 0 && usage.costStatus === 'estimated',
        listedInMine: Boolean(ledgerRow) && Number(mineRes.json?.estimated_cost_cny || 0) > 0,
      },
    };
  } finally {
    try { if (backend) await backend.kill(); } catch {}
    try { await mock.close(); } catch {}
    try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch {}
  }
}

async function main() {
  console.log('[p104] cache probe v2...');
  const cacheV2 = runCacheProbe(ROOT);
  let cacheBaseline = null;
  let baselineDir = null;
  if (!noBaseline) {
    console.log(`[p104] cache probe baseline ${baselineRef}...`);
    try {
      baselineDir = prepareBaselineRoot(baselineRef);
      cacheBaseline = runCacheProbe(baselineDir);
    } catch (error) {
      cacheBaseline = { error: String((error && error.message) || error), calls: null, totalTokens: null };
    } finally {
      if (baselineDir) { try { fs.rmSync(baselineDir, { recursive: true, force: true }); } catch {} }
    }
  }
  console.log('[p104] routing + fallback...');
  const routing = await runRoutingChecks();
  console.log('[p104] task ledger (isolated backend)...');
  const taskLedger = await runTaskLedger();

  const baselineTokens = cacheBaseline && Number.isFinite(cacheBaseline.totalTokens) ? cacheBaseline.totalTokens : null;
  const cacheReductionPct = baselineTokens && baselineTokens > 0
    ? Math.round(((baselineTokens - cacheV2.totalTokens) / baselineTokens) * 1000) / 10
    : null;
  const costEstimate = (tokens) => Math.round(((tokens) * 0.5 / 1e6 + (tokens * 0.12) * 8 / 1e6) * 1e6) / 1e6;
  const gateItems = [
    { name: 'cache_calls_reduced_vs_baseline', ok: baselineTokens != null && cacheV2.calls < cacheBaseline.calls && cacheV2.totalTokens < baselineTokens, detail: `v2 calls=${cacheV2.calls} tokens=${cacheV2.totalTokens} vs baseline calls=${cacheBaseline ? cacheBaseline.calls : null} tokens=${baselineTokens}` },
    { name: 'cache_cost_reduction_ge_50pct', ok: cacheReductionPct != null && cacheReductionPct >= 50, detail: `${cacheReductionPct}%` },
    { name: 'routing_plan_strong_execute_summary_cheap', ok: routing.checks.planStrong && routing.checks.executeCheap && routing.checks.summaryCheap && routing.checks.actualPlanStrong && routing.checks.actualSummaryCheap, detail: `plan=${routing.routes.plan?.model} execute=${routing.routes.execute?.model} summary=${routing.routes.summary?.model} calls=${JSON.stringify(routing.actualCalls)}` },
    { name: 'fallback_recovers_on_primary_failure', ok: routing.checks.fallbackRecovered, detail: `calls=${routing.fallback.calls.join('>')} routing=${routing.fallback.routing ? `${routing.fallback.routing.fallbackFrom}→${routing.fallback.routing.profileId}` : 'none'}` },
    { name: 'task_cost_attributed', ok: taskLedger.checks.completed && taskLedger.checks.attributed, detail: `status=${taskLedger.status} calls=${taskLedger.usageTask.calls} tokens=${taskLedger.usageTask.totalTokens}` },
    { name: 'task_cost_visible_positive', ok: taskLedger.checks.costPositive, detail: `¥${taskLedger.usageTask.estimatedCostCny} (${taskLedger.usageTask.costStatus})` },
    { name: 'task_ledger_recent_listed', ok: taskLedger.checks.listedInMine, detail: `tasks=${taskLedger.usageMine.taskCount} row=${taskLedger.usageMine.ledgerRow ? 'yes' : 'no'}` },
  ];
  const evidence = {
    schemaVersion: 1,
    kind: 'upg-p1-04-model-routing-cost-evidence',
    generatedAt: new Date().toISOString(),
    baselineRef,
    classification: 'deterministic_local_mock_provider_no_real_model_claim',
    metrics: {
      cacheCallsV2: cacheV2.calls,
      cacheCallsBaseline: cacheBaseline ? cacheBaseline.calls : null,
      cacheTokensV2: cacheV2.totalTokens,
      cacheTokensBaseline: baselineTokens,
      cacheReductionPct,
      cacheEstimatedCostV2Cny: costEstimate(cacheV2.totalTokens),
      cacheEstimatedCostBaselineCny: baselineTokens != null ? costEstimate(baselineTokens) : null,
      taskEstimatedCostCny: taskLedger.usageTask.estimatedCostCny,
      taskTotalTokens: taskLedger.usageTask.totalTokens,
    },
    cache: { v2: cacheV2, baseline: cacheBaseline },
    routing,
    taskLedger,
    gates: {
      allPass: gateItems.every((g) => g.ok),
      passed: gateItems.filter((g) => g.ok).length,
      total: gateItems.length,
      failed: gateItems.filter((g) => !g.ok).map((g) => g.name),
      items: gateItems,
    },
    honestGaps: [
      'mock 脚本化 provider / 确定性假 provider：验证缓存、角色路由、回退与账本机制，不代表真实模型质量或真实账单。',
      '成本为估算（AI_PRICING 定价表；未知模型按兜底价并标 costStatus=estimated），不冒充外部账单。',
      '本地模型路径/不绑定单一供应商由既有 roleBindings/ModelGateway provider 无关性覆盖，本包未接真实外部供应商。',
    ],
  };
  fs.mkdirSync(path.dirname(reportPath), { recursive: true });
  fs.writeFileSync(reportPath, JSON.stringify(evidence, null, 2) + '\n');
  console.log(JSON.stringify({ metrics: evidence.metrics, gates: evidence.gates, report: reportPath }, null, 2));
  if (!evidence.gates.allPass) process.exitCode = 1;
}

main().catch((error) => {
  console.error('[p104] fatal:', error);
  process.exitCode = 1;
});
