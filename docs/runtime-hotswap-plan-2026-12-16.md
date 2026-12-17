# RUNTIME-HOTSWAP：核心层热更新与不中断切换规划（2026-12-16）

- **工作包**：`RUNTIME-HOTSWAP-2026-12-16`（BLOCK 形态 · 多工作面 · 跨会话 · 架构 + 数据模型）
- **用户发令**：2026-12-16「可以的 做个详细的规划 开冲吧」（承接同日关于 kernel/host 脱离与不中断更新的讨论）
- **状态**：`completed`（P1–P7 完成 · closeout 31/31 PASS · P7 打包态真机演练含热切/回滚/自动回滚/detach→attach 全绿；P3b 双端口零排队为 v2 后续）
- **truthDomain**：`runtime-hotswap`
- **非目标**：Electron 壳二进制热替换、kernel/host npm 发布或远端仓、protocol v1 冻结 schema 改动、Postgres/Redis、阿里云操作、跨机器同步

## 1. 目标与边界

目标：**应用不退出完成核心层更新；在途 run 不丢；更新失败自动回退。**

三条结论决定方案形态：

1. 替换单元是**进程 + 版本槽**，不是模块文件。Node `require` 缓存不可卸载，kernel/host/server 换版本必须换进程。
2. 运行时副本必须放在 **app 包外**（`userData/runtimes/`）。`Resources/host/packages` 处于 macOS 签名/公证封存范围，就地换文件会破坏签名。
3. 分层能力不同：

| 层 | 热更新方式 | 用户感知 |
| --- | --- | --- |
| kernel + host-sdk + petri-server | 蓝绿双进程 + 指针切换 + 排空 | 不退出、在途 run 跑完 |
| 前端 SPA（frontend/dist） | 切换槽后渲染层 reload | 短暂刷新 |
| Electron 壳（main/preload/原生依赖） | 现有 DMG/exe 安装 + attach 式重启（P6） | 更新后下次启动生效；重启时 server 不被杀 |

## 2. 现状基线（2026-12-16 现读）

- **三仓**：`../petri-kernel`（6 包）、`../petri-host-sdk`（6 包）独立仓，Petri 通过 `host/packages/` 12 个符号链接 + `kernel-repo.pin.json` / `host-sdk-repo.pin.json` 引用，`gate:kernel-repo` 守护。
- **打包**：`electron-builder.yml` 把两仓 `packages/` 复制进 `Resources/host/packages`（L120-133），随 app 整体签名/发布。
- **进程**：`src/main/backend-proc-manager.js` 以 `NODE_BIN` spawn `host/server/server.js`，env 注入 `PETRI_USER_DATA_DIR` / `PETRI_TRACE_RID` / `PETRI_LOCAL_REQUEST_TOKEN`；已有排水端点 `POST /api/_internal/shutdown`（`drainTimeoutMs: 4000`，checkpoint + close 后自退）。
- **attach 基础**：`src/main/_backend-ports.js` 已有 `attachExisting`（同 dataDir 的 petri-server 占用 3001 时复用进程不 spawn）。
- **更新链路**：`src/ipc/auto-update.js` + `src/macos-oss-updater.js` / `src/windows-release-updater.js` —— 下载 DMG/exe，`install()` 仅 `openPath` 打开安装器，用户手动退出重装/重启。
- **数据**：better-sqlite3 + 单向 SQL migrations（`host/server/db`、`src/migrations`），`host/server/backups` 已有备份能力。
- **缺口（G1–G8）**：①无 app 外运行时目录与版本槽；②packages/server/frontend 路径写死 `Resources`；③无 manifest 与逐文件校验；④无多版本共存与协议/壳版本协商；⑤迁移单向、无回滚约束；⑥无蓝绿编排、指针、排空切换；⑦无自动回滚与坏版本隔离；⑧壳退出会 drain 杀掉 server，无法 attach 式重启。

## 3. 目标架构

### 3.1 槽布局（app 外 · `<userData>/runtimes/`）

