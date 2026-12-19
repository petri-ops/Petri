# CI-PROVISION-HYGIENE-2026-12-18 修复报告

- 工作包：CI-PROVISION-HYGIENE-2026-12-18（BLOCK 形态 · 单包串行 · 零产品代码）
- 用户发令：2026-12-19「行 开整」（承接 CI-RECHECK-2026-12-18 绿后新红另立的 planned 包）
- 基线：HEAD = origin/main = `61dda8931`；工作区干净

## 1. 问题与根因

desktop-ci 干净 checkout 的 `hygiene:check` FAIL——5 条 `host/packages/` 包级软链目标不存在（`host/packages/copilot-ui`、`electron-backend`、`electron-security`、`pack-sdk`、`skill-sdk`）。

根因：`.github/actions/provision-kernel-packages/action.yml` 只按 3 个 pin 拉取 petri-kernel / petri-host-sdk / petri-runtime-kit；MAIN-REPO-EXTRACT-2026-12-17 把可独立件扩到 7 仓后，新增 4 仓（petri-copilot-ui / petri-shell-kit / petri-pack-kit / petri-skill-kit）未被 CI provision。本地 7 仓齐备故 `hygiene:check` PASS——CI-only 环境缺口，非产品代码回归。

## 2. 修复内容（W1–W4）

- **W1 HK-01 红测先行**：新增 `test/ci-provision-hygiene-2026-12-18.test.mjs` 4 断言；改 action 前先红（3/4 fail，`hk01-red.txt`）。
- **W2 provision action 扩 7 仓**：`.github/actions/provision-kernel-packages/action.yml`
  - 新增读 4 个 pin：`copilot-ui-repo.pin.json`（8184f44）/ `shell-kit-repo.pin.json`（fbfd979）/ `pack-kit-repo.pin.json`（d860f09）/ `skill-kit-repo.pin.json`（ef52271）；
  - `mkdir -p` 7 个 sibling 目录；7 条 `curl -fsSL -u` 各拉 `packages-<commit>.tar.gz` 解压到对应目录；
  - 5 个新包文件 `test -f` 断言（`../petri-copilot-ui/packages/copilot-ui/package.json`、`../petri-shell-kit/packages/electron-backend/package.json`、`../petri-shell-kit/packages/electron-security/package.json`、`../petri-pack-kit/packages/pack-sdk/package.json`、`../petri-skill-kit/packages/skill-sdk/package.json`）；
  - 5 条 `test -e host/packages/<link>` 解析断言（copilot-ui/electron-backend/electron-security/pack-sdk/skill-sdk）；
  - `.provisioned-from-mirror.json` marker 写 7 仓（供 4 仓 pin gate 镜像模式校验）。
  - 4 个 workflow（ci.yml / release.yml / release-windows.yml / pkg-1-build-only.yml ×2）step 名同步为 `Provision sibling repo packages (7 pins, Aliyun release mirror)`；ci.yml 注释同步 7 仓 / 19 个包级符号链接。
- **W3 外部动作边界**：4 个新仓的 `packages-<commit>.tar.gz` 需 owner 上传阿里云 `/var/www/petri-kernel/`（外部动作，Agent 不代行）；本包只改 CI 配置，镜像到位后 CI provision 7 仓即通过。
- **W4 回写与门禁**：六件套回写（plan / roadmap / handoff / AUDIT-LOG / DOC-REGISTRY / README；UI 台账不涉及 N/A）；HK-01 转绿；`docs:reconcile` / `docs:check` / `ui:audit:check` / `hygiene:check` / impact-map 契约 / closeout 全绿；证据本目录。

## 3. 红线

- 未放宽 hygiene 门禁（死链检查原样保留）；未改产品代码；未因 CI 红改已收口代码；未代传镜像、未强推、未代认证。
- 未启动 TS-LINT-DEBT（候选 B，需 owner 发令）；117 条 lint 债如实登记。
- 观感：不涉及 UI，UI 台账 N/A，无代签。
- 零产品代码、零新依赖。
- G0 永久 maintained · G1 进行中（六序按令推进）。
