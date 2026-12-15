# UPG-P0-04 依赖过时评估清单（只评估、不升级）

- 日期：2026-12-15；命令：`npm run deps:outdated`（`scripts/deps-outdated-report.mjs`，report-only）+ `npm outdated --json --long` 三树只读采样。
- 机读快照：[UPG-P0-04-DEPS-EVALUATION.json](./UPG-P0-04-DEPS-EVALUATION.json)（60 行：root 24 / frontend 31 / core/petri-server 5）。
- **未升级任何依赖、未改 package.json / package-lock.json / lockfile；0 新依赖**。大版本一律待 owner 按 `DEPENDENCY-CHANGE-CHECKLIST` 逐项裁决。

## 1. 汇总

| 树 | 过时 | 同 major 可更新 | 大版本需裁决 |
|---|---:|---:|---:|
| root | 24 | 7 | 12 |
| frontend | 31 | 18 | 10 |
| core/petri-server | 5 | 1 | 4 |
| **合计（行）** | **60** | **26** | **26（跨三树去重 18 个包）** |

另有 8 行「同 major 但 wanted=current」（不随 `npm update` 变，需要单独评估）：`@fugood/whisper.node`、`node-pty`、`occt-wasm`、`sherpa-onnx-node`、`three`、`@types/three`、`knip`、`unzipit`（多为 native / 预发布 / CAD 内核；建议同批持有者评估，不擅升）。

> 口径变化说明：W8-18（2026-12-08）为 54 过时 / 17 大版本；本轮 60 / 18（新增工具链/构建依赖过时），数量上升属时间推移，非本包引入。

## 2. 大版本（18 个不同包 / 26 行；仅评估）

| 包 | 树/类型 | 当前 → 最新 | 风险 | 建议 |
|---|---|---|---|---|
| electron | root / dev | 44.7.0 → 45.7.0 | 高：桌面壳 API/ABI、native rebuild、打包/签名链 | 单独立包升级 |
| better-sqlite3 | root+server / deps | 12.11.1 → 13.2.0 | 高：native ABI + DB 兼容、双树同版约束 | 待 Electron/Node ABI 矩阵后单独评估 |
| typescript | root+frontend / dev | 5.9.3 → 7.0.2 | 高：type/lint 门禁、typescript-eslint 兼容 | 暂缓；先评估 6.x/7 破坏面 |
| react + react-dom | root dev + frontend deps | 18.3.1 → 19.3.1 | 高：框架主版本、测试环境、root/frontend 对齐 | 成对升级，单独立包 |
| @types/react / @types/react-dom | root+frontend / dev | 18.3.31→19.3.4 / 18.3.7→19.3.0 | 中高：必须与 React 19 同步 | 跟随 React 批 |
| pdfjs-dist | frontend+server / deps | 4.10.38 → 6.5.438 | 中高：PDF 解析/渲染、安全、三树同版 | 双树同步评估 |
| express | server / deps | 4.22.2 → 5.3.0 | 中高：路由/中间件行为、全量路由测试 | 单独立包 + 路由回归 |
| uuid | root+server / deps | 9.0.1 → 14.0.3 | 中：ESM/exports/CJS require 兼容 | 核对 require 链后单独评估 |
| eslint | root / dev | 9.39.5 → 10.17.0 | 中：配置/插件/抑制文件迁移 | 随 lint 债批评估 |
| @xyflow/react | frontend / deps | 12.12.0 → 13.1.0 | 中：DAG 画布组件行为 | 单独立包 + 前端快照 |
| react-markdown | frontend / deps | 9.1.0 → 10.1.0 | 中：Markdown 渲染链 | 单独立包 |
| happy-dom | frontend / dev | 20.14.5 → 21.0.4 | 中：Vitest 测试环境 | 随 vitest 批 |
| @testing-library/jest-dom | frontend / dev | 6.9.1 → 8.0.0 | 中低：test matcher | 先同 major 6.10.0，再评估 8 |
| @electron/asar | root / dev | 3.4.1 → 4.3.4 | 中：打包/资源权重门 | 随 Electron 批 |
| @electron/notarize | root / dev | 2.5.0 → 3.1.2 | 中：签名/公证（G1 可选外部采购） | 随 Electron/发布批 |
| qrcode-generator | root / deps | 1.4.4 → 2.0.4 | 低：二维码展示 | 可低优先单独评估 |

## 3. 同 major 可更新（26 行；建议排维护小批，不本包执行）

- **root（7）**：`@electron/rebuild 4.1.0→4.2.1`、`@modelcontextprotocol/sdk 1.29.0→1.32.2`、`dependency-cruiser 18.3.1→18.9.1`、`electron-builder 26.15.3→26.18.0`、`eslint-plugin-security 4.0.1→4.2.1`、`globals 17.12.0→17.15.0`、`typescript-eslint 8.70.0→8.76.0`
- **core/petri-server（1）**：`multer 2.1.1→2.5.0`
- **frontend（18）**：`@codemirror/commands`、`@codemirror/lang-java`、`@codemirror/lang-markdown`、`@codemirror/lang-yaml`、`@codemirror/language`、`@codemirror/legacy-modes`、`@codemirror/lint`、`@codemirror/merge`、`@codemirror/state`、`@codemirror/view`、`@lezer/highlight`、`@testing-library/react`、`@vitejs/plugin-react`、`highlight.js`、`react-router-dom`、`tsx`、`vite`、`vitest`（current→wanted 见 JSON）。

## 4. Owner 裁决点（本次未代裁）

1. 大版本是否维持「只评估不升级」；若排期，按单包/小批 + `DEPENDENCY-CHANGE-CHECKLIST` 四问 + lockfile diff 审。
2. 同 major 26 项是否排维护批（建议独立小批，不混产品包）。
3. 8 个 wanted=current（native/预发布/CAD 内核）是否先做兼容性 spike。
