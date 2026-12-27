'use strict';

// KERNEL-SDK-S8：实现已迁入 vendor/kernel-adapters/tools/preflight.js（注入 script-host-languages + lifecycle）。
const { createPreflight } = require('../../../vendor/kernel-adapters/tools/preflight.js');
const { interpreterLabel, missingRuntimeCommandName } = require('../../domain/script-host-languages');
const { resolveLifecycleDurations } = require('../tools/process-lifecycle');

module.exports = createPreflight({ interpreterLabel, missingRuntimeCommandName, resolveLifecycleDurations });
