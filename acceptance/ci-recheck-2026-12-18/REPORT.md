# CI-RECHECK-2026-12-18 复核报告

- 工作包：CI-RECHECK-2026-12-18（验证型工作包，零产品代码）
- 发令：用户「开始 CI-RECHECK」（承接 docs/next-phase-e2e-prompt-2026-12-18.md §2 候选 A）
- 基线：HEAD = origin/main = `d549b9086`（交接提示词落档提交）；工作区干净
- 完成标准（提示词 §2）：desktop-ci 最新笔 conclusion=success，或绿后披露的新红按归属另立包 → 本次走第二分支

## 1. 目标核对：provision 转绿

| run | headSha | provision 步骤 | 整体 conclusion | 说明 |
| --- | --- | --- | --- | --- |
| 50315048693（提示词中的 run 692） | 579d149af | failure | failure | 上传镜像前跑；`curl: (22) The requested URL returned error: 404`（`packages-<pin>.tar.gz` 未上传）；后续 static gates/platform/impact-map/phase7/build:spa 全 skipped |
| 50333798512（上传后新 push 自然触发） | d549b9086 | **success** | failure | provision 6 步全绿；失败点前移到 `Run static gates` → `hygiene:check`；后续步骤 skipped |

结论：CI-RECHECK 的目标「确认 CI 镜像上传后 provision 转绿」**达成**——新 run 的 provision 步骤由 failure 转 success。run 692 是按提示词基线需 owner Re-run 的那一笔；本次无需 owner 操作，镜像上传后的新 push（提示词落档提交 `d549b9086`）已自然重跑并验证 provision。Agent 全程只读核对（`gh run view/watch`），**未调用 gh run rerun**、未强推、未代认证。

原始证据：`ci-run-692-raw.json`、`ci-run-latest-raw.json`、`ci-run-692.json`、`ci-run-latest.json`、`ci-latest-job.log`。

## 2. 绿后披露的新红：hygiene:check 死符号链接

最新 run Static gates 段按顺序：`docs:check` PASS（283 文档）→ `ui:audit:check` PASS → `hygiene:check` **FAIL**，退出即断，后续 quality:lint 等未执行。

失败明细（5 条 host/packages 死链，目标 sibling 仓在 CI checkout 中不存在）：

- `host/packages/copilot-ui` → `../petri-copilot-ui/packages/copilot-ui`（target_missing）
- `host/packages/electron-backend` → `../petri-shell-kit/packages/electron-backend`（target_missing）
- `host/packages/electron-security` → `../petri-shell-kit/packages/electron-security`（target_missing）
- `host/packages/pack-sdk` → `../petri-pack-kit/packages/pack-sdk`（target_missing）
- `host/packages/skill-sdk` → `../petri-skill-kit/packages/skill-sdk`（target_missing）

**归属**：CI-only 环境缺口，非产品代码回归。7 个 sibling 仓中，CI provision action（`.github/actions/provision-kernel-packages/action.yml`）**仅按 3 个 pin 拉取**（petri-kernel / petri-host-sdk / petri-runtime-kit）；MAIN-REPO-EXTRACT-2026-12-17 将可独立件从 3 仓扩到 7 仓后，新增 4 仓（petri-copilot-ui / petri-shell-kit / petri-pack-kit / petri-skill-kit）的 5 条包级软链在云端干净 checkout 中解析不到，触发 hygiene 检查项 1（死链）。本地 7 仓齐备，`hygiene:check` = PASS（证据：本包定向门）。

该红此前被 provision 404 遮挡（static gates 全 skipped），provision 转绿后首次暴露，符合提示词「绿后披露的新红」定义。

## 3. 处置边界（红线）

- **另立包不代修**：按完成标准「按归属另立包」登记 `CI-PROVISION-HYGIENE-2026-12-18`（status=planned，未开工）。修复需把 provision action 从 3 仓扩到 7 仓 + owner 上传 4 个新仓的镜像 tarball（外部动作、需 owner 凭据与发令），属新裁决点/外部动作，**本包不启动**。
- **不因 CI 红改已收口代码**：provision action 保持原样（仍仅 3 仓），hygiene 门禁不放宽，SERVER-PROMOTE/MAIN-REPO-EXTRACT 已收口代码零触碰。
- **零产品代码**：本包仅新增契约测试、证据与文档回写；无 src/frontend/server/host 产品代码变更。
- **观感**：不涉及 UI，UI 台账不涉及（N/A），无偏好项、无代签。
- **既有红如实登记**：quality:lint 的 117 条 no-unsafe-* 债属候选 B（TS-LINT-DEBT，需 owner 发令），本次 static gates 在 hygiene 即断、未执行到 lint，未代修、未混入本包。
- G0 永久 maintained · G1 进行中（六序按令推进）。

## 4. 验证

- HK-01 `test/ci-recheck-2026-12-18.test.mjs`：红 5/5（hk01-red.txt，缺 REPORT/回写）→ 绿 5/5（hk01-green.txt）。
- 定向门：docs:check + ui:audit:check + hygiene:check + impact-map 契约 + closeout（证据 targeted-tests.txt）。
