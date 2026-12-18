# SHARED-BACKEND-EXTRACT-2026-12-18 收口报告 — shared-backend 独立成仓（抽仓包）

- 基线：`RESULT-CORE-ORGANIZE-2026-12-18`（整理包）；用户发令「我觉得可以独立成仓」→「先整理、再抽仓 没问题」→「行的 开整」
- 形态：BLOCK 单包串行 · 真源出主仓 + 符号链接单源挂载 · 证据 `acceptance/shared-backend-extract-2026-12-18/`

## 1. 交付

- **新仓** `../petri-shared-backend@v1.0.0`（commit `f40391fca`，本地私有、无远端、不发布）：真源 `shared-backend/`（四区 + barrel + CHANGELOG），`packages/` 下 8 条软链指向同级 7 仓；gate verify:versions + source-integrity；4 tests。
- **主仓挂载**：`host/shared-backend` → 符号链接指向新仓（346 处引用零改动）；pin `petri-shared-backend.pin.json`（commit/tag/sourceFreezeSha256）+ `scripts/shared-backend-pin-gate.mjs` 并入 prebuild + closeout。
- **打包**：`electron-builder.yml` extraResources `from: ../petri-shared-backend/shared-backend` → `to: host/shared-backend`。
- **宿主路径注入**：4 处断裂路径（skill-kit-config / pack-sdk / executors-config rHome / workspace-rules repoRoot）改 `PETRI_HOST_ROOT` 注入 + cwd 回退；主进程 `setupDesktopEnv` 注入 `PETRI_HOST_ROOT`（开发=主仓根，打包=resources）。行为等价。
- **基线**：impact-map `shared-backend-repo` 规则 + gate 脚本归 `main-repo-extract`（单归属）；post-k7 494 规则。

## 2. 红线守住

- 346 处 server/src 引用零改动、host/packages 19 包不动、无远端/不发布/不打主仓 tag。
- UI-699 既有账实不符未碰其数据源；零新依赖、行为零变化、观感零代签、冻结项未重开。

## 3. 门禁

- 独立仓 `npm run check` 全绿（verify:versions + source-integrity + 4 tests；129 模块加载 OK / 8 软链可达 / barrel 2 导出 / freeze 一致）——见 repo-check.txt。
- 主仓 pin gate PASS；`test:changed` 339/339（test-changed.txt）；定向 4 组全绿（targeted-tests.txt）。
- `closeout` PASS（exit 0，报告级 quality:perf/ear 既有红如实登记）——见 closeout-summary.txt。

G0 永久 maintained · G1 进行中（六序按令推进）。
