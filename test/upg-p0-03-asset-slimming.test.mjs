// UPG-P0-03 资产减重 — HK-01 机器门禁（2026-12-15）
//
// 断言面（现读，不写死易漂移数字）：
//  1) 资产权重门禁：仓内可提交证据（tracked + untracked 非忽略）合计 ≤50MiB、单文件 ≤3MiB、单 PNG ≤1.5MiB；纯函数负测覆盖三类阈值。
//  2) 外置/转换 manifest：转换项/压缩项文件存在且 sha256+bytes 一致；冷存目录在场时归档项 sha256+bytes 全量一致（CI 无冷存则如实跳过归档核对）。
//  3) 新门禁接线：package.json 有 gate:asset-weight / assets:verify / assets:restore，closeout 链包含 gate:asset-weight；CLI --gate 可执行且 PASS。
//  4) docs 减重：README 月滚后 ≤100KB；2026-10/11 索引在库并登记 DOC-REGISTRY；active canonical ≤100。
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import {
  LIMITS,
  MANIFEST_REL,
  PROTECTED_RAW_PNG_PREFIX,
  ROOT,
  clearEvidenceCache,
  collectRepoFiles,
  collectRepoEvidence,
  evaluateLargeObjects,
  evaluateWeight,
  hasEvidence,
  listEvidenceFiles,
  planRetention,
  readEvidenceText,
  resolveArchiveRoot,
  resolveEvidencePath,
  verifyManifest,
} from '../scripts/asset-archive.mjs';

const readJson = (rel) => JSON.parse(fs.readFileSync(path.join(ROOT, rel), 'utf8'));

test('资产权重门禁：纯函数覆盖合计/单文件/PNG 三阈值', () => {
  const ok = evaluateWeight([
    { path: 'acceptance/a/small.png', bytes: 200 * 1024 },
    { path: 'acceptance/a/report.json.gz', bytes: 2 * 1024 * 1024 },
  ]);
  assert.equal(ok.ok, true, ok.violations.join(' / '));

  const tooBigTotal = evaluateWeight(
    Array.from({ length: 51 }, (_, i) => ({ path: `acceptance/f-${i}.json`, bytes: 1024 * 1024 })),
  );
  assert.equal(tooBigTotal.ok, false);
  assert.ok(tooBigTotal.violations.some((v) => v.includes('合计')));

  const tooBigFile = evaluateWeight([{ path: 'acceptance/a/huge.json', bytes: LIMITS.maxFileBytes + 1 }]);
  assert.equal(tooBigFile.ok, false);
  assert.ok(tooBigFile.violations.some((v) => v.includes('单文件超限')));

  const tooBigPng = evaluateWeight([{ path: 'acceptance/a/shot.png', bytes: LIMITS.maxPngBytes + 1 }]);
  assert.equal(tooBigPng.ok, false);
  assert.ok(tooBigPng.violations.some((v) => v.includes('PNG 超限')));
});

test('资产权重：当前仓库可提交证据 ≤50MiB 且无超限文件', () => {
  const entries = collectRepoEvidence();
  const report = evaluateWeight(entries);
  assert.equal(report.ok, true, report.violations.join(' / '));
  assert.ok(report.total > 0);
  assert.ok(report.total <= LIMITS.totalBytes, `合计 ${(report.total / 1048576).toFixed(2)}MiB`);
});

test('大对象入库门禁：全仓 tracked/untracked 非忽略文件 ≤5MiB，纯函数负测', () => {
  const ok = evaluateLargeObjects([{ path: 'a.bin', bytes: 4 * 1024 * 1024 }]);
  assert.equal(ok.ok, true);
  const bad = evaluateLargeObjects([{ path: 'a.bin', bytes: LIMITS.repoMaxFileBytes + 1 }]);
  assert.equal(bad.ok, false);
  assert.ok(bad.violations.some((v) => v.includes('大对象超限')));
  const repo = evaluateLargeObjects(collectRepoFiles());
  assert.equal(repo.ok, true, repo.violations.slice(0, 5).join(' / '));
});

test('资产减重 manifest：转换/压缩项 sha256+bytes 一致；冷存在场时归档项全量一致', () => {
  const manifest = readJson(MANIFEST_REL);
  assert.equal(manifest.kind, 'upg-p0-03-asset-manifest');
  assert.ok(manifest.conversion?.entries?.length >= 500, `conversion=${manifest.conversion?.entries?.length}`);
  assert.ok(manifest.compressed?.entries?.length >= 1, '至少 gzip 压缩报告 1 项');
  assert.ok(manifest.archive?.entries?.length >= 300, `archive=${manifest.archive?.entries?.length}`);
  const archiveRoot = resolveArchiveRoot(manifest);
  const requireArchive = Boolean(archiveRoot && fs.existsSync(archiveRoot));
  const result = verifyManifest(manifest, { requireArchive });
  assert.equal(result.ok, true, result.issues.slice(0, 10).join(' / '));
  assert.equal(result.checks.converted, manifest.conversion.entries.length);
  const expectedArchived = manifest.archive.entries.length
    + manifest.conversion.entries.filter((e) => e.archived).length
    + manifest.compressed.entries.filter((e) => e.archived).length;
  if (requireArchive) assert.equal(result.checks.archived, expectedArchived);
});

