'use strict';

/**
 * BLOCK-216 Q5 — `petri-pack://` 只读沙箱宿主。
 *
 * 每个领域包一个独立 origin（`petri-pack://<packId>`），iframe 以
 * `sandbox="allow-scripts allow-same-origin"` 加载：同 origin 让包内脚本/样式
 * 可加载，跨 origin 让包页无法访问宿主 DOM。协议 handler 只服务**已安装且启用**
 * 的包内真实文件，路径判定复用 shared-pack-assets 单源；不暴露 packRoot。
 *
 * - registerPackSchemePrivileges()：必须在 app ready 前调用
 * - setupPackProtocol()：protocol.handle
 */

const fs = require('node:fs');
const path = require('node:path');
// BLOCK-353/C-48 — core 必须经 resolveCore 解析（dev=repo/core，packaged=Resources/core）：
// 本文件由主进程从 app.asar 加载，asar 内无 core/（core 走 extraResources 到 Resources/core），
// 相对路径 ../../../core 在打包态落在 asar 内部 → Cannot find module → 主进程加载即崩。
const { resolveCore } = require('../core-utils');
const { resolveDataDir } = require(resolveCore('shared-backend', 'core/data-paths'));
const { resolvePackAssetPath, mimeForPackAsset } = require(resolveCore('shared-packages', 'shared-pack-assets'));
const { buildPackCsp } = require('./csp');

const SCHEME = 'petri-pack';
const MAX_BYTES = 10 * 1024 * 1024;

function registerPackSchemePrivileges() {
  const { protocol } = require('electron');
  protocol.registerSchemesAsPrivileged([
    {
      scheme: SCHEME,
      // U-P6-SANDBOX 裁决 A（2026-11-22）：沙箱 iframe 判 petri-pack:// 为 external protocol
      // 的成因=缺 supportFetchAPI/corsEnabled——补 true 后沙箱 iframe 可正常加载 pack 视图
      //（P6 压测 table_load 断点修复；standard/secure 保持；契约 test/p6-pack-scheme-privileges.test.mjs）。
      privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true },
    },
  ]);
}

function installedPackRoot(packId) {
  if (typeof packId !== 'string' || !packId) return null;
  try {
    const packRegistry = require(resolveCore('shared-backend', 'domain/pack-registry'));
    const record = packRegistry.readInstalledPacks(resolveDataDir())
      .find((pack) => pack && pack.packId === packId);
    if (!record || record.enabled === false || !record.packRoot) return null;
    return record.packRoot;
  } catch {
    return null;
  }
}

function errorResponse(status, message) {
  return new Response(message || 'not found', {
    status,
    headers: {
      'Content-Type': 'text/plain; charset=utf-8',
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'no-store',
    },
  });
}

function setupPackProtocol() {
  const { protocol } = require('electron');
  protocol.handle(SCHEME, (request) => {
    let parsed;
    try {
      parsed = new URL(request.url);
    } catch {
      return errorResponse(400, 'bad url');
    }
    const packId = decodeURIComponent(parsed.hostname || '');
    const packRoot = installedPackRoot(packId);
    if (!packRoot) return errorResponse(404, 'pack not installed or disabled');

    let entry;
    try {
      entry = decodeURIComponent(parsed.pathname || '/');
    } catch {
      return errorResponse(400, 'bad path');
    }
    const resolved = resolvePackAssetPath(packRoot, entry.replace(/^\/+/, ''));
    if (!resolved) return errorResponse(404, 'asset not found');
    if (resolved.size > MAX_BYTES) return errorResponse(413, 'asset exceeds 10MB limit');

    try {
      const bytes = fs.readFileSync(resolved.filePath);
      return new Response(bytes, {
        status: 200,
        headers: {
          'Content-Type': mimeForPackAsset(resolved.filePath),
          'Content-Security-Policy': buildPackCsp(),
          'X-Content-Type-Options': 'nosniff',
          'Cache-Control': 'no-store',
        },
      });
    } catch (error) {
      return errorResponse(404, `asset read failed: ${error.code || path.basename(resolved.filePath)}`);
    }
  });
}

module.exports = {
  SCHEME,
  registerPackSchemePrivileges,
  setupPackProtocol,
  installedPackRoot,
};
