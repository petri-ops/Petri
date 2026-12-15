#!/usr/bin/env node
/**
 * UPG-P0-05 Golden Path 实测 flow（可重复 · 隔离数据 · 离屏无窗）。
 *
 * 链路：安装/首启 → 模型配置 → 项目/任务 → 目标 → 执行 → 审批 → 产物 → 审计/复现。
 * 自管隔离栈：临时数据根 + 隔离后端（自由端口）+ 本地确定性脚本网关
 * + Vite（:3000）+ Electron 离屏测试实例（CDP 9223，PETRI_TEST_INSTANCE=1，show:false）。
 *
 * 纪律：绝不设置 PETRI_TEST_ONSCREEN；跑完立即 kill 全部子进程并清理临时根；
 * 不触碰 `.petri-dev-user-data` 与用户主实例。证据落
 * `acceptance/upgrade-2026-12-14/UPG-P0-05-GOLDEN-PATH.json`（截图同目录）。
 *
 * 用法：node scripts/upg-p0-05-golden-path.mjs
 * 退出码：0 = allPass；1 = 有断言失败。
 */
import { createHash } from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  GOLDEN_PATH_FIXTURE,
  startGoldenGateway,
} from './upg-p0-05-golden-gateway.mjs';
import { runUiProbes } from './upg-p0-05-ui-probes.mjs';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const lib = require(path.join(ROOT, '.agents/skills/petri-dev-infra/dev-verify/lib.cjs'));
const Database = require(path.join(ROOT, 'node_modules/better-sqlite3'));
const AUTH = { Authorization: 'Bearer desktop-local', 'content-type': 'application/json' };

const CDP_PORT = 9223;
const VITE_PORT = 3000;
const APP_ORIGIN = `http://localhost:${VITE_PORT}`;
const EVIDENCE_DIR = path.join(ROOT, 'acceptance/upgrade-2026-12-14/upg-p0-05-golden-path');
const EVIDENCE_PATH = path.join(ROOT, 'acceptance/upgrade-2026-12-14/UPG-P0-05-GOLDEN-PATH.json');
const TTFR_BUDGET_MS = 300_000;
const STUB_MODEL = { id: 'golden-stub', label: 'Golden Path Stub', provider: 'openai-compatible', model: 'golden-stub-model' };

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const sha256 = (value) => createHash('sha256').update(value).digest('hex');
const safe = (value) => (typeof value === 'string' ? value : JSON.stringify(value));
const log = (msg) => console.log(`[golden-path] ${msg}`);

function freePort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.listen(0, '127.0.0.1', () => {
      const { port } = srv.address();
      srv.close(() => resolve(port));
    });
    srv.on('error', reject);
  });
}

async function httpAlive(url, timeoutMs = 1200) {
  try {
    const res = await fetch(url, { signal: AbortSignal.timeout(timeoutMs) });
    return res.ok;
  } catch {
    return false;
  }
}

async function waitFor(fn, { timeoutMs = 30_000, intervalMs = 500, label = 'wait' } = {}) {
  const deadline = Date.now() + timeoutMs;
  let last = null;
  while (Date.now() < deadline) {
    try {
      last = await fn();
      if (last) return last;
    } catch (error) {
      last = { error: error && error.message ? error.message : String(error) };
    }
    await sleep(intervalMs);
  }
  throw new Error(`timeout:${label} (${timeoutMs}ms) last=${safe(last).slice(0, 300)}`);
}

function envForChild(overrides = {}) {
  const env = { ...process.env, ...overrides };
  delete env.ELECTRON_RUN_AS_NODE;
  delete env.PETRI_TEST_ONSCREEN;
  return env;
}

function stopChild(child, signal = 'SIGTERM') {
  try { if (child && !child.killed) child.kill(signal); } catch { /* already gone */ }
}

