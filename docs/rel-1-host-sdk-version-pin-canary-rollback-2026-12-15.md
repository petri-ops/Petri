# REL-1 版本 pin / 灰度 / 回滚（2026-12-15）

- **工作包**：`REL-1-HOST-SDK-RELEASE-PIN-CANARY-ROLLBACK-2026-12-15`
- **输入**：用户发令「把 `docs/host-sdk-post-1.0-optimization-plan-2026-12-15.md` 的 P0–P3 依次推完；OBS-1、EVAL-1 已收口，现在继续 REL-1」；定义与验收见规划 §P0 REL-1（依赖 EVAL-1 发布门）。
- **状态**：`completed`（代码 `2640854e2` + 本收口提交；`DONE-VERIFIED`）
- **范围**：把现有发布/回滚 runbook（对齐 `docs/aliyun-deployment-implementation-2026-12-15.md` §4）固化为可执行/可检查流程——版本 pin 校验（代码 commit/tag、Node 绝对路径版本、protocol v1 schema SHA、host-sdk 1.0 freeze 记录/包 exports、EVAL-1 基线绑定与发布门结果）；本地灰度（canary 白名单 → full 全量）与发布记录；服务/客户端版本回滚、state 快照回滚本地演练与证据。
- **非目标**：不引入自动发布到公网；不做阿里云/服务器/nginx/DNS/证书变更（云上操作需 owner 逐项发令）；不启动 TOOL-* / ORCH-* 等后续包；不改 protocol v1 冻结 schema / host-sdk 1.0 freeze exports；0 新依赖；不运行真实模型；并发 notes WIP 不提交。

## 1. 设计口径与默认处理

- **Pin 清单** `test/host-sdk-release-pin.json`（schema v1）：`protocolVersion:1`、`kernelContractVersion:1`、`hostSdkVersion:'1.0.0'`、protocol v1 schema SHA `ffcb842c…e483`、host-sdk freeze 文件 SHA、Node `minMajor:24` + `testedVersions:['v24.16.0','v24.24.0']`（本地与已部署服务器）、EVAL-1 基线路径与绑定、runbook 指针。
- **Pin 校验** `scripts/host-sdk-release-pin.mjs`：
  - 校验 protocol v1 schema SHA 与 protocol freeze 一致、host-sdk freeze 文件 SHA、freeze 状态/版本/6 包版本与公共 exports 和实际包一致、EVAL-1 基线 kind/schema 且 binding.protocolSchemaSha256 一致。
  - Node 必须为**绝对路径**二进制且 `--version` 属于已测版本列表 / major ≥24；不允许相对路径/缺失/未测版本。
  - `--write-record --out <record> --eval-gate-result <gate>`：要求 EVAL-1 发布门结果 `ok:true`、7 场景/100% 成功/协议 schema 匹配，记录 `code.commit/tag`、`node.absolutePath/version`、schema/freeze SHA、eval baseline SHA/gate 摘要；可带 `--tag`（须解析到当前 commit）。
  - `--record <record>`：校验当前环境（commit——git HEAD 或显式 `--commit`、tag 可解析、Node 绝对路径与版本、schema/freeze、基线 SHA、eval gate 摘要）与 pin record 完全一致，不匹配 exit 1（启动前 fail-closed）。
  - 默认 `--check` 校验 manifest/当前环境；`--json` 输出机器可读结果；exit 0 PASS / 1 FAIL / 2 用法/IO。
