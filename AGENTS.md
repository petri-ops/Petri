# Petri Desktop（格物）项目指令

Petri Desktop（格物）= Electron 桌面应用 + Vite SPA 前端 + MCP Server：跑在本机的通用 agent 内核 + 按需安装的垂直领域内容（本地主权 · 全链可审计 · 证据自证）。

**唯一工程指令**：本文件是所有 AI Agent 共用的唯一工程指令；`CLAUDE.md` 只是兼容路由，不得各自维护第二套规范，也不得在入口/临时 prompt/聊天记录中复制状态。冲突时以 Git / SQLite / Artifact Truth / Acceptance 证据与 canonical 文档为准。文档入口 [`docs/README.md`](docs/README.md) · 治理规则 [`docs/document-governance.md`](docs/document-governance.md) · 机器目录 [`docs/DOC-REGISTRY.json`](docs/DOC-REGISTRY.json)。

## 阶段口径（最高优先级）

- **G0 永久 `maintained`**（Living Foundation：长期维护、回归最高阻断）+ **G1 进行中**（按 `acceptance/g1-execution-plan-2026-11-24/EXECUTION-PLAN.md` 逐项发令；之后按「通用 agent 内核 + 领域包」方向）。
- 收口笔录用语统一写 **「G0 永久 maintained · G1 进行中（六序按令推进）」**；不写旧句「G0 开发期常态 · 不外推 packaged/Provider/GA」（字面 `G0 开发期` 是 block491 机器锚点，不得删改），不列举未做项。
- 常态事实（不是待办缺口、不是缺陷）：`qualificationEligible:false` 是 G0 常态；诚实红不伪造不补拍；历史版本标签不是 GA（以 Releases 页现读）；`Result Studio` 已退役（产物回 core 原生 viewer，旧 `implemented_unverified / experimental` 标签作废）；历史证据不冒充 G1 资格证据；观感零代签；`dev Electron 边界内 verified` / `packaged 边界内 verified` 即当前阶段最高证据等级，不需补 G1+ 的 Provider/GA。
- 六序内的本地文档/证据工作按序推进，不需重复申请口令；**对外动作**（真人样本投放/发布/远程分发）与**外部采购**（签名证书/公证）逐项等主人发令、不催不动；签名/公证是 G1 可选**非硬门**（到位前不翻 `supported`、不伪造签名证据、未签名限制写进发布说明）；EXECUTION-PLAN 逐包发令，不由 Agent 加速。
- 方向层变更（进 G1 之后规划方向 / 推翻已裁事项 / 北极星与人设改字）须主人显式裁决。

## 产品个性（对标不改魂 · 2026-10-12 用户裁决）

**人设一句话**（BLOCK-339，改字需用户裁决）：格物（Petri）是跑在你机器上的通用 agent——本地主权、全链可审计、证据自证；以目标为输入、工具为手足、真实产物为交付；领域能力由已安装领域包按需放大，不是与生俱来的身份。

- **魂（永不丢）**：①通用 agent 能力是主线核心；②本地主权（推理循环/工具/记忆/编排全链本机、断网可用、无厂商中继）；③可信与透明即能力（治理审批/审计、编排血缘、证据自证）；④场景资产是放大器不是唯一锚点。
- **形（可借）**：交互范式、质感、沙箱可视化、审批 UX 照常吸收，但必须长出自身形态优势。**立项自检问句**：「这个能力与 ZCode/Codex 的差别在哪？本地可审计 / 治理透明 / 证据自证体现了吗？」——防照抄，不砍通用主线。

## 技术栈与目录

