# CI provision 扩仓与 hygiene 死链消除 — CI-PROVISION-HYGIENE-2026-12-18

- **工作包**：`CI-PROVISION-HYGIENE-2026-12-18`（BLOCK 形态 · 单包串行 · 零产品代码）
- **用户发令**：2026-12-19「行 开整」（承接 CI-RECHECK-2026-12-18 另立的 planned 包）
- **状态**：`completed`（证据 `acceptance/ci-provision-hygiene-2026-12-18/`）
- **来源**：CI-RECHECK-2026-12-18 复核（证据 `acceptance/ci-recheck-2026-12-18/REPORT.md` §2）
- **形态判据**：CI 基础设施修复（provision action + 4 workflow 步骤名）+ 测试 + 文档回写 → BLOCK

## 1. 问题归属

desktop-ci 干净 checkout 中 `hygiene:check` FAIL——5 条 `host/packages/` 包级软链目标不存在：

- `host/packages/copilot-ui` → `../petri-copilot-ui/packages/copilot-ui`
- `host/packages/electron-backend` → `../petri-shell-kit/packages/electron-backend`
- `host/packages/electron-security` → `../petri-shell-kit/packages/electron-security`
- `host/packages/pack-sdk` → `../petri-pack-kit/packages/pack-sdk`
- `host/packages/skill-sdk` → `../petri-skill-kit/packages/skill-sdk`

根因：`.github/actions/provision-kernel-packages/action.yml` 仅按 3 个 pin 拉取 petri-kernel / petri-host-sdk / petri-runtime-kit；MAIN-REPO-EXTRACT-2026-12-17 把可独立件从 3 仓扩到 7 仓后，新增 4 仓未被 CI provision。本地 7 仓齐备故 `hygiene:check` PASS——CI-only 环境缺口，非产品代码回归。

## 2. 交付（W1–W4）

- **W1 红测先行**：新增 HK-01 `test/ci-provision-hygiene-2026-12-18.test.mjs` 4 断言（7 仓 pin/解压/marker/5 新链断言、4 workflow step 名同步、hygiene 门禁未放宽、六件套回写）；先红（3/4 fail，`hk01-red.txt`）。
- **W2 provision action 扩 7 仓**：`.github/actions/provision-kernel-packages/action.yml` 读 7 个 pin 文件（+copilot-ui/shell-kit/pack-kit/skill-kit），各拉 `packages-<commit>.tar.gz` 解压到对应 sibling 目录，补 5 个新包文件 `test -f` 断言 + 5 条 `test -e host/packages/<link>` 解析断言，marker `.provisioned-from-mirror.json` 写 7 仓（供 4 仓 pin gate 镜像模式校验）；4 个 workflow（ci/release/release-windows/pkg-1-build-only ×2）step 名同步「Provision sibling repo packages (7 pins, Aliyun release mirror)」；ci.yml 注释同步 7 仓/19 链接。
- **W3 外部动作边界**：4 个新仓镜像 tarball（`packages-<commit>.tar.gz`）上传阿里云 `/var/www/petri-kernel/` 属 owner 外部动作，Agent 不代行；本包只改 CI 配置，镜像到位后 CI provision 7 仓即可通过。
- **W4 回写与门禁**：六件套回写（plan/roadmap/handoff/AUDIT-LOG/DOC-REGISTRY/README；UI 台账 N/A）；HK-01 转绿、`docs:reconcile`/`docs:check`/`ui:audit:check`/`hygiene:check`/impact-map 契约 + closeout 定向门；证据 `acceptance/ci-provision-hygiene-2026-12-18/`。

## 3. 非范围（exclusions）

- 不放宽 hygiene 门禁（死链检查原样保留）、不改产品代码、不因 CI 红改已收口代码。
- 不代传镜像（owner 凭据外部动作）。
- 不启动 TS-LINT-DEBT（候选 B，需 owner 发令；117 条 lint 债如实登记）。
- 不涉及 UI：UI 台账 N/A，无观感项、无代签。
- 零产品代码、零新依赖。

## 4. 验收结果

- HK-01 4/4（红→绿）；provision action 覆盖 7 仓；4 workflow step 名同步；hygiene 门禁未放宽。
- 定向门与 closeout 全绿（既有报告级红如实登记）；镜像上传后 CI 复验由 owner 触发（外部动作）。
- G0 永久 maintained · G1 进行中（六序按令推进）。
