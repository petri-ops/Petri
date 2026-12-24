'use strict';

// HOST-REFACTOR-F3 — 前台命令执行（同步 + yield 中间档）实现，
// 自 workspace-tools.js 原样外迁，零行为变化。平台判断由调用方注入。

const crypto = require('crypto');
const fsp = require('fs/promises');
const path = require('path');
const { spawn } = require('child_process');
const {
  MAX_COMMAND_OUTPUT_BYTES,
  DEFAULT_COMMAND_TIMEOUT_MS,
  MAX_COMMAND_TIMEOUT_MS,
  DEFAULT_YIELD_MS,
  MIN_YIELD_MS,
  MAX_YIELD_MS,
  DEFAULT_MAX_OUTPUT_TOKENS,
  MAX_OUTPUT_TOKENS_CAP,
} = require('./constants');
const {
  backgroundProcesses,
  BACKGROUND_LOG_DIR,
  BACKGROUND_MAX_RUNNING_PER_SESSION,
  backgroundSessionKey,
  clampInteger,
  errorResult,
  resolveWorkspaceTarget,
  spawnCommand,
  childProcessEnv,
  commandVerdict,
  withRiskVisibility,
  pruneBackgroundRecords,
} = require('../../helpers/agent/workspace-tools-internals');
// POST-S7 H1/B-04——执行边界消费一次性准入凭据（纯决策，不做 IO）。
const { consumeExecutionAdmission } = require('../../domain/execution-admission');
const { wrapInvocationWithOsSandbox, resolveOsSandboxConfig, attachOsSandboxHint } = require('../../helpers/agent/os-sandbox');

