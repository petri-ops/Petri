/**
 * test/upg-p2-02-benchmark-packs.test.mjs — UPG-P2-02 标杆领域包 HK-01 门禁。
 *
 * 覆盖：3 个标杆包（生信/3D-CAD/SVG-文档）manifest/semver/权限/认证、技能模板、
 * 领域提示片段注入、结果展示面贡献、黄金任务/评测判据静态自洽、一键发现+安装、
 * Golden 证据门禁（3 包 100%）。
 */
import { describe, it, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const packRegistry = require(path.join(ROOT, 'host/shared-backend/domain/pack-registry.js'));
const packSdk = require(path.join(ROOT, 'host/shared-backend/compat/pack-sdk.js'));
const { loadPackContributions } = require(path.join(ROOT, 'host/server/helpers/pack-contributions.js'));
const promptFragments = require(path.join(ROOT, 'host/server/helpers/pack/pack-prompt-fragments.js'));
const skillRegistry = require(path.join(ROOT, 'host/shared-backend/compat/skill-registry.js'));

const PACK_IDS = ['petri-pack-bench-bio', 'petri-pack-bench-cad3d', 'petri-pack-bench-svcdoc'];
const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'petri-upg-p202-'));
const packRootOf = (id) => path.join(ROOT, 'resources', 'built-in-packs', id);
const taskOf = (id) => JSON.parse(fs.readFileSync(path.join(packRootOf(id), 'golden', 'task.json'), 'utf8'));

after(() => {
  try { fs.rmSync(tmpRoot, { recursive: true, force: true }); } catch { /* Windows handle delay */ }
});

describe('标杆领域包内容与协议（3 包）', () => {
  it('全部可被发现（一键安装候选）且通过 Pack SDK 校验/认证（schema/semver/权限/内核/自测）', () => {
    const discovered = packRegistry.discoverAvailablePacks({ projectRoot: ROOT });
    for (const packId of PACK_IDS) {
      const found = discovered.find((p) => p.packId === packId);
      assert.ok(found, `未发现标杆包：${packId}`);
      const manifest = JSON.parse(fs.readFileSync(path.join(found.packRoot, 'pack.json'), 'utf8'));
      const validation = packSdk.validatePackManifest(manifest);
      assert.equal(validation.ok, true, `${packId}: ${validation.errors.join(',')}`);
      assert.match(validation.manifest.version, /^\d+\.\d+\.\d+$/);
      const cert = packSdk.certifyPack(found.packRoot, { runTests: true });
      assert.equal(cert.ok, true, `${packId}: ${cert.checks.filter((c) => !c.ok).map((c) => c.name).join(',')}`);
      assert.equal(cert.tests.ran, true);
      assert.equal(cert.tests.exitCode, 0);
    }
  });

  it('每包齐备：模板技能 SKILL.md、领域提示片段、结果展示面 HTML、示例提示、README、黄金任务与判据', () => {
    for (const packId of PACK_IDS) {
      const root = packRootOf(packId);
      assert.ok(fs.existsSync(path.join(root, 'README.md')), `${packId} 缺 README`);
      const manifest = JSON.parse(fs.readFileSync(path.join(root, 'pack.json'), 'utf8'));
      assert.equal(manifest.schemaVersion, 2);
      assert.ok(manifest.benchmark && manifest.benchmark.goldenTask === 'golden/task.json');
      const skillsRoot = path.join(root, 'skills');
      const skillDirs = fs.readdirSync(skillsRoot, { withFileTypes: true }).filter((e) => e.isDirectory());
      assert.ok(skillDirs.length >= 1, `${packId} 缺模板技能`);
      assert.ok(fs.existsSync(path.join(skillsRoot, skillDirs[0].name, 'SKILL.md')));
      assert.ok(fs.existsSync(path.join(root, 'promptFragments', 'domain-guidance.md')));
      assert.ok(fs.existsSync(path.join(root, 'ui', 'result.html')));
      const prompts = JSON.parse(fs.readFileSync(path.join(root, 'examples', 'prompts.json'), 'utf8'));
      assert.ok(Array.isArray(prompts) && prompts.length >= 1);
      const surfaces = manifest.provides.resultSurfaces || [];
      assert.ok(surfaces.length >= 1 && surfaces[0].entry === 'ui/result.html' && Array.isArray(surfaces[0].artifactTypes));
      const task = taskOf(packId);
      assert.ok(String(task.prompt || '').match(/\[BENCH-[A-Z0-9]+\]/), `${packId} 黄金任务缺领域标识`);
      assert.ok(Array.isArray(task.criteria) && task.criteria.length >= 2);
      assert.ok(task.artifacts && Object.keys(task.artifacts).length >= 1);
    }
  });

  it('黄金任务判据与产物静态自洽（artifact 内容满足全部 criteria）', () => {
    for (const packId of PACK_IDS) {
      const task = taskOf(packId);
      for (const criterion of task.criteria) {
        const content = task.artifacts[criterion.path];
        assert.ok(typeof content === 'string', `${packId} criterion 引用未声明产物：${criterion.path}`);
        if (criterion.kind === 'file_exists') continue;
        if (criterion.kind === 'file_contains') {
          assert.ok(content.includes(String(criterion.value)), `${packId} ${criterion.path} 不含「${criterion.value}」`);
        } else if (criterion.kind === 'json_field') {
          const parsed = JSON.parse(content);
          assert.deepEqual(parsed[criterion.field], criterion.value, `${packId} JSON 字段不一致`);
        } else {
          assert.fail(`未知判据：${criterion.kind}`);
        }
      }
    }
  });
});

