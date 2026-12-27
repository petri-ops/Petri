/**
 * W8-16/18/20/21 — 四项 report-only 的可落地切片契约：
 * 保留审计只读、依赖报告只读、RS 唯一真缺测试补齐、轮询改事件驱动。
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { readEvidenceText } from '../scripts/asset-archive.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => (rel.startsWith('acceptance/') ? readEvidenceText(rel) : fs.readFileSync(path.join(ROOT, rel), 'utf8'));

test('W8-16 保留审计只读：零 DELETE/UPDATE，26 张零删除表证据在场', () => {
  const src = read('scripts/w8-16-retention-audit.mjs');
  const code = src.split('\n').filter((l) => !/^\s*(\/\/|\*|\/\*)/.test(l)).join('\n');
  // 脚本只用 re.exec() 做只读模式匹配；禁止 db.exec / stmt.run 等写操作
  assert.doesNotMatch(code, /\bdb\.(exec|run)\(|\.prepare\(.*\)\.(run|exec)\(/);
  assert.doesNotMatch(code, /writeFileSync\([^)]*(db|petri\.db)/i);
  assert.match(src, /readonly|report-only/);
  const ev = JSON.parse(read('acceptance/w8-16/retention-audit.json'));
  assert.equal(ev.zeroDeleteCount, 26);
  assert.ok(ev.zeroDeleteTables.includes('decision_log'));
  assert.ok(ev.runtimeZeroDeleteTables.includes('ai_usage'));
});

test('W8-18 依赖报告只读：不改 package.json/lock，区分 major 与安全更新', () => {
  const src = read('scripts/deps-outdated-report.mjs');
  assert.match(src, /npm outdated --json --long/);
  assert.match(src, /major\(v\.current\) !== major\(v\.latest\)/);
  assert.doesNotMatch(src, /npm (install|update) --save|writeFileSync/);
  assert.match(read('package.json'), /--report deps:outdated/);
});

test('W8-20 RS 唯一真缺测试已补：private-path 契约在场', () => {
  const src = read('test/result-private-path.test.mjs');
  assert.match(src, /ResultStudioPrivatePathError/);
  assert.match(src, /private_path_symlink/);
  assert.match(src, /createPrivateFileExclusiveSync/);
});

test('W8-21 事件驱动 + 心跳不动（独立契约见 w8-21-event-driven-poll）', () => {
  assert.match(read('server/helpers/runtime/event-bus.js'), /onInvalidation/);
  assert.match(read('server/routes/tools-metadata.js'), /setInterval\(emitStatus, 10_000\)/);
});
