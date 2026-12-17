// MAIN-REPO-EXTRACT E2：兼容 shim — 源码真源在本地独立仓 ../petri-shell-kit（pin 见 shell-kit-repo.pin.json）。
// 显式命名导出：保证 ESM 动态 import 可静态识别命名导出（cjs-module-lexer）。
const kit = require('../../host/packages/electron-security/src/external-url-policy.js');

const { isSanitaryExternalUrl, openSanitizedExternal } = kit;

module.exports = { isSanitaryExternalUrl, openSanitizedExternal };
