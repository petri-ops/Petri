# Petri Desktop 全项目只读审查报告（2026-12-06）

对象：`main` @ `6237f8024`（= `origin/main`），工作区干净。全程只读，未改仓库；临时产物在 `%TEMP%\petri-review\`。

## 0. 方法与边界

- 门禁：本机现跑 21 个门禁（只读类，不含 `audit:compact` 等会写盘的步骤）。
- 测试：前端 vitest 全量；Node 全量用仓库外分批跑器（942 文件 / 20 批 / 3 链），158 个有失败的文件逐个隔离复跑，再逐文件取错误并按成因分类。
- 静态度量：产品代码体量、空 catch、入口面、Result Studio 残留可达性、迁移与 DDL、定时器、前端存储/样式/列表/重依赖、页面与领域桶。
- 取证代理：首轮 2 个存活（安全清单、治理文档），其余角度由主代理直接完成。第二轮（深挖轮）按「主会话 + 2 个代理」的实际上限分波补齐，4 个代理全部返回：产品/上手、依赖/打包、可靠性、发布；结构、前端、门禁三块由主代理脚本化度量与实机完成。代理的每条关键结论都由主代理回读源码、复跑实验脚本或用只读 git / `gh` 查询复核后才写进本报告；只在代理报告里出现、主代理未复核的条目标注为「代理取证」。
- 实机：dev 栈 + 离屏测试实例（`PETRI_TEST_INSTANCE=1`，主窗 `show:false`，5 个 Electron 进程的主窗句柄均为 0）+ 隔离临时数据目录，经 CDP 走 7 个路由；逐秒采样全部进程树的网络套接字。观感未做、也不由 Agent 代签。
- 安装目录：直接读已安装的 v0.0.5（`D:\Program Files\Petri`）与 `dist/win-unpacked`，未运行安装包。
- 依赖：`npm outdated` / `npm audit` 指向 `registry.npmjs.org`（本机默认 npmmirror 没有 audit 端点）。
- 未做：macOS 复跑；macOS 双架构包里平台可选依赖是否齐全。
- 副作用：全程 `git status --porcelain` 0 行。dev 数据目录（gitignored）里的 Jev 计数标记在 22:31 被项目自带的 `decision:session` 只读打开刷新过一次（与代理会话启动同秒，应来自环境的会话启动钩子）。另一处：主代理为核对随包出厂的库文件，只读打开了已安装目录里的 `resources/core/petri-server/peti.db`，SQLite 因此在该目录留下了 `petri.db-shm` 与 `petri.db-wal`（0 字节）两个旁路文件，已确认后删除，目录恢复原状，`petri.db` 本体未变。其余实验全部使用 `%TEMP%\petri-review\` 下的临时数据目录。

## 1. 结论先行

1. **`main` 当前不绿，而且没有任何机制拦它。** 21 个门禁 10 红；CI 最近 3 次推送连续失败；`main` 没有分支保护；CI 只执行 15 个测试文件（全量 1385 个）；发布 workflow 直接从这条红 `main` 上构建，且没有任何门。
2. **测试套件处于「红是常态」状态。** 前端 17 个用例红，全部是近期改动没跑邻域测试留下的；Node 942 个文件里 157 个在隔离运行时仍失败，其中约六成是与平台无关的陈旧测试、台账漂移和真缺陷。
3. **用户拿到的包和测试跑的代码不在同一棵依赖树上。** 出厂包的后端从根依赖树解析到 Express 5.2.1，而 dev 后端与其自身清单是 Express 4.22.2；打包完整性门只查目录存在，看不到版本（见 8.5）。
4. **根 `package-lock.json` 有 48 个生产包没有 `resolved`/`integrity`。** 这些包确实装在磁盘上，只按版本号钉住，哈希要到安装时才向 registry 取（见 8.5）。
5. **数据库 schema 有两个所有者，迁移这一环也不可靠。** 迁移建 27 张表；一次启动后共 69 张，其中 42 张只由运行时 DDL 创建、没有迁移文件。后端在没经过 Electron 迁移的库上启动 351ms 即崩，且任何启动失败都按「端口被占」退出；反过来迁移失败时主进程只打一行日志就继续启动（见 8.1、8.7）。
6. **任务事件流的 seq 有两个分配者。** 子代理结束时会用子任务的 seq 往父任务的事件流里写一条，订阅者水位被抬高，父任务之后的增量和终态事件对在线订阅者查不出来；审批请求走同一条流，任务会挂起（实测，见 8.7）。
7. **启动清扫没有归属判断。** 任何第二个进程加载 `agent-task-store` 都会把在途任务判死；11-17 的误杀事故只收敛了触发源，没修根因。
8. **一批关键登记表是非原子 JSON。** 写是直接覆盖，读失败当作空，下一次写就把整份清单覆盖成只剩新条目——领域包、插件、MCP 配置等 14 处同族，已装内容可以一次性丢失（实测，见 8.7）。
9. **治理台账靠人手回写，已经失真。** `AUDIT-LOG` 自稳脚本只认 5 种状态符号，待处理表 72 行里 41 行已写完成却清不掉；`AGENTS.md`、handoff 与 registry 互相矛盾；近 30 天 77.8% 的提交在改文档。
10. **安全面默认配置下没有可确证的 P1**，但有一批 P2 暴露面：本地 REST 无真正鉴权、移动网关默认 `0.0.0.0`、子进程继承全量环境变量、若干路径校验只做词法检查。深挖轮新增一条：逐工具审批策略对 4 个 `generate.*` 工具静默失效并回落到 `allow`（见 8.4）。
11. **线上发布件与 tag、与验收树是三个不同的提交，需要发 v0.0.6。** tag `v0.0.5` 指向 `280e24c89`，线上 Windows 安装包构建自 `a9f356af8`，本机验收的树是 `67d17208b`；线上包不含 UI-752 的生产构建修复，而同版本重打触达不了用户。此外三平台均未签名、gitignored 的 dev 库文件随包出厂、原生 DLL 在 asar 里未解包（见 8.5、8.8）。
12. **「通用 agent 内核 + 领域包」还差一段路。** 内核桶约 5.7 万行，领域/支线桶约 5.2 万行仍在仓内；124 个工具每次请求全量下发、约 7 万字符；内核提示词仍是分析/科研口径，还把模型引向一个实现里不存在的教程通道；无 i18n、无列表虚拟化。
13. **正面事实。** 全新库可正常启动并走完 7 个路由：0 控制台错误、0 失败请求，全部进程树零非回环连接；后端内部层级方向干净（跨目录无 require 环）；重复率 2.46%；生产包首屏静态 JS 888KB（gzip 276KB）；迁移逐文件事务、线上清单与校验和自洽、`compareVersions` 正确。安装目录 1.4GB 里约 39% 可裁（见 8.6）。

## 2. 分角度发现

分级沿用仓库惯例：P1 必修 / P2 强烈建议 / Minor。⏳ 为待验证。

### 角度 1 · 门禁与 CI

| 级 | 发现 | 证据 | 建议 |
|---|---|---|---|
| P1 | `quality:types` 红：`about` 不在联合类型里（UI-753 引入） | `frontend/src/lib/settingsSearch.ts:36`，类型定义在 `:13` | 补 `about`，跑 `quality:types` |
| P1 | `gate:code-size` 指纹漂移（同一笔） | `frontend/src/components/desktop/DesktopSettingsPanel.tsx` | `node scripts/code-size-ledger.mjs --write` |
| P1 | `gate:tracked-consistency` 红：2 个 flow 引用已删文件（UI-752） | `.agents/skills/petri-dev-infra/dev-verify/flows/{a4-editorial-preference,a3-editorial-rhythm}.patterns` → `settings-redesign.module.css` | 改指向 `settings-redesign.css` |
| P1 | `quality:knip:check` 红：2 个仅供测试的导出 | `src/macos-oss-updater.js:13,194`、`src/windows-release-updater.js:12,158`（消费者只有 `test/update-feed-github-releases.test.mjs:19,23`） | 去掉导出，测试改走 `check()` 行为 |
| P1 | `main` 无分支保护，红 CI 可直接落地 | `gh api …/branches/main/protection` → `Branch not protected`；rules `[]` | 给 `main` 加必需状态检查 `desktop-ci`，或 pre-push 钩子跑秒级门 |
| P1 | CI 测试覆盖约 1% | `.github/workflows/ci.yml:50-73`：Node 5+8 个文件、前端 2 个文件 | 至少把 `test:changed` 接进 CI |
| P1 | Windows 开发机上 closeout 恒红，红被常态化 | `test/post-h9-k6-security.test.mjs:46`（名单用 `/`、实测 `\\`）；`test/post-h9-k5-perf-evidence.test.mjs:70`；`test/post-h9-k1-mainline.test.mjs:53`（EPERM） | 见角度 2 清噪 |
| P2 | `gate:silent-catch` 红：新增静默 catch | `src/main/backend-proc-manager.js:71` `} catch {}`（`58b052269`，12-01） | 失败要可见或写豁免注释 |
| P2 | `quality:surface` 红是审计脚本误报，长期无人处置 | 报 `generate.*`「无契约/无 handler」，实际在 `core/petri-server/agent-tools/registry.js:170-173,331-334` | 修审计脚本；report-only 红门要有处置人 |
| P2 | `quality:ear` 跌破阈值且报 21 处引用丢失 ⏳ | EAR 38% < 40%；但被报丢失的 `acceptance/block-105/baseline-20260925/jscpd/jscpd-report.json` 在 git 中存在 | 核实是检查器路径解析问题还是真丢失 |
| Minor | `quality:perf` 基线绑定另一台机器（darwin-arm64 / 8 核 / v24.16.0），本机必然失效 | 日志 4 条漂移 | 基线按主机分档或只在采集机执行 |
| Minor | `hygiene:check` 报 2 个文件换行漂移（`67d17208b` 带入工作区的 CRLF） | `acceptance/update-feed-github-releases/RELEASE-EVIDENCE.md`、`test/update-feed-github-releases.test.mjs` | `normalize-eol.mjs --write` |
| Minor | 决策建议器的 4 个 npm 脚本在 Windows 上不可用（`npm run` 走 cmd.exe，不认 POSIX 环境变量前缀，报「'NODE_USE_ENV_PROXY' 不是内部或外部命令」） | `package.json` 的 `test:suggest`、`doc:suggest`、`output:judge`、`next:suggest` | 改用 `cross-env` 或脚本内 `process.env` 赋值 |

门禁覆盖差集：closeout 有而 CI 没有 = hygiene、`test:changed`、`gate:user-assets`、`gate:version-parity`、`gate:silent-catch`、`quality:frontend-deps`、`quality:ts-syntax`、`quality:lint:ledger`、`gate:post-h9-contracts`（另有 5 个 report 级）。CI 有而 closeout 没有 = harness 清单与 phase6、13 个指定 Node 测试、前端 `tsc --noEmit`、`build:spa`。CI 近 10 次：4 次失败（最近 3 次连续）。

### 角度 2 · 测试健康度

**前端**：443 文件 / 2933 用例，7 文件 17 用例红（59 秒）。

| 来源 | 文件 | 现象 |
|---|---|---|
| UI-752 | `src/styles/EditorialRhythm.test.ts:14`（×3） | ENOENT，读已删的 `settings-redesign.module.css` |
| UI-752 | `src/styles/theme-token-contract.test.ts:327,686`（×3）、`src/styles/V1UAccentSemantics.test.ts:66`（×1） | 小字号/accent/内联色值三条冻结棘轮破线 |
| UI-753 | `SettingsSpeechSection.hk01.test.tsx:22` | nav 分组顺序断言因新增 `about` 失配 |
| 12-03 模型选择器重做 | `ModelSelectorControls.test.tsx`（×7）、`EndpointMainTable.test.tsx:38`（×1） | 找不到「思考能力与默认档」标签；绑定组件数断言 |
| 已知遗留 | `McpAppCard.test.tsx`（×1） | RPC mock 零调用 |

**Node**：942 文件；批跑 6760 用例，通过 6391 / 失败 271 / 跳过 81 / 取消 17。158 个文件有失败，隔离复跑 157 个仍红（16.7%）。成因（约数）：

| 成因 | 文件数 | 说明 |
|---|---|---|
| Windows 专属假红 | ~60 | 46 个是 `new URL(...).pathname` 拼出 `D:\D:\…`（如 `test/nso-s1-compaction-incremental.test.mjs`）；另有 EPERM 临时目录清理、POSIX 权限位（`test/block405-l1-security.test.mjs`「应为 0600，实际 666」）、路径分隔符 |
| 台账/基线/契约漂移 | ~48 | c52/c53 设计上下文快照未重算（8 个文件「读数与真源漂移」）；`test/block414-w5b-slice-1.test.mjs`（`useGuardAck` 264 行应 ≤220）；`test/ui-ledger-status-contract.test.mjs`（UI-732 段首无合法状态词）；`test/ui705-update-pill.test.ts` 仍断言更新入口在维护区 |
| Result Studio 退役后的陈旧测试 | ~23 | `test/g0-rs-p5-acceptance.test.mjs`、`g0-rs-p6-*` ×4、`p4r-*` ×3、`p6-*` ×3 等仍引用已删源文件 |
| 功能缺陷族 | 14 | `no such table: projects`（见下） |
| 实机 sidecar | 3 | `test/block63-sidecar-*.test.mjs`、`block63-computer-host.test.mjs` |
| 未实现功能的「先红」测试 | ~4 | BLOCK-519 阶段二（`test/block519-stage2-composer-mic.test.mjs`「必须新建」） |
| 待定 | ~5 | — |

| 级 | 发现 | 证据 | 建议 |
|---|---|---|---|
| P1 | 独立 MCP stdio 服务在未经 Electron 迁移的库上启动即崩；14 个测试文件同因 | 手工探针 `node src/mcp-server.js` → `[petri-mcp] fatal: SqliteError: no such table: projects`，栈 `core/petri-server/db.js:70` → `db/connection.js:33`；默认库路径 `core/petri-server/config.js:54` | 随角度 5 的 schema 归一一并解决 |
| P2 | 「先红」契约测试留在 `main` | `test/block519-stage2-composer-mic.test.mjs`、`block519-stage2-whisper.test.mjs` | 未实现功能的红测试放在工作包分支，或加 skip 并留票号 |
| P2 | Node 24 单命令多文件以进程内方式平铺用例，无文件级隔离 | 实测 TAP 无文件级 Subtest，582 个顶层用例混排 | 分批跑器保留文件级归属；与 `--test-isolation=process` 行为对照 |
| P2 | 全量入口在 Windows 上大概率不可用 ⏳ | `scripts/test-all.mjs:29`、`scripts/test-all-shards.mjs` 把 934 个文件拼成单条命令行（约 5.8 万字符，超 32K 上限）；未实跑验证 | 入口改为分批 |
| Minor | skip 标记 87 处（源码 grep）/ 批跑统计跳过 81 | — | 分类为环境跳过/待办跳过 |

测试体量：Node 16.5 万行 + 前端约 9.5 万行，与产品代码（27.9 万行）之比约 0.93 : 1。

### 角度 3 · 代码结构与可维护性

体量（剔除测试与 `.d.ts`）：`frontend/src` 555 文件 105,427 行；`core/petri-server` 475 文件 103,435 行；`core/shared-backend` 175 文件 49,443 行；`src` 105 文件 17,064 行；`core/packages` 11 文件 3,157 行。

| 级 | 发现 | 证据 | 建议 |
|---|---|---|---|
| P2 | 超 1500 行的单文件 7 个（>800 行 43 个） | `core/petri-server/helpers/tools-executor.js` 2106、`SimpleChat.tsx` 1876、`core/shared-backend/result-studio-repository.js` 1793、`SvgEditorViewer.tsx` 1722、`loop-orchestrator.js` 1673、`agent-tools/workspace-tools.js` 1629、`core/petri-server/db.js` 1530 | 优先拆 `tools-executor.js` 与 `db.js`（都在关键路径） |
| P2 | 两个巨型样式文件 | `frontend/src/pages/project-workspace.module.css` 7757 行、`components/copilot/simple-chat.css` 5549 行；CSS 合计 107 文件 36,646 行，`!important` 47 处 | 随组件拆分下沉 |
| P2 | 空 catch 362 处 / 96 文件，全部在冻结基线内 | `core/petri-server` 253、`src` 62、`core/shared-backend` 29、`frontend/src` 18；top：`core/petri-server/db/schema.js` 52、`ai-bridge.js` 18、`src/ipc/window-manager.js` 14；门禁扫描 `core`、`src`、`frontend/src` 三根（`scripts/silent-catch-ratchet.mjs:29`） | 先处理任务状态迁移/DB 写入路径上的，至少留痕 |
| P2 | 后端 759 个 JS 文件没有任何类型检查 | `core/`、`src/` 下无 tsconfig/jsconfig，`// @ts-check` 0 处；带类型的 `@param {…}` 989 处 | 对关键模块开 `checkJs`，先从 `db`、`agent-task-store` 开始 |
| P2 | 日志双轨：288 处 `console.*`，仅 26 个文件用 logger 抽象 | `src/plugin-manager.js` 24、`core/petri-server/agent-runner.js` 15 | 日志单源化 |
| P2 | 前端绕过 `desktopBridge` 直连 53 处 | `DesktopSettingsPanel/sections/DataManagement.tsx` 6、`hooks/useAutoUpdate.ts` 6、`desktop/titlebar/shared.tsx` 5（`quality:arch` 只拦 electron/node 直引，拦不住这条） | 补门禁或收回桥内 |
| P2 | 服务器时代残留 | `core/petri-server/agent-tools/query-tools.js:150-157`（`read_page` 读 `/root/Petri`、`/opt/petri-content`）；`helpers/docs-index.js:15`（候选含 `http://172.17.0.1`） | 删除 |
| Minor | Result Studio 退役后 31 个模块 10,466 行全部仍被活代码引用，不是死代码 | 32 个非 RS 模块依赖（含 `plugin-loader.js`、`agent-tools/learning.js`、`model3d-tools.js`）；`agent-tools/registry.js:72-84,157` 注册 result-* 工具与 `result-studio` 域；13 个无直接测试 | 按已裁决的「artifact 内核」定位补测试 |
| Minor | 入口面规模 | IPC 通道 174、preload invoke 148、REST 端点 361 / 83 路由文件、agent 工具契约 124 | — |

