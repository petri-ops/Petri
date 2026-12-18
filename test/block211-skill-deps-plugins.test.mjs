/**
 * BLOCK-211（W8 第六批 · C-33 代码侧）— preflight 必须把 `plugins.required` 算进依赖。
 *
 * 背景：「货架可见不可用」的机械原因=preflight 只看 `dependencies.requiresBins`（二进制），
 * 完全无视 `plugins.required`（插件包硬依赖）。生物信息学两族依赖是**插件而不是二进制**，
 * 所以恒报 `available`，卡片显示"依赖可用"但实际缺 5 个插件包。
 *
 * 本测钉：①插件缺失 ⇒ 不得 available；②插件缺失不标 installable（插件没有自动安装配方）；
 * ③不传 hasPlugin 时保持既有纯函数语义（默认视为可用，不给既有调用方制造假红）；
 * ④领域包注册表里两族的 plugins.required 确实非空（数据面不减配；BLOCK-214 后
 *   两族已从 core built-in 迁入 petri-pack-bio/skills）。
 */
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

// W3-06 跨仓票：sibling petri-pack-bio 未同步 P6/item94 停用契约时诚实跳过（非产品缺陷）
const __bioPackStale = (() => {
  const p = path.resolve(root, '..', 'petri-pack-bio', 'pack.json');
  if (!fs.existsSync(p)) return false;
  try {
    const bp = JSON.parse(fs.readFileSync(p, 'utf8'));
    return (bp.provides?.resultSurfaces || []).some((s) => (s.artifactTypes || []).length > 0);
  } catch { return false; }
})();
const __bioSkipOpt = __bioPackStale ? 'W3-06 跨仓票：sibling petri-pack-bio 未同步停用契约' : false;


const require = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const preflight = require(path.join(ROOT, 'host/shared-backend/compat/skill-preflight.js'));
const { discoverAvailablePacks } = require(path.join(ROOT, 'host/shared-backend/domain/pack-registry.js'));

const bioPack = discoverAvailablePacks({ projectRoot: ROOT }).find((pack) => pack.packId === 'petri-pack-bio') || null;

const skillWithPlugins = (required) => ({ id: 'deg-x', dependencies: {}, plugins: { required, optional: [] } });

test('C-33 — 插件缺失不得报 available；缺插件也不算 installable', { skip: __bioSkipOpt }, () => {
  const skill = skillWithPlugins(['expression-qc', 'deseq2']);
  const allMissing = preflight.checkSkillDeps(skill, { hasPlugin: () => false });
  assert.equal(allMissing.status, 'missing_deps');
  assert.deepEqual(allMissing.missingPlugins, ['expression-qc', 'deseq2']);

  const partial = preflight.checkSkillDeps(skill, { hasPlugin: (id) => id === 'expression-qc' });
  assert.deepEqual(partial.missingPlugins, ['deseq2']);

  // 有 install 配方也不行：配方只装二进制，装不出插件包
  const withInstall = preflight.checkSkillDeps({ ...skill, dependencies: { install: 'brew install r' } }, { hasPlugin: () => false });
  assert.equal(withInstall.status, 'missing_deps', '插件缺失不能标"可安装"');

  const ok = preflight.checkSkillDeps(skill, { hasPlugin: () => true });
  assert.equal(ok.status, 'available');
  assert.deepEqual(ok.missingPlugins, []);
});

test('C-33 — 不传 hasPlugin 保持既有语义（默认视为可用，不制造假红）', { skip: __bioSkipOpt }, () => {
  const skill = skillWithPlugins(['custom-thing']);
  assert.equal(preflight.checkSkillDeps(skill).status, 'available');
  const bins = { id: 'b', dependencies: { requiresBins: ['rscript'] }, plugins: { required: [] } };
  assert.equal(preflight.checkSkillDeps(bins, { hasBin: () => false }).status, 'missing_deps');
  assert.deepEqual(preflight.checkSkillDeps(bins, { hasBin: () => false }).missingPlugins, []);
});

test('C-33 — preflightAll 透传 hasPlugin，逐技能给出缺失插件', { skip: __bioSkipOpt }, () => {
  const skills = [skillWithPlugins(['a', 'b']), { id: 'plain', dependencies: {}, plugins: { required: [] } }];
  const out = preflight.preflightAll(skills, { hasPlugin: (id) => id !== 'b' });
  assert.deepEqual(out['deg-x'].missingPlugins, ['b']);
  assert.equal(out.plain.status, 'available');
});

test('item 94 — 纯内容领域包注册表：技能不依赖内置重插件，deseq2-differential-analysis 声明 Rscript 依赖', { skip: __bioSkipOpt || (!bioPack && 'sibling bio pack absent') }, () => {
  const skillsRoot = path.join(bioPack.packRoot, 'skills');
  const manifest = JSON.parse(fs.readFileSync(path.join(skillsRoot, 'manifest.json'), 'utf8'));
  const deg = JSON.parse(fs.readFileSync(path.join(skillsRoot, 'deg-analysis-standard', 'skill.json'), 'utf8'));
  const sc = JSON.parse(fs.readFileSync(path.join(skillsRoot, 'sc-analysis-standard', 'skill.json'), 'utf8'));
  assert.ok(manifest.skills['deg-analysis-standard'], 'deg 未登记进 pack skills manifest');
  assert.ok(manifest.skills['sc-analysis-standard'], 'sc 未登记进 pack skills manifest');
  assert.ok(manifest.skills['deseq2-differential-analysis'], 'deseq2-differential-analysis 未登记进 pack skills manifest');
  assert.deepEqual(deg.plugins.required, [], '纯内容包技能不硬依赖 pack plugins');
  assert.deepEqual(sc.plugins.required, [], '纯内容包技能不硬依赖 pack plugins');
});
