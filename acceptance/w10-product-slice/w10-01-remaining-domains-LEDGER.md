# W10-01 剩余四域出核（2026-12-09）

## 裁决链

- owner 2026-12-09 两裁决「行」（方向四项批 + RS 工具面归位批）已在案；本阶段为 `docs/next-phase-w1001-domain-buckets-handoff-2026-12-09.md` 授权内的执行延续，无新方向裁决。
- 执行序：SVG → computer → 视频/语音/生成（media）→ 3D/CAD。单工作包串行，每域独立 commit + closeout + push + CI。

## 落地（15 文件 git mv 进 packs/）

| 域 | commit | 搬移文件 | schema 计数 |
| --- | --- | --- | --- |
| SVG | 424ba768a | `svg-tools.js` + `tool-defs/svg.js` + `helpers/svg-ops.js` + `helpers/inkscape.js` → `packs/svg/` | 2（svg_inspect/svg_edit） |
| computer | 9330fed0f | `computer-use-tools.js` + `tool-defs/computer.js` + `helpers/computer-use-host.js` → `packs/computer/` | 9 |
| media（视频/语音/生成） | 61035cd8f | `video-tools.js` + `speech-tools.js` + `generate-tools.js` + `tool-defs/generate.js` → `packs/media/` | 4（generate.*） |
| 3D/CAD | d7eb1be2a | `model3d-tools.js`+`tool-defs/model3d.js` → `packs/model3d/`；`godot-tools.js`+`tool-defs/godot.js` → `packs/godot/` | 12 + 2 |

- 3D/CAD 按 `DOMAIN_TOOL_DEFS` 域键拆两桶：保持 surface-audit packs 正则（`packs/<域>/tool-defs.js`）一域一 schema 文件的不变式。
- media 域只搬内核静态注册部分；内置包 `resources/built-in-packs/petri-pack-create` 的 generate.* provider 实现不搬（handoff §2 红线）。

## 消费面与路径重锚（计数守恒）

- facade `agent-tools/tool-defs.js` 六域 require 改指 `../packs/<域>/...`；registry 逐域改指；routes（svg/computer-use/model3d）改指；browser-tools/worktree-tools 经 `ensureControlConfirmation` 消费 computer 改指；media→model3d 跨域接缝改指 `../model3d/model3d-tools`。
- 被搬文件内部相对 require 退层 +1（共 4+2+12+23 = 41 处）。
- 棘轮路径迁移重锚（计数守恒）：`silent-catch` 306（computer-use-host 3）、`console` 305（computer-use-host 1）、`helpers-placement` 236→235→233→232（逐域下发总量）、`size-baseline` 1 条路径（svg-ops 800 行）、`impact-map` 四域共 22 条路径。

## 过程抓真（如实登记）

1. **computer `__dirname` 上溯漏补层**：`defaultSidecarPath()` 原在 `helpers/` 上溯三级到 repo root，搬 `packs/computer/` 后少一层 → 5 项 sidecar 测试红（`sidecar_not_built`）。补一层后 32 pass / 0 fail（1 环境 skip）。根因=搬移工具的相对深度检查只覆盖 `require()`，未覆盖 `__dirname` 派生路径；同族在 media 域 `generate-tools.js` 的 `DEFAULT_PACK_DIR` 预先发现并补层。
2. **3D `tool-defs/model3d.js` 深度误伤**：通用重锚脚本把原本已正确指向 `../../helpers/model3d-views` 的路径多改一层 → 6 项测试红（`Cannot find module '../../../helpers/model3d-views'`）。根修回 `../../helpers/`；教训=tool-defs 子目录与 packs/<域>/ 目录深度同为 2 层，不能套用 agent-tools 文件（1 层）的退层规则。
3. **前端 item89 集成测试并发互踩**：`AppRailContext.item89.integration.test.tsx` 在 test:changed 的 66 文件并发批次下 2 次失败（`activeConvId` 空），单独跑 1/1 pass、全量单线程 `vitest run --maxWorkers=1` 449/449 pass。零 frontend 文件改动，定性为并发压力下的存量不稳定，非本阶段引入；如实登记不改测试体。
4. **后台无 console 的 node-pty 循环**：`closeout`/后台 `test:changed` 触发 `federation-terminal.test.mjs` 时反复 `AttachConsole failed`（sandbox 后台进程无 console）。规避=test:changed 与 closeout 分跑（`closeout --no_tests` 取其余 24 门绿），3D 域进一步用 Node 批量 + 前端单线程取分段全绿证据。环境限制，非产品红。

## 验证

- 每域 closeout 24 门 PASS（`CLOSEOUT: PASS`）+ test:changed 全绿；3D 域分段：Node 947 tests / 942 pass / 0 fail / 5 skip，前端 449/449。
- surface-audit `--check --worktree`：tools=124/124、P1=0 P2=0、零新增；schema 聚合守恒（SVG2/computer9/generate4/model3d12/godot2）。
- 契约 `test/w10-01-pack-boundary.test.mjs` 扩至 6 域（在位/旧位清空/schema 聚合不变/消费面新路径），全绿。
- CI：SVG 48304466787 / computer 48307991668 / media 48309438459 = success；3D 专属 run 48317082354 在 macOS runner 排队后被 cancelled（非产品失败），紧随其后的最终 run 48317652041（含 3D 代码 `d7eb1be2a` + 收口回写 `c29ddd3eb`）= success，覆盖同样产品状态——四域最终 CI 确认全绿。

## 边界

- 未物理拆仓（G1 领域包管道成熟后另议）；观感零代签；零新依赖；未启动四域外新阶段。
- G0 永久 maintained · G1 进行中（六序按令推进）。
