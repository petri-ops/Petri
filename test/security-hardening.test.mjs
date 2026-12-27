/**
 * P0-1 安全边界加固 — HK-01 回归测试（先红后绿）。
 * 覆盖：timingSafe token / _internal 控制面鉴权与 snapshot 路径白名单 /
 * express.json 挂在 rejectUntrustedOrigin 之后 / 祖先 symlink 逃逸 /
 * run-plugin-script 禁继承未脱敏 process.env / MCP 损坏策略 fail-closed /
 * MCP 未标注 destructiveHint 的写工具在 trust=ask 下需审批 / IDE PTY shell 白名单。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// 隔离本地数据根与临时迁移库（拦截器 require 链会拉起 server/db.js；绝不碰仓库默认库）
{
  const tmpData = fs.mkdtempSync(path.join(os.tmpdir(), 'petri-p01-data-'));
  const tmpDbDir = fs.mkdtempSync(path.join(os.tmpdir(), 'petri-p01-db-'));
  const Database = require('better-sqlite3');
  const dbFile = path.join(tmpDbDir, 'petri.db');
  const boot = new Database(dbFile);
  const migrationsDir = path.join(ROOT, 'src', 'migrations');
  for (const f of fs.readdirSync(migrationsDir).filter((x) => x.endsWith('.sql')).sort()) {
    boot.exec(fs.readFileSync(path.join(migrationsDir, f), 'utf8'));
  }
  boot.close();
  process.env.PETRI_LOCAL_DATA_DIR = tmpData;
  process.env.PETRI_DB_PATH = dbFile;
  process.on('exit', () => {
    try { fs.rmSync(tmpData, { recursive: true, force: true }); } catch { /* ignore */ }
    try { fs.rmSync(tmpDbDir, { recursive: true, force: true }); } catch { /* ignore */ }
  });
}

function makeRes() {
  return {
    statusCode: 200,
    body: null,
    status(c) { this.statusCode = c; return this; },
    json(b) { this.body = b; return this; },
  };
}

test('P0-1 timingSafeTokenEqual 与 requireLocalRequestToken fail-closed', () => {
  const boundary = require(path.join(ROOT, 'libs/libcore/local-request-boundary.js'));
  assert.equal(typeof boundary.timingSafeTokenEqual, 'function');
  assert.equal(typeof boundary.requireLocalRequestToken, 'function');
  assert.equal(boundary.timingSafeTokenEqual('abc', 'abc'), true);
  assert.equal(boundary.timingSafeTokenEqual('abc', 'abd'), false);
  assert.equal(boundary.timingSafeTokenEqual('abc', 'abcd'), false);
  assert.equal(boundary.timingSafeTokenEqual('', ''), false);
  assert.equal(boundary.timingSafeTokenEqual(undefined, 'abc'), false);

  const prev = process.env.PETRI_LOCAL_REQUEST_TOKEN;
  try {
    delete process.env.PETRI_LOCAL_REQUEST_TOKEN;
    let nexted = false;
    const r0 = makeRes();
    boundary.requireLocalRequestToken({ headers: {} }, r0, () => { nexted = true; });
    assert.equal(nexted, false, '未配置 token 时控制面必须 fail-closed');
    assert.equal(r0.statusCode, 403);

    process.env.PETRI_LOCAL_REQUEST_TOKEN = 'secret-p01';
    const r1 = makeRes();
    boundary.requireLocalRequestToken({ headers: {} }, r1, () => { nexted = true; });
    assert.equal(nexted, false);
    assert.equal(r1.statusCode, 403);

    boundary.requireLocalRequestToken({ headers: { 'x-petri-local-request-token': 'secret-p01' } }, makeRes(), () => { nexted = true; });
    assert.equal(nexted, true);

    nexted = false;
    boundary.requireLocalRequestToken({ headers: { authorization: 'Bearer secret-p01' } }, makeRes(), () => { nexted = true; });
    assert.equal(nexted, true);
  } finally {
    if (prev === undefined) delete process.env.PETRI_LOCAL_REQUEST_TOKEN;
    else process.env.PETRI_LOCAL_REQUEST_TOKEN = prev;
  }
});

