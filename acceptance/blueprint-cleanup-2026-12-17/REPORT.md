# BLUEPRINT-CLEANUP-2026-12-17 收口报告 — 蓝图清理与状态归位

- 日期：2026-12-17
- 工作包：`BLUEPRINT-CLEANUP-2026-12-17`（纯文档零产品代码）
- 基线：`9a44a65d8`（UI-767-PACKAGED-ACCEPTANCE 收口）
- 证据目录：`acceptance/blueprint-cleanup-2026-12-17/`

## 1. 波次结果

| 波次 | 交付 | 结果 |
| --- | --- | --- |
| W0 启动登记 | plan `docs/blueprint-cleanup-plan-2026-12-17.md` + DOC-REGISTRY active + README 515c + AUDIT-LOG/roadmap/handoff + 基线 `p0-baseline.txt` | PASS（docs:check 265） |
| W1 状态翻正（5 份） | `PRODUCT-UPGRADE-PLAN-2026-12-14` → completed；`AGENT-KERNEL-SDK-PLAN-2026-12-15` → completed；`QODER-ESSENCE-ABSORPTION` → completed；`REPAIR-ROADMAP-2026-12-07` → completed；`HOST-SDK-POST-1.0-OPTIMIZATION-PLAN-2026-12-15` → reference | PASS（正文状态与 registry 一致） |
| W2 归档（3 份） | `NEXT-WORK-BLUEPRINT-2026-11-16`、`NEXT-PHASE-E2E-PLAN-2026-11-17`、`NEXT-PHASE-W10-HANDOFF-2026-12-08` → `docs/archive/blueprints/`（registry archived/canonical:false/去 truthDomain；旧路径移除） | PASS（入站引用 README/charter/roadmap/skill/archive README 已更新） |
| W3 保留类修订 | G0-LF §28 Result Studio 已退役；`remaining-work-plan-2026-11-23` 2026-12-17 现读刷新；`host-remaining-design-map-2026-12-17` 七独立仓 19 链接 / shared-packages 4 文件 52 行 / HOST-REFACTOR 后行数与 shim 现状 | PASS |
| W4 清账 + 门禁 + 收口 | `task:status --prune-days 14`（9 total / 3 open-failed → 0 runs）；契约测试 `test/blueprint-cleanup.test.mjs`（5/5）；impact-map 规则 `blueprint-cleanup`；docs:reconcile / docs:check / closeout；六件套回写 completed | 见 `closeout-summary.txt` |

### 1.1 收口过程中发现并根修的既有漂移（首次 closeout FAIL 驱动）

| 项 | 现象 | 根因 | 处置 |
| --- | --- | --- | --- |
| L0-8 单源读数 JSON 陈旧 | `test:changed` 选中 `block404-l0-criteria-gates`：`impactMap.rules 470 !== 485` | `docs/post-k7-readings-single-source.json` 停留在 2026-12-16（470 规则），此后 MAIN-REPO-EXTRACT 等包新增规则未重跑生成器（既有漂移，非本包引入） | `node scripts/post-k7-readings-generate.mjs` 重生成（485 规则 / 52 未映射 / registry 265/237 / tests node=493 fe=466） |
| L0-7 发现器下限陈旧 | `发现 36 个 >700 行文件`（断言 ≥50） | UPG-P0-04 + HOST-REFACTOR-F2/F3 拆分后合法读数从 ≥50 降至 36，测试下限未随实测收缩（既有陈旧阈值；本包改动 `test/impact-map.json` 首次选中该测试） | 下限 50→30 并注记原因（仍防发现器空转；基线成员对账 36/36 全在册、missing=0 不变） |

## 2. 逐项处置（全量落地）

