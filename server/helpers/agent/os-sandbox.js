'use strict';

/**
 * P2-1: OS-level subprocess sandbox wrapper (macOS Seatbelt / Linux bwrap).
 *
 * 2026-12-23 用户裁决（「行」）：macOS Seatbelt / Linux bwrap 默认开启；
 * 显式设 PETRI_OS_SANDBOX=0/off/false 可回退关闭。Windows 或缺 bwrap 的
 * Linux 在未显式开启时优雅降级不阻断；显式 PETRI_OS_SANDBOX=1 时 fail-closed。
 * Zero new dependencies.
 */

const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const SEATBELT_BIN = '/usr/bin/sandbox-exec';
const BWRAP_CANDIDATES = ['/usr/bin/bwrap', '/bin/bwrap'];

function escapeSbplString(value) {
  return String(value || '').replace(/\\/g, '\\\\').replace(/"/g, '\\"');
}

function realpathSafe(target) {
  try {
    return fs.realpathSync(target);
  } catch {
    return path.resolve(String(target || ''));
  }
}

function detectOsSandbox({ platform = process.platform, existsSync = fs.existsSync } = {}) {
  if (platform === 'darwin' && existsSync(SEATBELT_BIN)) {
    return { kind: 'seatbelt', binary: SEATBELT_BIN };
  }
  if (platform === 'linux') {
    for (const candidate of BWRAP_CANDIDATES) {
      if (existsSync(candidate)) return { kind: 'bwrap', binary: candidate };
    }
  }
  return { kind: 'none', binary: null };
}

function isUnsafeFilesystemRoot(target) {
  const s = String(target || '').trim();
  if (!s || s === '/' || s === '\\') return true;
  if (/^[A-Za-z]:[\\/]?$/.test(s)) return true;
  return false;
}

/** @param {{ workspaceRoot?: string, tempDir?: string, allowNetwork?: boolean }} [opts] */
function buildSeatbeltProfile({ workspaceRoot, tempDir = os.tmpdir(), allowNetwork = false } = {}) {
  const resolvedWs = workspaceRoot ? realpathSafe(workspaceRoot) : '';
  const roots = new Set([
    ...(!isUnsafeFilesystemRoot(resolvedWs) ? [resolvedWs] : []),
    realpathSafe(tempDir),
    realpathSafe('/tmp'),
    '/private/tmp',
    '/dev/null',
  ]);
  const writeRules = [];
  for (const r of roots) {
    if (!r) continue;
    if (r === '/dev/null') writeRules.push(`(literal "${escapeSbplString(r)}")`);
    else writeRules.push(`(subpath "${escapeSbplString(r)}")`);
  }
  const rules = [
    '(version 1)',
    '(allow default)',
    '(deny file-write*)',
    `(allow file-write* ${writeRules.join(' ')})`,
  ];
  if (!allowNetwork) {
    rules.push('(deny network*)');
  }
  return rules.join('\n');
}

/** @param {NodeJS.ProcessEnv} [env] @param {{ osSandbox?: boolean }} [ctx] @param {{ platform?: NodeJS.Platform, existsSync?: typeof fs.existsSync }} [opts] */
function resolveOsSandboxConfig(env = process.env, ctx = {}, opts = {}) {
  const raw = env && typeof env.PETRI_OS_SANDBOX === 'string'
    ? env.PETRI_OS_SANDBOX.trim().toLowerCase()
    : '';
  if (raw === '0' || raw === 'off' || raw === 'false') {
    return { enabled: false, mode: 'off', enforce: false };
  }
  if (raw === '1' || raw === 'on' || raw === 'true' || raw === 'enforce' || (ctx && ctx.osSandbox === true)) {
    return { enabled: true, mode: 'enforce', enforce: true };
  }
  const backend = detectOsSandbox(opts);
  if (backend.kind !== 'none' && backend.binary) {
    return { enabled: true, mode: 'default', enforce: false };
  }
  return { enabled: false, mode: 'unavailable', enforce: false };
}

function wrapInvocationWithOsSandbox(invocation, opts = {}) {
  if (!opts.enabled) return invocation;
  const backend = detectOsSandbox({ platform: opts.platform, existsSync: opts.existsSync });
  if (backend.kind === 'none' || !backend.binary) {
    return { error: 'os_sandbox_unavailable', message: 'PETRI_OS_SANDBOX=1 但当前平台无可用 OS 沙箱二进制（sandbox-exec/bwrap）' };
  }
  const rawWs = typeof opts.workspaceRoot === 'string' ? opts.workspaceRoot.trim() : '';
  const workspaceRoot = rawWs ? realpathSafe(rawWs) : '';
  if (isUnsafeFilesystemRoot(workspaceRoot)) {
    return { error: 'os_sandbox_invalid_workspace', message: 'OS 沙箱拒绝在空路径或文件系统根目录挂载可写权限' };
  }
  const tempDir = realpathSafe(opts.tempDir || os.tmpdir());
  if (backend.kind === 'seatbelt') {
    const profile = buildSeatbeltProfile({
      workspaceRoot,
      tempDir,
      allowNetwork: opts.allowNetwork === true,
    });
    return {
      ...invocation,
      executable: backend.binary,
      args: ['-p', profile, '--', invocation.executable, ...(invocation.args || [])],
      sandbox: 'seatbelt',
    };
  }
  // Linux bubblewrap
  const bwrapArgs = [
    '--ro-bind', '/', '/',
    '--dev', '/dev',
    '--proc', '/proc',
    '--bind', tempDir, tempDir,
    '--bind', workspaceRoot, workspaceRoot,
    ...(opts.allowNetwork === true ? [] : ['--unshare-net']),
    '--die-with-parent',
    '--',
    invocation.executable,
    ...(invocation.args || []),
  ];
  return {
    ...invocation,
    executable: backend.binary,
    args: bwrapArgs,
    sandbox: 'bwrap',
  };
}

const OS_SANDBOX_DENY_RE = /operation not permitted|read-only file system|couldn'?t connect|network is unreachable|permission denied|\beperm\b|\benetunreach\b|\beacces\b/i;

/**
 * 沙箱下命令失败且输出命中权限/断网特征时，附加可操作提示（additive，不改 exitCode）。
 * @param {object} result
 * @param {{ sandbox?: string }} [invocation]
 */
function attachOsSandboxHint(result, invocation) {
  if (!result || typeof result !== 'object' || result.ok === true) return result;
  const kind = invocation && (invocation.sandbox === 'seatbelt' || invocation.sandbox === 'bwrap')
    ? invocation.sandbox
    : null;
  if (!kind) return result;
  const text = `${result.errorMessage || ''}\n${result.stderr || ''}\n${result.stdout || ''}`;
  if (!OS_SANDBOX_DENY_RE.test(text)) return result;
  const hint = `当前命令运行在默认 OS 沙箱（${kind}）内：工作区外写盘与联网默认受限。请改写工作区内路径；确需联网设 PETRI_OS_SANDBOX_ALLOW_NETWORK=1，确需关闭沙箱设 PETRI_OS_SANDBOX=0。`;
  result.osSandboxHint = hint;
  result.note = result.note ? `${result.note}；${hint}` : hint;
  return result;
}

module.exports = {
  SEATBELT_BIN,
  detectOsSandbox,
  resolveOsSandboxConfig,
  buildSeatbeltProfile,
  wrapInvocationWithOsSandbox,
  attachOsSandboxHint,
};
