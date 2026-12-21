# PHASE2-UI-DEBT 收口报告（Phase 2 · UI 债 6 条清零）

- 触发：用户 2026-12-21「行 按照你的建议来 逐个推完」（`CLOSING-PLAN-2026-12-21` Phase 2）
- 性质：轻量包（plan=CLOSING-PLAN §3 Phase 2）· 实机判据（CDP 9223 离屏）+ 判据审定 · 零新依赖 · 零代签

## 复核发现（防假未决）

- UI-513：L6-2（`e2883038e`）已在 ThemeProvider 渲染 `prefs-sync-failed-banner`（role=status）→ 差实机取证，非未交付。
- UI-534：`McpPolicyEditor`（UI-547 / BLOCK-243）已接线 `McpShelfPane`，组件测试覆盖 → 差状态归位 + 实机空态。
- UI-725：代码已合入 main（`fef1a07d3` / `236f4b34d`），worktree 已不在 → 差观感预审。
- UI-723 / UI-719：代码完成，差实机判据。
- UI-521：非可见 UI 面，差台账归位。

## 改动

1. UI-521：判据审定 verified（非可见 UI 面移出实机腿验收域；`prefCache.drift.test.ts` 6/6 即证据）。
2. UI-723：实机判据——首屏资源 250 项 `heavy=[]`（不含 three / Model3DScene / OrchestrationGraph / xyflow）+ 首屏渲染可用。
3. UI-719：实机判据——520/768/960/1200 四档 `overflow=0px` 全 PASS（页面可用）。
4. UI-725：偏好预审闭环——标准原话=审美通则 + 用户「水印简约朴素美不干扰内容专业质感」；判据：外观分区背景水印三态 + 内置图样六选一 + 透明度在场、无溢出、截图人眼复核水印淡雅不干扰内容 → verified。
5. UI-513：实机判据——CDP 拦截 `*user/prefs*` 触发失败 → 横幅 role=status「服务端同步失败（本端已生效）」出现；解除拦截还原字号 → 横幅清除。
6. UI-534：判据审定——治理控件已交付（McpPolicyEditor 接线 + McpShelfPane.test.tsx 覆盖）+ 实机货架空态可达；带 server 的 policy 控件因当前无配置 MCP 服务实机腿不可达如实登记。
7. 新增 flow `.agents/skills/petri-dev-infra/dev-verify/flows/ui-debt-live.cjs`（11 断言）；`npm run ui:audit:triage` 重算：verified 530 / closed 19 / **债 0**。

## 验证

- flow `ui-debt-live`：11/11 allPass（证据 `ui-debt-live-darwin.json` + 4 张 webp 截图）。
- `ui:audit:check` PASS；HK-01 `test/ui-debt-clearance.test.mjs`；closeout 见 `closeout.txt.gz`。
- 证据：`acceptance/ui-debt-clearance-2026-12-21/`。

G0 永久 maintained · G1 进行中（六序按令推进）。
