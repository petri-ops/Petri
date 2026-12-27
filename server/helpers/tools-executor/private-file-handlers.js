'use strict';

// KERNEL-SDK-S9：实现已迁入 vendor/kernel-adapters/tools/private-file-handlers.js（注入 logger/artifact/verified-snapshot/report/remote-reader/layout/result-files/workspace-gateway/env）。
const { createPrivateFileHandlersFactory } = require('../../../vendor/kernel-adapters/tools/private-file-handlers.js');

module.exports = createPrivateFileHandlersFactory({
    logger: require('../../../vendor/kernel-adapters/lib/logger.js'),
    artifactContentTypeHint: require('../artifact/artifact-truth').artifactContentTypeHint,
    ...require('./verified-file-snapshot'),
    ...require('../artifact/report-theme'),
    materializeFinalReport: require('../artifact/final-report').materializeFinalReport,
    createJobOutputReader: require('../remote-execution/job-output-reader').createJobOutputReader,
    resolveProjectRunLayout: require('../../domain/project-run-layout').resolveProjectRunLayout,
    resultFiles: require('./result-files'),
    loadWorkspaceGateway: () => require('../tools/workspace-gateway'),
    env: process.env,
});
