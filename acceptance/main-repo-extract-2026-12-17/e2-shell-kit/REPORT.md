# E2 Shell Kit 抽离报告（MAIN-REPO-EXTRACT-2026-12-17）

- **结论**：`E2 完成`——本地后端所有权/监督/端口守卫 + Electron 安全面抽离至新独立仓 `../petri-shell-kit`（`@petri/electron-backend@0.1.0` + `@petri/electron-security@0.1.0`，commit `fbfd979`，tag `v0.1.0` / `shell-kit@0.1.0`）；Petri 侧只留薄 adapter/shim + pin + 门禁，行为零变化。

## 迁出源码（真源 → 独立仓）

| 原位置（Petri） | 新位置（petri-shell-kit） |
| --- | --- |
| `src/main/backend-ownership.js` | `packages/electron-backend/src/backend-ownership.js` |
| `src/owned-backend-supervisor.js` | `packages/electron-backend/src/supervisor.js` |
| `src/main/backend-proc-manager.js` | `packages/electron-backend/src/backend-proc-manager.js`（工厂 `createBackendProcManager(deps)`） |
| `src/main/_backend-ports.js` | `packages/electron-backend/src/backend-ports.js`（`selectBackendPorts` 参数化 serviceName/端口） |
| `host/server/port-guard.js` | `packages/electron-backend/src/port-guard.js` |
| `host/shared-backend/ready-signal.js` | `packages/electron-backend/src/ready-signal.js` |
| `src/main/csp-config.js` | `packages/electron-security/src/csp-config.js`（schemes 注入） |
| `src/main/external-url-policy.js` | `packages/electron-security/src/external-url-policy.js` |
| `src/main/subframe-navigation.js` | `packages/electron-security/src/subframe-navigation.js`（genUiScheme / trustedOrigins / adjudicate 注入） |
| `src/ipc/_ipc-trust.js` | `packages/electron-security/src/ipc-trust.js`（`createIpcTrust({ envKey*, isLoopbackHttpOrigin })`） |
| `src/ipc/_ipc-trace.js` | `packages/electron-security/src/ipc-trace.js`（trace/metrics/ridField 注入） |
| `src/main/security-hardening.js` | `packages/electron-security/src/security-hardening.js`（CHANNELS/分级/白名单/scheme 注入） |

## 边界设计

- 注入面显式化：Electron `app`/`session`/`webContents`/`shell`、`env`、`resolveCore`、`NODE_BIN`、`spawn`、`keychainBridge`、`traceRid`、`PETRI_*` env 键名、`x-petri-local-request-token`、`__petriRid`、`persist:petri-browser`、`petri-genui` 等宿主字面量全部留在 Petri adapter；kit 源码零 electron/宿主字面量（`gate:kit-boundary` 守护）。
- 宿主默认值保留在 adapter：`WEBVIEW_PARTITION_ALLOWLIST`、`ENV_KEY_TRUSTED_ORIGINS`、`isLoopback` 谓词（`env-coordinator.isLoopbackHttpOrigin` 单源）、`evaluateAttach`（`runtime-detach` 单源）。
- kit 零第三方依赖；`verify:versions` 校验两包版本与 `packages/<pkg>/src` 冻结面 sha（`9575f096443a…`）。
- 第二宿主样例 `examples/minimal-host/e2e.mjs`（fake app）：ownership → supervisor no-retry → IPC trust guard → CSP 全链 PASS。

## Petri 接入

- `host/packages/electron-backend`、`host/packages/electron-security` → `../../../petri-shell-kit/packages/<pkg>` 包级符号链接（`host/packages` 链接 16）。
- `shell-kit-repo.pin.json`（commit `fbfd979` / `shellKitFreezeSha256 9575f096443a…`）+ `scripts/shell-kit-pin-gate.mjs` + `gate:shell-kit`（并入 `prebuild` 与 `closeout`）。
- `electron-builder.yml` extraResources：`../petri-shell-kit/packages` → `host/packages`（filter `electron-*/**`）。
- Petri 侧 12 个文件改薄 adapter/shim：shim 以显式命名导出（保证 ESM 动态 `import` 可静态识别，修复 `block405-l1-security` L1-3）；adapter 保留旧导出面与默认值。
- `test/impact-map.json` 的 `main-repo-extract` 规则补 shell-kit 模式；新增 `test/shell-kit-pin-gate.test.mjs`（4 tests）。
- 兼容 shim `src/main/backend-ownership.js`、`src/owned-backend-supervisor.js` 无运行时消费者但保留旧路径（文档/历史引用指向），按 `knip-ratchet --allow-grow` 定性登记保留因由（`test/knip-baseline.json` 新增 2 键）。

## 验证

- `petri-shell-kit` `npm run check` PASS：verify:versions + gate:kit-boundary + 15 tests + minimal-host e2e PASS（`kit-check.txt`）。
- `gate:shell-kit` / `gate:kernel-repo` / `gate:pack-kit` / `gate:runtime-kit` 全部 PASS（`pin-gate.txt`）。
- Petri 定向测试 112/112 + shell-kit 门禁测试 4/4 PASS（`petri-targeted-tests.txt`：block405-l1-security、block520-p1-observability、block520-p2-control、nso-w2-ipc-trust、m5a-production-wiring、runtime-attach、item98-backend-proc-manager、w7-09-safestorage-key-bridge、w8-17-dead-gates、block199-config-drift、block409-l5-structure、block520-a-supervisor-l2、harness-a5-external-supervisor、runtime-dual-port、electron-security-assertions、post-h9-k6-security）。
- `test:changed` 全绿：Node 613（611 pass / 0 fail / 2 skipped）+ 前端 38 文件 198 tests（`test-changed.txt`）。
- 静态门禁：`gate:kernel-boundaries` / `gate:code-size` / `gate:arch-cycles` / `gate:silent-catch` / `gate:helpers-placement` / `gate:tracked-consistency` / `quality:lint`（0 errors）/ `quality:lint:ledger` / `quality:types` / `quality:knip:check` PASS。
- 测试适配（如实登记）：4 个源码锚点测试改读 kit 真源（item98 proc-2、m5a W6×2、w7-09 ENV_KEY_NAME、w8-17 flushLogs）；`block405` L1-3 修复 shim 的 ESM 命名导出识别；`subframe-navigation` adapter 保留「preventDefault 对子框导航无效」事实注释；`test/m6-engineering-debt.test.mjs` 巨型文件断言同步 F2/F3 拆分后现状（既有漂移，E2 首次触发 test:changed 时发现）。

## 未验证 / 边界

- 打包态未重建（E6 核对打包资源布局；如可重建再跑 packaged smoke）。
- 零新第三方依赖；未触碰三仓冻结面 / protocol v1 schema。
