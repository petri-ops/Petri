# CROSS-LAYER-STABILITY-2026-12-19 S-08 收口报告

- 工作包：CROSS-LAYER-STABILITY-2026-12-19（动态包 · S-08 最后一条 · 收口后本包 `completed`）
- 用户发令：2026-12-19「你直接都推下去 没做的搞定就好了」（授权完成剩余 S-08，采纳推荐 R1 选 c）
- 基线：HEAD = origin/main = `1ed10e765`（S-03 收口后，工作区干净）
- 范围：7 独立仓隔离门禁 `gate:repo-isolation` + host-sdk vendored kernel 快照（115 文件）裁决/同步规则；零产品代码、零新依赖、未动独立仓/pin

## 1. 红态

HK-01 追加 3 段 S-08 断言后首次运行：S-08 三段全部 FAIL（脚本未建 / 规则未落档 / 台账证据未落），`s08-hk01-red.txt`：23 pass / 3 fail。

## 2. R1 裁决：host-sdk vendored kernel 快照选 c

- **维持 self-contained**：`petri-host-sdk` 保留 `packages/vendor.lock.json` 声明的 115 文件 kernel 侧快照（`packages/std` 9 + `kernel-sdk-ts` 6 + `kernel` 85 + `kernel-cli` 13 + `kernel-adapters/storage/file-storage.js` 1 + `docs/orch-2-swarm-adr-2026-12-15.md` 1）；不取消 vendor、不改源码引用（不采纳 b）。
- **规则**：「**仅快照范围文件变更才需同步**」——kernel 侧提交若只改快照范围之外文件（当前 `2ef8a0a → 6cbe975` 2 笔仅改 `kernel-adapters/routing/tool-router.js`，**不在**快照范围），不要求 host-sdk 重同步；`vendor.sourceCommit` 可落后 pin；快照范围内任一文件相对 kernel pin 内容变化即由门禁 FAIL，要求 kernel 提交后于 host-sdk 运行 `npm run vendor:sync` → `npm run check` → commit → 更新 `host-sdk-repo.pin.json`。
- **实测对齐**：115 个快照文件 sha256 与 kernel pin `6cbe975` 内容逐文件一致（`git show <pin>:<rel>` 对比；`verifiedSnapshotFiles=115`）；host-sdk `npm run check` 既有门禁（`verify:versions` / `gate:host-sdk-boundary` / `npm test`）不变。
- 裁决落档：架构总览 §7「独立仓隔离与快照规则（2026-12-19，S-08）」+ 本台账 §6 + 门禁脚本。

## 3. `gate:repo-isolation`（`scripts/repo-isolation-gate.mjs`）

- 注册：`package.json` `gate:repo-isolation` = `node scripts/repo-isolation-gate.mjs`；并入 `closeout` 门禁列表（35→36 项）。
- 扫描 7 仓（pin 定义：`petri-kernel` / `petri-host-sdk` / `petri-runtime-kit` / `petri-pack-kit` / `petri-shell-kit` / `petri-skill-kit` / `petri-copilot-ui`）：
  1. `package.json`：禁跨仓 `@petri/*` 依赖、禁 `file:`/`link:`/`workspace:` 外指、禁跨仓包副本/包名；
  2. 源码（js/mjs/cjs/ts/tsx，注释剥离后）：禁 sibling 仓名/路径引用（`../petri-*` 等）、禁跨仓 `@petri/*` import；
  3. 白名单只认 host-sdk `packages/vendor.lock.json` 声明范围（115 文件）：逐文件哈希与 lock 一致、快照目录不得出现 lock 之外文件、快照与 kernel pin 内容逐文件对齐（local 经 `git show <pin>:<rel>`；CI 供给态读 pin 产出的 `packages/`，`docs/` ADR 计不可比）；
  4. 源码 sibling 引用唯一例外：`petri-host-sdk/scripts/vendor-sync.mjs`（快照同步工具，不进 check/runtime/test；仅按 vendor.lock 声明范围重写快照）。
- 当前实测（本机工作区）：`ok:true`，`reposScanned:7`，`filesScanned:345`，`vendorLockFiles:115`，`verifiedSnapshotFiles:115`，`uncomparableSnapshotFiles:0`，`violations:[]`，`whitelistedSiblingRefFiles:['petri-host-sdk/scripts/vendor-sync.mjs']`。
- 负测（HK-01）：`findSourceViolations` 拦截 `require('../petri-kernel/index.js')` 与 `import ... from '@petri/host-sdk'`；注释与自有仓名放行。

## 4. 契约测试（HK-01 红→绿）

追加 3 断言（S-01 5 + S-09 4 + S-02 1 + S-05 3 + S-04 2 + S-06 2 + S-07 3 + S-03 3 + S-08 3 = 26）：

- S-08 七仓隔离门禁：7 仓零跨仓依赖 + host-sdk vendor.lock 白名单 + 负测 + package 接线；
- S-08 host-sdk vendor 快照裁决（R1 选 c）+ 同步规则落档（plan + 架构总览 + 门禁通过）；
- S-08 台账回写 + 证据落盘 + DOC-REGISTRY 动态包 completed。

绿态：`s08-hk01-green.txt`（26/26 PASS）。

## 5. 影响面 / 红线

- 仅 `scripts/repo-isolation-gate.mjs`（新）+ `package.json`（script/closeout 接线）+ `test/cross-layer-stability-2026-12-19.test.mjs` + `test/impact-map.json` + 文档/证据；零产品代码、零新依赖、未动独立仓/pin。
- 既有红如实登记：`quality:perf` / `quality:ear` 报告级红；`test/knip-baseline.json` 保持 HEAD（保留面 249 未下调）；`test/host-sdk-h5.test.mjs` 既有 stale 未选中不阻断。

## 6. 验证

- HK-01 26/26（红→绿）；`test:changed` 全绿见 `s08-closeout.txt`（changed=17 / nodeTests=9 / frontendTests=0 / syntax=1；含 `test/cross-layer-stability-2026-12-19.test.mjs`，86 pass / 0 fail）；`docs:check` / `docs:reconcile` / `ui:audit:check` / `hygiene:check` / closeout 全绿（36 项含新 `gate:repo-isolation`；`gate:arch-cycles` / `quality:arch` 按 BLOCK-272 域跳过机制跳过=非本包域内；报告级既有红 `quality:perf` / `quality:ear` 如实登记）。
- 动态包 `CROSS-LAYER-STABILITY-2026-12-19` 台账 S-01~S-09 全部清账 → status `completed`。

G0 永久 maintained · G1 进行中（六序按令推进）。
