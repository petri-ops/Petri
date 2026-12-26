/**
 * Petri Desktop — typed event bus
 *
 * Replaces magic string CustomEvent names with const-typed symbols.
 * Producers and consumers import from here; one typo now = TS compile error.
 *
 * Payload types mirror the actual `CustomEvent.detail` shape at each call-site.
*/

import type { CopilotContext } from '@/lib/copilotContext';
import type { SelectionBusState } from '@/lib/selection-bus-types';

export const petriEvents = {
  /** Fired by main.js preload on Cmd+R; listened by project-workspace to refetch state */
  softRefresh: 'petri:soft-refresh',

  /** Fired by project-workspace right-panel handlers; listened by project-workspace itself */
  projectOpenResult: 'petri:project-open-result',

  /**
   * Fired by SimpleChat when the user clicks an internal artifact link in
   * the copilot reply. project-workspace subscribes and either focuses the
   * current job + selects the named artifact, or — when the artifact belongs
   * to a different project — navigates there first.
   */
  projectOpenArtifact: 'petri:project-open-artifact',

  /**
   * Fired by SimpleChat when the user clicks an internal workspace-file link
   * in the copilot reply. project-workspace validates the target project,
   * opens the file in the right Files panel and adds/focuses the tab.
   */
  projectOpenWorkspaceFile: 'petri:project-open-workspace-file',

  /**
   * Signals that files in one project may have changed. Agent workspace
   * writes emit this immediately; the Files panel also polls while visible
   * so terminal and external-editor writes converge without manual reload.
   */
  projectWorkspaceChanged: 'petri:project-workspace-changed',

  /**
   * Fired by project-workspace (handleAskAgent); listened by SimpleChat to inject
   * a prompt into the chat input without navigating.
   */
  copilotAsk: 'petri:copilot-ask',

  /**
   * BLOCK-342 切片6 — agent SVG 提案进入编辑器（propose 的 previewMarkup + ops）。
   * 派发侧：svg_edit 结果面（chat 工具结果接线 = reopen，当前可由任何持有提案的面派发）；
   * 监听侧：SvgEditorViewer（路径匹配当前文件 → ghost 叠加 + 逐项接受/拒绝）。
   */
  svgProposal: 'petri:svg-proposal',

  /**
   * BLOCK-343 P3 — 外部图片进会话附件（载荷 {dataUrl, name?}）。
   * 派发侧：SVG 编辑器渲染回验；监听侧：copilotAsk 拥有者的 composer（拼进附件区）。
   */
  composerAttachImage: 'petri:composer-attach-image',

  /**
   * BLOCK-344 P3 — agent 3D 提案进工作台（model3d_propose 结果）。
   * 派发侧：model3d_propose 工具结果（toolActivity 实时钩子）；监听侧：Model3DSurface
   * （路径匹配当前场景 → ghost 高亮 + 逐项接受/拒绝）。
   */
  model3dProposal: 'petri:model3d-proposal',

  /** BLOCK-216 Q5 — 从计划卡打开计划面（payload: { planId }）。 */
  planSurfaceOpen: 'petri:plan-surface-open',

  /**
   * BLOCK-322 UI-653/654 — 在右栏「3D 模型」工作面打开一个来源：
   * 场景文件/导出快照（scenePath）或工作区网格（meshPath），二选一。
   */
  model3dOpen: 'petri:model3d-open',

  /** BLOCK-217 — agent act(ui_action) → 前端 pack surface host 分发。 */
  uiActionRequest: 'petri:ui-action-request',

  /** BLOCK-264（C-39）— 通知中心点击「待审批」深定位：滚动到会话内待决审批卡。 */
  approvalCardFocus: 'petri:approval-card-focus',

  /**
  /** Fired by the shared TitleBar; listened by BrowserPanel */
  browserBack: 'petri:browser-back',
  browserForward: 'petri:browser-forward',
  /** UI-825 — 在工作区右栏内嵌浏览器打开外部 http(s) 网页链接。 */
  browserOpen: 'petri:browser-open',

  /**
   * Fired by SimpleChat when a conversation is forked (via "创建分支" button).
   * project-workspace subscribes and refreshes the conversation list + other projects.
   */
  conversationForked: 'petri:conversation-forked',

  /**
   * BLOCK-16 PHASE 3：agent task 收尾时由 SSE parser 派发。
   * useWorkingTreeReview 订阅：自动弹出浮层，避免用户手动点 Review 按钮。
   * payload 含 taskId（agent task identifier）+ filesChanged（若后端在 done 时附了改动清单）。
   */
  agentTaskDone: 'petri:agent-task-done',

  /** BLOCK-20: fired by backend SSE once per agent run with live token budget. */
  tokenBudget: 'petri:token-budget',

  /**
   * UI-523 — 每次模型调用结束发一条实测用量（loop 侧 additive 事件）。
   * composer 运行计量条消费：只读展示「最近一次调用」的输出速率，不做累计。
   */
  runUsage: 'petri:run-usage',

  /**
   * BLOCK-28.7: 请求打开审阅并选中指定文件（聊天区改动卡片点击行触发）。
   * ProjectWorkspace 监听后 openRightPanel('review')；
   * useWorkingTreeReview 监听后 setSelectedFilePath。
   */
  reviewOpenFile: 'petri:review-open-file',

  /**
   * BLOCK-34 P3: agent 成功启动后台进程（workspace_exec_background）时由
   * conversationRunStore 派发；ToolActivityDock 订阅后自动弹出后台进程 tab（BLOCK-36 吸收原 BackgroundProcessDock）
   * 并开始轮询该进程日志。
   */
  agentBackgroundProcess: 'petri:agent-background-process',

  /**
   * BLOCK-52 P1（选中即引用）：用户在右侧文件预览（CodeMirror 编辑器或
   * Markdown 渲染视图）中选中文字并点击「引用到对话」时由 WorkspaceFilePreview
   * 派发；SimpleChat（中央会话 ownsCopilotAsk 拥有者）订阅后在 composer
   * 生成引用块，随下一条消息发送。
   */
  selectionQuote: 'petri:selection-quote',

  /**
   * BLOCK-52 P2（图片/结果图引用）：用户在右侧图片预览（WorkspaceFilePreview
   * 静态图片文件）或结果面板（ResultView 的 Result Studio 结果图）中点击
   * 「引用到对话」时派发；SimpleChat 订阅后生成图片引用卡（缩略图 + 来源行），
   * 发送时图片进附件区、artifact 元数据合成进消息文本供模型读取。
   */
  imageQuote: 'petri:image-quote',

  /**
   * UI-385：打开子智能体实时详情（右栏「智能体」tab 承载，不再弹独立窗）。
   * 由工具行内联卡「详情」按钮 / SimpleChat spawn 自动唤起 / 摘要卡「智能体」
   * 节图标 / AgentRunPanel 续派派发；project-workspace 订阅后切右栏 tab 并把
   * 面板切到 detail.runId。
   */
  agentOpenInRail: 'petri:agent-open-in-rail',

  /**
   * BLOCK-95 A4 — 后端 topic_shift 检测命中（SSE onTopicShift）时由
   * conversationRunStore 派发；SimpleChat 订阅后即时插入话题小节分隔，
   * 并 refreshConversations 让 DB（last_topic_shift_at）成为持久真值。
   */
  conversationTopicShift: 'petri:conversation-topic-shift',

  /**
   * BLOCK-95 后继（用户反馈「新建聊天左侧项目列表不实时更新」）——新会话创建后
   * 由创建方派发（useChatStream 前端创建 / conversationRunStore 后端 SSE onConversation），
   * AppRailContext 订阅后立即刷新左栏项目树会话列表。
   */
  conversationCreated: 'petri:conversation-created',

  /**
   * BLOCK-99 G4 — 知识空间管理台经会话驱动完成变更（建/改/启停/移动/删除/重建）
   * 后派发；KnowledgeSpacePanel 订阅后立即刷新（双通道同一真相：UI 手动操作与
   * 会话驱动操作共同的数据面）。
   */
  knowledgeConsoleSync: 'petri:knowledge-console-sync',

  /**
   * BLOCK-139 P0-1（选择总线，D1）：selectionBus 每次状态写入后由总线派发最新
   * 快照（detail=SelectionBusState，与 getSelectionBusState() 一致）；跨 viewer
   * 与非 React 消费面经此读取「当前活跃 artifact 的当前选择」。React 消费面走
   * useSelectionBus()（内部订阅，不依赖本事件时序）。
   */
  selectionBus: 'petri:selection-bus',
} as const;

