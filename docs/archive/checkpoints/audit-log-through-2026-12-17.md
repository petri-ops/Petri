# 审计广播台历史归档 · through 2026-12-17

> 来源声明：本档由 scripts/audit-log-compact.mjs 自动剪切生成（BLOCK-170 自稳设计；
> 活跃台只留「最后更新」链最近 8 条，本档=被淘汰链行原文追加，搬移不改写）。
> 状态与完成语义以 canonical 文档（roadmap/plan/DOC-REGISTRY）为准，本档仅作广播历史追溯。

最后更新：2026-12-17（✅ **RUNTIME-KIT-EXTRACT-2026-12-17 收口（K0–K5 完成 · 引擎抽为独立可复用库）**：用户发令「立项 你大致知道我的需求了 尽可能的实现复用性」→「按照计划一次性搞定并验收通过」——K1 宿主契约 ADR（`docs/runtime-kit-host-contract-adr-2026-12-17.md`：storeRoot/layout/runner/verification/hooks + 留宿主边界）；K2 独立仓 `../petri-runtime-kit`（`@petri/runtime-kit@0.1.0` commit `c02af07` tag `v0.1.0`：10 引擎模块 + defaults.js + index.js + migration-lint；`npm run check` = 54 tests + 边界 3 + minimal-host e2e 4 步 PASS）；K3 Petri 接入第一宿主（`host/packages/runtime-kit` 符号链接 + `runtime-kit-repo.pin.json` + `scripts/runtime-kit-pin-gate.mjs` `gate:runtime-kit` 并入 prebuild/closeout + `src/main/runtime-kit-loader.js` + 10 个 2 行 shim 引擎零副本 + wiring/ipc 留宿主 adapter + `electron-builder.yml` extraResources + `test/impact-map.json` 规则；Petri runtime 63/63 含 pin-gate 4/4）；K4 第二宿主复用样例（自定义 layout/env 键/端点/probe marker：构建→双端口切换→坏候选隔离回滚）；K5 closeout 31/31 PASS、证据 `acceptance/runtime-kit-extract-2026-12-17/`、docs:reconcile/docs:check PASS；未验证范围=打包态未重建重跑（已登记）；非范围=不抽壳业务/不跨技术栈/不发布/不改 protocol v1/不触碰 UI-763。G0 永久 maintained · G1 进行中（六序按令推进）。）
最后更新：2026-12-17（🚧 **RUNTIME-KIT-EXTRACT-2026-12-17 立项（active · K0）**：用户发令「立项 你大致知道我的需求了 尽可能的实现复用性」——把 `src/main/runtime-*.js`（11 文件 2609 行）运行时热更新/自进化引擎抽成可复用独立库（本地独立仓 `../petri-runtime-kit`，无远端/不发布；Petri 为第一宿主）；K0 落档：plan=`docs/runtime-kit-extract-plan-2026-12-17.md`、DOC-REGISTRY active（truthDomain=runtime-kit-extract）、README 513v、roadmap/handoff 当前状态；阶段 K1 宿主契约 ADR → K2 抽库（去 electron/core-utils/ipc 耦合）→ K3 Petri 接入 + pin/门禁 → K4 第二宿主复用验证 → K5 收口；非范围=不抽壳业务/不跨技术栈/不发布/不改 protocol v1/不热换壳二进制；串行槽位占用中，待 owner 发令进入 K1。）

