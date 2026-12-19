# CROSS-LAYER-STABILITY-2026-12-19 S-05 收口报告

- 工作包：CROSS-LAYER-STABILITY-2026-12-19（动态包 · planned · S-05 单条发令）
- 用户发令：2026-12-19「可以的 直接搞完 S02-08」
- 基线：HEAD = origin/main = `ecd82400b`（S-02 收口后，工作区干净）
- 范围：frontend `@/` 别名解析下 3 个真实环消除 + `pages/project-workspace` 公共 barrel 归位

## 1. 红态实测（Tarjan SCC，@/ 别名解析）

`test/cross-layer-stability-2026-12-19.test.mjs` 新增前端图扫描（相对 + `@/` 解析，排除 .css/.json/测试文件，Tarjan SCC）→ 修复前命中 3 环（与审计 §3-B 一致）：

1. `lib/events.ts | lib/selectionBus.ts`
2. `lib/model-catalog.ts | hooks/useAiSettings.ts`
3. `components/workspace-panels/RightPanel.tsx | pages/project-workspace.tsx`

红态：`s05-hk01-red.txt`（10 pass / 3 fail）。

## 2. 修复（8 文件，行为不变）

| 环 | 修复 |
| --- | --- |
| events ↔ selectionBus（类型边） | `SelectionBusState` 接口外迁新模块 `frontend/src/lib/selection-bus-types.ts`；`events.ts` 改引类型模块；`selectionBus.ts` `export type { SelectionBusState }` 兼容旧导入 |
| model-catalog ↔ useAiSettings（类型边） | `ChatModelPreset` 接口外迁 `lib/model-catalog.ts`（纯类型/纯决策层）；`useAiSettings.ts` re-export 类型兼容；`EMPTY_MODEL_CATALOG`/`ModelCatalogState` 仍来自 model-catalog |
| RightPanel ↔ project-workspace（值边 + barrel） | `RightPanel.tsx` 改直引子模块（`project-workspace/types`、`/EmptyResult`、`/RightFileTree`、`/BrowserPanel`）；`project-workspace.tsx` 删除全部组件/类型 re-export（页面只导出 `ProjectWorkspace`）；`DesktopSettingsPanel.tsx` 的 `TerminalPanel` 改直引 `project-workspace/TerminalPanel` |

测试同步：`RightPanel.test.tsx` / `RightPanel.wave0c.test.tsx` / `RightPanel.sidechat.test.tsx` 的 `vi.mock('@/pages/project-workspace')` 拆为子模块 mock（`EmptyResult` / `RightFileTree` / `BrowserPanel`）。

## 3. 契约测试（HK-01 红→绿）

追加 3 断言（S-01 5 + S-09 4 + S-02 1 + S-05 3 = 13）：

1. 前端无环（@/ 别名解析 + Tarjan SCC）；
2. `pages/project-workspace` 不再被当公共 barrel（App.tsx 与页面自身除外无 `from '@/pages/project-workspace'`；页面无 `export {`；events 不 import selectionBus；model-catalog 不 import useAiSettings）；
3. 台账回写 + 证据落盘。

绿态：`s05-hk01-green.txt`（13/13 PASS）。

## 4. 影响面 / 红线

- 前端 8 文件（7 改 + 1 新增类型模块）+ 3 测试文件；零行为变化（类型 re-export 兼容；组件直引同一实现）；零新依赖。
- 未动 server / 独立仓 / pin / 门禁基线；未放宽任何门禁；未动 UI 语义（UI 台账 N/A）。
- 动态包 status 仍 `planned`（S-03、S-04、S-06、S-07、S-08 进行中）。

## 5. 验证

- HK-01 13/13（红→绿）；前端 `tsc --noEmit` PASS；定向 vitest：10 文件 68/68 + DesktopSettingsPanel 40 文件 164/164；`docs:check` / `docs:reconcile` / `ui:audit:check` / `hygiene:check` / `closeout` 全绿见 `s05-closeout.txt`（报告级既有红 quality:perf / quality:ear 如实登记）。

G0 永久 maintained · G1 进行中（六序按令推进）。
