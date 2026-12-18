'use strict';

// KERNEL-SDK-S9：实现已迁入 host/packages/kernel-adapters/tools/tools-executor.js（注入宿主依赖 + 子模块工厂/绑定）。
const { StringDecoder } = require('node:string_decoder');
const { createToolsExecutorModule } = require('../../packages/kernel-adapters/tools/tools-executor.js');

module.exports = createToolsExecutorModule({
  logger: require('../../packages/kernel-adapters/lib/logger'),
  ARTIFACT_SCHEMA_VERSION: require('../../../libs/libcore/schema-versions').ARTIFACT_SCHEMA_VERSION,
  uuidv4: require('uuid').v4,
  spawn: require('child_process').spawn,
  StringDecoder,
  publishJobTerminalState: require('./observability/job-events').publishJobTerminalState,
  ...require('./observability/job-live-log'),
  captureStagedInputSnapshots: require('./artifact-truth').captureStagedInputSnapshots,
  resolveProjectRunLayout: require('../../../libs/libcore/project-run-layout').resolveProjectRunLayout,
  resolveRLibsForPlugin: require('../../server/domain/r-libs-resolver').resolveRLibsForPlugin,
  scriptExtensionFor: require('../../server/domain/script-host-languages').scriptExtensionFor,
  ensureBundlesForPlugin: require('../../server/domain/capability-bundles').ensureBundlesForPlugin,
  formatRequiredBundleFailure: require('../../server/domain/capability-bundles').formatRequiredBundleFailure,
  createRuntimeResourceSnapshot: require('../../../libs/libcore/runtime-resource-snapshot').createRuntimeResourceSnapshot,
  createToolResourceSampler: require('../../../libs/libcore/tool-resource-sampler').createToolResourceSampler,
  diskSnapshot: require('../../../libs/libcore/tool-resource-sampler').diskSnapshot,
  getToolDisplayName: require('../tool-registry').getToolDisplayName,
  AGENT_SCRIPT_HASH: require('./remote-execution/remote-job-runner').AGENT_SCRIPT_HASH,
  buildJobProvenance: require('./tools-executor/job-provenance').buildJobProvenance,
  resultFiles: require('./tools-executor/result-files'),
  preflight: require('./tools-executor/preflight'),
  activeJob: require('./tools-executor/active-job'),
  createPrivateFileHandlers: require('./tools-executor/private-file-handlers').createPrivateFileHandlers,
  createJobRunFinalizer: require('./tools-executor/job-run-finalizer').createJobRunFinalizer,
  createSshDirectCluster: require('./tools-executor/ssh-direct-cluster').createSshDirectCluster,
  createJobSupport: require('./tools-executor/job-support').createJobSupport,
  getExecutor: (lang) => require('../../server/compat/executors').getExecutor(lang),
  loadToolDependencies: () => require('./tool-dependencies'),
  loadFederationPeers: () => require('../../server/domain/federation-peers'),
  validateDomainUploads: require('./approval/upload-domain-validation').validateDomainUploads,
});
