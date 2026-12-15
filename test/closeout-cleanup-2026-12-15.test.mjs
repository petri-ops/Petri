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

test('收尾1：旧 shim/宿主 binder 台账在场，剩余 25 shared-backend shim 全列出且全部仍在（不擅删）', () => {
  const ledgerRel = 'docs/shim-retirement-ledger.md';
  assert.ok(exists(ledgerRel));
  const ledger = read(ledgerRel);
  assert.ok(ledger.includes('shared-backend shim（25）'));
  assert.ok(ledger.includes('2027-03-31'));
  assert.ok(ledger.includes('2027-06-30'));
  const shimPaths = [...ledger.matchAll(/\| `(core\/shared-backend\/[^`]+)` \|/g)].map((m) => m[1]);
  assert.equal(new Set(shimPaths).size, 25, '台账必须列出剩余 25 个 shared-backend shim');
  for (const rel of shimPaths) assert.ok(exists(rel), `shim 不得被擅删: ${rel}`);
  const helperRows = [...ledger.matchAll(/\| `(core\/petri-server\/helpers\/[^`]+)` \|/g)].map((m) => m[1]);
  assert.equal(helperRows.length, 46, '台账需覆盖剩余 helpers shim(22)+binder(24)');
  for (const rel of helperRows) assert.ok(exists(rel), `旧路径不得被擅删: ${rel}`);
});

test('收尾2：core 三层结构与 packages 9 个子包 README 齐全', () => {
  const coreReadme = read('core/README.md');
  assert.ok(coreReadme.includes('core/packages/'));
  assert.ok(coreReadme.includes('core/petri-server/'));
  assert.ok(coreReadme.includes('core/shared-backend/'));
  const packages = ['kernel','kernel-adapters','kernel-cli','kernel-sdk-ts','shared-config','shared-copilot','shared-pack-assets','shared-telemetry','std'];
  assert.equal(packages.length, 9);
  const shared = new Set(['shared-copilot', 'shared-pack-assets', 'shared-telemetry']);
  for (const name of packages) {
    const rel = shared.has(name) ? `core/shared-packages/${name}/README.md` : `core/packages/${name}/README.md`;
    assert.ok(exists(rel), `缺 ${rel}`);
    assert.ok(read(rel).trim().length > 80, `${rel} 内容过少`);
  }
});

test('收尾3：canonical JSON/helper/常量/导出清理落地且边界不破', () => {
  const { stableStringify, stableValue, MAX_CANONICAL_DEPTH } = require(path.join(ROOT, 'core/packages/kernel/lib/canonical-json.js'));
  assert.equal(MAX_CANONICAL_DEPTH, 8);
  assert.equal(stableStringify({ b: 1, a: 2, d: new Date('2026-01-01T00:00:00.000Z') }), '{"a":2,"b":1,"d":"2026-01-01T00:00:00.000Z"}');
  assert.equal(stableValue(new Date('2026-01-01T00:00:00.000Z')), '2026-01-01T00:00:00.000Z');
  let deep = { leaf: 1 };
  for (let i = 0; i < 11; i += 1) deep = { n: deep };
  assert.ok(stableStringify(deep).includes('[object Object]'), 'depth guard 必须生效');
  for (const rel of [
    'core/packages/kernel/loop/loop-contract.js', 'core/packages/kernel/harness/harness-state.js',
    'core/shared-backend/artifact-profiles.js', 'core/shared-backend/result-ref-transaction-schema.js',
    'core/petri-server/helpers/automation/workflow-script.js', 'core/petri-server/helpers/scene3d.js',
  ]) {
    const text = read(rel);
    assert.ok(text.includes('canonical-json'), `${rel} 应改用 kernel canonical-json 单源`);
    assert.ok(!/^function (stableStringify|canonicalStringify|canonicalize|stableValue)\s*\(/m.test(text), `${rel} 不应保留本地 canonical 实现`);
  }
  assert.equal(typeof require(path.join(ROOT, 'core/packages/kernel/lib/truncate.js')).truncate, 'function');
  const helper = require(path.join(ROOT, 'core/packages/kernel-adapters/lib/ai-usage-helper.js'));
  assert.equal(typeof helper.getRecordAiUsage, 'function');
  const dims = require(path.join(ROOT, 'core/packages/kernel/memory/embedding-dim-guard.js'));
  assert.equal(dims.EMBEDDING_DIM, 1024);
  assert.equal(dims.EMBEDDING_MODEL, 'text-embedding-v3');
  const dashscope = require(path.join(ROOT, 'core/packages/kernel-adapters/providers/dashscope.js'));
  assert.equal(dashscope.EMBEDDING_MODEL, dims.EMBEDDING_MODEL);
  const kernel = require(path.join(ROOT, 'core/packages/kernel/index.js'));
  assert.equal(typeof kernel.loop.contract.validateLoopRun, 'function');
  assert.equal(kernel.loop.contract.pickSemanticFields, undefined, '明显过度的内部导出应已收缩');
  assert.equal(kernel.sdk.protocolError, undefined, '明显过度的内部导出应已收缩');
  assert.equal(kernel.harness.harnessState.actionKeyFor, undefined, '明显过度的内部导出应已收缩');
  assert.ok(exists('core/packages/kernel-adapters/providers/provider-usage.js'));
  assert.ok(exists('core/packages/kernel-adapters/providers/provider-request.js'));
  assert.ok(exists('core/packages/kernel-adapters/providers/provider-constants.js'));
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
  assert.ok(!exists('core/packages/kernel/sdk/clients/python/__pycache__'));
  assert.ok(!exists('resources/model3d/__pycache__'));
  assert.ok(!exists('dist/mac'), '旧 unpacked x64 打包缓存应已清理');
});
