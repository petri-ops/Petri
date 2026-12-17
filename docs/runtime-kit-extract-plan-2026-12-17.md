# RUNTIME-KIT-EXTRACT：运行时热更新引擎抽库与复用规划（2026-12-17）

- **工作包**：`RUNTIME-KIT-EXTRACT-2026-12-17`（BLOCK 形态 · 多工作面 · 跨会话 · 架构）
- **用户发令**：2026-12-17「立项 你大致知道我的需求了 尽可能的实现复用性」
- **状态**：`completed`（K0–K5 全部完成；2026-12-17 收口）
- **truthDomain**：`runtime-kit-extract`
- **前置已完成**：`SELF-EVOLVE-RUNTIME-2026-12-17`（S1–S6 completed）、`RUNTIME-HOTSWAP-2026-12-16`（P1–P7 completed）；拆库先例 `KERNEL-REPO-EXTRACT-2026-12-15`
- **ADR**：`docs/runtime-kit-host-contract-adr-2026-12-17.md`（K1 Accepted）
- **独立仓**：`../petri-runtime-kit`（`@petri/runtime-kit@0.1.1`，本地私有，commit `9069521`，tag `v0.1.1`；0.1.1 为复核补漏：槽构建排除壳层 runtime-kit）
- **非目标**：不抽 Electron 壳业务（窗口/菜单/IPC 业务域/安全策略/插件）；不做跨技术栈适配；不发布 npm / 不建远端；不改 protocol v1 冻结 schema；不热换壳二进制；不引入云端依赖

## 1. 目标

把 `src/main/runtime-*.js`（11 文件 · 2609 行）这组运行时热更新/自进化引擎从 Petri 主进程抽成**可复用独立库**，Petri 作为第一个宿主：

1. **单一真源**：引擎只在独立库维护，Petri 通过 pin 引用，不再复制。
2. **宿主无关**：引擎不 require electron、不写死 Petri 布局/启动方式/健康检查；宿主只需实现一个薄 adapter。
3. **最小接入面**：第二宿主按 adapter 契约 + 一份 layout 描述即可获得版本槽、构建、校验、双端口切换、自进化闭环、信任链、回滚、evidence。
4. **行为不变**：Petri 现有热切换与自进化行为、IPC 契约、打包与演练不回归。
5. **复用验证**：用一个最小样例宿主证明脱离 Petri 业务也能跑通闭环。

## 2. 现状基线（2026-12-17 现读）

- 引擎文件（`src/main/`）：runtime-slots(549) / runtime-slot-builder(365) / runtime-backend-bridge(281) / runtime-self-evolve(260) / runtime-dual-port(255) / runtime-slot-controller(238) / runtime-trust(201) / runtime-hotswap-wiring(197) / runtime-feed(140) / runtime-snapshot / runtime-detach；配套测试 `test/runtime-*.test.mjs` 与脚本 `scripts/runtime-*.mjs`。
- 已解耦：9 个核心文件只用 Node 内建（fs/path/crypto/net/os/child_process）。
- 耦合点（4 处，K1–K2 逐一解开）：
  1. **槽布局写死 Petri 路径**：`runtime-slot-builder` 收集 `host/server`、`host/packages`、`host/shared-backend`、`host/shared-packages`、`src`、`frontend/dist`，并校验 `host/server/server.js`、`frontend/dist/index.html`。
  2. **后端启动绑定 Petri**：`runtime-backend-bridge` 依赖 `core-utils` 的 `resolveCore/NODE_BIN`（间接 require electron）、`backend-proc-manager` 的 `rServerSupervisor/startRServer`、端口 3001 与 drain 端点。
  3. **壳装配绑定 Electron + Petri IPC**：`runtime-hotswap-wiring.js` 直接 `require('electron').app`、`src/ipc/hotswap`、`src/ipc/channels`，写 Petri 形状的 `runtime-state.json`。
  4. **校验策略绑定 Petri**：probe、健康检查、迁移 lint 面向 Petri server 与数据库。

### 2.1 引擎组份与功能模块（11 模块 · 三层）

