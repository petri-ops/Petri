'use strict';

// BLOCK-92 Wave C-3 — SQLite 连接单例与生命周期（原 db.js 头部 + 生命周期函数，
// 纯搬运零行为变化）。单例从不替换：closeDatabase 只 close 不置空，域模块
// require 时捕获同一实例安全。DDL 由 ./schema 的 initSchema 在 pragma 后立即
// 执行，与拆分前"模块加载即建表"的时序一致。

const Database = require('better-sqlite3');
const path = require('path');
const logger = require('../logger');

// BLOCK-360（NSO-W2-4）路径 precedence 与基础 pragma 单源（与桌面 _db-singleton /
// migration-runner 同一实现）：PETRI_DB_PATH > PETRI_LOCAL_DATA_DIR/petri.db > 包内旧默认。
// 基础集合=WAL + busy_timeout 10s（"admin panel frozen" 根因：高频写占 WAL writer 时读立刻
// SQLITE_BUSY）+ mmap 64MB（CK-05 实测大扫描 −8.5%/点查 −15%）+ wal_autocheckpoint 1000。
// BLOCK-372 Batch-2 → W8-02 → 2026-12-23 用户裁决：FK 策略统一到 db-connection-policy 单源（ON）；本文件不再本地声明。
const { resolveDbPath, openDatabase } = require('../../libs/libcore/db-connection-policy');
const _resolvedDbPath = resolveDbPath(process.env);
if (!_resolvedDbPath && /** @type {NodeJS.Process & { resourcesPath?: string }} */ (process).resourcesPath) {
  throw new Error('PETRI_DB_PATH or PETRI_LOCAL_DATA_DIR is required in packaged mode');
}
const DB_PATH = _resolvedDbPath || path.join(__dirname, '..', 'petri.db');
// BLOCK-379（S4 / G-17）——实例化单源：openDatabase 工厂（pragma 套装与实例化同源）
const db = openDatabase(DB_PATH, { busyTimeoutMs: 10000, ctor: Database });
// 只读存量外键体检：老库若有历史孤儿行仅打告警，不自动删除用户数据。
try {
  const fkViolations = db.pragma('foreign_key_check');
  if (Array.isArray(fkViolations) && fkViolations.length > 0) {
    const tables = [...new Set(fkViolations.map((v) => v && v.table).filter(Boolean))];
    logger.warn(`[db] foreign_key_check 发现 ${fkViolations.length} 条存量违约（只告警不删行）`, { tables });
  }
} catch (e) {
  logger.warn(`[db] foreign_key_check failed on startup: ${e && e.message ? e.message : e}`);
}
// P3（2026-12-26）— 启动期轻量完整性自检（只告警不阻断不删数据；健康时零输出）。
try {
  const qc = db.pragma('quick_check(1)');
  const status = Array.isArray(qc) && qc[0] ? qc[0].quick_check : null;
  if (status !== 'ok') {
    logger.warn('[db] quick_check 未通过，请检查数据库文件与 backups/ 自动备份', { status });
  }
} catch (e) {
  logger.warn(`[db] quick_check failed on startup: ${e && e.message ? e.message : e}`);
}

// BLOCK-520 P1 OB-003 — SQLite 写延迟观测：单点包装 prepare，仅对写语句的 run
// 计时并交 metrics（纯内存、零依赖）。read 路径零改动，语句对象原样返回。
try {
  const { recordDbWrite } = require('../../libs/libcore/metrics');
  const originalPrepare = db.prepare.bind(db);
  db.prepare = function prepareWithWriteTiming(sql, ...args) {
    const stmt = originalPrepare(sql, ...args);
    if (/^\s*(INSERT|UPDATE|DELETE|REPLACE)/i.test(String(sql))) {
      const originalRun = stmt.run.bind(stmt);
      stmt.run = (...params) => {
        const start = process.hrtime.bigint();
        try {
          return originalRun(...params);
        } finally {
          recordDbWrite(Number(process.hrtime.bigint() - start) / 1e6);
        }
      };
    }
    return stmt;
  };
} catch {
  // metrics 观测不可用时 DB 行为完全不变（fail-open，绝不阻断数据库初始化）。
}
// Run a manual checkpoint on startup to close any stale WAL from a previous unclean shutdown.
try {
  db.pragma('wal_checkpoint(TRUNCATE)');
} catch { /* BLOCK-394 B-08 豁免：关闭期 WAL checkpoint 失败不影响已提交数据，SQLite 自行恢复 */ }

