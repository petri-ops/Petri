最后更新：2026-12-22（✅ **W4/W5 detect-object-injection 分诊 + closeout 总检（W0–W5 收尾）**：W4 分诊 production 域 1207 处 / 332 文件，22 文件 / 264 处外部输入驱动动态属性读写改 Map/自有键守卫，baseline P1293→1029 / T234 / S317（total 1844→1580）；W5 `npm run closeout` 37/37 门禁 + 7/7 报告 PASS；清 4 项既有红（A3-D1 guard 纯模块、BLOCK-477 锚点、KR-03 perf coreSha、vendor-layout 字面量）+ code-size 基线重锚；证据 `acceptance/lint-oi-triage-2026-12-22/`（TRIAGE.md + W5-CLOSEOUT.md）；待裁决：W4b 续否 / push 本地领先提交（现读 `git rev-list --count origin/main..HEAD`）。G0 永久 maintained · G1 进行中（六序按令推进）。）
最后更新：2026-12-22（✅ **LARGE-FILE-OPT W2 收尾止损（wave-2 收尾 · C 类 4 单巨型函数止损接受）**：owner「Wave-2 收尾止损 开整」→ A/B 类机械可拆清零后，余 4 个 C 类单巨型函数（`src/main.js` 1037 / `server/agent-runner.js` 972 / `server/loop-orchestrator.js` 959 / `server/mcp/registry/run-plugin-script.js` 912）止损接受、不再单独开波；台账终态 128 = 26 拆分 + 4 止损接受 + 23 CSS 保留 + 75 观察 / 待续 0；新增 `STOP-LOSS.md`（理由/复访条件）；HK-01 5/5（台账 26/4/0 + STOP-LOSS 在场）+ docs:check/docs:reconcile/ui:audit:check/hygiene:check/closeout 全绿；零产品代码、零新依赖；证据 `acceptance/large-file-opt-2026-12-22/`。G0 永久 maintained · G1 进行中（六序按令推进）。）
最后更新：2026-12-22（✅ **LARGE-FILE-OPT W2C-2（大文件拆分 wave-2c · RightFileTree 1079→444）**：`RightFileTree.tsx` 1079→444，抽出 5 模块（useRightFileTreeData 247 / useRightFileTreeOps 284 / useRightFileTreeTabs 221 / RightFileTreeToolbar 162 / RightFileTreeCloseDialog 61）；台账 128 基线 / 26 拆分 / 4 余 wave-2（C 类 4）/ 62 新模块；HK-01 5/5 + 前端 vitest project-workspace 27 文件 150/150 + checkjs 1650/1663 + lint ledger + closeout 全绿；证据 `acceptance/large-file-opt-2026-12-22/`。G0 永久 maintained · G1 进行中（六序按令推进）。）
最后更新：2026-12-22（✅ **LARGE-FILE-OPT W2C-1（大文件拆分 wave-2c · SvgEditorViewer 1727→642）**：`SvgEditorViewer.tsx` 1727→642，抽出 10 模块（helpers 224 / useSvgEditorDocument 220 / useSvgEditorRevisions 69 / useSvgEditorGradient 106 / useSvgEditorExport 75 / useSvgEditorSelectionActions 333 / SvgEditorStageBars 102 / SvgEditorToolbar 170 / SvgEditorLayersPanel 163 / SvgEditorInspectorPanel 389）；台账 128 基线 / 25 拆分 / 5 余 wave-2（B 类 1 + C 类 4）/ 57 新模块；HK-01 5/5 + 前端 vitest svg-editor 72/72 + theme-token 21/21 + checkjs 1650/1663 + lint ledger + closeout 全绿；证据 `acceptance/large-file-opt-2026-12-22/`。G0 永久 maintained · G1 进行中（六序按令推进）。）
最后更新：2026-12-22（✅ **LARGE-FILE-OPT W2B 续波（大文件拆分 wave-2b · A 类 11 文件全部清零）**：后端 7（`artifact-profiles` 701→441 / `result-contracts` 721→524 / `result-selection-tools` 742→617 / `agent-loop-control` 713→586 / `registry` 703→583 / `learning` 1256→676 / `knowledge-space` 880→655）+ 前端 4（`SvgEditorCanvas` 747→649 / `WorkspaceFilePreview` 727→665 / `LeftPanel` 977→525 / `Model3DSurface` 922→676）共 11 个 >700 行文件拆到 <700（最大 676），新增 23 模块（全部 <700，最大 603）；台账 128 基线 / 24 拆分 / 6 余 wave-2（B 类 2 + C 类 4）/ 23 CSS / 75 观察；HK-01 5/5 + 后端定向 + 前端 vitest + checkjs 1650/1663 + lint ledger + knip + code-size 基线 48→37 文件 37,617→28,528 行 + closeout 全绿；证据 `acceptance/large-file-opt-2026-12-22/`。G0 永久 maintained · G1 进行中（六序按令推进）。）
最后更新：2026-12-22（✅ **HANDOFF-AUTO-2026-12-22 收口（收口自动交接 · 轻量包）**：`scripts/handoff-auto.mjs` 挂 `npm run closeout` 末尾自动重写 `docs/handoff-current.md`（AUDIT-LOG 最近完成 + DOC-REGISTRY active 计划未完成项 + 最近提交/HEAD/工作树；幂等）；skill/checklist 补自动交接约定；HK-01 `test/handoff-auto.test.mjs` 5/5 + docs:check/closeout 全绿；证据 `acceptance/handoff-auto-2026-12-22/`。G0 永久 maintained · G1 进行中（六序按令推进）。）
最后更新：2026-12-22（📌 **HANDOFF-2026-12-22 交接文档落档（active）**：面向下一 Agent 自包含交接 `docs/handoff-2026-12-22.md`（已登记 DOC-REGISTRY + docs/README 入口）——现状/最近提交/未完成 LARGE-FILE-OPT wave-2 剩余 17 文件（A 机械 11 / B 巨型组件 2 / C 单巨型函数 4）/收口流程/命令踩坑/最小提示词；无 active 工作包。G0 永久 maintained · G1 进行中（六序按令推进）。）
最后更新：2026-12-22（✅ **LARGE-FILE-OPT W2A 续波（大文件拆分 wave-2a · 2 文件）**：`svg-ops.js` 800→461（+svg-parse 383）；`methods-export.js` 730→71（+pack/methods-export-report 681）；台账 128 基线 / 13 拆分 / 17 余 wave-2；HK-01 5/5 + 相关测试 47/47 + checkjs 1650/1663 + code-size 基线 48 文件 37,617 行 + closeout 全绿；证据 `acceptance/large-file-opt-2026-12-22/`。G0 永久 maintained · G1 进行中（六序按令推进）。）
最后更新：2026-12-22（✅ **ROOT-LAYOUT-2026-12-22 收口（根目录架构归类 P0+P1 · 轻量包）**：P0 根 `model3d/` 2 样本 → `resources/model3d/samples/`；根 `data/decision-config.json` 归档至 `acceptance/root-layout-2026-12-22/archive/` 后移除，`decision-config.js` 默认落 `.petri-dev-user-data/data`；P1 `icons/` → `build/icons/`（打包目标仍 `Resources/icons/`）并同步 electron-builder/afterPack/desktop-shell/_window-create/测试/影响图（`icons/**`→`build/icons/**`）；`test/`/`evals/`/`sidecars/`/`resources/` 保留；HK-01 `test/root-layout.test.mjs` 4/4 + 回归 100/100 + closeout 全绿；证据 `acceptance/root-layout-2026-12-22/`。G0 永久 maintained · G1 进行中（六序按令推进）。）








