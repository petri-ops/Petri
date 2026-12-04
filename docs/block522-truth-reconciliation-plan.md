---
capability: block522-truth-reconciliation
status: active
kind: work-package
canonical: true
truthDomain: block522-truth-reconciliation
entrypoint: docs/README.md
registeredAt: 2026-12-04
owner: main-agent
goal: 用户「重新同步远程仓库…基于最新代码重新评估项目整体进度与状态，明确指出存在的偏差与风险…规划并推进下一阶段项目的开发与迭代工作」——把「v0.0.5 已发布但账实不一致 + CI 红 + 保护基线契约断裂」收敛回「账实一致、门禁全绿、裁决点在册」的可继续迭代基线。
phase: P0-LAUNCH
---

# BLOCK-522 · 账实一致与门禁转绿（2026-12-04）

> 发令：用户 2026-12-04「重新同步远程仓库以获取领先于当前提交的最新内容…基于最新代码重新评估…规划并推进下一阶段项目的开发与迭代工作」。
> 性质：对账收口 + 修复批（零产品功能代码）。**不翻 `qualificationEligible`、不翻 `supported`、不对外发布/投放、不采购证书、观感零代签。**
> 基座：`origin/main = be475129b`（2026-12-04，本地已快进同步 0/0；同步前本地落后 25 笔）。
> 并行边界：串行槽位已有 BLOCK-520 / HARNESS-INVISIBLE-ISSUES-OPTIMIZATION-2026-11-25 / BLOCK-521 三个 active 包；本包文件面与其零重叠（见 §4），按用户发令以并行授权推进。

## §1 评估结论（2026-12-04 现读，非本地旧记录）

**已达成**：v0.0.5 已正式发布（2026-12-03，`Petri-0.0.5-arm64.dmg` / `x64.dmg` / `x64.exe` + 双平台 SHA256SUMS）；G1 序列 2 已拍板、序列 4 的 W1–W3 已落 main；静态门 secret / arch / arch-cycles / types / hygiene / css-modules / tracked-consistency 全绿，lint 0 errors。

**偏差与风险（按严重度）**：

| # | 偏差 | 证据 | 性质 |
|---|---|---|---|
| 1 | CI tip 红：`gate:code-size` 指纹漂移 | `be475129b` run 失败；本地 `--check` 可复现 | 阻断所有 push |
| 2 | CI fail-fast 遮蔽下游门禁 | `ci.yml` 静态门串行 `set -e`，code-size 之后的 css-modules / arch-cycles / knip / tracked-consistency 从未在该 run 执行 | 流程盲区（已本地补跑：均 PASS） |
| 3 | 保护基线契约断裂 | `363f1b84b`（v0.0.5 发布体检）把 `test/user-asset-guard-baseline.json` 9→7，未同步 3 个测试契约 → 4 处断言红 | 真实存量红 |
| 4 | 同类缺陷第二次 | `1d8bc5a7b`（10→9）已发生过一次「基线收缩打断测试契约」 | 应制度化（计数不锚死） |
| 5 | 发布契约与实际发布不符 | `release-contract.json` 仍 `v0.1.0-beta`、三平台 `supported:false`、tagline 仍生信口径、goldenPath 仍 `demo-deseq2-report`；`docs/releases/` 无 v0.0.5 说明 | 诚实性缺口 |
| 6 | G1 首包目标对象已被拆 | item90 阶段二（11-28）物理删除 RS 路由 / 10 表 / 29 前端独占文件；W1–W3 证据（11-25）早于删除；产品代码仍留 84 个 RS 文件；`qualificationEligible` 5 处 `false` | 方向层待裁决 |
| 7 | 存量红未清 | `test:changed` 现读 508 测 10 红：P6×6（`p6_source_file_missing`，指向 item90 已删 RS 文件）+ OB-004×2（沙箱 tmpdir 写读）+ block511×1（DB 自举族 SQLITE_ERROR）+ W5a×1（见 #10） | 均为存量/环境 |
| 8 | 观感欠账累积 | UI 台账 30 处 `in_progress … 待 owner 过目`（UI-740~UI-751 几乎全在此列） | 等人眼 |
| 9 | 评估断档 | 最近系统评估 R4（2026-11-21，16/20），此后 13 天无新基线 | 本包 §1 即新基线 |
| 10 | 他包测试未挂 impact-map（W5a） | `test/brand-icon-integration.test.mjs`、`test/c56-user-manuscript-fidelity.test.mjs`、`test/item100-core-alignment.test.mjs`、`test/item106-vendor-preset-backend.test.mjs`、`test/item97-wave0a-gates.test.mjs` 五项未登记；本包改 impact-map 后该门禁进入影响范围而显形（改动前为潜伏红，干净树不触发） | 存量·属 item97/100/101/106 包 |
| 11 | 证据文件名大小写不一致 | `acceptance/release-pack-core-deps/EVIDENCE.json`（大写）偏离 `evidence.json` 约定；macOS 大小写不敏感致枚举命中并红，Linux 大小写敏感则静默漏检未映射证据 | 已由 W2b 登记规则堵住两侧 |

## §2 范围与非范围

**范围**：门禁转绿、保护基线契约修复与制度化、被本地失败运行覆盖的证据恢复、发布契约账实对齐、RS/G1 口径裁决材料、存量红归因与定性。