Electron 主进程 `src/main.js`（行为多落在 `src/main/` 与 `src/ipc/`）· 前端 React 18 + Vite + TS `frontend/src/` · MCP 工具真实注册在 `host/server/mcp/registry.js` + `host/server/agent-tools/`（`src/mcp-server.js` 只是 stdio 壳）· 数据 better-sqlite3（桌面 `src/database/` + `src/migrations/`，后端 `host/server/db/`）。目录：`src/{main,ipc,preload.js,migrations,database,plugin-manager.js,mcp-server.js}` · `frontend/src/{pages,components,hooks,lib/desktopBridge.ts,themes}` · `test/`（Node 测试；前端测试同目录）· `host/`（`server/`、`shared-backend/`、`shared-packages/`；`packages/` 为目录，含 12 个包级符号链接：kernel 6 包 → `../../../petri-kernel/packages/<pkg>`，host 6 包 → `../../../petri-host-sdk/packages/<pkg>`）。路由以 `frontend/src/App.tsx` 现读为准；分析能力由插件与 artifact 内核承载。规模数字一律现读，不写死。

## 关键规范

1. 前端 TypeScript strict；Electron IPC 必须经 `lib/desktopBridge.ts`，渲染进程禁直引 electron/node 内建。
2. MCP 工具真实注册处 = `host/server/mcp/registry.js`（`listTools()`/`callTool()` 单入口）与 `host/server/agent-tools/`；`src/mcp-server.js` 不得声明工具。
3. 状态管理 React useState + 自定义 hooks，**禁止 zustand**；路由页面在 `pages/`，非页面组件 `_` 前缀；样式 CSS Modules；组件函数式 + 命名导出；工具函数 `lib/` 按功能分组。
4. 新增 IPC 通道先在 `src/ipc/channels.js` 登记（唯一注册表），再在 `preload.js` 加同名包装（保持自包含字面量）；漂移由 `test/ipc-channels-registry.test.mjs` 双向守护。
5. 改行为前先读：`SimpleChat.tsx`（`conversationRunStore`）、`ReviewMode.tsx` + `pages/project-workspace.tsx`、`src/main.js` 与 `src/ipc/`；体积由 `npm run gate:code-size` 守护。
6. Lint 债务见 `eslint-suppressions.json`（**新增违规即红**，存量只缩不放；豁免须 `--suppress-all` + reason，禁止全局关规则）。
7. 新增功能：路由页 `frontend/src/pages/` · 类型 `*.types.ts` · 测试同目录 `*.test.ts` · MCP 工具在 core registry 登记。委派契约见 `.agents/skills/petri-dev-infra/templates/delegation-contract.md`（主 Agent 终审）。
8. 内核/Host SDK 独立仓协作：`host/packages/<pkg>` 是符号链接，**不要直接改其中文件**；源码真源在 `../petri-kernel`（6 包，pin `kernel-repo.pin.json`）与 `../petri-host-sdk`（host 5+1 包 + 自包含 kernel 侧快照，pin `host-sdk-repo.pin.json`）。改动流程：在对应独立仓提交并跑其 `npm run check` → 更新本仓对应 pin 的 `commit`（冻结面哈希变化须 owner 裁决）→ 跑 `npm run gate:kernel-repo`（`scripts/kernel-repo-pin-gate.mjs` 校验两仓 HEAD/干净工作区/12 个符号链接/版本/冻结 SHA；host 仓 `versions.json.vendoredPackages` 快照包不计入 host pin 包集合与符号链接映射）。`../petri-host-sdk` 自包含快照（`std`/`kernel-sdk-ts`/`kernel`/`kernel-cli`/`kernel-adapters/storage/file-storage.js`/ORCH-2 ADR）由 `packages/vendor.lock.json` 锁定，kernel 侧命中这些路径后需在 host 仓 `npm run vendor:sync` 重新同步，详见 `../petri-host-sdk/docs/VENDORING.md`。`electron-builder.yml` 只从 host 仓打包 `host-*/**`，不重复打包其快照。

## 开发命令（清单以 `package.json` 现读为准）

- 开发：`npm run dev` / `dev:electron`；前端 `cd frontend && npm run dev|build`；构建 `build:all|build:mac|build:win`。
- 验证：`test:changed:list` → `test:changed`（默认定向）；`test:files --prefix frontend -- <files>`；必跑门禁 `docs:check`、`ui:audit:check`、`hygiene:check`、`skills:check`（秒级）。
- 度量与回写：`metrics:project`、`ledger:write`、`docs:touch:monitor`。
- 收口：`npm run closeout`（fail-fast 聚合，门数现读；`closeout:full` 冷启动全量）；`verify:clean`（临时 checkout 跑 CI 等价门禁）；`verify -- <flow>`（dev-verify 实机）；全量 `npm run check` / `test:all:workspace` 默认不跑，留发布前/CI。