test('资产减重门禁接线：npm 脚本可用、closeout 含 gate:asset-weight、CLI --gate PASS', () => {
  const pkg = readJson('package.json');
  assert.equal(pkg.scripts['gate:asset-weight'], 'node scripts/asset-archive.mjs --gate');
  assert.ok(pkg.scripts['assets:verify'] && pkg.scripts['assets:restore']);
  assert.match(pkg.scripts.closeout, /--gate gate:asset-weight\b/);
  const r = spawnSync(process.execPath, [path.join(ROOT, 'scripts/asset-archive.mjs'), '--gate'], { cwd: ROOT, encoding: 'utf8' });
  assert.equal(r.status, 0, `${r.stdout}\n${r.stderr}`);
  assert.match(r.stdout, /\[asset-weight\] PASS/);
});

test('保留策略归档规划：最近收口/进行中/强依赖保留，旧收口进归档，超限 PNG 转 WebP 且保护原图', () => {
  const pkg = readJson('package.json');
  assert.equal(pkg.scripts['assets:archive'], 'node scripts/asset-archive.mjs --archive');

  const manifest = {
    conversion: { entries: [{ to: 'acceptance/old-conv/a.webp' }] },
    compressed: { entries: [{ to: 'acceptance/old-comp/report.json.gz' }] },
  };
  const files = [
    { path: 'acceptance/old-conv/a.webp', bytes: 100 },
    { path: 'acceptance/old-comp/report.json.gz', bytes: 200 },
    { path: 'acceptance/knip-dir/helper.cjs', bytes: 300 },
    { path: 'acceptance/test-pinned/data.json', bytes: 400 },
    { path: `${PROTECTED_RAW_PNG_PREFIX}raw.png`, bytes: 2 * 1024 * 1024 },
    { path: 'acceptance/ui-833-latest/big.png', bytes: 2 * 1024 * 1024 },
    { path: 'acceptance/ui-823-wip/shot.png', bytes: 100 * 1024 },
    { path: 'acceptance/ui-820-closed/old.png', bytes: 1 * 1024 * 1024 },
    { path: 'acceptance/ui-821-pinned/sample.png', bytes: 300 * 1024 },
  ];

  const plan = planRetention({
    files,
    manifest,
    keepLatest: 'acceptance/ui-833-latest',
    pinnedDirs: ['acceptance/test-pinned', 'acceptance/cultural-watermark', 'acceptance/ui-821-pinned'],
    pinnedFiles: ['acceptance/knip-dir/helper.cjs'],
    inProgressDirs: ['acceptance/ui-823-wip'],
    convertDirs: ['acceptance/ui-821-pinned'],
  });

  assert.deepEqual(
    plan.keepLatest.map((e) => e.path),
    ['acceptance/ui-833-latest/big.png'],
  );
  assert.deepEqual(
    plan.keepInProgress.map((e) => e.path),
    ['acceptance/ui-823-wip/shot.png'],
  );
  assert.deepEqual(
    plan.archive.map((e) => e.path),
    ['acceptance/ui-820-closed/old.png'],
  );
  assert.ok(plan.keepPinned.some((e) => e.path === 'acceptance/old-conv/a.webp'));
  assert.ok(plan.keepPinned.some((e) => e.path === 'acceptance/old-comp/report.json.gz'));
  assert.ok(plan.keepPinned.some((e) => e.path === 'acceptance/knip-dir/helper.cjs'));
  assert.ok(plan.keepPinned.some((e) => e.path === 'acceptance/test-pinned/data.json'));
  assert.deepEqual(
    plan.convertWebp.map((e) => e.path).sort(),
    ['acceptance/ui-821-pinned/sample.png', 'acceptance/ui-833-latest/big.png'],
  );

  const pruned = planRetention({
    files,
    manifest,
    keepLatest: 'acceptance/ui-833-latest',
    inProgressDirs: ['acceptance/ui-823-wip'],
    pruneHistorical: true,
    exactPinnedFiles: [`${PROTECTED_RAW_PNG_PREFIX}raw.png`],
    keepDirs: ['acceptance/test-pinned'],
  });
  assert.deepEqual(
    pruned.archive.map((e) => e.path).sort(),
    ['acceptance/knip-dir/helper.cjs', 'acceptance/old-comp/report.json.gz', 'acceptance/old-conv/a.webp', 'acceptance/ui-820-closed/old.png', 'acceptance/ui-821-pinned/sample.png'],
  );
});

