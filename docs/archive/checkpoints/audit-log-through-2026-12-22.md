# 审计广播台历史归档 · through 2026-12-22

> 来源声明：本档由 scripts/audit-log-compact.mjs 自动剪切生成（BLOCK-170 自稳设计；
> 活跃台只留「最后更新」链最近 8 条，本档=被淘汰链行原文追加，搬移不改写）。
> 状态与完成语义以 canonical 文档（roadmap/plan/DOC-REGISTRY）为准，本档仅作广播历史追溯。

最后更新：2026-12-22（✅ **CODE-VOLUME-PHASE2-2026-12-22 收口（Phase 2 · 历史资产清理 9 文件归档后删除 · 轻量包）**：owner 2026-12-22「C 清文件，先归档、git 可恢复则彻底清理」→ 先归档 `acceptance/code-volume-phase2-2026-12-22/archive/code-volume-phase2-archived-9-files.tar.gz`（41,008 B，sha256 `f7c5010f…`；manifest 逐文件 sha256/git blob/恢复命令；基线 `12cf2ab39`）→ `git rm` 9 个非活跃文件（3,347 行：g0-rs-p4r 4 观察驱动 2,651 / block57-live 475 / block162-ws-client 148 / block321c ps1 ×2 56 / block235-registry-probe 17）；impact-map 移除 9 路径引用（p4r-capture / block321c-center-priority / block235-qdomain-p4d-datamodel）+ 新增 `code-volume-phase2-2026-12-22` 规则（509 规则）；`test/block57` 注释改归档指针；历史台账行不改写；HK-01 `test/code-volume-phase2-2026-12-22.test.mjs` 5/5（红 3 fail→绿 5/5）+ 定向 61 tests 60 pass/1 skip/0 fail + closeout 全绿；证据 `acceptance/code-volume-phase2-2026-12-22/`。G0 永久 maintained · G1 进行中（六序按令推进）。）

<!-- audit-log-compact.mjs 追加 @ 2026-12-22T08:09:54.907Z -->
最后更新：2026-12-22（✅ **LARGE-FILE-OPT-2026-12-22 收口（大文件拆分 wave-1 · 11 文件拆到 <700 行 · 轻量包）**：owner「不仅仅做top3 应该全方位检查 都做优化」→ 全量盘点 128 个 >500 行文件（`acceptance/large-file-opt-2026-12-22/LEDGER.md/json`）；拆分 11 个 >700 行 JS/TS 文件（scene3d 1278→598 / agent-task-store 1271→682 / spawn-agent-tools 1086→669 / result-compare-service 1072→282 / WorkspaceSummaryCard 1033→663 / toolActivity 954→696 / scientific-replay-package 938→690 / result-workflow-graph 889→658 / tool-events 810→678 / Icon 801→49 / AnnotationOverlay 786→697），新增 22 模块全部 <700（最大 521），无新 >700 文件；剩余 19 个 wave-2 + 23 CSS 保留 + 75 观察；同步 9 处静态源码扫描测试；HK-01 `test/large-file-opt-2026-12-22.test.mjs` 5/5 + 前端 106/106 + 后端定向 + checkjs 1650/1663 PASS + lint ledger PASS + code-size 基线重打（50 文件 39,147 行）+ closeout 全绿；证据 `acceptance/large-file-opt-2026-12-22/`。G0 永久 maintained · G1 进行中（六序按令推进）。）

<!-- audit-log-compact.mjs 追加 @ 2026-12-22T12:05:55.607Z -->
最后更新：2026-12-22（✅ **ROOT-LAYOUT-2026-12-22 收口（根目录架构归类 P0+P1 · 轻量包）**：P0 根 `model3d/` 2 样本 → `resources/model3d/samples/`；根 `data/decision-config.json` 归档至 `acceptance/root-layout-2026-12-22/archive/` 后移除，`decision-config.js` 默认落 `.petri-dev-user-data/data`；P1 `icons/` → `build/icons/`（打包目标仍 `Resources/icons/`）并同步 electron-builder/afterPack/desktop-shell/_window-create/测试/影响图（`icons/**`→`build/icons/**`）；`test/`/`evals/`/`sidecars/`/`resources/` 保留；HK-01 `test/root-layout.test.mjs` 4/4 + 回归 100/100 + closeout 全绿；证据 `acceptance/root-layout-2026-12-22/`。G0 永久 maintained · G1 进行中（六序按令推进）。）

<!-- audit-log-compact.mjs 追加 @ 2026-12-25T00:47:49.503Z -->
最后更新：2026-12-22（✅ **LARGE-FILE-OPT W2A 续波（大文件拆分 wave-2a · 2 文件）**：`svg-ops.js` 800→461（+svg-parse 383）；`methods-export.js` 730→71（+pack/methods-export-report 681）；台账 128 基线 / 13 拆分 / 17 余 wave-2；HK-01 5/5 + 相关测试 47/47 + checkjs 1650/1663 + code-size 基线 48 文件 37,617 行 + closeout 全绿；证据 `acceptance/large-file-opt-2026-12-22/`。G0 永久 maintained · G1 进行中（六序按令推进）。）

