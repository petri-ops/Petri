'use strict';

// KERNEL-SDK-S8：实现已迁入 core/packages/kernel-adapters/approval/trust-policy.js（注入 dataPaths）。
const { createTrustPolicy } = require('../../../packages/kernel-adapters/approval/trust-policy.js');
const dataPaths = require('../../../shared-backend/data-paths.js');

module.exports = createTrustPolicy({ dataPaths });
