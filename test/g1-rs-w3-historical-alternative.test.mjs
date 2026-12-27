/**
 * G1 首包 W3 — historical alternative compare 可观测契约（HK-01 红绿先行）。
 * owner 裁决 msg_d8df1b1e636f 第③项：本机做 W3 前提成立子项，HK-01 红绿+既有门零放宽，
 * 不新增第二套 compare；Git consent 按 UI-462 失效挂账（见 W3-SCOPE-NOTE）。
 */
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { readEvidenceText } from '../scripts/asset-archive.mjs';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => (rel.startsWith('acceptance/') ? readEvidenceText(rel) : fs.readFileSync(path.join(ROOT, rel), 'utf-8'));

test('W3 HK-01：historical alternative = 真 restore 为新 Revision cohort（非 harness 拼装）', () => {
  const { restoreArtifactRevision } = require(path.join(ROOT, 'server/domain/result-compare-service.js'));
  assert.equal(typeof restoreArtifactRevision, 'function');
  const src = ['server/domain/result-compare-service.js','server/domain/result-compare-restore.js','server/domain/result-compare-adopt.js','server/domain/result-compare-utils.js'].map(read).join('\n');
  assert.match(src, /restoredFromChangeSetId/);
  assert.match(src, /restoredCohortRevisionIds|cohortRevisionIds/);
  assert.match(src, /historical_changeset_cohort/);
});

test('W3 HK-01：historical restore 门零放宽——只能从正式 adopted cohort 恢复', () => {
  const src = read('server/domain/result-repository.js');
  assert.match(src, /Revision cannot be restored from ChangeSet status/);
  assert.match(src, /\['adopted',\s*'reverted'\]/);
  assert.match(src, /revision_restore_never_adopted/);
  const cmp = ['server/domain/result-compare-service.js','server/domain/result-compare-restore.js','server/domain/result-compare-adopt.js','server/domain/result-compare-utils.js'].map(read).join('\n');
  assert.match(cmp, /restore_cohort_family_duplicate/);
});

test('W3 HK-01：Git consent 按 UI-462 失效——不加前端 consent UI、不复活退役能力', () => {
  const bind = read('server/domain/git-repository-binding.js');
  assert.match(bind, /接入用户自有仓库.*退役|只剩 managed/);
  const note = read('acceptance/g1-rs-requalification/W3-SCOPE-NOTE.md');
  assert.match(note, /UI-462/);
  assert.match(note, /失效挂账|不复活/);
  // 勘误注记已补在 G1-READINESS 防下一读者踩旧表述
  const readiness = read('acceptance/g1-readiness/G1-READINESS-2026-11-24.md');
  assert.match(readiness, /勘误注记/);
  assert.match(readiness, /UI-462/);
});
