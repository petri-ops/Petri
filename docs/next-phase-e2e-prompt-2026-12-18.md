---
kind: handoff
status: active
truthDomain: next-phase-prompt-2026-12-18
entrypoint: docs/README.md
registeredAt: 2026-12-18
---

# 下一阶段交接提示词（2026-12-18）

> 本文件只落档、不发令。新工作包须用户显式发令后启动。
> 触发：SERVER-PROMOTE-2026-12-18 收口并 push（`579d149af`），串行槽位空、无 🔴 阻塞。

## §1 盘点（现读）

- **Git**：`main = origin/main = 579d149af`，工作区干净；前序 `3473aef7b`（架构总览校准）、`17d18cccb`（LIBS-SHARED-LAYER）。
- **AUDIT-LOG**：无未决 🔴/🟢；最新为 SERVER-PROMOTE 收口行。
- **active 包**：串行槽位空；常驻 living-plan `G0-LF` / `REMAINING-WORK-PLAN-2026-11-23` 不占槽。
- **Jev**：`npm run next:suggest -- --supply=cloud --candidates "CI-RECHECK|TS-LINT-DEBT"` → `jev_unavailable:timeout:cloud`，按候选首个兜底 **CI-RECHECK**（外部动作，需 owner 凭据，Agent 不代行）。
- **蓝图**：Q-MATRIX §6.5 已清零（✅95/⛔7）；`pending-work-backlog` 为历史快照，终态以 `npm run state` + AUDIT-LOG + DOC-REGISTRY 为准。
- **未消耗 R 项**：无（首次落档，无前序交接文档）。

## §2 自包含正文（发给新 Agent 的整块提示词）

```text
你是 Petri Desktop 全自动执行 Agent。用户发令「开始 <候选>」。先读 docs/AUDIT-LOG.md 头部与 docs/next-phase-e2e-prompt-2026-12-18.md §2 自包含正文，按其执行序列推进。纪律：单工作包串行、HK-01 红绿先行、每步定向测试+closeout 门禁+证据落 acceptance/+六件套回写+commit/push。红线：观感项有用户偏好裁决的走预审闭环、无偏好裁决的保持 in_progress 不代签；新裁决点/产品级新依赖/G1+ 停下报用户；未获用户发令不启动后续阶段。

【当前基地状态（2026-12-18，已核实）】
- main=origin/main=579d149af，工作区干净，串行槽位空，无 🔴 阻塞。
- SERVER-PROMOTE-2026-12-18 已收口：host/server 提升为项目根 server/（与 src/frontend 平级）；host 收敛为 packages+README；runtime-kit 独立仓 672ada5 v0.1.2 同步；HK-01 6 断言、closeout(除 tests)34/34、gate:runtime-kit/kernel-repo、build:spa 全绿。
- 三个 pin 的 packages 镜像（kernel 6cbe975 / host-sdk 827edd9 / runtime-kit 672ada5）已上传阿里云 /var/www/petri-kernel/，本地拉回解压断言全部通过，CI provision 阻塞已解除。
- CI run 692（579d149af）仍红于 provision 步骤（上传前跑的），需 owner 在 GitHub 点 Re-run failed jobs；本会话无 GitHub 凭据（gh keyring token 失效、匿名 API 401），Agent 不代行。
- verify:clean 全新 checkout 在 quality:lint 暴露 117 条 frontend TS no-unsafe-* 债（npm ci 拉新 @typescript-eslint 所致；本包零改动文件、本地 --no-cache 0 errors），属既有债，非回归。

【候选 A — CI-RECHECK（外部动作，Agent 不代行）】
1. 目标：确认 CI 镜像上传后 provision 转绿。
2. 动作：owner 在 GitHub 页面 Re-run failed jobs（run 692）或 gh run rerun 50315048693 --failed；Agent 仅在拿到结果后核对状态。
3. 完成标准：desktop-ci 最新笔 conclusion=success，或绿后披露的新红按归属另立包。
4. 红线：不得用无凭据 API 强推/代认证；不得因 CI 红直接改本已收口代码。

【候选 B — TS-LINT-DEBT（可自推代码包，需用户发令）】
1. 目标：消除 verify:clean 全新 checkout 的 117 条 @typescript-eslint/no-unsafe-* 债，使 npm ci 后 lint 门稳定绿，不靠本地 cache 掩盖。
2. 范围：frontend/src 下 no-unsafe-call(54)/no-unsafe-assignment(33)/no-unsafe-member-access(20)/no-unsafe-return(5)/no-redundant-type-constituents(4)/no-unsafe-argument(1)；主聚集 chat-file-references.test.ts(79)、useMessageChrome.ts(15)、SimpleChatMessageRow.tsx(5)。
3. 非范围：不改行为/交互/文案；不全局关规则；不引入新 npm 依赖；既有红（flow env/UI-653/H5/S10）不代修。
4. 验收：HK-01 红绿先行（新增/更新 lint 契约测试）；verify:clean 全新 checkout quality:lint PASS（0 errors，1843 warnings 存量可留）；本地 test:changed 定向 + closeout 全绿；证据落 acceptance/ts-lint-debt-<date>/。
5. 边界：若判定为「依赖版本漂移导致的规则变严」而非代码债，先取 owner 裁决（是否钉 @typescript-eslint 版本）再动；钉版本属产品级新依赖决策，默认不加。

【通用完成语义（七要素）】
- 自动触发依赖：CI-RECHECK 结果决定 TS-LINT-DEBT 是否需在 owner 裁决后开工。
- 输出格式：每步汇报证据（命令+结果+acceptance 路径），不自评；待验点写明触发方式。
- 六件套回写：plan / roadmap / handoff / AUDIT-LOG / UI 台账（若触 UI）/ DOC-REGISTRY，缺一不可。
- closeout 定向门：docs:check + ui:audit:check + hygiene:check 必跑；test:changed fail-closed；既有红如实登记。
- G0 用语（收口笔录恰一次）：G0 永久 maintained · G1 进行中（六序按令推进）。
```

## §3 说明

- 本提示词为 advice-only；候选 A 需 owner 凭据、候选 B 需用户发令，均未开工。
- Jev cloud 不可用（`jev_unavailable:timeout:cloud`），按候选首个兜底；不编造 confidence。
- 观感零代签；既有红（flow env / UI-653 / H5 / S10 打包旧产物）如实归属，不混入新包。
- 队列未变（无新增可自推项，除本提示词列出的既有债）。

G0 永久 maintained · G1 进行中（六序按令推进）。
