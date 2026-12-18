# SHARED-BACKEND-REMOVE-2026-12-18 收口报告 — shared-backend 层彻底移除

- 前置：`SHARED-BACKEND-DECOMPOSE-2026-12-18`；用户发令：拆散收口后「为什么还有这个层级」→「我记得是要去掉 shared-backend 这个 你不仅没去除 还白 packages 整过来了」→「行」
- 形态：BLOCK 单包串行 · 证据 `acceptance/shared-backend-remove-2026-12-18/`

## 1. 交付

- **core/barrel 归位**：`libs/shared-backend/core` 22 JS + `index.js` barrel → `host/server/libcore/`（实体目录；barrel 导出面仍冻结 `configure` + `initSharedBackend`）；core 内部对 compat/governance/packages 的 require 修正。
- **层级退场**：删 `libs/shared-backend`（含 CHANGELOG/package.json）、`host/shared-backend` 旧路径软链、`libs/packages` 软链与 `libs/` 整目录；`host/packages/` 实体留在原位；7 个 domain 文件 `../../../libs/packages/...` 改回 `../../../host/packages/...`。
- **引用全量改写**：`resolveCore('shared-backend/...')` → `resolveCore('server/...')`；`host/shared-backend/*` 与相对 `../shared-backend/*` 按终态映射到 `host/server/{libcore,domain,governance,compat}`；src 插件路径 / env-coordinator / migration-runner / host server-main / mcp registry 等宿主路径解析重构；~300 代码文件字符串改写。
- **打包/配置**：`electron-builder.yml` 删 `./libs/shared-backend → host/shared-backend` extraResources（`host/server` 已整树复制含全部子域）；`build/afterPack.js` 入口断言改 `host/server/libcore/index.js`、asar 注入改 `host/server/libcore`、g0 路径改 governance；`knip.json`/`eslint.config.mjs` 去 `libs/**`；`test/impact-map.json` 路径映射并去 `libs/packages`；`src/main.js` ready-signal 改 `resolveCore('server/libcore/ready-signal')`（过 R5）。
- **基线迁移（路径/范围迁移，非行为变化）**：console `254→269`（新增 libcore error-log 12 / init 3，原 unscanned libs 路径迁入 host 扫描面）；silent-catch 路径键迁移（总数 279 不变）；code-size `--write` 重打；knip `250→249`（移除死 export `SHARED_BACKEND_DIR`）；platform-branch-freeze core 路径迁移；arch-bridge `18→37`（19 处原 shared-backend 动态 require 迁入 host/server 后被门禁口径计入）。
- **测试/文档**：新增 HK-01 `test/shared-backend-remove.test.mjs`（6 项）；旧 `test/shared-backend-decompose.test.mjs` 退场；`test/result-core-organize.test.mjs`、`test/closeout-cleanup-2026-12-15.test.mjs`、`test/w8-09-barrel-surface.test.mjs` 等契约同步；`host/README.md` / `AGENTS.md` / `docs/DOC-REGISTRY.json` / `docs/README.md` / `docs/AUDIT-LOG.md` 更新；新 plan `docs/shared-backend-remove-plan-2026-12-18.md`。

## 2. 门禁

- HK-01 `test/shared-backend-remove.test.mjs` **6/6**；定向测试 **165/165**（`targeted-tests.txt`）。
- `test:changed`：changed=322 / nodeTests=356 / frontendTests=154 / syntax=218；tests **2670**（pass **2663** / fail **0** / skipped 7），见 `test-changed.txt`。
- `docs:reconcile` 0 候选 / 0 issues；`docs:check` PASS（280 registered）；`ui:audit:check` PASS。
- `closeout`：**35/35 PASS（CLOSEOUT_EXIT=0）**；报告级 `quality:perf` / `quality:ear` 既有红（如实登记），见 `closeout-summary.txt`。
- 既有红未代修：flow env 棘轮、UI-653、C-53 triage 读数、HK-01-1 loop-orchestrator 正则、UI-699 处置、knip 250 键断言（基线因合法收缩为 249，测试仍为既有红）；本次 `test:changed` 选中集未触发这些既有红测试。

## 3. 边界

- 零新依赖；不改工具名 / DB 表 / schema / API / 已落盘路径；行为零变化；历史 acceptance 证据不改写；观感零代签。
- 历史仓 `../petri-shared-backend` 不被引用/维护，删除与否等 owner 单独发令。

G0 永久 maintained · G1 进行中（六序按令推进）。
