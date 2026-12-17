# Petri Desktop 并行开发指南

> 本文档规范多模块并行开发的冲突风险管控策略。  
> **核心原则**：独立模块大胆并行，跨层接口变更必须串行合并。

---

## 1. 项目模块划分

Petri Desktop 采用**多进程 + 本地后端**架构，分为以下模块：

| 模块 | 技术栈 | 代码路径 | 职责定位 |
|------|--------|----------|----------|
| **Electron 主进程** | Electron + Node.js (CJS) | `src/` | 桌面壳：窗口管理、子进程生命周期、应用启动、IPC |
| **React 前端** | React 18 + Vite + TypeScript | `frontend/src/` | 渲染进程：UI 界面、用户交互 |
| **本地后端** | Node.js (CJS) | `host/server/` | 本地 HTTP 服务：路由、MCP registry、agent runner、工具执行、存储、插件与任务编排 |
| **共享业务库** | Node.js (CJS) | `host/shared-backend/` | 后端与脚本共用的领域服务与纯逻辑：Result Studio、执行器、循环控制器、AI 任务编排、G0 基线等 |
| **宿主共享包** | TypeScript / JS | `host/shared-packages/` | `shared-copilot`、`shared-pack-assets`、`shared-telemetry` |
| **通用内核与 Host SDK** | Node.js | `host/packages/`（13 个包级符号链接）→ kernel 6 包 `../petri-kernel/packages`、host 6 包 `../petri-host-sdk/packages`、runtime-kit 1 包 `../petri-runtime-kit/packages/runtime-kit` | 三个独立本地仓提供，pin 见 `kernel-repo.pin.json` / `host-sdk-repo.pin.json` / `runtime-kit-repo.pin.json`，门禁 `gate:kernel-repo`；远端 CI 由 `.github/actions/provision-kernel-packages` 按 pin 从阿里云受保护镜像供给 |

说明：
- 早期文档中的 `core/r-server/`、`core/py-server/`、`core/gateway/` 已收敛为单一本地后端 `host/server/`，不再存在独立 R/Python 服务与 Gateway 进程。
- `core/` 已于 2026-12-16 整体改名为 `host/`（内核与 Host SDK 已迁出到 `../petri-kernel` 与 `../petri-host-sdk`）。

---

## 2. 模块依赖关系图

```
┌──────────────────────────────────────────────────────────────────────────┐
│                         Electron 主进程 (src/main.js)                     │
│                    负责启动后端子进程、加载插件、管理窗口                    │
└──────────────────────────────────┬───────────────────────────────────────┘
                                   │ spawn() 子进程
           ┌───────────────────────┴───────────────────────┐
           ▼                                               ▼
┌──────────────────────────┐                  ┌──────────────────────────┐
│     本地后端             │                  │      React 前端          │
│   (host/server/)         │◄──── HTTP ───────│    (frontend/src/)       │
│                          │                  │                          │
│ - routes/                │                  │ - UI 组件                │
│ - mcp/registry.js        │                  │ - 状态管理               │
│ - agent-runner           │                  │ - 路由                   │
│ - agent-tools/           │                  │ - desktopBridge.ts (IPC) │
│ - db/                    │                  └────────────┬─────────────┘
└────────────┬─────────────┘                               │
             │ require()                                   │ 相对路径 import
             ▼                                             ▼
┌──────────────────────────────────────────┐   ┌──────────────────────────────┐
│          Shared Backend                  │   │   host/shared-packages/      │
│        (host/shared-backend/)            │   │   - shared-copilot           │
│  - Result Studio / Executors             │   │   - shared-pack-assets       │
│  - Loop Controller / Agent Workflow      │   │   - shared-telemetry         │
│  - Scientific Task / G0 Baseline         │   └──────────────────────────────┘
└────────────┬─────────────────────────────┘
             │ require()
             ▼
┌──────────────────────────────────────────┐
│   host/packages/ → ../petri-kernel       │
│                    + ../petri-host-sdk  │
│   kernel 6 包 / host 6 包（包级链接）    │
└──────────────────────────────────────────┘
```

---

