/**
 * RUNTIME-HOTSWAP P4 定向测试：迁移契约 lint（expand-contract）。
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { lintMigrationSql, lintMigrationsDir } from '../scripts/runtime-migration-lint.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

test('仓库现有 src/migrations 全部通过（存量破坏性迁移在白名单）', () => {
  const result = lintMigrationsDir(path.join(ROOT, 'src', 'migrations'));
  assert.equal(result.ok, true, result.errors.join('\n'));
  assert.ok(result.files >= 29);
});

test('expand 迁移通过；破坏性迁移无 contract-phase 标记判红', () => {
  assert.deepEqual(lintMigrationSql('ALTER TABLE t ADD COLUMN x TEXT;', '030_add.sql'), []);
  assert.deepEqual(lintMigrationSql('CREATE INDEX idx ON t(x);', '031_idx.sql'), []);
  const drop = lintMigrationSql('DROP TABLE old_table;', '032_drop.sql');
  assert.ok(drop.some((e) => e.includes('drop_table')));
  const dropCol = lintMigrationSql('ALTER TABLE t DROP COLUMN legacy;', '033.sql');
  assert.ok(dropCol.some((e) => e.includes('drop_column')));
  const rename = lintMigrationSql('ALTER TABLE a RENAME TO b;', '034.sql');
  assert.ok(rename.some((e) => e.includes('rename_table')));
  const del = lintMigrationSql('DELETE FROM tasks WHERE 1=1;', '035.sql');
  assert.ok(del.some((e) => e.includes('delete_rows')));
  const trunc = lintMigrationSql('TRUNCATE TABLE foo;', '036.sql');
  assert.ok(trunc.some((e) => e.includes('truncate')));
});

test('带 -- contract-phase 标记放行；存量白名单文件名放行', () => {
  assert.deepEqual(
    lintMigrationSql('-- contract-phase: runtime 2.0 removes legacy col\nALTER TABLE t DROP COLUMN legacy;\n', '040.sql'),
    [],
  );
  assert.deepEqual(lintMigrationSql('DROP TABLE result_studio;', '028_drop_result_studio_tables.sql'), []);
});

test('lintMigrationsDir：临时目录正负样本', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'petri-mig-lint-'));
  fs.writeFileSync(path.join(dir, '001_ok.sql'), 'CREATE TABLE a (id INTEGER);\n');
  assert.deepEqual(lintMigrationsDir(dir), { ok: true, errors: [], files: 1 });
  fs.writeFileSync(path.join(dir, '002_bad.sql'), 'DROP TABLE a;\n');
  const failed = lintMigrationsDir(dir);
  assert.equal(failed.ok, false);
  assert.equal(failed.errors.length, 1);
  assert.ok(failed.errors[0].startsWith('002_bad.sql: drop_table'));
});
