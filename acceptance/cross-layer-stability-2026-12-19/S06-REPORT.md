# CROSS-LAYER-STABILITY-2026-12-19 S-06 收口报告

- 工作包：CROSS-LAYER-STABILITY-2026-12-19（动态包 · planned · S-06 单条发令）
- 用户发令：2026-12-19「可以的 直接搞完 S02-08」
- 基线：HEAD = origin/main = `b52e4baef`（S-04 收口后，工作区干净）
- 范围：`libs → server` 5 条反向依赖收编 + libs 方向门禁（libs 成为纯共享层）

## 1. 红态（方向门禁实测）

`test/cross-layer-stability-2026-12-19.test.mjs` 新增 libs→server 反向 require 扫描 → 修复前命中 3 文件 5 条：

- `libs/libcore/index.js`（lazy require `../../server/domain/agent-workflow`）
- `libs/libcore/init.js`（`../../server/compat/executors` + r-executor + py-executor）
- `libs/libcore/project-run-layout.js`（`../../server/governance/g0-baseline`）

红态：`s06-hk01-red.txt`（15 pass / 2 fail）。

## 2. 收编（3 文件 5 条 → 0）

| 反向依赖 | 处理 |
| --- | --- |
| `libs/libcore/init.js` | 迁 `server/boot/init-shared-backend.js`（require 改 `../compat/executors` + `../../libs/libcore/storage`）；调用方同步：`server/server-main.js` / `server/mcp/registry.js` / `src/plugin/paths.js` |
| `libs/libcore/index.js` `projectHarnessWorkflowJob` lazy require | 删分支；`server/agent-runner.js` 直调 `require('./domain/agent-workflow').configure({ projectHarnessWorkflowJob })`；`initSharedBackend` 导出移除 → barrel 只导出 `configure` |
| `libs/libcore/project-run-layout.js` → `server/governance/g0-baseline` | 文件迁 `server/domain/project-run-layout.js`（require 改 `../governance/g0-baseline`）；15 server 文件 + `test/project-sandbox-artifacts.test.mjs` + `scripts/g0-rs-p6-product-acceptance.mjs` 路径同步 |

## 3. 方向门禁

- `test/libs-shared-layer.test.mjs` 新增「libs 纯共享层方向门禁：零 server 反向依赖」：扫 `libs/**/*.js`，禁 `require(...server/...)` 与 `require(path.join(..., 'server', ...))`；HK-01 同断言。
- 契约测试同步：`test/libs-shared-layer.test.mjs`（barrel `['configure']`、libcore JS ≥21）、`test/result-core-organize.test.mjs`（barrel）、`test/w8-09-barrel-surface.test.mjs`（barrel 不 require server + agent-runner 直调）。

## 4. 契约测试（HK-01 红→绿）

追加 2 断言（S-01 5 + S-09 4 + S-02 1 + S-05 3 + S-04 2 + S-06 2 = 17）：方向门禁（零反向依赖 + 迁移落位 + barrel 仅 configure + agent-runner 直调）+ 台账/证据。绿态：`s06-hk01-green.txt`（17/17 PASS）。

## 5. 影响面 / 红线

- libs 2 文件（删 1 移 1 + barrel 重写）+ server 20 文件（1 新 + 1 移 + 14 路径 + 3 注入/init + agent-runner）+ 壳层 1 行（paths.js init 路径）+ 4 测试 + 1 脚本 + 文档/证据。
- 行为不变（init 幂等语义/注入同函数）；零新依赖；未动独立仓 / pin；未放宽门禁（新增方向门禁）。
- 环境备注：`test/item86-verify-clean.test.mjs` 因 `os.tmpdir()/petri-verify-clean-HUm25x`（2026-12-18 残留临时 checkout）红，清理后 5/5 绿——非本包代码问题。
- 动态包 status 仍 `planned`（S-03、S-07、S-08 进行中）。

## 6. 验证

- HK-01 17/17（红→绿）；相关契约 22/22；`test:changed` 全绿；`docs:check` / `docs:reconcile` / `ui:audit:check` / `hygiene:check` / `closeout` 全绿见 `s06-closeout.txt`（报告级既有红 quality:perf / quality:ear 如实登记）。

G0 永久 maintained · G1 进行中（六序按令推进）。
