# artifact-core — 产物内核资产（原 result-studio 目录，产品面已退役）

> **归 core 整理（2026-12-18 · RESULT-CORE-ORGANIZE）**：原 `components/result-studio/` 目录更名为 `components/artifact-core/`（去 Result Studio 产品名，归入 core 产物内核语义）；产品面退役口径不变（BLOCK-522）。本目录仍被产物 viewer、血缘（LineageGraph 等）与选择总线（selectionBus）消费。
>
> - 改名 + import 路径同步，零行为变化；新代码按需直连内核组件，不再新增产品入口。
> - 历史验收/证据见 `acceptance/` 与 `docs/ui-productization-audit.md`。
