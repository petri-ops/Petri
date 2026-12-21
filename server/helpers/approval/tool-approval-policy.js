'use strict';

// KERNEL-SDK-S8：实现已迁入 vendor/kernel-adapters/approval/tool-approval-policy.js（注入 dataPaths）。
const { createToolApprovalPolicy } = require('../../../vendor/kernel-adapters/approval/tool-approval-policy.js');
const dataPaths = require('../../../libs/libcore/data-paths.js');

module.exports = createToolApprovalPolicy({ dataPaths });
