# Petri Desktop（格物）项目指令

本文件指导 AI Agent 理解和处理 Petri（格物，原名 Petri）桌面版项目。

## 项目定位

Petri Desktop（格物，原名 Petri）= Electron 桌面应用 + Vite SPA 前端 + MCP Server
跑在本机的通用 agent 内核 + 按需安装的垂直领域内容（本地主权 · 全链可审计 · 证据自证）

## 当前阶段纪律（最高优先级 · 两层事实）

**两层事实（2026-11-25 口径对齐，主人 item 39 裁决）**：

1. **G0 是永久 `maintained` 的 Living Foundation**——可信基础层长期维护、回归最高阻断优先，不因进入上层而归档或冻结演进。
2. **G1 进行中**——主人 2026-11-24 显式裁决「进 G1」（六序推荐项），当前按 `acceptance/g1-execution-plan-2026-11-24/EXECUTION-PLAN.md` 逐项发令；G1 之后按「通用 agent 内核 + 领域包」方向重写（主人 2026-11-25 裁决，科研路线归 `petri-pack-bio` 自己的规划）。

**六序现状（2026-11-25 现读）**：①功能面收口 ✅（持续维护）②裁决表批量拍板 ✅（agent 唤醒 B 已落地、C-43 已清偿）③SUS 真人样本投放**待主人定渠道**④RS 重资格已随 RS 退役（2026-11-23 P6 收口 + item90 源删除，BLOCK-522 §5-2 销号）终结，原 W4/W5 挂账随之清零⑤Win 签名证书 / macOS 公证**等外部采购（可选项：证书到位即做，不阻塞 G1——主人 11-25 item39 裁决「不是硬门」）**⑥打包六格 + 真机重启 + 发布流水**未启动（现归 `docs/repair-roadmap-2026-12-07.md` §W6 推进）**。

**不许松的事实（照留）**：`qualificationEligible:false` 仍是 G0 常态事实、不因进 G1 自动翻转；诚实红不伪造不补拍（G0 视觉 distinctStates 5PNG/4唯一已裁接受，证据 `acceptance/g0-distinct-states-ruling/`）；观感零代签；历史版本标签（如首标签 `v0.0.1-rc.7`）不是 GA——现版以 Releases 页现读为准（W4-02）；RS 已退役（退役面不复活）；历史证据（RS9/P4R/P6 等）不冒充 G1 资格证据。

**阶段事实见上方两层口径**（G0 永久 maintained / G1 进行中）；旧表述「长期 G0、不是发布期」已被 2026-11-24 进 G1 裁决取代，保留下述历史事实边界：

- 线上版本以 GitHub Releases 发布（版本号以 Releases 页现读为准，入口不硬编码——W4-02；ECS 更新源已退役切 GitHub），**不是 GA / 正式发布版**（发布动作属对外动作，逐项等主人发令）

- `qualificationEligible: false` 是 G0 **常态事实**，不是缺陷、不是待办、不因进 G1 自动翻转

- `Result Studio` 已退役（2026-11-23 P6 收口）：产物回退 core 原生 viewer，旧 `implemented_unverified / experimental` 标签随退役作废

- 真实 `Provider` 矩阵、`packaged Electron` 公证/签名、`OSS` 远程接手、`GA` 公证流水按 G1 EXECUTION-PLAN 六序推进，外部真值项**不催不动**

**Agent 纪律（新边界）**：

1. 六序内的**本地文档与证据工作**按序推进（含 RS 本机契约、P7 契约对齐、阶段口径对齐），不需重复申请「是否进 G1」口令——主人 11-24 口令已覆盖方向。
2. **对外动作**（真人样本投放、发布、远程分发）和**外部采购**（代码签名证书、公证）仍逐项等主人发令；不催外部、不擅自启动 W4/W5 的外部真值子项。**签名/公证是 G1 可选项、非硬门**（证书到位即做、不到位不阻塞），但证书到位前不翻 `supported` 字段、不伪造签名证据、未签名限制写进发布说明。
3. **不得**把 `qualificationEligible` / Provider / GA 写成"待办缺口"——G0 常态事实不外推为待办；进 G1 后按 EXECUTION-PLAN 逐包发令，不由 Agent 自行加速。
4. **不得**把"`dev Electron / packaged Electron 三轴对齐`"描述为"待完成"——G0 已收口的开发态 + packaged 实机核对是当前合理证据等级，`qualificationEligible` 升 `true` 按 G1 资格链取证。
5. 收口笔录用语：统一写 **"G0 永久 maintained · G1 进行中（六序按令推进）"**；**不**写旧句"G0 开发期常态 · 不外推 packaged/Provider/GA"，**不**列举未做项。
6. UI-AGENTWB-### 等前端工作包的状态标头：`dev Electron 边界内 verified` / `packaged 边界内 verified` 即为当前阶段最高证据等级，不需补 G1+ 才有的 Provider / GA 才能标 verified。

