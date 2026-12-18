// MAIN-REPO-EXTRACT E2：兼容 shim — 源码真源在本地独立仓 ../petri-shell-kit（pin 见 shell-kit-repo.pin.json）。
const { tryBindPort, PORT_IN_USE_EXIT_CODE } = require('../host/packages/electron-backend/src/port-guard.js');

module.exports = { tryBindPort, PORT_IN_USE_EXIT_CODE };
