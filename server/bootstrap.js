/**
 * Desktop Express middleware bootstrap.
 *
 * The server is loopback-only and has one local administrator identity. Web
 * login, JWT, API-token and internal-node authentication are intentionally not
 * part of the desktop runtime.
 */

const cors = require('cors');
const express = require('express');
const logger = require('./logger');
const { v4: uuidv4 } = require('uuid');
const { LOCAL_USER, setupAuthRoutes } = require('./auth');
const { corsOrigin, isTrustedDesktopOrigin, timingSafeTokenEqual } = require('../libs/libcore/local-request-boundary');

function requestIdMiddleware(req, res, next) {
  const rid = req.headers['x-request-id'] || uuidv4().slice(0, 12);
  req.requestId = rid;
  res.setHeader('X-Request-Id', rid);
  next();
}

function localIdentityMiddleware(req, _res, next) {
  req.user = LOCAL_USER;
  next();
}

/**
 * BLOCK-434 W2（M5 接线）— 全局 Origin 门。
 *
 * 现状：`requireTrustedDesktopOrigin` 只挂在 files 域若干路由上，settings / memory /
 * pack / session 等写面对浏览器跨源请求没有统一拒绝。
 * 本中间件只拦「**带了 Origin 但不可信**」的请求：
 *   - 无 Origin（curl / 本地脚本 / 既有 Node 测试）→ 保持原语义放行，不引入新前置条件；
 *   - 可信桌面 Origin（回环端口白名单，单源在 local-request-boundary）→ 放行；
 *   - 其它 Origin → 403 + 结构化错误（不暴露内部细节）。
 * 已挂 `requireTrustedDesktopOrigin` 的路由语义不变（更严格，含无 Origin 的 token 校验）。
 */
function isBrowserHttpOrigin(origin) {
  try {
    const parsed = new URL(String(origin));
    return parsed.protocol === 'http:' || parsed.protocol === 'https:';
  } catch {
    return false;
  }
}

function rejectUntrustedOrigin(req, res, next) {
  const origin = req && req.headers ? req.headers.origin : undefined;
  const absent = origin === undefined || origin === null || origin === '';
  if (absent) return next();
  // BLOCK-511 S3.1a — 非 http(s) 来源（含 'null'/file://）的变更请求必须携带正确的
  // 本机 token；未配置 token 直接 403（fail-closed）。GET/无 Origin/可信 Origin 语义不变；
  // 其它 http(s) 来源维持既有 untrusted_origin 403。BLOCK-67 拖出下载（Origin:null +
  // 路由级 token）由路由自己裁决，本门只校验本机头，两者不冲突。
  if (!isBrowserHttpOrigin(origin)) {
    const method = String((req && req.method) || 'GET').toUpperCase();
    if (['POST', 'PUT', 'PATCH', 'DELETE'].includes(method)) {
      const expected = process.env.PETRI_LOCAL_REQUEST_TOKEN;
      const provided = req && req.headers ? req.headers['x-petri-local-request-token'] : undefined;
      if (!timingSafeTokenEqual(provided, expected)) {
        return res.status(403).json({
          status: 'error',
          error: 'local_request_token_required',
          message: '该来源的本地变更请求必须携带正确的 x-petri-local-request-token。',
        });
      }
    }
    return next();
  }
  if (isTrustedDesktopOrigin(origin)) return next();
  return res.status(403).json({
    status: 'error',
    error: 'untrusted_origin',
    message: '该本地接口不接受来自非 Petri 页面来源的请求。',
  });
}

/**
 * Time each request for the Result Studio performance work. Only mounted when
 * PETRI_PERF_PROBE=1; the probe stores a route template, never the real path.
 */
function requestTimingMiddleware(req, res, next) {
  const perfProbe = require('./helpers/devtools/perf-probe');
  const startedAt = process.hrtime.bigint();
  let ttfbMs = null;
  const elapsed = () => Number(process.hrtime.bigint() - startedAt) / 1e6;
  const originalWrite = res.write.bind(res);
  res.write = (...args) => { if (ttfbMs === null) ttfbMs = elapsed(); return originalWrite(...args); };
  res.on('finish', () => {
    if (ttfbMs === null) ttfbMs = elapsed();
    perfProbe.recordRequestTiming({
      method: req.method,
      route: req.route && req.route.path ? `${req.baseUrl || ''}${req.route.path}` : req.path,
      status: res.statusCode,
      ttfbMs,
      totalMs: elapsed(),
    });
  });
  next();
}

function setupBootstrap(app, { db }) {
  app.use(cors({ origin: corsOrigin }));
  app.use(requestIdMiddleware);
  // BLOCK-434 W2 / P0-1：全局 Origin 门必须在 express.json 解析 200MB 请求体之前拦截。
  app.use(rejectUntrustedOrigin);
  app.use(express.json({ limit: '200mb' }));
  if (require('./helpers/devtools/perf-probe').envEnabled()) app.use(requestTimingMiddleware);

  setupAuthRoutes(app, db);
  app.use(localIdentityMiddleware);

  try {
    const { moduleGate } = require('./helpers/approval/permissions');
    app.use(moduleGate);
  } catch (error) {
    // BLOCK-102 P1 — fail-open must be LOUD: without the gate, module
    // permission requests are auto-approved with zero enforcement.
    // L3-5（蓝图 L-22）：仅 LOUD 不够——进程级 degraded 标记 + 健康面可见
    //（不静默回落「自动批准一切」；恢复须重启后重载成功）。
    process.env.PETRI_PERMISSION_GATE_DEGRADED = '1';
    logger.error('[modules] permission gate FAILED TO LOAD — DEGRADED（权限门未生效，健康面可见）', { error: error && error.message });
  }
}

module.exports = {
  requestIdMiddleware,
  localIdentityMiddleware,
  requestTimingMiddleware,
  rejectUntrustedOrigin,
  setupBootstrap,
};
