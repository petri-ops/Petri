# 阶段 3–4 连续推进执行序（Runlist · 一次性推完计划）

- 状态：`completed`（2026-11-01 BLOCK-326 机械核对翻转：13 包 BLOCK-199 收尾~211 全部收口，各行 AUDIT-LOG 在案；本表明文「不是第二进度真相」，排序/验收语义由既有权威文档承载。原起草注记：用户「很棒 能否做个plan 一次性 推完呢」=要求把剩余全部工作变成可连续执行的序，中途不再逐项征询）
- **2026-12-18 注（DECISIONS-EXECUTION-2026-12-18）**：本表 13 包已全收口，纯历史执行记录；其「一次性推完/整波授权」语义已随阶段收口消耗，不得据此启动新工作包。
- 性质：**执行展开表**，不是第二进度真相。排序权威仍是 [`Petri-Desktop-Evaluation-Report-2026-10-15.md`](./Petri-Desktop-Evaluation-Report-2026-10-15.md) §5.1 五阶段队列；当前状态权威仍是 [`next-steps-roadmap.md`](./next-steps-roadmap.md) + [`project-workspace-handoff.md`](./project-workspace-handoff.md)；逐项队列权威是 [`pending-work-backlog.md`](./pending-work-backlog.md)。本表只补它们没有的东西：**包与包的先后、每包的验收门、以及开工前就定好的决策规则**。
- 体量诚实：下列 13 包**不可能在一次上下文里全部收口**（每包要过 closeout 十三门，UI 台账门单轮约 130s）。"一次性推完"在本表里的可执行含义=**不需你再发令**：按序连打，撞到边界就把断点写进 handoff，下一轮从断点继续，不回头问"下一个做什么"。

## 1. 预授权决策清单（开工前定好，执行中不得中途请示）

| # | 规则 | 依据/先例 |
| --- | --- | --- |
| D-1 | **新增项默认值=现状**；敏感项取最保守档且可审计 | 评估报告 §5.1 阶段 4 出口判据 |
| D-2 | **凭据永不明文入快照/导出**；含 key 的导出走脱敏 + 显式确认 | BLOCK-192 红线；`ai-settings.js:11` |
| D-3 | **零新依赖**（zod/ajv 等默认拒）；能力靠本仓既有件拼装 | DEPENDENCY-CHANGE-CHECKLIST；BLOCK-199 P0 实测零校验依赖 |
| D-4 | **不改 judge 校准阈值与模型名**；评测判据语义只增不改 | BLOCK-119/194 裁决；`decision-thresholds` 绑 evidence |
| D-5 | **不为凑分动产品**：测量缺口先分类（没做/没测），没做的转候选 | BLOCK-195/198 先例 |
| D-6 | **UI 验收一律自动**：需界面腿用 9223 测试实例（`scripts/start-test-instance.sh`），**禁导航用户主窗 9222**；dev 栈不可用按环境档如实登记，禁 jsdom 冒充实机 | dev-verify 永久红线；BLOCK-184/195/198 |
| D-7 | 每包收口=**closeout 十三门 + 五件套回写**（plan/registry/README/roadmap+handoff/AUDIT-LOG）；阶段出口另写 §5.1/§5.3 注记 | `$petri-project-governance` |
| D-8 | **断点规则**：上下文或时间到边界时，先把手头切片提交到绿态、把"下一步第一个动作"写进 handoff 恢复要点，不允许留未提交半成品 | AGENTS 单包串行纪律 |
| D-9 | 冲突优先级：**数据主权与安全 > 既有行为兼容 > 验收进度 > 分数观感** | BLOCK-199 拆前基线/"读不炸写不进" |
| D-10 | 改配置必**先写拆前基线**再动实现；基线测此后冻结（红了回退实现） | BLOCK-92/199 先例 |

**不在本表范围（明确不推）**：G1+ 的 Provider 矩阵/公证签名/GA/远程发布；⛔ i18n 资源层、⛔ hooks 产品化（两者等你显式裁决）；`qualificationEligible` 相关任何外推。G0 开发期常态 · 不外推 packaged/Provider/GA。

## 2. 连打序（13 包 · 波次 W0→W7）

