/**
 * W5-07 — 致命异常条目同步落盘（repair-roadmap-2026-12-07 §W5-07 · HK-01）。
 *
 * 缺陷（2026-12-06 审查实测）：uncaughtException 处理器发起**异步** appendFile 之后
 * 立即 process.exit(1)——事件循环已停，写回调永不执行 → 条目从不落盘（实测 0/6）。
 *
 * 契约：installProcessErrorHandlers 的 uncaughtException 路径**同步**写 error-log，
 * 再 exit(1)。真进程回归：子进程装处理器 → 抛错 → exit 1 → 父进程断言文件在册。
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

test('W5-07：uncaughtException 条目同步落盘后 exit 1（真进程回归）', () => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'w5-07-errlog-'));
  const logFile = path.join(dataDir, 'petri-errors.log');
  const childScript = [
    `process.env.PETRI_ERROR_LOG_FILE = ${JSON.stringify(logFile)};`,
    `const { installProcessErrorHandlers } = require(${JSON.stringify(path.join(ROOT, 'host/shared-backend/core/error-log.js'))});`,
    'installProcessErrorHandlers({ exitOnFatal: true });',
    `console.error('setup-done');`,
    'setImmediate(() => { throw new Error("w5-07-fatal-probe"); });',
    'setInterval(() => {}, 1000);',
  ].join('\n');
  const scriptPath = path.join(dataDir, 'child.cjs');
  fs.writeFileSync(scriptPath, childScript);
  try {
    const r = spawnSync(process.execPath, [scriptPath], { encoding: 'utf8', timeout: 30000 });
    assert.equal(r.status, 1, `致命异常应 exit 1（实读 status=${r.status} stderr=${String(r.stderr).slice(0, 200)}）`);
    const content = fs.existsSync(logFile) ? fs.readFileSync(logFile, 'utf8') : '';
    assert.ok(
      content.includes('w5-07-fatal-probe') && content.includes('"source":"uncaughtException"'),
      `致命条目必须已同步落盘（实读 ${content.length ? content.slice(0, 300) : '（文件缺席）'}）`,
    );
  } finally {
    try { fs.rmSync(dataDir, { recursive: true, force: true }); } catch { /* Windows 句柄延迟释放 */ }
  }
});
