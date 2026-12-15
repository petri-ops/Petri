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
  // UPG-P0-04 D1：canonical 实现迁至 core/packages/std/atomic-file.js（旧路径保留薄 re-export）
  const atomic = fs.readFileSync(path.join(ROOT, 'core/packages/std/atomic-file.js'), 'utf8');
  const doc = fs.readFileSync(path.join(ROOT, 'docs/block-446-credential-file-encryption-plan.md'), 'utf8');
  assert.match(atomic, /Windows 上无 0600 语义/);
  assert.match(atomic, /W7-12/);
  assert.match(doc, /## 10\. W7-12 诚实边界/);
  assert.match(doc, /stat\.mode.*666/);
  assert.match(doc, /BitLocker/);
});

test('W7-09：safeStorage 主进程托管 + env 注入已落地；at-rest 边界如实登记', () => {
  const crypto = fs.readFileSync(path.join(ROOT, 'core/petri-server/helpers/approval/mcp-env-crypto.js'), 'utf8');
  const bridge = fs.readFileSync(path.join(ROOT, 'core/shared-backend/keychain-crypto-bridge.js'), 'utf8');
  const doc = fs.readFileSync(path.join(ROOT, 'docs/block-446-credential-file-encryption-plan.md'), 'utf8');
  assert.match(crypto, /PETRI_MCP_ENV_KEY/);
  assert.match(bridge, /safeStorage\.isEncryptionAvailable/);
  assert.match(bridge, /encryptString/);
  // at-rest 保护的真实边界必须写明，不得夸大为「backend 完全不接触明文」
  assert.match(doc, /## 11\. W7-09 实现/);
  assert.match(doc, /恶意|at-rest/);
  assert.match(doc, /PETRI_MCP_ENV_KEY/);
});
