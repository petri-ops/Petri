/**
 * Route registry — central mount point for all modular API routes.
 * Order matters: registered before legacy server.js endpoints, so
 * Express first-match-wins gives priority to modular versions.
 *
 * 每个路由模块独立 try/catch，一个失败不影响其他路由注册。
 * W5-10（repair-roadmap-2026-12-07）：加载失败不再只 warn——记入 routeLoadFailures
 * （/api/health 暴露 count+清单，readiness=false），主进程探活可据此判定真就绪。
 */
const logger = require('../logger');
const { requireLocalRequestToken } = require('../../libs/libcore/local-request-boundary');
const { isRealpathWithin } = require('../../libs/libcore/path-safe');
const routeLoadFailures = [];

module.exports = async function registerRoutes(app) {
  const routes = [
    ['Health', () => {
      const db = require('../db').getDatabase();
      const version = require('../package.json').version;
      // W5-10：写探针（30s TTL 缓存）——health 只读 SELECT 1 恒绿但写路径断裂
      //（磁盘满/锁死）时是假绿。探针=专用单行表 REPLACE 写+删，成本可忽略。
      let writeProbeCache = { at: 0, ok: false };
      const runWriteProbe = () => {
        try {
          db.exec('CREATE TABLE IF NOT EXISTS health_probe (id INTEGER PRIMARY KEY CHECK (id = 1), ts TEXT NOT NULL)');
          db.prepare('REPLACE INTO health_probe (id, ts) VALUES (1, ?)').run(new Date().toISOString());
          return true;
        } catch {
          return false;
        }
      };
      const writeProbeOk = () => {
        if (Date.now() - writeProbeCache.at > 30_000) {
          writeProbeCache = { at: Date.now(), ok: runWriteProbe() };
        }
        return writeProbeCache.ok;
      };
      // W5-10：磁盘余量（fs.statfs，Node ≥18.15；不可用平台返回 null 不判红）。
      const diskFreeBytes = () => {
        try {
          const dataDir = process.env.PETRI_LOCAL_DATA_DIR || process.cwd();
          const st = require('fs').statfsSync(dataDir);
          return st.bavail * st.bsize;
        } catch {
          return null;
        }
      };
      app.get('/api/health', (_req, res) => {
        let dbOk = false;
        try {
          dbOk = Boolean(db.prepare('SELECT 1').get());
        } catch { /* fail-soft: best-effort cleanup/optional lookup/idempotent DDL */ }
        const writeOk = writeProbeOk();
        const freeBytes = diskFreeBytes();
        const diskOk = freeBytes === null ? null : freeBytes > 200 * 1024 * 1024; // <200MB 判红
        const routeFailures = [...routeLoadFailures];
        const readiness = dbOk && writeOk && routeFailures.length === 0 && diskOk !== false;
        // BLOCK-457 P3 — 实例身份三字段：Electron main 探活据此判定 attach（同
        // dataDir）/spawn（异源或旧版缺字段）。旧版后端无这三字段 → 身份无法核实
        // → 一律不 attach（宁 spawn 不误认领）。
        const { buildHealthShape } = require('../../libs/libcore/health');
        // A5 C 先行：supervisor 观测细节只读取值（零控制面），additive 字段。
        const { supervisorHealthShape } = require('../helpers/runtime/external-supervisor');
        res.json({
          ...buildHealthShape({ service: 'petri-r', readiness, details: { db_ok: dbOk, write_probe_ok: writeOk } }),
          supervisorSnapshot: supervisorHealthShape().details,
          // 原 server-main legacy health 面字段，去重后并入唯一注册点（运维/探针可见）。
          permissionGateDegraded: process.env.PETRI_PERMISSION_GATE_DEGRADED === '1',
          version,
          db_ok: dbOk,
          write_probe_ok: writeOk,
          disk_free_bytes: freeBytes,
          disk_ok: diskOk,
          route_load_failures: routeFailures,
          instanceId: process.env.PETRI_INSTANCE_ID || null,
          pid: process.pid,
          dataDir: process.env.PETRI_LOCAL_DATA_DIR || null,
        });
      });
    }],
    // Web-only 路由已移除（desktop 前端/copilot 不调用）：ai-report、ai-review、
    // analytics、admin-ops、admin-compute、admin-users、observability。
    // W5-12（repair-roadmap-2026-12-07）排水端点：主进程关停前先调它——后端走
    // connection.js 退出收敛（checkpoint(TRUNCATE)+close）再 exit，Windows 上不再被
    // TerminateProcess 硬杀跳过收尾。响应先落、100ms 后自退（排在既有 will-quit 收敛链上）。
    ['Drain shutdown', () => {
      app.post('/api/_internal/shutdown', requireLocalRequestToken, (req, res) => {
        res.json({ ok: true, draining: true });
        const graceful = req.app && req.app.locals && req.app.locals.gracefulShutdown;
        if (typeof graceful === 'function') {
          setImmediate(() => graceful('http_shutdown'));
        } else {
          setTimeout(() => process.exit(0), 150);
        }
      });
    }],
    // RUNTIME-HOTSWAP P3/P4 — 主进程内部面（强制本机 token 鉴权，P0-1）：
    //   GET  /api/_internal/activity → 全局在途工作计数（idle 边界切换判据）
    //   POST /api/_internal/snapshot → SQLite 在线 backup 到白名单目录（切换前快照）
    ['Runtime hotswap internals', () => {
      const pathMod = require('path');
      const fsMod = require('fs');
      const db = require('../db').getDatabase();
      const SNAPSHOT_EXTS = new Set(['.db', '.bak', '.sqlite']);
      const allowedSnapshotRoots = () => {
        const roots = [];
        if (process.env.PETRI_RUNTIME_STORE_ROOT) {
          roots.push(pathMod.join(process.env.PETRI_RUNTIME_STORE_ROOT, 'snapshots'));
        }
        if (process.env.PETRI_LOCAL_DATA_DIR) {
          const dataDir = pathMod.resolve(process.env.PETRI_LOCAL_DATA_DIR);
          roots.push(dataDir, pathMod.join(dataDir, 'snapshots'), pathMod.join(dataDir, 'backups'));
          roots.push(pathMod.join(pathMod.dirname(dataDir), 'runtimes', 'snapshots'));
        }
        if (db && typeof db.name === 'string' && db.name && db.name !== ':memory:') {
          roots.push(pathMod.dirname(pathMod.resolve(db.name)));
        }
        return [...new Set(roots)];
      };
      app.get('/api/_internal/activity', requireLocalRequestToken, (_req, res) => {
        try {
          const agentTasks = require('../agent-task-store');
          const approvalRequests = require('../helpers/approval-request-store');
          const { countRunningBackgroundProcesses } = require('../helpers/agent/workspace-tools-internals');
          const one = (sql) => {
            try { return Number(db.prepare(sql).get().n) || 0; } catch { return 0; }
          };
          const tasks = agentTasks.countRunningAgentTasks(null);
          const counts = {
            primaryTasks: tasks.primary,
            subagentTasks: tasks.subagent,
            toolJobsRunning: one("SELECT COUNT(*) AS n FROM tool_jobs WHERE is_test_run = 0 AND status = 'running'"),
            toolJobsPending: one("SELECT COUNT(*) AS n FROM tool_jobs WHERE is_test_run = 0 AND status = 'pending'"),
            approvalsPending: approvalRequests.countPendingApprovals(),
            backgroundProcesses: countRunningBackgroundProcesses(),
          };
          const total = Object.values(counts).reduce((sum, n) => sum + (Number(n) || 0), 0);
          res.json({ ok: true, counts, total, fetchedAt: new Date().toISOString() });
        } catch (e) {
          res.status(500).json({ ok: false, error: e && e.message });
        }
      });
      app.post('/api/_internal/snapshot', requireLocalRequestToken, async (req, res) => {
        try {
          const target = req.body && typeof req.body.targetPath === 'string' ? req.body.targetPath : '';
          if (!target || !pathMod.isAbsolute(target)) {
            return res.status(400).json({ ok: false, error: 'target_path_required' });
          }
          if (!SNAPSHOT_EXTS.has(pathMod.extname(target).toLowerCase())) {
            return res.status(403).json({ ok: false, error: 'snapshot_target_not_allowed' });
          }
          const resolvedTarget = pathMod.resolve(target);
          const permitted = allowedSnapshotRoots().some((root) => {
            const insideLexical = resolvedTarget.startsWith(pathMod.resolve(root) + pathMod.sep);
            if (!insideLexical) return false;
            return isRealpathWithin(root, resolvedTarget).ok;
          });
          if (!permitted) {
            return res.status(403).json({ ok: false, error: 'snapshot_target_not_allowed' });
          }
          fsMod.mkdirSync(pathMod.dirname(resolvedTarget), { recursive: true });
          await db.backup(resolvedTarget);
          return res.json({ ok: true, path: resolvedTarget, bytes: fsMod.statSync(resolvedTarget).size });
        } catch (e) {
          return res.status(500).json({ ok: false, error: e && e.message });
        }
      });
    }],
    // G0-RS-P4R baseline capture; self-disables unless PETRI_PERF_PROBE=1.
    ['Perf probe', () => require('./perf-probe')(app)],
    // BLOCK-223 — 退出摘要只读面（运行/排队 tool_jobs、pending 审批、运行中任务、后台进程）
    ['App activity', () => require('./app-activity')(app)],
    // BLOCK-229 — 电脑控制 sidecar 状态/探针（只读；不含控制动作）
    ['Computer use', () => require('./computer-use')(app)],
    // BLOCK-269 — 浏览器连接器 REST 面（与 agent 工具同源执行面 + action-result 回传）
    ['Browser connector', () => require('./browser-connector')(app)],
    ['AI conversations', () => require('./ai-conversations')(app)],
    ['AI memory', () => require('./ai-memory')(app)],
    ['AI admin', () => require('./ai-admin')(app)],
    ['AI plans', () => require('./ai-plans')(app)],
    ['AI misc', () => require('./ai-misc')(app)],
    ['Events bus', () => require('./events-bus')(app)],
    ['AI legacy', () => require('./ai-legacy')(app)],
    ['AI progress', () => require('./ai-progress')(app)],
    ['Data CRUD', () => { app.use('/api/data', require('../api-data')); }],
    ['Files', () => require('./files')(app)],
    ['SSH projects', () => require('./ssh-projects')(app)],
    ['Knowledge', () => require('./knowledge')(app)],
    ['Feature flags', () => require('./feature-flags')(app)],
    // BLOCK-200 P0-1：键位读写面（写侧过 shared-config 注册表守卫，拒则 400+diagnostics）
    ['Keymap', () => require('./keymap')(app)],
    // BLOCK-201 W2：设置全景导出/导入/按区重置（只覆盖注册表 6 族；凭据永不进导出）
    ['Config transfer', () => require('./config-transfer')(app)],
    // BLOCK-202 W3：网络代理与运行时策略（代理需重启生效；审批默认档位/并发深度/工具曝光）
    ['Runtime config', () => require('./runtime-config')(app)],
    // Must precede Harness: harness.js retains the legacy
    // GET /api/loop/:loopRunId catch-all, which would otherwise swallow
    // /runs, /session-summary, /iterations, /recovery, etc.
    ['AI Loop API', () => require('./ai-loop').registerAiLoopRoutes(app)],
    ['Harness', () => require('./harness')(app)],
    ['Tools', () => require('./tools')(app)],
    // item 83 — 生成产物会话区预览的受控读面（dataDir/generated，fail-closed）。
    ['Generated file', () => require('./generated-file').registerGeneratedFileRoutes(app)],
    // item 88 第三波 — wb 目标/任务只读投影面（总览目标树数据源；只读，写入面归 store）。
    ['Wb overview', () => require('./wb-overview').registerWbOverviewRoutes(app)],
    ['Storage capabilities', () => require('./storage-capabilities').registerStorageCapabilitiesRoute(app)],
    // item 90 阶段二：Result Studio 物理删除后，共享批注路由独立挂载 /api/annotations（PDF/文件/速记批注零回归）
    ['Annotations', () => require('./annotations').register(app)],
    // NEXT-04A — 3D/Blender 只读能力探测（构建/渲染/导出仍走 agent tools）
    ['Model 3D', () => require('./model3d')(app)],
    // BLOCK-342 W1 — SVG 编辑器读写面（与 agent 的 svg_inspect/svg_edit 同一套实现）
    ['SVG editor', () => require('./svg')(app)],
    ['Feedback', () => require('./feedback')(app)],
    // BLOCK-246 C13：速记板（用户资产旁路表；上限/清洗单源在 server/domain/scratchpad-store）
    ['Scratchpad', () => require('./scratchpad')(app)],
    // BLOCK-256 Q7：目标 + 定时任务（goal 状态机/预算；schedule runner 复用 POST /api/ai/agent）
    ['Automation', () => require('./automation')(app)],
    // BLOCK-246 C4：逐条回复的赞/踩（模型质量信号；与 feedback 意见箱分表）
    ['Message ratings', () => require('./message-ratings')(app)],
    ['AI chat', () => require('./ai-chat')(app)],
    ['AI agent', () => require('./ai-agent')(app)],
    ['Kernel protocol', () => require('./kernel-protocol')(app)],
    ['AI settings', () => require('./ai-settings-api').registerAiSettingsRoutes(app)],
    // BLOCK-70：手机远程同步管理面（桌面端本机 REST；移动面本体在 mobile-gateway 独立实例）。
    ['Mobile sync admin', () => require('./mobile-admin')(app)],
    // BLOCK-85：格物联邦协作节点管理面（指挥席侧；对端执行面本体在对端格物的 gateway）。
    ['Federation admin', () => require('./federation-admin')(app)],
    // BLOCK-86 L1：多端用户偏好（主题/字号/强调色服务端化——全端同步）。
    ['User prefs', () => require('./user-prefs')(app)],
    // BLOCK-166 P2：Gen UI widgetState 持久化（D4；桌面侧经 REST 读写——dev 主进程
    // 不进程内开 better-sqlite3，P0 prepare 的 REST 先例同款）。
    ['Gen UI widget state', () => require('./gen-ui')(app)],
    // BLOCK-87 L4：投影页面数据 HTTP 化（Skills 清单 / 已装插件——投影环境替代 IPC）。
    ['Projection data', () => require('./projection-data')(app)],
    // BLOCK-156 P2：MCP 客户端管理面（扩展中心 MCP 货架；连接与 agent 同进程）。
    // 挂载即异步拉起 autoConnect server（fire-and-forget，不阻塞 boot）。
    ['MCP client', () => {
      require('./mcp-client').registerMcpClientRoutes(app);
      void require('../mcp/client-manager').autoConnectConfigured().catch(() => {});
    }],
    // BLOCK-206（W7a）：子智能体 profile 读写面（声明式派发缺省）
    ['Subagent profiles', () => require('./subagent-profiles').registerSubagentProfileRoutes(app)],
    // BLOCK-207（W7b）：项目信任级读写面（accessMode 天花板 + 审计）
    ['Trust policy', () => require('./trust-policy').registerTrustPolicyRoutes(app)],
    // BLOCK-209（W7d）：外部 Agent 配置导入预览（只读、零写入）
    ['External agent import', () => require('./external-import').registerExternalImportRoutes(app)],
    // BLOCK-210（W7e）：留存/归档配置 + 迁移计划预览（不执行搬迁）
    ['Data retention', () => require('./data-retention').registerDataRetentionRoutes(app)],
    // EVO-4 bugfix：harness 自进化证据只读端点（后端 ABI 正确读 DB，主进程经 REST 转发）
    ['Lesson evidence', () => require('./lesson-evidence')(app)],
    // QODER-J2：技能自进化建议（本地 lessons 审计→建议草案；忽略走独立账本；不自动建任务）
    ['Skill suggestions', () => require('./skill-suggestions')(app)],
    // UPG-P2-03：Learning loop（本地 opt-in 采集 / 人工批准候选 / 版本化评测报告）
    ['Learning loop', () => require('./learning-loop')(app)],
    // QODER-L6：插件生命周期/权限审计统一（只读投影 + 追加 JSONL；不碰凭据）
    ['Plugin lifecycle audit', () => require('./plugin-lifecycle-audit')(app)],
  ];

  for (const [name, fn] of routes) {
    try {
      await fn();
    } catch (e) {
      logger.warn(`[routes] ${name} failed`, { error: e && e.message });
      // W5-10：失败不再只 warn——进 routeLoadFailures，/api/health 暴露并把
      // readiness 翻 false（主进程探活据 payload.readiness 判真就绪，见 waitForBackendHealthy）。
      routeLoadFailures.push({ name, message: String((e && e.message) || e) });
    }
  }
};

// W5-10：供测试与诊断面读取（同进程单例语义）。
module.exports._routeLoadFailures = routeLoadFailures;