# 审计广播台 (AUDIT-LOG)





















































> 本文件只保存需要主 Agent 看见的活跃广播与最近处理记录。
> 每次会话先读本文件；只有追溯问题来源时才读取[完整历史归档](./archive/checkpoints/audit-log-through-2026-10-11.md) · [through-2026-09-19](./archive/checkpoints/audit-log-through-2026-09-19.md) · [through-2026-09-17](./archive/checkpoints/audit-log-through-2026-09-17.md) · [through-2026-09-16](./archive/checkpoints/audit-log-through-2026-09-16.md) · 上一档：[through-2026-09-13](./archive/checkpoints/audit-log-through-2026-09-13.md) · [through-2026-09-12](./archive/checkpoints/audit-log-through-2026-09-12.md)（更早前史：[through-2026-07-26](./archive/checkpoints/audit-log-through-2026-07-26.md)、[2026-08-pre18](./archive/audit-log-2026-08-pre18.md)）。
> 非主 Agent 发现阻塞、可安全合并或需评估事项时追加到“当前待处理项”，不要把长篇完成历史重新堆回本文件。
> 入口直链（registry `entrypoint` 指向本台的 canonical 文档，归档轮转不得切断发现路径）：[block-14-left-panel-qa-fix-closeout](./archive/work-packages/block-14-left-panel-qa-fix-closeout.md) · [block-15-architecture-perf-plan](./block-15-architecture-perf-plan.md) · [block-22-codemirror-inline-diff-plan](./block-22-codemirror-inline-diff-plan.md)


## 当前待处理项

| 状态 | 日期 | 事项 | 处置边界 |
| --- | --- | --- | --- | --- |

| ✅ | 2026-12-22 | **W4/W5 detect-object-injection 分诊 + closeout 总检**：W4 22 文件 / 264 处改 Map/自有键守卫（production warnings 1293→1029，total 1580）；W5 closeout 37/37 门禁 + 7/7 报告 PASS；4 项既有红清零（A3-D1 guard 纯模块、BLOCK-477 锚点、KR-03 perf coreSha、vendor-layout 字面量）+ code-size 基线重锚；证据 `acceptance/lint-oi-triage-2026-12-22/`；待裁决：W4b 续否 / push 本地领先提交（现读 `git rev-list --count origin/main..HEAD`）。 | plan=本条目 | W4-W5-LINT-OI-CLOSEOUT-2026-12-22 / COMPLETED |

| ✅ | 2026-12-22 | **LARGE-FILE-OPT W2 收尾止损（wave-2 收尾 · C 类 4 止损接受）**：余 4 个 C 类单巨型函数（`src/main.js` 1037 / `agent-runner.js` 972 / `loop-orchestrator.js` 959 / `run-plugin-script.js` 912）止损接受不拆；台账 128 = 26 拆分 + 4 止损 + 23 CSS + 75 观察 / 待续 0；`STOP-LOSS.md` 落档；HK-01 5/5 + docs:check/reconcile + ui:audit:check + hygiene:check + closeout 全绿；零产品代码、零新依赖；证据 `acceptance/large-file-opt-2026-12-22/`。 | plan=本条目 | LARGE-FILE-OPT-W2-CLOSEOUT-2026-12-22 / COMPLETED |

| ✅ | 2026-12-22 | **LARGE-FILE-OPT W2C-2（wave-2c · RightFileTree 1079→444）**：三面 hooks（data 247 / ops 284 / tabs 221）+ 顶栏/关闭确认弹层 2 子组件；台账 26 拆分 / 4 余 wave-2（C 类 4）/ 62 新模块；HK-01 5/5 + vitest 150/150 + checkjs 1650/1663 + lint ledger + closeout 全绿；证据 `acceptance/large-file-opt-2026-12-22/`。 | plan=本条目 | LARGE-FILE-OPT-W2C-2 / COMPLETED |

| ✅ | 2026-12-22 | **LARGE-FILE-OPT W2C-1（wave-2c · SvgEditorViewer 1727→642）**：helpers/useSvgEditorDocument/useSvgEditorRevisions/useSvgEditorGradient/useSvgEditorExport/useSvgEditorSelectionActions + SvgEditorStageBars/SvgEditorToolbar/SvgEditorLayersPanel/SvgEditorInspectorPanel 共 10 模块；台账 25 拆分 / 5 余 wave-2（B 类 1 + C 类 4）/ 57 新模块；HK-01 5/5 + vitest 93/93 + checkjs 1650/1663 + lint ledger + closeout 全绿；证据 `acceptance/large-file-opt-2026-12-22/`。 | plan=本条目 | LARGE-FILE-OPT-W2C-1 / COMPLETED |

| ✅ | 2026-12-22 | **LARGE-FILE-OPT W2B 续波（大文件拆分 wave-2b · A 类 11 文件）**：后端 7（artifact-profiles 701→441 / result-contracts 721→524 / result-selection-tools 742→617 / agent-loop-control 713→586 / registry 703→583 / learning 1256→676 / knowledge-space 880→655）+ 前端 4（SvgEditorCanvas 747→649 / WorkspaceFilePreview 727→665 / LeftPanel 977→525 / Model3DSurface 922→676）；新增 23 模块（全部 <700，最大 603）；台账 24 拆分 / 6 余 wave-2（B 类 2 + C 类 4）；HK-01 5/5 + 定向测试 + checkjs 1650/1663 + lint ledger + knip + code-size 基线 37 文件 28,528 行 + closeout 全绿；证据 `acceptance/large-file-opt-2026-12-22/`。 | plan=本条目 | LARGE-FILE-OPT-W2B-2026-12-22 / COMPLETED |

| ✅ | 2026-12-22 | **HANDOFF-AUTO-2026-12-22 收口（收口自动交接）**：`scripts/handoff-auto.mjs` 挂 `npm run closeout` 末尾自动重写 `docs/handoff-current.md`（最近完成/活跃计划未完成项/最近提交；幂等）；skill/checklist 补 `handoff:auto`；HK-01 5/5 + closeout 全绿；证据 `acceptance/handoff-auto-2026-12-22/`。 | plan=本条目 | HANDOFF-AUTO-2026-12-22 / COMPLETED |

| 📌 | 2026-12-22 | **HANDOFF-2026-12-22 交接文档落档**：`docs/handoff-2026-12-22.md`（registry active + README 入口）；覆盖现状、wave-2 剩余 17 文件分类、每批收口流程、命令/踩坑、最小启动提示词。 | plan=本条目 | HANDOFF-2026-12-22 / ACTIVE |

| ✅ | 2026-12-22 | **LARGE-FILE-OPT W2A 续波（wave-2a · 2/19）**：`svg-ops.js` 800→461（+svg-parse 383）；`methods-export.js` 730→71（+pack/methods-export-report 681）；台账 13 拆分 / 17 余 wave-2；HK-01 5/5 + 定向 47/47 + closeout 全绿；证据 `acceptance/large-file-opt-2026-12-22/`。 | plan=本条目 | LARGE-FILE-OPT-W2A-2026-12-22 / COMPLETED |

