'use strict';

// KERNEL-SDK-S9：实现已迁入 core/packages/kernel-adapters/observability/funnel-log.js（注入 isFunnelEvent + 懒取 db）。
const { createFunnelLog } = require('../../../packages/kernel-adapters/observability/funnel-log.js');
const { isFunnelEvent } = require('../../../shared-packages/shared-telemetry/funnel-events.js');

module.exports = createFunnelLog({
  isFunnelEvent,
  getDb: () => require('../../db').getAsyncDatabase(),
});
