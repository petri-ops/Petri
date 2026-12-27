'use strict';

// KERNEL-SDK-S9：实现已迁入 vendor/kernel-adapters/tools/tools-executor.js（注入宿主依赖 + 子模块工厂/绑定）。
const { StringDecoder } = require('node:string_decoder');
const { createToolsExecutorModule } = require('../../../vendor/kernel-adapters/tools/tools-executor.js');

module.exports = createToolsExecutorModule({
  logger: require('../../../vendor/kernel-adapters/lib/logger'),
  ARTIFACT_SCHEMA_VERSION: require('../../../libs/libcore/schema-versions').ARTIFACT_SCHEMA_VERSION,
  uuidv4: require('uuid').v4,
  spawn: require('child_process').spawn,
  StringDecoder,
  publishJobTerminalState: require('../observability/job-events').publishJobTerminalState,
  ...require('../observability/job-live-log'),
  captureStagedInputSnapshots: require('../artifact/artifact-truth').captureStagedInputSnapshots,
  resolveProjectRunLayout: require('../../domain/project-run-layout').resolveProjectRunLayout,
  resolveRLibsForPlugin: require('../../domain/r-libs-resolver').resolveRLibsForPlugin,
  scriptExtensionFor: require('../../domain/script-host-languages').scriptExtensionFor,
  ensureBundlesForPlugin: require('../../domain/capability-bundles').ensureBundlesForPlugin,
  formatRequiredBundleFailure: require('../../domain/capability-bundles').formatRequiredBundleFailure,
  createRuntimeResourceSnapshot: require('../../../libs/libcore/runtime-resource-snapshot').createRuntimeResourceSnapshot,
  createToolResourceSampler: require('../../../libs/libcore/tool-resource-sampler').createToolResourceSampler,
  diskSnapshot: require('../../../libs/libcore/tool-resource-sampler').diskSnapshot,
  getToolDisplayName: require('../../tool-registry').getToolDisplayName,
  AGENT_SCRIPT_HASH: require('../remote-execution/remote-job-runner').AGENT_SCRIPT_HASH,
  buildJobProvenance: require('./job-provenance').buildJobProvenance,
  resultFiles: require('./result-files'),
  preflight: require('./preflight'),
  activeJob: require('./active-job'),
  createPrivateFileHandlers: require('./private-file-handlers').createPrivateFileHandlers,
  createJobRunFinalizer: require('./job-run-finalizer').createJobRunFinalizer,
  createSshDirectCluster: require('./ssh-direct-cluster').createSshDirectCluster,
  createJobSupport: require('./job-support').createJobSupport,
  getExecutor: (lang) => require('../../compat/executors').getExecutor(lang),
  loadToolDependencies: () => require('../tools/tool-dependencies'),
  loadFederationPeers: () => require('../../domain/federation-peers'),
  validateDomainUploads: require('../approval/upload-domain-validation').validateDomainUploads,
});
