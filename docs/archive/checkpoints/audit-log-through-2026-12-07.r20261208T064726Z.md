# 审计广播台历史归档 · through 2026-12-07

> 来源声明：本档由 scripts/audit-log-compact.mjs 自动剪切生成（BLOCK-170 自稳设计；
> 活跃台只留「最后更新」链最近 8 条，本档=被淘汰链行原文追加，搬移不改写）。
> 状态与完成语义以 canonical 文档（roadmap/plan/DOC-REGISTRY）为准，本档仅作广播历史追溯。

最后更新：2026-12-07（🏁 **W3-10 + W4-17 收口（W3 清红全批归零）**（plan=docs/repair-roadmap-2026-12-07.md，预授权连续推进）：①W3-10 分批跑器根修——test-all-shards.mjs 929 文件单命令 58,067 字符超 Windows 32K 上限（--all 挂因实跑证实）改 200/批分批（最长批命令 12,928 字符），--all 每批经 task:run 有界执行+失败批逐文件重跑定位归属（文件级结果进汇总 JSON），--shard= 前台分批顺序跑；**Windows 实跑验证 PASS**：node-core 5 批 929 文件全绿（exit 0）。②W4-17 A1 静默吞错扩面一批——conversations.js 13 处 DDL 容错 catch 分级注释化（重复列幂等/回填幂等/幂等建表）+ agent-fallback.js 4 处用户路径留痕（profile 解析失败/降级通知失败 warn、并发限制终态落库失败 error 留痕交对账器）；静默 catch 棘轮 359→342。③连带：scripts 域 lint warnings 537→527（新脚本的 detect-object-injection 误报按 BLOCK-493 先例行级豁免留因）；W4-14 执行配方登记 roadmap（136 归档候选单件五步配方，移交下会话整批执行）。验收=test:changed 389/389 绿、closeout 门禁全绿、block359 3/3。至此 **W3 批次整批归零**（W3-01~12 全清，W3-13 已在 earlier 波次清偿）；W4 剩三大头（W4-07/10/11，均有约束注记）。G0 永久 maintained · G1 进行中（六序按令推进）。）
