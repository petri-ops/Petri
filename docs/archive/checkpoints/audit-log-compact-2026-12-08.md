# AUDIT-LOG 自动精简归档 · 2026-12-08（audit-log-compact.mjs）

> 来源声明：本档由 scripts/audit-log-compact.mjs 自动剪切生成（用户裁决「AUDIT-LOG 的规范和精简
> 应该是自动化的过程，仅保留必要的内容」）。内容=「最近处理记录」表窗口外淘汰行原文（搬移不改写）。
> canonical 状态以 roadmap/plan/DOC-REGISTRY 为准，本档仅作广播历史追溯。

| 🏁 **UI-752 收口（settings-redesign 生产构建整文件丢失根修）**：根因=零局部类 CSS module 被 vite8/rolldown 生产摇树；修=转纯 CSS+导入迁移+棘轮白名单留因；HK-01 4 红→4 绿、W2 存量 10/10、产物 aria-label 0→92；装包已同步。证据=acceptance/ui-752/。 | 2026-12-05 | UI-752 / COMPLETED |

<!-- audit-log-compact.mjs 追加 @ 2026-12-08T02:24:48.369Z -->
| 🏁 **UI-753 收口（设置页「关于」分区）**：版本检查与升级入口从维护区折叠条迁出，升为 core 独立分区（品牌字标+版本号+UpdateChecker）；版本号 vite define 注入零 updater 触碰；搜索索引第三真源补 about；HK-01 6 红→7 绿、实机验收 PASS；装包已同步重启。证据=acceptance/ui-753/。 | 2026-12-05 | UI-753 / COMPLETED |

<!-- audit-log-compact.mjs 追加 @ 2026-12-08T02:50:19.086Z -->
| 🏁 **W3-REM 收口（30 红文件逐文件清偿）**：实跑真值 30 红→0 红（186 pass/12 带票 env 跳过）；产品根修 5（worktree gitKnown、security-boundaries 路径中性、generate 描述去 provider 名、verify-clean npm.cmd shell、audit-compact 日期形态识别）+ 测试契约重锚 20；test:changed 797/797、closeout 全绿、post-h9 187 项 PASS。证据=本提交 diff+门禁输出。 | 2026-12-07 | W3-REM / COMPLETED |

<!-- audit-log-compact.mjs 追加 @ 2026-12-08T03:30:51.665Z -->
| 🏁 **W4-03/W4-04 收口（registry 登记滞后清偿）**：4 个代码已落地的 active 包翻 completed（BLOCK-520/BLOCK-521/BLOCK-522/HARNESS-INVISIBLE-ISSUES-OPTIMIZATION；BLOCK-522 此前已在台账多笔登记，其余 3 包以本行为补登记）；45 条陈旧 active 翻 reference（有日期一次性面不再 archived，保留原路径）；A-会话级外部监督器（L2）核清=代码已落地（server-main 装进程钩子+对账器观测回调+health supervisorSnapshot，harness-a5 ⑩ 契约 10/10 绿），控制动作边界 U canonical 仍 pending_user_ruling（观测不动作，BLOCK-520 P0/P2 治理）。活跃 canonical 16 条保留（3 living-plan+6 治理常设+5 活页台账+vision+本计划）。 | 2026-12-07 | W4 / COMPLETED |

<!-- audit-log-compact.mjs 追加 @ 2026-12-08T06:45:31.404Z -->
| 🏁 **W4 台账归位批次收口**：registry 4 WP 翻 completed+45 条翻 reference（活跃 canonical 61→16）；AGENTS.md 九处事实矛盾改字（RS 退役/版本口径/pages 现读/分支句等）；handoff 槽位句现读；remaining-work-plan 基线刷新；登记滞后机械门落地（living-plan lastVerifiedAt 30 天窗）；governance skill 口径 6 处换新；签名政策页改「申请中」；next:suggest 补 decision_log 记账（实测 id=744）；ECS 残留核清（脚本已净、历史记录保留）。docs:check PASS / closeout 全绿。 | 2026-12-07 | W4 / COMPLETED |

