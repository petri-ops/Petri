/**
 * FEATURE-SLIMMING-S1-2026-12-18 — interpret 410 退役桩删除契约（HK-01）。
 *
 * 契约：
 *  1) 工作包登记 + plan 范围（唯一删除项 / 非范围红线）在场；
 *  2) /api/ai/interpret 410 桩与其注册点已移除；
 *  3) 三件历史证据（helper / 校准脚本 / 分类测试）保留；
 *  4) act-ack / run-tool-ack / 模块挂载不受影响；
 *  5) S0 证据未改写、冻结项不重开、impact-map 规则登记；
 *  6) REPORT + 红绿证据落盘。
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { hasEvidence, readEvidenceText } from '../scripts/asset-archive.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const EVIDENCE_REL = 'acceptance/feature-slimming-s1-2026-12-18';
const read = (rel) => (rel.startsWith('acceptance/') ? readEvidenceText(rel) : fs.readFileSync(path.join(ROOT, rel), 'utf8'));
const exists = (rel) => (rel.startsWith('acceptance/') ? hasEvidence(rel) : fs.existsSync(path.join(ROOT, rel)));
const regDoc = (id) => JSON.parse(read('docs/DOC-REGISTRY.json')).documents.find((d) => d.id === id);

test('工作包登记：FEATURE-SLIMMING-S1-2026-12-18 与 plan 范围在场', () => {
  const d = regDoc('FEATURE-SLIMMING-S1-2026-12-18');
  assert.ok(d, 'registry 条目存在');
  assert.equal(d.kind, 'work-package');
  assert.equal(d.path, 'docs/feature-slimming-s1-plan-2026-12-18.md');
  assert.equal(d.truthDomain, 'feature-slimming-s1');
  assert.ok(['active', 'completed'].includes(d.status), `status=${d.status}`);
  assert.ok(exists(d.path));
  assert.match(read('docs/README.md'), /feature-slimming-s1-plan-2026-12-18\.md/);
  const plan = read(d.path);
  assert.match(plan, /注册点/);
  assert.match(plan, /REST 292/);
  assert.match(plan, /不重开已裁决冻结项/);
  assert.match(plan, /interpret\.js[^\n]*block111-p0-calibrate\.mjs[^\n]*block111-marker-classification\.test\.mjs/);
});

test('410 桩移除：ai-legacy.js 不含 interpret 路由与 410 响应', () => {
  const src = read('server/routes/ai-legacy.js');
  assert.doesNotMatch(src, /\/api\/ai\/interpret/, 'interpret 路由注册点已移除');
  assert.doesNotMatch(src, /interpret_retired/, '410 退役桩已移除');
  assert.doesNotMatch(src, /res\.status\(410\)/, '410 响应已移除');
});

test('历史证据保留：helper / 校准脚本 / 分类测试在场', () => {
  for (const rel of [
    'server/helpers/agent/interpret.js',
    'scripts/block111-p0-calibrate.mjs',
    'test/block111-marker-classification.test.mjs',
  ]) {
    assert.ok(exists(rel), `历史证据保留: ${rel}`);
  }
  assert.match(read('server/helpers/agent/interpret.js'), /interpret/);
  assert.match(read('test/block111-marker-classification.test.mjs'), /interpret/);
});

test('治理端点与模块挂载不变：act-ack / run-tool-ack / ai-legacy 注册在场', () => {
  const src = read('server/routes/ai-legacy.js');
  assert.match(src, /\/api\/ai\/act-ack\/:token/);
  assert.match(src, /\/api\/ai\/run-tool-ack\/:token/);
  assert.match(read('server/routes/index.js'), /require\('\.\/ai-legacy'\)\(app\)/);
});

test('红线不重开：S0 证据未改写、冻结项在场、impact-map 规则登记', () => {
  const inv = JSON.parse(read('acceptance/feature-slimming-2026-12-18/inventory.json'));
  assert.equal(inv.rest.total, 374, 'S0 REST 盘点未被改写');
  assert.equal(inv.knip.total, 250);
  assert.deepEqual(inv.tools.deletionCandidates, ['generate_methods', 'verify_state']);
  const map = JSON.parse(read('test/impact-map.json'));
  assert.ok(map.rules.find((r) => r.id === 'feature-slimming-s1'), 'impact-map 规则在场');
});

test('证据契约：REPORT 落盘 + 红绿日志在场 + 边界声明', () => {
  const report = read(`${EVIDENCE_REL}/REPORT.md`);
  assert.match(report, /唯一删除项[\s\S]*410 退役桩/);
  assert.match(report, /历史证据保留/);
  assert.match(report, /不扩大[\s\S]*292/);
  assert.match(report, /不重开[\s\S]*冻结项/);
  assert.match(report, /观感零代签/);
  assert.ok(exists(`${EVIDENCE_REL}/hk01-red.txt`));
  assert.ok(exists(`${EVIDENCE_REL}/hk01-green.txt`));
  assert.ok(exists(`${EVIDENCE_REL}/p0-baseline.txt`));
  assert.ok(exists(`${EVIDENCE_REL}/targeted-tests.txt`));
});