describe('装包即得能力（贡献投影 / 提示注入 / 技能发现）', () => {
  it('安装 3 包到数据目录 → 结果展示面/技能/领域提示片段全部出现；停用其一则对应贡献消失', () => {
    const dataDir = path.join(tmpRoot, 'data-install');
    fs.mkdirSync(dataDir, { recursive: true });
    for (const packId of PACK_IDS) {
      const install = packRegistry.installPack(dataDir, packRootOf(packId));
      assert.equal(install.ok, true, `${packId} install failed`);
    }
    const contributions = loadPackContributions({ dataDir });
    for (const packId of PACK_IDS) {
      const pack = contributions.packs.find((p) => p.packId === packId);
      assert.ok(pack, `${packId} 无贡献投影`);
      assert.ok(pack.resultSurfaces.length >= 1, `${packId} 缺结果展示面`);
      assert.equal(pack.resultSurfaces[0].entry, 'ui/result.html');
    }
    const prevData = process.env.PETRI_LOCAL_DATA_DIR;
    process.env.PETRI_LOCAL_DATA_DIR = dataDir;
    try {
      const text = promptFragments.renderPackPromptFragments();
      for (const packId of PACK_IDS) {
        const task = taskOf(packId);
        const sentinel = String(task.prompt).match(/\[BENCH-[A-Z0-9]+\]/)[0];
        assert.ok(text.includes(sentinel), `${packId} 提示片段未注入（${sentinel}）`);
      }
      const packSkills = skillRegistry.loadPackSkills();
      for (const packId of PACK_IDS) {
        const skillId = fs.readdirSync(path.join(packRootOf(packId), 'skills'), { withFileTypes: true }).find((e) => e.isDirectory()).name;
        assert.ok(packSkills.some((s) => s.id === skillId), `${packId} 技能未被 pack skill 发现：${skillId}`);
      }
      const disabled = packRegistry.setPackEnabled(dataDir, PACK_IDS[0], false);
      assert.equal(disabled.ok, true);
      const afterDisable = promptFragments.renderPackPromptFragments();
      const firstSentinel = String(taskOf(PACK_IDS[0]).prompt).match(/\[BENCH-[A-Z0-9]+\]/)[0];
      assert.equal(afterDisable.includes(firstSentinel), false, '停用包后提示片段必须消失');
    } finally {
      if (prevData === undefined) delete process.env.PETRI_LOCAL_DATA_DIR;
      else process.env.PETRI_LOCAL_DATA_DIR = prevData;
    }
  });
});

describe('UPG-P2-02 Golden 标杆证据门禁', () => {
  it('证据 JSON：7/7 门禁全绿，3 包 golden 100%，提示注入/结果面/技能/文档齐备', () => {
    const file = path.join(ROOT, 'acceptance', 'upgrade-2026-12-14', 'UPG-P2-02-BENCHMARK-PACKS.json');
    assert.ok(fs.existsSync(file), '缺少 UPG-P2-02-BENCHMARK-PACKS.json');
    const ev = JSON.parse(fs.readFileSync(file, 'utf8'));
    assert.equal(ev.gates.allPass, true, `门禁失败：${JSON.stringify(ev.gates.failed)}`);
    assert.equal(ev.summary.packCount, 3);
    assert.equal(ev.summary.goldenTasksPassed, 3);
    assert.equal(ev.summary.averagePassRate, 100);
    for (const packId of PACK_IDS) {
      const rec = ev.packs.find((p) => p.packId === packId);
      assert.ok(rec && rec.certified && rec.installed && rec.goldenTask.completed);
      assert.equal(rec.goldenTask.passed, rec.goldenTask.total);
      assert.equal(rec.goldenTask.promptFragmentInjected, true);
    }
  });
});
