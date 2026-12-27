---
capability: milestone-1-approval-recovery
status: completed
goal: 按最小权限记忆安全审批，并让执行失败与文件改动可追踪。
acceptance:
  - 真实审批存储、隔离测试、离屏交互、影响面与收口门禁。
reopen: 新增授权工具或改变风险边界须重新评审。
---
# 里程碑 1 · 审批与执行反馈

M1-APPROVAL-RECOVERY-2026-12-27 · completed · P0-LAUNCH

2026-12-27 用户发令「可以的 里程碑1开工 冲」实施完成（提交 `25355edad`），后续经 owner 实机验收原话「可以翻为 verified」签收 `UI-844`，配套设置面板瘦身（`UI-845` / `4c6b1caa6`）与视觉呈现重构（`UI-846` / `ed0139da8`）亦全部翻 `verified` 正式收口，单包串行槽位已空出。未知 `CLAUDE-2.md` 未触碰。G0 永久 maintained · G1 进行中（六序按令推进）。

## 范围与验收

1. 复用 guard-ack、approval_persistence 与 permission.resolved，原有单次和任务批准之外，只允许低风险工作区读取按原参数、用户、会话或项目、全局记忆。拒绝优先、可撤销，不扩展命令、写操作或服务信任。
2. 桌面控制沿用 tool_jobs。需人工接管的语义阻断，敏感与不明动作现场确认，低风险操作可按既有授权边界执行。检查批准过期、参数替换、跨会话与重复消费。无可信目标语义时不推定安全。
3. UI-844 在现有消息错误卡提供可追踪恢复建议，时间线从成功工具事件汇总改动，不推断工作树净增量。
4. 先跑失败用例，再以隔离 SQLite、策略和组件行为测试复验。离屏验证使用本机测试实例，不执行真实高风险操作。收口要求影响面测试、主题契约、closeout 和交接回写，未获观感签收保持 in_progress。

## 边界

0 新依赖。不新建审批引擎，不改独立仓、Provider 或发布流程。排除里程碑 2 的浏览器接管系统。证据归入 acceptance/m1-approval-recovery-2026-12-27/。
