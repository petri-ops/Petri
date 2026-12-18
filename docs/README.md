515q. [`result-core-repatriate-plan-2026-12-18.md`](./result-core-repatriate-plan-2026-12-18.md) — 2026-12-18 **completed（RESULT-CORE-REPATRIATE-2026-12-18 · shared-backend 回迁主仓 libs/ / 用户发令「移到 libs 中 不是 host 不需要独立维护 跟项目随行 根路径下」）**：真源 188 文件从独立仓回迁 libs/shared-backend，撤销 pin/gate 接线，346 处引用零改动，基线同步（knip/eslint/post-k7/impact-map）；定向 56/56 + docs/ui 全绿，closeout 除 9 条既有红外全绿；证据 acceptance/result-core-repatriate-2026-12-18/。G0 永久 maintained · G1 进行中（六序按令推进）。
515p. [`shared-backend-decompose-plan-2026-12-18.md`](./shared-backend-decompose-plan-2026-12-18.md) — 2026-12-18 **planned（SHARED-BACKEND-DECOMPOSE-2026-12-18 · shared-backend 拆散优化规划）**：用户发令「拆散优化就是目前要做的事情 能否规划一下立包搞定」——基于 188 文件依赖实测（domain 内部互引 157 次不可按进程拆、core 7 个多进程共用、3 个真零引用），W1 core 精简 / W2 domain 按内聚子域成组拆为 libs/ 子库 / W3 compat 退役 / W4 governance 归位 / W5 引用重写+基线+收口；红线=按依赖聚类整组搬迁、行为零变化。待 REPATRIATE 收口后执行。
515o. [`shared-backend-extract-plan-2026-12-18.md`](./shared-backend-extract-plan-2026-12-18.md) — 2026-12-18 **completed（SHARED-BACKEND-EXTRACT-2026-12-18 · shared-backend 独立成仓 / 用户发令「行的 开整」）**：抽仓包（先整理再抽仓第二步）——真源迁至独立仓 ../petri-shared-backend@v1.0.0，主仓 host/shared-backend 符号链接 + pin/gate + extraResources；346 处引用零改动、4 处宿主路径改 PETRI_HOST_ROOT 注入；独立仓 check 绿（129 模块/8 软链）+ test:changed 339/339 + closeout PASS；零新依赖/未发布/无远端；证据 acceptance/shared-backend-extract-2026-12-18/。G0 永久 maintained · G1 进行中（六序按令推进）。
515n. [`result-core-organize-plan-2026-12-18.md`](./result-core-organize-plan-2026-12-18.md) — 2026-12-18 **completed（RESULT-CORE-ORGANIZE-2026-12-18 · Result Studio 归位 + shared-backend 四区切分 / 用户发令「行」「注意不要跑偏」）**：整理包（先整理再抽仓第一步）——Result Studio 三处归位（前端 53 文件→artifact-core / 12 模块去 -studio 入 domain / pack+category→result，kernel 域键同步+pin）；shared-backend 四区切分（core 22/domain 114/compat 14/governance 35）+ barrel 39→2 收敛 + 删 2 死文件；纯改名零行为变化；HK-01 7/7 + 邻域 43/43 + ui:audit/docs/reconcile 全绿，test:changed 1 fail=UI-699 既有非本包、closeout 除该既有红外全绿；UI-771 广播注记零代签；证据 acceptance/result-core-organize-2026-12-18/。G0 永久 maintained · G1 进行中（六序按令推进）。
515m. [`ui-ledger-reconcile-plan-2026-12-18.md`](./ui-ledger-reconcile-plan-2026-12-18.md) — 2026-12-18 **completed（UI-LEDGER-RECONCILE-2026-12-18 · UI 台账状态词归位）**：用户发令「行」——15 条已闭合条目（12 verified / 3 cancelled）标题追加终态标注（原批注/正文保留）；分诊债 21→6（verified 512→524、closed 16→19、blocked 15→1、live-missing 6→5）；6 条 in_progress 未翻零代签；HK-01 5/5 + closeout 全绿；零产品代码。
515l. [`feature-slimming-s4-plan-2026-12-18.md`](./feature-slimming-s4-plan-2026-12-18.md) — 2026-12-18 **completed（FEATURE-SLIMMING-S4-2026-12-18 · 结构性瘦身）**：用户发令「行的 S1-S4逐个整完」——W1 工具按需加载扩展（domain-availability manifest 驱动 + kernel tool-router TOOL_FAMILIES 19 域 + 过期注释修正；kernel commit `eca0709` + pin 同步）+ W2 设置分区合并 13→9（旧深链归一，UI-769 verified 实机 11/11）+ W3 入口收敛（左栏快捷组只留新建任务，4 主面外入口走命令面板/深链，UI-770 verified 实机 7/7）；实机验收 flow ui-769-770 18/18 PASS（重复标题已修）；HK-01 6/6 + closeout 全绿；零新依赖。
515k. [`legacy-discovery-index-2026-12-18.md`](./legacy-discovery-index-2026-12-18.md) — 2026-12-18 **reference（历史发现面折叠索引 · S3）**：把 completed/reference 文档、月度 doc-index、`scripts/*` 历史 block 脚本与 `acceptance/` 证据入口折叠成导航索引；不删除/不移动任何文件、不是第二真源。
515j. [`feature-slimming-s3-plan-2026-12-18.md`](./feature-slimming-s3-plan-2026-12-18.md) — 2026-12-18 **completed（FEATURE-SLIMMING-S3-2026-12-18 · 发现面折叠）**：用户发令「行的 S1-S4逐个整完」——历史文档/脚本索引化（不删文件）+ Result Studio 内核资产退役注记（UI-768）+ compareVersions 命名注记；零删除、观感零代签；HK-01 5/5 + closeout 全绿。
515i. [`feature-slimming-s2-plan-2026-12-18.md`](./feature-slimming-s2-plan-2026-12-18.md) — 2026-12-18 **completed（FEATURE-SLIMMING-S2-2026-12-18 · 死代码逐案清理核验）**：用户发令「行的 S1-S4逐个整完」——knip 保留面 250 键复核 0 真死候选，零删除、基线不下调；HK-01 4/4 + closeout 全绿；零产品代码。
515h. [`feature-slimming-s1-plan-2026-12-18.md`](./feature-slimming-s1-plan-2026-12-18.md) — 2026-12-18 **completed（FEATURE-SLIMMING-S1-2026-12-18 · 删除 interpret 410 退役桩）**：用户发令「开始 S1 删除 interpret 410 退役桩」——仅移除 host/server/routes/ai-legacy.js 中 /api/ai/interpret 的 410 桩与注册点；helper interpret.js / block111-p0-calibrate.mjs / block111-marker-classification.test.mjs 保留为历史证据；红线=不扩大到 REST 292 个无静态引用端点、不重开已裁决冻结项、观感零代签；HK-01 红绿先行 + 定向测试 + closeout + commit/push。
515g. [`feature-slimming-s0-plan-2026-12-18.md`](./feature-slimming-s0-plan-2026-12-18.md) — 2026-12-18 **completed（FEATURE-SLIMMING-S0-2026-12-18 · 功能面证据化盘点）**：用户问「是否够彻底、开整还是复核」→ 选择开整 S0（把复核固化为可复算证据，不再泛读）；只读脚本产出 `acceptance/feature-slimming-2026-12-18/inventory.json`：REST 端点静态引用分类、knip 250 键两维分类、UI 路由达性、工具分层 124/53/69/2、规模计数；零删除/零产品代码/不重开冻结项；契约测试 5/5、docs:check 269、closeout 全绿；knip 250 键 0 真死候选、S2 无候选可删、S1 收敛 interpret 410 桩一项。G0 永久 maintained · G1 进行中（六序按令推进）。
515f. [`feature-surface-slimming-audit-2026-12-18.md`](./feature-surface-slimming-audit-2026-12-18.md) — 2026-12-18 **reference（Petri 功能面冗余核查与瘦身计划 / advisory 只读）**：现读盘点 UI 10 主路由+4 窗口路由/设置 15 分区/工具 124（53/69/2）/REST 374/IPC 185/技能 14/包 4/knip 冻结面 250（104 exports/84 files/62 types）；冗余分 A 明确冗余（`/api/ai/interpret` 410 退役桩、命名错位 util、knip 两维甄别、发现面索引折叠）/ B 伪冗余（深链重定向、resume 链式 next()、24 host binder、87 dev 零调用工具、RS 内核资产、多窗、双 updater）/ C 结构性需改判 / D 已裁决冻结；瘦身波次 S0 证据化盘点 → S1 低风险退役 → S2 死代码逐案 → S3 发现面折叠，S4 不启动；本轮零删除零产品代码。G0 永久 maintained · G1 进行中（六序按令推进）。
515e. [`decisions-execution-plan-2026-12-18.md`](./decisions-execution-plan-2026-12-18.md) — 2026-12-18 **completed（DECISIONS-EXECUTION-2026-12-18 · 裁决与可执行项推进）**：按用户发令对 A–F 全部候选节点逐项明确裁决（外部项全不做/销号，SUS 不投放、六格真机不做、隧道 provider 不接、对外发布禁止），排除外部条件项后执行 W1 v0.0.7 本地发布候选冻结与 W2 旧蓝图二批清理（vision §10/§11 口径修订 + G1 六序剩余 3 项并入 remaining-work-plan + pending-work-backlog 降级 + stage-34/RS 注记 + charter 指针同步），W3 裁决台账回写；零产品代码；契约测试 5/5、docs:check 267、closeout 全绿；证据 `acceptance/decisions-execution-2026-12-18/`。G0 永久 maintained · G1 进行中（六序按令推进）。
515d. [`blueprint-review-handoff-2026-12-17.md`](./blueprint-review-handoff-2026-12-17.md) — 2026-12-17 **reference（早期蓝图宏观判断与未完成候选工作节点交接 / advisory）**：回顾 G0–G6 阶段阶梯（G0 永久 maintained；G1 六序大半过时需收敛；G2 前置 Pack SDK+3 标杆包已由 UPG 提前交付、Evidence Graph v1 未建；G3–G6 仍 LATER/RESEARCH/north-star）；蓝图清单宏观判断（已处理 8 份 + 仍需处理 6 项建议：G1 六序合并入 remaining-work-plan / vision §10 口径修订 / pending-work-backlog 降级 / stage-34 与 RS 旧计划归档注记 / charter 指针同步 + 保留不动 7 份）；未完成候选工作节点按 A 发布对外 / B 体验观感 / C 工程遗留 / D 架构治理 / E 阶段推进 / F 明确不做 六组列出（P1–P3 + 依赖）；含依赖图与 5 条下一步建议。G0 永久 maintained · G1 进行中（六序按令推进）。
515c. [`blueprint-cleanup-plan-2026-12-17.md`](./blueprint-cleanup-plan-2026-12-17.md) — 2026-12-17 **completed（BLUEPRINT-CLEANUP-2026-12-17 · 蓝图清理与状态归位 / 用户发令「所有列出的内容都需要完成修改」）**：W1 翻正 5 份已完成蓝图（product-upgrade/agent-kernel-sdk/qoder/repair-roadmap→completed，host-sdk-post→reference）；W2 归档 3 份过时蓝图至 `docs/archive/blueprints/`（next-work-blueprint-2026-11-16 / next-phase-e2e-plan-2026-11-17 / next-phase-w10-handoff-2026-12-08，registry archived/canonical:false/去 truthDomain）；W3 保留类修订（G0-LF §28 Result Studio 已退役、remaining-work-plan 2026-12-17 现读刷新、host-remaining-design-map 七独立仓 19 链接）；W4 task 清账（9 total/3 open-failed→0）+ 契约测试 `test/blueprint-cleanup.test.mjs` 5/5 + docs:reconcile 0 候选 + docs:check 265 + closeout 全绿；纯文档零产品代码；证据 `acceptance/blueprint-cleanup-2026-12-17/`。G0 永久 maintained · G1 进行中（六序按令推进）。
515b. [`ui-767-packaged-acceptance-plan-2026-12-17.md`](./ui-767-packaged-acceptance-plan-2026-12-17.md) — 2026-12-17 **completed（UI-767-PACKAGED-ACCEPTANCE-2026-12-17 · Copilot UI 共享包迁出后打包态实机观感验收 / 用户发令「开干 整完」）**：E5 copilot-ui 迁出后，重建打包态 `dist/mac-arm64/Petri.app` 0.0.7 离屏实例（`PETRI_TEST_INSTANCE=1` + 隔离 dataDir/userData + 外部隔离后端 :3001，CDP 9225，初始页 `http://localhost:3002/?test=1`）实机验收——真实项目/会话 + `copilot_messages` 驱动 `SimpleChat` → `CopilotMarkdown`（`@petri/copilot-ui` 经 Vite 进打包 `Resources/frontend/dist`）；逐条判据 10/10 pass（`.cp-md` 根、标题 `h4.cp-h-2`「实现要点」、列表 3、表格 2 行收敛 `.cp-table-scroll`、代码块、文件引用 `a.cp-file-ref[workspace]`×2、点击打开工作区文件预览、无横向溢出 body/md/row=0、打包态边界 petri-desktop UA + `window.petri` 32 keys；ActionCard 无挂载面如实记录）；截图 `ui-767-copilot-ui.webp` + `ui-767-copilot-file-ref-open.webp`；**UI-767 翻 verified**；flow `ui-767-copilot-ui` 1/1 PASS、HK-01 4/4、`ui:audit:triage` 重算 + `ui:audit:check` PASS、closeout 全绿；零产品代码改动/零新依赖；证据 `acceptance/ui-767-packaged-acceptance-2026-12-17/`。G0 永久 maintained · G1 进行中（六序按令推进）。
515a. [`pkg-rebuild-smoke-plan-2026-12-17.md`](./pkg-rebuild-smoke-plan-2026-12-17.md) — 2026-12-17 **completed（PKG-REBUILD-SMOKE-2026-12-17 · MAIN-REPO-EXTRACT 后打包态重建与 packaged smoke / 用户发令「查看交接文档 继续干活」）**：P1 `build:mac-arm64` 重建（electron-builder 下载挂起 → 缓存 Electron zip `-c.electronDist` 成功；`Petri.app` 0.0.7 arm64、`Petri-0.0.7-arm64.dmg` 224,745,196B、build-subject sourceCommit `5137764b5`）；P2 `scripts/pkg-rebuild-smoke.mjs` 68 步全过（Info.plist/arm64/build-subject、DMG sha512+挂载、Resources 18 包（kernel 6 + host-sdk 7 含 host-executors + runtime-kit + pack-sdk + electron-backend/security + skill-sdk）、runtime smoke、真实启动 `/api/health` readiness + CDP 页面 `window.petri` 桥 + 核心 GET API）+ 双 packaged drill PASS（hotswap 8 步；self-evolve 6 步 0.0.7→0.0.8 双端口 + 坏候选 0.0.9 隔离；hotswap drill P6 baseEnv 补 `PETRI_DISABLE_SAFE_STORAGE=1`）；P3 `npm rebuild better-sqlite3` 恢复 Node ABI + `test:changed` 82/82 + `docs:check` 263；证据 `acceptance/pkg-rebuild-smoke-2026-12-17/`。不发布/不打 tag/零新依赖。G0 永久 maintained · G1 进行中（六序按令推进）。
514h. [`main-repo-extract-plan-2026-12-17.md`](./main-repo-extract-plan-2026-12-17.md) — 2026-12-17 **completed（MAIN-REPO-EXTRACT-2026-12-17 · 主仓可独立件全量抽离 / 用户发令「能独立的都独立 设计好合理 做好计划准备开证」→「行！冲」）**：E0–E6 全部完成，目标达成 3 仓 13 包 → 7 仓 19 包（`host/packages` 19 链接）——E1 `../petri-pack-kit`（`@petri/pack-sdk@0.1.0`，含 shared-pack-assets 并入）；E2 `../petri-shell-kit`（`@petri/electron-backend` + `@petri/electron-security` 0.1.0）；E3 `../petri-skill-kit`（`@petri/skill-sdk@0.1.0`）；E4 `../petri-host-sdk` 新包 `@petri/host-executors@0.1.0-preview.0`（6 个 1.0 冻结包不动）；E5 `../petri-copilot-ui`（`@petri/copilot-ui@0.1.0`，shared-copilot 迁出）；E6 全仓 pin/gate/extraResources/closeout/build 收口。各新仓 `npm run check` 全绿 + 边界门禁；Petri 7 条 pin gate 并入 prebuild/closeout、`test:changed`/`closeout`/`build:spa`/`docs:check` 全绿；行为零变化、不发布/不建远端/零新第三方依赖；`shared-telemetry` / `mobile-gateway` / 产品业务留守主仓；打包态未重建如实登记；证据 `acceptance/main-repo-extract-2026-12-17/`。G0 永久 maintained · G1 进行中（六序按令推进）。
514g. [`ui-699-761-data-state-backlog-plan-2026-12-17.md`](./ui-699-761-data-state-backlog-plan-2026-12-17.md) — 2026-12-17 **completed（UI-699-761-DATA-STATE-BACKLOG-2026-12-17 · 用户发令「开始 UI-699-761-DATA-STATE-BACKLOG」）**：UI-699 会话行长列表实机（19 行 cv auto + rAF 滚动实测）与 UI-761 打包态实机（releaseNotes 前 3 条 + 回滚到 v0.0.6）两条翻 verified；结果库行组件无挂载面如实记录；flow 2/2、HK-01 4/4、closeout 全绿。
514f. [`ruling-abc-decision-plan-2026-12-17.md`](./ruling-abc-decision-plan-2026-12-17.md) — 2026-12-17 **completed（RULING-ABC-DECISION-2026-12-17 · 用户回「行」批准 A1+B1+C1）**：10 条实机判据翻 verified（含 A1 错误文案单源修复），UI-699/761 数据态不可达保留；flow 13/13、closeout 31/31 全绿。
514e. [`ui-observation-batch-plan-2026-12-17.md`](./ui-observation-batch-plan-2026-12-17.md) — 2026-12-17 **completed（UI-OBSERVATION-BATCH-2026-12-17 · 观感挂账集中预审 / 用户发令「开工这次搞定」）**：16 条实机判据 17/17；UI-738/759/747/763 翻 verified，其余 12 条保留并出一次性裁决材料；不代签。
514d. [`host-refactor-f3-plan-2026-12-17.md`](./host-refactor-f3-plan-2026-12-17.md) — 2026-12-17 **completed（HOST-REFACTOR-F3-2026-12-17 · 主仓剩余超预算大文件拆分 / 用户发令「好的 搞完宿主的优化」）**：宿主/壳层 8 + 前端 5 共 13 文件全拆至 ≤700 行；尺寸例外 15→0 清零；test:changed（Node 1120 + 前端 322/1053）、closeout 31/31 全绿；行为零变化。
514c. [`host-refactor-f2-plan-2026-12-17.md`](./host-refactor-f2-plan-2026-12-17.md) — 2026-12-17 **completed（HOST-REFACTOR-F2-2026-12-17 · project-workspace 页面壳 JSX/副作用簇继续拆分 / 用户发令「下一步：HOST-REFACTOR-F2…」）**：`project-workspace.tsx` 1071→619 行（−452）；抽 8 hook 模块（项目数据/harness 索引/右栏事件/会话种子/URL 动作/结果打开/结果选择/copilot 上下文）+ 3 展示组件（早退屏/横幅/关闭弹层）；新增 11 测试文件 45 tests；test:changed 52 文件 325 tests、closeout 31/31 PASS；700 预算内移除尺寸例外。
514b. [`host-refactor-bf-plan-2026-12-17.md`](./host-refactor-bf-plan-2026-12-17.md) — 2026-12-17 **completed（HOST-REFACTOR-BF-2026-12-17 · 主仓未抽层重构 B–F / 用户发令「可以的 那你开整吧 按照计划逐个一次性推完」）**：B 去单体（`mcp/registry` 984→597、`plugin-loader` 906→679）；C 46 薄 shim 退场（157 处 require 迁 host/packages 真源，24 binder 归类宿主 adapter）；D `defaultDeepseekKeyLookup` 5→1 / `sha256` 8→1 + G6 门禁；E `channels.js`+`preload.template`→`generate-preload.mjs` 生成 `src/preload.js`；F `ToolActivityList` 1029→309 + `project-workspace` 抽 `useWorkspaceCloseGuards`；test:changed/closeout 31/31 PASS。
514a. [`host-remaining-refactor-plan-2026-12-17.md`](./host-remaining-refactor-plan-2026-12-17.md) — 2026-12-17 **completed（HOST-REMAINING-REFACTOR-2026-12-17 · 主仓未抽层重构首包 / 用户发令「好的 继续」）**：`server-main.js` 非顺序敏感装配块抽至 `host/server/boot/{exit-lifecycle,startup-recovery,event-loop-monitor}.js`（469→319 行，顺序敏感锚点原位）+ 特征化测试 `test/server-boot-modules.test.mjs` 5；test:changed 177 tests、closeout 31/31 PASS；B/C/D/E/F 候选不动另包发令。
513z. [`host-remaining-design-map-2026-12-17.md`](./host-remaining-design-map-2026-12-17.md) — 2026-12-17 **reference（HOST-REMAINING-DESIGN-MAP-2026-12-17 · 主仓未抽层细化与设计模式梳理）**：只读零改动——壳层/服务层/共享后端/前端规模实测、设计模式（薄入口+composition root、注册表、工厂+DI、facade/adapter/shim、单写入 DAO、单一真源契约）、跨层契约、重构候选评估（只记录不动手）。
513y. [`tri-repo-residual-plan-2026-12-17.md`](./tri-repo-residual-plan-2026-12-17.md) — 2026-12-17 **completed（TRI-REPO-RESIDUAL-2026-12-17 · 三独立仓残余收尾 / 用户发令「行 … R0-R5 一次性搞定」）**：R1 kernel（commit `2ef8a0a`，0.3.0：旧路径清账、域校验迁出、env 键可注入、显式 exports + verify:exports、静默 catch 79→61、SSE 事件 hub 抽离 51 tests）→ R2 host-sdk（commit `cd1e645` 已 push：vendor:sync 快照、旧路径、静默 catch 57→44、仍 1.0.0 冻结）；R3 runtime-kit 打包态重建 + hotswap/self-evolve 双 packaged drill PASS；R4 pin/门禁/test:changed 307/closeout 全绿；R5 收口证据 `acceptance/tri-repo-residual-2026-12-17/`。
513x. [`architecture/petri-architecture-overview-2026-12-17.md`](./architecture/petri-architecture-overview-2026-12-17.md) — 2026-12-17 **reference（PETRI-ARCHITECTURE-OVERVIEW-2026-12-17 · Petri Desktop 架构总览 · 软件架构师视角）**：定位与原则 → 系统上下文（C4-L1）→ 六层架构（体验层 SPA / 壳层 Electron 主进程 / 服务层 petri-server / 内核与 SDK 层 petri-kernel+petri-host-sdk / 运行时层 @petri/runtime-kit / 数据与产物层）→ 关键运行视图（业务请求链路、主进程控制面、运行时热更新与自进化、Agent 执行与产物事实链）→ 三独立仓与 host/packages 13 包级链接 + pin/gate 单源挂载 → 数据与状态、扩展机制、治理门禁、演进索引与已知边界。
513w. [`runtime-kit-host-contract-adr-2026-12-17.md`](./runtime-kit-host-contract-adr-2026-12-17.md) — 2026-12-17 **Accepted（RUNTIME-KIT-EXTRACT-2026-12-17 · K1 宿主契约 ADR）**：冻结 Host Adapter 五组契约（storeRoot / layout / runner / verification / hooks）+ 留宿主边界（wiring、ipc/hotswap、窗口菜单业务、preload backendConfig、runtime-kit-loader）+ 默认值集中 `src/defaults.js` 与 `test/kit-boundary.test.mjs` 扫描纪律 + 消费测试（kit 54 tests + 边界 3 + minimal-host e2e 4 步 + Petri runtime 59/59 + `test/runtime-kit-pin-gate.test.mjs`）。
513v. [`runtime-kit-extract-plan-2026-12-17.md`](./runtime-kit-extract-plan-2026-12-17.md) — 2026-12-17 **completed（RUNTIME-KIT-EXTRACT-2026-12-17 · 运行时热更新引擎抽库与复用 / 用户发令「立项 你大致知道我的需求了 尽可能的实现复用性」→「按照计划一次性搞定并验收通过」）**：K0–K5 全部完成——K0 立项落档；K1 宿主契约 ADR（`docs/runtime-kit-host-contract-adr-2026-12-17.md`：storeRoot/layout/runner/verification/hooks + 留宿主边界）；K2 独立仓 `../petri-runtime-kit`（`@petri/runtime-kit@0.1.1`，commit `9069521`，tag `v0.1.1`（复核补漏）：10 引擎模块 + defaults.js + index.js + migration-lint，54 tests + 边界扫描 3 + minimal-host e2e 4 步 PASS）；K3 Petri 接入第一宿主（`host/packages/runtime-kit` 符号链接 + `runtime-kit-repo.pin.json` + `gate:runtime-kit` 并入 prebuild/closeout + 10 个 2 行 shim + `runtime-kit-loader.js` + wiring/ipc 留宿主 adapter + `electron-builder.yml` extraResources；Petri runtime 63/63）；K4 第二宿主复用样例（自定义 layout/env 键/端点/probe marker 跑通构建→双端口切换→坏候选隔离回滚）；K5 closeout 31/31 PASS、证据 `acceptance/runtime-kit-extract-2026-12-17/`；未验证范围=打包态未重建重跑（已如实登记）。G0 永久 maintained · G1 进行中（六序按令推进）。
513u. [`self-evolve-runtime-plan-2026-12-17.md`](./self-evolve-runtime-plan-2026-12-17.md) — 2026-12-17 **completed（SELF-EVOLVE-RUNTIME-2026-12-17 · 自进化运行时规划 / 用户发令「规划一下 继续」→「直接搞完 S2-S6」）**：承接 RUNTIME-HOTSWAP P1–P7（completed）——S1 运行时槽构建器（源码树→槽 + tar.gz/feed 包）、S2 双端口零排队切换（备用端口健康→切指针/activePort→旧主端口在途排空退役；迁移 expand-only 门禁）、S3 自进化闭环（信号→隔离构建→三级校验→灰度→观察窗→自动回滚+隔离→evidence）、S4 信任链 v2（Ed25519 签名 + 公钥 pin + 撤销 + feed 双签校验）、S5 控制面（hotswap:evolve-* IPC + 设置「关于」区 RuntimeEvolutionPanel）、S6 打包态自进化真机演练（自产槽 0.0.7→0.0.8 双端口切换/坏候选 0.0.9 隔离回滚/设置页实机渲染，证据 acceptance/self-evolve-runtime-2026-12-17/）；非目标=不改 protocol v1 schema/不做壳二进制热替换/不自动绕过审批。G0 永久 maintained · G1 进行中（六序按令推进）。
513t. [`runtime-hotswap-plan-2026-12-16.md`](./runtime-hotswap-plan-2026-12-16.md) — 2026-12-17 **completed（RUNTIME-HOTSWAP-2026-12-16 · 核心层热更新与不中断切换规划 / 用户发令「可以的 做个详细的规划 开冲吧」）**：BLOCK 形态 P1–P7——P1 槽与清单基础模块（`src/main/runtime-slots.js`：app 外版本槽、manifest schema v1、路径安全、逐文件 sha256、暂存安装、指针原子切换/回滚/隔离）、P2 `PETRI_RUNTIME_ROOT` 加载路径、P3 蓝绿编排与 idle 边界排空切换（P3b 双端口零排队）、P4 expand-contract 迁移 + 快照回滚、P5 运行时 feed 与自动回滚、P6 壳 attach 式重启、P7 实机演练收口（P1–P7 完成，closeout 31/31 PASS，证据 acceptance/runtime-hotswap-2026-12-16/，P3b 双端口零排队留 v2）；非目标=壳二进制热替换/不发布/不改 protocol v1 schema。G0 永久 maintained · G1 进行中（六序按令推进）。
513s. [`ha-1-active-passive-ha-2026-12-15.md`](./ha-1-active-passive-ha-2026-12-15.md) — 2026-12-15 **completed（HA-1-ACTIVE-PASSIVE-HA-2026-12-15 · 主备 + 独占状态卷）**：Q8 拍板主备+独占状态卷（不引入 Postgres/Redis；云上 quote_first，本轮不动云上）；状态卷租约/fencing、状态抽象、SSE 游标重放、工具回调幂等/审批跨实例一次性台账、SIGKILL 主备故障注入、回滚单实例；HK-01 4/4、定向 34/34、closeout 31/31 PASS；代码 `1374af4dd`；仅本地/方案（未操作阿里云）；SEC-1 hold；PROTO-2 wait_feedback；并发 notes WIP 未提交。
513r. [`pkg-1-packaging-x64-dmg-windows-nsis-2026-12-15.md`](./pkg-1-packaging-x64-dmg-windows-nsis-2026-12-15.md) — 2026-12-15 **completed（PKG-1-PACKAGING-X64-DMG-WINDOWS-NSIS-2026-12-15 · 打包补齐 x64 DMG / Windows NSIS）**：Q7 路线 A——GitHub Actions 原生 build-only（macos-latest x64 DMG / windows-latest NSIS，`--publish never`，仅 upload-artifact，不发布/不建 tag/不依赖 desktop-ci）；CI run `49540280098` 两 job 全绿：x64 DMG `2be73620…` + 挂载/packaged smoke、Windows NSIS `3916fb00…` + 静默安装/覆盖重装/卸载 + packaged smoke；Resources/core/packages 加载 + kernel runtime + host-protocol client smoke（task_orchestration）；未签名未公证限制写入 v0.0.7 发布说明；HK-01 3/3、定向全绿、closeout 31/31 PASS（eval gate/pin 专项门）；不改 protocol v1 schema/0 新依赖/不启动 SEC/HA/PROTO-2；并发 notes WIP 未提交。
513q. [`orch-2-swarm-extension-2026-12-15.md`](./orch-2-swarm-extension-2026-12-15.md) — 2026-12-15 **completed（ORCH-2-SWARM-EXTENSION-2026-12-15 · swarm 蜂群扩展）**：Q5 路线 A——ADR [`orch-2-swarm-adr-2026-12-15.md`](./orch-2-swarm-adr-2026-12-15.md) + Task API `mode='swarm'` / `payload.orchestration` 组合内实现运行期动态子 Agent spawn（Agent 输出 spawn 指令触发）/角色/权限交集/汇总冲突/失败重试/预算 12·3 硬上限（min 夹紧）/深度终止/取消级联/审计血缘；复用既有 v1 事件类型（不新增协议事件、不改 protocol v1 schema）；协议级动态 spawn/审批回调/蜂群专用事件/分布式恢复等缺口归 PROTO-2；HK-01 4/4、定向全绿、closeout 31/31 PASS（eval gate/pin 专项门）；不改 host-sdk exports/0 新依赖/不启动 PKG/SEC/HA/PROTO-2；并发 notes WIP 未提交。
513p. [`orch-1-protocol-task-orchestration-2026-12-15.md`](./orch-1-protocol-task-orchestration-2026-12-15.md) — 2026-12-15 **completed（ORCH-1-PROTOCOL-TASK-ORCHESTRATION-2026-12-15 · 协议化编排接线）**：Q4 拍板：`run_task` 开放 `payload.orchestration` 接入 `createTaskApi().runTask`（chain/route/parallel/orchestrator-workers/evaluator-optimizer）；feature `task_orchestration` 声明 + 客户端/服务端 fail-closed；硬上限 maxSubagents=8/maxConcurrency=2（min 夹紧）、conflictPolicy=first、mode 缺省 orchestrator-workers、maxSteps 继承受父约束、子任务权限交集；事件映射复用既有 v1 类型（subtaskId/subtaskTraceId）+ usage/traceTree/conflicts/evidence 汇总 + host-sdk 事件桥消费；无编排字段旧路径不变；HK-01 4/4、定向全绿、closeout 31/31 PASS（eval gate/pin 专项门）；不改 protocol v1 schema/host-sdk exports/0 新依赖/不启动 ORCH-2；并发 notes WIP 未提交。
513o. [`tool-2-workspace-exec-background-2026-12-15.md`](./tool-2-workspace-exec-background-2026-12-15.md) — 2026-12-15 **completed（TOOL-2-WORKSPACE-EXEC-BACKGROUND-2026-12-15 · workspace_exec 与后台进程生命周期）**：Q3 拍板执行类四工具统一 R3+destructive+显式人工审批（不可由任务权限绕过/只能更严）；协议目录开放 workspace_exec/workspace_exec_background/process_status/process_stop（schema 对齐 tool-defs）；Petri 宿主前置安全校验 + workspace-tools 受控执行（cwd 限定/环境变量白名单/输出上限/超时取消进程树/脱敏/孤儿回收）+ protocol_approval/审计 + host-runtime.toolJobs（Petri 宿主注入 + 第二宿主 job 事件）+ 真实协议 E2E；HK-01 6/6、定向全绿、closeout 31/31 PASS（eval gate/pin 专项门）；不改 protocol v1 schema/host-sdk exports/0 新依赖/不启动 ORCH；并发 notes WIP 未提交。
513n. [`tool-1-workspace-replace-open-2026-12-15.md`](./tool-1-workspace-replace-open-2026-12-15.md) — 2026-12-15 **completed（TOOL-1-WORKSPACE-REPLACE-OPEN-2026-12-15 · workspace_replace 工具开放）**：协议目录新增 workspace_replace（write/R2/needsApproval/workspace-write/keyed，schema 对齐 Petri tool-defs）；Petri 宿主 expectedSha256/args 前置校验（缺失早拒不进入审批）→ host-tools dispatcher 既有实现 + protocol_approval 审批/指纹/幂等/超时/取消/路径逃逸/敏感路径/并发冲突/oldText 唯一/dryRun；`data.approval` + approval_persistence + OBS-1 日志指标审计留痕；loopback mock provider 支持 JSON goal 工具参数驱动真实协议 E2E；HK-01 4/4、定向 30/30、closeout 31/31 PASS（含 eval:host-sdk:gate/release:host-sdk:pin 专项门）；exec/后台工具仍关闭、不改 protocol v1 schema/0 新依赖/不启动 TOOL-2 等后续包；并发 notes WIP 未提交。
513m. [`rel-1-host-sdk-version-pin-canary-rollback-2026-12-15.md`](./rel-1-host-sdk-version-pin-canary-rollback-2026-12-15.md) — 2026-12-15 **completed（REL-1-HOST-SDK-RELEASE-PIN-CANARY-ROLLBACK-2026-12-15 · 版本 pin / 灰度 / 回滚）**：pin 清单+校验（commit/tag、Node 绝对路径/已测版本、protocol v1 schema SHA、host-sdk 1.0 freeze 文件/包 exports、EVAL-1 基线绑定/gate；启动前 fail-closed）+ 本地演练（EVAL gate→pin→releases A/B+current symlink→canary 白名单 403→200→full→服务/客户端回滚 rel-a 保留任务→state 快照回滚恢复任务）+ runbook 对齐阿里云部署 §4（云上操作仍需逐项发令、本轮未操作云）；HK-01 3/3、closeout 29/29 PASS；不改 protocol v1 schema/0 新依赖/未启动后续包；并发 notes WIP 未提交。
513l. [`eval-1-host-sdk-gate-2026-12-15.md`](./eval-1-host-sdk-gate-2026-12-15.md) — 2026-12-15 **completed（EVAL-1-HOST-SDK-EVAL-GATE-2026-12-15 · Host SDK 评估门禁与性能/成本基线）**：本地确定性 7 场景评估集（握手/任务/工具回调/审批/取消/重连/恢复）+ OBS-1 口径成功率/延迟/usage/cost + `test/host-sdk-eval-baseline.json`（3 采样中位/token 69/cost 0/binding node+protocol v1 schema SHA）+ `evaluateEvalGate`（场景/延迟/token/成本/成功率/绑定 fail-closed；红样本全拒）+ 可选真实模型 opt-in（默认拒绝、未运行）；`eval:host-sdk` / `:gate` / `:baseline` 脚本，closeout 可选 `--gate eval:host-sdk:gate`；HK-01 3/3、closeout 29/29 PASS；不改 protocol v1 schema/0 新依赖/不启动 REL-1 等后续包；并发 notes WIP 未提交。
513k. [`obs-1-observability-audit-foundation-2026-12-15.md`](./obs-1-observability-audit-foundation-2026-12-15.md) — 2026-12-15 **completed（OBS-1-OBSERVABILITY-AUDIT-FOUNDATION-2026-12-15 · 可观测与审计基座）**：共享 `@petri/std/observability.js` schema v1（traceId/taskId/toolCallId/approvalId、JSONL 日志、metrics 快照、usage/cost 归一、告警阈值、脱敏）；接入 protocol loopback server（任务/工具/SSE 断线重连/healthz 摘要）、第二宿主 Web Host（任务/工具/审批/health 摘要 + host-observability helper）、Petri service/host-tools/approval；kernel `task_completed` 追加可选 usage；HK-01 4/4、定向回归 66/66、边界 75/41/35 0 违规、closeout 29/29 PASS；不改 protocol v1 schema/不新建审计真相/0 新依赖/不启动后续包；并发 notes WIP 未提交。
513j. [`petri-redundancy-cleanup-2026-12-15.md`](./petri-redundancy-cleanup-2026-12-15.md) — 2026-12-15 **completed（PETRI-REDUNDANCY-CLEANUP-2026-12-15 · Petri 冗余清理删档执行）**：仅按盘点「删」档清理——9 个零引用 shim（合同测试/脚本直连 kernel 实现）、3 个未用依赖（@electron/rebuild、@codemirror/lint、remark-admonitions）、根目录 undefined/、knip.json 冗余配置；11 个零引用导出 + 80 个零引用导出类型裁剪（knip 基线 442→351）；修正 shim-retirement-ledger 计数、API 草案旧 preview/client 引用、agent-kernel-sdk-plan 标题/状态；不动「并」档与「留」清单、不启动优化实施、并发 WIP 未提交。
513i. [`host-sdk-post-1.0-optimization-plan-2026-12-15.md`](./host-sdk-post-1.0-optimization-plan-2026-12-15.md) — 2026-12-15 **planned（HOST-SDK-POST-1.0-OPTIMIZATION-PLAN-2026-12-15 · Host SDK 1.0 后续优化规划）**：docs-only 分阶段规划（未实施）：P0 可观测基座 / Eval 门禁+性能成本基线 / 版本 pin+灰度回滚；P1 `workspace_replace`→`workspace_exec`/后台进程工具开放、协议化编排接线（protocol server → Task API，含 swarm 缺口）；P2 打包（x64 DMG / Windows NSIS）与公网证书替换内部 CA；P3 多副本 HA 与 protocol v2；标清优先级、依赖、验收门与待决项。
513h. [`petri-redundancy-inventory-2026-12-15.md`](./petri-redundancy-inventory-2026-12-15.md) — 2026-12-15 **reference（PETRI-REDUNDANCY-INVENTORY-2026-12-15 · Petri 冗余盘点）**：只读盘点删/并/留清单（零引用 shim、待退役审批/宿主适配、旧迁移/持久化、knip 未用依赖/导出/文件、过期文档与元数据、skills、并发 WIP/未跟踪临时文件、worktree 卫生），含证据、风险与建议动作；不执行删除/不修改产品代码，清理待用户确认。
513f. [`host-sdk-h5-1.0-pure-petri-2026-12-15.md`](./host-sdk-h5-1.0-pure-petri-2026-12-15.md) — 2026-12-15 **completed（HOST-SDK-H5 · API 1.0 冻结 + Petri 纯净版迁移）**：5+1 host 包版本 1.0.0 / 兼容矩阵 `^1.0.0` current / `host-sdk.v1.freeze.json` 冻结记录 / CHANGELOG；Petri `kernel-protocol/service.js` 直连 `@petri/host-protocol` 公共入口并退役旧 `client.js` shim，approval 去 host-policy/lib 内部依赖、旧 adapter 仅用公共入口/自有同步持久化；project skills 与技能文档归属盘点（HK 4/4、定向回归 92/92、边界 75/41/34 0 违规、API 1.0 冻结与 protocol v1 schema 锁定）；不发布/不建仓/不改 protocol v1 冻结 schema。
513g. [`project-skills-ownership-2026-12-15.md`](./project-skills-ownership-2026-12-15.md) — 2026-12-15 **reference（PROJECT-SKILLS-OWNERSHIP-2026-12-15 · Project skills 与技能文档归属盘点）**：`.agents/skills` 7 项 / 技能相关 docs / `resources/skills` 内置产品技能按新结构标注 **Petri 宿主专用 / 迁去内核仓 / 共享**；清理过期「设计稿（待实现）」状态与误导（远程 marketplace 未实现）；不改运行时技能实现。
513e. [`host-sdk-h4-sdk-second-host-2026-12-15.md`](./host-sdk-h4-sdk-second-host-2026-12-15.md) — 2026-12-15 **completed（HOST-SDK-H4 · host-sdk 组合 + 第二宿主 Web smoke）**：按 public API 草案 §6/§7/§9 D3 抽取 `@petri/host-sdk` 0.1.0-preview.0（装配 host-protocol/host-tools/host-policy/host-runtime/host-run-state；requiredFeatures 合并、start/close 生命周期、兼容矩阵/API RC 契约）；第二宿主最小 Web/HTTP + 独立 Fetch/SSE UI + node:sqlite driver（仅 host-* 公共入口，不依赖 Petri 项目代码）跑通真实 protocol v1 loopback 端到端（HK 4/4、定向回归 63/63、边界 75/41/34 0 违规）；不启动 H5、不做 1.0 冻结、不改冻结 schema、不发布。
513d. [`host-sdk-h3-runtime-2026-12-15.md`](./host-sdk-h3-runtime-2026-12-15.md) — 2026-12-15 **completed（HOST-SDK-H3 · host-runtime 抽取）**：按 public API 草案 §4 默认值抽取 `@petri/host-runtime` 0.1.0-preview.0（SQLite driver 注入、迁移 checksum/备份/降级拒绝/回滚、backup/list/restore、runs/toolJobs/localEvents/approvals/idempotency/artifacts/audit 存储）；剥离 better-sqlite3/Electron/petri-server/`PETRI_*` 依赖；H3 契约测试与边界门禁扩展（HK 7/7、定向回归 59/59、边界 75/41/30 0 违规）；不启动 H4/H5、不改冻结 schema、不发布。
513c. [`host-sdk-h2-policy-tools-2026-12-15.md`](./host-sdk-h2-policy-tools-2026-12-15.md) — 2026-12-15 **completed（HOST-SDK-H2 · host-policy + host-tools 抽取）**：按 public API 草案默认值抽取 `@petri/host-policy` 0.1.0-preview.0（规则引擎/信任天花板/审批服务/一次性执行准入）与 `@petri/host-tools` 0.1.0-preview.0（manifest v1/registry/10 工具通用 workspace 工具包/协议 tool_call 分发器）；剥离 projects DB/G0/Express/`PETRI_*` 依赖，Petri `kernel-protocol/{host-policy,approval,host-tools}.js` 改薄适配层；新增 H2 契约测试与边界门禁扩展（HK 6/6、定向回归 52/52、边界 75/41/19 0 违规）；不启动 H3/H4、不改冻结 schema、不发布。
513b. [`host-sdk-h1-protocol-run-state-2026-12-15.md`](./host-sdk-h1-protocol-run-state-2026-12-15.md) — 2026-12-15 **completed（HOST-SDK-H1 · host-protocol + host-run-state 抽取）**：按 public API 草案 D1–D9 默认值抽取 `@petri/host-protocol` 0.1.0-preview.0（RPC/SSE/tool_call/握手/能力协商/tokenProvider）与 `@petri/host-run-state` 0.1.0-preview.0（headless reducer/事件桥）；protocol v1 wire core 收敛到 `kernel-sdk-ts/protocol.js`，Petri `kernel-protocol/client.js` 改薄 shim；新增 host-sdk 边界门禁与 H1 测试（HK 7/7、定向回归 46/46、边界 75/41/5 0 违规）；不启动 H2/H3、不改冻结 schema、不发布。
513a. [`host-sdk-public-api-draft-2026-12-15.md`](./host-sdk-public-api-draft-2026-12-15.md) — 2026-12-15 **reference（HOST-SDK-PUBLIC-API-DRAFT-2026-12-15 · Host SDK 5+1 包 public API 草案）**：`host-protocol` / `host-tools` / `host-policy` / `host-runtime` / `host-run-state` / `host-sdk` 的 public exports、TypeScript 签名、关键生命周期与调用顺序、配置/注入接口、错误模型与 protocol v1 版本兼容协商、边界/非目标、0.x→1.0 冻结计划与伪代码示例；仅文档草案，不实现包、不发布。
512z. [`general-agent-sdk-notes-2026-12-15.md`](./general-agent-sdk-notes-2026-12-15.md) — 2026-12-15 **reference（GENERAL-AGENT-SDK-NOTES-2026-12-15 · 通用 Agent SDK 讨论纪要）**：分层（宿主/适配层/内核）、边界三筛、编排层（子 Agent/蜂群）、稳定与精确四件事、提升方向、可迁移性、模型无关、易漏清单、抽离期顺序与 12-14 基线数字；供后续 SDK 抽离与迭代参考，不决定当前优先级。
512y. [`agent-kernel-sdk-plan-2026-12-15.md`](./agent-kernel-sdk-plan-2026-12-15.md) — 2026-12-15 **completed（AGENT-KERNEL-SDK-PLAN-2026-12-15 · 通用 Agent 内核 SDK 边界化规划）**：S0–S11 全部收口 + G-10 本地端点 smoke + 收尾整理 + 本地 protocol 回环验证 + 阿里云部署/边界与 petri-server 云端接入 + 内核工具扩展/策略审批 + host-sdk 草案与 H1–H5（5+1 host 包 1.0.0 仓内冻结、Petri 纯宿主、第二宿主 Web smoke、skills 归属盘点）；后续动作/对外独立仓与 npm 发布未执行，逐项等待 owner 发令。G0 永久 maintained · G1 进行中（六序按令推进）。
512x. [`product-upgrade-plan-2026-12-14.md`](./product-upgrade-plan-2026-12-14.md) — 2026-12-14 **active（PRODUCT-UPGRADE-PLAN-2026-12-14 · 产品升级蓝图与详细工作计划 / 用户发令「行 按照你的建议列出详细的工作计划，接下来会按照这个计划推进下去」）**：三阶段 P0 减重与主线收口（基线仪表+审核小账 / 指令与治理减重 / 资产减重 / 代码减熵 / 主路径收敛）→ P1 Agent 内核深化（Harness v2 / 上下文与记忆 / 工具契约 2.0 / 模型路由与成本账本 / 信任产品化）→ P2 生态与飞轮（Pack SDK / 标杆领域包 / Learning loop / 交付体验）；§4 工作包明细 UPG-P0-01…UPG-P2-04，§5 验收指标；逐包发令、单工作包串行、不自动开工。
512w. [`repair-roadmap-2026-12-07.md`](./repair-roadmap-2026-12-07.md) — 2026-12-07 **active（REPAIR-ROADMAP-2026-12-07 · 修复与优化总计划 / 用户发令「开整 不用问我都是行」=8 项裁决全批）**：2026-12-06 全项目只读审查（151 项发现）逐项落成 W1–W11 + G1 余项批次——W1 CI 拦截面（进行中）→ W2 安全速修（generate.* 审批失效等 4 项）→ W3 测试套件清红（约 150 个存量红文件）→ W4 台账归位 → W5 数据与任务安全（seq 双分配者、登记表原子写等 19 项）→ W6 出厂包与发布（依赖树分叉、包体 39% 可裁、发布链 13 项）→ W7–W10 → W11 验证债；§2 列 MAIN-GREEN-FIRST-AID 已清偿 12 项，§4 列 8 项裁决去向。单工作包串行、逐批发令。
512v. [`petri-project-review-2026-12-06.md`](./petri-project-review-2026-12-06.md) — 2026-12-06 **reference（PROJECT-REVIEW-2026-12-06 · 全项目只读审查报告）**：十角度 + 深挖 8.0–8.11；结论先行 13 条（main 不绿且无拦截、测试套件红是常态、dev 与出厂依赖树分叉、发布件无身份等）与九个系统性问题，逐项由 512w 修复总计划承接；8.0 为对首轮的 6 处更正，§6 为本轮未覆盖清单。
512u. [`block522-truth-reconciliation-plan.md`](./block522-truth-reconciliation-plan.md) — 2026-12-04 **active（BLOCK-522 · 账实一致与门禁转绿 / P0-LAUNCH；用户发令「重新同步远程仓库…基于最新代码重新评估…规划并推进下一阶段」）**：基座 `origin/main=be475129b`（本地已快进 0/0）。W1 `gate:code-size` 留因重打（UI-751 正当上调，CI 唯一红因清零）→ W2 `user-asset-guard` 保护基线 3 测试契约修复（`363f1b84b` 9→7 未同步契约致 4 处断言红；同类第二次 → 计数不锚死 + 命中样例从基线派生）+ 单源读数重生成 → W3 恢复被本地 three-live spawn 失败覆盖的 block462 证据。W4 发布契约账实对齐（`release-contract.json` 仍 `v0.1.0-beta`、无 v0.0.5 发布说明）/ W5 RS 存废与 G1 序列 4 口径 / W6 存量红清偿（P6 源绑定等）三项待 owner 裁决。零产品功能代码、不翻 `supported`/`qualificationEligible`、观感零代签、保护清单用户资产零触碰。G0 永久 maintained · G1 进行中（六序按令推进）。

