# E1 Pack Kit 抽离报告（MAIN-REPO-EXTRACT-2026-12-17）

- **结论**：`E1 完成`——Pack / 插件 SDK 抽离至新独立仓 `../petri-pack-kit`（`@petri/pack-sdk@0.1.0`，commit `d860f09`，tag `v0.1.0` / `pack-sdk@0.1.0`）；Petri 侧只留薄 adapter/shim + pin + 门禁。

## 迁出源码（真源 → 独立仓）

| 原位置（Petri） | 新位置（petri-pack-kit） |
| --- | --- |
| `host/shared-backend/pack-sdk.js` | `packages/pack-sdk/src/pack-sdk.js`（SDK 面 `.`） |
| `host/shared-backend/pack-registry.js` | `packages/pack-sdk/src/registry.js`（`./registry`）+ `manifest.js`（共享原语破循环） |
| `host/shared-backend/pack-semver.js` | `packages/pack-sdk/src/pack-semver.js` |
| `host/shared-backend/plugin-sdk.js` | `packages/pack-sdk/src/plugin.js`（`./plugin`） |
| `host/shared-backend/plugin-lifecycle-audit.js` | `packages/pack-sdk/src/plugin-lifecycle-audit.js` |
| `host/shared-packages/shared-pack-assets/index.js` | `packages/pack-sdk/src/assets.js`（`./assets`） |

## 边界设计

- `kernelVersion` 改为 `configure({ kernelVersion })` 注入（kit 默认取本包版本；Petri adapter 注入根 `package.json` 版本 `0.0.7`，行为与迁移前一致）。
- 发现面留宿主：kit 只提供 `discoverPacksInDirs(dirs)` 纯函数；`projectRoot`（兄弟仓 `../petri-pack-bio` / `resources/built-in-packs`）与 `PETRI_PACK_DIRS` 解析留在 `host/shared-backend/pack-registry.js` adapter。
- kit 零第三方依赖、零 electron/express/宿主字面量（`gate:kit-boundary` 守护，含 exports 显式校验）。

## Petri 接入

- `host/packages/pack-sdk` → `../../../petri-pack-kit/packages/pack-sdk` 包级符号链接（`host/packages` 链接 13 → 14）。
- `pack-kit-repo.pin.json`（commit `d860f09` / `packSdkFreezeSha256 4caf0c3f85e9…`）+ `scripts/pack-kit-pin-gate.mjs` + `gate:pack-kit`（并入 `prebuild` 与 `closeout`）。
- `scripts/kernel-repo-pin-gate.mjs`：其它独立仓 pin 声明的链接交由各自 pin gate 校验，不误判为未声明。
- `electron-builder.yml` extraResources：`../petri-pack-kit/packages` → `host/packages`（filter `pack-sdk/**`）。
- `host/shared-backend/{pack-sdk,pack-registry,pack-semver,plugin-sdk,plugin-lifecycle-audit}.js` 与 `host/shared-packages/shared-pack-assets/index.js` 改为薄 adapter/shim。
- `test/impact-map.json` 新增 `main-repo-extract` 规则；新增 `test/pack-kit-pin-gate.test.mjs`。

## 验证

- `petri-pack-kit` `npm run check` PASS：verify:versions + gate:kit-boundary + 11 tests + minimal-host e2e PASS（`kit-check.txt`）。
- `gate:pack-kit` PASS（`pin-gate.txt`）；`gate:kernel-repo` / `gate:runtime-kit` PASS。
- Petri 定向测试 43/43 PASS（`petri-targeted-tests.txt`：pack-kit-pin-gate 4 + upg-p2-01 + pack-registry + plugin-sdk + upg-p2-02 + block211-pack-dirs）。
- 静态门禁：`gate:kernel-boundaries` / `gate:code-size` / `quality:knip:check` / `quality:lint:ledger` / `quality:types` / `gate:arch-cycles` / `gate:silent-catch` / `gate:helpers-placement` PASS。

## 未验证 / 边界

- 打包态未重建（E6 核对打包资源布局；如可重建再跑 packaged smoke）。
- 零新第三方依赖；未触碰三仓冻结面 / protocol v1 schema。