| ✅ | 2026-12-22 | **ROOT-LAYOUT-2026-12-22 收口（根目录归类 P0+P1）**：P0 根 `model3d/`→`resources/model3d/samples/`、根 `data/decision-config.json` 归档移除（dev 默认落 `.petri-dev-user-data/data`）；P1 `icons/`→`build/icons/` 并同步全部引用；`test/`/`evals/`/`sidecars/`/`resources/` 保留；HK-01 4/4 + 回归 100/100 + closeout 全绿；证据 `acceptance/root-layout-2026-12-22/`。 | plan=本条目 | ROOT-LAYOUT-2026-12-22 / COMPLETED |

| ✅ | 2026-12-22 | **LARGE-FILE-OPT-2026-12-22 收口（大文件拆分 wave-1）**：全量 128 个 >500 行盘点；11 个 >700 行文件拆到 <700（新增 22 模块最大 521）；19 wave-2 / 23 CSS 保留 / 75 观察；HK-01 5/5 + 前端 106/106 + checkjs 1650/1663 + code-size 基线 61→50 文件 / 50,065→39,147 行 + closeout 全绿；证据 `acceptance/large-file-opt-2026-12-22/`。 | plan=本条目 | LARGE-FILE-OPT-2026-12-22 / COMPLETED |

| ✅ | 2026-12-22 | **CODE-VOLUME-PHASE2-2026-12-22 收口（历史资产清理 9 文件 · 轻量包）**：owner 选 C → 先归档（tar.gz 41,008 B + manifest 9 条 sha256/git blob/恢复命令，基线 12cf2ab39）→ 删除 9 个非活跃文件（3,347 行）；impact-map 同步 3 规则 + 新增本包规则（509 规则）；HK-01 5/5（红→绿）+ 定向 61 tests 60 pass/1 skip + closeout 全绿；历史台账行不改写；证据 `acceptance/code-volume-phase2-2026-12-22/`。 | plan=本条目 | CODE-VOLUME-PHASE2-2026-12-22 / COMPLETED |

| 📋 | 2026-12-21 | **CLOSING-PLAN-2026-12-21 落档（剩余工作分阶段收尾计划 · advice-only · 不占串行槽位）**：用户发令「列个计划把所有未做的事情 系统性评估 分阶段整完」——全量盘点：Phase 0 止血（D-CLASS 收口 / CI gate:repo-isolation 修复 / 推送收尾）→ Phase 1 台账与门禁硬化（AUDIT-LOG 陈旧行 / backlog 11 行定性 / 5 条未登记文档 / verify:clean / 4 个裁决点 / root react 归属 / 交接文档收尾）→ Phase 2 UI 债 6 条 → Phase 3 产品候选（A1/B2/视觉逐屏改版/A5/设置 B-C/BIO-PL 池/旧裁决销号）→ Phase 4 按裁决不做与外部条件不排期；条目真源仍为 remaining-work-plan / backlog / UI 台账 / DOC-REGISTRY / FORMAT-RHYTHM §6.3；本文只做阶段编排与验收，不改判不翻状态；零产品代码。 | plan=docs/remaining-work-closing-plan-2026-12-21.md | CLOSING-PLAN-2026-12-21 / ADVICE-ONLY |

| ✅ | 2026-12-21 | **VENDOR-LAYOUT-2026-12-21 收口（host/packages → vendor/）**：owner 2026-12-21 裁决按 vendor 处理（7 包真实依赖以后逐个核对再拆解）→ vendor/ 19 包级符号链接 + README + VENDORED.lock.json；7 pin packagesDir→vendor；436 文件引用同步；runtime-kit 默认布局 ae7a5fc + pin/镜像；HK-01 4/4 + closeout 全绿；证据 `acceptance/vendor-layout-2026-12-21/`。 | plan=本条目 | VENDOR-LAYOUT-2026-12-21 / COMPLETED |

| ✅ | 2026-12-21 | **CLOSING-PLAN Phase 3 余项处置确认（owner 按建议）**：B2 维持观察 / 视觉逐屏改版 先给方向否则不做 / 设置 B1b 暂不立项 / BIO-7·PL-7 维持候选池；living plan 两行 + CLOSING-PLAN P3-2/3/5/6 状态归位；零代码改动。 | plan=CLOSING-PLAN §3 Phase 3 | CLOSING-PLAN-P3 / CLOSED |

| ✅ | 2026-12-21 | **A5 外部监督器裁决落档（owner「选 C」）**：C 形态（只观测不动作）已落主线 + A-会话级 L2 已落（2026-11-25）；L3 永久不做；U 材料 pending_user_ruling → ruled；living plan / CLOSING-PLAN P3-4 / backlog 状态归位；测试 15/15；零新代码。 | plan=CLOSING-PLAN §3 Phase 3 P3-4 | A5-SUPERVISOR-RULING / COMPLETED |

| ✅ | 2026-12-21 | **PHASE3-A1-SILENT-CATCH 收口（Phase 3 · P3-1 A1 静默吞错扩面）**：剩余 60 处/18 文件全量分级（A 类 fail-soft 注释留因，零行为变化）；基线 60→0；`gate:silent-catch` PASS；HK-01 `test/silent-catch-expansion.test.mjs` 3/3；closeout 全绿；证据 `acceptance/a1-silent-catch-expansion-2026-12-21/`。 | plan=CLOSING-PLAN §3 Phase 3 P3-1 | PHASE3-A1-SILENT-CATCH / COMPLETED |

| ✅ | 2026-12-21 | **PHASE2-UI-DEBT 收口（Phase 2 · UI 债 6 条清零）**：UI-521/723/719/725/513/534 全 verified（实机 flow `ui-debt-live` 11/11 + 判据审定/偏好预审闭环）；triage 债 6→0（verified 530/closed 19）；证据 `acceptance/ui-debt-clearance-2026-12-21/`（REPORT / ui-debt-live-darwin.json / 4 webp 截图 / closeout）。 | plan=CLOSING-PLAN §3 Phase 2 | PHASE2-UI-DEBT / COMPLETED |

| ✅ | 2026-12-21 | **PHASE1-LEDGER-HARDENING-2026-12-21 收口（Phase 1 · 台账与门禁硬化）**：用户「行 按照你的建议来 逐个推完」→ 1-1 audit:compact 分诊 15 行 + BLOCK-496 归位；1-2 backlog 5 行 stale 搬入 2026-12-21 队列归位 + 2c/2d/W2/7+ 状态格复核；1-3 5 条删除文档引用改归档注记；1-5a~c 裁决登记；1-5d K-26 上限 45→100；1-5e copilot-ui 补 @types/react + pin 更新（gate PASS；host root 三件维持保留）；HK-01 `test/ledger-hardening.test.mjs` 4/4 + K-26 23/23 + closeout 全绿；证据 `acceptance/phase1-ledger-hardening-2026-12-21/`。 | plan=CLOSING-PLAN §3 Phase 1 | PHASE1-LEDGER-HARDENING-2026-12-21 / COMPLETED |

| ✅ | 2026-12-21 | **CI-FIX · gate:repo-isolation CI 供给态修复（轻量包 · Phase 0-B）**：origin/main CI run `50565086021` 红于 `host-sdk 快照缺失 docs/orch-2-swarm-adr-2026-12-15.md`（CI 只解压 packages/，docs/ 不在 tarball 内；门禁只给 kernel 侧写了不可比分支）。修复：host-sdk 侧缺失且 kernel 无 .git 且同路径不在场 → 计不可比；完整检出仍硬判缺失。HK-01 `test/repo-isolation-ci-provision.test.mjs` 2/2（红→绿）；`gate:repo-isolation` 本地 PASS；closeout 全绿；证据 `acceptance/ci-repo-isolation-fix-2026-12-21/`；零产品代码。 | plan=本条目 | CI-FIX-2026-12-21 / COMPLETED |