| 波 | 包 | 范围（一句话） | 验收门（可机械判） | 依赖 | 体量 |
| --- | --- | --- | --- | --- | --- |
| **W0** | **BLOCK-199 收尾**（completed 2026-10-17） | 配置地基：剩余三族接线 + 写侧拒绝 + 诊断出口 + 缺陷②③ + 漂移门全量 | 拆前基线冻结仍绿；四族全接线；unknown-key 写侧拒绝 + 用户可见诊断；schema↔UI↔IPC 漂移即红；closeout 十三门 | — | 中 |
| **W1** | BLOCK-200 阶段 A 速赢 I（completed 2026-10-17） | **P0-1 快捷键设置面**（键位录制+冲突检测+恢复默认）+ **P0-5 推理档位**（effort 档位与映射可编辑） | 键位可改/冲突可检/可恢复默认；与 `useAppCommands` 命令源双向对账；档位映射契约测；UI 腿走 9223 | W0（复用命令源与设置面骨架） | 小-中 ×2 |
| **W2** | BLOCK-201 阶段 A 速赢 II | **P0-3 设置搜索 + 分区过滤 + 按区重置 + 全景导出/导入**（D-2 脱敏） | 8 分区可搜索；导出含凭据走确认+脱敏（密钥扫描绿）；按区重置只回默认不改语义；导入幂等 | W0（载体=配置地基） | 小-中 |
| **W3** | BLOCK-202 阶段 A 速赢 III | **P0-4 代理设置**（httpProxy/noProxy/CA）+ **P0-2 全局审批档位选择器 + 工具白/黑名单 + 并发/深度暴露** | 代理三项可配且"需重启"诚实提示；与网关本地回环互不干扰；审批档位与四档判定语义零破坏（BLOCK-180 放行链）；并发/深度从 env 隐藏态升为可配 | W0 | 小 + 中 |
| **W4a** | BLOCK-203 阶段 3 B1b 前半片（**active 2026-10-17**） | 纯文件落点收编：`user-prefs` / `skills-prefs` / `agent-rules` / `mcp-servers` 四族 + `ai-settings` 顶层 unknown-key 语义 + `localStorage` 那套并入 profile + **D-2 rider**（models 导出默认脱敏） | 逐落点接 schema 且拆前基线绿；**落点实际路径与改前逐字节相同**（data root 不动）；旧文件不迁可读；未知键写侧 400（ai-settings 顶层为例外：过滤+诊断，理由留痕） | W0 | 中 |
| **W4b** | BLOCK-203 阶段 3 B1b 后半片（后续） | SQLite `site_settings` / `runtime_json` / `state_json` / `users.permissions` / 主进程窗口态搬迁 + **4 条 data root 回落链合一** | 同一逻辑设置在主/后端两侧指向同一文件（跨进程回归测）；迁移有备份与回退路径；旧文件不迁可读 | W4a | 中-大 |
| **W5** | BLOCK-204 阶段 3 B2 之一 | **P1-2 MCP 逐工具策略面**（白名单/超时/审批档位/启用） | 逐工具策略与执行语义四档一致（契约测）；投影上限不再硬编码；unknown-tool 键拒绝 | W4a | 中 |
| **W6** | BLOCK-205 阶段 3 B2 之二 | **P1-3 记忆与压缩设置面**（压缩阈值/策略、记忆提取模型与上限、作用域） | 参数可配 + 事件可观测；**与评测基线对齐**（压缩阈值影响 evals 判据，快照 fp 变更须显式重基准留痕，BLOCK-188/199 先例） | W4a | 中 |
| **W7a** | BLOCK-206 阶段 4 C-1 | **P2-1 子智能体 profile 声明式配置面**（+ C-29 斜杠即执行抽单元与结构化 chip 同波并入） | profile 字段可声明可校验；与并发/汇报门默认值对账；斜杠即执行真锚挂进竞争力清单 | W4a | 中 ×2 |
| **W7b** | BLOCK-207 阶段 4 C-2 | **P2-2 项目/工作区信任级别 + 命名权限档** | 信任模型与用户规则层协同；默认=现状最保守；敏感项留审计 | W4a | 中-大 |
| **W7c** | BLOCK-208 阶段 4 C-3 | **P2-3 外观扩展**（预览/通知/动效/密度/性能） | 触碰 design charter ⇒ 须证据批；theme-token 契约测绿 | W0 | 小-中 |
| **W7d** | BLOCK-209 阶段 4 C-4 | **P2-4 外部 Agent 配置导入**（Codex/ZCode → Petri，只读解析不拷实现） | 解析映射表契约测；合规红线（不拷贝实现）；导入含凭据走 D-2 | W4a | 中 |
| **W7e** | BLOCK-210 阶段 4 C-5 | **P2-5 数据目录可配 + 历史留存/自动归档策略** | 迁移有备份与回退路径；敏感默认最保守；不改既有数据即通过 | W4a | 小-中 |
| **W8** | BLOCK-211 收尾族 | lint 基线净收缩（2153→≤2145 起步）· 双机 riders+BK-08 销号 · 休眠插件激活裁决 · RS 徽标语义诚实化 · C-32 env='1' 语义清偿 · C-27 拒绝类 judge 口径 · C-30/C-31 缺口立项或销号 | 逐项小批各自验收；C-32 需独立回归面（dev 脚本靠 env=1 开接点的用法要全查）；C-27 需成对实验 | 全部 | 小-中 ×6 |

