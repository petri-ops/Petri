最后更新：2026-12-15（✅ **KERNEL-SDK-S1 收口 / S2 进行中**：`core/packages/kernel` 28 文件（`@petri/kernel` 0.1.0，contract v1）：loop×8 + redaction + harness 纯模块×3 抽取（旧路径 12 个 ≤4 行薄 shim 同源）、7 ports、state v1 迁移/防篡改/脱敏、runtime task-runner、边界门禁脚本（28 文件 0 违规+负例红）；Petri 生产消费者直连内核；HK-01 6/6、Golden 8/8、loop/harness/redaction 回归 758/758、Harness Golden Task 6/6、closeout 28/28；证据 `acceptance/agent-kernel-sdk-s1/`。G0 永久 maintained · G1 进行中（六序按令推进）。）
最后更新：2026-12-15（🚀 **KERNEL-SDK-S0 收口 / S1 进行中（用户预授权连续推进）**：S0 只读测绘 `scripts/agent-kernel-sdk-s0.mjs` → `acceptance/agent-kernel-sdk-s0/KERNEL-INVENTORY.json` + `S0-REPORT.md`（候选 121 文件/24,208 行：ready 66/11,765、adapter 51/11,197、host-only 4/1,246；生产树 1,509/324,824 口径对账；7 ports + state schema v1 + 4 门禁 + S1 清单 12 文件/5,580 行）；HK-01 3/3；下一包 S1 抽包 `core/packages/kernel`。G0 永久 maintained · G1 进行中（六序按令推进）。）
最后更新：2026-12-15（✅ **UPG-P2-04 交付体验收口 + UPG 三阶段全部收口**：`src/release-notes.js`/`scripts/upg-p2-04-release-notes.mjs`（发布说明解析 + 注入 latest-*.yml，幂等/版本不符拒绝）、updater `info.releaseNotes` + UpdatePill/UpdateChecker 展示、`docs/releases/v0.0.7.md`（未发布候选）；`src/update-history.js` 已验证旧包历史（≤10 条/边界过滤）+ `rollbackInfo()/rollback()` 再校 SHA-512 打开，篡改/缺失拒绝；IPC `updater:rollback` + 关于页「回滚到 vX」（UI-761 in_progress）；`build/pack-prune.js` + electron-builder/afterPack 移除 `*.map`/lockfile（source payload −18.34% / 本机 app 资源树 −22.4MB）；发布 workflow 可选注入步骤；W11-03 维持 external-blocked。Golden **9/9**、HK-01 **7/7**、前端 26/26、theme 21/21、closeout PASS、0 新依赖；证据 `acceptance/upgrade-2026-12-14/UPG-P2-04-EVIDENCE.md`。**UPG-P0/P1/P2 全部收口，串行槽位空；下一候选=排队项通用 Agent 内核 SDK 边界化（planned，待 owner 发令）**。G0 永久 maintained · G1 进行中（六序按令推进）。）
最后更新：2026-12-15（📋 **通用 Agent 内核 SDK 边界化 立项排队（planned · post-UPG）**：用户裁决「UPG 全部完成之后再做比较好，可以先立项，排上队」→ 登记 canonical living-plan `docs/agent-kernel-sdk-plan-2026-12-15.md`（registry `AGENT-KERNEL-SDK-PLAN-2026-12-15`，status=planned，truthDomain=agent-kernel-sdk）；排队位置=UPG-P0-01…UPG-P2-04 全部收口后逐包发令（S0 边界测绘 → S1 仓内抽包 `core/packages/kernel` + Petri 第一宿主 → S2 第二宿主 demo → S3 对外 SDK 另行裁决）；本轮零代码、不占串行槽位、不动 UPG 主线（下一包 UPG-P1-03 待发令）。G0 永久 maintained · G1 进行中（六序按令推进）。）
最后更新：2026-12-15（✅ **UPG-P2-03 Learning loop 收口**：`helpers/learning/learning-loop.js`（本地 opt-in 轨迹采集默认关/拒写零文件/脱敏 + `verifyPrivacyPromise`；incidents→lessons→候选 pending→人工批准→受控发布；版本化评测报告 record/list/compare）；`routes/learning-loop.js`（GET status / opt-in / approve / publish，仅已批准可发布）；Golden 闭环：closure v1 fail（现有 eval 判据）→真 incident×2→lesson→候选→未批准发布拒→批准→发布修复 prompt→v2 pass；评测 v1 0→v2 1（+1.0），隐私承诺通过，门禁 **10/10**、HK-01 **6/6**、closeout PASS、0 新依赖；证据 `acceptance/upgrade-2026-12-14/UPG-P2-03-EVIDENCE.md`；**下一包 UPG-P2-04 交付体验收口（M；不含签名/公证）待发令**。G0 永久 maintained · G1 进行中（六序按令推进）。）
最后更新：2026-12-15（✅ **UPG-P2-02 标杆领域包 收口**：`resources/built-in-packs/petri-pack-bench-{bio,cad3d,svcdoc}` 3 个 schemaVersion 2 标杆 pack（技能模板 SKILL.md / 领域提示片段 / 结果展示面 ui/result.html / 示例提示 / README / 黄金任务 golden/task.json / 包自测）；`discoverAvailablePacks` 纳入仓内 built-in-packs 一键安装；安装后贡献投影/提示注入/技能发现实测（停用即消失）；Gold3 包隔离后端 mock provider 真跑黄金任务 3/3×3=9/9（100%）、提示注入全 true、certify/install 全过、门禁 **7/7**、HK-01 **5/5**、既有 pack 回归 27/27、closeout PASS、0 新依赖；证据 `acceptance/upgrade-2026-12-14/UPG-P2-02-EVIDENCE.md`；**下一包 UPG-P2-03 Learning loop（M）待发令**。G0 永久 maintained · G1 进行中（六序按令推进）。）
最后更新：2026-12-15（✅ **UPG-P2-01 Pack SDK / 领域包生命周期 收口**：`shared-backend/pack-sdk.js`（manifest/semver/权限/内核兼容校验、独立测试认证 `certifyPack`、发布 `releasePack` + `RELEASE.json` 摘要、`verifyPackRelease` 篡改必红）；`pack-registry.js` 新增 `upgradePack`（严格更高 semver/幂等/降级拒绝/`previous` 存档）与 `rollbackPack`（恢复上一版）；Golden 内置创作包副本 v0.1.0→v0.2.1 完整走通 认证/发布/安装/升级/回滚/卸载 + 负例拒绝 + 内核无领域 import，门禁 **10/10**、HK-01 **7/7**、既有 pack 回归 **58/58**、closeout PASS、0 新依赖；证据 `acceptance/upgrade-2026-12-14/UPG-P2-01-EVIDENCE.md`；**下一包 UPG-P2-02 标杆领域包（L）待发令**。G0 永久 maintained · G1 进行中（六序按令推进）。）
最后更新：2026-12-15（✅ **UPG-P1-05 信任产品化 收口**：`helpers/trust/{artifact-provenance,evidence-bundle,trust-overview}.js` + `routes/ai-agent/trust.js`（provenance / evidence-bundle / verify / trust overview，归属校验）；来源链七节（输入/命令/模型/审批/diff/验证/复现）；证据包含产物内容+sha256+bundleHash，HTTP 校验与离线 CLI `scripts/evidence-bundle-verify.mjs` 均通过、篡改/路径穿越/来源链缺失判红；`ArtifactTrustSection` 嵌入生成文件面板、`WebAccessPanel` 既有位置加信任边界只读块（UI-760 in_progress）；Golden **11/11**、HK-01 **6/6**、前端新测试 3/3 + 既有 35/35、closeout PASS、0 新依赖；证据 `acceptance/upgrade-2026-12-14/UPG-P1-05-EVIDENCE.md` + `UPG-P1-05-GOLDEN-EVIDENCE-BUNDLE.json`；**UPG-P1 五包全部收口，下一阶段 UPG-P2-01（L）待发令**。G0 永久 maintained · G1 进行中（六序按令推进）。）
最后更新：2026-12-15（✅ **UPG-P1-04 模型路由与成本账本 收口**：`taskId` 全链归因（loop→provider-turn→6 类 provider/retry 落 ai_usage.task_id）+ provider 写时成本估算（`estimateCostCNY` 注入、cacheRead 按 cacheHit 价）；`summarizeTaskUsage` 增补 cache/成本/状态/模型分解 + `listRecentTaskUsage`；`/api/ai/usage-mine.tasks` + `UsageCostPanel` 任务级成本账本（UI-759 in_progress）；`task-routing.js` taskKind→角色路由（plan 强模型 / execute·summary 便宜模型）+ 失败回退实测；`model-tasks` 进程内响应缓存（Golden 12→4 外呼、token −66.7%）；任务账本端到端 tokens=150/¥0.0003；Golden **7/7**、HK-01 **7/7**、回归 86/86、closeout PASS、0 新依赖；证据 `acceptance/upgrade-2026-12-14/UPG-P1-04-EVIDENCE.md`；**下一包 UPG-P1-05 信任产品化（M）待发令**。G0 永久 maintained · G1 进行中（六序按令推进）。）
最后更新：2026-12-15（✅ **UPG-P1-03 工具契约 2.0 收口**：`tool-contract-v2.js` 侧车（schema/权限 capability/幂等 pure·keyed·idempotent·non-idempotent/errorModel/audit+replay）；golden-core **53/53** 与内置 **124/124** 契约完整；`normalizeToolInvocation` 统一协议（结构化错误、`generate_image→generate.image` 别名、MCP/skills/packs 外部契约保守缺省）；`buildToolAuditRecord` 脱敏 + `buildReplayPlan`（纯/keyed 回放、非幂等需确认、未知阻断）+ trace 附 contract 摘要；旧工具零删除零改名迁移说明；Golden **9/9**、HK-01 **9/9**、工具回归 63 pass/0 fail(1 skip)、closeout PASS、0 新依赖、无 UI 变更；证据 `acceptance/upgrade-2026-12-14/UPG-P1-03-EVIDENCE.md`；**下一包 UPG-P1-04 模型路由与成本账本（M）待发令**。G0 永久 maintained · G1 进行中（六序按令推进）。）
最后更新：2026-12-15（✅ **UPG-P1-02 上下文与记忆 收口**：渐进式上下文微压缩 6K token 阈值（旧工具组折叠保留最近 5 组）；Golden 长会话 16 轮×2 大文件读取 v2 235,475 token vs 基线 409,284（**−42.5%**）；记忆作用域管理 `scope=all`（查看/纠错/遗忘/摘要清空/wipe）+ `MemoryPanel` 全作用域接线（UI-758 in_progress）；本地词汇检索降级（事实/摘要/会话摘要/向量正文）；写入防污染守卫（注入/秘密/控制字符，auto 上限）；记忆出网审计 `GET /api/ai/memory-outbound`（不落原文、无静默外发）；Golden 门禁 **6/6**、HK-01 **10/10**、closeout PASS、0 新依赖、18 项 WIP 零触碰；证据 `acceptance/upgrade-2026-12-14/UPG-P1-02-EVIDENCE.md`；**下一包 UPG-P1-03 工具契约 2.0（M）待发令**。G0 永久 maintained · G1 进行中（六序按令推进）。）
最后更新：2026-12-15（✅ **UPG-P1-01 Harness v2 收口**：主链 Plan→Execute→Verify（每产物 pre-image+验证→失败自动重试 1 次/回滚→结构化解释；`context.verification[]` 验收契约决策投票门，红自动重试 ≤2 次后 block 禁假绿）；审批三档分级（read 自动/write 审批/destructive 确认 + 用户规则归因）不改既有 allow/deny；checkpoint 扩展 harnessState，恢复后已完成副作用幂等重放（harness_idempotent_replay）；重启 resume 冷加载组合根 + 跨重启 checkpoint 回填；undici fetch failed cause 识别；只读 `GET /api/ai/agent/task/:taskId/harness` 可观测；Golden Task 集 v2 **6/6** vs 基线 3/6（恢复 2/2=100% vs 1/2；人工干预/任务 0.333 vs 0.833；失败可解释 1/1 vs 0/1；门禁 8/8）；HK-01 **16/16**；closeout PASS；0 新依赖；18 项 WIP 零触碰；无 UI 视觉变更；证据 `acceptance/upgrade-2026-12-14/UPG-P1-01-EVIDENCE.md`；**下一包 UPG-P1-02 上下文与记忆（M）待发令**。G0 永久 maintained · G1 进行中（六序按令推进）。）
最后更新：2026-12-15（🚀 **UPG-P1-01 Harness v2 启动登记**：用户发令「UPG-P1-01 Harness v2  开整，整完」；plan=`docs/product-upgrade-plan-2026-12-14.md` §4 UPG-P1-01；范围=主链 Plan→Execute→Verify/长任务恢复幂等可观测/审批分级/Golden Task 集 v2 vs P0-05 基线对照；证据落 `acceptance/upgrade-2026-12-14/`。G0 永久 maintained · G1 进行中（六序按令推进）。）
最后更新：2026-12-15（✅ **UPG-P0-05 产品主路径收敛 收口**：Golden Path 8 阶段实测 flow allPass **29/29**（隔离数据+确定性脚本网关+9223 离屏；TTFR 4.74s<5min；13 截图+JSON）；主界面五主面映射 + 主面外 4 入口 ownerDecision=pending（未改导航）；UI 挂账 22 条=verified 9（730/732/733/735/736/737/739/754/755）+ superseded 3（743/744/745）+ 明确 deferred 10（697/699/726/734/738/740/741/742/746/747，零代签；证据债 43→32）；Status.tsx 四件套 + 6 主路径组件接入；默认值审计 8 项 pass；closeout PASS；证据 `acceptance/upgrade-2026-12-14/UPG-P0-05-EVIDENCE.md`；**下一包 UPG-P1-01 Harness v2（L）待发令**。G0 永久 maintained · G1 进行中（六序按令推进）。）
最后更新：2026-12-15（🚀 **UPG-P0-05 产品主路径收敛 启动登记**：用户发令「UPG-P0-05 产品主路径收敛待发令 搞定这个」；范围=Golden Path 实测 flow/入口对账/挂账 22 条处置/状态组件统一；证据落 `acceptance/upgrade-2026-12-14/`。G0 永久 maintained · G1 进行中（六序按令推进）。）
最后更新：2026-12-15（✅ **UPG-P0-04 代码减熵 收口**：5 个巨型主文件全部 ≤1,000 行——project-workspace.module.css 7,758→21（+15 partials ≤685）、simple-chat.css 5,572→16（+11 partials ≤668）、tools-executor.js 2,106→966（+4 模块）、SimpleChat.tsx 1,876→915（+7 模块）、loop-orchestrator.js 1,684→963（+5 模块）；`gate:code-size` 台账 74→72、超预算总行 86,917→70,762（-18.6%），全仓总行 322,798→324,333（+0.48% 模块边界/装配，如实并报）；helpers 顶层 **232→60**（172 文件入 24 新域 + 1 并入 remote-execution），isPlainObject 24 份/原子写 7 份收编 `core/packages/std`；工具契约 124 未增未删，新增分层 golden-core 53/domain-pack 69/compat-legacy 2 + pack 归属，删除候选 `generate_methods`/`verify_state` ownerDecision=pending（不代删）；依赖只读评估 60 行（26 同 major/26 大版本/18 包），0 升级；c53 快照随真源重算 68/68，UI-756 纯重构零视觉变化不占台账段（证据债 43 不变）；触发面既有陈旧/环境项（block67 token、block70 bind、R1d npm-cli、P4R bio-pack skip 等）随批修正；18 项未跟踪 WIP 零触碰；0 新依赖；0 删工具。`closeout` **28/28 全绿**（node tests 5,370：5,345 pass/0 fail/25 skip；前端 192 文件/1,285 tests）。证据 `acceptance/upgrade-2026-12-14/UPG-P0-04-EVIDENCE.md`（+TOOL-TRIAGE / DEPS-EVALUATION / AFTER）；下一包 **UPG-P0-05 产品主路径收敛** 待发令。G0 永久 maintained · G1 进行中（六序按令推进）。）
最后更新：2026-12-15（✅ **UPG-P0-03 资产减重 收口**：acceptance 已跟踪 3,425 文件/340.78MiB → **2,690 文件/44.68MiB**（-86.9%；PNG 1,100/304.93MiB→82/6.09MiB + 666 WebP；非图片 -33.3%）；**repo-eligible 48.22MiB/50MiB PASS**；739 项外置冷存（`../Petri-asset-archive/2026-12-15/` + manifest 对账，`--verify` 666/1/739 PASS）、p1 lint 报告 gzip 12.46→2.82MB；README 304,872→37,786B、月滚索引入库、active canonical 18；`.git` 不重写历史，gc 提交前 490.42MiB / 提交后复测 499.42MiB（较基线 +1.2%，未 rewrite；旧 PNG 留史 + 新对象入包），新增 ≤5MiB 大对象门禁 + `gate:asset-weight` 接入 closeout；18 项未跟踪 WIP 零触碰并出清单；UI 台账拆卷登记 follow-up；工作树 raw 55.77MiB 含 7.55MiB gitignored 日志与 3.55MiB 既有 WIP 未动（metrics du 65.84MB 未按 50MB 硬线宣称达成）；0 新依赖。证据 `acceptance/upgrade-2026-12-14/UPG-P0-03-EVIDENCE.md`；下一包 **UPG-P0-04 代码减熵** 待发令。G0 永久 maintained · G1 进行中（六序按令推进）。）
最后更新：2026-12-15（✅ **UPG-P0-02 指令与治理减重 收口**：AGENTS.md + skills 40 文件 / 156,716→**59,770 字符**（-61.9%）/ 红线词 216→101；7 组重复规则唯一 canonical + 规则保全对照表；`scripts/ledger-write.mjs` + `scripts/docs-touch-monitor.mjs` 落地（docs-touch 70.47%，<30% 目标未达转观察）；HK-01 6/6；接续审计补回 CSS §5/§6/页头标准件、委派禁区、用户偏好完整语义、knip 棘轮/auto-sync/dev 栈三面齐等；证据 `acceptance/upgrade-2026-12-14/`；下一包 **UPG-P0-03 资产减重** 待发令；既有未跟踪 WIP 零触碰。G0 永久 maintained · G1 进行中（六序按令推进）。）
最后更新：2026-12-14（✅ **UPG-P0-01 收口**：基线仪表 + 审核小账完成（HK-01 5/5；closeout PASS；证据 `acceptance/upgrade-2026-12-14/`），伴生重锚=eslint suppressions 收缩 + big-file-anchor 1685→1684 + knip 5 个前序 WIP 键留因；串行槽位空，下一包 **UPG-P0-02 指令与治理减重** 待发令；18 项 untracked WIP 零触碰。G0 永久 maintained · G1 进行中（六序按令推进）。）
最后更新：2026-12-14（📋 **产品升级蓝图计划落档**：`docs/product-upgrade-plan-2026-12-14.md`（registry `PRODUCT-UPGRADE-PLAN-2026-12-14`，living-plan active）——三阶段 P0 减重与主线收口→P1 Agent 内核深化→P2 生态与飞轮，含 14 个工作包明细 UPG-P0-01…UPG-P2-04 与验收指标；用户发令「行 按照你的建议列出详细的工作计划，接下来会按照这个计划推进下去」= 计划落档，逐包开工仍需发令。**恢复指针**：main @ f21c38156（落后 origin/main 1 个文档提交，待 P0-01 对齐）；串行槽位空；18 项未跟踪 WIP 零触碰。详目=新计划 §4。G0 永久 maintained · G1 进行中（六序按令推进）。）
最后更新：2026-12-10（✅ **W6-12 销项 + W4-02/06 改字批收口（owner「行/直接搞定」，三次质询三中）**：W6-12 核实已裁（electron-builder.yml 2026-12-08「裁」排除 cuda/vulkan，CPU+whisper.node 保留）；W4-02 AGENTS.md 版本表述指针化（Releases 页现读为准，其余四处已净、handoff 随批刷新（2026-12-14 纠偏：remaining-work-plan 仍为 active living-plan 在库））；W4-06 governance SKILL.md L117 英文旧句按 11-25 口径修正（references 已净）；W4-11 改字面随批完成、结构性收敛（7 组重复）登记独立后续批待单独发令。**教训留档**：stale 清单（roadmap §4 写于 12-07）与落地节奏脱节——裁决前必须逐项现读完成痕迹。**恢复指针**：`main` @ 本批 HEAD；串行 active 包=W11 本机余项（W11-01 后半+W11-03 external-blocked、W11-05 观察）；等 owner=UI-754/755 与 UI-697/699 实机过目、W4-11 结构收敛批发令、SUS/证书等对外项待 owner（v0.0.7 已出包，后续发布另发令）。详目=AUDIT-LOG 头部。G0 永久 maintained · G1 进行中（六序按令推进）。）
最后更新：2026-12-10（👁 **W11-01 观感口令落地 + 四裁决项质询核对（owner「702 694 698 过」）**：UI-702/694/698 三项翻 verified（口令逐字留痕；UI-697/699 未提及维持、UI-754/755 维持）；证据债 46→43 棘轮下调+快照重锚。**质询核对（owner「我记得有些已经搞定了」属实两项）**：W1-04 已实质完成（main 保护已开、必需检查=stability 真实在跑——建议原文 desktop-ci 是 workflow 名非 context 名）、W9-14 已修（2026-12-08 W9 批 availableModels 发现链）；仍待裁决=W6-12（whisper GPU 裁量）+ W4-02/06/11（旧句改字待点头）。**恢复指针**：`main` @ 本批 HEAD；串行 active 包=W11 本机余项（W11-01 后半+W11-03 external-blocked、W11-05 观察）；等 owner=W6-12/W4 批裁决、UI-754/755 与 UI-697/699 实机过目。详目=AUDIT-LOG 头部 + acceptance/w11/LEDGER.md。G0 永久 maintained · G1 进行中（六序按令推进）。）
最后更新：2026-12-10（🏁 **W11-02 全项收口：UI-727 + UI-728 均 verified（owner 三裁决「行」全落地）**：统一 token 环三轮实机（R1 抓真→优化→R2 复验）+ ≥3:1 硬线落地（`--petri-focus-ring` 派生 token，R3 实机亮 3.49/3.83/3.83、暗 3.20/5.81 全点达标）；UI-728 判据②措辞修正（通知不压标题栏，遮罩类浮层盖标题栏=Spotlight 惯例已裁决接受）翻 verified，层级修复票不立、根因悬念留档。**恢复指针**：`main` @ 本批 HEAD；串行 active 包=W11 本机部分余项（W11-01 后半+W11-03 external-blocked 等条件、W11-05 观察）——**W11-02 已清出挂账，等条件的项均 external-blocked，本机可推进项暂空**；下一包候选待 owner 发令（Jev 建议见收尾报告）。9223 已 kill、dev 主栈在跑。详目=AUDIT-LOG 头部 + acceptance/w11/LEDGER.md。G0 永久 maintained · G1 进行中（六序按令推进）。）
最后更新：2026-12-10（✅ **W11-02 偏好预审闭环：UI-727 verified · UI-728 判据②停裁决（owner「按照你的建议推进下去」采纳两推荐候选）**：UI-727 统一 token 环两轮实机（R1 抓真 composer 7 停点+ContextBudgetBar 圆钮 UA 环→十类分组环+补类→R2 亮 8/8 暗 3/3 UA=0）翻 verified；附加实测环对比亮 2.76/暗 2.30（<3:1，候裁决未擅改）。UI-728 判据①③成立、**判据②「弹窗不压标题栏」与现状不符**（命令面板遮罩盖标题栏双实证，根因待专项查证）——一行裁决等 owner（接受现状改措辞即翻 verified / 立层级修复票），维持 in_progress。**恢复指针**：`main` @ 本批 HEAD；串行 active 包=W11 本机部分（W11-01 后半+W11-03 external-blocked、W11-02 判据② pending 裁决、W11-05 观察）；9223 已 kill、dev 主栈在跑。详目=AUDIT-LOG 头部 + acceptance/w11/LEDGER.md 闭环专节。G0 永久 maintained · G1 进行中（六序按令推进）。）
最后更新：2026-12-10（**W11-02 实机基线采证（owner 发令「开始 W11-02 观感预审」）**：UI-727/728 机械腿实机补齐——真键盘 Tab 走查 8/8 停点可见焦点环（环风格现读三种，可见性硬底线全过）、真路径 error toast z=10000 右下完整可见、历史面板层叠正确无倒挂；证据=acceptance/w11/w11-02-*（10 文件，run JSON allPass）。发令偏好标准为未填写占位符+候选标准询问未获应答 → 按纪律不启动预审闭环、不翻 verified、维持 in_progress 零代签；仅余观感腿 pending 标准（重开条件=owner 给任一维度一句标准）。**恢复指针**：`main` @ 本批 HEAD；串行 active 包=W11 本机部分（W11-01 后半+W11-03 external-blocked 等条件、W11-02 观感腿等标准、W11-05 观察）；9223 实例已 kill、dev 主栈保持在跑。详目=AUDIT-LOG 头部 + acceptance/w11/LEDGER.md。既有红=quality:perf / quality:ear（报告级非阻塞，本批零触碰）。G0 永久 maintained · G1 进行中（六序按令推进）。）
最后更新：2026-12-09（**W10 可执行项 7/7 全部收口（owner 发令「开始 W10」）**：W10-03 提示词承诺面=实现面（schema 删不存在通道、服务器残留清、BLOCK-325 零基线转绿，c39d52c14）；W10-04 首跑路径（未配模型前置拦截+直达设置、/projects 入口、UI-755 in_progress，bca80a532）；W10-07/09 小修复批（⌘K 平台单源/占位符中性化/标签对齐、runtime-first-use 平台硬编码删、1ad84cfc7）；W10-08 删死段 64 行 + 抓真修复 BLOCK-172 CP-6 MEMORY.md 指引被误埋回归（898d4eb86）；W10-10 复核零改动（路由壳惯例/BLOCK-156 保底）；W10-11 html 归档 acceptance + model3d 运行时产物出库（净 −1019 行，8caf0a5cd）。**恢复指针**：`main` @ 8caf0a5cd，工作树干净（收口提交后）；AUDIT-LOG 头部含 W10 全批次详目。**串行 active 包：W10 可执行项已收口，方向裁决项 W10-01/02/05/06 停等 owner**（建议已报：出核先立目录边界再拆仓/按已装包+accessMode 裁剪下发/分析口径随 petri-pack-bio 迁/内核 RS 反向依赖随出核解）；W11 验证债未开工，需用户发令。观感 UI-754/755 in_progress 待 owner 实机，零代签。既有红=quality:perf / quality:ear（报告级非阻塞，本批零触磨）。G0 永久 maintained · G1 进行中（六序按令推进）。）
最后更新：2026-12-08（**W8 21 项 + W9 14 项全部处理完毕（owner 连续发令）**：W8 17 落地 + 4 report-only 再推安全切片（只读保留审计 / 依赖过时报告门 / RS 唯一真缺测试 / SSE 事件驱动降频）；W9 12 落地（含 delta rAF 合帧 / prefs 缓存保跨设备同步 / fetch 37 处统一 / vendor 拆包 / storage 封装 / hook 下沉）+ 2 观察维持（W9-12 虚拟化未达重开条件、W9-13 i18n 维持裁决）；W9-07 CSS/水印与 W9-09/10 样式重构尝试后按架构纪律回退（plain CSS 棘轮 / token 契约），冻结基线不动。**恢复指针**：`main` @ e282cf342，工作树干净，CI 全绿（run 48101368015）；AUDIT-LOG 头部含 W8/W9 全部批次详目。**串行 active 包：空**——W10 产品向（11 项，多项需方向裁决）与 W11 验证债均未开工，需用户发令。Jev 单一建议=W10（0.80，2026-12-08 现读）。**接手必读**=`docs/next-phase-w10-handoff-2026-12-08.md` §2 自包含提示词（含七要素 + 红线 + 待裁决清单）。观感 UI-754 in_progress 待 owner 实机，零代签。既有红=quality:perf / quality:ear（报告级非阻塞，S0 基点已红、本批零触碰）。G0 永久 maintained · G1 进行中（六序按令推进）。）
最后更新：2026-12-07（**W3-REM 收口 + W4 台账归位进行中（active，修复总计划 §1 顺序推进）**：全量 Node 30 红文件→0 红（12 带票跳过），closeout 全绿，commit 08eccba26；registry 活跃 canonical 16 条（4 WP 已翻 completed）。当前唯一 active=修复总计划 `docs/repair-roadmap-2026-12-07.md` 的 W4 批次；G0 永久 maintained · G1 进行中。历史快照见下方 2026-11-24 条。）
最后更新：2026-11-24（**BLOCK-511 全景修复包收口（completed）**：S0–S6 六阶段串行独立提交；§2 十二缺陷 11 已修 + 1 遗留（web_fetch pin-IP 按授权登记）；门禁 W5a/code-size/tracked-consistency/棘轮留因/CI 11 门全清；HK-01 逐项红→绿；实机 S4 10/10 + S6 4/4（零 CSP 违规/SSE/排队刷新保留），9223 离屏跑完即 kill。**接手先读**=acceptance/panoramic-remediation-2026-11-24/REMEDIATION.md + S1–S6-EVIDENCE.md；**观感零代签**（UI-723 因 3D 卡未实机保留 in_progress）。**存量红两门**=lint:ledger / EAR（S0 基点已红、本包零触碰基线，不凑绿）。串行槽位空。G0 永久 maintained · G1 进行中（本行为历史快照原文改口径，原文见归档链））

