// MAIN-REPO-EXTRACT E2：兼容 shim — 源码真源在本地独立仓 ../petri-shell-kit（pin 见 shell-kit-repo.pin.json）。
const { createOwnedBackendSupervisor } = require('../../host/packages/electron-backend/src/supervisor.js');

module.exports = { createOwnedBackendSupervisor };