### 角度 4 · 安全与本地主权

正面证据（齐全）：窗口四项基线 `src/main/_window-create.js:137-141`；CSP `src/main/csp-config.js:19-52`；权限请求默认拒绝 `src/main/security-hardening.js:320,326`；IPC sender 全局校验 `src/ipc/_ipc-trust.js:113-148`；后端只绑回环 `core/petri-server/port-guard.js:20`；Host 白名单 `server-main.js:143-151`；Origin 门 `bootstrap.js:47-76`；更新包 sha512 校验；凭据 AES-256-GCM `helpers/credential-store.js:147`；遥测默认关 `src/telemetry.js:38-47`。

| 级 | 发现 | 证据 | 建议 |
|---|---|---|---|
| P2 | 本地 REST 没有真正的鉴权：中间件恒放行管理员，`desktop-local` 只是前端常量；本机任意进程可全量调用（含终端与隧道配置面） | `core/petri-server/auth.js:14-17`「`req.user = LOCAL_USER; next();`」、`frontend/src/lib/authClient.ts:10`；仅 files / mcp-client / ssh-projects 三域对无 Origin 变更请求要 token（`local-request-boundary.js:62-86`） | 变更类路由统一要求每实例随机 token（机制已有，`server-main.js:411-414`） |
| P2 | 移动网关默认 `0.0.0.0` 明文 HTTP，会话无过期，且挂载全量路由含管理面 | `core/petri-server/mobile-gateway/config.js:14`、`index.js:209,404` → `routes/index.js:95` → `routes/mobile-admin.js:153` | 默认收敛为回环；会话加绝对过期；移动实例不挂 mobile-admin |
| P2 | 子进程环境剥离只覆盖 2 处；R/Python 执行器与各 PTY 继承全量环境（含请求令牌） | `core/shared-backend/child-env-sanitizer.js:16`；使用点仅 `agent-tools/workspace-tools/internals.js:102`、`mcp/client-manager.js:134` | 执行器与终端统一走 `sanitizeChildEnv` |
| P2 | 路径校验缺口 | `core/petri-server/routes/files.js:62`（目标不存在时跳过 realpath）；`mcp/ide-tools/path-allowlist.js:31,65`（仅词法）；`helpers/model3d-blend-ops.js:115`（render 输出路径未校验） | 复用 `internals.js:255-299` 的最近存在祖先算法 |
| P2 | 决策模型 apiKey 明文落盘 | `core/petri-server/helpers/decision-config.js:224` | 改走 credential-store |
| P2 | 脱敏规则漏驼峰复合键名与 PEM/JWT/URL 口令形态 | `core/shared-backend/redaction.js:4-5`（`$` 锚定） | 键名放宽为包含语义 |
| P2 | 模型下载完整性 | `helpers/local-asr-model.js:32`（`sha256: null` → `:149` 跳过比对 → `:120` 直接 `tar -xjf`）；`helpers/whisper-model.js:25` 的 SHA-256 字面量只有 40 位，下载后必然 `sha256_mismatch` | 回填真实哈希并 fail-closed |
| P2 | 出网点与「唯一出网通道」声明不符，且有一处明文第三方请求 | `helpers/web-fetch-policy.js:3`；`helpers/ip-geo.js:70`（`http://ip-api.com/batch`，打开反馈列表即触发，`routes/feedback.js:164-166`）；`helpers/docs-index.js:14-18`；`helpers/methods-export.js:464` | ip-geo 改 HTTPS 并加开关；其余并入 `guardedFetch` |
| P2 | 凭据密钥与密文同盘同根，未用系统钥匙串 | `core/petri-server/helpers/mcp-env-crypto.js:6-9,24`；`safeStorage` 全仓零调用 | 评估接 `safeStorage` |
| Minor | 静态令牌旁路 Origin 门 | `core/petri-server/routes/files.js:298-302`（`DRAG_OUT_TOKEN = 'desktop-local'`） | 改每 boot 随机 |
| Minor | CSP 缺 `base-uri` / `form-action`；gen-ui 沙箱允许 4 个公共 CDN；rail 窗口无 `will-navigate` | `src/main/csp-config.js:24`、`src/main/gen-ui/csp.js:9-17`、`src/ipc/window-manager.js:243-285` | 逐项补齐 |

### 角度 5 · 可靠性与正确性

