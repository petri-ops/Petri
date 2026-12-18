/**
 * 收尾整理工作包（2026-12-15）HK-01 — 5 项校验：shim 台账、文档、冗余清理、边界入口、归档索引。
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const exists = (rel) => fs.existsSync(path.join(ROOT, rel));

test('收尾1：旧 shim 退场台账与保留 host binder 在场（HOST-REFACTOR-BF 更新）', () => {
  const ledgerRel = 'docs/shim-retirement-ledger.md';
  assert.ok(exists(ledgerRel));
  const ledger = read(ledgerRel);
  assert.ok(ledger.includes('已退场薄 shim（46'));
  assert.ok(ledger.includes('保留 host binder（24'));
  assert.ok(ledger.includes('2027-06-30'));
  const retiredBlock = ledger.split('## 1. 已退场薄 shim')[1].split('## 2.')[0];
  const retiredPaths = [...retiredBlock.matchAll(/\| `(host\/[^`]+)` \|/g)].map((m) => m[1]);
  assert.equal(new Set(retiredPaths).size, 46, '台账必须列出已退场 46 个薄 shim');
  for (const rel of retiredPaths) assert.equal(exists(rel), false, `薄 shim 应已退场: ${rel}`);
  const binderBlock = ledger.split('## 2. 保留 host binder')[1].split('\n---\n')[0];
  const binderPaths = [...binderBlock.matchAll(/\| `(host\/[^`]+)` \|/g)].map((m) => m[1]);
  assert.equal(new Set(binderPaths).size, 24, '保留 24 个 host binder');
  for (const rel of binderPaths) assert.ok(exists(rel), `host binder 不得误删: ${rel}`);
});

test('收尾2：core 三层结构与 packages 9 个子包 README 齐全', () => {
  const coreReadme = read('host/README.md');
  assert.ok(coreReadme.includes('host/packages/'));
  assert.ok(coreReadme.includes('host/server/'));
  assert.ok(coreReadme.includes('host/shared-backend/'));
  // MAIN-REPO-EXTRACT E5：shared-copilot 已抽离至独立仓 ../petri-copilot-ui（host/packages/copilot-ui 符号链接）；
  // 余下 8 个主仓包（host/packages 6 内核/host + 2 共享包）。
  const packages = ['kernel','kernel-adapters','kernel-cli','kernel-sdk-ts','shared-config','shared-pack-assets','shared-telemetry','std'];
  assert.equal(packages.length, 8);
  const shared = new Set(['shared-pack-assets', 'shared-telemetry']);
  for (const name of packages) {
    const rel = shared.has(name) ? `host/shared-packages/${name}/README.md` : `host/packages/${name}/README.md`;
    assert.ok(exists(rel), `缺 ${rel}`);
    assert.ok(read(rel).trim().length > 80, `${rel} 内容过少`);
  }
});

test('收尾3：canonical JSON/helper/常量/导出清理落地且边界不破', () => {
  const { stableStringify, stableValue, MAX_CANONICAL_DEPTH } = require(path.join(ROOT, 'host/packages/kernel/lib/canonical-json.js'));
  assert.equal(MAX_CANONICAL_DEPTH, 8);
  assert.equal(stableStringify({ b: 1, a: 2, d: new Date('2026-01-01T00:00:00.000Z') }), '{"a":2,"b":1,"d":"2026-01-01T00:00:00.000Z"}');
  assert.equal(stableValue(new Date('2026-01-01T00:00:00.000Z')), '2026-01-01T00:00:00.000Z');
  let deep = { leaf: 1 };
  for (let i = 0; i < 11; i += 1) deep = { n: deep };
  assert.ok(stableStringify(deep).includes('[object Object]'), 'depth guard 必须生效');
  for (const rel of [
    'host/packages/kernel/loop/loop-contract.js', 'host/packages/kernel/harness/harness-state.js',
    'host/shared-backend/domain/artifact-profiles.js', 'host/shared-backend/domain/result-ref-transaction-schema.js',
    'host/server/helpers/automation/workflow-script.js', 'host/server/helpers/scene3d.js',
  ]) {
    const text = read(rel);
    assert.ok(text.includes('canonical-json'), `${rel} 应改用 kernel canonical-json 单源`);
    assert.ok(!/^function (stableStringify|canonicalStringify|canonicalize|stableValue)\s*\(/m.test(text), `${rel} 不应保留本地 canonical 实现`);
  }
  assert.equal(typeof require(path.join(ROOT, 'host/packages/kernel/lib/truncate.js')).truncate, 'function');
  const helper = require(path.join(ROOT, 'host/packages/kernel-adapters/lib/ai-usage-helper.js'));
  assert.equal(typeof helper.getRecordAiUsage, 'function');
  const dims = require(path.join(ROOT, 'host/packages/kernel/memory/embedding-dim-guard.js'));
  assert.equal(dims.EMBEDDING_DIM, 1024);
  assert.equal(dims.EMBEDDING_MODEL, 'text-embedding-v3');
  const dashscope = require(path.join(ROOT, 'host/packages/kernel-adapters/providers/dashscope.js'));
  assert.equal(dashscope.EMBEDDING_MODEL, dims.EMBEDDING_MODEL);
  const kernel = require(path.join(ROOT, 'host/packages/kernel/index.js'));
  assert.equal(typeof kernel.loop.contract.validateLoopRun, 'function');
  assert.equal(kernel.loop.contract.pickSemanticFields, undefined, '明显过度的内部导出应已收缩');
  assert.equal(kernel.sdk.protocolError, undefined, '明显过度的内部导出应已收缩');
  assert.equal(kernel.harness.harnessState.actionKeyFor, undefined, '明显过度的内部导出应已收缩');
  assert.ok(exists('host/packages/kernel-adapters/providers/provider-usage.js'));
  assert.ok(exists('host/packages/kernel-adapters/providers/provider-request.js'));
  assert.ok(exists('host/packages/kernel-adapters/providers/provider-constants.js'));
});

test('收尾4：边界门禁与测试入口统一，S6-S9 重复边界用例已合并', () => {
  const pkg = JSON.parse(read('package.json'));
  assert.equal(pkg.scripts['gate:kernel-boundaries'], 'node scripts/kernel-boundary-gates.mjs');
  assert.equal(pkg.scripts['test:kernel-boundaries'], 'node --test test/kernel-boundary-gates.test.mjs');
  assert.ok(pkg.scripts.closeout.includes('--gate gate:kernel-boundaries'));
  assert.ok(exists('test/kernel-boundary-gates.test.mjs'));
  const mod = require(path.join(ROOT, 'scripts/kernel-boundary-gates.mjs'));
  const result = mod.runBoundaryGates();
  assert.equal(result.ok, true);
  assert.ok(result.filesScanned.kernel >= 74);
  assert.ok(result.filesScanned.adapters >= 38);
  for (const rel of ['test/agent-kernel-sdk-s6.test.mjs','test/agent-kernel-sdk-s7.test.mjs','test/agent-kernel-sdk-s8.test.mjs','test/agent-kernel-sdk-s9.test.mjs']) {
    assert.ok(!read(rel).includes('kernel-boundary-check.mjs'), `${rel} 不应再重复边界门禁用例`);
  }
});

test('收尾5：归档索引落档且阶段证据保留原位；本机 pyc 已清理', () => {
  assert.ok(exists('docs/archive/checkpoints/closeout-2026-12-15.md'));
  const index = read('docs/archive/checkpoints/closeout-2026-12-15.md');
  assert.ok(index.includes('阶段证据保留原位'));
  assert.ok(exists('acceptance/agent-kernel-sdk-s0/S0-REPORT.md'));
  assert.ok(exists('acceptance/agent-kernel-sdk-s11/S11-EVIDENCE.md'));
  assert.ok(exists('acceptance/agent-kernel-sdk-g10-smoke/KERNEL-SDK-G10-SMOKE.json'));
  assert.ok(!exists('host/packages/kernel/sdk/clients/python/__pycache__'));
  assert.ok(!exists('resources/model3d/__pycache__'));
  assert.ok(!exists('dist/mac'), '旧 unpacked x64 打包缓存应已清理');
});