**里程碑出口判据映射**：W0→W6 完成 = **阶段 3 出口**（键路径可寻址 · unknown-key 诊断 · schema↔UI 漂移即红 · 旧落点兼容不迁可跑 · MCP 策略与四档一致）；W7a–W7e + W8 治理项 = **阶段 4 出口**（治理机制全部可配且默认保守 · 尾巴账清）。W1–W3（阶段 A）不属阶段出口判据，但它是"在库不可见"存量变现，**用户可感度收益最高**，所以我把它排在 B1b 之前——这一条是本表对 §5.3 ③b 顺序的**有意调整**，理由：地基已建（W0），挂件先做可感的那几个，再回头铺 10 个落点（原写 11，2026-10-17 按 14−4 更正）；若你不同意这一改序，说一声我按 §5.3 原序走。

## 3. 进度勾选（执行时更新，完成以收口笔录为准，不以此表为真相）

- [x] W0-a P0 测绘 + 拆前基线 8/8（`test/block199-config-compat.test.mjs`，冻结）
- [x] W0-b P1 地基 `core/packages/shared-config/config-schema.js` + 契约测 8/8
- [x] W0-c P2 首族接线 feature-flags（26/26 含既有测）
- [x] W0-d P4① tool-route 阈值运行时化（红→绿 5/5）
- [x] W0-e P2b 剩余三族接线完成（decision-config 启用档 + generation + cost-cap；四族声明 4/4 实接，基线与消费者面共 116 项 0 fail）
- [x] W0-f P3 写侧统一拒绝（commitGuard + generation 400）+ config:doctor 诊断出口（写侧守卫 6/6）
- [x] W0-g P4② report-guard 收编进配置中心（默认关与 env 语义未改，新增设置面可持久化；4/4）
- [x] W0-h P4③ prefsSync 状态取代静默 catch（前端 4/4 + 既有 9/9；台账 UI-513 记 in_progress，提示文案待接）
- [x] W0-i P5 漂移门四向对账（族↔设置面↔写路由 4xx↔RUNTIME_POINTS）+ envKey 同源；落地当天抓到 report-guard 未登记的真实漂移（5/5）
- [x] W0-j closeout 十三门全绿 + 五件套回写；覆盖率口径=4/14 落点收编，B1b（其余 10 处 + data root 脑裂）另包（收口时须写明注册表覆盖率，不得称"配置已统一"）
- [x] W1 BLOCK-200 阶段 A 速赢 I（completed 2026-10-17：键位单源与派发 + 档位映射可编辑 + 设置面两节 + 9223 探针 17/17 + closeout 十三门全绿；12+ 处就近语义绑定未迁移，如实不宣称全部可改）
- [x] W2 BLOCK-201 阶段 A 速赢 II（completed 2026-10-17：设置搜索+分区过滤+按区重置+注册表 6 族全景导出/导入；9223 探针 18/18 allPass；**分区口径更正为 10**（BLOCK-200 后），本行原写「8 分区」已过时）
- [x] W3 BLOCK-202 阶段 A 速赢 III（completed 2026-10-17：代理四项 + 审批默认档位 + 并发/深度可配 + 工具白/黑名单曝光层；9223 探针 15/15 allPass；config-transfer 扩 8 族）
- [x] W4a BLOCK-203 阶段 3 B1b 前半片（**completed 2026-10-18**：P1–P8 八片落地；四文件族收编 + ai-settings 顶层白名单 + localStorage 降纯缓存 + models 导出默认脱敏；注册表 12 族/60 键；closeout 十三门全绿；覆盖率按实码 **8/14**=7/7 文件族 + localStorage，剩 6 处属 W4b；收口自纠 accents↔prefCache 新环 + 补 UI-521/522 台账）
- [x] W4b BLOCK-203 阶段 3 B1b 后半片（**completed 2026-10-18**：落点总账把 14 处逐条归属——7 配置全收编、7 非配置逐条有理由；**SQLite 四落点不搬是裁定**（均属运行时态/授权数据）；目录单源 `shared-backend/data-paths`（两个有名字的根，四只手工链消失）；closeout 十三门全绿）
- [x] W5 BLOCK-204 MCP 逐工具策略面（**completed 2026-10-18**：投影上限/逐工具超时/合同模式三件可配且"未配置=零行为变化"；`mcp-tool-policy` 族 13 族/65 键；`GET/PUT /api/mcp/tool-policy` unknown-tool 400 只拒该条；transfer/doctor 接入；漂移门 `NO_UI_FAMILIES`。未做=逐工具设置页（W5b））
- [x] W6 BLOCK-205 记忆与压缩策略面（**completed 2026-10-18**：九参数进 `memory-policy`（14 族/75 键，默认=现状）；`effectiveSnapshot` 生效值出口；嵌入模型只读；**评测基线未变**（context_snapshot 7/7 + smoke 0）；未做=设置页）
- [x] W7a BLOCK-206 子智能体 profile + C-29 斜杠抽单元（**completed 2026-10-18**：15 族/81 键；并发 min 收紧、reportGuard 仅 inherit；classifySlashCommand + D15 unit 锚；code-size 抓真回 2142；十三门 PASS。遗留=context_snapshot 漂移待归因）
- [x] W7b BLOCK-207 项目/工作区信任级别（**completed 2026-10-18**：16 族/84 键；天花板只收紧、默认 inherit 零变化、故障 fail-open；trust-audit.jsonl 留痕；抓真缺 level 半条。十三门 PASS）
- [x] W7c BLOCK-208 外观扩展（**completed 2026-10-18；范围收窄为动效开关**：16 族/86 键、复用既有 reduced-motion 块、设置页三档；UI-525 因 9223 实机腿未跑记 in_progress；预览/密度/对比度/通知/性能进 reopen）
- [x] W7d BLOCK-209 外部 Agent 配置导入（**completed 2026-10-18**：Codex TOML 子集 / ZCode JSON 只读解析 + 映射预览；零写入零网络；凭据 D-2 双查拒入；patch 与注册表对账；一键应用属 reopen）
- [x] W7e BLOCK-210 数据目录可配 + 留存/归档（**completed 2026-10-18**：17 族/89 键；留存默认零删除、apply 默认 dryRun、删除须 allowDelete、审计落盘；迁移计划器只读（备份/回退/阻塞项）；真实搬迁与清理 reopen）
- [x] **BLOCK-212 提示词缓存前缀优化**（**completed 2026-10-18**：动态上下文搬消息尾部 + Anthropic cache_control 断点 + 基线增静态前缀规模；13 门 PASS；局限=215 tokens<1024 ⇒ Claude 空操作，真实命中率需 G1+）
- [x] **BLOCK-213 功能发现率**（**completed 2026-10-18**：面板 24 / 设置节 10·10 / 快捷键同名 5·10 / 空态 2·2 棘轮；13 门 PASS）
- [x] W8 BLOCK-211 收尾族（**自决项全部完成 2026-10-20**：C-32 env 语义 / lint 净收缩（318 suppressions·1824 warnings，目标已达成）/ block110-p1 夹具 / RS 徽标 / C-27 G0 边界 deferred / C-30·C-31 销号 / **C-33 复看销号（pack 到位后 skills:check 14/14 PASS、tools/catalog=7、preflight 三态如实）** / UI-527 pack-present 复探 2/2 / UI-526 根因更正为 R 运行时缺失保持 in_progress。**仍非工程可自决**：双机 riders+BK-08（需第二台机器，deferred）；i18n（D-04 用户裁决 deferred）。不宣称阶段 4 出口完全达成）

