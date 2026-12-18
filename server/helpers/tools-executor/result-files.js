'use strict';

// KERNEL-SDK-S7：实现已迁入 host/packages/kernel-adapters/tools/result-files.js（注入式宿主依赖）。
// 本文件为 Petri 宿主薄 binder。
const { createResultFiles } = require('../../../host/packages/kernel-adapters/tools/result-files.js');
const { isInternalArtifactName, isSafeFlatFilename } = require('../artifact-truth');
const { createVerifiedFileSnapshot } = require('../verified-file-snapshot');
const {
  getToolSizeLimitMB,
  listCsvValidationToolIds,
  toolAcceptsSingleColumnGeneList,
} = require('../../tool-registry');

module.exports = createResultFiles({
  isInternalArtifactName,
  isSafeFlatFilename,
  createVerifiedFileSnapshot,
  getToolSizeLimitMB,
  listCsvValidationToolIds,
  toolAcceptsSingleColumnGeneList,
});
