---
name: petri-dev-infra
description: Use Petri development infrastructure when starting or resuming a session, before claiming a work-package closeout, verifying UI work against the dev Electron stack, checking workspace hygiene, authoring or validating product Skills, or delegating tasks to subagents. Self-contained toolkit bundled in this folder scripts, templates, principles, and a PORTING guide for reuse in other repos.
---
> 归属（2026-12-15 H5 新结构）：**共享** — 流程/脚本/模板工具包，`PORTING.md` 说明可复制到内核仓/其他宿主；npm 命令/paths 为 Petri 宿主实例。


# Petri Dev Infra（开发基础设施 · 自洽工具包）

只固化流程与判据，永不固化状态类事实（状态只活在 canonical 文档）。

## 资产地图

`PORTING.md`（跨仓库复用）· `scripts/`（workspace-state / hygiene-check / closeout-gates / normalize-eol）· `dev-verify/`（lib.cjs 四原语 + flows/；**无可见窗口纪律 canonical**）· `templates/delegation-contract.md`（**委派契约 canonical**）· `references/DEV-DECISION-TOOLS.md`（**G7 canonical**）· `references/DEBUGGING-ATTRIBUTION-DISCIPLINE.md` · `references/JEV-CLOUD-PROVISIONING.md` · `references/FILE-TREE-POLICY.md` · `references/PRODUCT-PRINCIPLES.md`（随包速查，冲突以宿主 `AGENTS.md` 为准）。`package.json` 接线 `state / hygiene:check / closeout / verify`；产品 Skill 工具（`skills:check / scaffold`）是产品轨道，不在本包。

## 开始或恢复会话

- 先跑 `npm run state`（分支/WIP、AUDIT-LOG 未决 🔴 先处理 🟢 评估、active 工作包）；与 canonical 冲突以 canonical 为准——本命令是聚合呈现，不是第二真相源。
- **预授权连续工作**（2026-09-20 裁决）：用户预授权时跳过「汇报后等裁决」，启动三步后直接开工；遇到新依赖/破坏性操作/范围变更/质量红线才停下。无预授权默认汇报后等裁决；两种模式 closeout 与回写纪律相同。

## 宣称收口之前

- 跑 `npm run closeout`（聚合门链，门数以 `package.json` 的 closeout 脚本现读；本包专项门 `--gate <npm-script>`）。可执行清单 → `.agents/skills/petri-project-governance/references/STAGE-CLOSEOUT-CHECKLIST.md`（**G3 canonical**）。
- **定向语义**（BLOCK-272 · 2026-10-27 用户裁决）：默认 closeout 只校验改动相关面——arch/knip 域可 SKIP（fail-open：状态缺失/损坏/锚点不可达即全量；SKIP 不算 PASS）；**`closeout:full`（--force-full）是冷启动全量转义**（发布前/CI/锚点存疑）。`--report <npm-script>` 在阻塞门后执行，只进摘要不改退出码。
- 门禁全绿是**必要非充分**条件：canonical 回写（工作包 / roadmap / handoff / AUDIT-LOG / ui-audit 台账）仍单独完成；其他线红旗如实登记归属。
- 收口提交后打进度快照标签 `git tag -a snapshot-YYYYMMDD`（同日第二个加 `-2`）；`v0.0.1-rc.*` 只在更替候选版时动。
- 产品验收证据重打期间仓库必须完全静默：HEAD 前进即 source binding 失效；期间只做只读核对与仓库外写入。

## dev 栈上验证 UI 工作

