# 通用 Agent 内核 SDK 边界化 — 立项排队（2026-12-15）

> **用户裁决（2026-12-15）**：「按照规划，我觉得 UPG 全部完成之后再做比较好，可以先立项，排上队。」
> **文档定位**：`AGENT-KERNEL-SDK-PLAN-2026-12-15` · canonical living-plan（planned / queued）——只登记方向、范围与排队位置；不占串行工作包槽位、不自动开工、未获发令不启动。
> **准入闸门**：`docs/product-upgrade-plan-2026-12-14.md` 的 UPG-P0-01 … UPG-P2-04 全部收口后，才按本文件逐包发令。

## 1. 目标（对标 Qoder Agent SDK 的形态）

把驱动 Petri 自身的「通用 agent 运行时」以 SDK 形式开放：任务规划、工具调用、上下文与会话管理、权限管控、长短期记忆——一套内核实现，可嵌入其他产品（TS / Python / Java 应用）；未来新产品只关注界面与内容，不再重复模型交互层。

## 2. 现状基线（2026-12-15 评估现读，开工前需复核）

- **体量**：通用内核候选模块 19,961 行（core/petri-server 内：模型交互 3,733 / 主循环+harness+审批+决策 9,992 / 工具契约与执行 2,989 / 记忆·观测·事件·任务存储 3,247）；加 `core/shared-backend` 的 `llm-providers` 4,160、`loop-checkpoint` 861、`loop-repair-strategy` 971 等约 2.7 万行，≈ 全盘产品代码（325,915 行）的 8%。
- **Harness 专属**：`helpers/harness` 976 + `harness-integration` 304 + `routes/ai-agent/harness.js` 34 = 1,314 行（约 0.4%）。
- **稳定性现状（内部级，非对外 SDK 级）**：closeout 28/28、Harness HK-01 16/16、Golden Task 6/6（mock 脚本化 provider）；无 ports/协议抽象（内核直接 require `db.getDatabase()` / Express routes / 全局单例）、无版本化、无多语言 client；项目仍在 G0（v0.0.7）。
- **能力缺口**：UPG-P1-03 工具契约 2.0、UPG-P1-04 模型路由与成本账本、UPG-P1-05 信任产品化尚未收口（UPG-P1-02 上下文与记忆 2026-12-15 已收口）。

## 3. 建议工作包（UPG 全部收口后逐包发令，开工时按 checklist 细化）

| 包 | 内容 | 体量 |
| --- | --- | --- |
| KERNEL-SDK-S0 | 边界测绘（只读）：内核模块依赖清单 + ports 草案（Model / Tool / Policy / Storage / Event）+ 协议草案 | S |
| KERNEL-SDK-S1 | 仓内抽包 `core/packages/kernel`；petri-server 改为消费它（Petri 为第一宿主，单一真源）；零行为变化、同套 HK-01 + Golden Task 全绿 | M/L |
| KERNEL-SDK-S2 | 第二宿主 demo（CLI 或最小产品）：用真实 Provider 跑一遍 Golden，证明「只写界面 + 内容即可」 | M |
| KERNEL-SDK-S3 | 对外 SDK（另行裁决）：版本化、文档、多语言薄 client（TS 先行，Python/Java 走协议）；是否独立仓 / npm 发布须单独发令 | L |

> S0–S3 不一次开工：S0 可在 UPG 收口后先批；S1 起须逐包单独发令。

## 4. 非范围与红线

- 本文件 = 立项排队，不是开工授权；UPG 全部收口前零实现、零代码改动。
- 单一真源（G5）：抽包后 petri-server 不得保留第二份实现；同一套 Golden / 契约测试跨宿主跑。
- 不新增产品级依赖；不改既有裁决；不翻观感项；G1+（Provider 矩阵 / 公证签名 / GA / 远程发布）不碰。
- Petri 私有提示词 / 人设、凭据与审批安全边界必须参数化，不得泄漏或弱化进 SDK；对外发布 / 分发须 owner 发令。

## 5. 依赖与完成语义

- **依赖**：UPG-P0-01 … UPG-P2-04 全部收口（尤其 UPG-P1-03 工具契约 2.0、UPG-P1-04 成本账本、UPG-P1-05 信任产品化）。
- **本档完成语义**：立项登记完成（planned / queued）；各子包开工须按 `WORK-PACKAGE-LAUNCH-CHECKLIST` 占串行槽位、HK-01 红绿先行、定向测试 + closeout + 证据落 `acceptance/` + 六件套回写。

G0 永久 maintained · G1 进行中（六序按令推进）。