| ✅ | 2026-12-21 | **D-CLASS-MECHANICAL-REALIGN-2026-12-20 收口（D 类机械归位 · 轻量包）**：用户发令「行 整完 下一步的内容」→ 承接 `docs/next-phase-e2e-prompt-2026-12-20.md` §2（收口后该提示词翻 completed）。只读对账 + 文档归位：backlog C-47 行改记「修复已由 BLOCK-502 交付（2026-11-19，方向 A），票关闭」；backlog C-56 行表头滞后词归位（真实用户稿件改写 completed）；living plan §D 四项（C-47/C-53/C-55/C-56）逐条标「已归位（2026-12-21 + 指针）」+ 执行建议第 1 条销号；§A2 / §B 滞后词只登记不改判（AGENT-KERNEL-SDK 已收口；C-50/D-04/C-26-C27 已由 DECISIONS-EXECUTION-2026-12-18 裁维持不做）。HK-01 `test/backlog-status-alignment.test.mjs` 5/5（红→绿）+ docs:check + docs:reconcile + test:changed + closeout 全绿；证据 `acceptance/d-class-mechanical-realign-2026-12-20/`；零产品代码、零新依赖、UI 台账零触碰；串行槽位空出。G0 永久 maintained · G1 进行中（六序按令推进）。 | plan=本条目 | D-CLASS-MECHANICAL-REALIGN-2026-12-20 / COMPLETED |




