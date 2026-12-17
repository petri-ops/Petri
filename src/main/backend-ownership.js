// MAIN-REPO-EXTRACT E2：兼容 shim — 源码真源在本地独立仓 ../petri-shell-kit（pin 见 shell-kit-repo.pin.json）。
const { probeBackendIdentity, decideBackendOwnership } = require('../../host/packages/electron-backend/src/backend-ownership.js');

module.exports = { probeBackendIdentity, decideBackendOwnership };
