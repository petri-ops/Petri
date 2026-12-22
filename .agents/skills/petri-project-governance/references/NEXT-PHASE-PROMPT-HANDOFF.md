# 下一阶段提示词落档（Next-Phase Prompt Handoff）

> 触发：**仅限阶段性/跨会话大包收口**后，与 `NEXT-STEP-BRIEF.md` 同层紧随其后（轻量改动/纯重构/文档纠偏豁免，见 `STAGE-CLOSEOUT-CHECKLIST.md` §0）。
> 边界：只落档不发令；R 项仅继承上一批授权或用户发令，超范围红线 2 停。

## 输入

- `npm run state` + `docs/AUDIT-LOG.md` 头部（phase/active/动作清单/未决 🔴）。
- 现行真源：`docs/handoff-current.md`、`docs/remaining-work-plan-2026-11-23.md`、`docs/remaining-work-closing-plan-2026-12-21.md`、`docs/next-steps-roadmap.md`、AUDIT-LOG 候选条目。
- （可选 opt-in）`npm run next:suggest -- --supply=cloud` 单一建议+confidence；未调用或不可用时按当前队列事实确定性写出并如实标注。
- 上一批未消耗的 R 项（若有）。

## 输出物

- `docs/next-phase-e2e-prompt-<YYYY-MM-DD>.md`（同日加 `-b2`…）：frontmatter + §1 盘点 + §2 正文（自包含代码块）+ §3 说明。
- §2 七要素：目标交付/任务清单顺序/自动触发依赖/完成验收标准/异常阻塞降级/输出格式汇报/边界约束。
- 正文含两条红线（观感不代签 / C 类保护停止）、HK-01 红绿、六件套回写、closeout 定向门、G0 用语一次：「G0 永久 maintained · G1 进行中（六序按令推进）」。

## 继承与降级

- 未消耗完 R 项原样继承（更新数字）；已消耗完不继承，新阶段标 `advice_only / pending_user_ruling`；超预置范围红线 2 停。
- 观感项依 AGENTS.md 走偏好预审闭环，无偏好裁决永不代签；既有红如实归属。
- 降级：Jev cloud 不可达按 `JEV-CLOUD-PROVISIONING.md` §2 诊断；canonical 冲突以代码/Git 证据为准；docs:check 红不得宣称完成；push 失败保留本地 commit 并标 `external-blocked`，不重写历史、不强推。

## 登记与自检

- 同提交三件套：`docs/DOC-REGISTRY.json`（status=active、truthDomain 唯一、entrypoint=docs/README.md，documentCount/managedMarkdown +1）+ `docs/README.md` 当月条目 + `docs/AUDIT-LOG.md` 广播行；`docs:check`+`hygiene:check` 绿后 commit+push。
- [ ] 七要素+两红线+G0 用语一次；输入现读、无自造范围、观感项见 AGENTS.md 不代签；队列清空写「队列未变」
