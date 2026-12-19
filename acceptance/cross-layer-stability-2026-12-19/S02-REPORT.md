# CROSS-LAYER-STABILITY-2026-12-19 S-02 收口报告

- 工作包：CROSS-LAYER-STABILITY-2026-12-19（动态包 · planned · S-02 单条发令）
- 用户发令：2026-12-19「可以的 直接搞完 S02-08」
- 基线：HEAD = origin/main = `f294708b6`（S-09 收口后，工作区干净）
- 范围：`petri-shell-kit` 独立仓边界复核（评估维持独立 / 回并 `src/`；是否停止新增）→ 明确 Electron 域单消费者包的归属与维护边界

## 1. 评估对象（只读核对）

| 项 | 事实 |
| --- | --- |
| 独立仓 | `../petri-shell-kit`：2 包（`@petri/electron-backend` / `@petri/electron-security` @ 0.1.0，`private:true`，`localOnly:true`） |
| 边界门禁 | `gate:kit-boundary`（宿主无关：零 electron/express/DB/`PETRI_` 字面量、require 仅 node 内建或相对路径、exports 显式无通配）+ `npm run check` |
| 宿主 pin | `shell-kit-repo.pin.json` @ `fbfd9797`（v0.1.0）+ `gate:shell-kit`（HEAD/干净/版本/链接/冻结面 sha256） |
| 消费面 | 壳层 `src/` 10 文件（8 main + 2 ipc + 断链 shim `owned-backend-supervisor`，S-07 清理后 9）+ `server/port-guard.js` 1 处（S-07 收编后 0）；实现 0 electron require（adapter 注入） |
| 领域 | Electron 专属（窗口/进程/安全基线），单消费者（壳层） |

## 2. 结论（裁决落档）

1. **维持独立仓（不并入 `src/`）**：① 动态包 §4 非范围「不重开 7 仓 19 包结构；不新增/删除独立仓」；② 2026-12-19 owner 裁决「7 独立仓同层平级、互不依赖」——回并 = 重开 MAIN-REPO-EXTRACT E2；③ 独立仓已有 `gate:kit-boundary` + `gate:shell-kit` + `npm run check` + CI provision，回并会失去边界守护与冻结面校验；④ 回并仅省一个仓，收益不足以抵消代价。
2. **冻结新增（维护边界）**：包集合冻结 2 包（0.1.0）、exports 显式无通配（`verify:versions` 守护）；仅接受缺陷修复与安全修复；任何新增包 / 新增 exports 入口 / 新增能力须 owner 显式裁决，并走「独立仓改 → check → commit/tag → 更新 pin → pin gate」流程。
3. **机械守护**：架构总览 §7 维护边界段 + 本台账 + HK-01 冻结包集断言；`gate:kit-boundary` / `gate:shell-kit` 继续在 prebuild/closeout 守护。

## 3. 契约测试（HK-01 红→绿）

`test/cross-layer-stability-2026-12-19.test.mjs` 追加 1 断言（S-01 5 + S-09 4 + S-02 1 = 10）：

- 台账 S-02 已收口；架构总览 §7 含维护边界段（冻结新增）；`shell-kit-repo.pin.json` 包集合冻结 2 包且版本均 0.1.0；本目录 S02-REPORT.md + s02-hk01-red/green + s02-closeout.txt 在场。

红态：`s02-hk01-red.txt`（9 pass / 1 fail）；绿态：`s02-hk01-green.txt`（10/10 PASS）。

## 4. 影响面 / 红线

- 零产品代码：仅架构总览 §7 增维护边界段 + 台账/测试/文档/证据。
- 未动独立仓、pin、门禁基线、依赖；未放宽任何门禁；未动 UI（UI 台账 N/A）。
- 动态包 status 仍 `planned`（S-03~S-08 进行中）。

## 5. 验证

- HK-01 10/10（红→绿）；`docs:check` / `docs:reconcile` / `ui:audit:check` / `hygiene:check` / `closeout` 全绿见 `s02-closeout.txt`（报告级既有红 quality:perf / quality:ear 如实登记）。

G0 永久 maintained · G1 进行中（六序按令推进）。
