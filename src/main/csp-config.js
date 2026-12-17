// MAIN-REPO-EXTRACT E2：兼容 adapter — 源码真源在本地独立仓 ../petri-shell-kit（pin 见 shell-kit-repo.pin.json）。
// 宿主注入：electron session/webContents + 自定义 scheme 名。
const { session, webContents } = require("electron");
const { SCHEME: GEN_UI_SCHEME } = require("./gen-ui/scheme");
const { SCHEME: PACK_UI_SCHEME } = require("./pack-ui/scheme");
const kit = require("../../host/packages/electron-security/src/csp-config.js");

const SCHEMES = Object.freeze({ genUi: GEN_UI_SCHEME, packUi: PACK_UI_SCHEME });

function buildCspHeader(isDevMode, opts = {}) {
  return kit.buildCspHeader(isDevMode, { ...opts, schemes: { ...SCHEMES, ...(opts.schemes || {}) } });
}

function setupCsp({ isDevMode, backendPort, rendererOrigin, isPackaged } = {}) {
  return kit.setupCsp({ session, webContents, isDevMode, backendPort, rendererOrigin, isPackaged, schemes: SCHEMES });
}

module.exports = { setupCsp, buildCspHeader };
