# 产品原则参考（自包含速查 · 随包）

> 冲突以宿主 `AGENTS.md` / 治理 skill 为准；本文件随包速查，不复述阶段状态。

## 1. 单一真相红线

任何事实只有一个 canonical 家：状态活在 canonical 文档（roadmap/handoff/registry/台账），流程与判据才固化进 skill/脚本/门禁。禁第二份 active 文档宣称同一 truthDomain；聚合呈现须自声明「呈现层，非真相源」。宿主级红线见 `AGENTS.md`。

## 2. 固化三判据（什么值得做成门禁/skill）

1. 重复出现 ≥2 次；2. 违反后果隐性且滞后（靠人记必漏）；3. 判据可机械化。三条全中才固化。
**反面红线：状态类事实永不固化**——「当前 active 工作包是什么」只能进 canonical 文档。
「回归→门禁」转化规则 canonical 见 `petri-project-governance/SKILL.md` §Convert recurring defects into gates。

## 3. Fail-closed 与证据优先

- 门禁不可静默降级：跳过必须显式标 SKIPPED + 原因；未跑/失败不得表述为通过。
- 证据优先于散文：状态以 Git/运行时/DB/验收证据为准；验收断言不可编造。
- 只读工具不代做处置：报告（hygiene/state）与执行（删除/提交）分离，处置由人裁决。

## 4. 定向验证最小充分

默认只跑与改动面相关的测试与门禁（impact-map 定向），全量留给发布前/CI；范围不确定时 fail-closed 升级，不静默漏测。canonical 条款见 `petri-project-governance/SKILL.md` §Choose the smallest sufficient validation scope。