---

# 工作区交接（Workspace Handoff）

## 恢复顺序（接手 Agent 必读）

1. `docs/AUDIT-LOG.md`（处理 🔴/🟢 未决项——当前无未决；🟡 区为延期/待评估不阻塞）
2. `npm run state`（分支 / WIP / active 工作包两层语义）
3. `docs/next-steps-roadmap.md` + 本文档（重点：§当前待办分类清单）
4. `AGENTS.md` 为唯一工程指令；事实优先级：当次命令输出 > Git/源码 > 证据 JSON > canonical 文档

## 当前事实快照（2026-11-18 现读 · 五步串行全收口 + 治理机械档）

> 本节是交接快照，不是第二真相源；终态以 Git / registry / evidence 原档为准。历史快照原文已搬移 `docs/archive/checkpoints/project-workspace-handoff-through-2026-11-18.md`（链 34 条 + 旧快照段）。

- `main` @ 本批 HEAD（见下方提交）；串行 active 工作包=修复总计划 W4（2026-12-07 W3-REM 收口后接续；BLOCK-476 / C-53 P7 亦已收口；P0 465 / P1 465 / P2 471 / P3 472 / P4 473 / P5 474 / P6 475 / P7 476 全 completed，C-53 UI-DESIGN-QUALITY 八阶段全收口）；C-47 已归因（reproduced_and_attributed，根因=2s 轮询覆盖续拉页），修复票候选方向 A/B 待用户显式发令、票保持 open；下游 Polyfork S7 只读收集待发令。G0 永久 maintained · G1 进行中（本行为历史快照原文改口径，原文见归档链）
- **S1–S5 五步串行全部收口**（2026-11-18）：BLOCK-465（C-53 P0/P1 设计基线+上下文包）→466（W11 P3 流式首切片）→467（3D P4 对账+Gym 编排）→468（基础设施清偿）→469（img2threejs 借形封装）。每步 HK-01 红绿 + 六件套回写 + 定向 closeout PASS；证据落各自 acceptance/。
- **自动化机制落地**：方案 A——`petri-project-governance/references/NEXT-PHASE-PROMPT-HANDOFF.md`（阶段收口自动落档下一阶段提示词纪律，自动落档草案/不自动发令）；下一阶段提示词=`docs/next-phase-e2e-prompt-2026-11-18-b2.md`（C-53 P2–P7 + Polyfork 只读收集，§2 自包含正文）。
- **下游待发令**：C-53-P2（Jev 现读 confidence 0.58~0.95，advice-only，需用户发令）；Polyfork 授权结论；post-h9 D5 原件处置。观感 pending_human_eye 零代签：UI-706/707/709/710 + E 类人眼 22 条 + C-53 P7 人眼收口。
- **既有红（归属清晰，非债务）**：`quality:perf` packaged_start 边界抖动（G0 噪声，closeout SKIPPED 不算 PASS，不重打基线）；`test-affected.test.mjs:90` block464 evidence gap（测试面存量）；`g0-start-audit` G0-START-09 正则文本已不在本文件（历史残留，非本批破坏）。
- 环境：Node 24（fnm）；9223 离屏实例纪律（跑完即 kill、禁 PETRI_TEST_ONSCREEN）；Jev cloud 已修（`--supply=cloud` 直接可用，四脚本带 NODE_USE_ENV_PROXY=1）；无窗栈 `PETRI_DB_PATH`/`PETRI_LOCAL_DATA_DIR` 指向 `.petri-dev-user-data/data` + :3001 后端 + vite :3000。
- **已收敛**：handoff 头部链经 `npm run handoff:compact` 只保留最近 1 条，历史 34 条原文搬移归档（幂等）；`npm run audit:compact` 同构管理 AUDIT-LOG。

