---
name: petri-ui-design
description: Use when designing, reviewing, or refactoring Petri's own UI/UX, or producing a design brief, state matrix, reference analysis, or Gen UI prototype. 适用于 Petri 界面设计/评审/重构。
---
归属（2026-12-15 H5 新结构）：Petri 宿主专用


# Petri UI Design

Quiet, token-governed, state-complete, verifiable. **Internal mode** = Petri's own UI; **Product mode** = user-facing design workflow. Taste never overrides canonical rules.

## Governing sources

1. `docs/design-charter.md` — font scale, color budget, border, motion, controls.
2. `docs/ui-design-acceptance-checklist-v1.md` — eight states, geometry checks, long content, scorecard.
3. `docs/ui-productization-audit.md` — UI debt + evidence; no `verified` without live evidence.
4. `frontend/src/styles/theme-token-contract.test.ts` — token ratchets; `$petri-css-theme` — CSS pitfalls.
5. `resources/design-context/` — `design-context.json`, `ia-map.json`, `visual-consistency.json`, `responsive-a11y.json`, `performance-trust.json`; hashes in `manifest.json`; drifted = fail-closed.

## Workflow

1. **Classify** — 自家 UI → Internal mode（UI ledger / issue anchor）；设计产物 → Product mode, `references/design-brief-template.md`；参考 → `references/reference-analysis.md`（禁复制）；原型 → `visualize` Skill / Gen UI 规则，不引新 runtime。
2. **Context pack** — canonical 模块 + 用户目标；状态矩阵（`references/module-state-matrix.md`）：主次动作、焦点顺序、窄/空/错/载入；决策标 canonical-bound / U-ruling / E；候选见 `references/tool-adoption-matrix.md`；zero new dependencies。
3. **Smallest checkable artifact** — brief：目标/非目标、层级、状态矩阵、token/组件映射、交互/键盘、反例、许可说明、验证计划（static / mechanical / human-eye）。
4. **Verify first** — `theme-token-contract`、UI audit、定向测试、`dev-verify`；`references/review-checklist.md`；静态分只取自当前产物，绝不代 human-eye。观感零代签 + 偏好预审闭环 canonical 见 `AGENTS.md`（用户偏好段）；无偏好裁决标 `pending_human_eye`，不得签署。

## Hard rules

No second color/font/token system; no ratchet widening without a recorded user ruling; motion only for feedback or state change; no external UI library replacing `SimpleChat` or a product runtime without a BLOCK ruling; no brand/logo/copy/illustration/layout copying; no `verified` from static evidence alone; record external licenses + sources.

## 工作台操作验收

- 先截一张静止画面。应能分别找到刚交付的文件、当前运行的动作及可以接手的入口。流式追加不重播容器入场，阅读历史时保留滚动位置。停止操作在窄栏也须键盘可达。
- 审批前同时给出对象、写入范围和拒绝后果。结束时能从摘要追到工具记录、耗时和用量。缓存读数标明来自上次运行，未知成本不得写成零。
- 局部反馈沿用宪章 D6。浮层从触点附近短距离显现，关闭立即解除遮挡。拖拽过程中不补间，松手后才收束。中途反向、快速重开、系统减弱和应用内减弱各测一次，动作结果不得依赖动画事件。
- 在真实窗口逐次按 Tab、Enter、Escape，检查名称、展开关联、可见焦点、关闭回位与主动移焦。只读提示避免逐字播报。颜色以外保留文字或形状，检查强制色、窄屏和放大时焦点未被裁剪。
- 复查改动行的全属性过渡、硬编码色、失效资源和缺少静态终态的动画。主题契约约束 token，交互用行为测试和截图单独验收。