512t. [`block521-ui-visual-polish-plan.md`](./block521-ui-visual-polish-plan.md) — 2026-11-28 **active（BLOCK-521 W2 · UI 门禁回归修复与视觉质感优化 / P1 构图质感与静态预算收敛）**：先纠偏旧截图误判（六图样水印与测试条已迭代），聚焦当前 `HEAD` 实测真问题——W1 修绿 `theme-token-contract`（`OrchestrationGraph` 内联色 12>8 + 五态图例）与 `gate:ui-layout`（705>703）/`gate:css-modules` WARN、解决 `ToolActivityDock` 遮挡总览轨迹与弹性高度断裂、修复暗色自定义水印反色并补拍 9223 最新截图；W2 欢迎页/设置页构图精修与强调色/focus 收敛。零产品代码改动、零新依赖、观感零代签。G0 永久 maintained · G1 进行中（六序按令推进）。

512s. [`code-signing-policy.md`](./releases/code-signing-policy.md) — reference：Code signing policy（SignPath 开源签名申请公开页；签名仅覆盖官方 GitHub Release / 官方 OSS 下载渠道产物，构建流水线基于 GitHub Actions）。G0 永久 maintained · G1 进行中（六序按令推进）。

512r. [`block520-harness-observability-plan.md`](./block520-harness-observability-plan.md) — 2026-11-25 **planned（BLOCK-520 · harness 稳定性/可观测性整改排期 / 主人已授权按建议推进）**：P0 让失败可见（OB-001 console→logger/OB-004 error-log 桥接+dedupe/OB-007 进程错误处理器加固）→P1 链路可追状态可量（OB-002 IPC trace/OB-003 metrics+内部端点/OB-005 health 统一）→P2 控制闭环（OB-008 goal-verifier 接线/OB-009 ready 事件）；第 9 项会话级外部监督器单列 U 类材料 pending_user_ruling。开工前核码已纠偏方案稿路径/计数/既有实现漂移（§1）；逐波发令、HK-01 红绿先行、零新依赖、提交本地 push 待口令。G0 开发期常态 · 不外推 packaged/Provider/GA。

