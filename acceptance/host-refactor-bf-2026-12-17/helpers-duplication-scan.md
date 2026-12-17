# helpers 重复扫描与收编记录（HOST-REFACTOR-BF D · 2026-12-17）

## 扫描方法

静态扫描 `host/server/helpers/**` 中跨文件同名函数（`function <name>(`），按文件集合归族；对命中族逐一读实现判断是否同语义。

## 收编（可证同语义重复）

| 族 | 原出现 | 收编后 | 证据 |
| --- | --- | --- | --- |
| `defaultDeepseekKeyLookup` | 5 文件（media/asr, media/ocr, media/tts, model/files, web/web-search） | `host/server/helpers/model/deepseek-key-lookup.js` 单源；5 处 require 引用 | 5 份实现逐字同语义（require `../ai-settings` `getApiKey('deepseek')`，异常回落 `''`） |
| `sha256` | 8 文件（scene3d, model3d-cad-drawing, model3d-bom, model3d-features, model3d-blend-ops, automation/workflow-script, godot/godot-tools, media/video-frames） | `host/server/helpers/runtime/sha256.js` 单源；8 处 require 引用 | 原实现均为 `crypto.createHash('sha256').update(...).digest('hex')`，差异仅 String/Buffer 包装（统一 update 默认语义等价；字符串 utf8 / Buffer 原字节） |

门禁：`test/helper-single-source.test.mjs`（4 tests）断言两族在 helpers 内各只有一处实现、5 个 provider 不再保留本地副本、共享 sha256 等价、共享模块在位；同类第三份实现出现即红（G6 回归→门禁）。

## 判定为域专属、不合并（同名但不同语义/不同 schema）

`readStore`（13 文件）/ `writeStore`（15 文件）/ `storePath`（7 文件）/ `lookup`（7 文件）/ `normalize`（4 文件）/ `getSnapshot`（4 文件）/ `getEffectiveConfig`（3 文件）/ `ensureTable`（3 文件）/ `appendAudit`（3 文件）/ `diagnostic`（4 文件）/ `fail`（4 文件）/ `getDb`（3 文件）/ `policyFilePath`（3 文件）/ `validatePatch`（4 文件）/ `readJson`（2 文件）/ `extOf`（3 文件）：各文件读取自身域存储路径、schema 键集与诊断码不同，属域内实现；强行抽象会引入第二套配置契约，按边界保留（同名不构成重复语义）。

## 边界

- 未新增顶层 helper 文件（`gate:helpers-placement` 顶层冻结 60 不变）；新增模块落在既有 `model/` 与 `runtime/` 子目录。
- 行为零变化；无新依赖；所有调用方只改 require 指向。
