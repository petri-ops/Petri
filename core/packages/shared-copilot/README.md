# @petri/shared

Copilot 纯逻辑与 React 组件共享包（`type: module`），供桌面 Vite SPA 与 web 端复用。版本 `0.1.0`，`private: true`。

## 模块

- `actions.ts` / `actionBus.ts`：LLM 回复中的 action card 解析、类型定义与事件总线。
- `api-inject.ts` / `chat-file-references.ts`：宿主 API 注入与聊天文件引用解析。
- `copilotMarkdown.tsx` / `ActionCard.tsx`：共享 Markdown 与动作卡片组件。
- `error.ts`：共享错误形态。

不依赖后端实现；宿主通过参数/注入提供上下文与回调。

G0 永久 maintained · G1 进行中（六序按令推进）。
