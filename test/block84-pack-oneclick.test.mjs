import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const packRegistry = require('../host/shared-backend/domain/pack-registry.js');
const toolRegistry = require('../host/server/tool-registry.js');

// 真包定位：pack 仓与 desktop 仓同级（AGENTS.md/ask 事实「pack 仓在 ../petri-pack-bio」）。
// 勿硬编码机器绝对路径——block-84 原版写死 D:/<workdir>/petri-pack-bio（作者 Windows 机），
// 换机即 pack_json_missing 三连红；同级解析在原机上落点不变，跨机可移植。
const REAL_PACK = path.resolve(root, '..', 'petri-pack-bio');
// AUDIT-LOG 🟡（2026-11-02 同族处置）：真包断言依赖同级仓 petri-pack-bio——缺席时
// 真包四测 skip 并如实打印（环境缺失不是产品回归；克隆 ../petri-pack-bio 后复跑）。
const REAL_PACK_PRESENT = fs.existsSync(path.join(REAL_PACK, 'pack.json'));
const needsRealPack = { skip: REAL_PACK_PRESENT ? undefined : '同级仓 petri-pack-bio 缺席（环境项，克隆后复跑）' };

function tempDataDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'block84-packs-'));
}

test('BLOCK-84 pack validation: pack.json contract and loadability hard evidence', needsRealPack, () => {
  // 缺 pack.json
  const empty = fs.mkdtempSync(path.join(os.tmpdir(), 'block84-empty-'));
  assert.equal(packRegistry.validatePackDir(empty).error, 'pack_json_missing');
  // 坏 JSON
  fs.writeFileSync(path.join(empty, 'pack.json'), '{oops');
  assert.ok(packRegistry.validatePackDir(empty).error.startsWith('pack_json_invalid'));
  // 缺内容目录（既无 plugins/installed.json，也无 skills/ 或 promptFragments/）
  fs.writeFileSync(path.join(empty, 'pack.json'), JSON.stringify({ packId: 'x' }));
  assert.equal(packRegistry.validatePackDir(empty).error, 'pack_content_missing');
  // 真包通过
  const real = packRegistry.validatePackDir(REAL_PACK);
  assert.equal(real.ok, true, JSON.stringify(real));
  assert.equal(real.pack.packId, 'petri-pack-bio');
});

test('BLOCK-84 install is an idempotent upsert; uninstall removes the record only', needsRealPack, () => {
  const dataDir = tempDataDir();
  const first = packRegistry.installPack(dataDir, REAL_PACK);
  assert.equal(first.ok, true);
  assert.equal(first.pack.packId, 'petri-pack-bio');
  // 幂等：重复安装 = 更新（不产生第二条）
  const second = packRegistry.installPack(dataDir, REAL_PACK);
  assert.equal(second.ok, true);
  assert.equal(second.updated, true);
  assert.equal(packRegistry.readInstalledPacks(dataDir).length, 1);
  // 记录文件确实落在 dataDir/packs/installed.json
  assert.ok(fs.existsSync(packRegistry.packsRecordFile(dataDir)));
  // 卸载 = 只移记录（包文件不动）
  const removed = packRegistry.uninstallPack(dataDir, 'petri-pack-bio');
  assert.equal(removed.ok, true);
  assert.equal(packRegistry.readInstalledPacks(dataDir).length, 0);
  assert.ok(fs.existsSync(path.join(REAL_PACK, 'pack.json')), '包文件是用户资产，不得删除');
  // 卸载未安装的包 → 明确错误
  assert.equal(packRegistry.uninstallPack(dataDir, 'petri-pack-bio').error, 'pack_not_installed');
});

test('BLOCK-84 discovery finds the sibling pack automatically', needsRealPack, () => {
  const available = packRegistry.discoverAvailablePacks({ projectRoot: root });
  assert.ok(available.some((p) => p.packId === 'petri-pack-bio'), JSON.stringify(available.map((p) => p.packId)));
});

test('BLOCK-84 tool-registry supports additive domain registration (dev env + pack boot share one mechanism)', () => {
  // 空表起点（核心默认态）
  assert.equal(Object.keys(toolRegistry.TOOLS).length, 0);
  // 叠加注册：使用自包含临时 registry fixture（item 94 后 petri-pack-bio 为纯内容包，不再携带 registry/）
  const fixtureDir = tempDataDir();
  const registryFile = path.join(fixtureDir, 'tool-registry.json');
  fs.writeFileSync(registryFile, JSON.stringify({
    TOOLS: {
      deseq2: { displayName: 'DESeq2', script: '', lang: 'r', pluginOnly: true },
      'volcano-plot': { displayName: 'Volcano Plot', script: '', lang: 'r', pluginOnly: true },
    },
    TOOL_ALIASES: { deg: 'deseq2' },
  }));
  const result = toolRegistry.registerDomainToolsFile(registryFile);
  assert.equal(result.ok, true);
  assert.equal(result.merged, 2);
  assert.equal(toolRegistry.resolveToolId('deseq2'), 'deseq2');
  assert.equal(toolRegistry.resolveToolId('deg'), 'deseq2');
  assert.equal(toolRegistry.resolveToolId('enrichment'), null);
  assert.equal(toolRegistry.getToolConfig('deseq2').lang, 'r');
  // 缺文件=诚实失败不阻塞
  assert.equal(toolRegistry.registerDomainToolsFile(path.join(os.tmpdir(), 'block84-nope.json')).error, 'registry_file_missing');
});

test('BLOCK-84 zero-pack boot wiring stays honest: record absent = no wiring', () => {
  const dataDir = tempDataDir();
  assert.deepEqual(packRegistry.readInstalledPacks(dataDir), []);
});
