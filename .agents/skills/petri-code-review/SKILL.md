---
name: petri-code-review
description: Use when reviewing code diffs/commits; auditing contract drift, second truth, silent failures, patch stacking; grading severity or writing review report. 评审代码/diff、质量把关时使用。
---
> 归属（2026-12-15 H5 新结构）：**共享** — 七维度代码评审方法跨仓共用；Petri 门禁/台账接线留 Petri 宿主。


# Petri Code Review（代码评审）

抓"未来的事故"：契约漂移、第二真相、静默失败；发现落到 file:line。

## 七维度评审

1. **契约一致性**——文档/台账/类型声明 vs 源码实际行为（引 src 位置+合同原文）。
2. **单一真相**——是否造第二套 executor/Job/Artifact/Workflow/项目状态/UI truth，或绕开既有 registry/门禁（真源纪律见 AGENTS.md）。
3. **失败语义**——错误是否 fail-closed；静默吞错（空 catch）；async/sync 误用；资源清理（listener/socket）。
4. **测试有效性**——断言走真实链路还是手工注入掩盖断链；测行为还是测实现。
5. **边界安全**——路径白名单、参数数组 spawn（无 shell 拼接）、IPC sender 守卫、重操作两段式确认门。
6. **死代码残留**——重构删干净没有、空壳预留、临时文件；**补丁堆积**触发「补丁 vs 重构」判断：给吸收进单一结构的 scoped 重构方案或登记重构候选，不批准无判断再垫一层。
7. **最小化（YAGNI 五问）**——不做行不行？既有实现/导出可复用吗？标准库或既有依赖可达吗？新依赖必要吗（走 `DEPENDENCY-CHANGE-CHECKLIST`，默认不增）？行数可更少吗？有问答「是」即按严重度给发现。

## 顺序与批准标准

- 先读意图 → **先看测试再看得实现** → 按七维度读实现。
- 批准标准：净改善代码健康即批准，不以「不是我会这么写」阻塞；驳回附可执行修法。不橡皮图章、不软化、能量化就量化、自评与评审同标准。

## 严重度分级

- **P1 必修**：契约破坏 / 数据正确性 / 安全边界 / 生产路径回归——修复后方可收口
- **P2 强烈建议**：可靠性、性能、可维护性的实质影响——登记候选留痕
- **Minor / Nit**：风格、命名、注释——不阻塞

不确定标 ⏳；跳过某维度写原因。发现三要素：`file:line`+现象（合同原文）+建议修法。

## 回归→门禁转化

同类缺陷第二次出现（commit/评审/验收）必须转化为机械门禁（定向测试 / harness 检查 / dev-verify flow）并写明映射。判据：重复 ≥2 次 + 后果隐性滞后 + 可机械化。按 petri-project-governance/SKILL.md『Convert recurring defects into gates』执行。

## 产出与时机

- 报告格式见 `references/REVIEW-REPORT-TEMPLATE.md`。
- 时机：跨模块契约/新增 IPC 面/安全面/大体量包收口前先评审；小增量自评也过七维度。
- 依赖升级同纪律：读 changelog、一次一个依赖、lockfile diff 必审、前后同套测试绿；新增走 `DEPENDENCY-CHANGE-CHECKLIST`。
