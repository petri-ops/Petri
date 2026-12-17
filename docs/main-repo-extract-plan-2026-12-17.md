# MAIN-REPO-EXTRACT：主仓可独立件全量抽离规划（2026-12-17）

- **工作包**：`MAIN-REPO-EXTRACT-2026-12-17`（BLOCK 形态 · 多阶段串行 · 跨仓）
- **用户发令**：2026-12-17「能独立的都独立 设计好合理 做好计划准备开证」→ 2026-12-17「行！ 冲」（D-1～D-6 默认推荐全批，开工）
- **状态**：`completed`（E0–E6 全部完成；7 独立仓 19 包；证据 `acceptance/main-repo-extract-2026-12-17/`）
- **truthDomain**：`main-repo-extract`
- **前置已完成**：`KERNEL-REPO-EXTRACT-2026-12-15`、`RUNTIME-KIT-EXTRACT-2026-12-17`、`TRI-REPO-RESIDUAL-2026-12-17`、`HOST-REFACTOR-F3-2026-12-17`（主仓重构收口，尺寸例外清零）
- **依据**：`docs/host-remaining-design-map-2026-12-17.md`（主仓四层实测与候选评估）、`docs/architecture/petri-architecture-overview-2026-12-17.md`、`docs/product-upgrade-plan-2026-12-14.md`（P2 Pack SDK / 领域包）
- **非目标**：不发布 npm / 不建远端（新独立仓沿用本地 Git 仓 + 本地 tag）；不改 `protocol.v1.schema.json` / `protocol.v1.freeze.json` / `host-sdk.v1.freeze.json`；不拆产品业务（routes / agent-runner / mcp / agent-tools / result-* / g0 / frontend SPA / IPC 契约）；不改行为/API/事件/文案/DOM/样式；零新第三方依赖；不代签观感；不操作云上/不启动 PROTO-2 / SEC-1

## 1. 目标

把主仓中「当前能独立」的通用基建件全部抽离主仓，落到独立仓/独立包；主仓只保留产品宿主业务 + 薄 adapter/shim：

1. **独立**：能独立的全独立（3 独立仓 → 7 独立仓；`host/packages` 链接 13 → 19）。
2. **合理**：按领域归属落位（生态面独立仓 / 壳层基建独立仓 / 技能引擎独立仓 / UI 共享独立仓 / 执行器并入 host-sdk 新包），不为「独立」硬拆产品模块。
3. **零回归**：行为、API、事件、打包、门禁不回归；每个阶段独立可回退。
4. **单源**：抽离后源码真源只在独立仓，主仓经符号链接 + pin + 门禁引用，不留副本。
5. **可验证**：每个新仓/新包有边界门禁、单元测试与第二宿主样例。

## 2. 现状基线与候选清单（2026-12-17 现读）

主仓四层（不含 node_modules / 测试文件）：壳层 `src/` 121 文件 / 18,187 行；服务层 `host/server/` 503 文件 / 102,745 行；共享后端 `host/shared-backend/` 169 文件 / 41,545 行 + `host/shared-packages/` 9 文件 / 1,844 行；前端 `frontend/src/` 756 文件 / 147,026 行。