512q. [`block517-walk-batch-plan.md`](./block517-walk-batch-plan.md) — 2026-11-24 **completed（BLOCK-517 · CLOSED； · 筐②五项 9223 实机走查批 / owner「逐个进行走起来」第一项）**：UI-702 通知历史→UI-699 字号+行 cv→UI-698 inert 语义→UI-697 viewer 三段式（binary 腿 skip 如实）→UI-694 设置五段，逐项独立提交走查；观感零代签、binary/结果库 cv 不可达腿如实 skip 不伪造；栈跑完即 kill。G0 开发期常态 · 不外推 packaged/Provider/GA。

512p. [`block516-wakeup-ui-plan.md`](./block516-wakeup-ui-plan.md) — 2026-11-24 **completed（BLOCK-516 · CLOSED； · 唤醒 B 档 UI 勾选面收尾 / owner 经 Orca 转达「下一波两件」第一项）**：routes additive（auto-tool-names 数据源+:id/auto 口+创建透传）、automationClient additive、ScheduleDialog 预授权折起区（trusted+goal 下拉+白名单勾选）、ScheduledWorkspacePanel 徽章+撤回钮；UI-724 登记（实机 flow 翻 verified，观感待签）；HK-01 红绿先行。G0 开发期常态 · 不外推 packaged/Provider/GA。