**阶段边界裁决**：方向层变更（进入 G1、G1 之后规划方向、推翻 UI-462 等已裁事项、北极星/人设改字）须主人显式裁决；本纪律 2026-11-25 由主人 item 39 裁决对齐（原「提前进 G1+ 一律视作越权」条款随进 G1 失效，替换为上述六序内/对外两条边界）。

## 产品个性纪律（对标不改魂 · 2026-10-12 用户裁决，需时刻警醒）

> 用户裁决原话：「避免成为另一个 Zcode 或者 codex 呀 保留自己的特色 借鉴他们的优点」

**人设一句话（2026-11-02 BLOCK-339 钉死·后续一切文案以此为准，改动需用户裁决）**：

> 格物（Petri）是跑在你机器上的通用 agent——本地主权、全链可审计、证据自证；以目标为输入、工具为手足、真实产物为交付；领域能力（生信等）由已安装领域包按需放大，不是与生俱来的身份。

- **魂（永不丢，是 Petri 区别于通用 agent 的身份）**：①**通用 agent 能力是主线核心**——编排 / 知识 / 工具 / 模型计量 / 可靠性五维（G0 成熟度蓝图）是最核心开发重点，议程不因对标收缩；②**本地主权**——agent 本体（推理循环 / 工具 / 记忆 / 编排）全链跑在用户机器上，断网可用、无厂商中继、全链可审计（Codex/ZCode 的核心链路在云端，这是通用能力维度上 Petri 的第一优势形态）；③**可信与透明即能力**——治理（动态审批 / 用户规则 / ack 审计）、编排（事件驱动 / 队列 / 水位续传 / 血缘）、证据自证（探针 / 实机验证文化）不是合规负担，而是"值得托重的 agent"的差异化卖点；④**场景资产**（全组学 / artifact plane / Gen UI 数据面）是优势放大器与锚点之一，不是唯一锚点。
- **形（可借，照常吸收）**：对标产品（ZCode/Codex）的交互范式、质感基线、沙箱可视化、审批 UX、传输范式——先例=BLOCK-55（plan 模式）/159/162/164/166/167；借来的形必须长出自己的形态优势（上②③），不做无差别的形态复刻。
- **立项自检问句（新工作包发令前主代理必过）**：「这个能力的形态与 ZCode/Codex 的差别在哪？本地可审计 / 治理透明 / 证据自证体现了吗？」——问句用于防"照抄通用形态"，**不用于砍通用能力主线**；答不出差别形态的，先想清楚自有形态再立项。
- 与 2026-09-26 BLOCK-122 裁决同向：通用编码面（agent 通用能力）就是开发主线。

## 技术栈

| 层级   | 技术                           | 入口文件                                                       |
| ------ | ---------------------------- | ---------------------------------------------------------- |
| 桌面壳  | Electron                     | `src/main.js`（装配入口，实拆于 `src/main/` + `src/ipc/`）       |
| 前端   | React 18 + Vite + TypeScript | `frontend/src/`                                            |
| 工具   | MCP Server                   | `src/mcp-server.js`（仅 stdio 壳）→ 工具真实注册在 `core/petri-server/mcp/registry.js` + `core/petri-server/agent-tools/` |
| 数据库  | better-sqlite3               | 桌面侧 `src/database/` + 迁移 `src/migrations/`；后端侧 `core/petri-server/db/` |

## 开发命令