interface ConversationForkedDetail {
  /** ID of the newly forked conversation */
  newConversationId: string;
  /** Project ID of the forked conversation */
  projectId: string;
}

/** BLOCK-95 A4 — 话题转移事件载荷。 */
interface ConversationTopicShiftDetail {
  conversationId: string;
  reason: string;
  /** 检测命中时间（ISO，本地接收时刻）。 */
  at: string;
}

/** 会话创建事件载荷。 */
interface ConversationCreatedDetail {
  conversationId: string;
  title?: string;
  projectId?: string | null;
}

/**
 * BLOCK-16 PHASE 3：agent task 完成事件 payload。
 * taskId 必填；filesChanged 自 BLOCK-31 P1 起由后端 SSE done 事件携带权威清单
 * （task_events 回放聚合 workspace_write/replace，workspace_exec 归属盲区不计入）；
 * conversationId 为该任务所属会话（renderer 据此建立会话级改动索引）。
 */
export interface AgentTaskDoneDetail {
  taskId: string;
  filesChanged?: Array<{
    path: string;
    status: string;
    /** UI-273 — 执行步骤归属：改动发生时的 agent 迭代号（后端聚合提供，旧清单缺省） */
    iteration?: number;
    /** UI-273 — 产生改动的工具名（workspace_write / workspace_replace） */
    tool?: string;
  }>;
  conversationId?: string;
}