<!-- audit-log-compact.mjs 追加 @ 2026-12-17T08:59:46.929Z -->
最后更新：2026-12-17（📋 **三仓残余收尾规划与主仓设计模式梳理落档（planned）**：TRI-REPO-RESIDUAL-2026-12-17（docs/tri-repo-residual-plan-2026-12-17.md）拆 R0–R5（kernel 文档/通用度/exports/复核残余；host-sdk 快照/文档/静默 catch；runtime-kit 打包态验证；pin+门禁+收口），未开工；HOST-REMAINING-DESIGN-MAP-2026-12-17（docs/host-remaining-design-map-2026-12-17.md）只读梳理未抽层设计模式与重构候选。G0 永久 maintained · G1 进行中（六序按令推进）。）
最后更新：2026-12-17（🔧 **RUNTIME-KIT-EXTRACT 复核补漏（A/B 档深度复核）**：① runtime-kit 0.1.1（commit `9069521` tag `v0.1.1`）——槽构建 `excludedRelPrefixes` 排除 `host/packages/runtime-kit`（壳层引擎不随活动槽，槽内不留副本）；② Petri pin 更新（0.1.1 / 冻结面 sha `f428b63f…`）+ pin-gate 测试版本断言同步；③ CI 镜像供给 action 纳入第三 pin（`../petri-runtime-kit` 拉取/校验/marker；四 workflow step 名 + ci 注释同步三仓 13 链接；镜像 tarball 需 owner 上传后 CI 可用）；④ 文档/注释同步（AGENTS.md、host/README.md、parallel-development-guide.md、afterPack.js）；⑤ 指令体量门禁修复（既有红 61005 > 60000 → 无损压缩至 59960，UPG-P0-02 HK-01 6/6）。验证：三仓 `npm run check` 全绿（kernel 47 / host-sdk 34 / runtime-kit 54）+ gate:kernel-repo / gate:runtime-kit / gate:kernel-boundaries PASS + Petri runtime 63/63 PASS + closeout 全绿。G0 永久 maintained · G1 进行中（六序按令推进）。）

<!-- audit-log-compact.mjs 追加 @ 2026-12-17T10:35:39.996Z -->
最后更新：2026-12-17（✅ **TRI-REPO-RESIDUAL-2026-12-17 收口（R0–R5 完成）**：三仓残余收尾——kernel `2ef8a0a`（0.3.0；51 tests）+ host-sdk `cd1e645`（已 push；34 tests）+ runtime-kit 打包态双 drill PASS；pin/gate/test:changed/closeout 全绿；证据 `acceptance/tri-repo-residual-2026-12-17/`。G0 永久 maintained · G1 进行中（六序按令推进）。）
最后更新：2026-12-17（🔵 **TRI-REPO-RESIDUAL-2026-12-17 启动（active · R0）**：用户发令「行 TRI-REPO-RESIDUAL-2026-12-17 R0-R5 一次性搞定」——D-K1/D-K2/D-K3/D-B8 默认推荐全批；三仓 check 基线冻结落 `acceptance/tri-repo-residual-2026-12-17/`；R1 kernel → R2 host-sdk → R3 runtime-kit+打包态 → R4 pin/门禁 → R5 收口。G0 永久 maintained · G1 进行中（六序按令推进）。）

<!-- audit-log-compact.mjs 追加 @ 2026-12-17T12:01:15.955Z -->
最后更新：2026-12-17（✅ **HOST-REMAINING-REFACTOR-2026-12-17 收口（H1–H4 完成）**：主仓未抽层重构首包——`server-main.js` 抽 `boot/{exit-lifecycle,startup-recovery,event-loop-monitor}` 469→319 行 + 特征化测试 5；test:changed 177/closeout 31/31 全绿；证据 `acceptance/host-remaining-refactor-2026-12-17/`；B/C/D/E/F 另包。G0 永久 maintained · G1 进行中（六序按令推进）。）
最后更新：2026-12-17（🔵 **HOST-REMAINING-REFACTOR-2026-12-17 启动（active）**：用户发令「好的 继续」——主仓未抽层重构首包：`server-main.js` 非顺序敏感装配块抽 `host/server/boot/*` + 特征化测试；行为零变化、门禁/closeout 收口。G0 永久 maintained · G1 进行中（六序按令推进）。）

