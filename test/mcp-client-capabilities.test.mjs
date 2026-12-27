import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { pathToFileURL } from 'node:url';

const require = createRequire(import.meta.url);
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'petri-mcp-caps-'));
const dbPath = path.join(tmpDir, 'caps.db');
process.env.PETRI_DB_PATH = dbPath;
process.env.PETRI_LOCAL_DATA_DIR = path.join(tmpDir, 'data');

const { runMigrations } = require('../src/migration-runner');
await runMigrations(dbPath, path.resolve('src/migrations'));

const dbMod = require('../server/db');
const sqlite = dbMod.getDatabase();
const caps = require('../server/mcp/client-capabilities');
const serverPolicy = require('../server/helpers/mcp/mcp-server-policy');
const memoryOutbound = require('../server/helpers/memory/memory-outbound');

test.afterEach(() => {
  caps._resetCapabilitiesForTests();
});

test.after(() => {
  try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch { /* ignore */ }
});

test('buildClientCapabilities 声明 roots/sampling/elicitation', () => {
  const c = caps.buildClientCapabilities();
  assert.deepEqual(c, {
    roots: { listChanged: true },
    sampling: {},
    elicitation: {},
  });
});

test('roots/list 只返回真实存在的绝对路径 file:// URI 并去重', () => {
  const realDir = fs.mkdtempSync(path.join(tmpDir, 'ws-'));
  const missingDir = path.join(tmpDir, 'does-not-exist');
  caps.setRootsProvider(() => [
    { path: realDir, name: 'Workspace A' },
    { path: realDir, name: 'Workspace A Duplicate' },
    { path: 'relative/path', name: 'Relative' },
    { path: missingDir, name: 'Missing' },
    { uri: pathToFileURL(realDir).href, name: 'Via URI Duplicate' },
  ]);
  const roots = caps.resolveWorkspaceRoots();
  assert.equal(roots.length, 1);
  assert.equal(roots[0].uri, pathToFileURL(path.resolve(realDir)).href);
  assert.equal(roots[0].name, 'Workspace A');
});

test('sampling/createMessage 默认 fail-closed 拒绝并写入 denied 审计', async () => {
  let called = false;
  caps.setSamplingExecutor(async () => {
    called = true;
    return { text: 'should-not-run', model: 'm' };
  });
  await assert.rejects(
    () => caps.handleSamplingRequest('srv-default-deny', {
      messages: [{ role: 'user', content: { type: 'text', text: 'hello secret' } }],
      maxTokens: 128,
    }, { policyStore: { version: 1, servers: {} }, sqlite }),
    /mcp_sampling_denied_by_policy/,
  );
  assert.equal(called, false);
  const events = memoryOutbound.listMemoryOutbound(sqlite, 'local', 10);
  const hit = events.find((e) => e.purpose === 'mcp_sampling' && e.status === 'denied');
  assert.ok(hit, '拒绝请求须落 denied 审计');
  assert.equal(String(hit.detail || '').includes('hello secret'), false, '审计不得落原文');
});

test('sampling/createMessage 在 allowSampling=true 时放行、封顶 maxTokens 并落 ok 审计', async () => {
  let seen = null;
  caps.setSamplingExecutor(async (input) => {
    seen = input;
    return { text: 'ok-reply', model: 'test-model' };
  });
  const policyStore = {
    version: 1,
    servers: {
      'srv-allowed': { trust: 'ask', allow: [], block: [], allowSampling: true },
    },
  };
  const result = await caps.handleSamplingRequest('srv-allowed', {
    systemPrompt: 'sys',
    messages: [{ role: 'user', content: { type: 'text', text: 'ping-payload' } }],
    maxTokens: 99_999,
  }, { policyStore, sqlite });
  assert.equal(result.role, 'assistant');
  assert.deepEqual(result.content, { type: 'text', text: 'ok-reply' });
  assert.equal(result.model, 'test-model');
  assert.equal(seen.maxTokens, caps.MAX_SAMPLING_TOKENS);
  assert.equal(seen.messages[0].role, 'system');
  const events = memoryOutbound.listMemoryOutbound(sqlite, 'local', 10);
  const hit = events.find((e) => e.purpose === 'mcp_sampling' && e.status === 'ok');
  assert.ok(hit);
  assert.equal(String(hit.detail || '').includes('ping-payload'), false, '审计不得落原文');
});

test('elicitation/create 默认 decline，支持自定义 handler 与交互队列应答', async () => {
  const def = await caps.handleElicitationRequest('srv-e', { message: '请输入密钥' });
  assert.deepEqual(def, { action: 'decline' });

  caps.setElicitationHandler(async (req) => ({ action: 'accept', content: { label: req.serverId } }));
  const handled = await caps.handleElicitationRequest('srv-e', { message: '确认？' });
  assert.deepEqual(handled, { action: 'accept', content: { label: 'srv-e' } });

  caps.setElicitationHandler(null);
  caps.setInteractiveElicitationQueue(true);
  const pendingPromise = caps.handleElicitationRequest('srv-q', { message: '填写参数' }, { timeoutMs: 2000 });
  const pending = caps.listPendingElicitations();
  assert.equal(pending.length, 1);
  assert.equal(pending[0].serverId, 'srv-q');
  assert.equal(caps.resolvePendingElicitation(pending[0].id, { action: 'bogus' }).error, 'invalid_action');
  assert.equal(caps.resolvePendingElicitation('missing', { action: 'decline' }).error, 'not_found');
  assert.deepEqual(caps.resolvePendingElicitation(pending[0].id, { action: 'accept', content: { ok: true } }), { ok: true });
  const resolved = await pendingPromise;
  assert.deepEqual(resolved, { action: 'accept', content: { ok: true } });
});

test('mcp-server-policy validatePatch 接受布尔 allowSampling 并拒绝非布尔值', () => {
  const bad = serverPolicy.validatePatch('srv-pol', { allowSampling: 'yes' }, { knownServerIds: new Set(['srv-pol']) });
  assert.equal(bad.ok, false);
  assert.ok(bad.diagnostics.some((d) => d.code === 'allow_sampling_invalid'));

  const ok = serverPolicy.validatePatch('srv-pol', { allowSampling: true }, { knownServerIds: new Set(['srv-pol']) });
  assert.equal(ok.ok, true);
  assert.equal(ok.policy.allowSampling, true);
  assert.equal(serverPolicy.summaryFor('srv-pol', ok.nextStore).allowSampling, true);
});