| 模块 | 行数 | 功能职责 | 关键导出 | 复用分类 |
| --- | --- | --- | --- | --- |
| `runtime-slots.js` | 549 | 版本槽布局与清单校验：`slots/`、`deps/`、`staging/`、`snapshots/`、`quarantine/`、`current.json`；manifest schema v1 + 路径安全 + 逐文件 sha256；暂存安装、指针原子切换/回滚/隔离；`resolveActiveSlot` fail-closed | `runtimePaths` · `validateManifest` · `verifySlotFiles` · `stageSlot` · `markVerified` · `activateSlot` · `rollbackPointer` · `quarantineSlot` · `resolveActiveSlot` | 核心通用 |
| `runtime-trust.js` | 201 | 信任链 v2：Ed25519 密钥与指纹、manifest/feed 签名与验证、公钥 pin（`runtime-trust.json`）、撤销表、fail-closed | `generateKeyPair` · `createTrustStore` · `signManifest` · `verifyManifestSignature` · `signFeed` · `verifyFeedSignature` · `revokeKey` | 核心通用 |
| `runtime-slot-builder.js` | 365 | 槽构建器：源码树 → 标准槽（文件清单/排除/解引用/depsDigest）+ feed 包（`runtime.manifest.json` + `runtime.tar.gz` + `feed.json`） | `buildSlot` · `packageSlotFeed` | 核心（布局需可配置） |
| `runtime-feed.js` | 140 | feed 校验/安装/自动回滚策略；接 `trustStore` 做 feed/manifest 双签校验 | `validateFeed` · `installFromFeed` · `evaluateRollbackPolicy` | 核心通用 |
| `runtime-slot-controller.js` | 238 | 蓝绿切换状态机：`idle → probing → (snapshot) → draining → activating → active`，失败 `rolled_back / quarantined`；deps 注入 | `createSlotController` · `evaluateCompatibility` · `parseProbeOutput` | 编排（依赖注入） |
| `runtime-dual-port.js` | 255 | 双端口零排队切换（备用端口拉起 → 健康 → 切指针/activePort → 旧端口按在途排空退役）+ 迁移 expand-only 门禁 + 空闲端口查找 | `createDualPortSwitcher` · `checkDualPortMigrations` · `findFreePort` | 编排（依赖注入） |
| `runtime-self-evolve.js` | 260 | 自进化闭环编排：信号 → 隔离构建 → 迁移门禁 → probe → 隔离健康 → 灰度切换 → 观察窗/回滚 → evidence 落盘 | `createSelfEvolveOrchestrator` | 编排（依赖注入） |
| `runtime-backend-bridge.js` | 281 | 真实后端桥：probe 子进程、槽进程 spawn/健康等待/排水/在途计数、双端口子进程管理 | `createProbeRunner` · `createBackendBridge` | 适配实现（当前绑定 Petri supervisor/端口/token → 抽库后改注入） |
| `runtime-snapshot.js` | 64 | 切换前 SQLite 快照校验与恢复（在线 backup 产物） | `snapshotPathFor` · `verifySnapshotFile` · `restoreSnapshotFile` | 核心通用 |
| `runtime-detach.js` | 59 | 壳更新 detach/attach 状态（`runtime-state.json` + `evaluateAttach` 版本矩阵） | `runtimeStatePath` · `writeRuntimeState` · `readRuntimeState` · `evaluateAttach` | 核心（状态形状需可配置） |
| `runtime-hotswap-wiring.js` | 197 | Electron 壳装配：`app.getPath('userData')`、`backend-proc-manager`、`ipc/hotswap`、`channels`、默认 sourceRoot | `setupRuntimeHotswap` | **留宿主（Petri adapter）** |
| `src/ipc/hotswap.js` | 70 | IPC 通道注册（`hotswap:status/switch/evolve-status/evolve-run` 等） | `setupHotSwapIpc` | **留宿主（Petri adapter）** |
| `scripts/runtime-migration-lint.mjs` | — | 迁移契约 lint（expand-contract：破坏性操作须 `-- contract-phase:` 标记） | CLI / 模块 | 工具（随库） |

**分层关系**

```
宿主装配（留宿主）：runtime-hotswap-wiring.js + src/ipc/hotswap.js
        │ 注入 storeRoot / layout / runner / verification / hooks
编排层（依赖注入）：self-evolve · dual-port · slot-controller · feed
        │ 调用
基础与执行层（纯 Node）：slots · trust · slot-builder · backend-bridge · snapshot · detach
        │ 读写
状态与产物：slots/<v> · deps/<digest> · current.json · runtime-state.json · evidence/
```

**模块协作主链路**

