# W4 · production 域 security/detect-object-injection 分诊（2026-12-22）

## 口径

- 基线：`test/lint-warnings-baseline.json` P1293 / T234 / S317（total 1844）；production 域 `security/detect-object-injection` 1207 处 / 332 文件（另有 exhaustive-deps 85、no-explicit-any 1）。
- 分诊标准：键来自外部输入（HTTP body/query、导入配置文件、pack 清单、plugin 清单、工具名/参数/LLM 指令、后端原始状态词）并用于对象属性读写 → 真实，改 Map / 自有可枚举键守卫；数组/字符串/位运算下标、静态封闭词表内部键 → 误报或留待后续。
- 守卫形态：`Map`（配置/词表/状态聚合）或 `ownValue`（`Object.entries(...).find(([k]) => k === key)?.[1]`，仅自有可枚举键；数组更新用 `splice`，字符串索引用 `charAt`）。

## 已修复（22 文件 / 264 处，production warnings 1293 → 1029）

| 文件 | 处数 |
| --- | ---: |
| `server/helpers/decision-config.js` | 22 |
| `server/domain/pack-scientific-profiles.js` | 19 |
| `server/domain/artifact-profiles.js` | 17 |
| `server/helpers/config/reasoning-config.js` | 16 |
| `server/helpers/pack/pack-methods.js` | 15 |
| `server/helpers/feature-flags.js` | 13 |
| `src/plugin-manager.js` | 13 |
| `server/helpers/ai-settings.js` | 10 |
| `server/helpers/model3d/model3d-scene-store.js` | 10 |
| `server/helpers/web/ip-geo.js` | 10 |
| `server/helpers/observability/job-live-log.js` | 9 |
| `server/routes/external-import.js` | 8 |
| `server/domain/result-edit-controls.js` | 7 |
| `server/helpers/config-transfer.js` | 7 |
| `server/helpers/mcp-server-policy.js` | 7 |
| `server/helpers/agent-user-rules.js` | 6 |
| `server/helpers/config/data-retention.js` | 6 |
| `server/helpers/web/web-search-config.js` | 6 |
| `server/domain/pack-write-bridge-contract.js` | 6 |
| `frontend/src/components/copilot/toolActivity.ts` | 33 |
| `frontend/src/components/copilot/gen-ui/assistantDirectiveParser.ts` | 12 |
| `frontend/src/lib/statusProjection.ts` | 12 |

覆盖面：设置/配置导入导出与 patch（feature-flags、decision-config、ai-settings、config-transfer、external-import、mcp-server-policy、data-retention、web-search-config、reasoning-config、agent-user-rules）、领域包/插件清单（pack-methods、pack-scientific-profiles、artifact-profiles、pack-write-bridge-contract、plugin-manager）、工具/模型与运行期投影（result-edit-controls、model3d-scene-store、job-live-log、ip-geo、toolActivity、assistantDirectiveParser、statusProjection）。

## 剩余（943 处 / 310 文件，未在本轮强行清零）

- 数组/字符串/位运算下标（启发式误报）：`frontend/src/lib/markdownDiff.ts` 36、`server/helpers/scene3d.js` 34、`server/agent-tools/workspace-tools/change-diff.js` 13、`server/packs/svg/svg-parse.js` 12、`frontend/src/lib/workSurface/sceneFeatures.ts` 8 等。
- 静态封闭词表/内部结构键：`server/domain/result-plugin-validator.js` 12、`server/domain/result-compare-utils.js` 10、`server/domain/result-scientific-compare.js` 10、`server/helpers/approval/upload-domain-validation.js` 10 等（多数为数组/字符串索引或内部常量键）。
- 仍待逐文件确认的外部输入候选（W4b 候选）：`server/agent-tools/tool-events.js` 16、`frontend/src/components/work-surface/Model3DReviewPanel.tsx` 13、`frontend/src/lib/scene3d.ts` 13、`server/helpers/model3d/scene3d-validation.js` 12、`server/agent-tools/learning-tools.js` 11、`server/helpers/decision-api.js` 10。

## 验证

- `node scripts/lint-ledger-verify.mjs --update`：PASS（P1029 / T234 / S317，total 1580；台账 58 文件 59 条逐条相等，errors 81）；`npm run quality:lint` 0 errors / 1580 warnings；`npm run quality:types` PASS。
- 定向测试全绿：`block199-config-compat`（8/8，含新增原型链键拒绝断言）、`block201-config-transfer`、`block200-reasoning-config`、`block116-decision-platform`、`block199-threshold-runtime`、`block199-report-guard-point`、`block247-web-tools`、`block210-data-retention`、`block160-user-rules`、`block203-agent-rules`、`block220-pack-methods`、`block234-methods-templates`、`block126-job-live-log`、`w2-ip-geo-gate`、`large-file-opt-2026-12-22`（toolActivity 699 行 <700）；前端 Vitest `statusProjection` / `assistantDirectiveParser` / `toolActivity` / `ToolActivityList` 69/69。
- `npm run test:changed` 暴露 4 项**本轮之前既有红**（均非 W4 改动文件，W5 打包待裁决/另批）：① `test/a3-d1-lesson-injection-guard.test.mjs` 13 — `server/helpers/learning/lesson-injection-guard.js` 被 W1 日志清理加入 `require('../../logger')`，与「guard 纯模块」契约冲突；② `test/block477-filetree-repro.test.mjs` G2 — RightFileTree 被 W2C-2 拆分后源码锚点不在原文件；③ `test/known-red-cleanup-2026-12-19.test.mjs` KR-03 — W1-C 改动热路径文件后 perf `coreSha` 未重锚；④ `test/vendor-layout.test.mjs` — `server/ARCHITECTURE.md` 与 `test/skill-refs-integrity.test.mjs` 仍含 `host/packages` 字面量。其余受影响 Node 测试（1018 pass / 4 skip）与前端 Vitest 560/560 全绿。
- `node scripts/checkjs-ratchet.mjs`：PASS（1650/1650，存量零新增）。
- `npm run ui:audit:check`：PASS（`docs/ui-productization-audit.md` 已登记 W4 纯卫生注记，观感零代签）。
- `test/impact-map.json` 登记 `lint-oi-triage-2026-12-22` 证据目录规则并重生 `docs/post-k7-readings-single-source.json`（529 规则 / 0 未映射）。