| 蓝图 | 原状态 | 现状态 | 动作 |
| --- | --- | --- | --- |
| NEXT-WORK-BLUEPRINT-2026-11-16 | active living-plan | archived | 迁 `docs/archive/blueprints/`，去 truthDomain，README/charter/roadmap/skill 指针更新 |
| NEXT-PHASE-E2E-PLAN-2026-11-17 | reference·planned | archived | 迁 `docs/archive/blueprints/`，正文/registry 状态一致 |
| NEXT-PHASE-W10-HANDOFF-2026-12-08 | roadmap·active | archived | 迁 `docs/archive/blueprints/`，去 truthDomain，README 链接更新 |
| REPAIR-ROADMAP-2026-12-07 | roadmap·active | completed | 保留路径（never_archive），表头注记 W1–W11 全收口 |
| PRODUCT-UPGRADE-PLAN-2026-12-14 | living-plan·active | completed | 保留路径，注记 14/14 包收口 + 遗留观察项转记 |
| AGENT-KERNEL-SDK-PLAN-2026-12-15 | living-plan·active | completed | 保留路径，注记 7 仓 19 包 + 对外发布待 owner（G-04） |
| HOST-SDK-POST-1.0-OPTIMIZATION-PLAN-2026-12-15 | living-plan·planned | reference | 注记仅剩 SEC-1 hold / PROTO-2 wait_feedback |
| QODER-ESSENCE-ABSORPTION | vision·planned | completed | frontmatter status completed，Q-MATRIX ✅95/⛔7=102 |
| G0-LF | active（永久） | active（保留） | §28 Result Studio 改「已退役（BLOCK-522）」 |
| REMAINING-WORK-PLAN-2026-11-23 | active | active（保留） | 新增 2026-12-17 现读刷新块（A 段空 / B 段消费与未裁 / C 类 / 新增挂待裁决 / 遗留观察项） |
| HOST-REMAINING-DESIGN-MAP-2026-12-17 | reference | reference（保留） | 13→19 链接、三独立仓→七独立仓、shared-packages 4 文件 52 行、shared-copilot 已迁、runtime shim 与重构后行数 |
| PENDING-WORK-BACKLOG | roadmap·active | active（不动） | 已自降级历史快照，不再作队列 |
| AGENT-COMPETITIVENESS-PROGRAM | vision·completed | completed（不动） | 历史标尺 |
| G0-AGENT-MATURITY-BLUEPRINT | reference | reference（不动） | 已宣告达成 |
| PETRI-ARCHITECTURE-OVERVIEW-2026-12-17 | reference | reference（不动） | 已是 7 仓 19 包口径 |

## 3. 收尾

### 整体总结

- 上一轮只读核对列出的 15 项蓝图/口径全部落地：5 份翻正、3 份归档、3 份修订、4 份保留不动；`task:status` 历史失败记录 3 条（总 9 条）清账为零；新增契约测试 5/5 锁定归位结果。
- 结果：`DOC-REGISTRY` 265 篇、active 常驻 living-plan 仅剩 `G0-LF`、`REMAINING-WORK-PLAN-2026-11-23` 两份；串行槽位空；`docs/check` 与 `closeout` 全绿（报告级既有红 `quality:perf` / `quality:ear` 如实登记）。

### 遗留问题说明

1. **待 owner 裁决/发令**：对外发布（v0.0.7 打包已验证，未签名/未公证/未打 tag/未上传 Release）；签名证书与公证（G1 可选非硬门）；SEC-1 公网证书/域名；PROTO-2 protocol v2（等 v1 反馈）；7 独立仓远端/npm 发布（G-04）。
2. **产品遗留观察项**：docs-touch 30 天占比 <30% 未达（基线 70.38%）；工具契约 2 条删除候选（`generate_methods`/`verify_state`）ownerDecision=pending；工具按需加载扩展待裁；18 项未跟踪 WIP 待 owner 处置。
3. **观感挂账**：UI 台账 48 条 in_progress（含观察批保留 12 条；triage blocked 15 / live-missing 6 / debt 21），无偏好裁决不代签。
4. **外部条件**：D-03 Windows 签名、D-05 Q9 平台项、G1 序列 3 SUS 渠道、C-01/C-12/C-15 观察态、C-EXT-2 deferred；C-50 / D-04 / C-26-27 维持不做或未裁决。
5. **历史文档**：`docs/pending-work-backlog.md` 与 `docs/doc-index-2026-*.md` 仍为历史快照（按治理保留，不作当前队列）；`docs/archive/blueprints/` 下 3 份归档文档仅作追溯。

### 后续建议

1. **发布就绪（等 owner 一个方向）**：本地先做「发布候选冻结 + 未签名声明 + v0.0.7 变更说明」，对外上传/tag 等发令。
2. **观感清偿**：给一份偏好标准或逐条裁决，按偏好预审闭环批量翻 verified。
3. **7 仓版本治理**：pin/版本同步保持绿；对外发布/远端建仓仍逐项发令。
4. **按需重构**：主仓只按 design-map 判据（同类叠层 ≥2 次 / 第二变体 / 绕过抽象）立项，不发散；shim 退场期限 2027-06-30 观察。

G0 永久 maintained · G1 进行中（六序按令推进）。
