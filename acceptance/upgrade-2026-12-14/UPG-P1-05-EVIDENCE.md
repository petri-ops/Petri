# UPG-P1-05 信任产品化（M）— 收口证据

- 日期：2026-12-15；基线：`main@066328ab3`（UPG-P1-04 收口提交）；用户连续推进终局发令：「行，按 P1-02 开始连续推进」。
- 约束：不删历史 / 不重写 Git 历史；18 项既有未跟踪 WIP 零触碰；观感零代签（UI-760/759/758 `in_progress`）；0 新依赖；不新增并列入口/页面（来源链嵌入既有「生成文件」面板、信任边界嵌入既有「联网检索与抓取」面板）。
- 证据：本文件 + `UPG-P1-05-TRUST-PRODUCTIZATION.json`（Golden 11/11 门禁）+ `UPG-P1-05-GOLDEN-EVIDENCE-BUNDLE.json`（可离线校验的证据包样本）+ `test/upg-p1-05-trust-productization.test.mjs`（HK-01 **6/6**）。

## 1. 每个产物可读来源链（provenance）

- `helpers/trust/artifact-provenance.js`（只读聚合既有真源，不建第二套状态）：
  - **input**：用户请求（task params 最后一条 user 消息）+ 读取类输入文件路径；
  - **commands**：任务工具调用（工具/迭代/脱敏参数摘要/命令/路径/是否关联产物）；
  - **models**：`ai_usage` 按 model/provider/kind 聚合（调用数、输入输出 tokens、缓存读取、估算成本、未知成本计数）；
  - **approvals**：`permission.resolved` / `guard_ack` / `harness_approval_tier` / 审批结果事件（decision/tier/requirement/reasonCode）；
  - **fileDiff**：匹配产物路径的 `workspace_write/workspace_replace` 调用与 tool_result 的 `changeDiff`（added/removed/hunks/truncated；无记录如实 `available:false` + reason）；
  - **verification**：`harness_artifact_verified` / `harness_verification_failed`（sha256/bytes/checks）；
  - **reproduction**：来自已记录工具调用的复现步骤（工作区写/执行/run_tool）。
- 输出 `sourceChain` 可读步骤序列（输入→命令→审批→模型→diff→验证）；`GET /api/ai/agent/task/:taskId/provenance?path=` 与 `GET /api/ai/agent/provenance?conversationId=&taskId=&path=`（仅归属用户可读；越权 403、不存在 404）。
- Golden 实测（隔离后端 + mock provider 真跑一条 workspace_write 任务产出 `trust-artifact.md`）：`/provenance?path=trust-artifact.md` 返回 `steps=input,command,approval,model,diff,verify`，diff `added=2 removed=0`，artifact `verified=true` + sha256，commands/models/approvals/verification 非空。

## 2. 一键导出证据包 + 离线校验

- `helpers/trust/evidence-bundle.js`：
  - `createEvidenceBundle`：组合 provenance + 任务信息 + 产物内容（工作区内安全相对路径、≤512KB 文本）、`computedSha256`/`declaredSha256`、`contentStatus`；`bundleHash = sha256(stableStringify(bundle without bundleHash/bundleId))`。
  - `verifyEvidenceBundle`（纯计算，无 DB/FS/网络）：`bundle_kind` / `bundle_hash` / `artifact_present` / `artifact_paths_safe`（拒绝绝对路径、`..` 穿越、盘符）/ `artifact_content_integrity`（逐产物 `sha256(content) === artifact.sha256`，至少 1 个内容通过）/ `provenance_readable`（items 非空 + sourceChain 非空 + 六节齐全）；篡改/缺来源链/越界路径一律判红。
- 端点：`GET /api/ai/agent/task/:taskId/evidence-bundle` / `GET /api/ai/agent/evidence-bundle?conversationId=&path=`；`POST /api/ai/evidence-bundle/verify`（纯离线校验）。
- 离线 CLI：`node scripts/evidence-bundle-verify.mjs <bundle.json>`（不加载 DB/网络；通过退出 0，失败退出 1）。
- Golden：导出 Golden 证据包 `UPG-P1-05-GOLDEN-EVIDENCE-BUNDLE.json`（1 产物含内容/hash）；HTTP 校验 `ok=true`、CLI 校验 `exit=0 / ok=true`；篡改产物内容后校验必红。

## 3. 信任边界界面（出网记录 / 凭据 / 权限与沙箱）

