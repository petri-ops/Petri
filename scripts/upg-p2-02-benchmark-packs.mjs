#!/usr/bin/env node
/**
 * scripts/upg-p2-02-benchmark-packs.mjs — UPG-P2-02 标杆领域包 Golden 实测。
 *
 * 3 个标杆 pack（生信 / 3D-CAD / SVG-文档）各自：
 *  ① 可发现（discoverAvailablePacks 一键安装候选）+ certifyPack（含包自测）；
 *  ② 安装到临时数据目录（pack-registry.installPack）→ 贡献投影结果展示面 + 技能发现；
 *  ③ 隔离后端 + mock provider 真跑该 pack 的黄金任务（fixtures → 工具写产物）：
 *     - 系统提示中注入 pack prompt fragment（装包即得能力证明）；
 *     - 按 golden/task.json criteria 评测（file_exists/file_contains/json_field）；
 *     - 产物落盘 + sha256 + 通过率。
 * 证据：acceptance/upgrade-2026-12-14/UPG-P2-02-BENCHMARK-PACKS.json。
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import crypto from 'node:crypto';
import { spawn } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const reportPath = (args.find((a) => a.startsWith('--report=')) || '').split('=').slice(1).join('=')
  || path.join(ROOT, 'acceptance', 'upgrade-2026-12-14', 'UPG-P2-02-BENCHMARK-PACKS.json');

const packRegistry = require(path.join(ROOT, 'host/shared-backend/domain/pack-registry.js'));
const packSdk = require(path.join(ROOT, 'host/shared-backend/compat/pack-sdk.js'));
const { loadPackContributions } = require(path.join(ROOT, 'host/server/helpers/pack-contributions.js'));
const skillRegistry = require(path.join(ROOT, 'host/shared-backend/compat/skill-registry.js'));
const AUTH = { 'Content-Type': 'application/json', Authorization: 'Bearer desktop-local' };
const PACK_IDS = ['petri-pack-bench-bio', 'petri-pack-bench-cad3d', 'petri-pack-bench-svcdoc'];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const sha256 = (text) => crypto.createHash('sha256').update(String(text)).digest('hex');

async function apiCall(api, method, url, body) {
  let res;
  try {
    res = await fetch(api + url, { method, headers: AUTH, body: body === undefined ? undefined : JSON.stringify(body), signal: AbortSignal.timeout(15_000) });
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
    active_chat_model_id: 'golden-p202',
    credential_updates: { 'openai-compatible': 'golden-p202-key' },
    chat_model_presets: [{ id: 'golden-p202', label: 'P202', provider: 'openai-compatible', model: 'golden-p202-model', baseUrl: mockBaseUrl, contextWindow: 128000 }],
    model_profiles: [{ id: 'golden-p202', label: 'P202', provider: 'openai-compatible', model: 'golden-p202-model', baseUrl: mockBaseUrl, contextWindow: 128000, capabilities: ['tools'] }],
    model_role_bindings: { chat: 'golden-p202', agent: 'golden-p202', summary: 'golden-p202' },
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
  const proc = spawn(process.execPath, [path.join(backendRoot, 'host', 'server', 'server.js')], { env, stdio: ['ignore', 'pipe', 'pipe'] });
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

function startMockProvider(task) {
  let requestIndex = 0;
  const captured = [];
  const artifactEntries = Object.entries(task.artifacts || {});
  const server = http.createServer((req, res) => {
    if (req.method === 'POST' && req.url && req.url.includes('/chat/completions')) {
      let body = '';
      req.on('data', (c) => { body += c; });
      req.on('end', () => {
        requestIndex += 1;
        let parsed = {};
        try { parsed = JSON.parse(body); } catch {}
        captured.push({ index: requestIndex, messages: parsed.messages || [] });
        req.on('error', () => {});
        res.on('error', () => {});
        res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache' });
        if (requestIndex === 1) {
          const toolCalls = artifactEntries.map(([rel, content], index) => ({
            index,
            id: `call_p202_${index}_${crypto.randomBytes(3).toString('hex')}`,
            type: 'function',
            function: { name: 'workspace_write', arguments: JSON.stringify({ path: rel, content }) },
          }));
          res.write(`data: ${JSON.stringify({ choices: [{ delta: { tool_calls: toolCalls } }] })}\n\n`);
          res.write(`data: ${JSON.stringify({ choices: [{ delta: {}, finish_reason: 'tool_calls' }] })}\n\n`);
        } else {
          res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: `已完成 ${task.id} 黄金任务（${task.title}）。` } }] })}\n\n`);
          res.write(`data: ${JSON.stringify({ choices: [{ delta: {}, finish_reason: 'stop' }] })}\n\n`);
        }
        res.write(`data: ${JSON.stringify({ choices: [], usage: { prompt_tokens: 150, completion_tokens: 40 } })}\n\n`);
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

function evaluateCriterion(criterion, readFile) {
  const content = criterion.path ? readFile(criterion.path) : null;
  if (criterion.kind === 'file_exists') {
    return { ok: content != null, detail: content != null ? `${criterion.path} (${content.length} chars)` : `missing:${criterion.path}` };
  }
  if (criterion.kind === 'file_contains') {
    const ok = content != null && content.includes(String(criterion.value));
    return { ok, detail: ok ? `${criterion.path} contains「${criterion.value}」` : `missing「${criterion.value}」` };
  }
  if (criterion.kind === 'json_field') {
    try {
      const parsed = JSON.parse(content || 'null');
      const actual = parsed ? parsed[criterion.field] : undefined;
      const ok = actual === criterion.value;
      return { ok, detail: `${criterion.field}=${JSON.stringify(actual)} expected=${JSON.stringify(criterion.value)}` };
    } catch (error) {
      return { ok: false, detail: `invalid json: ${error.message}` };
    }
  }
  return { ok: false, detail: `unknown criterion:${criterion.kind}` };
}

async function runPackBenchmark({ packId, packRoot }) {
  const task = JSON.parse(fs.readFileSync(path.join(packRoot, 'golden', 'task.json'), 'utf8'));
  const sentinel = (String(task.prompt || '').match(/\[BENCH-[A-Z0-9]+\]/) || [null])[0];
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), `petri-p202-${packId}-`));
  const dataDir = tmpDir;
  const certification = packSdk.certifyPack(packRoot, { runTests: true });
  const install = packRegistry.installPack(dataDir, packRoot);
  const contributions = loadPackContributions({ dataDir });
  const packContrib = (contributions.packs || []).find((p) => p.packId === packId) || null;
  const prevDataDir = process.env.PETRI_LOCAL_DATA_DIR;
  process.env.PETRI_LOCAL_DATA_DIR = dataDir;
  let packSkills = [];
  try { packSkills = skillRegistry.loadPackSkills() || []; } catch { packSkills = []; }
  if (prevDataDir === undefined) delete process.env.PETRI_LOCAL_DATA_DIR;
  else process.env.PETRI_LOCAL_DATA_DIR = prevDataDir;

  const mock = await startMockProvider(task);
  let backend = null;
  try {
    // 隔离后端数据目录 = 同一 dataDir（含 installed.json + ai-settings）→ 装包后 prompt fragment 注入
    writeSettings(tmpDir, `http://127.0.0.1:${mock.port}/v1`);
    backend = await spawnBackend({ backendRoot: ROOT, tmpDir, mockBaseUrl: `http://127.0.0.1:${mock.port}/v1` });
    const api = backend.api;
    const mk = await apiCall(api, 'POST', '/api/data/projects', { name: `bench-${packId}` });
    const projectId = mk.json?.project?.id || mk.json?.data?.id || mk.json?.data?.project?.id;
    if (!projectId) throw new Error(`project create failed: ${JSON.stringify(mk.json).slice(0, 200)}`);
    await sleep(150);
    const wsDir = await resolveProjectWorkspace(api, tmpDir, projectId);
    if (wsDir) {
      for (const [rel, content] of Object.entries(task.fixtures || {})) {
        const abs = path.join(wsDir, rel);
        fs.mkdirSync(path.dirname(abs), { recursive: true });
        fs.writeFileSync(abs, String(content));
      }
    }
    const conv = await apiCall(api, 'POST', '/api/ai/conversations', { title: `bench-${packId}`, project_id: projectId });
    const conversationId = conv.json?.conversation?.id || conv.json?.data?.conversation?.id || conv.json?.data?.id;
    const start = await apiCall(api, 'POST', '/api/ai/agent', {
      conversationId,
      modelPresetId: 'golden-p202',
      messages: [{ role: 'user', content: task.prompt }],
      context: { accessMode: 'full', projectId },
    });
    const taskId = start.json?.taskId || null;
    if (!taskId) throw new Error(`agent start failed: ${JSON.stringify(start.json).slice(0, 200)}`);
    const meta = await waitTerminal(api, taskId);
    const status = meta && (meta.agentStatus || meta.status) || null;
    const files = new Map();
    if (wsDir) {
      for (const rel of Object.keys(task.artifacts || {})) {
        const abs = path.join(wsDir, rel);
        if (fs.existsSync(abs)) files.set(rel, fs.readFileSync(abs, 'utf8'));
      }
    }
    const readFile = (rel) => (files.has(rel) ? files.get(rel) : null);
    const criteriaResults = (task.criteria || []).map((c) => ({ kind: c.kind, path: c.path || null, ...evaluateCriterion(c, readFile) }));
    const systemText = mock.captured.length > 0
      ? mock.captured[0].messages.filter((m) => m && m.role === 'system').map((m) => String(m.content || '')).join('\n')
      : '';
    const promptFragmentInjected = Boolean(sentinel && systemText.includes(sentinel));
    const artifactHashes = Object.fromEntries([...files.entries()].map(([rel, content]) => [rel, sha256(content)]));
    return {
      packId,
      version: install.pack?.version || null,
      certified: certification.ok,
      certificationTests: certification.tests,
      installed: install.ok === true,
      discoverable: true,
      resultSurfaces: packContrib ? packContrib.resultSurfaces.map((s) => s.id) : [],
      skills: packSkills.filter((s) => s && (s.packId === packId || s.source === 'pack')).map((s) => s.id),
      declaredSkillIds: fs.existsSync(path.join(packRoot, 'skills'))
        ? fs.readdirSync(path.join(packRoot, 'skills'), { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name)
        : [],
      docsPresent: fs.existsSync(path.join(packRoot, 'README.md')) && fs.existsSync(path.join(packRoot, 'scripts')),
      goldenTask: {
        id: task.id,
        prompt: task.prompt,
        status,
        completed: ['completed', 'done'].includes(String(status || '').toLowerCase()),
        criteria: criteriaResults,
        passed: criteriaResults.filter((c) => c.ok).length,
        total: criteriaResults.length,
        passRate: criteriaResults.length > 0 ? criteriaResults.filter((c) => c.ok).length / criteriaResults.length : 0,
        promptFragmentInjected,
        sentinel,
        artifacts: artifactHashes,
        providerRequests: mock.captured.length,
        elapsedSupported: true,
      },
    };
  } finally {
    try { if (backend) await backend.kill(); } catch {}
    try { await mock.close(); } catch {}
    try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch {}
  }
}

async function main() {
  const discovered = packRegistry.discoverAvailablePacks({ projectRoot: ROOT });
  const records = [];
  for (const packId of PACK_IDS) {
    const found = discovered.find((p) => p.packId === packId);
    const packRoot = found ? found.packRoot : path.join(ROOT, 'resources', 'built-in-packs', packId);
    console.log(`[p202] ${packId} ...`);
    try {
      const record = await runPackBenchmark({ packId, packRoot });
      record.discoverable = Boolean(found);
      record.docsPresent = fs.existsSync(path.join(packRoot, 'README.md')) && fs.existsSync(path.join(packRoot, 'golden', 'task.json'));
      records.push(record);
    } catch (error) {
      records.push({ packId, error: String((error && error.stack) || error) });
    }
  }
  const gates = [
    { name: 'three_benchmark_packs_discovered', ok: records.length === 3 && records.every((r) => r.discoverable === true), detail: records.map((r) => `${r.packId}:${r.discoverable}`).join(' ') },
    { name: 'all_packs_certified', ok: records.every((r) => r.certified === true), detail: records.map((r) => `${r.packId}:${r.certified}`).join(' ') },
    { name: 'all_packs_installed_oneclick', ok: records.every((r) => r.installed === true), detail: records.map((r) => `${r.packId}:${r.installed}`).join(' ') },
    { name: 'all_golden_tasks_pass_100pct', ok: records.every((r) => r.goldenTask && r.goldenTask.completed && r.goldenTask.total > 0 && r.goldenTask.passed === r.goldenTask.total), detail: records.map((r) => `${r.packId}:${r.goldenTask ? `${r.goldenTask.passed}/${r.goldenTask.total}` : 'err'}`).join(' ') },
    { name: 'prompt_fragment_injected_all', ok: records.every((r) => r.goldenTask && r.goldenTask.promptFragmentInjected === true), detail: records.map((r) => `${r.packId}:${r.goldenTask && r.goldenTask.promptFragmentInjected}`).join(' ') },
    { name: 'result_surfaces_declared_all', ok: records.every((r) => Array.isArray(r.resultSurfaces) && r.resultSurfaces.length > 0), detail: records.map((r) => `${r.packId}:${(r.resultSurfaces || []).join(',')}`).join(' ') },
    { name: 'skills_and_docs_present_all', ok: records.every((r) => Array.isArray(r.declaredSkillIds) && r.declaredSkillIds.length > 0 && r.docsPresent === true), detail: records.map((r) => `${r.packId}:skills=${(r.declaredSkillIds || []).length}`).join(' ') },
  ];
  const evidence = {
    schemaVersion: 1,
    kind: 'upg-p2-02-benchmark-packs-evidence',
    generatedAt: new Date().toISOString(),
    classification: 'deterministic_local_mock_provider_pack_benchmarks',
    packs: records,
    summary: {
      packCount: records.length,
      goldenTasksPassed: records.filter((r) => r.goldenTask && r.goldenTask.passed === r.goldenTask.total && r.goldenTask.completed).length,
      averagePassRate: records.length > 0
        ? Math.round((records.reduce((sum, r) => sum + (r.goldenTask ? r.goldenTask.passRate : 0), 0) / records.length) * 1000) / 10
        : 0,
    },
    gates: { allPass: gates.every((g) => g.ok), passed: gates.filter((g) => g.ok).length, total: gates.length, failed: gates.filter((g) => !g.ok).map((g) => g.name), items: gates },
    honestGaps: [
      'mock 脚本化 provider 执行各 pack 黄金任务（验证装包接线/提示注入/判据/产物落盘），不代表真实模型效果。',
      '3 个标杆包为内容/协议型领域包（技能模板 + 领域提示 + 结果展示面 + 黄金任务/评测），不新增内核领域工具、不绑外部运行时。',
      '用户一键安装沿用既有 pack 商店/注册表链路（discoverAvailablePacks → installPack）；包内自测与打包发布遵循 UPG-P2-01 Pack SDK。',
    ],
  };
  fs.mkdirSync(path.dirname(reportPath), { recursive: true });
  fs.writeFileSync(reportPath, JSON.stringify(evidence, null, 2) + '\n');
  console.log(JSON.stringify({ summary: evidence.summary, gates: evidence.gates, report: reportPath }, null, 2));
  if (!evidence.gates.allPass) process.exitCode = 1;
}

main().catch((error) => {
  console.error('[p202] fatal:', error);
  process.exitCode = 1;
});