## 4. 已知未达成事实（防止后续会话误读为已完成）

- BLOCK-197：产品形状已改（拒绝答复 385→143 字符），**judge 数值门仍 RETRY 未过线**；归因转 C-27（fit 量表对拒绝类答复的结构性天花板，需成对实验证实）。
- BLOCK-199 = **completed 2026-10-17**：四族声明 4/4 实接；14 落点中收编 **4 处**，其余 10 处 + 4 条 data root 脑裂 = W4a/W4b（B1b）未做，**不得表述为「配置已统一」**。
- 竞争力清单残余：**4 个无锚点位**（3 真缺口 C-29/C-30/C-31 + 1 环境档 R 运行面），均值 4.6、零 anchored-red。
- **领域包与运行时（2026-10-20 复看）**：兄弟仓 `petri-pack-bio` 已检出，`skills:check` **PASS 14/14**、`tools/catalog=7`、UI-527 货架三态如实；但 `r.installed=false`（R 运行时未安装），pack 内插件全为 R ⇒ **UI-526 与 `7-result-loop-live` 仍不可得**。重开=安装 `petri-r-runtime` 后跑 demo 分析。
- `output:judge` 在长文本上受 1500 字符窗口限制（已加超窗告警）；BLOCK-198 收口自证两次 timeout 降级，读数未获得。