/** BLOCK-20: fired by backend SSE once per agent run with live token budget. */
export interface TokenBudgetDetail {
  contextWindow: number;
  messagesTokensUsed: number;
  systemPromptTokens: number;
  messagesTokens: number;
  /** BLOCK-69 — 知识空间自动召回注入块估算 token（无注入为 0） */
  knowledgeTokens: number;
  /** UI-622 — 真实构成分类（系统/工具定义/消息/工具结果/其他系统/输出预留） */
  breakdown?: {
    systemPrompt: number;
    knowledge: number;
    toolDefinitions: number;
    messages: number;
    toolResults: number;
    otherSystem: number;
    outputReserve: number;
    total?: number;
  };
  pct: number;
  trimmed: boolean;
}

// ---------------------------------------------------------------------------
// Typed helpers
// ---------------------------------------------------------------------------

/**
 * UI-523 — 单次模型调用实测用量（后端 helpers/run-usage.buildRunUsageEvent 产出）。
 * 口径：token 与 ai_usage 落库同源；`durationMs` 为端到端耗时（含网络/prefill），
 * 速率 = completionTokens ÷ durationMs，界面不得称「解码速度」（BLOCK-79）。
 */
export interface RunUsageDetail {
  conversationId: string | null;
  iteration: number;
  attempt: number;
  model: string | null;
  promptTokens: number;
  completionTokens: number;
  cacheReadTokens: number;
  cacheCreationTokens: number;
  durationMs: number;
  at: string;
}

export type PetriEventName = (typeof petriEvents)[keyof typeof petriEvents];

export interface CopilotAskDetail {
  prompt: string;
  /**
   * When true, the prompt is dispatched from the AnalysisLaunchPanel and should
   * run as a background sub-agent task rather than the primary stream.
   */
  analysisMode?: boolean;
  /**
   * UI-612 — true = 只把 prompt 追加到 composer 草稿，不发送；批注「加入上下文」
   * 走此模式（用户自己按发送才启动任务）。
   */
  compose?: boolean;
  /**
   * P4R-3: 结果 Composer 的原子上下文快照。token 不写入 prompt;
   * SimpleChat 将该快照覆盖到本轮请求 context,避免异步建会话期间漂移。
   *
   * BLOCK-139 评审修订：不设 selection 负载（D2 防第二注入通道；copilot-ask
   * 监听面只消费 prompt/analysisMode/resultContext）。选择实体坐标到达 Agent
   * 的既有通道 = 结果选择持久化（saveResultStudioSelection → selectionId →
   * selection/current / tool_result_selection_run）+ composer 组装链的
   * activeArtifact.selection 摘要（≤12 有界）。
   */
  resultContext?: {
    contextToken: string;
    activeArtifact: NonNullable<CopilotContext['activeArtifact']>;
    editRequest: NonNullable<CopilotContext['resultEditRequest']>;
  };
}

/** BLOCK-216 Q5 — 计划卡打开计划面。 */
interface PlanSurfaceOpenDetail {
  planId: string;
}

/** BLOCK-217 — pack UI action 派发请求（由未过期的 act tool_result 产生）。 */
export interface UiActionRequestDetail {
  actionId: string;
  surfaceId?: string;
  packId?: string;
  ackToken: string;
  ackExpiresAt?: number;
  payload?: Record<string, unknown>;
}

interface ProjectOpenResultDetail {
  toolJobId: string;
  projectId?: string | null;
}

