# 审计广播台历史归档 · through 2026-12-15

> 来源声明：本档由 scripts/audit-log-compact.mjs 自动剪切生成（BLOCK-170 自稳设计；
> 活跃台只留「最后更新」链最近 8 条，本档=被淘汰链行原文追加，搬移不改写）。
> 状态与完成语义以 canonical 文档（roadmap/plan/DOC-REGISTRY）为准，本档仅作广播历史追溯。

最后更新：2026-12-15（✅ **REL-1-HOST-SDK-RELEASE-PIN-CANARY-ROLLBACK-2026-12-15 收口**：用户发令继续 P0 REL-1——`test/host-sdk-release-pin.json`（protocol v1 schema SHA / host-sdk 1.0 freeze SHA / Node 测试版本 v24.16.0+v24.24.0 / EVAL-1 基线绑定 / runbook）+ `scripts/host-sdk-release-pin.mjs`（commit/tag、Node 绝对路径/版本、schema/freeze/包 exports、EVAL gate 结果 fail-closed；`--write-record` 需 EVAL gate ok）+ `scripts/host-sdk-release-drill.mjs`（本地 EVAL gate→pin→releases A/B + current symlink→canary 白名单 403→200→full→服务/客户端回滚 rel-a 保留任务→state 快照回滚恢复 rel-task-1/移除 rel-task-2）；runbook 对齐 `aliyun-deployment-implementation-2026-12-15.md` §4（云上操作未执行、需 owner 逐项发令）；npm `release:host-sdk:pin`/`:drill`；HK-01 3/3、定向回归 closeout changed=115/nodeTests=69（460 tests 459 pass/0 fail/1 skip）+ 前端 7/7、post-h9 187、边界 75/41/35 0 违规、lint ledger 181/116 warnings 2371 未涨、knip 351、code-size/tracked-consistency/docs:check PASS；`closeout` 29/29 exit 0（arch-cycles/quality:arch 域不相交 SKIPPED 如实标注；report-only perf/ear 既有红）。代码 `2640854e2`；证据 `acceptance/rel-1-host-sdk-2026-12-15/`；不改 protocol v1 schema/0 新依赖/未发布/未建独立仓/未操作阿里云/未启动后续包/并发 notes WIP 未提交。G0 永久 maintained · G1 进行中（六序按令推进）。）