| 级 | 发现 | 证据 | 建议 |
|---|---|---|---|
| P1 | schema 双所有者（精确台账见 8.1） | `src/migrations/` 29 个迁移建 27 张表；一次启动后共 69 张，其中 42 张只由后端/主进程运行时 DDL 创建、没有迁移文件（迁移目录之外 DDL 178 处 / 25 文件，`core/petri-server/db/schema.js` 77 处）；唯一有列漂移的重叠表是 `projects` | 单一所有者：把后端自建表纳入迁移，或反过来 |
| P1 ⏳ | 启动清扫没有归属判断：模块加载即把所有 running 的 agent 任务判失败 | `core/petri-server/agent-task-store.js:425-444`「`UPDATE tasks SET status = 'failed' … WHERE type = 'agent_loop' AND status = 'running'`」；`server.js:11` 记有「749 boot / 734 EADDRINUSE / 4 任务误杀」 | 清扫只处理非本实例（instanceId/pid）的任务；外部 MCP 客户端共用一库的场景未实测 |
| P2 | 同一库文件两个进程外键策略相反 | 后端 `core/petri-server/db/connection.js:25` `foreign_keys = OFF`；主进程 `src/database/_db-singleton.js:89` `foreign_keys = ON` | 统一策略（注释自述全量切换需独立大包） |
| P2 | Electron 主进程没有 `uncaughtException` / `unhandledRejection` 处理器（`crashReporter` 在场、不上传，首轮说没有是有误） | `src/main/crash-guard.js:79-84`；`src/main.js:882`（`main()` 无 catch） | 主进程装处理器，落盘并给可见反馈 |
| P2 | 空 catch 与「publish 永不 throw」集中在事件与状态路径 | `core/petri-server/helpers/event-bus.js:14,22`；`loop-orchestrator.js` 9 处空 catch | 至少计数留痕（BLOCK-520 的 metrics 已在场） |
| Minor | 定时器 14 处 / 12 文件，轮询式事件投递 | `core/petri-server/routes/ai-agent/events.js:191`、`mobile-gateway/agent-ws.js:159` | — |
| 事实 | 续传链路在场：`afterSeq` 重放、`resume` 仅接受带 `interrupted_at` 的任务 | `agent-task-store.js:675`、`routes/ai-agent/resume.js:11` | — |
| 事实 | BLOCK-520 可观测性 P0–P2 已落地，余外部监督器 U 类与 decisionVerifier 裁决 | `docs/block520-harness-observability-plan.md:32-45` | — |

### 角度 6 · 前端体验与性能

| 级 | 发现 | 证据 | 建议 |
|---|---|---|---|
| P2 | 安装目录 1.4GB，约 39% 可裁（构成与逐项依据见 8.6） | `electron-builder.yml:21-24`（`files: src/**/*` + `package.json`，根 `dependencies` 整树随包两份）；`extraResources` 整目录拷 `core/petri-server` | 排除构建中间产物与多平台 prebuild；移除不加载的变体；构建工具移到 devDependencies |
| P2 | 25 个列表型组件零虚拟化、无上限截断 | `pages/project-workspace/RightFileTree.tsx`（1079 行）、`pages/window/CommandCenterJobsWall.tsx`、`KnowledgeDocLibrary.tsx`、`ConversationTimeline.tsx`、`NotificationCenterBell.tsx` | 按已登记的重开条件（会话 ≥400 或节点 >10k）触发 |
| P2 | 状态密度集中在少数大组件 | `SvgEditorViewer.tsx` 87 个 hook（33 state / 44 cb）、`SimpleChat.tsx` 69、`project-workspace.tsx` 65（17 state / 22 effect）、`RightFileTree.tsx` 65、`ResultArtifactShell.tsx` 45（21 state） | 抽 hook / 下沉 |
| P2 | 样式纪律 | 内联 `style={{` 357 处 / 79 文件（`ContextBudgetBar.tsx` 39、`PluginStorePanel.tsx` 38）；tsx 硬编码色值 47 处 / 11 文件；三条 token 棘轮现红 | 先让契约转绿，再压热点 |
| P2 | 无 i18n，也无本地化格式化 | i18n 框架引用 1 处、`Intl.` 0 处、含中文的 tsx 行 8006（265 个文件） | 产品级决策（此前裁决为不做） |
| Minor | `localStorage` 85 处 / 41 文件，无统一封装 | `themes/prefCache.ts` 12、`lib/brand.ts` 6、`lib/notification-center.ts` 6；`petri_token` 是历史兼容常量键（`copilotClient/apiBase.ts:18-21`） | 收口为单一 storage 封装 |
| Minor | 前端产物 15MB 中装饰性水印 PNG 约 5MB | `frontend/dist/assets/watermark-*.png` 6 张，各 0.77–0.93MB | 压缩或改 SVG |
| 事实 | 路由级分割到位 | `App.tsx` 12 个 `lazy()`（`WelcomePage` 静态）；three / xyflow / xterm / codemirror 均在懒加载页内；`highlight.js` 42 处静态 import | — |
| 事实 | a11y 基础尚可 | `aria-*` 661 处；`<div|span onClick>` 同行缺 `role`/`tabIndex` 粗计 4 处 | — |

### 角度 7 · 产品定位与差异化

| 级 | 发现 | 证据 | 建议 |
|---|---|---|---|
| 待裁决 | 内核与领域代码约各半，仍在同一仓同一内核目录（水印 757 行是主题装饰，不计入领域） | 内核桶：工具 24,822 行、知识 10,120、编排 9,430、计量 3,098；领域桶：RS+artifact 26,937、3D/CAD 10,340、SVG 7,453、视频/语音/生成 4,596、computer-use 1,290（桶间有重叠，近似） | 领域代码出核节奏属方向层，需你裁决 |
| 待裁决 | 124 个工具契约全部暴露给模型，每次请求全量下发（体量见 8.4） | `core/petri-server/agent-tools/registry.js:632`；surface-audit 读数 `tools=124/120` | 按已装领域包裁剪工具面 |
| P2 | 成熟度蓝图登记态与标题不一致 | 标题「2026-10-10 达成」，种子表 29 行：completed 10、候选 15、其它 4（MDL-1~4、ORC-3~5、CAP-3~5、KNW-5~6、DIST-3~5） | 对齐登记 |
| P2 | 首跑路径有断点（有角色揭示卡与三步清单两个组件，问题在入口与前置拦截，见 8.4） | `frontend/src/pages/welcome.tsx:592`（只拦未选项目，不拦未配模型）；`pages/home.tsx:747-756`（三步清单挂在无一级入口的 `/projects`） | 未配模型前置拦截并直达设置；给 `/projects` 入口 |
| Minor | 薄壳与重定向 | `pages/review.tsx` 8 行；`/skills`、`/plugins` 重定向到 `/extensions`（`App.tsx:222-223`） | — |
| Minor | 仓库内遗留物 | `frontend/` 根目录 7 个 live/fixture html（`block509-live.html`、`ui70x-live.html`）；`icons-legacy-backup/` 20 文件；顶层 `model3d/` 28 文件 | 归档或移除 |
| 事实 | 差异化有可见面：审计与证据类前端 41 文件 5,304 行 | `AgentAuditPanel.tsx`、`TraceSurface.tsx`（391 行）、`ConversationTimeline.tsx`（306 行）、`OrchestrationGraph.tsx`、`UsageCostPanel.tsx`、`DecisionUsagePanel.tsx`、审批卡/计划审批卡 | — |
| 事实 | 支线的合法性来自用户裁决 | 3D「我需要全方位的能力，不要权限限制」（`docs/pending-work-backlog.md:173`）；电脑使用（`:178`）；视频北极星（`docs/AUDIT-LOG.md:185`）；生信「不是当下的需求，清理掉」（`docs/project-workspace-handoff.md:32`） | — |

### 角度 8 · 发布与交付链

| 级 | 发现 | 证据 | 建议 |
|---|---|---|---|
| P1 | Windows 安装包从 `main` 而非 tag 构建，且无校验、无测试、无签名步骤 | `.github/workflows/release-windows.yml:28` `ref: main`（注释自述「用 main 而非 tag commit」）；流程仅 `npm ci` → `build:win` → 上传 | 从 tag 构建；发布 tag 前先把修复并入 tag |
| P2 | macOS 默认路径是本地构建后手工上传，不可复现 | `.github/workflows/release.yml:3-4`「Local macOS builds uploaded with `gh release` are the default release path」 | 统一走 CI 或记录构建环境 |
| P2 | 三平台均未签名/未公证 | `electron-builder.yml:37` `identity: ${CSC_NAME:-null}`；`win` 段无证书配置；`release-contract.json` 三平台 `supported: false` | 证书到位即做（已裁决为非硬门） |
| P2 | 更新链只保证完整性、不保证来源；无静默安装、无回滚 | `src/windows-release-updater.js:53-64,111-136`（sha512 取自同一 feed）；`src/ipc/auto-update.js:73`（`shell.openPath` 打开安装向导） | 清单签名或固定公钥；回滚按钮 |
| P2 | 主进程崩溃无兜底（见角度 5） | — | — |
| Minor | ECS 残留 | 代码侧只剩注释与 `scripts/mac-85-prepare.sh:34,72`（仍用 `47.110.228.168:8443`）；35 个文档仍提及 | 文档归档 |
| 事实 | CI 平台只有 `macos-latest`；Windows 只有发布构建 | `.github/workflows/ci.yml:16` | — |

### 角度 9 · 文档与治理

| 级 | 发现 | 证据 | 建议 |
|---|---|---|---|
| P1 | `AUDIT-LOG` 自稳脚本被状态符号漂移架空：待处理表 72 行（自述应为 8 行量级），41 行已写完成却清不掉 | `scripts/audit-log-compact.mjs:83` 只认 `✅\|🔵\|🟡\|🔴\|🟢`，`:100` 只认 `✅`；表内实际用了 `🚀⚖️🧹📦🗺️🏁🖼🖊🖌🎨🔧🗃` 等十余种；处理记录 30 行而 `ROWS_KEEP = 10`；文件 77KB、58 个空行 | 把实际符号纳入正则，或在广播规则里收口符号表 |
| P1 | 入口文件与现状矛盾 | `AGENTS.md:17,19,27`（`v0.0.1-rc.7`、W4/W5 挂账、RS 维护中）、`:126`（pages 含已退役目录）、`:195`（同句自相矛盾）、`:214`（单 active）、`:216`（不存在的分支）；`docs/project-workspace-handoff.md:1,18`（「槽位空」、旧句）；`docs/remaining-work-plan-2026-11-23.md:17,22` | 入口只写指针，事实回 canonical |
| P2 | registry 4 个 active 包与文档互斥，3 个在 `AUDIT-LOG` 零登记 | BLOCK-520 实质完成（registry phase 仍是 `PLANNED`）；HARNESS-INVISIBLE 队列已跑完；BLOCK-521 是唯一确实在推进的；BLOCK-522 进行中且已外扩（plan 自述「零产品功能代码」） | 翻 completed 或补登记 |
| P2 | registry 里 60 条 active，仅 4 个 work-package + 3 个 living-plan | 其余 53 条含 `SESSION-HANDOFF-2026-09-14`、`DOC-INDEX-2026-08/09`、11 条 2026-08 的 `BLOCK-10-*` | 批量翻 reference/archived |
| P2 | 治理写放大 | 近 30 天 756 笔提交中 588 笔（77.8%）触及 docs；`AUDIT-LOG` 439 次、`DOC-REGISTRY` 212、`ui-productization-audit` 187、`README` 170、handoff 158 | 六件套回写面收窄到 registry + 单一 ledger |
| P2 | 「登记滞后」已自编号到第 9 例，无机械门禁 | `acceptance/completeness-inventory/COMPLETENESS-2026-11-24.md:65`；`git grep "登记滞后"` 44 处 | 给 living-plan 行加「最后核验日期」并由 `docs:check` 报过期 |
| P2 | 发现桥缺 1 条 | `.claude/skills/` 6 条 vs `.codebuddy/skills/` 7 条（缺 `petri-ui-design`） | 补桥，hygiene 按对计数 |
| P2 | 仓库体量 | `docs/` 862 文件（顶层 649 个 md，block 计划类 499）；`acceptance/` 3,346 文件 316MB（PNG 1,062 个 280MB）；`.git` 609MB；`docs/README.md` 554 行 302KB；`docs/ui-productization-audit.md` 7,229 行 1.9MB | 证据图走 LFS 或外置；README 只留索引 |
| P2 | Agent 指令体量 | `AGENTS.md` 18,340 字符 + skills 132,837 字符（7.2 倍）+ `CLAUDE.md` 等 = 约 15.4 万字符；「必须/不得/禁止/红线」342 处；规则重复陈述 7 组 | 一处 canonical，其余改指针 |
| Minor | `CLAUDE.md:9` 自称不复述阶段却复述了；`npm run state`「其他 active canonical 文档」标签下 26 条 `canonical=false` | — | 随入口对齐一并清 |

