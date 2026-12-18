'use strict';

// KERNEL-SDK-S9：实现已迁入 host/packages/kernel-adapters/tools/active-job.js（注入 process-lifecycle + job-events）。
const { createActiveJob } = require('../../../host/packages/kernel-adapters/tools/active-job.js');

module.exports = createActiveJob({
  processLifecycle: require('../process-lifecycle'),
  publishJobTerminalState: require('../observability/job-events').publishJobTerminalState,
});
