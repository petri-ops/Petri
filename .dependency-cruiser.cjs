/**
 * .dependency-cruiser.cjs — BLOCK-105 P3 架构规范机械化
 *
 * 把 AGENTS.md 的架构规范从「靠人守」转可执行规则。规则集：
 *   R1 渲染进程（frontend/src）禁止直接 import electron——IPC 必经 preload 暴露的
 *      desktopBridge（frontend/src/lib/desktopBridge.ts 唯一通道）；
 *   R2 渲染进程禁止直接 import node 内建模块（sandbox 渲染器无 node 上下文）；
 *   R3 后端（server/）禁止 import Electron 主进程（src/）——后端由独立 node 进程
 *      运行，反向依赖即架构破坏；
 *   R4 前端禁止 import 后端源码（server/）——前后端边界是 REST/API，不是源码共享；
 *   R5 Electron 主进程（src/）禁止 import 后端实现（server/**）——
 *      后端生命周期由 backend-proc-manager 独立管理（单后端收敛 BLOCK-30 承诺）；
 *   R6 内核机器层（agent-runner/loop-orchestrator/helpers/system-prompt）禁直引 packs/。
 *
 * S-04（2026-12-19）：SERVER-PROMOTE 后 server/ 与 src/、frontend/ 平级——R3/R4 的
 * `^host` 改 `^server`；options.tsConfig 指向前端 tsconfig 让 `@/` 别名可解析
 * （此前 1341 条 `@/` 未解析 → 环与跨层边全盲）；CRUISE_TARGETS 由 arch-cruise.mjs
 * 统一为 `src` + `server` + `frontend/src`（host/packages 为外部独立仓，由其自有门禁守护）。
 * D4 裁决：先 report-only 一轮清误报，然后 blocked 转门禁（npm run quality:arch）。
 */
const path = require('path');

module.exports = {
  forbidden: [
    {
      name: 'R1-renderer-no-electron-direct',
      comment: '渲染进程 IPC 必经 desktopBridge（preload 桥），禁止直连 electron',
      severity: 'error',
      from: { path: '^frontend/src' },
      to: { path: '^electron$' },
    },
    {
      name: 'R2-renderer-no-node-builtins',
      // L5-6/L-80（BLOCK-409）：注释修正——「config 文件除外」此前无 pathNot 兑现（虚假承诺退役）。
  // 现状：frontend/src 生产面零 node: 导入（唯一命中为 *.test.ts，已被 cruiser 测试排除面覆盖），
  // 规则空转绿=真实约束在位。未来确需豁免走 pathNot 登记制（逐条留因，不批量开洞）。
  comment: 'sandbox 渲染器无 Node 上下文，禁止 node: 内建（豁免走 pathNot 登记制，逐条留因）',
      severity: 'error',
      from: { path: '^frontend/src' },
      to: { path: '^node:' },
    },
    {
      name: 'R3-core-no-electron-main',
      comment: '后端独立 node 进程运行，禁止反向依赖 Electron 主进程（server/ 自 SERVER-PROMOTE 起与 src/ 平级）。唯一登记桥：src/main/env-coordinator（A-009 端口单一真相，config.js/server.js 有意引用）——新桥必须登记。',
      severity: 'error',
      from: { path: '^server' },
      to: { path: '^src', pathNot: ['src/main/env-coordinator\\.js$'] },
    },
    {
      name: 'R4-frontend-no-backend-source',
      comment: '前后端边界是 REST/API，前端禁止 import 后端实现（server）；host/packages/** 是前后端共享 SDK 层，合法。',
      severity: 'error',
      from: { path: '^frontend/src' },
      to: { path: '^server' },
    },
    {
      name: 'R5-main-no-backend-impl',
      comment: '后端生命周期归 backend-proc-manager，主进程禁止 import 后端实现',
      severity: 'error',
      from: { path: '^src' },
      to: { path: '^server' },
    },
    {
      name: 'R6-kernel-no-domain-pack-direct',
      comment: 'W10-01 领域桶边界：内核机器层（agent-runner / loop-orchestrator / helpers/system-prompt）禁直引 packs/ 领域模块——领域消费面收敛到 agent-tools barrel 与 registry 单入口（runner/loop 经 barrel 拿领域符号，W10-06 解反向依赖）。新豁免走 pathNot 登记制，逐条留因。',
      severity: 'error',
      from: {
        path: '^server/(agent-runner\\.js|loop-orchestrator\\.js|helpers/system-prompt\\.js)$',
      },
      to: { path: '/packs/' },
    },
  ],
  options: {
    doNotFollow: { path: 'node_modules' },
    tsPreCompilationDeps: true,
    // S-04（2026-12-19）：指向前端 tsconfig，让 `@/` 别名（paths: {"@/*": ["./src/*"]}）
    // 对 dependency-cruiser 可解析。必须用绝对路径：depcruise 把 fileName 原样传给
    // TS parseJsonConfigFileContent 作 configFileName，相对路径会让 include 相对 cwd 解析而失配。
    // （用 module.filename 而非 __dirname：本文件 eslint 未注入 node globals，__dirname 会触发 no-undef。）
    tsConfig: { fileName: path.join(path.dirname(module.filename), 'frontend', 'tsconfig.json') },

    reporterOptions: {
      text: { highlightFocused: true },
    },
  },
};