- **无可见窗口纪律**（canonical → `dev-verify/README.md`）：验证不靠 `npm run dev` 主窗；无窗口栈 = `core/petri-server` :3001 + vite :3000；UI 腿只用 `bash scripts/start-test-instance.sh`（离屏、禁 `--onscreen`），跑完立即 kill；**Agent 脚本一律不得设置 `PETRI_TEST_ONSCREEN`**（门禁 `test/live-window-policy.test.mjs`）；截图失败如实记 `screenshot_unavailable`，不得靠开窗换证据；经 CDP 触发会 `main.show()` 的操作后立即终止测试实例；后端改动后必须重启 backend。
- **dev 栈就绪三面齐**：vite :3000 + 后端 :3001 + CDP 页面；只打后端 API 不构成 UI 在场证据。起栈须认 `[dev-electron]` 日志指纹（cwd 陷阱）；黑屏恢复=`cd frontend && npm run dev` 等 :3000 后主窗 `location.href` 重导航。细节见 `scripts/restart-dev-stack.sh` 头注释与 `dev-verify/README.md`。
- 建 flow 从 `dev-verify/flows/_template.cjs` 拷贝，用 `dev-verify/lib.cjs` 原语；`npm run verify -- <flow>`；证据 JSON/PNG 落 `acceptance/`，断言不可编造。
- **无人化验收阶梯**（2026-09-10 裁决）：①CDP 够得着 → dev-verify flow；②够不着 + 影响低 → 诚实分级、维持 `in_progress`，不补拍形式截图；③够不着 + 影响高（原生对话框/OS 权限）→ OS 级自动化，人工只兜底；④人测兜底 → Agent 先自动产出测试路线（步骤/输入/预期/证据点），人实测确认；证据 = 路线原文 + 人的确认记录。

### 平台与脚本纪律（Windows/中文实机）

多行脚本落盘执行（`.cjs`/`.ps1`），禁内联长逻辑 · `.ps1` ASCII-only、跨进程中文 base64 · spawn 参数上限（Win ~32KB / Linux 128KB）→ 大载荷 stdin 分块 · CodeMirror 注入用 `cm.focus()` + `execCommand('insertText')` · 写完脚本先 `node --check` · 原生弹窗不信任前台（EnumWindows + hwnd 直投）· **换行漂移最隐蔽**（`git diff` 看不见）——SHA 逐字节门禁恒红先 `git ls-files --eol`，再 `normalize-eol.mjs --write`（`hygiene:check` 检项 3）· 基线对照可逆性只对已提交内容成立（回退前看全量 `git status`，恢复后内容断言核验）· Windows 测试债四类固定因根（tar 盘符 `--force-local` + 回查生产代码；`new URL().pathname` → `fileURLToPath()`；better-sqlite3 EPERM teardown 容忍；契约漂移伪装环境债）· git-bash 禁写 `>nul 2>nul`（会造仓库根 `nul` 文件），用 `>/dev/null 2>&1`，**勿把 nul 加进 .gitignore**。

## 端口与后端实例纪律（双端唯一标准源）

- dev 后端唯一 spawner = Electron main：绑不上 exit 77（零 DB 副作用）+ supervisor 对 77 不重试 + main 经 `/api/health`（instanceId/pid/dataDir）判定 attach 或 spawn；唯一测试实例入口 `bash scripts/start-test-instance.sh`（CDP 9223 离屏）。面板状态与 REST 不一致先核对 :3001 监听者归属 + `/api/health` 对账。
- 反向隧道「一机一口」登记制（改端口两端同批 + 互报 probe）：Mac 2234（公网 8443）、Windows 2233（公网 8442）；ECS frps 另有 6022 Dell SSH、8787 Dell RStudio、3001/3002 Dell 旧服务。长连接隧道必须绕开代理 TUN（`IP-CIDR,<ip>/32,DIRECT,no-resolve`），健康判据 = 子进程存活 >15 分钟。
- 清场杀进程必须可解释可豁免（excludePids + 打印 pid/签名）；跨端动隧道前先查表、`ss -tlnp` 确认占用者、互报 probe（对端 `/api/mobile/status` 期待 401）；跨端自签 CA 用 `NODE_EXTRA_CA_CERTS`。

## 保持工作区干净

`npm run hygiene:check` 报告：死符号链接、临时残留、换行漂移、**符号链接检出退化**（索引 120000 但工作区普通文件）、文本源码控制字节；只报告不代删。桥退化修法：`git config core.symlinks true` + `git rm -r --cached <桥目录> && git checkout -- <桥目录>`。未跟踪的他包 WIP 只列出，绝不清理、绝不误入本包提交。

## 远程库自动同步（双端托管）

