# CROSS-LAYER-STABILITY-2026-12-19 S-01 收口报告

- 工作包：CROSS-LAYER-STABILITY-2026-12-19（动态包 · planned · S-01 单条发令）
- 用户发令：2026-12-19「可以的 开整吧」
- 基线：HEAD = origin/main = `54014319c`（工作区干净；新测试文件未跟踪）
- 范围：S-01 壳层对 kernel 的 3 处边角引用收口 → 壳层 `src/` 对 kernel 包 0 引用

## 1. 改动（3 处）

| 文件 | 改动前 | 改动后 |
| --- | --- | --- |
| `src/diagnostic-redaction.js` | resolver 指向 `host/packages/kernel/lib/redaction.js`（实为 `@petri/std/redaction.js` 兼容 re-export） | 直引 `host/packages/std/redaction.js`（dev + packaged 两路） |
| `src/mcp-server.js` | 两处 `require(kernel-adapters/lib/logger)` | 壳层本地 `logError(msg, meta)`（error 级；dev 人读 / prod JSON；写 stderr，不污染 stdio 协议通道）；`mcp_tool_error` / `mcp_resource_error` 事件名与字段保留 |
| `src/main/runtime-hotswap-wiring.js` | `computeProtocolDigest` 用 `resolveCore("packages","kernel-sdk-ts","protocol.js")` | 按 runtime-kit 宿主契约 `DEFAULT_LAYOUT.protocolFile` 解析（`path.dirname(resolveCoreRoot())` + `protocolFile`，同一文件、同一 sha256）；导出 `computeProtocolDigest` 供测试 |

行为不变：脱敏原语同源（std/redaction.js）；错误日志同 stderr、同事件名；协议摘要值与原实现一致（HK-01 断言）。

## 2. 契约测试（HK-01 红→绿）

- 新增 `test/cross-layer-stability-2026-12-19.test.mjs` 5 断言：
  1. 壳层 `src/` 对 kernel 包 0 引用（扫描 `kernel` / `kernel-adapters` / `kernel-sdk-ts` / `kernel-cli` / `@petri/kernel` 引用形态）；
  2. diagnostic-redaction 直引 `@petri/std/redaction`（dev + packaged）+ 脱敏行为保持；
  3. mcp-server 不引 kernel-adapters、本地 logger 写 stderr、错误事件名保留；
  4. runtime-hotswap-wiring 不硬编码 kernel-sdk-ts、`computeProtocolDigest()` 等于 `host/packages/kernel-sdk-ts/protocol.js` 的 sha256；
  5. 六件套回写 + 证据落盘。
- 同步 `test/diagnostic-redaction.test.mjs`：路径断言 `kernel/lib/redaction.js` → `std/redaction.js`；`redactSensitiveValue` require 改 `std/redaction.js`。
- 红态：`hk01-red.txt`（代码层 4 断言 fail）；绿态：`hk01-green.txt`（5/5 PASS）。

## 3. 影响面 / 红线

- 只动壳层 3 个文件 + 2 个测试文件 + 测试映射/文档/证据；未动 `server/`、独立仓、pin、门禁基线。
- 零新依赖；未放宽任何门禁；未动 UI（UI 台账 N/A）。
- 动态包状态保持 `planned`（S-02~S-08 仍待 owner 逐条发令）；本次仅 S-01 收口。

## 4. 验证

- HK-01 5/5（红→绿）；`test:changed` 定向 170 pass / 0 fail / 2 skip（含 `docs-check`）；`docs:check` 287 PASS / `docs:reconcile` 0 issues / `ui:audit:check` / `hygiene:check`；`closeout` **PASS**（35 门禁全绿；报告级既有红 quality:perf / quality:ear 如实登记）。
- 备注：`resolveCoreRoot` 因 wiring 新引用从 knip 未用导出集消失（保留面 249→248）；`knip-ratchet` 提示可 `--update` 下调基线，但下调会选中 `petri-redundancy-cleanup-2026-12-15` 规则 → 命中既有红 `test/host-sdk-h5.test.mjs`（SERVER-PROMOTE 后 stale 断言，已登记既有红、不代修），故本次基线未下调（`knip-ratchet` 仍 PASS，无新增），留待既有红清理时一并处理。
- 证据目录：`acceptance/cross-layer-stability-2026-12-19/`（本文件 + hk01-red.txt + hk01-green.txt + targeted-tests.txt + closeout.txt）。

G0 永久 maintained · G1 进行中（六序按令推进）。
