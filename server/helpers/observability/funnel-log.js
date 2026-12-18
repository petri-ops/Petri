'use strict';

// KERNEL-SDK-S9：实现已迁入 host/packages/kernel-adapters/observability/funnel-log.js（注入 isFunnelEvent + 懒取 db）。
const { createFunnelLog } = require('../../../host/packages/kernel-adapters/observability/funnel-log.js');
const { isFunnelEvent } = require('../../../libs/shared-telemetry/funnel-events.js');

module.exports = createFunnelLog({
  isFunnelEvent,
  getDb: () => require('../../db').getAsyncDatabase(),
});
