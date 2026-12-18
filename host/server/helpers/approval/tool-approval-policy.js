'use strict';

// KERNEL-SDK-S8：实现已迁入 host/packages/kernel-adapters/approval/tool-approval-policy.js（注入 dataPaths）。
const { createToolApprovalPolicy } = require('../../../packages/kernel-adapters/approval/tool-approval-policy.js');
const dataPaths = require('../../../shared-backend/core/data-paths.js');

module.exports = createToolApprovalPolicy({ dataPaths });
