'use strict';

// KERNEL-SDK-S9：实现已迁入 vendor/kernel-adapters/memory/memory-vectors.js（注入 dbMod/uuid/memory-policy/outbound/model-gateway）。
const { createMemoryVectors } = require('../../../vendor/kernel-adapters/memory/memory-vectors.js');
const dbMod = require('../../db');

module.exports = createMemoryVectors({
  dbMod,
  uuidv4: require('uuid').v4,
  memoryPolicy: require('../config/memory-policy'),
  memoryOutbound: require('./memory-outbound'),
  getModelGateway: () => require('../model/model-gateway'),
});