/**
 * Payload for `projectOpenArtifact`. `projectId` is optional — when present
 * it indicates the artifact belongs to a different project than the current
 * one and the host should navigate there before focusing the artifact.
 */
export interface ProjectOpenArtifactDetail {
  jobId: string;
  artifactName: string;
  projectId?: string | null;
  // BLOCK-334 — 原 UI-653 `switchToResult` 退役：结果统一落右栏「结果」tab，无「切中央」一说。
}

/**
 * UI-653/654 — 在右栏「3D 模型」工作面打开一个来源（scenePath 与 meshPath 二选一）：
 * - scenePath：SceneSpec 或导出 run 的 scene.json 快照（工作区相对路径）；
 * - meshPath：工作区网格（.glb/.gltf/.stl/.obj），只做几何预览。
 */
export interface Model3DOpenDetail {
  projectId: string;
  scenePath?: string;
  meshPath?: string;
  jobId?: string;
  label?: string;
}

/** UI-385: 右栏「智能体」tab 打开载荷（runId = 子 agent 任务 id）。 */
interface AgentOpenInRailDetail {
  runId: string;
}

/**
 * Payload for `projectOpenWorkspaceFile`. `projectId` is required and must
 * be validated by the host before opening — the resolver never trusts
 * user-supplied cross-project paths.
 *
 * BLOCK-22 P4.5: 扩展支持行号、列号和 inline-diff revision 触发。
 */
export interface ProjectOpenWorkspaceFileDetail {
  projectId: string;
  relativePath: string;
  name?: string;
  openWithSystemApp?: boolean;
  /** BLOCK-22 P4.5: 行号，0=文件开头（1-based，与 EditorApi.scrollToLine 一致） */
  line?: number;
  /** BLOCK-22 P4.5: 列号（0-based 列偏移） */
  column?: number;
  /**
   * BLOCK-22 P4.5: 若设置，project-workspace 将通过 pendingRequest 触发
   * WorkspaceFilePreviewBridge 进入 inline-diff 模式并应用此 revision。
   */
  diffRevision?: DiffRevisionPayload;
}

/** BLOCK-22 P4.5: diffRevision 载荷，透传给 WorkspaceFilePreviewBridge */
interface DiffRevisionPayload {
  filePath: string;
  originalText: string;
  modifiedText: string;
}

export interface ProjectWorkspaceChangedDetail {
  projectId: string;
  source: 'agent' | 'terminal' | 'external' | 'manual';
}

export type PetriEventMap = {
  [petriEvents.softRefresh]: undefined;
  [petriEvents.projectOpenResult]: ProjectOpenResultDetail;
  [petriEvents.projectOpenArtifact]: ProjectOpenArtifactDetail;
  [petriEvents.projectOpenWorkspaceFile]: ProjectOpenWorkspaceFileDetail;
  [petriEvents.projectWorkspaceChanged]: ProjectWorkspaceChangedDetail;
  [petriEvents.copilotAsk]: CopilotAskDetail;
  /** BLOCK-342 切片6 — agent SVG 提案进编辑器（propose 结果；监听方按 path 匹配当前文件） */
  [petriEvents.svgProposal]: { path: string; previewMarkup: string; ops: Array<Record<string, unknown>>; source?: string };
  /** BLOCK-343 P3 — 外部图片进会话附件（渲染回验快照等；监听方=copilotAsk 拥有者的 composer） */
  [petriEvents.composerAttachImage]: { dataUrl: string; name?: string };
  [petriEvents.model3dProposal]: { path: string; scene: unknown; operations: Array<Record<string, unknown>>; beforeHash: string; afterHash: string; source?: string };
  /** BLOCK-264（C-39）— 待审批通知点击载荷（conversationId 定位会话；ackToken 冗余留痕） */
  [petriEvents.approvalCardFocus]: { conversationId?: string; ackToken?: string };
  [petriEvents.planSurfaceOpen]: PlanSurfaceOpenDetail;
  [petriEvents.model3dOpen]: Model3DOpenDetail;
  [petriEvents.uiActionRequest]: UiActionRequestDetail;
  [petriEvents.browserBack]: undefined;
  [petriEvents.browserForward]: undefined;
  [petriEvents.browserOpen]: { url: string };
  [petriEvents.conversationForked]: ConversationForkedDetail;
  [petriEvents.agentTaskDone]: AgentTaskDoneDetail;
  [petriEvents.tokenBudget]: TokenBudgetDetail;
  [petriEvents.runUsage]: RunUsageDetail;
  [petriEvents.reviewOpenFile]: ReviewOpenFileDetail;
  [petriEvents.agentBackgroundProcess]: AgentBackgroundProcessDetail;
  [petriEvents.agentOpenInRail]: AgentOpenInRailDetail;
  [petriEvents.selectionQuote]: SelectionQuoteDetail;
  [petriEvents.imageQuote]: ImageQuoteDetail;
  [petriEvents.conversationTopicShift]: ConversationTopicShiftDetail;
  [petriEvents.conversationCreated]: ConversationCreatedDetail;
  [petriEvents.knowledgeConsoleSync]: undefined;
  [petriEvents.selectionBus]: SelectionBusState;
};

