/**
 * item 100 / Wave 1A — 核心口径文档对齐与领域包 pack.json 契约修正（HK-01 红绿先行）。
 *
 * 红轮判据（当前 HEAD 全部失败）：
 *   1. petri-pack-create/pack.json 的 provides 声明了 skills/ promptFragments/ ui/ 三个不存在的目录；
 *   2. CLAUDE.md 仍写旧口径「G0 长期开发期」，未对齐 G0 永久 maintained / G1 进行中；
 *   3. scientific-intelligence-os-vision.md §2-§3 仍是 Scientific Intelligence OS / 生信工作台口径。
 *
 * 绿轮：三处均改为通用 Agent/G1 口径且目录声明与真实目录一致。
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

function visionSections23() {
  const md = read('docs/scientific-intelligence-os-vision.md');
  const start = md.indexOf('## 2. 核心愿景');
  const end = md.indexOf('## 4. ');
  assert.ok(start >= 0 && end > start, 'vision §2 与 §4 边界必须存在');
  return md.slice(start, end);
}

test('HK-01-1 — pack.json 的 provides 目录声明必须指向真实存在的目录', () => {
  const packRoot = path.join(ROOT, 'resources/built-in-packs/petri-pack-create');
  const pack = JSON.parse(read('resources/built-in-packs/petri-pack-create/pack.json'));
  const provides = pack.provides || {};
  const dirDeclarations = Object.entries(provides).filter(([, v]) => typeof v === 'string' && v.endsWith('/'));
  for (const [key, rel] of dirDeclarations) {
    assert.equal(
      fs.existsSync(path.join(packRoot, rel)), true,
      `provides.${key} 声明目录 ${rel} 不存在（应删除该声明或补建真实目录）`,
    );
  }
});

test('HK-01-2 — pack.json 保留 plugins 与通用生成工具声明', () => {
  const pack = JSON.parse(read('resources/built-in-packs/petri-pack-create/pack.json'));
  assert.equal(pack.provides.plugins, 'plugins/');
  assert.deepEqual(pack.provides.generateTools, ['generate.image', 'generate.video', 'generate.model3d']);
  assert.ok(Array.isArray(pack.provides.artifactTypes) && pack.provides.artifactTypes.includes('image'));
});

test('HK-01-3 — CLAUDE.md 使用 G0 永久 maintained / G1 进行中口径', () => {
  const md = read('CLAUDE.md');
  assert.doesNotMatch(md, /G0 长期开发期/, '不得残留「G0 长期开发期」旧口径');
  assert.match(md, /G0 永久 maintained/);
  assert.match(md, /G1 进行中/);
});

test('HK-01-4 — vision §2-§3 改为通用 Agent/G1 口径', () => {
  const section = visionSections23();
  assert.match(section, /通用\s*agent|通用\s*Agent/i, '§2-§3 须声明通用 agent 定位');
  assert.match(section, /领域包/, '§2-§3 须声明领域包按需放大');
  assert.match(section, /G1/, '§2-§3 须声明当前 G1 阶段');
  assert.doesNotMatch(section, /建设一个本地优先[^\n]*Scientific Intelligence OS/, '§2 不得再把愿景写成 Scientific Intelligence OS');
  assert.doesNotMatch(section, /AI 生物信息分析工作台/, '§3 不得再把当前定位写成 AI 生物信息分析工作台');
  assert.doesNotMatch(section, /Scientific Execution Kernel v1/, '§3 不得再以 Scientific Execution Kernel v1 作为当前定位');
});