512o. [`block515-wakeup-trusted-plan.md`](./block515-wakeup-trusted-plan.md) — 2026-11-24 **completed（BLOCK-515 · CLOSED； · agent 唤醒 B 档 per-schedule 预授权白名单 / owner 三裁决「行的 你来吧 用最合理的方式推进」第三项）**：additive 三列（auto_mode/auto_tool_allowlist/auto_budget_checked）+ trusted 校验 fail-closed（非空白名单∧registry 声明面∧带预算 active goal，撤回即回 guided）+ runner trusted 提交带档（loop 三档契约现成不改）+ interceptor 执行面收窄（白名单外 auto_allowlist_denied 硬拒绝）+ routes 透传；HK-01 红绿先行。同批：C-43 核码改判（BLOCK-270 已清偿+L6 实机复证，a9ba8f741）。G0 开发期常态 · 不外推 packaged/Provider/GA。

512n. [`block514-q7-cron-plan.md`](./block514-q7-cron-plan.md) — 2026-11-24 **completed（BLOCK-514 · CLOSED； · Q7 cron+时区+失败退避+overlap 可配置 / owner 经 Orca 转达主人「行呀 还有啥没干的 继续呀」三按钮全批 · confidence=0.96）**：automation-runner/store 之上 additive 零新依赖——纯函数 cron-schedule.js 五字段子集+nextFireMs（英文名/@yearly 显式拒绝）、固定偏移时区（无 DST 诚实边界）、失败指数退避封顶 24h、overlap queue/skip 可配置（默认逐字不变）；HK-01 红绿先行；非范围=跨设备/agent 唤醒/DST/UI 编辑器/G1+。G0 开发期常态 · 不外推 packaged/Provider/GA。