### 角度 10 · 依赖与供应链

| 级 | 发现 | 证据 | 建议 |
|---|---|---|---|
| P2 | 生产依赖漏洞 24 个 | 根 15（critical 2：`cross-spawn` Windows 批处理命令注入、`proxy-addr` IP 伪造；high 4：`@modelcontextprotocol/sdk`、`extract-zip`、`body-parser`、`zod`）；前端 9（high：`react-router` 原型污染/DoS） | 先修非 breaking 的（MCP SDK → 1.32.x、react-router → 7.18.5、cross-spawn、proxy-addr）；`extract-zip` 无修复，评估替换 |
| P2 | 默认 registry 下 `npm audit` 直接报错，漏洞不可见 | `npm config get registry` = `https://registry.npmmirror.com`（audit 端点 NOT_IMPLEMENTED）；仓库无 `.npmrc` | 仓库内固化 registry 或在 CI 加 audit 步骤 |
| P2 | lockfile 混用两个 registry | 根 lock：npmjs 387 / npmmirror 243；前端 lock：232 / 282（integrity 齐全） | 统一 registry 后重生成 lock |
| P2 | 落后一个大版本的直接依赖 | 根 11 个（electron 44→45、typescript 5.9→7、eslint 9→10、react 18→19、better-sqlite3 12→13 等）；前端 10 个（pdfjs-dist 4→6、react-markdown 9→10、@xyflow/react 12→13 等） | 一次一个，按依赖升级评审纪律 |
| P2 | 零引用或放错位置的依赖（`occt-import-js` 与 `infima` 不是零引用，首轮有误） | `@codemirror/lint`、`remark-admonitions`（MDX 链是死配置）；`@electron/notarize`、`typescript` 在 `dependencies`；另有幻影依赖 `tiktoken`、`puppeteer`、`@electron/asar`（见 8.5） | 移除或移位 |
| Minor | 原生模块打包依赖默认收集 | `electron-builder.yml` 未按名出现 better-sqlite3 / node-pty / sherpa-onnx / occt；v0.0.5 缺依赖事故后已加完整性门（覆盖面未复核 ⏳） | 显式声明 asarUnpack |
| 事实 | License | 直接依赖全为宽松许可；传递依赖中 LGPL-2.1 ×1、无 license 字段 4 个 | — |
| 事实 | 工具链 | TypeScript 根/前端实际同为 5.9.3（声明范围不同）；electron 44.7.0；vite 8.3.0；vitest 5.0.1 | — |

## 3. 九个跨角度的系统性问题

1. **门禁绿不是提交门槛。** 无分支保护 + CI 只跑 15 个测试文件 + Windows 上 closeout 恒红 + 带证据目录的提交会让 `test:changed` 直接 exit 2 并升级全量 → 四者叠加，红被常态化，最近三笔提交各留一两个红门。
2. **测试套件分辨不出真红。** 157 个失败文件里约六成是 Windows 假红、陈旧测试和台账漂移，真问题（schema、MCP 启动崩）淹没其中。
3. **单一真相靠人手回写。** registry、AUDIT-LOG、handoff、backlog、plan 各一份状态，写放大 77.8%，自稳工具又被符号漂移架空。
4. **schema 与启动清扫两处「隐式契约」。** 两个所有者 + 无归属判断的清扫，已经各出过一次事故。
5. **内核与领域代码混居。** 工具面、指令面、包体都被领域代码撑大。
6. **dev 态与出厂态不是同一棵依赖树。** 两份 lock 分叉 + 打包合并时「已存在不覆盖」+ 完整性门只查目录存在，三者叠加，测试、漏洞评估和复现都只对 dev 树成立。
7. **「承诺面」与「实现面」的漂移没有机械门。** 工具 schema 与提示词承诺的教程通道在实现里不存在；审批策略读写用两套名字；3 条 token 棘轮的新文件没登记；注释写 71 个工具、实际 124。这类漂移都靠人读出来。
8. **事件流与登记表的写入没有单一入口。** seq 由调用方各自分配，登记表各自覆盖写且读失败当空——都是「多个写者、没有仲裁」；启动清扫无归属判断是同一类。
9. **发布件没有身份。** tag、构建提交、验收树可以各不相同；重打不升版本号，更新通道就对已装用户失效；更新清单靠手工维护，没有门禁。

## 4. 建议的处置顺序（advice，未获发令不开工）

| 批 | 内容 | 体量 |
|---|---|---|
| A 止血 | 修 4 个 CI 静态门 + 前端 17 红（含 3 条 token 棘轮的两个肇事文件）+ silent-catch + UI-752/753 残留引用；给 `acceptance/**` 补影响图规则；`main` 加必需状态检查或 pre-push 钩子 | S–M，1 个包 |
| A2 数据与任务安全 | seq 分配收归 store 单点；终态落库显式 catch；14 处登记表统一原子写、读失败不当空；迁移失败阻断 + checksum + 迁移前备份；启动失败退出码分类；启动清扫加归属校验；致命异常日志同步写 | M，1–2 个包 |
| A3 出厂包与发布 | 重写根 lock 并加门禁；过滤器排除 `*.db*`；afterPack 重打前清残留、原生包整包解包；修构建戳架构映射（连测试一起改）；删 py-server 循环；更新清单由脚本生成并在上传前断言；更新器「已下载」状态不被轮询抹除、补 `download()` 测试；版本号单一真相；发 v0.0.6（从 tag 构建、要求 `desktop-ci` 绿、对着安装器验收——对外动作，需单独发令） | M，1–2 个包 |
| B 清噪 | 删/改 23 个 RS 陈旧测试与 4 个先红测试；重算 c52/c53 与基线快照；Windows pathname 类统一 `fileURLToPath` | M |
| C 结构与一致性 | schema 所有者归一（42 张表入迁移）；迁移入口收归后端；出厂包采用 core 自己的依赖树；外键策略统一；主进程异常处理器与 `main()` 兜底；health 加路由加载失败与写探针；主管加崩溃循环熔断；关停先排水；保留策略与库备份；审批策略两侧统一用规范名；`db.js` 先把 DDL 与项目 CRUD 分开；架构门禁覆盖动态 require | M–L |
| D 治理 | compact 正则修复 + `AUDIT-LOG` 归位；`AGENTS.md`/handoff/remaining-work-plan 对齐；registry 53 条 active 翻 reference；回写面收窄；删 OSS 发布链；签名政策页改口径；发布文档的产物表改由清单生成 | M |
| E 安全 | 决策 key 入 credential-store；env 剥离扩面；路径校验补 realpath；mobile-admin 不挂移动实例；依赖 audit 修复 + registry 统一；whisper 哈希；自动检查更新加开关；修默认预设的模型名 | M |
| F 产品向（需裁决） | 领域代码出核；工具面按已装包裁剪；内核提示的分析口径迁到领域包；教程通道要么实现要么删声明；首跑路径（未配模型前置拦截、`/projects` 入口、Windows 文案）；流式合帧；i18n；列表虚拟化；包体裁剪约 39%；清理服务器时代残留；同类工具收一个 std 包 | L |

## 5. 需要你裁决的事项

1. **个人稿件**：`petri-informal-paper.md` 自 12-02 起入库（`5ee206cc1`），仓库为 PUBLIC。如果是未发表稿件，需要尽早处置；彻底清除要改写历史。
2. **`main` 是否开分支保护 / 必需状态检查**（平台设置，属对外动作）。
3. **领域代码出核的节奏**（方向层）。
4. **本报告是否落 `acceptance/` 并登记 `AUDIT-LOG`**（当前只在仓库外）。
5. **修复批次的发令**（建议从 A 开始；A2 是数据与任务安全，建议紧随其后）。
6. **是否发 v0.0.6**（对外动作）：线上 v0.0.5 的 Windows 包不含 UI-752 的生产构建修复，同版本重打触达不了已装用户。建议先完成 A3 里的打包修复再发，从 tag 构建、要求 `desktop-ci` 绿、对着安装器做验收。
7. **whisper 的 GPU 变体怎么取舍**（范围裁决）：建议先裁掉 cuda / vulkan 变体（-282MB），Windows 上语音识别维持 CPU；要 GPU 加速时另立工作包显式选变体。理由是现在这两个变体随包但从不加载，纯属体积。

## 6. 附：本轮未覆盖

- macOS 复跑；macOS 双架构包里平台可选依赖是否齐全。
- 线上包内部没有解包核对（`g0-build-subject.json`、py-server、`petri.db` 是否同样存在；清单里的 sha512 未与线上 exe / DMG 实际比对）。
- 更新器的 `download()` 没有实机验证；「已下载状态被轮询抹除」是按代码路径推出来的，未运行。
- Windows 硬杀之后孙进程、Rscript、MCP、隧道进程的实际存活，未起进程验证；磁盘满未实测。
- 流式重渲染的实际帧耗时未实测（8.3 的结论来自调用路径阅读）。
- packaged 态的出网面只有代码路径结论（启动 5 秒后访问 github.com，之后每 15 分钟、聚焦触发），未抓包实测；8.3 的零外联结论只覆盖 dev 实例 + 空配置。
- 隐藏测试窗口的截图：8 次里 7 次超时，观感未做（也不由 Agent 代签）。
- `@napi-rs/canvas`（36MB）能否随 pdfjs 文本抽取路径移除，需运行验证。
- Windows 上凭据文件的实际 ACL 取决于数据目录的继承权限；本次只在临时目录做了探针，没有去读用户真实数据目录。
- 安全代理标注的其余待核项：`callMcpAppToolGenUi` 是否经审批链、`browser-connector` 白名单；主进程各 IPC handler 的入参校验未逐个审计。

## 7. 收口工具读数

深挖轮收口时重跑的读数（首轮读数：`next:suggest` MAIN-GREEN-FIRST-AID confidence 0.80、会话累计 728，已被下表取代）：