<!-- audit-log-compact.mjs 追加 @ 2026-12-25T00:59:01.360Z -->
最后更新：2026-12-22（📌 **HANDOFF-2026-12-22 交接文档落档（active）**：面向下一 Agent 自包含交接 `docs/handoff-2026-12-22.md`（已登记 DOC-REGISTRY + docs/README 入口）——现状/最近提交/未完成 LARGE-FILE-OPT wave-2 剩余 17 文件（A 机械 11 / B 巨型组件 2 / C 单巨型函数 4）/收口流程/命令踩坑/最小提示词；无 active 工作包。G0 永久 maintained · G1 进行中（六序按令推进）。）

<!-- audit-log-compact.mjs 追加 @ 2026-12-25T02:32:18.343Z -->
最后更新：2026-12-22（✅ **HANDOFF-AUTO-2026-12-22 收口（收口自动交接 · 轻量包）**：`scripts/handoff-auto.mjs` 挂 `npm run closeout` 末尾自动重写 `docs/handoff-current.md`（AUDIT-LOG 最近完成 + DOC-REGISTRY active 计划未完成项 + 最近提交/HEAD/工作树；幂等）；skill/checklist 补自动交接约定；HK-01 `test/handoff-auto.test.mjs` 5/5 + docs:check/closeout 全绿；证据 `acceptance/handoff-auto-2026-12-22/`。G0 永久 maintained · G1 进行中（六序按令推进）。）

<!-- audit-log-compact.mjs 追加 @ 2026-12-27T01:55:32.706Z -->
最后更新：2026-12-22（✅ **LARGE-FILE-OPT W2B 续波（大文件拆分 wave-2b · A 类 11 文件全部清零）**：后端 7（`artifact-profiles` 701→441 / `result-contracts` 721→524 / `result-selection-tools` 742→617 / `agent-loop-control` 713→586 / `registry` 703→583 / `learning` 1256→676 / `knowledge-space` 880→655）+ 前端 4（`SvgEditorCanvas` 747→649 / `WorkspaceFilePreview` 727→665 / `LeftPanel` 977→525 / `Model3DSurface` 922→676）共 11 个 >700 行文件拆到 <700（最大 676），新增 23 模块（全部 <700，最大 603）；台账 128 基线 / 24 拆分 / 6 余 wave-2（B 类 2 + C 类 4）/ 23 CSS / 75 观察；HK-01 5/5 + 后端定向 + 前端 vitest + checkjs 1650/1663 + lint ledger + knip + code-size 基线 48→37 文件 37,617→28,528 行 + closeout 全绿；证据 `acceptance/large-file-opt-2026-12-22/`。G0 永久 maintained · G1 进行中（六序按令推进）。）

<!-- audit-log-compact.mjs 追加 @ 2026-12-27T02:35:03.806Z -->
最后更新：2026-12-22（✅ **LARGE-FILE-OPT W2C-1（大文件拆分 wave-2c · SvgEditorViewer 1727→642）**：`SvgEditorViewer.tsx` 1727→642，抽出 10 模块（helpers 224 / useSvgEditorDocument 220 / useSvgEditorRevisions 69 / useSvgEditorGradient 106 / useSvgEditorExport 75 / useSvgEditorSelectionActions 333 / SvgEditorStageBars 102 / SvgEditorToolbar 170 / SvgEditorLayersPanel 163 / SvgEditorInspectorPanel 389）；台账 128 基线 / 25 拆分 / 5 余 wave-2（B 类 1 + C 类 4）/ 57 新模块；HK-01 5/5 + 前端 vitest svg-editor 72/72 + theme-token 21/21 + checkjs 1650/1663 + lint ledger + closeout 全绿；证据 `acceptance/large-file-opt-2026-12-22/`。G0 永久 maintained · G1 进行中（六序按令推进）。）

<!-- audit-log-compact.mjs 追加 @ 2026-12-27T11:13:48.521Z -->
最后更新：2026-12-22（✅ **LARGE-FILE-OPT W2C-2（大文件拆分 wave-2c · RightFileTree 1079→444）**：`RightFileTree.tsx` 1079→444，抽出 5 模块（useRightFileTreeData 247 / useRightFileTreeOps 284 / useRightFileTreeTabs 221 / RightFileTreeToolbar 162 / RightFileTreeCloseDialog 61）；台账 128 基线 / 26 拆分 / 4 余 wave-2（C 类 4）/ 62 新模块；HK-01 5/5 + 前端 vitest project-workspace 27 文件 150/150 + checkjs 1650/1663 + lint ledger + closeout 全绿；证据 `acceptance/large-file-opt-2026-12-22/`。G0 永久 maintained · G1 进行中（六序按令推进）。）
