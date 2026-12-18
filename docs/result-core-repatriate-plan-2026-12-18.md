# shared-backend 回迁主仓 libs/ — RESULT-CORE-REPATRIATE-2026-12-18

- **工作包**：`RESULT-CORE-REPATRIATE-2026-12-18`（BLOCK 形态 · 单包串行）
- **用户发令**：2026-12-18「我应该移到 libs中 但不是 host 不需要独立维护他 它就应该和项目随行 根路径下对吗？」
- **状态**：`completed`（证据 `acceptance/result-core-repatriate-2026-12-18/`）
- **truthDomain**：`result-core-repatriate`
- **前置**：`SHARED-BACKEND-EXTRACT-2026-12-18`（抽仓包，同日）

## 1. 范围（独立仓 → 主仓随行）

- **真源回迁**：`../petri-shared-backend/shared-backend`（188 文件）→ 主仓 `libs/shared-backend/`（实体目录）；`libs/packages -> ../host/packages` 软链供真源内 56 处 `../../packages/*` 解析；`host/shared-backend` 符号链接改指 `../libs/shared-backend`（346 处引用零改动）。
- **撤销独立仓接线**：删 `petri-shared-backend.pin.json` + `scripts/shared-backend-pin-gate.mjs`；package.json prebuild/closeout/gate 脚本撤销；impact-map `shared-backend-repo` 规则删 + gate 脚本归 `main-repo-extract` 移除；electron-builder extraResources 改回 `./libs/shared-backend`。
- **宿主路径注入保留**：4 处 `PETRI_HOST_ROOT` 注入（skill-kit-config / pack-sdk / executors-config / workspace-rules）在 libs 布局下实测仍正确（开发 cwd=主仓根、打包 resources），不动。
- **基线同步**：knip.json entry 加 `libs/**/*.js` + knip 基线重打（250 键不变）；eslint.config.mjs globals + disableTypeChecked 两处加 `libs/**/*.js`（否则 no-undef 536 处失配）；post-k7 readings 重生成；影响图登记 extract/decompose acceptance 目录。
- **注记更新**：CHANGELOG（回迁说明）、server-main.js 注释、`host/README.md` 判定节改写为随行口径。

## 2. 非范围（红线）

- 不改工具名 / DB 表 / schema / API / 已落盘路径 / 历史证据；零新依赖；行为零变化；观感零代签。
- 不动 9 条既有红（flow env / UI-653 / C-53 / HK-01-1 / UI-699 处置 / knip 250 键断言等——实测均为 HEAD 既有或选中集扩大带出，非本包引入）。

## 3. 验收门禁

- 定向 56/56（result-core-organize / pack-kit-pin-gate / skill-kit-pin-gate / w8-09 / knip-ratchet / L0-8 / test-affected）；prebuild 绿（pin gate 链已撤销）；`docs:check` 278 / `ui:audit:check` 绿。
- `closeout`：门链除 test:changed 内 9 条既有红外全绿（本包引入的 knip/eslint/acceptance/post-k7 失配已全部修好）。

## 4. 完成语义

shared-backend 真源回到主仓随行，独立仓接线全撤、基线全同步、346 处引用零改动、行为零变化。拆散优化另包（`SHARED-BACKEND-DECOMPOSE-2026-12-18`，已规划）推进。

## 5. 收口结果（completed）

- 交付：libs/shared-backend 实体目录（188 文件）+ libs/packages 软链 + host/shared-backend 改指；撤销 pin/gate 2 文件 + 3 处接线；4 处基线重同步；3 处注记更新。
- 门禁：定向 56/56、prebuild 绿、docs/ui 全绿；closeout 除 9 条既有红外全绿。
- 边界：独立仓 `../petri-shared-backend` 保留在本地磁盘（历史 tag v1.0.0），不再被 Petri 引用/维护；是否删除待 owner 决定。

G0 永久 maintained · G1 进行中（六序按令推进）。