| # | 候选 | 位置 / 规模（行） | 耦合点 | 目标归宿 | 结论 |
| --- | --- | --- | --- | --- | --- |
| 1 | Pack / 插件 SDK | `host/shared-backend/`：pack-semver 87、pack-sdk 257、pack-registry 439、plugin-sdk 441、plugin-lifecycle-audit 60 + `shared-pack-assets/index.js` 94 ≈ 1,378 | 仅 Node 内置；`pack-registry` 有 `PETRI_PACK_DIRS` env 与 `projectRoot`/`resources/built-in-packs` 发现面；`pack-sdk` 读根 `package.json` 版本作 `kernelVersion` 默认 | 新仓 `../petri-pack-kit` → `@petri/pack-sdk`（子路径 `./registry` `./plugin` `./assets`） | **独立** |
| 2 | 本地后端所有权 / 监督器套件 | `src/main/backend-ownership.js` 55、`backend-proc-manager.js` 262、`src/owned-backend-supervisor.js` 220、`src/main/_backend-ports.js` 69、`host/server/port-guard.js` 31、`host/shared-backend/ready-signal.js` 54 ≈ 691 | 纯 Node 内置（port-guard 零依赖）；`backend-proc-manager` 直引 `electron.app`、`resolveCore/NODE_BIN`、`keychain-crypto-bridge`、`ipc-trace`、`resolveLocalDirName` brand（37 处 `PETRI_*`/brand 引用） | 新仓 `../petri-shell-kit` → `@petri/electron-backend` | **独立**（需注入面） |
| 3 | Electron 安全基线套件 | `src/main/security-hardening.js` 356、`csp-config.js` 129、`external-url-policy.js` 34、`subframe-navigation.js` 45、`src/ipc/_ipc-trust.js` 153、`_ipc-trace.js` 55 ≈ 772 | Electron API；`env-coordinator.isLoopbackHttpOrigin`、`resolveCore('server','agent-tools','security-boundaries')`、`local-request-boundary`、`metrics`、`CHANNELS`、`gen-ui`/`pack-ui` scheme（17 处 PETRI 引用） | 新仓 `../petri-shell-kit` → `@petri/electron-security` | **独立**（需注入面） |
| 4 | Skills 运行时 / SDK | `host/shared-backend/`：skill-schema 1345、skill-runtime 1139、skill-registry 882、skills-sdk 552、skill-prefs 326、skill-preflight 95（+ suggestion 2 文件 154 留宿主）≈ 4,339 | `skill-registry` 读 `PETRI_USER_DATA_DIR`/`resolveDataDir`、依赖 `pack-registry`；`skill-runtime` 引 kernel-adapters logger；`skill-prefs` 依赖 `shared-config` + `data-paths`；H5 归属盘点原判「技能实现留 Petri 宿主」→ 需 owner 新裁决 | 新仓 `../petri-skill-kit` → `@petri/skill-sdk` | **独立**（先边界切分 + 归属裁决 D-3） |
| 5 | R/Python 执行器池 | `host/shared-backend/executors/` 4 文件 738（index / py-executor / py-pool / r-executor） | 依赖 `config-helper`、`runtime-paths`、`child-env-sanitizer`、kernel-adapters logger；含 R 库解析等领域知识 | 并入 `../petri-host-sdk` 新包 `@petri/host-executors`（0.1.0-preview.0，不改 6 个冻结包） | **独立**（并入既有仓新包） |
| 6 | Copilot 前端共享包 | `host/shared-packages/shared-copilot/` 7 文件 ≈ 1,723（ActionCard 206、copilotMarkdown 896、chat-file-references 421、actionBus 90、actions 70、api-inject 24、error 16；已有 `package.json` `@petri/shared` 0.1.0 exports TS 源） | React 18 peer；消费方 3 处（`frontend/src/App.tsx`、`components/copilot/copilotMarkdown.tsx`、`lib/chat-file-references.ts`）+ Vite `resolve.dedupe` 单实例 React 配置 | 新仓 `../petri-copilot-ui` → `@petri/copilot-ui`（源码 TS/TSX 包，无构建步骤） | **独立** |
| — | shared-telemetry | `host/shared-packages/shared-telemetry/funnel-events.js` 27 | 产品埋点白名单，消费方 `funnel-log`/`src/telemetry-funnel.js` | 留主仓 | 不独立（产品语义） |
| — | Mobile Gateway | `host/server/mobile-gateway/` 7 文件 2,074 | 强依赖 express、`db`、`auth`、`agent-task-store`、`federation-*`、`executors` | 留主仓 | 不独立（产品模块；先 DI 才谈得上，不在本包） |
| — | `host/server` 主体 / `result-*` / `g0` / `src/ipc` + `preload` / `frontend/src` / `kernel-protocol` 薄适配 / `helpers/observability` 产品接线 | — | 执行事实链 / 产品业务 / 唯一真相源（G5） | 留主仓 | 不独立 |

## 3. 目标拓扑（完成态）

