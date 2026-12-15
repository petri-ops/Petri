# UPG-P0-04 工具契约逐条归类与删除候选（不删工具；删减须 owner 裁决）

- 日期：2026-12-15；基线：`main@28497895b`；机读逐条证据：[UPG-P0-04-TOOL-TRIAGE.json](./UPG-P0-04-TOOL-TRIAGE.json)；分层真源：[`core/petri-server/agent-tools/tool-surface-tiers.js`](../../core/petri-server/agent-tools/tool-surface-tiers.js)；校验命令：`node scripts/tool-contract-triage.mjs --check`。
- 约束：本包**不删任何工具、不改模型可见 schema、不增 prompt 字符**；124 工具数量与 `test/model-surface-baselines.json`（124 / 69,842；实测 69,765）保持不变。删除须 owner 逐条裁决（plan 红线 W10-06 边界）。

## 1. 现读盘点

- `TOOL_DEFS` **124** 个唯一工具；`DOMAIN_TOOL_DEFS` 19 域合计 124；`WORKSPACE_TOOL_DEFS` 26；`TOOL_REGISTRY` 124（defs↔handler↔contract 构建期互查）；`TOOL_METADATA` 125（含仅 MCP 面 `skill_execute`）；MCP registry 另有 3 个 Skill MCP + 18 `ide_*` + 动态插件工具，不并入 124。
- 物理归属：核心 `agent-tools/tool-defs/` **77** + 领域包 `packs/` **47**（result-studio 18 / model3d 12 / computer 9 / media(generate) 4 / svg 2 / godot 2）；`result_summary`、`result_annotations_list` 定义在 session 域、handler 在 `packs/result-studio/`（`handlerPack` 已标）。
- 现有按需加载：`domain-availability` 只对 model3d/godot/generate 3 域做探针裁剪（fail-open、60s TTL、`PETRI_TOOL_DEFS_FULL=1` 可强制全量）；`knowledge-console` 白名单 15；`tool-router` 默认启用（Jev 两跳，`TOOL_FAMILIES` 9 域+all）；`tool-filter` / `runtime-policy` 做 allow/deny。**无通用 pack/tier 字段**，本包新增 sidecar 标注（不改运行期投影）。

## 2. 分层结果（124 全覆盖）

| tier | 数量 | 判据 | 说明 |
|---|---:|---|---|
| `golden-core` | **53** | prompt 点名 27 ∪ dev DB 调用 37 ∪ eval tool_used 7 ∪ 编排/目标/技能/提问内核补齐 | 高调用头部全在：workspace 8（1,734/1,887=91.9%）、read_image/todo_write/run_tool/model3d_*、spawn_agent 等；最终裁剪留给 UPG-P0-05 实测 |
| `domain-pack` | **69** | 其余工具，按域/pack 归属 | RS legacy 15、model3d 5、computer 8、knowledge 14、browser 6 等；不是“无用”，是领域能力/按需面 |
| `compat-legacy` | **2** | dev 0 调用 + 无工具层测试 + 无 eval/prompt 消费 + 依赖 legacy 表/无包提供能力 | `generate_methods`、`verify_state`（仅标注，未删） |

- pack 分布：`core` 77、`result-studio` 18、`model3d` 12、`computer` 9、`media` 4、`svg` 2、`godot` 2。
- 使用证据口径：本机 dev DB `task_events(event_type='tool_call')` 1,887 次 / 38 个名称（37 在契约内 + 1 契约外旧名 `exec`）；87 个契约工具窗内 0 调用；eval/验收显式 `tool_used` 7 个；prompt/runner 点名 27 个。**dev DB 是单人开发窗口，不等于全量遥测**；无调用 ≠ 无价值。
- 全量逐条：`tier / domain / pack / handlerPack / readOnly / riskLevel / sideEffect / promptMentioned / evalUsed / devCalls / tierBasis / deletionCandidate` 见 JSON 的 `tools[124]`。

## 3. 不做删除的标注/后续方案（本包已落地可做的部分）

1. **契约分层真源**：`tool-surface-tiers.js` 显式标注 53/69/2 + pack 归属 + 删除候选；`tool-contract-triage.mjs --check` 机械校验覆盖/无漂移（124 全覆盖、列表无未注册项）。
2. **按需加载后续**（待 owner 裁决，不本包改行为）：把 `domain-availability` 从 3 域硬编码扩为 manifest/触发条件驱动；`TOOL_FAMILIES` 扩到 19 域；`tool-router` 过期“默认关”注释修正。当前保持 fail-open 与审计开关不变。
3. **只读/风险标注可见化**（后续）：复用已有 `TOOL_METADATA`（readOnly 54、sideEffect 五档、riskTier）；不进模型 schema。
4. **顺手清理（非删工具，未做/评估）**：`generate.*` 4 个 `function.returns` 无消费者；`skill_discover` 参数面分叉；`computer_close` 未进 block48 8 工具硬编码列表；`browser` 域 media 工具归属错位。

## 4. 需 owner 裁决的删除候选（本包未删）

| 候选 | tier | 逐条证据 | 风险 | 建议 |
|---|---|---|---|---|
| `generate_methods` | compat-legacy | dev 0/1887；无 handler/工具测试；eval/flow/验收 0；prompt 0；依赖 legacy `analyses`（dev DB 0 行）与无包提供 `provides.methods` | 中：历史 analysis 用户/RS 域 18→17；基线/标签/文档连带 | 第一候选；先观察，待 W8-20/W10-06 裁决 |
| `verify_state` | compat-legacy | dev 0；测试 0；eval/flow/验收 0；prompt 0（W10-08 删指令）；handler 查 legacy 表 | 中：旧会话/自定义 prompt；session 14→13；5 种 kind legacy 语义 | 第二候选；确认无外部依赖后再删 |
| `computer_close`（观察，非删除候选） | domain-pack | dev 0；block48 8/8 硬编码未含；仅 Windows sidecar verb 测试提及 | 中低：Windows 关窗能力；computer 9→8 | 建议保留为 `platform=win32` 受限工具并补测 |

- 明确不列删除候选：`read_agent_journal`（窗内 1 次实调 + helper 测试）、`mcp_authenticate`（handler 测）、`browser_connect/act`（eval）、`plan/run_tool`、RS context 链（prompt+验收）、RS legacy 8 件（owner 2026-12-09 已裁工具面保留、g0-rs-p3 RS-P3-18 显式断言、W8-20 关联 3D/学习链）。
- 其他零调用但底层有测/领域能力：`browser_status/disconnect`、`knowledge_space_impact/rename`、`workspace_worktree_*` → 不建议删，可补工具层契约测或归 domain-pack 按需加载。

## 5. 最小裁决集

1. 是否允许以「tier + pack 标注 + 按需加载」替代硬编码 3 域裁剪（不改 124 工具与策略语义）？
2. 是否批准 `generate_methods`、`verify_state` 进入观察/退役流程（逐条证据见上）？
3. 大版本依赖维持只评估不升级；同 major 26 项是否排维护批（见 [UPG-P0-04-DEPS-EVALUATION.md](./UPG-P0-04-DEPS-EVALUATION.md)）？