## 当前待办分类清单（2026-11-15 读数 · 2026-11-16 交接落册）

> 事实来源：`acceptance/m-blueprint-2026-11-11/m7/gap-ledger.json` + `m4/m5a` 原档 + AUDIT-LOG 🟡 区当次核对。本节是交接快照，不是第二真相源：各项终态以各自 evidence 原档为准；清偿时在对应工作包收口并增量更新本节。

### 一、等外部条件（0 项）

> **2026-11-16 用户裁决销号**：P6 pressure 腿重采（原 BLOCK-448/449 唯一 external 原册，依赖 `r-enrichment` 生信 capability bundle）经用户显式裁决「生信层面的垂直领域不是当下的需求，清理掉」→ **从活跃待办销号**，不再作为解锁动作追踪。
> - **销号依据 = 用户裁决，不是 bundle 恢复**。`r-enrichment` bundle HTTP 404 是历史事实（probe 2026-11-15T07:37Z / 2026-11-16T08:12Z 均 404，`NoSuchBucket` / `x-oss-ec=0015-00000101`），原样保留、不改写。
> - `docs/block-448-p6-recovery-driver-syntax-plan.md` §7.3 的原补腿条件（bundle 恢复 → `npm run g0:result-studio:p6:update` → `closeout:full` 三连）作为历史证据原样保留，**不冒充已执行、不冒充 P6 通过**。
> - 下游影响：P6 pressure 腿不再纳入当前验收范围；P6 恢复腿（BLOCK-448 active-crash PASS + BLOCK-449 崩溃注入 31/31）与 Result Studio 状态（implemented_unverified / experimental、RS-P7 deferred）均不变。

