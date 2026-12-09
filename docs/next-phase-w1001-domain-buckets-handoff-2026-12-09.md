---
capability: next-phase-w1001-domain-buckets-handoff-20261209
status: completed
advice_only: false
goal: W10-01 剩余四域逐域搬移（owner 已裁「行」的方向延续）——SVG/computer/视频语音生成/3D-CAD 四域 git mv 进 packs/ 领域桶，同模式同套绿，每域独立 commit。
acceptance:
  - 七要素齐（目标/顺序/自动推进/完成标准/异常降级/输出格式/边界）
  - 红线三条（不物理拆仓 / 观感零代签 / 新依赖·破坏性停止）
  - 方向授权已在案：owner 2026-12-09 两裁决「行」（方向四项批 + RS 工具面归位批），本阶段为同方向执行延续，无需再次发令裁决方向
  - 与 canonical 现读一致：main b18a2c2c4 / CI 绿 / 串行 active 空
---

# 下一阶段交接提示词（2026-12-09 · W10-01 剩余四域出核）

> **触发**：owner 发令「行 给我个提示词 我要换agent开始工作了」（2026-12-09）。
> **范围依据**：`docs/repair-roadmap-2026-12-07.md` §W10-01（2026-12-09 已更新状态：RS 域第一切片已收口，其余四域待搬）；Jev 单一建议 = **W10-01 剩余四域**（confidence 0.97）。
> **已批方向**：owner 2026-12-09「行」×2（方向四项全批 + RS 工具面归位批）。本阶段是**已批方向内的执行延续**，不是新方向裁决。

## §1 恢复顺序（开工前逐条核对）

1. 读 `docs/AUDIT-LOG.md` 头部（W10/W11 收口记录）+ `docs/repair-roadmap-2026-12-07.md` §W10-01 现读。
2. `npm run state`（分支/WIP/active 槽位）；`git status --short --branch` 干净、HEAD 与 origin/main 对齐；有未知 WIP 立即停。
3. 读先例 `acceptance/w10-product-slice/w10-01-06-pack-boundary-LEDGER.md`（RS 域搬移全模式在案）。
4. 现读统计四域当前分布（`core/petri-server/agent-tools/tool-defs/{svg,model3d,godot,video?}.js`、helpers、routes）——数字一律现读，不抄本文件。

## §2 执行序（每域一个独立 commit，从小到大）

1. **SVG 域**（约 7,453 行，最小先趟）→ 2. **computer 域**（约 1,290 行）→ 3. **视频/语音/生成域**（约 4,596 行，注意 generate 域与内置包 generate.* 的边界——内置包工具不搬，只搬内核静态注册部分）→ 4. **3D/CAD 域**（约 10,340 行，含 blender-provider/model3d-tools 等，最大最后）。

每域标准动作（RS 域先例同款）：
- `git mv` 该域模块（agent-tools/、helpers/、tool-defs/ 域文件）→ `core/petri-server/packs/<domain>/`
- 被搬文件内部相对 require 退层 +1（agent-tools/x.js 一层 → packs/<domain>/x.js 两层）
- 消费面 require 更新（registry/interceptor/tool-defs.js domainModules/routes/mcp/tests/impact-map patterns/package.json 引用——tracked-consistency 门会兜底列出全部漏网）
- tool-defs 域文件搬移时确认 `scripts/functional-surface-audit.mjs` collectToolDefs 的 packs 形态正则匹配（`require('../packs/<domain>/tool-defs')`）
- `npm run test:changed` 同套绿 → closeout 全绿 → commit + push + CI 确认

## §3 棘轮/基线伴生重锚（计数守恒，不放宽）

- `test/silent-catch-baseline.json`：路径迁移条目改名（计数不变）
- `scripts/helpers-placement-ratchet.mjs`：helpers 顶层文件数下降 → `--write` 下调
- `acceptance/block-92/size-baseline.json`：内容指纹漂移 → `node scripts/code-size-ledger.mjs --write`
- `scripts/g0-rs-p7-acceptance.mjs` 等源绑定脚本：路径随迁
- 新增域的 availability 登记评估：packs/domain-availability.js 只登记「有真实未装态」的域（blender/godot 探针已有；SVG/computer 是内核内置域不登记）

## §4 完成标准与验收

- 每域：`npm run test:changed` 0 fail + `npm run closeout` 全绿（含 R1-R6 门禁）+ 域工具 schema 聚合不变（对照搬移前 DOMAIN_TOOL_DEFS 计数）+ commit push CI 绿
- 全部完成：§W10-01 roadmap 状态再更新（四域搬移完成 + 剩余=物理拆仓归 G1）+ AUDIT-LOG 头部/行 + handoff 注记 + snapshot 标签

## §5 异常降级

- closeout 红：定位首失败门禁，根修或棘轮留因重锚（计数守恒），不放宽门禁本体；同一文件 3 次修不好停问 owner
- 某域搬移风险超预期（如 3D/CAD 消费面交叉过深）：该域停下如实报告，不硬搬——四域间无顺序硬依赖，可先收已完成的
- 新依赖/破坏性操作/物理拆仓诉求：保护性停止报 owner

## §6 输出格式

- 每域交付：结论 → 改了什么（文件/符号引用）→ 验证（命令+数值）→ 未决 → 下一步提示（Jev 单一建议）
- 简洁（owner 长期偏好）；收口笔录「G0 永久 maintained · G1 进行中（六序按令推进）」一次
- Skill 透明标签 + jev×N（`npm run decision:session` 现读，不凭记忆）

## §7 边界

- 不物理拆仓（G1 管道成熟后另议）；不动 RS 域（已收口）；观感零代签；不碰 W8/W9 冻结基线（plain CSS 棘轮/theme-token/silent-catch/console——重锚走留因）
- 两条绝对红线：①观感无偏好不代签；②C 类保护（新依赖/破坏性/方向裁决/G1+）停止报 owner
- 未获 owner 发令不启动 W10-01 四域之外的新阶段

## §8 执行完成注记（2026-12-09）

- 本提示词四域已按序全部落地：SVG（424ba768a）→ computer（9330fed0f）→ media（61035cd8f）→ 3D/CAD（d7eb1be2a），共 15 文件 git mv 进 `packs/`；每域独立 commit + push + closeout 24 门全绿 + CI 确认（前三域 success、3D 待确认）。
- 契约扩至 6 域（含 RS），schema 聚合守恒 124；surface-audit 零新增 P1/P2；棘轮路径迁移计数守恒。抓真三处根修（computer/media `__dirname`/`DEFAULT_PACK_DIR` 补层、3D tool-defs 深度误伤）。
- 3D/CAD 按 `DOMAIN_TOOL_DEFS` 域键拆 `packs/model3d/` + `packs/godot/` 两桶，保持 surface-audit 正则不变式。
- 证据=acceptance/w10-product-slice/w10-01-remaining-domains-LEDGER.md。本提示词状态转 `completed`（下一包待 owner 发令）。
