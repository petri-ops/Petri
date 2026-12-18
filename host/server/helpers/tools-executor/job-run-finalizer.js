'use strict';

// KERNEL-SDK-S9：实现已迁入 host/packages/kernel-adapters/tools/job-run-finalizer.js（注入 logger/error-log/archive/artifact-truth/execution/provenance/retry/active-job/result-files）。
const { createJobRunFinalizerFactory } = require('../../../packages/kernel-adapters/tools/job-run-finalizer.js');

module.exports = createJobRunFinalizerFactory({
    logger: require('../../../packages/kernel-adapters/lib/logger.js'),
    logError: require('../../../shared-backend/core/error-log').logError,
    createResultArchive: require('../../packs/result/result-archive').createResultArchive,
    decodeRDeparseManifest: require('../../../shared-backend/domain/r-deparse-decode').decodeRDeparseManifest,
    reconcileArtifactTruth: require('../artifact-truth').reconcileArtifactTruth,
    createCanonicalExecutionContext: require('../../../shared-backend/domain/execution-context').createExecutionContext,
    attachProvenanceToResult: require('../../../shared-backend/domain/execution-provenance').attachProvenanceToResult,
    writeArtifactManifest: require('../../../shared-backend/domain/artifact-manifest').writeArtifactManifest,
    createRuntimeResourceSnapshot: require('../../../shared-backend/core/runtime-resource-snapshot').createRuntimeResourceSnapshot,
    directoryBytes: require('../../../shared-backend/core/tool-resource-sampler').directoryBytes,
    diskSnapshot: require('../../../shared-backend/core/tool-resource-sampler').diskSnapshot,
    toolRetryPolicy: require('../task/tool-retry-policy'),
    activeJob: require('./active-job'),
    resolveProducedResultDirectory: require('./result-files').resolveProducedResultDirectory,
    getPluginLoader: () => require('../../plugin-loader'),
});
