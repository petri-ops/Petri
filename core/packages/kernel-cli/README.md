# @petri/kernel-cli

Petri Kernel 第二宿主最小 CLI（仅依赖 `@petri/kernel` + Node 内置）。版本 `0.2.0`，`private: true`。

## 用法

```bash
# mock provider 跑任务 + 状态导出
node core/packages/kernel-cli/cli.js --goal "echo hello" --tools echo --auto-approve --json --store /tmp/kernel-cli.json

# OpenAI-compatible provider（凭据经环境变量注入，不落盘）
KERNEL_CLI_API_KEY=... KERNEL_CLI_BASE_URL=... KERNEL_CLI_MODEL=... \
  node core/packages/kernel-cli/cli.js --provider openai-compatible --goal "Hello" --json --no-orchestrator --max-steps 2

# JSON-lines 协议模式（供薄 client 调用）
node core/packages/kernel-cli/cli.js --protocol --auto-approve
```

- 关键参数：`--provider mock|openai-compatible`、`--auto-plan`、`--protocol`、`--no-orchestrator`、`--auto-approve`（默认拒绝审批）、`--store`、`--state-out`、`--max-steps`。
- 安全边界：缺 provider 配置返回结构化错误 `provider_config_missing`（不发网络请求）；私钥只从环境变量读，代码/证据不输出凭据。
- 版本/变更见 [CHANGELOG.md](./CHANGELOG.md)。

G0 永久 maintained · G1 进行中（六序按令推进）。