<!-- audit-log-compact.mjs 追加 @ 2026-12-17T12:57:58.764Z -->
最后更新：2026-12-17（✅ **HOST-REFACTOR-BF-2026-12-17 收口（B–F 完成）**：B 去单体 / C 46 薄 shim 退场 / D helpers 收编+门禁 / E preload 生成 / F 工作台拆分；test:changed 全绿 + closeout 31/31；证据 `acceptance/host-refactor-bf-2026-12-17/`。G0 永久 maintained · G1 进行中（六序按令推进）。）
最后更新：2026-12-17（🔵 **HOST-REFACTOR-BF-2026-12-17 启动（active）**：用户发令「可以的 那你开整吧 按照计划逐个一次性推完」——B–F 逐项推进（去单体/shim 退场/helpers 去重/IPC 生成/前端工作台拆分）。G0 永久 maintained · G1 进行中（六序按令推进）。）

<!-- audit-log-compact.mjs 追加 @ 2026-12-17T13:19:58.338Z -->
最后更新：2026-12-17（✅ **HOST-REFACTOR-F2-2026-12-17 收口（页面壳拆分完成）**：`project-workspace.tsx` 1071→619 行（8 hook + 3 展示组件，行为零变化）；新增 11 测试文件 45 tests；test:changed 52/325、build、closeout 31/31 全绿；尺寸例外移除（16→15）；证据 `acceptance/host-refactor-f2-2026-12-17/`。G0 永久 maintained · G1 进行中（六序按令推进）。）
最后更新：2026-12-17（🔵 **HOST-REFACTOR-F2-2026-12-17 启动（active）**：用户发令「下一步：HOST-REFACTOR-F2（Jev 不可用，按候选首位兜底）」——project-workspace.tsx 1071 行页面壳继续拆 JSX/副作用簇，行为零变化。G0 永久 maintained · G1 进行中（六序按令推进）。）

<!-- audit-log-compact.mjs 追加 @ 2026-12-17T15:00:22.596Z -->
最后更新：2026-12-17（🔵 **RULING-ABC-DECISION-2026-12-17 启动（active）**：用户回「行」批准 UI-OBSERVATION-BATCH 一次性裁决 A1+B1+C1；12 条挂账按批准标准补实机判据，无证据不翻 verified。G0 永久 maintained · G1 进行中（六序按令推进）。）
最后更新：2026-12-17（✅ **UI-OBSERVATION-BATCH-2026-12-17 收口（观感挂账集中预审）**：16 条离屏实机判据 17/17；UI-738/759/747/763 翻 verified（含 CSS 特异性根因修复），其余 12 条缺标准/特定实机态保留并出一次性裁决材料；证据 `acceptance/ui-observation-batch-2026-12-17/`。G0 永久 maintained · G1 进行中（六序按令推进）。）
最后更新：2026-12-17（🔵 **UI-OBSERVATION-BATCH-2026-12-17 启动（active）**：用户发令「开工这次搞定」——deferred 10 + 近期 in_progress 6 集中实机预审，按偏好预审闭环逐条判据；无偏好标准不代签，保留状态并出裁决材料。G0 永久 maintained · G1 进行中（六序按令推进）。）

<!-- audit-log-compact.mjs 追加 @ 2026-12-17T15:15:26.968Z -->
最后更新：2026-12-17（🔵 **UI-699-761-DATA-STATE-BACKLOG-2026-12-17 启动（active）**：用户发令「开始 UI-699-761-DATA-STATE-BACKLOG」——为 UI-699（会话/结果库长列表）与 UI-761（releaseNotes/回滚数据态）按 A1/B1 补实机证据；HK-01 红绿先行、离屏 CDP 9223、不伪造数据态。G0 永久 maintained · G1 进行中（六序按令推进）。）
最后更新：2026-12-17（✅ **RULING-ABC-DECISION-2026-12-17 收口（A1+B1+C1 落地）**：用户原话「行」批准；12 条中 10 条按实机判据翻 verified，UI-699/761 数据态不可达保留；A1 错误文案单源修复（3 tests）；flow 13/13、closeout 31/31 全绿，证据 `acceptance/ruling-abc-decision-2026-12-17/`。G0 永久 maintained · G1 进行中（六序按令推进）。）

