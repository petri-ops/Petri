# UPG-P0-02 规则保全对照表（Rule Parity）

> 用途：证明「7 组重复规则 → 唯一 canonical + 指针化」**语义零丢失**。每行 = 一条规范语义，标注原承载点 → 唯一 canonical → 指针化承载点。
> 基线：`acceptance/upgrade-2026-12-14/baseline.json`（指令 40 文件 / 156,716 字符 / 红线词 216，「必须|不得|禁止|红线」口径）。
> 收口实测（2026-12-15）：指令 40 文件 / **59,770 字符** / 红线词 **101**（较基线 -61.9% / -53.2%，`.md` 文件数不变）。
> 机器门禁：`test/upg-p0-02-instruction-slimming.test.mjs`（本表行数 ≥21、G1–G7 齐全、canonical 路径真实存在、指针承载点含 canonical 文件名）。

## 七组重复规则 → canonical 映射

| 组 | 规则ID | 规则语义（一句） | 原承载点 | 唯一 canonical | 指针化承载点 |
| --- | --- | --- | --- | --- | --- |
| G1 | R01 | 每次任务完成/交付都输出下一步提示（纯问答至少一行「队列未变」） | AGENTS.md:198 · dev-infra/SKILL.md:150 · governance/SKILL.md:138 | .agents/skills/petri-project-governance/references/NEXT-STEP-BRIEF.md | AGENTS.md · petri-dev-infra/SKILL.md · petri-project-governance/SKILL.md · NEXT-PHASE-PROMPT-HANDOFF.md · STAGE-CLOSEOUT-CHECKLIST.md |
| G1 | R02 | 建议只给一条（Jev 单一建议），禁止「或」式多选/候选菜单 | AGENTS.md:198 · governance/SKILL.md:138 · NEXT-STEP-BRIEF.md:49 | .agents/skills/petri-project-governance/references/NEXT-STEP-BRIEF.md | AGENTS.md · petri-dev-infra/SKILL.md · petri-project-governance/SKILL.md |
| G1 | R03 | confidence 与计数（Q-MATRIX/active/队列）必须脚本/canonical 现读，禁止编造或沿用上轮 | NEXT-STEP-BRIEF.md:50 · dev-infra/SKILL.md:158 | .agents/skills/petri-project-governance/references/NEXT-STEP-BRIEF.md | AGENTS.md · petri-dev-infra/SKILL.md |
| G1 | R04 | advice-only：未获发令不得开工（预授权连续工作除外） | NEXT-STEP-BRIEF.md:57 · governance/SKILL.md:145 | .agents/skills/petri-project-governance/references/NEXT-STEP-BRIEF.md | AGENTS.md · NEXT-PHASE-PROMPT-HANDOFF.md |
| G2 | R05 | `pending_human_eye` 观感项不得代签；`verified` 必须有实机证据（静态证据不够） | AGENTS.md:245-259 · petri-ui-design/SKILL.md:63,72 · review-checklist.md:39 · NEXT-PHASE-PROMPT-HANDOFF.md:36,54,69 · STAGE-CLOSEOUT-CHECKLIST.md:19,45 | AGENTS.md §用户偏好 canonical | petri-ui-design/SKILL.md · review-checklist.md · NEXT-PHASE-PROMPT-HANDOFF.md · STAGE-CLOSEOUT-CHECKLIST.md |
| G2 | R06 | 有用户偏好裁决 → 走偏好预审闭环（预审→优化建议→自动优化→复验→翻 verified） | AGENTS.md:259 · NEXT-PHASE-PROMPT-HANDOFF.md:54 · STAGE-CLOSEOUT-CHECKLIST.md:45 | AGENTS.md §用户偏好 canonical | petri-ui-design/SKILL.md · review-checklist.md · STAGE-CLOSEOUT-CHECKLIST.md |
| G2 | R07 | 无偏好裁决不主动预审，维持 `in_progress` 零代签 | AGENTS.md:259 · NEXT-PHASE-PROMPT-HANDOFF.md:69 · STAGE-CLOSEOUT-CHECKLIST.md:45 | AGENTS.md §用户偏好 canonical | NEXT-PHASE-PROMPT-HANDOFF.md · STAGE-CLOSEOUT-CHECKLIST.md |
| G2 | R08 | 三种保留情况：①新维度无偏好先给 3–5 条候选请一次裁决 ②预审 3 轮不过打包给方向 ③非判据点给一个建议+一句理由 | AGENTS.md:245-250 | AGENTS.md §用户偏好 canonical | （最高保护等级，无副本） |
| G3 | R09 | closeout 全绿是收口必要非充分条件；canonical 回写（工作包/roadmap/handoff/AUDIT-LOG/UI 台账）仍须单独完成 | petri-dev-infra/SKILL.md:36-42 · governance/SKILL.md:69-77 · AGENTS.md:208 | .agents/skills/petri-project-governance/references/STAGE-CLOSEOUT-CHECKLIST.md | AGENTS.md · petri-dev-infra/SKILL.md · petri-project-governance/SKILL.md |
| G3 | R10 | 未跑 `docs:reconcile` 并通过 `docs:check` 前不得宣布 completed/qualified/verified | AGENTS.md:208 · governance/SKILL.md:76 | .agents/skills/petri-project-governance/references/STAGE-CLOSEOUT-CHECKLIST.md | AGENTS.md · petri-project-governance/SKILL.md |
| G3 | R11 | 未验不得宣称：不得把定向通过表述为全量通过；未跑/跳过/复用不得报成 freshly passed | AGENTS.md:212,232,258 · governance/SKILL.md:121 | .agents/skills/petri-project-governance/references/STAGE-CLOSEOUT-CHECKLIST.md | AGENTS.md · petri-project-governance/SKILL.md |
| G3 | R12 | 收口七步顺序：逐条验收证据→回写→registry 状态→reconcile→docs:check→报告→落档下一阶段提示 | governance/SKILL.md:69-77 | .agents/skills/petri-project-governance/references/STAGE-CLOSEOUT-CHECKLIST.md | petri-project-governance/SKILL.md |
| G4 | R13 | 默认只跑与改动面相关的定向测试，不跑全量 `test:all:workspace` / `npm run check` | AGENTS.md:222 · petri-dev-infra/SKILL.md:39 · governance/SKILL.md:112-115 | .agents/skills/petri-project-governance/SKILL.md §Choose the smallest sufficient validation scope | AGENTS.md · petri-dev-infra/SKILL.md · PRODUCT-PRINCIPLES.md |
| G4 | R14 | 影响范围未知 fail-closed 升级全量，不得静默漏测 | AGENTS.md:224 · PRODUCT-PRINCIPLES.md:28-30 | .agents/skills/petri-project-governance/SKILL.md §Choose the smallest sufficient validation scope | AGENTS.md · PRODUCT-PRINCIPLES.md |
| G4 | R15 | 复用绿化结果须源/依赖 digest 匹配；不同时跑 `npm test` 与 `npm run check` | governance/SKILL.md:118-127 | .agents/skills/petri-project-governance/SKILL.md §Choose the smallest sufficient validation scope | petri-dev-infra/SKILL.md |
| G4 | R16 | 治理门禁 `docs:check` 与 `ui:audit:check` 必须跑（秒级） | AGENTS.md:230 | .agents/skills/petri-project-governance/SKILL.md §Choose the smallest sufficient validation scope | AGENTS.md |
| G5 | R17 | `AGENTS.md` 是唯一工程指令；`CLAUDE.md` 只做兼容路由，不复制状态 | AGENTS.md:171-179 | AGENTS.md | CLAUDE.md |
| G5 | R18 | 不得造第二套 executor / Job / Artifact / Workflow / Loop / 项目状态 / UI 真值 | governance/SKILL.md:129 · PRODUCT-PRINCIPLES.md:6-8 | AGENTS.md | petri-project-governance/SKILL.md · PRODUCT-PRINCIPLES.md · capability-intake/SKILL.md |
| G5 | R19 | Agent skill canonical 只在 `.agents/skills/`，宿主目录只用同名相对符号链接，禁止第二份副本 | AGENTS.md:204 | AGENTS.md | PRODUCT-PRINCIPLES.md（随包速查，冲突以宿主为准） |
| G5 | R20 | 同一 `truthDomain` 拒绝第二个 active canonical（禁止多份计划宣称同一事实） | governance/SKILL.md:40 · AGENTS.md:212 | AGENTS.md | petri-project-governance/SKILL.md |
| G5 | R21 | 能力承接（capability-intake）不替代既有治理链、不造第二套治理 | capability-intake/SKILL.md:17,55 | AGENTS.md（唯一工程指令） | capability-intake/SKILL.md（本域应用注释） |
| G6 | R22 | 同类缺陷第二次出现（修复/评审/实机）必须转化为机械门禁 | governance/SKILL.md:60-64 · petri-code-review/SKILL.md:40,66 · DEBUGGING-ATTRIBUTION-DISCIPLINE.md:39 · POSTMORTEM-TEMPLATE.md:18,25 · petri-dev-infra/SKILL.md:8,86,144 · TASK-FORM-TAXONOMY.md:31 · petri-css-theme/SKILL.md:40,54,67 | .agents/skills/petri-project-governance/SKILL.md §Convert recurring defects into gates | petri-code-review/SKILL.md · REVIEW-REPORT-TEMPLATE.md · DEBUGGING-ATTRIBUTION-DISCIPLINE.md · PRODUCT-PRINCIPLES.md |
| G6 | R23 | 固化三判据（≥2 次 + 后果隐性滞后 + 判据可机械化）三条全中才固化 | PRODUCT-PRINCIPLES.md:10-20 | .agents/skills/petri-dev-infra/references/PRODUCT-PRINCIPLES.md（数值阈值） | petri-project-governance/SKILL.md §Convert recurring defects into gates |
| G6 | R24 | 反面红线：状态类事实永不固化（门禁只编码流程与判据） | PRODUCT-PRINCIPLES.md:16 · governance/SKILL.md:64 | .agents/skills/petri-project-governance/SKILL.md §Convert recurring defects into gates | petri-dev-infra/SKILL.md · PRODUCT-PRINCIPLES.md |
| G6 | R25 | 任何事故必须复盘且教训落地（环境纪律/清单项/门禁），「只记录」不算结果 | governance/SKILL.md:65 · POSTMORTEM-TEMPLATE.md:18,25 | .agents/skills/petri-project-governance/SKILL.md §Convert recurring defects into gates | POSTMORTEM-TEMPLATE.md |
| G7 | R26 | 决策建议器五个时点「到点即跑」（test:suggest / doc:suggest / failure-triage / next:suggest / output:judge），不需用户提醒 | AGENTS.md:197 · petri-dev-infra/SKILL.md:146-148 · DEV-DECISION-TOOLS.md:6-17 | .agents/skills/petri-dev-infra/references/DEV-DECISION-TOOLS.md | AGENTS.md · petri-dev-infra/SKILL.md · petri-project-governance/SKILL.md |
| G7 | R27 | 零建议/降级=如实记录不是故障；建议只附加，不替代 impact-map 下限、收口门禁或回写纪律 | DEV-DECISION-TOOLS.md:66-76 · petri-dev-infra/SKILL.md:148 | .agents/skills/petri-dev-infra/references/DEV-DECISION-TOOLS.md | AGENTS.md · petri-dev-infra/SKILL.md |
| G7 | R28 | `jev×N` 必须重跑 `npm run decision:session` 取本轮增量，复用上一轮数字即违规；零次如实标 `jev×0` | AGENTS.md:199 · petri-dev-infra/SKILL.md:161 | AGENTS.md §用户偏好 canonical | petri-dev-infra/SKILL.md · DEV-DECISION-TOOLS.md |
| 次级 | S01 | 会话恢复顺序（AUDIT-LOG → git/证据 → roadmap/handoff/DOC-REGISTRY） | AGENTS.md:175,183 · petri-dev-infra/SKILL.md:29 · WORK-PACKAGE-LAUNCH-CHECKLIST.md:8 | .agents/skills/petri-project-governance/SKILL.md §Load the governing context | AGENTS.md · petri-dev-infra/SKILL.md |
| 次级 | S02 | 子 Agent 委派契约（任务书填不满即不该委派；主 Agent 终审；含糊/破坏性/安全敏感/治理裁决/紧密耦合/跨模块架构不委派） | AGENTS.md:155-167 · petri-dev-infra/SKILL.md:119-122 | .agents/skills/petri-dev-infra/templates/delegation-contract.md | AGENTS.md · petri-dev-infra/SKILL.md |
| 次级 | S03 | 无可见窗口纪律（禁 `PETRI_TEST_ONSCREEN`；截图失败如实记 `screenshot_unavailable`） | petri-dev-infra/SKILL.md:48-60 | .agents/skills/petri-dev-infra/dev-verify/README.md | petri-dev-infra/SKILL.md |