async function main() {
  const startedAt = new Date().toISOString();
  const t0 = Date.now();
  fs.mkdirSync(EVIDENCE_DIR, { recursive: true });
  const assertions = [];
  const stages = [];
  const screenshots = [];
  const artifacts = {};
  const uiProbes = {};
  let allPass = true;
  let welcomeReadyAt = null;
  let firstVerifiedResultAt = null;
  let tmpDir = null;
  let backend = null;
  let vite = null;
  let electron = null;
  let gateway = null;
  let client = null;
  let dbRead = null;

  const check = (name, pass, detail = '') => {
    const ok = Boolean(pass);
    if (!ok) allPass = false;
    assertions.push({ name, pass: ok, detail: String(detail).slice(0, 700) });
    log(`${ok ? 'PASS' : 'FAIL'} ${name} — ${String(detail).slice(0, 200)}`);
    return ok;
  };
  const stage = (name, pass, detail = '') => {
    const at = Date.now();
    stages.push({
      name,
      pass: Boolean(pass),
      at: new Date(at).toISOString(),
      msSinceStart: at - t0,
      msSinceWelcome: welcomeReadyAt ? at - welcomeReadyAt : null,
      detail: String(detail).slice(0, 400),
    });
    log(`STAGE ${name}${pass ? '' : ' (FAIL)'} — ${String(detail).slice(0, 160)}`);
  };
  const snap = async (name) => {
    const pngName = name.endsWith('.png') ? name : `${name}.png`;
    const webpName = pngName.replace(/\.png$/i, '.webp');
    try {
      await lib.screenshotPng(client, EVIDENCE_DIR, pngName);
      const src = path.join(EVIDENCE_DIR, pngName);
      const dst = path.join(EVIDENCE_DIR, webpName);
      let finalName = pngName;
      try {
        const conv = spawnSync('cwebp', ['-quiet', '-q', '68', '-resize', '1200', '0', src, '-o', dst], { encoding: 'utf8' });
        if (conv.status === 0 && fs.existsSync(dst)) {
          fs.rmSync(src, { force: true });
          finalName = webpName;
        }
      } catch { /* 无 cwebp 则保留 PNG（诚实降级） */ }
      screenshots.push({ name: finalName, ok: true });
    } catch (error) {
      screenshots.push({ name: webpName, ok: false, detail: `screenshot_unavailable: ${error && error.message ? error.message : String(error)}` });
    }
  };

  const api = (base) => async (method, endpoint, body) => {
    const res = await fetch(base + endpoint, {
      method,
      headers: AUTH,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    const json = await res.json().catch(() => null);
    return { status: res.status, ok: res.ok, json };
  };
  let callApi = null;

  try {
    // ── 前置：端口/环境干净 ──
    if (await httpAlive(`http://127.0.0.1:${VITE_PORT}/`)) {
      throw new Error(`vite port ${VITE_PORT} already in use — 停掉现有 dev 栈后再跑（本 flow 自管隔离栈）`);
    }
    if (await httpAlive(`http://127.0.0.1:${CDP_PORT}/json/version`)) {
      throw new Error(`CDP port ${CDP_PORT} already in use — kill 遗留测试实例后再跑`);
    }
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'petri-upg-p005-'));
    const dbPath = path.join(tmpDir, 'petri.db');
    const dataDir = tmpDir;
    const bootDb = new Database(dbPath);
    const migrationsDir = path.join(ROOT, 'src', 'migrations');
    for (const file of fs.readdirSync(migrationsDir).filter((name) => name.endsWith('.sql')).sort()) {
      bootDb.exec(fs.readFileSync(path.join(migrationsDir, file), 'utf8'));
    }
    bootDb.close();

    // ── 本地确定性脚本网关 ──
    gateway = await startGoldenGateway();
    check('gateway_started', gateway.port > 0, gateway.baseUrl);

    // ── 隔离后端 ──
    const backendPort = await freePort();
    const apiBase = `http://127.0.0.1:${backendPort}`;
    callApi = api(apiBase);
    backend = spawn(process.execPath, [path.join(ROOT, 'core/petri-server/server.js')], {
      cwd: ROOT,
      env: envForChild({
        PETRI_DB_PATH: dbPath,
        PETRI_LOCAL_DATA_DIR: dataDir,
        R_SERVER_PORT: String(backendPort),
      }),
      stdio: ['ignore', 'ignore', 'pipe'],
    });
    backend.stderr.on('data', (chunk) => {
      const text = String(chunk);
      if (/Error|EADDRINUSE/.test(text)) log(`[backend:ERR] ${text.slice(0, 200)}`);
    });
    await waitFor(async () => (await callApi('GET', '/api/health')).ok, { timeoutMs: 30_000, label: 'backend_health' });
    const onboarding0 = await callApi('GET', '/api/app/onboarding-status');
    check('fresh_install_no_model_configured', onboarding0.json?.steps?.modelConfigured === false,
      JSON.stringify(onboarding0.json?.steps || null));

    // ── Vite dev server ──
    const viteBin = path.join(ROOT, 'frontend/node_modules/vite/bin/vite.js');
    vite = spawn(process.execPath, [viteBin, '--host', '127.0.0.1', '--port', String(VITE_PORT), '--strictPort'], {
      cwd: path.join(ROOT, 'frontend'),
      env: envForChild(),
      stdio: ['ignore', 'ignore', 'pipe'],
    });
    await waitFor(async () => httpAlive(`http://127.0.0.1:${VITE_PORT}/`, 1000), { timeoutMs: 40_000, label: 'vite_ready' });
    check('vite_ready', true, `http://localhost:${VITE_PORT}`);

    // ── Electron 离屏测试实例（show:false；绝不设 PETRI_TEST_ONSCREEN）──
    electron = spawn(process.execPath, [path.join(ROOT, 'node_modules/electron/cli.js'), '.', '--dev', `--remote-debugging-port=${CDP_PORT}`], {
      cwd: ROOT,
      env: envForChild({
        PETRI_TEST_INSTANCE: '1',
        PETRI_ELECTRON_USER_DATA_DIR: path.join(tmpDir, 'electron-ud'),
        PETRI_DB_PATH: dbPath,
        PETRI_LOCAL_DATA_DIR: dataDir,
        R_SERVER_PORT: String(backendPort),
        PETRI_RENDERER_DEV_URL: APP_ORIGIN,
        PETRI_ELECTRON_LOG_PATH: path.join(tmpDir, 'electron.log'),
      }),
      stdio: ['ignore', 'ignore', 'pipe'],
    });
    electron.stderr.on('data', (chunk) => {
      const text = String(chunk);
      if (/Error|failed/i.test(text)) log(`[electron:ERR] ${text.slice(0, 200)}`);
    });
    // pollTargets 在 /json 返回空数组时也会立即返回——必须轮询到 page target 出现
    const pages = await waitFor(async () => {
      const targets = await lib.pollTargets({ port: CDP_PORT, timeoutMs: 3000 });
      const list = lib.filterPageTargets(targets, /^http:\/\/localhost:3000\//);
      return list.length ? list : null;
    }, { timeoutMs: 90_000, intervalMs: 600, label: 'cdp_page_target' });
    const target = await lib.selectPageTarget(pages, {
      probe: async (c) => lib.evalJs(c, `!!document.querySelector('[aria-label="欢迎页"]')`).catch(() => false),
    });
    client = await lib.connectTarget(target);
    const evalJs = (expr, timeoutMs = 30_000) => lib.evalJs(client, expr, timeoutMs);
    const bodyText = () => evalJs('document.body.innerText');

    const waitWelcome = async (timeoutMs = 30_000) => waitFor(async () => {
      const ready = await evalJs(`!!document.querySelector('[aria-label="欢迎页"]') && !!document.querySelector('[data-testid="composer-input"]')`).catch(() => false);
      return ready ? true : null;
    }, { timeoutMs, intervalMs: 400, label: 'welcome_ready' });

    const typeText = async (text, send = false) => {
      const typed = await evalJs(`(function(){
        var ta = document.querySelector('[data-testid="composer-input"]');
        if (!ta) return 'no_textarea';
        var setter = Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value').set;
        setter.call(ta, ${JSON.stringify(text)});
        ta.dispatchEvent(new Event('input', { bubbles: true }));
        return 'typed:' + ta.value.length;
      })()`);
      if (typed !== `typed:${text.length}`) throw new Error(`type_failed:${typed}`);
      if (!send) return;
      const clicked = await evalJs(`(function(){
        var b = document.querySelector('[data-testid="chat-send"]');
        if (!b) return 'send_button_missing';
        if (b.disabled) return 'send_button_disabled';
        b.click();
        return 'clicked';
      })()`);
      if (clicked !== 'clicked') throw new Error(`send_failed:${clicked}`);
    };
    const typeAndSend = (text) => typeText(text, true);

    await waitWelcome(60_000);
    welcomeReadyAt = Date.now();
    stage('1_首启', true, 'welcome + composer 可见');

    // ── Stage 1：首启 + UI-755 首跑守卫（未配模型拦截 → 直达设置 / 项目管理入口）──
    const s1 = JSON.parse(await evalJs(`JSON.stringify({
      composerVisible: (function(){ var t=document.querySelector('[data-testid="composer-input"]'); return !!t && t.offsetParent !== null; })(),
      projectsEntry: !!document.querySelector('[data-testid="projects-entry"]'),
      projectsEntryText: (document.querySelector('[data-testid="projects-entry"]')||{}).textContent || '',
    })`));
    check('S1_welcome_composer_visible', s1.composerVisible, JSON.stringify(s1));
    check('S1_projects_entry_present', s1.projectsEntry && s1.projectsEntryText.includes('项目管理'), s1.projectsEntryText.trim());
    check('S1_onboarding_model_false', onboarding0.json?.steps?.modelConfigured === false, JSON.stringify(onboarding0.json?.steps || null));
    await snap('01-welcome-first-run.png');

    // 首启身份揭示（FirstRunRoleReveal）：必须显式点「开始使用」才关闭
    const revealStart = await evalJs(`(function(){ var b=document.querySelector('[data-testid="role-reveal-start"]'); if(!b) return 'absent'; b.click(); return 'clicked'; })()`).catch(() => 'absent');
    if (revealStart === 'clicked') {
      await waitFor(async () => (await evalJs(`!!document.querySelector('[data-testid="role-reveal"]')`).catch(() => false)) === false ? true : null,
        { timeoutMs: 10_000, intervalMs: 300, label: 'role_reveal_dismiss' });
      check('S1_first_run_reveal_dismissed', true, 'role-reveal-start clicked');
    } else {
      check('S1_first_run_reveal_dismissed', false, 'role-reveal-start 未找到（首启身份揭示缺席）');
    }
    await snap('01b-welcome-ready.png');

    let modelBlock = false;
    for (let attempt = 0; attempt < 12 && !modelBlock; attempt += 1) {
      await typeAndSend('UPG-P0-05 首启守卫探针：未配模型应先拦截。');
      await sleep(450);
      modelBlock = await evalJs(`!!document.querySelector('[data-testid="no-model-block"]')`).catch(() => false);
      if (!modelBlock) {
        await evalJs(`(function(){ var ta=document.querySelector('[data-testid="composer-input"]'); if(!ta) return false; var setter=Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype,'value').set; setter.call(ta,''); ta.dispatchEvent(new Event('input',{bubbles:true})); return true; })()`).catch(() => false);
        await sleep(500);
      }
    }
    const blockInfo = JSON.parse(await evalJs(`JSON.stringify({
      present: !!document.querySelector('[data-testid="no-model-block"]'),
      text: (document.querySelector('[data-testid="no-model-block"]')||{}).textContent || '',
      hasOpenSettings: !!document.querySelector('[data-testid="open-settings"]'),
    })`));
    check('S1_no_model_guard_blocks_send', modelBlock && blockInfo.text.includes('还没有配置模型'), JSON.stringify(blockInfo));
    check('S1_guard_has_open_settings_action', blockInfo.hasOpenSettings, 'data-testid=open-settings');
    await snap('02-no-model-guard.png');
    if (modelBlock) {
      await evalJs(`(function(){ var b=document.querySelector('[data-testid="open-settings"]'); if(!b) return false; b.click(); return true; })()`);
      const onSettings = await waitFor(async () => {
        const p = await evalJs('location.pathname').catch(() => '');
        return p === '/settings' ? true : null;
      }, { timeoutMs: 20_000, intervalMs: 400, label: 'navigate_settings' });
      check('S1_open_settings_navigates', onSettings === true, 'location.pathname=/settings');
    }
    // 回到欢迎页（未配模型态），准备模型配置
    await evalJs(`location.href = ${JSON.stringify(`${APP_ORIGIN}/?test=1`)}; 'go'`);
    await waitWelcome();
    stage('1_首启_guard', true, '未配模型前置拦截 + 直达设置 + 项目管理入口');

    // ── Stage 2：模型配置（产品设置 API：预设 + 凭据 + 生效校验）──
    const saveSettings = await callApi('POST', '/api/ai/settings', {
      active_chat_model_id: STUB_MODEL.id,
      chat_model_presets: [{
        id: STUB_MODEL.id,
        label: STUB_MODEL.label,
        provider: STUB_MODEL.provider,
        model: STUB_MODEL.model,
        baseUrl: gateway.baseUrl,
        contextWindow: 200000,
      }],
      model_profiles: [{
        id: STUB_MODEL.id,
        label: STUB_MODEL.label,
        provider: STUB_MODEL.provider,
        protocol: 'openai-compatible',
        model: STUB_MODEL.model,
        baseUrl: gateway.baseUrl,
        credentialRef: `provider:${STUB_MODEL.provider}`,
        capabilities: ['tools', 'embedding'],
        roles: ['chat', 'agent', 'planner', 'vision', 'summary', 'report', 'explanation'],
        contextWindow: 200000,
      }],
      credential_updates: { [STUB_MODEL.provider]: 'golden-local-key' },
    });
    check('S2_settings_saved', saveSettings.ok && saveSettings.json?.status === 'ok', JSON.stringify(saveSettings.json || {}).slice(0, 200));
    const onboarding1 = await callApi('GET', '/api/app/onboarding-status');
    check('S2_model_configured_true', onboarding1.json?.steps?.modelConfigured === true, JSON.stringify(onboarding1.json?.steps || null));
    stage('2_模型配置', onboarding1.json?.steps?.modelConfigured === true, `model=${STUB_MODEL.provider}/${STUB_MODEL.model} → onboarding-status modelConfigured=true`);

    // ── Stage 3：项目/任务（API 建项目 → UI 选择器选中）──
    const created = await callApi('POST', '/api/data/projects', { name: 'UPG-P0-05 黄金路径', modality: 'general' });
    const project = created.json?.project || null;
    check('S3_project_created', created.ok && Boolean(project && project.id), JSON.stringify(created.json || {}).slice(0, 200));
    const projectId = project.id;
    const workspacePath = project.workspace_path || project.workspacePath || null;
    if (!workspacePath) throw new Error(`project workspace_path missing: ${JSON.stringify(project).slice(0, 300)}`);
    artifacts.workspacePath = workspacePath;
    // 刷新欢迎页拿最新项目列表；展开选择器并点选项目（真实 UI 路径）
    await evalJs(`location.href = ${JSON.stringify(`${APP_ORIGIN}/?test=1`)}; 'go'`);
    await waitWelcome();
    await waitFor(async () => {
      const t = await evalJs(`(document.querySelector('button[aria-label="选择项目"]')||{}).textContent || ''`).catch(() => '');
      return t && !t.includes('加载中') ? true : null;
    }, { timeoutMs: 20_000, intervalMs: 400, label: 'projects_loaded' });
    await evalJs(`(function(){ var b=document.querySelector('button[aria-label="选择项目"]'); if(!b) return false; b.click(); return true; })()`);
    await waitFor(async () => (await evalJs(`!!document.querySelector('[role="listbox"][aria-label="工作区列表"]')`).catch(() => false)) ? true : null,
      { timeoutMs: 10_000, intervalMs: 300, label: 'project_picker_open' });
    const picked = await waitFor(async () => {
      const ok = await evalJs(`(function(){
        var rows = document.querySelectorAll('[role="listbox"][aria-label="工作区列表"] button');
        for (var i=0;i<rows.length;i++) { if ((rows[i].textContent||'').includes('UPG-P0-05 黄金路径')) { rows[i].click(); return true; } }
        return false;
      })()`).catch(() => false);
      return ok === true ? true : null;
    }, { timeoutMs: 12_000, intervalMs: 400, label: 'project_row_click' });
    await waitFor(async () => {
      const t = await evalJs(`(document.querySelector('button[aria-label="选择项目"]')||{}).textContent || ''`).catch(() => '');
      return t.includes('UPG-P0-05 黄金路径') ? true : null;
    }, { timeoutMs: 8_000, intervalMs: 300, label: 'project_selected' });
    check('S3_project_selected_in_ui', Boolean(picked), 'welcome project trigger shows project name');
    stage('3_项目', true, `projectId=${projectId}`);

    // ── Stage 4：目标（发送任务 → create_goal；会话创建 + 任务启动）──
    const goalPrompt = 'UPG-P0-05 黄金路径：创建目标、写入项目记忆并交付 golden-deliverable.md';
    await typeAndSend(goalPrompt);
    await waitFor(async () => {
      const href = await evalJs('location.href').catch(() => '');
      return href.includes(`/project/${projectId}`) ? true : null;
    }, { timeoutMs: 30_000, intervalMs: 400, label: 'navigate_workspace' });
    check('S4_workspace_navigated', true, `url=/project/${projectId}`);

    const conversation = await waitFor(async () => {
      const res = await callApi('GET', `/api/ai/conversations?status=active&project_id=${encodeURIComponent(projectId)}`);
      const list = res.json?.conversations || [];
      return list.length ? list[0] : null;
    }, { timeoutMs: 20_000, intervalMs: 500, label: 'conversation_created' });
    const conversationId = conversation.id;
    check('S4_conversation_created', Boolean(conversationId), `conversationId=${conversationId}`);

    const goal = await waitFor(async () => {
      const res = await callApi('GET', `/api/automation?projectId=${encodeURIComponent(projectId)}`);
      const goals = res.json?.goals || [];
      return goals.find((g) => String(g.title || '').includes(GOLDEN_PATH_FIXTURE.GOAL_TITLE)) || null;
    }, { timeoutMs: 40_000, intervalMs: 600, label: 'goal_created' });
    check('S4_goal_created_by_agent', Boolean(goal && goal.id), `goalId=${goal.id} title=${goal.title}`);
    stage('4_目标', Boolean(goal && goal.id), `goalId=${goal.id}`);

    // ── Stage 5：执行 + 审批（动态防护：写入 .petri/MEMORY.md 需审批）──
    let clickedConversation = false;
    const guardCard = await waitFor(async () => {
      const info = JSON.parse(await evalJs(`(function(){
        var card = document.querySelector('[data-testid="guard-ack-card"]');
        if (card && card.offsetParent !== null) return JSON.stringify({ visible: true, key: (card.querySelector('.sc-guard-card__key')||{}).textContent || '', message: (card.querySelector('.sc-guard-card__message')||{}).textContent || '', explanation: (document.querySelector('[data-testid="guard-ack-explanation"]')||{}).textContent || '' });
        return JSON.stringify({ visible: false });
      })()`).catch(() => '{"visible":false}'));
      if (info.visible) return info;
      if (!clickedConversation) {
        const clicked = await evalJs(`(function(){
          var rows = document.querySelectorAll('[class*="convItem"], [class*="projectTree"] button');
          for (var i=0;i<rows.length;i++) { var t=(rows[i].textContent||''); if (t.includes('新对话') || t.includes('UPG-P0-05')) { rows[i].click(); return true; } }
          return false;
        })()`).catch(() => false);
        if (clicked) clickedConversation = true;
      }
      return null;
    }, { timeoutMs: 60_000, intervalMs: 700, label: 'guard_ack_card' });
    const memoryFile = path.join(workspacePath, GOLDEN_PATH_FIXTURE.MEMORY_PATH);
    check('S5_guard_ack_card_from_memory_write', guardCard.visible && /memory|MEMORY\.md/i.test(`${guardCard.key} ${guardCard.message} ${guardCard.explanation}`),
      JSON.stringify(guardCard).slice(0, 300));
    check('S5_memory_file_blocked_before_approval', !fs.existsSync(memoryFile), `exists=${fs.existsSync(memoryFile)}`);
    await snap('03-approval-card.png');
    stage('5_执行', true, `tool_call=workspace_write(${GOLDEN_PATH_FIXTURE.MEMORY_PATH}) → approval pending`);
    stage('6_审批_待确认', Boolean(guardCard.visible), guardCard.key || 'guard-card');

    const clickedApprove = await evalJs(`(function(){ var b=document.querySelector('[data-testid="guard-ack-once"]'); if(!b) return 'missing'; b.click(); return 'clicked'; })()`);
    check('S6_approve_once_clicked', clickedApprove === 'clicked', clickedApprove);
    const guardResolved = await waitFor(async () => {
      const res = await callApi('GET', '/api/ai/agent/guard-events?limit=50');
      const events = res.json?.events || [];
      return events.find((e) => e.eventType === 'permission.resolved' && e.decision === 'approve') || null;
    }, { timeoutMs: 30_000, intervalMs: 500, label: 'permission_resolved' });
    check('S6_permission_resolved_audited', Boolean(guardResolved), JSON.stringify(guardResolved || {}).slice(0, 240));
    gateway.releaseApproval();

    await waitFor(async () => fs.existsSync(memoryFile), { timeoutMs: 40_000, intervalMs: 400, label: 'memory_written' });
    check('S6_approved_memory_written', fs.readFileSync(memoryFile, 'utf8') === GOLDEN_PATH_FIXTURE.MEMORY_CONTENT,
      `bytes=${fs.statSync(memoryFile).size}`);
    stage('6_审批', true, `approve once → guardKey=${guardResolved?.guardKey || guardCard.key}`);

    // ── Stage 7：产物（golden-deliverable.md 落盘 + 终句可见）──
    const deliverableFile = path.join(workspacePath, GOLDEN_PATH_FIXTURE.DELIVERABLE_PATH);
    await waitFor(async () => {
      const fileOk = fs.existsSync(deliverableFile) && fs.readFileSync(deliverableFile, 'utf8') === GOLDEN_PATH_FIXTURE.DELIVERABLE_CONTENT;
      if (!fileOk) return null;
      const text = await bodyText().catch(() => '');
      return text.includes('黄金路径完成') ? true : null;
    }, { timeoutMs: 60_000, intervalMs: 600, label: 'deliverable_and_final' });
    firstVerifiedResultAt = Date.now();
    const deliverableContent = fs.readFileSync(deliverableFile, 'utf8');
    const deliverableSha = sha256(deliverableContent);
    artifacts.deliverable = {
      path: deliverableFile,
      bytes: Buffer.byteLength(deliverableContent),
      sha256: deliverableSha,
      contentMatches: deliverableContent === GOLDEN_PATH_FIXTURE.DELIVERABLE_CONTENT,
    };
    artifacts.memory = { path: memoryFile, bytes: fs.statSync(memoryFile).size };
    check('S7_deliverable_written', artifacts.deliverable.contentMatches, JSON.stringify(artifacts.deliverable));
    const finalDom = await bodyText();
    check('S7_final_message_visible', finalDom.includes('黄金路径完成'), 'assistant 终句渲染于对话区');
    await snap('04-final-result.png');
    stage('7_产物', true, `golden-deliverable.md sha256=${deliverableSha.slice(0, 16)}…`);
    const ttfrMs = firstVerifiedResultAt - welcomeReadyAt;

    // ── Stage 8：审计/复现（task_events 回放稳定 + 审批审计 + 消息落库 + 产物哈希）──
    let trajectoryEvents = [];
    try {
      const traj = await callApi('GET', `/api/ai/agent/trajectory?conversationId=${encodeURIComponent(conversationId)}&limit=500`);
      trajectoryEvents = traj.json?.events || [];
    } catch { /* fallback evidence below */ }
    const trajectoryDigest = sha256(JSON.stringify(trajectoryEvents));
    const traj2 = await callApi('GET', `/api/ai/agent/trajectory?conversationId=${encodeURIComponent(conversationId)}&limit=500`);
    const trajectoryDigest2 = sha256(JSON.stringify(traj2.json?.events || []));
    check('S8_trajectory_replay_stable', trajectoryEvents.length > 0 && trajectoryDigest === trajectoryDigest2,
      `events=${trajectoryEvents.length} digest=${trajectoryDigest.slice(0, 16)}…`);

    const messagesRes = await callApi('GET', `/api/ai/conversations/${encodeURIComponent(conversationId)}/messages?limit=50`);
    const messages = messagesRes.json?.messages || [];
    const hasUserGoals = messages.some((m) => m.role === 'user' && String(m.content || '').includes('UPG-P0-05 黄金路径'));
    const hasAssistantFinal = messages.some((m) => m.role === 'assistant' && String(m.content || '').includes('黄金路径完成'));
    check('S8_conversation_persisted', hasUserGoals && hasAssistantFinal, `messages=${messages.length}`);

    // DB 审计原始事件（task_events）：审批/工具结果/终态
    let dbEvents = [];
    try {
      dbRead = new Database(dbPath, { readonly: true });
      dbEvents = dbRead.prepare('SELECT seq, event_type, payload FROM task_events ORDER BY rowid ASC').all();
    } catch (error) {
      check('S8_task_events_readable', false, String(error && error.message || error));
    }
    const eventTypes = dbEvents.map((row) => row.event_type);
    const hasGuardAck = eventTypes.includes('guard_ack') || eventTypes.includes('permission.resolved');
    const hasDone = eventTypes.includes('done');
    const deliverableToolOk = dbEvents.some((row) => row.event_type === 'tool_result' && String(row.payload || '').includes(GOLDEN_PATH_FIXTURE.DELIVERABLE_PATH) && String(row.payload || '').includes('"status":"success"'));
    check('S8_task_events_audit_chain', hasGuardAck && hasDone && deliverableToolOk,
      `events=${dbEvents.length} guardAck=${hasGuardAck} done=${hasDone} deliverableToolOk=${deliverableToolOk}`);
    check('S8_deliverable_sha_bound', artifacts.deliverable.sha256 === sha256(GOLDEN_PATH_FIXTURE.DELIVERABLE_CONTENT), artifacts.deliverable.sha256);
    stage('8_审计复现', hasGuardAck && hasDone && deliverableToolOk, `taskEvents=${dbEvents.length} trajectory=${trajectoryEvents.length}`);

    // ── 主界面实机探针（供 UPG-P0-05 台账处置取证；失败不影响 Golden Path 判定）──
    try {
      Object.assign(uiProbes, await runUiProbes({ evalJs, waitFor, snap, typeText, sleep, client, APP_ORIGIN }));
    } catch (error) {
      uiProbes.error = String(error && error.message ? error.message : error);
    }


    // ── TTFR 判定 ──
    check('TTFR_under_5min', ttfrMs > 0 && ttfrMs < TTFR_BUDGET_MS,
      `ttfrMs=${ttfrMs} (${(ttfrMs / 1000).toFixed(2)}s) budget=${TTFR_BUDGET_MS}ms`);
  } catch (error) {
    allPass = false;
    check('flow_completed_without_exception', false, error && error.stack ? error.stack : String(error));
  } finally {
    try { dbRead?.close(); } catch { /* closed */ }
    try { client?.socket?.close(); } catch { /* closed */ }
    stopChild(electron);
    await sleep(600);
    stopChild(electron, 'SIGKILL');
    stopChild(vite);
    await sleep(300);
    stopChild(vite, 'SIGKILL');
    stopChild(backend);
    await sleep(300);
    stopChild(backend, 'SIGKILL');
    try { if (gateway) await gateway.close(); } catch { /* closed */ }
    await sleep(300);
    try { if (tmpDir) fs.rmSync(tmpDir, { recursive: true, force: true }); } catch { /* 句柄延迟 */ }

    const finishedAt = new Date().toISOString();
    const ttfrMs = welcomeReadyAt && firstVerifiedResultAt ? firstVerifiedResultAt - welcomeReadyAt : null;
    const report = {
      kind: 'upg-p0-05-golden-path',
      classification: 'deterministic_local_adapter_no_real_provider_claim',
      date: finishedAt.slice(0, 10),
      startedAt,
      finishedAt,
      totalMs: Date.now() - t0,
      allPass,
      sourceCommit: (() => {
        try {
          return require('node:child_process').execFileSync('git', ['rev-parse', 'HEAD'], { cwd: ROOT, encoding: 'utf8' }).trim();
        } catch { return null; }
      })(),
      ttfr: {
        budgetMs: TTFR_BUDGET_MS,
        welcomeReadyAt: welcomeReadyAt ? new Date(welcomeReadyAt).toISOString() : null,
        firstVerifiedResultAt: firstVerifiedResultAt ? new Date(firstVerifiedResultAt).toISOString() : null,
        ms: ttfrMs,
        seconds: ttfrMs == null ? null : Number((ttfrMs / 1000).toFixed(2)),
        pass: ttfrMs != null && ttfrMs < TTFR_BUDGET_MS,
      },
      stages,
      assertions,
      assertionsPass: assertions.filter((item) => item.pass).length,
      assertionsTotal: assertions.length,
      gatewayTrace: gateway ? gateway.trace : [],
      gatewayRequests: gateway ? gateway.requestCount() : 0,
      artifacts,
      uiProbes,
      screenshots,
      scopeNote: '隔离临时数据根 + 本地确定性脚本适配器；验证产品链路（审批/工具/审计），不代表真实 Provider 资格。',
    };
    fs.writeFileSync(EVIDENCE_PATH, `${JSON.stringify(report, null, 2)}\n`);
    log(`${allPass ? 'ALL PASS' : 'FAILED'} ${report.assertionsPass}/${report.assertionsTotal} → ${EVIDENCE_PATH}`);
    if (!allPass) process.exitCode = 1;
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
