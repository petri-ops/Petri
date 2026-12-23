'use strict';

const path = require('path');

// BLOCK-92 Wave C-6 — R server 路径解析外迁（原 294-318，纯搬运零行为变化）。
// SHARED-BACKEND-REMOVE：shared-backend 层已移除，原 SHARED_BACKEND 根并入 R_SERVER（server）。

function resolveRSserver() {
  // dev 模式：petri-server/mcp/registry/ → petri-server 根（目录加深一层，路径同步上调）
  const devPath = path.resolve(__dirname, '..', '..');
  try {
    require('fs').accessSync(path.join(devPath, 'plugin-loader.js'));
    return devPath;
  } catch {
    // 打包模式：petri-server 在 resources/petri-server 下
    return path.join(/** @type {NodeJS.Process & { resourcesPath?: string }} */ (process).resourcesPath || '', 'server');
  }
}

const R_SERVER = resolveRSserver();
// Petri 自有共享库根：dev=<repo>/libs，packaged=Resources/libs（由 R_SERVER 反推同层）。
const LIBS_ROOT = path.resolve(R_SERVER, '..', 'libs');

module.exports = { R_SERVER, LIBS_ROOT };
