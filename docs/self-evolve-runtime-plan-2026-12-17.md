# SELF-EVOLVE-RUNTIME：自进化运行时规划（2026-12-17）

- **工作包**：`SELF-EVOLVE-RUNTIME-2026-12-17`（BLOCK 形态 · 多工作面 · 跨会话 · 架构 + 数据模型）
- **用户发令**：2026-12-17「规划一下 继续」（承接 RUNTIME-HOTSWAP P1–P7 收口与「为后续自进化做准备」的原始动机）
- **状态**：`completed`（S1–S6 全部完成，S6 打包态自进化演练通过）
- **truthDomain**：`self-evolve-runtime`
- **前置已完成**：`RUNTIME-HOTSWAP-2026-12-16`（P1–P7 completed，closeout 31/31 PASS，证据 `acceptance/runtime-hotswap-2026-12-16/`）
- **非目标**：不改 protocol v1 冻结 schema；不做 Electron 壳二进制热替换；不引入 Postgres/Redis/云端依赖；不自动绕过审批/安全边界改人设或治理规则

## 1. 目标

让运行中的 Petri **自己产出候选运行时 → 隔离校验 → 灰度切换 → 失败自动回滚**，把 RUNTIME-HOTSWAP 的「能换」升级为「敢自换、可审计、可回退」：

1. **候选运行时可由 agent 构建**：从源码树产出标准版本槽 + 可分发 feed（不再依赖演练脚本手工拼槽）。
2. **零排队切换（P3b）**：新会话立刻进新进程，旧会话在旧进程跑完，不再等 idle 边界。
3. **自进化闭环**：incident/lesson → 候选变更 → 隔离构建 → 三级校验 → 观察窗 → 切换/回滚 → 证据归档。
4. **信任链 v2**：feed/manifest 签名与密钥 pin，坏签名/坏哈希 fail-closed。
5. **控制面可见**：设置页可看当前槽/候选/进度/回滚；审计留痕。

## 2. 现状基线与缺口

已具备（RUNTIME-HOTSWAP）：
- 槽布局与 manifest schema v1 校验、逐文件 sha256、路径安全、原子指针、回滚、隔离（`src/main/runtime-slots.js`）。
- `PETRI_RUNTIME_ROOT` 加载路径与前端 dist 槽解析（`core-utils` / `_spa-server`）。
- 蓝绿编排（idle 边界）、candidate probe、后端桥、真实快照/恢复、迁移 expand-contract lint（`runtime-slot-controller` / `runtime-backend-bridge` / `runtime-snapshot` / `runtime-migration-lint`）。
- 运行时 feed 安装与自动回滚策略（`runtime-feed.js`）。
- 壳 detach/attach（`runtime-detach` / `_backend-ports` / `main.js`）。
- dev 级与打包态真机演练（`scripts/runtime-hotswap-drill.mjs` / `scripts/runtime-hotswap-packaged-drill.mjs`）。

缺口：
| 编号 | 缺口 | 影响 |
| --- | --- | --- |
| G1 | 无运行时槽构建器：槽由演练脚本内联拼装，未覆盖 `src/` 镜像与依赖树装配 | agent 无法自主产槽 |
| G2 | 无 feed 打包产出（manifest + tar.gz + feed.json） | 自产槽无法走 P5 feed 安装链 |
| G3 | 切换为 idle 边界，长任务期间需等待/拒绝 | 自进化上线体验不连续（P3b） |
| G4 | 无自进化闭环编排（incident/lesson→候选→验证→切换→回滚） | 只能手工触发 |
| G5 | 信任链 v1 仅 sha256 钉值，无签名/密钥 pin/撤销 | 远端 feed 被篡改风险 |
| G6 | 无 UI 控制面与自进化审计面 | 用户不可见不可控 |

## 3. 目标架构

### 3.1 S1 运行时槽构建器（`runtime-slot-builder`）

输入：`sourceRoot`（仓库根或打包 `Resources` 等价树）、`runtimeRoot`（storeRoot）、`version`、可选 `outDir`。
产物：
- 槽内容镜像打包态运行时树：`host/server`（排除 node_modules/test/db/map/log）、`host/shared-backend`、`host/shared-packages`、`host/packages`（解引用真实包目录）、`src`（后端相对 require `../../src/main/env-coordinator` 所需）、`frontend/dist`。
- manifest schema v1（自动计算 `protocolSchemaSha256`、`depsDigest`、`files[]`），`stageSlot` + `markVerified`。
- 依赖树：`deps/<depsDigest>/node_modules`（逐项链接合并 core 嵌套树 + 根生产依赖），槽内 `host/server/node_modules` 与 `runtimeRoot/node_modules` 指向它。
- 可选 feed 包：`<outDir>/<version>/{runtime.manifest.json, runtime.tar.gz, feed.json}`，可直接由 P5 `installFromFeed` 安装。

### 3.2 S2 零排队双端口切换（P3b）

