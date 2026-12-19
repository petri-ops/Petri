# CROSS-LAYER-STABILITY-2026-12-19 S-03 收口报告

- 工作包：CROSS-LAYER-STABILITY-2026-12-19（动态包 · planned · S-03 单条发令）
- 用户发令：2026-12-19「开始 S-03」
- 基线：HEAD = origin/main = `ae566e941`（S-07 收口后，工作区干净）
- 范围：七仓 19 包真实消费矩阵固化为机械核对（`test/cross-layer-stability-2026-12-19.test.mjs` S-03 三段契约）+ 文档/证据回写；零产品代码

## 1. 红态

S-03 三段断言加入后首次运行：挂载矩阵 PASS、消费矩阵 PASS、台账/证据 FAIL（`s03-hk01-red.txt`：22 pass / 1 fail）。

## 2. 挂载矩阵（7 仓 19 包，6/7/1/1/2/1/1）

- `host/packages` 19 条包级软链，每条目标 = `../../../<repo>/packages/<pkg>`；
- 7 个 `*-repo.pin.json` 的 `packages` 包集合/版本与挂载包 `package.json` 逐一一致；
- 包数：`petri-kernel` 6 / `petri-host-sdk` 7 / `petri-runtime-kit` 1 / `petri-pack-kit` 1 / `petri-shell-kit` 2 / `petri-skill-kit` 1 / `petri-copilot-ui` 1。

| 独立仓 | 包 |
| --- | --- |
| `petri-kernel`（6） | `kernel`, `kernel-adapters`, `kernel-cli`, `kernel-sdk-ts`, `shared-config`, `std` |
| `petri-host-sdk`（7） | `host-executors`, `host-policy`, `host-protocol`, `host-run-state`, `host-runtime`, `host-sdk`, `host-tools` |
| `petri-runtime-kit`（1） | `runtime-kit` |
| `petri-pack-kit`（1） | `pack-sdk` |
| `petri-shell-kit`（2） | `electron-backend`, `electron-security` |
| `petri-skill-kit`（1） | `skill-sdk` |
| `petri-copilot-ui`（1） | `copilot-ui` |

## 3. 消费矩阵（四生产层 × 19 包，唯一消费文件数冻结）

口径：`frontend/src` / `src` / `server` / `libs`（不含 `test/`、`scripts/`；注释不计）；扫描 require/import/`path.join` token/`['packages','<pkg>']`/`@petri/*` 包名；`server/runtime-probe.js` 的 `PACKAGE_DIRS` 探针清单 12 包计入 server（含仅探针消费的 `kernel-cli` / `kernel-sdk-ts` / `host-run-state` / `host-runtime` / `host-sdk` 等）。

| 包 | frontend/src | src | server | libs | 结论 |
| --- | ---: | ---: | ---: | ---: | --- |
| `copilot-ui` | 3 | 0 | 0 | 0 | 仅前端 |
| `electron-backend` | 0 | 3 | 0 | 1 | 壳层 + libs（server 0） |
| `electron-security` | 0 | 6 | 0 | 0 | 仅壳层 |
| `host-executors` | 0 | 0 | 4 | 0 | 仅后端 |
| `host-policy` | 0 | 0 | 2 | 0 | 仅后端 |
| `host-protocol` | 0 | 0 | 2 | 0 | 仅后端 |
| `host-run-state` | 0 | 0 | 1 | 0 | 仅后端（runtime-probe） |
| `host-runtime` | 0 | 0 | 1 | 0 | 仅后端（runtime-probe） |
| `host-sdk` | 0 | 0 | 1 | 0 | 仅后端（runtime-probe） |
| `host-tools` | 0 | 0 | 2 | 0 | 仅后端 |
| `kernel` | 2 | 0 | 79 | 0 | 前端仅 2 个 drift 测试；后端 79 |
| `kernel-adapters` | 0 | 0 | 48 | 3 | 后端 + libs |
| `kernel-cli` | 0 | 0 | 1 | 0 | 仅后端（runtime-probe） |
| `kernel-sdk-ts` | 0 | 0 | 1 | 0 | 仅后端（runtime-probe） |
| `pack-sdk` | 0 | 0 | 4 | 1 | 后端 + libs |
| `runtime-kit` | 0 | 1 | 0 | 0 | 仅壳层 loader（10 shim 经 loader） |
| `shared-config` | 5 | 0 | 22 | 0 | 前端 5 drift 测试 + 后端 22 |
| `skill-sdk` | 0 | 0 | 1 | 0 | 仅后端 |
| `std` | 0 | 1 | 33 | 0 | 壳层 `diagnostic-redaction.js` + 后端 33 |

七仓→消费层归属：`petri-kernel` = frontend/src + src + server + libs（src 仅经 `std`，libs 仅经 `kernel-adapters`，前端仅 `shared-config` drift 测试 + `kernel` drift 测试）；`petri-host-sdk` = server；`petri-runtime-kit` = src；`petri-pack-kit` = server + libs；`petri-shell-kit` = src + libs；`petri-skill-kit` = server；`petri-copilot-ui` = frontend/src。

关键不变式（机械断言）：kernel 核心 4 包（`kernel` / `kernel-adapters` / `kernel-cli` / `kernel-sdk-ts`）壳层 src 0、前端仅 `.test.ts`；`runtime-kit` server 0；`electron-backend` / `electron-security` server 0；`copilot-ui` 仅前端；`skill-sdk` 仅后端。

## 4. 契约测试（HK-01 红→绿）

追加 3 断言（S-01 5 + S-09 4 + S-02 1 + S-05 3 + S-04 2 + S-06 2 + S-07 3 + S-03 3 = 23）：

- S-03 七仓 19 包挂载矩阵：7 仓 19 链接与 pin 版本一致；
- S-03 消费矩阵：四生产层 × 19 包冻结（实际 = 台账）+ 关键归属；
- S-03 台账回写 + 证据落盘。

绿态：`s03-hk01-green.txt`（23/23 PASS）。

## 5. 影响面 / 红线

- 仅 `test/cross-layer-stability-2026-12-19.test.mjs` + `test/impact-map.json`（note 同步）+ 文档/证据；零产品代码、零新依赖、未动 pin/独立仓。

## 6. 验证

- HK-01 23/23（红→绿）；`test:changed` 全绿见 `s03-closeout.txt`；`docs:check` / `docs:reconcile` / `ui:audit:check` / `hygiene:check` / closeout 全绿（报告级既有红 `quality:perf` / `quality:ear` 如实登记）。

G0 永久 maintained · G1 进行中（六序按令推进）。