function uid(prefix) {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 6)}`;
}
function now() {
  return new Date().toISOString();
}

// 导出先行于 schema require（BLOCK-330 后已无环，顺序仍保留）：schema 的 DDL 在 require 时
// 立即执行，任何此刻需要 uid/now 的迁移体都能拿到完整导出；也避免未来再加 require 时重新
// 出现「部分导出缺属性」的老坑。依赖方向固定为 connection → schema（单向）。
module.exports.db = db;
module.exports.uid = uid;
module.exports.now = now;

// W8-04 — 显式 DDL seam（原调用字面保留，既有契约测试仍命中）
function initializeRuntimeSchema() {
  require('./schema').initSchemaWithBusyRetry(db); // BLOCK-328：SQLITE_BUSY 有界重试退避
}
initializeRuntimeSchema();

// ── W5-19（repair-roadmap-2026-12-07）petri.db 自动备份 ─────────────────
// 此前无任何自动备份，而迁移含 DROP/重建（W5-05 只有迁移前一次性备份）。本装置：
// boot + 每日一次在线备份（better-sqlite3 db.backup，一致性快照含 WAL），保留最近
// AUTO_BACKUP_KEEP 份（同日幂等：当日文件在场即跳过）。失败 warn 不阻断启动。
const fs = require('fs');

function scheduleAutoBackup(dbHandle, { keep = 7, intervalMs = 24 * 60 * 60 * 1000 } = {}) {
  // W5-19 注：本文件被子进程裸 require（stdout=结构化契约通道，BLOCK-330 装配顺序测试
  // 直 parse stdout）——备份日志一律走 **stderr**（logger 的 info/warn 也写 stdout，
  // 不能用），绝不污染 stdout。
  const backupStderr = (msg) => process.stderr.write(`[db] ${msg}\n`);
  // 备份目录跟随实际数据根：优先 PETRI_LOCAL_DATA_DIR；否则跟随 DB_PATH 所在目录，
  // 避免测试/独立后端在未设数据根时把备份落到进程 cwd（仓库根 backups/）。内存库不备份。
  if (DB_PATH === ':memory:') return;
  const backupRoot = process.env.PETRI_LOCAL_DATA_DIR || path.dirname(DB_PATH);
  const backupDir = path.join(backupRoot, 'backups');
  const runBackup = async (trigger) => {
    try {
      fs.mkdirSync(backupDir, { recursive: true });
      const stamp = new Date().toISOString().slice(0, 10);
      const dest = path.join(backupDir, `petri.db.auto-${stamp}.bak`);
      if (!fs.existsSync(dest)) {
        await dbHandle.backup(dest);
        backupStderr(`auto-backup (${trigger}) → ${path.basename(dest)}`);
      }
      const files = fs.readdirSync(backupDir)
        .filter((f) => f.startsWith('petri.db.auto-'))
        .sort();
      while (files.length > keep) {
        const oldest = files.shift();
        try { fs.unlinkSync(path.join(backupDir, oldest)); } catch { /* 清理失败不阻断 */ }
      }
    } catch (e) {
      logger.warn(`[db] auto-backup failed (${trigger})`, { error: (e && e.message) || String(e) });
    }
  };
  void runBackup('boot');
  const timer = setInterval(() => { void runBackup('daily'); }, intervalMs);
  if (typeof timer.unref === 'function') timer.unref();
}

scheduleAutoBackup(db);

function getDatabase() {
  return db;
}

/** Close the underlying SQLite connection (releases the file handle).
 *  Needed so callers/tests can remove the DB file on platforms (Windows)
 *  that forbid deleting an open file. Safe to call when already closed. */
function closeDatabase() {
  try {
    require('./sqlite-worker-pool').terminateSqliteWorkersSync();
  } catch {
    // 退出收尾阶段 worker 池未加载或已销毁，不阻断关库
  }
  try {
    db.close();
  } catch {
    // already closed or never opened
  }
}

// BLOCK-377（S2 §8.7）——后端句柄退出收敛：进程退出前 checkpoint(TRUNCATE) 收敛
// WAL 再 close（防「后端绿但 WAL 残留/句柄泄漏」家族）。与桌面 will-quit closeAll
// 同语义；幂等（重复 close 安全）。真实进程回归=nso-s2-handle-convergence 测试。
let exitHookInstalled = false;
function installExitConvergence() {
  if (exitHookInstalled) return;
  exitHookInstalled = true;
  const converge = () => {
    try { db.pragma('wal_checkpoint(TRUNCATE)'); } catch { /* checkpoint 失败不阻断退出 */ }
    try { db.close(); } catch { /* already closed */ }
  };
  process.once('exit', converge);
  // P0-3：不再抢注 SIGINT/SIGTERM 直接 process.exit(0)——信号由 boot/exit-lifecycle.js 统一有序关停。
}
installExitConvergence();

/** Promise facade over better-sqlite3 for async route handlers. */
function createAsyncDatabaseFacade(realDb) {
  return {
    async exec(ddl) {
      return realDb.exec(ddl);
    },
    /**
     * L4-1（蓝图 L-24/BLOCK-408）：事务透传（显式同步契约，L-25 同族）——
     * fn 收【同步 facade】（prepare 直接返回 better-sqlite3 句柄），在
     * realDb.transaction 的同步边界内执行：任何语句抛错 → 整体回滚。
     * async facade 不可入事务（better-sqlite3 拒绝 promise 返回：首个 await
     * 挂起点之后的语句会落到 COMMIT 之外——实测锚定，勿改回 async fn）。
     */
    transaction(fn) {
      const syncFacade = {
        prepare: (sql) => realDb.prepare(sql),
        exec: (ddl) => realDb.exec(ddl),
      };
      return realDb.transaction(() => fn(syncFacade))();
    },
    prepare(sql) {
      const stmt = realDb.prepare(sql);
      return {
        async run(...p) {
          return stmt.run(...p);
        },
        async get(...p) {
          return stmt.get(...p);
        },
        async all(...p) {
          return stmt.all(...p);
        },
      };
    },
  };
}

function getAsyncDatabase() {
  return createAsyncDatabaseFacade(db);
}

module.exports.initializeRuntimeSchema = initializeRuntimeSchema; // W8-04 seam
module.exports.getDatabase = getDatabase;
module.exports.closeDatabase = closeDatabase;
module.exports.createAsyncDatabaseFacade = createAsyncDatabaseFacade;
module.exports.getAsyncDatabase = getAsyncDatabase;