<!-- audit-log-compact.mjs 追加 @ 2026-12-17T15:44:27.634Z -->
最后更新：2026-12-17（📋 **MAIN-REPO-EXTRACT-2026-12-17 planned 落档（未开工 · 当前状态）**：用户发令「能独立的都独立 设计好合理 做好计划准备开证」——主仓可独立件全量抽离规划 E0–E6：E1 `petri-pack-kit`（`@petri/pack-sdk`，含 shared-pack-assets）；E2 `petri-shell-kit`（`@petri/electron-backend` + `@petri/electron-security`）；E3 `petri-skill-kit`（`@petri/skill-sdk`，需 D-3 归属裁决）；E4 `@petri/host-executors` 并入 host-sdk 新包；E5 `petri-copilot-ui`（`@petri/copilot-ui`）；E6 全仓 pin/gate/打包/closeout 收口。目标 3 仓 13 包 → 7 仓 19 包；`shared-telemetry` / `mobile-gateway` / 产品业务留守主仓；不发布/不建远端/零新依赖。6 个默认推荐裁决点（D-1～D-6）；未开工，串行槽位空闲，待 owner 发令进入 E0。G0 永久 maintained · G1 进行中（六序按令推进）。）
最后更新：2026-12-17（✅ **UI-699-761-DATA-STATE-BACKLOG-2026-12-17 收口（数据态补证）**：用户发令；UI-699 会话行长列表实机判据 pass（19 行 cv auto 19/19 + rAF 滚动实测 120.1fps + 截图；结果库行组件自 UI-657 无页面挂载如实记录）翻 verified；UI-761 打包态实机判据 pass（真实 updater 链路 + 本地 https feed 0.0.8 + 真实旧包历史 0.0.6，更新说明仅前 3 条 + 下载/回滚按钮在场）翻 verified；flow 2/2、HK-01 4/4、closeout 全绿，证据 `acceptance/ui-699-761-data-state-backlog-2026-12-17/`。G0 永久 maintained · G1 进行中（六序按令推进）。）

<!-- audit-log-compact.mjs 追加 @ 2026-12-17T16:10:52.932Z -->
最后更新：2026-12-17（✅ **MAIN-REPO-EXTRACT-2026-12-17 收口（当前状态）**：用户发令「能独立的都独立 设计好合理 做好计划准备开证」→「行！冲」批准 D-1～D-6——E0–E6 全部完成，目标 3 仓 13 包 → 7 仓 19 包：E1 `../petri-pack-kit`（`@petri/pack-sdk@0.1.0`，含 shared-pack-assets）、E2 `../petri-shell-kit`（`@petri/electron-backend` + `@petri/electron-security` 0.1.0）、E3 `../petri-skill-kit`（`@petri/skill-sdk@0.1.0`）、E4 `../petri-host-sdk` 新包 `@petri/host-executors@0.1.0-preview.0`（6 个 1.0 冻结包不动）、E5 `../petri-copilot-ui`（`@petri/copilot-ui@0.1.0`，shared-copilot 迁出，UI-767 纯路径迁移）、E6 全仓 pin/gate（7 条 gate 并入 prebuild/closeout）/符号链接 19/extraResources/closeout/build 收口；各新仓 `npm run check` 全绿 + 边界门禁，Petri `test:changed`/`closeout`/`build:spa`/`docs:check` 全绿；行为零变化、不发布/不建远端/零新第三方依赖；打包态未重建如实登记；证据 `acceptance/main-repo-extract-2026-12-17/`；串行槽位空，下一步待 owner 发令。G0 永久 maintained · G1 进行中（六序按令推进）。）
最后更新：2026-12-17（🔵 **MAIN-REPO-EXTRACT-2026-12-17 启动（active · 串行槽位）**：用户发令「行！ 冲」批准 D-1～D-6 默认推荐——E0–E6 单包串行：E1 `petri-pack-kit` / E2 `petri-shell-kit` / E3 `petri-skill-kit` / E4 `@petri/host-executors` / E5 `petri-copilot-ui` / E6 全仓收口；目标 7 仓 19 包；行为零变化、不发布/不建远端/零新依赖。G0 永久 maintained · G1 进行中（六序按令推进）。）

