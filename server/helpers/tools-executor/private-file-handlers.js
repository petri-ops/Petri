'use strict';

// KERNEL-SDK-S9：实现已迁入 host/packages/kernel-adapters/tools/private-file-handlers.js（注入 logger/artifact/verified-snapshot/report/remote-reader/layout/result-files/workspace-gateway/env）。
const { createPrivateFileHandlersFactory } = require('../../../host/packages/kernel-adapters/tools/private-file-handlers.js');

module.exports = createPrivateFileHandlersFactory({
    logger: require('../../../host/packages/kernel-adapters/lib/logger.js'),
    artifactContentTypeHint: require('../artifact-truth').artifactContentTypeHint,
    ...require('../verified-file-snapshot'),
    ...require('../artifact/report-theme'),
    materializeFinalReport: require('../artifact/final-report').materializeFinalReport,
    createJobOutputReader: require('../remote-execution/job-output-reader').createJobOutputReader,
    resolveProjectRunLayout: require('../../../libs/libcore/project-run-layout').resolveProjectRunLayout,
    resultFiles: require('./result-files'),
    loadWorkspaceGateway: () => require('../workspace-gateway'),
    env: process.env,
});