## 治理、收口与验证

- 会话开始先读 `docs/AUDIT-LOG.md`（先 🔴 阻塞、再 🟢 待合并），再核对 Git / 运行时 / Acceptance；非主 agent 的发现追加进该文件并提交；处理完改对应条目 ✅ 并在处理记录登记；完整恢复顺序见 `.agents/skills/petri-project-governance/SKILL.md`。
- 计划 / Goal / 工作包 / 收口 / Handoff / 归档 / Worktree → `$petri-project-governance`；日常实践、委派、卫生、实机验收 → `$petri-dev-infra`；代码评审 → `$petri-code-review`（**七维度**评审 + P1/P2/Minor 分级，P1 修复后方可收口）；UI 设计与验收 → `$petri-ui-design`；样式/主题 → `$petri-css-theme`（写样式后必跑 theme-token-contract.test.ts）。
- **单工作包串行**：同一时间只有一个 active 工作包，收口后才开下一个；委派只用于包内拆分。并行唯一条件：truthDomain / touchSurface / sharedBaselines 三面不相交。
- **收口门禁（G3 canonical）**：可执行清单与顺序 → `.agents/skills/petri-project-governance/references/STAGE-CLOSEOUT-CHECKLIST.md`。`closeout` 全绿是必要非充分条件；未跑 `docs:reconcile` 并通过 `docs:check` 不得宣布 `completed / qualified / verified`；定向通过不得表述为全量通过；未知 WIP 存在时不批量搬/删/提交文档；Acceptance 证据不得被普通文档归档替代；当前状态必须回写 canonical roadmap / handoff / 工作包。
- **定向验证（G4 canonical 见 `.agents/skills/petri-project-governance/SKILL.md`）**：默认只跑与改动面相关的测试（`test/impact-map.json` + `test:changed`）；影响未知 fail-closed 升级全量，不得静默漏测；`docs:check` / `ui:audit:check` 必跑；收口报告如实声明未验证范围。
- **单一真源（G5 canonical）**：任何事实只有一个 canonical 家；不得造第二套 executor / Job / Artifact / Workflow / Loop / 项目状态 / UI 真值；Agent skill canonical 只在 `.agents/skills/`。
- **回归→门禁（G6 canonical 见 governance skill「Convert recurring defects into gates」）**：同类缺陷第二次出现必须转化为机械门禁。
- **Agent Skill 发现桥**：`.claude/skills/` 与 `.codebuddy/skills/` 只用同名相对符号链接指向 `../../.agents/skills/<name>`，禁止第二份副本；新增/改名/删除 skill 必须同步补齐两桥。Windows 需 `git config core.symlinks true`（退化由 `hygiene:check` 检项 4 兜住）。Worktree 纪律休眠（`docs/worktree-governance.md` 重开条件不成立不得建）。

## 决策建议器与下一步提示

- **决策建议器（Jev/Laya）到点即跑**（用户裁决 2026-09-24）：时点表、命令、选型与红线 canonical → `.agents/skills/petri-dev-infra/references/DEV-DECISION-TOOLS.md`（G7）；确定性规则优先于模型；零建议/降级如实记录、不是故障。
- **Skill 使用透明度**：交付收尾标 `〔skills: … · jev×N〕`；`jev×N` 每轮**重跑** `npm run decision:session` 取本轮增量——**复用上一轮数字即违规**；零次标 `jev×0`；只标真实使用的。
- **下一步提示**（2026-10-25 裁决，强制）：每次任务完成/交付按 `.agents/skills/petri-project-governance/references/NEXT-STEP-BRIEF.md`（唯一 canonical，G1）输出：Jev 单一建议 + confidence + 范围 + 蓝图进展；禁止「或」式多选、禁止编造计数、不列 G1+；建议是 advice，未获发令不得开工（预授权除外）。