test('P0-1 isRealpathWithin 拦截「父目录为逃逸 symlink、叶文件尚不存在」的新建逃逸', () => {
  const pathSafe = require(path.join(ROOT, 'libs/libcore/path-safe.js'));
  assert.equal(typeof pathSafe.isRealpathWithin, 'function');
  const outside = fs.mkdtempSync(path.join(os.tmpdir(), 'petri-p01-out-'));
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'petri-p01-root-'));
  try {
    fs.symlinkSync(outside, path.join(root, 'escape-dir'), 'junction');
    const badNewFile = path.join(root, 'escape-dir', 'new-subdir', 'evil.txt');
    const res = pathSafe.isRealpathWithin(root, badNewFile);
    assert.equal(res.ok, false, '新建文件穿过指向 root 外的 symlink 父目录必须被拒');

    const okNewFile = path.join(root, 'safe-dir', 'note.txt');
    assert.equal(pathSafe.isRealpathWithin(root, okNewFile).ok, true);
  } finally {
    fs.rmSync(outside, { recursive: true, force: true });
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('P0-1 ide-tools path-allowlist 对新建文件穿 symlink 逃逸 fail-closed', () => {
  const allowlist = require(path.join(ROOT, 'server/mcp/ide-tools/path-allowlist.js'));
  const outside = fs.mkdtempSync(path.join(process.cwd(), 'p01-ide-out-'));
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'petri-p01-ide-root-'));
  try {
    fs.symlinkSync(outside, path.join(root, 'link'), 'junction');
    const res = allowlist.resolveAllowlisted(path.join(root, 'link', 'does-not-exist-yet.txt'));
    assert.equal(res.ok, false, '不存在的目标叶文件仍必须校验最近存在祖先的 realpath');
  } finally {
    fs.rmSync(outside, { recursive: true, force: true });
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('P0-1 bootstrap：rejectUntrustedOrigin 必须挂在 express.json 之前', () => {
  const src = fs.readFileSync(path.join(ROOT, 'server/bootstrap.js'), 'utf8');
  const originIdx = src.indexOf('app.use(rejectUntrustedOrigin)');
  const jsonIdx = src.indexOf('app.use(express.json(');
  assert.ok(originIdx > 0 && jsonIdx > 0);
  assert.ok(originIdx < jsonIdx, 'rejectUntrustedOrigin 必须在 express.json 解析 200MB 请求体之前拦截');
});

test('P0-1 run-plugin-script：默认 runEnv 不得为 undefined（防继承未脱敏 process.env）', () => {
  const src = fs.readFileSync(path.join(ROOT, 'server/mcp/registry/run-plugin-script.js'), 'utf8');
  assert.doesNotMatch(src, /let\s+runEnv\s*=\s*undefined\s*;/);
  assert.match(src, /let\s+runEnv\s*=\s*childEnv\(\)/);
});

test('P0-1 mcp-server-policy：损坏 JSON 必须 fail-closed（policy_corrupt）', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'petri-p01-mcp-pol-'));
  const prev = process.env.PETRI_LOCAL_DATA_DIR;
  try {
    process.env.PETRI_LOCAL_DATA_DIR = tmpDir;
    fs.writeFileSync(path.join(tmpDir, 'mcp-server-policy.json'), '{not valid json', 'utf8');
    const pol = require(path.join(ROOT, 'server/helpers/mcp/mcp-server-policy.js'));
    const store = pol.readStore();
    assert.equal(store.corrupt, true);
    const verdict = pol.evaluateTool('demo', 'write_file', store);
    assert.equal(verdict.allowed, false);
    assert.equal(verdict.reason, 'policy_corrupt');
  } finally {
    if (prev === undefined) delete process.env.PETRI_LOCAL_DATA_DIR;
    else process.env.PETRI_LOCAL_DATA_DIR = prev;
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('P0-1 MCP trust=ask：未标注 destructiveHint 的写工具不得静默放行，显式 false 维持放行', () => {
  const policy = require(path.join(ROOT, 'server/agent-tools/agent-tool-policy.js'));
  const interceptor = require(path.join(ROOT, 'server/agent-tools/agent-tool-interceptor.js'));
  const contract = {
    category: 'action',
    sideEffect: 'execution',
    riskTier: 'R2',
    mcpApproval: { serverId: 'demo' }, // 未标注 destructive
  };
  const resolved = interceptor.resolveMcpApprovalContext({ contract });
  assert.equal(resolved.destructive, undefined, '未标注 destructive 应保留 undefined，不得静默转 false');
  const denied = policy.decideAgentToolCall({
    name: 'mcp_demo_run',
    args: { x: 1 },
    contract,
    ctx: { accessMode: 'full', mcpApproval: { serverId: 'demo', trust: 'ask' } },
  });
  assert.equal(denied.decision, 'deny');
  assert.equal(denied.error, 'mcp_trust_required');

  const explicitSafe = policy.decideAgentToolCall({
    name: 'mcp_demo_safe',
    args: { x: 1 },
    contract: { ...contract, mcpApproval: { serverId: 'demo', destructive: false } },
    ctx: { accessMode: 'full', mcpApproval: { serverId: 'demo', destructive: false, trust: 'ask' } },
  });
  assert.equal(explicitSafe.decision, 'allow');
});

test('P0-1 ide_terminal_create：拒绝不在白名单的任意 shell 可执行路径', () => {
  const term = require(path.join(ROOT, 'server/mcp/ide-tools/terminal.js'));
  const create = term.HANDLERS.ide_terminal_create;
  const res = create({ shell: '/usr/bin/env' });
  assert.equal(res.ok, false);
  assert.match(res.error, /shell/i);
});

test('P0-1 _internal 路由全部挂 requireLocalRequestToken 且 snapshot 校验白名单', () => {
  const routesIdx = fs.readFileSync(path.join(ROOT, 'server/routes/index.js'), 'utf8');
  const serverMain = fs.readFileSync(path.join(ROOT, 'server/server-main.js'), 'utf8');
  assert.match(routesIdx, /app\.post\('\/api\/_internal\/shutdown',\s*requireLocalRequestToken/);
  assert.match(routesIdx, /app\.get\('\/api\/_internal\/activity',\s*requireLocalRequestToken/);
  assert.match(routesIdx, /app\.post\('\/api\/_internal\/snapshot',\s*requireLocalRequestToken/);
  assert.match(routesIdx, /isRealpathWithin/);
  assert.match(serverMain, /app\.get\('\/api\/_internal\/metrics',\s*requireLocalRequestToken/);
});
