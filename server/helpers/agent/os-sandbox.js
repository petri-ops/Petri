'use strict';

/**
 * P2-1: OS-level subprocess sandbox wrapper (macOS Seatbelt / Linux bwrap).
 *
 * Opt-in via PETRI_OS_SANDBOX=1 so existing unrestricted user workflows and
 * prior rulings stay untouched; when enabled, fails closed if no OS sandbox
 * binary is present. Zero new dependencies.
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
  buildSeatbeltProfile,
  wrapInvocationWithOsSandbox,
};
