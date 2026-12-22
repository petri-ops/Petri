# PORTING — 把 petri-dev-infra 复用到其他仓库

自带脚本、模板、flow、原则（脚本位置无关：向上找 `package.json` 定仓库根）。

## 1. 拷贝

整个 `.agents/skills/petri-dev-infra/` 拷到目标仓库同路径；Claude Code 另需 `.claude/skills/petri-dev-infra` 相对链接（内容 `../../.agents/skills/petri-dev-infra`）。

## 2. 接线 package.json

```json
{
  "scripts": {
    "state": "node .agents/skills/petri-dev-infra/scripts/workspace-state.mjs",
    "hygiene:check": "node .agents/skills/petri-dev-infra/scripts/hygiene-check.mjs",
    "closeout": "node .agents/skills/petri-dev-infra/scripts/closeout-gates.mjs",
    "verify": "node .agents/skills/petri-dev-infra/dev-verify/run.cjs"
  }
}
```

## 3. 可移植性矩阵

| 资产 | 可移植性 | 说明 |
| --- | --- | --- |
| `.agents/skills/petri-dev-infra/scripts/hygiene-check.mjs` | 开箱即用 | 只依赖 git；临时命名模式可按目标仓改 |
| `.agents/skills/petri-dev-infra/scripts/closeout-gates.mjs` | 开箱即用 | docs/ui-audit/tests 三门探宿主 `scripts/`，缺失标 SKIP-with-reason |
| `.agents/skills/petri-dev-infra/scripts/workspace-state.mjs` | 开箱即用（降级） | Git 区块通用；AUDIT-LOG/DOC-REGISTRY 缺失时诚实降级 |
| `dev-verify/` | 需一步接线 | CDP 客户端懒解析宿主 `scripts/g0-rs-p7-cdp.cjs`——自备等价 `CdpClient` 或拷贝该文件 |
| `templates/delegation-contract.md` | 开箱即用 | 纯流程模板 |
| `references/PRODUCT-PRINCIPLES.md` | 开箱即读 | 非 canonical 速查，按目标仓治理校正 |
| `references/DEV-DECISION-TOOLS.md` | 开箱即读（方法论层） | opt-in 选型/θ 门与红线通用；npm 命令按目标仓接线 |
| 决策/校准代码层 | 需一步对接 | 源码在格物 `server/helpers/` + `scripts/`：`judge-core` 经 overrides 解耦；`decision-api` 打 `{baseUrl}/v1/systemone`；校准方法论照搬 |

## 4. 写第一个 flow

参考 `dev-verify/flows/_template.cjs` 与 `dev-verify/README.md`。只连既有 dev 栈不代启停；证据落 `acceptance/`；断言不可编造。

## 5. 回到格物仓库

无需操作——`package.json` 已接线。
