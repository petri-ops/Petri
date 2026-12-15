# KERNEL-SDK-S5 缺口补强 — 收口证据

- 日期：2026-12-15；基线 `main@5365d3681`（S4 收口）；用户「继续」。
- 范围：S3/S4 遗留可补缺口 — G-02 参考 provider adapter、G-05 模拟 packaged 布局加载、G-06 模型自动规划 planner + CLI `--auto-plan`；对外独立仓/npm 发布与外部条件项不做。
- 证据：本文件 + `KERNEL-SDK-S5.json`（Golden **6/6**）+ `test/agent-kernel-sdk-s5.test.mjs`（HK-01 **5/5**）+ 缺口台账 `acceptance/agent-kernel-sdk-s4/GAP-DISPOSITION.md`（S5 行已更新）。

## 1. OpenAI-compatible 参考 adapter（宿主侧，零依赖）

- `core/packages/kernel-cli/adapters/openai-compatible.js`：`createOpenAICompatibleProvider({ apiKey, baseUrl, model, fetchImpl })`。
  - 请求映射：kernel messages → OpenAI messages（assistant toolCalls→tool_calls、tool 消息 tool_call_id），tools → function 工具定义，POST `<baseUrl>/chat/completions`，Authorization Bearer；
  - 响应归一：content / tool_calls(arguments JSON)/usage(prompt/completion tokens → input/outputTokens)；HTTP 错误→`provider_error`，响应非 JSON/缺 choices→`invalid_provider_response`，配置缺失→`provider_config_missing`；错误消息不回显 apiKey。
  - 测试用注入 fetch（无网络）；kernel.runtime 集成跑通 工具调用→最终答复（tokens 19/7）——参考 adapter 与 zero-host kernel 端口闭环。
- CLI：`--provider openai-compatible`（env `KERNEL_CLI_API_KEY`/`KERNEL_CLI_BASE_URL`/`KERNEL_CLI_MODEL`）；缺配置实测 exit 1 + `provider_config_missing`（无网络调用）。真实线上调用（G-10）保持 external-blocked。

## 2. 模型自动规划 planner + CLI `--auto-plan`（G-06）

- `core/packages/kernel/orchestration/planner.js`：`planTaskOrchestration({ modelProvider, task })`：
  - 通用 planner system prompt（无私有提示词/人设）；调 ModelProvider.complete（metadata purpose=orchestration_plan）；从 content 提取 JSON（支持 ```json 代码块）→ `validateOrchestrationSpec` 校验；错误结构化：`invalid_plan` / `invalid_plan_payload` / `duplicate_subtask_id` / `invalid_orchestration_spec` / `orchestration_budget_exceeded`；已有 orchestration 直接返回 `source:'provided'`。
  - 结果直接交给 `createTaskApi().runTask` 编排执行（实测 2 子任务 parallel）。
- CLI `--auto-plan`：mock provider 返回计划→Task API parallel 执行→`completed / echo:echo hello / toolCalls 1`；README 同步说明。

## 3. 模拟 packaged 布局路径加载（G-05）

- `scripts/kernel-packaged-layout-check.mjs`：临时创建 `Resources/core/packages/{kernel,std}`（复制真实包，79 文件），在 `Resources/core/petri-server/host-smoke.js` 以相对 require `../packages/kernel/index.js` 加载并跑最小 runtime（describe + runAgentTask）→ `ok=true / @petri/kernel / runtime=completed / output=packaged-ok`；不重打完整安装包（G-07 保持外部/待令）。

## 4. 验证结果

- HK-01 `test/agent-kernel-sdk-s5.test.mjs` **5/5**（adapter 映射/解析/错误脱敏/配置缺失 + runtime 集成、planner 正负例+Task API、CLI --auto-plan、模拟 packaged 布局、CLI provider 缺配置报错）。
- Golden `scripts/agent-kernel-sdk-s5.mjs` → `KERNEL-SDK-S5.json` **6/6**：openai_adapter_contract、planner_and_cli_auto_plan、cli_provider_config_error、packaged_layout_simulated（79 文件/runtime completed）、boundary_gate（71 文件 0 违规）、docs_updated。
- 静态门禁：`quality:lint` 0 error；`quality:knip:check` PASS；`gate:checkjs` PASS；`closeout` 28/28；0 新依赖；未跟踪 WIP 零触碰。

## 5. 剩余缺口（外部/待 owner，不伪造）

1. **G-03 Java client**：本机无 Java Runtime（`javac`/`java` 不可用）未编译/运行；源码就绪；维持 external-blocked。
2. **G-04 独立仓 / npm publish / 对外分发**：`@petri/kernel`、`@petri/kernel-sdk` 均 `private: true`；未执行任何发布；待 owner 单独发令。
3. **G-07 完整安装包重打（DMG/NSIS）**：G0 边界；本包用模拟 packaged 布局验证加载；真实出包另发令。
4. **G-09 协议正式 v1 冻结**：当前 SDK `1.0.0-preview.1` / Protocol v1 仓内预览；对外兼容承诺随发布裁决确认。
5. **G-10 真实线上 Provider / 公网实测**：参考 adapter 仅注入 fetch 验证；线上实测待凭据/网络条件。
6. **保留**：G-01 已由 S4 收口（30 文件纯模块迁入内核）；G-08 旧路径薄 shim 保留为兼容层（非债务）；env 耦合 2 文件（stream-stall-watchdog/tool-retry-policy）与 providers/db/route 耦合模块仍留宿主 adapter。

G0 永久 maintained · G1 进行中（六序按令推进）。
