// MAIN-REPO-EXTRACT E2：兼容 adapter — 源码真源在本地独立仓 ../petri-shell-kit（pin 见 shell-kit-repo.pin.json）。
// 宿主注入：evaluateAttach 来自 runtime-kit shim（./runtime-detach）与服务名。
const { selectBackendPorts: select } = require('../../host/packages/electron-backend/src/backend-ports.js');
const { evaluateAttach } = require('./runtime-detach');

function selectBackendPorts(deps = {}) {
  return select({ serviceName: 'petri-server', ...deps, evaluateAttach: deps.evaluateAttach || evaluateAttach });
}

module.exports = { selectBackendPorts };
