// test/ide-tools-path-allowlist.test.mjs
// Path allowlist unit tests - verify resolveAllowlisted / resolveAllowlistedPair
// Reference: G0-IDE-MCP-TOOLS Phase 1 §5 (docs/g0-ide-mcp-tools-plan.md)
//
// Run: node --test test/ide-tools-path-allowlist.test.mjs

import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, resolve } from 'node:path';
import os from 'node:os';
import path from 'node:path';

const __dirname = dirname(fileURLToPath(import.meta.url));
const CORE = resolve(__dirname, '..', 'core', 'petri-server');

const allowlist = await import(
  pathToFileURL(resolve(CORE, 'mcp/ide-tools/path-allowlist.js')).href
);

test('cwd path is allowed', () => {
  const cwd = process.cwd();
  const result = allowlist.resolveAllowlisted('.');
  assert.equal(result.ok, true, `reason: ${result.reason}`);
  assert.equal(result.absolutePath, cwd);
});

test('absolute path within allowlist is allowed', () => {
  const result = allowlist.resolveAllowlisted(os.tmpdir());
  assert.equal(result.ok, true);
});

test('"../" path traversal is rejected', () => {
  const result = allowlist.resolveAllowlisted('../../../etc/passwd');
  assert.equal(result.ok, false);
  assert.match(result.reason, /allowlist|safe|resolve under/);
});

test('null byte path is rejected', () => {
  const result = allowlist.resolveAllowlisted('foo\0bar');
  assert.equal(result.ok, false);
  assert.match(result.reason, /null/);
});

test('empty string is rejected', () => {
  const result = allowlist.resolveAllowlisted('');
  assert.equal(result.ok, false);
});

test('non-string path is rejected', () => {
  const result = allowlist.resolveAllowlisted(null);
  assert.equal(result.ok, false);
});

test('.git segment is deny-listed', () => {
  const result = allowlist.resolveAllowlisted('.git/config');
  assert.equal(result.ok, false);
  assert.match(result.reason, /deny/);
});

test('.ssh segment is deny-listed', () => {
  const result = allowlist.resolveAllowlisted('.ssh/id_rsa');
  assert.equal(result.ok, false);
});

test('resolveAllowlistedPair validates both paths', () => {
  const cwd = process.cwd();
  const oldPath = `${cwd}/a.txt`;
  const newPath = `${cwd}/b.txt`;
  const result = allowlist.resolveAllowlistedPair(oldPath, newPath);
  assert.equal(result.ok, true);
  // BLOCK-104 增量 — 实现在 win32 会归一化为原生分隔符（path.resolve 语义），
  // 断言按平台归一后比较而非假定混合斜杠形态。
  const norm = (p) => path.resolve(p);
  assert.equal(result.oldPath, norm(oldPath));
  assert.equal(result.newPath, norm(newPath));
});

test('resolveAllowlistedPair rejects when one path escapes', () => {
  const result = allowlist.resolveAllowlistedPair('/etc/passwd', '/tmp/x');
  assert.equal(result.ok, false);
  assert.match(result.reason, /oldPath/);
});

test('allowedRoots includes cwd and tmpdir', () => {
  const roots = allowlist.allowedRoots();
  assert.ok(roots.length >= 2);
  assert.ok(roots.some((r) => r === process.cwd()));
  assert.ok(roots.some((r) => r === os.tmpdir()));
});

test('W7-04 symlink escape is rejected (realpath outside allowlist root)', () => {
  // tmpdir 是白名单根；在工作区内建临时目录做「逃逸出去」的目标，
  // 再用 tmpdir 内的 symlink 指向它 —— realpath 会落到 cwd 之外。
  const ws = fs.mkdtempSync(path.join(process.cwd(), 'w7-04-allow-'));
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'petri-w7-04-allow-'));
  fs.writeFileSync(path.join(ws, 'secret.txt'), 'secret');
  try {
    fs.symlinkSync(ws, path.join(root, 'link'), 'junction');
    const result = allowlist.resolveAllowlisted(path.join(root, 'link', 'secret.txt'));
    assert.equal(result.ok, false, 'symlink pointing outside allowlist root must be rejected');
    assert.match(result.reason, /symlink escape|allowlist|safe|resolve under/i);
  } finally {
    fs.rmSync(ws, { recursive: true, force: true });
    fs.rmSync(root, { recursive: true, force: true });
  }
});
