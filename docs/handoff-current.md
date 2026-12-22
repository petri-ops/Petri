# 当前交接（自动生成）

> 本文件由 `scripts/handoff-auto.mjs` 在每次 `npm run closeout` 末尾自动生成（勿手改）；深度说明见 [`handoff-2026-12-22.md`](./handoff-2026-12-22.md)。
> 生成时间：2026-12-22 · HEAD：`02eb47cc1` · 分支：`main` · 工作树：有 18 个未提交改动（closeout 后提交）

## 最近完成（来自 AUDIT-LOG）
- **2026-12-22 · HANDOFF-AUTO-2026-12-22** — HANDOFF-AUTO-2026-12-22 收口（收口自动交接）：scripts/handoff-auto.mjs 挂 npm run closeout 末尾自动重写 docs/handoff-current.md（最近完成/活跃计划未完成项/最近提交；幂等）；skill/checklist 补 handoff:auto；HK-01 5/5 + clo…
- **2026-12-22 · HANDOFF-2026-12-22** — HANDOFF-2026-12-22 交接文档落档：docs/handoff-2026-12-22.md（registry active + README 入口）；覆盖现状、wave-2 剩余 17 文件分类、每批收口流程、命令/踩坑、最小启动提示词。
- **2026-12-22 · LARGE-FILE-OPT-W2A-2026-12-22** — LARGE-FILE-OPT W2A 续波（wave-2a · 2/19）：svg-ops.js 800→461（+svg-parse 383）；methods-export.js 730→71（+pack/methods-export-report 681）；台账 13 拆分 / 17 余 wave-2；HK-01 5/5 + 定向 47/47 + cl…
- **2026-12-22 · ROOT-LAYOUT-2026-12-22** — ROOT-LAYOUT-2026-12-22 收口（根目录归类 P0+P1）：P0 根 model3d/→resources/model3d/samples/、根 data/decision-config.json 归档移除（dev 默认落 .petri-dev-user-data/data）；P1 icons/→build/icons/ 并同步全部引用；…
- **2026-12-22 · LARGE-FILE-OPT-2026-12-22** — LARGE-FILE-OPT-2026-12-22 收口（大文件拆分 wave-1）：全量 128 个 >500 行盘点；11 个 >700 行文件拆到 <700（新增 22 模块最大 521）；19 wave-2 / 23 CSS 保留 / 75 观察；HK-01 5/5 + 前端 106/106 + checkjs 1650/1663 + code-s…
- **2026-12-22 · CODE-VOLUME-PHASE2-2026-12-22** — CODE-VOLUME-PHASE2-2026-12-22 收口（历史资产清理 9 文件 · 轻量包）：owner 选 C → 先归档（tar.gz 41,008 B + manifest 9 条 sha256/git blob/恢复命令，基线 12cf2ab39）→ 删除 9 个非活跃文件（3,347 行）；impact-map 同步 3 规则 + 新增…
- **2026-12-21 · VENDOR-LAYOUT-2026-12-21** — VENDOR-LAYOUT-2026-12-21 收口（host/packages → vendor/）：owner 2026-12-21 裁决按 vendor 处理（7 包真实依赖以后逐个核对再拆解）→ vendor/ 19 包级符号链接 + README + VENDORED.lock.json；7 pin packagesDir→vendor；436…
- **2026-12-21 · CLOSING-PLAN-P3** — CLOSING-PLAN Phase 3 余项处置确认（owner 按建议）：B2 维持观察 / 视觉逐屏改版 先给方向否则不做 / 设置 B1b 暂不立项 / BIO-7·PL-7 维持候选池；living plan 两行 + CLOSING-PLAN P3-2/3/5/6 状态归位；零代码改动。

## 活跃计划与未完成项（来自 DOC-REGISTRY active 计划）
### [HANDOFF-2026-12-22](./handoff-2026-12-22.md)
- 1256 · server/agent-tools/learning.js · tool_run_tool / _executeRunTool 与 suggest/review 工具分组（共享 helper 先外迁避免环）
- 977 · frontend/src/components/workspace-panels/LeftPanel.tsx · 子组件拆 LeftPanelParts.tsx（类型先外迁，避免环）
- 922 · frontend/src/components/work-surface/Model3DSurface.tsx · storage helpers + 子组件
- 880 · server/helpers/knowledge-space.js · chunk/embed/search 段外迁（注意 db/sqlite 依赖注入）
- 747 · frontend/src/components/svg-editor/SvgEditorCanvas.tsx · 渲染/事件 hook
- 742 · server/packs/result/result-selection-tools.js · selection 工具 helper 分组
- 727 · frontend/src/pages/project-workspace/WorkspaceFilePreview.tsx · 预览子组件
- 721 · server/domain/result-contracts.js · 契约常量/校验函数
- 713 · server/helpers/agent/agent-loop-control.js · 控制 helper
- 703 · server/agent-tools/registry.js · 工具注册/契约分组
- 701 · server/domain/artifact-profiles.js · profile 常量/校验
- frontend/src/components/svg-editor/SvgEditorViewer.tsx 1727（helper 段 + SelectedSummary + 主组件 JSX 分区）

