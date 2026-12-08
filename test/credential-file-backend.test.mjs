/**
 * owner msg_01cdf649141d 终裁：凭据后端统一 file（面板读写与插件自调用同链）。
 * HK-01：默认 backend=file、不依赖 macOS keychain、ai-credentials 0600 仓库外。
 */
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const store = fs.readFileSync(path.join(ROOT, 'core/petri-server/helpers/credential-store.js'), 'utf8');

test('HK-01-1：credential-store 默认 file（不再按 darwin 自动 keychain）', () => {
  const at = store.indexOf('const backend =');
  const block = store.slice(at, at + 220);
  assert.match(block, /\|\|\s*'file'/);
  assert.doesNotMatch(block, /platform === 'darwin' \? 'keychain'/);
});

test('HK-01-2：env PETRI_CREDENTIAL_BACKEND 仍可显式覆盖（运维逃生口）', () => {
  assert.match(store, /process\.env\.PETRI_CREDENTIAL_BACKEND/);
});

test('HK-01-3：file backend 写 ai-credentials.json 0600', () => {
  assert.match(store, /mode:\s*0o600/);
  assert.match(store, /ai-credentials\.json/);
});

test('W7-12：Windows 0600 限额必须如实指向文档（不得称文件权限保护）', () => {
  const atomic = fs.readFileSync(path.join(ROOT, 'core/shared-backend/atomic-file.js'), 'utf8');
  const doc = fs.readFileSync(path.join(ROOT, 'docs/block-446-credential-file-encryption-plan.md'), 'utf8');
  assert.match(atomic, /Windows 上无 0600 语义/);
  assert.match(atomic, /W7-12/);
  assert.match(doc, /## 10\. W7-12 诚实边界/);
  assert.match(doc, /stat\.mode.*666/);
  assert.match(doc, /BitLocker/);
});

test('W7-09：safeStorage 不得被误称已接入；同根限制如实登记', () => {
  const crypto = fs.readFileSync(path.join(ROOT, 'core/petri-server/helpers/mcp-env-crypto.js'), 'utf8');
  const doc = fs.readFileSync(path.join(ROOT, 'docs/block-446-credential-file-encryption-plan.md'), 'utf8');
  assert.match(crypto, /无 Electron API/);
  assert.doesNotMatch(crypto, /safeStorage\s*\(/);
  assert.match(doc, /## 11\. W7-09 诚实边界/);
  assert.match(doc, /ELECTRON_RUN_AS_NODE=1/);
  assert.match(doc, /mcp-oauth\.json/);
});
