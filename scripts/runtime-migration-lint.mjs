#!/usr/bin/env node
/**
 * RUNTIME-KIT-EXTRACT K3 — 迁移契约 lint CLI 包装（实现真源在 ../petri-runtime-kit/src/runtime-migration-lint.mjs）。
 * 规则：新增 SQL 迁移只允许 expand（加表/加列/加索引/加数据）；破坏性操作
 * （DROP TABLE / DROP COLUMN / RENAME TO / RENAME COLUMN / TRUNCATE / DELETE FROM）
 * 必须带 `-- contract-phase: <reason>` 标记，否则判红；存量白名单在 kit 侧（Petri 预设）。
 *
 * 用法：node scripts/runtime-migration-lint.mjs [--check] [--dir <migrationsDir>]
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  CONTRACT_MARKER_RE,
  DESTRUCTIVE_PATTERNS,
  LEGACY_CONTRACT_MIGRATIONS,
  lintMigrationSql,
  lintMigrationsDir,
} from '../host/packages/runtime-kit/src/runtime-migration-lint.mjs';

export { CONTRACT_MARKER_RE, DESTRUCTIVE_PATTERNS, LEGACY_CONTRACT_MIGRATIONS, lintMigrationSql, lintMigrationsDir };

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