512m. [`block513-ui-live-legs-plan.md`](./block513-ui-live-legs-plan.md) — 2026-11-24 **completed（BLOCK-513 · CLOSED；UI 实机补腿包 / owner 经 Orca 转达主人「还有没做的内容 继续启动不要停下来」第 1 项）**：实作五腿全 verified——L1 UI-593（8/8）、L2 UI-522（13/13）、L3 UI-475 实机腿（6/6，人测腿保留零代签）、L4 UI-693（8/8）、L6 UI-595（10/10，前提核码改判=现存打开面工作区文件预览）；L5 改判纯文档归位（UI-663 已由 UI-670 交付）；UI-482 挂外部。test:changed 327/0；knip 新 flow 入口留因；lint:ledger/EAR 存量红如实归属。证据=acceptance/ui-593|475|522|595|693/。实作五腿串行独立提交，观感零代签、HK-01 红绿先行、9223 离屏跑完即 kill。

512l. [`block512-local-closeable-sweep-plan.md`](./block512-local-closeable-sweep-plan.md) — 2026-11-24 **completed（BLOCK-512 · CLOSED；本地可闭环清扫包 / owner 经 Orca 转达主人「那你系统性梳理一下吧 能干的都干完」）**：三项串行独立提交——P1 web_fetch pin-IP（BLOCK-511 唯一遗留清偿：默认通道 node http/https+pinned lookup+servername 保 SNI，DNS rebinding TOCTOU 收口，fetchImpl 契约保留为测试通道，HK-01 红→绿 10/10+邻域 33/33）→P2 bash 测试显式路径健壮化（WSL launcher 假红→自动 Git Bash 显式路径/诚实 skip，macOS 行为零变化）→P3 台账残留机械归位（backlog C-53/C-55、remaining-work-plan B 类两行、AUDIT-LOG UI-713 行）。test:changed 313/0；lint:ledger 与 EAR 两门存量红如实归属（S0 基点即红，S6 同款纪律）。证据=acceptance/block512-local-sweep-2026-11-24/。G0 开发期常态 · 不外推 packaged/Provider/GA。

