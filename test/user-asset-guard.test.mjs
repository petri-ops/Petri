/**
 * 在制用户资产零入库门（BLOCK-393）——契约测试。
 * 同类缺陷两次复发（34076352 / 932b9136）→ 机械门 + 负测：
 * 只要清单里的路径出现在 tracked 或 staged 任一侧就必须红。
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { evaluateIndex, matchProtected, collectIndexState } from '../scripts/user-asset-guard.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const baseline = JSON.parse(fs.readFileSync(path.join(ROOT, 'test/user-asset-guard-baseline.json'), 'utf8'));

test('路径匹配：精确文件与目录前缀', () => {
  const paths = ['docs/pelican-bicycle.html', 'assets/', 'tmp-review/'];
  assert.equal(matchProtected('docs/pelican-bicycle.html', paths), 'docs/pelican-bicycle.html');
  assert.equal(matchProtected('assets/logo.png', paths), 'assets/');
  assert.equal(matchProtected('tmp-review/a/b.txt', paths), 'tmp-review/');
  assert.equal(matchProtected('docs/other.html', paths), null);
  assert.equal(matchProtected('assets-other/x.png', paths), null);
});

test('负测：已入库 / 已暂存任一侧命中即红', () => {
  const clean = evaluateIndex({ trackedPaths: ['package.json'], stagedPaths: ['docs/README.md'], protectedPaths: baseline.paths });
  assert.equal(clean.ok, true);

  // BLOCK-522（2026-12-04）：命中样例从基线活源派生，不再硬编码具体路径——
  // 363f1b84b 把 docs/pelican-bicycle.html 移出清单后，硬编码样例使本负测失去命中对象而假红（本类第二次）。
  const fileSample = baseline.paths.find((p) => !p.endsWith('/'));
  const dirSample = baseline.paths.find((p) => p.endsWith('/'));
  assert.ok(fileSample, '基线含至少一个精确文件条目（tracked 侧命中样例）');
  assert.ok(dirSample, '基线含至少一个目录前缀条目（staged 侧命中样例）');

  const trackedHit = evaluateIndex({ trackedPaths: [fileSample], stagedPaths: [], protectedPaths: baseline.paths });
  assert.equal(trackedHit.ok, false);
  assert.equal(trackedHit.hits[0].source, 'tracked');

  const stagedHit = evaluateIndex({ trackedPaths: [], stagedPaths: [`${dirSample}a.png`], protectedPaths: baseline.paths });
  assert.equal(stagedHit.ok, false);
  assert.equal(stagedHit.hits[0].source, 'staged');

  const both = evaluateIndex({ trackedPaths: [`${dirSample}x`], stagedPaths: [`${dirSample}x`], protectedPaths: baseline.paths });
  assert.equal(both.hits.length, 2);

  // 已归档入库件（363f1b84b / 5ee206cc1）不再受保护——有意收缩须留痕于 baseline.reconcileNote。
  assert.equal(matchProtected('docs/pelican-bicycle.html', baseline.paths), null);
});

test('现场：当前仓库索引里没有任何受保护路径', () => {
  const state = collectIndexState();
  const result = evaluateIndex({ ...state, protectedPaths: baseline.paths });
  assert.deepEqual(result.hits, [], `命中：${JSON.stringify(result.hits)}`);
  assert.equal(result.ok, true);
});

test('清单自洽：无重复、无绝对路径、事故台账在册且无重复 commit', () => {
  assert.equal(new Set(baseline.paths).size, baseline.paths.length);
  assert.ok(baseline.paths.every((p) => !p.startsWith('/')));
  // 原始两起误提交事故必须永远在册（BLOCK-393 立门依据）；台账只增不改，允许后续追加（如 58053d77 清单陈旧案）。
  const incidentCommits = baseline.incidents.map((i) => i.commit);
  assert.ok(incidentCommits.includes('34076352'));
  assert.ok(incidentCommits.includes('932b9136'));
  assert.equal(new Set(incidentCommits).size, incidentCommits.length);
});
