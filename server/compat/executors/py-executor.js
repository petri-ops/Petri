// MAIN-REPO-EXTRACT E4：兼容 adapter — 源码真源 ../petri-host-sdk @petri/host-executors。
require('./executors-config');
const { PythonExecutor } = require('../../../host/packages/host-executors/lib/py-executor.js');

module.exports = { PythonExecutor };
