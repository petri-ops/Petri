'use strict';

// KERNEL-SDK-S7：实现已迁入 host/packages/kernel-adapters/tools/job-provenance.js（注入式宿主依赖）。
// 本文件为 Petri 宿主薄 binder。
const { createJobProvenance } = require('../../../packages/kernel-adapters/tools/job-provenance.js');
const { scriptExtensionFor } = require('../../../shared-backend/domain/script-host-languages');
const { createExecutionProvenance } = require('../../../shared-backend/domain/execution-provenance');
const { collectExecutionInputs } = require('../../../shared-backend/domain/artifact-manifest');

module.exports = createJobProvenance({
  scriptExtensionFor,
  createExecutionProvenance,
  collectExecutionInputs,
  getScientificTaskByToolJob: (jobId) => {
    const dbMod = require('../../db');
    return typeof dbMod.getScientificTaskByToolJob === 'function' ? dbMod.getScientificTaskByToolJob(jobId) : null;
  },
  getToolDefinition: (toolId) => require('../../plugin-loader').getToolDefinition(toolId),
  getPluginManifest: (toolId) => require('../../plugin-loader').getPluginManifest(toolId),
});