### [REMAINING-WORK-PLAN-2026-11-23](./remaining-work-plan-2026-11-23.md)
- BLOCK-520 OB-001/004/007 → OB-002/003/005 → OB-008/009 · P0 让失败可见 → P1 链路可追/状态可量 → P2 控制闭环；逐波发令、单工作包串行，第 9 项外部监督器 C 已落 + A-会话级 L2 已落（2026-11-25）、L3 永久不做 · P0 S~M / P1 M / P2 M+待裁 · docs/block520-harness-observability-plan.md（含 §1 核码纠偏）；acceptance/harness-observability/U-EXTERNAL-SUPERVISOR.md（pending_user_ruling）
- 通用 Agent 内核 SDK 边界化（AGENT-KERNEL-SDK） · UPG 全部收口后（用户 2026-12-15 裁决「UPG 全部完成之后再做比较好，可以先立项，排上队」；UPG-P0-01…UPG-P2-04 未全部收口前不开工） · L（S0 边界测绘 S → S1 仓内抽包 core/packages/kernel + Petri 第一宿主 M/L → S2 第二宿主 demo M → S3 对外 SDK 另行裁决） · docs/agent-kernel-sdk-plan-2026-12-15.md（registry AGENT-KERNEL-SDK-PLAN-2026-12-15，planned）
- C-50 跨机 7×24 中心调度 · 场景裁决（共享工作区/常驻节点/Web 入口）+ 先答「中心权限边界到哪、本地主权从哪开始」，才立项 BLOCK · L · backlog:303
- D-04 i18n 资源抽离 · 是否国际化/哪些语言/react-i18next 还是自研 · L · AUDIT-LOG:190 / backlog:351
- C-26/C-27 judge 读数 · 是否批一次真实 Provider 预算做成对实验 · M · backlog:364-365
- C-50 跨机调度 · 不做（维持候选登记） · 本地主权是产品魂，中心权限边界未裁决前开工必然越权，且无团队/常驻节点场景输入无法定范围。
- C-56 英文另批 · 维持未裁决（本批只按通用保内核出建议、F 类 N/A） · 英文 F 类判据是中文现象的外推，需先定判据再谈覆盖，不先造标准。
- D-04 i18n · 不做 · 当前 G0 无多语言用户场景，引入框架属产品级新依赖，需明确语种与维护边界。
- G0 qualified 视觉证据 · 批准补 distinctStates 唯一性断言（接受 G0 门先红） · 5 张 PNG 仅 4 唯一态属事实缺口，补断言是诚实修复；先红比假绿更符证据自证。
- C-32 env='1' · 按独立 M 包在漂移门就绪后做 → 执行纠正（2026-11-24）：不立项 · 核码发现已由 BLOCK-211 清偿（8a0731672，2026-10-18，真相表 12/12 绿）；原建议基于未核码的过期台账。
- UI-706/707/709/710 · 以台账标题 verified 为准翻正 BLOCK 登记行（仅口径同步、不翻任何 pending_human_eye） · 证据已在库且台账已 verified，登记行滞后属机械漂移；观感签字项一律不动。
- C-26/C-27 judge 预算 · 不批（维持 deferred） · G0 纪律下真实 Provider 预算属外部成本，无明确收益判据前不花。

