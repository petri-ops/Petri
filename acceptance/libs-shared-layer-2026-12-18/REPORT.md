# LIBS-SHARED-LAYER-2026-12-18 收口报告 — Petri 自有共享库归位 libs/

- 前置：`SHARED-BACKEND-DECOMPOSE-2026-12-18` / `SHARED-BACKEND-REMOVE-2026-12-18`；用户发令：「petri 自身的共享库应该放到项目路径的 libs 中对吧 包括上一步 share-backend 的现在移动到 host/server 中的内容 你考虑一下」→ 方案建议获「行」
- 形态：BLOCK 单包串行 · 证据 `acceptance/libs-shared-layer-2026-12-18/`

## 1. 交付

- **libs 重建**：`libs/libcore/`（22 JS 真共享内核 + `index.js` barrel，导出 `configure` + `initSharedBackend`，自 `host/server/libcore` 迁入）；`libs/shared-pack-assets/`、`libs/shared-telemetry/`（自 `host/shared-packages` 迁入）；删 `host/shared-packages`；无 `libs/packages` 软链；`host/server` 只留 `domain`（114）/`governance`（33）/`compat`（14）后端子域。
- **路径解析**：`src/main/core-utils.js` 新增 `resolveLibsRoot/resolveLibs`（dev=<repo>/libs、packaged=Resources/libs、runtime slot=slot/libs）；`src/plugin/paths.js` 新增 `LIBS_DIR`；`env-coordinator`/`migration-runner`/`ssh-host`/`terminal` 的 libcore 路径改 `libs`；`host/server/mcp/registry/runtime-paths.js` 新增 `LIBS_ROOT`；`libs/libcore` 内部 require 改指 `host/packages` 与 `host/server/{domain,governance,compat}`；~138 文件路径迁移。
- **打包/配置**：`electron-builder.yml` extraResources `host/shared-packages` 换 `./libs → libs`；`build/afterPack.js` 入口断言 `Resources/libs/libcore/index.js`、asar 注入整棵 `libs`；`knip.json`/`eslint.config.mjs` 重加 `libs/**/*.js`；`test/impact-map.json` 路径映射；runtime-hotswap/self-evolve/host-sdk-release drills、`pkg-rebuild-smoke`、`feature-surface-inventory` 同步 `libs`。
- **基线迁移**：console/silent-catch/platform-branch-freeze `SCAN_ROOTS` 纳入 `libs` 且基线路径更新（console 仍 269、silent 仍 279）；`code-size --write` 重打；`arch-bridge` 37→27（libcore 退出 host/server 后动态桥接减少）；knip 基线 249 键不变。
- **测试/文档**：新增 HK-01 `test/libs-shared-layer.test.mjs`（7 项）；旧 `test/shared-backend-remove.test.mjs` 退场；`result-core-organize`/`closeout-cleanup`/`w8-09`/`block409`/`post-s7-h9-size`/`project-sandbox-artifacts` 等契约同步；`host/README.md` / `AGENTS.md` / registry / README / AUDIT-LOG / plan 更新。

## 2. 门禁

- HK-01 `test/libs-shared-layer.test.mjs` **7/7**；定向测试 **151/151**（`targeted-tests.txt`）。
- `test:changed`：changed=196 / nodeTests=322 / frontendTests=119 / syntax=150；tests **2459**（pass **2453** / fail **0** / skipped 6），见 `test-changed.txt`。
- `docs:reconcile` 0 候选 / 0 issues；`docs:check` PASS（281 registered）；`ui:audit:check` PASS。
- `closeout`：**35/35 PASS（CLOSEOUT_EXIT=0）**；报告级 `quality:perf` / `quality:ear` 既有红（如实登记），见 `closeout-summary.txt`。
- 既有红未代修：flow env 棘轮、UI-653、C-53 triage 读数、HK-01-1 loop-orchestrator 正则、UI-699 处置、knip 250 键断言（基线 249）；本次 `test:changed` 选中集未触发这些既有红测试。

## 3. 边界

- 零新依赖；不改工具名 / DB 表 / schema / API / 已落盘路径；行为零变化；`domain/governance/compat` 留 host/server；历史 acceptance 证据不改写；观感零代签。

G0 永久 maintained · G1 进行中（六序按令推进）。
