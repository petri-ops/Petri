# Petri 修复与优化总计划（2026-12-07）

> 入库：2026-12-07 用户裁决「开整 不用问我都是行」（裁决⑤）——本文档入库为 `docs/repair-roadmap-2026-12-07.md`（registry `REPAIR-ROADMAP-2026-12-07`，kind=roadmap，truthDomain=repair-queue；**status=completed（2026-12-17 `BLUEPRINT-CLEANUP-2026-12-17` 归位：W1–W11 全部收口，含 W10-01/02/05/06 于 2026-12-09 收口；§1「等什么」列为历史登记）**）；仓库内以该路径为准。审查报告同批入库为 `docs/petri-project-review-2026-12-06.md`（reference）。批次执行序以本文档 §1 为准；G1 六序与 B/C 类裁决仍以 `remaining-work-plan` 为准。

## 0. 这份计划是什么

- 来源：2026-12-06 全项目只读审查报告（十个角度 + 深挖轮 8.0–8.11），加上执行 MAIN-GREEN-FIRST-AID 时新发现的问题，加上仓库里在册的剩余项（`remaining-work-plan`、BLOCK-520/521/522、harness 隐形体验队列）。
- 范围：报告里的每一条发现都在下面有一个落点——已清偿的列在第 2 节对账，其余的列进 W1–W11。只登记为「事实」「核实无问题」的条目不立项，列在第 6 节。
- 性质：建议（advice）。每个批次开工都要你发令；标「待裁决」的项要先你一句话。单工作包串行不变。
- 标记：【修复】是缺陷；【优化】是不坏但值得改；【治理】是文档与台账；【验证】是缺实测。「未实测」沿用报告口径，表示结论来自读代码。
- 阶段口径：G0 永久 maintained · G1 进行中（六序按令推进）。

## 1. 总览与顺序

| 批次 | 内容 | 体量 | 等什么 |
|---|---|---|---|
| W1 | CI-GUARD：补齐拦截面 | S–M | **进行中（2026-12-07 发令执行）**；必需状态检查随包执行 |
| W2 | SEC-HOTFIX：三处安全速修 | S | 你发令 |
| W3 | NODE-DEBT：测试套件清红 | M | 你发令 |
| W4 | 台账归位 | M，基本是文档 | 你发令；AGENTS.md 与 skill 的改字要你点头 |
| W5 | 数据与任务安全 | M，2 个包 | 你发令 |
| W6 | 出厂包与发布 | M–L，3 个包 | 你发令；发版另发令 |
| W7 | 安全加固 | M | 你发令 |
| W8 | 结构与一致性 | L，多个包 | 你发令 |
| W9 | 前端体验与性能 | M | 你发令；1 项待裁决 |
| W10 | 产品向 | L | 方向裁决 |
| W11 | 验证债 | S × 若干 | 你发令或人眼 |
| G1 | 六序余项 | — | 等你定渠道、证书、排期 |

为什么是这个顺序：

1. W1 先做。main 刚转绿，但 CI 只跑 13 个 Node 测试文件，两个前端测试步骤是空转，main 也没有必需状态检查。后面每一批的改动，现在 CI 大半看不见。
2. W2 紧跟。四个 `generate.*` 工具的逐工具审批是静默失效的，改动很小，不值得排在清噪后面。
3. W3 在 W5 之前。测试套件里约 150 个红文件分不清真假，先把噪声清掉，W5 的修复才有可信的回归面；清完后 Windows 上 `npm run closeout` 才能全绿。
4. W5 在 W6 之前。W6 产出的包不该带着「登记表可能被整份覆盖」「审批会挂起」这类缺陷出厂。
5. W6 做完再谈发 v0.0.6：线上 v0.0.5 的 Windows 包缺 UI-752 的修复，同版本重打又触达不了用户。
6. W7–W10 之间没有硬依赖，按风险排：安全面、结构、体验、产品方向。W10 每一项都要先过方向裁决。

## 2. 已清偿（MAIN-GREEN-FIRST-AID，main `8778dc306`）

对账用，不再排期。

- W0-01 `quality:types` 红：`SettingsSectionId` 漏 `about`。
- W0-02 `gate:code-size` 指纹漂移：UI-753 的 +3 行补留因。
- W0-03 `gate:tracked-consistency` 红：影响图两条规则指向已删的 `settings-redesign.module.css`。
- W0-04 `quality:knip:check` 红：两个更新器模块的测试专用导出。
- W0-05 `gate:silent-catch` 红：`backend-proc-manager.js` 的空 catch。
- W0-06 换行漂移 2 个文件。
- W0-07 前端 17 红：EditorialRhythm、token 契约、V1U 路径、speech 导航、ModelSelectorControls、EndpointMainTable。
- W0-08 三条 token 棘轮红。
- W0-09 含证据目录的提交 `test:changed` exit 2：补登记 4 个证据目录，枚举测试补严。
- W0-10 Node 契约 3 条：settings-sidebar-resize、分区冻结清单、更新入口位置。
- W0-11 main 上的 `desktop-ci` 连续 3 次失败。
- W0-12 本包执行中自查并修掉的：feed 测试带入的 4 条 lint warning。

## 3. 批次明细

### W1 CI-GUARD（S–M）

目标：让「CI 绿」重新成为提交门槛，并让红门有人处置。

- W1-01【修复】CI 的两个前端测试步骤是 `vitest run --changed`，输出 No test files found，从未执行。改为直接指定文件，或并入前端全量。验收：CI 日志里能看到这两个文件的用例数。
- W1-02【修复】CI 测试覆盖约 1%（13 个 Node 文件 + 2 个前端文件，全量 940 + 443）。把 `test-affected` 的全量枚举用例和影响计划内的测试接进 CI。
- W1-03【修复】门禁清单两处不一致：closeout 有而 CI 没有的 9 项（hygiene、`test:changed`、`gate:user-assets`、`gate:version-parity`、`gate:silent-catch`、`quality:frontend-deps`、`quality:ts-syntax`、`quality:lint:ledger`、`gate:post-h9-contracts`），CI 有而 closeout 没有的 4 项（harness 清单与 phase6、13 个 Node 文件、前端 `tsc --noEmit`、`build:spa`）。收敛成一份清单两处共用。哪些先加进 CI 取决于 W3 清红的进度。附带一点：CI 只有 macOS 一条腿，Windows 专属的问题只能靠本机 closeout 发现，是否加 Windows 腿随 W1-02 一起定。
- W1-04【修复·待裁决】main 没有必需状态检查，此前三次失败运行都落在了 main 上。建议：只把 `desktop-ci` 设为必需检查。备选是 pre-push 钩子跑秒级门。
- W1-05【优化】影响图按文件名而不是目录前缀映射邻域测试，改源码时常漏跑邻域用例（UI-753 的三条红都是这样漏的）；覆盖基线里还有 114 个测试文件没被任何规则引用。改为按目录前缀映射，基线逐批清零。
- W1-06【修复】三个报告级红门长期无人处置：
  - W1-06a `quality:surface` 把 `generate.*` 报成无契约、无 handler，根因是 W2-01 的名字错配；修完复核基线。
  - W1-06b `quality:ear` 38%，低于 manifest 的 42.5%，报 20 处引用丢失但文件在 git 里存在。先核是检查器的路径解析问题还是真丢失。
  - W1-06c `quality:perf` 基线绑定另一台机器（darwin-arm64、8 核、v24.16.0），换机器必然失效。基线按主机分档，或只在采集机执行。
  - 三者都要指定处置人，report-only 的红不能一直挂着。
