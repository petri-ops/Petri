---
capability: milestone-3-perf-isolation
status: completed
goal: 将高耗时 SQLite 批量写入、FTS/向量混合检索与 Git 工作树扫描下沉至 Worker 线程，并为高频终端输出流提供 Electron MessagePort 直连微合并通道，消除事件循环阻塞。
acceptance:
  - SQLite 读写双 Worker 串行写入/FTS/向量检索与同步回落测试、Git 扫描 Worker 与 single-flight 合并测试、终端 MessagePort 微合并/分片/ack 测试、preload 一致性与退出回收契约、事件循环前后实测基准、影响面与全套静态/治理门禁。
reopen: 若将 IPC MessagePort 扩展到其他高频流（大 Diff/Agent 流）或把 SQLite 主连接整体迁入 utilityProcess，须另行评审。
---
# 里程碑 3 · 性能按需隔离（Worker 线程与 MessagePort）

M3-PERF-ISOLATION-2026-12-27 · completed · P1

2026-12-27 用户发令「开工。」→ 完成实现、HK-01 回归与事件循环阻塞实测基准，0 新依赖、0 棘轮放宽；基准证据见 [acceptance/m3-perf-isolation-2026-12-27/benchmark.json](../acceptance/m3-perf-isolation-2026-12-27/benchmark.json)。

2026-12-27 用户发令「开工。」。承接[交接 §5](./handoff-2026-12-27.md)与[对标参考 §3.1–§3.2](./industrial-agent-desktop-benchmark-2026-12-27.md)，单包串行。未知 `CLAUDE-2.md` 不触碰。G0 永久 maintained · G1 进行中（六序按令推进）。

## 范围与验收

1. **SQLite 单写入 + 只读检索双 Worker 隔离（`server/db/sqlite-worker.js` + `server/db/sqlite-worker-pool.js`）**：
   - 抽出纯计算模块 `server/helpers/knowledge/knowledge-search-pure.js`（`vecFromBuf` / `cosineSim` / `splitQueryTokens` / `isShortToken` / `ftsQueryFromTokens`），由同步检索与只读 Worker 共用（G5 单一真源）。
   - `writer` 角色串行化知识库批量入库（`ingestKnowledgeChunks`）与通用批量写事务（`runWriteBatch`）；`reader` 角色执行只读 `knowledgeSearchScan`（余弦向量扫描 + FTS5 trigram `MATCH` + `<3` 字符短词 `LIKE` 兜底）。
   - 接线 `server/helpers/knowledge-ingest.js`、`server/helpers/knowledge-space.js`、`server/server-main.js`（关停排水）与 `server/db/connection.js`（`closeDatabase` 同步回收句柄）；Worker 不可用或内存库时自动回落既有同步路径，保留全部导出面。
2. **Git 工作树扫描 Worker 隔离（`server/domain/git-adapter/git-scan-worker.js` + `src/ipc/working-tree-review/git-scan-client.js`）**：
   - Worker 位于 `server/domain/git-adapter/`（打包态位于 `extraResources` 解包目录，经 `resolveCore` 定位，不触碰 `server/domain/git-adapter.js`）。
   - 将 `src/ipc/working-tree-review.js` 中 `git:working-tree-status`、`git:shortstat`、`git:working-tree-diff` 三条只读高频扫描下沉至 Worker 线程，带同参 single-flight 合并与 `GitAdapterError` 序列化还原，失败回落同步。
3. **高频终端流 Electron `MessagePort` 直连通道（`src/ipc/terminal-stream-port.js` + `src/ipc/terminal.js` + `src/ipc/channels.js` + `src/preload.template` → `src/preload.js`）**：
   - 新增通道 `terminal:attach-stream-port` 与 `terminal:stream-port`，走全局 sender 信任门并二次复核 sender 存活。
   - 支持 8ms / 32 KiB 微合并、>64 KiB 分片与 `seq/ack` 流控；退出事件前 flush 保证末批 stdout 先于退出提示到达；未附着端口时透明回落既有 `terminal:data`。
4. **先测后验与前后实测基准**：
   - 新增 HK-01 测试 `test/m3-perf-isolation.test.mjs`，登记 `test/impact-map.json`；
   - 产出事件循环阻塞实测前后对比证据 `acceptance/m3-perf-isolation-2026-12-27/benchmark.json`；
   - 覆盖 `knowledge-space`、`single-db-shutdown`、`preload-generated`、`nso-w2-ipc-trust`、`w7-03-child-env-sanitization`、`block409-l5-structure`、`silent-catch-expansion`、`platform-branch-freeze`、`m6-engineering-debt`、`w8-std-and-placement` 与前端 `useTerminalTabs`/`desktopBridge` 定向测。

## 一进一出与边界

- 一进一出：不新增第二套 DB/Git/终端真值；`knowledge-ingest` / `knowledge-space` / `working-tree-review` / `terminal` 在既有入口内透明切至 Worker 与 MessagePort，同步通道仅作为内存库与异常回落安全网。
- 0 新依赖；0 棘轮放宽；不改 7 个独立仓与 `vendor/`；无可见 UI 变更（不新增 `UI-###`）；`working-tree-review.js` 行数严守 `≤ 619`；`server/domain/git-adapter.js` 零改动。
