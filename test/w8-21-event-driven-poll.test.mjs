/**
 * W8-21 — 事件驱动即时推送 + 低频兜底：
 * event-bus 新增 onInvalidation 本地订阅（加法），tools-metadata SSE 1s→10s + 事件触发。
 * 心跳/TTL/采样类 interval 一律不动。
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

test('W8-21 event-bus onInvalidation：订阅/退订、publish 永不 throw', () => {
  const bus = require(path.join(ROOT, 'core/petri-server/helpers/event-bus.js'));
  assert.equal(typeof bus.onInvalidation, 'function');
  const seen = [];
  const off = bus.onInvalidation((e) => seen.push(e));
  bus.publishInvalidation('jobs', { toolJobId: 't1' });
  assert.equal(seen.length, 1);
  assert.equal(seen[0].domain, 'jobs');
  assert.equal(seen[0].toolJobId, 't1');
  off();
  bus.publishInvalidation('jobs', { toolJobId: 't2' });
  assert.equal(seen.length, 1, '退订后不再收到');
  // 订阅者抛错不影响 publish
  bus.onInvalidation(() => { throw new Error('boom'); });
  assert.doesNotThrow(() => bus.publishInvalidation('jobs', {}));
});

test('W8-21 tools-metadata SSE 事件驱动 + 10s 兜底，形状不变', () => {
  const src = read('core/petri-server/routes/tools-metadata.js');
  assert.match(src, /onInvalidation/);
  assert.match(src, /setInterval\(emitStatus, 10_000\)/);
  assert.doesNotMatch(src, /}, 1000\);/);
  assert.match(src, /event\.toolJobId === req\.params\.id/);
  assert.match(src, /unsubscribeInvalidation\(\)/);
});

test('W8-21 心跳/TTL/采样类 interval 未被改动（仅 1s 轮询降频）', () => {
  const bus = read('core/petri-server/helpers/event-bus.js');
  assert.match(bus, /startHeartbeat/);
  assert.match(read('core/petri-server/db/connection.js'), /24\s*\*\s*60|DURATION|BACKUP/);
});
