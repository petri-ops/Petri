'use strict';
const mod = require('../../../packages/kernel/model/stream-stall-watchdog.js');
module.exports = {
  ...mod,
  resolveStallThresholds: (env = process.env) => mod.resolveStallThresholds(env),
  resolveRequestStallThresholds: (requestBody, env = process.env) => mod.resolveRequestStallThresholds(requestBody, env),
};
