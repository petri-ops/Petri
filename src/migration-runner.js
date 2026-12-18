// M1-4 数据 migration runner（H3）
// 桌面版启动时自动跑未应用的 SQLite migration，防升级 schema 错乱。
//
// migration 文件放 src/migrations/*.sql，命名 NNN_description.sql（主进程 src/main.js 以
// path.join(__dirname, "migrations") 传入本 runner；顶层 migrations/ 空目录是历史占位，不放文件）。
// 已应用版本记录在 schema_migrations 表（version INTEGER + applied_at TEXT）。
//
// 注意：遵循 Global Constraints，不用 INSERT OR REPLACE / PRAGMA / AUTOINCREMENT。
// migration SQL 用 BEGIN/COMMIT 包裹，单个 migration 失败回滚不影响已应用的。

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { createRequire } = require('module');

/** W5-05：迁移文件 checksum（改写检测落账）。 */
function sha256Of(text) {
  return crypto.createHash('sha256').update(text).digest('hex');
}

/**
 * Development uses the system Node process for Core servers, while
 * electron-builder rebuilds the root native dependency for Electron. Pointing
 * the migration child at Core's dependency root avoids coupling startup to
 * whichever ABI the last packaging/test command left in root node_modules.
 */
function loadDatabaseConstructor() {
  const dependencyRoot = process.env.PETRI_BETTER_SQLITE3_ROOT;
  if (!dependencyRoot) return require('better-sqlite3');
  const scopedRequire = createRequire(path.join(path.resolve(dependencyRoot), 'package.json'));
  return scopedRequire('better-sqlite3');
}

const Database = loadDatabaseConstructor();

/**
 * BLOCK-360（NSO-W2-4）连接策略单源（host/shared-backend/core/db-connection-policy.js）。
 * 本文件既被主进程 require，也作为 ELECTRON_RUN_AS_NODE 迁移子进程独立运行（无 electron），
 * 故不经 resolveCore：开发态相对路径命中仓库 core/；打包态回落 Resources/core（双态兜底）。
 * R5 只禁 src→host/server/**，src→host/shared-backend/** 属合法共享层。
 */
function requireDbConnectionPolicy() {
  const candidates = [path.join(__dirname, '..', 'host', 'shared-backend', 'core/db-connection-policy.js')];
  if (process.resourcesPath) {
    candidates.push(path.join(process.resourcesPath, 'host', 'shared-backend', 'core/db-connection-policy.js'));
  }
  for (const candidate of candidates) {
    try {
      return require(candidate);
    } catch (error) {
      if (!error || error.code !== 'MODULE_NOT_FOUND') throw error;
    }
  }
  throw new Error(`db-connection-policy unavailable: ${candidates.join(' | ')}`);
}
const { orderMigrationFiles, openDatabase } = requireDbConnectionPolicy();

const SCHEMA_TABLE_SQL = `CREATE TABLE IF NOT EXISTS schema_migrations (
  version INTEGER PRIMARY KEY,
  applied_at TEXT DEFAULT (datetime('now'))
)`;

/**
 * 查询已应用的最新 migration 版本。空库返回 0。
 */
function getAppliedVersion(dbPath) {
  const db = openDatabase(dbPath, { ctor: Database }); // BLOCK-379（S4 / G-17）实例化单源
  try {
    db.exec(SCHEMA_TABLE_SQL);
    const row = db.prepare('SELECT MAX(version) AS v FROM schema_migrations').get();
    return row?.v ?? 0;
  } finally {
    db.close();
  }
}

/**
 * 跑未应用的 migration。
 * @param {string} dbPath - petri.db 路径
 * @param {string} migrationsDir - 含 NNN_*.sql 的目录
 * @returns {Promise<number>} 应用后的最新版本号
 */
