# RUNTIME-KIT HOST CONTRACT ADR：宿主适配契约与复用边界（2026-12-17）

- **工作包**：`RUNTIME-KIT-EXTRACT-2026-12-17` · **阶段**：K1（宿主契约 ADR）
- **状态**：Accepted（K1 完成；K2–K4 落地：`../petri-runtime-kit` 0.1.0 + `host/packages/runtime-kit` 符号链接 + `gate:runtime-kit` + `examples/minimal-host`）
- **用户发令**：2026-12-17「立项 你大致知道我的需求了 尽可能的实现复用性」→「按照计划一次性搞定并验收通过」
- **前置**：`SELF-EVOLVE-RUNTIME-2026-12-17`（completed）、`RUNTIME-HOTSWAP-2026-12-16`（completed）

## 1. 背景

运行时热更新/自进化引擎（`src/main/runtime-*.js`，11 文件 2609 行）处理的是任何「Electron 壳 + 本地 Node 后端」桌面应用都会遇到的通用问题：Node `require` 缓存不可卸载、macOS 签名封存 `Resources`、更新不中断在途任务。引擎原本已按依赖注入 / 纯 Node 内建形态编写，但仍有 4 处 Petri 绑定（槽布局、后端启动、壳装配、校验策略）。本 ADR 冻结抽库后的**宿主适配契约**与「哪些留宿主」边界。

## 2. 决策：Host Adapter 五组契约

引擎（`@petri/runtime-kit`）不直接碰宿主环境；宿主通过五组参数/接口注入：

### 2.1 storeRoot（槽根目录）

- 宿主提供：`storeRoot`（如 `<userData>/runtimes`）。
- 引擎布局（固定）：`slots/<version>/`、`deps/<depsDigest>/node_modules`、`staging/`、`snapshots/`、`quarantine/`、`current.json`、`runtime-state.json`。

### 2.2 layout（槽布局描述）

| 字段 | 含义 | 默认（Petri 预设） |
| --- | --- | --- |
| `sourceRoots` | 收集进槽的源目录 `{rel, dereference}` 列表 | `host/server`、`host/shared-backend`、`host/shared-packages`、`host/packages`（解引用）、`src`、`frontend/dist` |
| `excludedNames` / `excludedPrefixes` / `excludedSuffixes` | 排除规则 | `.DS_Store`/`node_modules`/`package-lock.json`；`test*`；`.map/.log/.db/.db-wal/.db-shm` |
| `entrypoints` | manifest 声明入口 `{server, frontendDist, packagesDir}` | `host/server/server.js`、`frontend/dist`、`host/packages` |
| `requiredFiles` | 构建前必须存在的文件 | `host/server/server.js`、`frontend/dist/index.html` |
| `protocolFile` | 协议契约文件（算 `protocolSchemaSha256`；可 `null` 并用显式入参） | `host/packages/kernel-sdk-ts/protocol.js` |
| `depsSourceTrees` | 依赖树来源（逐项链接进 `deps/<digest>/node_modules`） | `host/server/node_modules`、`node_modules` |
| `migrationsRel` | 迁移目录相对路径（expand-only 门禁） | `src/migrations` |
| `sharedNodeModules` | 槽内共享 `node_modules` 链接位置 | `host/server/node_modules` |
| `minShellVersionFallback` | 无 package.json 版本时的壳版本下限 | `0.0.7` |
| `manifestKind` / `feedKind` / `ipcContractVersion` | 格式标识与契约版本 | `petri-runtime-manifest` / `petri-runtime-feed` / `1` |

不传 `layout` 时 `resolveLayout()` 使用 `src/defaults.js` 的 Petri 预设（行为与抽库前一致）。

### 2.3 runner（进程 / 健康 / 排水 / 注入）

- `createProbeRunner({ nodeBin, spawnImpl, timeoutMs, env, probeScriptRel, runtimeRootEnv, electronRunAsNode, probeMarker })`
  - 默认：`probeScriptRel="host/server/runtime-probe.js"`、`runtimeRootEnv="PETRI_RUNTIME_ROOT"`、`probeMarker="__PETRI_RUNTIME_PROBE__"`。
