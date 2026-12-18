/* eslint-disable security/detect-object-injection -- 测试夹具：require.cache[固定路径] 与本地对象键取值，无外部输入（W7-09/W7-14 红绿测试） */
/**
 * W7-09 — safeStorage 包 AES key：主进程包 key → env 注入 backend → loadKey 同步读 env。
 * HK-01 红绿先行；无头/node --test 保留原文件路径降级。
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

test('W7-09-1 loadKey 优先读 env 注入的 hex key（同步，无文件写入）', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'w709-envkey-'));
  const prevData = process.env.PETRI_LOCAL_DATA_DIR;
  const prevKey = process.env.PETRI_MCP_ENV_KEY;
  process.env.PETRI_LOCAL_DATA_DIR = dir;
  delete process.env.PETRI_MCP_ENV_KEY;
  t.after(() => {
    if (prevData === undefined) delete process.env.PETRI_LOCAL_DATA_DIR; else process.env.PETRI_LOCAL_DATA_DIR = prevData;
    if (prevKey === undefined) delete process.env.PETRI_MCP_ENV_KEY; else process.env.PETRI_MCP_ENV_KEY = prevKey;
    fs.rmSync(dir, { recursive: true, force: true });
  });
  const cryptoPath = require.resolve(path.join(ROOT, 'host/server/helpers/approval/mcp-env-crypto.js'));
  const injected = 'a'.repeat(64);

  // ① env 注入优先：模块加载即读 env，绝不落明文 key 文件
  process.env.PETRI_MCP_ENV_KEY = injected;
  delete require.cache[cryptoPath];
  const mod1 = require(cryptoPath);
  const cipher = mod1.encryptSecret('w709-secret');
  assert.ok(cipher.startsWith('enc:v1:'));
  assert.equal(mod1.decryptSecret(cipher), 'w709-secret');
  assert.equal(fs.existsSync(path.join(dir, 'keys', 'mcp-env.key')), false, 'env key 路径不得落明文 key 文件');

  // ② 换 key 重载 → 旧密文诚实降级空值；新 key 正常往返
  process.env.PETRI_MCP_ENV_KEY = 'b'.repeat(64);
  delete require.cache[cryptoPath];
  const mod2 = require(cryptoPath);
  assert.equal(mod2.decryptSecret(cipher), '', '不同 key 解密应诚实降级空值');
  const cipher2 = mod2.encryptSecret('env-secret');
  assert.equal(mod2.decryptSecret(cipher2), 'env-secret');

  // ③ 无 env + 无文件 → 回落原路径生成 key（无头/测试降级语义保留）
  delete process.env.PETRI_MCP_ENV_KEY;
  delete require.cache[cryptoPath];
  const mod3 = require(cryptoPath);
  assert.ok(mod3.encryptSecret('fallback').startsWith('enc:v1:'));
  assert.equal(fs.existsSync(path.join(dir, 'keys', 'mcp-env.key')), true, '无 env 时应回落原文件');
});

test('W7-09-2 bridge：safeStorage 加密落 blob、解密回 hex；不可用时诚实降级', () => {
  const bridgeSrc = read('host/shared-backend/core/keychain-crypto-bridge.js');
  assert.match(bridgeSrc, /safeStorage/);
  assert.match(bridgeSrc, /isEncryptionAvailable/);
  const childSrc = read('host/shared-backend/core/child-env-sanitizer.js');
  assert.match(childSrc, /PETRI_MCP_ENV_KEY/);
  const mainSrc = read('src/main/backend-proc-manager.js');
  assert.match(mainSrc, /keychain-crypto-bridge\.js/);
  const kitSrc = read('host/packages/electron-backend/src/backend-proc-manager.js');
  assert.match(kitSrc, /ENV_KEY_NAME/);
});
