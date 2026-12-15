# U 类裁决材料 · L3 进程级 kill/restart「部署形态与权限边界」（2026-11-25 · pending_user_ruling → 主人已授权彻底解决）

> 承接：A-EXTERNAL-SUPERVISOR-BOUNDARY.md §4 L3 永久挂账项。主人 2026-11-25「彻底解决哦」授权推进最后一层。
> **本件是开工前置材料**；按 U 材料红线，写控制面代码前必须先把进程身份/豁免/审计/部署形态定死。HK-01 红绿先行、提交留本地、push 待口令、报 ✅ 前等 CI 结论。

## 0. 现状核码（实读，非照抄）

| 事实 | 真源 | 对 L3 的含义 |
|---|---|---|
| backend 是 Electron main 的子进程 | `server-main.js:227` 注释 + `dev-electron.js:508` spawn | **天然监督者=Electron main**，不必造独立常驻守护进程 |
| 已有 SIGTERM/SIGKILL 能力 | `process-lifecycle.js:81/96`（term→kill 升级） | 动作层复用现成，不自造信号逻辑 |
| dev wrapper 杀进程组 | `dev-electron.js:90` `process.kill(-child.pid,'SIGTERM')` | 进程组语义已有，注意 detached 分支 |
| 无 launchd/systemd/service 配置 | 全树 find 零命中（仅 Electron 自带 Info.plist） | **没有系统级守护先例**；L3 应留在 app 内，不引入 OS 服务 |
| L2 controller | `external-supervisor-controller.js:22 classifyInstance` / `:54 decideAction` | 六类豁免已红测零误杀，L3 **直接复用同一判据**，不另造 |
| L2 的 L3 分支 | 现码已是 `escalated_human`（restart_storm 熔断即告警不动作） | L3 不是推翻 L2，是把这个"人工升级"分支补成可执行动作 |
| C 形态观测汇 | `external-supervisor.js`（只观测） | L0 数据持续喂，阈值可校准 |

**第一性原理决策**：L3 形态 = **Electron main 作监督者 + controller 加判定/审计 + 动作绑现成 process-lifecycle**。否决"独立常驻守护进程"——那是 A 原始形态里权限面最大、最可能误伤 owner 实例的路，且本仓无先例。

## 1. 绝对红线（不可破）

1. **owner dev / 3000/3001/9222/9223 / test-user-data / 身份不明实例永不进 kill 候选**——复用 L2 `classifyInstance`，fail-safe 不变。这是主人 11-25 吃过 14 分钟前端 500 的教训点。
2. **只有显式 `prod_user` 且父链验证通过**的实例，才可能触发进程动作。
3. **重启风暴熔断**：窗口内 restart ≥ 阈值 → 只告警转人工，绝不循环 kill/restart。
4. **审计留痕**：每次进程动作前写 incident（脱敏 fingerprint）+ DEV-DECISION 式决策记录（reasonCode + 判据 + instance 身份 + 动作），本地可查、零外发。
5. **主人工作目录零触碰**：`~/Documents/1.WorkDir/Petri` 是试用实例读文件处，L3 **不得**因重启而 rebase/reset/pull 工作目录（11-25 事故根因）。
6. **报 ✅ 前等 CI 结论**：push 前在有完整前端依赖环境跑 `tsc --noEmit` + 相关 vitest + 完整 `npm run closeout`；看 `gh run list`，origin/main 没过静态门前不让工作目录跟上。

## 2. 部署形态（否决独立守护后的具体方案）

| 组件 | 形态 | 变更 |
|---|---|---|
| 监督者 | Electron main 进程（既有父进程） | 复用，不新增常驻进程/端口 |
| 判定 | `external-supervisor-controller.js` 扩 `decideProcessAction()` | 纯函数，deps 注入（时钟/kill/审计），可测 |
| 动作 | 绑 `process-lifecycle.js` 现成 SIGTERM→SIGKILL 链 | 复用；restart 由 Electron main 按既有 spawn 链重起 |
| 观测 | C 形态观测汇 + `metrics.backend.restarts` | 已有，补 restart 计数读取 |
| 审计 | incident-log + DEV-DECISION 本地记录 | 新增写入咽喉（fail-soft） |

**不做**：launchd/systemd/Windows Service 常驻、新监听端口、跨进程心跳轮询、owner 实例任何自动动作。

## 3. 动作分级（在 L2 之上，L3 只加一层）

| 级别 | 触发 | 动作 | 可逆性 |
|---|---|---|---|
| L0/L1/L2 | 见 A 材料 | 观测/告警/会话续跑（已落地） | 可逆 |
| **L3-a 进程重启** | backend 子进程失联 + `prod_user` 豁免全过 + 非风暴 + 审计写入成功 | SIGTERM→(超时)SIGKILL → 按既有 spawn 链重起 backend | 半可逆（重启失败回落 `recovery_required`） |
| **L3-b 整体退出告警** | Electron main 自身异常 / 身份不明 / 风暴 | 只告警 + 审计 + 写材料，转人工 | 无副作用 |

**闸门**：审计写入失败 → **不执行 L3-a**（fail-closed：没有留痕的不可逆动作不做）。这是 L3 与 L2 的关键差异（L2 观测 fail-soft 即可；L3 动作必须 fail-closed）。

## 4. HK-01 红绿先行（测试清单）

红测（必须先写、必须红）：
1. owner dev / 9223 / 3003 / test-user-data / 无标签 → `classifyProcess` 全部豁免，零 kill 调用
2. prod_user 且父链验证 → eligible，进 L3-a 候选
3. 重启风暴（≥阈值）→ L3-b 只告警，零 kill
4. 审计写入失败 → fail-closed，零 kill
5. kill 成功但重起失败 → 回落 `recovery_required`，不反复重启
6. 工作目录路径出现在动作参数的任何字段 → 测试失败（零触碰断言）

再实现转绿；deps 注入可控时钟/kill/审计，不碰真实进程。

## 5. 落地步骤与门禁

1. 立工作包（复用 BLOCK-520 串行槽位），材料入 backlog/remaining-work/AUDIT-LOG（**注意：acceptance 材料不进 DOC-REGISTRY，机制 PATH_INVALID 实证**）。
2. 红测 → 实现 → 绿测 → 邻域 → 完整 `npm run closeout`（含 types/lint/arch-cycles/code-size/quality:frontend-deps/quality:ts-syntax）。
3. 提交留本地，push 待口令；push 后等一次 CI 结论再报 ✅。
4. 回执：立项编号/HK-01 红绿/审计证据/新 SHA/未 push 确认。

## 6. 裁决口令

- 「**做 L3**」= 按本件立项进程级工作包（复用 Electron main 监督 + 审计 fail-closed + 六类豁免 + 工作目录零触碰）。
- 「**维持 L2**」= L3 永久挂账，进程整体崩了人工处理。

status: 已撤包（主人 2026-11-25 终裁 item 46 e426 选 B：L2 即终态，进程级 kill/restart 永久不做）。历史留痕：曾一度授权开工（msg_89c2914cbc45）并完成本地提交 92d2366f3（HK-01 6/6），但主人终裁撤包——该提交不 push、不回退、原样搁置；外部监督器以 A-会话级 L2（42b9a7399，已上 GitHub）为终态。本件保留作决策档案，非待办。
