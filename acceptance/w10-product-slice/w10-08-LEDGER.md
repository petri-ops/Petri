# W10-08 agent-runner「Tool Calling 指南」死段删除（2026-12-09）

## 现读扩围（比 roadmap 快照大）

strip（desktop-agent-prompt 的 `\n\n=== Tool Calling 指南 ===[\s\S]*$`）切掉的不止 2715 字符指南，
是 419→487 之间全部拼段（Act 反馈识别/vision 指引/Action Card 协议/项目记忆写入指引）——
模型从未看到。桌面规则块已覆盖大部分语义（act 反馈/read_image/petri:// 链接）。

## 抓真回归：BLOCK-172 CP-6 MEMORY.md 写入指引被误埋

git 历史：cad88ea73（2026-10-12）落地时该行在 strip 之后（606 vs 618）=活指令；
后续重构把它挪进死区=模型再也看不到。恢复为 strip 后独立注入
`appendMemoryWriteGuide`（desktop-agent-prompt.js 导出，agent-runner 接线），
HK-01 红→绿（契约 test/w10-08-dead-section.test.mjs：函数存在/原文语义保留/只注入一次/strip 后序）。

## 改动

- agent-runner.js：删死段 64 行（标记行起至 announce 前）+ demo 路径渲染 import 摘除
  + MEMORY.md 指引接线（strip 后）；行数 1042→973，行数锚重锚留因（棘轮只减不增）
- desktop-agent-prompt.js：+appendMemoryWriteGuide；strip 防御保留（兼容 route-local prompt block）

## 过程抓真三处（如实登记）

1. 首跑 CHILD ERROR: appendMemoryWriteGuide is not defined——import 漏加，补（BLOCK-93 两条真实链路测试抓到）
2. acceptance/w10-product-slice 未登记证据分类——补 impact-map 规则（每 acceptance 目录必须登记）
3. theme-token 契约红×3（--petri-border-default/--petri-hover-bg 非法 token、小字号棘轮 7>4、1px 边框零容忍）
   ——welcome.module.css（W10-04 批文件）修正：非法 token→--petri-border/--petri-hover，
   3 处 sm→inherit，1px 边框→bg-subtle 背景区分；并如实登记 W10-04 当时验证路径写错（src/theme 而非 src/styles）致 theme-token 假绿，本批补正

## 验证

- 契约 3/3；agent-runner 邻域（a2-wave2/conversation-adapter/facade×2/loop-orchestrator/role-prompt/desktop-agent-prompt/block325）63/63
- test:changed：Node 1489 tests / 0 fail；前端 37 文件全绿；theme-token 21/21
- BLOCK-325 预算门零基线变更（MEMORY 行恢复的增量在实测容差内）
