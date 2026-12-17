// ============================================================
// RUNTIME-KIT-EXTRACT K3 — 运行时引擎加载器（Petri 宿主 adapter 的一部分）。
// 引擎源码真源在本地独立仓 ../petri-runtime-kit（packages/runtime-kit；pin 见 runtime-kit-repo.pin.json）；
// 与 kernel/host-sdk 一致：开发态走 host/packages/runtime-kit 包级符号链接，
// 打包态走 Resources/host/packages/runtime-kit（extraResources 复制）。
// 注意：不跟随活动槽（PETRI_RUNTIME_ROOT）——runtime-kit 属于壳层，随壳更新。
// ============================================================

const fs = require("fs");
const path = require("path");

function resolveRuntimeKitSrcDir() {
  const packaged = process.resourcesPath
    ? path.join(process.resourcesPath, "host", "packages", "runtime-kit", "src")
    : null;
  if (packaged && fs.existsSync(packaged)) return packaged;
  return path.join(__dirname, "..", "..", "host", "packages", "runtime-kit", "src");
}

function loadRuntimeKitModule(name) {
  return require(path.join(resolveRuntimeKitSrcDir(), name));
}

module.exports = { resolveRuntimeKitSrcDir, loadRuntimeKitModule };
