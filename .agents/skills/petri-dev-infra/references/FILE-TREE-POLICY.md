# 文件树纯净策略（File Tree Policy）

> 自包含：界定仓库各区域生命周期与纯净标准。门禁管检测，本文件管判据（什么该留/归档/何时清理）——**处置由人裁决**。

| 区域 | 性质 | 生命周期 |
| --- | --- | --- |
| 仓库根 | 入口面 | 只放入口与配置；临时文件/构建碎片即删 |
| `docs/` | 治理圈 | 全量登记 DOC-REGISTRY；过期文档走 docs:reconcile 候选 → 人裁决 → `docs/archive/` |
| `scripts/` | 可执行资产 | 见下方判据 |
| `acceptance/` | **受保护证据** | 永不按普通文档清理；按包组织，证据 JSON/PNG 永久保留 |
| `.agents/skills/` `.claude/skills/` | Agent 资产与路由 | 死链即删；新链接必须相对路径（禁绝对机器路径） |

## scripts/ 生命周期判据

1. **可复跑验收脚本**（`*-live.cjs`、harness 等）——证据链一部分，**保留**：可重复执行 + 断言可复核 + 证据落 `acceptance/`；义务=保持 impact-map 登记与可运行状态。
2. **一次性 driver/setup/probe**——**可归档**：前置=工作包已收口 + 结论性证据已落 `acceptance/`；动作=移入 `scripts/archive/`（保留 git 历史）或经用户裁决删除，并从 impact-map 规则 patterns 移除。`scripts/archive/**` 不被 script 分类规则覆盖是预期行为；恢复时移回 `scripts/` 并重新登记。

## 与门禁的分工

`hygiene:check` 检出死链与临时残留（fail-closed）；`docs:reconcile` 列归档候选（advisory）；本文件给「检出之后怎么判」的判据——任何自动清理都不被允许（护栏先例：误删事故）。