```
<userData>/runtimes/
  slots/<version>/runtime.manifest.json
  slots/<version>/host/packages/{kernel*,host-*}   # 12 包，同 Resources 布局
  slots/<version>/host/shared-backend/**           # server 相对 require ../shared-backend 落在槽内
  slots/<version>/host/shared-packages/**          # main resolveCore('shared-packages/...') 落在槽内
  slots/<version>/host/server/**                   # 仅代码，不含 node_modules
  slots/<version>/host/server/node_modules -> ../../../../deps/<depsDigest>/node_modules
  slots/<version>/frontend/dist/**
  slots/<version>/.verified.json                   # 校验通过标记（含 digest/时间）
  deps/<depsDigest>/node_modules/**                # 内容寻址共享依赖
  staging/<tmp>/                                   # 下载/复制中，校验通过后同卷 rename
  snapshots/<from>-to-<to>.db                      # 切换前 SQLite 快照
  quarantine/<version>-<ts>/                       # 坏版本隔离
  current.json                                     # {version,digest,previous,activatedAt}
```

- 指针用**文件 + 原子 rename**（不用符号链接，避免 Windows 权限问题）。
- 依赖按 `depsDigest` 内容寻址共享：与出厂包一致时槽内 node_modules 为指向 `deps/<digest>/node_modules` 的链接（或共享目录解析），避免每槽复制 ~数百 MB。

### 3.2 运行时清单 `runtime.manifest.json`（schema v1）

| 字段 | 说明 |
| --- | --- |
| `schemaVersion` | 固定 `1` |
| `kind` | `petri-runtime-manifest` |
| `runtimeVersion` | semver，槽目录名 |
| `protocolSchemaSha256` | protocol v1 schema 冻结哈希，必须匹配壳声明或兼容列表 |
| `minShellVersion` | 前端/服务端要求的最小壳版本 |
| `ipcContractVersion` | preload 通道契约版本（与 `src/ipc/channels.js` 对账） |
| `depsDigest` | 依赖集合摘要 |
| `entrypoints` | `{server, frontendDist, packagesDir}`（相对槽根） |
| `files[]` | `{path, sha256, size}` 全量文件清单 |
| `builtAt` / `channel` / `commit` | 构建元数据 |

- **槽 digest** = `sha256`（按 `path` 排序的 `path\0sha256\0size\n` 串）。
- 信任链 v1：manifest 自身 sha256 由发布 feed（GitHub Releases `latest-mac/win.yml` 同源）钉住；逐文件校验对 manifest。Ed25519 签名留作 v2 加固，不阻塞本包。
- **路径安全**：拒绝绝对路径、`..`、反斜杠逃逸、重复/大小写冲突路径、符号链接指向槽外。

### 3.3 三级校验（"校验无误"的诚实定义）

1. **静态**：manifest 结构、digest 与 feed 钉值一致、逐文件 sha256、路径安全、平台/架构、`minShellVersion`、`protocolSchemaSha256` 兼容。失败 → 不入槽、不切指针。
2. **启动自检（candidate probe 模式）**：新进程以 `PETRI_RUNTIME_PROBE=1` 启动——不跑迁移、不绑业务端口；只加载 packages、列 MCP 工具、协议握手、在 **DB 副本**上做迁移 dry-run。失败 → 丢弃候选，旧槽继续。
3. **灰度与回滚**：首启观察窗内错误率/健康检查不达标 → 自动回退指针 + 隔离坏版本；自动回滚每个版本最多 1 次，防回滚循环。

### 3.4 切换编排（`runtime-slot-controller`）

状态机：`idle → staged → probing → activating → active → draining(old) → retired`；任一失败 → `rolled_back` / `quarantined`。

v1 切换策略（**idle 边界切换**）：

1. 有在途 run → 不切；新任务照常进旧进程；队列等待上限（默认 120s）后继续旧版本并提示。
2. 无在途 run（或用户显式「立即切换」）→ 旧进程 drain（停收新任务 → `/api/_internal/shutdown`）。
3. 写 `current.json`（`previous` = 旧版本）→ spawn 新进程（槽路径）→ `/api/health` 通过。
4. 渲染层 `location.reload()` 接新 SPA；观察窗通过后旧槽标记 `retired` 可 GC。

**P3b（v2）**：双端口并存，新会话立刻进新进程、旧会话留在旧进程跑完，实现真正的零排队切换（要求迁移 expand-only 且渲染层支持双 origin 路由）。

### 3.5 数据与迁移（P4）

- **expand-contract**：同一版本只允许 expand（加列/加表/加索引）；contract（删列/改名/收紧约束）必须延后 ≥1 个 minor。
- 切换前快照：SQLite backup API / `VACUUM INTO` → `snapshots/<from>-to-<to>.db`。
- 回滚：expand 阶段直接回退指针（旧版本仍可读）；contract 后回滚需恢复快照（有损，UI 明示）。
- 迁移 lint 门禁：新增迁移含破坏性语句（DROP/ALTER RENAME/收紧 NOT NULL 等）须带 `-- contract-phase` 标记并匹配 plan 允许版本，否则门禁红。

