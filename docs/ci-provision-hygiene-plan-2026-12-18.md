# CI provision 扩仓与 hygiene 死链消除 — CI-PROVISION-HYGIENE-2026-12-18

> 状态：`planned`（未开工 · 待 owner 发令）。由 CI-RECHECK-2026-12-18「绿后披露的新红按归属另立包」登记。本文件只落档、不发令、不启动。

- **工作包**：`CI-PROVISION-HYGIENE-2026-12-18`（planned）
- **来源**：CI-RECHECK-2026-12-18 复核（证据 `acceptance/ci-recheck-2026-12-18/REPORT.md` §2）
- **触发条件**：owner 发令 + 提供镜像上传凭据（外部动作，Agent 不代行）

## 1. 问题归属

desktop-ci 最新笔 `50333798512`（head `d549b9086`）的 provision 步骤已转绿，但 `Run static gates` 段的 `hygiene:check` FAIL——CI 干净 checkout 中 5 条 `host/packages/` 包级软链目标不存在：

- `host/packages/copilot-ui` → `../petri-copilot-ui/packages/copilot-ui`
- `host/packages/electron-backend` → `../petri-shell-kit/packages/electron-backend`
- `host/packages/electron-security` → `../petri-shell-kit/packages/electron-security`
- `host/packages/pack-sdk` → `../petri-pack-kit/packages/pack-sdk`
- `host/packages/skill-sdk` → `../petri-skill-kit/packages/skill-sdk`

根因：`.github/actions/provision-kernel-packages/action.yml` 仅按 3 个 pin 拉取 petri-kernel / petri-host-sdk / petri-runtime-kit；MAIN-REPO-EXTRACT-2026-12-17 把可独立件从 3 仓扩到 7 仓后，新增 4 仓（petri-copilot-ui / petri-shell-kit / petri-pack-kit / petri-skill-kit）未被 CI provision。本地 7 仓齐备故 `hygiene:check` PASS——**CI-only 环境缺口，非产品代码回归**。

## 2. 拟议范围（待发令后确认）

1. provision action 从 3 仓扩到 7 仓：按各仓 pin/commit 拉取 packages tarball 并解压到同级目录，补 4 条 `test -e` 解析断言。
2. owner 上传 4 个新仓的 `packages-<commit>.tar.gz` 到阿里云受保护 release 镜像（外部动作，需凭据；Agent 不代行）。
3. CI 复跑确认 static gates 全绿；若后续 quality:lint 暴露既有 117 条 no-unsafe-* 债，按候选 B（TS-LINT-DEBT）另案处理，不混入本包。

## 3. 裁决点 / 红线

- **新裁决点**：是否扩展 provision 到 7 仓（涉及 CI 工作流与镜像运维口径）→ 待 owner 发令。
- **外部动作**：4 仓镜像 tarball 上传需 owner 凭据 → Agent 不代行、不强推、不代认证。
- 不放宽 hygiene 门禁、不改产品代码、不因 CI 红改已收口代码。
- 不引入新依赖（依赖默认答案=不加）。

## 4. 完成语义（发令后）

HK-01 红绿先行（断言 7 仓 provision + CI checkout hygiene PASS）；CI 最新笔 static gates 全绿（或披露的新红再按归属另立）；证据落 `acceptance/ci-provision-hygiene-<date>/`；六件套回写 + closeout + commit/push。
