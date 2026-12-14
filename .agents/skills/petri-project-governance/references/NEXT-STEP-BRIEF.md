# NEXT-STEP-BRIEF（canonical · G1）

> 每次任务完成后都要给（收口/commit/handoff 必附且数字现读；纯问答至少一行「下一步：队列未变（<原因>）」）。Jev 只给**一个**建议；有蓝图必列进展。输出形态**单一真相源**，置于交付说明末尾。

## 固定模板（3 行定位 + 可复制启动块，代码块字节照抄）

```text
下一步：<候选>（Jev <confidence>）——<1–3 个可验收项/体量>；未开工，等你发令。
位置：Q-MATRIX <✅x/🟡y/🔴z/⛔w=N> · 波次 <A→B→C>（P4-REM 最后、Q4b 单列）· active <无/BLOCK-xxx> · UI 观感 <有偏好裁决走预审闭环 / 无则 in_progress 不代签>。

可直接复制的启动提示词（整块发给新 Agent）：
你是 Petri Desktop 全自动执行 Agent。用户发令「开始 <候选>」。先读 docs/AUDIT-LOG.md 头部与 docs/next-phase-e2e-prompt-<date>.md §2 自包含正文，按其执行序列推进 <候选>。纪律：单工作包串行、HK-01 红绿先行、每步定向测试+closeout 门禁+证据落 acceptance/+六件套回写+commit/push。红线：观感项有用户偏好裁决的走预审闭环、无偏好裁决的保持 in_progress 不代签；新裁决点/产品级新依赖/G1+ 停下报用户；未获用户发令不启动后续阶段。
```

`<候选>`/`<date>` 现读替换、不留占位符；竞争力纲/成熟度蓝图本轮有变才补「补充：<…>」。

## 字段规则

1. **Jev 唯一**：跑 `npm run next:suggest -- --supply=cloud --context "<收口摘要+队列/缺口>" --candidates "<可开工项|分隔>"`，只取一个 `suggestion`，禁「或」式多选；不可用（`jev_unavailable:*`）/零建议（`below_threshold`）→ 取候选**首个**兜底并标注「Jev 不可用/零建议，按队列序默认」。
2. **confidence 现读**（来自脚本）；Q-MATRIX/计数/active/队列一律现读，禁凭记忆或沿用上轮。
3. **未开工，等你发令**：除已预授权连续工作外必须保留——建议是 advice。
4. **不列 G1+**（Provider 矩阵/公证签名/GA/远程发布）；不把「未做」写成「阻塞」；不把 `qualificationEligible: false` 写成待办。
5. **母纲 §6.5** 现读定波次序，已完成不列；P4-REM 最后、Q4b 单列。
6. **范围具体**（做什么/验收什么，注明体量）；**位置**行含 Q-MATRIX+active+UI 观感，active 以 `docs/project-workspace-handoff.md`+`docs/DOC-REGISTRY.json` 为准，无写「无」。

## 蓝图源（按需现读，至少列母纲）

`docs/qoder-essence-absorption-plan.md`（Q-MATRIX+§6.5）· `docs/agent-competitiveness-program.md` · `docs/g0-agent-maturity-blueprint.md` · `docs/next-steps-roadmap.md` · `docs/pending-work-backlog.md` · `docs/ui-productization-audit.md` · `docs/project-workspace-handoff.md`。

## 红线

不得多选/候选菜单；不得编造计数/confidence/active/队列（不确定写「待核对」+缺口）；不得因零建议或模型不可用跳过提示；不得建议 G1+；不得把「未开工」写成「阻塞」或「已完成」；不得把提示当开工动作。