<!-- audit-log-compact.mjs 追加 @ 2026-12-08T10:56:30.786Z -->
| 🏁 **W5 包 b 收官四项收口（W5-10/12/15/17）——W5 整包完成**：health 三面探针+主进程真就绪判据；关停排水端点+supervisor 排水优先+后台进程 pid 落盘（孤儿可 stop）；崩溃标记按实例分文件+第二连接策略单源+synchronous 显式；minidump 清理+render-process-gone 留痕。test:changed 1198/1198、closeout 全绿。 | 2026-12-07 | W5-PB2 / COMPLETED |
| 🏁 **W5 包 b 首批七项收口（W5-09/11/13/14/16/18/19）**：主进程异常兜底（fatal 落盘+对话框+退出）；崩溃循环熔断（120s/5 次+快照可观测）；IPC trace LRU（137MB 缺陷根治）；运行时 DDL 分级（ddlStep 只吞重复列）；打包态 DB 回退报错；loop-orchestrator 静默 catch 计数留痕；petri.db 自动备份（boot+每日 7 份）。连带修复 stdout 契约污染/三处锚点/capability-map 时间链。test:changed 1504/1504、closeout 全绿。 | 2026-12-07 | W5-PB1 / COMPLETED |
| 🏁 **W3-10 + W4-17 收口**：分批跑器（200/批、Windows 实跑 5 批 929 文件全绿、失败批文件级归属）；A1 扩面一批（conversations DDL 注释化+agent-fallback 用户路径留痕，棘轮 359→342）；scripts lint 537→527。W3 整批归零。 | 2026-12-07 | W3-10-W4-17 / COMPLETED |
| 🏁 **W5 第二批收口（W5-05/06/07/08）**：迁移运行器加固（checksum/补跑/降级检测/迁移前备份/主进程阻断+对话框，契约 5/5）；退出码分档（77 仅端口占用）；致命异常同步落盘（真进程回归 1/1）；终态通知后置+scheduleAgentTaskRetry 死入口移除。test:changed 1606/1606、closeout 全绿。 | 2026-12-07 | W5-B / COMPLETED |

<!-- audit-log-compact.mjs 追加 @ 2026-12-08T11:08:06.612Z -->
| 🏁 **W5-17 两缺口+实机欠账清偿**：安全模式（后端未就绪不再 quit，SAFE_MODE=1+URL 参数+对话框如实告知）；崩溃横幅依赖核清（IPC 数据源，安全模式闭环可达性）；实机集成 2/2（打包态触发抛错、真后端排水 exit 0+WAL 收敛+health 真载荷）；连带抓真 drainFn 缺 token 头并修复。 | 2026-12-08 | W5-PB3 / COMPLETED |

<!-- audit-log-compact.mjs 追加 @ 2026-12-08T12:14:14.087Z -->
| 🏁 **W6 包 a 收口（W6-01~06）**：依赖树分叉根治（嵌套树合并+semver 门）；lock integrity 门入 closeout（713 条全量 npmjs+integrity）；registry 统一 npmjs；npm audit fix 15→4；依赖卫生（ts/notarize 迁 devDeps、asar 补 devDeps、puppeteer 守卫、tiktoken 口径修正）；asarUnpack 显式声明。test:changed 671/671、closeout 全绿。 | 2026-12-08 | W6-A / COMPLETED |

<!-- audit-log-compact.mjs 追加 @ 2026-12-08T13:14:25.962Z -->
| 🏁 **W6 包 b 打包正确性收口（W6-07~11）**：asar unpack 扩到 *.dll/*.so/*.dylib/*.exe（7 个原生 DLL packed 缺陷根治）+重打前清 unpacked 残留；打包过滤器补 *.db；完整性门加入口解析断言；架构映射 x64/ia32 对调修正（v0.0.5 录成 ia32 实案）；py-server 遗留收窄。test:changed 376/376、closeout 全绿。 | 2026-12-08 | W6-B / COMPLETED |

<!-- audit-log-compact.mjs 追加 @ 2026-12-08T14:08:13.253Z -->
| 🏁 **W6 包 c 发布链收口（W6-13~24）——W6 整包完成**：发布 workflow 从 tag 构建+CI 绿前置门；更新器 downloadedPath 保持；download 三失败用例 7/7；清单同源断言门；更新检查开关+并发互斥；版本号单源（vite 读根 pkg+parity）；OSS 发布链删；ABI 注释修正。test:changed 215/215、closeout 全绿。 | 2026-12-08 | W6-C / COMPLETED |

<!-- audit-log-compact.mjs 追加 @ 2026-12-08T15:07:10.452Z -->
| 🏁 **W6-12 裁剪 + W6-23 来源钉死 + W6-15 版本 bump**：whisper GPU 142MB 裁剪（electron-builder files 排除）；更新链打包态来源钉死（PETRI_UPDATE_PACKAGED=1 拒 feed 覆盖）；版本 0.0.5→0.0.6 三源同步+测试锚随迁。W6-25 证书大后期。 | 2026-12-08 | W6-FINAL / COMPLETED |

<!-- audit-log-compact.mjs 追加 @ 2026-12-08T15:51:26.434Z -->
| 🏁 **W7 S 批 5 项收口（W7-04/05/06/07/12）**：W7-04 render outputPath 越界根修（validate 阶段 fail-closed，抓真 handoff 所述「未提交」实为已提交但原修复有 execFileSync 缺陷）+ symlink 逃逸回归；W7-05 决策 apiKey 明文→credential-store 密文（存量/env 迁移擦原文、清覆盖保留 provider）；W7-06 脱敏扩面（驼峰键/PEM/JWT/URL 口令，ackToken 不误伤）；W7-07 ASR 哈希回填实测基线+空/不符解包前拒绝；W7-12 Windows 0600 不生效写入诚实文档。closeout 22 门全绿；M/L 四项未开、tag 未 push。 | 2026-12-08 | W7-S / COMPLETED |
