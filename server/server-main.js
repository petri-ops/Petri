/**
 * Petri R Execution Server
 *
 * A lightweight Express server that accepts R code via POST,
 * executes it in a child Rscript process, and returns stdout + plot images.
 *
 * Usage:
 *   cd petri-server && npm install && npm start
 *
 * API:
 *   POST /api/run
 *   Body: { "code": "print(1+1)" }
 *   Response: { "status": "success", "stdout": "...", "images": ["data:image/png;base64,..."] }
 *
 * BLOCK-457 P2 — 本文件是 server 主体（原 server.js 全体内容，零逻辑改动搬运）。
 * 入口已是 server.js 薄 bootstrap：端口试绑成功后才 require 本文件，并把已绑定
 * 的 net.Server 作为 portHandle 传入（零竞窗收编）。绑定失败时本文件根本不会被
 * 加载——模块加载期的全部副作用（initSchema / 启动清扫 / 插件装配）对「第二个
 * 后端」结构性不可达（缺陷史见 docs/block-457-dev-single-backend-ownership-plan.md §0）。
 */

module.exports = function startPetriServer(portHandle) {

// BLOCK-520 P0 OB-004/007：进程级错误统一落盘（console.error 桥接 +
// unhandledRejection/uncaughtException 必触 error-log，E-019）。装在最前以覆盖
// 模块加载期错误；server.js 端口守卫路径刻意不装（需保持 dataDir 零副作用契约）。
const { installConsoleErrorBridge, installProcessErrorHandlers } = require('../libs/libcore/error-log');
installConsoleErrorBridge();
// A5 C 先行：外部监督器只观测不动作。先装留痕钩子，确保异常退出在 error-log
// 的 exit(1) 之前已写 incident + metrics + 告警；不改 error-log 退出语义。
const { installSupervisorProcessHooks } = require('./helpers/runtime/external-supervisor');
installSupervisorProcessHooks();
installProcessErrorHandlers();
const logger = require('../vendor/kernel-adapters/lib/logger');

const express = require('express');

const fs = require('fs');
const path = require('path');

// Scientific analysis runs through the tools routes and tool_job persistence.
// BLOCK-328 加载期守卫（327 取证收口防线①）：必须在 require('./db') 之前 require——
// 记录加载基准，db 加载完成后 reportLoadBlock() 把加载期同步 busy 等待（监控盲区）变成可见。
require('./helpers/runtime/early-loop-guard');
const cacheManager = require('./cache-manager');
// BLOCK-10 retention + lifecycle 闭包期望 better-sqlite3 实例（.prepare / .close），
// 而 db.js 默认导出是 wrapper 对象（{...exports, db, getDatabase}）。两者解构出来
// 不一致会让 retention-purge 全部失败 + lifecycle.db.close silently no-op。
// 统一通过 destructure 取底层 better-sqlite3 实例。
const { db } = require('./db');
require('./helpers/runtime/early-loop-guard').reportLoadBlock(); // BLOCK-328：db require 链（含 initSchema 同步 busy 等待）耗时告警
const config = require('./config');
const { recordFunnelEvent } = require('./helpers/observability/funnel-log');

// BLOCK-202 W3 — 网络代理与自签 CA：把持久化配置写入进程 env（Node 只在启动时读取
// NODE_USE_ENV_PROXY / HTTP(S)_PROXY / NODE_EXTRA_CA_CERTS），故必须在任何出站前执行一次。
try {
  require('./helpers/web/network-config').applyNetworkEnv();
} catch (e) {
  logger.warn('[block202] network env apply skipped:', e && e.message);
}

// A-009: pull the petri-server port fallback from env-coordinator instead of
// duplicating the literal default here. setupDesktopEnv() in the Electron
// main process always overwrites R_SERVER_PORT before this module is
// reached, so the canonical default (3001) is only consulted when petri-server
// is launched as a standalone child process.
const { getBackendPort } = require('../libs/libcore/backend-ports');

// 桌面版：注册执行器 + 存储适配器（必须在路由之前）
try {
  require('./boot/init-shared-backend').initSharedBackend();
} catch (e) {
  logger.error('[server] libcore init FAILED — storage/executor adapters unavailable (BLOCK-102 P1):', e.message);
}

// 断点1：把 petri-server 自己的 config + ai-usage 实现注入 libcore barrel。
// 这样执行器/storage 读 config-helper.getConfig() 拿到真 config（不走 env fallback），
// llm-providers 调 aiUsageHelper.recordAiUsage() 能真正写库。
// 注意：require('../libs/libcore') 走相对路径解析到 libs/libcore/index.js barrel。
try {
  const aiUsageImpl = require('./helpers/model/ai-usage');
  require('../libs/libcore').configure({
    getConfig: () => require('./config'),
    recordAiUsage: aiUsageImpl.recordAiUsage,
    estimateCostCNY: aiUsageImpl.estimateCostCNY,
  });
} catch (e) {
  logger.error('[server] libcore configure FAILED — ai-usage/config injection broken (BLOCK-102 P1):', e.message);
}

// petri-server 是独立子进程，不共享 Electron 主进程的插件 Map。使用与 MCP
// 相同的 built-in / installed / development 三源发现，确保 HTTP 执行路径
// 也能拿到 requiresBundle 等完整插件契约。
try {
  // BLOCK-395 B-18 — 三源路径解析收敛到唯一加载器（与 mcp/registry.js 同源）。
  // 注意：pack 的 enabled===false 整包启停（BLOCK-157 用户裁决）仍由下方 packSourcesFromPacks
  // 独立处理，不随 registry 的 computePluginSources 合并——两者职责不同，强行合并会破坏裁决。
  const { builtInDir, installedDir, developmentDirs } = require('./plugin-loader').resolveDefaultPluginSources();
  const packSourcesFromPacks = [];
  // BLOCK-84：已装领域包接线——packs 记录的每个包追加为 installed 插件源 + 工具注册文件（零包=零行为 additive）。
  try {
    const packRegistryModule = require(path.join(__dirname, 'domain', 'pack-registry.js'));
    const dataDir = process.env.PETRI_LOCAL_DATA_DIR;
    if (dataDir) {
      const toolRegistryModule = require('./tool-registry');
      for (const installedPack of packRegistryModule.readInstalledPacks(dataDir)) {
        // BLOCK-157 加映（UI-481）— 整包启停：停用包整体不接线（插件源与
        // tool-registry 注册都不生效 → run_tool/MCP/catalog 天然不出现；启用免重装）
        if (installedPack.enabled === false) {
          logger.info('[pack-registry] pack disabled by user, skipping: ' + installedPack.packId);
          continue;
        }
        const packPluginsDir = path.join(installedPack.packRoot, 'plugins');
        if (fs.existsSync(path.join(packPluginsDir, 'installed.json'))) {
          logger.info('[pack-registry] wiring installed pack: ' + installedPack.packId);
          packSourcesFromPacks.push({ type: 'installed', root: packPluginsDir, required: false });
        }
        toolRegistryModule.registerDomainToolsFile(path.join(installedPack.packRoot, 'registry', 'tool-registry.json'));
      }
    }
  } catch (e) {
    logger.warn('[pack-registry] pack wiring failed:', e.message);
  }

  // BLOCK-84：三源 + 已装领域包源 = 单次多源装载（避免多次调用互相清除）
  require('./plugin-loader').loadFromSourcesArray([
    { type: 'builtin', root: builtInDir },
    { type: 'installed', root: installedDir },
    ...developmentDirs.map((root) => ({ type: 'development', root })),
    ...packSourcesFromPacks,
  ]);
} catch (e) {
  logger.error('[server] plugin-loader init FAILED — plugins unavailable (BLOCK-102 P1):', e.message);
}

const app = express();

// BLOCK-102 P3 — Host 白名单（DNS rebinding 防护）：:3001 只绑定回环，但恶意
// 网页可将自有域名 A 记录指向 127.0.0.1 使浏览器请求变成同源——无 Origin 头、
// 带 desktop-local 常量即可全量调用本地 API（含本地执行与隧道配置面）。
// 只放行 localhost/127.0.0.1（任意端口）；本应用不服务其它 Host。
const ALLOWED_HOST_RE = /^(localhost|127\.0\.0\.1)(:\d+)?$/i;
app.use((req, res, next) => {
  const host = String(req.headers.host || '');
  if (!ALLOWED_HOST_RE.test(host)) {
    res.status(403).json({ ok: false, error: 'invalid_host', message: 'Host 不在允许列表' });
    return;
  }
  next();
});

// 进程级错误处理器已由文件顶部的 installProcessErrorHandlers() 统一注册
// （含 L3-5 exit(1) 受控重启语义）；此处不重复注册。

// 启动恢复（服务重启时标停 stalled analysis / tool_jobs / LoopRun）— H2 抽出至 boot/startup-recovery.js。
require('./boot/startup-recovery').runStartupRecovery({ dbMod: require('./db'), logger });

// A-009: single source of truth via env-coordinator.getBackendPort('r').
// Behaviour-equivalent: previously this site hardcoded a fallback default
// (3003); now reads env-coordinator's canonical helper, which returns 3001
// by default (the same value preload.js + backend-health.js already used as
// fallback). Electron's main process always sets process.env.R_SERVER_PORT
// before this module is reached, so the default is only hit in standalone
// mode.
const PORT = getBackendPort('r');
const TEMP_DIR = config.tempDir || '/tmp/petri-tmp';

// Ensure temp directory exists
if (!fs.existsSync(TEMP_DIR)) {
  fs.mkdirSync(TEMP_DIR, { recursive: true });
}

// Desktop middleware bootstrap (CORS, JSON body, request id, local identity,
// module permissions).
const { setupBootstrap } = require('./bootstrap');
setupBootstrap(app, { db });

// ============================================================
// Backend exit lifecycle（E-017 + PR-006）— HOST-REMAINING-REFACTOR H2 抽出至 boot/exit-lifecycle.js；
// 调用位置保持原处（在 listen 之前注册信号/退出监听；httpServer 经 getter 延迟解析）。
// ============================================================
const { installBackendExitLifecycle } = require('./boot/exit-lifecycle');
const { shutdown: gracefulShutdown } = installBackendExitLifecycle({
  db,
  getHttpServer: () => httpServer,
  onShutdown: async () => {
    try { await require('./db/sqlite-worker-pool').closeSqliteWorkers(); } catch { /* best-effort */ }
    try { require('./helpers/agent/workspace-tools-internals').terminateAllBackgroundProcesses(); } catch { /* best-effort */ }
    try { await require('./mcp/client-manager').closeAll(); } catch { /* best-effort */ }
  },
});
app.locals.gracefulShutdown = gracefulShutdown;

// ============================================================
// Retention sweeper (PR-001 closeout). Same scheduling shape as
// cacheManager (recursive setTimeout, unref'd). Failures are logged via
// console.warn — never swallowed — and re-tried on the next tick.
// ============================================================
try {
  const { scheduleRetentionSweep } = require('./jobs/retention-sweeper');
  scheduleRetentionSweep({ db });
  // PL-6a — stale-running 兜底对账器：进程内无 owner 且心跳超时的 running 行
  // 标 failed（兜死终态持久化失败的滞留路径）；owner 在场一律不动（防误杀长跑）。
  const { scheduleStaleRunningReconciler } = require('./helpers/task/stale-running-reconciler');
  // A5：心跳超时由既有对账器在真收口时只读通知；不新增巡检、不改对账语义。
  const { observeHeartbeatTimeout } = require('./helpers/runtime/external-supervisor');
  scheduleStaleRunningReconciler({
    db,
    onHeartbeatTimeout: ({ sessionKey }) => observeHeartbeatTimeout({ sessionKey }),
  });
} catch (e) {
  logger.warn('[retention] scheduler not started:', e && e.message ? e.message : e);
}

// MODULES_PRECEDENCE_v1 — modular routes register here, BEFORE all legacy
// endpoints below. Express uses first-match-wins, so new versions automatically
// supersede old code in routes/ without needing to comment out the legacy.
try {
  require('./routes')(app);
} catch (e) {
  logger.warn('[modules] route registry failed to load:', e && e.message);
}

// item98：/api/health 唯一注册点已下沉到 routes/index.js（含 db_ok / 实例身份 /
// permissionGateDegraded）；此处 legacy 重复注册删除，避免两处契约漂移。

// BLOCK-520 P1 OB-003 / P0-1 — 进程内 metrics 快照（强制本机 token 鉴权）
const { requireLocalRequestToken } = require('../libs/libcore/local-request-boundary');
app.get('/api/_internal/metrics', requireLocalRequestToken, (_req, res) => {
  const { getMetricsSnapshot } = require('../libs/libcore/metrics');
  res.json(getMetricsSnapshot());
});

// BLOCK-511 S3.4 — Express 4 全局错误中间件（async handler 经 asyncHandler 转交 next(err)
// 后统一返回 JSON 5xx，消除 await 异常导致的请求悬挂）。必须挂在所有业务路由之后。
require('./helpers/runtime/async-handler').installErrorMiddleware(app);

// Start cache cleanup scheduler (runs daily at 03:00)
try {
  cacheManager.startScheduler();
} catch (e) {
  logger.error('cache scheduler error:', e.message);
}

// ============================================================
// ============================================================
// AI Chat API (streaming) — helpers + globalThis bridge extracted to ai-bridge.js
// ============================================================
const { setupAiBridge } = require('./ai-bridge');
setupAiBridge({ tempDir: TEMP_DIR });
// UPG-P1-01 Harness v2：服务重启后 resume 可能是首个请求（chat 懒加载路径尚未触达）；
// 在 ai-bridge/计划表等基础 schema 就绪后装载 agent-runner 组合根（注册 kernel-registry），
// 避免冷 resume 未注册失败（顺序在 ai-bridge 之后，确保 plans.js 的补列 ALTER 能命中已建表）。
try { require('./agent-runner'); } catch (e) { logger.warn('[p1-01] agent-runner preload failed:', e && e.message); }

// buildSystemPrompt — moved to helpers/system-prompt.js

// /api/ai/chat — moved to routes/ai-chat.js

// ── Event-loop block monitor（H2 抽出至 boot/event-loop-monitor.js）──
require('./boot/event-loop-monitor').startEventLoopMonitor({ logger });

// BLOCK-457 P2 — listen 改为收编 bootstrap 已绑定的 handle（零竞窗：port-guard
// 持有的 socket 直接移交 HTTP server，不经历「释放→重绑」窗口期）。
// 形态注意：server.listen(handle[, callback]) 的 handle 直接传 net.Server 实例
// （Node 文档「handle can be a server or a socket」）；{ handle } 包装形态不接受。
const httpServer = app.listen(portHandle, () => {
  logger.info(`🧬 Petri R Server running on port ${PORT}`);
  logger.info(`   POST http://localhost:${PORT}/api/run`);
  logger.info(`   GET  http://localhost:${PORT}/api/health`);
  // L1-3（蓝图 L-52）：token 门激活时把每 boot 随机 token 落 0600 文件——
  // 供无 Origin 的本地脚本/dev-verify 流读取（同用户可读，跨用户不可读）。
  try {
    if (process.env.PETRI_LOCAL_REQUEST_TOKEN) {
      const { resolveDataDir } = require('../libs/libcore/data-paths');
      const tokenFile = path.join(resolveDataDir(), 'local-request-token');
      fs.writeFileSync(tokenFile, `${process.env.PETRI_LOCAL_REQUEST_TOKEN}\n`, { mode: 0o600 });
    }
  } catch (e) {
    logger.warn('[local-request-token] token 文件落盘失败（0600 best-effort）:', e && e.message ? e.message : e);
  }
  // BLOCK-186：后端就绪即本机 app_started 落本地漏斗台账（best-effort，永不阻塞监听）。
  recordFunnelEvent('app_started');
  // BLOCK-256 Q7 — 定时任务 runner（10s；复用 POST /api/ai/agent，不建第二执行器）
  try {
    const { startScheduleRunner } = require('./helpers/automation/automation-runner');
    startScheduleRunner({ baseUrl: `http://127.0.0.1:${PORT}` });
  } catch (e) {
    logger.warn('[automation-runner] not started:', e && e.message ? e.message : e);
  }
});

// ── BLOCK-70：手机远程同步 mobile-gateway（additive，默认关闭）────────────
// 配置/环境双开关（PETRI_MOBILE_ENABLED / <dataDir>/mobile/gateway.json）。
// 关闭态零行为：不监听、不建实例；启动失败不影响主后端。
try {
  const { startMobileGateway } = require('./mobile-gateway');
  const mobileDataDir = process.env.PETRI_LOCAL_DATA_DIR;
  if (mobileDataDir) {
    const gatewayRoutes = (mobileApp) => {
      require('./routes/ai-conversations')(mobileApp);
      require('./routes/ai-agent')(mobileApp);
      require('./routes/tools')(mobileApp);
    };
    const gateway = startMobileGateway({
      dataDir: mobileDataDir,
      mountRoutes: gatewayRoutes,
      // S-07：全量路由注册表由组合根注入（mobile-gateway 不反向 require routes）
      mountFullRoutes: (mobileApp) => require('./routes')(mobileApp),
    });
    if (!gateway.started) logger.info('[mobile-gateway] disabled (default off)');
    // BLOCK-145 D1（BK-08 根因修复）：隧道引导移出冷启动关键路径——listen 注册后的
    // 下一轮 event loop 异步触发（管理器内部清场链亦已异步化）。引导失败只如实记
    // 日志，隧道是增强门而非关键路径，任何失败都不影响主后端服务。
    setImmediate(() => {
      try {
        const { getTunnelManager } = require('./mobile-gateway/tunnel');
        const tunnelStatus = getTunnelManager(mobileDataDir).startIfEnabled();
        if (tunnelStatus.enabled) logger.info(`[mobile-tunnel] ${tunnelStatus.state} → ${tunnelStatus.host}:${tunnelStatus.remotePort}`);
      } catch (e) {
        logger.error('[mobile-tunnel] boot failed (non-fatal, tunnel stays down):', e && e.message);
      }
    });
  } else {
    logger.info('[mobile-gateway] skipped: PETRI_LOCAL_DATA_DIR not set');
  }
} catch (e) {
  logger.error('[mobile-gateway] FAILED TO START — mobile/federation doors down (BLOCK-102 P1):', e && e.message);
}

};
