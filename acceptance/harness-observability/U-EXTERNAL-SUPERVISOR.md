# U 类裁决材料 · 会话级外部监督器（2026-11-25 · 2026-12-21 ruled：owner 选 C；C 已落，A-L2 已落，L3 永久不做）

> 来源：兴奋 2026-11-25 harness 评估整改清单第 9 项；归属 BLOCK-520 §2 P2 单列，**不开工**。
> 现状核码：`loop-orchestrator.js` 1658 行是进程内状态机（checkpoint/stall-resume/退避重试/成本熔断/finalization retry）；进程死或会话断后只剩 DB 级 `recovery_required` + `stale-running-reconciler.js` 60s 兜底对账——**无心跳/超时重启/异常升级的外部监督层**。这是「能完成任务但体感不稳」的结构性缺位。

## 一、形态候选（只列差异，不预设结论）

| 方案 | 形态 | 覆盖面 | 代价/风险 |
|---|---|---|---|
| A 本地守护进程 | 独立 Node 常驻，探 live tasks 心跳，超时按既有恢复链重启 | 本机会话全量 | 新常驻进程/端口与权限面，可能与 owner dev 实例冲突 |
| B Agent 内监督工具 | 以既有 agent task 机制派「 watchdog 子任务」定期检查 | 仅同一 agent 会话 | 复用现成链但监督者与被监督者同进程，结构性盲区不消失 |
| C 仅告警不动作 | 外部心跳超时只写 incident-log + 通知，不做重启 | 观测补位、不动控制面 | 不解决「卡死无人接管」，但风险最低 |
| D 暂不做 | 维持 DB 级恢复 + 对账 | 无 | 体感不稳根因保留 |

## 二、单一推荐

**C 先行（只告警不动作）**：先把「进程死/会话断」从不可见变成可见（接 OB-004/007/003 的 error-log + metrics + health），拿到真实事故频次与形态后再决定 A/B。理由：A/B 都涉及**自动重启/杀进程**这一不可逆控制面，且会触碰 owner dev 实例纪律；C 只补观测、零控制面扩张，符合本地主权与全链可审计。

## 三、红线与退出条件
- 未获裁决不写任何守护进程/自动重启代码；不改 loop 三档契约与 DB 恢复语义。
- 若裁 A/B，必须先定义进程身份/豁免清单（owner 实例/9223 不得误杀），并按 `DEV-DECISION`/日志审计留痕。
- 裁决口令：「外部监督器 C 先行」= 只做告警观测；「做 A」/「做 B」= 立项独立工作包并先出权限边界材料；「暂不做」= 维持现状。

status: ruled（2026-12-21 owner「选 C」：C 形态已落并在主线（`server/helpers/runtime/external-supervisor.js`，队列4 `450483bc3`）；后续 2026-11-25 owner 裁决「做 A-会话级」直达 L2 亦已落（`external-supervisor-controller.js` + `A-L2-EVIDENCE.md`）；L3 进程级 kill/restart 终裁永久不做）
