// MAIN-REPO-EXTRACT E2：兼容 adapter — 源码真源在本地独立仓 ../petri-shell-kit（pin 见 shell-kit-repo.pin.json）。
// 宿主注入：env 键名（PETRI_*）+ 回环谓词（env-coordinator 单源）。
// 显式命名导出：保证 ESM 动态 import 可静态识别命名导出（cjs-module-lexer）。
const { createIpcTrust } = require("../../host/packages/electron-security/src/ipc-trust.js");

const trust = createIpcTrust({
  envKeyTrustedOrigins: "PETRI_TRUSTED_DESKTOP_ORIGINS",
  envKeyFileExempt: "PETRI_IPC_FILE_SENDER_EXEMPT_IDS",
  isLoopbackHttpOrigin: (value) => require("../main/env-coordinator").isLoopbackHttpOrigin(value),
});

const {
  decideIpcSenderTrust,
  installGlobalIpcSenderGuard,
  readTrustedOriginsFromEnv,
  registerTrustedFileSenderHost,
  resetRegisteredFileSenderHosts,
} = trust;

module.exports = {
  decideIpcSenderTrust,
  installGlobalIpcSenderGuard,
  readTrustedOriginsFromEnv,
  registerTrustedFileSenderHost,
  resetRegisteredFileSenderHosts,
};