- `output:judge`：PASS（fit 3.62，model jev-1.13.0；`npm run` 入口在 Windows 上不可用，经直调脚本执行）。
- `next:suggest`：MAIN-GREEN-FIRST-AID（Jev confidence 0.81；候选 MAIN-GREEN-FIRST-AID / DATA-TASK-SAFETY / PACKAGED-RELEASE-FIRST-AID / GOVERNANCE-LEDGER-REALIGN）。
- `decision:session`：本轮 jev×1，会话累计 729。
- 仓库状态：`git status --porcelain` 0 行（全程未改，HEAD `6237f8024`）；无残留进程，3000 / 3001 / 9223 端口空闲。
- 收口时从 canonical 现读的位置：Q-MATRIX ✅95 / 🟡0 / 🔴0 / ⛔7 = 102（⛔ 为 C18、E11、G5、K10、K11、K12、L7）；母纲 §6.5 串行队列 13 项全部完成或已裁决；registry 60 条 active（work-package 类 4 条）；UI 台账 146 项：verified 141 / in_progress 2 / cancelled 3。

## 8. 深挖轮增量

本轮的分工：8.1 / 8.2 / 8.3 / 8.6 / 8.9 由主代理实测或脚本化度量；8.4 / 8.5 由代理取证、主代理逐条回读或实测复核。标【静态推导】的条目各环节源码已读、未运行验证。

### 8.0 对首轮的更正

| 首轮说法 | 更正 | 依据 |
|---|---|---|
| 迁移建 36 张表、后端自建 54 张、两边都建 5 张 | 迁移建 27 张；一次启动后共 69 张，其中 42 张只由运行时 DDL 建、没有迁移文件；重叠的 27 张全部由迁移先建，运行时 DDL 不改它们——唯一例外是 `projects` | 两个临时库逐表对比（列、索引、外键、建表语句） |
| 120 个工具契约 | 124（120 个无点名 + 4 个 `generate.*`） | 复跑 `a7b-tools.cjs`；`core/petri-server/agent-tools/registry.js:521` |
| `occt-import-js`、`infima` 零引用 | 不是零引用 | `core/petri-server/helpers/cad-exchange.js:55`（IGES 导入）；`frontend/src/styles/global.css:7` |
| 上手路径「无 first-run / onboarding 命名文件」 | 有两个组件（角色揭示卡、三步清单），问题在入口与文案 | `frontend/src/components/desktop/FirstRunRoleReveal.tsx`、`OnboardingChecklist.tsx` |
| 领域桶里的「水印 757 行」 | 是主题装饰，不是内容领域 | `frontend/src/components/common/GlobalWatermarkAI.tsx:1` |
| 安装包 473MB 的构成（未解包） | 已实测安装目录 1.4GB | 见 8.6 |

### 8.1 可靠性与正确性（主代理实测）

| 级 | 发现 | 证据 | 建议 |
|---|---|---|---|
| P1 | 后端在未迁移的库上启动 351ms 即崩；任何启动失败都用 77（端口被占码）退出，主管把它当端口冲突，不重试也不重启 | `core/petri-server/server.js:40-41`；隔离空库实测 exit 77，唯一日志 `[port-guard] bootstrap failed: "no such table: projects"` | 启动失败按类别用不同退出码；主管据码决定重试 |
| P2 | 42 张表没有迁移文件，列的演进靠运行时自愈 DDL，无版本、无回滚点 | 迁移后 27 张 → 启动后 69 张；差额含 `tasks`、`task_events`、`tool_jobs`、`datasets`、`analyses`、`users`、`copilot_*`、`agent_*` | 单一所有者：运行时建表收编为迁移 |
| P2 | 连 `projects` 表也不完全归迁移：迁移只建 6 列，另外 8 列（`is_public`、`user_id`、`modality`、`workspace_path`、`workspace_kind`、`ssh_host`、`remote_path`、`status`）与 2 个索引靠启动自愈 | 两个临时库对比；`core/petri-server/db.js:66` 注释「旧库加载期自愈加列」 | 并入迁移 |
| P2 | 「迁移先行」是 Electron 主进程的隐式顺序：先 spawn 迁移运行器、再起后端；独立启动后端或 MCP stdio 的路径没有这一步 | `src/main.js:631`；全新库跑 `src/migration-runner.js` 到 v29（exit 0） | 迁移入口收归后端自举 |
| 事实 | 69 张表里 10 张声明了外键，而后端连接 `foreign_keys = OFF` | 首轮证据 `core/petri-server/db/connection.js:25` | — |

### 8.2 结构与可维护性（主代理度量）

| 级 | 发现 | 证据 | 建议 |
|---|---|---|---|
| 事实 | 后端内部层级方向干净：`shared-backend` → `petri-server` 0 条反向边，`packages` 0 条反向边；759 个后端 JS 文件的 1,831 条字面量相对 require 里跨目录无环（唯一 1 个环在同一目录内） | `a3-structure.cjs` | — |
| P2 | 架构门禁的两条规则与实现两张皮：`.dependency-cruiser.cjs:8,11,49-53` 禁止 `core → src`（R3）与 `src → core/petri-server`（R5），但 `src/` 有 13 处用 `resolveCore()` / `path.join` 动态拼路径去 require 后端模块，`core/petri-server` 有 4 个启动文件反向 require `src/main/env-coordinator`。dependency-cruiser 只解析字面量，看不到这些边。实际闭包很小（最大 23 个文件），到不了 db 与启动清扫 | `src/ipc/ai-settings.js:25,37,50,63,75`、`src/telemetry.js:40`、`src/main.js:389,396`、`src/main/subframe-navigation.js:36`、`src/plugin-manager.js:91`、`src/plugin/installed.js:20`、`src/plugin/uninstall.js:36`、`src/plugin/paths.js:88`；`core/petri-server/{config,server,server-main}.js`、`mcp/oauth-provider.js` | 入口收口到一个显式桥接清单并让门禁检查它；`env-coordinator` 与被共享的 helper 下沉到 `shared-backend` |
| P2 | `core/petri-server/db.js` 是全仓扇入最高的文件：105 个模块依赖它，1,530 行、91 个顶层函数；加载期就执行自愈 DDL | `a3-structure.cjs`；`db.js:66-82` | 先把 DDL 与项目 CRUD 分开 |
| P2 | `agent-task-store.js`（1,290 行、50 个函数、22 个依赖方）把存储、保留清扫、轨迹/团队读模型聚合、进程内事件总线放在一个文件 | `agent-task-store.js:380-468`（清扫与续跑）、`:544-612`（读模型）、`:637-651`（总线） | 读模型与存储分离 |
| P2 | `helpers/tools-executor.js` 2,106 行 44 个分节：作业登记/取消、本地执行、SSH 远程编排、队列泵、重试、联邦分派至少 6 个可分离簇；`loop-orchestrator.js` 1,673 行 61 个分节，主循环里内联约 12 个横切机制 | 分节注释逐条清点 | 按簇拆模块；循环里的横切机制抽成中间件 |
| P2 | `core/petri-server/helpers/` 单层平铺 235 个非测试文件、4.37 万行（约为 `petri-server` 的 42%） | `a3-structure.cjs` | 按域分子目录 |
| P2 | 同类工具多份实现：`isPlainObject` 20 个文件各一份；`sanitize*` 40 处定义 / 25 文件；配置与策略读取器 29 处 / 28 文件；安全 JSON 解析 13 份；tmp+rename 原子写 18 个文件各写一份；`resolveDataDir` 6 处定义（规范实现之外 5 处在路由文件里本地重写）；`redact*` 11 处 / 8 文件 | `a3-structure.cjs` | 抽一个 `core/packages/std` |
| Minor | barrel 失真：`core/shared-backend/index.js` 42 个导出里 22 个名字在非测试源码中零引用（多数模块被按路径直接 require）；3 个模块只有测试引用（`result-studio-qualification` 371 行、`g0-capability-supply-chain` 27 行、`g0-security-permission` 18 行） | `a3b-barrel.cjs` | 删 barrel 或让消费者统一走它 |
| Minor | 没有统一的 logger 工厂，`console.*` 278 处 / 108 文件 | `a3-structure.cjs` | — |

### 8.3 前端体验与性能（主代理实机 + 度量）

实机条件：dev 栈 + 离屏测试实例 + 隔离临时数据目录，经 CDP 走查。

| 级 | 发现 | 证据 | 建议 |
|---|---|---|---|
| 事实 | 全新库可正常启动：迁移到 v29 → 后端 1,012ms 健康 → vite 2,102ms（热缓存）→ Electron 1,524ms CDP 就绪 | `live-walk-result.json` | — |
| 事实 | 首载（Network 先布防后 reload）：DCL 425ms / load 427ms；389 个请求（Script 366、Fetch 21），全部指向 `localhost:3000` 与 `:3001` | 同上 | — |
| 事实 | 7 个路由（`/`、`/projects`、`/extensions`、`/settings`、`/knowledge`、`/overview`、`/review`）0 控制台错误、0 警告、0 失败请求、0 个 ≥400 响应；空状态文案正常（如 `/projects`「创建第一个项目」） | 同上；唯一成功的截图 `/review` | — |
| 事实 | 出网面：约 130 次逐秒快照里，全部进程树只有 3 个回环监听（`127.0.0.1:3000/3001/9223`），零非回环连接。范围是 dev 实例 + 空配置 + 启动与 7 个路由；packaged 态的更新检查不在此范围内 | 同上 | — |
| P2 | 流式输出逐 delta 同步重渲染：每个文本/思考增量都 `replaceRun` → 同步 `emit`，`useSyncExternalStore` 的订阅方立刻重渲染；订阅方是 `SimpleChat.tsx`（1,876 行、93 个 hook）、`workspace-panels/LeftPanel.tsx`（整个左栏）、`CenterPanel.tsx`、`GeneratedFilesSurface.tsx`。store 与流客户端里没有任何合帧（rAF / 节流 / `startTransition`），消息行只有 `SimpleChatMessageRow` 做了 memo | `frontend/src/components/copilot/conversationRunStore.ts:126-134,153,439-456`；`copilotClient/agentTaskStream.ts`（合帧原语 0 处） | 增量按帧合并后再 emit，或用 transition 更新 |
| P2 | 偏好读取没有共享缓存：7 个模块各自 `GET /api/user/prefs`；一次进入 `/projects` 触发 `/api/data/projects` ×4、`/api/app/onboarding-status` ×2；回访 `/` 触发 10 个 API 请求 | `themes/ThemeProvider.tsx:110`、`hooks/useRoleRevealPreference.ts:18`、`hooks/useAutoModelPreference.ts:18`、`components/shell/DesktopShellProvider.tsx`、`desktop/CrashNoticeBanner.tsx:49`、`DesktopSettingsPanel/sections/{DesktopBehaviorPanel,MotionControl}.tsx`。dev 的 StrictMode 会把 effect 翻倍（`main.tsx:15`），生产约为其半。写入侧是 tmp+rename 原子写（`core/petri-server/helpers/user-prefs.js:91-93`），无丢失更新风险 | 单一 prefs store |
| P2 | `BackendStatusProvider` 的 context value 是每次渲染新建的对象，而轮询每 1s/5s 都 `setStatus(新对象)`，5 个消费文件每 5 秒跟着重渲染 | `frontend/src/components/backend/BackendStatusProvider.tsx:116-133,146` | `useMemo` + 内容不变不 set |
| P2 | token 契约 3 条红棘轮各只有一个肇事条目：`components/desktop/settings-redesign.css`（小字号 11 > 0、accent 3 > 0；UI-752 的新文件没有登记棘轮）与 `components/desktop/PluginStorePanel.tsx`（内联色值 9 > 8） | 单跑 `theme-token-contract.test.ts` 的失败明细 | 修文件或登记棘轮 |
| P2 | `fetch` 279 处 / 108 文件，只有 18 个文件带取消（AbortController/signal）、3 个用超时封装 | `a6-frontend.cjs` | 统一 fetch 封装带超时 |
| P2 | 三个一级页面没有任何标题元素（h1 / h2 / `role=heading`）：`/extensions`、`/knowledge`、`/review` | 实机 DOM 与源码一致（三个页面文件均无 h1/h2） | 接入页头标准件 |
| Minor | 5 处后端列表上限直接取客户端值、不设上限：`routes/files.js:230,282`（`limit=0` 即不限）、`routes/ai-agent/task-actions.js:373`、`routes/harness/notices.js:26`、`agent-tools/spawn-agent-tools.js:1025`；另有 19 处有钳制 | `a6-frontend.cjs` | 统一 `clampInteger` |
| Minor | 前端裸空 catch 18 处：`pages/project-workspace/BrowserPanel.tsx` ×4、`components/shell/DesktopShellProvider.tsx` ×3、`components/knowledge/useKnowledgeConsole.ts` ×3、`hooks/useResizableColumns.ts` ×2 等 | `a6-frontend.cjs` | 至少留痕 |
| Minor | 测试基础设施：Windows 上隐藏测试窗口的 `Page.captureScreenshot` 8 次里 7 次超时（`src/main/_window-create.js:105-110` 的注释已记此事）；隐藏窗的内容视口实测是 1602×1000（截图 1624×1014），不是 UI-410 设定的 1280×800（`outerWidth` 是 1300×811） | `live-walk-result.json` | 验收面尺寸与设定对齐 |
| 事实 | `setInterval` 29 处，所在文件均有 `clearInterval` | `a6-frontend.cjs` | — |
| 事实 | 桥接面：`window.petri` 与 `petriDesktop` 是同一表面、31 个顶层键；preload 静态计数 148 个 invoke、11 个 send、23 个 on | `src/preload.js`；实机 `Object.keys` | — |