## 3. 通信方式总结

| 通信路径 | 方式 | 耦合度 | 说明 |
|----------|------|--------|------|
| main.js → host/server | `spawn()` 子进程 | **低** | 进程隔离，V8 版本不冲突 |
| main.js → frontend | `BrowserWindow` | **低** | WebView 沙箱 |
| frontend → host/server | HTTP (localhost:3001) | **低** | 本地后端 API |
| main.js ↔ frontend | Electron IPC（`desktopBridge.ts`） | **中** | 仅桌面能力经 preload 暴露 |
| host/server → shared-backend | `require()` | **中** | 共享逻辑依赖 |
| host/server / shared-backend → host/packages | `require()` | **中** | 内核与 Host SDK（独立仓） |
| frontend → shared-copilot | 相对路径 `import` | **低** | 源码共享，非 npm 发布包 |

---

## 4. 并行开发冲突风险矩阵

### 4.1 风险等级定义

| 等级 | 颜色 | 含义 | 策略 |
|------|------|------|------|
| 🟢 **低风险** | 绿色 | 模块完全独立，可大胆并行 | 各自开发，通过 CI 集成 |
| 🟡 **中风险** | 黄色 | 存在接口依赖，需协调 | 先约定接口，后各自开发 |
| 🔴 **高风险** | 红色 | 高度耦合，禁止并行 | 必须串行，同一 MR 合并 |

### 4.2 模块组合风险矩阵

| 模块 A | 模块 B | 风险 | 策略 |
|--------|--------|------|------|
| frontend | host/server | 🟢 低 | 可并行，通过 HTTP API 解耦 |
| frontend | shared-backend (纯函数) | 🟢 低 | 可并行，不涉及跨层调用 |
| host/server | shared-backend | 🟡 中 | shared-backend API 变更需适配 |
| frontend | shared-copilot | 🟡 中 | 源码共享，接口变更需同步 |
| main.js | 其他所有 | 🟡 中 | spawn / IPC 逻辑变更可能影响其他模块 |
| frontend | desktopBridge/electron.d.ts | 🟡 中 | 类型定义需同步变更 |
| host/server MCP registry | 前端 tool 调用 | 🟡 中 | API 契约变更需同步 |
| shared-backend 内部 | shared-backend 内部 | 🔴 高 | 子模块高度互依，禁止并行 |
| desktopBridge.ts | electron.d.ts | 🔴 高 | 类型漂移风险，同一 MR 合并 |
| shared-backend index.js | host/server plugin-loader | 🔴 高 | Barrel 导出变更，同一 MR 合并 |
| Result Studio 跨 3 层 | - | 🔴 高 | 涉及 shared-backend + host/server + frontend |
| Petri 宿主 | ../petri-kernel / ../petri-host-sdk | 🔴 高 | 内核/Host SDK 变更需对应仓提交 + 主仓更新 pin 后联动验证 |

---

## 5. 并行开发规范

### 5.1 🟢 低风险场景（可大胆并行）

以下场景模块完全独立，可放心并行开发：

- ✅ frontend UI 开发（只需 mock 后端 API）
- ✅ host/server 分析脚本与路由开发（本地启动后端即可）
- ✅ shared-backend 纯函数逻辑（不涉及外部依赖的子模块）
- ✅ host/shared-packages 独立工具函数（不破坏既有导出）

### 5.2 🟡 中风险场景（需协调策略）

| 场景 | 协调流程 |
|------|----------|
| frontend ↔ host/server 新增 API | 1. 在 `host/shared-backend/` 或路由契约定义接口 2. 前端后端各自实现 3. 集成测试验证 |
| shared-backend 功能扩展 | 1. 评估影响范围 2. 如影响 host/server，先发 RFC 3. 接口版本化 |
| main.js 启动逻辑变更 | 1. 评估影响模块 2. 在同一 MR 中包含所有受影响模块的适配代码 |

### 5.3 🔴 高风险场景（禁止并行）

