'use strict';

// IPC 通道唯一注册表（BLOCK-92 Wave D2，旧 BLOCK-9.6 候选兑现）。
// 纪律：
//  1. 值逐字节等于历史字面量；主进程 handler 一律引用本表，不再手写字符串。
//  2. src/preload.js 保持自包含字面量——sandbox 渲染进程 preload 不能 require 本地模块；
//     两侧漂移由 test/ipc-channels-registry.test.mjs 双向守护（注册表⊆preload、消费方零残留）。
//  3. 新增通道：先在本表登记，再在 preload 增同名包装。

/** @type {Record<string, Record<string, string>>} */
const CHANNELS = {
  agent: {
    taskDone: 'agent:task-done',
  },
  // BLOCK-264（C-38）— 电脑使用画中画（主进程侧窗口/截帧；preload 不暴露——
  // PiP 页自带独立 preload，主窗渲染侧不消费）
  computerUsePip: {
    open: 'computer-use:pip-open',
    close: 'computer-use:pip-close',
    frame: 'computer-use:pip-frame',
    status: 'computer-use:pip-status',
  },
  aiSettings: {
    get: 'ai-settings:get',
    getCredential: 'ai-settings:get-credential',
    listModels: 'ai-settings:list-models',
    save: 'ai-settings:save',
    test: 'ai-settings:test',
  },
  app: {
    // 试用反馈⑫续（owner msg_67a61cb96b68）：主进程剪贴板写（渲染进程 API 受限根治）
    writeClipboard: 'app:write-clipboard',
    // item 83 打磨批：产物图片复制（image 分支）走主进程 clipboard，只传 kind/filename。
    copyImage: 'app:copy-image',
    getActivitySummary: 'app:get-activity-summary',
    getShellStatus: 'app:get-shell-status',
    hideToTray: 'app:hide-to-tray',
    notificationClicked: 'app:notification-clicked',
    notify: 'app:notify',
    previewQuitSummary: 'app:preview-quit-summary',
    quitDecision: 'app:quit-decision',
    quitRequested: 'app:quit-requested',
    relaunch: 'app:relaunch',
    setShellPrefs: 'app:set-shell-prefs',
    showMain: 'app:show-main',
    softRefresh: 'app:soft-refresh',
  },
  backend: {
    status: 'backend:status',
  },
  branch: {
    active: 'branch:active',
    create: 'branch:create',
    delete: 'branch:delete',
    list: 'branch:list',
    rename: 'branch:rename',
    switch: 'branch:switch',
  },
  contentPlugin: {
    list: 'content-plugin:list',
    listDocs: 'content-plugin:list-docs',
    read: 'content-plugin:read',
  },
  data: {
    info: 'data:info',
    openDir: 'data:open-dir',
    // 只读：harness 自进化 lesson 频率/状态证据面（零外发、无写入）
    lessonEvidence: 'data:lesson-evidence',
  },
  diagnostic: {
    export: 'diagnostic:export',
    crashStatus: 'diagnostic:crash-status',
    crashDumpSummary: 'diagnostic:crash-dump-summary',
    crashOpenDumps: 'diagnostic:crash-open-dumps',
    crashSimulate: 'diagnostic:crash-simulate',
  },
  file: {
    listDirectory: 'file:list-directory',
    openDialog: 'file:open-dialog',
    openPath: 'file:open-path',
    openWorkspaceFile: 'file:open-workspace-file',
    showInFolder: 'file:show-in-folder',
    downloadFromUrl: 'file:download-from-url',
    // UI-453 加映二 — OS 拖出导出：webContents.startDrag（真文件拖拽）
    startFileDrag: 'file:start-drag',
    saveDialog: 'file:save-dialog',
    saveTextFile: 'file:save-text-file',
    validateDirectory: 'file:validate-directory',
  },
  petri: {
    agentWorkbenchFlags: 'petri:agent-workbench-flags',
  },
  startup: {
    // BLOCK-101 P0 — 启动 timeline 度量：渲染层把四段 marks 汇总上报（send），
    // flow/诊断经 marks 拉取（invoke）读主进程存档。纯观测通道，无业务消费方。
    report: 'startup:report',
    marks: 'startup:marks',
  },
  git: {
    applyInverseHunk: 'git:apply-inverse-hunk',
    blame: 'git:blame',
    branchList: 'git:branch-list',
    checkoutBranch: 'git:checkout-branch',
    // BLOCK-176 CP-17 — 工作树 checkpoint 安全网（创建=plumbing 无副作用快照；回滚=恢复快照树）
    checkpointCreate: 'git:checkpoint-create',
    checkpointRollback: 'git:checkpoint-rollback',
    commitDiff: 'git:commit-diff',
    commitFileContent: 'git:commit-file-content',
    commitIndex: 'git:commit-index',
    commitLog: 'git:commit-log',
    commitReview: 'git:commit-review',
    discardFile: 'git:discard-file',
    fileHeadContent: 'git:file-head-content',
    hunkApply: 'git:hunk-apply',
    hunkRejectInverse: 'git:hunk-reject-inverse',
    initRepository: 'git:init-repository',
    listModified: 'git:list-modified',
    pull: 'git:pull',
    push: 'git:push',
    remoteList: 'git:remote-list',
    remoteStatus: 'git:remote-status',
    revertFile: 'git:revert-file',
    shortstat: 'git:working-tree-shortstat',
    splitSideDiff: 'git:split-side-diff',
    stagePaths: 'git:stage-paths',
    stashList: 'git:stash-list',
    tagList: 'git:tag-list',
    undoLastCommit: 'git:undo-last-commit',
    unstagePaths: 'git:unstage-paths',
    workingTreeDiff: 'git:working-tree-diff',
    workingTreeFileContent: 'git:working-tree-file-content',
    workingTreeRevert: 'git:working-tree-revert',
    workingTreeStatus: 'git:working-tree-status',
  },
  harnessCapabilities: {
    list: 'harness-capabilities:list',
  },
  pack: {
    installFromDialog: 'pack:install-from-dialog',
    installPath: 'pack:install-path',
    installProgress: 'pack:install-progress',
    installRuntime: 'pack:install-runtime',
    listAvailable: 'pack:list-available',
    listInstalled: 'pack:list-installed',
    setEnabled: 'pack:set-enabled',
    uninstall: 'pack:uninstall',
    uninstallPlan: 'pack:uninstall-plan',
  },
  // QODER-L5 — utility-process host（默认不装载；显式 start + 白名单准入才 fork）。
  utilityHost: {
    start: 'utility-host:start',
    stop: 'utility-host:stop',
    status: 'utility-host:status',
  },
  // BLOCK-242 — petri-install:// 深链安装（预览只读 / 确认安装 / main→renderer 推送）
  installDeepLink: {
    deepLink: 'install:deep-link',
    preview: 'install:preview-deep-link',
    confirm: 'install:confirm-deep-link',
    pending: 'install:pending-deep-link',
  },
  plugin: {
    // BLOCK-158 商店面退役：仅存目录读面（listInstalled/listRemote=运行时目录投影，
    // 供包卡片运行时标题/体积）；install/uninstall/checkUpdates 随商店面移除，
    // 插件分发 = 领域包通道（pack:*），运行时安装 = 包一键内链 installPlugin。
    listInstalled: 'plugin:list-installed',
    listRemote: 'plugin:list-remote',
  },
  // RUNTIME-HOTSWAP P3 — 核心层热切换（槽状态 / 切换 / 回滚 / 进度事件）
  hotswap: {
    status: 'hotswap:status',
    switch: 'hotswap:switch',
    rollback: 'hotswap:rollback',
    event: 'hotswap:event',
    evolveStatus: 'hotswap:evolve-status',
    evolveRun: 'hotswap:evolve-run',
  },
  runtime: {
    status: 'runtime:status',
  },
  skills: {
    cancel: 'skills:cancel',
    discover: 'skills:discover',
    execute: 'skills:execute',
    getExecution: 'skills:getExecution',
    progress: 'skills:progress',
    // BLOCK-156 D7 — 第三方技能本地目录导入（对话框一条龙/直路径，复刻 pack 先例）
    // BLOCK-177 — 技能治理（停用/卸载/安装信息/重装；动作落 skill-prefs 审计）
    setDisabled: 'skills:set-disabled',
    uninstall: 'skills:uninstall',
    getInstallInfo: 'skills:get-install-info',
    reinstall: 'skills:reinstall',
    importDirectory: 'skills:import-directory',
    importPath: 'skills:import-path',
  },
  // BLOCK-160 W2 P5（DIST-2）— MCP 配置文件导入（对话框/直路径；写面走 core
  // mcp-settings helper 经 CAP-2 加密落盘，读面 HTTP /api/mcp/servers 不变）
  mcpConfig: {
    importDialog: 'mcp-config:import-dialog',
    importPath: 'mcp-config:import-path',
  },
  ssh: {
    registerHost: 'ssh:register-host',
  },
  telemetry: {
    report: 'telemetry:report',
  },
  terminal: {
    attachStreamPort: 'terminal:attach-stream-port',
    data: 'terminal:data',
    exit: 'terminal:exit',
    openLogDir: 'terminal:open-log-dir',
    openShell: 'terminal:open-shell',
    sessionList: 'terminal:session-list',
    sessionResize: 'terminal:session-resize',
    sessionStart: 'terminal:session-start',
    sessionStop: 'terminal:session-stop',
    sessionWrite: 'terminal:session-write',
    snapshot: 'terminal:snapshot',
    streamPort: 'terminal:stream-port',
  },
  updater: {
    check: 'updater:check',
    download: 'updater:download',
    downloadProgress: 'updater:download-progress',
    error: 'updater:error',
    install: 'updater:install',
    rollback: 'updater:rollback',
    updateAvailable: 'updater:update-available',
    updateDownloaded: 'updater:update-downloaded',
    updateNotAvailable: 'updater:update-not-available',
  },
  window: {
    close: 'window:close',
    fullscreenChanged: 'window:fullscreen-changed',
    getZoom: 'window:get-zoom',
    isFullScreen: 'window:isFullScreen',
    isMaximized: 'window:isMaximized',
    maximize: 'window:maximize',
    maximizeChanged: 'window:maximize-changed',
    minimize: 'window:minimize',
    openResultInMain: 'window:open-result-in-main',
    popOut: 'window:pop-out',
    railMouse: 'window:rail-mouse',
    relayToMain: 'window:relay-to-main',
    remove: 'window:remove',
    restore: 'window:restore',
    return: 'window:return',
    self: 'window:self',
    // BLOCK-100/UI-411 — 测试实例窗口管理（handler 有 PETRI_TEST_INSTANCE 守卫，
    // 用户实例调用恒拒绝）：置顶切换 + 鼠标穿透开关（forward:true）。
    setAlwaysOnTop: 'window:set-always-on-top',
    setIgnoreMouseEvents: 'window:set-ignore-mouse-events',
    testManageModeChanged: 'window:test-manage-mode-changed',
    // UI-421 加映（用户裁决 2026-11-17「组合键太麻烦，换成可解锁按钮」）：
    // 徽标条「解锁」按钮点击切换管理模式；锁定态徽标条 hover 窥视（见 _window-ipc）。
    testManageToggle: 'window:test-manage-toggle',
    testManageHover: 'window:test-manage-hover',
    snapshot: 'window:snapshot',
    stateChanged: 'window:state-changed',
    thumbnail: 'window:thumbnail',
    toggleFullScreen: 'window:toggleFullScreen',
    zoomBy: 'window:zoom-by',
    zoomReset: 'window:zoom-reset',
  },
  workspace: {
    writeTextFile: 'workspace:write-text-file',
  },
  genUi: {
    prepare: 'gen-ui:prepare',
    // BLOCK-445 — MCP App 页面准备（外部 MCP server 的 ui 资源 → gen-ui 沙箱）
    prepareMcpApp: 'gen-ui:prepare-mcp-app',
    callMcpAppTool: 'gen-ui:mcp-app-call',
    // BLOCK-166 P1 — guest 桥 RPC 中继（GenUiCard 经 desktopBridge 转发）：
    // set-state = widgetState 内存落主进程；open-external = 绝对 http(s) 白名单裁决。
    setState: 'gen-ui:set-state',
    openExternal: 'gen-ui:open-external',
    // BLOCK-166 P2 — 复制图片（sender/会话/几何三重校验后 capturePage→剪贴板）。
    copyImage: 'gen-ui:copy-image',
    // BLOCK-174 CP-13b — fragment 导出（主进程读会话 filePath 原文交渲染层另存）。
    export: 'gen-ui:export',
    // BLOCK-174 CP-11 — artifact/job 数据面只读绑定（guest getData 中继落点）。
    getData: 'gen-ui:get-data',
    // BLOCK-166-NAV-GUARD — 沙箱帧劫持侦测推送（main→renderer）：OOPIF 子框导航
    // 不可取消（BLOCK-168 实证），主进程侦测到 petri-genui 帧外导航即推此通道，
    // GenUiCard 按帧 URL 精确匹配即时重置（心跳宽限 9s → 亚秒）。
    sandboxHijacked: 'gen-ui:sandbox-hijacked',
  },
};

module.exports = CHANNELS;