512k. [`block511-panoramic-remediation-plan.md`](./block511-panoramic-remediation-plan.md) — 2026-11-24 **completed（BLOCK-511 · CLOSED；全景评估一次性修复包 / 用户发令「开始 PANORAMIC-REMEDIATION-2026-11-24」=「一次性搞定，要没问题的搞定」）**：按全景评估报告 §2/§3/§4/§8 的 5 P1+7 P2 缺陷与门禁/入口漂移，六阶段严格串行修复——S1 正确性（流重试正文重复/cache fail-open/Cmd+Q 守卫/排队消息/require 漂移门）→S2 门禁自洽（W5a/测试递归/去绝对路径/tracked-consistency/棘轮留因/CI）→S3 本机边界加固→S4 端口与首屏→S5 入口归位→S6 总验证收口；HK-01 红绿先行、零新依赖、主文件净减行、每阶段独立提交。基线：code-size FAIL(7)/knip FAIL(2)/W5a FAIL(3)、其余全绿。G0 开发期常态 · 不外推 packaged/Provider/GA。

512j. [`remaining-work-plan-2026-11-23.md`](./remaining-work-plan-2026-11-23.md) — 2026-11-23 **active（REMAINING-WORK-PLAN-2026-11-23；剩余工作四类规划入口 / 用户发令「没做的可以规划一下，这个计划也 push」）**：现读 canonical 后一次列全——A 可自推空 / B 等用户裁决 8 项（C-50/C-56 真实稿件+英文另批/D-04 i18n/G0 qualified/C-32/UI-706 等口径/C-26-27 judge）/ C 等外部条件（D-01/03/05、环境 bash/tar、UI 实机缺腿组）/ D 已 done 未翻状态（C-47/53/55/56、P6 AWAIT_RULING 残留等）。living-plan 不占串行槽位、不自动开工，任何项开工仍需发令。G0 开发期常态 · 不外推 packaged/Provider/GA。

512i. [`qoder-yellow9-reopen-review.md`](./qoder-yellow9-reopen-review.md) — 2026-11-23 **active（QODER-YELLOW9-REOPEN；母纲 9 项 🟡 reopen 统一立项评审稿 / 用户发令「🟡9 开始吧 可以立项了」+ 裁决「立 9 项评审稿 + 立刻开工 A2」）**：逐项登记 A2/E12/J2/J4/J6/L1/L2/L5/L6 的范围/形态/待裁决 D/验收边界；TASK-FORM=立项评审稿；单工作包串行——A2 唯一 active 实施包、其余 8 项 queued 待逐项发令；L1/L2 只借行为合同不接 Qoder 端点、零新依赖默认；不改产品安全边界、观感零代签、不碰 G1+。G0 开发期常态 · 不外推 packaged/Provider/GA。

512h. [`next-phase-e2e-prompt-2026-11-20.md`](./next-phase-e2e-prompt-2026-11-20.md) — 2026-11-20 **active（R2 清偿批无人值守提示词 / 用户发令「不需要人参与，agent 自动推进校验复核判断」）**：把 R2 评估问题清单 P0/P1/P2 清完——S1 水印终版与并发清场→S2 存量红清偿（impact-map/user-assets/silent-catch/任务账）→S3 视觉链带红清偿（code-size/design-context 契约演进/A2 归属更正）→S4 治理归位（三槽位/U 材料 flip/AUDIT-LOG compact）→S5 默认身份面可见性（A0 裁决落地）→S6 三项 breaking U 类（断点/状态色/目标分）→S7 测试实例 TTL 门禁→S8 closeout:full + R3 自评。预置裁决 R1–R12 引用用户发令+R2 现读证据；§2 自包含正文复制整块即用，覆盖七要素；红线=观感无偏好不代签 + 保护性停止（不可逆破坏/新依赖/G1+/安全敏感）+ 反假绿 + commit 自动 push 留发令。out=候选池 C-35~C-44/竞争力纲 CP/母纲新波次/G1+/他包 WIP/用户资产。G0 开发期常态 · 不外推 packaged/Provider/GA。
512g. [`user-preferences-codification.md`](./user-preferences-codification.md) — 2026-11-20 **reference（MATERIAL；用户偏好定稿候选清单 / 用户「系统性从不同角度列出，我来定稿」）**：7 维度（身份差异化/本地主权/视觉布局/文案/交互形状/agent 行为/实机验收）逐条=现状+定稿建议+裁决状态（已固化/建议采纳/需裁决）+证据路径；5 项待裁决空白（emoji/中英混排文案规则、少线条/文字少升通用审美、彻底解决升工程偏好、5.x 建议采纳项、冲突优先级）。不改纪律本体，定稿后才升 canonical。G0 开发期常态 · 不外推 packaged/Provider/GA。
512f. [`evo-harness-self-evolution-plan.md`](./evo-harness-self-evolution-plan.md) — 2026-11-20 **completed（EVO-4-CLOSED；harness 证据前端面板 / 用户发令「冲」=EVO-3 deferred 转正）**：data.lessonEvidence 只读 IPC 四处同步（R5 合规直读）+设置页 LessonEvidencePanel（只读频率曲线/lesson 状态，零写入控件，UI-716 in_progress 零代签）。HK-01 Node 9/9+IPC 守护 9/9+前端 23/23+tsc 0+docs 661/ui/secret/arch 全绿+lint 0 error/knip 零命中。EVO-0/1/2/3/4 五包全落地、用户可见证据面齐。零新依赖/纯本地零外发/观感零代签/不碰 G1+。G0 开发期常态 · 不外推 packaged/Provider/GA。
512e. [`evo-harness-self-evolution-plan.md`](./evo-harness-self-evolution-plan.md) — 2026-11-20 **completed（EVO-3-CLOSED · EVO 全链闭环 / 用户发令「开始 EVO-3」）**：频率判据纯函数(降留/平降级/升回滚/零复发保留)+verifyLessonFrequency/rollbackLesson/listLessonEvidence+LEARNINGS.md 标记段投影+真实 BLOCK-510 闭环(指纹 fd3a21cc：生效前3次→后0次→keep)。HK-01 14/14+邻域 83/83+docs 661/ui/secret/arch/types 全绿。EVO-0/1/2/3 五层 Observe→Distill→Evolve→Verify→Guard 全落地、真实错误闭环达成。证据面=离线证据导出(JSON)，前端 IPC 面板 deferred_user_ruling(不谎称完成)。零新依赖/零模型/纯本地零外发/红线 fail-closed/不进治理链/观感零代签/不碰 G1+。G0 开发期常态 · 不外推 packaged/Provider/GA。
512d. [`evo-harness-self-evolution-plan.md`](./evo-harness-self-evolution-plan.md) — 2026-11-20 **completed（EVO-2-CLOSED；Distill+Evolve / 用户发令「开始 EVO-2」）**：lessons 表(024)+lesson-distiller 纯函数(incidents 聚类→lesson，零模型)+lesson-store 分级写入决策核(先过 harness-redline fail-closed 门 + ON CONFLICT upsert)+selfEvolution prompt 注入段(动态段不进 staticPrefix)。HK-01 红→绿 18/18（真实 SQLite 端到端：合成 4 次失败→lesson→upsert→读出→注入）+邻域 125 tests 124 pass 0 fail（agent-runner 行数锚显式重锚）。范围收敛=不新建工具，物理写入走既有 workspace_write 治理门。后续 EVO-3（频率曲线+自动回滚+真实闭环）需发令。零新依赖/纯本地零外发/零模型/不进治理链/不碰 G1+。G0 开发期常态 · 不外推 packaged/Provider/GA。
512c. [`evo-harness-self-evolution-plan.md`](./evo-harness-self-evolution-plan.md) — 2026-11-20 **completed（EVO-1-CLOSED；Observe 自观测接线 / 用户发令「开始 EVO-1」）**：incident-log 写入咽喉（白名单5源+脱敏+fail-soft+内存失败计数+EVO_DEBUG error-log append）+5 类 catch 点旁路（fatal=catch 后覆盖两路径 / tool_failure=appendTrace / sse_reason=sseSend 窄守卫 / stall=_emit 三类事件 / reject=loadRejectEntries，R5 避 src/ipc+seen 去重）。HK-01 红→绿 13/13+邻域 140 tests 139 pass 0 fail（行数锚 1647→1674 显式重锚）+docs 661/ui/secret/arch/types 全绿。后续 EVO-2（聚类+lesson 分级写入）/EVO-3（频率曲线验证）需各自发令。零新依赖/纯本地零外发/不进治理链/不碰 G1+。G0 开发期常态 · 不外推 packaged/Provider/GA。
512b. [`evo-harness-self-evolution-plan.md`](./evo-harness-self-evolution-plan.md) — 2026-11-20 **completed（EVO-0-CLOSED；Harness 自进化蓝图 / EVO · 用户三轮澄清锁定「让 Petri 自带 harness 运行时自进化，不是开发 Petri 的过程中」）**：产品能力——主角是用户机器上运行的 harness 自己，失败本地落库→聚类成 lesson→分级改进→频率曲线验证→不可修改红线横切，全程不进开发治理链。五层 Observe→Distill→Evolve→Verify→Guard。**EVO-0 收口**：incident 本地表(migration 023)+fingerprint 归一化/脱敏纯函数+不可修改红线守卫(fail-closed)；HK-01 红→绿 10/10（真实 SQLite 端到端建表）+邻域 27/27+docs 661/ui/secret/arch/types 全绿。后续 EVO-1（catch 点接线）/EVO-2（lesson 分级写入）/EVO-3（频率曲线验证）需各自发令。零新依赖/纯本地零外发/红线 fail-closed/不碰 G1+。G0 开发期常态 · 不外推 packaged/Provider/GA。
512a. [`block510-tool-call-reliability-plan.md`](./block510-tool-call-reliability-plan.md) — 2026-11-20 **completed（CLOSED；工具调用可靠性 / BLOCK-510 · 用户贴三连错误实录并裁决「需要系统评估后彻底解决，看 deepseek/ZCode 如何避免」）**：根因三链取证（exec→unknown_tool 无建议 /`set -e cmd` 在 $SHELL -lc 下静默跳过 / 自建 cdp.mjs 链式崩属模型自我纠正域）+对标 ZCode relaxed-execution-policy。P1 三件：unknown_tool 相近名建议（编辑距离≤2 top3+注入点）/workspace_exec description 平台 shell 语义+system_info 指引+set -e 警示+自建脚本小步验证/attachShellSemanticsHint 同形 G-04 双路径。验证：block510 测试 4/4+红绿回放+邻域 agent-approval 14/14+tool-defs-assembly 6/6+harness-workspace-tools 15/15；doc:suggest 零建议。P2 留票：跨平台 shell 矩阵实机回归。零新依赖/不碰 G1+。G0 开发期常态 · 不外推 packaged/Provider/GA。
511b. [`block506-large-context-benchmark-research-2026-11-19.md`](./block506-large-context-benchmark-research-2026-11-19.md) — 2026-11-19 **completed（MATERIAL 交付完成态→CLOSED · 2026-11-21 R2 清偿批 S4 状态归位；大上下文处理对标研究 / BLOCK-506 · 用户三问「理清楚并学习」）**：回答三问——①Petri 修复层面**不需要动**：四件套已在册且经实测校准（分页读取 240/1000 行对标 Read offset-limit、microcompact BLOCK-98、auto-compact D3 公式化阈值注释自证对标 ZCode、流式看门狗 90/60 两段+封闭续命集+零可见输出自动重试 BLOCK-338）；②「拆两步喂」已安排=BLOCK-505 P0 纪律层（Z2 缺位时的手工补救）；③对标分层：ZCode 一手观察 Z1-Z4——唯一缺的形态=Z2 Explore 子 agent 读摘要委托（sideTask 零检索命中，A7 存续待查）；deepseek D1 prefix caching 与零输出重试配合重试已最小成本、D3 服务端停摆=核实根因客户端不可治。候选分级：P1 子 agent 读摘要委托 + P1' 渠道 fallback 均 pending_user_ruling，**建议先观察直连后停滞频率再裁决**；P2 已存在无需动（不为展示架构重做健康部位）。docs-only 零运行时。G0 开发期常态 · 不外推 packaged/Provider/GA。
511d. [`block508-loop-stall-resume-plan.md`](./block508-loop-stall-resume-plan.md) — 2026-11-19 **completed（大上下文韧性票 2：agent 循环层 stall-resume / BLOCK-508 · 用户裁决「立新包做循环层续跑……真正消除手动重试」）**：消除「流式 LLM 中途停摆→整轮任务失败→用户手动重试」。已吐字后 idle stall 时 emittedOutput=true→不重试→error→orchestrator break→任务失败；DeepSeek 无 stream resume 协议，只能在循环层重发+去重。方案=请求前 generation checkpoint（messages 快照/已发帧游标/tool_call id/attempt 预算落 task_events）+有界 stall-resume 状态机（不再 break）+delta 游标去重（已出字零重复）。文件面隔离：零触碰 BLOCK-507 在制文件（llm-client.js/model-gateway.js/stream-stall-watchdog.js），只动 loop-orchestrator.js/loop-checkpoint.js/新模块。**收口**：HK-01 红→绿 9/9 + 邻域 54/54 + 行数锚 16/16；test:changed 19 红均为并发 WIP 非本包面如实登记；端到端真实停摆腿偶发不可复现实标注。零新依赖/观感零代签/不碰 G1+。G0 开发期常态 · 不外推 packaged/Provider/GA。
511c. [`block507-context-aware-stall-plan.md`](./block507-context-aware-stall-plan.md) — 2026-11-19 **completed（大上下文韧性票 1：上下文感知看门狗首包预算 + 停滞恢复强化 / BLOCK-507 · 用户发令「彻底解决，1m 上下文在途」）**：首包预算=base(env 默认 90s)+floor(预估 token/3000)×1s 封顶 600s——1M 量级 prefill 获数分钟级预算不再被固定 90s 误杀；idle 60s 不缩放（生成开始后中途静默仍是死亡信号）；预估 CJK≈1/字符其它≈1/4、messages+tools 计入；stall 错误 details 增 estimatedTokens/firstTokenScaled；env FIRST 变 base 预算语义封顶恒生效。HK-01 红 4→绿 15/15（含 BLOCK-338 全量零回归）+model-gateway 19/19。常数保守下限待真实 1M 数据校准（reopen 在案）；票 2=读摘要委托子 agent 化另票。零新依赖/观感零代签/不碰 G1+。G0 开发期常态 · 不外推 packaged/Provider/GA。