| 场景 | 原因 | 解决方案 |
|------|------|----------|
| `desktopBridge.ts` ↔ `electron.d.ts` | 类型定义漂移 | 合并为单一 MR，同步修改 |
| `shared-backend/index.js` ↔ host/server plugin-loader | Barrel 导出变更 | 使用 feature flag 或接口版本化 |
| Result Studio 跨 3 层功能 | 涉及 100+ 文件 | 建立专项工作包，统一开发 |
| 内核 / Host SDK 变更 | 独立仓 pin 联动 | 内核仓提交 → 主仓更新 `kernel-repo.pin.json` → 全量验证 |

---

## 6. 跨层修改 RFC 流程

当修改涉及以下情况时，必须启动 RFC（Request for Comments）流程：

### 6.1 触发条件

- 修改 `desktopBridge.ts` 或 `electron.d.ts`
- 修改 `shared-backend/index.js` 的导出
- 新增或修改 host/server MCP 工具的 schema
- 修改 main.js 的子进程启动逻辑
- 修改影响前端共享类型的接口契约

### 6.2 RFC 流程

```
1. 发起 RFC
   └── 在 docs/rfc/ 下创建 RFC-XXX-<功能名>.md
   
2. 描述变更
   └── 影响范围（哪些模块受影响）
   └── 新旧接口对比
   └── 迁移策略
   
3. 评审
   └── 相关模块负责人确认
   └── 至少 2 人 approve
   
4. 实施
   └── 所有受影响模块在同一 MR 中修改
   └── 包含完整的集成测试
   
5. 验证
   └── CI 通过
   └── 人工验收（如需要）
```

---

## 7. Git 工作流建议

### 7.1 分支命名规范

```bash
# 独立模块开发
feature/frontend-<功能名>
feature/server-<功能名>

# 跨层功能开发（需合并）
feature/cross-<功能名>-frontend  # 先完成前端部分
feature/cross-<功能名>-backend   # 再完成后端部分
# 两者最终合并到同一 PR

# 共享层变更
feature/shared-<功能名>
```

### 7.2 PR 合并策略

| 场景 | 策略 |
|------|------|
| 独立模块 PR | 直接合并，CI 通过即可 |
| 跨层接口 PR | 所有相关模块 MR 同时提，同时合 |
| main.js 变更 | 必须包含受影响模块的适配代码 |

---

## 8. 常见耦合点清单

以下文件变更时需特别注意同步：

| 文件 | 耦合文件 | 同步要求 |
|------|----------|----------|
| `frontend/src/lib/electron.d.ts` | `frontend/src/lib/desktopBridge.ts` | 必须同步修改 |
| `frontend/src/lib/desktopBridge.ts` | `src/preload.js` | 必须同步修改 |
| `host/server/mcp/registry.js` | `src/mcp-server.js` | 必须同步修改 |
| `host/shared-backend/index.js` | host/server plugin-loader | 评估影响后决定 |
| `host/shared-backend/*.js` | host/server 调用方 | 必须适配 |
| `kernel-repo.pin.json` / `host-sdk-repo.pin.json` | `../petri-kernel` / `../petri-host-sdk` HEAD | 门禁 `gate:kernel-repo` 校验（远端供给模式校验镜像 marker commit） |

---

## 9. 快速检查清单

开发前快速评估：

- [ ] 本次修改涉及哪些模块？
- [ ] 涉及模块之间的接口/类型定义吗？
- [ ] 是否有其他人在修改同一个模块？
- [ ] 如果有并行，是否符合上述风险矩阵？

**答案查询**：
- 🟢 低风险 → 大胆并行
- 🟡 中风险 → 接口先行，通知相关人
- 🔴 高风险 → 串行开发，合并 MR

---

## 10. 附录：术语表

| 术语 | 说明 |
|------|------|
| **RFC** | Request for Comments，变更评审流程 |
| **Barrel** | index.js 统一导出文件 |
| **desktopBridge** | Electron IPC 桥接封装 |
| **host/server** | 本地后端（原 core/r-server + core/py-server + core/gateway 收敛） |
| **spawn** | Node.js child_process 子进程创建 |

---

*本文档由架构分析自动生成，最后更新：2026-12-16（路径与模块对齐 host/ 结构）*