## 用户裁决级保全语义（非规则条目，压缩时逐义保留）

| # | 语义 | 现落点 |
| --- | --- | --- |
| P01 | 输出简洁（最高优先，禁啰嗦） | AGENTS.md §用户偏好 canonical |
| P02 | 输出简洁/emoji/中英混排/标题按钮文案/审美通则/交互通则/工程通则（完整裁决语义） | AGENTS.md §用户偏好 canonical（含 `docs/user-preferences-codification.md` 指针） |
| P03 | 两阶段口径：G0 永久 maintained · G1 进行中；字面 `G0 开发期` 保留为 block491 机器锚点 | AGENTS.md §阶段口径 |
| P04 | qualificationEligible:false 是常态事实，不写待办 | AGENTS.md §阶段口径 · governance/SKILL.md §validation scope |
| P05 | 观感签字纪律 + 偏好预审闭环七条边界 | AGENTS.md §用户偏好 canonical（G2） |
| P06 | 三种保留情况 ①②③ | AGENTS.md §用户偏好 canonical（G2） |
| P07 | 人设一句话 + 魂/形 + 立项自检问句 | AGENTS.md §产品个性（对标不改魂） |
| P08 | 单工作包串行（并行只限三面不相交） | AGENTS.md §治理、收口与验证 |
| P09 | 无可见窗口纪律（禁 PETRI_TEST_ONSCREEN） | petri-dev-infra/dev-verify/README.md |
| P10 | 能力承接 D2 边界：启动实现永远需用户显式发令；license_unknown fail-closed | capability-intake/SKILL.md |
| P11 | 视觉验收四红线（UI-437）+ 布局层重构/高度链路/页头标准件（用户裁决 2026-11-03/04） | petri-css-theme/SKILL.md §2.6/§3/§5/§6 |
| P12 | 依赖默认答案 = 不加；收口笔录如实写「N 新依赖」 | AGENTS.md · DEPENDENCY-CHANGE-CHECKLIST.md |
| P13 | 不改写历史 / 证据不可动 / 不删他人 WIP | AGENTS.md · governance/SKILL.md §Archive |
| P14 | 对外动作与外部采购逐项等主人发令；签名/公证是 G1 可选非硬门 | AGENTS.md §阶段口径 |
| P15 | 决策建议器到点即跑 + 透明标签 jev×N 重跑取数 | AGENTS.md · DEV-DECISION-TOOLS.md |
| P16 | 预授权连续工作模式（无预授权默认汇报后等裁决） | petri-dev-infra/SKILL.md |
| P17 | 无人化验收阶梯四级（含人测兜底证据形态） | petri-dev-infra/SKILL.md |
| P18 | HK-01 红绿先行（豁免四类，不加新机械门禁） | petri-dev-infra/SKILL.md |
| P19 | 后台任务等待纪律（禁 sleep 盲等；关键门禁前台跑） | petri-dev-infra/SKILL.md |
| P20 | 代码质量门禁纪律（secret/arch/lint/types + knip 棘轮/只读报告） | petri-dev-infra/SKILL.md · docs/block-105-code-quality-governance-plan.md |
| P21 | 端口与后端实例唯一标准源（唯一 spawner / 隧道一机一口 / 绕开 TUN） | petri-dev-infra/SKILL.md |
| P22 | 一键回写自动化（ledger:write）与 docs-touch 占比监控（<30%） | scripts/ledger-write.mjs · scripts/docs-touch-monitor.mjs（本包新增） |
| P23 | 委派禁区：需求含糊/破坏性/安全敏感/治理裁决/紧密耦合/跨模块架构判断不委派 | templates/delegation-contract.md |
| P24 | dev 栈就绪三面齐（vite :3000 + 后端 :3001 + CDP 页面）；只打 API 不算 UI 在场证据；cwd 陷阱与黑屏恢复 | petri-dev-infra/SKILL.md · scripts/restart-dev-stack.sh 头注释 |
| P25 | auto-sync：拉自动、推不自动；分叉只登记 events；脚本禁写 AUDIT-LOG；会话启动对账 | petri-dev-infra/SKILL.md · scripts/auto-sync-remote.sh 头注释 |
| P26 | push 失败保留本地 commit 并标 `external-blocked`，不重写历史、不强推 | NEXT-PHASE-PROMPT-HANDOFF.md §继承与降级 |
| P27 | UI 进度对账先核对已有 Git 提交证据；`dev Electron 边界内 verified` / `packaged 边界内 verified` 为当前阶段最高证据等级 | AGENTS.md §用户偏好 canonical · §阶段口径 |
| P28 | 评审纪律：不橡皮图章、不软化、能量化就量化、自评与评审同标准；调试引用全 URL 深链、跨模型复核须声明 | petri-code-review/SKILL.md · DEBUGGING-ATTRIBUTION-DISCIPLINE.md |
| P29 | 审计条目处理完改 ✅ 并在处理记录登记；恢复顺序以 governance `SKILL.md` 为 canonical | AGENTS.md · governance/SKILL.md |

