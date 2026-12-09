/**
 * W10-01 — 领域桶目录边界（packs/result-studio）+ W10-06 内核反向依赖解：
 * - RS 模块族 9 文件自 agent-tools//helpers 迁入 packs/result-studio/（领域桶第一个进驻域）
 * - 内核机器层（agent-runner / loop-orchestrator）经 agent-tools barrel 消费领域符号，
 *   不再直引领域模块（R6 门禁机械化：.dependency-cruiser.cjs）
 * - 零行为变化（纯搬移 + 相对路径改 + barrel 导出新增，存量测试承索）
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
const PACKS = 'core/petri-server/packs/result-studio';

// 统一临时 DB 自举（PETRI_DB_PATH 须在 require db.js 前生效；agent-query-result.test 同款）——
// barrel/registry 加载链引 db，无 DB 环境模块加载即炸（基线既有现象）
{
  const osx = require('node:os');
  const hereDir = path.dirname(fileURLToPath(import.meta.url));
  const Database = require(path.resolve(hereDir, '..', 'core', 'petri-server', 'node_modules', 'better-sqlite3'));
  const tempDbDir = fs.mkdtempSync(path.join(osx.tmpdir(), 'petri-w1001-db-'));
  const boot = new Database(path.join(tempDbDir, 'petri.db'));
  const migrationsDir = path.resolve(hereDir, '..', 'src', 'migrations');
  for (const f of fs.readdirSync(migrationsDir).filter((f) => f.endsWith('.sql')).sort()) {
    boot.exec(fs.readFileSync(path.join(migrationsDir, f), 'utf8'));
  }
  boot.close();
  process.env.PETRI_DB_PATH = path.join(tempDbDir, 'petri.db');
  process.on('exit', () => { try { fs.rmSync(tempDbDir, { recursive: true, force: true }); } catch {} });
}

const MOVED_MODULES = [
  'result-annotation-tools.js',
  'result-context-binding.js',
  'result-context-edit-tools.js',
  'result-context-tools.js',
  'result-edit-tools.js',
  'result-selection-tools.js',
  'result-summary-tools.js',
  'result-archive.js',
  'tool-defs.js',
];

test('W10-01 RS 模块族 9 文件在 packs/result-studio/ 在位，旧位置清空', () => {
  for (const f of MOVED_MODULES) {
    assert.ok(fs.existsSync(path.join(ROOT, PACKS, f)), `领域桶缺 ${PACKS}/${f}`);
  }
  for (const old of [
    'core/petri-server/agent-tools/result-context-binding.js',
    'core/petri-server/agent-tools/result-edit-tools.js',
    'core/petri-server/helpers/result-archive.js',
    'core/petri-server/agent-tools/tool-defs/result-studio.js',
  ]) {
    assert.ok(!fs.existsSync(path.join(ROOT, old)), `旧位置残留 ${old}`);
  }
});

test('W10-01 内核机器层零直引 packs/（源码面）', () => {
  for (const f of [
    'core/petri-server/agent-runner.js',
    'core/petri-server/loop-orchestrator.js',
    'core/petri-server/helpers/system-prompt.js',
  ]) {
    const src = read(f);
    assert.ok(!src.includes("require('") || !/require\('[^']*\/packs\//.test(src),
      `${f} 不得直引 packs/ 领域模块（经 agent-tools barrel）`);
  }
});

test('W10-01 R6 门禁规则在 dependency-cruiser 配置在位', () => {
  const cfg = require(path.join(ROOT, '.dependency-cruiser.cjs'));
  const r6 = cfg.forbidden.find((r) => r.name === 'R6-kernel-no-domain-pack-direct');
  assert.ok(r6, 'R6 规则存在');
  assert.equal(r6.severity, 'error');
  assert.ok(r6.to.path.includes('/packs/'), 'R6 拦截 packs/ 目标');
  assert.ok(r6.from.path.includes('agent-runner'), 'R6 from 覆盖 agent-runner');
  assert.ok(r6.from.path.includes('loop-orchestrator'), 'R6 from 覆盖 loop-orchestrator');
  assert.ok(r6.from.path.includes('system-prompt'), 'R6 from 覆盖 system-prompt');
});

test('W10-01 barrel 单入口暴露领域符号（runner/loop 消费面）', () => {
  const barrel = require(path.join(ROOT, 'core/petri-server/agent-tools/index.js'));
  assert.equal(typeof barrel.projectResultStudioToolContext, 'function');
  assert.equal(typeof barrel.createResultEditProgressRecorder, 'function');
  assert.equal(typeof barrel.finalizeResultEditProgress, 'function');
});

test('W10-01 行为锚：搬移后工具面聚合不变（tool-defs/registry 可加载、RS 域在册）', async () => {
  const defs = require(path.join(ROOT, 'core/petri-server/agent-tools/tool-defs.js'));
  const rsDefNames = (defs.DOMAIN_TOOL_DEFS['result-studio'] || [])
    .map((d) => d.function && d.function.name)
    .filter(Boolean);
  assert.ok(rsDefNames.includes('result_studio_context'), 'result_studio_context schema 在册');
  assert.ok(rsDefNames.length > 5, `RS 域 schema 数量不变（现 ${rsDefNames.length}）`);
  const registryPath = path.join(ROOT, 'core/petri-server/agent-tools/registry.js');
  assert.ok(fs.existsSync(registryPath));
  const registrySrc = read('core/petri-server/agent-tools/registry.js');
  assert.ok(registrySrc.includes('packs/result-studio/'), 'registry 经新路径消费领域工具');
});

// ── 逐域出核契约（每域独立 commit；对照搬移前 DOMAIN_TOOL_DEFS 计数守恒） ──
const DOMAIN_PACKS = {
  svg: {
    files: ['svg-tools.js', 'tool-defs.js', 'svg-ops.js', 'inkscape.js'],
    old: [
      'core/petri-server/agent-tools/svg-tools.js',
      'core/petri-server/agent-tools/tool-defs/svg.js',
      'core/petri-server/helpers/svg-ops.js',
      'core/petri-server/helpers/inkscape.js',
    ],
    schemaNames: ['svg_inspect', 'svg_edit'],
    minSchema: 2,
    consumerFragments: [
      ['core/petri-server/agent-tools/tool-defs.js', 'require(\'../packs/svg/tool-defs\')'],
      ['core/petri-server/agent-tools/registry.js', 'require(\'../packs/svg/svg-tools\')'],
      ['core/petri-server/routes/svg.js', 'require(\'../packs/svg/svg-tools\')'],
    ],
  },
  computer: {
    files: ['computer-use-tools.js', 'tool-defs.js', 'computer-use-host.js'],
    old: [
      'core/petri-server/agent-tools/computer-use-tools.js',
      'core/petri-server/agent-tools/tool-defs/computer.js',
      'core/petri-server/helpers/computer-use-host.js',
    ],
    schemaNames: ['computer_snapshot', 'computer_click', 'computer_authorize'],
    minSchema: 9,
    consumerFragments: [
      ['core/petri-server/agent-tools/tool-defs.js', 'require(\'../packs/computer/tool-defs\')'],
      ['core/petri-server/agent-tools/registry.js', 'require(\'../packs/computer/computer-use-tools\')'],
      ['core/petri-server/agent-tools/browser-tools.js', 'require(\'../packs/computer/computer-use-tools\')'],
      ['core/petri-server/agent-tools/worktree-tools.js', 'require(\'../packs/computer/computer-use-tools\')'],
      ['core/petri-server/routes/computer-use.js', 'require(\'../packs/computer/computer-use-host\')'],
    ],
  },
  media: {
    // 视频/语音/生成：只搬内核静态注册部分；内置包 generate.* provider 实现不搬。
    // domainKey=generate：DOMAIN_TOOL_DEFS 的键沿用 schema 域名，不随目录名改。
    domainKey: 'generate',
    files: ['video-tools.js', 'speech-tools.js', 'generate-tools.js', 'tool-defs.js'],
    old: [
      'core/petri-server/agent-tools/video-tools.js',
      'core/petri-server/agent-tools/speech-tools.js',
      'core/petri-server/agent-tools/generate-tools.js',
      'core/petri-server/agent-tools/tool-defs/generate.js',
    ],
    schemaNames: ['generate.image', 'generate.video', 'generate.model3d', 'generate.html'],
    minSchema: 4,
    consumerFragments: [
      ['core/petri-server/agent-tools/tool-defs.js', 'require(\'../packs/media/tool-defs\')'],
      ['core/petri-server/agent-tools/registry.js', 'require(\'../packs/media/speech-tools\')'],
      ['core/petri-server/agent-tools/registry.js', 'require(\'../packs/media/video-tools\')'],
      ['core/petri-server/agent-tools/registry.js', 'require(\'../packs/media/generate-tools\')'],
    ],
  },
  // 3D/CAD 切片：model3d 与 godot 是 DOMAIN_TOOL_DEFS 两个独立域键，各成一桶。
  model3d: {
    files: ['model3d-tools.js', 'tool-defs.js'],
    old: [
      'core/petri-server/agent-tools/model3d-tools.js',
      'core/petri-server/agent-tools/tool-defs/model3d.js',
    ],
    schemaNames: ['model3d_inspect', 'model3d_apply', 'model3d_blend_ops'],
    minSchema: 12,
    consumerFragments: [
      ['core/petri-server/agent-tools/tool-defs.js', 'require(\'../packs/model3d/tool-defs\')'],
      ['core/petri-server/agent-tools/registry.js', 'require(\'../packs/model3d/model3d-tools\')'],
      ['core/petri-server/routes/model3d.js', 'require(\'../packs/model3d/model3d-tools\')'],
      ['core/petri-server/packs/media/generate-tools.js', 'require(\'../model3d/model3d-tools\')'],
    ],
  },
  godot: {
    files: ['godot-tools.js', 'tool-defs.js'],
    old: [
      'core/petri-server/agent-tools/godot-tools.js',
      'core/petri-server/agent-tools/tool-defs/godot.js',
    ],
    schemaNames: ['godot_run', 'godot_scene_apply'],
    minSchema: 2,
    consumerFragments: [
      ['core/petri-server/agent-tools/tool-defs.js', 'require(\'../packs/godot/tool-defs\')'],
      ['core/petri-server/agent-tools/registry.js', 'require(\'../packs/godot/godot-tools\')'],
    ],
  },
};

test('W10-01 逐域：packs/<domain>/ 在位、旧位置清空、schema 聚合不变、消费面经新路径', () => {
  const defs = require(path.join(ROOT, 'core/petri-server/agent-tools/tool-defs.js'));
  for (const [domain, spec] of Object.entries(DOMAIN_PACKS)) {
    for (const f of spec.files) {
      assert.ok(fs.existsSync(path.join(ROOT, 'core/petri-server/packs', domain, f)),
        `领域桶缺 packs/${domain}/${f}`);
    }
    for (const old of spec.old) {
      assert.ok(!fs.existsSync(path.join(ROOT, old)), `旧位置残留 ${old}`);
    }
    const names = (defs.DOMAIN_TOOL_DEFS[spec.domainKey || domain] || [])
      .map((d) => d.function && d.function.name).filter(Boolean);
    for (const n of spec.schemaNames) {
      assert.ok(names.includes(n), `${domain} 域 ${n} schema 在册`);
    }
    assert.ok(names.length >= spec.minSchema, `${domain} 域 schema 数量不变（现 ${names.length}）`);
    for (const [rel, frag] of spec.consumerFragments) {
      assert.ok(read(rel).includes(frag), `${rel} 应经新路径消费领域工具（${frag}）`);
    }
  }
});