- `createBackendBridge({ supervisor, startRServer, port, storeRoot, token, fetchImpl, env, nodeBin, spawnImpl, serverEntryRel, endpoints, envKeys, authHeader, isHealthy, pollIntervalMs, drainWaitMs })`
  - `supervisor`：宿主后端监管器（`getProcess()` / `shutdown(reason)` / `resume()`）。
  - `startRServer(reason)`：宿主按当前 `env[envKeys.runtimeRoot]` / `env[envKeys.port]` 启动主端口进程。
  - `endpoints`：`{ health, shutdown, activity, snapshot }`，默认 `/api/health`、`/api/_internal/shutdown`、`/api/_internal/activity`、`/api/_internal/snapshot`。
  - `envKeys`：`{ runtimeRoot, port, token }`，默认 `PETRI_RUNTIME_ROOT` / `R_SERVER_PORT` / `PETRI_LOCAL_REQUEST_TOKEN`。
  - `authHeader`：默认 `x-petri-local-request-token`。
  - `isHealthy(body)`：默认判据 `status==="ok" && db_ok===true && route_load_failures 空 && readiness!==false`。

### 2.4 verification（校验策略）

- `probeSlot(slotDir, manifest)`（由 `createProbeRunner` 提供或宿主自实现）。
- `checkDualPortMigrations({ fromSlotDir, toSlotDir, migrationsRel })`：已应用迁移不可改写/删除，新增仅 expand-only。
- `deps.runGates({ version, slotDir, manifest, candidate })`（可选外部门禁，`self-evolve` 闭环第 5 步）。
- `deps.observe({ version, durationMs, intervalMs })`（观察窗判据，宿主可自定义错误率/任务失败率）。

### 2.5 hooks（事件与动作注入）

- `notify(event)`：切换/自进化事件广播（宿主接 IPC/日志/UI）。
- `snapshot(opts)` / `restoreSnapshot(snapshotPath)`：切换前快照与回滚恢复。
- `allocatePort()`（默认 `findFreePort`）、`getActivePort()` / `setActivePort(port)`。
- 双端口：`spawnCandidate`、`waitHealthyOn`、`getActiveWorkOn`、`drainCandidate`、`drainOldPrimary`。
- 蓝绿（idle 边界）：`getActiveWork`、`drainActive`、`spawnSlot`、`waitHealthy`。
- 自进化：`buildSlot`、`probeSlot`、`startCandidate`、`stopCandidate`、`switchCandidate`、`rollback`、`observe`。

## 3. 留宿主边界（不抽库）

| 留宿主 | 原因 |
| --- | --- |
| `src/main/runtime-hotswap-wiring.js` | Electron 壳装配：`app.getPath('userData')`、`backend-proc-manager`、`ipc/hotswap`、`channels`、`runtime-state.json` 形状、`before-quit` 回收 |
| `src/ipc/hotswap.js` | IPC 通道注册与 `RUNTIME_IPC_CONTRACT_VERSION` |
| 窗口/菜单/设置页/业务 IPC 域 | 产品壳专属 |
| `preload` 的 `backendConfig` 注入 | 渲染层端口/token 注入形状由宿主决定 |
| `src/main/runtime-kit-loader.js` | 开发态 `host/packages/runtime-kit` / 打包态 `Resources/host/packages/runtime-kit` 路径解析 |

## 4. 默认值与字面量纪律

- 所有 Petri 默认值集中在 `../petri-runtime-kit/src/defaults.js`（`DEFAULTS` + `DEFAULT_LAYOUT`）。
- `test/kit-boundary.test.mjs` 机械扫描：除 `defaults.js` 外，引擎 `src/` 不得出现 `electron` / 宿主 IPC / 进程管理 require，也不得出现 `petri-*`、`PETRI_*`、`x-petri-*`、`host/*`、`frontend/dist`、`src/migrations`、`runtime.manifest.json` 等字面量。

## 5. 消费测试与验证

- 独立仓：`npm run check`（10 套引擎单测 54 tests + `kit-boundary` 3 tests + `examples/minimal-host/e2e.mjs` 4 步）。
- Petri 侧：`test/runtime-*.test.mjs` 59/59（行为基线，经 shim 加载 kit）；`test/runtime-kit-pin-gate.test.mjs` 4/4；`gate:runtime-kit` PASS；`closeout` 全绿。
- 第二宿主样例：`examples/minimal-host/e2e.mjs` 证明脱离 Petri 业务可完成「自定义 layout 构建 → 双端口切换 → 坏候选隔离回滚」。

## 6. 后果

- 正向：引擎单一真源在 `../petri-runtime-kit`；Petri 侧仅剩 adapter + 2 行 shim；其他宿主实现一个 adapter 即可接入。
- 负向/约束：`host/packages/runtime-kit` 符号链接 + `runtime-kit-repo.pin.json` + `gate:runtime-kit` 需随独立仓改动同步（流程见 `../petri-runtime-kit/AGENTS.md`）；打包需复制 `../petri-runtime-kit` 到 `Resources/host/packages/runtime-kit`。
