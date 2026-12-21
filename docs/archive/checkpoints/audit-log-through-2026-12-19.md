# 审计广播台历史归档 · through 2026-12-19

> 来源声明：本档由 scripts/audit-log-compact.mjs 自动剪切生成（BLOCK-170 自稳设计；
> 活跃台只留「最后更新」链最近 8 条，本档=被淘汰链行原文追加，搬移不改写）。
> 状态与完成语义以 canonical 文档（roadmap/plan/DOC-REGISTRY）为准，本档仅作广播历史追溯。

最后更新：2026-12-19（✅ **CI-RECHECK-2026-12-18 收口（当前状态）**：用户发令「开始 CI-RECHECK」承接 next-phase-e2e-prompt §2 候选 A 验证型工作包（零产品代码）——只读核对确认镜像上传后 provision 由 failure（run 692=50315048693 / 579d149af，404）→ success（上传后新 run 50333798512 / d549b9086），目标达成；绿后披露 hygiene:check 死链新红（5 条 host/packages 软链指向 CI 未 provision 的 copilot-ui/shell-kit×2/pack-kit/skill-kit 4 仓），按完成标准第二分支「按归属另立包」登记 CI-PROVISION-HYGIENE-2026-12-18（planned 未开工；provision 扩 7 仓 + owner 上传 4 仓镜像属外部动作/新裁决点，Agent 不代行）；未 rerun/未改 provision action/未放宽 hygiene/零产品代码；既有 lint 债 117 条如实登记不代修；HK-01 5/5（红→绿）+ docs:check + ui:audit:check + hygiene:check + impact-map 契约 + closeout 全绿；证据 acceptance/ci-recheck-2026-12-18/。G0 永久 maintained · G1 进行中（六序按令推进）。）

<!-- audit-log-compact.mjs 追加 @ 2026-12-19T12:19:40.728Z -->
最后更新：2026-12-19（✅ **CI-PROVISION-HYGIENE-2026-12-18 收口（当前状态）**：用户发令「行 开整」→ CI provision 从 3 仓扩到 7 仓（+copilot-ui/shell-kit/pack-kit/skill-kit：4 pin 拉取 packages-<commit>.tar.gz + 解压断言 + marker 写 7 仓 + 5 条 host/packages 新链 test -e 解析断言）；4 workflow step 名同步 7 仓 + ci.yml 注释 7 仓/19 链接；hygiene 门禁未放宽；HK-01 4/4（红→绿）+ 定向门 + closeout 全绿；零产品代码；4 仓镜像上传经 owner 授权（ssh aliyun）完成（sha256 对账一致）→ CI run 50449817379 attempt 2 success 全绿（desktop-ci 最新笔 success）；证据 acceptance/ci-provision-hygiene-2026-12-18/。G0 永久 maintained · G1 进行中（六序按令推进）。）

<!-- audit-log-compact.mjs 追加 @ 2026-12-19T13:03:56.673Z -->
最后更新：2026-12-19（📋 **CROSS-LAYER-STABILITY-2026-12-19 planned 落档（动态包 · 未开工 · 当前状态）**：用户「先立一个动态包，通过聊天过程加入优化建议，不确定开始的情况下不要动手修复」→ 跨层耦合稳定性优化建议台账（§2 只增）：S-01 壳层 3 处 kernel 边角引用收口 / S-02 shell-kit 独立仓边界复核 / S-03 七仓消费矩阵固化；未开工、不占串行槽位、零产品代码；任何一条开工需 owner 逐条发令。G0 永久 maintained · G1 进行中（六序按令推进）。）

<!-- audit-log-compact.mjs 追加 @ 2026-12-19T13:56:34.688Z -->
最后更新：2026-12-19（✅ **CROSS-LAYER-STABILITY-2026-12-19 S-01 收口（壳层对 kernel 包 0 引用 · 当前状态）**：用户发令「可以的 开整吧」→ 壳层对 kernel 3 处边角引用收口：`diagnostic-redaction` 直引 `@petri/std/redaction`（dev+packaged）；`mcp-server` 删 kernel-adapters logger 改壳层本地 `logError`（stderr）；`runtime-hotswap-wiring` 的 `computeProtocolDigest` 改按 runtime-kit `DEFAULT_LAYOUT.protocolFile` 解析（同文件同 sha256）；HK-01 `test/cross-layer-stability-2026-12-19.test.mjs` 5/5（红→绿）+ `test/diagnostic-redaction.test.mjs` 路径同步 + 定向门 + closeout 全绿；证据 `acceptance/cross-layer-stability-2026-12-19/`；动态包 status 仍 planned（S-02~S-08 待裁决）。G0 永久 maintained · G1 进行中（六序按令推进）。）