- W1-07【修复】四个决策建议器的 npm 脚本在 Windows 上不可用（`npm run` 走 cmd.exe，不认 POSIX 的环境变量前缀）。在脚本内设置环境变量，不引入新依赖。
- W1-08【优化】lint warnings 的 scripts 域基线可以从 537 下调到 532（main 上已有的下降）。

### W2 SEC-HOTFIX（S）

- W2-01【修复】四个 `generate.*` 工具的逐工具审批静默失效：设置页按 provider 投影名落盘（`generate_image`），执行侧按规范名查（`generate.image`），查不到就回落 `allow`。实测 `modeFor('generate.image', {tools: {generate_image: 'deny'}})` 返回 `allow`。两侧统一用规范名。验收：HK-01 用例断言 deny 生效；`quality:surface` 的 8 条 P1 同时消失。
- W2-02【修复】打开反馈列表会向 `http://ip-api.com` 发明文请求。改 HTTPS 并加开关。
- W2-03【修复】默认预设自相矛盾：id 是 `deepseek-chat`，model 是 `deepseek-flash`。
- W2-04【修复】whisper 模型的 SHA-256 字面量只有 40 位，下载后必然判 mismatch。回填真实哈希，并 fail-closed。

### W3 NODE-DEBT（M）

目标：测试套件能分辨真红。基线是 12-06 的 157 个红文件，本包修掉 4 个，其余约 150 个未全量重测。

