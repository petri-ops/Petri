# 功能面全量核对矩阵（generated）

> 本文件由 `scripts/functional-surface-audit.mjs` 生成，勿手改；复跑即刷新。
> 基线：`HEAD`（工作区在制文件 3 个不计入判定）。生成时间：2026-12-07T11:58:14.371Z

## 0. 覆盖汇总

| 面 | 数量 |
| --- | --- |
| 工具定义 | 124（19 域；文本降级 0 域） |
| 工具契约 | 124 |
| 调度元数据 | 124（另有 MCP-only 条目 1 条不在 TOOL_DEFS 宇宙，如 skill_execute） |
| IPC 通道 | 178（preload 缺包装 2；前端零消费 175） |
| 路由端点 | 310（52 模块；未挂载 0） |
| 设置存储键 | 21 |
| 判定 P1 / P2 / P3 | **0 / 0 / 4** |

## 1. P1 明细（能力在、用户用不到）

（无）

## 2. P2 明细（契约不一致 / 半接线）

（无）

## 3. P3 明细（卫生；最多列 60 条）

| 类别 | 对象 | 说明 |
| --- | --- | --- |
| route_endpoint_no_frontend_consumer | `5 个端点` | 业务面前缀下后端已挂载、前端零引用（需分诊：待接线 or 退役）：GET /api/ai/usage-task, GET /api/harness/plugin-audit, POST /api/harness/plugin-audit/append, GET /api/harness/skill-suggestions, POST /api/harness/skill-suggestions/ignore |
| storage_read_never_written | `petri_token` | 3 处：getItem@frontend/src/components/copilot/copilotClient/apiBase.ts , getItem@frontend/src/components/copilot/copilotConversationsClient.ts , getItem@frontend/src/hooks/useSshHeartbeat.ts |
| storage_read_never_written | `petri.simplechat.extraRenderers` | 1 处：getItem@frontend/src/components/copilot/extraRenderers.tsx |
| storage_written_never_read | `petri-watermark-custom` | 1 处：removeItem@frontend/src/themes/watermarkPrefs.ts |

## 4. 工具全量矩阵