| 独立仓 | 包 | 新增/变化 |
| --- | --- | --- |
| `../petri-kernel`（已有） | kernel / kernel-adapters / kernel-cli / kernel-sdk-ts / shared-config / std | 不变 |
| `../petri-host-sdk`（已有） | host-protocol / host-run-state / host-policy / host-tools / host-runtime / host-sdk（1.0.0 冻结不变）+ **host-executors 0.1.0-preview.0** | 新增 1 包（additive） |
| `../petri-runtime-kit`（已有） | runtime-kit 0.1.1 | 不变 |
| `../petri-pack-kit`（新） | `@petri/pack-sdk`（sdk / registry / plugin / assets） | 新仓 1 包 |
| `../petri-shell-kit`（新） | `@petri/electron-backend` + `@petri/electron-security` | 新仓 2 包 |
| `../petri-skill-kit`（新） | `@petri/skill-sdk` | 新仓 1 包 |
| `../petri-copilot-ui`（新） | `@petri/copilot-ui` | 新仓 1 包 |
| **合计** | 3 仓 13 包 → **7 仓 19 包** | `host/packages` 13 → 19 链接 |

每个新仓沿用三仓同一套流程与纪律：本地 Git 仓（无远端/不发布）+ 本地 tag；`npm run check`（tests + 边界扫描 + 版本校验 + 静默 catch 基线）；`<name>-repo.pin.json`（commit/tag/packages/冻结面 sha）；`scripts/<name>-pin-gate.mjs` + `gate:<name>` 并入 `prebuild` 与 `closeout`；`host/packages/<pkg>` 包级符号链接；`electron-builder.yml` extraResources 增补对应包目录；CI/镜像 `.provisioned-from-mirror.json` 供给兼容；Windows 符号链接 `core.symlinks true`（`hygiene:check` 兜底）。

## 4. 阶段拆分（E0–E6，单包串行，每阶段可独立收口/回退）

| 阶段 | 交付 | 验收 |
| --- | --- | --- |
| **E0 启动登记** | 发令后：registry `planned→active`；AUDIT-LOG 启动登记；冻结主仓与三仓基线（`npm run state`、`closeout` 摘要存档 `acceptance/main-repo-extract-2026-12-17/`） | `docs:check` 绿；基线证据落盘 |
| **E1 Pack Kit** | 新仓 `../petri-pack-kit`（`@petri/pack-sdk`）+ `pack-sdk-repo.pin.json` + `gate:pack-kit` + 符号链接 + extraResources + Petri 宿主 adapter（发现面留宿主）+ 测试/影响图/knip 同步 + 第二宿主样例 | kit `npm run check` 绿；`gate:pack-kit` PASS；Petri 定向测试 + `test:changed` 绿 |
| **E2 Shell Kit** | 新仓 `../petri-shell-kit`（`@petri/electron-backend` + `@petri/electron-security`）+ 契约 ADR（注入面）+ pin/gate/链接/extraResources + `src/main/*`/`src/ipc/_ipc-*` 改薄 adapter + 测试同步 + 第二宿主样例（fake app） | kit `npm run check` 绿；`gate:shell-kit` PASS；Petri 定向（block457 / electron-security-assertions / block405 等）绿 |
| **E3 Skill Kit** | 新仓 `../petri-skill-kit`（`@petri/skill-sdk`）+ 边界切分（dataDir/roots/logger/pack-sdk 注入）+ pin/gate/链接/extraResources + Petri 适配（`.agents/skills` 桥、内置技能、`_skills-runtime.js` 留宿主）+ 测试同步 + 第二宿主样例 | kit `npm run check` 绿；`gate:skill-kit` PASS；Petri 技能相关定向绿 |
| **E4 Executors 并入 host-sdk** | `../petri-host-sdk` 新包 `@petri/host-executors`（0.1.0-preview.0）+ host-sdk pin `packages` 增项 + `gate:kernel-repo` host 包集合/链接校验同步 + `verify:versions`/vendor 快照核对 + Petri 消费点迁移 + 测试 | host-sdk `npm run check` 绿；`gate:kernel-repo` PASS；Petri 执行器相关定向绿 |
| **E5 Copilot UI** | 新仓 `../petri-copilot-ui`（`@petri/copilot-ui`，源码 TS/TSX 包）+ `copilot-ui-repo.pin.json` + `gate:copilot-ui` + 符号链接 + `frontend` 3 消费点/Vite 配置/`tsconfig`/knip/impact-map 同步 + `tsc --noEmit` 与纯逻辑测试 | kit check 绿；`gate:copilot-ui` PASS；前端 `quality:types` + 定向测试 + `npm run build` 绿 |
| **E6 收口** | 全仓 pin/gate 全跑；`test:changed`、`docs:check`、`docs:reconcile`、`ui:audit:check`、`hygiene:check`、`skills:check`、`npm run closeout`；`npm run build` + 打包资源配置核对（如本机可重建则打包态启动 smoke，否则如实登记）；证据 `acceptance/main-repo-extract-2026-12-17/REPORT.md`；六件套 + 架构总览/设计图/shim 台账回写；commit/push | 全部门禁绿（报告级既有红如实标注）；证据齐备；canonical 回写完成 |