生产包（`frontend/dist` 构建于 12-05 15:48，与 HEAD 一致）：

| 项 | 实测 |
|---|---|
| 首屏静态闭包 | 13 个 JS 文件 888KB（gzip 276KB）；入口 chunk 665KB（gzip 204KB），含 16 个动态导入点 |
| 首屏 CSS | 单文件 468KB |
| 懒加载 | 56 个 chunk，4.7MB（gzip 1.44MB）；最大 exceljs 908KB、Model3DScene 886KB、project-workspace 620KB |
| 其它 | 装饰水印 PNG 6 张约 5MB；`pdf.worker` 1.34MB；dist 合计 14.9MB |

本地加载场景下首屏体积不是网络问题；可优化点是入口 chunk 与 CSS 的拆分。

### 8.4 产品定位与上手（代理取证，主代理回读复核）

| 级 | 发现 | 证据 | 建议 |
|---|---|---|---|
| P2 | 提示词把模型引向不存在的通道：`read_page` 的 schema 承诺读 `/plugin/<id>/<slug>` 教程片段，`search` 的 enum 含 `plugins`；实现只处理 `/figcode`、`/docs`、`/blog`，其余返回 `unsupported url`，`search(scope="plugins")` 两个分支都不进、恒返回空；桌面规则块还明确指示模型用它 | `core/petri-server/agent-tools/tool-defs/browser.js:50-57,79-82`；`agent-tools/query-tools.js:120-172,214,252`；`helpers/desktop-agent-prompt.js:25` | 实现通道或删声明与指令 |
| P2 | 逐工具审批策略对 4 个 `generate.*` 工具静默失效并回落到 `allow`（读写两侧源码 + 纯函数实测）。设置页用 provider 投影名列出工具（`generate.image` → `generate_image`），策略就按这个名字落盘；执行侧用规范名查，`modeFor` 不做名字归一，查不到即 `allow`，外层 catch 也是 fail-soft allow。实测 `modeFor('generate.image', {tools: {generate_image: 'deny'}})` 返回 `allow`，而名字相同的 `workspace_exec` 返回 `deny`。同一处还让这 4 个工具的 category / sideEffect / riskTier 在设置页为 null；首轮记的 `quality:surface` 把 `generate.*` 报成「无契约/无 handler」也是这个根因 | `routes/ai-settings-api.js:274-277` ← `agent-tools/registry.js:632`；`agent-tools/agent-loop-control.js:453`；`agent-tool-interceptor.js:337`；`helpers/tool-approval-policy.js:99-103`；`registry.js:675-678` | 两侧统一用规范名 |
| P2 | 工具定义全量下发：124 个工具无条件注入每次请求，逐条合计 69,709 字符（描述 17,838 + 参数 40,708）；最小系统提示 4,658 字符——每轮请求里工具定义约占 94% | `registry.js:632`；`agent-runner.js:310-311`「工具全集对所有 agent 会话常开」；复跑 `a7b-tools.cjs` | 按已装领域包与 accessMode 裁剪 |
| P2 | 其中领域专属工具 32 条、20,176 字符（28.9%）：`model3d_*` 12 条、`computer_*` 9 条、语音视频 3 条、`generate.*` 4 条、svg 2 条、godot 2 条；另有 `result_*` / `artifact_*` 19 条 | 同上 | 随领域包出核 |
| P2 | 首跑路径断点：未配模型时欢迎页可以发送（只拦「未选项目」），后端直接进 agent 循环，失败归「硬不可降级」、原样暴露为任务失败；`welcome.tsx` 与 `SimpleChat.tsx` 里没有任何指向设置的代码，现有入口只有快捷键（`App.tsx:110`）、左栏齿轮（`AppRail.tsx:129`）和知识面板的一处按钮。三步引导清单只挂在 `/projects` 的零项目态，而 `/projects` 没有一级导航入口 | `frontend/src/pages/welcome.tsx:592`；`core/petri-server/routes/ai-agent/chat.js:83`；`helpers/model-fallback-policy.js:36`；`pages/home.tsx:747-756` | 未配模型时前置拦截并直达设置；给 `/projects` 一个入口 |
| P2 | 内核提示与规则仍是分析/科研口径，与「通用 agent」人设不一致；首屏文案也是 | `helpers/desktop-agent-prompt.js:26,28`（`run_tool`、R/Python Harness、「缺少科学判断」）；`agent-tools/agent-tool-policy.js:25-29`（内核策略层带 `.h5ad` / `.vcf` / `.bam` / `.fastq` 扩展名表）；`agent-tools/tool-defs/session.js:310`；`pages/welcome.tsx:52,54`（实机首屏即「晚上好，今晚想分析点什么」）；`pages/home.tsx:284` | 分析口径迁到领域包 |
| P2 | 内核反向依赖 Result Studio：运行器、系统提示装配、学习模块、插件加载器都直接引 RS 模块 | `agent-runner.js:119-120,652`；`helpers/system-prompt.js:183-240`；`agent-tools/learning.js:9-11`；`plugin-loader.js:30`；`core/shared-backend/index.js:53-56`；`execution-provenance.js:7` | 随出核解开 |
| 事实 | 五个领域（3D/CAD、SVG、视频/语音、computer-use、创作）都在内核静态注册，只有 `generate.*` 走内置包，内置包只有 1 个（`petri-pack-create`）；领域工具没有领域分类（`model3d_*` 归 `result-studio`、语音归 `vision`、godot/svg 归 `workspace`） | `registry.js:405-446`；`agent-tools/generate-tools.js:18-21`；`resources/built-in-packs/` | — |
| Minor | 默认预设自相矛盾：id 是 `deepseek-chat`，model 是 `deepseek-flash`，预设库里 DeepSeek 的模型是 chat / reasoner / coder | `core/petri-server/helpers/ai-settings.js:52-59` | 对齐 |
| Minor | 文案：Windows 上显示 `⌘K`（默认键是 `Mod+K`）；路径输入框占位符是 macOS 路径；引导清单写「设置 → 模型服务」，实际标签是「模型接口」 | `pages/welcome.tsx:401`；`lib/appKeymap.ts:62`；`pages/home.tsx:444`；`OnboardingChecklist.tsx:27`；`DesktopSettingsPanel/types.ts:61` | 改文案 |
| Minor | `agent-runner.js` 每轮先拼 2,715 字符的旧「Tool Calling 指南」，再被整段切掉，模型看不到 | `agent-runner.js:419-481` → `helpers/desktop-agent-prompt.js:6` | 删死段 |
| Minor | `scripts/validate-runtime-first-use.cjs` 只支持 macos-arm64；`agent-tools/tool-defs.js:8` 注释写「71 工具」，实际 124 | `:46-48` | — |

### 8.5 依赖与供应链、打包（代理取证，主代理实测复核）

| 级 | 发现 | 证据 | 建议 |
|---|---|---|---|
| P1 | 出厂包的后端跑在与 dev 不同的依赖树上：`core/petri-server` 声明 Express `^4.18.0`、dev 是 4.22.2；已安装 v0.0.5 的 `resources/core/petri-server/node_modules` 只有 better-sqlite3 一项，后端从 `resources/node_modules` 解析到 Express 5.2.1（body-parser 2.3.0）。两份 lock 的 133 个共有包里 33 个版本不同。测试全部跑在 Express 4 上；`body-parser@2.3.0` 的 HIGH 只在出厂包可达 | `core/petri-server/package.json:14`；已安装包 `resources/node_modules/{express,body-parser}/package.json` 实测；`build/afterPack.js:462`（合并时已存在不覆盖） | 打包态采用 core 自己的依赖树，或让 core 清单与根一致 |
| P1 | 根 `package-lock.json` 713 个条目里 83 个没有 `resolved` 和 `integrity`（生产 48 个），且磁盘上确实装着这些包——只按版本号钉住，哈希到安装时才向 registry 取。core 与前端的 lock 无缺失。lockfile 同时混两个 registry（npmjs 387 / npmmirror 243） | `a10-lock2.cjs`；样本含 `cross-spawn@7.0.6`、`extract-zip@2.0.1`、`debug@4.4.3`、`graceful-fs`、`async` | 重装重写 lock；加门禁「生产条目缺 integrity 即红」 |
| 事实 | dev 态（本机）在 Electron ABI 149 下直接 `require('better-sqlite3')` 失败：根与 core 两处的 `build/Release` 都是 v137，Electron 专用的 v149 只在根的 `bin/win32-x64-149/`。主进程靠 `src/migration-runner.js:21` 的 `loadDatabaseConstructor()` 选对二进制；而 `core/petri-server/db/connection.js:8` 是裸 require，所以 dev 态 core 的 db 模块只能跑在系统 Node 子进程里 | `ELECTRON_RUN_AS_NODE=1 electron.exe` 实测两处均 FAIL（不开窗口） | — |
| P2 | asar 重打后只把 `**/*.node` 标为解包：`onnxruntime.dll`（17.8MB）、`sherpa-onnx-c-api.dll`、`winpty.dll`、`winpty-agent.exe` 在 asar 头里是 packed。原生加载器能找到它们，只因为 `app.asar.unpacked` 里还留着 electron-builder 首轮的残留副本 | `build/afterPack.js:444`；已安装包 asar 逐项 `statFile` 实测；残留目录 sherpa 23MB、node-pty 22MB | 重打前清残留，原生包整包解包 |
| P2 | gitignored 的 `core/petri-server/petri.db` 随包出厂：已安装包里 405,504 字节、25 张表全空（本次无数据）。过滤器只排除 `.DS_Store`、`*.log`、`test*`；macOS 默认是开发者本机构建，本机库里有数据就会进发布件 | `electron-builder.yml:87-91`；`.gitignore:62` | 过滤器加 `!**/*.db*` |
| P2 | 打包完整性门只对 core 清单的名字做目录存在性断言，不覆盖传递依赖、版本与入口可解析性 | `build/afterPack.js:25-43` | 加版本与入口解析断言 |
| P2 | 幽灵依赖：`tiktoken` 被 require 但未声明未安装，恒走 chars/4 估算（上下文预算实际是字符估算）；`puppeteer` 被 require 但未安装，调用必抛 `MODULE_NOT_FOUND` | `core/petri-server/helpers/token-estimator.js:9`；`helpers/methods-export.js:245` | 声明并验证，或删死路径并改口径 |
| P2 | `extract-zip@2.0.1` 两个 HIGH 无上游修复，运行时可达（市场插件与 deep-link 安装）；现有缓解是路径闸与 symlink 条目拒绝 | `src/plugin/zip.js:23,31-38,72-77`；`src/main/install-deep-link-core.js:543-557` | 补 symlink 回归测试；长期替换 |
| Minor | `x-forwarded-for` 可伪造的限流键；`@electron/asar` 是幻影依赖；MDX 链是死配置；ABI 注释漂移（Electron 44.7.0 实际是 ABI 149） | `core/petri-server/routes/feedback.js:59-61`；`build/afterPack.js:285,426`；`frontend/vite.config.ts:179-186` | — |

