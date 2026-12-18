# FEATURE-SLIMMING-S0-2026-12-18 收口报告 — 功能面证据化盘点

- 基线：`de18431e5`；只读脚本 `scripts/feature-surface-inventory.mjs`；证据 `acceptance/feature-slimming-2026-12-18/inventory.json`
- 用户问「是否够彻底、开整还是复核一次？」→ 裁决：**审计框架够、删除证据不够**；不再人工泛读，开整 S0 把复核固化为可复算证据。S0 = 只读复核，不是删除。

## 1. 盘点结果

| 面 | 结果 | 解释 |
|---|---|---|
| REST 端点 | 374 个：**81** 前端静态引用、**292** 无静态引用、**1** 有意链式重复（`POST /api/ai/agent/task/:taskId/resume`） | “无静态引用”包含 admin/内部/动态调用，不等于死端点；不能据此批量删 |
| knip 250 冻结键 | **82** 动态入口/历史证据；**151** 静态可见；**17** 保留文件；**0** 真死候选 | 上一轮审计中的“S2 死代码逐案清理”在本方法下**无候选可删**；不应为了降基线而删证据 |
| UI 路由 | 17 条（含 2 条 `*`）；`/skills`、`/plugins`、`/project/:id/results` 导航字面引用 0（历史重定向）；4 条 window 路由由 IPC/窗口注册表打开，字面子引用 0 属正常 | 无“完全不可达”路由证据；入口收敛仍需 owner 偏好裁决 |
| 工具分层 | 124 总 / 53 golden-core / 69 domain-pack / 2 compat-legacy（删除候选 `generate_methods`、`verify_state`，已裁决不删） | 按需加载已裁决不做，未在 S0 重开 |
| 规模 | 设置分区 17（类型枚举口径，含 core 5）、技能 14、内置包 4、脚本 248、源码文件 2,679；文档 268（reference 55 / completed 170 / archived 28 / active 15） | 历史证据/脚本是保留面，不按数量判冗余 |

## 2. 结论与对瘦身计划的修正

1. **原审计 S2（死代码逐案清理）证据不足**：knip 250 键经两维分类后真死候选为 0；`knip-ratchet` 基线不应下调，也不应删任何 dev-verify flow / acceptance 脚本。
2. **S1 范围收敛到 1 项低风险删除**：仅 `/api/ai/interpret` 410 退役桩（前端明确“不接遗留 interpret 模板”，零活消费者）；helper/校准脚本/历史测试保留，不按 S0 结果扩大到 REST 292 个“无静态引用”端点。
3. **S3 发现面折叠维持**：文档/脚本索引化（不删文件）、Result Studio 内核资产加退役注记；属治理注记，不是功能删除。
4. **S4 结构性瘦身继续不启动**：工具按需加载、设置分区合并、入口收敛均撞已裁决冻结项，需 owner 改判。
5. **S0 完成 ≠ 已瘦身**：本波次只产出证据；任何删除仍须另包 HK-01 + 定向测试 + closeout。

## 3. 门禁

- 脚本只读：两次运行 `inventory.json` 除 `generatedAt` 外完全一致（reproducible=true）。
- HK-01 `test/feature-surface-inventory.test.mjs` 5/5 PASS；impact-map 规则 `feature-slimming-s0` 登记。
- `docs:check` 269 PASS；`docs:reconcile` 0 候选/0 issues；`closeout` 全绿（报告级既有红如实登记）。
- 零产品代码改动、零删除；已裁决冻结项 7 类未触碰。

G0 永久 maintained · G1 进行中（六序按令推进）。