| 工具 | 域 | 契约 | handler | 元数据 | risk | sideEffect | 审批声明 | 三档可达 | 未声明参数 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| `interrupt_agent` | agent-orchestration | ✓ | ✓ | ✓ | R2 | state-write | yes | - | - |
| `send_message` | agent-orchestration | ✓ | ✓ | ✓ | R1 | state-write | yes | - | - |
| `followup_task` | agent-orchestration | ✓ | ✓ | ✓ | R2 | state-write | yes | - | - |
| `spawn_agent` | agent-orchestration | ✓ | ✓ | ✓ | R2 | state-write | yes | - | - |
| `read_agent_journal` | agent-orchestration | ✓ | ✓ | ✓ | R0 | none | no | - | - |
| `list_agents` | agent-orchestration | ✓ | ✓ | ✓ | R0 | none | no | - | - |
| `wait_agent` | agent-orchestration | ✓ | ✓ | ✓ | R1 | none | no | - | - |
| `create_goal` | agent-orchestration | ✓ | ✓ | ✓ | R1 | state-write | no | - | - |
| `get_goal` | agent-orchestration | ✓ | ✓ | ✓ | R0 | none | no | - | - |
| `update_goal` | agent-orchestration | ✓ | ✓ | ✓ | R1 | state-write | no | - | - |
| `query` | browser | ✓ | ✓ | ✓ | R0 | none | no | - | - |
| `read_page` | browser | ✓ | ✓ | ✓ | R1 | external-request | no | - | - |
| `search` | browser | ✓ | ✓ | ✓ | R1 | external-request | no | - | - |
| `act` | browser | ✓ | ✓ | ✓ | R2 | execution | yes | - | - |
| `read_image` | browser | ✓ | ✓ | ✓ | R1 | external-request | no | - | - |
| `read_video` | browser | ✓ | ✓ | ✓ | R1 | external-request | no | - | - |
| `transcribe_audio` | browser | ✓ | ✓ | ✓ | R1 | external-request | no | - | - |
| `speak_text` | browser | ✓ | ✓ | ✓ | R2 | workspace-write | no | - | - |
| `compose_video` | browser | ✓ | ✓ | ✓ | R2 | workspace-write | no | - | - |
| `browser_connect` | browser | ✓ | ✓ | ✓ | R0 | none | no | - | - |
| `browser_act` | browser | ✓ | ✓ | ✓ | R2 | external-request | yes | - | - |
| `browser_status` | browser | ✓ | ✓ | ✓ | R0 | none | no | - | - |
| `browser_disconnect` | browser | ✓ | ✓ | ✓ | R0 | none | no | - | - |
| `godot_run` | godot | ✓ | ✓ | ✓ | R2 | workspace-write | yes | - | - |
| `godot_scene_apply` | godot | ✓ | ✓ | ✓ | R2 | workspace-write | yes | - | - |
| `generate.image` | generate | ✓ | ✓ | ✓ | R2 | external-request | yes | - | - |
| `generate.video` | generate | ✓ | ✓ | ✓ | R2 | external-request | yes | - | - |
| `generate.model3d` | generate | ✓ | ✓ | ✓ | R2 | external-request | yes | - | - |
| `generate.html` | generate | ✓ | ✓ | ✓ | R1 | state-write | yes | - | - |
| `computer_snapshot` | computer | ✓ | ✓ | ✓ | R0 | none | no | - | - |
| `computer_click` | computer | ✓ | ✓ | ✓ | R2 | execution | yes | - | - |
| `computer_type` | computer | ✓ | ✓ | ✓ | R2 | execution | yes | - | - |
| `computer_press` | computer | ✓ | ✓ | ✓ | R2 | execution | yes | - | - |
| `computer_scroll` | computer | ✓ | ✓ | ✓ | R2 | execution | yes | - | - |
| `computer_screenshot` | computer | ✓ | ✓ | ✓ | R1 | workspace-write | no | - | - |
| `computer_wait` | computer | ✓ | ✓ | ✓ | R1 | none | no | - | - |
| `computer_close` | computer | ✓ | ✓ | ✓ | R2 | execution | yes | - | - |
| `computer_authorize` | computer | ✓ | ✓ | ✓ | R0 | none | no | - | - |
| `knowledge_search` | knowledge | ✓ | ✓ | ✓ | R0 | none | no | - | - |
| `knowledge_status` | knowledge | ✓ | ✓ | ✓ | R0 | none | no | - | - |
| `knowledge_read` | knowledge | ✓ | ✓ | ✓ | R0 | none | no | - | - |
| `knowledge_space_list` | knowledge | ✓ | ✓ | ✓ | R0 | none | no | - | - |
| `knowledge_space_impact` | knowledge | ✓ | ✓ | ✓ | R0 | none | no | - | - |
| `knowledge_space_create` | knowledge | ✓ | ✓ | ✓ | R1 | state-write | yes | - | - |
| `knowledge_space_rename` | knowledge | ✓ | ✓ | ✓ | R1 | state-write | yes | - | - |
| `knowledge_space_enable` | knowledge | ✓ | ✓ | ✓ | R1 | state-write | yes | - | - |
| `knowledge_space_bind` | knowledge | ✓ | ✓ | ✓ | R1 | state-write | yes | - | - |
| `knowledge_space_delete` | knowledge | ✓ | ✓ | ✓ | R2 | state-write | yes | - | - |
| `knowledge_space_clear` | knowledge | ✓ | ✓ | ✓ | R2 | state-write | yes | - | - |
| `knowledge_doc_list` | knowledge | ✓ | ✓ | ✓ | R0 | none | no | - | - |
| `knowledge_doc_move` | knowledge | ✓ | ✓ | ✓ | R1 | state-write | yes | - | - |
| `knowledge_doc_delete` | knowledge | ✓ | ✓ | ✓ | R2 | state-write | yes | - | - |
| `knowledge_doc_reindex` | knowledge | ✓ | ✓ | ✓ | R1 | state-write | yes | - | - |
| `mcp_authenticate` | mcp | ✓ | ✓ | ✓ | R2 | state-write | yes | - | - |
| `notebook_edit` | notebook | ✓ | ✓ | ✓ | R2 | workspace-write | yes | - | - |
| `model3d_inspect` | model3d | ✓ | ✓ | ✓ | R1 | none | no | - | - |
| `model3d_validate` | model3d | ✓ | ✓ | ✓ | R1 | none | no | - | - |
| `model3d_propose` | model3d | ✓ | ✓ | ✓ | R1 | none | no | - | - |
| `model3d_apply` | model3d | ✓ | ✓ | ✓ | R2 | workspace-write | yes | - | - |
| `model3d_render` | model3d | ✓ | ✓ | ✓ | R2 | execution | yes | - | - |
| `model3d_visual_qa` | model3d | ✓ | ✓ | ✓ | R2 | execution | yes | - | - |
| `model3d_export` | model3d | ✓ | ✓ | ✓ | R2 | execution | yes | - | - |
| `model3d_share` | model3d | ✓ | ✓ | ✓ | R2 | workspace-write | yes | - | - |
| `model3d_asset` | model3d | ✓ | ✓ | ✓ | R2 | workspace-write | yes | - | - |
| `model3d_bom` | model3d | ✓ | ✓ | ✓ | R2 | execution | yes | - | - |
| `model3d_recipe` | model3d | ✓ | ✓ | ✓ | R2 | execution | yes | - | - |
| `model3d_blend_ops` | model3d | ✓ | ✓ | ✓ | R2 | workspace-write | yes | - | - |
| `delegate_to_petri_node` | remote | ✓ | ✓ | ✓ | R2 | execution | yes | - | - |
| `federation_list_peers` | remote | ✓ | ✓ | ✓ | R1 | external-request | no | - | - |
| `resident_task_create` | resident | ✓ | ✓ | ✓ | R2 | execution | yes | - | - |
| `resident_task_list` | resident | ✓ | ✓ | ✓ | R0 | none | no | - | - |
| `resident_task_read` | resident | ✓ | ✓ | ✓ | R0 | none | no | - | - |
| `generate_methods` | result-studio | ✓ | ✓ | ✓ | R1 | state-write | yes | - | - |
| `result_edit_plan` | result-studio | ✓ | ✓ | ✓ | R0 | none | no | - | - |
| `result_changeset_create` | result-studio | ✓ | ✓ | ✓ | R2 | execution | yes | - | - |
| `result_changeset_status` | result-studio | ✓ | ✓ | ✓ | R0 | none | no | - | - |
| `result_changeset_compare` | result-studio | ✓ | ✓ | ✓ | R0 | none | no | - | - |
| `result_changeset_adopt` | result-studio | ✓ | ✓ | ✓ | R2 | state-write | yes | - | - |
| `result_changeset_revert` | result-studio | ✓ | ✓ | ✓ | R2 | state-write | yes | - | - |
| `artifact_revision_list` | result-studio | ✓ | ✓ | ✓ | R0 | none | no | - | - |
| `artifact_revision_restore` | result-studio | ✓ | ✓ | ✓ | R2 | state-write | yes | - | - |
| `result_selection_run` | result-studio | ✓ | ✓ | ✓ | R2 | execution | yes | - | - |
| `result_studio_context` | result-studio | ✓ | ✓ | ✓ | R0 | none | no | - | - |
| `result_edit_plan_in_context` | result-studio | ✓ | ✓ | ✓ | R0 | none | no | - | - |
| `result_changeset_create_in_context` | result-studio | ✓ | ✓ | ✓ | R2 | execution | yes | - | - |
| `result_enrichment_from_context` | result-studio | ✓ | ✓ | ✓ | R2 | execution | yes | - | - |
| `result_changeset_status_in_context` | result-studio | ✓ | ✓ | ✓ | R0 | none | no | - | - |
| `result_changeset_compare_in_context` | result-studio | ✓ | ✓ | ✓ | R0 | none | no | - | - |
| `result_changeset_adopt_in_context` | result-studio | ✓ | ✓ | ✓ | R2 | state-write | yes | - | - |
| `result_changeset_revert_in_context` | result-studio | ✓ | ✓ | ✓ | R2 | state-write | yes | - | - |
| `process_status` | session | ✓ | ✓ | ✓ | R0 | none | no | - | - |
| `process_stop` | session | ✓ | ✓ | ✓ | R2 | execution | yes | - | - |
| `system_info` | session | ✓ | ✓ | ✓ | R0 | none | no | - | - |
| `plan` | session | ✓ | ✓ | ✓ | R1 | state-write | no | - | - |
| `todo_write` | session | ✓ | ✓ | ✓ | R1 | state-write | no | - | - |
| `verify_state` | session | ✓ | ✓ | ✓ | R0 | none | no | - | - |
| `decision_summary` | session | ✓ | ✓ | ✓ | R1 | none | no | - | - |
| `decision_recent` | session | ✓ | ✓ | ✓ | R1 | none | no | - | - |
| `run_tool` | session | ✓ | ✓ | ✓ | R2 | execution | yes | - | - |
| `result_summary` | session | ✓ | ✓ | ✓ | R1 | none | no | - | - |
| `codegraph_who_imports` | session | ✓ | ✓ | ✓ | R0 | none | no | - | - |
| `codegraph_classify_edges` | session | ✓ | ✓ | ✓ | R0 | none | no | - | - |
| `ask_user_question` | session | ✓ | ✓ | ✓ | R0 | none | no | - | - |
| `result_annotations_list` | session | ✓ | ✓ | ✓ | R1 | none | no | - | - |
| `skill_discover` | skill | ✓ | ✓ | ✓ | R0 | none | no | - | - |
| `skill_get` | skill | ✓ | ✓ | ✓ | R0 | none | no | - | - |
| `skill_preflight` | skill | ✓ | ✓ | ✓ | R0 | none | no | - | - |
| `svg_inspect` | svg | ✓ | ✓ | ✓ | R0 | none | no | - | - |
| `svg_edit` | svg | ✓ | ✓ | ✓ | R2 | workspace-write | yes | - | - |
| `web_search` | web | ✓ | ✓ | ✓ | R1 | external-request | no | - | - |
| `web_fetch` | web | ✓ | ✓ | ✓ | R1 | external-request | no | - | - |
| `run_workflow` | workflow | ✓ | ✓ | ✓ | R2 | execution | yes | - | - |
| `workspace_list` | workspace | ✓ | ✓ | ✓ | R0 | none | no | - | - |
| `workspace_find` | workspace | ✓ | ✓ | ✓ | R0 | none | no | - | - |
| `workspace_search` | workspace | ✓ | ✓ | ✓ | R0 | none | no | - | - |
| `workspace_read` | workspace | ✓ | ✓ | ✓ | R0 | none | no | - | - |
| `workspace_write` | workspace | ✓ | ✓ | ✓ | R2 | workspace-write | yes | - | - |
| `workspace_replace` | workspace | ✓ | ✓ | ✓ | R2 | workspace-write | yes | - | - |
| `workspace_exec` | workspace | ✓ | ✓ | ✓ | R2 | execution | yes | - | - |
| `workspace_exec_background` | workspace | ✓ | ✓ | ✓ | R2 | execution | yes | - | - |
| `workspace_worktree_create` | worktree | ✓ | ✓ | ✓ | R2 | workspace-write | yes | - | - |
| `workspace_worktree_list` | worktree | ✓ | ✓ | ✓ | R0 | none | no | - | - |
| `workspace_worktree_remove` | worktree | ✓ | ✓ | ✓ | R2 | workspace-write | yes | - | - |
| `workspace_worktree_merge_request` | worktree | ✓ | ✓ | ✓ | R1 | state-write | no | - | - |

## 5. 设置键悬空与前缀不一致

- `petri_token` — read_never_written（3 处）
- `petri.simplechat.extraRenderers` — read_never_written（1 处）
- `petri-watermark-custom` — written_never_read（1 处）

## 6. 在制文件（本轮不计入判定）

- `M core/petri-server/agent-tools/security-boundaries.js`
- `M core/petri-server/agent-tools/tool-defs/generate.js`
- `M core/petri-server/agent-tools/worktree-tools.js`