### 8.6 安装目录构成与可裁剪项

已安装 v0.0.5（`D:\Program Files\Petri`）实占 1.4GB：

| 部分 | 实测 | 说明 |
|---|---|---|
| Electron 运行时 | ≈365MB | — |
| `resources/node_modules` | 393MB | 根 `dependencies` 整树第一份 |
| `app.asar.unpacked` | 235MB | 原生模块；其中约 87MB 是首轮残留 |
| `app.asar` | ≈173MB | `src` + 根依赖第二份 |
| `resources/core` | 150MB | petri-server 77MB + py-server 71MB |
| `resources/frontend` + icons | ≈30MB | — |

| 可裁剪项 | 体量 | 依据 |
|---|---|---|
| whisper cuda + vulkan 变体（两份） | 282MB | `core/petri-server/helpers/whisper-asr-worker.js:24` 不传 variant，恒加载 default；wrapper 的 README 写明 default 在 Windows 不支持 GPU |
| `resources/core/py-server/` | 71MB | `build/afterPack.js:328,359` 仍遍历已摘除的 py-server |
| `core/…/better-sqlite3` 的 build / deps / bin / src | ≈69MB | `afterPack.js:345-350` 整包拷贝；运行只需 lib + `.node`（≈2MB） |
| `resources/node_modules/better-sqlite3` | ≈46MB | 第三份副本，被 core 副本遮蔽 |
| node-pty 构建中间产物与 `bin/` | 每份 ≈17MB | 加载器硬编码 `build/Release` |
| whisper.cpp 源码树（两份） | ≈23MB | 随包 C++ 源码 |
| typescript（两份）、pdfjs-dist 的 `build/`+`web/` | ≈24–34MB | `helpers/code-graph.js` 只用 parser API；只用 pdfjs 的 legacy build |

合计约 550MB / 1.4GB（≈39%）。附带一个功能层面的事实：Windows 上本地语音识别恒走 CPU 构建，`useGpu: true` 传给的是 CPU 版原生包，GPU 变体随包但从不加载。

### 8.7 可靠性深挖（代理取证，主代理回读源码并复跑实验）

| 级 | 发现 | 证据 | 建议 |
|---|---|---|---|
| P1 | 子代理结束后，父任务后续事件对在线订阅者不可见：`child_finished` 用子任务自己的末 seq + 1 写进父任务的事件流，而父任务的 `_emit` 用自己的内存计数。子任务事件比父任务多时，订阅者水位被抬到父任务尚未到达的 seq，之后父任务的增量与 `run_terminal` 都查不出来；审批请求走同一事件流，用户看不到审批卡，任务挂起。子任务事件较少时则每个后续事件都撞唯一约束再重分配（seq 漂移，每条一行 WARN） | `core/petri-server/agent-runner.js:225-243,994-996`；`routes/ai-agent/events.js:150-154,193-196`；`mobile-gateway/agent-ws.js:121-126,212-217`；`frontend/src/components/copilot/copilotClient/agentTaskStream.ts:334`。复跑 `a5-seq.cjs`：子任务末 seq=9 → `child_finished` 占父流 seq=10，父任务随后 5 个事件（含 `run_terminal`）对在线订阅者返回空；对照组 5/5 重分配 | seq 分配收归 store 单点，调用方不再传 seq |
| P1 | 任务终态落库失败被空 catch 吞掉，任务永久停在 running；接口返回 200、界面一直转圈、零日志【静态推导】。触发条件是数据库写失败（磁盘满、锁超时、IOERR），全仓没有 `SQLITE_FULL` 处理；对账器只扫 tool_jobs | `core/petri-server/agent-runner.js:924-1016,237-242`；`helpers/stale-running-reconciler.js:43` | 终态落库显式 catch、留痕并重试；对账器扩到 tasks |
| P1 | 迁移失败静默放行：主进程只 `console.error` 就继续启动（打包态看不到这行日志），后端随即在旧 schema 上启动。迁移运行器本身逐文件事务、失败抛错（没问题），但只比 `MAX(version)`：缺中间行永不补跑、库版本高于代码无检测、已应用文件被改写无 checksum | `src/main.js:686-692`；`src/migration-runner.js:72-73,91` | 失败即阻断并弹原生对话框；逐版本核对加 checksum；迁移前备份 |
| P1 | 登记表「非原子写 + 读失败当空 + 下次写覆盖」，领域包 / 插件 / MCP 配置等 14 处 JSON 存储同族：文件一旦被截断，读成空，下一次写就把整份清单覆盖成只剩新条目 | `core/shared-backend/pack-registry.js:23-37,49-53`；`src/plugin/installed.js:105`；`core/petri-server/helpers/{mcp-settings.js:241,ai-settings.js:83,102,decision-config.js:208,227,skill-registry.js:469,489,feature-flags.js:75,keymap.js:60,runtime-policy.js:64,trust-policy.js:136,mcp-tool-policy.js:108}`。全仓 `writeFileSync` 125 处 / 82 文件，同文件有 `renameSync` 的只有 22 处 / 18 文件。复跑 `a5-atomic.cjs`：3 个已装包的登记表被截断 → 读成空 → 再装 1 个包后清单只剩这 1 个 | 统一原子写；读失败保留坏文件并报警，不当空 |
| P2 | 致命异常条目从不落盘：`uncaughtException` 处理器发起异步 `appendFile` 后立即 `process.exit(1)` | `core/shared-backend/error-log.js:104-105,156-162`。复跑 `a5-exit-log.cjs`：uncaught 0/6 落盘，对照 unhandledRejection 6/6 | exit 前同步写 |
| P2 | 运行时 DDL 一整块共用一个空 catch，吞错后跳过同块剩余语句；注释自己写着「不以吞错方式放行」 | `core/petri-server/db/schema.js:452-502`（tool_jobs 块，末行 `} catch {}`）。实测存量库 `ack_token` 重复时 `initSchema` 不抛错而 tool_jobs 缺 7 列、`execution_targets` 表不存在；现实触发是块中途 BUSY / IOERR | 只吞 duplicate column，其余记日志 |
| P2 | IPC trace 只写不读不淘汰：每个 rid 一条记录，主进程里的 Map 无上限 | `core/shared-backend/ipc-trace.js:9-34`；`src/ipc/_ipc-trace.js:33`；`clearTraces` / `getTraceTimeline` 生产零调用。实测 20 万次调用留存 137MB | 全局 LRU |
| P2 | 健康判据假绿：health 只跑 `SELECT 1`，路由模块加载失败只 warn，主进程见 200 就开窗 | `core/petri-server/routes/index.js:14-18,127-133`；`src/main.js:708` | health 加 routesFailed、写探针、磁盘余量 |
| P2 | 后端主管没有崩溃循环熔断，也没有挂起检测：退避封顶后无限重启；ready 标记发出后不失效 | `src/owned-backend-supervisor.js:48-62`；`core/shared-backend/ready-signal.js:26-28` | 时间窗内超次即停并通知 |
| P2 | 关停是硬杀：Windows 上 `child.kill()` 即 TerminateProcess，不等退出；后端先注册的信号处理器立即 exit，使收尾逻辑在 SIGTERM 上不执行；后台进程退出后继续存活，重启后无法 `process_stop` | `src/owned-backend-supervisor.js:119-131`；`core/petri-server/db/connection.js:98-99`；`server-main.js:245-287`；`agent-tools/workspace-tools.js:1345-1346`；`helpers/process-lifecycle.js:81,96` | 退出前先调排水端点；后台进程 pid 落盘 |
| P2 | 保留策略缺口：15 张表零 DELETE（`agent_audit`、`chat_audit`、`decision_log`、`incidents`、`funnel_events`、`ai_usage`、`tasks`、`context_checkpoints`、`loop_runs` 等）；日志无轮转；`petri.db` 没有任何自动备份，而迁移含 DROP / 重建；用户可配的留存只产计划不执行 | `src/main/backend-proc-manager.js:75,98-110`；`core/petri-server/helpers/tool-jobs-retention.js:85-87`；`helpers/data-retention.js:158-176`；`core/petri-server/cache-manager.js:508-532` | — |
| P2 | 全量回放同步阻塞事件循环：13 处 `getAgentTaskEventsSince(…, 0, 1e6)`，最热一处每次放权自动通过都全量回放，只为取末 seq | `core/petri-server/agent-tools/agent-tool-interceptor.js:227`；`agent-task-store.js:852-919`。实测 20 万行时单次回放 287ms、终态合并 934ms，水位增量读 0.11ms | 末 seq 用 `MAX(seq)` |
| P2 | `main()` 没有兜底 catch：未捕获 rejection 时不出窗口，而单实例锁让再次启动只去聚焦那个不存在的窗口【静态推导】 | `src/main.js:882,201-215` | `main().catch(弹框 + exit)` |
| P2 | 一次性建表先置标志后建表：首次失败即整个进程生命周期缺表 | `core/petri-server/helpers/user-facts.js:22-25`；`chat-summary.js:20-23` | 成功后再置位 |
| 更正 | `crashReporter` 在场（不上传），首轮「主进程没有 crashReporter」有误；缺的是 `uncaughtException` / `unhandledRejection` 处理器 | `src/main/crash-guard.js:79-84` | — |
| 事实 | 迁移逐文件事务，失败整文件回滚；退出守卫顺序正确，取消退出不拆后端和终端；主进程不写 tasks / task_events，seq 冲突来自后端进程内的多个写者；WAL 下自动提交约 0.045ms/次 | `src/main.js:916`；`src/ipc/terminal.js:365`；复跑 `a5-mig.cjs` | — |

