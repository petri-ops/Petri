# 当前交接（自动生成）

> 本文件由 `scripts/handoff-auto.mjs` 在每次 `npm run closeout` 末尾自动生成（勿手改）；深度说明见 [`handoff-2026-12-22.md`](./handoff-2026-12-22.md)。
> 生成时间：2026-12-24 · HEAD：`ceb04da08` · 分支：`main` · 工作树：有 12 个未提交改动（closeout 后提交）

## 最近完成（来自 AUDIT-LOG）
- （未解析到完成行）

## 活跃计划与未完成项（来自 DOC-REGISTRY active 计划）
### [REMAINING-WORK-PLAN-2026-11-23](./remaining-work-plan-2026-11-23.md)
- BLOCK-520 OB-001/004/007 → OB-002/003/005 → OB-008/009 · P0 让失败可见 → P1 链路可追/状态可量 → P2 控制闭环；逐波发令、单工作包串行，第 9 项外部监督器 C 已落 + A-会话级 L2 已落（2026-11-25）、L3 永久不做 · P0 S~M / P1 M / P2 M+待裁 · docs/block520-harness-observability-plan.md（含 §1 核码纠偏）；acceptance/harness-observability/U-EXTERNAL-SUPERVISOR.md（pending_user_ruling）
- 通用 Agent 内核 SDK 边界化（AGENT-KERNEL-SDK） · UPG 全部收口后（用户 2026-12-15 裁决「UPG 全部完成之后再做比较好，可以先立项，排上队」；UPG-P0-01…UPG-P2-04 未全部收口前不开工） · L（S0 边界测绘 S → S1 仓内抽包 core/packages/kernel + Petri 第一宿主 M/L → S2 第二宿主 demo M → S3 对外 SDK 另行裁决） · docs/agent-kernel-sdk-plan-2026-12-15.md（registry AGENT-KERNEL-SDK-PLAN-2026-12-15，planned）
- C-50 跨机 7×24 中心调度 · 场景裁决（共享工作区/常驻节点/Web 入口）+ 先答「中心权限边界到哪、本地主权从哪开始」，才立项 BLOCK · L · backlog:303
- D-04 i18n 资源抽离 · 是否国际化/哪些语言/react-i18next 还是自研 · L · AUDIT-LOG:190 / backlog:351
- C-26/C-27 judge 读数 · 是否批一次真实 Provider 预算做成对实验 · M · backlog:364-365
- C-56 英文另批 · 维持未裁决（本批只按通用保内核出建议、F 类 N/A） · 英文 F 类判据是中文现象的外推，需先定判据再谈覆盖，不先造标准。
- D-04 i18n · 不做 · 当前 G0 无多语言用户场景，引入框架属产品级新依赖，需明确语种与维护边界。
- G0 qualified 视觉证据 · 批准补 distinctStates 唯一性断言（接受 G0 门先红） · 5 张 PNG 仅 4 唯一态属事实缺口，补断言是诚实修复；先红比假绿更符证据自证。
- C-32 env='1' · 按独立 M 包在漂移门就绪后做 → 执行纠正（2026-11-24）：不立项 · 核码发现已由 BLOCK-211 清偿（8a0731672，2026-10-18，真相表 12/12 绿）；原建议基于未核码的过期台账。
- D-01 Result Studio requalification：G1+ + 七项前置，发布/资格声明前必须处理（L）。
- D-03 Windows 代码签名：等 EV/标准证书，到位前不翻 windows-x64.supported（M）。
- D-05 Q9 平台项：E7 macOS 构建、L4 sidecar、K4 OS 通知历史、D1 低峰计价——等 Mac 硬件/provider 电价真值/OS 数据源（L）。

其他 active 文档（无自动提取项，按需阅读）：`docs/g0-living-foundation-plan.md`、`docs/next-steps-roadmap.md`

## 最近提交
- ceb04da08 DOC: require 3-check verification before labeling code dead or split-brain
- a555e58d0 FIX: enforce execution admission on SSH exec, execBackground, and resident_task_create
- e50dae128 FIX: enable canonical SQLite foreign_keys = ON with read-only startup check
- 7891e3f3b FIX: sync protocol tool catalog, lifecycle/static tests, readings JSON, vendor lock, and rename p0-p2 tests
