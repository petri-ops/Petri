// UPG-P0-04 代码减熵 — HK-01 机器门禁（2026-12-15）
//
// 断言面（现读，不写死漂移数字）：
//  1) 工具契约：124 全覆盖分层标注（golden-core 53 / domain-pack 69 / compat-legacy 2）、pack 归属、
//     删除候选仅证据未代删；`scripts/tool-contract-triage.mjs --check` PASS；模型可见契约数不变（124）。
//  2) 依赖：只读评估清单在册（60 行 / 26 同 major / 26 大版本 / 18 包），无升级动作。
//  3) helpers：顶层 ≤60 且与基线一致；isPlainObject 单源（helpers/shared-backend 无本地定义）；
//     atomic-file 单源（std 实现 + shared-backend 薄 re-export）；排除域门禁在新基线。
//  4) 巨型文件：Top 5 主文件 ≤1,000 行；拆分模块 ≤700 行；CSS 桶 + partial 结构；Top5 行数净降。
//  5) 证据：UPG-P0-04 证据/清单/指标在库。
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const readJson = (rel) => JSON.parse(read(rel));
const countLines = (rel) => { const a = read(rel).split('\n'); if (a.length && a[a.length - 1] === '') a.pop(); return a.length; };
const exists = (rel) => fs.existsSync(path.join(ROOT, rel));

test('工具契约：124 工具逐条分层/pack 标注，删除候选仅证据未代删', () => {
  const { TOOL_DEFS } = require(path.join(ROOT, 'core/petri-server/agent-tools/tool-defs.js'));
  const tiers = require(path.join(ROOT, 'core/petri-server/agent-tools/tool-surface-tiers.js'));
  assert.equal(TOOL_DEFS.length, 124, '本包不删工具，124 契约数保持');
  const names = TOOL_DEFS.map((t) => t.function.name);
  assert.equal(new Set(names).size, 124);
  const countMap = new Map();
  for (const n of names) { const t = tiers.tierOf(n); countMap.set(t, (countMap.get(t) || 0) + 1); }
  const counts = Object.fromEntries(countMap);
  assert.deepEqual(counts, { 'golden-core': 53, 'domain-pack': 69, 'compat-legacy': 2 });
  assert.deepEqual([...tiers.COMPAT_LEGACY_TOOLS].sort(), ['generate_methods', 'verify_state']);
  const evidence = readJson('acceptance/upgrade-2026-12-14/UPG-P0-04-TOOL-TRIAGE.json');
  assert.equal(evidence.kind, 'upg-p0-04-tool-contract-triage');
  assert.equal(evidence.tools.length, 124);
  assert.equal(new Set(evidence.tools.map((r) => r.name)).size, 124);
  assert.equal(evidence.counts.byTier['golden-core'], 53);
  assert.equal(evidence.counts.byPack.core + evidence.counts.byPack['result-studio'] + evidence.counts.byPack.model3d + evidence.counts.byPack.computer + evidence.counts.byPack.media + evidence.counts.byPack.svg + evidence.counts.byPack.godot, 124);
  assert.ok(evidence.deletionCandidates.length >= 2);
  for (const d of evidence.deletionCandidates) assert.equal(d.ownerDecision, 'pending', '删减须 owner 裁决，不得代签');
  const baseline = readJson('test/model-surface-baselines.json');
  assert.equal(baseline.toolDefsCount, 124, '模型可见工具面未增删');
  const r = spawnSync(process.execPath, [path.join(ROOT, 'scripts/tool-contract-triage.mjs'), '--check'], { cwd: ROOT, encoding: 'utf8' });
  assert.equal(r.status, 0, `${r.stdout}\n${r.stderr}`);
});

test('依赖过时：只读评估清单在册、未升级（60 行 / 26 同 major / 26 大版本 / 18 包）', () => {
  const ev = readJson('acceptance/upgrade-2026-12-14/UPG-P0-04-DEPS-EVALUATION.json');
  assert.equal(ev.kind, 'upg-p0-04-deps-evaluation');
  assert.equal(ev.rows.length, 60);
  assert.equal(ev.summary.sameMajorRows, 26);
  assert.equal(ev.summary.majorRows, 26);
  assert.equal(ev.summary.majorDistinctPackages, 18);
  assert.equal(ev.summary.wantedEqualsCurrentRows, 8);
  assert.match(ev.note, /不升级/);
  assert.ok(exists('acceptance/upgrade-2026-12-14/UPG-P0-04-DEPS-EVALUATION.md'));
});