<!-- audit-log-compact.mjs 追加 @ 2026-12-18T00:54:48.869Z -->
最后更新：2026-12-17（✅ **PKG-REBUILD-SMOKE-2026-12-17 收口（当前状态）**：用户发令「查看交接文档 继续干活」——P1 打包态重建（electron-builder 下载挂起 → 缓存官方 Electron 44.7.0 arm64 zip `-c.electronDist` 成功；`Petri.app` 0.0.7 arm64 / `Petri-0.0.7-arm64.dmg` 224,745,196B sha512 `6Y+PV8D…Fmng==` / build-subject sourceCommit `5137764b5` = HEAD）；P2 `scripts/pkg-rebuild-smoke.mjs` 68 步全过（产物/DMG sha512+只读挂载/Resources 18 包 name+version 对真源/runtime smoke/真实启动 `/api/health` readiness + CDP 页面 `window.petri` 32 keys + 核心 GET API）+ 双 packaged drill PASS（hotswap 8 步含 detach/attach 同 pid；self-evolve 6 步 0.0.7→0.0.8 双端口切换 + 坏候选 0.0.9 隔离；hotswap drill P6 baseEnv 补 `PETRI_DISABLE_SAFE_STORAGE=1` 修无头 Keychain 阻塞）；P3 `npm rebuild better-sqlite3` 恢复 Node ABI + `test:changed` 82/82 + `docs:check` 263；证据 `acceptance/pkg-rebuild-smoke-2026-12-17/`；未签名/未公证未上传 Release 如实登记；串行槽位空，下一步待 owner 发令。G0 永久 maintained · G1 进行中（六序按令推进）。）
最后更新：2026-12-17（🔵 **PKG-REBUILD-SMOKE-2026-12-17 启动（active · 串行槽位）**：用户发令「查看交接文档 继续干活」——承接交接文档 §6 单一建议，MAIN-REPO-EXTRACT 后打包态统一重建 + packaged smoke 补齐打包态验证闭环：P0 启动登记 → P1 `build:mac-arm64` 重建（7 仓 19 包进包）→ P2 packaged smoke（产物对账 / Resources 18 包 / runtime smoke / 真实启动健康核心链路）+ 双 packaged drill 复验 → P3 `npm rebuild better-sqlite3` 恢复 Node ABI + 定向回归 → P4 closeout 收口；不发布/不打 tag/零新依赖。G0 永久 maintained · G1 进行中（六序按令推进）。）

<!-- audit-log-compact.mjs 追加 @ 2026-12-18T01:03:52.144Z -->
最后更新：2026-12-17（🔵 **UI-767-PACKAGED-ACCEPTANCE-2026-12-17 启动（active · 串行槽位）**：用户发令「开干 整完」——E5 copilot-ui 共享包迁出后打包态实机观感验收：打包态离屏实例（`PETRI_TEST_INSTANCE=1` + 隔离 dataDir/userData + CDP 9225）真实会话数据驱动 `CopilotMarkdown`/文件引用/ActionCard 挂载面 + 逐条偏好判据 + 截图 → UI-767 翻 verified + `ui:audit:triage` → closeout 收口；不代签/零新依赖。G0 永久 maintained · G1 进行中（六序按令推进）。）

<!-- audit-log-compact.mjs 追加 @ 2026-12-18T01:21:05.760Z -->
最后更新：2026-12-17（🔵 **BLUEPRINT-CLEANUP-2026-12-17 启动（active · 串行槽位）**：用户发令「对列出的所有事项进行全方位规划，并按波次分阶段推进……所有列出的内容都需要完成修改」——按上轮只读核对结论分波落地：W0 登记 → W1 翻正 5 份已完成蓝图状态 → W2 归档 3 份过时蓝图 → W3 修订保留类蓝图口径（G0-LF §28 / remaining-work-plan / host-remaining-design-map 13→19）→ W4 task 清账 + 契约测试 + closeout；纯文档零产品代码、不改历史正文结论、不代签观感。G0 永久 maintained · G1 进行中（六序按令推进）。）
