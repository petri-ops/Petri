'use strict';

// KERNEL-SDK-S8：实现已迁入 host/packages/kernel-adapters/approval/guest-permissions.js（注入 dbMod）。
const { createGuestPermissions } = require('../../../host/packages/kernel-adapters/approval/guest-permissions.js');
const dbMod = require('../../db');

module.exports = createGuestPermissions({ dbMod });
