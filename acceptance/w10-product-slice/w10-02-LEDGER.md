# W10-02 工具契约下发裁剪（按域可用性 · 2026-12-09）

## 裁决与范围现读修正

- owner 裁决「行」（建议：按已装领域包+accessMode 裁剪，124→核心子集，保留全量清单可审计开关）
- 现读修正：审查快照「领域专属 32 条」中仅 **model3d（blender）/godot（godot）/generate（内置包）** 三域有真实「未装态」；result-studio/svg 是内核内置能力（无未装态），「按包裁剪」需领域包化（G1 管道）后才适用——本批登记该边界，不硬裁内置域。

## 实现（fail-open + 可审计）

1. `core/petri-server/packs/domain-availability.js`（领域桶基建）：域可用性注册表（惰性探测+60s TTL）；**只裁「明确不可用」**——探测异常/不确定=发（fail-open）
2. `resolveToolDefsForContext`（knowledge-console-tools.js）叠加域过滤（toolSubset 白名单之后）；裁剪明细 log 审计
3. **env `PETRI_TOOL_DEFS_FULL=1` 强制全量**（审计/调试开关）
4. **accessMode 维度如实登记**：现架构是 policy 拒绝制（全量下发+审批门，BLOCK-31 裁决「policy 层零变化」），下发裁剪属行为变更——签名预留未启用，策略待产品数据定后在此注册

## 收益（机器相关，诚实口径）

- 无 blender/godot 机器：省 ~10,209 字符/请求（model3d 12+godot 2 ≈ 15%）
- 本机实测（blender 在、godot 未装）：裁 2 工具省 1,516 字符
- 请求体积占比口径：124 工具 70,101 字符现读（审查快照 69,709）

## 验证

- 契约 test/w10-02-tool-def-pruning.test.mjs 6/6（登记域白名单/核心域永发/明确不可用裁/fail-open/env 开关/子集语义）
- 邻域 33/33（agent-tool-registry 契约随新语义更新：非会话台上下文互不影响=同长度，基线=全量-不可用域）
- BLOCK-325 聚合面不变=零基线变更
