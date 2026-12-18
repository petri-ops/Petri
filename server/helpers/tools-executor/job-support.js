'use strict';

// KERNEL-SDK-S9：实现已迁入 host/packages/kernel-adapters/tools/job-support.js（注入 logger/process-lifecycle/active-job/preflight/懒取宿主模块）。
const { createJobSupportFactory } = require('../../../host/packages/kernel-adapters/tools/job-support.js');

module.exports = createJobSupportFactory({
    logger: require('../../../host/packages/kernel-adapters/lib/logger.js'),
    processLifecycle: require('../process-lifecycle'),
    activeJob: require('./active-job'),
    preflight: require('./preflight'),
    loadProjectNoticeStore: () => require('../storage/project-notice-store'),
    loadPluginLoader: () => require('../../plugin-loader'),
    loadToolRegistry: () => require('../../tool-registry'),
});
