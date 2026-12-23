# 工作包立项 / 启动检查单

> 不满足即不启动（豁免须裁决留痕）。canonical：governance SKILL.md。

## 启动前置与登记

- [ ] `npm run state` / `docs/AUDIT-LOG.md`：无 🔴 阻塞
- [ ] `git status` 无未知 WIP（他包面列明、零触碰）
- [ ] 唯一 active 槽位（并行须裁决+文件面隔离）+ 裁决留痕；无裁决不立项
- [ ] 复用既有 ID 或新建有据
- [ ] 轻量包免 plan 文件（plan=条目，对标 TEST-INFRA-DEBT）；独立 plan 含范围、**非范围（exclusions）**、依赖、证据、验收门禁、完成语义
- [ ] 环境纪律：dev 栈（fnm Node 24 + remote-debugging-port）、后端变更须重启、他包零触碰
- [ ] `docs/DOC-REGISTRY.json`（kind/status/truthDomain/entrypoint）+ 链接；`planned → active`，`phase: P0-LAUNCH`
- [ ] AUDIT-LOG 启动登记行（`AUDIT-LOG-ENTRY-TEMPLATE.md`）+ 头部摘要
- [ ] 先声明验收清单+节奏（一次会话/分 P 阶段）
- [ ] 一进一出：若新增机制/表/工具/扩展面，已写明替代哪套旧面与退场时机（禁双轨长期并存）
- [ ] 通用性与安全默认：领域能力不进通用核心（优先领域包/deferred）；安全/策略/DB 默认 fail-closed，不留 `observe` 半成品完成态
- [ ] 行为测试计划：安全/状态机/DB/压缩/Provider 改动计划运行时行为或故障注入测试（不以纯源码正则代替）；删旧测试前核对风险承接