附注：dev 库本体 4 组 seq 碰撞行将在下次后端启动时由 BLOCK-450 重排逻辑自愈（副本已验证），无需人工动作。

### 二、等用户裁决（U 类，Agent 不可代答）——**2026-11-16 已全部裁决销号（0 项待裁决）**

> **用户裁决**：「U 类 7 项 都行 按你的建议自主搞完 尽可能不要我参与进来」→ 逐项采纳推荐，7 项推荐均为"维持现状"，故全部**维持现状、无需另立切片、销号**。销号≠实现完成：零产品代码/配置/默认语义改动，gap-ledger 与 plan 证据原档历史终态原样保留不改写。逐项裁决表与重开条件见 `docs/u-e-decision-materials-reconciliation-2026-11-16.md` §9。

| 项 | 来源 | 裁决 |
| --- | --- | --- |
| ~~U-04 档位收敛（IDE `accessMode` / `tools_only` 强制）~~ | gap-ledger M-43 | 采纳 B1 维持现状 → 销号 |
| ~~TypeScript 双版本决策（`^5.9.3` vs `^5.5.4`）~~ | M-65 | 采纳 D1 保持 → 销号 |
| ~~npm workspaces 迁移评估~~ | M-66 | 采纳 A1 维持两独立包 → 销号 |
| ~~test:changed 长耗时拆片范围~~ | M-59 | 采纳 A1 维持定向优先 → 销号 |
| ~~evals 接入 closeout~~ | M-58 | 采纳 A1 不接阻塞链 → 销号 |
| ~~MCP 白名单默认~~ | m5a 原档 | 采纳 A1 维持仅显式 env → 销号 |
| ~~竞争力纲 CP-16/17/18 注记冲突对账~~ | BLOCK-449 S0 | 采纳 A1 只登记不改原档 → 销号 |