1. **构建**：源码树 → `slot-builder.buildSlot` → `slots/<v>`（manifest + 逐文件 sha256 + `.verified`）；`packageSlotFeed` 产出 feed 包。
2. **安装**：`feed.validateFeed` → `installFromFeed`（`trustStore` 双签校验）→ `stageSlot` + `markVerified`。
3. **校验**：`slots.validateManifest` / `verifySlotFiles` → `probe`（`backend-bridge.createProbeRunner`）→ 隔离端口健康检查。
4. **切换**：`dual-port.createDualPortSwitcher`（`checkDualPortMigrations` → 备用端口 spawn → 健康 → `activateSlot` 切指针 → 旧端口排空退役）或 `slot-controller`（idle 边界蓝绿）。
5. **观察/回滚**：`self-evolve` 观察窗 → 失败时 `rollbackPointer` + `quarantineSlot` + `restoreSnapshotFile` → evidence 落盘。
6. **壳重启**：`detach.writeRuntimeState` → `evaluateAttach` → attach 或重新 spawn。

**复用性结论**：`slots`、`trust`、`feed`、`snapshot`、`self-evolve`、`slot-controller`、`dual-port` 已是依赖注入形态，可基本原样迁库；`slot-builder` 需把写死的 Petri 布局改成 layout 描述；`backend-bridge` 需把 supervisor/startRServer/port/token 改注入；`detach` 的状态形状参数化；`wiring` + `ipc/hotswap` 留宿主作为 adapter 示例。

## 3. 目标架构

### 3.1 独立仓（`../petri-runtime-kit`，本地私有，无远端）

- 与 `../petri-kernel` / `../petri-host-sdk` 同构：private、无远端、不 npm publish、本地 Git tag 版本控制。
- 包内容：引擎（slots、slot-builder、slot-controller、backend-bridge、dual-port、feed、self-evolve、trust、snapshot、detach、migration-lint）+ 宿主契约 + 最小样例宿主 + 测试。
- 版本文件 `versions.json` / `VERSIONING.md` 参考 kernel 仓。

### 3.2 宿主契约（Host Adapter · K1 冻结）

- `storeRoot`：由宿主给出（如 `<userData>/runtimes`）。
- `layout`：slot 布局描述（serverEntry、packagesDir、frontendDist、deps 规则、排除项）。
- `runner`：spawn/kill、端口分配、健康检查 URL/判据、drain 端点、probe 命令、环境变量。
- `verification`：可选门禁、迁移目录/只读数据库路径。
- `hooks`：状态事件回调（供宿主接 IPC/日志/UI）。

壳侧保留：窗口、菜单、IPC 注册（`src/ipc/hotswap.js` 留在 Petri 侧作为 adapter 示例，调用库 API 注册通道）。

### 3.3 Petri 接入

- `runtime-hotswap-wiring.js` 瘦身为 adapter：实现上述契约、接 `app.getPath('userData')`、`backend-proc-manager`、`ipc/hotswap`、`channels`。
- 引用方式：本地符号链接 + `runtime-kit-repo.pin.json` + `gate:runtime-kit` 门禁（对齐 `gate:kernel-repo`：HEAD/干净工作区/版本/冻结 SHA）。
- 打包：`electron-builder.yml` 增加 runtime-kit 打包路径（不重复打包）。

### 3.4 复用验证（第二宿主样例）

- 独立仓内提供最小样例宿主（不依赖 Petri server/IPC/业务）：mock backend 进程 + 简单健康端点，跑通「构建槽 → 校验 → 双端口切换 → 观察窗/回滚 → evidence」。
- 扫描断言：引擎代码零 `require('electron')`、零 `require('../ipc/...')`、零 Petri 专属路径字面量。

## 4. 工作包拆分（K0–K5）

