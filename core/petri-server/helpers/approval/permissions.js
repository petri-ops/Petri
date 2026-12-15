'use strict';

// KERNEL-SDK-S8：实现已迁入 core/packages/kernel-adapters/approval/permissions.js（注入 dbMod + 游客权限）。
const { createPermissions } = require('../../../packages/kernel-adapters/approval/permissions.js');
const dbMod = require('../../db');

module.exports = createPermissions({
  dbMod,
  getGuestPermissions: () => require('./guest-permissions'),
});