## 同批漂移修正（canonical 化时一并清）

| 漂移 | 处置 |
| --- | --- |
| 评审维度 6 vs 7（AGENTS.md 写「六维度评审」） | 统一为**七维度**，AGENTS.md 改指针、petri-code-review/SKILL.md 列七维 |
| `AGENTS.md:37` 的 `G0 开发期` 字面（block491 noG1Plus 读数的唯一命中） | 保留字面于「不写旧句……（字面 `G0 开发期` 是机器锚点，不得删改）」 |
| PRODUCT-PRINCIPLES.md 残留旧 G0 口径 | 删除旧状态枚举、改为「阶段口径以 AGENTS.md 现读为准」 |
| NEXT-STEP-BRIEF.md 的 Result Studio/RS-P7 过时行与示例数值 | 删除过时状态行与示例数值，保留「现读」规则 |
| petri-dev-infra/SKILL.md 硬写「十三门」 | 改为「门数以 package.json 的 closeout 脚本现读」 |
| petri-css-theme/SKILL.md 编号 5. 重复 | 恢复页头标准件（列为 §2.6）与 §5 布局层、§6 高度链路；全文仅一个 `5. ` 行 |
| AGENTS.md 自指冗余（BLOCK-61 改名前同名） | 删除 |
| STAGE-CLOSEOUT-CHECKLIST.md「六维自查」 | 改为「七维自查」 |
| OpenCodeReview（ocr）可选评审命令 | 退役：现流程/门禁未使用、外部工具未装；评审按 `petri-code-review` 七维 + 自评/评审同标准，如需接入另立票 |
| auto-sync 全量运行手册（原 dev-infra 第 8 条） | 压缩为四纪律 + 指针（细则留在 `scripts/auto-sync-*.sh` / `auto-sync-mac-setup.sh` 头注释） |
| dev 栈三面齐/黑屏恢复/cwd 陷阱长文 | 压缩为三句 + 指针（细则留在 `scripts/restart-dev-stack.sh` 头注释与 `dev-verify/README.md`） |
| 六序现状/模型选择器等状态性描述 | 删除（状态只活在 canonical 文档，不在指令复制） |
| 用户偏好 canonical 段细节 | 恢复原裁决语义（不新增/不放宽）；补 `docs/user-preferences-codification.md` 指针 |
| 委派禁区/代码质量 knip 棘轮/审计闭环 | 补回；见 P20/P23/P29 |
