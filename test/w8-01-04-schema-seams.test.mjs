/**
 * W8-01/04 — 运行时 DDL 门 + db.js DDL seam：
 * ① verify-schema 含 runtime-only 表门；② db/connection 与 db.js 暴露显式 DDL seam。
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

test('W8-01 verify-schema 含 runtime-only DDL 门与冻结基线', () => {
  const src = read('scripts/verify-schema.js');
  assert.match(src, /runtimeDdlBaseline/);
  assert.match(src, /scanRuntimeOnlyTables/);
  assert.match(src, /runtime-only DDL 门通过/);
  const baseline = JSON.parse(read('test/runtime-ddl-baseline.json'));
  assert.ok(baseline.tables.length >= 40);
  assert.ok(baseline.tables.includes('task_events'));
});

test('W8-04 db.js / connection 暴露显式 DDL seam，加载期调用保留', () => {
  const conn = read('core/petri-server/db/connection.js');
  assert.match(conn, /function initializeRuntimeSchema\(\)/);
  assert.match(conn, /initializeRuntimeSchema\(\);/);
  assert.match(conn, /module\.exports\.initializeRuntimeSchema/);
  const db = read('core/petri-server/db.js');
  assert.match(db, /function ensureLegacySchemaSelfHeal\(\)/);
  assert.match(db, /ensureLegacySchemaSelfHeal\(\);/);
  assert.match(db, /initializeRuntimeSchema,/);
  assert.match(db, /ensureLegacySchemaSelfHeal,/);
});
