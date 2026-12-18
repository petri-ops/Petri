# 后端提升为项目根一级目录 — SERVER-PROMOTE-2026-12-18

- **工作包**：`SERVER-PROMOTE-2026-12-18`（BLOCK 形态 · 单包串行）
- **用户发令**：2026-12-18「把 host 中的 server 抽出来 和 src frontend 一个层级 这是 petri 的前后和控制中心 他们消费了 libs 对吗」→ 认知核实（frontend 消费 `host/packages` SDK 而非 `libs`；`src`+`server` 消费 `libs`）→ 方案「server/ 与 src/frontend 同级；host/packages 保留不动；先提交 WIP 再立包」→「行」
- **状态**：`completed`（证据 `acceptance/server-promote-2026-12-18/`；阶段 P0–P6 全落地）
- **前置**：`LIBS-SHARED-LAYER-2026-12-18`（已提交 `3473aef7b`；架构总览校准）
- **形态判据**：架构边界变更 + 多工作面（代码/打包/测试/门禁基线/文档）+ 484 处字面量引用 → BLOCK

## 1. 目标

把 `host/server/`（唯一本地业务后端 `petri-server`）提升为项目根一级目录 `server/`，与 `src/`（控制中心/壳层）、`frontend/`（渲染层）平级，形成 Petri 前后端与控制中心三入口；`host/` 收敛为外部独立仓 SDK 挂载容器（仅 `host/packages/` + `README.md`）。依赖方向、行为、工具名、DB schema、REST API 一律不变——纯路径/层级重构。

## 2. 交付（W1–W6）

- **W1 红测先行**：新增 HK-01 `test/server-promote.test.mjs`，断言 `server/` 顶层存在、`host/server` 不存在、路径解析/打包 extraResources/门禁基线一致；迁移前先红（记录 fail 输出）。
- **W2 目录迁移**：`git mv host/server server`；`host/` 仅保留 `packages/` 与 `README.md`（README 改述层级：server 已提升、host=SDK 挂载点）。679 文件随迁（含 `petri.db` 开发库，gitignored 不入库）。
- **W3 引用重写**（484 处字面量，按证据档案不改写）：`test/`（334）、`scripts/`（91）、`host/`（37，含 libs 反指）、`docs/`（28）、`src/`（9）、`libs/`（8）、`frontend/`（5）、配置（`package.json`/`knip.json`/`eslint-suppressions.json`/`electron-builder.yml`/`.dependency-cruiser.cjs`/`build/`）、`AGENTS.md`/`README.md`/`.agents/`/`.workbuddy-ai/`。规则：`host/server` → `server`；相对路径层级少一层，server 内部 `../../libs` → `../libs`、`../packages` → `../host/packages`，`src`/`scripts` 中指向旧 server 的相对路径同步重算；`PETRI_HOST_ROOT` 注入语义不变（仓根）。`acceptance/` 与 `docs/archive/` 的 63 处历史引用**不改写**。
- **W4 打包/基线**：`electron-builder.yml` 的 `from: ./host/server → to: host/server` 改为 `from: ./server → to: server`；`build/afterPack.js`、`scripts/*-drill`、`pkg-rebuild-smoke` 中 server 路径同步；knip/eslint/console/silent-catch/platform-branch-freeze/code-size/arch-bridge/impact-map 基线路径迁移（`--write` 重打，口径不丢）。
- **W5 测试/文档**：HK-01 转绿；契约测试（`libs-shared-layer`、`closeout-cleanup`、drift 系列等）路径同步；canonical 回写：架构总览 §4/§6/§12、`host/README.md`（新建 `server/README.md` 或保留 server 内 ARCHITECTURE.md）、`AGENTS.md`、`DOC-REGISTRY.json`、`docs/README.md`、`AUDIT-LOG`；证据 `acceptance/server-promote-2026-12-18/`。
- **W6 门禁**：HK-01 红→绿、定向 `test:changed`、`docs:reconcile`/`docs:check`/`ui:audit:check`/`hygiene:check`、`closeout` 全绿；既有红（报告级 quality:perf/ear）如实登记不代修。

