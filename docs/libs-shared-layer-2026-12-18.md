# Petri 自有共享库归位 libs/ — LIBS-SHARED-LAYER-2026-12-18

- **工作包**：`LIBS-SHARED-LAYER-2026-12-18`（BLOCK 形态 · 单包串行）
- **用户发令**：2026-12-18「petri 自身的共享库应该放到项目路径的 libs 中对吧 包括上一步 share-backend 的现在移动到 host/server 中的内容 你考虑一下」→ 方案建议「libs/ 只收双边共享库（libcore + shared-pack-assets + shared-telemetry）；domain/governance/compat 留 host/server 后端子域」→「行」
- **状态**：`completed`（证据 `acceptance/libs-shared-layer-2026-12-18/`）
- **前置**：`SHARED-BACKEND-DECOMPOSE-2026-12-18`、`SHARED-BACKEND-REMOVE-2026-12-18`

## 1. 目标

重建项目根 `libs/` 为 Petri 自有共享库根（与外部独立仓 `host/packages` 区分）：只收被主进程 `src` 与后端 `host/server` 双边消费的库——`libcore`（22 JS + barrel）与两个 `shared-*` 包；`domain/governance/compat` 作为后端领域/治理/适配子域保留在 `host/server`。

## 2. 交付（W1–W6）

- **W1 libs 重建**：`libs/libcore/`（22 JS + barrel `index.js`，原 `host/server/libcore` 迁入）；`libs/shared-pack-assets/`、`libs/shared-telemetry/`（原 `host/shared-packages` 迁入）；删 `host/shared-packages`；`host/server/libcore` 不存在；无 `libs/packages` 软链。
- **W2 路径解析**：`src/main/core-utils.js` 新增 `resolveLibsRoot/resolveLibs`（dev=<repo>/libs、packaged=Resources/libs、运行槽=slot/libs）；`src/plugin/paths.js` 新增 `LIBS_DIR`；`env-coordinator`/`migration-runner`/`ssh-host`/`terminal` 的 libcore 路径改 `libs`；`host/server/mcp/registry/runtime-paths.js` 新增 `LIBS_ROOT`；`libs/libcore` 内部 require 改指 `host/packages` 与 `host/server/{domain,governance,compat}`；~138 文件路径迁移。
- **W3 打包/配置**：`electron-builder.yml` 的 `host/shared-packages` extraResources 换成 `./libs → libs`；`build/afterPack.js` 入口断言 `Resources/libs/libcore/index.js`、asar 注入整棵 `libs`；`knip.json`/`eslint.config.mjs` 重加 `libs/**/*.js`；`test/impact-map.json` 路径映射；runtime/hotswap/self-evolve/host-sdk release drills 与 `pkg-rebuild-smoke` 同步复制/检查 `libs`。
- **W4 基线迁移**：console `SCAN_ROOTS` 与 silent-catch `SCAN_ROOTS` 纳入 `libs`（基线路径 `libs/libcore/*`，口径不丢）；`platform-branch-freeze` `SCAN_ROOTS` 纳入 `libs` + 基线路径更新；`code-size --write`；`arch-bridge` 基线重算（libcore 动态桥接从 `host/server` 退出即缩减）。
- **W5 测试/文档**：新增 HK-01 `test/libs-shared-layer.test.mjs`；旧 `test/shared-backend-remove.test.mjs` 退场；`test/result-core-organize.test.mjs`、`test/closeout-cleanup-2026-12-15.test.mjs`、`test/w8-09-barrel-surface.test.mjs`、`test/block409-l5-structure.test.mjs`、`test/post-s7-h9-size-ledger-trace.test.mjs`、`test/project-sandbox-artifacts.test.mjs` 等契约同步；`host/README.md` / `AGENTS.md` / registry / README / AUDIT-LOG 更新。
- **W6 门禁**：HK-01 `test/libs-shared-layer.test.mjs` 7/7、定向 151/151、test:changed 2459（pass 2453 / fail 0 / skip 6）、docs:reconcile 0/0、docs:check PASS(281)、ui:audit PASS、closeout 35/35 PASS（报告级 quality:perf/ear 既有红）；既有红如实登记不代修。

## 3. 边界

- `domain/governance/compat` 不迁 `libs`（后端领域/治理/适配子域；domain 67 模块强连通不拆）；`host/packages` 外部独立仓 SDK 不动；零新依赖；不改行为/工具名/DB/API；历史 acceptance 证据不改写；既有红不修不混入。

G0 永久 maintained · G1 进行中（六序按令推进）。
