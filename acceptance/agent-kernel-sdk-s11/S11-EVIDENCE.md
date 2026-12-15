# KERNEL-SDK-S11 外部条件裁决落地 — 收口证据

- 日期：2026-12-15；基线 `main@d824e9197`（S10 收口）；用户完成 KERNEL-SDK-EXTERNAL-CONDITIONS 裁决。
- 范围：G-03 Java client 实测；G-09 protocol v1 仓内冻结基线（裁决 B）；G-10 本地/内网 OpenAI-compatible 端点 smoke 就绪（端点待用户提供）；G-04 确认不发布（裁决 A）。不执行对外动作。
- 证据：本文件 + `KERNEL-SDK-S11.json`（Golden **4/4**）+ `test/agent-kernel-sdk-s11.test.mjs`（HK-01 **4/4**）。

## 1. G-03 Java client 实测（JDK 已可用）

- 本机已存在 Homebrew `openjdk@17`（`/opt/homebrew/opt/openjdk@17`，17.0.19）但未链接到 PATH；本次按授权将 `java`/`javac` 链接至 `/opt/homebrew/bin`（系统 PATH，不引入项目依赖）。
- 版本：`openjdk 17.0.19` / `javac 17.0.19`。
- 实测：`javac` 编译 `core/packages/kernel/sdk/clients/java/PetriKernelClient.java` + 临时 `Main.java`；经 `PetriKernelClient` 调 `node core/packages/kernel-cli/cli.js --auto-approve --store <tmp>`：
  - `describe()` → `ok:true`、`@petri/kernel`；
  - `runTask()`（goal=`echo java s11`）→ `ok:true`、`echo:echo java s11`。
- 仅本机进程与临时文件，无网络调用。S3 Java 测试同步由 skipped 转为实际通过（6/6）。

## 2. G-09 Protocol v1 仓内冻结（裁决 B）

- 新增 `core/packages/kernel/sdk/protocol.v1.freeze.json`：
  - `status: in-repo-frozen-preview`、`announced: false`、`protocolVersion:1`、`apiVersion:1`、`kernelContractVersion:1`、`stateSchemaVersion:1`、`descriptionSchemaVersion:1`、`sdkVersionAtFreeze: 1.0.0-preview.2`、`breakingChangesPolicy: major-only`、`frozenAt: 2026-12-15`；
  - `schemaSha256=ffcb842c7b50a29ae5671f3ed1c7543fa5068a225c7c657b93963923e179e483`（锁定 `protocol.v1.schema.json` 当前基线）。
- `sdk/compat.js` 导出 `PROTOCOL_V1_FREEZE`（读取 freeze JSON）；SDK 版本保持 `1.0.0-preview.2`，不对外公告；后续破坏性改动只进大版本（`DEPRECATION_POLICY.breakingRequiresMajor=true` 已钉）。
- `README.md` 与 kernel/SDK `CHANGELOG.md` 已登记仓内冻结说明；测试校验 schema 指纹/字段/版本约束。

## 3. G-10 本地端点 smoke（裁决 C，端点待用户提供）

- 参考 adapter `core/packages/kernel-cli/adapters/openai-compatible.js` 就绪；`kernel-cli --provider openai-compatible` 在无配置时 fail-closed：exit 1 + `provider_config_missing`（不发起网络调用）。
- 当前 `KERNEL_CLI_API_KEY` / `KERNEL_CLI_BASE_URL` / `KERNEL_CLI_MODEL` 均未提供；**未执行网络 smoke**，状态 `pending-user-endpoint`。端点提供后按授权执行单次最小 smoke 并补证据。

## 4. G-04 不发布确认（裁决 A）

- 包保持 `private:true`、无 `publishConfig`、根 scripts 无 `npm publish`/`gh release`；未执行对外动作，不建独立仓。

## 5. 验证结果

- HK-01 `test/agent-kernel-sdk-s11.test.mjs` **4/4**：Java 实测；protocol v1 仓内冻结（schema 指纹/字段/版本）；G-10 adapter/CLI 缺配置 fail-closed；G-04 private/无发布命令。
- Golden `scripts/agent-kernel-sdk-s11.mjs` → `KERNEL-SDK-S11.json` **4/4**：java_runtime_and_client、protocol_v1_in_repo_freeze、provider_local_smoke_readiness、g04_no_publish_confirmed。
- 回归：S0–S11 HK **59/59**；边界 kernel 74 文件 0 违规、adapter 38 文件 0 违规；`closeout` 28/28；0 新依赖；未跟踪 WIP 零触碰；未执行任何对外发布或网络 smoke。

## 6. 剩余 / 待用户

1. **G-10**：待用户提供本地/内网 OpenAI-compatible 端点（baseUrl/model/key）后，按裁决 C 执行单次 smoke 并补证据。
2. **G-07 备注**：arm64 DMG 已由 S10 完成；x64 交叉构建下载超时、NSIS 未在 macOS 构建（环境限制，不伪造）。
3. **G-04**：确认不发布；无对外动作。

G0 永久 maintained · G1 进行中（六序按令推进）。