## 5. 各阶段设计要点

### 5.1 E1 Pack Kit（`../petri-pack-kit` / `@petri/pack-sdk`）
- **SDK 面**（`.`）：manifest schema/semver/权限词表/`certifyPack`/`releasePack`/`verifyPackRelease`/`collectReleaseFiles`/`releaseDigest`；`kernelVersion` 改为显式选项（默认保持当前读取方式的值由宿主注入，Petri adapter 传原值）。
- **注册表面**（`./registry`）：`validatePackDir`/`installPack`/`upgradePack`/`rollbackPack`/`uninstallPack`/`setPackEnabled`/`readInstalledPacks`/`writeInstalledPacks`/`packsRecordFile`/`normalizePermissions`/`PERMISSION_VOCABULARY`/`describePackContents`/`describePackExamplePrompts`/`computeRuntimeRemovalPlan`/`normalizeRequiresRuntimes`；数据根目录显式传参（保持现状签名 `dataDir` 不变）。
- **发现面留宿主**：`discoverAvailablePacks` 的 `projectRoot`/`resources/built-in-packs`/`../petri-pack-bio`/`PETRI_PACK_DIRS` 解析留 Petri（`host/shared-backend/pack-discovery.js` 或现 `helpers/pack/*` 内），kit 只提供 `discoverPacksInDirs(dirs)` 纯函数。
- **插件面**（`./plugin`）：`plugin-sdk.js` + `plugin-lifecycle-audit.js`（candidate discover/validate/inspect sources + 生命周期审计）。
- **资产面**（`./assets`）：`shared-pack-assets/index.js`（路径安全 + MIME 单源）并入。
- **破环**：`pack-sdk` 现 require `pack-registry` 的 `normalizePermissions`/`validatePackDir` → kit 内抽 `manifest-permissions.js` 共享模块，解除循环依赖。
- **Petri 侧**：`host/shared-backend/{pack-sdk,pack-registry,pack-semver,plugin-sdk,plugin-lifecycle-audit}.js` 改 2 行 shim 或薄 adapter（注入发现面/`kernelVersion`）；`skill-registry` 等消费点随真源 require 迁移；`electron-builder.yml` extraResources 增 `../petri-pack-kit/packages` → `host/packages` filter `pack-sdk/**`。
- **第二宿主样例**：`examples/minimal-host`（临时目录）认证→发布→校验→安装→升级→回滚→卸载全链路。

### 5.2 E2 Shell Kit（`../petri-shell-kit`：`@petri/electron-backend` + `@petri/electron-security`）
- **契约 ADR**：`docs/shell-kit-host-contract-adr-2026-12-17.md`（随阶段落档）冻结注入面。
- **`@petri/electron-backend`**：
  - `./port-guard` 子路径零依赖（仅 `node:net`、零副作用），供 `host/server/server.js` 在加载业务模块前 require（打包态需在 `host/packages` 可见）；
  - `probeBackendIdentity`/`decideBackendOwnership`/`selectBackendPorts`/supervisor/`backend-proc-manager` 注入 `{ app, env, brand, resolveDataDir, resolveNodeBin, envPrefix, keychainBridge, newRid, logger, spawn }`；Petri adapter 保留 `PETRI_*` 默认值与现有退出码/排水端点/健康形状（`instanceId/pid/dataDir`）。
