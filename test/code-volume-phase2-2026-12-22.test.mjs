import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { hasEvidence, readEvidenceText, resolveEvidencePath } from '../scripts/asset-archive.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PKG = 'acceptance/code-volume-phase2-2026-12-22';
const REMOVED = [
  'scripts/g0-rs-p4r-ui-driver.cjs',
  'scripts/g0-rs-p4r-live-observation.mjs',
  'scripts/g0-rs-p4r-ui-observation.mjs',
  'scripts/g0-rs-p4r-source-observation.mjs',
  'scripts/block57-live.cjs',
  'test/block162-ws-client.mjs',
  'scripts/block321c-enum-windows-rect.ps1',
  'scripts/block321c-resize-window.ps1',
  'test/helpers/block235-registry-probe.mjs',
];
const read = (rel) => (rel.startsWith('acceptance/') ? readEvidenceText(rel) : fs.readFileSync(path.join(ROOT, rel), 'utf8'));

test('9 个非活跃历史文件已从工作树删除', () => {
  for (const rel of REMOVED) {
    assert.equal(fs.existsSync(path.join(ROOT, rel)), false, `${rel} 应已删除`);
  }
});

test('归档包与清单完整（可恢复）', () => {
  const manifest = JSON.parse(read(`${PKG}/archive/ARCHIVE-MANIFEST.json`));
  assert.equal(manifest.totalFiles, 9);
  assert.equal(manifest.totalLines, 3347);
  assert.equal(manifest.files.length, 9);
  assert.match(manifest.baseCommit, /^[0-9a-f]{40}$/);
  assert.match(manifest.archiveSha256, /^[0-9a-f]{64}$/);
  assert.ok(manifest.restore.git.includes('git checkout'));
  assert.ok(manifest.restore.tar.includes('tar -xzf'));
  const byPath = new Map(manifest.files.map((f) => [f.path, f]));
  for (const rel of REMOVED) {
    const f = byPath.get(rel);
    assert.ok(f, `manifest 缺 ${rel}`);
    assert.match(f.sha256, /^[0-9a-f]{64}$/);
    assert.match(f.gitBlob, /^[0-9a-f]{40}$/);
    assert.ok(f.lines > 0);
  }
  const tar = resolveEvidencePath(manifest.archiveFile);
  assert.ok(hasEvidence(manifest.archiveFile), '归档 tar 包应在场');
  assert.ok(tar && fs.statSync(tar).size > 10000, '归档 tar 包非空');
  assert.ok(read(`${PKG}/archive/ARCHIVE.md`).includes('docs/ui-productization-audit.md'));
});

test('impact-map 不再引用已删除路径，且新规则已登记', () => {
  const map = JSON.parse(read('test/impact-map.json'));
  const text = JSON.stringify(map);
  for (const rel of REMOVED) assert.equal(text.includes(rel), false, `impact-map 仍引用 ${rel}`);
  const byId = new Map(map.rules.map((r) => [r.id, r]));
  const p4r = byId.get('p4r-capture');
  assert.ok(p4r);
  for (const keep of [
    'scripts/g0-rs-p4r-capture.mjs',
    'scripts/g0-rs-p4r-corpus.mjs',
    'scripts/g0-rs-p4r-baseline.mjs',
    'scripts/g0-rs-p4r-acceptance.mjs',
    'scripts/g0-rs-p4r-pack.mjs',
  ]) assert.ok(p4r.patterns.includes(keep), `p4r-capture 应保留 ${keep}`);
  assert.deepEqual([...p4r.tests].sort(), ['test/p4r-baseline.test.mjs', 'test/perf-probe.test.mjs'].sort());
  const b321 = byId.get('block321c-center-priority');
  assert.ok(b321);
  assert.ok(!b321.patterns.some((p) => p.endsWith('.ps1')), 'block321c 规则不应再含 ps1');
  const b235 = byId.get('block235-qdomain-p4d-datamodel');
  assert.ok(b235);
  assert.ok(!b235.patterns.includes('test/helpers/block235-registry-probe.mjs'));
  const rule = byId.get('code-volume-phase2-2026-12-22');
  assert.ok(rule, '缺少新包影响图规则');
  assert.ok(rule.tests.includes('test/code-volume-phase2-2026-12-22.test.mjs'));
});

test('block57 测试注释不再指向已删除脚本', () => {
  assert.equal(read('test/block57-remote-execution.test.mjs').includes('scripts/block57-live.cjs'), false);
});

test('历史台账行不改写（归档说明保留原指针）', () => {
  assert.ok(read('docs/ui-productization-audit.md').includes('scripts/block57-live.cjs'), '历史台账行不应被改写');
});
