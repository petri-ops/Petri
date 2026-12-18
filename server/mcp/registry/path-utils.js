'use strict';

/**
 * mcp/registry/path-utils.js — MCP 路径规范化与执行上下文（HOST-REMAINING-REFACTOR-B 从 registry.js 抽出）。
 * 行为不变：canonical/local root 环境键与默认值原样保留；run 期依赖 config/createExecutionContext 注入。
 */

const os = require('os');
const path = require('path');

function createPathUtils({ config, createExecutionContext }) {
  const DEFAULT_CANONICAL_ROOT = '/work/petri';

  function canonicalRootFromEnv() {
    return (
      process.env.PETRI_HARNESS_CANONICAL_ROOT ||
      process.env.PETRI_CANONICAL_ROOT ||
      DEFAULT_CANONICAL_ROOT
    );
  }

  function localRootFromEnv() {
    return (
      process.env.PETRI_HARNESS_LOCAL_ROOT ||
      process.env.PETRI_LOCAL_ROOT ||
      config.localResultsDir ||
      path.join(os.homedir(), 'Documents', 'Petri-Local', 'results')
    );
  }

  function canonicalizePath(localPath, options = {}) {
    return createExecutionContext({
      workDir: localPath,
      localRoot: options.localRoot || localRootFromEnv(),
      canonicalRoot: options.canonicalRoot || canonicalRootFromEnv(),
    }).canonicalizePath(localPath);
  }

  function createMcpExecutionContext({
    jobDir,
    outputDir,
    resultDir,
    runtime,
    runtimeCommand,
    runtimeReady,
    localRoot,
    canonicalRoot,
  } = {}) {
    return createExecutionContext({
      workDir: jobDir,
      outputDir,
      resultDir,
      runtime,
      runtimeCommand,
      runtimeReady,
      localRoot: localRoot || localRootFromEnv(),
      canonicalRoot: canonicalRoot || canonicalRootFromEnv(),
    });
  }
  return { DEFAULT_CANONICAL_ROOT, canonicalRootFromEnv, localRootFromEnv, canonicalizePath, createMcpExecutionContext };
}

module.exports = { createPathUtils };