- **`@petri/electron-security`**：`security-hardening`/`csp-config`/`external-url-policy`/`subframe-navigation`/`ipc-trust`/`ipc-trace` 注入 `{ schemes, channels, isLoopbackOrigin, adjudicateFrameNavigation, trustedDesktopOrigins, recordIpc, trace, session, webContents }`；Petri adapter 保留 `src/ipc/_ipc-trust.js`/`_ipc-trace.js` 的 `installGlobalIpcSenderGuard(ipcMain)`/`installGlobalIpcTrace(ipcMain)` 同名接口与安装顺序。
- **测试**：迁移纯单元测试到 kit；Petri 保留消费侧契约测试（`block457`/`electron-security-assertions`/`block405-l1-security`/`post-h9-k6-security` 等按影响面核对）；fake-app 第二宿主样例验证 attach/spawn/exit 77/trust 门。
- **打包**：`electron-builder.yml` extraResources 增 `../petri-shell-kit/packages` → `host/packages` filter `electron-*/**`。

### 5.3 E3 Skill Kit（`../petri-skill-kit` / `@petri/skill-sdk`）
- **归属裁决 D-3**：把「技能引擎核心（schema/registry/runtime/sdk/preflight/prefs）」抽出为通用包；Petri 专属保留：`.agents/skills` 发现桥、`resources/skills` 内置产品技能、`src/main/_skills-runtime.js`、IPC、`skill-suggestion-*`（产品推荐偏好）。
- **注入面**：`{ resolveDataDir, builtInSkillsDirs, projectRoots, logger, packRegistry }`；`skill-registry` 去掉 `PETRI_USER_DATA_DIR` 直读与 `data-paths`/`pack-registry` 直依（由宿主注入）；`skill-prefs` 的 `data-paths`/`shared-config` 依赖改注入或内聚；`skill-runtime` 的 logger 由注入提供（默认 kernel-adapters logger 由 host-sdk 提供）。
- **Petri 侧**：`host/shared-backend/skill-*.js`、`skills-sdk.js` 改薄 adapter/shim；消费点（`agent-tools/skill-tools.js`、`mcp/registry/skill-tools.js`、`routes/skill-suggestions.js`、`projection-data.js`、`workflow-engine.js` 等）require 路径迁移；extraResources 增 `../petri-skill-kit/packages` filter `skill-sdk/**`。
- **第二宿主样例**：临时 skills 目录发现→校验→执行→结果。

### 5.4 E4 Executors（`../petri-host-sdk` 新包 `@petri/host-executors`）
- 4 文件 738 行迁入 host-sdk 新包；`config-helper`/`runtime-paths`/`child-env-sanitizer` 依赖以最小注入或包内聚（保持 `findExecutableOnPath`/`getRuntimeBinName`/`childEnv` 语义）；logger 用 host-sdk 自带（vendored kernel-adapters）。
- 不改 6 个 1.0.0 冻结包与 `host-sdk.v1.freeze.json`；`host-sdk-repo.pin.json` `packages` 增 `"@petri/host-executors": "0.1.0-preview.0"`；`gate:kernel-repo` 的 host 包集合/链接期望同步为 7 host 包；host-sdk `versions.json`/`verify:versions` 同步；`npm run check` 绿。
- Petri 侧 `host/shared-backend/executors/*` 改 2 行 shim 或薄 adapter（注入 config/runtimePaths 默认值）；消费点（`helpers/tools-executor*`、`mobile-gateway`）路径迁移；extraResources `../petri-host-sdk/packages` filter `host-*/**` 已覆盖新包。

