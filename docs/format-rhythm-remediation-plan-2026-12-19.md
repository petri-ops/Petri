# 项目格式与开发节奏整改（多切片包）— FORMAT-RHYTHM-REMEDIATION-2026-12-19

> 状态：`active`（phase `S0-LAUNCH` · 串行槽位）。**2026-12-19 立项**：用户发令「行 你设计一下 直接把所有待做的任务一次性推完 中间不要暂停」——承接同日只读「项目格式与开发节奏全景审查」的 12 项发现（P1×2 / P2×4 / Minor×6），一个包内十切片串行、一次推完。

- **工作包**：`FORMAT-RHYTHM-REMEDIATION-2026-12-19`
- **用户发令**：2026-12-19「行 你设计一下 直接把所有待做的任务一次性推完 中间不要暂停」
- **形态**：多工作面单会话串行切片（每切片 HK-01 红绿先行 + 单提交原子）
- **truthDomain**：`format-rhythm-remediation`
- **来源**：2026-12-19 只读全景审查（基线 HEAD `2434fe951`；35 项只读门禁逐项单跑全绿）

## 1. 范围（切片台账）

| 切片 | 内容 | 对应发现 | 状态 |
| --- | --- | --- | --- |
| S-01 | 仓库漂移修复：取消跟踪 `server/petri.db`、`.gitignore` 规则归位、`AGENTS.md` 目录图与 pin 流程、过期配置注释 | F-01 F-02 F-10 | 进行中 |
| S-02 | 门禁补位：已跟踪运行产物门、`AGENTS.md` 路径锚、CI 与 closeout 门对齐 + 对齐守护测试 | F-01 F-02 F-04 | 未开工 |
| S-03 | 棘轮收敛：`gate:silent-catch` / `gate:console` / `gate:checkjs` / lint warnings 基线下调至现值 | D9-02 | 未开工 |
| S-04 | checkJs 扩面：高变更率模块入 TARGETS，存量错误冻结、只减不增 | F-03 | 未开工 |
| S-05 | 依赖卫生：`typescript` 范围统一、`knip.json` schema 升 6、`install-core-deps` lock 戳、root `react` 依赖评估 | F-09 | 未开工 |
| S-06 | 台账归位与收缩机制：`audit:compact` 待处理区收缩、状态词归位、`workspace-state` 🔴 误判修复、backlog 推进队列终态行 | F-05 | 未开工 |
| S-07 | 协作规范回写：`docs/COLLABORATION.md` 提交规范与分支策略、工作包代号不入新文件名约定 | F-06 F-08 | 未开工 |
| S-08 | 副产物治理：生成物 `generatedAt` 重生成、`audit:compact` 时序 | F-11 | 未开工 |
| S-09 | 发现面：审查提示词入 skill 参考、`_mapSkillRuntimeStatus` 归位、`docs:reconcile` 候选清单 | F-08 F-12 | 未开工 |
| S-10 | 收口：证据落 `acceptance/`、六件套回写、closeout 全链、commit/push | — | 未开工 |

## 2. 非范围（exclusions）

- **不改写 Git 历史**：`server/petri.db` 的历史空库对象不清理（库内 26 表全空、无凭据；清理涉及 force-push 与三身份共享主干，留 owner 另行裁决）。
- **不加 Windows CI 腿**：CI 成本与供给 action 的 Windows 路径未验证，与 W3-NODE-DEBT 假红治理同批。
- **`test:changed` 入 CI**：依赖 W3 清存量红，归 W3-NODE-DEBT。
- **不批量归档 completed 文档**：`docs:reconcile` 只列候选，归档须逐份点名。
- **不删不改名 `g0-rs-*` 退役验收驱动**：维持 FEATURE-SLIMMING-S3「索引不删」裁决。
- **零新依赖**；root `react` 依赖仅在洁净 checkout 验证通过后才移除。
- **零产品行为变化、零 UI 变化**（UI 台账零触碰）。
- **不动 `host/packages/*` 与 7 个独立仓**。

## 3. 依赖与顺序

S-01 → S-02（运行产物门须在取消跟踪后才能转绿）→ S-03 … S-09 互不依赖，按表序串行 → S-10。

## 4. 环境纪律

- 每切片：HK-01 红绿先行 → 改动 → 定向测试 → 单提交原子。
- 全包收口 `npm run closeout` 全链一次（含 `test:changed`）；门禁取证逐项单跑。
- 探测 `*.db` 一律 `file:<路径>?immutable=1`。
- 证据目录：`acceptance/format-rhythm-remediation-2026-12-19/`。

## 5. 验收门禁（完成语义）

1. 每切片 HK-01 红→绿；全包 closeout 全绿；`docs:check` / `ui:audit:check` 绿。
2. 已跟踪运行产物 = 0；`AGENTS.md` 路径锚 0 失效；closeout 门与 CI 差集只剩 allowlist 内的 pin 门且逐条有理由。
3. `AUDIT-LOG`「当前待处理项」无 ✅ 行；`audit:compact` 具备收缩机制并有测试。
4. 零新依赖；零产品行为变化；UI 台账零触碰。

## 6. 执行记录

（逐切片回写）
