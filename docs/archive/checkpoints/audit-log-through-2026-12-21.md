# 审计广播台历史归档 · through 2026-12-21

> 来源声明：本档由 scripts/audit-log-compact.mjs 自动剪切生成（BLOCK-170 自稳设计；
> 活跃台只留「最后更新」链最近 8 条，本档=被淘汰链行原文追加，搬移不改写）。
> 状态与完成语义以 canonical 文档（roadmap/plan/DOC-REGISTRY）为准，本档仅作广播历史追溯。

最后更新：2026-12-21（📋 **CLOSING-PLAN-2026-12-21 落档（剩余工作分阶段收尾计划 · advice-only · 不占串行槽位）**：用户发令「列个计划把所有未做的事情 系统性评估 分阶段整完」→ 全量未决盘点 + 评估 + 四阶段：Phase 0 止血（D-CLASS 收口 + CI gate:repo-isolation 修复 + 推送收尾）→ Phase 1 台账与门禁硬化（AUDIT-LOG 陈旧行 / backlog 11 行定性 / 5 条未登记文档 / verify:clean / 4 个裁决点 / root react 归属）→ Phase 2 UI 债 6 条 → Phase 3 产品候选（A1/B2/视觉逐屏改版/A5/设置 B-C/BIO-PL 池/旧裁决销号）→ Phase 4 按裁决不做/等外部条件不排期；条目真源仍为 remaining-work-plan / backlog / UI 台账 / DOC-REGISTRY / FORMAT-RHYTHM §6.3；零产品代码；逐阶段发令。G0 永久 maintained · G1 进行中（六序按令推进）。）

<!-- audit-log-compact.mjs 追加 @ 2026-12-22T03:02:51.106Z -->
最后更新：2026-12-21（✅ **D-CLASS-MECHANICAL-REALIGN-2026-12-20 收口（D 类机械归位 · 轻量包 · 串行槽位空出）**：用户发令「行 整完 下一步的内容」→ backlog C-47 行改记「修复已由 BLOCK-502 交付（2026-11-19，方向 A），票关闭」；C-56 行表头滞后词归位；living plan §D 四项标已归位 + 执行建议第 1 条销号；§A2/§B 滞后词只登记不改判；HK-01 `test/backlog-status-alignment.test.mjs` 5/5（红→绿）+ closeout 全绿；证据 `acceptance/d-class-mechanical-realign-2026-12-20/`；零产品代码。G0 永久 maintained · G1 进行中（六序按令推进）。）

<!-- audit-log-compact.mjs 追加 @ 2026-12-22T05:17:25.875Z -->
最后更新：2026-12-21（✅ **CI-FIX · gate:repo-isolation CI 供给态修复（轻量包 · Phase 0-B）**：origin/main run `50565086021` 红因 host-sdk 快照 `docs/orch-2-swarm-adr-2026-12-15.md` 不在 CI `packages/` tarball 内；`scripts/repo-isolation-gate.mjs` host-sdk 侧缺失文件补 CI 不可比分支（kernel 侧同语义；完整检出仍硬判缺失）；HK-01 `test/repo-isolation-ci-provision.test.mjs` 2/2（红→绿）+ closeout 全绿；证据 `acceptance/ci-repo-isolation-fix-2026-12-21/`；零产品代码、零新依赖。G0 永久 maintained · G1 进行中（六序按令推进）。）

<!-- audit-log-compact.mjs 追加 @ 2026-12-22T05:49:06.047Z -->
最后更新：2026-12-21（✅ **PHASE1-LEDGER-HARDENING-2026-12-21 收口（Phase 1 · 台账与门禁硬化 · 轻量多切片包）**：用户「行 按照你的建议来 逐个推完」→ 1-1 audit:compact 自动分诊 15 行 + BLOCK-496 归位；1-2 backlog 5 行 stale 搬入「2026-12-21 队列归位」+ 2c/2d/W2/7+ 复核状态；1-3 5 条删除文档引用改归档注记（advisory 0）；1-5a~c 裁决登记（petri.db 维持不清理 / Windows CI 腿先不做 / 分支策略维持并注明）；1-5d K-26 上限 45→100（下限 40/阈值 40/45% 目标/真棘轮不变）；1-5e copilot-ui 声明 @types/react（3c9a464 + pin 更新，gate PASS；host root 三件复测仍红 → 维持保留）；HK-01 4/4 + closeout 全绿；证据 `acceptance/phase1-ledger-hardening-2026-12-21/`。G0 永久 maintained · G1 进行中（六序按令推进）。）

