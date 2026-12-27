/**
 * W7-08 — 出网点收敛：docs-index / methods-export 不得裸发网络请求。
 * HK-01：先红（源码仍直连 http/fetch），后绿（统一经 web-fetch-policy 单源）。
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

test('W7-08 docs-index：不保留私网/本机候选 URL，网络出口走 guardedFetch', () => {
  const src = read('server/helpers/knowledge/docs-index.js');
  assert.match(src, /guardedFetch/);
  assert.doesNotMatch(src, /172\.17\.0\.1|localhost/);
  assert.doesNotMatch(src, /require\(['"]https?['"]\)/);
});

test('W7-08 methods-export：图片 fetch 前经出网策略校验，禁止裸 fetch', () => {
  const src = read('server/helpers/pack/methods-export.js') + read('server/helpers/pack/methods-export-report.js');
  assert.match(src, /parseTargetUrl/);
  assert.match(src, /resolveHostAddresses/);
  assert.match(src, /isPublicAddress/);
  assert.match(src, /p\.url && await _assertPublicPlotUrl\(p\.url\)/);
  assert.doesNotMatch(src, /} else if \(p\.url\) \{/);
});

test('W7-08 策略单源：私网/本机 URL 被 parseTargetUrl 拒绝', () => {
  const { parseTargetUrl } = require(path.join(ROOT, 'server/helpers/web/web-fetch-policy.js'));
  for (const u of ['http://127.0.0.1/x', 'http://localhost/x', 'http://172.17.0.1/x', 'file:///etc/passwd']) {
    assert.equal(parseTargetUrl(u).ok, false, `${u} 必须被拒`);
  }
});
