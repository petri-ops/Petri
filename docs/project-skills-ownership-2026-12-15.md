# Petri Project Skills 与技能文档归属盘点（2026-12-15 · H5 新结构）

> 状态：`reference`（HOST-SDK-H5 附带盘点；不改运行时代码/不改既有技能语义，只标注新结构归属并清理过期误导状态）
> 新结构三分类：**Petri 宿主专用** / **迁去内核仓** / **共享**。

## 1. Project skills（`.agents/skills/`，7 项）

| Skill | 归属 | 依据 / 处置 |
| --- | --- | --- |
| `petri-project-governance` | **Petri 宿主专用** | Petri 仓库计划/收口/AUDIT-LOG/registry/handoff 治理；留宿主，不迁移 |
| `petri-css-theme` | **Petri 宿主专用** | Petri 海军蓝 token 阶梯与前端 CSS 门禁；留宿主 |
| `petri-ui-design` | **Petri 宿主专用** | Petri design charter/UI 台账/设计上下文；留宿主 |
| `petri-dev-infra` | **共享** | 流程/脚本/模板工具包；`PORTING.md` 供独立内核仓/其他宿主复用模板，npm 命令/paths 留宿主接线 |
| `petri-code-review` | **共享** | 七维度评审方法跨仓共用；Petri 门禁/台账接线留宿主 |
| `aesthetic-atlas` | **共享** | 跨产品视觉原则；Petri Desktop 设计章程/token 为宿主覆盖 |
| `capability-intake` | **共享** | 外部能力内化流程可复用；Petri 候选池/AUDIT-LOG 红线为宿主接线 |

> 每个 `SKILL.md` 顶部已加 2026-12-15 H5 归属标注；`.claude/skills` 与 `.codebuddy/skills` 发现桥仍为同名相对符号链接（零副本）。

## 2. 技能相关文档（`docs/`）

| 文档 | 归属 | 现状 / 清理 |
| --- | --- | --- |
| `docs/architecture/skills-architecture.md` | **迁去内核仓（通用 Skills 分层/契约）** | 状态由 `Draft → Active` 更新为 Active（历史架构设计；实现现状指向 `core/shared-backend/skill-*.js` + `resources/skills/manifest.json`）；Petri 宿主实现/内置领域内容留宿主 |
| `docs/skills-schema.md` | **迁去内核仓（通用 Skill manifest 契约）** | 清除过期「设计稿（待实现）」状态标注；契约参考 + 实现现状指针；Petri 宿主实现/领域内容留宿主 |
| `docs/skills-registry.md` | **共享（注册/发现契约）** | 清除过期「设计稿（待实现）」并注明远程 marketplace 未实现、实现指针在 `skill-registry.js`/`skill-prefs.js`/`resources/skills/manifest.json`；Petri 本地来源/UI 策略留宿主 |
| `docs/skills-workflow-integration.md` | **Petri 宿主专用** | 标注历史设计稿/部分已被后续实现取代；MCP/Plugin/Workflow 集成与 Petri 迁移路径留宿主 |
| `docs/block-177-skill-governance-plan.md` | **Petri 宿主专用（历史已收口）** | 技能停用/卸载/重装/留痕治理（Petri UI/审计/偏好），不属 host-sdk |
| `docs/block475-c53-p6-skill-contract-plan.md` | **Petri 宿主专用（历史已收口）** | design-brief 产品 Skill v1.1 契约/C-53 设计上下文，留 Petri |
| `docs/block-11-bioSkills-*.md`、`docs/block-214-qdomain-p1-pack-skills-plan.md` 等历史计划 | **Petri 宿主专用（历史）** | 领域/pack 技能历史规划；保持在档不迁移，不作为当前实现状态真源 |

## 3. 内置产品技能（`resources/skills/`，15 项）

`design-brief`、`coding-playbook`、`visualize`、`obsidian-markdown`、`mermaid-visualizer`、`excalidraw-diagram`、`json-canvas`、`obsidian-bases`、`obsidian-cli`、`defuddle`、`knap`、`obsidian-setup`、`model3d-authoring`、`paper-writing`、`ui-craft`。

- 归属：**Petri 宿主专用（内置产品/领域内容包）**；由 `resources/skills/manifest.json` + `core/shared-backend/skill-*.js` + Petri UI/IPC 承载，不属于 host-sdk 1.0 公共 API 冻结面。
- 说明：`coding-playbook` 等通用方法后续可按 pack 生态另裁共享；本轮 H5 不做移动/删除。

## 4. 与 host-sdk 1.0 边界

- host-sdk 1.0 仅冻结 5+1 宿主包（host-protocol/tools/policy/runtime/run-state/sdk）的 public API；`ToolSourceKind` 的 `'skill'` 只是工具契约来源枚举，不包含 Petri Skill runtime/目录/UI。
- Petri Skill 运行时（`core/shared-backend/skill-*.js`、`src/ipc/skills-window.js`、`resources/skills/`）保持原位（Petri 宿主实现），本次只做归属标注与过期文档状态清理。