/** BLOCK-34 P3: 后台进程启动事件载荷。 */
export interface AgentBackgroundProcessDetail {
  processId: string;
  conversationId?: string;
}

/**
 * BLOCK-52 P1（选中即引用）：`selectionQuote` 事件载荷。
 * 由 WorkspaceFilePreview 在用户点击「引用到对话」时派发。
 */
export interface SelectionQuoteDetail {
  /** 所属项目 ID（SimpleChat 据此过滤跨项目引用）；可为空（无项目上下文）。 */
  projectId?: string;
  /** 被引用文件的 workspace 相对路径。 */
  path: string;
  /** 文件名（chip 显示用），缺省时由 path 尾段推导。 */
  name?: string;
  /** 起始行（1-based；CodeMirror 编辑器内选中时提供，Markdown 渲染视图无行号）。 */
  startLine?: number;
  /** 结束行（1-based，含端点）。 */
  endLine?: number;
  /** 选中文字原文（已在生产侧截断到上限）。 */
  text: string;
  /** BLOCK-246 C16 — 代码文件的语法高亮语言（有值时引用块用围栏代码块渲染）。 */
  language?: string;
}

/** BLOCK-28.7: 打开审阅并选中指定文件的载荷。 */
interface ReviewOpenFileDetail {
  filePath: string;
}

/** BLOCK-52 P2: Result Studio 结果图的 artifact 血统元数据（`imageQuote` 事件携带）。 */
export interface ImageQuoteArtifact {
  /** 结果工具任务 ID（agent 的 read_image 工具按此读图解读）。 */
  toolJobId: string;
  /** Result Studio revision ID。 */
  revisionId?: string;
  /** Result Studio artifact ID。 */
  artifactId?: string;
  /** Revision 序号（1-based，用户可见版本号，供模型与 result_studio_context 交叉核对）。 */
  revisionOrdinal?: number;
}

/**
 * BLOCK-52 P2（图片/结果图引用）：`imageQuote` 事件载荷。
 * 由 WorkspaceFilePreview（静态图片文件）或 ResultView（Result Studio 结果图）
 * 在用户点击「引用到对话」时派发。
 */
export interface ImageQuoteDetail {
  /** 所属项目 ID（SimpleChat 据此过滤跨项目引用）；可为空（无项目上下文）。 */
  projectId?: string;
  /** 引用来源：workspace 静态图片文件（无血统）/ Result Studio 结果图（带 artifact 血统）。 */
  kind: 'workspace-file' | 'result-artifact';
  /** 图片名（引用卡显示用）。 */
  name: string;
  /** workspace 相对路径（kind=workspace-file 时提供，供模型按路径读图）。 */
  path?: string;
  /** 图片 src（SimpleChat 据此 fetch 转 dataUrl 进附件区）。 */
  url: string;
  /** artifact 血统（kind=result-artifact 时提供）。 */
  artifact?: ImageQuoteArtifact;
}

/** Dispatch a typed event on window */
export function dispatchPetriEvent<K extends PetriEventName>(
  name: K,
  detail?: PetriEventMap[K]
): void {
  window.dispatchEvent(new CustomEvent(name, { detail: detail as unknown as CustomEventInit }));
}

/**
 * Subscribe to a typed event. Returns an unsubscribe function.
 * Set `{ once: true }` for one-shot listeners.
 */
export function subscribePetriEvent<K extends PetriEventName>(
  name: K,
  handler: (detail: PetriEventMap[K]) => void,
  options?: { once?: boolean }
): () => void {
  const wrapped = (e: Event) => {
    handler((e as CustomEvent).detail as PetriEventMap[K]);
  };
  window.addEventListener(name, wrapped);
  if (options?.once) {
    // replace with a self-unsubscribing wrapper
    window.addEventListener(name, () => {
      window.removeEventListener(name, wrapped);
    });
  }
  return () => window.removeEventListener(name, wrapped);
}
