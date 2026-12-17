// MAIN-REPO-EXTRACT E2：兼容 adapter — 源码真源在本地独立仓 ../petri-shell-kit（pin 见 shell-kit-repo.pin.json）。
// 宿主注入：CHANNELS / 子框分级 / env 键名 / 回环谓词 / webview 分区白名单 / genui scheme。
const CHANNELS = require("../ipc/channels");
const { classifySubframeNavigation } = require("./subframe-navigation");
const kit = require("../../host/packages/electron-security/src/security-hardening.js");

const WEBVIEW_PARTITION_ALLOWLIST = Object.freeze(['persist:petri-browser']);
const ENV_KEY_TRUSTED_ORIGINS = 'PETRI_TRUSTED_DESKTOP_ORIGINS';

function isLoopback(value) {
  return require('./env-coordinator').isLoopbackHttpOrigin(value);
}

function trustedOriginsFromEnv(env = process.env) {
  return kit.trustedOriginsFromEnv(env, { envKey: ENV_KEY_TRUSTED_ORIGINS, isLoopback });
}

function verifyWebviewAttach(input = {}) {
  return kit.verifyWebviewAttach({ allowedPartitions: WEBVIEW_PARTITION_ALLOWLIST, ...input });
}

function applyWebContentsHardening({ app, shell, log = console } = {}) {
  return kit.applyWebContentsHardening({
    app,
    shell,
    log,
    hijackChannel: CHANNELS.genUi.sandboxHijacked,
    classifySubframeNavigation,
    allowedPartitions: WEBVIEW_PARTITION_ALLOWLIST,
    genUiScheme: 'petri-genui',
  });
}

function applyPermissionPolicy({ session, app, env = process.env, log = console } = {}) {
  return kit.applyPermissionPolicy({ session, app, env, log, envKey: ENV_KEY_TRUSTED_ORIGINS, isLoopback });
}

const TRUSTED_RENDERER_PERMISSIONS = kit.TRUSTED_RENDERER_PERMISSIONS;
const { decidePermission, isHttpOrHttps, safeOrigin } = kit;

module.exports = {
  WEBVIEW_PARTITION_ALLOWLIST,
  TRUSTED_RENDERER_PERMISSIONS,
  applyPermissionPolicy,
  applyWebContentsHardening,
  decidePermission,
  isHttpOrHttps,
  safeOrigin,
  trustedOriginsFromEnv,
  verifyWebviewAttach,
};