```bash
# Electron 开发
npm run dev          # 启动 Electron (npm run dev:electron)
npm run dev:electron # 带 --dev 标志

# 前端开发
cd frontend && npm run dev   # Vite dev server (:3000)
cd frontend && npm run build # 构建 SPA

# 全量构建
npm run build:all    # SPA + 站点
npm run build:mac    # macOS 构建
npm run build:win    # Windows 构建

# 检查
npm run docs:check   # 文档治理门禁（必跑，秒级）
npm run ui:audit:check  # UI 台账门禁（必跑，秒级）
npm run test:changed:list               # 根据 test/impact-map.json 预览影响范围
npm run test:changed                    # 运行影响范围内的定向测试（默认方式）
npm run test:files --prefix frontend -- <相关文件>  # 定向前端测试

npm run check        # 全量静态检查 + 所有门禁（默认不跑，留给发布前 / CI）
npm run test:all:workspace # 全量 Node + 前端测试（默认不跑，留给发布前 / CI）

# 代码质量与安全门禁（BLOCK-105，已入 closeout 链）
npm run quality:secret  # 密钥泄漏扫描（fail-closed：生产面命中即红）
npm run quality:arch    # 架构规则（dependency-cruiser：IPC 必经 desktopBridge / 前后端边界 / 依赖方向）
npm run quality:lint    # ESLint blocking（存量在 eslint-suppressions.json 抑制基线，新增违规即红）
npm run quality:types   # 前端类型门禁（tsc --noEmit -p frontend/tsconfig.json；fail-closed：任何类型红即红）
npm run quality:knip    # 死代码扫描（report-only 全量报告：core 懒 require 盲区，数字属上界）
npm run quality:knip:check # 死代码保留面棘轮（CK-11 收官冻结：exports/types/files 逐键基线 test/knip-baseline.json，新增即红；清理后 --update 下调）
npm run quality:baseline # P0 四项体检基线重扫（Knip/jscpd/audit/密钥，报告落 acceptance/block-105/）

# 开发基础设施（BLOCK-71）
npm run state        # 会话状态一键恢复：分支/WIP/AUDIT-LOG 未决项/active 工作包
npm run audit:compact  # AUDIT-LOG 自稳（BLOCK-170）：「最后更新」链/处理记录表超窗行自动剪切归档（搬移不改写，幂等）；closeout 首步自动执行
npm run hygiene:check   # 工作区卫生：死符号链接 + 临时残留 + 换行漂移 + 符号链接检出退化 + 文本源码控制字节（只报告不代删）
npm run closeout     # 收口门禁聚合（fail-fast，定向语义 BLOCK-272）：audit:compact(自稳先行) → hygiene → docs → ui-audit → test:changed → gate:code-size → gate:arch-cycles → quality:secret → quality:arch → quality:lint → quality:types → quality:knip:check（门数现读 `npm run closeout` 输出）；arch/knip 三门带域跳过（改动域不相交才 SKIP，fail-open），lint/tsc 走增量缓存，cruise 同轮共享；--force-full 全量转义
npm run closeout:full # 冷启动全量收口（closeout --force-full）：发布前/CI/锚点存疑时用
npm run verify:clean  # item 86——临时目录全新 checkout + npm ci + CI 等价全套门禁：把「CI 的严格性」搬到本地，不依赖本机脏状态；脏树预检拒绝（exit 2）；--gates 可收窄、--keep 留临时目录排查；自测=test/item86-verify-clean.test.mjs
npm run verify -- <flow> # dev-verify 实机校验 flow（--list 查清单；前置 dev 栈在跑）
npm run skills:check    # 产品 Skill 契约校验（resources/skills/）
```

## 架构要点

### 目录结构

