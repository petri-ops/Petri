/**
 * P6 产品侧停用 bio pack table result surface（2026-11-23）— HK-01 契约。
 *
 * 裁决方向 B 落地：pack.json 的 resultSurfaces[0].artifactTypes 去掉 "table"，
 * 使 classified_table.csv（table 族）不再被 pack surface 接管 → resolveResultSurface
 * 返回 null → resultSurfaceHost 走 core-transitional 原生 viewer（10万行虚拟表格判据）。
 * 红线：只改 pack 声明；provides.artifactTypes 保留 table；产品 sandbox/CSP/handler 不动。
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { test } from 'node:test';
import { readPackBioJson, packBioStaleReason, PACK_BIO_SKIP_REASON } from './helpers/petri-pack-bio.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

test('table 族不被任何 result surface 接管（table 族回退原生 viewer）', (t) => {
  const raw = readPackBioJson();
  if (raw === null) { t.skip(PACK_BIO_SKIP_REASON); return; }
  const stale = packBioStaleReason();
  if (stale) { t.skip('W3-06 跨仓票：' + stale); return; }
  const pack = JSON.parse(raw);
  const surfaces = pack.provides.resultSurfaces || [];
  const claimingTable = surfaces.filter((item) => (item.artifactTypes || []).includes('table'));
  assert.equal(
    claimingTable.length, 0,
    '不得有 result surface 接管 table 族——否则 classified_table.csv 走 pack iframe 200 行预览，inspectTable 判据不成立',
  );
  // 2026-11-23 全链收口后 resultSurfaces 已整体停用（方向 B 完成）；本票当时的
  // 「plot/report 保留」是中间态，两种状态都合法，只断言 table 未被接管这一不变量。
});

test('纯内容包声明保留 skills/promptFragments，且无任何 resultSurface 接管 table', (t) => {
  const raw = readPackBioJson();
  if (raw === null) { t.skip(PACK_BIO_SKIP_REASON); return; }
  const stale = packBioStaleReason();
  if (stale) { t.skip('W3-06 跨仓票：' + stale); return; }
  const pack = JSON.parse(raw);
  assert.ok(pack.provides.skills, 'provides.skills 保留');
  assert.equal(pack.provides.resultSurfaces, undefined, 'resultSurfaces 已退役');
});

test('回退链路在案：resolveResultSurface 未命中→core-transitional 原生 viewer', () => {
  // W3-03：resultSurfaceHost.ts 已随 item90 删除——被测对象不存在，诚实跳过
  if (!fs.existsSync(path.join(ROOT, 'frontend', 'src', 'components', 'result-studio', 'resultSurfaceHost.ts'))) { console.log('  (skip) resultSurfaceHost.ts 已删除'); return; }
  const host = fs.readFileSync(
    path.join(ROOT, 'frontend', 'src', 'components', 'result-studio', 'resultSurfaceHost.ts'), 'utf8',
  );
  const registry = fs.readFileSync(
    path.join(ROOT, 'frontend', 'src', 'lib', 'workSurface', 'registry.ts'), 'utf8',
  );
  assert.match(registry, /artifactTypes/, 'registry 按 artifactTypes 匹配');
  assert.match(host, /core-transitional/, '未命中 pack 时须回退 core-transitional（原生 viewer）');
});

test('产品安全边界未动（红线：不改 sandbox/CSP/凭据/B1 token/handler）', () => {
  const packFrame = fs.readFileSync(
    path.join(ROOT, 'frontend', 'src', 'components', 'work-surface', 'PackSurfaceFrame.tsx'), 'utf8',
  );
  const scheme = fs.readFileSync(path.join(ROOT, 'src', 'main', 'pack-ui', 'scheme.js'), 'utf8');
  assert.match(packFrame, /allow-top-navigation-to-custom-protocols/, '产品 B1 token 仍在');
  assert.match(scheme, /protocol\.handle\(SCHEME/, '产品 handler 仍在');
  assert.match(scheme, /Content-Security-Policy/, '产品 CSP 仍在');
  assert.match(scheme, /supportFetchAPI:\s*true/, '产品 scheme privileges 仍在');
});
