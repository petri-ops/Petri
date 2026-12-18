'use strict';

// KERNEL-SDK-S7：实现已迁入 host/packages/kernel-adapters/loop/post-turn.js（注入式宿主依赖）；
// 本文件为 Petri 宿主薄 binder。
const { createPostTurn } = require('../../../packages/kernel-adapters/loop/post-turn.js');
const { isUserInputRequiredError } = require('../../../shared-backend/domain/task-confirmation-hooks');
const { decideIterationOutcome } = require('../decision/loop-decision');
const { saveLoopCheckpoint, emitIterationEvent } = require('./run-persistence');
const { collectPlanGoalGaps, buildPostTurnFailure, explainHarnessFailure } = require('./harness-integration');

module.exports = createPostTurn({
  isUserInputRequiredError,
  getToolJob: (...args) => require('../../db').getToolJob(...args),
  persistLoopIteration: (...args) => require('../../db').persistLoopIteration(...args),
  decideIterationOutcome,
  saveLoopCheckpoint,
  emitIterationEvent,
  collectPlanGoalGaps,
  buildPostTurnFailure,
  explainHarnessFailure,
});