- 后端端口池：新槽绑定备用端口（`R_SERVER_PORT` 池），旧进程继续服务已建立会话直至 drain 完成。
- 渲染层双 origin：新页面加载新端口 SPA，旧窗口保持旧 origin 直至自然结束；IPC 契约同版。
- 迁移门禁：双端口并存期只允许 expand-only 迁移；contract 迁移必须等旧进程退出（复用 P4 lint）。
- 控制器扩展：`switchTo(version, {mode:'dual-port'})`，状态机增加 `dual_active → old_drained`。

### 3.3 S3 自进化闭环

1. **信号**：incident/lesson/用户指令产生候选变更（补丁/配置/运行时源码）。
2. **隔离构建**：在临时工作树应用候选变更，调用 S1 构建槽（不触碰活动槽）。
3. **验证**：静态校验 → probe → 真实健康检查（隔离端口）→ 迁移 dry-run → 定向测试（可配置门禁）。
4. **灰度**：观察窗内错误率/健康/任务失败率达标则保留；否则自动回滚 + 隔离候选（复用 P5 策略）。
5. **审计**：每步写 evidence（候选 digest、校验结果、切换/回滚事件、耗时），落 `acceptance/self-evolve-runtime-<date>/`。

### 3.4 S4 信任链 v2

- manifest 增加可选 `signature`（Ed25519，签 `manifestDigest`），feed 增加 `signature`。
- 公钥 pin 存 `runtime-trust.json`（只读 + 指纹校验）；验证失败 fail-closed，不切换。
- 撤销列表（keyId → revokedAt）与密钥轮换路径。

### 3.5 S5 控制面与 UI

- 设置页更新区：当前槽版本/候选版本/切换进度/回滚按钮/最近自进化记录（只读+显式操作，观感按 UI 规范）。
- 审计面：自进化事件列表（候选、验证结果、切换/回滚、证据路径）。

### 3.6 S6 真机演练与收口

- 打包态由 agent 自产槽 vN→vN+1 真机切换 + 坏候选自动回滚 + detach/attach 兼容。
- 证据 `acceptance/self-evolve-runtime-2026-12-17/`；closeout 全绿；canonical 回写。

## 4. 工作包拆分（S1–S6）

| 阶段 | 交付 | 验收 | 状态 |
| --- | --- | --- | --- |
| **S1** | `src/main/runtime-slot-builder.js` + `scripts/runtime-build-slot.mjs`：源码树→槽/feed 包 | 定向测试（构建/校验/feed 安装/幂等）+ CLI | 完成（4/4 PASS + CLI 真仓冒烟：1190 文件 / 10MB feed） |
| **S2** | P3b 双端口零排队切换（端口池/双 origin/迁移门禁） | 集成测试 + 实机 | 完成（4/4 PASS + wiring/IPC 接线：`switch(version,{mode:"dual-port"})`；S6 打包态实机覆盖） |
| **S3** | 自进化闭环编排（信号→隔离构建→验证→灰度→回滚→审计） | 端到端演练 | 完成（5/5 PASS + wiring/IPC `hotswap:evolve-status/run`） |
| **S4** | 信任链 v2（Ed25519 签名 + 公钥 pin + 撤销） | 正负例 + 篡改拒绝 | 完成（4/4 PASS：签名/篡改/未知密钥/撤销/过期/信任库非法/feed 接入） |
| **S5** | 控制面 IPC + 设置页状态面 | UI 实机验收 | 完成（3/3 组件测试 + 设置「关于」区挂载 RuntimeEvolutionPanel） |
| **S6** | 打包态自进化真机演练与收口 | 证据 + closeout 全绿 | 完成（`scripts/runtime-self-evolve-packaged-drill.mjs` 实机通过：自产 0.0.7→闭环自产 0.0.8 双端口切换→设置页控制面渲染→坏候选 0.0.9 隔离回滚；证据 `acceptance/self-evolve-runtime-2026-12-17/`） |

## 5. 非目标（全包）

- 不改 protocol v1 冻结 schema / protocol.freeze；不做壳二进制热替换。
- 不引入云端运行时服务/Postgres/Redis；不自动上传候选或证据。
- 自进化不绕过审批：涉及权限/安全边界的变更必须走人工审批门禁。
- 不自动改人设/系统指令（沿用既有红线）。

## 6. 风险与对策

| 风险 | 对策 |
| --- | --- |
| agent 自产代码引入缺陷 | 隔离构建 + 三级校验 + 灰度观察窗 + 自动回滚预算 + 坏槽隔离 |
| 双端口同库竞争 | expand-only 迁移门禁 + 旧进程 drain 后才允许 contract + 单写者约束 |
| 依赖树体积/不一致 | depsDigest 内容寻址 + 构建时校验关键依赖可解析 |
| 签名密钥泄漏 | 密钥本地 keychain/CI secret，不落仓；公钥 pin 只读 + 撤销表 |
| 自进化失控循环 | 每版本自动回滚上限、人工审批闸、审计与 kill switch |

## 7. 验收门禁

- 定向测试：`test/runtime-build-slot.test.mjs` 及后续各阶段测试。
- `npm run docs:check`、`npm run closeout` 全绿；`gate:code-size` / knip / console 等棘轮不涨。
- 打包态/自进化真机演练证据齐备。