test('CI 无冷仓时仅允许原样恢复的指定证据，缺失、同长篡改和未指定副本均阻断', (t) => {
  const root = fs.mkdtempSync(path.join(process.env.TMPDIR || '/tmp', 'petri-ci-evidence-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const entry = { path: 'acceptance/a4-harmony-preview/CRITERIA.md', bytes: 2, sha256: createHash('sha256').update('ok').digest('hex') };
  const check = () => verifyManifest({ archive: { entries: [entry] } }, { root, requireArchive: false }).ok;
  fs.mkdirSync(path.dirname(path.join(root, entry.path)), { recursive: true });
  assert.equal(check(), false);
  fs.writeFileSync(path.join(root, entry.path), 'ok');
  assert.equal(check(), true);
  fs.writeFileSync(path.join(root, entry.path), 'no');
  assert.equal(check(), false);
  entry.path += '.copy';
  fs.writeFileSync(path.join(root, entry.path), 'ok');
  assert.equal(check(), false);
});

test('冷存对账助手与已归档 conversion/compressed 校验（tempdir 隔离）', (t) => {
  const tmp = fs.mkdtempSync(path.join(process.env.TMPDIR || '/tmp', 'petri-arch-helper-'));
  const fakeArch = path.join(tmp, 'cold');
  t.after(() => { clearEvidenceCache(); fs.rmSync(tmp, { recursive: true, force: true }); });
  const convRel = 'acceptance/old/a.webp';
  const archRel = 'acceptance/old/note.txt';
  fs.mkdirSync(path.join(fakeArch, 'acceptance/old'), { recursive: true });
  fs.mkdirSync(path.join(tmp, path.dirname(MANIFEST_REL)), { recursive: true });
  const convBytes = Buffer.from('RIFFtestWEBP');
  const noteBytes = Buffer.from('archived-note');
  fs.writeFileSync(path.join(fakeArch, convRel), convBytes);
  fs.writeFileSync(path.join(fakeArch, archRel), noteBytes);
  const sha = (buf) => createHash('sha256').update(buf).digest('hex');
  const manifest = {
    kind: 'upg-p0-03-asset-manifest',
    conversion: { entries: [{ from: 'acceptance/old/a.png', to: convRel, sha256: sha(convBytes), bytes: convBytes.length, archived: true, archivePath: convRel }] },
    compressed: { entries: [] },
    archive: { root: 'cold', entries: [{ path: archRel, archivePath: archRel, sha256: sha(noteBytes), bytes: noteBytes.length }] },
  };
  fs.writeFileSync(path.join(tmp, MANIFEST_REL), JSON.stringify(manifest));
  clearEvidenceCache();
  const res = verifyManifest(manifest, { root: tmp, requireArchive: true });
  assert.equal(res.ok, true, res.issues.join(' / '));
  assert.equal(res.checks.converted, 1);
  assert.equal(res.checks.archived, 2);
  assert.equal(hasEvidence(archRel, tmp), true);
  assert.equal(readEvidenceText(archRel, tmp), 'archived-note');
  assert.equal(resolveEvidencePath('acceptance/old/a.png', tmp), path.join(fakeArch, convRel));
  assert.deepEqual(listEvidenceFiles('acceptance/old', tmp), [convRel, archRel]);
});

test('docs 减重：README 月滚索引在库、DOC-REGISTRY 登记、active canonical ≤100', () => {
  const readme = fs.readFileSync(path.join(ROOT, 'docs/README.md'), 'utf8');
  assert.ok(readme.length <= 100 * 1024, `README ${readme.length} chars > 100KB`);
  for (const f of ['docs/doc-index-2026-10.md', 'docs/doc-index-2026-11.md']) {
    assert.ok(fs.existsSync(path.join(ROOT, f)), `缺 ${f}`);
  }
  const registry = readJson('docs/DOC-REGISTRY.json');
  const paths = new Set(registry.documents.map((d) => d.path));
  assert.ok(paths.has('docs/doc-index-2026-10.md'));
  assert.ok(paths.has('docs/doc-index-2026-11.md'));
  const activeCanonical = registry.documents.filter((d) => d.status === 'active' && d.canonical === true);
  assert.ok(activeCanonical.length <= 100, `active canonical=${activeCanonical.length} > 100`);
});