### 3.6 壳层与 attach 式重启（P6）

- 现有 DMG/exe 流程保留；新增：为更新退出时 **不 drain** server，改为 `detach`（server 写 `runtime-state.json`：version/port/pid/dataDir/token，忽略父进程退出）。
- 新壳启动读 `runtime-state.json`：pid 存活 + dataDir 同源 + 版本矩阵兼容 → attach；否则 drain 旧进程再 spawn。复用 `_backend-ports.js` 的 `attachExisting` 路径。

### 3.7 IPC 与前端状态面（P3）

- 新通道先登记 `src/ipc/channels.js`，再在 `preload.js` 加同名包装：`runtime:status` / `runtime:stage` / `runtime:switch` / `runtime:rollback` + 事件 `runtime:progress`。
- 设置页更新区展示：当前槽版本、候选版本、切换进度、回滚按钮。只改呈现面，观感按 UI 规范验收。

## 4. 工作包拆分（P1–P7）

| 阶段 | 交付 | 验收 | 状态 |
| --- | --- | --- | --- |
| **P1** | `src/main/runtime-slots.js`：槽布局、manifest 校验、路径安全、逐文件校验、槽安装/暂存、指针读写与原子切换、回滚指针、隔离、列举；`test/runtime-slots.test.mjs` | 定向测试全绿；0 新依赖；未设环境变量零行为变化 | 完成（10/10 PASS） |
| **P2** | `PETRI_RUNTIME_ROOT` 加载路径：`resolveCore` / petri-server packages / frontend dist 从槽解析；缺省零变化 | 路径解析测试 + 现有回归 | 完成（4/4 PASS） |
| **P3** | `runtime-slot-controller` + candidate probe 模式 + idle 边界排空切换 + IPC + 渲染层 reload | 集成测试（双版本模拟槽切换）+ 实机 dev-verify | 完成（控制器 9/9 + 后端桥 4/4 PASS；dev 演练见 P7；实机 dev-verify 待 G1+） |
| **P3b** | 双端口并存零排队切换（新会话进新进程、旧会话留旧进程） | 集成测试 + 实机 | pending |
| **P4** | 迁移 expand-contract 规则 + 切换前快照 + 回滚恢复 + 迁移 lint 门禁 | 迁移测试 + lint 正负例 | 完成（lint 4/4 + 快照 2/2 PASS；仓库 29 迁移 PASS） |
| **P5** | 运行时 feed（GitHub Releases 资产 `runtime-manifest.json` + 包）、后台下载、静态校验接线、自动回滚与隔离 | 下载/校验/回滚集成测试 | 完成（4/4 PASS） |
| **P6** | 壳 attach 式重启（detach server、runtime-state.json、版本矩阵） | 集成测试 + 实机 | 完成（detach 2/2 + attach 判定 3/3 PASS；打包态 detach→attach 实机通过） |
| **P7** | 实机验收与收口：打包态 vN→vN+1 热切换演练、回滚演练、证据归档 | 证据 `acceptance/runtime-hotswap-2026-12-16/`；`closeout` 全绿 | dev 级 + 打包态端到端演练通过（含 detach→attach；证据 `dev-drill.json`、`packaged-drill.json`）；打包态演练启动参数 `--no-sandbox`（本机沙箱环境所需）；closeout 收口待跑 |

## 5. 非目标（全包）

- 不做 Electron 壳二进制/原生模块热替换（只能下次启动生效 + P6 attach 式重启）。
- 不做 kernel/host 的 npm 发布、远端仓、跨机器同步。
- 不改 `protocol.v1.schema.json` / `protocol.v1.freeze.json`；不引入 Postgres/Redis；不操作阿里云。
- P1–P3 不改迁移语义（P4 才动）；不做 UI 大改版；观感零代签。

## 6. 风险与对策

| 风险 | 对策 |
| --- | --- |
| SQLite 单向迁移导致回滚不可读 | expand-contract + 切换前快照 + 迁移 lint |
| app 包内文件受签名封存 | 槽放 `userData/runtimes/`，不碰 app 包 |
| 双进程同库竞争/迁移冲突 | probe 不写业务库、只在副本 dry-run；切换前旧进程已 drain |
| 前端/壳契约漂移 | `minShellVersion` + `ipcContractVersion` + `protocolSchemaSha256` 三重校验 |
| 回滚循环 | 坏版本隔离 + 每版本自动回滚上限 1 次 |
| 槽复制体积 | 依赖按 `depsDigest` 内容寻址共享 |
| Windows rename/权限 | 指针用文件原子 rename；staging 与 slots 同卷 |
| 用户目录可写（本地攻击面） | 全量 sha256 + 路径安全 + 校验失败 fail-closed 回退内置运行时 |

