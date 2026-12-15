---
name: capability-intake
description: Use when an external capability must be internalized (idea/URL/kb-ref): register candidate + draft only. 外部能力内化。
---
> 归属（2026-12-15 H5 新结构）：**共享** — 外部能力内化流程（候选+评审稿）可复用；Petri 候选池/AUDIT-LOG/治理红线属宿主接线。


# Capability Intake

## 红线

1. **D2**：只登记候选+出评审稿；**启动实现永远需用户显式发令**（G0 串行）。
2. **D5 fail-closed**：`license_unknown` 停等裁决，不猜不引入不下载；可标 true 登记，安装/引依赖/运行时消费禁。
3. 零新依赖；只读内化（借形/内核）；评审稿按 TASK-FORM-TAXONOMY；不造第二套治理（见 AGENTS.md）/不碰 G1+。

## Step 1 · 接收与解析

- **A 一句话**（`source_type=utterance`）：原话+时间戳，`license=self-authored`；抽能力动词/对象/约束。
- **B 文档链接**（`source_type=url`）：URL+抓取时间；`web_fetch` 抓取、快照+sha256 落 `acceptance/capability-intake/`；LICENSE→`license`，追不到→`license_unknown=true`。
- **C 资料库引用**（`source_type=knowledge-ref`）：库名/文档ID/版本；知识检索取片段+出处；第三方追 license，追不到走 D5。

## Step 2 · 理解拆解与内化设计

1. 原子化：拆成可独立验收的最小能力；分离可借鉴内核 vs 不可复制资产。
2. 缺口对照（D6 只读）：比对 skill-registry/工具清单，已有标「已有」。
3. Petri 形态：答「与通用 agent 差别？可审计/治理透明/证据自证」，否 `advice_only`。

## Step 3 · 候选登记与评审稿

1. 候选池新行（C- 防撞号）+ AUDIT-LOG 广播；状态 `planned`/`pending_user_ruling`。
2. 评审稿：独立 plan（范围/非范围/裁决点/预期/风险），只评不启动。
3. append-only 追加 `acceptance/capability-intake/provenance.jsonl`：`id·source_type·uri·captured_at·author·license·license_source·sha256·internalization_plan·license_unknown`。
4. 汇报候选编号+评审稿指针+license 状态；不发令不排期。

Closing：候选池行+AUDIT-LOG 在册 · 评审稿登记 · provenance 行追加 · 用户清单含「启动待发令」。
