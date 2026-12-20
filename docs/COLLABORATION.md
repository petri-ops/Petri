# 协作约定（Collaboration Convention）

> 本仓库为**私有库、GitHub Free 计划**；`main` 上虽有必需状态检查规则「stability」，但直推账号有绕过权限——2026-12-20 推送时远端提示「Bypassed rule violations: Required status check "stability" is expected」，等于没有技术强制。
> 因此以下约定靠**团队自觉 + 工具门禁**兜底，所有参与者（含 AI 辅助生成）必须遵守。
> 本文件只写**现行做法**：与仓库现读不一致时以 Git 历史 + `AGENTS.md` + 门禁为准，并回改本文件（守护=`test/repo-format-rhythm.test.mjs`）。

## 1. 分支策略
- 默认：**单工作包串行，直接在 `main` 上提交**——owner 发令 → 同一时间只有一个 active 包 → 每切片一个原子提交 → 收口后才开下一个。旧条款「所有工作开短命分支、禁止直提 main」与长期实际做法不符（近 500 次提交约 400 次为 `main` 直提），自 2026-12-20 起撤销；如需恢复分支强制，由 owner 裁决后回退本条。
- 并行条件成立时才开短命分支 / Worktree：稳定包 ID + 明确范围与验收 + 文件所有权不重叠 + 运行环境可物理隔离。适用标准与一一对应契约见 [`worktree-governance.md`](./worktree-governance.md)，并行规划见 [`parallel-development-guide.md`](./parallel-development-guide.md)。
- 分支命名：`feat/<主题>` 新功能 / `fix/<主题>` 缺陷修复 / `chore/<主题>` 构建依赖杂务；AI（Codex 等）生成的分支用 `codex/<工作包>-<范围>`，合入前必须人工复核；完成后合回 `main` 即删。
- 无论直提还是合并，推送前必过第 2 条门禁：直推会绕过 `main` 的必需状态检查「stability」，远端不会替你拦。

## 2. 推送前必须过门禁（本地先跑）
```bash
npm run test:changed:list   # 影响范围预览（test/impact-map.json 选出受影响测试）
npm run test:changed        # 定向测试；影响未知 fail-closed 升全量，不得静默漏测
npm run docs:check          # 文档治理
npm run ui:audit:check      # UI 产品化审计
npm run hygiene:check       # 仓库卫生
npm run skills:check        # 产品 Skill 校验
npm run closeout            # 收口门禁聚合（fail-fast；工作包收口必跑）
```
> 注：根仓库与 `server/` 测试用 Node 内置测试运行器（`node --test`）；`vitest` 仅在 `frontend/` 子项目。
> 定向通过 ≠ 全量通过；未验证的范围在收口笔录里如实写明。

## 3. 禁止对 main 强制推送 / 回溯
- **禁止** `git push --force` 到 `main` 或任何共享分支。
- 历史一旦合入 `main` 即视为不可变；如需修正，用新提交 revert，不要改写历史。
- 因为 Free 计划无法技术强制，这完全靠自觉。谁 force-push 了 main，视为严重事故。

## 4. 双机并行开发协调（Mac + Windows 同一人/两人）
本仓库常在**两台物理机（macOS / Windows）同时开发**，最易冲突的是「同一批文件被两边同时改」。
- 推之前先 `git fetch` 并确认远程分支/文件没有对方正在改的重叠区域。
- 原生依赖（electron / better-sqlite3 / node-pty 版本）的改动必须**串行**，不要两边同时升。
- 规划期护栏见 [`parallel-development-guide.md`](./parallel-development-guide.md)；需要隔离工作区时按 [`worktree-governance.md`](./worktree-governance.md) 的适用标准判断。

## 5. Node / Electron 版本一致性
- 开发机 Node 版本以根目录 `.nvmrc` 为准（当前声明 `24`）。
- Electron 及其内嵌 Node 以根 `package.json` 与已安装的 `node_modules/electron` 现读为准，须与 `.nvmrc` 主版本一致（2026-12-20 实测：Electron 44.7.0 / 内嵌 Node 24.21.0）。旧条目「Electron 30 与 Node 24 主版本不匹配」已过时，同日撤销。
- 改动 Electron 主版本后，必须按 Electron 的 ABI（非系统 Node）重编原生模块：`better-sqlite3` 声明在根 `package.json` 与 `server/package.json`（两处必须同版，`npm run gate:dep-parity` 守护），`node-pty` 只在根。

## 6. 已知阻塞问题（立项跟踪）
- Issue 的开闭状态以 GitHub 为准，本文件不转述进度。
- **Issue #7** 🔴 macOS 运行时 zip 404：新装 macOS 用户首次下载运行时失败（缺原始 zip + OSS 凭据，本机无外部输入）。2026-12-20 未复核现状，状态见 GitHub issue。
- **Issue #8** ⚠️ Electron 与 `.nvmrc` 的 Node 主版本不一致：已随 Electron 44（内嵌 Node 24）对齐，阻塞描述撤销；issue 关闭由 owner 处理。

## 7. 提交规范
- 类型词用封闭集（大小写不敏感）：`FEAT` 新功能 / `FIX` 缺陷修复 / `REFACTOR` 重构 / `DOC` 文档 / `TEST` 测试 / `CHORE` 构建依赖杂务 / `CI` 流水线。
- 工作包提交格式：`TYPE: 工作包代号 — 摘要`；一个切片一个原子提交，正文写「改了什么 + 验证读数」。
- UI 相关改动须在同一提交更新 `docs/ui-productization-audit.md` 并标注 `UI-###`：未实机验收用 `in_progress`，实机证据充分才 `verified`（门禁会校验同步，观感不代签）。

## 8. 文件命名：按能力，不按工作包代号
- 新增代码文件（`src/`、`server/`、`libs/`、`frontend/src/`、`scripts/`、`test/`）的文件名写清「做什么」，不以工作包代号（`block…`、`post-s7-…`、`itemNN-…`、切片号、`…-2026-12-19` 日期批次名等）作文件名主体；代号写进文件头注释与 `test/impact-map.json` 的规则 note。
- 不在此列（包的产物而非能力的载体）：`docs/<包代号>-plan.md`、`acceptance/<包代号>/`、包专属夹具。
- 存量带代号的文件名不批量改（改名会断影响图与文档引用）；下次实质触碰该文件时顺带归位并同步引用。
- 机械守护：`test/repo-format-rhythm.test.mjs` 棘轮——`scripts/` 与 `test/` 中带代号的文件数只降不升。
