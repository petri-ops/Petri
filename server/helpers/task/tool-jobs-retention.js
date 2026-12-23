'use strict';

const logger = require('../../logger');

/**
 * tool-jobs-retention.js — BLOCK-136（G0-PLATFORM PL-4 机制先行·tool_jobs 保留清扫）。
 *
 * 纯函数：给定 db 与保留天数，删除 tool_jobs 中超窗的**终态**行，并对全局
 * 目录做 best-effort 级联清理。retentionDays<=0 视为关闭（直接返回 disabled
 * 且不查库）。保留策略数值=PL-D2 裁决：2026-10-08 已裁决缺省 30 天删除（主
 * 代理按推荐代裁，用户批量推进授权；先例=task_events TASK_EVENTS_RETENTION_DAYS=30）。
 * 生产接线在 jobs/retention-sweeper.js（PETRI_TOOL_JOBS_RETENTION_DAYS 缺省
 * 30 天，见 resolveToolJobsRetentionDays；显式设 0/负数=关闭，非法值按 0 关闭）。
 *
 * 保护边界（绝不逾越）：
 * - 绝不碰非终态行：status NOT IN ('completed','failed','cancelled')——
 *   pending/running（含失活对账器管辖域）永不删；
 * - 绝不碰 protectedJobIds：调用方传入的公开演示作业清单（生产接线同源取
 *   helpers/tools-assets 的 PUBLIC_DEMO_JOB_IDS）；
 * - 目录只清全局布局 <jobsDir>/<jobId>：项目布局目录
 *   （<project>/results/jobs/<jobId>）绝不动——归项目 GC 域；
 * - 目录清理 best-effort：失败仅 console.warn，不中断行删除（行已删则目录
 *   成为孤儿，风险登记与 PL-4a 内联段一致：下次 sweep 不再命中该行）。
 */

const DAY_MS = 24 * 60 * 60 * 1000;

// 分批上限：单轮 SELECT/DELETE 最多 200 行，避免长事务长时间持写锁
// （与 PL-4b 批量删除端点的 200 上限同一量纲）。
const SWEEP_BATCH_SIZE = 200;

/**
 * @param {object} [input]
 * @param {import('better-sqlite3').Database} [input.db]  petri-server 主库
 * @param {number} [input.now]  当前时刻（毫秒；默认 Date.now()，测试注入用）
 * @param {number} [input.retentionDays]  保留天数；<=0 / 非数值视为关闭
 * @param {string|null} [input.jobsDir]  全局 tool-jobs 目录；null=只删行不清目录
 * @param {string[]} [input.protectedJobIds]  保护清单（公开演示作业等）
 * @param {(row: {id: string, project_id?: string|null}) => string|null} [input.resolveJobDir]  可选：解析项目级作业目录
 * @returns {{ deleted: number, ids: string[], dirFailures: number, reason: string }}
 */
function retentionSweep({ db, now = Date.now(), retentionDays, jobsDir = null, protectedJobIds = [], resolveJobDir = null } = {}) {
  const days = Number(retentionDays);
  if (!Number.isFinite(days) || days <= 0) {
    return { deleted: 0, ids: [], dirFailures: 0, reason: 'disabled' };
  }
  if (!db) {
    return { deleted: 0, ids: [], dirFailures: 0, reason: 'db_not_provided' };
  }

  const protectedSet = new Set(protectedJobIds || []);
  const cutoffMs = now - days * DAY_MS;
  const deletedIds = [];
  let dirFailures = 0;
  const deleteStmt = db.prepare('DELETE FROM tool_jobs WHERE id = ?');

  const cols = new Set(db.prepare('PRAGMA table_info(tool_jobs)').all().map((c) => c && c.name));
  const selectCols = cols.has('project_id') ? 'id, project_id' : 'id';

  // P2-3: 保护清单与目录清理失败 ID 均进 SQL NOT IN，先删 FS 再删 DB——
  // 目录删除失败时保留 DB 行等待下轮重试，避免产生不可见孤儿目录或死循环。
  const skipKeys = [...protectedSet];
  const fs = (jobsDir || resolveJobDir) ? require('node:fs') : null;
  const path = jobsDir ? require('node:path') : null;

  for (;;) {
    const notInSql = skipKeys.length
      ? ` AND id NOT IN (${skipKeys.map(() => '?').join(',')})`
      : '';
    const batch = db.prepare(`
      SELECT ${selectCols} FROM tool_jobs
      WHERE status IN ('completed','failed','cancelled')
        AND COALESCE(is_public, 0) = 0
        AND created_at < ?${notInSql}
      LIMIT ${SWEEP_BATCH_SIZE}
    `).all(cutoffMs, ...skipKeys);
    if (batch.length === 0) break;
    let deletedInBatch = 0;
    for (const row of batch) {
      let dirRemovedOrAbsent = true;
      if (fs && (jobsDir || resolveJobDir)) {
        let targetDir = null;
        if (typeof resolveJobDir === 'function') {
          try { targetDir = resolveJobDir(row) || null; } catch (e) {
            logger.warn(`tool-jobs-retention: resolveJobDir failed id=${row.id}`, { error: e && e.message });
          }
        }
        if (!targetDir && jobsDir && path) targetDir = path.join(jobsDir, row.id);
        if (targetDir) {
          try {
            fs.rmSync(targetDir, { recursive: true, force: true });
          } catch (e) {
            dirRemovedOrAbsent = false;
            dirFailures += 1;
            skipKeys.push(row.id);
            logger.warn(`tool-jobs-retention: dir cleanup failed id=${row.id} (keeping DB row for retry)`, { error: e && e.message });
          }
        }
      }
      if (!dirRemovedOrAbsent) continue;
      deleteStmt.run(row.id);
      deletedIds.push(row.id);
      deletedInBatch += 1;
    }
    if (batch.length < SWEEP_BATCH_SIZE || deletedInBatch === 0) break;
  }

  return { deleted: deletedIds.length, ids: deletedIds, dirFailures, reason: 'ok' };
}

module.exports = {
  retentionSweep,
  SWEEP_BATCH_SIZE,
};
