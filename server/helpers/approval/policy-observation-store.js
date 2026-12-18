'use strict';

// KERNEL-SDK-S6：实现已迁入 host/packages/kernel-adapters/stores/policy-observation-store.js（注入 getDatabase）；
// 本文件为 Petri 宿主薄 binder。
const { createPolicyObservationStore } = require('../../../host/packages/kernel-adapters/stores/policy-observation-store.js');

module.exports = createPolicyObservationStore({
  getDatabase: () => require('../../db').getAsyncDatabase(),
});