<!-- audit-log-compact.mjs 追加 @ 2026-12-19T14:11:45.662Z -->
最后更新：2026-12-19（✅ **CROSS-LAYER-STABILITY-2026-12-19 S-09 收口（启动时 plugin load failed 修复 · 当前状态）**：用户发令「记 S-09 并开始」→ `src/plugin/paths.js` `resolveProjectRoot()` 不再返回 `host`，改返回仓根（dev `path.resolve(__dirname,'..','..')` / packaged `process.resourcesPath`，与 `core-utils.js` `_PROJECT_ROOT` 同语义）；4 处下游 `path.join(PROJECT_ROOT,'server',…)`（plugin-manager/installed/uninstall 的 plugin-loader.js + paths.js 的 server/config）恢复解析，`[desktop] plugin load failed: Cannot find module host/server/plugin-loader.js` 消除；HK-01 `test/cross-layer-stability-2026-12-19.test.mjs` 9/9（红→绿）+ 定向门 + closeout 全绿；证据 `acceptance/cross-layer-stability-2026-12-19/`；动态包 status 仍 planned（S-02~S-08 待裁决）。G0 永久 maintained · G1 进行中（六序按令推进）。）

<!-- audit-log-compact.mjs 追加 @ 2026-12-19T14:45:28.109Z -->
最后更新：2026-12-19（✅ **CROSS-LAYER-STABILITY-2026-12-19 S-02 收口（shell-kit 边界复核 · 当前状态）**：用户发令「可以的 直接搞完 S02-08」→ S-02 评估结论：`../petri-shell-kit` **维持独立仓**（不并入 `src/`；Electron 域单消费者；回并=重开 7 仓结构+失 `gate:kit-boundary`/`gate:shell-kit` 守护）；**冻结新增**（包集合 2 包 0.1.0、exports 显式，仅缺陷/安全修复，新增须 owner 裁决）；架构总览 §7 增维护边界段；HK-01 `test/cross-layer-stability-2026-12-19.test.mjs` 10/10（红→绿）+ 定向门 + closeout 全绿；证据 `acceptance/cross-layer-stability-2026-12-19/`；动态包 status 仍 planned（S-03~S-08 进行中）。G0 永久 maintained · G1 进行中（六序按令推进）。）

<!-- audit-log-compact.mjs 追加 @ 2026-12-20T00:42:00.123Z -->
最后更新：2026-12-19（✅ **CROSS-LAYER-STABILITY-2026-12-19 S-05 收口（frontend 3 环 + pages barrel 归位 · 当前状态）**：用户发令「可以的 直接搞完 S02-08」→ 3 环消除（`selection-bus-types` 类型外迁破 events↔selectionBus；`ChatModelPreset` 外迁 model-catalog 破 model-catalog↔useAiSettings；RightPanel 直引子模块 + 页面删全部 re-export 破 RightPanel↔project-workspace 并归位 barrel；DesktopSettingsPanel TerminalPanel 直引）；HK-01 `test/cross-layer-stability-2026-12-19.test.mjs` 13/13（红→绿）+ 前端 tsc + 定向 vitest 68/68 + 164/164 + closeout 全绿；证据 `acceptance/cross-layer-stability-2026-12-19/`；动态包 status 仍 planned（S-03、S-04、S-06、S-07、S-08 进行中）。G0 永久 maintained · G1 进行中（六序按令推进）。）

<!-- audit-log-compact.mjs 追加 @ 2026-12-20T01:24:05.517Z -->
最后更新：2026-12-19（✅ **CROSS-LAYER-STABILITY-2026-12-19 S-04 收口（架构门禁修复 · 当前状态）**：用户发令「可以的 直接搞完 S02-08」→ `CRUISE_TARGETS` 补 `server`（`['src','server','frontend/src']`，移 host 外部 SDK 噪音）；R3/R4 `^host`→`^server`；`.dependency-cruiser.cjs` 配 `tsConfig` 绝对路径解 `@/` 别名（未解析 1341→14）；实测 2316 模块 / 7592 依赖 / **0 违规 0 环**；`quality:arch` PASS + `arch-cycles-gate --check` PASS；HK-01 `test/cross-layer-stability-2026-12-19.test.mjs` 15/15（红→绿）+ closeout 全绿；证据 `acceptance/cross-layer-stability-2026-12-19/`；动态包 status 仍 planned（S-03、S-06、S-07、S-08 进行中）。G0 永久 maintained · G1 进行中（六序按令推进）。）

<!-- audit-log-compact.mjs 追加 @ 2026-12-20T03:50:01.431Z -->
最后更新：2026-12-19（✅ **CROSS-LAYER-STABILITY-2026-12-19 S-06 收口（libs→server 反向依赖收编 + 方向门禁 · 当前状态）**：用户发令「可以的 直接搞完 S02-08」→ `libs/libcore/init.js` → `server/boot/init-shared-backend.js`（调用方 3 处同步）；`libs/libcore/index.js` 删 `projectHarnessWorkflowJob` lazy require + `initSharedBackend` 导出（barrel 只导出 `configure`），注入改 `server/agent-runner.js` 直调 `agent-workflow`；`libs/libcore/project-run-layout.js` → `server/domain/project-run-layout.js`（15 server 文件 + 测试/脚本路径同步）；libs 5 条反向 require → 0 + 方向门禁（`test/libs-shared-layer.test.mjs` + HK-01）；HK-01 `test/cross-layer-stability-2026-12-19.test.mjs` 17/17（红→绿）+ 相关契约 22/22 + test:changed 全绿 + closeout 全绿；证据 `acceptance/cross-layer-stability-2026-12-19/`；动态包 status 仍 planned（S-03、S-07、S-08 进行中）。G0 永久 maintained · G1 进行中（六序按令推进）。）
