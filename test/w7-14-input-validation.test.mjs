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
  const src = read('core/petri-server/routes/mcp-client.js');
  const block = src.slice(src.indexOf('/api/mcp/servers/:id/tools/call'), src.indexOf('/api/mcp/servers/:id/tools/call') + 1400);
  assert.match(block, /mcp-tool-policy|policyFor/);
  assert.match(block, /tool_policy_disabled|tool_not_allowed/);
});

test('W7-14-2 browser-connector：assertPublicUrl 用策略单源 parseTargetUrl + DNS 复检', async () => {
  const src = read('core/petri-server/helpers/browser-connector.js');
  assert.doesNotMatch(src, /typeof policy\.normalizeUrl/);
  assert.match(src, /parseTargetUrl/);
  assert.match(src, /resolveHostAddresses/);
  assert.match(src, /isPublicAddress/);
  const { assertPublicUrl } = require(path.join(ROOT, 'core/petri-server/helpers/browser-connector.js'));
  for (const u of ['http://foo.localhost/x', 'http://127.0.0.1/x', 'http://169.254.169.254/x', 'file:///etc/passwd']) {
    const check = await assertPublicUrl(u);
    assert.equal(check.ok, false, `${u} 必须被拒`);
  }
});

test('W7-14-3 REST browser 面：ackToken 边界如实登记（REST 直调不承担签发）', () => {
  const helper = read('core/petri-server/helpers/browser-connector.js');
  const tools = read('core/petri-server/agent-tools/browser-tools.js');
  // mutating 门仍要求 ackToken 存在；验真在 agent 调用链（ensureControlConfirmation），
  // REST 直调的签发/验真缺口如实登记为产品裁决项，不在本批偷改契约。
  assert.match(helper, /mutating && !params\.ackToken/);
  assert.match(tools, /ensureControlConfirmation/);
  assert.match(tools, /REST 直调面/);
});
