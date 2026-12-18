'use strict';

// KERNEL-SDK-S6：实现已迁入 host/packages/kernel-adapters/routing/tool-router.js（注入 decision 依赖 + env）；
// 本文件为 Petri 宿主薄 binder。
const { createToolRouterAdapter } = require('../../../host/packages/kernel-adapters/routing/tool-router.js');
const { askDecision } = require('../decision-api');
const { thresholdForPoint } = require('../decision/decision-thresholds');
const { getPointRuntime } = require('../decision-config');

module.exports = createToolRouterAdapter({ askDecision, thresholdForPoint, getPointRuntime, env: process.env });