### 5.5 E5 Copilot UI（`../petri-copilot-ui` / `@petri/copilot-ui`）
- 源码 TS/TSX 包（exports 7 个子路径同现状；`peerDependencies: react/react-dom`；`private: true`）；`npm run check`：`tsc --noEmit`（strict）+ 纯逻辑 node 测试（actions/actionBus/chat-file-references/error）。
- Petri 前端 3 消费点改引 `host/packages/copilot-ui/...`（或 `@petri/copilot-ui/...` alias）；`frontend/vite.config.ts` 的 `resolve.dedupe` React 单实例配置与 `server.fs.allow` 核对；`tsconfig`/knip/impact-map 同步；Vite 打包进 `frontend/dist`，无需 extraResources（打包态验证在 E6）。
- `copilot-ui-repo.pin.json` + `gate:copilot-ui` + `host/packages/copilot-ui` 符号链接；`host/shared-packages/shared-copilot` 目录删除（源真源迁走）；`shared-telemetry` 留主仓。

## 6. 裁决点（默认按推荐执行；owner 可一次改批）

| 编号 | 事项 | 推荐 | 备选 |
| --- | --- | --- | --- |
| D-1 | 目标拓扑 | **4 新仓 + host-sdk 新包**：`petri-pack-kit` / `petri-shell-kit` / `petri-skill-kit` / `petri-copilot-ui` + `@petri/host-executors`；`shared-pack-assets` 并入 pack-kit；`shared-telemetry` 留主仓 | 合并 `petri-shell-kit` 与 `petri-pack-kit` 为一仓（少一仓但域混合） |
| D-2 | 包名/仓名 | `@petri/pack-sdk`（`./registry` `./plugin` `./assets`）、`@petri/electron-backend`、`@petri/electron-security`、`@petri/skill-sdk`、`@petri/host-executors`、`@petri/copilot-ui` | 按 owner 指定改名（规划内同步替换） |
| D-3 | Skills 归属（覆盖 H5「技能实现留 Petri 宿主」） | **抽出引擎核心**（schema/registry/runtime/sdk/preflight/prefs）；Petri 保留发现桥/内置技能/`_skills-runtime.js`/IPC/suggestion 宿主侧 | 维持 H5 归属，Skill Kit 本包不做（挂账） |
| D-4 | Executors 归宿 | **并入 host-sdk 新包**（0.1.0-preview.0，冻结 6 包不动） | 新建独立仓 `petri-executor-kit`（多一仓） |
| D-5 | Copilot UI 形态 | **新独立仓源码包**（TS/TSX，无构建） | 仅转 workspace 包留主仓（不独立） |
| D-6 | 门禁组织 | 每新仓独立 `*-pin-gate.mjs` + `gate:<name>` 并入 `prebuild`/`closeout`；`gate:kernel-repo` 只校验自身 pin 的链接（兼容新链接）；最终 `host/packages` 19 链接全量校验 | 合并为单一 `gate:repos` 总门（改动大、风险高） |

## 7. 非范围（exclusions）

- 不发布 npm、不建远端仓、不对外分发；不改 protocol v1 schema / 两份 freeze 文件 / host-sdk 1.0 冻结 6 包导出面。
- 不抽 `host/server` 主体（routes/agent-runner/loop-orchestrator/mcp/registry/agent-tools/packs 加载/tool-registry）、`result-*`/`result-studio-*`/`g0/*`、`src/ipc/*`+`channels.js`+`preload.js`、`frontend/src` 产品 UI、`kernel-protocol/*` 薄适配、`helpers/observability/*` 产品接线、`shared-telemetry`、`mobile-gateway`。
- 不改行为/API/事件/文案/DOM/样式；不改启动顺序与退出码语义；零新第三方依赖；不代签观感；不操作云上；不启动 PROTO-2 / SEC-1 / 其它排队项。
- 不把产品业务重新塞进通用包（避免第二真源/复用倒退）。

## 8. 风险与对策

