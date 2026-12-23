'use strict';

/**
 * BLOCK-360（NSO-W2-4）SQLite 连接策略单源：路径 precedence + 基础 pragma + 迁移文件定序。
 *
 * 消费方（三处，此前各写一份）：
 *   - server/db/connection.js（后端进程单例）
 *   - src/database/_db-singleton.js（桌面主进程，经 resolveCore 引用——与 config-helper 同一桥）
 *   - src/migration-runner.js（启动期迁移）
 *
 * 路径：PETRI_DB_PATH > PETRI_LOCAL_DATA_DIR/petri.db > null（调用方自定兜底）。env-coordinator
 * 在桌面启动时把两者写成一致；两侧同读本函数后，即使 env 被单独覆写也不会各指一个库。
 *
 * 2026-12-23 用户裁决（「行」）：本机库实测 PRAGMA foreign_key_check = 0 违约行后，
 * 正式将 canonical 策略从 OFF 切为 ON（三处 opener 统一生效，ON DELETE CASCADE/SET NULL
 * 真实执行；老库启动期仅做只读 foreign_key_check 告警，绝不自动删用户行）。
 */

const path = require('path');

const DEFAULT_BUSY_TIMEOUT_MS = 10000;
const MMAP_SIZE_BYTES = 64 * 1024 * 1024;

const CANONICAL_PRAGMAS = Object.freeze([
  'foreign_keys = ON', // 2026-12-23 用户裁决：三 opener 统一开启外键约束（本机实测 0 违约）
  'journal_mode = WAL',
  'busy_timeout = <busyTimeoutMs>',
  `mmap_size = ${MMAP_SIZE_BYTES}`,
  'wal_autocheckpoint = 1000',
  // W5-15（repair-roadmap-2026-12-07）：synchronous 显式声明——SQLite 默认 FULL，
  // WAL 下 NORMAL 是官方推荐档（checkpoint 时同步；掉电只丢 checkpoint 后事务且无损坏）。
  // 不显式声明=依赖驱动默认值，多连接/多进程策略可漂移。
  'synchronous = NORMAL',
]);

function resolveDbPath(env = process.env) {
  const explicit = env && typeof env.PETRI_DB_PATH === 'string' ? env.PETRI_DB_PATH.trim() : '';
  if (explicit) return explicit;
  const dataDir = env && typeof env.PETRI_LOCAL_DATA_DIR === 'string' ? env.PETRI_LOCAL_DATA_DIR.trim() : '';
  if (dataDir) return path.join(dataDir, 'petri.db');
  return null;
}

function applyCanonicalPragmas(db, { busyTimeoutMs = DEFAULT_BUSY_TIMEOUT_MS } = {}) {
  const timeout = Number.isFinite(Number(busyTimeoutMs)) && Number(busyTimeoutMs) >= 0
    ? Math.floor(Number(busyTimeoutMs))
    : DEFAULT_BUSY_TIMEOUT_MS;
  db.pragma('foreign_keys = ON'); // 2026-12-23 用户裁决：三 opener 统一开启，调用方不再各自声明
  db.pragma('journal_mode = WAL');
  db.pragma(`busy_timeout = ${timeout}`);
  db.pragma(`mmap_size = ${MMAP_SIZE_BYTES}`);
  db.pragma('wal_autocheckpoint = 1000');
  db.pragma('synchronous = NORMAL');
  return db;
}

const MIGRATION_NAME_RE = /^(\d{3,})_[A-Za-z0-9][\w.-]*\.sql$/;

/**
 * 迁移文件定序：只认 NNN_name.sql（≥3 位数字前缀），按数值排序；重号与非法名 fail-fast。
 * 此前字典序 + parseInt：重号时第二个文件因 ver<=applied 被永久静默跳过。
 * @param {string[]} files
 * @returns {{ file: string, version: number }[]}
 */
function orderMigrationFiles(files) {
  const seen = new Map();
  const out = [];
  for (const file of files || []) {
    if (!String(file).endsWith('.sql')) continue;
    const match = MIGRATION_NAME_RE.exec(file);
    if (!match) {
      const error = new Error(`migration_name_invalid: ${file}（须为 NNN_name.sql，至少三位数字前缀）`);
      error.code = 'migration_name_invalid';
      throw error;
    }
    const version = Number.parseInt(match[1], 10);
    if (seen.has(version)) {
      const error = new Error(`migration_version_duplicate: v${version} 同时出现在 ${seen.get(version)} 与 ${file}`);
      error.code = 'migration_version_duplicate';
      throw error;
    }
    seen.set(version, file);
    out.push({ file, version });
  }
  return out.sort((a, b) => a.version - b.version);
}

// BLOCK-379（S4 / G-17）——实例化单源：三处 `new Database` 收编为一个工厂。
// 策略（pragma/路径）与实例化同源；依赖注入 Database 构造器（桌面/后端各自的
// better-sqlite3 副本由调用方传入，策略层不钉死副本）。
let databaseCtor = null;

/**
 * 注册 Database 构造器（进程内一次；宿主入口调用）。
 * @param {(path: string) => object} ctor
 */
function registerDatabaseConstructor(ctor) {
  if (typeof ctor !== 'function') throw new Error('database_ctor_required');
  databaseCtor = ctor;
}

/**
 * 打开一个已应用 canonical pragma 的连接（单源工厂）。
 * @param {string} dbPath
 * @param {{ busyTimeoutMs?: number, ctor?: (path: string) => object }} [options]
 * @returns {object} better-sqlite3 实例
 */
function openDatabase(dbPath, options = {}) {
  const ctor = options.ctor || databaseCtor;
  if (typeof ctor !== 'function') {
    throw new Error('database_ctor_not_registered——宿主入口须先 registerDatabaseConstructor（或经 options.ctor 显式传入）');
  }
  const db = new ctor(dbPath);
  applyCanonicalPragmas(db, { busyTimeoutMs: options.busyTimeoutMs });
  return db;
}

module.exports = {
  CANONICAL_PRAGMAS,
  DEFAULT_BUSY_TIMEOUT_MS,
  applyCanonicalPragmas,
  orderMigrationFiles,
  resolveDbPath,
  registerDatabaseConstructor,
  openDatabase,
};
