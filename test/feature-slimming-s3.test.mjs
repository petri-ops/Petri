/**
 * FEATURE-SLIMMING-S3-2026-12-18 — 发现面折叠（索引/注记，零删除）契约（HK-01）。
 *
 * 契约：
 *  1) 工作包登记 + plan 范围（索引化 / 退役注记 / 命名注记 / 不删文件）在场；
 *  2) 历史发现面折叠索引文档登记且可发现（README 入口）；
 *  3) Result Studio 内核资产退役注记 + compareVersions 命名注记在场；
 *  4) 零删除（历史证据/目录文件仍在）；证据 + 红绿日志落盘。
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { hasEvidence, readEvidenceText } from '../scripts/asset-archive.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const EVIDENCE_REL = 'acceptance/feature-slimming-s3-2026-12-18';
const read = (rel) => (rel.startsWith('acceptance/') ? readEvidenceText(rel) : fs.readFileSync(path.join(ROOT, rel), 'utf8'));
const exists = (rel) => (rel.startsWith('acceptance/') ? hasEvidence(rel) : fs.existsSync(path.join(ROOT, rel)));
const regDoc = (id) => JSON.parse(read('docs/DOC-REGISTRY.json')).documents.find((d) => d.id === id);

test('工作包登记：FEATURE-SLIMMING-S3-2026-12-18 与 plan 范围在场', () => {
  const d = regDoc('FEATURE-SLIMMING-S3-2026-12-18');
  assert.ok(d, 'registry 条目存在');
  assert.equal(d.kind, 'work-package');
  assert.equal(d.path, 'docs/feature-slimming-s3-plan-2026-12-18.md');
  assert.equal(d.truthDomain, 'feature-slimming-s3');
  assert.ok(['active', 'completed'].includes(d.status), `status=${d.status}`);
  assert.ok(exists(d.path));
  assert.match(read('docs/README.md'), /feature-slimming-s3-plan-2026-12-18\.md/);
  const plan = read(d.path);
  assert.match(plan, /索引化/);
  assert.match(plan, /不删/);
  assert.match(plan, /Result Studio/);
  assert.match(plan, /退役注记/);
  assert.match(plan, /compareVersions/);
});

test('发现面折叠索引：已登记、可发现、指向历史面（不删文件）', () => {
  const idx = regDoc('LEGACY-DISCOVERY-INDEX-2026-12-18');
  assert.ok(idx, '索引文档 registry 条目存在');
  assert.equal(idx.path, 'docs/legacy-discovery-index-2026-12-18.md');
  assert.ok(exists(idx.path));
  assert.match(read('docs/README.md'), /legacy-discovery-index-2026-12-18\.md/);
  const doc = read(idx.path);
  assert.match(doc, /不删除|不删文件/);
  assert.match(doc, /doc-index-|DOC-REGISTRY/);
  assert.match(doc, /scripts\//);
  assert.match(doc, /acceptance\//);
});

test('Result Studio 内核资产退役注记 + compareVersions 命名注记在场', () => {
  assert.ok(exists('frontend/src/components/artifact-core/README.md'), '产物内核目录注记在场');
  const rs = read('frontend/src/components/artifact-core/README.md');
  assert.match(rs, /退役/);
  assert.match(rs, /artifact|产物内核/);
  assert.match(rs, /artifact-core|归 core|归入 core/);
  const mac = read('src/macos-oss-updater.js');
  assert.match(mac, /windows-release-updater/, 'compareVersions 复用关系命名注记在场');
  const win = read('src/windows-release-updater.js');
  assert.match(win, /compareVersions/);
});

test('零删除：三件历史证据与 S1/S2 证据仍在', () => {
  for (const rel of [
    'server/helpers/agent/interpret.js',
    'scripts/block111-p0-calibrate.mjs',
    'test/block111-marker-classification.test.mjs',
    'acceptance/feature-slimming-2026-12-18/inventory.json',
    'acceptance/feature-slimming-s1-2026-12-18/REPORT.md',
    'acceptance/feature-slimming-s2-2026-12-18/REPORT.md',
  ]) assert.ok(exists(rel), `历史证据保留: ${rel}`);
});

test('证据契约：REPORT + 红绿/定向/基线证据 + impact-map 规则在场', () => {
  const report = read(`${EVIDENCE_REL}/REPORT.md`);
  assert.match(report, /零删除|不删文件/);
  assert.match(report, /Result Studio/);
  assert.match(report, /compareVersions/);
  assert.ok(exists(`${EVIDENCE_REL}/hk01-red.txt`));
  assert.ok(exists(`${EVIDENCE_REL}/hk01-green.txt`));
  assert.ok(exists(`${EVIDENCE_REL}/p0-baseline.txt`));
  assert.ok(exists(`${EVIDENCE_REL}/targeted-tests.txt`));
  const map = JSON.parse(read('test/impact-map.json'));
  assert.ok(map.rules.find((r) => r.id === 'feature-slimming-s3'), 'impact-map 规则在场');
});
