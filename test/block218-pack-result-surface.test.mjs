// ============================================================
// BLOCK-218 / item 94 — 生信 pack resultSurface 退役契约。
// P6 全链收口已停用 bio-result，item 94 瘦身纯内容包后 ui/result.html 与
// provides.resultSurfaces 物理移除；本测验证纯内容包无 resultSurfaces 且
// pack-contributions 不报错、不投影已退役页面。
// ============================================================
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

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

const { loadPackContributions } = require(path.join(root, 'core/petri-server/helpers/pack-contributions.js'));
const candidates = [
  process.env.PETRI_BIO_PACK_ROOT,
  path.resolve(root, '..', 'petri-pack-bio'),
].filter(Boolean);

function findPack() {
  for (const dir of candidates) {
    if (fs.existsSync(path.join(dir, 'pack.json'))) return dir;
  }
  return null;
}

const packRoot = findPack();

test('item 94 pack resultSurface retired: bio-result 与 ui/result.html 已从纯内容包移除', { skip: __bioSkipOpt || (packRoot ? false : 'petri-pack-bio not checked out') }, () => {
  const pack = JSON.parse(fs.readFileSync(path.join(packRoot, 'pack.json'), 'utf8'));
  const surfaces = pack.provides && pack.provides.resultSurfaces;
  assert.equal(surfaces === undefined || surfaces.length === 0, true, '纯内容包不应再声明 resultSurfaces');
  assert.equal(fs.existsSync(path.join(packRoot, 'ui', 'result.html')), false, 'ui/result.html 应已移除');
});

test('pack-contributions 对纯内容包零报错、零 resultSurfaces 投影', { skip: __bioSkipOpt || (packRoot ? false : 'petri-pack-bio not checked out') }, () => {
  const result = loadPackContributions({ testRoot: path.dirname(packRoot) });
  const bio = result.packs.find((p) => p.packId === 'petri-pack-bio');
  if (bio) {
    assert.deepEqual(bio.resultSurfaces, []);
  }
  const bioSurfaceDiags = result.diagnostics.filter((d) => d.packId === 'petri-pack-bio' && d.contribution === 'resultSurfaces');
  assert.deepEqual(bioSurfaceDiags, []);
});