| 🚀 | 2026-12-07 | **W3-NODE-DEBT 登记并开工（active · 串行槽位 · plan=`docs/repair-roadmap-2026-12-07.md` §W3 + 本条目 · 用户发令「行 开整下一步 搞完W3」· Jev 1.0 单一建议）**：来源=审查结论「测试套件分辨不出真红」——157 个失败文件里约六成是 Windows 假红、陈旧测试与台账漂移，真问题淹没其中。**范围（W3-01~13，以现读清单为准逐文件定性）**：①W3-01 Windows 假红类：`new URL().pathname` 双根统一 `fileURLToPath`、EPERM 临时目录清理 best-effort、POSIX 权限位（0o600≠666）Windows 显式跳过留因、分隔符比对归一、`bash`→WSL/`tar`→bsdtar 环境类；②W3-04 默认库缺表（no such table: projects）文件统一 bootstrap-db/迁移临时库自举；③W3-03 RS 退役陈旧测试删或重锚（含 BLOCK-522 W6 的 P6 源绑定重打——item90 删除已获授权的机械后果）；④W3-02 台账/基线漂移：c52/c53 快照重算、行数锚重打 `--write` 留因、UI-732 段首状态词、证据债棘轮按 BLOCK-370/376「上限随事实同步上调」先例处理；⑤W3-05 post-h9 5 条逐条修；⑥W3-06 其余契约（capability-bundles/pack-registry/ui-design-×2/platform-branch-freeze BASELINE 登记/block324/block341）；⑦W3-13 EAR 资产化追平与 manifest 只收编已跟踪文件重锚留因 + perf 基线重采（Windows 采集使门在本机生效；macOS 由主机分档跳过）；⑧W3-07/08 sidecar 与先红测试显式跳过留票号；⑨W3-09 待定文件逐个定性；⑩W3-10 全量运行器改分批 spawn（命令行超限根修）；⑪W3-11 skip 分类；⑫W3-12 McpAppCard 并发串扰定性修；⑬完成后 post-h9 与 test:changed 接入 CI。**验收**：Windows 本机 Node 全量 0 红或只剩带票号显式跳过；`npm run closeout` 全变体绿；macOS 侧由 CI 判。**红线**：只清理或重锚、不删仍有守卫价值的断言；manifest/棘轮修正必须重锚留因（只进不退语义不放宽）；观感零代签；dev 数据目录零触碰；不与其他包并行。 | 证据=acceptance/w3-node-debt/ | W3-NODE-DEBT / ACTIVE |
| 🟡 | 2026-11-24 | **全景评估待处置项（已由 BLOCK-511 处置收口；原专项结论型 · 零改动）**：已核证 5 条 P1 + 7 条 P2 缺陷与门禁/入口漂移清单，均未立工作包。建议序=TRUST-FIX-TRIO（流重试正文重复 + cache-manager fail-open + 排队消息挂载清空）→ SEC-LOCAL-BOUNDARY（`Origin: null` 收口 + MCP 路由纳入 token 门 + 子进程 env 白名单）→ GATE-INTEGRITY（提交自洽检查 + require 门扩 src 全域 + test glob 递归 + 去个人绝对路径）→ ENTRY-REALIGN。并发会话在制面（`impact-map.json:9870` 未入库引用、code-size 红）归其收口 | 报告=acceptance/project-panoramic-assessment-2026-11-24/ASSESSMENT.md | PANORAMIC-ASSESSMENT / DISPOSED-BY-BLOCK-511（11 已修 + 1 遗留 web_fetch pin-IP；见 acceptance/panoramic-remediation-2026-11-24/REMEDIATION.md） |
| 📋 | 2026-11-20 | **R2 项目系统评估（专项结论型 · 只评估不改产品代码/不改台账状态）**：四维 9/20（45%）首个量化基线（R1 未打分无趋势）。三关键发现=①默认 accent `teal` 致 A0 裁决身份面默认不可见（token 组件面消费 0 处）②视觉链自身引入的 code-size 2 处 + design-context 契约 2 fail 被 A2 GATE-LEDGER 误归「HEAD 存量」③水印并发未闭环、极简版实机 `allPass:false` 却覆盖已验证文件且删 4 张已提交 PNG。10 门 5 PASS/5 FAIL；1 P0+9 P1+3 P2+1 P3，R1 未闭环卡升一级。零依赖/他包 WIP 与用户资产零触碰；`audit:compact` 故意跳过（归档带他方未提交 WIP）如实登记 | 证据=acceptance/project-status-assessment-r2-2026-11-20/ASSESSMENT.md + gates/exit-codes.tsv | PROJECT-ASSESSMENT-R2 / DELIVERED |
| 🔧 | 2026-11-20 | **B 观感预审：模糊根因 cleared**：用户反馈「模糊」→算得弱化字 2.6–3.4:1（低于 AA）→仅呈现面提到 .82/.74/.70（亮）/.84/.76/.72（暗）+border 22%；八组复验最弱 4.64/6.50:1、契约41/41+ui-a11y绿；同类第二次转机械门禁（每档弱化字≥4.5:1）。HMR 已生效待用户确认、审美仍 in_progress | 证据=acceptance/b-surface-dimension/PREFERENCE-REVIEW.md | B / PREVIEW-R1-CLEARED |
| 🗃 | 2026-11-20 | **U 类裁决材料：骨架随档切换**（用户「行」授权做裁决包）：三方案 A/B/C 对照 + 单一推荐 B（新建正交 data-surface 维度）；机械硬约束=c53 navyLadder 全文末次定义扫描 + accent/theme 正交契约；消费测试 6/6、零产品代码、status=pending_user_ruling | 证据=acceptance/u-skeleton-per-accent/U-DECISION-MATERIAL.md | U-SKELETON / PENDING_USER_RULING |
| 🗃 | 2026-11-20 | **V5 四档和声接入可切（点睛层）**：用户「行」；四档注册为 data-accent 新档复用现成管道，前后端白名单同步；HK01绿6/6+邻域41tests+契约19/19+实机17/17(四档色各异+亮暗双套+四截图)；骨架仍海军蓝=新U类未擅动 | 证据=acceptance/v5-harmony-accents/；观感未签 | V5 / PARTIAL-U |
| 🗃 | 2026-11-20 | **V1-U 语义收敛收口（交互面待复审）**：用户回行采纳唯一建议；hover/active 文字 accent 47 处收敛 316→269，13 条补中性 hover 底，focus/按钮/链接/状态保留；HK-01 绿5/5+六契约44/44+c53 269+tsc0；A4 round3 因 backend :3001 死+restart TIMEOUT 0/1 FAIL，静态面维持 round2 verified、交互面待复审；棘轮误改他表已 HEAD 恢复 | 证据=acceptance/v1u-accent-semantics/；UI=UI-717 静态面 verified/交互面 pending | V1-U / PARTIAL |
| 🗃 | 2026-11-20 | **V1 配色稀缺化收口（targetMet 诚实未达）**：装饰性 accent 三类白名单收敛 356→316（−40），棘轮逐文件下调、c53 快照 targetMet=false（剩余 ~186 合法语义需 U 裁决，不伪造/不抹反馈）；HK-01 绿5/5 + 五契约39tests + c53 --check + tsc0；观感零代签 | 证据=acceptance/v1-accent-scarcity/GATE-LEDGER.md；U=剩余~186 五类语义 | V1 / PARTIAL-U |
| 🗃 | 2026-11-20 | **A0 身份转译决策 · 专项（结论型）落材料待裁决（用户发令「开始 A0身份转译决策」；plan=本条目）**：六组读数纯函数从品牌真源机械派生（5 件资产在场/四门+扩展七门/四套和声/单一推荐/不采纳清单/边界）；decision-material.json + schema + 消费测试 12/12（HK-01 红 MODULE_NOT_FOUND→绿，7 类篡改负测）。单一建议=B 青瓷·墨主 accent + A 宣纸·朱砂点睛<5%，status=pending_user_ruling；零产品代码/零依赖/观感零代签/不碰 G1+；impact-map 加 a0-identity-translation 规则。A0 自身门全绿（secret/arch/types/arch-cycles/css-modules/version-parity）；closeout 全量链 fail-fast 于 HEAD 存量门（test:changed 裸文件名错误/user-assets tracked/silent-catch EVO-2/code-size 指纹漂移），不属 A0 文件面、如实归属零触碰，详见 acceptance/a0-identity-translation/GATE-LEDGER.md。停在裁决点等「行/不行」，不进 A1 | 材料=acceptance/a0-identity-translation/；上游=acceptance/ui-visual-upgrade-2026-11-20/{CROSS-DISCIPLINARY-MASTER,ART-DIRECTION,VISUAL-UPGRADE-PLAN}.md | A0 / PENDING_USER_RULING |
| 🗃 | 2026-11-20 | **E-03 cancelled（用户裁决「过去了 长期处于G0开发阶段 不需要用户反馈」）+UI-714 过目指南**：E-03 真人样本评分 G0 不做（ia-material §8/route §3 转录 cancelled；评分器+模板留档 G1+ 可复用；closeout 契约 filled=10 同步 11/11 绿）；UI-714 HANDS-ON 提示词+判断标准落档（chart C1-C4/hover H1-H2，观感归用户） | 指南=acceptance/ui-714/HANDS-ON.md；kit=acceptance/block503-outputs/e03-kit/ | E-03 / CANCELLED |
| 🗃 | 2026-11-19 | **JIA3-SUS 问卷草案交付（用户口令「甲3：做」；纯文档批）**：中文 SUS 十题 + UMUX-Lite 三题问卷（面向格物日常任务：Agent 读写/审阅/运行中状态/结果与设置），附采样建议（12 人/最低 8，老 8 新 4，三类任务，本地渠道，任务后 5 分钟内）与计分口径（SUS ×2.5；UMUX-Lite 前两题 ÷12×100，第三题不并入主分），自检 13 题行/口径在场 ok=true；BLOCK-503 甲3 已回写，产物=acceptance/block503-outputs/jia3-sus-questionnaire.md。真人样本/外部平台 external-blocked 不变，E-03 签字由人填；零新依赖/零运行时改动/观感零代签/不写 verified | 产物=acceptance/block503-outputs/jia3-sus-questionnaire.md | JIA3 / MATERIAL |
| 🗃 | 2026-11-19 | **BLOCK-505-REVIEW-PROMPTS 交付（用户发令「每个核对点给提示词，产出后我再核对」；BLOCK-503 清单执行层配套；MATERIAL）**：15 段自包含提示词落档（甲1-3 产出=手册改写演练/license 补抓证据/SUS 问卷；乙组产出=四面截图+DOM 读数+矩阵勾选表+22 条扫描+C-55 帧提取，统一落 acceptance/block503-outputs/<item>/）；每段自带环境纪律（9223 离屏跑完 kill/零新依赖）与诚实边界（截图不可得如实标注/读屏主观部分留给真人/不写 verified 不代签——判定归用户）。与 BLOCK-504 并行在制零触碰（本包 docs-only，登记提交让位其批次落地） | 提示词集=block505-review-prompts-2026-11-19.md（原 docs 文档已于 01d4d0327 清理删除；归档追溯见 Git 历史） | BLOCK-505 / MATERIAL |
| 🗃 | 2026-11-19 | **BLOCK-503-HUMAN-EYE-REVIEW-CHECKLIST 交付（用户发令「立一个包 梳理出来我一个个判断」；MATERIAL 零状态写面）**：肉眼核对总清单落档——甲组 3 项（C-56 手册稿 4 要点/capability-intake 两源 license_unknown/E-03 SUS）+乙组 9 组（UI-710/709/707/706/P4 八态/P5+P6/H-01~H-08/E-01+E-02 22 条/C-55 成片），逐项给判什么/怎么看/裁决口令格式；全部现读真源；签字槽零代签、观感状态零写面（汇总投影）；回写=用户口令→Agent 按台账纪律执行。用户裁决批自动化线（v2b 第二票等）已移交另一 agent | 清单=block503-human-eye-review-checklist-2026-11-19.md（原 docs 文档已于 01d4d0327 清理删除；归档追溯见 Git 历史） | BLOCK-503 / MATERIAL |
| 🗃 | 2026-11-19 | **BLOCK-500-C56-MANUAL-DRAFT 交付（用户 A 组 #4 发令；DRAFT-FOR-REVIEW 零注册面）**：C-56 论文写作/修改保真 Skill 手册内容稿 v0.1 落档（十节：保真四保护/不编造红线/方法结果段锁定/F 类 6 检查带改写示例/claim 三栏对照无默认最终稿/provenance 与未覆盖/人机边界/执行流程/反模式）；评审要点 4 项文末待人眼；认可后另批注册面（resources/skills+manifest+skills:check 链）。零运行时改动/零依赖/观感零代签/不碰 G1+ | 稿=c56-paper-writing-manual-draft-2026-11-19.md（原 docs 文档已于 01d4d0327 清理删除；归档追溯见 Git 历史） | BLOCK-500 / DRAFT-FOR-REVIEW |
| 🔵 | 2026-11-19 | **BLOCK-499-P405-FULL-CHAIN 启动登记（唯一串行槽位；用户 A 组 #3 发令）**：①特征引用解析（tolerances[].feature 收 feat: id/特征名；features[] 缓存优先+基元派生回落；kind=other 如实 feature_value_not_algebraic）；②尺寸链代数（links 支持跨节点 {nodeId,ref} 装配链；缺省 total=沿轴维度总量 box/cylinder、无映射 total_unavailable 如实拒绝；Σlinks vs total |偏差|≤1e-6=consistent）；③SVG data-gdt-chains 文本层；④manifest capabilities.dimensions/dimensionChains 诚实翻转（链齐且全一致才 true，无链对照维持 false 既有 pin 不破；gdt 恒 false=形位另案）。红线=零新依赖（occt-wasm=RULING-01 已批只读）/观感零代签/不碰 G1+；导入件特征链依赖 v2b 第二票（待续另批） | plan=docs/block499-p405-full-chain-plan.md | BLOCK-499 / ACTIVE |
| 🔵 | 2026-11-18 | **BLOCK-492-FULL-WORK-EXECUTION 落档（规划治理批 / reference·active，不占串行槽位；用户发令「全面核对…生成提示词交由其他 agent 全量执行」）**：盘点所有欠缺与待完善并按波次分组：W1 基础设施清偿（零产品代码）→W2 已裁决实现票（逐票发令、只备 HK-01 骨架不落地实现）→W3 候选池转正评审（pending_user_ruling 不启动实现）→人工区 W4 观感签字/W5 裁决与资产处置（统一殿后）。明确排除 G1+ 与观感代签；3D 蓝图 §10 裁决漂移如实登记。计划+提示词两份落档，§2 自包含可复制；六件套回写 + docs:check（仅 post-h9 既有红）+ commit/push | plan=block492-full-work-execution-plan.md；prompt=block492-full-work-execution-prompt.md（原 docs 文档已于 01d4d0327 清理删除；归档追溯见 Git 历史） | BLOCK-492 / REFERENCE（规划，逐波发令） |
| 🟡 | 2026-11-06 | **BLOCK-365 W1 接收在制批的处置注记**：用户授权接收会话起始在制批（22M+3 新测试；用户资产与临时目录、并发写入者 UI-696 批不在授权内）。首切片流程=逐文件审读→在制批自带测试+影响面测试→lint/types→model-surface 基线重打留因（993→1083，归因 system-prompt 用户优先级条款）→显式路径提交→P6 源绑定重算（观测数据原样保留）。授权范围为「提交这批既有工作」，不改变其中任何行为 | W1 主项随后：F-01/F-02/F-03/F-14/F-15/F-16 + SSE 收尾 |
| 🟡待环境 | 2026-10-20 | **本机 `bash` 解析到 WSL launcher（`C:\Users\Admin\AppData\Local\Microsoft\WindowsApps\bash.exe`）⇒ block67/block89 fs 测试整类误红**：`bash C:\...\x.sh` 被 WSL bash 读成 `C:UsersAdmin...`（反斜杠被吃），报 `No such file or directory`；与本批改动无关，**在 HEAD 同样复现**。规避=跑 `test:changed` / `closeout` 前把 Git Bash 前置：`$env:PATH="D:\Program Files\Git\bin;"+$env:PATH`（BLOCK-219 收口即用此法，Node 744 项 0 红）。根治=修正系统 PATH 顺序或测试改为显式 Git Bash 路径 ；**同一台机器的第二个坑**：`tar` 解析到 Windows bsdtar（不支持 `--force-local`），`capability-bundles` 等 5 项因此红——收口时 PATH 须同时前置 `D:\Program Files\Git\usr\bin`（GNU tar）与 `D:\Program Files\Git\bin`（bash，两处都要，缺一仍红） | 环境；不阻塞产品判据，但**会误伤任何一次 closeout**——修复前每次收口须前置 PATH 并在笔录里写明 |
| 🟡 | 2026-10-18 | **C-34（BLOCK-212 reopen）**：Claude 缓存断点方案成文——会话级固定工具集 + tools 末项断点 + ≥1024 才打点；验收需真实调用、风险=路由精度，**先决=G1+ 预算** | BLOCK-212 / reopen |
| 🟡建议 | 2026-10-01 | **BLOCK-128 实机验收抓真三条——①③已清偿（2026-10-05 BLOCK-141：①取消终态竞窗分类修复+③process_pid 核实 HTTP 链正常随①收敛），余②**：②**墙面板取消跨后端可达性未定**——Jobs Wall 取消钮 POST rApiBase（:53542 Electron 自spawn 后端），对 owner=:3001 的 job 15s 无效果；双后端脑裂家族（dev-infra §76 长期条款），durable flag 30s 慢路径被探针 fallback 掩蔽未能排除 | ②归属 dev 双后端结构性修复方向（dev-infra §76③ attach 机制），非产品缺陷；非阻塞（取消链本体 SIGTERM 击杀已实证） |
| 🟡延期 | 2026-08-03 | **G0-RS-P7 Honest Product Requalification。** 用户裁决发布级资格工作后移；Result Studio 保持 `implemented_unverified / experimental`，没有 canonical P7 PASS evidence | 重开前必须先解决 selection→enrichment 无 candidate/compare/lifecycle、existing Git consent UI、五条独立 task trace、双 Provider、packaged 六格与 literal OS reboot；历史 RS9、P4R/P6 开发态证据不得冒充资格 |
| 🟡待评估 | 2026-07-26 | **G0 `macos-arm64: qualified` 的视觉证据不成立。** `acceptance/g0-qualification/packaged-ui/` 5 张 PNG 只有 4 个唯一 sha256：`chat-summary-light-wide.png` 与 `restart-restored-light-wide.png` 逐字节相同（均为 `bb54acff…`），即「重启后恢复」证据是重启前截图的副本。`scripts/g0-qualification-visual.mjs:59-62` 只校验哈希格式/宽高/字节数，无唯一性断言；配套 `inspection.json` 为 811 字节九个人工布尔值，仓库内无任何写入者。该形态与 `core/shared-backend/result-studio-qualification.js:113-121` 判 RS9 non-qualifying 的理由（`inspection_booleans_are_human_assertions`）完全一致，但该理由未推及 G0 自身 | 仅登记事实。**不得**由 Agent 擅自变更 `core/shared-backend/g0/support-matrix.json` 的 `qualified` 状态或 `evidence-ledger.json` 的 `visual_state_convergence`——资格状态变更属用户决定。修补检查脚本（加 `distinctStates` 唯一性断言）会使当前 G0 门变红，需先获批。**2026-07-27 用户裁决：暂不发布，故本项降级为待评估、不阻塞开发。** 重开条件：任何对外发布、资格声明或 G0 重新资格之前必须先处理——发布时若仍以此证据支撑 `qualified`，即为不诚实声明 |
| 🟡建议 | 2026-07-17 | `capability-provisioning.js` 的下载实现与 plugin-manager 各自维护 | host 白名单已经修复；共享下载 helper 只在改动该能力时评估，不阻塞 RH0 |
| 🟡延期 | 2026-08-10 | **Windows 代码签名缺失（任务 #55）**：`electron-builder.yml` 仅 macOS 配置 afterSign，Windows 段无证书/签名配置；当前 Windows 安装包为未签名 NSIS（`dist/Petri Setup 0.0.1-rc.7.exe`）。未签名包在 Windows SmartScreen/Defender 下会触发未知发布者警告，属发布门禁缺口，非功能缺陷 | 阻塞于**代码签名证书**：需发布负责人提供 EV/标准代码签名证书并配置 `electron-builder.yml` win 段 afterSign/证书路径。证书到位前不得伪造 `release-contract.json` 的 windows-x64.supported 翻转——当前 `supported` 仍诚实保持 false（reason 已写明"制品存在且通过验证，仅缺签名/公证"）。用户裁决：标记 deferred，待证书到位再闭环 |
| 🟡延期 | 2026-08-10 | **i18n 资源抽离未做（任务 #91）**：全仓无 react-i18next/i18n 框架，用户可见字符串散落于组件（grep 命中多为 `Intl.`/locale 巧合，非 i18n 体系）。抽离需引入 i18n 框架、建立语言资源文件、改造所有文案调用点，属较大前端架构决策 | 阻塞于**产品/架构决策**：是否国际化、支持哪些语言、采用 react-i18next 还是自研轻量方案。决策前不强行抽离（避免半吊子框架增加维护成本）。用户裁决：标记 deferred，待产品明确国际化范围后再立项 |