| 阶段 | 交付 | 验收 | 状态 |
| --- | --- | --- | --- |
| **K0** | 立项落档（本文件）+ DOC-REGISTRY/README/AUDIT-LOG/roadmap/handoff 登记；冻结行为基线 | docs:check 绿；基线测试清单登记 | 完成（2026-12-17） |
| **K1** | 宿主契约 ADR（adapter/layout/runner/verification/hooks 接口清单 + 哪些留宿主） | 契约文档 + 消费测试骨架 | 完成（`docs/runtime-kit-host-contract-adr-2026-12-17.md` + `test/kit-boundary.test.mjs` 3/3） |
| **K2** | 独立仓 `../petri-runtime-kit` 建立并迁入引擎（Electron/core-utils/ipc 依赖改注入） | 独立仓内单测全绿 + 零 electron/ipc 扫描绿 | 完成（`@petri/runtime-kit@0.1.0` commit `c02af07`：10 引擎模块 + defaults.js + index.js + migration-lint；54 tests PASS） |
| **K3** | Petri 侧接入为第一宿主（wiring 瘦身 + pin/门禁 + 打包 + 测试迁移） | 原 runtime 定向测试全绿 + gate 绿 + packaged smoke | 完成（`host/packages/runtime-kit` 符号链接 + `runtime-kit-repo.pin.json` + `gate:runtime-kit` + 10 个 2 行 shim + loader + electron-builder extraResources；Petri runtime 59/59 + `test/runtime-kit-pin-gate.test.mjs` 4/4） |
| **K4** | 复用验证：最小第二宿主样例跑通闭环 | 样例 E2E 绿 + 扫描断言绿 | 完成（`examples/minimal-host/e2e.mjs` 4 步 PASS：自定义 layout 构建 → 双端口切换 → 坏候选隔离回滚；kit 边界扫描 3/3） |
| **K5** | 收口：closeout 全绿、证据 `acceptance/runtime-kit-extract-2026-12-17/`、canonical 回写 | closeout 全绿 + docs:reconcile/docs:check | 完成（closeout 31/31 PASS；证据 REPORT.md + kit-check.txt + petri-runtime-tests.txt + gate-runtime-kit.txt + closeout-summary.txt；未验证范围=打包态未重建重跑，已如实登记） |

**节奏**：K1–K5 分阶段逐令推进；每阶段定向测试 + 证据落盘；K5 统一 closeout；不加速、不跨阶段合并。

## 5. 非范围（exclusions）

- 不抽 `src/main/` 产品壳业务（窗口、菜单、安全加固、插件、会话、IPC 业务域）。
- 不做 Tauri/原生等跨技术栈适配；只服务「Electron 壳 + 本地 Node 后端」。
- 不发布 npm、不建远端、不改 `../petri-kernel` / `../petri-host-sdk`。
- 不改 protocol v1 冻结 schema、不热替换壳二进制、不绕过审批、不引入云端依赖。
- 不触碰 UI-763 观感（维持 `in_progress`，不代签）。

## 6. 风险与对策

| 风险 | 对策 |
| --- | --- |
| 拆库破坏现有热切换/打包 | K3 保留兼容层，行为基线（拆前绿→拆后绿）逐套对账 |
| 注入边界过度设计 | K1 先冻结最小契约（layout/runner/verification/hooks），以第二宿主样例反证 |
| 路径/门禁漂移 | pin + `gate:runtime-kit` 机械校验；docs 同提交登记 |
| 双真源复制 | Petri 侧只留 adapter，引擎代码零副本（扫描门禁） |

## 7. 验收门禁

- 定向测试：独立仓与 Petri 双侧 runtime 相关测试全绿（行为基线不变）。
- 扫描门禁：引擎零 electron / 零 Petri IPC / 零 Petri 专属路径字面量。
- `gate:runtime-kit` 绿；`docs:check` / `ui:audit:check` / `hygiene:check` 绿。
- 打包态 smoke / 热切换演练不回归。
- 第二宿主样例 E2E 绿。
- `npm run closeout` 全绿；`docs:reconcile` 无异常。

## 8. 完成语义

仅当 K0–K5 全部绿且 K5 证据齐备，才可标 `completed`；每阶段完成即回写本表与进度记录。

## 9. 进度记录

