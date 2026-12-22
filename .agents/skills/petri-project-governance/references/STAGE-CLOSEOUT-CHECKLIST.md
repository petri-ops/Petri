# 阶段 / Goal 收口检查单

> 顺序即纪律：先证据→按需回写→登记。canonical：governance SKILL.md。

## 0. 变更分级（降噪，避免小改引发重型台账回写）

- **轻量改动**（单点 bugfix / 纯内部重构 / 文档纠偏 / 治理规则小修；**不改对外契约、不改用户可见 UI/行为、不切换阶段状态**）：
  - [ ] 跑改动面定向测试 + 对应静态门禁（`docs:check` / `ui:audit:check` / `hygiene:check` / `lint` / `types` 按需）
  - [ ] 清晰 commit message 记录原因与验证结果
  - **豁免**：免六件套全量台账回写、免 `next-phase-e2e-prompt` 落档（仅触及前端结构且 `ui:audit:check` 要求时补一行纯重构注记）
- **完整包**（契约变更 / 新功能或用户可见 UI 增量 / 跨模块工作包 / 阶段收口）：走下方 §1–§3 全流程。

## 1. 证据先行（完整包）

- [ ] 值得评审时（跨模块契约/新增 IPC 面/安全面）做七维自查并处理 P1（见 `$petri-code-review`）
- [ ] plan 每条验收门禁用**当前**证据对账（不追旧绿；复用须 digest/环境/契约一致）
- [ ] `npm run closeout -- --gate <本包专项门禁>`（门链以 package.json 的 closeout 脚本现读），fail-fast
- [ ] 红旗如实归属：不算本包通过，也不算本包失败
- [ ] 跳过标 SKIPPED + 原因；未跑/失败/复用不得称 freshly passed

## 2. 回写与门禁

- [ ] plan §状态头（active → completed）+ canonical roadmap 顺位更新
- [ ] `docs/project-workspace-handoff.md`、`docs/ui-productization-audit.md`（UI 增量 in_progress → verified 需实机证据）
- [ ] `handoff:auto`→`handoff-current.md`
- [ ] `docs/DOC-REGISTRY.json`：status → `completed`/`reference`/`superseded`
- [ ] `npm run docs:reconcile` 逐条审阅；本轮至少处理一条归档/孤岛候选或声明"零候选"
- [ ] `npm run docs:check` 绿才可宣称收口
- [ ] 按 `AUDIT-LOG-ENTRY-TEMPLATE.md` 写收口行；「G0 永久 maintained · G1 进行中（六序按令推进）」恰一次

## 3. 收口语义自检

- [ ] `completed`/`qualified`/`verified` 每字有契约证据；WIP 零触碰面留痕
- [ ] 已按 `references/NEXT-STEP-BRIEF.md` 输出下一步提示
- [ ] 观感项见 AGENTS.md：有偏好裁决走预审闭环留判据，无偏好裁决不代签
- [ ] 同提交按 `references/NEXT-PHASE-PROMPT-HANDOFF.md` 落档下一阶段提示词
