'use strict';

/**
 * keychain-crypto-bridge.js — W7-09：Electron 主进程用 safeStorage 托管 AES key。
 *
 * 主进程在 spawn backend 前调用 loadOrCreateWrappedKeyHex()：
 *  1. 从 <dataDir>/keys/mcp-env.key 读原始 hex（首次则生成，mode 0600）；
 *  2. safeStorage.isEncryptionAvailable() 为 true → encryptString(hex) 落
 *     mcp-env.key.blob（OS 凭据保护：DPAPI/Keychain/libsecret），返回原始 hex
 *     供 env 注入 backend（backend loadKey 同步读 PETRI_MCP_ENV_KEY，零明文盘）；
 *  3. 不可用（headless / 无密钥环）→ 诚实降级：仅保留原始 key 文件，返回 null，
 *     backend 走既有文件降级路径（不伪造 safeStorage 保护）。
 *
 * 边界：backend 拿到的是进程内 env 明文（运行时必需，与 PETRI_LOCAL_REQUEST_TOKEN
 * 同款）；W7-03 sanitizer 已把该 env 名列为精确拒，R/Python/PTY 子进程不继承。
 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ENV_KEY_NAME = 'PETRI_MCP_ENV_KEY';

function dataDir() {
  return process.env.PETRI_LOCAL_DATA_DIR
    || path.join(require('os').homedir(), 'Documents', 'Petri-Local');
}

function keyPaths() {
  const dir = path.join(dataDir(), 'keys');
  return { dir, raw: path.join(dir, 'mcp-env.key'), blob: path.join(dir, 'mcp-env.key.blob') };
}

function readOrCreateRawHex() {
  const { dir, raw } = keyPaths();
  try {
    const hex = fs.readFileSync(raw, 'utf8').trim();
    if (/^[0-9a-f]{64}$/i.test(hex) && Buffer.from(hex, 'hex').length === 32) return hex;
  } catch { /* 首次使用 */ }
  const hex = crypto.randomBytes(32).toString('hex');
  fs.mkdirSync(dir, { recursive: true });
  try { fs.writeFileSync(raw, hex + '\n', { mode: 0o600 }); } catch { /* 只读目录：进程内临时 key */ }
  return hex;
}

function getSafeStorage() {
  try {
    const electron = require('electron');
    const ss = electron && electron.safeStorage;
    return ss && typeof ss.isEncryptionAvailable === 'function' ? ss : null;
  } catch {
    return null; // 纯 Node / node --test：无 Electron API
  }
}

/** 返回注入 backend 的 hex key；safeStorage 不可用时返回 null（诚实降级）。 */
function loadOrCreateWrappedKeyHex() {
  const hex = readOrCreateRawHex();
  // 无头/演练环境：macOS Keychain 弹窗会阻塞主进程启动，显式关闭走原文件降级路径
  // （与 safeStorage 不可用同语义：仅保留 0600 原始 key 文件，backend 走文件降级）。
  if (process.env.PETRI_DISABLE_SAFE_STORAGE === "1") return null;
  const ss = getSafeStorage();
  if (!ss || !ss.isEncryptionAvailable()) return null;
  try {
    const { dir, blob } = keyPaths();
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(blob, ss.encryptString(hex), { mode: 0o600 });
    return hex;
  } catch {
    return null; // 包失败不阻断启动；backend 走原文件路径
  }
}

module.exports = { ENV_KEY_NAME, loadOrCreateWrappedKeyHex, keyPaths, getSafeStorage };
