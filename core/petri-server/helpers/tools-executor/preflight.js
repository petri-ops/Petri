'use strict';

// KERNEL-SDK-S8：实现已迁入 core/packages/kernel-adapters/tools/preflight.js（注入 script-host-languages + lifecycle）。
const { createPreflight } = require('../../../packages/kernel-adapters/tools/preflight.js');
const { interpreterLabel, missingRuntimeCommandName } = require('../../../shared-backend/script-host-languages');
const { resolveLifecycleDurations } = require('../process-lifecycle');

module.exports = createPreflight({ interpreterLabel, missingRuntimeCommandName, resolveLifecycleDurations });