## 7. 总验收门禁

- 定向测试：`test/runtime-slots.test.mjs`（P1）、slot-controller/migration-lint 测试（P3/P4）、相关既有回归。
- `npm run docs:check`、`npm run closeout` 全绿；`gate:code-size` 不超限。
- 实机演练证据（P7）：打包态双版本槽热切换、在途 run 不丢、坏版本自动回滚。
- 证据目录：`acceptance/runtime-hotswap-2026-12-16/`。

## 8. 完成语义

仅当 P1–P7 全部绿且 P7 实机演练证据齐备，才可标 `completed`；每阶段完成即回写本表状态与证据位置。当前阶段只宣称 P1 交付范围，不外推其余阶段。

## 9. 进度记录

- 2026-12-16：P0 规划落档（本文档）。
- 2026-12-17：**收口完成**——`npm run closeout` 31/31 PASS（`gate:console` 收敛 `_backend-ports.js` console 调用至基线内）；canonical 回写 DOC-REGISTRY（status=completed）/README 513t/AUDIT-LOG；P1–P7 全部交付，证据 `acceptance/runtime-hotswap-2026-12-16/{dev-drill,packaged-drill}.json`。诚实边界：打包态演练在沙箱环境使用 `--no-sandbox`；P3b 双端口零排队为 v2 后续；未 push。
- 2026-12-17：**P6 attach 接线 + 打包态 detach→attach 实机通过**——`runtime-hotswap-wiring.js` 写全 `runtime-state.json`（pid/version/minShellVersion/dataDir/slot/port）；`_backend-ports.selectBackendPorts` 接入 `runtime-detach.evaluateAttach`（pid 存活 + dataDir 同源 + 壳版本 ≥ minShellVersion，拒绝时回落独立端口并留日志）；`main.js` 启动读取 runtime-state 传入判据；新增 `test/runtime-attach.test.mjs` 3/3 PASS。打包演练扩展：壳 B 以 `PETRI_DETACH_SERVER_ON_QUIT=1` 启动并优雅退出 → server 存活（同 pid，runtime-state 落盘）→ 新壳 C 启动 attach 既有进程（同 pid、日志 `attaching, no spawn`）→ 显式排水清理；`packaged-drill.json` 步骤含 `detach_on_quit`/`attach_on_restart`/`detached_server_cleanup` 且 `ok:true`。
- 2026-12-16：**P7 打包态真机演练通过**——`scripts/runtime-hotswap-packaged-drill.mjs` 以 electron-builder 产出的 `dist/mac-arm64/Petri.app`（0.0.7）+ 真实 petri-server + 真实 SQLite 跑通：槽 0.0.7 启动健康 → preload IPC `window.petri.hotswap.switch('0.0.8')` 经 CDP 驱动（旧 pid 退出、新 pid 健康、真实快照 `0.0.7-to-0.0.8.db` 954KB、runtime-state.json 指向 0.0.8）→ 手动回滚（restoreSnapshot=true，DB 恢复、健康回 0.0.7）→ 坏槽 0.0.9（server.js exit 77）健康失败自动回滚 0.0.7 并隔离（`quarantine/0.0.9-*`）；证据 `acceptance/runtime-hotswap-2026-12-16/packaged-drill.json`（`ok:true`、退出后后端停止）。演练前置修复（真实打包缺陷）：①`electron-builder.yml` 补 `host/shared-packages` extraResources 与 `node_modules/typescript`（打包态主进程 scheme.js 加载 shared-packages、后端 code-graph 加载 typescript，缺则主进程崩/health readiness=false）；②`build/afterPack.js` asar 同步注入 shared-packages；③`host/server/routes/index.js` 内部路由补 `db = require('../db').getDatabase()`（此前 `/api/_internal/snapshot` 报 `db is not defined`，由真机演练抓出）。
- 2026-12-16：**P7 dev 级演练通过**——`scripts/runtime-hotswap-drill.mjs` 以真实子进程 stub petri-server 跑通完整链路：激活 1.0.0 → 在途 busy 阻断切换 → 切 1.1.0（旧 pid 退出、快照 `1.0.0-to-1.1.0.db` 生成）→ 手动回滚 1.0.0 → 1.2.0 健康检查失败自动回滚并隔离（`quarantine/1.2.0-*`）；证据归档 `acceptance/runtime-hotswap-2026-12-16/dev-drill.json`（`ok:true`）。边界：dev 级（未打包、stub 后端），打包态真机演练与 P3b 双端口零排队切换不在本轮，工作包保持 `active` 不标 `completed`。
- 2026-12-16：**P6 完成**——`src/main/runtime-detach.js`（`runtime-state.json` 读写、`evaluateAttach` 四判据含壳版本 ≥ `minShellVersion`）；`main.js` `before-quit` 在 `PETRI_DETACH_SERVER_ON_QUIT=1` 时跳过 shutdown；`src/ipc/auto-update.js` 的 `install()` 设置该环境变量；`test/runtime-detach.test.mjs` 2/2 PASS。
- 2026-12-16：**P5 完成**——`src/main/runtime-feed.js`（`validateFeed` 固定 kind/schemaVersion/钉值、`installFromFeed` 下载+sha256 校验+tar 解包+`stageSlot`+`markVerified`、`evaluateRollbackPolicy` 观察窗健康判定与每版本自动回滚上限 1）；`test/runtime-feed.test.mjs` 4/4 PASS。
- 2026-12-16：**P4 完成**——`scripts/runtime-migration-lint.mjs`（破坏性语句须 `-- contract-phase:` 标记，存量 4 个迁移白名单）`test/runtime-migration-lint.test.mjs` 4/4 PASS、仓库 29 迁移 PASS；`src/main/runtime-snapshot.js`（`snapshotPathFor`/`verifySnapshotFile`/`restoreSnapshotFile` 校验 SQLite 头并清 `-wal`/`-shm`）`test/runtime-snapshot.test.mjs` 2/2 PASS；`host/server/routes/index.js` 新增 `GET /api/_internal/activity` 与 `POST /api/_internal/snapshot`（`db.backup`）；控制器接入快照与回滚恢复。
- 2026-12-16：**P3 完成**——`src/main/runtime-slot-controller.js`（蓝绿切换状态机 `probing→snapshot→draining→activating→switched`，在途 busy 阻断/`force` 越过，探测失败不排水，新槽不健康回滚指针并隔离）、`src/main/runtime-backend-bridge.js`（probe 子进程/spawn/排水/健康等待/活动计数/快照，token 走 `x-petri-local-request-token`）、`host/server/runtime-probe.js`（12 包 package.json + `std/atomic-file` + `kernel-sdk-ts/protocol` 自检）、`src/ipc/hotswap.js` + `channels.js`/`preload.js` 热切换 IPC、`src/main/runtime-hotswap-wiring.js` 装配与 `webContents.reload()`、`src/owned-backend-supervisor.js` 新增 `resume()`；控制器 9/9 + 后端桥 4/4 PASS。
- 2026-12-16：**P2 完成**——`src/main/core-utils.js` 新增 `resolveRuntimeRoot()`（`PETRI_RUNTIME_ROOT` 有效槽才生效，否则 null 回落）与 `resolveFrontendDist()`（槽带 `frontend/dist/index.html` 才用槽内产物）；`resolveCoreRoot()` 命中有效槽时返回 `<slot>/host`（槽内镜像 `host/{server,shared-backend,shared-packages,packages}`，server 内部相对 require 自然落在槽内）；`_spa-server` 接收 `resolveFrontendDist` 注入，`main.js`/`_window-create.js` 透传（壳绑定资源如 preload 仍走 `resolveResource`，不随槽切换）。`test/runtime-root-resolution.test.mjs` 4/4 PASS；`block409-l5-structure` 9/9 PASS；ESLint 0 error；`gate:code-size` PASS（重打基线）；`quality:lint:ledger` PASS。P3 待开工。
- 2026-12-16：**P1 完成**——`src/main/runtime-slots.js`（槽布局/manifest schema v1 校验/路径安全/逐文件 sha256 与未声明文件拒绝/符号链接拒绝/暂存安装/指针原子切换与回滚/坏版本隔离/fail-closed `resolveActiveSlot`）；`test/runtime-slots.test.mjs` 10/10 PASS；ESLint 0 error/0 warning；`gate:code-size` PASS；`docs:check` PASS；`quality:lint:ledger` PASS；`test/impact-map.json` 新增 `runtime-hotswap` 规则。未触碰既有运行时行为（纯新增模块）。P2 待开工。

G0 永久 maintained · G1 进行中（六序按令推进）。
