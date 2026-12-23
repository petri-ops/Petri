'use strict';

// HOST-REFACTOR-F3 — 后台进程生命周期工具（exec_background / process_status / process_stop）
// 自 workspace-tools.js 原样外迁，零行为变化。平台判断由调用方注入。

const crypto = require('crypto');
const fsp = require('fs/promises');
const path = require('path');
const { spawn } = require('child_process');
const {
  backgroundProcesses,
  BACKGROUND_LOG_DIR,
  BACKGROUND_LOG_TAIL_DEFAULT,
  BACKGROUND_LOG_TAIL_MAX,
  BACKGROUND_MAX_RUNNING_PER_SESSION,
  PROCESS_STOP_GRACE_MS,
  backgroundSessionKey,
  clampInteger,
  errorResult,
  resolveWorkspaceTarget,
  isProcessAlive,
  readLogTail,
  terminateBackgroundProcess,
  childProcessEnv,
  pruneBackgroundRecords,
  commandVerdict,
  withRiskVisibility,
} = require('../../helpers/agent/workspace-tools-internals');
const { consumeExecutionAdmission } = require('../../domain/execution-admission');

function createProcessTools({ withWorkspace, platform, shellInvocation }) {
  // BLOCK-33 P4 — 后台启动长任务：黑名单/accessMode/沙箱与 workspace_exec 相同，
  // 输出重定向到工作区 .petri-agent-tmp/ 日志文件，立即返回 processId。
  async function execBackground(args = {}, ctx = {}, handlerOptions = {}) {
    if (ctx.accessMode !== 'full') {
      return errorResult('access_mode_read_only', '聊天当前处于只读模式，禁止启动后台进程');
    }
    const admission = consumeExecutionAdmission(handlerOptions);
    if (!admission.ok) {
      return errorResult(
        'execution_admission_denied',
        `执行准入拒绝：${admission.reason}（PETRI_EXEC_ADMISSION=0 可回退 observe）`,
        { executionAdmission: { mode: admission.mode, reason: admission.reason } }
      );
    }
    const result = await execBackgroundInner(args, ctx, handlerOptions);
    if (result && typeof result === 'object') {
      result.executionAdmission = { mode: admission.mode, reason: admission.reason };
    }
    return result;
  }

  async function execBackgroundInner(args = {}, ctx = {}, handlerOptions = {}) {
    if (ctx.accessMode !== 'full') {
      return errorResult('access_mode_read_only', '聊天当前处于只读模式，禁止启动后台进程');
    }
    const rawCommand = String(args.command || '').trim();
    if (!rawCommand) return errorResult('invalid_arguments', 'command 不能为空');
    const verdict = commandVerdict(rawCommand, { execToken: handlerOptions && handlerOptions.execToken });
    if (!verdict.ok) return errorResult('command_blocked', verdict.reason);
    const command = verdict.stripped || rawCommand;
    const shellPreference = String(args.shell || 'auto').toLowerCase();
    return withRiskVisibility(await withWorkspace(ctx, async ({ root }) => {
      const sessionKey = backgroundSessionKey(ctx);
      let runningCount = 0;
      for (const record of backgroundProcesses.values()) {
        if (record.sessionKey === sessionKey && record.status === 'running') runningCount += 1;
      }
      if (runningCount >= BACKGROUND_MAX_RUNNING_PER_SESSION) {
        return errorResult(
          'resource_limit',
          `本会话后台进程已达上限 ${BACKGROUND_MAX_RUNNING_PER_SESSION}，请先用 process_stop 释放`
        );
      }
      let cwdRoot = root;
      let cwdLabel = '.';
      if (args.cwd != null && String(args.cwd).trim() !== '' && String(args.cwd).trim() !== '.') {
        try {
          const resolvedCwd = await resolveWorkspaceTarget(root, String(args.cwd).trim(), {
            createRoot: false,
          });
          const cwdStat = await fsp.stat(resolvedCwd.target).catch(() => null);
          if (!cwdStat || !cwdStat.isDirectory()) {
            return errorResult('invalid_arguments', `cwd 不是工作区内已存在的目录: ${resolvedCwd.relativePath}`);
          }
          cwdRoot = resolvedCwd.target;
          cwdLabel = resolvedCwd.relativePath;
        } catch (error) {
          return errorResult(
            error && error.code ? error.code : 'invalid_arguments',
            (error && error.message) || 'cwd 校验失败'
          );
        }
      }
      const invocation = shellInvocation(command, shellPreference);
      if (invocation.error) return errorResult('invalid_arguments', invocation.error);

      const processId = `bg-${Date.now().toString(36)}-${crypto.randomBytes(3).toString('hex')}`;
      const logRelativePath = `${BACKGROUND_LOG_DIR}/${processId}.log`;
      const logPath = path.join(root, BACKGROUND_LOG_DIR, `${processId}.log`);
      await fsp.mkdir(path.dirname(logPath), { recursive: true });
      const logFd = await fsp.open(logPath, 'a');
      let child;
      try {
        child = spawn(invocation.executable, invocation.args, {
          cwd: cwdRoot,
          env: childProcessEnv(process.env, { whitelist: ctx.execEnvWhitelist === true }),
          // posix 下 detached 使子进程成为进程组长，process_stop 可整组终止
          detached: platform !== 'win32',
          stdio: ['ignore', logFd.fd, logFd.fd],
          windowsHide: true,
        });
      } catch (error) {
        await logFd.close().catch(() => {});
        return errorResult('invalid_arguments', (error && error.message) || '后台进程启动失败');
      }
      logFd.close().catch(() => {});

      const record = {
        id: processId,
        sessionKey,
        projectId: ctx.projectId || null,
        userId: ctx.userId || null,
        command,
        cwd: cwdLabel,
        shell: invocation.executable,
        pid: child.pid,
        child,
        detachedGroup: platform !== 'win32',
        logPath,
        logRelativePath,
        startedAt: Date.now(),
        endedAt: null,
        status: 'running',
        exitCode: null,
        signal: null,
        stoppedByUser: false,
        spawnError: null,
      };
      child.on('close', (code, signal) => {
        record.status = record.stoppedByUser ? 'stopped' : 'exited';
        record.exitCode = Number.isInteger(code) ? code : null;
        record.signal = signal || null;
        record.endedAt = Date.now();
      });
      child.on('error', (error) => {
        record.status = 'failed';
        record.spawnError = (error && error.message) || '后台进程异常退出';
        record.endedAt = Date.now();
      });
      // 诚实边界：应用退出后后台进程继续存活（日志文件仍在），不做进程树托管
      child.unref();

      backgroundProcesses.set(processId, record);
      pruneBackgroundRecords();
      return {
        ok: true,
        processId,
        pid: record.pid,
        command,
        cwd: cwdLabel,
        shell: invocation.executable,
        status: 'running',
        startedAtIso: new Date(record.startedAt).toISOString(),
        logPath: logRelativePath,
        note: '输出已重定向到日志文件：workspace_read 可读取全文，process_status 查询存活与日志尾部，process_stop 停止',
      };
    }, { requireCompatible: true }), verdict);
  }

  // BLOCK-33 P4 — 查询本会话后台进程（存活状态 + 日志尾部）
  async function processStatus(args = {}, ctx = {}) {
    const sessionKey = backgroundSessionKey(ctx);
    const logTailBytes = clampInteger(
      args.logTailBytes, BACKGROUND_LOG_TAIL_DEFAULT, 128, BACKGROUND_LOG_TAIL_MAX
    );
    const missingMessage = '未找到该后台进程（可能属于其他会话，或应用已重启导致进程表失效）';
    const viewRecord = async (record) => {
      const view = {
        processId: record.id,
        pid: record.pid,
        status: record.status,
        command: record.command,
        cwd: record.cwd,
        shell: record.shell,
        startedAtIso: new Date(record.startedAt).toISOString(),
        durationMs: (record.endedAt || Date.now()) - record.startedAt,
        exitCode: record.exitCode,
        signal: record.signal,
        logPath: record.logRelativePath,
      };
      if (record.spawnError) view.spawnError = record.spawnError;
      if (record.status === 'running') {
        // 兜底核验：进程表在但系统进程已消失（如被外部杀掉/上次运行残留）
        if (!isProcessAlive(record.pid)) {
          record.status = 'orphaned';
          record.endedAt = record.endedAt || Date.now();
          try { backgroundProcesses.set(record.id, record); } catch { /* persist best effort */ }
          view.status = 'orphaned';
          return view;
        }
      }
      try {
        const tail = await readLogTail(record.logPath, logTailBytes);
        view.logTail = tail.text;
        view.logTruncated = tail.truncated;
        view.logSizeBytes = tail.size;
      } catch {
        // 日志文件缺失不阻塞状态查询
      }
      return view;
    };
    if (args.processId != null && String(args.processId).trim() !== '') {
      const record = backgroundProcesses.get(String(args.processId).trim());
      if (!record || record.sessionKey !== sessionKey) {
        return errorResult('not_found', missingMessage);
      }
      return { ok: true, process: await viewRecord(record) };
    }
    const records = [...backgroundProcesses.values()]
      .filter((record) => record.sessionKey === sessionKey)
      .sort((a, b) => a.startedAt - b.startedAt);
    const processes = await Promise.all(records.map(viewRecord));
    return { ok: true, count: processes.length, processes };
  }

  // BLOCK-33 P4 — 停止本会话后台进程：SIGTERM → 宽限 3s → SIGKILL
  async function processStop(args = {}, ctx = {}) {
    if (ctx.accessMode !== 'full') {
      return errorResult('access_mode_read_only', '聊天当前处于只读模式，禁止停止后台进程');
    }
    const processId = String(args.processId || '').trim();
    if (!processId) return errorResult('invalid_arguments', 'processId 不能为空');
    const sessionKey = backgroundSessionKey(ctx);
    const record = backgroundProcesses.get(processId);
    if (!record || record.sessionKey !== sessionKey) {
      return errorResult('not_found', '未找到该后台进程（只能停止本会话启动的进程）');
    }
    if (record.status === 'running' && !isProcessAlive(record.pid)) {
      record.status = 'orphaned';
      record.endedAt = record.endedAt || Date.now();
      try { backgroundProcesses.set(record.id, record); } catch { /* persist best effort */ }
    }
    if (record.status !== 'running') {
      return {
        ok: true,
        processId,
        status: record.status,
        alreadyStopped: true,
        exitCode: record.exitCode,
      };
    }
    record.stoppedByUser = true;
    terminateBackgroundProcess(record);
    return {
      ok: true,
      processId,
      pid: record.pid,
      status: 'stopping',
      stopSignal: 'SIGTERM',
      graceMs: PROCESS_STOP_GRACE_MS,
      note: '已发送 SIGTERM，宽限 3 秒后仍存活将 SIGKILL；用 process_status 查看最终状态',
    };
  }

  return {
    execBackground,
    execBackgroundInner,
    processStatus,
    processStop,
  };
}

module.exports = { createProcessTools };
