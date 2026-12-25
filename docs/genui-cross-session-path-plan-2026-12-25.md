---
capability: genui-cross-session-path
status: completed
goal: 修复 Gen UI 卡片跨会话路径解析把别的会话目录整体改名搬走的问题，使带会话状态恢复时历史内嵌图仍可渲染。
acceptance:
  - resolveFragmentPath 永不 rename 他会话目录；跨会话命中只做只读解析（shared 标记）。
  - prepare 的包含校验仍闭合到 <workspace>/.petri/gen-ui 根，符号链接逃逸被拒。
  - 回归测试覆盖「跨会话只读命中 / 指令自带绝对路径命中 / 根外逃逸被拒」三类场景。
  - 定向测试 + docs:check + ui:audit:check 绿；eval 判据口径同步。
reopen: 跨会话共享 fragment 的清理/归属（copy-on-fork）不在本包；G1+ 项。
---

# GENUI-CROSS-SESSION-PATH-2026-12-25 — Gen UI 跨会话路径解析修复

> 状态：**active**（2026-12-25 立项）；用户发令「我觉得 要修理 你可以立包准备开始了」

## §1 立项依据

用户实测：带会话状态（恢复/分叉会话）时，之前会话里渲染过的内嵌绘图消失。

根因链（现读源码）：

1. `src/main/gen-ui/paths.js` `resolveFragmentPath` ③ 自愈分支：规范会话目录不存在且别的会话目录里有同名 basename 时，直接 `fs.renameSync(best.dir, canonicalDir)`——**把整个他会话目录搬到自己名下**。
2. 分叉会话（`server/routes/ai-conversations.js:259` fork 路由）逐条复制消息原文，`::visualize` 指令里的绝对路径仍指向源会话目录（`.petri/gen-ui/<源会话 id>/x.html`）。
3. 分叉会话渲染 → 规范目录不存在 → 走 basename 回退 → 目录被改名 → 源会话的卡片路径失效（`src/main/gen-ui/scheme.js` 协议 handler 每次按 `session.filePath` 读盘 → 404 → 卡片空白）。
4. 改名是「整个目录」，basename 撞名时会连带搬走该会话的其他 fragment。

## §2 范围

- `src/main/gen-ui/paths.js`：`resolveFragmentPath` 去掉 rename 自愈，改只读回退（指令自带绝对路径优先 → basename 扫描兜底），返回 `shared` 标记；新增 `assertInsideGenUiRoot`（gen-ui 根包含校验，realpath 防符号链接逃逸）与 `resolveScopedFragment`（会话 scope 直查 → 只读回退，供 IPC 层单点调用）。
- `src/ipc/gen-ui.js` `prepareGenUi`：路径解析收敛到 `resolveScopedFragment`，不再在 IPC 层重复 scope 断言逻辑。
- 新增回归测试 `test/genui-cross-session-scope.test.mjs`：①跨会话只读命中不改名（源目录仍在、规范目录未创建、shared=true）②指令自带绝对路径命中 ③根外路径/符号链接逃逸被拒 ④同会话规范位直查不受影响。
- `evals/suites/smoke/genui-fragment-path.json`：判据口径从「自愈改名」改为「只读回退命中」。
- `test/impact-map.json`：`block166-gen-ui` 映射补新测试文件。

## §3 非范围

- 不做 fork 时复制 gen-ui 资产（copy-on-fork 归属）——列为 reopen 候选。
- 不改前端卡片渲染、不改 widget state 持久化键。
- 不改 `scheme.js` 协议 handler。
- 不碰 UI 台账（零 UI 呈现变化）。

## §4 验收

- 上述四类回归测试全绿，且**负测**：恢复 rename 行为时测试判红。
- 定向 `node --test test/genui-cross-session-scope.test.mjs` 绿。
- `npm run docs:check`、`npm run ui:audit:check` 绿。
- 跨会话解析路径必须 realpath 落在 `<workspace>/.petri/gen-ui` 内，越界抛 `outside-scope`。

## §5 门禁

`node --test test/genui-cross-session-scope.test.mjs`、`npm run docs:check`、`npm run ui:audit:check`、`npm run test:changed`（影响面）、`npm run hygiene:check`。

## §6 风险

- 放宽到「gen-ui 根内跨会话只读」后，模型可用 basename 指向同工作区他会话 fragment——本就是模型自己写的文件，且仍受根包含约束，不引入工作区外读取面。
- basename 撞名时 mtime 最新优先仍是启发式；指令自带绝对路径优先已覆盖分叉场景的主要路径。

## §7 DoD

修复 + 回归测试 + eval 口径同步 + 台账回写（AUDIT-LOG / registry → completed）+ 显式路径提交。

## §8 收口结果（2026-12-25）

- 回归 7/7 绿：`node --test test/genui-cross-session-scope.test.mjs`。
- 负测：`git show HEAD:src/main/gen-ui/paths.js` 旧实现实跑 → `source dir exists=false`、`fork dir created=true`（源会话目录被搬空），对应断言会判红。
- 影响面：`npm run test:changed` 108 tests / 106 pass / 0 fail / 2 skipped；`docs:check` PASS(296)；`ui:audit:check` 通过；eslint 改动文件零报错。
- 顺带修复上一包（CLIPBOARD-W3C-WRITE）遗留两处欠账：`test/clipboard-w3c-write.test.mjs` 挂入 `impact-map`（block223-desktop-shell + `src/ipc/clipboard-write.js` pattern）；`test/clipboard-ipc.test.mjs` 删除未用变量 `ipcApp`（`lint:ledger` 恢复绿）。
- 单源读数 `docs/post-k7-readings-single-source.json` 重算（registry 296/268）。
