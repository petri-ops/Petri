# REL-1 验收证据（2026-12-15）

- 工作包：`REL-1-HOST-SDK-RELEASE-PIN-CANARY-ROLLBACK-2026-12-15`
- 依据：用户发令继续 P0 REL-1；定义与验收见 `docs/host-sdk-post-1.0-optimization-plan-2026-12-15.md` §P0 REL-1（依赖 EVAL-1 发布门）；runbook 对齐 `docs/aliyun-deployment-implementation-2026-12-15.md` §4。
- 代码提交：`2640854e2`；收口提交：本次收口 commit
- 性质：仅 REL-1；不自动发布到公网、未操作阿里云/服务器/nginx（云上操作需 owner 逐项发令）；不改 protocol v1 schema；0 新依赖；未启动后续包；并发 notes WIP 未提交

## 1. 交付物

| 交付物 | 路径 | 说明 |
| --- | --- | --- |
| Pin 清单 | `test/host-sdk-release-pin.json` | protocolVersion 1 / kernelContractVersion 1 / hostSdkVersion 1.0.0 / protocol v1 schema SHA `ffcb842c…e483` / host-sdk freeze 文件 SHA / Node `minMajor 24` + tested `['v24.16.0','v24.24.0']` / EVAL-1 基线绑定 / runbook 指针 |
| Pin 校验 | `scripts/host-sdk-release-pin.mjs` | manifest/record 校验：commit/tag、Node 绝对路径与版本、schema/freeze SHA、host-sdk freeze 状态/6 包版本与 exports、EVAL-1 基线绑定与 gate `ok`；`--write-record` 需 EVAL gate ok；启动前 `--record` 不匹配 exit 1 fail-closed；`--json` 可机读 |
| 本地演练 | `scripts/host-sdk-release-drill.mjs` | EVAL gate → pin record → 临时 deploy root（`releases/rel-a|rel-b` + `current` symlink + state/backups）→ canary 白名单网关（未列入 403 → 加入 127.0.0.1 200 → full 200）→ rel-b 部署 → 服务/客户端回滚 rel-a → state 快照回滚；产出可读证据 JSON，不含 token |
| Runbook/Plan | `docs/rel-1-host-sdk-version-pin-canary-rollback-2026-12-15.md` | 与 Aliyun §4 对齐：systemd 重启/healthz、`ln -sfn /opt/petri/releases/<commit> /opt/petri/current`、`nginx -t && systemctl reload nginx`、`state.json` 备份/恢复、ExecStartPre pin 校验建议、客户端回滚；云上步骤标注需 owner 发令 |
| HK-01 测试 | `test/host-sdk-release-drill.test.mjs` | 3/3：pin manifest 正/负样本；pin record 写入门控与篡改 fail-closed；本地演练全流程（canary/服务回滚/state 回滚/任务保留/客户端回滚/无凭据泄漏） |
| 脚本/治理 | `package.json`、`test/impact-map.json` | `release:host-sdk:pin` / `release:host-sdk:drill`；`rel-1-host-sdk` 规则（脚本分类） |
| 演练产物 | `acceptance/rel-1-host-sdk-2026-12-15/{RELEASE-PIN-RECORD,EVAL-GATE-RESULT,RELEASE-DRILL-RESULT,PIN-CHECK}.json` | pin commit `2640854e2…`（node v24.16.0）；canary 403→200→200；服务回滚保留 `rel-task-1,rel-task-2`；state 快照回滚恢复后 `rel-task-1` 保留、回滚点后任务移除；pin check ok=true |

## 2. 验收结果