function createCommandTools({
  withWorkspace,
  platform,
  shellInvocation,
  attachCommandNotFoundHint,
  attachShellSemanticsHint,
  applyOutputTokenBudget,
}) {
  async function executeCommand(args = {}, ctx = {}, handlerOptions = {}) {
    // BLOCK-56 P2 — workspace-write 中间档放行前台命令（黑名单 + cwd 限项目根维持）
    if (ctx.accessMode !== 'full' && ctx.accessMode !== 'workspace-write') {
      return errorResult('access_mode_read_only', '聊天当前处于只读模式，禁止执行命令');
    }
    // POST-S7 H1/B-04；2026-12-23 用户裁决翻为默认 enforce（PETRI_EXEC_ADMISSION=0 可回退 observe）。
    const admission = consumeExecutionAdmission(handlerOptions);
    if (!admission.ok) {
      return errorResult(
        'execution_admission_denied',
        `执行准入拒绝：${admission.reason}（PETRI_EXEC_ADMISSION=0 可回退 observe）`,
        { executionAdmission: { mode: admission.mode, reason: admission.reason } }
      );
    }
    const result = await executeCommandInner(args, ctx, handlerOptions);
    if (result && typeof result === 'object') {
      result.executionAdmission = { mode: admission.mode, reason: admission.reason };
    }
    return result;
  }

  async function executeCommandInner(args = {}, ctx = {}, handlerOptions = {}) {
    const rawCommand = String(args.command || '').trim();
    const verdict = commandVerdict(rawCommand, { execToken: handlerOptions && handlerOptions.execToken });
    if (!verdict.ok) return errorResult('command_blocked', verdict.reason);
    // BLOCK-360 — 令牌命中时只执行剥离后的命令（令牌文本不进 shell）
    const command = verdict.stripped || rawCommand;
    if (verdict.stripped) args = { ...args, command };
    // BLOCK-54 P1 — yield 中间档分流：显式传 yield_ms（>0）才启用；不传 = 既有同步语义
    if (args.yield_ms != null && Number(args.yield_ms) > 0) {
      const yieldMs = clampInteger(args.yield_ms, DEFAULT_YIELD_MS, MIN_YIELD_MS, MAX_YIELD_MS);
      const maxOutputTokens = clampInteger(
        args.max_output_tokens,
        DEFAULT_MAX_OUTPUT_TOKENS,
        100,
        MAX_OUTPUT_TOKENS_CAP
      );
      return withRiskVisibility(await executeCommandWithYield(args, ctx, yieldMs, maxOutputTokens), verdict);
    }
    const shellPreference = String(args.shell || 'auto').toLowerCase();
    return withRiskVisibility(await withWorkspace(ctx, async ({ root }) => {
      // BLOCK-33 P2 — cwd 参数：相对工作区根，过沙箱校验（逃逸/符号链接拒绝）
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
      const rawInvocation = shellInvocation(command, shellPreference);
      if (rawInvocation.error) return errorResult('invalid_arguments', rawInvocation.error);
      const sandboxCfg = resolveOsSandboxConfig(process.env, ctx);
      const invocation = wrapInvocationWithOsSandbox(rawInvocation, {
        enabled: sandboxCfg.enabled,
        workspaceRoot: root,
        allowNetwork: process.env.PETRI_OS_SANDBOX_ALLOW_NETWORK === '1',
      });
      if (invocation.error) return errorResult(invocation.error, invocation.message || invocation.error);
      const startedAt = Date.now();
      const envWhitelist = ctx.execEnvWhitelist === true;
      const spawnResult = await spawnCommand(invocation, {
        cwd: cwdRoot,
        timeout: clampInteger(args.timeoutMs, DEFAULT_COMMAND_TIMEOUT_MS, 100, MAX_COMMAND_TIMEOUT_MS),
        maxBuffer: MAX_COMMAND_OUTPUT_BYTES,
        onOutput: handlerOptions && typeof handlerOptions.onOutput === 'function'
          ? handlerOptions.onOutput
          : null,
        env: childProcessEnv(process.env, { whitelist: envWhitelist }),
        signal: ctx.toolCancelSignal || null,
      });
      const durationMs = Date.now() - startedAt;
      if (spawnResult.cancelled) {
        return {
          ok: false,
          error: 'tool_cancelled',
          message: '命令已取消',
          command,
          cwd: cwdLabel,
          shell: invocation.executable,
          exitCode: null,
          signal: spawnResult.signal,
          timedOut: false,
          cancelled: true,
          durationMs,
          stdout: spawnResult.stdout.slice(0, MAX_COMMAND_OUTPUT_BYTES),
          stderr: spawnResult.stderr.slice(0, MAX_COMMAND_OUTPUT_BYTES),
          truncated: spawnResult.truncated,
        };
      }
      if (spawnResult.ok) {
        return {
          ok: true,
          command,
          cwd: cwdLabel,
          shell: invocation.executable,
          exitCode: 0,
          signal: null,
          timedOut: false,
          durationMs,
          stdout: spawnResult.stdout.slice(0, MAX_COMMAND_OUTPUT_BYTES),
          stderr: spawnResult.stderr.slice(0, MAX_COMMAND_OUTPUT_BYTES),
          truncated: spawnResult.truncated,
        };
      }
      let failed = {
        ok: false,
        ...(spawnResult.timedOut ? { error: 'timeout', message: `命令超时（${clampInteger(args.timeoutMs, DEFAULT_COMMAND_TIMEOUT_MS, 100, MAX_COMMAND_TIMEOUT_MS)}ms）` } : {}),
        command,
        cwd: cwdLabel,
        shell: invocation.executable,
        exitCode: Number.isInteger(spawnResult.code) ? spawnResult.code : 1,
        signal: spawnResult.signal,
        timedOut: spawnResult.timedOut,
        durationMs,
        stdout: spawnResult.stdout.slice(0, MAX_COMMAND_OUTPUT_BYTES),
        stderr: spawnResult.stderr.slice(0, MAX_COMMAND_OUTPUT_BYTES),
        truncated: spawnResult.truncated,
      };
      if (spawnResult.errorMessage) failed.errorMessage = spawnResult.errorMessage;
      failed = await attachCommandNotFoundHint(failed, `${spawnResult.errorMessage || ''}\n${spawnResult.stderr || ''}`, cwdRoot);
      attachShellSemanticsHint(failed);
      attachOsSandboxHint(failed, invocation);
      return failed;
    }, { requireCompatible: true }), verdict);
  }

  // BLOCK-54 P1 — workspace_exec yield 中间档：命令启动后等到产出或 yield_ms 超时。
  // 完成路径返回与同步 workspace_exec 相同形状（另加 token 预算截断标记）；
  // 超时路径把仍存活的子进程按 exec_background 同款 record 挂入 backgroundProcesses
  // （process_status 轮询日志尾部 / process_stop 停止），返回 { yielded: true, processId }。
  async function executeCommandWithYield(args, ctx, yieldMs, maxOutputTokens) {
    const command = String(args.command || '').trim();
    const shellPreference = String(args.shell || 'auto').toLowerCase();
    return withWorkspace(ctx, async ({ root }) => {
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
      const rawInvocation = shellInvocation(command, shellPreference);
      if (rawInvocation.error) return errorResult('invalid_arguments', rawInvocation.error);
      const sandboxCfg = resolveOsSandboxConfig(process.env, ctx);
      const invocation = wrapInvocationWithOsSandbox(rawInvocation, {
        enabled: sandboxCfg.enabled,
        workspaceRoot: root,
        allowNetwork: process.env.PETRI_OS_SANDBOX_ALLOW_NETWORK === '1',
      });
      if (invocation.error) return errorResult(invocation.error, invocation.message || invocation.error);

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
          detached: platform !== 'win32',
          stdio: ['ignore', 'pipe', 'pipe'],
          windowsHide: true,
        });
      } catch (error) {
        await logFd.close().catch(() => {});
        return errorResult('invalid_arguments', (error && error.message) || '命令启动失败');
      }

      const startedAt = Date.now();
      const stdoutChunks = [];
      const stderrChunks = [];
      let collected = 0;
      const appendLog = (chunk) => {
        logFd.write(chunk).catch(() => {});
      };
      child.stdout.on('data', (chunk) => {
        appendLog(chunk);
        if (collected < MAX_COMMAND_OUTPUT_BYTES) {
          stdoutChunks.push(chunk);
          collected += chunk.length;
        }
      });
      child.stderr.on('data', (chunk) => {
        appendLog(chunk);
        if (collected < MAX_COMMAND_OUTPUT_BYTES) {
          stderrChunks.push(chunk);
          collected += chunk.length;
        }
      });

      const cancelSignal = ctx.toolCancelSignal || null;
      let abortListener = null;
      const outcome = await new Promise((resolve) => {
        let settled = false;
        child.on('close', (code, signal) => {
          if (!settled) {
            settled = true;
            resolve({ exited: true, code, signal });
          }
        });
        child.on('error', (error) => {
          if (!settled) {
            settled = true;
            resolve({ exited: true, code: 1, signal: null, spawnError: (error && error.message) || '进程异常' });
          }
        });
        abortListener = () => {
          if (settled) return;
          settled = true;
          try {
            if (platform !== 'win32' && Number.isInteger(child.pid) && child.pid > 0) process.kill(-child.pid, 'SIGTERM');
            else child.kill('SIGTERM');
          } catch { try { child.kill('SIGTERM'); } catch { /* already gone */ } }
          resolve({ exited: true, cancelled: true, code: null, signal: 'SIGTERM' });
        };
        if (cancelSignal) {
          if (cancelSignal.aborted) abortListener();
          else cancelSignal.addEventListener('abort', abortListener, { once: true });
        }
        setTimeout(() => {
          if (!settled) {
            settled = true;
            resolve({ exited: false });
          }
        }, yieldMs);
      });
      if (cancelSignal && abortListener) cancelSignal.removeEventListener('abort', abortListener);

      if (outcome.cancelled) {
        logFd.close().catch(() => {});
        return {
          ok: false,
          error: 'tool_cancelled',
          message: '命令已取消',
          command,
          cwd: cwdLabel,
          shell: invocation.executable,
          exitCode: null,
          signal: 'SIGTERM',
          timedOut: false,
          cancelled: true,
          durationMs: Date.now() - startedAt,
        };
      }

      if (outcome.exited) {
        // 完成路径：等数据 flush 后关日志，Buffer 返回（形状对齐同步路径）
        await new Promise((resolve) => setTimeout(resolve, 50));
        logFd.close().catch(() => {});
        const stdoutRaw = Buffer.concat(stdoutChunks).toString('utf-8');
        const stderrRaw = Buffer.concat(stderrChunks).toString('utf-8');
        const durationMs = Date.now() - startedAt;
        const stdoutBudgeted = applyOutputTokenBudget(stdoutRaw, maxOutputTokens);
        const stderrBudgeted = applyOutputTokenBudget(stderrRaw, maxOutputTokens);
        const result = {
          ok: !outcome.spawnError && outcome.code === 0,
          command,
          cwd: cwdLabel,
          shell: invocation.executable,
          exitCode: Number.isInteger(outcome.code) ? outcome.code : 1,
          signal: outcome.signal || null,
          timedOut: false,
          durationMs,
          stdout: stdoutBudgeted.text,
          stderr: outcome.spawnError ? `${stderrRaw}${stderrRaw ? '\n' : ''}${outcome.spawnError}` : stderrBudgeted.text,
          truncated: collected >= MAX_COMMAND_OUTPUT_BYTES,
        };
        if (stdoutBudgeted.truncated || stderrBudgeted.truncated) {
          result.outputTruncatedByTokenBudget = true;
          result.note = `输出超出 max_output_tokens=${maxOutputTokens} 预算，已按 token 预算截断（完整输出可改用 exec_background 落日志后 workspace_read）`;
        }
        if (!result.ok) {
          await attachCommandNotFoundHint(result, `${outcome.spawnError || ''}\n${stderrRaw || ''}`, cwdRoot);
          attachShellSemanticsHint(result);
          attachOsSandboxHint(result, invocation);
        }
        return result;
      }

      // 超时路径：按 exec_background 同款 record 挂入进程表（日志 fd 保持打开，
      // onData 持续落盘；process_status 读日志尾部 / process_stop 走既有信号链）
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
        viaYield: true,
        yieldMs,
        logPath,
        logRelativePath,
        startedAt,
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
        logFd.close().catch(() => {});
      });
      child.on('error', (error) => {
        record.status = 'failed';
        record.spawnError = (error && error.message) || '进程异常退出';
        record.endedAt = Date.now();
      });
      child.unref();
      backgroundProcesses.set(processId, record);
      pruneBackgroundRecords();
      return {
        ok: true,
        yielded: true,
        processId,
        pid: record.pid,
        command,
        cwd: cwdLabel,
        shell: invocation.executable,
        yieldMs,
        logPath: logRelativePath,
        stdoutPreview: applyOutputTokenBudget(Buffer.concat(stdoutChunks).toString('utf-8'), maxOutputTokens).text,
        note: `${yieldMs}ms 内未完成：已转入后台进程表（输出持续写入日志）。process_status 轮询收尾，process_stop 停止。`,
      };
    }, { requireCompatible: true });
  }

  return {
    executeCommand,
    executeCommandInner,
  };
}

module.exports = { createCommandTools };
