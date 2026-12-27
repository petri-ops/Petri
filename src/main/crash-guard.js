'use strict';

/**
 * crash-guard.js — BLOCK-228 本地崩溃记录（不上传、不解析栈）。
 *
 * - crashReporter 仅本地 dump（uploadToServer:false）；
 * - session-health.json 记录本次启动，正常退出时置 cleanExit:true；
 * - 启动时若上次未 cleanExit → status.uncleanExit=true，并列出 dump 文件名/大小/时间；
 * - 只做文件级证据，minidump 解析属 reopen。
 */

const logger = require('./shell-logger');
const fs = require('node:fs');
const path = require('node:path');
const { summarizeDumpFile } = require('./minidump-summary');

function evaluateSessionHealth(previous, dumps) {
  const list = Array.isArray(dumps) ? dumps : [];
  return {
    uncleanExit: Boolean(previous && previous.cleanExit !== true),
    previousStartedAt: typeof previous?.startedAt === 'string' ? previous.startedAt : null,
    lastCleanExitAt: typeof previous?.cleanExitAt === 'string' ? previous.cleanExitAt : null,
    dumps: list.slice(0, 5),
  };
}

function defaultIsPidAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (err) {
    return Boolean(err && err.code === 'EPERM');
  }
}

function createCrashGuard({ app, crashReporter, isTestInstance = false, isPidAlive = defaultIsPidAlive }) {
  let sessionStartedAt = null;
  let status = {
    uncleanExit: false,
    previousStartedAt: null,
    lastCleanExitAt: null,
    dumps: [],
    crashDumpsDir: null,
    simulated: false,
  };

  const healthDir = () => path.join(app.getPath('userData'), 'session-health');
  // W5-15（2026-12-07）：文件标识=per-instance uuid（同一进程可多次 createCrashGuard
  // 模拟重启，pid 不唯一；真实多实例并发也互不覆盖）。
  const instanceId = require('node:crypto').randomUUID();
  const healthFile = () => path.join(healthDir(), `session-${instanceId}.json`);

  function readPrevious() {
    // W5-15：扫描目录内**其他实例**的残留记录：任一 cleanExit!==true 即 uncleanExit；
    // 残留超 30 天修剪（对应进程几乎不可能还在）。旧单文件形态会被第二实例覆盖
    //（掩盖第一实例崩溃/伪造已收尾），此形态根治。
    const dir = healthDir();
    let rows = [];
    try {
      rows = fs.readdirSync(dir)
        .filter((name) => /^session-[0-9a-f-]{36}\.json$/.test(name))
        .map((name) => {
          try {
            return { ...JSON.parse(fs.readFileSync(path.join(dir, name), 'utf8')), file: name };
          } catch {
            return null;
          }
        })
        .filter(Boolean);
    } catch {
      rows = [];
    }
    const others = rows.filter((r) => r.instanceId !== instanceId);
    // 修剪：30 天前的残留
    const cutoff = Date.now() - 30 * 24 * 60 * 60 * 1000;
    for (const row of others) {
      const startedAtMs = Date.parse(row.startedAt || '');
      if (Number.isFinite(startedAtMs) && startedAtMs < cutoff) {
        try { fs.unlinkSync(path.join(dir, row.file)); } catch { /* 修剪失败不阻断 */ }
      }
    }
    // 过滤仍在运行的兄弟实例（不同 PID 且存活）：绝不误报、绝不改写其文件。
    // 若 r.pid === process.pid 且 instanceId 不同，视为同进程内模拟的上一次实例。
    const deadOthers = others.filter((r) => {
      const alive = r.cleanExit !== true && r.pid !== process.pid && isPidAlive(r.pid);
      return !alive;
    });
    if (deadOthers.length === 0) return null;

    deadOthers.sort((a, b) => String(b.startedAt || '').localeCompare(String(a.startedAt || '')));
    const newestDead = deadOthers[0];
    const unackedUnclean = deadOthers.filter((r) => r.cleanExit !== true && r.acknowledged !== true);
    if (unackedUnclean.length === 0) return null;

    // 立即标记为已消费，保留文件供 30 天内事后排障，但永不重复报警。
    const acknowledgedAt = new Date().toISOString();
    for (const row of unackedUnclean) {
      const { file, ...rest } = row;
      try {
        fs.writeFileSync(path.join(dir, file), JSON.stringify({ ...rest, acknowledged: true, acknowledgedAt }));
      } catch (err) {
        if (process.env.PETRI_DEBUG) logger.warn('[crash-guard] acknowledge failed', { error: err?.message || err });
      }
    }

    // 最新一次已干净退出时不再翻更早的旧账。
    if (newestDead.cleanExit === true) return null;

    const latest = unackedUnclean[0];
    return { cleanExit: false, startedAt: latest.startedAt, pid: latest.pid };
  }

  function writeHealth(payload) {
    try {
      fs.mkdirSync(healthDir(), { recursive: true });
      fs.writeFileSync(healthFile(), JSON.stringify({ instanceId, pid: process.pid, ...payload }));
    } catch {
      // 健康记录失败不阻塞启动。
    }
  }

  function listDumps() {
    try {
      const dir = app.getPath('crashDumps');
      return fs.readdirSync(dir)
        .filter((name) => /\.dmp$/i.test(name))
        .map((name) => {
          try {
            const stat = fs.statSync(path.join(dir, name));
            return { name, size: stat.size, mtime: stat.mtime.toISOString() };
          } catch {
            return null;
          }
        })
        .filter(Boolean)
        .sort((a, b) => b.mtime.localeCompare(a.mtime))
        .slice(0, 5);
    } catch {
      return [];
    }
  }

  function start() {
    try {
      crashReporter.start({
        uploadToServer: false,
        compress: false,
        productName: 'Petri',
        companyName: 'Petri',
      });
    } catch { /* fail-soft: 崩溃上报尽力而为 */ }
    pruneDumps();
    status = {
      ...evaluateSessionHealth(readPrevious(), listDumps()),
      crashDumpsDir: app.getPath('crashDumps'),
      simulated: false,
    };
    sessionStartedAt = new Date().toISOString();
    writeHealth({ startedAt: sessionStartedAt, cleanExit: false });
  }

  /**
   * W5-17（repair-roadmap-2026-12-07）minidump 清理：此前只列不删（.dmp 无限累积）。
   * 保留最新 MINIDUMP_KEEP 份，更旧的原地删除；失败不阻断启动。
   */
  function pruneDumps({ keep = 10 } = {}) {
    try {
      const dir = app.getPath('crashDumps');
      const dumps = fs.readdirSync(dir)
        .filter((name) => /\.dmp$/i.test(name))
        .map((name) => {
          try {
            return { name, mtime: fs.statSync(path.join(dir, name)).mtimeMs };
          } catch {
            return null;
          }
        })
        .filter(Boolean)
        .sort((a, b) => b.mtime - a.mtime);
      for (const stale of dumps.slice(keep)) {
        try { fs.unlinkSync(path.join(dir, stale.name)); } catch { /* 单文件失败不阻断 */ }
      }
    } catch {
      // 目录缺席（无崩溃发生）正常。
    }
  }

  function markCleanExit() {
    writeHealth({ startedAt: sessionStartedAt, cleanExit: true, cleanExitAt: new Date().toISOString() });
  }

  function getStatus() {
    return { ok: true, ...status };
  }

  async function openDumps() {
    try {
      const { shell } = require('electron');
      const dir = status.crashDumpsDir || app.getPath('crashDumps');
      const error = await shell.openPath(dir);
      return error ? { ok: false, error } : { ok: true };
    } catch (error) {
      return { ok: false, error: (error && error.message) || 'open_failed' };
    }
  }

  /** BLOCK-260 K2 — 本地只读摘要（不解析栈、不上传）；名称限定为目录内 .dmp 文件。 */
  function summarizeDump(name) {
    const requested = String(name || (status.dumps && status.dumps[0] && status.dumps[0].name) || '');
    const safeName = path.basename(requested);
    if (!safeName || safeName !== requested || !/\.dmp$/i.test(safeName)) {
      return { ok: false, error: 'invalid_dump_name' };
    }
    const dir = status.crashDumpsDir || app.getPath('crashDumps');
    return { ...summarizeDumpFile(path.join(dir, safeName)), name: safeName };
  }

  function simulateForTest(payload) {
    if (!isTestInstance) return { ok: false, reason: 'test_instance_only' };
    const source = payload && typeof payload === 'object' ? payload : {};
    status = {
      ...status,
      uncleanExit: source.uncleanExit === true,
      previousStartedAt: typeof source.previousStartedAt === 'string' ? source.previousStartedAt : status.previousStartedAt,
      dumps: Array.isArray(source.dumps) ? source.dumps.slice(0, 5) : status.dumps,
      simulated: true,
    };
    return { ok: true, status: getStatus() };
  }

  return { start, markCleanExit, getStatus, openDumps, summarizeDump, simulateForTest };
}

module.exports = { createCrashGuard, evaluateSessionHealth };