- 2026-12-17：**K0 完成**——立项落档（用户发令「立项 你大致知道我的需求了 尽可能的实现复用性」）；登记 DOC-REGISTRY（active / truthDomain `runtime-kit-extract`）、README 索引、AUDIT-LOG 启动登记、roadmap/handoff 当前状态；冻结行为基线（现有 `test/runtime-*.test.mjs` 定向集）。下一步 K1 宿主契约 ADR 待发令。
- 2026-12-17：**K1–K4 完成**（用户发令「按照计划一次性搞定并验收通过」）——K1 宿主契约 ADR（`docs/runtime-kit-host-contract-adr-2026-12-17.md` Accepted，五组契约 + 留宿主边界）；K2 独立仓 `../petri-runtime-kit`（`@petri/runtime-kit@0.1.0`，commit `c02af07`，tag `v0.1.0`：10 引擎模块 + `defaults.js` + `index.js` + migration-lint，layout/runner/endpoints/envKeys/authHeader/probeMarker/migrationsRel 全部可注入，默认值集中 `defaults.js`；`npm run check` = 54 tests PASS + `kit-boundary` 3/3 + `examples/minimal-host/e2e.mjs` 4 步 PASS）；K3 Petri 接入（`host/packages/runtime-kit` 符号链接、`runtime-kit-repo.pin.json`、`gate:runtime-kit` 并入 prebuild/closeout、`src/main/runtime-*.js` 10 个 2 行 shim + `runtime-kit-loader.js`、wiring 留宿主、`scripts/runtime-migration-lint.mjs` 薄 CLI wrapper、`electron-builder.yml` extraResources `host/packages/runtime-kit`、`test/impact-map.json` 规则；Petri runtime 59/59 + `test/runtime-kit-pin-gate.test.mjs` 4/4）；K4 第二宿主样例（自定义 layout/env 键/端点/probe marker 跑通构建→双端口切换→坏候选隔离回滚）。K5 收口进行中。
- 2026-12-17：**K5 完成（收口）**——closeout 31/31 PASS（含 `gate:runtime-kit`）；Petri runtime 测试 63/63 PASS（含 `test/runtime-kit-pin-gate.test.mjs` 4/4）；独立仓 `npm run check` = 54 tests + 3 boundary + e2e 4 steps PASS；证据 `acceptance/runtime-kit-extract-2026-12-17/`（REPORT.md / kit-check.txt / petri-runtime-tests.txt / gate-runtime-kit.txt / closeout-summary.txt）；canonical 回写（DOC-REGISTRY completed、README 513v、AUDIT-LOG、roadmap、handoff）。未验证范围：打包态未重建重跑（electron-builder extraResources 已配置，待下次打包构建验证）；不抽壳业务/不跨技术栈/不发布/不改 protocol v1。G0 永久 maintained · G1 进行中（六序按令推进）。
- 2026-12-17：**对齐补充（完全对齐 kernel/host-sdk 工程标准）**——独立仓重构为 `packages/runtime-kit/` 工作区布局（根 package.json workspaces + versions.json localOnly + verify:versions + gate:kit-boundary + LICENSE/CHANGELOG/README/AGENTS；commit `c02af07` tag `v0.1.0`）；Petri 侧改为 `host/packages/runtime-kit` 包级符号链接（与 12 个 kernel/host-sdk 包链接同目录）；`gate:kernel-repo` PINS 纳入第三 pin（统一校验三仓 HEAD/干净/版本/冻结面 + host/packages 13 链接布局），`gate:runtime-kit` 保留专项；loader / migration-lint wrapper / electron-builder extraResources（`../petri-runtime-kit/packages` → `host/packages` filter `runtime-kit/**`）/ impact-map / 测试同步；独立仓 `npm run check` 全绿（verify:versions + kit-boundary + 54 tests + e2e 4 步）；Petri runtime 63/63；gate:kernel-repo + gate:runtime-kit PASS。
- 2026-12-17：**复核补漏（A/B 档深度复核）**——① runtime-kit 0.1.1（commit `9069521`，tag `v0.1.1`）：`runtime-slot-builder` 支持 `layout.excludedRelPrefixes`，Petri 预设布局排除 `host/packages/runtime-kit`（壳层引擎不随活动槽、槽内不留副本，与 loader 语义对齐）；kit `npm run check` 全绿（54 tests + 边界 3 + e2e 4 步）；② Petri 侧 pin 更新（0.1.1 / 冻结面 sha `f428b63f…`）、`test/runtime-kit-pin-gate.test.mjs` 版本断言同步；③ CI 镜像供给 action 纳入第三 pin（`.github/actions/provision-kernel-packages/action.yml` 拉取/校验/marker `../petri-runtime-kit`；四个 workflow step 名与 ci 注释同步三仓 13 链接；镜像 tarball `packages-<runtime-kit-commit>.tar.gz` 需 owner 上传后 CI 可用）；④ 文档/注释同步（AGENTS.md、host/README.md、docs/parallel-development-guide.md、build/afterPack.js）；⑤ 指令体量门禁修复（test:changed 暴露既有红：指令总字符 61005 > 60000）——AGENTS.md 与两个 skill description 无损压缩至 59960（语义/路径/指针/机器锚点不变，UPG-P0-02 HK-01 6/6 PASS）。验证：gate:kernel-repo / gate:runtime-kit / gate:kernel-boundaries PASS；Petri runtime 63/63 PASS；独立仓三仓 check 全绿（kernel 47、host-sdk 34、runtime-kit 54）；closeout 全绿 PASS。未验证：打包态未重建重跑（维持登记）。
