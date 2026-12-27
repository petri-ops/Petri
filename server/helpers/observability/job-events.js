'use strict';

// KERNEL-SDK-S9：实现已迁入 vendor/kernel-adapters/observability/job-events.js（注入 eventBus）。
const { createJobEvents } = require('../../../vendor/kernel-adapters/observability/job-events.js');

module.exports = createJobEvents({ eventBus: require('../runtime/event-bus') });
