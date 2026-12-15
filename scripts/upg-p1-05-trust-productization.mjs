#!/usr/bin/env node
/**
 * scripts/upg-p1-05-trust-productization.mjs — UPG-P1-05 信任产品化 Golden 实测。
 *
 * 隔离后端 + mock provider 跑一条真实 Golden Path 任务（workspace_write 产出
 * trust-artifact.md）：验证 /api/ai/agent/task/:id/provenance 可读来源链
 * （输入/命令/模型/审批/文件 diff/验证 + 复现步骤）、/api/ai/agent/.../evidence-bundle
 * 导出、POST /api/ai/evidence-bundle/verify 与 scripts/evidence-bundle-verify.mjs
 * 离线校验通过、篡改内容必红、/api/ai/trust/overview 出网/凭据/权限/沙箱可见且无密钥泄漏。
 * 证据：acceptance/upgrade-2026-12-14/UPG-P1-05-TRUST-PRODUCTIZATION.json +
 *      UPG-P1-05-GOLDEN-EVIDENCE-BUNDLE.json。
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
const reportPath = argValue('--report', path.join(ROOT, 'acceptance', 'upgrade-2026-12-14', 'UPG-P1-05-TRUST-PRODUCTIZATION.json'));
const bundlePath = argValue('--bundle', path.join(ROOT, 'acceptance', 'upgrade-2026-12-14', 'UPG-P1-05-GOLDEN-EVIDENCE-BUNDLE.json'));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const AUTH = { 'Content-Type': 'application/json', Authorization: 'Bearer desktop-local' };
const SECRET_KEY = 'golden-p105-secret-key-do-not-leak';

async function apiCall(api, method, url, body) {
  let res;
  try {
    res = await fetch(api + url, {
      method,
      headers: AUTH,
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(20_000),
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
    active_chat_model_id: 'golden-p105',
    credential_updates: { 'openai-compatible': SECRET_KEY },
    chat_model_presets: [{ id: 'golden-p105', label: 'P105', provider: 'openai-compatible', model: 'golden-p105-model', baseUrl: mockBaseUrl, contextWindow: 128000 }],
    model_profiles: [{ id: 'golden-p105', label: 'P105', provider: 'openai-compatible', model: 'golden-p105-model', baseUrl: mockBaseUrl, contextWindow: 128000, capabilities: ['tools'] }],
    model_role_bindings: { chat: 'golden-p105', agent: 'golden-p105', summary: 'golden-p105' },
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
  let requestIndex = 0;
  const captured = [];
  const server = http.createServer((req, res) => {
    if (req.method === 'POST' && req.url && req.url.includes('/chat/completions')) {
      let body = '';
      req.on('data', (c) => { body += c; });
      req.on('end', () => {
        requestIndex += 1;
        let parsed = {};
        try { parsed = JSON.parse(body); } catch {}
        captured.push({ index: requestIndex, model: parsed.model || null });
        req.on('error', () => {});
        res.on('error', () => {});
        res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache' });
        if (requestIndex === 1) {
          const toolCalls = [{
            index: 0,
            id: 'call_p105_write_1',
            type: 'function',
            function: { name: 'workspace_write', arguments: JSON.stringify({ path: 'trust-artifact.md', content: '# 证据自证\n结论：可信。\n' }) },
          }];
          res.write(`data: ${JSON.stringify({ choices: [{ delta: { tool_calls: toolCalls } }] })}\n\n`);
          res.write(`data: ${JSON.stringify({ choices: [{ delta: {}, finish_reason: 'tool_calls' }] })}\n\n`);
        } else {
          res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: '已完成产物 trust-artifact.md。' } }] })}\n\n`);
          res.write(`data: ${JSON.stringify({ choices: [{ delta: {}, finish_reason: 'stop' }] })}\n\n`);
        }
        res.write(`data: ${JSON.stringify({ choices: [], usage: { prompt_tokens: 180, completion_tokens: 45 } })}\n\n`);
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

async function main() {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'petri-p105-trust-'));
  const mock = await startMockProvider();
  let backend = null;
  try {
    backend = await spawnBackend({ backendRoot: ROOT, tmpDir, mockBaseUrl: `http://127.0.0.1:${mock.port}/v1` });
    const api = backend.api;
    const mk = await apiCall(api, 'POST', '/api/data/projects', { name: 'p105-trust' });
    const projectId = mk.json?.project?.id || mk.json?.data?.id || mk.json?.data?.project?.id;
    if (!projectId) throw new Error(`project create failed: ${JSON.stringify(mk.json).slice(0, 200)}`);
    await sleep(150);
    const wsDir = await resolveProjectWorkspace(api, tmpDir, projectId);
    const conv = await apiCall(api, 'POST', '/api/ai/conversations', { title: 'p105-trust', project_id: projectId });
    const conversationId = conv.json?.conversation?.id || conv.json?.data?.conversation?.id || conv.json?.data?.id;
    const start = await apiCall(api, 'POST', '/api/ai/agent', {
      conversationId,
      modelPresetId: 'golden-p105',
      messages: [{ role: 'user', content: 'P105-TRUST 请写入 trust-artifact.md（内容含「结论：可信」）。' }],
      context: { accessMode: 'full', projectId, verification: [{ kind: 'file_exists', path: 'trust-artifact.md' }] },
    });
    const taskId = start.json?.taskId || null;
    if (!taskId) throw new Error(`agent start failed: ${JSON.stringify(start.json).slice(0, 200)}`);
    const meta = await waitTerminal(api, taskId);
    const status = meta && (meta.agentStatus || meta.status) || null;

    const provRes = await apiCall(api, 'GET', `/api/ai/agent/task/${encodeURIComponent(taskId)}/provenance?path=trust-artifact.md`);
    const provenance = provRes.json || {};
    const item = Array.isArray(provenance.items) ? provenance.items[0] : null;
    const chainSteps = item && Array.isArray(item.sourceChain) ? item.sourceChain.map((s) => s.step) : [];
    const sections = item && item.sections ? item.sections : {};
    const diff = sections.fileDiff || {};
    const fileOnDisk = wsDir ? path.join(wsDir, 'trust-artifact.md') : null;
    const fileContent = fileOnDisk && fs.existsSync(fileOnDisk) ? fs.readFileSync(fileOnDisk, 'utf8') : null;

    const bundleRes = await apiCall(api, 'GET', `/api/ai/agent/task/${encodeURIComponent(taskId)}/evidence-bundle?path=trust-artifact.md`);
    const bundle = bundleRes.json?.bundle || null;
    let verifyHttp = null;
    let verifyCli = null;
    let tamperRejected = false;
    if (bundle) {
      const vr = await apiCall(api, 'POST', '/api/ai/evidence-bundle/verify', { bundle });
      verifyHttp = vr.json?.verification || null;
      fs.mkdirSync(path.dirname(bundlePath), { recursive: true });
      fs.writeFileSync(bundlePath, JSON.stringify(bundle, null, 2) + '\n');
      try {
        const cliOut = execFileSync(process.execPath, [path.join(ROOT, 'scripts', 'evidence-bundle-verify.mjs'), bundlePath], { cwd: ROOT, encoding: 'utf8' });
        verifyCli = { exitCode: 0, result: JSON.parse(cliOut) };
      } catch (error) {
        let parsed = null;
        try { parsed = JSON.parse(String(error.stdout || '')); } catch {}
        verifyCli = { exitCode: error.status ?? 1, result: parsed };
      }
      // 篡改检测：改产物内容 → bundleHash 校验应失败（或内容 sha 不匹配）
      const tampered = {
        ...bundle,
        artifacts: bundle.artifacts.map((a) => (a.path === 'trust-artifact.md' ? { ...a, content: `${a.content || ''}\n篡改行` } : a)),
      };
      const tr = await apiCall(api, 'POST', '/api/ai/evidence-bundle/verify', { bundle: tampered });
      tamperRejected = tr.json?.verification && tr.json.verification.ok === false;
    }

    const overviewRes = await apiCall(api, 'GET', '/api/ai/trust/overview');
    const overview = overviewRes.json || {};
    const overviewText = JSON.stringify(overview);

    const checks = [
      { name: 'task_completed', ok: ['completed', 'done'].includes(String(status || '').toLowerCase()), detail: `status=${status}` },
      { name: 'artifact_on_disk', ok: Boolean(fileContent && fileContent.includes('结论：可信')), detail: fileOnDisk || 'workspace missing' },
      { name: 'provenance_readable_chain', ok: Boolean(item && item.path === 'trust-artifact.md' && chainSteps.includes('input') && chainSteps.includes('command') && chainSteps.includes('diff') && chainSteps.includes('model')), detail: `steps=${chainSteps.join(',')}` },
      { name: 'provenance_diff_available', ok: diff.available === true && Number(diff.added || 0) > 0, detail: `added=${diff.added ?? '—'} removed=${diff.removed ?? '—'} reason=${diff.reason || 'ok'}` },
      { name: 'provenance_sections_complete', ok: Boolean(sections.input && Array.isArray(sections.commands) && Array.isArray(sections.models) && Array.isArray(sections.approvals) && sections.fileDiff && Array.isArray(sections.verification)), detail: `commands=${(sections.commands || []).length} models=${(sections.models || []).length} approvals=${(sections.approvals || []).length} verification=${(sections.verification || []).length}` },
      { name: 'provenance_verified', ok: Boolean(item && item.artifact && item.artifact.verified === true), detail: `verified=${item && item.artifact ? item.artifact.verified : null} sha=${item && item.artifact && item.artifact.sha256 ? String(item.artifact.sha256).slice(0, 12) : '—'}` },
      { name: 'bundle_offline_verify_http', ok: Boolean(verifyHttp && verifyHttp.ok === true && verifyHttp.contentChecked >= 1), detail: `ok=${verifyHttp && verifyHttp.ok} contentChecked=${verifyHttp && verifyHttp.contentChecked}` },
      { name: 'bundle_offline_verify_cli', ok: Boolean(verifyCli && verifyCli.exitCode === 0 && verifyCli.result && verifyCli.result.ok === true), detail: `exit=${verifyCli && verifyCli.exitCode} ok=${verifyCli && verifyCli.result && verifyCli.result.ok}` },
      { name: 'bundle_tamper_detected', ok: tamperRejected === true, detail: `tamperRejected=${tamperRejected}` },
      { name: 'trust_overview_complete', ok: Boolean(overview.ok && overview.outbound && overview.credentials && overview.permissions && overview.sandbox && overview.permissions.total > 0), detail: `perms=${overview.permissions?.total} creds=${overview.credentials?.profilesConfigured}/${overview.credentials?.profilesTotal}` },
      { name: 'no_secret_leak', ok: overviewText.includes(SECRET_KEY) === false && JSON.stringify(bundle || {}).includes(SECRET_KEY) === false, detail: 'golden secret not present in overview/bundle' },
    ];
    const evidence = {
      schemaVersion: 1,
      kind: 'upg-p1-05-trust-productization-evidence',
      generatedAt: new Date().toISOString(),
      classification: 'deterministic_local_mock_provider_no_real_model_claim',
      taskId,
      conversationId,
      artifactPath: 'trust-artifact.md',
      provenance: {
        steps: chainSteps,
        sourceChain: item ? item.sourceChain : [],
        artifact: item ? item.artifact : null,
        sections: {
          input: sections.input || null,
          commandCount: Array.isArray(sections.commands) ? sections.commands.length : 0,
          models: Array.isArray(sections.models) ? sections.models : [],
          approvals: Array.isArray(sections.approvals) ? sections.approvals : [],
          fileDiff: diff,
          verification: Array.isArray(sections.verification) ? sections.verification : [],
        },
        reproduction: item ? item.reproduction : null,
      },
      evidenceBundle: {
        path: path.relative(ROOT, bundlePath),
        bundleHash: bundle ? bundle.bundleHash : null,
        artifactCount: bundle && Array.isArray(bundle.artifacts) ? bundle.artifacts.length : 0,
        fetchStatus: bundleRes.status,
        fetchError: bundleRes.error || (bundleRes.json && bundleRes.json.error) || null,
        verifyHttp,
        verifyCli,
      },
      trustOverview: {
        outboundWeb: overview.outbound?.webCount ?? null,
        outboundMemory: overview.outbound?.memoryCount ?? null,
        credentials: overview.credentials ? {
          backend: overview.credentials.backend,
          configuredProviders: overview.credentials.configuredProviders,
          profilesConfigured: overview.credentials.profilesConfigured,
          profilesTotal: overview.credentials.profilesTotal,
        } : null,
        permissions: overview.permissions || null,
        sandbox: overview.sandbox || null,
      },
      gates: { allPass: checks.every((c) => c.ok), passed: checks.filter((c) => c.ok).length, total: checks.length, failed: checks.filter((c) => !c.ok).map((c) => c.name), items: checks },
      honestGaps: [
        'mock 脚本化 provider 任务只验证信任面机制（来源链/证据包/离线校验/出网与权限聚合），不代表真实模型质量。',
        '凭据管理复用既有模型设置与 credential store，本包只读展示配置状态（不返回密钥）。',
        '证据包仅内联文本类小产物（≤512KB）内容；二进制/超大产物离线校验会如实标 contentMissing（不伪造）。',
      ],
    };
    fs.mkdirSync(path.dirname(reportPath), { recursive: true });
    fs.writeFileSync(reportPath, JSON.stringify(evidence, null, 2) + '\n');
    console.log(JSON.stringify({ gates: evidence.gates, bundle: evidence.evidenceBundle, report: reportPath }, null, 2));
    if (!evidence.gates.allPass) process.exitCode = 1;
  } finally {
    try { if (backend) await backend.kill(); } catch {}
    try { await mock.close(); } catch {}
    try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch {}
  }
}

main().catch((error) => {
  console.error('[p105] fatal:', error);
  process.exitCode = 1;
});