<!-- audit-log-compact.mjs 追加 @ 2026-12-22T05:54:28.177Z -->
最后更新：2026-12-21（✅ **PHASE2-UI-DEBT 收口（Phase 2 · UI 债 6 条清零 · 轻量包）**：UI-521 判据审定（非可见 UI 面 drift 单测 6/6）；UI-723 首屏资源 heavy=[] 实机 PASS；UI-719 四档断点无溢出 PASS；UI-725 偏好预审闭环（水印三态+六图样+透明度，截图复核）翻 verified；UI-513 拦截 user/prefs 触发失败横幅 role=status + 恢复清条 PASS；UI-534 判据审定（McpPolicyEditor 已接线 + 实机空态，带 server 实机腿不可达如实登记）；flow `ui-debt-live` 11/11；`ui:audit:triage` verified 530/closed 19/**债 0**；证据 `acceptance/ui-debt-clearance-2026-12-21/`。G0 永久 maintained · G1 进行中（六序按令推进）。）

<!-- audit-log-compact.mjs 追加 @ 2026-12-22T06:06:58.482Z -->
最后更新：2026-12-21（✅ **PHASE3-A1-SILENT-CATCH 收口（Phase 3 · P3-1 A1 静默吞错扩面 · 轻量包）**：剩余 60 处裸 catch（18 文件：src/ipc、src/main、src/plugin、src/plugin-manager、src/preload、src/telemetry、libs/libcore/runtime-paths）逐处分级——A 类 fail-soft 补注释留因（零行为变化）；`test/silent-catch-baseline.json` 60→0；`gate:silent-catch` PASS（0 文件/0 处）；HK-01 `test/silent-catch-expansion.test.mjs` 3/3；证据 `acceptance/a1-silent-catch-expansion-2026-12-21/`。G0 永久 maintained · G1 进行中（六序按令推进）。）

<!-- audit-log-compact.mjs 追加 @ 2026-12-22T06:16:53.389Z -->
最后更新：2026-12-21（✅ **A5 外部监督器裁决落档（owner「选 C」· 轻量包）**：复核发现 C 形态已落主线（`server/helpers/runtime/external-supervisor.js`，队列4 `450483bc3`）+ A-会话级 L2 已落（2026-11-25 owner 裁决，`external-supervisor-controller.js` + `A-L2-EVIDENCE.md`）；L3 进程级 kill/restart 永久不做；U 材料翻 ruled；existing 监督器测试 15/15；零新代码（仅台账归位）。G0 永久 maintained · G1 进行中（六序按令推进）。）

<!-- audit-log-compact.mjs 追加 @ 2026-12-22T06:43:57.781Z -->
最后更新：2026-12-21（✅ **CLOSING-PLAN Phase 3 余项处置确认（owner 按建议）**：B2 间距 token 维持观察 / 视觉逐屏改版 先给方向再立项否则不做 / 设置 B1b 暂不立项维持登记 / BIO-7·PL-7 维持候选池等方向；Phase 3 全部处置完毕，无 active 待办；零代码改动。G0 永久 maintained · G1 进行中（六序按令推进）。）

<!-- audit-log-compact.mjs 追加 @ 2026-12-22T07:27:44.499Z -->
最后更新：2026-12-21（✅ **VENDOR-LAYOUT-2026-12-21 收口（外部 SDK 挂载点 host/packages → 根 vendor/ · 轻量包）**：owner 裁决「独立运行的包 暂时先按照 vendor处理；7 包真实依赖以后逐个核对再拆解」→ 19 包级符号链接直挂 `vendor/`（去 packages 层，深度 ../../../→../../）+ `vendor/README.md` + `vendor/VENDORED.lock.json`（7 仓 provenance/19 包/待核对拆解注记）；7 pin packagesDir→vendor；代码/配置/测试/CI/打包引用同步（~436 文件）；runtime-kit 独立仓 defaults 布局→vendor（ae7a5fc，pin+镜像 sha256 对账）；HK-01 `test/vendor-layout.test.mjs` 4/4（红→绿）+ closeout 全绿；证据 `acceptance/vendor-layout-2026-12-21/`。G0 永久 maintained · G1 进行中（六序按令推进）。）
