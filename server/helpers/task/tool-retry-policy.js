'use strict';
const policy = require('../../../host/packages/kernel/task/tool-retry-policy.js');
module.exports = {
  classifyToolJobFailure: policy.classifyToolJobFailure,
  getRetryMax: (env = process.env) => policy.getRetryMax(env),
  isRetryEnabled: (env = process.env) => policy.isRetryEnabled(env),
};
