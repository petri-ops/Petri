# E5 Copilot UI 抽离报告（MAIN-REPO-EXTRACT-2026-12-17）

- **结论**：`E5 完成`——`host/shared-packages/shared-copilot/` 7 个 TS/TSX 源码文件迁至新独立仓 `../petri-copilot-ui`（`@petri/copilot-ui@0.1.0`，commit `8184f44`，tag `v0.1.0` / `copilot-ui@0.1.0`）；Petri 侧只留 3 个消费点路径更新 + pin/gate + 符号链接，旧目录删除，零视觉/交互/行为变化。

## 迁出源码（真源 → 独立仓）

| 原位置（`host/shared-packages/shared-copilot/`） | 新位置（`../petri-copilot-ui/packages/copilot-ui/`） | 子路径导出 |
| --- | --- | --- |
| `actions.ts`（70） | `src/actions.ts` | `./actions` |
| `actionBus.ts`（90） | `src/actionBus.ts` | `./actionBus` |
| `api-inject.ts`（24） | `src/api-inject.ts`（仅注释包名改 `@petri/copilot-ui`） | `./api-inject` |
| `chat-file-references.ts`（421） | `src/chat-file-references.ts` | `./chat-file-references` |
| `copilotMarkdown.tsx`（896） | `src/copilotMarkdown.tsx` | `./copilotMarkdown` |
| `ActionCard.tsx`（206） | `src/ActionCard.tsx` | `./ActionCard` |
| `error.ts`（16） | `src/error.ts` | `./error` |

## 边界设计（归属裁决 D-5）

- TS/TSX 源码包（`type: module`，无构建步骤），`exports` 7 个子路径显式（无 `*` 通配）；`private: true`；`react` / `react-dom` 仅 `peerDependencies`；零运行时 `dependencies`。
- kit 零宿主/node 导入与字面量（`gate:kit-boundary`：7 src files，仅 react peer 导入 + 相对导入）；平台差异经 `configureApi` / `setFileReferenceFetcher` 注入。
- 独立仓 `npm run check` = `verify:versions`（版本/private/CHANGELOG + `src` 冻结面 `copilotUiFreezeSha256=8f9e498b904e…`）+ `gate:kit-boundary` + `typecheck`（`tsc --noEmit` strict，镜像 frontend tsconfig）+ `test`（8 tests：纯逻辑 node 测试用 Node 24 原生 TS 类型剥离 + 边界/导出面/versions 契约）。
- devDependencies 仅 `typescript` + `@types/react`（dev-only，不进入 Petri 依赖面）。

## Petri 接入

- `host/packages/copilot-ui` → `../../../petri-copilot-ui/packages/copilot-ui` 包级符号链接（`host/packages` 链接 19 = kernel 6 + host-sdk 7 + runtime-kit 1 + pack-kit 1 + shell-kit 2 + skill-kit 1 + copilot-ui 1）。
- `copilot-ui-repo.pin.json`（commit `8184f44` / `@petri/copilot-ui@0.1.0` / `copilotUiFreezeSha256`）+ `scripts/copilot-ui-pin-gate.mjs` + `gate:copilot-ui`（并入 `prebuild` 与 `closeout`）。
- 3 个消费点改引 `host/packages/copilot-ui/src/*`：`frontend/src/App.tsx`（`configureApi`）、`frontend/src/components/copilot/copilotMarkdown.tsx`（re-export）、`frontend/src/lib/chat-file-references.ts`（纯逻辑 + `FileReferenceClickDetail` 类型 + `setFileReferenceFetcher`）；`frontend/vite.config.ts` 注释同步（`resolve.dedupe` React 单实例与 `server.fs.allow` 已覆盖，无需改配置）。
- `host/shared-packages/shared-copilot/` 目录删除；`shared-telemetry` / `shared-pack-assets` 留主仓；`electron-builder.yml` 无需 extraResources（源码经 Vite 打包进 `frontend/dist`）。
- `test/impact-map.json`：`block234-qdomain-p4c-tail` 的 3 个 shared-copilot 路径改指 `host/packages/copilot-ui/src/*`；`main-repo-extract` 规则补 copilot-ui 模式；新增 `test/copilot-ui-pin-gate.test.mjs`（4 tests）。
- `docs/ui-productization-audit.md` 增 `UI-767`（in_progress，纯路径迁移零视觉变化）；`test/knip-baseline.json` 的 3 个 types 键路径随迁；`test/closeout-cleanup-2026-12-15.test.mjs` 的 9 包断言同步为 8 包（shared-copilot 已迁出）+ 注释留痕；`host/README.md` 共享包说明同步。

## 验证

- `petri-copilot-ui` `npm run check` PASS：verify:versions + kit-boundary + typecheck（tsc strict）+ 8 tests（`kit-check.txt`）。
- `gate:copilot-ui` / `gate:kernel-repo` / `gate:runtime-kit` / `gate:pack-kit` / `gate:shell-kit` / `gate:skill-kit` 全部 PASS；`test/copilot-ui-pin-gate.test.mjs` 4/4（`pin-gate.txt`）。
- 前端 `npx tsc --noEmit` PASS；前端 copilot 相关 9 文件 54 tests 全绿（copilotMarkdown / GenUi streaming / SimpleChatMessageRow ×4 / PlanApprovalCard / useAutoFileReferenceRefresh / chat-file-references）。
- `test:changed` 全绿：Node 358（358 pass）+ 前端 21 文件（另全量 466 文件通过）（`test-changed.txt`）。
- 静态门禁：`quality:knip:check` / `quality:types` / `gate:code-size` / `gate:silent-catch` / `gate:arch-cycles` / `gate:helpers-placement` / `gate:tracked-consistency` / `docs:check` / `ui:audit:check` / `hygiene:check` / `skills:check` 全 PASS。

## 未验证 / 边界

- 打包态未重建（E6 执行 `npm run build` 并核对打包资源布局）。
- 零新第三方依赖（Petri 依赖面不变；新仓 devDependencies 仅类型工具）；未触碰三仓冻结面 / protocol v1 schema。
