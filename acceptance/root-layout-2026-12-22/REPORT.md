# ROOT-LAYOUT-2026-12-22 · 根目录架构归类（P0 + P1）

- **工作包**：`ROOT-LAYOUT-2026-12-22`（轻量包 · 单包串行）
- **owner 发令**：2026-12-22「P0 立一个轻量包先做（先归档/更新引用/门禁全绿），P1 也整了」
- **状态**：`completed`
- **truthDomain**：`root-layout`
- **基线**：`main@356ee3ad5`（LARGE-FILE-OPT 收口）
- **依赖**：零新依赖；零行为改动

## P0 · 消除根目录真实歧义

| 原路径 | 去向 | 说明 |
| --- | --- | --- |
| `model3d/abs-enclosure-120x80x30.scene3d.json` | `resources/model3d/samples/` | 2 个 SceneSpec 样本并入现有 samples；根 `model3d/` 删除；`.gitignore` 移除根 `model3d/runs`、`model3d/bom` 旧规则 |
| `model3d/enclosure-120x80x30-wall2p5.scene3d.json` | `resources/model3d/samples/` | 同上 |
| `data/decision-config.json` | `acceptance/root-layout-2026-12-22/archive/decision-config.json`（归档留证后删除） | dev 运行时状态不再入源码根；`decision-config.js` 默认路径改为 `.petri-dev-user-data/data`（gitignore）；`scripts/block118-dev-suggest-run.mjs` 去掉根 `data/` 回落；`restart-dev-stack.sh` 注记同步 |

## P1 · icons 归入 build/

- `icons/` → `build/icons/`（34 文件 4.2MB；打包目标仍为 `Resources/icons/`，只改源路径）。
- 引用同步：`electron-builder.yml`（icns/ico 源路径）、`build/afterPack.js`（`iconsSrc = path.join(__dirname,'icons')`）、`src/main/desktop-shell.js`（dev 兜底路径）、`src/main/_window-create.js`（窗口图标）、`test/brand-icon-integration.test.mjs`、`test/icons-pack-resources.test.mjs`、`test/impact-map.json`（`icons/**` → `build/icons/**`）。

## 证据与验证

- 迁移清单：`MIGRATION-MANIFEST.json`（from/to/sha256/baseCommit/restore）；`archive/decision-config.json`（4KB 原文留证）。
- HK-01：`test/root-layout.test.mjs`（根目录消失/新位置就位/引用同步/影响图规则）。
- 回归：brand-icon-integration、icons-pack-resources、decision-config 相关测试（block111/112/116/119/199/201）；`docs:check`/`docs:reconcile`/`ui:audit:check`/`hygiene:check`；`npm run closeout` 全绿（`closeout-summary.txt`）。
- 未做（按建议保留）：`test/`、`evals/`、`sidecars/`、`resources/` 不动（引用面大、零架构收益）。
