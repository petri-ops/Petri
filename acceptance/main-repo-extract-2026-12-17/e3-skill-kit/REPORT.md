# E3 Skill Kit 抽离报告（MAIN-REPO-EXTRACT-2026-12-17）

- **结论**：`E3 完成`——技能引擎核心（schema / registry / runtime / sdk / preflight / prefs）抽离至新独立仓 `../petri-skill-kit`（`@petri/skill-sdk@0.1.0`，commit `ef52271`，tag `v0.1.0` / `skill-sdk@0.1.0`）；Petri 侧只留薄 adapter + 集中注入 adapter + pin + 门禁，行为零变化。

## 迁出源码（真源 → 独立仓）

| 原位置（Petri） | 新位置（petri-skill-kit） |
| --- | --- |
| `host/shared-backend/skill-schema.js` | `packages/skill-sdk/src/schema.js`（`./schema`） |
| `host/shared-backend/skill-registry.js` | `packages/skill-sdk/src/registry.js`（`./registry`） |
| `host/shared-backend/skill-runtime.js` | `packages/skill-sdk/src/runtime.js`（`./runtime`） |
| `host/shared-backend/skills-sdk.js` | `packages/skill-sdk/src/sdk.js`（`./sdk`） |
| `host/shared-backend/skill-prefs.js` | `packages/skill-sdk/src/prefs.js`（`./prefs`） |
| `host/shared-backend/skill-preflight.js` | `packages/skill-sdk/src/preflight.js`（`./preflight`） |
| —（新增注入面） | `config.js`（`configure`/`getConfig`/`resetConfig`）+ `prefs-schema.js`（skills-prefs 族默认形状表）+ `index.js` |

## 边界设计（归属裁决 D-3）

- 注入面 `configure({ builtInSkillsDir, resolveInstalledSkillsDir, readInstalledPacks, resolveUserStateDir, prefsSchema, logger })`：
  - `skill-registry` 去掉 `PETRI_USER_DATA_DIR` 直读、`data-paths`/`pack-registry` 直依与 `__dirname/../../resources/skills` 宿主路径；
  - `skill-prefs` 去掉 `shared-config` / `data-paths` 直依（形状表与用户态根由宿主注入；kit 提供 `prefs-schema.js` 默认实现供第二宿主使用）；
  - `skill-runtime` 的 logger 改为注入（默认 console 兼容实现）。
- Petri 专属保留：`.agents/skills` 发现桥、`resources/skills` 内置技能、`src/main/_skills-runtime.js`、IPC、`skill-suggestion-*`、`skill-tools` 等宿主侧。
- kit 零第三方依赖、零 electron/express/宿主字面量（`gate:kit-boundary` 守护；9 src files）。
- 第二宿主样例 `examples/minimal-host/e2e.mjs`：configure → discover → install → prefs disable/enable → execute → uninstall 全链 PASS。

## Petri 接入

- `host/packages/skill-sdk` → `../../../petri-skill-kit/packages/skill-sdk` 包级符号链接（`host/packages` 链接 17）。
- `skill-kit-repo.pin.json`（commit `ef52271` / `skillSdkFreezeSha256 961f933d06ed…`）+ `scripts/skill-kit-pin-gate.mjs` + `gate:skill-kit`（并入 `prebuild` 与 `closeout`）。
- `electron-builder.yml` extraResources：`../petri-skill-kit/packages` → `host/packages`（filter `skill-sdk/**`）。
- 新增 `host/shared-backend/skill-kit-config.js`：集中注入 Petri 宿主值（`resources/skills`、`PETRI_USER_DATA_DIR/skills → ~/.petri/skills`、`pack-registry.readInstalledPacks(resolveDataDir())`、`data-paths.resolveUserStateDir()`、`shared-config/config-schema.js` 作 `prefsSchema` 保持形状单源、`kernel-adapters/lib/logger.js`）。
- 六个 `host/shared-backend/skill-*.js` / `skills-sdk.js` 改薄 adapter（显式命名导出，保证 ESM 动态 import 可静态识别；消费点 require 路径零迁移）。
- `test/impact-map.json` 的 `main-repo-extract` 规则补 skill-kit 模式；新增 `test/skill-kit-pin-gate.test.mjs`（4 tests）。

## 验证

- `petri-skill-kit` `npm run check` PASS：verify:versions + gate:kit-boundary + 8 tests + minimal-host e2e PASS（`kit-check.txt`）。
- `gate:skill-kit` / `gate:shell-kit` / `gate:kernel-repo` / `gate:pack-kit` / `gate:runtime-kit` 全部 PASS（`pin-gate.txt`）。
- Petri 定向测试 80/80 + skill-kit 门禁测试 4/4 + `skills:check` PASS（14 个内置 Skill：5 skill.json + 9 SKILL.md + 7 个领域包 Skill）（`petri-targeted-tests.txt`）。
- `test:changed` 全绿：Node 434（432 pass / 0 fail / 2 skipped）+ 前端 33 文件（`test-changed.txt`）。
- 静态门禁：`gate:kernel-boundaries` / `gate:code-size` / `gate:arch-cycles` / `gate:silent-catch` / `gate:helpers-placement` / `gate:tracked-consistency` / `quality:lint`（0 errors）/ `quality:lint:ledger` / `quality:types` / `quality:knip:check` PASS。
- 测试适配（如实登记）：`block199-config-drift` 的 `skills-prefs` 写面路径改指 kit 真源；`platform-branch-freeze` 基线移除已迁出的 `skill-preflight.js`（kit 目录为符号链接不被扫描）；`a2-console-wave1` 移除 `skill-runtime.js` 目标并修正 HOST-REFACTOR-BF 遗留的两处漂移（`registry.js` console 残留已归零、logger 正则兼容 `.js` 后缀）。

## 未验证 / 边界

- 打包态未重建（E6 核对打包资源布局；如可重建再跑 packaged smoke）。
- 零新第三方依赖；未触碰三仓冻结面 / protocol v1 schema。
