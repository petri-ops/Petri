/**
 * BLUEPRINT-CLEANUP-2026-12-17 — 蓝图清理与状态归位契约（HK-01）。
 *
 * 契约：
 *  1) 工作包登记：registry active/completed 条目 + plan 文件 + README 入口链接；
 *  2) W1 翻正 5 份已完成蓝图（4 completed + 1 reference），正文与 registry 一致；
 *  3) W2 归档 3 份过时蓝图到 docs/archive/blueprints/（archived / canonical:false / 去 truthDomain / 旧路径不存在）；
 *  4) W3 保留类修订：G0-LF §28 Result Studio 已退役、remaining-work-plan 2026-12-17 刷新、
 *     host-remaining-design-map 七独立仓 19 链接口径；
 *  5) 证据落盘（基线 / task 清账 / REPORT）。
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { hasEvidence, readEvidenceText } from '../scripts/asset-archive.mjs';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT = path.resolve(__dirname, '..');
const REGISTRY = path.join(ROOT, 'docs/DOC-REGISTRY.json');
const EVIDENCE_REL = 'acceptance/blueprint-cleanup-2026-12-17';

function readJson(file) {
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}
function registryDoc(id) {
  const reg = readJson(REGISTRY);
  return reg.documents.find((d) => d.id === id);
}
function readDoc(rel) {
  return fs.readFileSync(path.join(ROOT, rel), 'utf8');
}

test('工作包登记：BLUEPRINT-CLEANUP-2026-12-17 已登记且 README 有入口', () => {
  const doc = registryDoc('BLUEPRINT-CLEANUP-2026-12-17');
  assert.ok(doc, 'registry 条目存在');
  assert.equal(doc.kind, 'work-package');
  assert.equal(doc.path, 'docs/blueprint-cleanup-plan-2026-12-17.md');
  assert.ok(fs.existsSync(path.join(ROOT, doc.path)), 'plan 文件存在');
  assert.equal(doc.canonical, true);
  assert.equal(doc.entrypoint, 'docs/README.md');
  assert.match(readDoc('docs/README.md'), /blueprint-cleanup-plan-2026-12-17\.md/, 'README 链接到 plan');
  assert.match(readDoc(doc.path), /W0 启动登记[\s\S]*W1 状态翻正[\s\S]*W2 归档[\s\S]*W3 保留类口径修订[\s\S]*W4 清账/, 'plan 含 W0–W4 波次');
});

test('W1 翻正 5 份已完成蓝图：4 completed + 1 reference，正文与 registry 一致', () => {
  const completed = [
    'PRODUCT-UPGRADE-PLAN-2026-12-14',
    'AGENT-KERNEL-SDK-PLAN-2026-12-15',
    'QODER-ESSENCE-ABSORPTION',
    'REPAIR-ROADMAP-2026-12-07',
  ];
  for (const id of completed) {
    const doc = registryDoc(id);
    assert.equal(doc.status, 'completed', `${id} completed`);
    assert.equal(doc.canonical, true, `${id} 保留 canonical/truthDomain`);
    assert.ok(doc.truthDomain, `${id} truthDomain 保留`);
    assert.ok(fs.existsSync(path.join(ROOT, doc.path)), `${id} 原路径保留`);
  }
  const hostSdkPost = registryDoc('HOST-SDK-POST-1.0-OPTIMIZATION-PLAN-2026-12-15');
  assert.equal(hostSdkPost.status, 'reference', 'host-sdk-post → reference');
  assert.match(readDoc('docs/host-sdk-post-1.0-optimization-plan-2026-12-15.md'), /SEC-1 hold[\s\S]*PROTO-2/, '剩余两项挂待裁决');
  // 正文状态与 registry 一致（qoder 带 capability frontmatter）
  assert.match(readDoc('docs/qoder-essence-absorption-plan.md'), /^status: completed$/m, 'qoder frontmatter completed');
  assert.match(readDoc('docs/product-upgrade-plan-2026-12-14.md'), /状态.*`completed`/, 'product-upgrade 正文 completed');
  assert.match(readDoc('docs/agent-kernel-sdk-plan-2026-12-15.md'), /canonical living-plan（\*\*completed\*\*/, 'agent-kernel-sdk 正文 completed');
  assert.match(readDoc('docs/repair-roadmap-2026-12-07.md'), /status=completed/, 'repair-roadmap 正文 completed');
});

