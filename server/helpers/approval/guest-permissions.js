'use strict';

// KERNEL-SDK-S8：实现已迁入 vendor/kernel-adapters/approval/guest-permissions.js（注入 dbMod）。
const { createGuestPermissions } = require('../../../vendor/kernel-adapters/approval/guest-permissions.js');
const dbMod = require('../../db');

module.exports = createGuestPermissions({ dbMod });