```
desktop/
├── src/                    # Electron 主进程（现读 `find src -name "*.js" | wc -l`）
│   ├── main.js            # 装配入口（行数现读 `wc -l src/main.js`；历史巨型文件已拆分）
│   ├── main/              # 主进程职责模块（窗口/后端进程/插件加载/品牌/CSP，现读目录）
│   ├── ipc/               # IPC handler 按域拆分 + channels.js = 通道唯一注册表
│   ├── preload.js         # 预加载脚本（自包含字面量，不 require 本地模块）
│   ├── migrations/        # 桌面侧 SQLite 迁移（NNN_*.sql，由 migration-runner.js 应用）
│   ├── database/          # 桌面侧库访问（如 result-db.js）
│   ├── plugin-manager.js  # 插件管理器（生命周期见 src/main/_plugin-loader.js）
│   └── mcp-server.js      # MCP stdio 壳（协议层，工具实体在 core 侧 registry）
├── frontend/src/           # 渲染进程（规模现读 `find frontend/src -name "*.ts" -o -name "*.tsx" | wc -l`）
│   ├── pages/            # 路由页面：home / knowledge / extensions / project-workspace /
│   │                     #   overview / settings（+ review.tsx 等顶层页；旧 result-studio/plugins/skills/window 页已退役）
│   ├── components/       # React 组件：copilot / desktop / workspace-panels /
│   │                     #   knowledge / result-studio / window / ui / editor / settings / …
│   ├── hooks/             # React Hooks
│   ├── lib/               # 工具函数
│   │   └── desktopBridge.ts  # IPC 桥接
│   └── themes/            # 主题系统
├── test/                   # Node 侧测试（现读 `ls test/*.test.mjs | wc -l`，前端测试住 frontend/src 同目录）
└── core/                   # 核心后端（仓库内，已内联）：petri-server / shared-backend / packages
```

> 路由实际注册在 `frontend/src/App.tsx`（主窗）与窗口面路由；新增页面以该文件为准，不要按已删除的
> 单细胞/空间转录组/figcode/admin 旧结构假设目录存在——分析能力现由插件与 artifact 内核承载（RS 已退役）。

> 架构去耦（2026-07）：core 已从 vendor submodule 内联；OSS/PostgreSQL/docker 双模式已移除，
> 现为「本地文件存储 + SQLite + 内嵌运行时本地执行」。详见 `docs/dependency-decoupling-checkpoint.md`。

### 关键规范

1. **前端使用 TypeScript strict 模式**
2. **Electron IPC 调用必须通过** **`lib/desktopBridge.ts`**
3. **MCP 工具的真实注册处是** **`core/petri-server/mcp/registry.js`**（`listTools()` / `callTool()` 单入口）与 **`core/petri-server/agent-tools/`**（`tool-defs.js` + `registry.js`）；`src/mcp-server.js` 只是 stdio 协议壳，不得在壳内声明工具
4. **状态管理：React useState + 自定义 hooks，禁止使用 zustand**
5. **路由页面在** **`pages/`** **下，非页面组件用** **`_`** **前缀**
6. **新增 IPC 通道先在** **`src/ipc/channels.js`** **登记**（通道唯一注册表），再在 `preload.js` 增同名包装；`preload.js` 必须保持自包含字面量（sandbox 进程不能 require 本地模块），两侧漂移由 `test/ipc-channels-registry.test.mjs` 双向守护

## AI 行为指引

### 模型与委派策略

- 主 Agent 使用 `gpt-5.6-sol`，负责规划、架构、需求存在歧义的决策、跨模块取舍与最终审查；实际模型由 Codex 当前任务的模型选择器或主配置固定，不能只依赖提示词切换。

- 对边界清晰、范围狭窄、可重复且能独立验证的任务，主 Agent 应主动委派给子 Agent（并行会话、只读探查代理等可用执行体），例如定向测试、机械性代码调整、独立文件实现和只读核查。

- 每次委派必须明确任务范围、文件或职责所有权、预期输出、验证要求，以及不得回退或覆盖其他 Agent 改动的约束。

- 不把需求含糊、破坏性、安全敏感、治理裁决、紧密耦合或需要跨模块架构判断的工作委派给子 Agent。

- 当主线依赖委派结果时，主 Agent 必须等待其完成，复核代码与验证证据后再集成和宣布结果；子 Agent 的完成声明不能代替主 Agent 终审。

- 多 Agent 委派只用于当前唯一 active 工作包内部的任务拆分，不得绕过“单工作包串行”纪律并行启动新的阶段或工作包。

### Codex / Claude Code 统一入口

- `AGENTS.md` 是所有 AI Agent 共用的唯一工程指令；Codex、Claude Code 和其他 Agent 不得各自维护第二套项目规范。

- `CLAUDE.md` 只作为 Claude Code 的兼容路由，必须指向本文件和同一组 canonical 文档，不重复保存当前阶段、分支、验收数量或工作包进度等易漂移事实。

- 所有 Agent 按同一顺序恢复当前状态：先读 `docs/AUDIT-LOG.md`，再核对 Git/运行时/Acceptance 证据，最后读取 `docs/next-steps-roadmap.md`、`docs/project-workspace-handoff.md` 和当前唯一 active 工作包（以 `docs/DOC-REGISTRY.json` active 集现读为准）。

- 当前阶段、下一步或资格状态发生变化时，只更新其 canonical 文档及必要台账；不得为了同步不同 Agent 而在 `CLAUDE.md`、临时 prompt 或聊天记录中复制一份状态。

- 若入口文件与 canonical 文档冲突，以 Git、SQLite、Artifact Truth、Acceptance Evidence 和 canonical 文档为准，先降级冲突声明并修复入口，不能任选对实现最方便的一份。

### 审计广播台（最高优先级）

- **每次会话开始时，必须先读** **`docs/AUDIT-LOG.md`**，处理其中 🔴 阻塞项和 🟢 待合并项，再开始主线工作。

- 该文件是非主 agent（审计/辅助 agent）向主 agent 广播发现的唯一入口，包含代码质量问题、契约不一致、分支待合并等。

- 处理完成后，将对应条目状态改为 ✅ 并在"处理记录"登记。

- 非主 agent 完成新审计后，必须把发现追加到 `docs/AUDIT-LOG.md` 并提交，不要只写在单独报告里。

- `AUDIT-LOG.md` 只保存活跃广播；除非追溯具体问题，不读取 `docs/archive/` 中的历史审计账本。

### 项目治理与文档生命周期

- 创建或修改计划、Goal、工作包，完成阶段收口、Handoff、归档/替代文档，或创建/移除 Git Worktree 时，必须使用 `$petri-project-governance`（BLOCK-61 改名前为 `$petri-project-governance`）。该 skill 的 canonical 位置是 [`.agents/skills/petri-project-governance/SKILL.md`](.agents/skills/petri-project-governance/SKILL.md)。
- 会话启动/收口/实机验收/工作区卫生/产品 Skill 编写/子 Agent 委派等日常开发实践，使用 `$petri-dev-infra`（canonical：[`.agents/skills/petri-dev-infra/SKILL.md`](.agents/skills/petri-dev-infra/SKILL.md)，BLOCK-71 沉淀；自洽工具包——脚本/模板/原则随包携带，跨仓库复用见包内 PORTING.md，委派任务书模板在包内 `templates/`）。
- **开发时决策建议器（Jev/Laya）主动行使（2026-09-24 用户裁决，无需用户提醒）**：规划定向测试前跑 `npm run test:suggest -- --supply=cloud`、台账回写前跑 `npm run doc:suggest -- --supply=cloud --context "<改动说明>"`、测试失败归因时跑 `node scripts/block114-failure-triage.mjs`、收口/交接给下一个工作包建议前跑 `npm run next:suggest -- --context "<收口摘要 + 队列>" --candidates "…"`（Jev 选**一个**，禁止"或"式多选；用户裁决 2026-10-24）、收口声明前跑 `npm run output:judge`——到点即跑，结果（含零建议）如实附在交付说明里；确定性规则优先于模型，零建议不是故障。用法/选型/红线见 [`.agents/skills/petri-dev-infra/references/DEV-DECISION-TOOLS.md`](.agents/skills/petri-dev-infra/references/DEV-DECISION-TOOLS.md)；**调用与否以 `decision_log` 为准（`npm run decision:report` 可查账）**。
- **任务完成后的下一步提示（用户裁决 2026-10-25，强制）**：每次任务完成/交付（含小任务；纯问答至少给一行「队列未变」）都必须按 [`.agents/skills/petri-project-governance/references/NEXT-STEP-BRIEF.md`](.agents/skills/petri-project-governance/references/NEXT-STEP-BRIEF.md) 输出固定提示——**Jev 单一建议**（含 confidence、具体范围、体量/类型）+ **母纲波次顺序**（P4-REM 最后、Q4b 单列）+ **蓝图/全局计划进展**（母纲 Q-MATRIX 计数与 §6.5 剩余、竞争力纲/成熟度蓝图、Result Studio、UI 台账、active 工作包）；禁止"或"式多选、禁止编造计数、不列 G1+。建议是 advice，未获发令不得开工（预授权连续工作除外）。
- **Skill 使用透明度（2026-09-24 用户裁决；2026-09-25 补充 Jev 计数）**：会话中实际使用（加载并依据其内容行事）了某个 skill 时，在该次交付/答复的收尾用标签列出，形如 `〔skills: petri-dev-infra(SKILL, references/DEV-DECISION-TOOLS) · jev×N〕`；**jev×N = 本工作阶段（自上次收尾）Jev 决策建议器调用次数**（`npm run decision:session` 分段口径：每次收尾**重跑取数**得「本轮增量 + 会话累计」双数字——**复用上一轮数字即违规**〔2026-09-25 用户两次抓真：复用 60 与复用 1 均为执行违规〕；零次如实标 `jev×0`；禁止凭记忆估数）；**只标真实使用的**——未使用任何 skill 的纯问答可不标，不得虚标。
- 评审代码变更/审查 diff/写审计报告时，使用 `$petri-code-review`（canonical：[`.agents/skills/petri-code-review/SKILL.md`](.agents/skills/petri-code-review/SKILL.md)，BLOCK-71 沉淀；六维度评审 + P1/P2/Minor 分级 + 表行式报告模板；P1 修复后方可收口）。

- 新建页面/组件、写样式、暗色模式与主题色工作、排查「颜色不一致」反馈，或评审涉及 CSS 的 diff 时，使用 `$petri-css-theme`（canonical：[`.agents/skills/petri-css-theme/SKILL.md`](.agents/skills/petri-css-theme/SKILL.md)，UI-392/393 沉淀；海军蓝 token 阶梯 + 禁零定义/禁 slate 字面量 + infima 特异性战争规则 + 页头标准件；机械化门禁=theme-token-contract.test.ts，写样式后必跑）。

- **Agent Skill 发现桥（canonical 只在 `.agents/skills/`，禁止第二份副本）**：各宿主的项目级 skill 目录用**同名相对符号链接**指向 `.agents/skills/<name>`——`.claude/skills/`（Claude Code）、`.codebuddy/skills/`（CodeBuddy）；两者均已入库随仓库分发。新增、改名或删除 Agent skill 时必须同步补齐全部发现桥，否则对应宿主静默发现不到（`use_skill <name>` 报 not found）。`.codebuddy/` 下除 `skills/` 外的运行时数据由 `.gitignore` 排除。**Windows 前提**：Git 默认 `core.symlinks=false` 会把桥检出为纯文本文件（内容为目标路径），宿主按目录加载不到 → 静默 `not found`；该形态目标可解析所以死链检查放行，退化由 `hygiene:check` 检查项 4 兜住（2026-09-20 实测 8 桥 7 文本时全链绿灯）。克隆后首件事：`git config core.symlinks true` → `git rm -r --cached .claude/skills .codebuddy/skills && git checkout -- .claude/skills .codebuddy/skills` → `npm run hygiene:check` 须报「全部为真 symlink」。

- 项目当前文档从 [`docs/README.md`](docs/README.md) 进入；完整规则见 [`docs/document-governance.md`](docs/document-governance.md)，机器目录见 [`docs/DOC-REGISTRY.json`](docs/DOC-REGISTRY.json)。

- 未运行 `npm run docs:reconcile` 并通过 `npm run docs:check`，不得宣布工作包 `completed`、`qualified`、`verified` 或已归档收口。

- 不得在存在未知 WIP 时批量移动、删除、暂存或提交文档；Acceptance 证据不得被普通文档归档替代。

- 当前状态必须回写 canonical roadmap/handoff/工作包，禁止多个 active canonical 计划宣称同一事实。

- 开发形态为**单工作包串行**：同一时间只有一个 active 工作包与一个进行中阶段，收口后才启动下一个。不并行开新工作包，不提前实现后续阶段。

- 当前不使用 Git Worktree（`G0-RS-WT0` 已 `deferred`，RS 退役后判据归档；主开发分支以 `git branch` 现读为准，不走已删除的 RS 专属分支）。

- [`docs/worktree-governance.md`](docs/worktree-governance.md) 当前是休眠纪律：只有其中记录的重开条件成立才可创建 Worktree，且必须按该文件 §3～§8 执行，不得临时另立简化流程。

### 测试范围纪律（定向优先）

- 默认**只跑与本次改动相关的测试**，不跑全量 `npm run test:all:workspace`（规模现读 `node scripts/test-all-shards.mjs --plan`，耗时数分钟）。

- 影响范围由 `test/impact-map.json` 维护，`npm run test:changed:list` 必须可复现；未知生产路径 fail-closed，直接升级为全量 Node/前端检查，不得静默漏测。

- 需要手工收窄时，使用 `node --test <files>` 或 `npm run test:files --prefix frontend -- <files>`；当前工作包专项门禁仍必须按计划执行。

- 当前工作包的专项门禁必须跑（例如 `npm run gate:post-h9-contracts`），它是该阶段的收口依据。

- 治理门禁 `npm run docs:check` 与 `npm run ui:audit:check` 必须跑：它们是硬要求且只需数秒。

- 根 `npm run check` 与全量 `npm run test:all:workspace` 默认不跑，留给发布前或 CI。若因此存在未验证范围，必须在收口报告中如实说明，不得把定向通过表述为全量通过。

### 用户偏好 canonical（2026-11-20 定稿 · 详见 docs/user-preferences-codification.md）

以下为用户逐条定稿的长期偏好，适用所有工作；与新出现的具体裁决冲突时以更新的裁决为准。

- **输出简洁（最高优先，适用于所有回复与交付）**：给「活干完了」的关键结果即可——结论、改了什么、验证过没、还需用户做什么；不铺垫、不复述用户已知背景、不列无关过程。**禁止啰嗦**：禁用大段表格重复说明同一件事、禁止把用户原话再抄一遍、禁止"下一步/位置/提示词"之外的套话堆叠。用户说"简洁"时进一步压缩到最少行。
- **emoji**：不滥用；确需使用时呈现要有质感（与产品调性一致、不廉价堆砌）；Agent 自己的回复默认不用，除非用户要求。
- **中英文混排**：代码/命令/产品名/专有名词保留英文原样，其余叙述用中文；不在中文句子里无意义夹英文词。
- **标题/按钮文案**：标题用名词短语（简短、就事论事），按钮用动词短语（说清点了会发生什么）；不用营销腔、不用感叹号。
- **审美通则（跨所有 UI）**：文字少、布局和谐、默认收敛不占空间、列宽克制；细节优先序="文字少" 高于 "信息密度高"。已固化 token/阶梯/对比度仍为硬底线，不因审美偏好放宽。
- **交互通则**：信息获取类入口（如会话 ID）给右键/只读可见面；过程信息默认收起、运行时才展开；动作语义明确（加入上下文 ≠ 立即执行）、可溯源；高频操作一键直达、减少配置步骤。
- **工程通则**：根因先行、彻底解决，不打补丁叠加；能自动完成的不要让用户手动重试。
- **裁决与人眼台账自动化（2026-11-20 用户裁决 · 三种保留情况已定稿）**：观感/人眼审核/台账回写这类**可判据的裁决**由 Agent 按偏好预审闭环自动推进，不再逐项要用户口令——包括：UI 台账状态翻 verified、E 类人眼条目（有明确判据的）、批量签字、按偏好逐条核对。三种保留情况（用户已逐条裁决）：
  - **①新维度无偏好**：Agent 先给 3–5 条候选偏好（带证据/先例）请**一次**裁决；拿到标准后该维度全部走预审闭环、不再找用户。
  - **②预审 3 轮仍不过**（轮数用户确认维持 3）：停下，把「逐轮判据 + 每轮优化 + 卡点」打包成简短报告给用户，用户给一个方向（改标准/改实现/放宽某项）即可，不逐轮盯。
  - **③非判据决策点**（产品级新依赖 / G1+ / 范围裁决 / 破坏性操作）：Agent 给**一个最合理建议 + 一句理由**，用户只回「行 / 不行」，不展开多选。
  - 自动化必须留逐条判据+截图证据，不因省事跳过。
- 以上偏好由偏好预审闭环守护（见下方观感签字纪律）；本段增删须用户显式裁决。

### UI 进度自动对账

- 不得把 `docs/ui-productization-audit.md` 中的旧状态直接当成未实现结论；先核对已有 Git 提交证据，避免重复开发。

- 每个 UI 增量必须在同一提交更新 `docs/ui-productization-audit.md`，并在提交标题或正文标注对应 `UI-###`。

- 实现完成、尚未实机验收的条目使用 `in_progress`；只有实机证据充分时才能使用 `verified`。
- **观感签字纪律（2026-11-20 用户裁决 · 偏好预审闭环）**：观感项（`pending_human_eye`）从「仅用户口令翻 verified」改为「用户口令 **或** 用户预授权的偏好预审闭环」。**偏好预审闭环**=用户给出明确偏好标准后，Agent 按标准做实机截图预审 → **给出优化建议 → 自动执行优化 → 复验通过后即翻 verified**（用户不必再给口令）。边界：①用户须先给出明确偏好标准（原话留痕，如 UI-716「简单文字少、布局和谐」）；②每轮预审须有实机截图证据 + 按标准**逐条判据**（每条 pass/fail），不通过项写入优化建议；③自动化只改呈现面（文案/布局/space/token），**不改功能语义与交互契约**，改动走同一提交 + 定向测试 + 实机复验；④台账该段须写清「偏好预审闭环：标准原话 + 逐轮判据 + 优化项 + 优化前后证据路径」；⑤无偏好裁决的 UI 项不主动预审、维持 in_progress；⑥偏好按项/按类授权，不自动外推到所有 UI；⑦迭代上限 3 轮，3 轮仍不过则停下报用户、不翻 verified。改动此纪律本体需用户显式裁决。

- 提交前运行 `npm run ui:audit:check`；根 `npm run check` 也会自动执行该门禁。

### 修改大型文件前

- `frontend/src/components/copilot/SimpleChat.tsx`（行数现读 `wc -l`）— 聊天主链，改前先读 `conversationRunStore` 语义

- `frontend/src/components/desktop/WorkingTreeReview/ReviewMode.tsx` 与 `pages/project-workspace.tsx`（行数现读 `wc -l`）— 工作区/评审投影

- `src/main.js`（行数现读 `wc -l`，装配入口）— 进程模型与 window 管理已拆到 `src/main/`（窗口/后端进程/插件加载）与 `src/ipc/`（按域 handler），改行为通常落在子模块而非入口

- `src/ipc/working-tree-review.js` / `src/ipc/window-manager.js` / `src/plugin-manager.js`（行数现读 `wc -l`，生命周期见 `src/main/_plugin-loader.js`）

- 体积由 `npm run gate:code-size`（`scripts/code-size-ledger.mjs`）机械守护，超标走台账登记而非临时放宽

### 新增功能检查清单

- [ ] 前端路由/页面 → 在 `frontend/src/pages/` 下创建

- [ ] Electron IPC → 先在 `src/ipc/channels.js` 登记通道，`src/ipc/` 加 handler，`preload.js` 加包装，前端只经 `desktopBridge`

- [ ] MCP 工具 → 在 `core/petri-server/mcp/registry.js` / `core/petri-server/agent-tools/` 登记定义与执行

- [ ] 类型定义 → 在 `frontend/src/` 下创建 `*.types.ts`

- [ ] 测试 → 在 `frontend/src/` 同目录创建 `*.test.ts`

- [ ] 渲染进程 IPC 走 `desktopBridge`（禁止直引 electron/node 内建——`npm run quality:arch` 会拦）

### Lint 债务纪律（BLOCK-105 棘轮）

- `eslint-suppressions.json` 是存量违规抑制基线：**新增违规即红**，存量只许收缩不许放宽。

- 新违规处置三分类：真缺陷修 / 化石删 / 误报豁免（豁免必须走 `--suppress-all` 重扫入库+reason 留痕，**禁止全局关规则**）。

- 批量收缩：修一批后 `npx eslint . --suppress-all` 刷新基线（parsing error 无法抑制，先清化石）。

- 架构新桥（如跨层引用）：dependency-cruiser 规则的 pathNot 登记制，登记即留痕。

### 代码风格

- 组件：函数式 + 命名导出

- 样式：CSS Modules 或 `*.module.css`

- 工具函数：`lib/` 下按功能分组

## 相关文档

- `frontend/src/lib/desktopBridge.ts` — IPC 通信封装

- `core/petri-server/mcp/registry.js` — MCP 工具注册与执行单入口（`src/mcp-server.js` 仅 stdio 壳）

- `frontend/src/App.tsx` — 应用入口