> **本区段纪律（2026-09-13 清理确立）**：只保留**尚未处置**的条目：🔴 阻塞 / 🟢 建议 / 🟡 延期或待评估。
> 已收口条目（✅）**一律移入「最近处理记录」**，不得在本区段堆积——本次清理将 23 条已收口项迁出，
> 待处理项由 28 行降为 8 行（活跃项占比 100%）。新增 ✅ 项请直接追加到「最近处理记录」。
## 最近处理记录
| 记录 | 日期 | 票号 |
| 🏁 **FORMAT-RHYTHM-REMEDIATION-2026-12-19 收口**：用户发令「行 你设计一下 直接把所有待做的任务一次性推完 中间不要暂停」→ 十切片串行全收口：S-01 取消跟踪 `server/petri.db` + `AGENTS.md` 目录图/pin 流程归位（`d87565a81`）→ S-02 `gate:tracked-consistency` 扩面 + CI 门 15→26 + 差集守护（`90f675825`）→ S-03 棘轮 silent-catch 279→60 / console 269→139 / lint warnings 1447·396·528→1299·235·327（`6374e6ff2`）→ S-04 checkJs 根模块 2→9、305 文件 1663 处冻结（`cafa68b6b`）→ S-05 `gate:dep-parity` 入 closeout 与 CI + typescript ^5.9.3 对齐 + knip schema 6 + lock 戳（`dfd15b41f`；root react 评估结论保留 `3e9953e21`）→ S-06 compact 非 ✅ 终态行分诊 + `--dry-run` + backlog 65 行队列归位、台账 82KB→47KB（`29cc35668`）→ S-07 `COLLABORATION.md` 与现读一致 + 文件命名棘轮（`20893c8bb`）→ S-08 验证链零写盘 + 读数生成器 hermetic + 证据资产化 EAR 44.8%（`728b011eb`）→ S-09 审查提示词入库 + 状态映射模块归位补单测（`b45a9312a`）→ S-10 收口。门禁总账：HK 契约 26/26（`test/repo-format-rhythm.test.mjs`）+ 映射契约 2/2；closeout 全链 PASS（首跑 37/37 全量执行；收口终跑 34 PASS + 3 域跳过〔arch-cycles / quality:arch / knip，锚点命中，不算 PASS〕+ 报告 7/7）；定向 49 项 0 红；终跑首步 `audit:compact` 归档链 1 行 + 记录 1 行（搬移不改写，随收口提交）；lint 0 errors；零新依赖；零产品行为与 UI 变化（UI 台账零触碰）。范围守住：非范围八条零触碰；`docs:reconcile` 零候选。遗留候选（均需 owner 裁决，不占槽）：`server/petri.db` 历史空库对象清理（涉 force-push）/ Windows CI 腿与 `test:changed` 入 CI（归 W3-NODE-DEBT）/ `COLLABORATION.md` 分支策略回退与否 / K-26 EAR 上限 45% 与「分子只增」语义冲突 / petri-copilot-ui 仓自带 React 类型依赖 / 台账 5 条历史行引用未登记文档（BLOCK-505/503/500/496/492，只提示不动）。红旗归属：`gh` 未登录，CI 结论未核对（如实登记，非本包失败）。证据=`acceptance/format-rhythm-remediation-2026-12-19/`（REPORT.md）。G0 永久 maintained · G1 进行中（六序按令推进）。 | 2026-12-20 | FORMAT-RHYTHM-REMEDIATION-2026-12-19 / COMPLETED |
| 🏁 **LIBS-SHARED-LAYER-2026-12-18 收口**：Petri 自有共享库归位 `libs/`——`libs/libcore`（22 JS + barrel）+ `libs/shared-pack-assets` + `libs/shared-telemetry`（原 host/shared-packages 迁入）；host/server 只留 domain/governance/compat 后端子域；resolveLibs/LIBS_DIR/LIBS_ROOT 路径解析重建；electron-builder/afterPack/knip/eslint/drills/impact-map 同步；console/silent-catch/platform-freeze 扫描根纳入 libs、arch-bridge 37→27、code-size 重打；HK-01 test/libs-shared-layer.test.mjs 7/7 + 定向 151/151 + test:changed 2459（pass 2453/fail 0/skip 6）+ closeout PASS（报告级 quality:perf/ear 既有红）；既有红未代修；证据=`acceptance/libs-shared-layer-2026-12-18/`。 | 2026-12-18 | LIBS-SHARED-LAYER-2026-12-18 / COMPLETED |
| 🏁 **SHARED-BACKEND-REMOVE-2026-12-18 收口**：彻底移除 shared-backend 层与 libs/——core 22 JS + barrel 迁 host/server/libcore，domain/governance/compat 实体子域；删 libs/shared-backend、host/shared-backend、libs/packages 与 libs/；vendor 原位，7 处 libs/packages require 改回 vendor；全量代码引用改 host/server；electron-builder/afterPack/knip/eslint/impact-map 与基线迁移；HK-01 test/shared-backend-remove.test.mjs；HK-01 6/6、定向 165/165、test:changed 2670 pass 2663 fail 0、closeout 35/35 PASS（报告级 perf/ear 既有红）；证据=`acceptance/shared-backend-remove-2026-12-18/`。 | 2026-12-18 | SHARED-BACKEND-REMOVE-2026-12-18 / COMPLETED |
| 🏁 **SHARED-BACKEND-DECOMPOSE-2026-12-18 收口**：shared-backend 拆散归位（按实测依赖图纵向归位，否决横切多子库）——libs/shared-backend 只剩 core 22 JS + 3 根文件 + 3 条回指软链；host/server/domain 114 / governance 33 / compat 14 实体子域 + host/server/libcore → core；删 2 个零引用治理 JS（JSON 保留）；内部 168 模块零断链、外部 609 处旧路径零改动；基线迁移 size/console/silent-catch/knip/post-k7/impact-map；HK-01 6/6、定向 33/33、新基线红复验 23/23；test:changed 3562（pass 3544 / fail 6 既有红）、closeout 首个失败门禁 test:changed（同 6 条既有红），--skip=tests 复跑其余 30 项门禁全绿（报告级 quality:perf/quality:ear 既有红）；证据=`acceptance/shared-backend-decompose-2026-12-18/`。 | 2026-12-18 | SHARED-BACKEND-DECOMPOSE-2026-12-18 / COMPLETED |
| 🏁 **HOST-SDK-H5 收口（最后一步）**：5+1 host 包 API 1.0 冻结（版本 `1.0.0`、兼容矩阵 `^1.0.0` current、`host-sdk.v1.freeze.json` 冻结记录、README/CHANGELOG）；Petri 纯宿主迁移（service 直连 `@petri/host-protocol` 公共入口、删除旧 `client.js` shim、approval 去内部依赖）；project skills/文档归属盘点（Petri 宿主专用/迁去内核仓/共享）与过期状态清理；两宿主共用 host 契约断言；HK 4/4、定向回归 92/92、边界 75/41/34 0 违规、closeout 29/29、冻结 schema 未改、0 新依赖、未发布/未建仓。证据=`acceptance/host-sdk-h5-2026-12-15/`。 | 2026-12-15 | HOST-SDK-H5 / COMPLETED |
| 🏁 **HOST-SDK-H4 收口**：抽取 `@petri/host-sdk` `0.1.0-preview.0`（装配 host-protocol/host-tools/host-policy/host-runtime/host-run-state + start/close + 兼容矩阵/API RC 契约）；第二宿主最小 Web/HTTP + Fetch/SSE 独立 UI + node:sqlite（仅 host-* 公共入口）真实 protocol v1 loopback smoke（握手/工具/审批/重连/取消/resume/410/备份/审计/UI）；host-sdk 边界 75/41/34 0 违规；HK 4/4、定向回归 63/63、closeout 29/29、冻结 schema 未改、0 新依赖、未发布。证据=`acceptance/host-sdk-h4-2026-12-15/`。 | 2026-12-15 | HOST-SDK-H4 / COMPLETED |
| 🏁 **HOST-SDK-H3 收口**：抽取 `@petri/host-runtime` `0.1.0-preview.0`（CJS + `.d.ts`，driver 注入 SQLite；迁移器/备份恢复 + runs/toolJobs/localEvents/approvals/idempotency/artifacts/audit 存储，剥离 better-sqlite3/Electron/petri-server/`PETRI_*`）；host-sdk 边界 75/41/30 0 违规；HK 7/7、定向回归 59/59、closeout 29/29、冻结 schema 未改、0 新依赖、未发布。证据=`acceptance/host-sdk-h3-2026-12-15/`。 | 2026-12-15 | HOST-SDK-H3 / COMPLETED |
| 🏁 **HOST-SDK-H2 收口**：抽取 `@petri/host-policy` + `@petri/host-tools` `0.1.0-preview.0`（CJS + `.d.ts`，规则引擎/审批/执行准入 + manifest/registry/通用 workspace 工具包/dispatcher，剥离 projects DB/G0/Express/`PETRI_*`）；Petri `host-policy/approval/host-tools` 薄适配层；host-sdk 边界 75/41/19 0 违规；HK 6/6、定向回归 52/52、closeout 29/29、冻结 schema 未改、0 新依赖、未发布。证据=`acceptance/host-sdk-h2-2026-12-15/`。 | 2026-12-15 | HOST-SDK-H2 / COMPLETED |
| 🏁 **HOST-SDK-H1 收口**：抽取 `@petri/host-protocol` + `@petri/host-run-state` `0.1.0-preview.0`（CJS + `.d.ts`，不依赖 kernel 运行时/UI）；protocol v1 wire core 收敛 `kernel-sdk-ts/protocol.js`；Petri `kernel-protocol/client.js` 薄 shim；host-sdk 边界 75/41/5 0 违规；HK 7/7、定向回归 46/46、冻结 schema 未改、0 新依赖、未发布。证据=`acceptance/host-sdk-h1-2026-12-15/`。 | 2026-12-15 | HOST-SDK-H1 / COMPLETED |
| 🏁 **PETRI-SERVER-KERNEL-TOOLS-POLICY 收口**：capability/risk 单源 + 开放 workspace_write（write/R2）；host-policy 最终门 + 持久化本地审批（指纹/幂等/一次性消费/超时/取消/防篡改/重启历史）+ `/api/kernel-protocol/approvals`；云端 release f0fab04eb 与备份/回滚；真实 DeepSeek 云端通过/拒绝/权限拒绝/取消/超时/重启恢复/泄漏审计 + 本地回归 16/16 全过。证据=`acceptance/petri-server-kernel-tools-policy-2026-12-15/`。 | 2026-12-15 | PETRI-SERVER-KERNEL-TOOLS-POLICY / COMPLETED |
| --- | --- | --- | --- |
## 广播规则