| 风险 | 对策 |
| --- | --- |
| 抽离破坏隐式契约（启动顺序、退出码 77、健康身份形状、IPC trust 安装顺序） | 先补特征化测试（拆前绿→拆后绿）；契约 ADR 冻结注入面；adapter 保留原入口名与默认值；失败即回退该阶段 |
| pack-sdk ↔ pack-registry 循环依赖 / `kernelVersion` 语义漂移 | kit 内抽共享模块破环；`kernelVersion` 显式选项 + Petri adapter 注入原值；行为基线测试对照 |
| 新符号链接/打包遗漏导致打包态启动失败 | `electron-builder.yml` extraResources 逐仓增补；E6 核对打包资源布局（可重建则打包态 smoke）；未验证如实登记 |
| `gate:kernel-repo` 期望 13 链接与新增链接冲突 | 按 D-6 调整链接校验归属（各自 gate 校验自身 pin 链接 + E6 汇总 19 链接对账） |
| host-sdk 新增包触碰 1.0 冻结/vendor 快照校验 | 只加新包不改 6 包；pin `packages` 增项；`verify:versions`/`vendor:sync` 核对；冻结 SHA 不变 |
| 前端迁出 copilot 包后 Vite React 双实例/类型路径断裂 | 保留 `resolve.dedupe` + 路径 alias；`quality:types` + 前端定向测试 + `npm run build` 把关 |
| 阶段多、跨仓改动面大 | 单包串行、每阶段独立提交与证据；每阶段可独立回退（恢复旧文件 + pin 回退）；E6 统一收口 |
| 门禁/台账漂移（knip/impact-map/lint ledger/shim 台账/code-size） | 每阶段机械同步并跑 `closeout`；新增文件先 `git add` 再跑门禁 |

## 9. 验收门禁

- 每个新仓/新包：`npm run check` 全绿（单元测试 + 边界扫描禁止宿主/产品依赖 + 版本校验 + 静默 catch 基线不涨）；第二宿主样例 e2e PASS；本地 Git 干净 + 本地 tag。
- Petri：`gate:kernel-repo` / `gate:runtime-kit` / 新 4 个 `gate:*` / `gate:kernel-boundaries` PASS；`test:changed` 全绿；`docs:check` / `docs:reconcile` / `ui:audit:check` / `hygiene:check` / `skills:check` PASS；`npm run closeout` 全绿（报告级既有红如实标注）；`npm run build` 通过。
- 证据：`acceptance/main-repo-extract-2026-12-17/`（REPORT.md + 各仓 check 输出 + 门禁输出 + closeout 摘要 + 第二宿主样例输出 + 打包资源核对）。
- 文档回写：本 plan、`DOC-REGISTRY`、`README`、`AUDIT-LOG`、`next-steps-roadmap`、`project-workspace-handoff`、架构总览、`shim-retirement-ledger`、`host-remaining-design-map` 注记。

## 10. 完成语义

E0–E6 全部绿、证据齐备、canonical 回写完成后才可标 `completed`；任一门红或未验证即保持 active 并如实声明。G0 永久 maintained · G1 进行中（六序按令推进）。

## 11. 进度记录

