# KERNEL-SDK-G10 本地端点 smoke — 收口证据

- 日期：2026-12-15；用户确认裁决 C 端点：本地 Petri 现成 DeepSeek 配置（`~/Documents/Petri-Local/ai-settings.json` 的 `model_profiles[id=deepseek-chat]`；凭据 `credential-store.get('deepseek')` 内存解密）。
- 工作包：`KERNEL-SDK-G10-LOCAL-ENDPOINT-SMOKE`；仅执行单次最小 `kernel-cli --provider openai-compatible` smoke；无任何发布/推送动作。
- 证据：本文件 + `KERNEL-SDK-G10-SMOKE.json`（元数据）+ `test/agent-kernel-sdk-g10-smoke.test.mjs`（HK-01 **2/2**）。

## 1. 配置与密钥处理

- profile：`id=deepseek-chat`、`provider=openai-compatible`、`baseUrl=https://api.deepseek.com`、`model=deepseek-flash`。
- 凭据：运行时 `createCredentialStore({ settingsDir }).get('deepseek')` 从 `ai-credentials.json` 解密（storageBackend=file），仅在 Node 进程内存持有；通过子进程环境变量 `KERNEL_CLI_API_KEY` 传入 `kernel-cli`，不写文件、不打印、不进入 shell 参数/历史；临时 store 目录在子进程结束后删除；证据 JSON 不含 `apiKey`/密文/`Bearer`/`sk-` 形态值。

## 2. 单次最小 smoke

- 命令形态：`node scripts/agent-kernel-sdk-g10-smoke.mjs` 内部 spawn `node core/packages/kernel-cli/cli.js --provider openai-compatible --goal "Reply with the single word OK." --json --no-orchestrator --max-steps 2 --store <tmp>`。
- 结果（元数据）：
  - `exitCode=0`、`status=completed`、`ok=true`；`steps=1`、`toolCalls=0`；
  - `traceTypes=[task_started, model_requested, task_completed]`；
  - `usage={inputTokens:294, outputTokens:2, totalTokens:296, costCNY:0}`；
  - `durationMs=792`；`outputPreview="OK"`（outputLength=2）；`stderr=""`；
  - `external={networkCall:true, endpoint:'https://api.deepseek.com', succeeded:true}`。
- 单次调用，无重试、无其他外部网络动作。

## 3. 验证结果

- HK-01 `test/agent-kernel-sdk-g10-smoke.test.mjs` **2/2**：元数据证据字段完整；证据与脚本无密钥/密文/Authorization 泄漏。
- 既有回归：S0–S11 HK + G-10 HK 合并 `closeout` 门禁（见本次提交）；边界 kernel 74/0、adapter 38/0 不变；0 新依赖；未跟踪 WIP 零触碰。

## 4. 剩余事项

- **G-10**：✅ 已收口（本地 DeepSeek OpenAI-compatible 端点 smoke 通过；元数据证据已落盘）。
- **G-03**：✅ 已收口（JDK 17 Java client 实测通过）。
- **G-09**：✅ 已收口（protocol v1 仓内冻结 preview，不对外公告）。
- **G-04**：确认不发布，保持 `private:true`。
- **G-07 备注**：arm64 DMG 已由 S10 完成；x64 交叉构建下载超时、NSIS 未在 macOS 构建（环境限制）。

G0 永久 maintained · G1 进行中（六序按令推进）。
