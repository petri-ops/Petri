/* eslint-disable security/detect-object-injection -- 测试夹具：require.cache[固定路径] 与本地对象键取值，无外部输入（W7-09/W7-14 红绿测试） */
/**
 * W7-14 — 入参校验审计三处真缺口（HK-01 红绿先行）：
 *  ① MCP App 工具调用不经策略门；② browser-connector assertPublicUrl 死回落；
 *  ③ REST mutating ackToken 只验存在。
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

test('W7-14-1 MCP App 工具调用：路由必须过 mcp-tool-policy 生效策略', () => {
  const src = read('server/routes/mcp-client.js');
  const block = src.slice(src.indexOf('/api/mcp/servers/:id/tools/call'), src.indexOf('/api/mcp/servers/:id/tools/call') + 1400);
  assert.match(block, /mcp-tool-policy|policyFor/);
  assert.match(block, /tool_policy_disabled|tool_not_allowed/);
});

test('W7-14-2 browser-connector：assertPublicUrl 用策略单源 parseTargetUrl + DNS 复检', async () => {
  const src = read('server/helpers/web/browser-connector.js');
  assert.doesNotMatch(src, /typeof policy\.normalizeUrl/);
  assert.match(src, /parseTargetUrl/);
  assert.match(src, /resolveHostAddresses/);
  assert.match(src, /isPublicAddress/);
  const { assertPublicUrl } = require(path.join(ROOT, 'server/helpers/web/browser-connector.js'));
  for (const u of ['http://foo.localhost/x', 'http://127.0.0.1/x', 'http://169.254.169.254/x', 'file:///etc/passwd']) {
    const check = await assertPublicUrl(u);
    assert.equal(check.ok, false, `${u} 必须被拒`);
  }
});

test('W7-14-3 REST browser 面：mutating 验真门已落地（复用 agent 签发，不新增签发面）', () => {
  const helper = read('server/helpers/web/browser-connector.js');
  const tools = read('server/agent-tools/browser-tools.js');
  const route = read('server/routes/browser-connector.js');
  // helper 层 ackToken 存在性门保留（第一道）；agent 链 ensureControlConfirmation 保留；
  // REST 面新增 verifyRestAckToken 验真（只验证、不签发）。
  assert.match(helper, /mutating && !params\.ackToken/);
  assert.match(tools, /ensureControlConfirmation/);
  assert.match(tools, /verifyRestAckToken/);
  assert.match(tools, /getToolJobByAckToken\(token, \{ userId \}\)/);
  assert.match(route, /\{ rest: true, userId \}/);
});

test('W7-14-4 REST mutating：无 confirm/错 token 拒绝，agent 签发 token 验真放行', async () => {
  const ROOT2 = ROOT;
  const dbPath = require.resolve(path.join(ROOT2, 'server/db.js'));
  const toolsPath = require.resolve(path.join(ROOT2, 'server/agent-tools/browser-tools.js'));
  const savedDb = require.cache[dbPath];
  const savedTools = require.cache[toolsPath];
  const token = 'agent-issued-ack-token';
  require.cache[dbPath] = {
    id: dbPath, filename: dbPath, loaded: true, exports: {
      getToolJobByAckToken: (t, scope) => {
        if (t !== token || scope.userId !== 'local-user') return null;
        return { id: 'tj-1', tool_id: 'browser_act', ack_status: 'approved' };
      },
      updateToolJob: () => {},
    },
  };
  delete require.cache[toolsPath];
  try {
    const tools = require(toolsPath);
    // 无 confirm → 拒绝（保持既有 ack_token_required 契约）
    const noConfirm = await tools.browser_act({ action: 'click', selector: '#go', ackToken: token }, { rest: true, userId: 'local-user' });
    assert.equal(noConfirm.ok, false);
    assert.equal(noConfirm.error, 'ack_token_required');
    // 任意 token → 拒绝
    const bad = await tools.browser_act({ action: 'click', confirm: true, ackToken: 'arbitrary' }, { rest: true, userId: 'local-user' });
    assert.equal(bad.ok, false);
    assert.equal(bad.error, 'approval_invalid');
    // 换用户 → 拒绝
    const other = await tools.browser_act({ action: 'fill', confirm: true, ackToken: token }, { rest: true, userId: 'other' });
    assert.equal(other.ok, false);
    assert.equal(other.error, 'approval_invalid');
    // 验真通过 → 走到 connector（无 transport → transport_unavailable，证明已过审批门）
    const ok = await tools.browser_act({ action: 'click', confirm: true, ackToken: token }, { rest: true, userId: 'local-user' });
    // 已过审批门 → 落到 connector 会话门（无 session → browser_not_connected；
    // 若是审批拒绝会是 approval_invalid / ack_token_required）
    assert.equal(ok.error, 'browser_not_connected', `应已过审批门，实际=${JSON.stringify(ok)}`);
  } finally {
    if (savedDb) require.cache[dbPath] = savedDb; else delete require.cache[dbPath];
    if (savedTools) require.cache[toolsPath] = savedTools; else delete require.cache[toolsPath];
  }
});

test('Step 3 MCP client-manager 补全 resources/prompts/分页与 stdio 空命令/元字符拦截，路由复核 projectedToolName + serverPolicy', async () => {
  const mgr = require(path.join(ROOT, 'server/mcp/client-manager.js'));
  assert.equal(mgr.adjudicateStdioConfig({ command: '', args: [] }).reasonCode, 'MCP_COMMAND_EMPTY');
  assert.equal(mgr.adjudicateStdioConfig({ command: 'node; id', args: [] }).reasonCode, 'MCP_COMMAND_SHELL_METACHAR');

  const resNotConn = await mgr.listResources('missing-server');
  assert.equal(resNotConn.ok, false);
  assert.equal(resNotConn.error, 'server_not_connected');

  const promptsNotConn = await mgr.listPrompts('missing-server');
  assert.equal(promptsNotConn.ok, false);
  assert.equal(promptsNotConn.error, 'server_not_connected');

  const getPromptNotConn = await mgr.getPrompt('missing-server', 'summarize');
  assert.equal(getPromptNotConn.ok, false);
  assert.equal(getPromptNotConn.error, 'server_not_connected');

  const routeSrc = read('server/routes/mcp-client.js');
  assert.match(routeSrc, /projectedToolName\(id,\s*toolName\)/);
  assert.match(routeSrc, /serverPolicy\.evaluateTool\(id,\s*toolName\)/);
  assert.match(routeSrc, /\/api\/mcp\/servers\/:id\/resources/);
  assert.match(routeSrc, /\/api\/mcp\/servers\/:id\/prompts\/get/);
});

test('Batch 1 mcp-projection 保留 image/audio/resource/resource_link 富媒体块且 path-allowlist 大小写不敏感拦截', () => {
  const { _extractMcpContent } = require(path.join(ROOT, 'server/agent-tools/mcp-projection.js'));
  const parsed = _extractMcpContent([
    { type: 'text', text: 'hello' },
    { type: 'image', mimeType: 'image/png', data: 'aGVsbG8=' },
    { type: 'audio', mimeType: 'audio/wav', data: 'UklGRg==' },
    { type: 'resource', resource: { uri: 'file:///a.txt', text: 'inline-text' } },
    { type: 'resource', resource: { uri: 'file:///b.bin', mimeType: 'application/octet-stream', blob: 'YWJjZA==' } },
    { type: 'resource_link', uri: 'https://example.com/x', name: 'doc', mimeType: 'text/html' },
  ]);
  assert.equal(parsed.text, 'hello\n[resource:file:///a.txt]\ninline-text');
  assert.equal(parsed.mediaBlocks.length, 4);
  assert.equal(parsed.mediaBlocks[0].type, 'image');
  assert.equal(parsed.mediaBlocks[1].type, 'audio');
  assert.equal(parsed.mediaBlocks[2].type, 'resource');
  assert.equal(parsed.mediaBlocks[2].blobSize, 4);
  assert.equal(parsed.mediaBlocks[3].type, 'resource_link');

  const { resolveAllowlisted } = require(path.join(ROOT, 'server/mcp/ide-tools/path-allowlist.js'));
  assert.equal(resolveAllowlisted('.GIT/config').ok, false);
  assert.equal(resolveAllowlisted('.SSH/id_rsa').ok, false);
  assert.equal(resolveAllowlisted('NODE_MODULES/pkg/index.js').ok, false);
});