- 2026-12-17：**planned 落档**（用户发令「能独立的都独立 设计好合理 做好计划准备开证」）；未开工，串行槽位空闲，待 owner 发令进入 E0。
- 2026-12-17：**E0 启动**（用户发令「行！ 冲」批准 D-1～D-6 默认推荐）；占串行槽位，冻结主仓与三仓基线，进入 E1 Pack Kit。
- 2026-12-17：**E1 完成**——`../petri-pack-kit`（`@petri/pack-sdk@0.1.0`，commit `d860f09`，tag `v0.1.0`）迁出 pack-sdk/pack-registry/pack-semver/plugin-sdk/plugin-lifecycle-audit + shared-pack-assets；pin `pack-kit-repo.pin.json` + `gate:pack-kit` + 符号链接 + extraResources；kit check（11 tests + minimal-host e2e）与 Petri 定向 43/43 全绿；证据 `acceptance/main-repo-extract-2026-12-17/e1-pack-kit/`。
- 2026-12-17：**E2 完成**——`../petri-shell-kit`（`@petri/electron-backend@0.1.0` + `@petri/electron-security@0.1.0`，commit `fbfd979`，tag `v0.1.0`）迁出 backend-ownership/supervisor/backend-proc-manager/backend-ports/port-guard/ready-signal + csp-config/external-url-policy/subframe-navigation/ipc-trust/ipc-trace/security-hardening；pin `shell-kit-repo.pin.json` + `gate:shell-kit` + 符号链接（16）+ extraResources；kit check（15 tests + minimal-host e2e）与 Petri 定向 112/112 + 门禁测试 4/4、`test:changed` 613+198 全绿；证据 `acceptance/main-repo-extract-2026-12-17/e2-shell-kit/`。
- 2026-12-17：**E3 完成**——`../petri-skill-kit`（`@petri/skill-sdk@0.1.0`，commit `ef52271`，tag `v0.1.0`）迁出 skill-schema/skill-registry/skill-runtime/skills-sdk/skill-prefs/skill-preflight；注入面 `configure({ builtInSkillsDir, resolveInstalledSkillsDir, readInstalledPacks, resolveUserStateDir, prefsSchema, logger })` 集中由 `host/shared-backend/skill-kit-config.js` 提供；pin `skill-kit-repo.pin.json` + `gate:skill-kit` + 符号链接（17）+ extraResources；kit check（8 tests + minimal-host e2e）与 Petri 定向 80/80 + 门禁测试 4/4、`test:changed` 434 全绿、`skills:check` PASS；证据 `acceptance/main-repo-extract-2026-12-17/e3-skill-kit/`。
- 2026-12-17：**E4 完成**——`../petri-host-sdk` 新增 `@petri/host-executors@0.1.0-preview.0`（commit `827edd9`，不改 6 个 1.0 冻结包与 `host-sdk.v1.freeze.json`；`versions.json`/`verify:versions` 兼容 preview 包、边界门禁增包 + 4 tests）；迁出 `host/shared-backend/executors/*`（index/py-executor/r-executor/py-pool 738 行 + 包内聚 config/logger/child-env/runtime-paths，`configure({ getConfig, env, logger, sensitiveEnvKeys })` 注入）；Petri 侧薄 adapter（`executors-config.js` 保留 `PETRI_R_HOME/PETRI_PY_HOME/PETRI_LOCAL_DATA_DIR/PY_POOL_SIZE/PY_RUN_TIMEOUT_MS`/rHome 兜底与 W7-03 精确名单）+ `host/packages/host-executors` 符号链接（18）+ `host-sdk-repo.pin.json`（7 包）；kit check 38 tests、`gate:kernel-repo` PASS（host-sdk 7 packages）、Petri 定向 27/27 + `test:changed` 296（294 pass/2 skipped）+ 前端 5 文件全绿；证据 `acceptance/main-repo-extract-2026-12-17/e4-host-executors/`。
- 2026-12-17：**E5 完成**——新独立仓 `../petri-copilot-ui`（`@petri/copilot-ui@0.1.0`，commit `8184f44`，tag `v0.1.0`/`copilot-ui@0.1.0`，src 冻结面 `8f9e498b904e…`）：`host/shared-packages/shared-copilot` 7 个 TS/TSX 文件迁入（exports 7 子路径显式、react/react-dom peer、零运行时 deps；`npm run check` = verify:versions + kit-boundary + typecheck + 8 tests）；Petri 侧 3 消费点改引 `host/packages/copilot-ui/src/*`、旧目录删除、`copilot-ui-repo.pin.json` + `gate:copilot-ui`（并入 prebuild/closeout）+ 符号链接（19）；UI 台账 `UI-767`（in_progress，纯路径迁移）；前端 tsc PASS + 定向 9 文件 54 tests + `test:changed` Node 358 全绿；证据 `acceptance/main-repo-extract-2026-12-17/e5-copilot-ui/`。
- 2026-12-17：**E6 完成 / 工作包收口**——7 独立仓 19 包对账（kernel 6 / host-sdk 7 / runtime-kit 1 / pack-kit 1 / shell-kit 2 / skill-kit 1 / copilot-ui 1；`host/packages` 19 链接）；`prebuild`（7 条 pin gate + preload 检查）PASS；`build:spa` 构建 PASS；`docs:reconcile` + `docs:check` PASS；`test:changed` 全绿；`closeout` 全绿（报告级既有红 `quality:perf` / `quality:ear` 如实登记）；canonical 回写（plan/DOC-REGISTRY/README/AUDIT-LOG/next-steps-roadmap/handoff/架构总览/host-remaining-design-map/shim-retirement-ledger/UI-767）；证据 `acceptance/main-repo-extract-2026-12-17/`（含 `REPORT.md` 与 `e6-closeout.txt`）。