## 用户偏好 canonical（2026-11-20 定稿 · 详见 `docs/user-preferences-codification.md` · 本段增删须用户显式裁决）

以下为用户逐条定稿的长期偏好，适用所有工作；与新出现的具体裁决冲突时以更新的裁决为准。

- **输出简洁（最高优先）**：只给「活干完了」的关键结果——结论、改了什么、验证过没、还需用户做什么；不铺垫、不复述用户已知背景、不列无关过程。**禁止啰嗦**：大段表格重复同一件事、把用户原话再抄一遍、「下一步/位置/提示词」之外的套话堆叠均禁止；用户说「简洁」时进一步压缩到最少行。
- **emoji**：不滥用；确需使用时呈现要有质感（与产品调性一致、不廉价堆砌）；Agent 自己的回复默认不用，除非用户要求。
- **中英文混排**：代码/命令/产品名/专有名词保留英文原样，其余叙述用中文；不在中文句子里无意义夹英文词。
- **标题/按钮文案**：标题用名词短语（简短、就事论事），按钮用动词短语（说清点了会发生什么）；不用营销腔、不用感叹号。
- **审美通则（跨所有 UI）**：文字少、布局和谐、默认收敛不占空间、列宽克制；细节优先序=「文字少」高于「信息密度高」。已固化 token/阶梯/对比度仍为硬底线，不因审美偏好放宽。
- **交互通则**：信息获取类入口（如会话 ID）给右键/只读可见面；过程信息默认收起、运行时才展开；动作语义明确（加入上下文 ≠ 立即执行）、可溯源；高频操作一键直达、减少配置步骤。
- **工程通则**：根因先行、彻底解决，不打补丁叠加；能自动完成的不要让用户手动重试。
- **观感零代签 + 偏好预审闭环（G2 canonical）**：`pending_human_eye` 观感项不得代签；`verified` 必须有实机证据。可判据的裁决（UI 台账翻 verified、E 类人眼条目、批量签字、按偏好逐条核对）由 Agent 按偏好预审闭环自动推进，不再逐项要口令：用户给出明确偏好标准后，按「实机截图预审 → 优化建议 → 自动执行 → 复验 → 翻 verified」执行。边界：①须先有用户偏好标准原话留痕；②每轮须实机截图 + 逐条判据 pass/fail；③只改呈现面（文案/布局/space/token），不改功能语义与交互契约，走同一提交 + 定向测试 + 实机复验；④台账写清标准原话 + 逐轮判据 + 优化项 + 前后证据路径；⑤无偏好裁决的不主动预审、维持 `in_progress`；⑥按项/按类授权，不自动外推；⑦迭代上限 3 轮，3 轮不过停下报用户、不翻 verified。自动化必须留逐条判据 + 截图证据，不因省事跳过。
- **三种保留情况**：①新维度无偏好 → Agent 先给 3–5 条候选偏好（带证据/先例）请**一次**裁决；拿到标准后该维度全部走预审闭环、不再找用户。②预审 3 轮仍不过（轮数维持 3）→ 停下，把「逐轮判据 + 每轮优化 + 卡点」打包给用户一个方向（改标准/改实现/放宽某项）即可，不逐轮盯。③非判据决策点（产品级新依赖 / G1+ / 范围裁决 / 破坏性操作）→ 给**一个**最合理建议 + 一句理由，用户只回「行 / 不行」，不展开多选。
- **依赖默认答案 = 不加**（新增依赖是需用户裁决的大事）；收口笔录如实写「N 新依赖」。
- **UI 进度对账**：不得把旧状态直接当未实现，先核对已有 Git 提交证据；每个 UI 增量必须在同一提交更新 `docs/ui-productization-audit.md` 并标注 `UI-###`；未实机验收用 `in_progress`，实机证据充分才 `verified`；提交前跑 `ui:audit:check`。
- **不改写历史 / 证据不可动**：AUDIT-LOG 历史与已收口 plan 引用不改写；Acceptance 证据不得被普通文档归档替代；不删他人 WIP。
