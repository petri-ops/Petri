/**
 * KNOWN-RED-CLEANUP-2026-12-19 — 既有红清零契约（HK-01）。
 *
 * 用户发令 2026-12-19「那就搞完吧」：清理四条既有红——
 *  1) test/host-sdk-h5.test.mjs（SERVER-PROMOTE 后旧 ../../packages 路径断言 stale）
 *  2) test/upg-p0-05-product-convergence.test.mjs（UI-699 deferred 断言被 2026-12-17 实机翻 verified 后 stale）
 *  3) knip 保留面 249 键未下调（--update 收敛至真相）
 *  4) quality:perf coreSha 漂移 + quality:ear manifest/资产化漂移（EAR ≥40%、K-26 口径）
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { hasEvidence, readEvidenceText } from '../scripts/asset-archive.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const read = (rel) => (rel.startsWith('acceptance/') ? readEvidenceText(rel) : fs.readFileSync(path.join(ROOT, rel), 'utf8'));
const exists = (rel) => (rel.startsWith('acceptance/') ? hasEvidence(rel) : fs.existsSync(path.join(ROOT, rel)));
const cleanEnv = { ...process.env };
delete cleanEnv.NODE_TEST_CONTEXT;
const runNode = (args) => spawnSync(process.execPath, args, { cwd: ROOT, encoding: 'utf8', timeout: 180000, maxBuffer: 64 * 1024 * 1024, env: cleanEnv });

test('KR-01 stale 测试归位：host-sdk-h5（server 提升后路径）与 upg-p0-05（UI-699 后续翻 verified）', () => {
  const h5 = runNode(['--test', 'test/host-sdk-h5.test.mjs']);
  assert.equal(h5.status, 0, `${h5.stdout}\n${h5.stderr}`);
  const upg = runNode(['--test', 'test/upg-p0-05-product-convergence.test.mjs']);
  assert.equal(upg.status, 0, `${upg.stdout}\n${upg.stderr}`);
  const ledger = read('docs/ui-productization-audit.md');
  const heading = ledger.split('\n').find((line) => line.startsWith('## UI-699:'));
  assert.ok(heading && /翻 verified/.test(heading), 'UI-699 后续翻 verified 记录在册');
  assert.ok(exists('acceptance/ui-699-761-data-state-backlog-2026-12-17/ui-699-conv-long-list.webp'), 'UI-699 翻 verified 证据在盘');
});

test('KR-02 knip 保留面下调至真相（249→247，无待下调条目）', () => {
  const baseline = JSON.parse(read('test/knip-baseline.json'));
  assert.equal(baseline.keys.includes('exports::src/main/core-utils.js::resolveCoreRoot'), false, 'resolveCoreRoot 已清理并移出基线');
  assert.equal(baseline.keys.includes('files::src/owned-backend-supervisor.js'), false, '已删 shim 移出基线');
  const r = runNode(['scripts/knip-ratchet.mjs']);
  assert.equal(r.status, 0, `${r.stdout}\n${r.stderr}`);
  assert.match(r.stdout, /PASS/);
  assert.equal(/保留面已减少/.test(r.stdout), false, `仍有可下调条目：${r.stdout}`);
});

test('KR-03 quality:perf：热路径指纹重锚到当前源码（阈值/场景/中位数不动）', async () => {
  const { computeHotPathSha } = await import('../scripts/lib/block350-hot-paths.mjs');
  const baseline = JSON.parse(read('test/perf-baseline.json'));
  assert.equal(baseline.coreSha, computeHotPathSha(ROOT), '基线 coreSha = 当前热路径源码组合 sha');
  assert.match(baseline.coreShaNote, /KNOWN-RED-CLEANUP-2026-12-19/, 'coreShaNote 留因');
  const r = runNode(['scripts/block350-perf-gate.mjs']);
  assert.equal(r.status, 0, `${r.stdout}\n${r.stderr}`);
});

test('KR-04 quality:ear：manifest builder 重锚 + EAR ≥40%（K-26 口径保持）', () => {
  const manifest = JSON.parse(read('acceptance/block-351/assetized-manifest.json'));
  assert.ok(manifest.totals.acceptanceFiles >= 2013, `分母 ${manifest.totals.acceptanceFiles} 不得低于冻结 2013`);
  assert.ok(manifest.totals.earPct >= 40 && manifest.totals.earPct <= 45, `EAR ${manifest.totals.earPct}% 应在 40–45`);
  assert.ok(manifest.totals.assetized >= 871, `分子 ${manifest.totals.assetized} 不得低于 871`);
  const gate = runNode(['scripts/block351-ear.mjs', '--gate']);
  assert.equal(gate.status, 0, `${gate.stdout}\n${gate.stderr}`);
  const k26 = runNode(['--test', 'test/post-h9-k5-perf-evidence.test.mjs']);
  assert.equal(k26.status, 0, `${k26.stdout}\n${k26.stderr}`);
  assert.ok(exists('test/acceptance-assetization-restore-2026-12-19.test.mjs'), '资产化补测在盘');
});

test('KR-05 台账回写 + 证据落盘', () => {
  const plan = read('docs/known-red-cleanup-plan-2026-12-19.md');
  assert.match(plan, /状态：`completed`/, 'plan completed');
  assert.match(plan, /KR-01[\s\S]*KR-04/, 'plan 记录四条既有红处置');
  for (const f of ['REPORT.md', 'hk01-red.txt', 'hk01-green.txt', 'closeout.txt', 'reanchor-notes.txt']) {
    assert.ok(exists(`acceptance/known-red-cleanup-2026-12-19/${f}`), `证据 ${f} 在场`);
  }
  const doc = JSON.parse(read('docs/DOC-REGISTRY.json')).documents.find((d) => d.path === 'docs/known-red-cleanup-plan-2026-12-19.md');
  assert.equal(doc?.status, 'completed', 'DOC-REGISTRY completed');
});
