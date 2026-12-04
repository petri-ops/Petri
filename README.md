# Petri · 格物

跑在你自己机器上的通用智能体：本地主权、全链可审计、证据自证。给一个目标，交付真实产物——推理、工具与记忆都留在本机。

[官网与下载](https://petri-ops.github.io/Petri/) · [GitHub Releases](https://github.com/petri-ops/Petri/releases) · 当前版本 v0.0.5（macOS arm64/x64 · Windows x64）

## 特性

- **通用 Agent 内核** — 任务规划、工具调用、子智能体编排、工作区改动审阅（PR 风格 diff）
- **MCP 原生** — stdio / streamable HTTP 双传输，第三方工具即插即审
- **Local-first** — 本地文件 + SQLite + 内嵌运行时；分析在本机 R/Python 完成，数据不出本机
- **领域包按需加载** — 生信等内容包独立安装，内核零改动
- **桌面工作台** — Electron + React + Vite；会话产物卡、文件预览、批注、知识空间

## 快速开始

要求 Node.js ≥ 24、npm。

```bash
npm install
cd frontend && npm install && cd ..
npm run dev     # 一条命令启动完整 dev 栈（Electron + :3001 后端 + :3000 Vite）
```

打包：`npm run build:mac` / `npm run build:win`，产物在 `dist/`。

## 架构

| 层 | 技术 | 入口 |
| --- | --- | --- |
| 桌面壳 | Electron | `src/main.js` |
| 前端 | React 18 + Vite + TypeScript | `frontend/src/` |
| 本地后端 | Node/Express | `core/petri-server/server.js` |
| MCP | 工具注册单入口 | `core/petri-server/mcp/registry.js` |
| 数据 | better-sqlite3 + 迁移 | `src/migrations/`、`core/petri-server/db/` |

IPC 通道唯一注册表 `src/ipc/channels.js`，渲染进程只经 `frontend/src/lib/desktopBridge.ts`。

## 开发

```bash
npm run test:changed   # 影响范围定向测试（默认方式）
npm run closeout       # 收口门禁聚合
npm run docs:check     # 文档治理门禁
```

工程纪律见 [AGENTS.md](./AGENTS.md)，文档索引见 [docs/README.md](./docs/README.md)。

## 许可

[MIT](./LICENSE) © petri-ops contributors
