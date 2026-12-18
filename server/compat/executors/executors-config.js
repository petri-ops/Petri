'use strict';

/**
 * executors-config.js — MAIN-REPO-EXTRACT E4：Petri 宿主对本地独立仓 ../petri-host-sdk
 * （@petri/host-executors）的注入 adapter（pin 见 host-sdk-repo.pin.json）。
 *
 * 宿主专属配置集中在此注入，kit 源码零宿主字面量：
 *  - getConfig()        config-helper.getConfig() + 执行器口径派生：
 *                       rHome（含 host/petri-server/R 兜底）、pyHome（PETRI_PY_HOME 兜底）、
 *                       localDataDir（PETRI_LOCAL_DATA_DIR → tempDir 父目录）、
 *                       poolSize（PY_POOL_SIZE 默认 2）、runTimeoutMs（PY_RUN_TIMEOUT_MS 默认 30000）
 *  - env                process.env（子进程 env 剥离基础面 + PATH 搜索）
 *  - logger             kernel-adapters/lib/logger.js
 *  - sensitiveEnvKeys   W7-03 精确剥除名单（PETRI_LOCAL_REQUEST_TOKEN / PETRI_MCP_ENV_KEY）
 */

const path = require('path');
const kit = require('../../../host/packages/host-executors/index.js');
const configHelper = require('../../../libs/libcore/config-helper');
const logger = require('../../../host/packages/kernel-adapters/lib/logger.js');

function resolveExecutorConfig() {
  const cfg = configHelper.getConfig() || {};
  const tempDir = cfg.tempDir || '/tmp/petri-tmp';
  return {
    // 抽仓后 __dirname 不再指向主仓：R 运行目录取宿主注入 / cwd 回退（与主仓 host/petri-server/R 同址）。
    rHome: cfg.rHome || path.join(process.env.PETRI_HOST_ROOT || process.cwd(), 'host', 'petri-server', 'R'),
    pyHome: cfg.pyHome || process.env.PETRI_PY_HOME || '',
    tempDir,
    localResultsDir: cfg.localResultsDir || '',
    localUploadsDir: cfg.localUploadsDir || '',
    localDataDir: process.env.PETRI_LOCAL_DATA_DIR || path.dirname(tempDir),
    poolSize: process.env.PY_POOL_SIZE || '2',
    runTimeoutMs: process.env.PY_RUN_TIMEOUT_MS || '30000',
    env: process.env,
  };
}

kit.configure({
  getConfig: resolveExecutorConfig,
  env: process.env,
  logger,
  sensitiveEnvKeys: ['PETRI_LOCAL_REQUEST_TOKEN', 'PETRI_MCP_ENV_KEY'],
});

module.exports = kit;
