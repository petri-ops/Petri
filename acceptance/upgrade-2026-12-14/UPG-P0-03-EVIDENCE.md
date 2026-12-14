# UPG-P0-03 资产减重 — 收口证据

- 日期：2026-12-15；基线 commit：`7e83fe119`（UPG-P0-02 收口后 HEAD）；用户发令：「UPG-P0-03 资产减重 搞完」。
- 口径：**不删历史、不重写 Git 历史、不删 acceptance 历史证据、18 项未跟踪 WIP 零触碰、观感零代签、G1+ 不碰、0 新依赖**。
- 证据：本文件 + `UPG-P0-03-ASSET-MANIFEST.json`（转换/压缩/外置唯一对账清单）+ `UPG-P0-03-UNTRACKED-WIP.md` + `UPG-P0-03-AFTER.json`（metrics 快照）；外置冷存根 `../Petri-asset-archive/2026-12-15/`（仓库同级，不在 Git 内）。

## 1. 体积前后对比（现读）

| 指标 | 基线（2026-12-15 基线快照/现读） | 收口后 | 变化 |
|---|---:|---:|---:|
| `acceptance/` 已跟踪 | 3,425 文件 / **340.78MiB** | 2,690 文件 / **44.68MiB** | **-86.9%** |
| └ PNG | 1,100 张 / 304.93MiB | 82 张 / 6.09MiB | -98.0% |
| └ WebP（新） | 0 | 666 张 / 14.60MiB | 新增 |
| └ 非图片 | 2,320 文件 / 35.67MiB | 1,937 文件 / 23.81MiB | -33.3% |
| `acceptance/` 仓内可提交（tracked + untracked 非忽略） | — | **2,722 文件 / 48.22MiB** | **≤50MiB 目标达成（门禁口径）** |
| `acceptance/` 工作树 raw（含 7.55MiB gitignored 本地日志、3.55MiB 既有 untracked WIP） | — | 55.77MiB | — |
| `acceptance/` metrics `du` 口径 | 377.28MB | 65.84MB* | -82.5%（*含块开销与本地日志，见 §8 缺口） |
| `docs/` metrics `du` 口径 | 17.01MB | 17.03MB | +0.1%（月滚为索引搬家） |
| `docs/` raw bytes | 15.16MB 量级 | 14.46MiB（891 文件） | 基本持平 |
| `docs/README.md` | 304,872 B | **37,786 B** | **-87.6%** |
| `docs/ui-productization-audit.md` | 1,976,037 B | 1,976,040 B | 未拆卷（见 §3） |
| DOC-REGISTRY / active canonical | 686 / 18 | **688 / 18** | 活跃 canonical ≤100 达标 |
| `.git` | 517,324,800 B（493.36MiB） | **499.42MiB（提交后 gc 复测）** | **+6.06MiB / +1.2%**（未 rewrite；见 §5） |
| untracked WIP 顶层 | 18 | **18**（零触碰） | 0 |

> 说明：`项目体积` 目标口径见 plan §4「仓内证据 ≤50MB」；本包以「可提交仓内证据（tracked + untracked 非忽略）」为门禁口径：**48.22MiB / 50MiB PASS**。工作树 raw 55.77MiB 中 7.55MiB 为 gitignored 本地日志（未删未移），3.55MiB 为既有 untracked WIP（未动）；metrics `du` 另含每文件块开销（~7MB），故 65.84MB，未按 50MB 硬线宣称达成。

## 2. docs 减重

- `npm run docs:roll-index` 已执行（幂等）：`docs/README.md` 304,872→37,786 B；新增 `docs/doc-index-2026-10.md`、`docs/doc-index-2026-11.md`；`docs/DOC-REGISTRY.json` 更新 entrypoint / 注册两索引（688 文档）；`npm run docs:check` PASS（688）。
- active canonical 口径 = `status==='active' && canonical===true` 现读 **18（≤100 PASS）**；`status=active` 总数 20（含两新索引，非 canonical）。
- **UI 台账拆卷：本包不拆，登记 follow-up**。原因：`docs/ui-productization-audit.md`（1.98MB）被 14 个脚本/工具 + 9 个测试按 `## UI-###:` 单文件切段直接消费（`check-ui-productization-audit.mjs` 同步门、`ui-ledger-triage`、c53/c52、block491、post-h9-k3、project-health-metrics 等）；拆卷会破坏 Git 历史同步门、triage/snapshot 同构、UI-706/707/709/710 段判据、设计资源 sha、health entries=589/27 基线。只搬历史长文而保留标题仍会断约，且总字节不降。已登记为独立契约批（统一 parser、历史双读、快照/资源重生成、跑齐 docs/ui-audit 测试）。
- `docs/archive/**` 与已完成 plan 的引用：仅因 PNG→WebP/gzip 做机械扩展名迁移，不改写结论/AUDIT-LOG 历史；其中 4 个 archive checkpoint + 13 个 completed/reference 文档被批量更新；原 PNG 字节保留在 Git 历史 + manifest。
- 顺带修复 `scripts/docs-roll-index.mjs --check` 对齐态未输出「预览未写入」导致 `test/post-s7-h10-roll-index.test.mjs` 存量红（现在对齐/待迁移两路都标注，测试 6/6 绿）。