### [CLOSING-PLAN-2026-12-21](./remaining-work-closing-plan-2026-12-21.md)
- 真正需要动手的欠账集中在 4 个阶段：Phase 0 止血（2 个轻量包）→ Phase 1 台账与门禁硬化（1 个多切片包 + 4 个裁决点）→ Phase 2 UI 债 6 条（其中 1 条只差台账归位）→ Phase 3 产品/能力候选（逐项发令）。
- 按裁决不做 / 等外部条件的项单列 Phase 4，不排期、不催。
- 建议执行序：Phase 0 → 1 → 2 → 3，逐阶段一个串行包，每阶段收口后再发下一阶段口令。
- P0-1 · D-CLASS-MECHANICAL-REALIGN-2026-12-20（active 轻量包） · 复核：仅立项 e7794162f；docs/pending-work-backlog.md:319 仍写「票保持 open」；remaining-work-plan §D:87 未归位；HK-01 与 acceptance 目录未建 → 真未做 · 文档对账 · S · Agent（已发令，active） · 直接收口：backlog C-47 行、§D 四项、§A2/§B 滞后词、HK-01、acceptance、提交
- P0-2 · CI 红 gate:repo-isolation · 复核（gh run list 现读）：origin/main run 50565086021 仍 failure：host-sdk 快照缺失 docs/orch-2-swarm-adr-2026-12-15.md。根因：S-02 把 10 门接入 CI 后首次在 provision 环境执行；CI 只解压各仓 packages/，host-sdk 的 docs/ 不在包内；scripts/repo-isolation-gate.mjs:153 对 host-sdk 侧文件硬要求存在，只有 kernel 侧（:165）有 CI 不可比分支 · 门禁回归（真红） · S · Agent（需发令） · 修门禁：CI 供给态下 host-sdk 的 docs/ 快照文件走不可比（与 kernel 同语义），补 HK-01 回归；备选 provision 带 docs（改 action + 重传镜像，重）
- P1-4 · verify:clean 未跑 + Windows 未验 · 复核：TS-LINT-DEBT 仅跑了本地 lint + closeout；无 verify:clean 重跑证据；ci.yml 无 Windows leg · 验证缺口 · S–M · Agent / owner · Phase 1 收口时跑一次 verify:clean；Windows 腿按 P1-5b 裁决
- P1-5a · server/petri.db 历史空库对象 · 复核：d87565a81 已取消跟踪（git ls-files = 0），但历史对象仍在 Git 历史中 · 裁决 · S · owner · 裁决（2026-12-21 用户「按照你的建议来」）：维持不清理（已入库历史不动）
- P1-5b · Windows CI 腿 + test:changed 入 CI · 复核：ci.yml 注释明写「Windows CI 腿待与 W3 假红治理同批补」「test:changed 仍待 W3 清存量红后接入」；W3 已清，条件已具备 · 裁决 · M · owner · 裁决（2026-12-21）：先不做，维持登记（CI 成本与 provision 的 Windows 路径未验证）
- P1-5c · 分支策略与保护规则 · 复核（gh api .../branches/main/protection）：经典保护规则存在，必需检查 stability；直推账号可绕过；COLLABORATION.md 已注明「规则在而无强制」 · 裁决 · S · owner · 裁决（2026-12-21）：维持现状并注明（COLLABORATION.md 已注明「规则在而无强制」）
- P1-5d · K-26 EAR 上限冲突 · 复核：scripts/lib/post-h9-k5-perf-matrix.mjs:150,153 钉 frozenRatio 40–45 与 targetPct===45；当前 manifest earPct=44.9%，再资产化即越界判红 · 裁决 · S · owner · 裁决（2026-12-21）：上限 45→100（只保物理边界；下限 40 / 阈值 40 / 45% 目标 / 真棘轮不变）；已改 post-h9-k5-perf-matrix.mjs + 测试
- P2-4 · UI-513 跨端偏好同步失败可见化 · 复核：prefsSync 状态与 ThemeProvider 单测 4/4 已有；差设置面消费（失败提示） · UI 功能 · M · Agent · 补设置面消费 + 实机
- P2-5 · UI-534 MCP 服务货架治理状态 · 复核：契约/数据面完成（policy 摘要 9/9）；差货架 UI 控件（信任/阻断操作入口） · UI 功能 · M · Agent · 补控件 + 实机

其他 active 文档（无自动提取项，按需阅读）：`docs/g0-living-foundation-plan.md`、`docs/next-steps-roadmap.md`

## 最近提交
- 02eb47cc1 DOC: HANDOFF-2026-12-22 — 交接文档落档（自包含续接 / wave-2 剩余 17 文件）
- 5bdfda87a REFACTOR: LARGE-FILE-OPT W2A — 大文件拆分 wave-2a（svg-ops / methods-export 2/19）
- e22669741 CHORE: ROOT-LAYOUT-2026-12-22 — 根目录架构归类 P0+P1（model3d/data 清理 + icons→build/icons）
- 356ee3ad5 REFACTOR: LARGE-FILE-OPT-2026-12-22 — 大文件拆分 wave-1（11 文件拆到 <700 行 · 全量 128 文件台账）