507. **capability-intake Agent skill 最小垂直切片（BLOCK-501 · 用户 B 组按推荐=D2/D8 采纳，AUDIT-LOG 条目即 plan / D8 轻量包）**：canonical [`capability-intake/SKILL.md`](../.agents/skills/capability-intake/SKILL.md)（三步闭环=接收解析→拆解内化→登记评审稿；四红线=D2 启动永远等发令/D5 license_unknown fail-closed/只读内化不抄资产/不造第二治理）+ 两发现桥真 symlink（.claude/.codebuddy，宿主即时发现验证在册）+ provenance.jsonl append-only（seed=C-56 humanizer 两行 license_unknown=true 停等在册）+ HK-01 消费测试 4/4。零运行时改动/零新依赖/观感零代签/不碰 G1+。G0 开发期常态 · 不外推 packaged/Provider/GA。
485b. [`block477-filetree-attribution-report.md`](./block477-filetree-attribution-report.md) — 2026-11-18 **BLOCK-477 归因报告（reference）**：三态结论 reproduced_and_attributed；根因=本地 2s 轮询 refreshFiles() 以 offset=0 覆盖 loadMoreRoot 续拉的第 2 页；三重证据（源码锚定+状态机+CDP 实机 200→400→2s→200 hidden=false）；契约 5/5。修复票候选方向 A/B 供用户裁决，未实施、未销 C-47 票。G0 开发期常态 · 不外推 packaged/Provider/GA。
2026-11-18 **active（P0-LAUNCH→P1-LAUNCH；C-53 S1 设计基线冻结 + 上下文包硬化 / BLOCK-465）**：用户预授权 R1=C-53 仅 P0+P1（五步串行 S1）。P0=机械复算设计基线快照（design-charter/theme token/UI 债 38/组件规则/状态面，可复算）；P1=同真源派生 resources/design-context/ 模型可读输入（沿 compose-templates 先例，最小消费测试锚定+篡改负测）。HK-01 红绿；零新增依赖/零 UI 写面/零观感代签。非范围=C-53 P2-P7 等下批授权。G0 开发期常态 · 不外推 packaged/Provider/GA。






# Petri Desktop（格物）文档入口
294. [](./../acceptance/block-265/) — 2026-10-26 **BLOCK-265 实机验证补腿批 completed**：UI-578~582 五条翻 verified（亮/暗各 12/12；PiP 真窗口 CDP 取证）；台账 154 verified。





177. [](./archive/work-packages/block-152-refactor-candidates-plan.md) — 2026-10-09 立项发令 **active**（重构候选批·内功；「继续 按顺序都搞完」批量授权）：平台映射三副本收敛单源 / hunk 级后端 stage（147 根改造，前端拦截保留双防线）/ 隧道 publicUrl 周期自探活喂徽标。三轨红绿先行。
175. [](./block-151-review-absorb-wave2-plan.md) — 2026-10-09 立项发令 **active**（审视吸收批·第二波；「继续 按顺序都搞完」批量授权 151→152→153）：A1 深水区守卫（从紧不动核心语义）+/m 竞态 / A4 成果面七条 / B7+A3 解读层与工具描述；三轨有界重审视 ≤7 条/轨双态清账。
173. [](./block-150-review-batch-absorb-wave1-plan.md) — 2026-10-09 立项发令 **active**（审视吸收批·第一波；用户「继续」）：审视报告中低影响第一波 13 条三轨（平台消费链/生信品质/内核盲性），逐项先验证现状再红绿实现。明细全量在审视报告卡片续波。

最后更新：2026-08-18（BLOCK-10-AUDIT-CLOSEOUT COMPLETED · BLOCK-10-ARCHITECTURE COMPLETED · **BLOCK-11-BIOSKILLS-INTEGRATION 启动**：用户裁决 "block-11-bioSkills" 启动 v1.0 plan（active）；Top 5 priority categories：single-cell (P0) / variant-calling (P0) / pathway-analysis (P1) / methylation-analysis (P1) / read-qc (P2)；GPTomics/bioSkills.git → Petri plugin/skill 映射；6 PHASE：PHASE 0 调研 + PHASE 1 single-cell + PHASE 2 variant-calling + PHASE 3 pathway+methylation + PHASE 4 read-qc + PHASE 5 收口；不外推 packaged / Provider / GA / P7 / notarization / dist staleness G1+）

## 项目治理入口

1. [`document-governance.md`](./document-governance.md) — 计划、Goal、Handoff、证据、状态与归档的生命周期规范。
2. [`worktree-governance.md`](./worktree-governance.md) — Worktree 启动门、所有权、环境隔离、合并与清理纪律。
3. [`COLLABORATION.md`](./COLLABORATION.md) — 团队协作约定：分支策略、合并前门禁、禁止对 main 强制推送、双机并行协调。
4. [`DOC-REGISTRY.json`](./DOC-REGISTRY.json) — 非归档 Markdown 的机器可读目录与 canonical truth 注册表。
5. [`AUDIT-LOG.md`](./AUDIT-LOG.md) — 每次 Agent 会话优先处理的审计广播台。
6. [`parallel-development-guide.md`](./parallel-development-guide.md) — 多模块并行开发的冲突风险管控策略；独立模块大胆并行，跨层接口变更必须串行。

## 长期核心指引