Minor（代理取证）：自动重试是死代码（`scheduleAgentTaskRetry` / `getRetryableTasks` 零调用，`routes/ai-agent/resume.js:12` 注释所说的链路不存在）；通知先于落库（`agent-task-store.js:935-936`）；`synchronous` 未显式声明（新库首次连接为 FULL，重开为 NORMAL）；第二条连接绕过连接策略（`agent-task-store.js:246-251` 缺省外键 ON）；OB-003 指标大半是死数；`flushLogs()` 是空操作；第二实例会覆盖崩溃标记（`src/main.js:113` 早于 `:201-204`）；DDL 不只在启动期（`helpers/memory-lifecycle.js:36-55` 每次调用都跑）；schema 门禁近乎空转（`scripts/verify-schema.js:86-98` 只手工列 5 张表）；定时器实数是 `setInterval` 20 处 / 18 文件（首轮口径 14 / 12）；用户工作区 `.petri-agent-tmp/*.log` 无 TTL。

### 8.8 发布与交付链深挖（代理取证，主代理用源码与只读 git / `gh` 查询复核）

| 级 | 发现 | 证据 | 建议 |
|---|---|---|---|
| P1 | 线上 v0.0.5 的 Windows 安装包、tag、本机验收树是三个不同的提交：tag `v0.0.5` 指向 `280e24c89`（12-03 的版本号提交）；线上 `Petri-0.0.5-x64.exe` 由 run `47364289196` 从 `a9f356af8`（12-04）构建；本机已安装的树是 `67d17208b`（12-05 的本地构建覆盖了安装目录：应用文件修改时间是 12-05 14:50，卸载器仍是 12-04）。线上包不含 UI-752「生产构建整文件丢失」的修复（`b30b0b60c`）和 UI-753；所谓「装包已同步 / 实机验收 PASS」验证的是被覆盖后的树 | `gh run view 47364289196`；`git rev-parse v0.0.5^{commit}`；已安装包 `resources/g0-build-subject.json`；`release-windows.yml:28` | 发 v0.0.6：从 tag 构建、CI 绿才发，验收对着安装器做 |
| P1 | 同版本重打触达不了用户：更新器只在版本号更大时才提示。v0.0.5 的 exe 至少重打 5 次（首个 12-03 的包缺 core 依赖），装了早先包的用户 `hasUpdate: false` | `src/windows-release-updater.js:84`；`src/macos-oss-updater.js:121` | 重打必须升版本号，写进 runbook |
| P1 | `main` 的 CI 连续三次红，而发布 workflow 直接从 `main` 构建且没有任何门 | `gh run list --workflow desktop-ci`：`6237f8024`、`b30b0b60c`、`67d17208b` 均 failure；`release-windows.yml:8,28,41-42` | 发布前置门：该 commit 的 `desktop-ci` 必须 success |
| P2 | 「已下载」状态会被后台轮询抹掉：下载完成后切走 ≥5 分钟再切回，或等满 15 分钟，`backgroundCheck` 再调 `check()`，后者无条件把 `downloadedPath` 置空；之后点「安装」报「请先下载更新」，而界面在已下载态只给安装钮【路径确定，未运行】 | `src/ipc/auto-update.js:139-181`；`src/windows-release-updater.js:84-97,147`；`frontend/src/hooks/useAutoUpdate.ts:76-81` | 版本相同时保留 `downloadedPath` |
| P2 | 更新清单 `latest-win.yml` / `latest-mac.yml` 没有任何生成器，是手工文件：仓库里只有注释、更新器和测试提到它；electron-builder 对 NSIS 生成的是 `latest.yml`；workflow 不上传清单（线上清单的上传时间比安装包晚一天）。唯一实现 size + sha512 校验的脚本绑在已退役的 OSS 路径上且只支持 mac。本次线上清单与资产自洽，但没有门禁保证 | `git grep latest-win.yml`；`release-windows.yml:57`；`scripts/publish-macos-oss.mjs:45-58`；`electron-builder.yml:63-66` | 从产物生成清单，上传前断言 |
| P2 | Windows 更新器的 `download()` 没有测试，也从未做过实机验证：测试只有解析、`check()`、`install()` 三个；端到端证据只验证了 `check()`；轮询、并发、通知没有任何行为测试 | `test/windows-release-updater.test.mjs:33,39,60`；`acceptance/update-feed-github-releases/RELEASE-EVIDENCE.md:18-23` | 补下载成功、size 不符、sha512 不符三个用例 |
| P2 | 自动检查更新没有用户开关，启动时还发两次请求：打包态启动 5 秒后必访问 github.com，之后每 15 分钟一次，窗口聚焦（≥5 分钟间隔）也触发；首个聚焦事件与 5 秒定时器各查一次，各触发之间没有并发互斥。这是 packaged 态固定的出网点，设置里没有披露 | `src/ipc/auto-update.js:22-24,137-139,167-181` | 加开关；合并启动期的两次 |
| P2 | 产品版本号没有单一真相：界面显示的版本读 `frontend/package.json`，更新器的比较基准是根包的 `app.getVersion()`，`release-contract.json` 与测试里另有一份字面量；现有的 version-parity 门检查的是 schema 版本 | `frontend/vite.config.ts:146,151`；`src/ipc/auto-update.js:70`；`release-contract.json:3`；`test/block522-release-contract-alignment.test.mjs:19` | vite define 改读根包，加 parity 断言 |
| P2 | 已退役的 OSS 发布链仍在仓库，挂在看起来像正式入口的 npm scripts 上 | `package.json:39-41`（`release:mac:prepare` 会先跑 `npm run check`）；`scripts/publish-macos-oss.{mjs,sh}`；`docs/macos-oss-auto-update.md:79-94` | 删除 |
| P2 | 对外的签名政策页以现在时声明已签名，而 workflow 没有签名步骤、资产未签名 | `docs/releases/code-signing-policy.md:7,18`「uses SignPath for Windows code signing」 | 标注「申请中，尚未生效」 |
| P2 | 发布文档里的三个产物大小与线上全部不符，并漏记 12-04 的两次重打；没有任何门禁对账 | `docs/releases/v0.0.5.md:11-13`；`gh release view v0.0.5` 实测 250,359,366 / 255,530,105 / 473,390,556 | 由清单或 API digest 生成产物表 |
| P2 | 崩溃与首启失败面的缺口：崩溃横幅依赖后端可达（fetch 失败被 catch 吞掉）；后端 20 秒未就绪则弹模态框后退出，没有安全模式或导出诊断入口；主进程自身日志不落盘（`console.error` 在打包态丢失）；minidump 只列不删；没有 `render-process-gone` 处理器【末项静态推导】 | `frontend/src/components/desktop/CrashNoticeBanner.tsx:49-67`；`src/main.js:710-719`；`src/main/backend-proc-manager.js:160-172`；`src/main/crash-guard.js:56-75` | — |
| P2 | 数据库路径的回退值指向安装目录内的出厂库：正常路径由环境变量注入没问题；未继承环境变量的调用方会静默打开那个空库，而卸载会整目录删除 | `core/petri-server/config.js:54`；`src/main/env-coordinator.js:313`；NSIS `uninstaller.nsh:187` | 打包态回退改为报错 |

Minor：测试钉死了错误的架构映射（`test/g0-qualification-packaged.test.mjs:60` 断言 `normalizeBuilderArch(0) === 'x64'`），修 `build/afterPack.js:7` 时必须同步改；`dist/Petri-0.0.5-x64.exe`（397KB）是不含应用负载的 silent NSIS 壳，不可用也不应执行（475MB 的 `.nsis.7z` 已生成但未嵌入）；macOS 兜底 workflow 按 tag 名判 prerelease，而 GitHub `latest` 不含 prerelease，rc 无法经默认 feed 分发【静态推导】；`scripts/g1-release-smoke.mjs` 没有接入任何发布环节；下载的安装包落在「下载」目录且从不清理（`src/ipc/auto-update.js:71`）；`release-windows.yml:13` 的 tag 默认值硬编码为 `v0.0.5`；`app-update.yml` 是无人消费的死资源。

核实为无问题（代理逐项验证）：线上清单的 size 与资产一致，`SHA256SUMS-*` 与 GitHub API 的 asset digest 一致；v0.0.5 是 annotated tag，指向的 commit 版本号是 0.0.5；`compareVersions` 对前导 `v`、预发布号、不等长的处理正确且有降级保护；updater 持有的窗口代理在窗口重建后仍有效；electron-builder 不会自行发布；卸载默认保留用户数据。

### 8.9 重复率

jscpd（项目同参数）：550 簇 / 5,892 行 / 239,669 行 = **2.46%**（token 2.84%，1,228 个源文件）。重复不是系统性问题；8.2 里的「同类工具多份实现」单份都很小，达不到 jscpd 阈值。

### 8.10 门禁与测试（主代理实测）

| 级 | 发现 | 证据 | 建议 |
|---|---|---|---|
| P2 | `test:changed` 对最近两笔 UI 提交的预览直接 exit 2：`acceptance/ui-752/EVIDENCE.json`、`acceptance/ui-753/EVIDENCE.json` 没有登记影响图规则。现有规则是按工作包逐个登记 `acceptance/<包>/**`，新包不登记就 fail-closed，`--run` 随即升级为全量 Node / 前端检查（分钟级且恒红）——提交者只能绕过。这是「红被常态化」的一个机械成因 | `node scripts/test-affected.mjs --json --base=67d17208b` 实测 exit 2；`test/impact-map.json:12,31,49,64` | 给 `acceptance/**` 一条通配的零测试规则，或让证据目录的登记随工作包模板自带 |
| P2 | 影响图漏邻域：上述计划选了 86 个测试，含当前 7 个红文件里的 3 个（`EditorialRhythm.test.ts`、`theme-token-contract.test.ts`、`ModelSelectorControls.test.tsx`），但不含被 UI-753 弄红的 `SettingsSpeechSection.hk01.test.tsx`，也不含 `V1UAccentSemantics.test.ts`、`EndpointMainTable.test.tsx`、`McpAppCard.test.tsx` | 同上 | 按目录前缀而非文件名映射邻域测试 |

### 8.11 安全待核项补核（主代理实测）

| 级 | 发现 | 证据 | 建议 |
|---|---|---|---|
| P2 | Windows 上 `mode: 0o600` 不生效：实测写出的文件 `stat.mode` 是 666，访问控制完全继承父目录。API Key（`ai-settings.js`）、凭据库（`credential-store.js`）、AES 密钥文件（`mcp-env-crypto.js`）都靠它「保护」；全仓没有任何 ACL 处理。保护强度因此取决于数据目录的继承权限，而不是代码 | `core/petri-server/helpers/ai-settings.js:84,103,320,468,485`；`credential-store.js:72-75`；`mcp-env-crypto.js:45`；`files-registry.js:57`；临时目录探针 | Windows 上显式收紧文件 ACL，或在文档里如实说明 |
| 事实 | preload 桥不做入参校验：148 个 invoke 包装都是显式列参（没有 `...args` 透传），只有 1 处带内联校验；全局守卫只验 sender，不验 payload。防线在主进程各 handler，本次未逐个审计 | `src/preload.js`；`src/ipc/_ipc-trust.js:123-147` | — |
