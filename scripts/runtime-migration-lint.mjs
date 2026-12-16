#!/usr/bin/env node
/**
 * RUNTIME-HOTSWAP P4 — 迁移契约 lint（expand-contract，见 docs/runtime-hotswap-plan-2026-12-16.md §3.5）。
 *
 * 规则：新增 SQL 迁移只允许 expand（加表/加列/加索引/加数据）；破坏性操作
 * （DROP TABLE / DROP COLUMN / RENAME TO / RENAME COLUMN / TRUNCATE / DELETE FROM）
 * 必须带 `-- contract-phase: <reason>` 标记，否则判红。
 * 存量历史迁移（已应用且 checksum 被 migration-runner 锁定）在白名单内放行。
 *
 * 用法：node scripts/runtime-migration-lint.mjs [--check] [--dir <migrationsDir>]
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const CONTRACT_MARKER_RE = /--\s*contract-phase\s*:\s*\S+/i;
export const DESTRUCTIVE_PATTERNS = [
  { code: 'drop_table', re: /\bDROP\s+TABLE\b/i },
  { code: 'drop_column', re: /\bDROP\s+COLUMN\b/i },
  { code: 'rename_table', re: /\bALTER\s+TABLE\s+[^;]*\bRENAME\s+TO\b/i },
  { code: 'rename_column', re: /\bRENAME\s+COLUMN\b/i },
  { code: 'truncate', re: /\bTRUNCATE\b/i },
  { code: 'delete_rows', re: /\bDELETE\s+FROM\b/i },
];

// 存量历史迁移白名单（已应用、checksum 冻结、不可改写；新迁移不得追加到此表）。
export const LEGACY_CONTRACT_MIGRATIONS = new Set([
  '001_result_studio.sql',
  '007_result_conversation_export_type.sql',
  '028_drop_result_studio_tables.sql',
  '029_drop_do_tables.sql',
]);

/** 返回错误字符串数组（空数组=通过）。 */
export function lintMigrationSql(sql, fileName) {
  const errors = [];
  if (LEGACY_CONTRACT_MIGRATIONS.has(fileName)) return errors;
  if (CONTRACT_MARKER_RE.test(sql)) return errors;
  for (const { code, re } of DESTRUCTIVE_PATTERNS) {
    if (re.test(sql)) errors.push(`${fileName}: ${code} requires "-- contract-phase: <reason>" marker`);
  }
  return errors;
}

export function lintMigrationsDir(dir) {
  const errors = [];
  const files = fs
    .readdirSync(dir)
    .filter((name) => name.endsWith('.sql'))
    .sort();
  for (const name of files) {
    const sql = fs.readFileSync(path.join(dir, name), 'utf8');
    errors.push(...lintMigrationSql(sql, name));
  }
  return { ok: errors.length === 0, errors, files: files.length };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isMain) {
  const args = process.argv.slice(2);
  const check = args.includes('--check');
  const dirIndex = args.indexOf('--dir');
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const dir = dirIndex >= 0 && args[dirIndex + 1] ? path.resolve(args[dirIndex + 1]) : path.join(root, 'src', 'migrations');
  const result = lintMigrationsDir(dir);
  console.log(`[runtime-migration-lint] ${result.ok ? 'PASS' : 'FAIL'} files=${result.files} errors=${result.errors.length}`);
  for (const e of result.errors) console.error(`  - ${e}`);
  if (check && !result.ok) process.exit(1);
}