- 🔴：阻塞当前验收，主 Agent 必须优先处理。
- 🟢：已有独立提交且可安全合并，主 Agent 必须先核对。
- 🟡：建议或待评估，不阻塞当前工作。
- 🔵：当前唯一进行中阶段。
- ✅ 完成事项只在“最近处理记录”保留一个紧凑条目；详细证据进入 canonical 计划、Acceptance 或归档。
- 不在本文件保存凭据、用户数据、绝对结果路径或隐藏推理过程。

- **滚动精简（自动化 v2 · BLOCK-170 用户裁决「需要有个更稳定且优秀的设计 靠手动来优化 AUDIT-LOG 是不合理的」；v1 基座 2026-09-20「仅保留必要的内容」）**：`npm run audit:compact` 幂等全量自稳——「最后更新」链只留最近 8 条（淘汰行原文入 `archive/checkpoints/audit-log-through-<日期>.md`）+ 处理记录表只留最新 10 条（淘汰行入 `audit-log-compact-<运行日>.md`）+「当前待处理项」只留未决行（🔴/🟢/🟡 永不剪）：终态行超 1 天分诊归档——✅/🏁 完成行（W4-01），以及自述完成、或引用的 plan/prompt 文档在 DOC-REGISTRY 已 completed/superseded/archived 的非未决行（2026-12-20 FORMAT-RHYTHM-REMEDIATION S-06 扩面）；引用了未登记文档的行只在 compact 输出里提示、不动——+ 广播规则全量保留；**搬移不改写**（台账原文永不被工具截断/改写，超长行的收敛责任在写入方，docs:check 出建议级提示）。接线=`closeout` 首步自动执行，无需记得手动跑；`docs:check` 对本台 >50KB 出建议级提示、>120KB（单读工具安全阈）硬红（AUDIT_LOG_OVERSIZE）。归档剪行后必须跑 `npm run docs:check`：凡 registry `entrypoint` 指向本台的 canonical 文档，其直链必须常驻头部「入口直链」行，不得只随旧记录进归档。
- **行写入纪律**：处理记录每行 ≤ 3 行（约 600 字符）：一句话结论 + 用户裁决原话/关键数字 + canonical 文档指针；阶段切片与长篇证据进工作包 plan/closeout 文档；「最后更新」行只描述最近一次更新，旧累积随归档走，不在行尾追加历史条目。


> A-L2 门禁归属补充：impact-map 19 红由集成线 `scripts/console-ratchet.mjs` 未登记 classifiesScripts 规则连带（本包 HK-01 5/5 绿、types/lint/docs/ui 全绿、code-size 本包清），如实归属不代修他线规则。
