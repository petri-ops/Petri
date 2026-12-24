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

/** @param {{ workspaceRoot?: string, tempDir?: string, allowNetwork?: boolean }} [opts] */
function buildSeatbeltProfile({ workspaceRoot, tempDir = os.tmpdir(), allowNetwork = false } = {}) {
  const roots = new Set([
    realpathSafe(workspaceRoot),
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
  const workspaceRoot = realpathSafe(opts.workspaceRoot);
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

module.exports = {
  SEATBELT_BIN,
  detectOsSandbox,
  resolveOsSandboxConfig,
  buildSeatbeltProfile,
  wrapInvocationWithOsSandbox,
};
