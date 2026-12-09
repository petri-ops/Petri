# W10-01 出核第一切片 + W10-06 内核反向依赖解（2026-12-09）

## 裁决链

- owner 2026-12-09 回「行」裁决方向四项（W10-01/02/05/06）全批；随后追问「RS 已退役为什么还有」→ 归位方案（保留工具面）再次获 owner「行」确认。两次裁决留痕。
- RS 退役语义澄清（写入台账供后续追溯）：退役的是 UI 工作台（2026-11-23 P6），agent 的 result_* 工具面（artifact 编辑链）是活能力——审查 Minor 定性「31 模块 10,466 行全部仍被活代码引用，不是死代码」；model3d/学习模块消费 changeset-service，删除连带砍 3D 链。

## 改动（零行为变化：纯搬移 + 路径改 + barrel 化）

1. **领域桶建立**：`core/petri-server/packs/result-studio/`（领域桶第一个进驻域）——RS 模块族 9 文件 git mv 入驻（result-annotation/context-binding/context-edit/context/edit/selection/summary-tools + result-archive + tool-defs/result-studio.js→tool-defs.js）；被搬文件相对 require 退层 +1（17 处）
2. **消费面更新**：registry/agent-tool-interceptor/tool-defs/tools-executor/mcp/registry×2 + 13 个测试文件（含 block138 的 join 分段形态）
3. **内核反向依赖解（W10-06）**：agent-runner / loop-orchestrator 删直引 `result-context-binding`，改经 agent-tools barrel 消费（barrel 新增 3 导出留因：projectResultStudioToolContext / createResultEditProgressRecorder / finalizeResultEditProgress）——内核机器层零直引领域模块
4. **R6 门禁**：dependency-cruiser 新规则 `R6-kernel-no-domain-pack-direct`（from=agent-runner/loop-orchestrator/helpers/system-prompt，to=packs/）——领域消费面收敛到 barrel 与 registry 两个单入口；depcruise 710 模块 2384 依赖零违规

## 过程抓真（如实登记）

- P7 源绑定路径（scripts/g0-rs-p7-acceptance.mjs）随搬移重锚——源绑定反映真实新位置
- silent-catch 基线路径迁移重锚（result-selection-tools 计数守恒 2，不放宽）
- shared-backend 的 result-* 文件（repository/changeset-service/edit-intent 等）本批不动：R4 方向下 core→shared-backend 合法（非反向依赖），搬移归后续 RS repository 出核切片

## 搬移范围（对照审查快照）

- 本批：RS+artifact 域工具模块族（3,856 行）——RS 名下工具面
- 后续切片：3D/CAD（10,340）、SVG（7,453）、视频/语音/生成（4,596）、computer（1,290）逐域 git mv 入 packs/（每域独立 commit、同套绿）
- 物理拆仓：G1 领域包管道成熟后

## 验证

- 契约 test/w10-01-pack-boundary.test.mjs 5/5（9 文件在位/内核零直引源码面/R6 规则在位/barrel 三符号/RS 域 schema 聚合不变）
- RS 族回归 16 文件 187/187（含 block138 join 形态修复）
- test:changed 全量升级 2774 tests / 0 fail（搬移改 30+ 文件触发 fail-closed 全量）
- quality:arch PASS（R1-R6 无违规）
