# CI 复核（provision 转绿核对） — CI-RECHECK-2026-12-18

- **工作包**：`CI-RECHECK-2026-12-18`（验证型工作包 · 单包串行 · 零产品代码）
- **用户发令**：2026-12-19「开始 CI-RECHECK」（承接 docs/next-phase-e2e-prompt-2026-12-18.md §2 候选 A）
- **状态**：`completed`（证据 `acceptance/ci-recheck-2026-12-18/`；完成标准第二分支达成）
- **前置**：`SERVER-PROMOTE-2026-12-18`（已提交 `579d149af`）+ `NEXT-PHASE-PROMPT-2026-12-18`（落档 `d549b9086`）
- **形态判据**：外部 CI 状态核对 + 新红归属 + 另立包登记；无产品代码改动 → 验证型

## 1. 目标与完成标准

目标（提示词 §2 候选 A）：确认 CI 镜像上传后 provision 转绿。

完成标准：desktop-ci 最新笔 `conclusion=success`，**或绿后披露的新红按归属另立包**。本次走第二分支——provision 转绿达成，但 static gates 暴露 hygiene 新红，按归属登记为独立 planned 包。

## 2. 交付（W1–W4）

- **W1 红测先行**：新增 HK-01 `test/ci-recheck-2026-12-18.test.mjs` 5 断言，断言 provision 转绿证据、新红归属、另立包 planned、六件套回写、红线守住；落 REPORT 前先红（5/5 fail，证据 `hk01-red.txt`）。
- **W2 状态核对**：只读 `gh run view/watch` 核对 run 692（`579d149af`，provision 404 failure）与上传后新 run 50333798512（`d549b9086`，provision success、static gates FAIL）；下载完整 job 日志定位 hygiene 死链 5 条；本地 `hygiene:check` PASS 佐证 CI-only。原始证据固化到 acceptance。
- **W3 另立包**：「绿后披露的新红按归属另立包」→ 登记 `CI-PROVISION-HYGIENE-2026-12-18`（status=planned，未开工），范围=provision action 从 3 仓扩到 7 仓 + owner 上传 4 仓镜像（外部动作/新裁决点，本包不启动）。
- **W4 回写与门禁**：六件套回写（plan/roadmap/handoff/AUDIT-LOG/DOC-REGISTRY/README；UI 台账 N/A）；HK-01 转绿、`docs:reconcile`/`docs:check`/`ui:audit:check`/`hygiene:check`/impact-map 契约 + closeout 定向门；证据 `acceptance/ci-recheck-2026-12-18/`。

## 3. 非范围（exclusions）

- 不调用 `gh run rerun`、不强推、不代认证（CI Re-run 是 owner 外部动作）。
- 不改 provision action（仍仅 3 仓）、不放宽 hygiene 门禁、不因 CI 红改任何已收口代码。
- 不启动 TS-LINT-DEBT（候选 B，需 owner 发令；117 条 lint 债如实登记为既有债）。
- 不启动 CI-PROVISION-HYGIENE 修复（planned，需 owner 发令 + 镜像上传凭据）。
- 不涉及 UI：UI 台账 N/A，无观感项、无代签。
- 零产品代码、零新依赖。

## 4. 验收结果

- 完成标准第二分支达成：provision 由 failure→success；新红归属清楚并另立 planned 包。
- HK-01 5/5（红→绿）；定向门与 closeout 全绿（既有报告级红如实登记）。
- G0 永久 maintained · G1 进行中（六序按令推进）。
