# UPG-P1-02 上下文与记忆（M）— 收口证据

- 日期：2026-12-15；基线：`main@34c3bc312`（UPG-P1-01 收口提交）；用户发令：「行，按 P1-02 开始连续推进」。
- 约束：不删历史 / 不重写 Git 历史；18 项既有未跟踪 WIP 零触碰；观感零代签（新增 UI-758 记 in_progress）；G1+ 不碰；0 新依赖；不新增并列产品入口（既有 `/api/ai/*` 路由扩展 `scope=all` 显式管理语义）。
- 证据：本文件 + `UPG-P1-02-CONTEXT-MEMORY.json`（Golden 长会话 + 记忆治理 6/6 门禁）+ `test/upg-p1-02-context-memory.test.mjs`（HK-01 **10/10**）。

## 1. 上下文预算/压缩

- **渐进式微压缩**（`helpers/agent-resilience.js`）：`microcompactMessages` 在原有窗口溢出线 `min(0.9×窗口, 窗口−2000)` 之外新增绝对阈值 **6,000 token**——旧工具结果组达线即可先本地折叠（保留最近 5 组、占位符标明工具/原字符数、原文数组与协议字段不突变）。只作用于当次请求投影副本（`maybeMicrocompactBody`），不改 loop 运行时 `messages` 与 DB 原文。
- **长会话稳定**：`context-budget-step.js` 原有 0.85×窗口修剪 + CP-5 增量摘要 + 失败诚实告知保持；HK 集成测试 70 条历史消息触发修剪后正常收口，原系统提示恒首条、摘要仅一份。
- **Golden 长会话实测**（`scripts/upg-p1-02-context-memory.mjs`，16 轮 × 每轮 2 次大文件读取 = 32 个 ~4.5KB 工具结果；隔离临时数据/DB + 隔离后端 + 本地脚本化 OpenAI-compatible mock provider；无真实模型、无窗口）：
  - v2：17 次 provider 请求估算 token **235,475**；基线（`git archive 34c3bc312` 临时副本，同脚本/同判据复跑）：**409,284**；降幅 **42.5%**（估算口径 = 请求 messages 序列化长度 / 4，两版同公式）。
  - v2 与基线均 `status=done` 完成 17 请求；v2 从第 7 个请求起折叠旧组（每请求保持 ~16K token 平台），基线随轮次线性增长至 ~55K token。

## 2. 记忆（会话 / 项目 / 偏好）

- **全作用域管理**（`routes/ai-memory.js`）：`GET/PUT/DELETE /api/ai/facts`、`GET/DELETE /api/ai/summary`、`GET/POST /api/ai/memories*`、`GET /api/ai/memory-stats`、`POST /api/ai/memory-wipe` 支持显式 `scope=all`（query 或 body）跨项目查看/纠正/遗忘；未带 `scope=all` 时保持既有精确作用域隔离（项目 ↔ 全局互不泄漏，回归测试 37/37 含 project-memory-isolation）。
- **纠错/遗忘/清除**：事实内容变更沿 BLOCK-182 `superseded` 替代链 + 修正行（不原地丢历史）；单条/批量删除、摘要清空（`scope=all` 清全部项目摘要）、`memory-wipe` 全量清空（facts + summaries + vectors + conversation_compaction）；`memory-stats` 增加 `memories` 别名、`sessions`（会话压缩摘要数）、`outbound`（出网审计数）。
- **MemoryPanel**：既有设置面板改读 `scope=all`（事实/摘要/统计），纠正/遗忘/清空摘要携带 `scope=all`，摘要区以 `[projectId]` 合并展示；无新增控件/样式 token；UI-758 记 `in_progress`（观感待 owner 实机过目，零代签）。
- **会话/项目/偏好**：会话压缩摘要可由既有 `/api/ai/conversations/:id` 信封与 `/compact` 路由读写；项目摘要/项目事实按 `project_id` 存储；偏好 = `category=preference` 事实（POST 允许类别补齐 `learning_state`）。

## 3. 本地检索增强