## 8. 完成语义

仅当 S1–S6 全部绿且 S6 证据齐备，才可标 `completed`；每阶段完成即回写本表与进度记录。

## 9. 进度记录

- 2026-12-17：**S1 完成**——`src/main/runtime-slot-builder.js`（`collectRuntimeFiles` 镜像 host/server+shared-backend+shared-packages+packages(解引用)+src+frontend/dist，排除 test/map/db/log/node_modules；`buildManifestFromFiles` 自动算 protocolSchemaSha256/depsDigest/files；`prepareDepsTree` 两棵依赖树逐项链接 + `runtimeRoot/node_modules`；`buildSlot` stageSlot+markVerified+槽内 node_modules 链接；`packageSlotFeed` 产出 runtime.manifest.json + runtime.tar.gz + feed.json 可走 P5 installFromFeed）+ `scripts/runtime-build-slot.mjs` CLI；`test/runtime-build-slot.test.mjs` 4/4 PASS（构建/幂等与同版本拒绝/feed 安装/缺入口失败）；CLI 真仓冒烟 0.0.8：1190 文件、tar.gz 10,015,023B、digest/depsDigest 落盘。S2（P3b 双端口零排队）待开工。

- 2026-12-17：**S2 完成**——`src/main/runtime-dual-port.js`（`createDualPortSwitcher`：候选槽在备用端口拉起→健康→切指针/activePort→旧主端口按在途计数排空退役；`checkDualPortMigrations`：已应用迁移禁改写/删除，新增迁移仅 expand-only，禁 DROP/RENAME/DELETE/TRUNCATE/contract-phase）；`runtime-backend-bridge.js` 扩展双端口（`spawnSlot({dualPort,port})`/`drainPort`/`retirePrimary`/按端口健康与活动）；wiring 接入双端口切换器、`hotswap:switch` 支持 `{mode:"dual-port"}`、`hotswap:status` 附带 `dualPort`；`test/runtime-dual-port.test.mjs` 4/4 PASS。
- 2026-12-17：**S3 完成**——`src/main/runtime-self-evolve.js`（`createSelfEvolveOrchestrator`：信号→隔离构建→迁移门禁→probe→隔离端口健康→可选门禁→灰度切换→观察窗/自动回滚+隔离→逐步 evidence 落盘）；wiring 装配默认 deps（S1 builder / bridge / dualSwitcher / controller / health observe）；IPC `hotswap:evolve-status`、`hotswap:evolve-run`；`test/runtime-self-evolve.test.mjs` 5/5 PASS。
- 2026-12-17：**S4 完成**——`src/main/runtime-trust.js`（Ed25519 密钥生成/指纹 keyId、manifest 签 manifestDigest、feed 签 canonical JSON、信任库校验、撤销/有效期、未知密钥/非法信任库 fail-closed）；`runtime-feed.installFromFeed` 接入可选 `trustStore`（feed/manifest 双签名校验）；`runtime-dual-port` 支持 `deps.trustStore` 签名门禁；`test/runtime-trust.test.mjs` 4/4 PASS。
- 2026-12-17：**S5 完成**——`RuntimeEvolutionPanel.tsx`（当前槽/活动端口/候选切换/回滚/进度事件/自进化记录与证据目录；复用 petri-settings-* 样式）挂载到设置「关于」区；`electron.d.ts` 补 `hotswap` 类型（含 evolveStatus/evolveRun）；组件测试 3/3 PASS。
- 2026-12-17：**S6 完成**——`scripts/runtime-self-evolve-packaged-drill.mjs` 打包态真机演练通过（`ok:true`，6 步全绿）：builder 从打包 Resources 自产槽 0.0.7 → 闭环 `hotswap.evolveRun` 内部 builder 自产候选 0.0.8（build/migrations/probe/health/switch/observe 六步全 ok）→ 双端口切换（:3001→备用端口，新 pid 健康 v0.0.8、旧 pid 退出且旧端口下线）→ runtime-state 更新为新槽/新端口/dataDir → 设置页「关于」区 RuntimeEvolutionPanel 实机渲染 v0.0.8 → 坏候选 0.0.9 健康失败（12s 超时）隔离 + 指针/活动端口/pid 不变 + evidence。演练暴露并修复：①双端口切换后 `env.R_SERVER_PORT` 指向候选，supervisor 排水误杀新进程 → `backend-proc-manager` 记录 `rServerSpawnPort` 供 drainFn 使用；②双端口候选子进程不在 supervisor 名下 → bridge `getActivePid/shutdownAll` + wiring `before-quit` 兜底回收、runtime-state 写活动 pid；③无头环境 macOS safeStorage(Keychain) 弹窗阻塞启动 → `keychain-crypto-bridge` 支持 `PETRI_DISABLE_SAFE_STORAGE=1` 走原文件降级（演练显式开启）。证据：`acceptance/self-evolve-runtime-2026-12-17/packaged-self-evolve-drill.json` + `evolution-evidence/{0.0.8,0.0.9}.json`。

G0 永久 maintained · G1 进行中（六序按令推进）。