**非范围**：产品功能开发；对外发布 / 真人样本投放 / 远程分发；代码签名与公证采购；`qualificationEligible` 与 `supported` 字段翻转；观感代签；BLOCK-520 / HARNESS-INVISIBLE / BLOCK-521 的文件面；本地未跟踪用户资产（`assets/`、`tmp-review/`、`petri-logo-concepts*` 等保护清单内路径）。

## §3 波次与完成状态

| 波次 | 范围 | 体量 | 状态 |
|---|---|---|---|
| **W1** | `gate:code-size` 基线留因重打（`project-workspace.module.css` 7735→7757 行，UI-751 正当上调，`--allow-grow` 登记理由）→ CI 唯一红因清零 | S | **已完成**（`--check` PASS） |
| **W2** | 保护基线 3 测试契约修复（`post-h9-evidence-and-ledger` / `user-asset-guard` / `block404`）改为**计数不锚死 + 命中样例从基线派生**；重生成 `docs/post-k7-readings-single-source.json`（陈旧 `protectedPaths: 9`） | S | **已完成**（4/4、32/32、15/15 绿） |
| **W2b** | `test/impact-map.json` 登记 `acceptance/release-pack-core-deps/**` → `test/release-pack-core-deps.test.mjs`（证据文件名大写偏离约定，macOS 红 / Linux 静默漏检） | S | **已完成**（`test-affected` 21/21 绿，diff 14 行插入） |
| **W3** | 恢复被本地 three-live spawn 失败覆盖的 3 份 `acceptance/block462/*/diagnostics.json`（已提交版本为 pass 证据；本地版本备份于 `/tmp/petri-w3-backup/`） | S | **已完成** |
| **W4** | 发布契约账实对齐：`release-contract.json` 版本/口径 + 新建 `docs/releases/v0.0.5.md`（含未签名限制如实表述） | M | **待 owner 裁决**（§5-1） |
| **W5** | RS 存废与 G1 序列 4 口径裁决材料 | S | **待 owner 裁决**（§5-2） |
| **W6** | 存量红清偿：P6 源绑定重打（指向 item90 已删 RS 文件）、block511 DB 自举族、OB-004 沙箱环境红定性、W5a 五项他包测试挂 impact-map | M | **待 owner 授权**（§5-3） |

## §4 文件面（并行隔离边界）

本包只触碰：`acceptance/block-92/size-baseline.json`、`acceptance/block-92/css-plain-baseline.json`、`test/post-h9-evidence-and-ledger.test.mjs`、`test/user-asset-guard.test.mjs`、`test/block404-l0-criteria-gates.test.mjs`、`test/impact-map.json`、`docs/post-k7-readings-single-source.json`、`acceptance/block462/*/diagnostics.json`、本 plan、`docs/DOC-REGISTRY.json`、`docs/README.md`、`docs/AUDIT-LOG.md`、（W4 获批后）`release-contract.json` + `docs/releases/v0.0.5.md`。

BLOCK-521 声明的 owner 在制件 `frontend/src/pages/project-workspace.module.css` **本包只重打其指纹基线、不改文件内容**。

## §5 裁决点（每项单一建议 + 一句理由，请 owner 只回「行 / 不行」）

1. **发布契约对齐**：建议 `release-contract.json` 的 `version` 改 `v0.0.5`、`channel` 保持 `beta`（`release-contract.test.mjs` 断言在）、tagline 对齐 BLOCK-339 人设一句话、三平台 `supported` **保持 false** 但 `reason` 改为如实表述「v0.0.5 已发布但未签名/未公证」，并新建 `docs/releases/v0.0.5.md`。理由：契约是发布口径单源，与 README 已声明的双平台发布不一致属诚实性缺口；未签名前不翻 `supported` 是硬纪律。
2. **RS 与 G1 序列 4**：建议把 G1 序列 4 改判为「RS 产品面已退役、资格链随之销号」，W4 双 Provider / W5 packaged 六格的 RS 资格挂账一并销号，RS 共享底层（84 文件）改定位为「领域包可复用的 artifact 内核」。理由：RS 路由/表/独占前端已由 owner 授权物理删除，W4/W5 要取的资格证据对象已不存在，继续挂账会让 G1 首包永远指向已不存在的面。
3. **P6 源绑定重打**：建议授权重打 P6 evidence。理由：item90 阶段二删除已获 owner 授权，P6 源绑定指向已删文件属删除的机械后果，非新缺陷。

## §6 验收门禁

`gate:code-size` / `gate:css-modules` / `docs:check` / `ui:audit:check` / `test/post-h9-evidence-and-ledger.test.mjs` / `test/user-asset-guard.test.mjs` / `test/block404-l0-criteria-gates.test.mjs` / `test/release-contract.test.mjs` / `npm run test:changed`（存量红逐项归属如实登记）。

## §7 红线

不伪造签名/公证证据；不翻 `supported` 与 `qualificationEligible`；不把环境红写成产品缺陷、也不把存量红写成已清；观感零代签；保护清单内用户资产零触碰零入库；不 push 未获放行的提交。

## §8 完成语义

W1–W3 收口即本包 `completed` 的最低条件；W4–W6 未获裁决前保持 `active`，其待裁决项在 §5 与 AUDIT-LOG 在册，不冒充已清偿。G0 永久 maintained · G1 进行中（六序按令推进）。
