# @petri/kernel-sdk

Protocol v1 薄 TypeScript client（零依赖，`transport` 由宿主注入）。版本 `1.0.0-preview.2`（仓内预览，`private: true`；独立仓 / npm 发布未执行）。

## API

- `createKernelClient({ transport, protocolVersion? })`：返回 `describe / capabilities / runTask / exportState / importState / request`。
- transport 可返回对象或 JSON 字符串响应；客户端校验 `protocolVersion` 与 `requestId` 对齐、结构化错误 code，未知 kind 拒绝。
- 协议定义与兼容基线在 `@petri/kernel` 的 `sdk/`（`protocol.v1.schema.json`、`protocol.v1.freeze.json`、`compat.js`）；当前为 `in-repo-frozen-preview`，不对外公告。
- 本地网络回环扩展类型：`KernelProtocolEvent` / `KernelToolCallRequest` / `KernelToolCallback` / `KernelRunTaskStreamOptions`（SSE 事件帧、tool_call 回调、重连参数）；网络 client 实现在 `core/petri-server/kernel-protocol/client.js`，不改变冻结 schema。

## 类型检查

```bash
node node_modules/typescript/bin/tsc --noEmit --strict --skipLibCheck --target ES2022 --module NodeNext --moduleResolution NodeNext core/packages/kernel-sdk-ts/index.ts
```

版本/变更见 [CHANGELOG.md](./CHANGELOG.md)。

G0 永久 maintained · G1 进行中（六序按令推进）。
