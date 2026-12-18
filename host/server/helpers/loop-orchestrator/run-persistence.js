'use strict';

// KERNEL-SDK-S6：实现已迁入 host/packages/kernel-adapters/loop/run-persistence.js（注入式 DB/日志依赖）；
// 本文件为 Petri 宿主薄 binder（db/error-log/task-confirmation-hooks 注入）。原实现注释见适配器文件。
const { createRunPersistence } = require('../../../packages/kernel-adapters/loop/run-persistence.js');
const { logError } = require('../../../shared-backend/core/error-log');
const { isUserInputRequiredError } = require('../../../shared-backend/domain/task-confirmation-hooks');

module.exports = createRunPersistence({
  persistLoopRun: (...args) => require('../../db').persistLoopRun(...args),
  updateLoopRunStatus: (...args) => require('../../db').updateLoopRunStatus(...args),
  getLoopRun: (...args) => require('../../db').getLoopRun(...args),
  listLoopIterations: (...args) => require('../../db').listLoopIterations(...args),
  persistLoopIteration: (...args) => require('../../db').persistLoopIteration(...args),
  saveContextCheckpoint: (...args) => require('../../db').saveContextCheckpoint(...args),
  getToolJob: (...args) => require('../../db').getToolJob(...args),
  getActiveLoopRunForConversation: (...args) => require('../../db').getActiveLoopRunForConversation(...args),
  logError,
  isUserInputRequiredError,
});
