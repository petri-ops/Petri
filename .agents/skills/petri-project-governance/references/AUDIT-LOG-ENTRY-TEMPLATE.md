# AUDIT-LOG 条目模板

> `docs/AUDIT-LOG.md` 只留活跃项与最近记录；新条目插表首，"最后更新"前插摘要。

## 表行

```
| YYYY-MM-DD | **<PLAN-ID 或主题> <动作>（<状态/阶段>）**：<正文> | <PLAN-ID> / <PHASE> |
```

## 正文要件

- **启动登记（active）**：裁决原话 → 范围/非范围 → 阶段划分 → 环境纪律 → 并行包文件面隔离。
- **阶段/收口**：门禁总账（定向测试 x/x + tsc 0 + docs/ui 门禁）→ 实机断言（脚本名 + N allPass，证据落 `acceptance/<block>/`）→ 范围守住 → 遗留候选 → 红旗归属 → 提交哈希。
- **planned 立项评估**：可行性 → 裁决 D1-Dn（⏳ 标注）→ 风险 → 阶段划分 → 排队现状。

## 固定纪律

- 「G0 永久 maintained · G1 进行中（六序按令推进）」每条收口恰一次
- 数字不可编造；`qualificationEligible: false` 是 G0 常态，不写入条目
- 轻量包免 plan 文件：写明"plan=本条目（对标 TEST-INFRA-DEBT）"
