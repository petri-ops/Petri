/**
 * PETRI-REDUNDANCY-CLEANUP-2026-12-15 HK-01 — 删档清理验收（仅删档 + 过期文档修正）。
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
const readJson = (rel) => JSON.parse(read(rel));
const exists = (rel) => fs.existsSync(path.join(ROOT, rel));

const DELETED_SHIMS = [
  'core/shared-backend/llm-providers/dashscope-vision.js',
  'core/shared-backend/llm-providers/dashscope.js',
  'core/shared-backend/loop-controller.js',
  'core/shared-backend/loop-stall-resume.js',
  'core/petri-server/helpers/approval/permissions-contract.js',
  'core/petri-server/helpers/harness/approval-tiers.js',
  'core/petri-server/helpers/harness/artifact-verify.js',
  'core/petri-server/helpers/harness/harness-state.js',
  'core/petri-server/helpers/tools-executor/tool-result-misc.js',
];

test('删档 1：9 个零引用 shim 已删除，真实 kernel 实现仍在且合同测试/脚本已直连', () => {
  for (const rel of DELETED_SHIMS) assert.equal(exists(rel), false, `零引用 shim 应已删除: ${rel}`);
  for (const rel of [
    'core/packages/kernel-adapters/providers/dashscope-vision.js',
    'core/packages/kernel-adapters/providers/dashscope.js',
    'core/packages/kernel/loop/loop-controller.js',
    'core/packages/kernel/loop/loop-stall-resume.js',
    'core/packages/kernel/policy/permissions-contract.js',
    'core/packages/kernel/harness/approval-tiers.js',
    'core/packages/kernel/harness/artifact-verify.js',
    'core/packages/kernel/harness/harness-state.js',
    'core/packages/kernel/lib/tool-result-misc.js',
  ]) {
    assert.ok(exists(rel), `真实实现不得缺失: ${rel}`);
  }
  const loopController = require(path.join(ROOT, 'core/packages/kernel/loop/loop-controller.js'));
  assert.equal(typeof loopController.deriveObservedStateDigest, 'function');
  const harnessState = require(path.join(ROOT, 'core/packages/kernel/harness/harness-state.js'));
  assert.equal(typeof harnessState.createHarnessRunState, 'function');
  const toolResultMisc = require(path.join(ROOT, 'core/packages/kernel/lib/tool-result-misc.js'));
  assert.equal(toolResultMisc.parseStoredToolResult({ result_json: '{"ok":true}' }).ok, true);

  for (const rel of [
    'test/loop-controller.test.mjs',
    'test/loop-controller-integration.test.mjs',
    'test/loop-stall-resume.test.mjs',
    'test/upg-p1-01-harness-v2.test.mjs',
  ]) {
    assert.equal(read(rel).includes('core/shared-backend/loop-controller.js'), false, `${rel} 不应再引用已删 shim`);
  }
  for (const rel of [
    'scripts/agent-kernel-sdk-s1.mjs',
    'scripts/agent-kernel-sdk-s4.mjs',
    'scripts/agent-kernel-sdk-s6.mjs',
    'scripts/agent-kernel-sdk-s7.mjs',
  ]) {
    const source = read(rel);
    for (const dead of ['core/shared-backend/loop-controller.js', 'core/petri-server/helpers/harness/approval-tiers.js', 'core/petri-server/helpers/tools-executor/tool-result-misc.js']) {
      assert.equal(source.includes(dead), false, `${rel} 不应再引用已删 shim ${dead}`);
    }
  }
});

test('删档 2：3 个未使用依赖已移除且 package/lockfile 一致', () => {
  const rootPkg = readJson('package.json');
  const rootLock = readJson('package-lock.json');
  const frontPkg = readJson('frontend/package.json');
  const frontLock = readJson('frontend/package-lock.json');
  assert.equal(rootPkg.devDependencies['@electron/rebuild'], undefined);
  assert.equal(rootLock.packages[''].devDependencies['@electron/rebuild'], undefined);
  assert.equal(frontPkg.dependencies['@codemirror/lint'], undefined);
  assert.equal(frontPkg.dependencies['remark-admonitions'], undefined);
  assert.equal(frontLock.packages[''].dependencies['@codemirror/lint'], undefined);
  assert.equal(frontLock.packages[''].dependencies['remark-admonitions'], undefined);
  assert.equal(frontLock.version, frontPkg.version, 'frontend lock/package version 应一致');
});

test('删档 3/4：误生成 undefined/ 已清理，knip.json 冗余配置已收敛', () => {
  assert.equal(exists('undefined'), false);
  const cfg = readJson('knip.json');
  assert.equal('entry' in cfg, false, 'top-level entry 在 workspaces 模式被忽略，应移除');
  assert.equal('project' in cfg, false, 'top-level project 在 workspaces 模式被忽略，应移除');
  assert.equal('ignore' in cfg, false);
  assert.equal('ignoreBinaries' in cfg, false);
  assert.deepEqual(cfg.ignoreDependencies, ['@types/react-dom', 'react-dom']);
  assert.equal(cfg.workspaces.frontend.entry.includes('frontend/src/main.tsx'), false);
  assert.equal(cfg.workspaces['.'].entry.includes('src/main.js'), false);
});

test('删档 5：零引用导出/类型已裁剪，未确认的公共面相容保留', () => {
  const installCore = require(path.join(ROOT, 'src/main/install-deep-link-core.js'));
  for (const name of [
    'MAX_MCP_CONFIG_BYTES', 'MAX_MANIFEST_BYTES', 'MAX_ARCHIVE_BYTES',
    'allowPrivate', 'isPrivateHostname', 'isLoopbackHostname', 'validateRemoteUrl', 'downloadGuarded',
  ]) {
    assert.equal(Object.prototype.hasOwnProperty.call(installCore, name), false, `零引用导出应已裁剪: ${name}`);
  }
  assert.equal(typeof installCore.parseInstallDeepLink, 'function');

  const pluginManager = read('src/plugin-manager.js');
  for (const name of ['normalizeRemotePluginEntry', 'installContentPlugin', 'installFigcodePack']) {
    assert.match(pluginManager, new RegExp(`^  ${name},$`, 'm'), `公共导出表声明保留项未强制删除: ${name}`);
  }

  const viewer = read('frontend/src/components/result-studio/viewerRegistry.ts');
  assert.equal(viewer.includes('function viewerProfileCanCompare'), false, '零引用且无内部引用的未用函数已删除');
  const packData = read('frontend/src/lib/workSurface/packResultData.ts');
  assert.equal(packData.includes('usePackResultData'), false, '零引用且无内部引用的未用 hook 已删除');
  const packWrite = read('frontend/src/lib/workSurface/packWriteBridge.ts');
  assert.equal(packWrite.includes('export const PACK_WRITE_BRIDGE_VERSION'), false);
  assert.ok(packWrite.includes('const PACK_WRITE_BRIDGE_VERSION'));
  const toast = read('frontend/src/components/common/ToastProvider.tsx');
  assert.equal(toast.includes('export type ToastVariant'), false);
  assert.equal(toast.includes('export interface ToastOptions'), false);
  assert.ok(toast.includes('type ToastVariant'));
  assert.ok(toast.includes('interface ToastOptions'));

  const baseline = readJson('test/knip-baseline.json');
  assert.equal(baseline.keys.includes('exports::frontend/src/lib/workSurface/packWriteBridge.ts::PACK_WRITE_BRIDGE_VERSION'), false);
  assert.equal(baseline.keys.includes('types::frontend/src/components/common/ToastProvider.tsx::ToastVariant'), false);
  assert.ok(baseline.keys.includes('exports::src/plugin-manager.js::installContentPlugin'), '未删的公共导出应仍在基线');
  assert.ok(baseline.keys.length <= 351, `保留面只减不增（当前 ${baseline.keys.length}）`);
});

test('删档 6：过期文档描述已修正（ledger 计数、API 草案、agent-kernel plan）', () => {
  const ledger = read('docs/shim-retirement-ledger.md');
  assert.ok(ledger.includes('## 1. shared-backend shim（25）'));
  assert.ok(ledger.includes('## 2. petri-server/helpers 薄 shim（22）'));
  assert.equal(ledger.includes('薄 shim（28）'), false);
  assert.equal(/\| `core\/shared-backend\/loop-controller\.js` \|/.test(ledger), false);
  assert.ok(ledger.includes('PETRI-REDUNDANCY-CLEANUP-2026-12-15 删档清理'));

  const draft = read('docs/host-sdk-public-api-draft-2026-12-15.md');
  assert.ok(draft.includes('历史状态（2026-12-15 更新）'));
  assert.ok(draft.includes('已被 HOST-SDK-H5 1.0 冻结取代'));
  assert.ok(draft.includes("hostSdkRange: '^1.0.0'"));
  assert.ok(draft.includes("status: 'current'"));
  assert.equal(draft.includes("hostSdkRange: '^0.1.0-preview.0'"), false);
  assert.ok(draft.includes('薄 shim 已于 H5 删除'));

  const plan = read('docs/agent-kernel-sdk-plan-2026-12-15.md');
  assert.match(plan.split('\n')[0], /host-sdk H1–H5 已收口/);
  assert.equal(plan.split('\n')[0].includes('planned / queued'), false);
  const registry = readJson('docs/DOC-REGISTRY.json');
  assert.ok(registry.documents.some((doc) => doc.id === 'PETRI-REDUNDANCY-CLEANUP-2026-12-15'));
  assert.ok(read('docs/README.md').includes('./petri-redundancy-cleanup-2026-12-15.md'));
});
