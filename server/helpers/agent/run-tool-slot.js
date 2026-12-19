'use strict';

/**
 * helpers/agent/run-tool-slot.js — S-07（2026-12-19）：run_tool 注入槽。
 * packs/result/result-selection-tools.js 经本槽取 runTool，由 agent-tools/registry.js 组合根注入
 * （packs 不反向 require agent-tools）；测试仍可经 dependencies.runTool 覆盖。
 */

let _runTool = null;

function configureRunTool(fn) {
  _runTool = fn;
}

function getRunTool() {
  if (typeof _runTool !== 'function') {
    throw new Error('run_tool 未注入：需 agent-tools/registry 加载 configureRunTool 或传 dependencies.runTool');
  }
  return _runTool;
}

module.exports = { configureRunTool, getRunTool };
