---
name: petri-dev-infra
description: Use Petri dev infrastructure for session start/resume, work-package closeout, dev Electron UI verification, workspace hygiene, product Skills authoring/validation, or subagent delegation. Self-contained toolkit: scripts, templates, principles, PORTING guide.
---
归属（2026-12-15 H5 新结构）：共享


# Petri Dev Infra（开发基础设施 · 自洽工具包）

只固化流程与判据，永不固化状态类事实（状态只活在 canonical 文档）。

## 资产地图

`PORTING.md` · `scripts/`（workspace-state / hygiene-check / closeout-gates / normalize-eol）· `dev-verify/`（lib.cjs + flows/；无可见窗口 canonical）· `templates/delegation-contract.md` · `references/DEV-DECISION-TOOLS.md`（G7）· `references/DEBUGGING-ATTRIBUTION-DISCIPLINE.md` · `references/JEV-CLOUD-PROVISIONING.md` · `references/FILE-TREE-POLICY.md` · `references/PRODUCT-PRINCIPLES.md`（冲突以 `AGENTS.md` 为准）。`package.json` 接线 `state / hygiene:check / closeout / verify`；产品 Skill 工具 `skills:check/scaffold` 独立。

## 开始或恢复会话

- 先跑 `npm run state`（聚合呈现，冲突以 canonical 为准）。
- **7 独立仓 / 19 包**经根 `vendor/` symlink 挂载（`*-repo.pin.json` + `gate:repo-isolation`，详见 `AGENTS.md` §8）。
- 预授权时跳过等裁决直接开工，遇新依赖/破坏性操作/范围变更/红线才停；两模式 closeout 与回写同纪律。

## 宣称收口之前

- 跑 `npm run closeout`（门数现读；`--gate` 追加专项，`--report` 不改退出码；`closeout:full` 为冷启动全量转义）。清单 → `.agents/skills/petri-project-governance/references/STAGE-CLOSEOUT-CHECKLIST.md`（**G3 canonical**）。
- 默认定向（arch/knip 变更外可 SKIP，状态缺失即 fail-open 全量；SKIP≠PASS）。门禁绿是必要非充分条件，仍须按分级完成 canonical 回写、`handoff:auto` 与 `docs:reconcile`/`docs:check`。
- 验收证据重打期间仓库静默（HEAD 变更使 source binding 失效）；发布标签只在更替候选版时动。

## dev 栈上验证 UI 工作

- 无可见窗口纪律（`dev-verify/README.md`）：UI 腿只用 `bash scripts/start-test-instance.sh`（离屏、禁 `--onscreen` / `PETRI_TEST_ONSCREEN`），跑完即 kill；后端改动必重启；就绪三面齐 = vite :3000 + 后端 :3001 + CDP 页面；截图失败如实记 `screenshot_unavailable`。
- flow 从 `dev-verify/flows/_template.cjs` 拷贝，`npm run verify -- <flow>`，证据落 `acceptance/`。
- 无人化阶梯：①CDP → flow；②低影响不可达 → 诚实留 `in_progress`；③高影响 → OS 自动化；④人测兜底 → 先产出测试路线再由人确认。

### 平台与脚本纪律（Windows/中文实机）

多行脚本落盘（`.cjs`/`.ps1`），`.ps1` ASCII-only + 跨进程中文 base64 · 大载荷 stdin 分块 · CodeMirror 用 `cm.focus()` + `execCommand('insertText')` · 先 `node --check` · 原生弹窗走 EnumWindows+hwnd · SHA 门红先查 `git ls-files --eol` 再 `normalize-eol.mjs --write` · 回退前看全量 `git status` · Win 债：tar `--force-local`、`fileURLToPath()`、sqlite EPERM teardown · git-bash 用 `>/dev/null 2>&1`（禁把 nul 入 `.gitignore`）。

## 端口与后端实例纪律

- dev 后端唯一 spawner = Electron main（端口被占 exit 77 不重试，经 `/api/health` 判 attach/spawn）；唯一测试入口 `bash scripts/start-test-instance.sh`（CDP 9223）。
- 反向隧道登记：Mac 2234（8443）、Win 2233（8442），绕开代理 TUN（`IP-CIDR,<ip>/32,DIRECT,no-resolve`）；杀进程带 excludePids 并打印签名；动隧道前 `ss -tlnp` + probe；自签 CA 用 `NODE_EXTRA_CA_CERTS`。

## 保持工作区干净

`npm run hygiene:check` 检死链、残留、换行漂移、symlink 退化与控制字节（只报不删）。桥退化：`git config core.symlinks true && git rm -r --cached <桥> && git checkout -- <桥>`。

## 编写产品 Skill

`npm run skills:scaffold -- --scaffold <id> --name "<名称>"` → `resources/skills/manifest.json` 登记 → `npm run skills:check`。产品 Skill 住 `resources/skills/`，Agent 实践资产住 `.agents/skills/`。

## 委派子 Agent

按 `templates/delegation-contract.md` 填任务书；主 Agent 复核 diff + 复跑验证后才可收口。

## 调试与归因 · 红绿先行（HK-01）

- 按 `references/DEBUGGING-ATTRIBUTION-DISCIPLINE.md`；「回归→门禁」见 `petri-project-governance/SKILL.md`。
- 先落失败测试再实现；安全/状态机/DB/压缩/Provider 必写运行时行为/故障注入用例（禁纯源码正则替代）；四类豁免：纯重构 / 纯类型与治理文档 / 探索 PoC / 无法单测实机面。
- 改 LLM Provider 用 mock HTTP/SSE 核缓存/thinking/tool_call/超时取消/错误转 rejection/`include_usage`；运行错误日志真问题转 HK-01 用例。

## 开发时决策建议（Jev/Laya · opt-in）

- 按需可选：规则与红线 → `references/DEV-DECISION-TOOLS.md`（**G7 canonical**）；零建议/降级如实记录。
- 下一步提示 → `.agents/skills/petri-project-governance/references/NEXT-STEP-BRIEF.md`（**G1 canonical**）。
- 透明标签 `〔skills: … · jev×N〕`，N 取本轮重跑 `npm run decision:session`。

## 后台任务等待纪律

禁 sleep 盲等；长任务走 `npm run task:run` + `task:wait --timeout-ms`（124 超时 / 125 未知，exit.json 为真相）；关键门禁（closeout / test:changed）前台跑。

## AUDIT-LOG 自动精简（`closeout` 首步）

`npm run audit:compact` 幂等：链留 8 条、记录表留 10 条（淘汰原文入 `docs/archive/checkpoints/`），未决项全留；50KB 提示 / 120KB 硬红（`docs:check`）。

## 代码质量门禁纪律

quality:secret fail-closed；quality:arch R1–R5（新跨层桥登记 pathNot）；quality:lint 抑制基线棘轮（新增即红，禁全局关规则）；quality:types 全量 tsc fail-closed；`quality:knip:check` 逐键棘轮。

## 复用到其他仓库

读 `PORTING.md`；速查 `references/PRODUCT-PRINCIPLES.md`（非 canonical）。
