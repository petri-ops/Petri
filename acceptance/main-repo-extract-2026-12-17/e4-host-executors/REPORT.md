# E4 Host Executors 抽离报告（MAIN-REPO-EXTRACT-2026-12-17）

- **结论**：`E4 完成`——语言执行器（R / Python / PyPool + 运行时路径 + 子进程 env 剥离）并入 `../petri-host-sdk` 新包 `@petri/host-executors@0.1.0-preview.0`（commit `827edd9`）；6 个 1.0 冻结包与 `host-sdk.v1.freeze.json` 零改动；Petri 侧只留薄 adapter + 集中注入 adapter + pin，行为零变化。

## 迁出源码（真源 → 独立仓）

| 原位置（Petri `host/shared-backend/`） | 新位置（`../petri-host-sdk/packages/host-executors/`） |
| --- | --- |
| `executors/index.js` | `index.js`（注册表 + `configure/getConfig`） |
| `executors/r-executor.js` | `lib/r-executor.js` |
| `executors/py-executor.js` | `lib/py-executor.js` |
| `executors/py-pool.js` | `lib/py-pool.js`（池配置改读 `getConfig()`） |
| `child-env-sanitizer.js`（执行器侧） | `lib/child-env.js`（基础 env 改读注入面） |
| `runtime-paths.js`（执行器侧） | `lib/runtime-paths.js`（PATH 搜索改读注入 env） |
| —（新增注入面） | `lib/config.js`（`configure({ getConfig, env, logger, sensitiveEnvKeys })` / `resetConfig` / `getConfig` / `getEnv` / `getLogger`）、`lib/logger.js`（默认 console，可注入） |

## 边界设计（归属裁决 D-4）

- kit 源码零宿主字面量：不直读 `process.env` / `PETRI_*` / `config-helper` / `kernel-adapters`（`gate:host-sdk-boundary` 43 文件 0 违规）。
- 宿主注入面集中：`getConfig()`（`rHome / pyHome / tempDir / localDataDir / poolSize / runTimeoutMs / env`）、`env`、`logger`、`sensitiveEnvKeys`。
- 1.0 冻结面不动：`host-sdk.v1.freeze.json` 仍只列 6 个 1.0.0 包；`verify-versions.mjs` 改为「freeze 包 ⊆ `versions.json.packages` 且版本一致；未纳入 freeze 的新增包只允许 preview 版本」。
- `dts-parity-check` 只查 freeze 包（6 包），新 preview 包不受影响；`silent-catch` 基线未涨（44 处持平）。
- 新增 `test/host/host-executors.test.mjs` 4 tests：注册表、注入 env 的敏感变量剥离、注入 `rHome/pyHome` 驱动 `binPath` 与 PATH 回退、平台分支与显式 `envPath`。

## Petri 接入

- `host/packages/host-executors` → `../../../petri-host-sdk/packages/host-executors` 包级符号链接（`host/packages` 链接 18 = kernel 6 + host-sdk 7 + runtime-kit 1 + pack-kit 1 + shell-kit 2 + skill-kit 1）。
- `host-sdk-repo.pin.json`：commit 更新至 `827edd9c83feab8448e588999595ca481324444d`，`packages` 增 `"@petri/host-executors": "0.1.0-preview.0"`；`gate:kernel-repo` 动态扫描 host-sdk 包目录，host 包集合/链接期望自动为 7。
- 新增 `host/shared-backend/executors/executors-config.js`：注入 `configHelper.getConfig()` + 执行器口径派生（`rHome` 含 `host/petri-server/R` 兜底、`pyHome` 含 `PETRI_PY_HOME` 兜底、`localDataDir` = `PETRI_LOCAL_DATA_DIR` → `tempDir` 父目录、`poolSize` = `PY_POOL_SIZE` 默认 2、`runTimeoutMs` = `PY_RUN_TIMEOUT_MS` 默认 30000、`env: process.env`）、`logger: kernel-adapters/lib/logger.js`、`sensitiveEnvKeys: ['PETRI_LOCAL_REQUEST_TOKEN','PETRI_MCP_ENV_KEY']`（W7-03）。
- `host/shared-backend/executors/{index,py-executor,r-executor,py-pool}.js` 改薄 adapter（显式命名导出，消费点 require 路径零迁移；`host/shared-backend/child-env-sanitizer.js` 仍保留给 PTY 等其它消费方）。
- `electron-builder.yml`：`../petri-host-sdk/packages` filter `host-*/**` 已覆盖新包（注释同步为 7 包）。
- `test/impact-map.json` 的 `main-repo-extract` 规则补 host-executors 模式；新增 `test/host-executors-adapter.test.mjs`（3 tests）。

## 验证

- `petri-host-sdk` `npm run check` PASS：verify:versions（7 host + 4 vendored）+ dts-parity（6 冻结包）+ boundary（43 文件 0 违规）+ silent-catch（44/44）+ 38 tests（`kit-check.txt`）。
- `gate:kernel-repo` PASS（kernel 6 / host-sdk 7 / runtime-kit 1 packages）；`test/kernel-repo-pin-gate.test.mjs` 同步（host pin 7 包 + 链接总数按 `*-repo.pin.json` 声明包数动态对账 = 18）（`pin-gate.txt`）。
- Petri 定向 27/27：host-executors-adapter、kernel-repo-pin-gate、w7-03-child-env-sanitization、platform-compat、platform-branch-freeze、block144/146/141（`petri-targeted-tests.txt`）。
- `test:changed` 全绿：Node 296（294 pass / 0 fail / 2 skipped）+ 前端 5 文件（`test-changed.txt`）。
- 静态门禁：`gate:kernel-repo` / `gate:kernel-boundaries` / `quality:knip:check` / `gate:code-size` / `gate:tracked-consistency` / `ui:audit:check` / `quality:lint:ledger` / `gate:arch-cycles` / `gate:silent-catch` / `gate:helpers-placement` / `hygiene:check` / `skills:check` 全 PASS。
- 测试适配（如实登记）：`w7-03` 三个执行器源码锚点改指 kit 真源；`platform-compat` 的 `r-executor.js` 扫描路径改指 kit 真源；`platform-branch-freeze` 基线移除已迁出的 `py-executor.js` / `r-executor.js`（kit 目录为符号链接不被扫描）；`kernel-repo-pin-gate.test.mjs` 的 host 包数与链接总数断言同步为动态对账。

## 未验证 / 边界

- 打包态未重建（E6 核对打包资源布局；如可重建再跑 packaged smoke）。
- 零新第三方依赖；未触碰三仓冻结面 / protocol v1 schema。
- `host/packages/host-executors` 直接 require（绕过 Petri adapter）时不会注入宿主配置（kit 默认空 env/默认 config）；Petri 消费点全部经 `host/shared-backend/executors/*` adapter。
