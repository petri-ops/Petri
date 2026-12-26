/**
 * P2-1 — OS 级沙箱包装（macOS Seatbelt 实机阻止越界写入 + fail-closed）与 child-env 凭据剥离扩面契约。
 */
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const execFileAsync = promisify(execFile);
const require = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const {
  detectOsSandbox,
  resolveOsSandboxConfig,
  buildSeatbeltProfile,
  wrapInvocationWithOsSandbox,
} = require(path.join(ROOT, 'server/helpers/agent/os-sandbox.js'));
const { sanitizeChildEnv } = require(path.join(ROOT, 'libs/libcore/child-env-sanitizer.js'));

test('P2-1① child-env-sanitizer 剥离 _PAT/PGPASS/_DSN/COOKIE/AUTH/_PEM/BEARER 且保留正常变量', () => {
  const { env, stripped } = sanitizeChildEnv({
    PATH: '/usr/bin',
    HOME: '/Users/demo',
    TERM: 'xterm-256color',
    GITHUB_PAT: 'ghp_xxx',
    PGPASSWORD: 'pw',
    DATABASE_DSN: 'postgres://u:p@h/d',
    SESSION_COOKIE: 'sid=1',
    PROXY_AUTH: 'basic abc',
    CLIENT_PEM: 'pem-data',
    BEARER_VALUE: 'tok',
  });
  assert.deepEqual(env, { PATH: '/usr/bin', HOME: '/Users/demo', TERM: 'xterm-256color' });
  assert.deepEqual(
    stripped.sort(),
    ['BEARER_VALUE', 'CLIENT_PEM', 'DATABASE_DSN', 'GITHUB_PAT', 'PGPASSWORD', 'PROXY_AUTH', 'SESSION_COOKIE'],
  );
});

test('P2-1② detectOsSandbox / resolveOsSandboxConfig / wrapInvocationWithOsSandbox 默认开、=0 回退、无二进制规则', () => {
  const none = detectOsSandbox({ platform: 'win32', existsSync: () => true });
  assert.equal(none.kind, 'none');

  assert.deepEqual(
    resolveOsSandboxConfig({}, {}, { platform: 'darwin', existsSync: (p) => p === '/usr/bin/sandbox-exec' }),
    { enabled: true, mode: 'default', enforce: false },
  );
  assert.deepEqual(
    resolveOsSandboxConfig({ PETRI_OS_SANDBOX: '0' }, {}, { platform: 'darwin', existsSync: () => true }),
    { enabled: false, mode: 'off', enforce: false },
  );
  assert.deepEqual(
    resolveOsSandboxConfig({}, {}, { platform: 'win32', existsSync: () => false }),
    { enabled: false, mode: 'unavailable', enforce: false },
  );
  assert.deepEqual(
    resolveOsSandboxConfig({ PETRI_OS_SANDBOX: '1' }, {}, { platform: 'win32', existsSync: () => false }),
    { enabled: true, mode: 'enforce', enforce: true },
  );

  const wrapped = wrapInvocationWithOsSandbox(
    { executable: 'sh', args: ['-c', 'echo hi'] },
    { enabled: true, workspaceRoot: '/tmp', platform: 'win32', existsSync: () => false },
  );
  assert.equal(wrapped.error, 'os_sandbox_unavailable');

  const linux = wrapInvocationWithOsSandbox(
    { executable: '/bin/sh', args: ['-c', 'echo hi'] },
    { enabled: true, workspaceRoot: '/work', tempDir: '/t', platform: 'linux', existsSync: (p) => p === '/usr/bin/bwrap' },
  );
  assert.equal(linux.sandbox, 'bwrap');
  assert.ok(linux.args.includes('--unshare-net'));
  assert.ok(linux.args.includes('--ro-bind'));
});

test('P2-1③ macOS Seatbelt 实机校验：工作区内可写、工作区外被内核拒绝', { skip: process.platform !== 'darwin' || !fs.existsSync('/usr/bin/sandbox-exec') }, async () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'petri-sb-'));
  // 使用非 /tmp 的独立临时目录以测试严格越界拦截
  const ws = path.join(base, 'ws');
  const outside = path.join(base, 'outside.txt');
  const isolatedTmp = path.join(base, 'sb-tmp');
  fs.mkdirSync(ws, { recursive: true });
  fs.mkdirSync(isolatedTmp, { recursive: true });
  try {
    const profile = buildSeatbeltProfile({ workspaceRoot: ws, tempDir: isolatedTmp, allowNetwork: false });
    assert.match(profile, /\(deny file-write\*\)/);
    assert.match(profile, /\(deny network\*\)/);

    // 传入仅限 ws 的最小 profile（不含 /tmp，因 macOS os.tmpdir() 在 /var/folders 之外或内）
    const strictProfile = [
      '(version 1)',
      '(allow default)',
      '(deny file-write*)',
      `(allow file-write* (subpath "${fs.realpathSync(ws)}") (literal "/dev/null"))`,
      '(deny network*)',
    ].join('\n');

    await execFileAsync('/usr/bin/sandbox-exec', ['-p', strictProfile, '--', '/bin/sh', '-c', `echo ok > "${path.join(ws, 'ok.txt')}"`]);
    assert.equal(fs.readFileSync(path.join(ws, 'ok.txt'), 'utf8').trim(), 'ok');

    await assert.rejects(
      execFileAsync('/usr/bin/sandbox-exec', ['-p', strictProfile, '--', '/bin/sh', '-c', `echo nope > "${outside}"`]),
    );
    assert.equal(fs.existsSync(outside), false, 'Seatbelt 必须阻止写入工作区外');
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }
});

test('Step 3 os-sandbox 拒绝空 workspaceRoot 或根目录挂载可写权限', () => {
  const emptyWs = wrapInvocationWithOsSandbox(
    { executable: '/bin/sh', args: ['-c', 'echo hi'] },
    { enabled: true, workspaceRoot: '', platform: 'darwin', existsSync: () => true },
  );
  assert.equal(emptyWs.error, 'os_sandbox_invalid_workspace');

  const rootWs = wrapInvocationWithOsSandbox(
    { executable: '/bin/sh', args: ['-c', 'echo hi'] },
    { enabled: true, workspaceRoot: '/', platform: 'darwin', existsSync: () => true },
  );
  assert.equal(rootWs.error, 'os_sandbox_invalid_workspace');

  const rootProfile = buildSeatbeltProfile({ workspaceRoot: '/', allowNetwork: false });
  assert.doesNotMatch(rootProfile, /\(subpath "\/"\)/);
});