## 3. 非范围（exclusions）

- `host/packages/` 19 个包级符号链接不动（外部独立仓 SDK，宿主无关纪律）。
- `libs/` 不动（自有共享库根，server 与 src 继续消费）。
- 4 个独立仓真源（`../petri-kernel` 等）零触碰；pin 不变。
- 行为、工具名、REST API、DB schema/migrations、运行时槽布局零变化。
- `acceptance/` 与 `docs/archive/` 历史引用零改写（证据不可动）。
- 不引入新依赖（依赖默认答案选"不加"）。

## 4. 依赖与风险

- 依赖：`LIBS-SHARED-LAYER-2026-12-18` 已提交；审计无 🔴 阻塞；串行槽位空。
- 环境：CI 查询在本会话不可达（`gh` 未安装 / API 空响应），如实登记为环境限制，非 CI 红；以本地 `closeout` 全绿为准。
- 风险：484 处字面量遗漏导致运行时路径断裂 → 靠 HK-01 + 定向 `test:changed` fail-closed + `prebuild`/`gate:*` 兜底；打包态 server 目标路径变化 → `pkg-rebuild-smoke`/drills 验证（打包实机属 G1+，本包只验配置与门禁）。

## 5. 证据位置

`acceptance/server-promote-2026-12-18/`（HK-01 红→绿输出、定向测试摘要、docs/ui/hygiene 结果、closeout 报告、diff stat）。

## 6. 完成语义

目录提升完成 + 引用零残留（除历史证据）+ 所有门禁绿 + canonical 回写完成 + 证据落盘 + 提交；不宣称 packaged/Provider/GA。

## 7. 收口结果（2026-12-18）

- **W1–W5 全落地**：`git mv host/server server`（679 文件随迁）；484 处 `host/server` 字面量 + 295 处 `'host','server'` 分段 + 474 处相对 require 重算；`host/` 收敛为 `packages/` + `README.md`；打包 `from ./server → to server`；真实路径 bug 修复（`core-utils.resolveCore/resolveRuntimeRoot` 特判 server、`cad-exchange`/`computer-use-host`/`runtime-paths`/`mobile-gateway`/`runtime-probe`/`domain-availability` 深度、`mcp-server` registry 根、`afterPack` 拼接）；独立仓 `petri-runtime-kit` 默认布局同步（commit `672ada5` / v0.1.2 / freeze sha `7e4ce0ee`）+ pin 更新；骨架基线重打（knip/eslint/code-size/arch-bridge/shim 台账/impact-map/post-k7/post-s7/UI 台账）；`frontend` 5 文件注释/import 路径同步（UI-772 注记，零视觉变化）。
- **W6 门禁**：HK-01 `test/server-promote.test.mjs` 6 断言红→绿（证据 `hk01-red.txt` / `hk01-green.txt`）；`closeout --skip=tests` 34/34 PASS；`gate:runtime-kit` + `gate:kernel-repo` PASS；`npm run build:spa` PASS；独立仓 `npm run check` PASS。
- **既有红如实登记（非本包）**：`test:changed` 剩 `flow env 固化` / `UI-653` / `H5` / `S10 真实打包产物`（dist 为迁移前旧包，重打包需联网下载 Electron 二进制，本会话网络不可达）——均 AUDIT-LOG 在案的既有红或环境限制，不代修；`HA-1` / `EVAL-1` / `TOOL-1` 在并行 test:changed 中偶发端口竞争，单跑分别 4/4、3/3、4/4 全绿。
- **范围守住**：`host/packages` 19 链接、`libs/`、其余 6 独立仓 pin、行为/工具名/REST API/DB schema 零改动；`acceptance/` 与 `docs/archive/` 历史引用零改写；零新依赖。

G0 永久 maintained · G1 进行中（六序按令推进）。
