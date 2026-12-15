'use strict';

// KERNEL-SDK-S7：实现已迁入 core/packages/kernel-adapters/tools/job-provenance.js（注入式宿主依赖）。
// 本文件为 Petri 宿主薄 binder。
const { createJobProvenance } = require('../../../packages/kernel-adapters/tools/job-provenance.js');
const { scriptExtensionFor } = require('../../../shared-backend/script-host-languages');
const { createExecutionProvenance } = require('../../../shared-backend/execution-provenance');
const { collectExecutionInputs } = require('../../../shared-backend/artifact-manifest');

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
