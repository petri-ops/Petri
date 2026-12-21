---
kind: handoff
status: completed
truthDomain: next-phase-prompt-2026-12-20
entrypoint: docs/README.md
registeredAt: 2026-12-20
---

> 2026-12-21 状态归位：候选 D 类机械归位已由 `D-CLASS-MECHANICAL-REALIGN-2026-12-20` 收口（backlog C-47 行 + living plan §D 已归位），本提示词已消费完毕，status=completed。

# 下一阶段交接提示词（2026-12-20）

> 本文件只落档、不发令。新工作包须用户显式发令后启动。
> 触发：FORMAT-RHYTHM-REMEDIATION-2026-12-19 收口并 push，串行槽位空、无 🔴 阻塞。

## §1 盘点（现读）

- **Git**：`main` = 本批 HEAD（FORMAT-RHYTHM-REMEDIATION-2026-12-19 收口提交，S-10）；前序 S-09 `b45a9312a`、S-08 `728b011eb`、S-07 `20893c8bb`；审查基线 `2434fe951`。
- **AUDIT-LOG**：无未决 🔴/🟢；最新为本包收口行。
- **active 包**：串行槽位空；常驻 living-plan `G0-LF` / `REMAINING-WORK-PLAN-2026-11-23` 不占槽。
- **Jev**：`npm run next:suggest -- --supply=cloud --candidates "D 类机械归位|A1 静默吞错扩面|B2 间距 token 收尾"` → `jev_unavailable:http_error:cloud`，按候选首个兜底 **D 类机械归位**。
- **现读核对**：living plan §D 列的 4 项里，C-53 / C-55 / C-56 的 backlog 行已于 2026-11-24 归位（行内 ✅ 注记在册），只剩 C-47 候选池行仍写「修复待发令、票保持 open」（修复已由 BLOCK-502 于 2026-11-19 交付、票已关），§D 段自身未随归位更新。
- **未消耗 R 项**：无（上一份 2026-12-18 交接提示词两候选均已收口消费）。

## §2 自包含正文（发给新 Agent 的整块提示词）

```text
你是 Petri Desktop 全自动执行 Agent。用户发令「开始 D 类机械归位」。先读 docs/AUDIT-LOG.md 头部与 docs/next-phase-e2e-prompt-2026-12-20.md §2 自包含正文，按其执行序列推进。纪律：单工作包串行、HK-01 红绿先行、每步定向测试+closeout 门禁+证据落 acceptance/+六件套回写+commit/push。红线：观感项有用户偏好裁决的走预审闭环、无偏好裁决的保持 in_progress 不代签；新裁决点/产品级新依赖/G1+ 停下报用户；未获用户发令不启动后续阶段。

【当前基地状态（2026-12-20，已核实）】
- 串行槽位空，无 🔴 阻塞；FORMAT-RHYTHM-REMEDIATION-2026-12-19 十切片全收口（证据 acceptance/format-rhythm-remediation-2026-12-19/）。
- docs/pending-work-backlog.md 是「历史队列快照」（头部声明在册）：推进队列经 S-06 归位后只留 11 行未决，终态行整行在「已完成 → 2026-12-20 队列归位」。
- docs/remaining-work-plan-2026-11-23.md（living-plan）§D「已 done 未翻状态」列 4 项，其中 3 项实已归位。

【候选 — D 类机械归位（纯文档 · 体量 S · 可自推，需用户发令）】
1. 目标交付：living plan §D 与 backlog 候选池的状态词与 canonical 真相（DOC-REGISTRY + Git）一致；本包不写任何产品代码。
2. 任务清单顺序：
   ① 只读对账：逐项核对 §D 的 C-47 / C-53 / C-55 / C-56 在 backlog、DOC-REGISTRY、AUDIT-LOG 归档中的现状，产出「行号 → 现状态 → 应有状态 → 证据指针」四列表；
   ② backlog 候选池 C-47 行：状态格改记「修复已由 BLOCK-502 交付（2026-11-19，方向 A），票关闭」，原状态原文保留；
   ③ backlog C-53 / C-55 / C-56 行已有 ✅ 归位注记，不动；
   ④ living plan §D：4 项逐条标「已归位（日期 + 指针）」，执行建议第 1 条相应销号；
   ⑤ 顺带扫 §A2 / §B 中状态词明显滞后于 registry 的行，只登记不改判。
3. 自动触发依赖：无外部依赖；上一份交接提示词的 R 项已清空。
4. 完成验收标准：HK-01 红绿（契约=backlog C-47 行不再含「票保持 open」且含 BLOCK-502；§D 四行均带「已归位」）；`npm run docs:check` / `docs:reconcile`（只列候选）/ `hygiene:check` 绿；定向测试 0 红；证据落 acceptance/<包代号>/。
5. 异常阻塞降级：若对账发现某项的真实状态与两处文档都冲突（例如 C-47 仍有未交付的 reopen 项），该行不改，登记为「待核对」交用户裁决，其余行照常推进；Jev cloud 不可用时按队列序默认并如实标注。
6. 输出格式汇报：每步一行「命令 + 结果 + 证据路径」；收口笔录按 AUDIT-LOG-ENTRY-TEMPLATE，G0 用语恰一次。
7. 边界约束：不翻任何工作包的 registry 状态（只改 backlog 与 living plan 的状态词）；不批量归档文档；不改写 AUDIT-LOG 历史；零新依赖；零产品行为与 UI 变化。

【通用完成语义（七要素）】
- 六件套回写：plan（轻量包可写「plan=本条目」）/ roadmap / handoff / AUDIT-LOG / UI 台账（本包不触 UI，如实声明）/ DOC-REGISTRY。
- closeout 定向门：docs:check + ui:audit:check + hygiene:check 必跑；test:changed fail-closed；既有红如实登记。
- G0 用语（收口笔录恰一次）：G0 永久 maintained · G1 进行中（六序按令推进）。
- 本提示词 advice-only：建议不是开工动作，须用户发令。
```

## §3 说明

- 本提示词为 advice-only；候选需用户发令，未开工。
- Jev cloud 不可用（`jev_unavailable:http_error:cloud`），按候选首个兜底；不编造 confidence。
- 观感零代签；本包不触 UI，UI 台账零触碰。
