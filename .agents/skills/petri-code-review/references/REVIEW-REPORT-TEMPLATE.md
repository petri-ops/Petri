# 评审报告模板

```markdown
# <对象> 评审报告（YYYY-MM-DD）

**评审范围**：<commit 范围 / 文件>
**结论**：<可收口 / P1 修复后 / 需重做> + 一句话总评

| # | 严重度 | 位置 | 现象（合同原文/行为） | 建议修法 |
| --- | --- | --- | --- | --- |
| 1 | P1 | path/file.ts:42 | <文档说 X，实际 Y> | <改法> |

## 收尾

- [ ] P1 全部修复并复验
- [ ] P2 登记去向（AUDIT-LOG 候选 / 后续包）
- [ ] 同类发现 ≥2 次按 petri-project-governance/SKILL.md『Convert recurring defects into gates』转化
```

## 纪律

- "现象"引合同原文或可复现行为，禁空话；证据不足写 ⏳ 待验证
- 报告入 AUDIT-LOG 证据目录