## 3. acceptance 减重

### 3.1 策略与清单

- **PNG→WebP**：`cwebp -q 60 -m 4 -metadata none -resize 1280 0`（max width 1280，保持宽高比）；**666 张**转换，原/新 sha256+bytes 逐条记入 manifest。
- **历史大件外置冷存**：**739 项** → `../Petri-asset-archive/2026-12-15/`：
  - 352 张无引用/仅内部列表引用的历史 PNG 原件（109.4MB 级；含 41 张被 docs 通配/区间引用者已先恢复并转 WebP，见 §3.3）；
  - 387 个无外部引用/非批次目录的非图片文件（含 lint/knip 历史报告等；K7 证据等被测试按目录读取的 19 项已恢复）。
  - 每条 path + archivePath + sha256 + bytes 入 manifest；`restore` 可按路径或 `--all` 还原并校验 sha。
- **压缩**：`acceptance/block-105/p1-eslint-report.json` 12.46MB → **`p1-eslint-report.json.gz` 2.82MB**（gzip -9，sha256/bytes 入 manifest；docs 引用已机械改为 `.json.gz`，原 `.json` 在 Git 历史）。
- **保留 PNG（82 张 / 6.09MiB）**：原因 = 测试/脚本显式引用、结构化元数据（sha256/bytes/size）绑定、小文件（≤32KB）、provenance 原图（`acceptance/cultural-watermark/design-concepts/A_single_minimalist_Chinese_in_2026-11-20T12-57-16.png`，1,385KiB，前端测试要求原图逐字节保留）、既有 UI 证据等。保留清单可由 `UPG-P0-03-ASSET-MANIFEST.json` + 现读文件集反推。
- **元数据同步**：3D manifests（next-04a/04b/05/06）与 block462 `diagnostics.json`/`evidence.json` 的 path/sha256/bytes/digest 已按 WebP 新值更新并复核；block462 三份 diagnostics sha/bytes/digest 一致（`ef6f1885…`），probe-render 双跑同 sha（`4a8ab0bd…`）。
- **block462 测试去副作用**：`test/block462-verify-adapter.test.mjs` 输出改到仓内 gitignored `.petri-dev-user-data/test-tmp/block462/` 并清理，避免每次契约测试重写 ~16MB PNG 证据；`toolInstalled` 增 CLI 实跑探针（native binary 被系统 SIGKILL/spawn -88 时按环境缺席 skip，不造假装红）。
- **`quality:ear` / K-26**：`acceptance/block-351/assetized-manifest.json` 保持冻结值（EAR 43.7%，K-26 要求 40–45）未重建；分母/路径漂移使 report-only `quality:ear` 仍红（P0-01 已登记存量报告级红，不伪造）。

### 3.2 新门禁（`.git` 大对象 + 证据权重）

- `scripts/asset-archive.mjs`：`--gate` / `--verify` / `--restore <path|--all>` / `--list-archive`。
- `gate:asset-weight`（已加入 `closeout` 阻塞链，closeout 28/28 门全绿）：
  - 仓内可提交证据 ≤ **50MiB**、单文件 ≤ **3MiB**、单 PNG ≤ **1.5MiB**；
  - 全仓大对象（tracked + untracked 非忽略）≤ **5MiB**（新增入库阈值，阻断未来大件直接入 Git）；
  - 校验 manifest 转换/压缩项 sha256+bytes；冷存在场时核对归档项（CI 无冷存则如实 `external_absent` 跳过，不判红）。
