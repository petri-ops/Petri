'use strict';

// KERNEL-SDK-S9：实现已迁入 vendor/kernel-adapters/tools/job-support.js（注入 logger/process-lifecycle/active-job/preflight/懒取宿主模块）。
const { createJobSupportFactory } = require('../../../vendor/kernel-adapters/tools/job-support.js');

module.exports = createJobSupportFactory({
    logger: require('../../../vendor/kernel-adapters/lib/logger.js'),
    processLifecycle: require('../tools/process-lifecycle'),
    activeJob: require('./active-job'),
    preflight: require('./preflight'),
    loadProjectNoticeStore: () => require('../storage/project-notice-store'),
    loadPluginLoader: () => require('../../plugin-loader'),
    loadToolRegistry: () => require('../../tool-registry'),
});
