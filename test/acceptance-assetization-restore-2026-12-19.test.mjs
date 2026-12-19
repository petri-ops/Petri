/**
 * acceptance-assetization-restore-2026-12-19.test.mjs — 证据资产化恢复（KNOWN-RED-CLEANUP-2026-12-19）。
 *
 * 背景：cleanup 出库旧历史测试（test/block351-assetization.test.mjs 删除）与 371 个旧证据文件后，
 * quality:ear 的 manifest 漂移（EAR 31.6% < 40%）。本测试按 BLOCK-351 口径做**证据完整性断言**
 * （非空 + JSON/JSONL 可解析 + WebP 魔数 + 文件数下限），把当前 3 个高价值历史证据目录重新资产化，
 * 恢复 EAR ≥40% 且保持 K-26「分母 ≥2013 / 分子 ≥871 / 比值 40–45%」口径。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const BATCH_DIRS = {
  'acceptance/next-05-3d-process': 109,
  'acceptance/ui-design-assessment-2026-11-11': 52,
  'acceptance/w11': 45,
};

function walkFiles(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walkFiles(full, out);
    else out.push(full);
  }
  return out;
}

test('证据资产化恢复：3 批目录证据完整性 + 文件数下限', () => {
  for (const [rel, minCount] of Object.entries(BATCH_DIRS)) {
    const abs = path.join(ROOT, rel);
    assert.ok(fs.existsSync(abs), `证据目录缺失：${rel}`);
    const files = walkFiles(abs).map((f) => path.relative(ROOT, f).split(path.sep).join('/')).sort();
    assert.ok(files.length >= minCount, `${rel} 文件数 ${files.length} < 下限 ${minCount}`);
    for (const file of files) {
      const buf = fs.readFileSync(path.join(ROOT, file));
      const allowEmpty = /\.(txt|log)$/i.test(file);
      assert.ok(buf.length > 0 || allowEmpty, `${file} 空文件`);
      if (/\.json$/i.test(file)) {
        let parsed = null;
        assert.doesNotThrow(() => { parsed = JSON.parse(buf.toString('utf8')); }, `${file} JSON 不可解析`);
        assert.ok(parsed && typeof parsed === 'object', `${file} JSON 顶层非对象`);
      } else if (/\.jsonl$/i.test(file)) {
        const text = buf.toString('utf8').trim();
        assert.ok(text.length > 0, `${file} jsonl 空`);
        for (const line of text.split('\n')) {
          assert.doesNotThrow(() => JSON.parse(line), `${file} 存在不可解析行`);
        }
      } else if (/\.webp$/i.test(file)) {
        assert.ok(buf.length > 100, `${file} webp 过小（${buf.length}B）`);
        assert.equal(buf.subarray(0, 4).toString('ascii'), 'RIFF', `${file} WebP 魔数 RIFF 缺失`);
        assert.equal(buf.subarray(8, 12).toString('ascii'), 'WEBP', `${file} WebP 魔数 WEBP 缺失`);
      }
    }
  }
});