- `npm run assets:verify` 全量核对 manifest（转换 666 / 压缩 1 / 归档 739 全 PASS）；`npm run assets:restore -- <path|--all>` 冷存恢复。
- 测试：`test/upg-p0-03-asset-slimming.test.mjs`（6/6 绿：阈值纯函数负测、真实仓库 ≤50MiB、全仓 ≤5MiB、manifest sha、CLI `--gate`、docs 索引/active canonical）。
- 新证据默认压缩写入；后续任何 >1.5MiB PNG / >3MiB 证据文件 / >5MiB 仓内对象被门禁拦截。

### 3.3 链接与引用

- 已更新 180+ 文本文件的精确/相对/同目录引用；另修复 **14 处通配/区间引用**（`acceptance/w11/*`、`w11-02-focus-stop1..8`、`w11-02-loop*-stop*`、`ui-273/live-changediff*`、`ui-370/ui370-ab-*`、`block-161/w2-radius-*`、`block-342/*`、`cultural-watermark/live/*`、`e01-step*` 等）→ `.webp`。
- 被通配引用误判为「无引用」的 41 张 PNG 已从冷存恢复并转 WebP（w11 38 张 + ui-273 2 张 + ui-370 4 张；含随批补转的 block-161 3 张小图），对应归档条目已移出 manifest。
- 复核：`find-refs` 扫描 docs/acceptance 的 `.png` 引用，仅余 **5 处改前既有未解析引用**（`acceptance/ui-212/dock-zh.png`、`block503-outputs/.../h03-dark-hover-*.png`、`block-154/streaming-state.png`、`ui-714/chart-live.png` 等；基线即缺，非本包引入）；无指向已转换/已外置文件的断链；对 manifest 之外无归档引用。
- `docs:check` / `ui:audit:check` PASS；`ui:audit:check` 报 Git 历史 670 个带实现证据编号，未因证据图片格式变化漂移。

## 4. 转换/外置抽样对账（可复跑）

```bash
node scripts/asset-archive.mjs --verify          # 666+1+739 全量 sha256/bytes
node scripts/asset-archive.mjs --gate            # 证据权重 + 全仓大对象 + manifest
node scripts/asset-archive.mjs --list-archive    # 列出 739 条外置
node scripts/asset-archive.mjs --restore <path>  # 单条恢复（--all 全量；已存在需 --force）
```

- 抽样示例：`acceptance/next-05-3d-process/.../front.webp` 等 3D 渲染、`acceptance/block462/*-render.webp`、`acceptance/block-105/p1-eslint-report.json.gz` 均入 manifest；`verify` 逐条比对 sha256+bytes PASS。
- 外置文件恢复后即为原始 PNG/JSON；manifest 的 `from→to`、`originalSha256/originalBytes` 与 Git 历史 `7e83fe119` 可三方对账。

## 5. `.git` 维护与不重写历史

- **未做 history rewrite / filter-repo / 删旧对象**；旧 PNG 大对象仍保留在历史中（基线 493.36MiB 的主体），仅当前树变轻。
- 已跑常规 `git gc`：提交前 `.git` 516.20MiB（含本包新暂存对象）→ **490.42MiB**（-25.78MiB）；**提交后**（新增 675 个 WebP/压缩/证据对象，旧 PNG 仍保留在历史）再 `git gc` 复测 **499.42MiB**（`du`；pack 478.07MiB）→ 较基线 493.36MiB **+6.06MiB（+1.2%）**。结论：不 rewrite 历史时 `.git` 无法靠减重变小，旧 PNG 仍在历史 + 新压缩证据入包；本包只做常规 gc + 新增 ≤5MiB 大对象门禁，阻断未来继续膨胀。
- 大对象入库门禁已落地（§3.2）：全仓 tracked + untracked 非忽略单文件 ≤5MiB；当前最大 `acceptance/block-105/p1-eslint-report.json.gz` 2.82MiB。
- 没有绕开保护路径：`gate:user-assets` PASS（7 项保护路径未入库/未暂存）。

## 6. 未跟踪 WIP（18 项）

详见 `UPG-P0-03-UNTRACKED-WIP.md`：18 项顶层 / 105 文件 / ~8.5MB 全部保留原样，未 add/stage/移动/删除；保护清单 7 项全部在清单内。需 owner 裁决三类：可安全入库（cleanup-retirement、L3 材料、evals 时间戳、e02 flow 等）、可外置（cultural-watermark/live-minimal 3.4MB 重复副本）、可清理（tmp-block342-live、tmp-review、assets/logo.png、first-layer log）。

## 7. 验证结果