async function runMigrations(dbPath, migrationsDir) {
  const db = openDatabase(dbPath, { ctor: Database }); // BLOCK-379（S4 / G-17）实例化单源
  try {
    db.exec(SCHEMA_TABLE_SQL);
    // W5-05（repair-roadmap-2026-12-07）：checksum 列自愈（存量行 NULL=迁移前落账，
    // 校验只对有 checksum 的行生效——新应用全部落账）。
    const smCols = db.prepare('PRAGMA table_info(schema_migrations)').all().map((c) => c.name);
    if (!smCols.includes('checksum')) db.exec('ALTER TABLE schema_migrations ADD COLUMN checksum TEXT');

    // W5-05：以「已应用版本集合」取代 MAX(version) 单值——缺中间行（历史外力删除/
    // 手工建库半途）也能补跑，而不是被 MAX 掩盖。
    const appliedRows = db.prepare('SELECT version, checksum FROM schema_migrations').all();
    const appliedSet = new Set(appliedRows.map((r) => r.version));
    const applied = appliedRows.length ? Math.max(...appliedRows.map((r) => r.version)) : 0;

    // BLOCK-360 — 数值定序 + 重号/非法名 fail-fast（先于任何应用）。此前字典序 + parseInt：
    // 重号时第二个文件 ver<=applied 被永久静默跳过，非法名静默忽略。
    let entries;
    try {
      entries = fs.readdirSync(migrationsDir);
    } catch {
      // 目录不存在 → 无 migration，返回当前版本
      return applied;
    }
    const ordered = orderMigrationFiles(entries);

    // W5-05：已应用文件改写检测——checksum 与盘上文件不符 = schema 漂移风险，fail-closed。
    for (const { file: f, version: ver } of ordered) {
      if (!appliedSet.has(ver)) continue;
      const recorded = appliedRows.find((r) => r.version === ver)?.checksum;
      if (!recorded) continue; // 迁移前存量行无 checksum，不回溯校验
      const current = sha256Of(fs.readFileSync(path.join(migrationsDir, f), 'utf8'));
      if (current !== recorded) {
        throw new Error(
          `Migration file ${f} (v${ver}) 已应用记录的 checksum 与当前文件不符——迁移文件在应用后被改写，` +
          `继续启动会掩埋 schema 漂移。请恢复原文件或走显式迁移修正流程。`,
        );
      }
    }

    // W5-05：迁移前备份——只备份将被写入的 boot（pending 非空时），在线 backup API
    // 含 WAL 内容；备份失败 fail-closed（没有备份不跑有 DROP/重建的迁移）。
    const pending = ordered.filter(({ version: ver }) => !appliedSet.has(ver));
    if (pending.length > 0) {
      const stamp = new Date().toISOString().replace(/[:.]/g, '-');
      const backupPath = `${dbPath}.pre-migration-${stamp}.bak`;
      await db.backup(backupPath);
      console.log(`[migration] pre-migration backup → ${path.basename(backupPath)}`);
    }

    let lastVersion = applied;
    for (const { file: f, version: ver } of pending) {
      const sql = fs.readFileSync(path.join(migrationsDir, f), 'utf8');
      const checksum = sha256Of(sql);
      // 单个 migration 用事务包裹
      const tx = db.transaction(() => {
        db.exec(sql);
        db.prepare('INSERT INTO schema_migrations(version, checksum) VALUES(?, ?)').run(ver, checksum);
      });
      try {
        tx();
        lastVersion = ver;
        console.log(`[migration] applied ${f} → v${ver}`);
      } catch (e) {
        console.error(`[migration] FAILED ${f}: ${e.message}`);
        throw new Error(`Migration ${f} failed: ${e.message}`);
      }
    }

    // W5-05：库版本高于代码检测（降级场景）——schema 已到 v N 而随包迁移文件只到 v M<N，
    // 继续运行会用旧代码写新 schema（漂移）。fail-closed，提示恢复正确版本。
    const maxFileVersion = ordered.length ? ordered[ordered.length - 1].version : 0;
    const maxAppliedNow = Math.max(appliedRows.length ? Math.max(...appliedRows.map((r) => r.version)) : 0, lastVersion);
    if (maxFileVersion > 0 && maxAppliedNow > maxFileVersion) {
      throw new Error(
        `数据库 schema 版本 v${maxAppliedNow} 高于随包迁移文件最高 v${maxFileVersion}——` +
        `应用被降级到旧版本而数据库已被更高版本迁移过，继续运行会写坏 schema。请恢复到不低于 v${maxAppliedNow} 的应用版本。`,
      );
    }
    return maxAppliedNow;
  } finally {
    db.close();
  }
}

module.exports = { getAppliedVersion, runMigrations, loadDatabaseConstructor };

if (require.main === module) {
  const dbPath = process.argv[2];
  const migrationsDir = process.argv[3];
  if (!dbPath || !migrationsDir) {
    console.error('Usage: node migration-runner.js <db-path> <migrations-dir>');
    process.exitCode = 2;
  } else {
    runMigrations(dbPath, migrationsDir)
      .then((version) => {
        console.log(`[desktop] migrations applied, version = ${version}`);
      })
      .catch((error) => {
        console.error(`[desktop] migration failed: ${error.message}`);
        process.exitCode = 1;
      });
  }
}