- `GET /api/ai/trust/overview`（只读、无密钥）：
  - `outbound`：web_search/web_fetch 审计尾部（`web-access-audit.jsonl`）+ 记忆/模型出网审计（`memory_outbound_audit`，不含原文/正文）；
  - `credentials`：渠道配置状态布尔值 + profile 是否具备凭据（不返回任何密钥/秘文）；凭据管理入口沿用既有模型设置；
  - `permissions`：工具契约 2.0 三档分级计数（只读自动 / 写入审批 / 破坏确认，124 工具全覆盖）；
  - `sandbox`：本地优先存储、工作区边界、执行边界、网络边界（默认关/出网审计/拒绝内网）、凭据边界说明。
- 前端（沿用既有面板，无新页面/入口/内联样式增量）：
  - `ArtifactTrustSection` 嵌入既有「生成文件」面板：展示每产物来源链（输入/命令/模型/审批/diff/验证摘要）+ 复现步骤 +「导出证据包」/「离线校验」按钮 + 状态提示；
  - `WebAccessPanel` 既有位置新增只读「出网记录、凭据与权限边界」块：出网计数与最近记录、凭据配置状态（无密钥）、三档权限计数、沙箱/边界说明；无数据时不占位。
- UI-760 记 `in_progress`（观感待 owner 实机过目，零代签）。新前端测试 `ArtifactTrustSection.test.tsx` 2/2、`WebAccessPanel.trust.test.tsx` 1/1；既有 WebAccessPanel/GeneratedFilesSurface/theme-token-contract 共 35/35。

## 4. 安全回归

- 篡改证据包内容 / 篡改 bundleHash / 路径穿越（`../escape.txt`）/ 来源链缺失 → `verifyEvidenceBundle` 全部判红；篡改包 CLI 非零退出。
- 命令参数中的秘密值经 `redactSensitiveValue` 脱敏（`argsSummary` 含 `[REDACTED]`，不含秘密）；信任概览/证据包不含测试凭据明文（`no_secret_leak` 门禁）。
- 越权 provenance 请求返回 `forbidden`；不存在任务 `not_found`；`artifact_paths_safe` 拒绝绝对/越界路径。

## 5. 验证

- HK-01：`node --test test/upg-p1-05-trust-productization.test.mjs` **6/6 PASS**（来源链七节/脱敏/越权拒绝；证据包导出+离线校验+CLI；篡改/路径穿越/来源链缺失安全回归；信任概览无密钥+分级计数+出网/记忆审计+沙箱；证据门禁）。
- Golden：`node scripts/upg-p1-05-trust-productization.mjs` 门禁 **11/11 allPass**。
- 前端：新测试 3/3；既有面板/主题契约 35/35。
- 门禁：`closeout` 全绿；`quality:types` PASS；0 新依赖；18 项 WIP 零触碰。
- 如实缺口：① mock 脚本化 provider 验证信任面机制，不代表真实模型质量；② 证据包仅内联文本类 ≤512KB 产物内容，二进制/超大产物离线校验会如实 `contentMissing`（不伪造）；③ 凭据管理复用既有模型设置/credential store，本包只读展示配置状态；④ 新 UI 块（UI-760）观感未做 owner 实机过目。

## 6. 文件变更（显式清单）

- 新增：`core/petri-server/helpers/trust/{artifact-provenance,evidence-bundle,trust-overview}.js`、`core/petri-server/routes/ai-agent/trust.js`、`scripts/upg-p1-05-trust-productization.mjs`、`scripts/evidence-bundle-verify.mjs`、`test/upg-p1-05-trust-productization.test.mjs`、`frontend/src/components/work-surface/ArtifactTrustSection.tsx` + `.test.tsx`、`frontend/src/components/desktop/DesktopSettingsPanel/sections/WebAccessPanel.trust.test.tsx`、`acceptance/upgrade-2026-12-14/UPG-P1-05-EVIDENCE.md`、`UPG-P1-05-TRUST-PRODUCTIZATION.json`、`UPG-P1-05-GOLDEN-EVIDENCE-BUNDLE.json`。
- 修改：`core/petri-server/routes/ai-agent/index.js`（注册 trust 子域）、`frontend/src/components/work-surface/GeneratedFilesSurface.tsx`（嵌入来源链与证据包）、`frontend/src/components/desktop/DesktopSettingsPanel/sections/WebAccessPanel.tsx`（信任边界只读块）、`test/impact-map.json`、canonical 文档回写（plan / roadmap / handoff / AUDIT-LOG / UI 台账 UI-760）。

G0 永久 maintained · G1 进行中（六序按令推进）。
