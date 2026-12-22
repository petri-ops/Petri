# NEXT-STEP-BRIEF（canonical · G1）

> 每次交付都要附下一步提示：完整包收口/handoff 给单一建议与范围；轻量改动/纯问答至少一行「下一步：队列未变（<原因>）」。输出形态单一真相源，置于交付说明末尾。

## 固定模板（完整包收口 / 交接）

```text
下一步：<候选>（来源：<队列确定性 / Jev confidence>）——<1–3 个可验收项/体量>；未开工，等你发令。
位置：HEAD <sha> · active <无/ID> · UI 观感 <有偏好裁决走预审闭环 / 无则 in_progress 不代签>。

可直接复制的启动提示词（整块发给新 Agent）：
先读 docs/AUDIT-LOG.md 头部与 docs/handoff-current.md（及对应交接文档），按当前队列推进 <候选>。纪律：单工作包串行、HK-01 红绿先行、按 STAGE-CLOSEOUT-CHECKLIST.md 分级验证与回写。红线：观感项无偏好裁决保持 in_progress 不代签；新裁决点/新依赖/G1+ 停下报用户；未获发令不启动后续阶段。
```

`<候选>`/`<sha>` 现读替换，不留占位符。

## 字段规则

1. **单一建议**：只给一个建议，禁「或」式多选。默认依据当前队列与 `docs/handoff-current.md` 给出；`npm run next:suggest -- --supply=cloud` 为 **opt-in 可选**，若调用则填 `Jev <confidence>`，未调用或不可用时写明「队列确定性 / 未调用 Jev」或「Jev 不可用，按队列序默认」。
2. **数据现读**：HEAD/active/计数一律现读，禁凭记忆或沿用上轮。
3. **未开工，等你发令**：除已预授权连续工作外必须保留——建议是 advice。
4. **不列 G1+**（Provider 矩阵/公证签名/GA/远程发布）；不把「未做」写成「阻塞」；不把 `qualificationEligible: false` 写成待办。
5. **范围具体**（做什么/验收什么，注明体量）；active 以 `docs/DOC-REGISTRY.json` + `docs/handoff-current.md` 为准，无写「无」。

## 当前真源（按需现读）

`docs/handoff-current.md` · `docs/remaining-work-plan-2026-11-23.md` · `docs/remaining-work-closing-plan-2026-12-21.md` · `docs/next-steps-roadmap.md` · `docs/ui-productization-audit.md` · `docs/project-workspace-handoff.md`。

## 红线

不得多选/候选菜单；不得编造计数/confidence/active/队列（不确定写「待核对」+缺口）；不得建议 G1+；不得把「未开工」写成「阻塞」或「已完成」；不得把提示当开工动作。