### 三、可执行候选（有实现路径，需用户发令）

> **候选层级校正（2026-11-16 接手并集）**：`npm run state` 报的 3 项「排队候选」（POST-H9 优化蓝图 / 竞争力纲 / QODER 吸收）——其中后两者 `status: planned`，是**规划大纲**不是可立即开工的单项；QODER §6.5 串行队列已清零、竞争力纲 CP-1~22 全闭环，二者需用户显式裁决另立子包，不构成「可执行候选」。本节唯一可执行候选 = M-55。

| ~~M-55 SSE 真实端点行为测试腿 + 挂 impact-map rule~~ | **2026-11-16 已由 BLOCK-451 收口 completed**（解锁=:3001 无头栈可起；7 契约测试 HK-01 红绿 + 真实回放证据 allPass + impact-map 单一归属；证据=acceptance/block-451/）。本节已无可执行候选，串行槽位空闲。 |

> **执行队列③已完成（2026-11-16，交接流程动作非工作包）**：U 类 7 项 + E 类人眼的决策材料/测试路线逐项核对与补齐，落 `docs/u-e-decision-materials-reconciliation-2026-11-16.md`（registry `U-E-RECON-2026-11-16`）。结论=2 项已有合格材料（U-04→post-h9-k1 决策 B、TS 双版本→post-h9-k4，指针引用不重造）+ 5 项补六段一页决策材料（workspaces / test:changed 拆片 / evals closeout / MCP 白名单默认 / CP 冲突对账）+ E 类 canonical 路线核对（签字槽全空、无材料缺口）。**全批终态不变**：U 类 `pending_user_ruling`、E 类 `pending_human_eye`，Agent 不代答、不替签、不改默认语义、零产品代码改动。batch 收口后交接执行队列①~④全部走完。

