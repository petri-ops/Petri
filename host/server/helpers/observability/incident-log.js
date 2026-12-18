'use strict';

// KERNEL-SDK-S8：实现已迁入 host/packages/kernel-adapters/observability/incident-log.js（注入 db/normalize/error-log/env）。
const { createIncidentLog } = require('../../../packages/kernel-adapters/observability/incident-log.js');
const { normalizeIncidentFingerprint } = require('../../../server/domain/incident-fingerprint.js');

module.exports = createIncidentLog({
  normalizeIncidentFingerprint,
  getDatabase: () => require('../../db').getDatabase(),
  logError: (...args) => require('../../../../libs/libcore/error-log.js').logError(...args),
  env: process.env,
});
