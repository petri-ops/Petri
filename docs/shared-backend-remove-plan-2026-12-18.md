# shared-backend 层彻底移除 — SHARED-BACKEND-REMOVE-2026-12-18

- **工作包**：`SHARED-BACKEND-REMOVE-2026-12-18`（BLOCK 形态 · 单包串行）
- **用户发令**：2026-12-18 拆散收口后 owner 追问「为什么还有这个层级」→「我记得是要去掉 shared-backend 这个 你不仅没去除 还白 packages 整过来了」→「行」
- **状态**：`completed`（证据 `acceptance/shared-backend-remove-2026-12-18/`）
- **前置**：`SHARED-BACKEND-DECOMPOSE-2026-12-18`（domain/governance/compat 已归位 host/server；本包彻底移除 core 层级与 libs/）

## 1. 目标

彻底去掉 `shared-backend` 层与 `libs/`：`core` 22 JS + barrel 归位 `host/server/libcore/`，全量改写代码引用，删除 `libs/shared-backend`、`host/shared-backend` 软链、`libs/packages` 软链与 `libs/` 目录；`host/packages/` 实体留在原位，修复 domain 对 `libs/packages` 的 residual require。

## 2. 交付（W1–W6）

- **W1 core/barrel 归位**：`libs/shared-backend/core` 整块迁 `host/server/libcore/`；`index.js` barrel 迁 `host/server/libcore/index.js`（导出面仍冻结 `configure` + `initSharedBackend`）；core 内部对 compat/governance/packages 的 require 修正。
- **W2 引用全量改写**：`resolveCore('shared-backend/...')` → `resolveCore('server/...')`；`host/shared-backend/*` / 相对 `../shared-backend/*` 全部按终态映射到 `host/server/{libcore,domain,governance,compat}`；src 插件路径 / env-coordinator / migration-runner / host server-main / mcp registry 等宿主路径解析重构；~257 代码文件字符串改写。
- **W3 层级退场**：删除 `libs/shared-backend`（含 CHANGELOG/package.json/软链）、`host/shared-backend` 软链、`libs/packages` 软链与 `libs/`；7 个 domain 文件 `../../../libs/packages/...` 改回 `../../../host/packages/...`。
- **W4 打包/配置**：`electron-builder.yml` 删 `./libs/shared-backend → host/shared-backend` extraResources（`host/server` 已整树复制含全部子域）；`build/afterPack.js` 入口断言改 `host/server/libcore/index.js`、asar 注入改 `host/server/libcore`、g0 基线路径改 governance；knip/eslint 去 `libs/**` glob；`test/impact-map.json` 路径映射并去 `libs/packages`。
- **W5 基线/测试/文档**：console/silent-catch/code-size/knip 基线迁移（新增 libcore 路径计数、去 `libs/packages` 死 export）；platform-branch-freeze 基线路径更新；新 HK-01 `test/shared-backend-remove.test.mjs` 锁定终态；旧 `test/shared-backend-decompose.test.mjs` 退场；`test/result-core-organize.test.mjs` 等契约同步；`host/README.md` / `AGENTS.md` / registry / README 更新。
- **W6 门禁**：HK-01 `test/shared-backend-remove.test.mjs` 6/6、定向 165/165、test:changed 2670（pass 2663 / fail 0 / skip 7）、docs:reconcile 0/0、docs:check PASS(280)、ui:audit PASS、closeout 35/35 PASS（报告级 quality:perf/ear 既有红）；既有红如实登记不代修。

## 3. 红线

- 零新依赖；不改工具名 / DB 表 / schema / API / 行为语义；历史 acceptance 证据不改写；既有红（flow env/UI-653/C-53/HK-01-1/UI-699/knip 250 键等）不修不混入。

G0 永久 maintained · G1 进行中（六序按令推进）。
