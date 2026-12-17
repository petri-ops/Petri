# TRI-REPO-RESIDUAL-2026-12-17 收口报告

- **工作包**：`TRI-REPO-RESIDUAL-2026-12-17`（BLOCK 形态 · 跨三仓单工作包 · R0–R5 一次性完成）
- **用户发令**：2026-12-17「行 TRI-REPO-RESIDUAL-2026-12-17 R0-R5 一次性搞定」（D-K1/D-K2/D-K3/D-B8 默认推荐全批）
- **结论**：`completed`

## 交付物与证据

| 仓/面 | 交付 | 提交/状态 | 验证 |
| --- | --- | --- | --- |
| `../petri-kernel` | K1 旧路径清账；D-K1 域校验迁出（Petri 宿主实现 + `host.validateDomainUploads` 注入）；D-K2 env 键可注入（默认 `PETRI_*` 兼容，新增 `test/kernel/kernel-env-injection.test.mjs` 4 tests）；D-K3 显式 `exports` 清单（82/49/3/7 条，去 `"./*"`）+ `verify:exports` 门禁；D-K4 tsc skip 留因；B6 静默 catch 热点留痕（基线 34 文件/79 处→31/61）；B8 事件日志/SSE 广播抽离 `kernel-cli/lib/protocol-events.mjs`（入口 1078→995 行；有状态 HA 租约状态机保留入口并关闭登记）；B9 `scripts/lib/scan-utils.mjs` 抽离并接入 2 门禁；`kernel`/`kernel-adapters` 0.2.0→0.3.0 + CHANGELOG/README/AGENTS/VERSIONING | commit `2ef8a0a`（tag `kernel@0.3.0`/`kernel-adapters@0.3.0`；无远端，设计） | `npm run check` 绿：verify:versions + verify:exports + boundary gates + silent-catch + **51 tests PASS**（`kernel-check.txt`） |
| `../petri-host-sdk` | H1 `vendor:sync` 同步 kernel `2ef8a0a`（115 文件 + vendor.lock/versions.sourceCommit）；H2 旧路径清账（冻结文件 `host-sdk.v1.freeze.json` 白名单未改）；H3 web-host 示例静默 catch 留痕（基线 12 文件/57 处→10/44）；H4 VENDORING/CHANGELOG/README 同步；host 5+1 包 1.0.0 冻结面/SHA 不变 | commit `cd1e645`（已 push `origin main` 成功） | `npm run check` 绿：verify:versions + verify:dts-parity + boundary + silent-catch + **34 tests PASS**（`host-sdk-check.txt`） |
| `../petri-runtime-kit` | 仓内一致性核对（无代码变更；AGENTS/README/versions/tag 一致） | `9069521`（tag `v0.1.1`） | `npm run check` 绿：**54 tests + 边界 3 + minimal-host e2e 4 步**（`runtime-kit-check.txt`） |
| Petri 打包态 | 重建 mac-arm64 安装包（`Petri-0.0.7-arm64.dmg`，223,269,144B）；校验 `Resources/host/packages/runtime-kit`=0.1.1、`kernel`=0.3.0、13 包就位；`scripts/runtime-hotswap-packaged-drill.mjs`（补无头 safeStorage 开关）PASS（0.0.7 启动→切 0.0.8 快照→手动回滚→坏槽 0.0.9 自动回滚+隔离→detach/attach）；`scripts/runtime-self-evolve-packaged-drill.mjs` PASS（自产槽 0.0.7→0.0.8 双端口切换→坏候选 0.0.9 隔离回滚→控制面渲染） | 本地构建（`-c.electronDist=node_modules/electron/dist`） | `packaged-hotswap-drill.json` ok=true；`packaged-self-evolve-drill.json` ok=true（含 `evolution-evidence/`） |
| Petri 接入与门禁 | pin 更新（kernel `2ef8a0a` 0.3.0 / host-sdk `cd1e645` / runtime-kit `9069521`）；`test/impact-map.json` 新增 `tri-repo-residual` 规则；Petri 测试与脚本同步（block131 / agent-kernel-sdk-s4 / s10） | 本次提交 | `gate:kernel-repo` PASS、`gate:runtime-kit` PASS、`gate:kernel-boundaries` PASS；`test:changed` 307 tests PASS；`docs:check` PASS（254 docs）；`docs:reconcile` 0 异常；`ui:audit:check` PASS；`hygiene:check` PASS；`skills:check` PASS；`npm run closeout` 全绿（`closeout-summary.txt`） |
| 文档 | plan `docs/tri-repo-residual-plan-2026-12-17.md`（completed）；参考 `docs/host-remaining-design-map-2026-12-17.md`（reference）；canonical 回写（registry/README/AUDIT-LOG/roadmap/handoff） | 本次提交 | `docs:check` / `docs:reconcile` PASS |

## 诚实边界 / 未验证范围

- 本地 `electron-builder` 默认下载通道发生 TLS 失败（环境网络），重建验证改用 `-c.electronDist=node_modules/electron/dist`（本地 Electron 44.7.0）完成；产物与资源校验、双 packaged drill 均在重建后的 `Petri.app` 上真实执行。
- 无头环境 macOS Keychain 会阻塞 safeStorage：hotswap packaged drill 与 self-evolve drill 一致使用 `PETRI_DISABLE_SAFE_STORAGE=1`（脚本已同步，行为与既有 self-evolve 演练口径一致）。
- D-B8 为**部分完成 + 关闭登记**：事件日志/SSE 广播已抽离 `lib/protocol-events.mjs`；有状态 HA 租约/主备状态机保留入口（共享可变状态密集，风险收益不匹配），不再挂账。
- host-sdk 冻结面与 protocol v1 schema/freeze SHA 未改；host 6 包版本保持 1.0.0；kernel/runtime-kit 保持无远端、host-sdk 已推 aliyun origin 备份；零新依赖。
- 主仓未抽层未重构（设计模式梳理落 `docs/host-remaining-design-map-2026-12-17.md`，后续另包发令）；UI-763 观感未触碰（维持 `in_progress` 不代签）。

G0 永久 maintained · G1 进行中（六序按令推进）。
