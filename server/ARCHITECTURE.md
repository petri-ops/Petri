# Petri Desktop 服务层架构（`server/`）

> 最后校准：2026-12-22（基线 `main@f2847ecc6`；系统级六层架构总览见 [`../docs/architecture/petri-architecture-overview-2026-12-17.md`](../docs/architecture/petri-architecture-overview-2026-12-17.md)）。
> G0 永久 `maintained` · G1 进行中（六序按令推进）。

`server/` 是 Petri Desktop 唯一的本地 Node (Express) 业务后端。它不部署到 Web/ECS，不连接 PostgreSQL、OSS 或容器运行时；R/Python 分析经 `@petri/host-executors` 与本地运行时子进程执行。

## 运行拓扑

```text
Electron main (src/)
├── Vite/React SPA (frontend/src/)    直连 REST + SSE（Bearer 本地 token）
└── server/server.js                  唯一本地业务后端
    ├── SQLite (petri.db，单写入方；迁移 src/migrations/ 001–029)
    ├── 本地文件系统（项目 workspace / results / userData）
    ├── AI agent 循环 + MCP registry（listTools/callTool 单入口）
    ├── 内置工具与领域包（server/agent-tools · server/packs）
    └── 共享库 libs/ 与宿主无关 SDK vendor/（19 条包级符号链接 → 7 个独立仓）
```

Electron 主进程负责端口分配、本地 token 注入、生命周期监管与热更新控制面（`@petri/runtime-kit`），不在对话数据路径上。

## 唯一分析事实链

```text
run_tool → registered tool → tool_job → artifact truth
```

- `server/mcp/registry.js` 为 MCP 工具发现与执行唯一入口（`listTools()`/`callTool()`）；`src/mcp-server.js` 仅 stdio 壳，不得声明工具。
- 重操作确认发生在正式执行前；未知工具不得预建 `tool_job`。
- R/Python 执行器写入同一 `tool_jobs` 表；下游步骤只能绑定校验通过的 artifact。
- 不得新增并行任务库、第二套 workflow DB 或绕过 artifact truth 的结果链。

## 目录职责

```text
server/
├── server.js / server-main.js   Express 装配与进程入口
├── boot/                        启动恢复、退出生命周期、事件循环监控
├── bootstrap.js                 本地中间件、request id、权限装配
├── db.js / db/                  SQLite 唯一入口与子模块（含 loop-ledger / schema）
├── agent-runner.js              Agent 对话与工具循环（C 类止损维持）
├── loop-orchestrator.js         Harness 循环编排（C 类止损维持）
├── agent-task-store.js          后台任务存储（+ lifecycle/maintenance/read-model/retry）
├── agent-tools/                 内置 Agent 工具与 tool-defs
├── mcp/                         MCP 注册表与插件脚本执行
├── routes/                      HTTP/SSE 路由（含 harness / scientific-task）
├── domain/                      纯领域逻辑（delivery-manifest、execution-provenance、
│                                evidence-graph-schema、citation-verify、result-* 等）
├── governance/                  治理与真相投影
├── compat/                      兼容与技能注册（skill-registry 等）
├── packs/                       领域包后端（computer/godot/media/model3d/result/svg）
├── helpers/                     内部辅助（新文件入子目录，受 gate:helpers-placement 约束）
├── kernel-protocol/             kernel-protocol v1 宿主适配
├── jobs/ / mobile-gateway/      后台任务与可选移动网关
└── plugin-loader.js / plugin-loader/  插件发现与加载
```

注：原 `shared-backend` 层已于 2026-12-18 彻底移除并纵向归位至 `server/{domain,governance,compat}` 与根级 `libs/`；原 `host/packages` 已于 2026-12-21 扁平迁至根级 `vendor/`（详见 `AGENTS.md` §8 与 `vendor/README.md`）。

## 存储与验证

- 数据库：`better-sqlite3`（单写入方；`028_drop_result_studio_tables.sql` 已移除 10 张 RS 旧表，`029_drop_do_tables.sql` 已移除 5 张 `do_*` 表，`result_annotations` 与 `loop_evidence` 等表保留）。
- 默认 dev 数据目录：`.petri-dev-user-data/data/`（不跟踪 `server/petri.db`）。
- 常用验证：`npm run test:changed`、`npm run docs:check`、`npm run hygiene:check`、`npm run gate:repo-isolation`、`npm run closeout`。
