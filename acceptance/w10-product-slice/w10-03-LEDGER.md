# W10-03 提示词通道契约（承诺面 = 实现面）

**日期**：2026-12-09 · **发令**：owner「开始 W10」· **HK-01**：红 4/5 → 绿 5/5

## 现读修正（比 roadmap §W10-03 审查快照窄）

- `docs-index.js` 的 `172.17.0.1` 已被 W7-08 清掉（现读仅公网候选）——快照中该残留已不存在
- 真实缺口：①read_page schema 承诺 `/plugin/<id>/<slug>`（插件教程片段），实现只支持 /docs /blog /figcode；②search enum 含 `plugins` 且描述「优先用 scope=plugins」，实现无 plugins 分支恒空；③query-tools.js 服务器路径残留（/root/Petri、/opt/petri-content、/opt/Petri、死变量 _candidate）；④desktop-agent-prompt 规则块指示模型调上述不存在通道

## 方案：删声明与指令（roadmap 给定的两路之一）

数据源探查：内容插件无教程片段存储（plugin-loader 仅 tutorialUrl 外链字段；docs-index 只认 docs/blog/figcode 三数组）。实现无数据源的通道=伪造功能。故删承诺面：

1. `tool-defs/browser.js` read_page 描述改真实通道（/docs /blog）；search enum 收缩为 ['all','memories','docs']、描述对齐（figcode 为 BLOCK-215/217 退役域词，按 BLOCK-325 纪律不进核心承诺面；实现 figcode 分支保留=宽容实现、严格承诺）
2. `query-tools.js` 删服务器时代路径与死变量（零行为变化：桌面版上这些路径从未命中）
3. `desktop-agent-prompt.js` 规则块改指真实通道
4. agent-runner.js 的旧「Tool Calling 指南」段（含 /plugin 指令）归 W10-08 死段删除，不在本切片改

## 门禁交互（两处如实处置）

- **BLOCK-325 退役词扫描**：初版描述含 figcode 字样触发红 → 承诺面收缩剔除退役域词，零基线变更
- **BLOCK-325 预算棘轮**：perTool[search] 449 > 410（+39）→ 收缩 search 描述压回基线内，零基线变更

## 验证

- 契约 `test/w10-03-prompt-channel-contract.test.mjs` 5/5（含行为锚：/plugin 调用如实报错、plugins scope 返回空集）
- 邻域：desktop-agent-prompt / agent-query-result / agent-tool-registry / block346 / block109 / mcp-projection / codegraph / block98×2 = 57/57 绿
- `npm run test:changed` 591 tests / 0 fail
- BLOCK-325 两门零基线变更转绿
