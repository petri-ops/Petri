# shared-backend 独立成仓（抽仓包）— SHARED-BACKEND-EXTRACT-2026-12-18

- **工作包**：`SHARED-BACKEND-EXTRACT-2026-12-18`（BLOCK 形态 · 单包串行 · "先整理、再抽仓"第二步）
- **用户发令**：2026-12-18「shared-backend 是否最终独立成仓 我觉得可以独立成仓」→「先整理、再抽仓 没问题」→ 整理包收口后「行的 开整」
- **状态**：`completed`（证据 `acceptance/shared-backend-extract-2026-12-18/`：REPORT.md、repo-check.txt、targeted-tests.txt、test-changed.txt、closeout-summary.txt）
- **truthDomain**：`shared-backend-extract`
- **前置**：`RESULT-CORE-ORGANIZE-2026-12-18`（整理包：四区切分 + barrel 收敛 + 去 -studio）
- **依赖**：零新依赖；独立仓 `petri-shared-backend@v1.0.0`（本地 commit `f40391fca`，无远端、不发布）。

## 1. 范围（抽仓：真源出主仓 + 符号链接单源挂载）

- **新仓**：`../petri-shared-backend`（本地私有、不发布，无远端），真源在 `shared-backend/`（四区 + barrel + package.json + CHANGELOG），git tag `v1.0.0`。
- **几何设计**：真源放新仓根 `shared-backend/`（非 packages/），因为源码内 `../../packages/*` 需解析到新仓 `packages/` 下的 8 条跨仓软链（kernel/std/kernel-adapters/shared-config/pack-sdk/skill-sdk/host-executors/electron-backend 指向同级 7 仓）——这是 petri-kernel/host-sdk 仓内既有的跨包模式，**与"宿主无关 kit"不同**：shared-backend 允许宿主耦合（`PETRI_*` 注入 / `require('electron')` 降级）。
- **主仓挂载**：`host/shared-backend` 实体目录 → 符号链接指向 `<新仓>/shared-backend`；346 处 server/src 引用（路径形态 `shared-backend/core|domain|...`）经链接零改动保持可达。pin `petri-shared-backend.pin.json` + gate `scripts/shared-backend-pin-gate.mjs`（HEAD/tag/链接/8 软链/真源冻结面 sha256）并入 prebuild + closeout。
- **打包**：`electron-builder.yml` extraResources `from: ../petri-shared-backend/shared-backend` → `to: host/shared-backend`，与其他独立仓同构，保持打包态 `../../packages/*` 与内置路径。
- **宿主路径注入**：抽仓后 4 处宿主相对路径断裂（skill-kit-config 的 resources/skills、pack-sdk 的 root version、executors-config 的 host/petri-server/R、workspace-rules 的 repoRoot）改为 `PETRI_HOST_ROOT`（主进程 `setupDesktopEnv` 注入：开发=主仓根，打包=resources）+ `process.cwd()` 回退；skill-kit-config 另有 `PETRI_RESOURCES_DIR` / `process.resourcesPath` 优先级。行为等价、零功能变化。
- **基线/登记**：impact-map 新增 `shared-backend-repo` 规则 + `scripts/shared-backend-pin-gate.mjs` 归 `main-repo-extract`（classifiesScripts 单归属）；post-k7 readings 重生成（494 规则）；`test/result-core-organize.test.mjs` 根目录断言加 CHANGELOG.md。

## 2. 非范围（红线）

- 不搬 `host/packages/*`（其他 19 包符号链接不动）；不改 server/src 的 346 处引用（符号链接保持）；不新建远端/不发布/不打主仓 tag。
- 不碰 UI-699 既有账实不符（未碰其数据源）；不重开冻结项；零新依赖；行为零变化；观感零代签。

## 3. 验收门禁

- 独立仓 `npm run check`（verify:versions + source-integrity + 4 tests）绿；129 模块加载零断链、8 跨仓软链可达、barrel 2 导出、冻结面一致。
- 主仓：pin gate PASS；`test:changed` 339/339；定向（result-core-organize / pack-kit-pin-gate / skill-kit-pin-gate / w8-09）全绿；`closeout` 全绿（报告级 quality:perf/ear 既有红如实登记）。

## 4. 完成语义

抽仓包收口 = shared-backend 真源在独立仓、主仓单源符号链接挂载 + pin/gate 对齐、打包链指向新仓、宿主路径注入无回归；行为零变化；8 仓（原 7 + shared-backend）本地私有、零新依赖。

## 5. 收口结果（completed）

- **交付**：新仓 `../petri-shared-backend@v1.0.0`（commit `f40391fca`）；主仓 `host/shared-backend` 符号链接 + `petri-shared-backend.pin.json` + `scripts/shared-backend-pin-gate.mjs`（并入 prebuild/closeout）；`electron-builder.yml` extraResources 改指新仓；4 处宿主路径注入 + `PETRI_HOST_ROOT` 主进程注入；impact-map/post-k7 基线同步。
- **门禁**：独立仓 check 全绿（129 模块/8 软链/2 导出/4 tests）；pin gate PASS；`test:changed` 339/339；`closeout` PASS（exit 0，报告级既有红 perf/ear）；零新依赖、未发布、无远端。
- **范围守住**：346 处引用零改动、UI-699 未碰、冻结项未重开、行为零变化。
- kernel 仓与独立仓提交见各自 Git；主仓提交见 AUDIT-LOG。

G0 永久 maintained · G1 进行中（六序按令推进）。