8. [`block-6-ui-158-ui-159-verification-plan.md`](./block-6-ui-158-ui-159-verification-plan.md)
76. [`g0-living-foundation-plan.md`](./g0-living-foundation-plan.md) — 当前永久 G0 可信基础层主线；LF12 原始核心资格保持 maintained，Result Studio 产品支持声明暂停，P7 deferred。
77. [`g0-lf12-baseline-qualification-plan.md`](./g0-lf12-baseline-qualification-plan.md) — 已完成的 G0 Baseline v1 资格认证、证据边界与永久维护契约。
79. [`g0-result-studio-plan.md`](./g0-result-studio-plan.md) — UX1A～UX1G-2 结果体验短闭环已完成；P4R-0～P6 已按非资格边界收口，发布级 P7 deferred。
80. [`g0-critical-crosscut-hardening-plan.md`](./g0-critical-crosscut-hardening-plan.md) — 已重新真实收口的横切修复工作包；保留科学、进程、HTTP 与逐契约 Acceptance 证据。
81. [`g0-rs0-result-studio-audit.md`](./g0-rs0-result-studio-audit.md) — G0-RS0 现状审计与架构 ADR；Result Studio 的复用/新增边界、契约缺陷与 Git 风险矩阵的唯一裁决记录。

    - [`block-9-1-main-js-split-closeout.md`](./block-9-1-main-js-split-closeout.md) — 2026-08-17 BLOCK-9.1 main.js 拆分 5 PHASE 全部落地（2450 → 1066 行 = -1384 行 / -56.5%）；12 个 src/ipc/ + 2 个 src/main/ 共享层；4 治理门 GREEN；不外推
85. [`agent-workbench-enhancement-plan.md`](./agent-workbench-enhancement-plan.md) — Agent Workbench 增强计划（参考文档，已登记）。

    - [`block-10-audit-closeout.md`](./block-10-audit-closeout.md) — 2026-08-18 BLOCK-10-AUDIT-CLOSEOUT 收口报告 v1.0 / 11 节；8 主 commits + 3 PHASE 4 closeout commits；13 项已修复（C-001/C-002/S-001\~S-007/PR-001/OB-004/OB-005 partial/PL-001）+ 12 项不外推；4 治理门 GREEN / 31 tests / 0 新依赖；DOC-REGISTRY `active → completed` + 8 linkedCommits

    - [`block-10-architecture-closeout.md`](./block-10-architecture-closeout.md) — 2026-08-18 BLOCK-10-ARCHITECTURE PHASE 4 closeout 报告 v1.0 / 11 节；12 主范围全部落地（A-001/2/3/5/7/8/9/10 + PR-012 + E-019 full + A-006 部分）；7 关联候选不外推；chf0 5/5 + 106+ tests PASS + 0 regression + 4 治理门 GREEN










## Branch Conversation 架构

- [branch-data-model.md](./branch-data-model.md) — 分支对话架构后端核心：SQLite 持久化 + IPC handlers + MCP 工具定义。

## 当前开发必读

默认只按顺序读取三项；若其中声明 active 工作包，再读取对应 canonical 计划：

1. [`AUDIT-LOG.md`](./AUDIT-LOG.md) — 活跃阻塞、待合并和当前进行中阶段。
2. [`next-steps-roadmap.md`](./next-steps-roadmap.md) — 当前立即任务。
3. [`project-workspace-handoff.md`](./project-workspace-handoff.md) — 当前可恢复 Git/工程检查点。
   只有任务实际涉及阶段顺序、UI 或模块边界时，才读取 `acceptance/g1-execution-plan-2026-11-24/EXECUTION-PLAN.md`（G1 六序）、[`ui-productization-audit.md`](./ui-productization-audit.md) 或 [`development-module-map.md`](./development-module-map.md)。旧 `v1-productization-roadmap.md` 已归档到 `docs/archive/productization-retired/`，仅在追溯 Stage 1→4 历史决策时读取。其他 G0 资格、插件、发布和历史材料从上方核心指引、下方专项规范或 `DOC-REGISTRY.json` 按需定位；已完成工作包和 Acceptance 不属于默认启动上下文。

**下一阶段交接（2026-12-08 · 已归档）**：[`docs/archive/blueprints/next-phase-w10-handoff-2026-12-08.md`](./archive/blueprints/next-phase-w10-handoff-2026-12-08.md) —— W8/W9 收口后 W10 产品向盘点 + §2 自包含提示词（W10 已于 2026-12-09 收口；2026-12-17 归档，仅作追溯）。

**下一阶段交接（2026-12-09）**：[`next-phase-w1001-domain-buckets-handoff-2026-12-09.md`](./next-phase-w1001-domain-buckets-handoff-2026-12-09.md) —— W10-01 剩余四域逐域搬移（SVG/computer/视频语音生成/3D-CAD 进 packs/ 领域桶）自包含提示词；owner 已裁方向内执行延续（非 advice_only）。

**批注线交接（2026-10-28）**：[`block-307-annotation-handoff.md`](./block-307-annotation-handoff.md) —— BLOCK-303~307 五包交付结果 + 三条遗留（拖拽延迟 / 箭头不可拖 / 左栏布局）的根因与修法 + 探针清单 + CDP 踩坑。接手批注相关任务时先读它。

## 当前有效专项规范

- [`codex-style-workbench-direction.md`](./codex-style-workbench-direction.md) — UI 产品方向。

- [`ck05-sqlite-evaluation.md`](./ck05-sqlite-evaluation.md) — CK-05 SQLite 评估报告（mmap64 已实施；node:sqlite 迁移与三契约单源化=不采纳，重开条件在案）。

- [`hk03-symbol-graph-selection.md`](./hk03-symbol-graph-selection.md) — HK-03 P0 符号图勘察选型（结论=方案 A 既有 typescript Compiler API 零新增依赖；P1 开工待裁决，回放校验判据在案）。

- [`hk04-spec-layer-design.md`](./hk04-spec-layer-design.md) — HK-04 能力级规格层设计稿（四键 front-matter+registry 增量+docs:check 增量校验；P1 试点三份选样在案，裁决在用户）。

- **Skills 子文档入口图**（2026-08-16 GATES-4 batch 2 增补）：

  - **入口** [`skills-architecture.md`](./architecture/skills-architecture.md) — Skills 层四层架构设计（Skills → Workflows → Plugins → Capabilities），唯一 canonical=true。

  - 设计稿 [`skills-schema.md`](./skills-schema.md) — Skill Manifest Schema 标准定义（canonical=false，待 supersede）。

  - 设计稿 [`skills-registry.md`](./skills-registry.md) — Skills 注册与发现机制（canonical=false，待 supersede）。

  - 设计稿 [`skills-workflow-integration.md`](./skills-workflow-integration.md) — Skills 与现有 Plugin/Workflow 系统的集成（canonical=false，待 supersede）。

  - 三份设计稿由 `skills-architecture.md` §3 引用；阅读时以架构入口为锚点。

- [`macos-oss-auto-update.md`](./macos-oss-auto-update.md) — macOS 构建、OSS 发布与更新。

- [`plugin-artifact-schema.md`](./plugin-artifact-schema.md) — Plugin/Artifact 兼容契约。

- [`runtime-version-baseline.md`](./runtime-version-baseline.md) — R/Python 运行时精确版本契约（双端一致，约束所有插件 ABI 与 builtAgainst）。

- [`third-party-plugin-guide.md`](./third-party-plugin-guide.md) — 第三方插件结构、环境、验收与发布规范。

- [`harness-engine-spec.md`](./harness-engine-spec.md) — 已完成 Harness 基础技术规范，Stage 3 继续复用。

- [`harness-roadmap.md`](./harness-roadmap.md) — Harness Phase 1–6 完成记录与 Stage 3 技术参考。

- 已完成的 Harness Phase 7、Scientific Task Contract 与 Loop 工程计划保留在注册表中，只在回归对应契约或追溯验收时读取。

- [`stage4-stable-release-checklist.md`](./stage4-stable-release-checklist.md) — 当前稳定版本收口台账、出口矩阵与实机证据。

- [`releases/v0.0.1-rc.6.md`](./releases/v0.0.1-rc.6.md) — Stage 4 macOS 候选版发布说明与已知边界。

- [`releases/v0.0.1-rc.7.md`](./releases/v0.0.1-rc.7.md) — Phase 7、模型 UX 与 ToolResult 实机收口发布版。

- [`harness-tool-template.md`](./harness-tool-template.md) — Harness 工具模板。

- [`first-success-path.md`](./first-success-path.md) — demo/golden-path 回归说明，不是当前产品路线图。

- [`project-wide-audit-2026-07.md`](./project-wide-audit-2026-07.md) - 2026-07-27 六维度横切审计（科学正确性/安全/用户旅程/后端/前端/治理）的范围依据；`qualificationEligible:false`，不升级任何资格声明，优先级与是否启动独立工作包属用户决定。

## 发布记录

- [`releases/v0.0.5.md`](./releases/v0.0.5.md) — 2026-12-03 已发布（OSS GitHub Releases · beta 工程候选版，非 GA）：macOS arm64/x64 DMG + Windows x64 NSIS + 双平台 SHA256SUMS；Windows 包同版本刷新含 RELEASE-PACK-CORE-DEPS / UI-750 / UI-751 三笔修复；双平台未签名，首次打开需右键→打开，签名前后 `supported` 保持 false（配套 BLOCK-522 W4 口径对齐）。

- [`releases/v0.0.1-rc.2.md`](./releases/v0.0.1-rc.2.md) — OSS 迁移前历史发布记录。

- `rc.3`、`rc.4` 发布状态与 `rc.5`/`rc.6` 检查点集中记录在 handoff、next steps 与 OSS 更新说明中。

## 历史归档

**工作包条目按月索引（历史段，按需读取，不入默认启动上下文）**
- [`doc-index-2026-11.md`](./doc-index-2026-11.md) — 2026-11 工作包条目索引（搬移不改写）。
- [`doc-index-2026-10.md`](./doc-index-2026-10.md) — 2026-10 工作包条目索引（搬移不改写）。

- [`doc-index-2026-09.md`](./doc-index-2026-09.md) — 2026-09 工作包条目索引（108 条，搬移不改写）。
- [`doc-index-2026-08.md`](./doc-index-2026-08.md) — 2026-08 工作包条目索引（56 条，搬移不改写）。

[`archive/`](./archive/README.md) 只保存已完成或已失效的阶段审计、验证报告和旧发布计划。除非追溯问题来源，否则 Agent 不应读取归档来决定当前工作。

## 维护规则

- 创建计划、阶段收口、Handoff、归档或 Worktree 操作时使用 `$petri-project-governance`。

- 默认启动上下文只使用“当前开发必读”四项；不要扫描全部 `docs/` 或 `acceptance/` 猜测当前状态。

- 新建非归档 Markdown 必须同步登记 `DOC-REGISTRY.json` 并通过 `npm run docs:check`。

- 工作包完成前运行 `npm run docs:reconcile`，逐项判断保留、替代或归档，不自动批量搬迁。

- 当前状态只写 handoff/next steps，不继续向其中追加长篇历史。

- 阶段顺序只写 v1 roadmap。

- UI 问题只写 UI audit。

- 历史证据完成后移入 archive；纯重复临时提示直接删除。

- 编号条目按月滚动：每月收口时把上月条目迁入对应 `doc-index-YYYY-MM.md` 索引（搬移不改写），并把迁出文档的 DOC-REGISTRY `entrypoint` 同步改指所在索引。
- 新文档必须从本入口或专项规范中至少有一个明确入口，避免孤立文档。

