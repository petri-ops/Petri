/**
 * W5-03 — 登记表原子写单源（repair-roadmap-2026-12-07 §W5-03 · HK-01）。
 *
 * 缺陷（2026-12-06 审查实测）：登记表 writeFileSync 直写被进程中断/断电截断成半截
 * JSON 后，下一次读失败按「空」处理再写入——整份清单被覆盖成只剩新条目
 *（实测：3 个已装包登记表截断后再装 1 个 → 清单只剩这 1 个）。
 *
 * 契约（core/packages/std/atomic-file.js；旧路径 core/shared-backend/atomic-file.js 保留薄 re-export）：
 *  1) 写后目标文件是完整合法 JSON；临时文件零残留；
 *  2) 覆盖写：旧内容（含损坏内容）被完整新内容原子替换；
 *  3) trailingNewline 语义保持（既有文件形态不漂移）；
 *  4) pack-registry writeInstalledPacks 走原子写——截断形态不再可能由写路径产生。
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const require_ = createRequire(import.meta.url);
const { atomicWriteJson } = require_(path.join(ROOT, 'core/packages/std/atomic-file.js'));
// UPG-P0-04 D1：旧路径保留薄 re-export 兼容（既有消费者可继续 require）
const { atomicWriteJson: atomicWriteJsonViaShim } = require_(path.join(ROOT, 'core/shared-backend/atomic-file.js'));
assert.equal(typeof atomicWriteJsonViaShim, 'function');

function tmpFile(name) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'w5-03-atomic-'));
  return path.join(dir, name);
}

test('W5-03 契约 1：写后目标完整合法 JSON，临时文件零残留', () => {
  const file = tmpFile('store.json');
  atomicWriteJson(file, { items: ['a', 'b'], n: 2 });
  const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
  assert.deepEqual(parsed, { items: ['a', 'b'], n: 2 });
  const residues = fs.readdirSync(path.dirname(file)).filter((f) => f.includes('.tmp'));
  assert.deepEqual(residues, [], `临时文件必须零残留（实读 ${JSON.stringify(residues)}）`);
});

test('W5-03 契约 2：覆盖写替换损坏旧内容（截断→完整，单次 rename 原子）', () => {
  const file = tmpFile('registry.json');
  fs.writeFileSync(file, '{"packs":[{"packId":"trunca', 'utf8'); // 模拟历史截断现场
  atomicWriteJson(file, { packs: [{ packId: 'a' }, { packId: 'b' }, { packId: 'c' }] });
  const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
  assert.equal(parsed.packs.length, 3, '覆盖写后必须是完整新清单');
});

test('W5-03 契约 3：trailingNewline 语义保持', () => {
  const file = tmpFile('with-nl.json');
  atomicWriteJson(file, { ok: 1 }, { trailingNewline: true });
  assert.ok(fs.readFileSync(file, 'utf8').endsWith('\n'), '显式要求时保留尾换行');
  const file2 = tmpFile('no-nl.json');
  atomicWriteJson(file2, { ok: 1 });
  assert.ok(!fs.readFileSync(file2, 'utf8').endsWith('\n'), '缺省不追加尾换行');
});

test('W5-03 契约 4：pack-registry writeInstalledPacks 走原子写（pid 唯一 tmp，无直写残留面）', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'w5-03-packs-'));
  const { writeInstalledPacks, readInstalledPacks } = require_(path.join(ROOT, 'core/shared-backend/pack-registry.js'));
  const packs = [
    { packId: 'pack-a', packRoot: '/tmp/packs/a', version: '1.0.0' },
    { packId: 'pack-b', packRoot: '/tmp/packs/b', version: '1.0.0' },
    { packId: 'pack-c', packRoot: '/tmp/packs/c', version: '1.0.0' },
  ];
  writeInstalledPacks(dir, packs);
  const readBack = readInstalledPacks(dir);
  assert.equal(readBack.length, 3, '三包登记完整（实读 ' + JSON.stringify(readBack && readBack.map && readBack.map((p) => p.packId)) + '）');
  const residues = fs.readdirSync(dir).filter((f) => f.includes('.tmp'));
  assert.deepEqual(residues, [], 'packs-record 写后零临时残留');
});