- `npm run gate:asset-weight`：**PASS**（repo-eligible 48.22MiB / 50MiB；全仓最大 2.82MiB / 5MiB；转换 666 / 压缩 1 / 归档 739 校验）。
- `node scripts/asset-archive.mjs --verify`：**PASS**（666 / 1 / 739 全量 sha256+bytes）。
- `node --test test/upg-p0-03-asset-slimming.test.mjs`：**6/6 PASS**。
- `npm run test:changed`（closeout 内最终一次）：changed=957 / nodeTests=209（1,608 tests：1,602 pass / 0 fail / 6 skip）；frontend 95 文件 / 730 tests 全 PASS；`docs:check` PASS（688）；`ui:audit:check` PASS（Git 历史 670 编号）。
- 定向：`block351-assetization` / `block351-ear` / `block462-verify-adapter`（4 skip：three-live native binary 在 macOS 当前环境被系统 SIGKILL/spawn -88，按环境缺席跳过）/ `roll-index` 2 套 / `upg-p0-03` 均 PASS。
- `npm run closeout`：**PASS — 28/28 阻塞门全绿**（含 `gate:post-h9-contracts` 187/187、`gate:asset-weight` PASS；报告级 `quality:perf`/`quality:ear` 存量红不改变退出码）。
- 明确未跑：`test:all` 全量、`verify:clean`、`closeout:full`（非本包门槛；CI 全量由 `ci.yml` 负责；新增门待 owner 决定是否同步 CI 11→12 门）。

## 8. 诚实缺口与边界

1. **目标口径**：repo-eligible 48.22MiB ≤50MiB PASS；工作树 raw 55.77MiB（含 7.55MiB gitignored 日志 + 3.55MiB 未跟踪 WIP）与 metrics `du` 65.84MB 未达 50MB 硬线。未删/未移这些非本包可提交文件，避免触碰 WIP 与本地日志；如 owner 要求 metrics `du` ≤50MB，需另行裁决外置本地日志（7.55MiB）与进一步压缩。
2. **`docs/` 总量未降**：README 月滚是索引搬家（-267KB + 新索引 268KB，净 +6.7KB）；doc-index 归入 registry 后 active canonical 仍 18；UI 台账 1.98MB 拆卷延后（见 §2 理由）。
3. **`.git` 不能靠减重变小**：不重写历史前提下旧 PNG 仍在；本包只做常规 gc + 新增大对象门禁；提交前 gc -25.78MiB，提交后复测 499.42MiB（基线 493.36MiB，+6.06MiB/+1.2%），如实登记为「未能减重、阻止继续膨胀」。
4. **历史引用机械迁移**：PNG→WebP/gzip 需更新引用；archive checkpoint 与 completed plan 的 `.png` 文本被机械改为 `.webp`（不改变结论/日期/证据链）；原字节在 Git 历史 + manifest；5 处改前既有未解析引用仍在（未伪造补拍）。
5. **既有红不在本包修**：`test/block67-routes.test.mjs`（403 vs 200）与 `test/block70-mobile-gateway.test.mjs`（bind 默认值 127.0.0.1 vs 测试期望 0.0.0.0）为改前既有失败；本包通过「保留对应证据目录 `acceptance/ui-379/`、`acceptance/block-70/` 原样」避免触发它们，未修 unrelated 代码/测试；`quality:perf` / `quality:ear` 仍为报告级存量红；`quality:ear` 冻结 manifest 未重建（K-26 限制 40–45%）。
6. **three-live 环境**：native binary 在本机被系统 kill（spawn -88），block462 相关 4 用例按环境 skip；非产品功能改动。
7. **新门尚未接 CI**：`.github/workflows/ci.yml` / `verify-clean` 11 门清单未改（docs-audit 已提示需 owner 决策是否同步 11→12 门）；`closeout` 已接 `gate:asset-weight`。
8. **外置冷存是本机同级目录**：不随 Git 分发；新检出/CI 缺冷存时门禁 `external_absent` 跳过归档核对（转换/压缩仍在仓内全验），恢复需本机冷存或从 Git 历史 `7e83fe119` 取原字节；若要跨机长期可追溯，后续可评估 LFS/对象存储（需 owner 决策）。
9. **0 新依赖**；未触碰产品行为/UI/G1+；未代签观感；既有未跟踪 WIP 零触碰（见 §6）。
10. **修复过程记录**：首轮 closeout 在 `gate:post-h9-contracts` 因 19 个 K7/K0–K6 证据 JSON 被外置而红；已从冷存恢复并移出 manifest（归档 758→739），复跑 28/28 全绿；`test:changed` 扩到 209 个 Node 测试仍 0 失败。