### 四、等人眼签字（E 类，不代答）——**2026-11-16 交接 22 条已核销（0 待过）**

> 核对结论（`docs/e-class-human-eye-guide-2026-11-16.md`）：22 条中 11 条前序已 verified、2 条 cancelled、6 条无实机面/等环境（保持 in_progress 非债）、**3 条本次终态化**——UI-200 用户本人确认 verified；UI-695/331 用户授权按 BLOCK-349 口径自动化 flow 8/8 verified。Agent 未代签，UI-200 结论出自用户本人。
- UI 设计专项签字槽（BLOCK-415~423）：路线材料在册（`docs/post-s7-h7-human-eye-route.md`、`docs/ui-design-human-eye-route.md`）；本交接未对其余签字槽代签。
- M-42 / M-44（M6 期自动人眼路线 + 对比度观感确认）：保持 `pending_human_eye`（不在本次 22 条内核销，属设计专项签字槽）。

### 五、已裁决延期/挂起（条件触发，非欠账）

**P6 pressure 腿重采（2026-11-16 用户裁决「生信垂直领域非当下需求，清理掉」→ 活跃待办销号；历史 external 404 事实与 BLOCK-448 §7.3 原补腿条件原样保留，不冒充通过；重开条件=用户重新裁决需求 + bundle 恢复）** · Windows 代码签名（待证书）· i18n 抽离（待国际化决策）· C-34 Claude 缓存断点（待 G1+ 预算）· CP-19 数据桥 WS 化（宜整段设计）· **G0 `macos-arm64: qualified` 视觉证据唯一性问题**（2026-07-27 裁决暂不发布故挂起；**重开条件=任何对外发布前必须先处理**）· G0-RS-P7 重资格（G1+）。

### 六、G1+ 出籍（阶段禁区，不算待办）

Provider 矩阵 / 公证签名 / GA / packaged 三轴对齐 / 远程发布 / `qualificationEligible` —— G0 永久 maintained · G1 进行中。

### 七、已过时注记（后续进展覆盖，随 audit:compact 自然归档）

M-14（lint errors 属在制 WIP——BLOCK-449 T1 已清账，warnings 2445 基线守住）；M-46 干净树三连部分（BLOCK-449 达成，P6 残腿归第一节）。

### 八、零触碰区与按纪律未跑（非债务）

- 12 项 untracked（第一节快照所列）——处置权在用户。
- `npm run check` / `npm run test:all:workspace` / `test:all:sharded`——按定向优先纪律留发布前 / CI，不是缺口。