- **本地演练** `scripts/host-sdk-release-drill.mjs`：不触碰云上资源，在临时 deploy root 复刻 §4 布局——`releases/rel-a`、`releases/rel-b`、`current` symlink、`state/state.json`、`state/backups/`；顺序：
  1. 运行 EVAL-1 gate 并保存结果 → 写 pin record 并校验；
  2. 启动 `current`（rel-a）loopback server，创建任务 `rel-task-1`；
  3. canary 网关白名单演练（未列入白名单来源 403 → 加入 `127.0.0.1` 后 `/healthz`+describe 200 → full `allowList:['*']` 200；附纯函数 allowlist 检查）；
  4. 停服复制 state 快照 → 切换 `current` 到 rel-b、重启、创建 `rel-task-2`；
  5. 回滚 `current` 到 rel-a、重启，验证 `rel-task-1/2` 保留、PID 变化、使用 rel-a 的 host-protocol 客户端创建 `rel-task-3`（客户端随 release 回滚）；
  6. 停服恢复 state 快照（rel-b 前）→ 重启，验证 `rel-task-1` 保留、`rel-task-2` 已回滚、可继续创建 `rel-task-4`；
  7. 产出 `RELEASE-PIN-RECORD.json`、`EVAL-GATE-RESULT.json`、`RELEASE-DRILL-RESULT.json`（含各阶段与任务/state 证据，不含 token）。
- **Runbook 对齐 §4（云上执行仍需 owner 逐项发令）**：

```bash
# 1) 发布前门禁（本地/发布机）：EVAL-1 gate → 写 pin record → 校验
npm run eval:host-sdk:gate -- --out acceptance/eval-1-host-sdk/eval-gate.json
node scripts/host-sdk-release-pin.mjs --write-record --out release-pin-record.json \
  --eval-gate-result acceptance/eval-1-host-sdk/eval-gate.json --tag <release-tag>
node scripts/host-sdk-release-pin.mjs --record release-pin-record.json --node-bin <abs-node-bin>

# 2) 云上发布（与 aliyun-deployment-implementation §4 对齐；需 owner 发令）
#    /opt/petri/releases/<commit> + ln -sfn /opt/petri/releases/<commit> /opt/petri/current
#    systemd 启动前 ExecStartPre: node scripts/host-sdk-release-pin.mjs --record /etc/petri/release-pin.json --commit <commit> --node-bin /opt/petri/node-v24/bin/node
#    systemctl restart petri-kernel-protocol && curl -fsS http://127.0.0.1:47890/healthz

# 3) 灰度放量（第一阶段仅 nginx 白名单/小流量，验证后全量；云上操作需 owner 逐项授权）
#    nginx -t && systemctl reload nginx；healthz/describe/task 冒烟通过后扩大白名单到全量

# 4) 服务/客户端回滚（保留旧 release 目录；state 文件保留）
#    ln -sfn /opt/petri/releases/<previous-commit> /opt/petri/current
#    systemctl restart petri-kernel-protocol && curl -fsS http://127.0.0.1:47890/healthz
#    验证既有任务保留、客户端（host-protocol 1.0）恢复可用；nginx 首次下线路径见 §4

# 5) state 快照回滚（回滚到指定备份）
#    systemctl stop petri-kernel-protocol
#    cp /var/lib/petri-kernel-protocol/backups/state-<UTC>.json /var/lib/petri-kernel-protocol/state.json
#    chmod 600 /var/lib/petri-kernel-protocol/state.json && chown petri:petri /var/lib/petri-kernel-protocol/state.json
#    systemctl start petri-kernel-protocol && curl -fsS http://127.0.0.1:47890/healthz

# 6) 本地演练（无云上操作）
npm run release:host-sdk:drill -- --out acceptance/rel-1-host-sdk-2026-12-15
```

## 2. 交付物

| 交付物 | 路径 | 说明 |
| --- | --- | --- |
| Pin 清单 | `test/host-sdk-release-pin.json` | schema/version/protocol schema SHA/host-sdk freeze SHA/Node tested versions/eval baseline/runbook |
| Pin 校验脚本 | `scripts/host-sdk-release-pin.mjs` | manifest/record 校验、EVAL gate 衔接、fail-closed CLI |
| 本地演练脚本 | `scripts/host-sdk-release-drill.mjs` | EVAL gate → pin → 发布目录/current → canary→full → 服务/客户端回滚 → state 快照回滚 |
| HK-01 测试 | `test/host-sdk-release-drill.test.mjs` | pin 正/负样本、record 正/负、eval gate 拒绝、演练全流程与任务/state 保留 |
| npm 脚本/impact-map | `package.json`、`test/impact-map.json` | `release:host-sdk:pin` / `release:host-sdk:drill`；`rel-1-host-sdk` 规则（脚本分类） |
| 证据 | `acceptance/rel-1-host-sdk-2026-12-15/` | pin record、drill result、eval gate result、closeout 记录 |