- W3-01【修复】Windows 专属假红约 60 个文件：46 个是 `new URL(...).pathname` 拼出 `D:\D:\…`，另有临时目录清理 EPERM、POSIX 权限位（`0o600` 实测 666）、路径分隔符比对。统一 `fileURLToPath`，路径比对归一，权限位用例在 Windows 上显式跳过并写明原因。顺带处理在册的环境项：`bash`→WSL launcher、`tar`→bsdtar 导致的整类误红。
- W3-02【修复】台账、基线、契约漂移约 48 个文件：c52/c53 设计上下文快照未重算（8 个文件）；`useGuardAck` 行数锚（264 行，上限 220）；UI-732 段首缺状态词；证据债棘轮 27 > 15。快照重算，锚点重打并留因，UI-732 补状态词。
- W3-03【修复】Result Studio 退役后的陈旧测试约 23 个（`g0-rs-p5`、`g0-rs-p6` ×4、`p4r` ×3、`p6` ×3 等），仍引用已删的源文件。删除或重锚到「artifact 内核」定位。含 BLOCK-522 W6 余项「P6 源绑定重打」（当前 5 条红）。
- W3-04【修复】14 个测试文件因 `no such table: projects` 失败：独立 MCP stdio 在未迁移的库上启动即崩。测试统一走 `bootstrap-db` 自举。根治在 W8-01。含 BLOCK-522 W6 余项「block511 DB 自举族」。
- W3-05【修复】`gate:post-h9-contracts` 的 5 条红：K-27 两处（名单用 `/`、实测 `\`）、K6、K-32 历史证据不回填、L0-1 解除负测、ai-usage-helper 的 EPERM。
- W3-06【修复】其余存量契约 8 个文件：`capability-bundles` 摘要不等、`pack-registry` 运行时依赖清单、`ui-design-entries`（`/overview` 等未登记）、`ui-design-program`、`platform-branch-freeze` 名单、`post-s7-h9` 行数锚。
- W3-07【治理】实机 sidecar 3 个文件（`block63-sidecar-*` 等）需要真机环境。标环境跳过并留票号。
- W3-08【治理】未实现功能的「先红」测试留在 main（`block519-stage2-composer-mic`、`block519-stage2-whisper`）。加跳过并留票号，或移回工作包分支；并立规矩。含 BLOCK-522 W6 余项「OB-004 沙箱环境红定性」。
- W3-09【治理】待定约 5 个文件，逐个定性。
- W3-10【修复】测试运行器：Node 24 单命令跑多文件时用例平铺，没有文件级归属；全量入口把 934 个文件拼成约 5.8 万字符的命令行，在 Windows 上超过 32K 上限（未实跑验证）。改为分批跑器并保留文件级归属，在 Windows 上实跑一次。
- W3-11【治理】87 处跳过标记，分类为环境跳过和待办跳过。
- W3-12【治理】`McpAppCard.test.tsx` 全量跑时红、隔离跑绿。定性为并发串扰并修掉。
- W3-13【修复】EAR 资产化追平与 manifest 台账修正（W1-06b 核实结论的承接）：①`acceptance/block-351/assetized-manifest.json` 有 100/1323 条目引用从未入库的 gitignored 本地产物（block-348 workspace `out/` 30、r2 系列等——采集机脏树产物），任何全新检出必报「entry 漂移」；②EAR 38%（1274/3351）< manifest 记录 42.5%，缺口=11-21 后新增约 240 个证据文件未资产化。修正=manifest 只收编已跟踪文件并重算记录值（棘轮语义重锚、留因），再把新证据目录按工作包惯例逐个资产化，恢复 ≥40%。连带：perf 基线（test/perf-baseline.json，darwin-arm64 采集）的热路径 sha 已过期，契约测试 `block350-perf-gate.test.mjs` 的新鲜度断言因此在 HEAD 即红——需在采集机重采基线（Windows 上 gate 已按主机分档，只报这一条真实漂移）。

验收：Windows 与 macOS 上 `npm run closeout` 全绿；Node 全量 0 红，或只剩带票号的显式跳过。

> **W3-10（2026-12-07 本批收口）**：`test-all-shards.mjs` 分批跑器落地——929 文件按 200/批（实测最长批命令 12,928 字符 < 32K 上限；单命令 58,067 字符超限即 `--all` 挂因），`--all` 每批经 task:run 有界执行、失败批逐文件重跑定位归属（文件级结果进汇总 JSON）；`--shard=` 前台分批顺序跑。**Windows 实跑验证 PASS**：node-core 5 批 929 文件全绿（941+ tests/0 fail）。
>
> **W4-17（2026-12-07 本批收口）**：A1 静默吞错扩面一批——`helpers/conversations.js` 13 处 DDL 容错 catch 分级注释化（重复列幂等/回填幂等/幂等建表）+ `helpers/agent-fallback.js` 4 处用户路径留痕（备用 profile 解析失败 warn/降级通知失败 warn/并发限制终态落库失败 error 留痕交对账器）。棘轮 359→342。
>
> **W4-14 执行配方（移交下会话整批执行）**：docs:reconcile 只读报告 136 条候选（completed WP plan，refs=1~4）无 --apply 自动化。单件配方=①`git mv docs/<plan>.md docs/archive/checkpoints/`②registry：status→archived + 删 truthDomain（TRUTH_DOMAIN_RETAINED_ON_RETIRED 规则）③frontmatter status 同步④`npm run docs:check` 循环验证（archived-path/truth-domain/entrypoint 链三规则）⑤README/索引入向链接修复（历史台账行搬移不改写）。建议按 refs 升序分 5~6 批执行，每批独立提交+全门禁。

> **W3-REM 进度（2026-12-07 本波收口）**：逐文件跑器实跑 925 文件真值 **30 红**（非交接口径 25），本波全部清偿——复跑 186 pass / 12 带票诚实跳过（跨仓 sibling 4、win32 结构性不可达 3、平台自适应 2、他机读数 1、shell 语义 2）/ 0 fail；`test:changed` 797/797 绿、`closeout` 门禁全绿、`gate:post-h9-contracts` 187 项 PASS（W3-05 随 K-24 锚更新全链清偿）。产品根修 5 件（worktree `gitKnown` 契约、security-boundaries 路径比对平台中性、generate 描述去 provider 名、verify-clean npm.cmd shell 根修、audit-compact 数据行日期形态识别）；其余为测试契约重锚（逐文件读源定性，重锚留因见各文件注记）。W3-10 的 52K 命令行超限实跑复现并证实（`test:all:shards --all` 即此因挂），分批跑器修复仍未落——是 W3 剩余项。

### W4 台账归位（M，基本是文档）

- W4-01【修复】`AUDIT-LOG` 自稳脚本只认 5 种状态符号，表里实际用了十余种；待处理表 72 行里 41 行已写完成却清不掉。把实际符号纳入正则，或收口符号表。
- W4-02【修复·**已收口（2026-12-10 owner「确认 按照你的建议直接搞定」）**】入口文件与现状矛盾：`AGENTS.md` 六处——现读仅版本表述两处仍 stale（`当前 v0.0.5` 硬编码、`v0.0.1-rc.7` 阶段表述），已指针化修正（版本号以 Releases 页现读为准）；其余四处（RS 维护中/pages 列表/单 active/分支名）已被 2026-11-25 口径对齐及后续批次顺带修净；`project-workspace-handoff.md` 两处已随每批头部刷新消除；`remaining-work-plan` 仍为 active living-plan（`docs/remaining-work-plan-2026-11-23.md` 在库且 registry active——2026-12-14 纠偏原句「已不存在」）。入口只写指针，事实回 canonical。
- W4-03【治理】registry 里 4 个 active 包（BLOCK-520、BLOCK-521、BLOCK-522、harness 隐形体验队列）代码都已落地，其中 3 个在 `AUDIT-LOG` 零登记。翻 completed 并补登记。顺带核清已裁决要做的 A-会话级外部监督器（L2）是否已落地。
- W4-04【治理】registry 共 60 条 active，只有 4 个 work-package 和 3 个 living-plan 是真 active。其余 53 条翻 reference 或 archived。
- W4-05【治理】`remaining-work-plan` 还是 11-25 的基线，没有审查报告的各批，D 段清单本身已过期。并入本计划后刷新。
- W4-06【修复·**已收口（2026-12-10 owner「直接搞定」）**】`petri-project-governance` 旧句现读仅剩 SKILL.md L117 一处英文句「The project is permanently in G0 development stage」（=「永久处于 G0」），已按 11-25 口径修正为「Stage: G0 permanently maintained · G1 in progress（六序按令推进）」；两份 reference 现读已净（零旧句命中）。
- W4-07【优化·**自动化已交付，趋势观察中（2026-12-15 UPG-P0-02）**】治理写放大：近 30 天 756 笔提交里 588 笔（77.8%）触及 docs。六件套回写面收窄到 registry 加单一 ledger：`scripts/ledger-write.mjs` + `scripts/docs-touch-monitor.mjs` 已落地；30 天占比实测 70.47%（目标 <30%，未达），已建基线与历史转后续观察。
- W4-08【修复】「登记滞后」已出现 9 例，没有机械门。给 living-plan 的行加「最后核验日期」，由 `docs:check` 报过期。
- W4-09【修复】发现桥缺 1 条：`.claude/skills/` 6 条，`.codebuddy/skills/` 7 条，缺 `petri-ui-design`。补桥，hygiene 按对计数。
- W4-10【优化·**部分由 UPG-P0-03 收口（2026-12-15）**】仓库体量：`docs/` 862 个文件；`acceptance/` 3,346 个文件 316MB，其中 PNG 1,062 个 280MB；`.git` 609MB；`docs/README.md` 302KB；UI 台账 1.9MB。证据图走 LFS 或外置，README 只留索引，台账分卷。**P0-03 落地**：acceptance 已跟踪 340.78→44.68MiB（PNG 1,100→82 张；666 转 WebP；739 项外置冷存 + manifest，`--verify` 全对账；repo-eligible 48.22MiB/50MiB）；README 304,872→37,786B + 月滚索引入库；`.git` 不重写历史、仅常规 `git gc`（提交前 490.42MiB / 提交后复测 499.42MiB，较基线 +1.2%；旧 PNG 仍在历史；新增 ≤5MiB 大对象门禁）；18 项 WIP 零触碰出清单。**未做/挂账**：UI 台账 1.98MB 拆卷（14 脚本/9 测试按单文件切段消费，需独立契约批）；本地 gitignored 日志 7.55MiB 未动（工作树 raw 55.77MiB；metrics du 65.84MB 未按 50MB 硬线宣称）；证据外置为同级冷存，跨机分发待 owner 决策。
- W4-11【优化·**已由 UPG-P0-02 收口（2026-12-15）**】Agent 指令体量：`AGENTS.md` 1.8 万字符 + skills 13.3 万字符，「必须/不得/禁止/红线」342 处，规则重复 7 组。一处 canonical，其余改指针。2026-12-10 改字批后，结构性收敛由 UPG-P0-02 完成：7 组重复规则唯一 canonical + 规则保全对照表 + 指针化；指令体量 156,716→59,770 字符（-61.9%）/ 红线词 216→101；`petri-css-theme` §5/§6/页头与委派禁区等由接续审计补回。证据=`acceptance/upgrade-2026-12-14/`。
- W4-12【治理】`CLAUDE.md` 自称不复述阶段却复述了；`npm run state` 把 26 条 `canonical=false` 的文档列在「其他 active canonical 文档」下。
- W4-13【治理】成熟度蓝图标题写「2026-10-10 达成」，种子表 29 行里 completed 只有 10。对齐登记。
- W4-14【治理】`docs:reconcile` 有 136 条归档候选（BLOCK-65 等 1 处引用的历史 plan）。核入向引用后分批归档。
- W4-15【治理】ECS 残留：`scripts/mac-85-prepare.sh` 仍用旧 IP，35 个文档仍提及。归档。
- W4-16【修复】对外的签名政策页用现在时声明已签名，而 workflow 没有签名步骤。改为「申请中，尚未生效」。
- W4-17【优化】A1 静默吞错治理扩面（在册，S）。
- W4-18【修复】写本计划时新发现：`next:suggest` 调 Jev 之后不写 `decision_log`，而纪律规定「调用与否以 decision_log 为准」，这类调用因此对不上账（今天两次调用在台账里是 0 次）。补上记账，并与 block118 包装一样先锚定 DB 路径。

### W5 数据与任务安全（M，2 个包）

目标：任务不挂、登记表不丢、启动失败不装没事。除特别标注外都是审查实测复现过的。

包 a：任务与登记表

- W5-01【修复】事件流 seq 有两个分配者。子代理结束时用子任务的 seq 往父任务流里写一条，订阅者水位被抬高，父任务之后的增量和终态查不出来；审批请求走同一条流，任务会挂起。seq 分配收归 store 单点。
- W5-02【修复】任务终态落库失败被空 catch 吞掉，任务永久停在 running；接口返回 200，界面一直转圈。显式 catch、留痕并重试；对账器从只扫 tool_jobs 扩到 tasks。
- W5-03【修复】14 处登记表（领域包、插件、MCP 配置、AI 设置、决策配置、技能、功能开关、键位、信任策略等）都是非原子写，读失败当作空。文件一旦被截断，下一次写就把整份清单覆盖成只剩新条目。实测：3 个已装包的登记表被截断后再装 1 个，清单只剩这 1 个。统一原子写；读失败时保留坏文件并报警。实现与 W8-08 的 std 包共用一份。
- W5-04【修复】启动清扫没有归属判断：任何第二个进程加载 `agent-task-store` 都会把所有 running 的 agent 任务判失败。清扫只处理不属于本实例的任务。
- W5-05【修复】迁移失败静默放行：主进程只打一行日志就继续启动，打包态看不到这行。迁移运行器只比 `MAX(version)`，缺中间行不补跑，库版本高于代码不检测，已应用文件被改写不校验。失败即阻断并弹原生对话框；逐版本核对加 checksum；迁移前备份。
- W5-06【修复】后端任何启动失败都用 77（端口被占的退出码）退出，主管把它当端口冲突，既不重试也不重启。隔离空库实测 351ms 即崩、exit 77。按失败类别用不同退出码，主管据码决定。
- W5-07【修复】致命异常条目从不落盘：`uncaughtException` 处理器发起异步写之后立即 `process.exit(1)`。实测 0/6 落盘。exit 前同步写。
- W5-08【修复】通知先于落库；自动重试是死代码（`scheduleAgentTaskRetry` 零调用）。

包 b：进程韧性

- W5-09【修复】Electron 主进程没有 `uncaughtException` / `unhandledRejection` 处理器；`main()` 没有兜底 catch，未捕获 rejection 时不出窗口，而单实例锁让再次启动只去聚焦那个不存在的窗口（未实测）。
- W5-10【修复】健康判据假绿：health 只跑 `SELECT 1`，路由模块加载失败只 warn，主进程见 200 就开窗。加路由加载失败数、写探针、磁盘余量。
- W5-11【修复】后端主管没有崩溃循环熔断，也没有挂起检测：退避封顶后无限重启，ready 标记发出后不失效。时间窗内超次即停并通知。
- W5-12【修复】关停是硬杀：Windows 上 `child.kill()` 即 TerminateProcess，后端先注册的信号处理器立即 exit 使收尾不执行；后台进程退出后继续存活，重启后无法 `process_stop`。退出前先调排水端点，后台进程 pid 落盘。
- W5-13【修复】IPC trace 只写不读不淘汰：每个 rid 一条记录，主进程里的 Map 无上限。实测 20 万次调用留存 137MB。改全局 LRU。
- W5-14【修复】运行时 DDL 一整块共用一个空 catch，吞错后跳过同块剩余语句（实测 `ack_token` 重复时 `tool_jobs` 缺 7 列）；一次性建表先置标志后建表，首次失败即整个进程生命周期缺表。只吞重复列，其余记日志；成功后再置位。
- W5-15【修复】第二实例会覆盖崩溃标记；第二条连接绕过连接策略；`synchronous` 未显式声明。
- W5-16【修复】数据库路径的回退值指向安装目录内的出厂库。未继承环境变量的调用方会静默打开那个空库，而卸载会整目录删除。打包态回退改为报错。
- W5-17【修复】崩溃与首启失败面的缺口：崩溃横幅依赖后端可达；后端 20 秒未就绪则弹模态框后退出，没有安全模式；主进程自身日志不落盘；minidump 只列不删；没有 `render-process-gone` 处理器（末项未实测）。
- W5-18【优化】事件与状态路径上的空 catch（`event-bus.js`、`loop-orchestrator.js` 9 处），至少计数留痕。
- W5-19【修复】`petri.db` 没有任何自动备份，而迁移含 DROP 和重建。加自动备份。

### W6 出厂包与发布（M–L，3 个包）

包 a：依赖树与供应链

- W6-01【修复】出厂包的后端跑在与 dev 不同的依赖树上：core 声明 Express `^4.18.0`，dev 是 4.22.2，已安装包里解析到 5.2.1；两份 lock 的 133 个共有包里 33 个版本不同。测试全部跑在 Express 4 上。打包态采用 core 自己的依赖树，或让 core 清单与根一致。
- W6-02【修复】根 `package-lock.json` 有 83 个条目没有 `resolved` 和 `integrity`（生产 48 个），只按版本号钉住。重装重写 lock；加门禁「生产条目缺 integrity 即红」。
- W6-03【修复】lockfile 混用两个 registry（npmjs 387 / npmmirror 243）；默认 registry 下 `npm audit` 直接报错，仓库没有 `.npmrc`。统一 registry 后重生成 lock，并在 CI 加 audit 步骤。
- W6-04【修复】生产依赖漏洞 24 个（根 15，其中 critical 2：`cross-spawn`、`proxy-addr`；前端 9，含 `react-router`）。先修非 breaking 的。`extract-zip` 的两个 HIGH 无上游修复且运行时可达：补 symlink 回归测试，评估替换。
- W6-05【修复】零引用或放错位置的依赖（`@codemirror/lint`、`remark-admonitions`；`@electron/notarize`、`typescript` 在 `dependencies`）；幽灵依赖 `tiktoken`、`puppeteer`、`@electron/asar`。移除或声明。`tiktoken` 未安装意味着上下文预算实际是字符估算，改口径。
- W6-06【优化】原生模块的打包依赖靠默认收集，`asarUnpack` 未显式声明。显式声明，并复核 v0.0.5 事故后加的完整性门覆盖面。

包 b：打包正确性与瘦身

- W6-07【修复】asar 重打后只把 `*.node` 标为解包，`onnxruntime.dll` 等在 asar 里是 packed；原生加载器能找到它们，只因为 `app.asar.unpacked` 里还留着上一轮的残留副本。重打前清残留，原生包整包解包。
- W6-08【修复】gitignored 的 `core/petri-server/petri.db` 随包出厂。过滤器只排除 `.DS_Store`、`*.log`、`test*`。加 `!**/*.db*`。
- W6-09【修复】打包完整性门只对 core 清单的名字做目录存在性断言，不覆盖传递依赖、版本与入口可解析性。加版本与入口解析断言。
- W6-10【修复】构建戳的架构映射错，且测试钉死了错误值（断言 `normalizeBuilderArch(0) === 'x64'`）。连测试一起改。
- W6-11【优化】`build/afterPack.js` 仍遍历已摘除的 py-server。删掉。
- W6-12【优化·**已裁销项（2026-12-08 用户裁决「裁」，2026-12-10 owner 质询「我记得已经裁了」核实属实+「行」确认留痕）**】whisper GPU 变体裁剪已落地：`electron-builder.yml` 打包排除 `@fugood/node-whisper-win32-x64-cuda/vulkan/**`（纯占安装目录、从不加载），CPU 变体与 `whisper.node` 保留，Windows 语音维持 CPU；要 GPU 加速时另立包选变体。其余裁量项（py-server/better-sqlite3 中间产物等）未在本裁决范围，如需另立包。

包 c：发布链

- W6-13【修复】Windows 安装包从 `main` 而非 tag 构建，流程只有安装、构建、算哈希、上传，没有校验、测试、签名。从 tag 构建，并把「该提交的 `desktop-ci` 必须 success」加成前置门。
- W6-14【优化】macOS 默认路径是开发者本机构建后手工上传，不可复现。统一走 CI，或记录构建环境。
- W6-15【修复·发版另发令】线上 v0.0.5 的 Windows 包、tag、本机验收树是三个不同的提交；线上包不含 UI-752 的生产构建修复和 UI-753。发 v0.0.6：从 tag 构建，CI 绿才发，验收对着安装器做。
- W6-16【修复】同版本重打触达不了用户：更新器只在版本号更大时才提示，而 v0.0.5 的 exe 至少重打过 5 次。重打必须升版本号，写进 runbook。
- W6-17【修复】更新器的「已下载」状态会被后台轮询抹掉：`check()` 无条件清空 `downloadedPath`，之后点安装报「请先下载更新」（未运行验证）。版本相同时保留 `downloadedPath`。
- W6-18【修复】Windows 更新器的 `download()` 没有测试，也从未实机验证。补下载成功、size 不符、sha512 不符三个用例，并实机跑一次。
- W6-19【修复】更新清单 `latest-win.yml` / `latest-mac.yml` 没有任何生成器，是手工文件，没有门禁保证；发布文档里的三个产物大小与线上全部不符。从产物生成清单并在上传前断言，产物表同源。
- W6-20【修复】自动检查更新没有用户开关；启动时发两次请求；各触发之间没有并发互斥；这是 packaged 态固定的出网点，设置里没有披露。加开关，合并启动期的两次，加互斥。
- W6-21【修复】产品版本号没有单一真相：界面读 `frontend/package.json`，更新器读根包，`release-contract.json` 和测试里另有一份字面量。vite define 改读根包，加 parity 断言。
- W6-22【修复】已退役的 OSS 发布链仍在仓库，挂在 `release:mac:prepare` 这类看起来像正式入口的 npm scripts 上。删除脚本与 scripts。
- W6-23【优化】更新链只保证完整性、不保证来源；无静默安装、无回滚。清单签名或固定公钥；加回滚按钮。
- W6-24【治理】发布 Minor：`dist/` 下 397KB 的 NSIS 壳不可用也不应执行；macOS 兜底 workflow 的 prerelease 判定与 GitHub `latest` 不一致（未实测）；`g1-release-smoke` 没接入任何发布环节；下载的安装包从不清理；workflow 的 tag 默认值硬编码为 `v0.0.5`；`app-update.yml` 是无人消费的死资源；ABI 注释写错（Electron 44.7.0 实际是 ABI 149）。
- W6-25【待外部】三平台均未签名、未公证。证书到位即做（已裁决为非硬门）。

### W7 安全加固（M）

默认配置下没有可确证的 P1，以下都是 P2 暴露面。

> **进度（2026-12-08）**：✅ **W7 全 14 项完成**——首批 5 项 `1886b8e07`；
> S 批 5 项 `c0bf1305f`/`d5d327bad`/`47ac37ee8`/`5d499298d`/`c0ebb0d75`；
> M/L 四项 `c056f4cf1`（W7-03）/`03f0bca49`（W7-08）/`700c73468`（W7-09 评估收口）/`cd83ce11e`（W7-14）。
> W7-09/W7-14 原评估过保守、2026-12-08 用户追问后重开并落地：W7-09 主进程 safeStorage 包 AES key + env 注入 backend（`e28f34299`）；W7-14 REST mutating 复用 agent token 验真（`c9472ae28`）。两项不再是挂账裁决。
> 整批 closeout 22 门全 PASS。v0.0.6 tag 已按用户裁决重锚到 `521fec197`（含 W7 修复）并 push 到远端（2026-12-08）。注：三个 workflow 无 tag-push 触发器，push tag 不自动出包；出包需手动 `gh workflow run desktop-release-windows`/`desktop-release-macos`。

- W7-01【修复】本地 REST 没有真正的鉴权：中间件恒放行管理员，`desktop-local` 只是前端常量，本机任意进程可全量调用（含终端与隧道配置面）。变更类路由统一要求每实例随机 token，机制已有。
- W7-02【修复】移动网关默认 `0.0.0.0` 明文 HTTP，会话无过期，且挂载全量路由含管理面。默认收敛为回环；会话加绝对过期；移动实例不挂 `mobile-admin`。
- W7-03【修复】子进程环境剥离只覆盖 2 处，R/Python 执行器与各 PTY 继承全量环境（含请求令牌）。统一走 `sanitizeChildEnv`。
- W7-04【修复】路径校验缺口 3 处：`files.js`（目标不存在时跳过 realpath）、`path-allowlist.js`（仅词法）、`model3d-blend-ops.js`（render 输出路径未校验）。复用最近存在祖先的算法。
- W7-05【修复】决策模型 apiKey 明文落盘。改走 credential-store。
- W7-06【修复】脱敏规则漏驼峰复合键名与 PEM、JWT、URL 口令形态。
- W7-07【修复】本地 ASR 模型的哈希为空时跳过比对，直接解包。回填哈希并 fail-closed。
- W7-08【修复】出网点与「唯一出网通道」的声明不符：`web-fetch-policy.js`、`docs-index.js`、`methods-export.js` 各有出口。并入 `guardedFetch`。
- W7-09【优化】凭据密钥与密文同盘同根，未用系统钥匙串，`safeStorage` 全仓零调用。评估接入 `safeStorage`。**2026-12-08 跟进落地**：主进程 safeStorage 包 AES key（blob）+ backend spawn 时 env 注入（`PETRI_MCP_ENV_KEY`），`loadKey` 同步读 env、无头降级原文件；详见 docs/block-446 §11。（原「架构不可达」评估已被推翻）
- W7-10【修复】静态令牌旁路 Origin 门：`DRAG_OUT_TOKEN = 'desktop-local'`。改每 boot 随机。
- W7-11【修复】CSP 缺 `base-uri` / `form-action`；gen-ui 沙箱允许 4 个公共 CDN；rail 窗口没有 `will-navigate`。
- W7-12【修复】Windows 上 `mode: 0o600` 不生效（实测 666），API Key、凭据库、AES 密钥文件都靠它「保护」，保护强度取决于数据目录的继承权限。显式收紧文件 ACL，或在文档里如实说明。
- W7-13【修复】限流键取自可伪造的 `x-forwarded-for`。
- W7-14【验证】入参校验审计：主进程各 IPC handler 的入参（preload 桥 148 个包装只有 1 处带内联校验）；`callMcpAppToolGenUi` 是否经审批链；`browser-connector` 白名单。**2026-12-08 跟进落地**：MCP App 工具调用补策略门 + browser URL 单源（本批）；REST mutating 审批验真（复用 agent token，userId scope，不加签发面）。原「REST ackToken 产品裁决」结论已被推翻。

### W8 结构与一致性（L，多个包）

> **进度（2026-12-08）**：21 项处理完毕——**17 项落地**（W8-01/02/03/04/05/06/07/08/09/10/11/12/13/14/15/17/19，均为机械门禁 / 结构 seam / 零行为变化切片），**4 项再推进（同日用户追问后）**：W8-16 只读保留审计脚本 + 26 张零删除表证据；W8-18 依赖过时报告门（54 过时 / 17 大版本需裁决）；W8-20 重查口径发现仅 1 个真缺测试并补齐；W8-21 SSE 1s 轮询改事件驱动 + 10s 兜底（心跳不动）。**仍待主人裁决的边界**：删审计/用量数据的保留窗口、17 个大版本依赖、RS 模块删除（W10-06）、其余轮询改语义——Agent 不代答。见 `docs/w8-remaining-inventory-2026-12-08.md`。各批 closeout 全绿。

- W8-01【修复】schema 有两个所有者：迁移建 27 张表，一次启动后共 69 张，其中 42 张只由运行时 DDL 创建、没有迁移文件；`projects` 表也有 8 列和 2 个索引靠启动自愈；「迁移先行」只是 Electron 主进程的隐式顺序。单一所有者：运行时建表收编为迁移，迁移入口收归后端自举。
- W8-02【修复】同一库文件两个进程外键策略相反（后端 OFF，主进程 ON）。统一。
- W8-03【修复】架构门禁与实现两张皮：dependency-cruiser 禁止 `core → src` 和 `src → core/petri-server`，但 `src/` 有 13 处动态拼路径去 require 后端模块，后端有 4 个启动文件反向 require `src/main/env-coordinator`。入口收口到显式桥接清单并让门禁检查它；`env-coordinator` 与被共享的 helper 下沉到 `shared-backend`。
- W8-04【优化】`core/petri-server/db.js` 是全仓扇入最高的文件：105 个模块依赖它，1,530 行、91 个函数，加载期就执行自愈 DDL。先把 DDL 与项目 CRUD 分开。
- W8-05【优化】`agent-task-store.js` 把存储、保留清扫、读模型聚合、进程内事件总线放在一个文件。读模型与存储分离。
- W8-06【优化】`tools-executor.js` 2,106 行含至少 6 个可分离簇；`loop-orchestrator.js` 1,673 行，主循环里内联约 12 个横切机制。按簇拆模块，横切机制抽成中间件。
- W8-07【优化·**已由 UPG-P0-04 收口（2026-12-15）**】`core/petri-server/helpers/` 单层平铺（现读 232 个 .js）。按域分子目录：顶层 **232→60**（172 文件 `git mv` 入 24 新域目录 + 1 并入 remote-execution；26 子目录），引用 589 处 + impact-map 162 pattern 同步；`gate:helpers-placement` 基线下调 60/60 PASS；`isPlainObject` 24 份本地定义收编 `core/packages/std` 单源、7 份本地 JSON 原子写 + 6 消费者收编 std `atomic-file`（`shared-backend/atomic-file.js` 留薄 re-export）；`sanitize*`/`resolveDataDir` 因域语义/回落差异不并。证据=`acceptance/upgrade-2026-12-14/UPG-P0-04-EVIDENCE.md`。
- W8-08【优化】同类工具多份实现：`isPlainObject` 20 份、`sanitize*` 40 处、配置读取器 29 处、安全 JSON 解析 13 份、原子写 18 份、`resolveDataDir` 6 处、`redact*` 11 处。收进 `core/packages/std`。
- W8-09【优化】barrel 失真：`core/shared-backend/index.js` 42 个导出里 22 个无人引用。删 barrel 或让消费者统一走它。
- W8-10【优化】日志双轨：288 处 `console.*`，只有 26 个文件用 logger 抽象，没有统一的 logger 工厂。日志单源化。
- W8-11【优化】后端 759 个 JS 文件没有任何类型检查。对关键模块开 `checkJs`，从 `db`、`agent-task-store` 开始。
- W8-12【修复】前端绕过 `desktopBridge` 直连 53 处（`DataManagement.tsx` 6、`useAutoUpdate.ts` 6、`titlebar/shared.tsx` 5），`quality:arch` 拦不住。补门禁，收回桥内。
- W8-13【优化】超 1500 行的单文件 7 个，其余几个：`SimpleChat.tsx` 1,876、`result-studio-repository.js` 1,793、`SvgEditorViewer.tsx` 1,722、`workspace-tools.js` 1,629。随各自的包拆分。
- W8-14【优化】全量回放同步阻塞事件循环：13 处只为取末 seq 却全量回放，实测 20 万行时单次 287ms。末 seq 用 `MAX(seq)`。
- W8-15【修复】5 处后端列表上限直接取客户端值、不设上限（`limit=0` 即不限），另有 19 处有钳制。统一 `clampInteger`。
- W8-16【修复】保留策略缺口：15 张表零 DELETE（`agent_audit`、`decision_log`、`ai_usage`、`tasks` 等），日志无轮转，用户工作区的 `.petri-agent-tmp/*.log` 没有保留期，用户可配的留存只产计划不执行。
- W8-17【修复】几处空转的门与指标：schema 门禁只手工列 5 张表；DDL 不只在启动期（`memory-lifecycle.js` 每次调用都跑）；OB-003 指标大半是死数；`flushLogs()` 是空操作。
- W8-18【优化】落后一个大版本的直接依赖 21 个（electron 44→45、typescript 5.9→7、react 18→19 等）。一次一个，按依赖升级评审纪律。
- W8-19【优化】空 catch 362 处 / 96 文件，全在冻结基线内。任务状态迁移与 DB 写入路径上的在 W5 处理，其余随棘轮收缩。
- W8-20【优化】Result Studio 退役后 31 个模块 10,466 行仍被活代码引用，13 个没有直接测试。按「artifact 内核」定位补测试。
- W8-21【优化】轮询式事件投递：`setInterval` 20 处 / 18 文件。

### W9 前端体验与性能（M）

> **进度（2026-12-08）**：14 项处理完毕。落地 12 项：W9-01/02/03/04/05/06/07/08/09/10/11/14（5 批，含 UI-754 台账）；W9-12（列表虚拟化）与 W9-13（无 i18n）按计划观察/维持。`npm run closeout` 27 门全绿。细节见 AUDIT-LOG 当日 W9 条目。

- W9-01【优化】流式输出逐 delta 同步重渲染：每个增量都 `replaceRun` 并同步 `emit`，`SimpleChat.tsx`、整个左栏、中栏立刻重渲染，没有任何合帧。增量按帧合并后再 emit，或用 transition 更新。先量实际帧耗时（审查未实测）。
- W9-02【优化】偏好读取没有共享缓存：7 个模块各自 `GET /api/user/prefs`；进一次 `/projects` 触发 `/api/data/projects` ×4。单一 prefs store。
- W9-03【优化】`BackendStatusProvider` 的 context value 每次渲染新建，5 个消费文件每 5 秒跟着重渲染。`useMemo`，内容不变不 set。
- W9-04【优化】`fetch` 279 处 / 108 文件，只有 18 个文件带取消、3 个用超时封装。统一 fetch 封装带超时。
- W9-05【修复】三个一级页面没有任何标题元素：`/extensions`、`/knowledge`、`/review`。接入页头标准件。
- W9-06【优化】前端裸空 catch 18 处。至少留痕。
- W9-07【优化】前端产物：入口 chunk 665KB（gzip 204KB），首屏 CSS 单文件 468KB，装饰性水印 PNG 约 5MB。拆入口与 CSS，水印压缩或改 SVG。
- W9-08【优化】状态密度集中在少数大组件：`SvgEditorViewer.tsx` 87 个 hook，`SimpleChat.tsx` 69，`project-workspace.tsx` 65。抽 hook、下沉。
- W9-09【优化】内联 `style={{` 357 处 / 79 文件，tsx 硬编码色值 47 处 / 11 文件。先压热点。
- W9-10【优化·**巨型 CSS 部分由 UPG-P0-04 收口（2026-12-15）**】两个巨型样式文件：`project-workspace.module.css` 7,757 行，`simple-chat.css` 5,549 行，`!important` 47 处。**P0-04 落地**：两文件改 `@import` 桶（21/16 行）+ partials（15 个 `*.module.css` 最大 685；11 个 plain `.css` 最大 668），原字节逐字节守恒、composes/作用域/层叠语义经 Vite 探针验证；`gate:css-modules` 增白名单根 family partial 放行；theme-token/CSS 契约/UI 设计门聚合读取全绿；c53 快照重算 68/68。**未做**：`!important` 47 处未动（留后续样式债批）；证据=`acceptance/upgrade-2026-12-14/UPG-P0-04-EVIDENCE.md`。
- W9-11【优化】`localStorage` 85 处 / 41 文件，无统一封装。收口为单一 storage 封装。
- W9-12【观察】25 个列表型组件零虚拟化。按已登记的重开条件（会话 ≥400 或节点 >10k）触发。
- W9-13【维持】无 i18n。此前裁决为不做，维持。
- W9-14【修复·待裁决】UI-730 迁移带入的回归：知识空间的向量绑定面板没接 `availableModels`，候选只剩各渠道默认模型。建议修，S。

### W10 产品向（L，每项先过方向裁决）

- W10-01【方向裁决 2026-12-09「行」·五域全部收口】领域桶建立：`core/petri-server/packs/` 现有 result-studio/svg/computer/media/model3d/godot 六桶（RS 第一切片 9 文件 3,856 行 + 剩余四域 15 文件逐域 git mv）+ 消费面 require 更新 + R6 门禁（dependency-cruiser：内核机器层禁直引 packs/）+ surface-audit 双形态 packs 正则确认（tools=124/124 零新增）+ 棘轮路径迁移重锚（silent-catch 306 / console 305 守恒、helpers-placement 236→232、size-baseline 1 条路径）。**剩余四域按序落地（每域独立 commit + closeout 24 门全绿 + push + CI）**：SVG 424ba768a（CI success）、computer 9330fed0f（CI success，抓真 `__dirname` 上溯补层）、media 61035cd8f（CI success，内置包 provider 不搬、抓真 `DEFAULT_PACK_DIR` 补层）、3D/CAD d7eb1be2a（按域键拆 `packs/model3d/`+`packs/godot/` 两桶，抓真 tool-defs 深度误伤根修；CI 待确认）。契约扩至 6 域在位/旧位清空/schema 聚合不变（2/9/4/12/2）。物理拆仓等 G1 领域包管道。证据=acceptance/w10-product-slice/w10-01-06-pack-boundary-LEDGER.md + w10-01-remaining-domains-LEDGER.md。
- W10-02【方向裁决 2026-12-09「行」·已收口】domain-availability 注册表（packs/ 领域桶基建）：只裁「明确不可用」的外部运行时域（model3d=blender/godot/generate=内置包），fail-open（探测异常=发）；resolveToolDefsForContext 叠加域过滤；env PETRI_TOOL_DEFS_FULL=1 强制全量（可审计开关）。现读修正：领域 32 条中仅 14 条有真实未装态（result-studio/svg 内核内置），无 blender/godot 机器省 ~10.2K 字符/请求；accessMode 维度签名预留未启用（现架构 policy 拒绝制 BLOCK-31，如实登记）。证据=acceptance/w10-product-slice/w10-02-LEDGER.md。commit eb26075db+d5bdc998a。
- W10-03【修复·2026-12-09 已收口】提示词承诺面=实现面：read_page schema 改真实通道（/docs /blog）、search enum 收缩 ['all','memories','docs']（figcode 退役域词不进承诺面、实现分支保留向后兼容）、desktop 规则块改指真实通道、query-tools 服务器残留（/root/Petri、/opt/*）与死变量已删；docs-index 的 172.17.0.1 已由 W7-08 先行清掉。方案=「删声明与指令」（插件无教程片段数据源，实现通道=伪造功能）。BLOCK-325 退役词/预算两门零基线变更转绿。证据=acceptance/w10-product-slice/w10-03-LEDGER.md · 契约=test/w10-03-prompt-channel-contract.test.mjs（agent-runner 旧指南段归 W10-08）。
- W10-04【修复·2026-12-09 已收口】欢迎页挂载读 onboarding-status，未配模型前置拦截发送（守卫链始终在位、覆盖 Enter/copilotAsk，fail-open 防误拦）+ 提示行与「打开设置」直达；/projects 一级入口补上（引导清单不再不可达）。选中项目后守卫不再撤下（契约有意变更，存量断言随新契约更新）。UI-755 in_progress（观感待 owner 实机）。证据=acceptance/w10-product-slice/。
- W10-05【方向裁决 2026-12-09「行」·最小通用化切片已收口】welcome greeting 三条分析话术通用化（「今晚想分析点什么」→「有什么想做的」等）+ desktop-agent-prompt 固定话术一句通用化（事实保留长度受控）。现读修正：`.h5ad/.vcf` 扩展名表是 policy 功能白名单非话术——保留+登记（bio 领域包管道后迁移）；QUICK_CHIPS 已通用、提示面生物词由 BLOCK-325 守卫零命中。证据=acceptance/w10-product-slice/w10-05-LEDGER.md。commit f57660fc8+fa39a47b8。
- W10-06【方向裁决 2026-12-09「行」·随 W10-01 已解】agent-runner / loop-orchestrator 删直引 result-context-binding，改经 agent-tools barrel 单入口消费（R6 门禁机械化防回潮）；system-prompt 无 packs 引用；plugin-loader 的 'result-studio' 为域分类枚举值（非模块依赖，result_* 工具仍用此域标签）；learning 的 shared-backend/result-studio-repository 依赖属 R4 合法方向（core→shared-backend），repository 出核归后续 RS repository 切片。详见 w10-01-06-LEDGER.md。commit a9e0bd4c6。
- W10-07【修复·2026-12-09 已收口】⌘K→`formatCombo('Mod+K')` 平台分支单源（与派发键同源 appKeymap）；home.tsx 占位符 macOS 路径→平台中性；OnboardingChecklist「模型服务」→「模型接口」（实际标签对齐）。
- W10-08【优化·2026-12-09 已收口】死段删除实测扩围：strip 切掉的是标记后整段 64 行（指南/Act 反馈/vision 指引/Action Card 协议），规则块已覆盖语义。**抓真回归**：BLOCK-172 CP-6 MEMORY.md 写入指引落地时在 strip 后=活，后续重构被误埋进死区——恢复为 strip 后注入 `appendMemoryWriteGuide`（HK-01 红→绿）。agent-runner 1042→973 行重锚留因。证据=acceptance/w10-product-slice/w10-08-LEDGER.md。
- W10-09【优化·2026-12-09 已收口】validate-runtime-first-use 删 macos-arm64 硬编码前置检查（平台产物有无由 manifest artifacts[platform] 决定，typed ARTIFACT_MISSING 禁静默 fallback）；tool-defs 注释注明拆分时点值+现读 124+以聚合数为准（防再漂移）。
- W10-10【优化·2026-12-09 复核后零改动】review.tsx 是 /review 路由页路由-组件分离惯例（实现本体在 ReviewMode.tsx，活页面）；/skills、/plugins 重定向是 BLOCK-156 裁决的「旧深链 fail-closed 重定向保底」——删除=推翻已裁事项，需 owner 显式裁决。证据=acceptance/w10-product-slice/w10-10-LEDGER.md。
- W10-11【治理·2026-12-09 已收口】6 个 live/fixture html 按 provenance 归档到 acceptance 对应证据目录（frontend 只剩 index.html）；icons-legacy-backup/ 保留（HK-01-2 活测试守卫「备份留档可一键回退」，非遗留物）；model3d/ 拆分——runs/(22)+bom/(4) 运行时产物出库+gitignore（延续 b4c2b26b8 先例），2 个 .scene3d.json 是 block-322 有意入库素材保留。净 −1019 行。证据=acceptance/w10-product-slice/w10-11-LEDGER.md。
- W10-11 追记【治理·2026-12-15 清理】icons-legacy-backup/ 20 文件移出仓库冷存至 `../Petri-legacy-artifacts/icons-legacy-backup/`（仍可拷回一键回退）；HK-01-2 改为断言仓库内不再保留。证据=acceptance/w10-product-slice/w10-11-LEDGER.md 追记。
- W10-11 追记（二批·2026-12-15）：static/img 零引用站点图 31 文件出库并删除 Vite publicDir 覆盖；test/fixtures 退役流程孤儿夹具 7 文件出库；platform-branch-freeze 基线收缩 3 条已删测试残留。证据=acceptance/w10-product-slice/w10-11-LEDGER.md 追记。
- W10-11 追记（三批·2026-12-15 深度清理）：本地 ignored 垃圾（.build/缓存/本地日志）清出；95 个旧 flow + 214 个过时脚本（另 23 个 archive）+ 197 个未登记旧审计文件 + 294 篇已收口/被取代文档 + 165 个旧 acceptance 目录移出，registry/基线/readings 同步收缩；定向 133/133 + 门禁全绿。证据=acceptance/w10-product-slice/w10-11-LEDGER.md 追记。

### W11 验证债（S × 若干）

- W11-01【验证·2026-12-09 前半已收口 · 2026-12-10 观感口令落地】5 项 9223 走查复核完成（UI-702/694/698/699/697，flow 复跑 allPass 7/7·7/7·5/5·5/5·5/5，skip 腿如实标注）；**owner 口令「702 694 698 过」（2026-12-10 逐字）→ UI-702/694/698 三项翻 verified**（证据债 46→43 棘轮下调）；UI-697/699 未提及维持 in_progress（两项均有 skip 腿如实标注）；后半 9 项（UI-693/663/595/593/475/482/522/650/468）需隧道/真 provider——external-blocked 等条件。证据=acceptance/w11/LEDGER.md。
- W11-02【人眼·2026-12-09 挂账登记 · 2026-12-10 偏好预审闭环全收口（owner 三裁决「行」：统一 token 环 / 现状确认 / ≥3:1 硬线+判据②措辞修正）】**UI-727 + UI-728 均 verified**——UI-727 三轮实机：R1 抓真 composer 7 停点+ContextBudgetBar 圆钮 UA 环→R1 优化十类分组环+补类→R2 复验 0 UA 环→R3 硬线落地 `--petri-focus-ring` 派生 token（亮 accent88/black12≈3.5、暗 accent60/white40≈3.2，实机全点 ≥3，派生生效逐位吻合证明；accent 棘轮随事实调整留因）。UI-728 两轮实机：判据①toast 最高③不遮 composer 实机成立；判据②「弹窗不压标题栏」实机不符（遮罩盖标题栏双实证）→ owner「行」择接受现状，偏好原文②修正为「通知不压标题栏（遮罩类浮层允许盖标题栏，Spotlight 惯例）」，层级修复票不立、「7000 输 4000」根因悬念如实留档。证据债 48→46 棘轮两步下调 + BLOCK-332 快照同批重锚；证据=`acceptance/w11/w11-02-loop3-*` + 台账两条闭环记录。
- W11-03【验证·2026-12-09 挂账登记】macOS 复跑/双架构包/进程存活/磁盘满/packaged 抓包/`@napi-rs/canvas` 移除评估/凭据 ACL——需 macOS 硬件与真环境，external-blocked 等条件（本机不硬做）。
- W11-04【修复·2026-12-09 已收口】实机探针复现澄清：视口「矛盾」=两层设计（UI-410 外框 1280×800 生效 + UI-412 固定逻辑视口 1600×1000/zoomFactor 0.8 吸收），契约固化 2/2；截图超时当前环境不可复现（fromSurface=true 2/2 OK、false 全败），lib.cjs 加固（显式 fromSurface+重试）。证据=acceptance/w11/。
- W11-05【观察·2026-12-09 维持】B2 间距 token 收尾——观察维持。

### G1 六序余项（按令推进）

- 序列 3：SUS 真人样本投放，等你定渠道和样本量（问卷已备）。
- 序列 5：签名证书与公证，可选，等证书。
- 序列 6：打包六格、真机重启、发布流水。建议排在 W6 之后。
- 是否发 v0.0.6：见 W6-15。
- 在册的其它外部条件项：D-05（macOS 构建、macOS sidecar、系统级通知历史、低峰计价，等 Mac 硬件、provider 电价真值、系统数据源）。backlog 里其余等裁决的候选（C-12、C-15、C-EXT-2）不在这次审查范围内，本计划没有展开。

## 4. 需要你裁决的

每项一个建议，回「行」或「不行」即可。

1. ~~main 的必需状态检查（W1-04）~~ **已完成销项（2026-12-10 owner 质询核对）**：main 分支保护已开、必需检查=`stability`（真实在跑的 job context，最新 main 提交 stability success）——建议原文「desktop-ci」是 workflow 名而非 check context 名，现配置已正确，无需再动。
2. ~~UI-730 的向量绑定回归（W9-14）~~ **已修销项（2026-12-08 W9 批，owner 质询核对）**：知识空间向量绑定面板已接 `availableModels` 发现链（候选不再只剩默认模型，发现失败静默回落，台账 UI-730 段 W9 批登记）——UI-730 自身实机腿仍待 owner 重试。
3. ~~whisper 的 GPU 变体（W6-12）~~ **已完成销项（2026-12-10 owner 质询核实）**：2026-12-08 用户裁决「裁」已落地——electron-builder.yml 排除 cuda/vulkan 变体，CPU 与 whisper.node 保留。
4. ~~`AGENTS.md`、两个 skill 的旧句与重复规则（W4-02、W4-06、W4-11）~~ **改字批已收口（2026-12-10 owner「确认 按照你的建议直接搞定」）**：W4-02 版本表述指针化 + W4-06 SKILL.md 旧句修正；W4-11 的结构性收敛（7 组重复）登记为独立后续批待单独发令。
5. 审查报告与本计划入库（W4-05）：建议入库登记为 canonical 计划。
6. 领域代码出核节奏（W10-01、W10-02、W10-05）：方向层，需要你定；建议先做不动边界的 W10-03、W10-04、W10-07。
7. 公开仓库里的个人稿件 `petri-informal-paper.md`：要你本人处理。
8. SUS 投放渠道、签名证书、发不发 v0.0.6：对外与采购，等你。

## 5. 九个系统性问题与本计划的对应

| 系统性问题 | 落点 |
|---|---|
| 门禁绿不是提交门槛 | W1 |
| 测试套件分辨不出真红 | W3 |
| 单一真相靠人手回写 | W4 |
| schema 与启动清扫两处隐式契约 | W5-04、W8-01 |
| 内核与领域代码混居 | W10 |
| dev 态与出厂态不是同一棵依赖树 | W6 包 a |
| 承诺面与实现面的漂移没有机械门 | W2-01、W10-03、W1-06、W4-08 |
| 事件流与登记表的写入没有单一入口 | W5 包 a、W8-08 |
| 发布件没有身份 | W6 包 c |

## 6. 不立项的事实

- 入口面规模：IPC 通道 174、preload invoke 148、REST 端点 361、工具契约 124。规模本身不是缺陷，随 W7-14 的审计再看。
- 测试体量：Node 16.5 万行 + 前端约 9.5 万行，约为产品代码的 0.93 : 1。
- 重复率 2.46%（jscpd），不是系统性问题。
- 直接依赖全为宽松许可。
- 正面事实：全新库可正常启动并走完 7 个路由，0 控制台错误、0 失败请求、零非回环连接；后端内部层级方向干净；首屏静态 JS 888KB（gzip 276KB）；迁移逐文件事务；更新清单与校验和自洽；`compareVersions` 正确。
- 审查报告 8.0 节对首轮的 6 处更正，以及执行本包时对报告的 4 处归因更正，已按更正后的事实计入。