- `helpers/memory/local-retrieval.js`：确定性词法打分（拉丁词 + CJK 二元组），覆盖 active 事实、项目对话摘要、`conversation_compaction` 会话摘要、`memory_vectors` 正文（不依赖嵌入/出网）；作用域默认精确隔离（全局/项目），仅显式 `all` 跨项目。
- `memory-vectors.retrieveForPrompt`：嵌入可用时语义检索；异常/不可用/无命中时自动降级本地检索块（带「本地检索」来源标注）。
- `/api/ai/memories/search`：合并语义命中 + 本地命中（去重、带 `source`），嵌入不可用时返回 `mode: local`（不再 500）。

## 4. 记忆写入防污染 + 隐私边界与出网可查

- `helpers/memory/memory-guard.js`：提示注入模式（英文/中文元指令、角色标签）、秘密材料（API Key / Bearer / 私钥 / 云密钥）、控制字符；auto 来源上限 200 字符（manual 1000）；`filterFactCandidates` 每次抽取上限 8 条；`MAX_ACTIVE_AUTO_FACTS=200` 防止自动事实无限膨胀；拒绝写入记 `memory_audit` 动作 `guard_reject`（不记录原文）。
- `helpers/user-facts.js`：事实抽取只读取 user/assistant 文本（工具输出等角色不参与）；抽取与 upsert 均过守卫；`extractFactsFromMessages` 记录出网审计；`conversation-compaction.compactConversationNow` 与 `memory-vectors.dashscopeEmbed` 同批记录（目的/模型/字符数/条数/状态，不落原文）。
- `helpers/memory/memory-outbound.js`：`memory_outbound_audit` 表 + `GET /api/ai/memory-outbound`（仅本人）；嵌入渠道不可用/失败记 `unavailable/error`，本地检索降级消费、不静默切换其他外发；Golden 记忆治理步骤 `outbound_audit` 断言通过且无 `text` 字段。

## 5. 验证

- HK-01：`node --test test/upg-p1-02-context-memory.test.mjs` **10/10 PASS**（防污染守卫 / 本地检索与作用域隔离 / 出网审计与降级 / 渐进微压缩 / 长会话 runLoop / 全作用域 API CRUD / 证据门禁）。
- Golden：`node scripts/upg-p1-02-context-memory.mjs` 门禁 **6/6 allPass**（v2 长会话完成 / token 低于基线 / 降幅 ≥30% / 记忆治理 9/9 / 出网可查 / 无静默外发）。
- 相关回归：memory-lifecycle / project-memory-isolation / block205-memory-policy / block98-microcompact / context-breaker / nso-w1-context-budget / block172-cp5-compact 共 **37/37**。
- 门禁：`closeout` **28/28 阻塞门全绿**；`gate:code-size`、`quality:lint`/ledger、`quality:types`、`quality:arch`、`gate:arch-cycles`、`quality:knip:check`、`docs:check`、`ui:audit:check` 全 PASS（详见收口提交与 closeout 输出）；0 新依赖；18 项 WIP 零触碰。
- 如实缺口：① mock 脚本化 provider 只证机制与 token 规模，不代表真实模型质量/费用；② 上下文成本为 messages 序列化长度 / 4 估算（同一公式对照基线）；③ 真实嵌入渠道（DashScope）不可用路径已实测降级，但本地语义检索质量未做真实样本评测；④ MemoryPanel 全作用域接线未做 owner 实机观感过目（UI-758 in_progress）；⑤ 未跑全量 `test:all` / `closeout:full` / packaged / 真实 Provider。

## 6. 文件变更（显式清单）

- 新增：`core/petri-server/helpers/memory/{memory-outbound,memory-guard,local-retrieval}.js`、`scripts/upg-p1-02-context-memory.mjs`、`test/upg-p1-02-context-memory.test.mjs`、`acceptance/upgrade-2026-12-14/UPG-P1-02-EVIDENCE.md`、`acceptance/upgrade-2026-12-14/UPG-P1-02-CONTEXT-MEMORY.json`。
- 修改：`core/petri-server/helpers/{agent-resilience,conversation-compaction,user-facts}.js`、`core/petri-server/helpers/memory/{memory-lifecycle,memory-vectors}.js`、`core/petri-server/routes/ai-memory.js`、`frontend/src/components/desktop/DesktopSettingsPanel/sections/MemoryPanel.tsx`、`test/impact-map.json`、canonical 文档回写（plan / roadmap / handoff / AUDIT-LOG / UI 台账 UI-758）。

G0 永久 maintained · G1 进行中（六序按令推进）。
