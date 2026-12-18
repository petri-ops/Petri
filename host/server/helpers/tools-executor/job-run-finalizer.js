'use strict';

// KERNEL-SDK-S9：实现已迁入 host/packages/kernel-adapters/tools/job-run-finalizer.js（注入 logger/error-log/archive/artifact-truth/execution/provenance/retry/active-job/result-files）。
const { createJobRunFinalizerFactory } = require('../../../packages/kernel-adapters/tools/job-run-finalizer.js');

module.exports = createJobRunFinalizerFactory({
    logger: require('../../../packages/kernel-adapters/lib/logger.js'),
    logError: require('../../../server/libcore/error-log').logError,
    createResultArchive: require('../../packs/result/result-archive').createResultArchive,
    decodeRDeparseManifest: require('../../../server/domain/r-deparse-decode').decodeRDeparseManifest,
    reconcileArtifactTruth: require('../artifact-truth').reconcileArtifactTruth,
    createCanonicalExecutionContext: require('../../../server/domain/execution-context').createExecutionContext,
    attachProvenanceToResult: require('../../../server/domain/execution-provenance').attachProvenanceToResult,
    writeArtifactManifest: require('../../../server/domain/artifact-manifest').writeArtifactManifest,
    createRuntimeResourceSnapshot: require('../../../server/libcore/runtime-resource-snapshot').createRuntimeResourceSnapshot,
    directoryBytes: require('../../../server/libcore/tool-resource-sampler').directoryBytes,
    diskSnapshot: require('../../../server/libcore/tool-resource-sampler').diskSnapshot,
    toolRetryPolicy: require('../task/tool-retry-policy'),
    activeJob: require('./active-job'),
    resolveProducedResultDirectory: require('./result-files').resolveProducedResultDirectory,
    getPluginLoader: () => require('../../plugin-loader'),
});
