'use strict';

// KERNEL-SDK-S9：实现已迁入 core/packages/kernel-adapters/tools/ssh-direct-cluster.js（注入 logger/remote-execution/active-job/preflight/workspace-gateway）。
const { createSshDirectClusterFactory } = require('../../../packages/kernel-adapters/tools/ssh-direct-cluster.js');

module.exports = createSshDirectClusterFactory({
    logger: require('../../../shared-backend/logger'),
    createTargetRegistry: require('../remote-execution/target-registry').createTargetRegistry,
    createRemoteJobRunner: require('../remote-execution/remote-job-runner').createRemoteJobRunner,
    createSshDirectRunner: require('../remote-execution/ssh-direct-runner').createSshDirectRunner,
    captureREnv: require('../remote-execution/ssh-direct-runner').captureREnv,
    activeJob: require('./active-job'),
    preflight: require('./preflight'),
    getWorkspaceGateway: () => require('../workspace-gateway'),
});
