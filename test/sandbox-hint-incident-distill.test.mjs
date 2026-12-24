/**
 * 沙箱拒绝提示、incident 真实错误保留与 lesson-distiller 规则精准化契约。
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require_ = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const Database = require_(path.join(ROOT, 'server/node_modules/better-sqlite3'));
const tmpDbDir = fs.mkdtempSync(path.join(os.tmpdir(), 'petri-shid-db-'));
const dbPath = path.join(tmpDbDir, 'petri.db');
const boot = new Database(dbPath);
for (const file of fs.readdirSync(path.join(ROOT, 'src/migrations')).filter((f) => f.endsWith('.sql')).sort()) {
  boot.exec(fs.readFileSync(path.join(ROOT, 'src/migrations', file), 'utf8'));
}
boot.close();
process.env.PETRI_DB_PATH = dbPath;
process.env.PETRI_LOCAL_DATA_DIR = tmpDbDir;
process.on('exit', () => { try { fs.rmSync(tmpDbDir, { recursive: true, force: true }); } catch {} });

const { attachOsSandboxHint } = require_(path.join(ROOT, 'server/helpers/agent/os-sandbox.js'));
const { extractIncidentDetail } = require_(path.join(ROOT, 'server/agent-tools/tool-execution.js'));
const { distillLessons } = require_(path.join(ROOT, 'server/domain/lesson-distiller.js'));

test('attachOsSandboxHint 仅在沙箱下命中权限/断网报错时附加可操作提示', () => {
  const denied = { ok: false, exitCode: 1, stderr: 'zsh:1: operation not permitted: /Users/x/out.txt' };
  attachOsSandboxHint(denied, { sandbox: 'seatbelt' });
  assert.match(denied.osSandboxHint || '', /OS 沙箱.*seatbelt/);
  assert.match(denied.osSandboxHint || '', /PETRI_OS_SANDBOX_ALLOW_NETWORK=1/);
  assert.match(denied.osSandboxHint || '', /PETRI_OS_SANDBOX=0/);
  assert.match(denied.note || '', /PETRI_OS_SANDBOX=0/);

  const netBlocked = { ok: false, exitCode: 7, stdout: "curl: (7) Failed to connect to 127.0.0.1 port 7897: Couldn't connect to server", stderr: '' };
  attachOsSandboxHint(netBlocked, { sandbox: 'bwrap' });
  assert.match(netBlocked.osSandboxHint || '', /bwrap/);

  const syntaxErr = { ok: false, exitCode: 2, stderr: 'SyntaxError: unexpected token' };
  attachOsSandboxHint(syntaxErr, { sandbox: 'seatbelt' });
  assert.equal(syntaxErr.osSandboxHint, undefined);

  const unsandboxed = { ok: false, exitCode: 1, stderr: 'operation not permitted' };
  attachOsSandboxHint(unsandboxed, {});
  assert.equal(unsandboxed.osSandboxHint, undefined);
});

test('extractIncidentDetail 从 handler_error 中保留底层真实错误码与摘要', () => {
  const sb = extractIncidentDetail(
    { terminationReason: 'handler_error', status: 'error' },
    { osSandboxHint: 'sandbox blocked', stderr: 'zsh:1: operation not permitted: /tmp/x' },
  );
  assert.equal(sb.errorCode, 'os_sandbox_denied');
  assert.match(sb.message, /operation not permitted/);

  const nf = extractIncidentDetail(
    { terminationReason: 'handler_error', status: 'error' },
    { commandNotFoundHint: { query: 'foo' }, stderr: 'foo: command not found' },
  );
  assert.equal(nf.errorCode, 'command_not_found');

  const sha = extractIncidentDetail(
    { terminationReason: 'overwrite_requires_sha256', status: 'error' },
    { error: 'overwrite_requires_sha256', message: '覆写必须传 expectedSha256' },
  );
  assert.equal(sha.errorCode, 'overwrite_requires_sha256');
  assert.match(sha.message, /expectedSha256/);

  const timedOut = extractIncidentDetail(
    { terminationReason: 'handler_error', status: 'error' },
    { timedOut: true, message: '命令超时（1000ms）' },
  );
  assert.equal(timedOut.errorCode, 'timeout');
});

test('distillLessons 对 sha256 / 沙箱 / 缺命令 / 超时给出差异化可执行动作', () => {
  const mk = (fp, errorCode, conv) => ({
    fingerprint: fp,
    source: 'tool_failure',
    error_code: errorCode,
    normalized: errorCode,
    conversation_id: conv,
    created_at: '2026-12-24T00:00:00.000Z',
  });
  const incidents = [
    mk('fp_sha', 'overwrite_requires_sha256', 'c1'),
    mk('fp_sha', 'overwrite_requires_sha256', 'c2'),
    mk('fp_sha', 'overwrite_requires_sha256', 'c3'),
    mk('fp_sb', 'os_sandbox_denied', 'c1'),
    mk('fp_sb', 'os_sandbox_denied', 'c2'),
    mk('fp_nf', 'command_not_found', 'c1'),
    mk('fp_nf', 'command_not_found', 'c2'),
    mk('fp_nf', 'command_not_found', 'c3'),
    mk('fp_to', 'timeout', 'c1'),
    mk('fp_to', 'timeout', 'c2'),
    mk('fp_to', 'timeout', 'c3'),
  ];
  const byFp = new Map(distillLessons(incidents).map((l) => [l.sourceFingerprint, l]));

  assert.equal(byFp.get('fp_sha').faultFamily, 'stale_file_sha256');
  assert.equal(byFp.get('fp_sha').scope, 'auto');
  assert.equal(byFp.get('fp_sha').status, 'active');
  assert.match(byFp.get('fp_sha').action, /expectedSha256/);

  assert.equal(byFp.get('fp_sb').faultFamily, 'os_sandbox_boundary');
  assert.equal(byFp.get('fp_sb').scope, 'ack');
  assert.equal(byFp.get('fp_sb').status, 'needs_human');
  assert.match(byFp.get('fp_sb').action, /PETRI_OS_SANDBOX_ALLOW_NETWORK=1/);

  assert.equal(byFp.get('fp_nf').faultFamily, 'missing_binary');
  assert.match(byFp.get('fp_nf').action, /commandNotFoundHint/);

  assert.equal(byFp.get('fp_to').faultFamily, 'transient_timeout');
  assert.match(byFp.get('fp_to').action, /yield_ms/);
});