| 项 | 结果 | 说明 |
| --- | --- | --- |
| HK-01 | **3/3 PASS** | `node --test test/host-sdk-release-drill.test.mjs` |
| Pin manifest / CLI | **PASS** | `node scripts/host-sdk-release-pin.mjs` PASS（node v24.16.0 / schema `ffcb842c…` / freeze hash）；负样本（commit 不符、非绝对 Node 路径/缺失/未测版本、schema SHA/host-sdk freeze SHA 不符、EVAL 基线缺失/不匹配、runbook 缺失、错误 tag、EVAL gate 失败）全部 fail-closed |
| Pin record | **PASS** | `--write-record` 需 EVAL-1 gate `ok:true`（7 场景/100%/协议 schema 匹配）；record 校验对 commit/tag/Node 路径/版本/schema/evalGate/evalBaseline 篡改全部拒绝；`PIN-CHECK.json` ok=true |
| 灰度演练 | **PASS** | canary allowList `10.0.0.1` → 本地来源 403；加入 `127.0.0.1` → `/healthz` 200 + RPC describe 200；full `allowList ['*']` → 200；纯函数 canary 拒绝外部 / full 允许外部 |
| 回滚演练 | **PASS** | release B（rel-b）部署后服务回滚 rel-a：PID 切换、`rel-task-1/rel-task-2` 保留、rel-a 的 host-protocol 客户端可继续完成任务；state 快照回滚：恢复后 `rel-task-1` 保留、`rel-task-2` 移除、服务可继续创建新任务；详情 `RELEASE-DRILL-RESULT.json` |
| 定向回归 | **PASS** | closeout `test:changed` nodeTests=69（460 tests：459 pass / 0 fail / 1 skip）+ 前端 1 文件 7/7；含 rel-1、eval-1、obs-1、host-sdk-h1..h5、kernel-protocol-loopback 等 |
| 边界/静态门 | **PASS** | boundary kernel 75 / adapters 41 / host 35 0 违规；`quality:types`；`quality:lint:ledger`（181 实际 / 116 条台账，warnings 2371 未涨）；`quality:knip:check`（351 键）；`gate:code-size`（73 文件/70766 行）；`gate:tracked-consistency`（5183 引用）；`gate:checkjs`/`gate:console`/`gate:silent-catch` PASS |
| 文档治理 | **PASS** | `docs:check` 工作树 710 registered（含并发 notes WIP）；clean 提交树 709/691 PASS；registry/README/readings/impact-map 同步 |
| closeout | **PASS（exit 0，29/29）** | 代码+文档 staging 跑：`test:changed` changed=115 / nodeTests=69（460 tests：459 pass / 0 fail / 1 skip）+ 前端 1 文件 7/7；post-h9 contracts 11 文件 187 项 PASS；`gate:arch-cycles`/`quality:arch` 域不相交 SKIPPED（如实标注，不算 PASS）；report-only `quality:perf`/`quality:ear` 既有红；日志 `CLOSEOUT-CODE-STAGE.log.gz`；收口文档定稿后最终跑 `npm run closeout -- --gate release:host-sdk:pin` **30/30 PASS（exit 0）**：changed=121 / nodeTests=61（414 tests：413 pass / 0 fail / 1 skip）+ 前端 7/7；post-h9 187；可选 `release:host-sdk:pin` PASS；`gate:arch-cycles`/`quality:arch` 域不相交 SKIPPED 如实标注；日志 `CLOSEOUT-FINAL.log.gz` |

## 3. 待 owner 拍板 / 遗留限制

- 云上灰度/发布/回滚（nginx 白名单收缩/扩大、systemctl restart/回滚、服务器 `releases/<commit>` + `current` symlink、state 快照恢复、systemd `ExecStartPre` pin 校验接入）均需 owner 逐项发令；本轮未操作阿里云/未发布/未建独立仓。
- 本地 canary 用本地白名单网关演练，不等同真实 nginx 公网流量；真实公网多来源灰度、公共证书、多副本 HA 不在本轮范围。
- EVAL-1 真实模型样本默认未运行（Q2 待 owner）；REL-1 不重定义评估基线阈值；未启动 TOOL-* / ORCH-* / PKG-1 / SEC-1 / HA-1 / PROTO-2 等后续包。
- 并发 notes WIP 未提交；protocol v1 schema/freeze、host-sdk 1.0 exports 未改。

G0 永久 maintained · G1 进行中（六序按令推进）。
