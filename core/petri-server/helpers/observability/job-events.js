'use strict';

// KERNEL-SDK-S9：实现已迁入 core/packages/kernel-adapters/observability/job-events.js（注入 eventBus）。
const { createJobEvents } = require('../../../packages/kernel-adapters/observability/job-events.js');

module.exports = createJobEvents({ eventBus: require('../event-bus') });