test('W2 归档 3 份过时蓝图到 docs/archive/blueprints/ 且旧路径已移除', () => {
  const archived = [
    ['NEXT-WORK-BLUEPRINT-2026-11-16', 'docs/next-work-blueprint-2026-11-16.md', 'docs/archive/blueprints/next-work-blueprint-2026-11-16.md'],
    ['NEXT-PHASE-E2E-PLAN-2026-11-17', 'docs/next-phase-e2e-plan-2026-11-17.md', 'docs/archive/blueprints/next-phase-e2e-plan-2026-11-17.md'],
    ['NEXT-PHASE-W10-HANDOFF-2026-12-08', 'docs/next-phase-w10-handoff-2026-12-08.md', 'docs/archive/blueprints/next-phase-w10-handoff-2026-12-08.md'],
  ];
  for (const [id, oldPath, newPath] of archived) {
    const doc = registryDoc(id);
    assert.equal(doc.status, 'archived', `${id} archived`);
    assert.equal(doc.canonical, false, `${id} canonical false`);
    assert.equal(doc.truthDomain, undefined, `${id} 无 truthDomain`);
    assert.equal(doc.path, newPath, `${id} path 指向归档路径`);
    assert.ok(fs.existsSync(path.join(ROOT, newPath)), `${id} 归档文件存在`);
    assert.equal(fs.existsSync(path.join(ROOT, oldPath)), false, `${id} 旧路径已移除`);
    assert.match(readDoc(newPath), /status: archived/, `${id} 正文 status archived`);
  }
  assert.match(readDoc('docs/archive/README.md'), /blueprints\//, 'archive README 登记 blueprints/');
  assert.match(readDoc('docs/README.md'), /archive\/blueprints\/next-phase-w10-handoff-2026-12-08\.md/, 'README 归档链接已更新');
});

test('W3 保留类修订：G0-LF / remaining-work-plan / host-remaining-design-map 口径一致', () => {
  const g0 = registryDoc('G0-LF');
  assert.equal(g0.status, 'active', 'G0-LF 仍 active 永久 maintained');
  assert.equal(g0.archivePolicy, 'never_archive');
  const g0Body = readDoc('docs/g0-living-foundation-plan.md');
  assert.match(g0Body, /Result Studio` 已退役/, 'G0-LF §28 改为已退役');
  assert.doesNotMatch(g0Body, /产品资格继续暂停/, '旧表述已移除');

  const rwp = registryDoc('REMAINING-WORK-PLAN-2026-11-23');
  assert.equal(rwp.status, 'active');
  assert.equal(rwp.lastVerifiedAt, '2026-12-17');
  const rwpBody = readDoc('docs/remaining-work-plan-2026-11-23.md');
  assert.match(rwpBody, /2026-12-17 现读刷新/, 'remaining-work-plan 已刷新');
  assert.match(rwpBody, /SEC-1 公网证书\/域名[\s\S]*PROTO-2/, '新增挂待裁决项');

  const dm = registryDoc('HOST-REMAINING-DESIGN-MAP-2026-12-17');
  assert.equal(dm.status, 'reference');
  assert.equal(dm.lastVerifiedAt, '2026-12-17');
  const dmBody = readDoc('docs/host-remaining-design-map-2026-12-17.md');
  assert.match(dmBody, /七独立仓/, '七独立仓口径');
  assert.match(dmBody, /19 个包级符号链接/, '19 链接口径');
  assert.doesNotMatch(dmBody, /13 个包级符号链接/, '旧 13 链接口径已移除');
  assert.doesNotMatch(dmBody, /未迁入三独立仓/, '旧三独立仓表述已移除');
  assert.match(dmBody, /shared-copilot 已迁/, 'shared-copilot 迁出注记');
});

test('证据契约：基线 / task 清账 / REPORT 落盘', () => {
  for (const f of ['p0-baseline.txt', 'w4-task-prune.txt', 'REPORT.md']) {
    assert.ok(hasEvidence(`${EVIDENCE_REL}/${f}`), `证据存在: ${f}`);
  }
  assert.match(readEvidenceText(`${EVIDENCE_REL}/p0-baseline.txt`), /NEXT-WORK-BLUEPRINT-2026-11-16 \| living-plan \| active/, '基线快照记录原状态');
  assert.match(readEvidenceText(`${EVIDENCE_REL}/w4-task-prune.txt`), /9 total, 3 open\/failed[\s\S]*no runs/, 'task 清账前后记录');
});