## 3. 验收

- Pin 校验脚本可启动前 fail-closed：manifest/record 正样本 exit 0；错 Node 版本/非绝对路径/错 schema SHA/freeze/commit/tag/eval gate/缺基线/缺 runbook 等负样本 exit 1；`--write-record` 要求 EVAL-1 gate ok。
- 灰度/回滚演练记录：canary 白名单拒绝→放行→full；rel-b 部署后服务回滚 rel-a 验证任务/state 保留、PID 切换、客户端回滚可用；state 快照回滚后保留历史任务且丢弃回滚点后任务；证据 JSON 落 `acceptance/rel-1-host-sdk-2026-12-15/`。
- 与 §4 对齐：runbook 覆盖 systemd/nginx/current symlink/state 备份恢复/客户端 TLS 配置引用；云上操作不自动执行。
- 定向回归：`test/host-sdk-release-drill.test.mjs`、`test/host-sdk-eval.test.mjs`、`test/obs-1-observability.test.mjs`、`host-sdk-h1..h5`、`kernel-protocol-loopback` 等；边界门禁 0 违规；静态门/closeout 全绿。

**验收结果（2026-12-15）**：HK-01 `test/host-sdk-release-drill.test.mjs` **3/3**；pin manifest/CLI PASS（node v24.16.0 / schema `ffcb842c…` / freeze hash），负样本全 fail-closed；pin record `--write-record` 需 EVAL gate ok 且篡改校验全拒；本地演练 6 阶段 PASS（canary 403→200→200 + RPC describe 200；服务回滚 rel-a 保留 `rel-task-1/2`、PID 切换、客户端回滚完成；state 快照回滚恢复 `rel-task-1`、移除 `rel-task-2` 后可继续任务）。closeout `test:changed` changed=115 / nodeTests=69（460 tests：459 pass / 0 fail / 1 skip）+ 前端 7/7；post-h9 11 文件 187 项 PASS；边界 75/41/35 0 违规；lint ledger 181/116 warnings 2371 未涨；knip 351；code-size 73/70766；tracked-consistency 5183；`docs:check` 工作树 710 registered（clean 提交树 709/691）PASS；`closeout` 29/29 PASS（`gate:arch-cycles`/`quality:arch` 域不相交 SKIPPED 如实标注；report-only perf/ear 既有红）。收口文档定稿后最终 `npm run closeout -- --gate release:host-sdk:pin` **30/30 PASS（exit 0）**：changed=121 / nodeTests=61（414 tests：413 pass / 0 fail / 1 skip）+ 前端 7/7；可选 `release:host-sdk:pin` PASS；`gate:arch-cycles`/`quality:arch` 域不相交 SKIPPED 如实标注。证据 `acceptance/rel-1-host-sdk-2026-12-15/`（RELEASE-PIN-RECORD/EVAL-GATE-RESULT/RELEASE-DRILL-RESULT/PIN-CHECK/EVIDENCE/CLOSEOUT-*.log.gz）。

## 4. 待 owner 拍板 / 遗留限制

- 云上灰度切换（nginx 白名单收缩/扩大、systemd 重启/回滚、服务器 release 目录/current 切换、state 快照恢复）均需 owner 逐项发令，本轮未操作阿里云；`pin` 记录在服务器端的 `ExecStartPre` 接入需后续部署变更发令。
- canary 本地演练用本地白名单网关模拟（不替代真实 nginx/公网流量）；真实公网多来源灰度、证书轮换、多副本 HA 不在本轮范围。
- EVAL-1 真实模型样本默认未运行（Q2 待 owner）；REL-1 不重定义评估基线阈值。
- 未启动后续包（TOOL-* / ORCH-* / PKG-1 / SEC-1 / HA-1 / PROTO-2）；未发布/未建独立仓；并发 notes WIP 未提交。

G0 永久 maintained · G1 进行中（六序按令推进）。