**拉自动、推不自动**：`scripts/auto-sync-remote.sh` 仅 fetch + 纯落后 ff-only；双方分叉只登记 `.petri-dev-user-data/auto-sync-events.log` 待裁决，绝不自动 rebase/push/stash；脚本禁写 AUDIT-LOG；会话启动对账 events。Windows=计划任务 `Petri-AutoSync`，Mac=`scripts/auto-sync-mac-setup.sh`；细则见脚本头注释。

## 编写产品 Skill

`npm run skills:scaffold -- --scaffold <id> --name "<名称>"` → `resources/skills/manifest.json` 登记 → `npm run skills:check` 全绿。两轨不混：产品 Skill（`skill.json`）住 `resources/skills/`；Agent 实践资产（`SKILL.md`）住 `.agents/skills/`。

## 委派子 Agent

按 `templates/delegation-contract.md` 填任务书（填不满即不该委派）；子 Agent 完成声明不构成收口——主 Agent 复核 diff + 复跑验证后才可集成宣布。

## 调试与归因 · 红绿先行（HK-01）

- 测试红/构建炸：按 `references/DEBUGGING-ATTRIBUTION-DISCIPLINE.md`；「回归→门禁」canonical 见 `petri-project-governance/SKILL.md`。
- **先落失败测试再写实现**（红→绿证据随收口笔录留痕）；豁免四类：纯重构 / 纯类型与纯治理文档批 / 探索性 PoC / 无法单测的实机面；不加新机械门禁（评审中第二次缺失才评估机械化）。

## 开发时决策建议（Jev/Laya）

- **到点即跑**（2026-09-23 裁决）：时点表、命令、`--supply=cloud` 与红线 → `references/DEV-DECISION-TOOLS.md`（**G7 canonical**）；零建议/降级如实记录不是故障；建议只附加；cloud 配不出来按 `references/JEV-CLOUD-PROVISIONING.md` 诊断。
- **下一步提示**：每次任务完成按 `.agents/skills/petri-project-governance/references/NEXT-STEP-BRIEF.md`（**G1 canonical**）；阶段收口后下一阶段提示落档见 `NEXT-PHASE-PROMPT-HANDOFF.md`（只落档不自动发令）。
- **透明标签**：收尾标 `〔skills: … · jev×N〕`，N 取 `npm run decision:session` 本轮重跑值——**复用上一轮数字即违规**。

## 后台任务等待纪律（2026-09-20 裁决）

禁 sleep 盲等：后台任务由通知/退出码驱动；长任务 `npm run task:run` + `task:wait --timeout-ms`（exit 124=超时、125=状态未知非成功），exit.json 才是真相；**关键门禁（closeout / test:changed）一律前台跑**；每个等待有 deadline，超时 = 未知/未完成。

## AUDIT-LOG 自动精简（2026-09-20 裁决）

`npm run audit:compact` 幂等：处理记录每包只留最新一条 + 最新 5 条兜底，淘汰行原文追加 `docs/archive/checkpoints/`，待处理项全量保留；50KB 硬阈或跨月触发须先跑再开主线；跑完 `npm run docs:check`。

## 代码质量门禁纪律（BLOCK-105）

quality:secret fail-closed（fixture 走 `scripts/secret-scan.mjs` 白名单，禁静默放宽）；quality:arch R1–R5（细则见 `docs/block-105-code-quality-governance-plan.md`，新跨层桥登记 pathNot 留痕）；quality:lint 抑制基线棘轮（**新增违规即红**，存量只缩不放；新违规三分类=真缺陷修/化石删/误报豁免，豁免 `--suppress-all` + reason，**禁止全局关规则**）；quality:types 全量 tsc fail-closed（禁用 any/@ts-expect-error/关配置）；`quality:knip:check` 按 `test/knip-baseline.json` 逐键棘轮（exports/types/files 新增即红；清理后 `--update` 下调），`quality:knip`/`quality:baseline` 只读报告。

## 复用到其他仓库

读 `PORTING.md`；原则速查 `references/PRODUCT-PRINCIPLES.md`（非 canonical）。