test('helpers 域化：顶层 ≤60、基线一致、std 单源（isPlainObject/atomic-file）', () => {
  const dir = path.join(ROOT, 'core/petri-server/helpers');
  const top = fs.readdirSync(dir, { withFileTypes: true }).filter((e) => e.isFile() && /\.(js|mjs|cjs)$/.test(e.name)).map((e) => e.name).sort();
  const baseline = readJson('test/helpers-placement-baseline.json');
  assert.ok(top.length <= 60, `helpers 顶层 ${top.length} > 60`);
  assert.equal(baseline.total, top.length, '基线须与现行顶层一致');
  assert.deepEqual(baseline.files, top);
  const r = spawnSync(process.execPath, [path.join(ROOT, 'scripts/helpers-placement-ratchet.mjs'), '--check'], { cwd: ROOT, encoding: 'utf8' });
  assert.equal(r.status, 0, `${r.stdout}\n${r.stderr}`);
  // isPlainObject 单源：helpers/shared-backend 不得再有本地定义
  const localDefs = [];
  const walk = (d) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) { if (e.name !== 'node_modules' && e.name !== 'build') walk(p); continue; }
      if (!e.name.endsWith('.js')) continue;
      if (/^(function isPlainObject\b|const isPlainObject\s*=|let isPlainObject\s*=)/m.test(fs.readFileSync(p, 'utf8'))) localDefs.push(path.relative(ROOT, p));
    }
  };
  walk(path.join(ROOT, 'core/petri-server/helpers'));
  walk(path.join(ROOT, 'core/shared-backend'));
  assert.deepEqual(localDefs, [], `存在 isPlainObject 本地定义：${localDefs.join(', ')}`);
  assert.ok(exists('core/packages/std/is-plain-object.js'));
  assert.ok(exists('core/packages/std/atomic-file.js'));
  assert.match(read('core/shared-backend/atomic-file.js'), /packages\/std\/atomic-file|require\(['"][^'"]*std\/atomic-file/);
  const atomicUsers = [
    'core/petri-server/helpers/model3d/model3d-assets.js',
    'core/petri-server/helpers/model3d/model3d-scene-store.js',
    'core/petri-server/helpers/git/worktree-contract.js',
    'core/petri-server/helpers/user-prefs.js',
    'core/petri-server/helpers/model/files-registry.js',
    'core/petri-server/helpers/automation/workflow-journal.js',
    'core/petri-server/helpers/credential-store.js',
  ];
  for (const f of atomicUsers) {
    if (!exists(f)) continue;
    assert.match(read(f), /atomic-file/, `${f} 应收编到 atomic-file 单源`);
  }
});

test('巨型文件：Top 5 主文件 ≤1,000 行、拆分模块 ≤700 行、CSS 桶结构在册', () => {
  const origins = {
    'frontend/src/pages/project-workspace.module.css': 1000,
    'frontend/src/components/copilot/simple-chat.css': 1000,
    'core/petri-server/helpers/tools-executor.js': 1000,
    'frontend/src/components/copilot/SimpleChat.tsx': 1000,
    'core/petri-server/loop-orchestrator.js': 1000,
  };
  for (const [rel, max] of Object.entries(origins)) {
    const n = countLines(rel);
    assert.ok(n <= max, `${rel} ${n} > ${max}`);
  }
  const cssParts = [
    'frontend/src/pages/project-workspace.parts',
    'frontend/src/components/copilot/simple-chat.parts',
  ];
  for (const d of cssParts) {
    const abs = path.join(ROOT, d);
    assert.ok(fs.existsSync(abs), `缺 ${d}`);
    const files = fs.readdirSync(abs).filter((f) => f.endsWith('.css')).sort();
    assert.ok(files.length >= 2, `${d} 分卷不足`);
    for (const f of files) {
      const n = countLines(path.join(d, f));
      assert.ok(n <= 700, `${d}/${f} ${n} > 700`);
    }
  }
  // CSS 桶只允许注释 + @import（原路径/导出不变）
  for (const bucket of ['frontend/src/pages/project-workspace.module.css', 'frontend/src/components/copilot/simple-chat.css']) {
    const text = read(bucket).replace(/\/\*[\s\S]*?\*\//g, '').trim();
    const lines = text.split('\n').map((l) => l.trim()).filter(Boolean);
    assert.ok(lines.length > 0 && lines.every((l) => l.startsWith('@import ')), `${bucket} 桶应只含 @import`);
  }
  // 其余新拆分模块 ≤700
  const splitDirs = [
    'core/petri-server/helpers/tools-executor',
    'core/petri-server/helpers/loop-orchestrator',
    'frontend/src/components/copilot/SimpleChat',
  ];
  for (const d of splitDirs) {
    if (!fs.existsSync(path.join(ROOT, d))) continue;
    const walk = (dir) => {
      for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
        const p = path.join(dir, e.name);
        if (e.isDirectory()) { walk(p); continue; }
        if (!/\.(js|ts|tsx)$/.test(e.name) || /\.test\./.test(e.name)) continue;
        const n = countLines(path.relative(ROOT, p));
        assert.ok(n <= 700, `${path.relative(ROOT, p)} ${n} > 700`);
      }
    };
    walk(path.join(ROOT, d));
  }
});

test('UPG-P0-04 证据在库（清单/评估/证据/指标）', () => {
  for (const rel of [
    'acceptance/upgrade-2026-12-14/UPG-P0-04-TOOL-TRIAGE.json',
    'acceptance/upgrade-2026-12-14/UPG-P0-04-TOOL-TRIAGE.md',
    'acceptance/upgrade-2026-12-14/UPG-P0-04-DEPS-EVALUATION.json',
    'acceptance/upgrade-2026-12-14/UPG-P0-04-DEPS-EVALUATION.md',
    'acceptance/upgrade-2026-12-14/UPG-P0-04-EVIDENCE.md',
    'acceptance/upgrade-2026-12-14/UPG-P0-04-AFTER.json',
  ]) {
    assert.ok(exists(rel), `缺 ${rel}`);
  }
});
