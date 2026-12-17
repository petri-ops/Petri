// ============================================================
// SimpleChat — lightweight conversation-only chat component.
// Replaces the complex CopilotChat for the desktop workspace.
// Pure message list + input, driven by projectId/conversationId.
//
// BLOCK-9.2 PHASE 4 起，本文件只留装配：types/helpers/attachments/ImagePreviewModal/
// formatHarness 各居 ./SimpleChat/ 一文件，流式回调（send/stop/regenerate/queue/
// runInBackground）与队列消费在 hooks/useChatStream.ts；后续批次继续按域外迁，
// 本文件受 code-size 棘轮约束（只许变短，新逻辑一律落子模块）。
//
// Pure code organization change; 0 behavior difference. All public exports
// re-exported from main file to keep `import { ... } from '@/components/copilot/SimpleChat'` working.
// ============================================================
import React, { useEffect, useRef, useState, useMemo } from 'react';
// ── BLOCK-9.2 PHASE 4: types + helpers re-exports for backward compat ──
import type { SimpleMessage, SimpleChatProps } from './SimpleChat/types';
export { ResultEditProgressList } from './SimpleChat/ResultEditProgressList';
// Re-export helpers (so `import { restoreSimpleMessage } from './SimpleChat'` keeps working)
export { shouldOpenWithSystemApp, restoreSimpleMessage } from './SimpleChat/types';
export { compactStageConclusion } from './SimpleChat/helpers';
export type { SimpleMessage, SimpleChatProps };
export type {
  SlashCommand,
  AgentProgressUpdate,
  ExamplePrompt,
  ExamplePromptsProps,
  SimpleChatHandle,
  ErrorBannerProps,
  PendingApproval,
} from './SimpleChat/types';
export type { AttachmentFile } from './SimpleChat/attachments';
import { useContextMention } from './SimpleChat/hooks/useContextMention';
import { ImagePreviewModal } from './SimpleChat/ImagePreviewModal';
import { ScheduleDialog } from './SimpleChat/ScheduleDialog';
import { useScheduleComposer } from './SimpleChat/hooks/useScheduleComposer';
import { useThinkingLevel } from './SimpleChat/hooks/useThinkingLevel';
import { useModelQuickConfig } from './SimpleChat/hooks/useModelQuickConfig';
import { useScrollGuard } from './SimpleChat/hooks/useScrollGuard';
import { MessageRail } from './MessageRail';
import { ChatScrollbar } from './ChatScrollbar';
import { StreamReconnectBanner, deriveReconnectPhase } from './StreamReconnectBanner';
import { useApprovalSurfaces } from './SimpleChat/hooks/useApprovalSurfaces';
import { useSummaryRetry } from './SimpleChat/hooks/useSummaryRetry';
import { useModelAccessMenus } from './SimpleChat/hooks/useModelAccessMenus';
import { useConversationResume } from './SimpleChat/hooks/useConversationResume';
import { useAutoFileReferenceRefresh } from './SimpleChat/hooks/useAutoFileReferenceRefresh';
import { useKnowledgeSpaceToggle } from './SimpleChat/hooks/useKnowledgeSpace';
import { useApprovalFlow } from './SimpleChat/hooks/useApprovalFlow';
import { useComposerFocus } from './SimpleChat/hooks/useComposerFocus';
import { useForkConversation } from './SimpleChat/hooks/useForkConversation';
import { usePlanApprovalFlow } from './SimpleChat/hooks/usePlanApprovalFlow';
import { useComposerDraft } from './SimpleChat/hooks/useComposerDraft';
import { useComposerSend } from './SimpleChat/hooks/useComposerSend';
import { SimpleChatTimeline } from './SimpleChat/SimpleChatTimeline';
import { SimpleChatComposer } from './SimpleChat/SimpleChatComposer';
// HOST-REFACTOR-F3 — 内聚 JSX 子块 / 纯 helper / 子 hook 原样平移到 ./SimpleChat/，
// 本文件只留装配；导出、DOM、文案、样式、交互与行为零变化。
import { useComposerNarrow } from './SimpleChat/hooks/useComposerNarrow';
import { useCopilotContextRef } from './SimpleChat/hooks/useCopilotContextRef';
import { useOrphanTaskResume, useSubAgentAutoOpen } from './SimpleChat/hooks/useRunStartupEffects';
import { useDisplayMessagesModel } from './SimpleChat/hooks/useDisplayMessagesModel';
import { useApprovalCardFocus } from './SimpleChat/hooks/useApprovalCardFocus';
import { useThinkingCycle } from './SimpleChat/hooks/useThinkingCycle';
import { useStreamNoticeEffects } from './SimpleChat/hooks/useStreamNoticeEffects';
import { useOnInputChange, useComposerKeyDown } from './SimpleChat/composerInput';
import { deriveReconnectAttempt } from './SimpleChat/reconnectStatus';
import { buildAutoPreview } from './SimpleChat/autoModelDecision';
import { PlanApprovalSection } from './SimpleChat/PlanApprovalSection';

import { useConversations } from '@/hooks/useConversations';
import { petriEvents, subscribePetriEvent } from '@/lib/events';
import '@/lib/chat-file-references';
import type { ExtractContext } from '@/lib/chat-file-references';

import { useAiSettings } from '@/hooks/useAiSettings';
import { useConversationRun } from './conversationRunStore';
import { useErrorFormatter } from './useErrorFormatter';
import { useDurableConversationLoop } from '@/hooks/useDurableConversationLoop';
import { useExtraRenderersFlag } from './extraRenderers';
import './simple-chat.css';

import { resolveActiveRunStartIndex } from './SimpleChat/activeRunWindow';
import { useAutoModelPreference } from '@/hooks/useAutoModelPreference';
import { useTurnNotifications } from './useTurnNotifications';
import { INITIAL_NAV_STATE } from './chatHistoryNav';
import { loadConversationDraft, saveConversationDraft } from './conversationDraft';
import { useChatStream } from './SimpleChat/hooks/useChatStream';
import { usePromptQueue } from './SimpleChat/hooks/usePromptQueue';
import { useGuardAck } from './SimpleChat/hooks/useGuardAck';
import { useComposerContext } from './SimpleChat/hooks/useComposerContext';
import { useMessageSurface } from './SimpleChat/hooks/useMessageSurface';
import { useRunUsageTotals } from './SimpleChat/hooks/useRunUsageTotals';

export function SimpleChat({
  projectId,
  conversationId,
  onConversationChange,
  inputHeight: _inputHeight = 120,
  ownsCopilotAsk = false,
  composerOnly = false,
  sendGuard,
  compact = false,
  lockedAccessMode,
  slimComposer = false,
}: SimpleChatProps): React.ReactElement {
  const [messages, setMessages] = useState<SimpleMessage[]>([]);
  // BLOCK-511 S1.4 — 队列状态/水合/回写/清空统一由 usePromptQueue 管理（挂载不清空）。
  const { queuedPrompts, setQueuedPrompts } = usePromptQueue(conversationId, projectId);
  // BLOCK-178 — 暂停排水 + 溢出提示（UI-620：投递模式不再全局切换——
  // 运行中发送默认进消息排队，逐条在队列行内「插话」/「立即执行」）。
  const [autoDrain, setAutoDrain] = useState(true);
  // BLOCK-171 CP-4 — steer 状态行内提示（原 CK-01 4s 自动消退形态；清理 effect 仍在流式 hook 之后）。
  const [steerNotice, setSteerNotice] = useState<string | null>(null);
  const draft = useComposerDraft({ projectId, conversationId });
  const { input, setInput, taRef, historyNavRef, resizeTextarea, composerWidth, handleInsertComposerText } = draft;
  // BLOCK-245 P2 — 上下文装配单列表（选中文段 / 图片引用 / 后续 @ 候选共用一条
  // 列表与一条渲染入口）；右栏引用事件订阅与跨项目过滤都在簇内，仅 copilotAsk
  // 拥有者（中央会话）消费，避免右栏 chat tab 与中央会话重复入列。
  const composerContext = useComposerContext({ projectId, ownsEventBus: ownsCopilotAsk });
  // BLOCK-256 Q7 — `/schedule` 草稿与确认框
  const scheduleComposer = useScheduleComposer();
  const [loading, setLoading] = useState(false);
  // BLOCK-57：远程执行目标——确认卡选择器数据（仅当存在已注册目标时渲染，本机永远是默认）
  // BLOCK-60 — composer 工具栏容器查询窄态（ResizeObserver 只读宽度，不影响弹性宽度逻辑）
  const { composerBarRef, composerNarrow } = useComposerNarrow();
  // BLOCK-81 P2 — 思考档位：会话级态（随会话恢复），默认「标准」＝不发任何上游参数。
  // BLOCK-92 三波拆分 — 296-308 连续簇抽入 useThinkingLevel（调用点原位保持 hook
  // 顺序；Ctrl+T 循环 effect 与簇不连续，仍在下方原位经 setThinkingLevel 驱动）。
  const thinking = useThinkingLevel(projectId, conversationId);
  const { thinkingLevel, setThinkingLevel } = thinking;

  // BLOCK-57 UI-290 — 执行目标：composer 选择器（本机永远默认；选择持久化，
  // 页面刷新/重启后保留——用户测试反馈会话态易丢失，跑错本机）。

  // Note: backend runtime flags (rRuntime / pyRuntime) are diagnostic
  // channels for the desktop bridge and MUST stay invisible to the chat
  // surface. Surfacing them here mixes IPC-failure null cases with genuine
  // runtime-missing cases (see lib/electron.d.ts L7-9 "must use === false")
  // and also mis-promotes a backend flag into a user-facing product signal.
  // Tool-level Python runtime issues (e.g. scanpy missing) are surfaced by
  // the tool-execution error path inside conversationRunStore, not here.
  const scrollRef = useRef<HTMLDivElement>(null);
  // BLOCK-245 P4 — 统一 `@` 菜单：触发/过滤/键盘/选中回落全在簇内；选中只产 ComposerContextItem 进 P2 单列表
  const mention = useContextMention({
    projectId, conversationId,
    onPickItem: composerContext.addItem,
    applyText: (text, caret) => {
      setInput(text);
      saveConversationDraft(projectId, conversationId, text);
      requestAnimationFrame(() => taRef.current?.setSelectionRange(caret, caret));
    },
  });
  const activeRun = useConversationRun(conversationId);
  // BLOCK-394 B-14 — 重连次数从既有 statusMessage 文案派生（与 store 同源，不建第二真相）。
  const reconnectAttempt = useMemo(() => deriveReconnectAttempt(activeRun?.statusMessage), [activeRun?.statusMessage]);
  const reconnectPhase = deriveReconnectPhase(activeRun?.statusMessage);
  // BLOCK-255 C4 — 本轮实时 usage 合计（run 开始即归零；落库后以消息 meta 为准）。
  const liveUsage = useRunUsageTotals(conversationId, activeRun?.startedAt ?? null);
  // AGENT-CONCURRENCY A-5: 会话挂载/切换时恢复崩溃或刷新前仍在跑的后台任务
  // （sub-agent 走后端 loop_runs，主 agent 走 localStorage resumable task）。
  // 幂等：已追踪的 sub-agent 会被跳过，已有活跃主 run 时不重复恢复。
  useOrphanTaskResume(conversationId, projectId);
  // UI-386 — spawn 自动唤起（自已退役的聊天区聚合条迁入）：
  // 新运行中子 agent → 派发 agentOpenInRail，右栏「智能体」tab 自动切过去。
  // 模块级 Set 保证每 task 只切一次（多 SimpleChat 实例/重挂载不重复）。
  useSubAgentAutoOpen(conversationId);
  const durableLoop = useDurableConversationLoop(projectId, conversationId, activeRun?.loop);
  const pendingApproval = activeRun?.pendingApproval || null;
  useTurnNotifications(conversationId, projectId, activeRun?.status ?? null, pendingApproval);

  // Plan 1.6 §4.2 — read Copilot context from React Context into a ref
  // (see ./SimpleChat/hooks/useCopilotContextRef.ts); shared with useChatStream.
  const copilotCtxRef = useCopilotContextRef();

  // Plan 1.6 §4.3 — subscribe to the shared SWR conversation cache so
  // the chat header / future list UI stays in sync with sidebar mutations
  // without polling. The hook loads once on mount; `refresh` is invoked
  // after server-driven onConversation events append a new conv.
  const {
    list: conversationList,
    refresh: refreshConversations,
    create: createConversationForRun,
  } = useConversations(projectId);

  // Plan 1.6 §4.5 — read presets + activeId from the shared SWR
  // hook (module-scope cache). The settings panel and this chat
  // panel both subscribe, so a CRUD in one propagates to the
  // other without re-fetching.
  const {
    presets: modelPresets,
    activeId: activeModelId,
    activePreset: activeModel,
    catalog: modelCatalog,
    roleBindings,
    setActive: setActiveModelId,
    refresh: refreshAiSettings,
  } = useAiSettings();

  // BLOCK-456 — 模型行悬停配置写回（模型级 modelPreferences，逻辑见 useModelQuickConfig）。
  const { updateModelConfig, notice: quickSaveNotice } = useModelQuickConfig({
    refresh: refreshAiSettings,
  });
  // BLOCK-225 — D4 Auto：开关持久化；解析预览跟随当前附件。
  const { autoModel, setAutoModel, error: autoModelError } = useAutoModelPreference();
  const autoPreview = useMemo(() => buildAutoPreview({
    presets: modelPresets,
    catalog: modelCatalog,
    roleBindings,
    hasImages: composerContext.imageCount > 0,
    fallbackId: activeModelId,
  }), [activeModelId, composerContext.imageCount, modelCatalog, modelPresets, roleBindings]);

  // BLOCK-69 / UI-318 — 知识空间大脑开关（启用真相在 DB；无 key 禁用不假启用）
  const knowledgeSpace = useKnowledgeSpaceToggle();

  // UI-305 P0.3 — 模型菜单 + 访问档位菜单状态簇（原 322-330 useState/派生 +
  // 1322-1371 分组与 selectModel）整簇抽入 useModelAccessMenus，簇内 hook 相对
  // 顺序保持原样、零行为变化；调用点在 useAiSettings 解构之后。
  const modelAccess = useModelAccessMenus({
    modelPresets,
    activeModelId,
    setActiveModelId,
    catalog: modelCatalog,
    lockedAccessMode,
  });
  const { accessMode, planMode, setModelMenuOpen, setAccessMode, prePlanAccessModeRef } = modelAccess;

  // BLOCK-92 Wave A-3 — 焦点管理簇外迁（挂载聚焦 + 窗口获焦/可打印击键兜底，
  // 仅 copilotAsk 拥有者执行；见 ./SimpleChat/hooks/useComposerFocus.ts）。
  useComposerFocus({ taRef, ownsCopilotAsk, accessMenuOpen: modelAccess.accessMenuOpen, modelMenuOpen: modelAccess.modelMenuOpen });

  // 能力位门控（D3 双保险①的 UI 侧）：仅当当前渠道声明 reasoning 才渲染档位控件，
  // 避免对不支持的渠道出现「假开关」。后端仍会二次门控。
  const reasoningSupported = Array.isArray(activeModel?.capabilities)
    && activeModel.capabilities.includes('reasoning');
  // BLOCK-456 — 生效档显示与发送档同源：会话显式覆写 > 模型级默认 > 会话值。
  // Ctrl+T 循环档位（对齐 ZCode 习惯）；未声明能力的渠道不响应。
  const effectiveThinkingLevel = useThinkingCycle({
    reasoningSupported,
    projectId,
    conversationId,
    modelDefaultThinkingLevel: activeModel?.defaultThinkingLevel,
    thinkingLevel,
    setThinkingLevel,
  });

  // UI-305 P0.2 — summary retry 状态簇（原 297-303 的 5 个 useState +
  // retrySummary useCallback + UX1H 冷却 tick effect）整簇抽入 useSummaryRetry，
  // 簇内 hook 相对顺序保持原样、零行为变化；调用点在全部依赖声明之后。
  const summaryRetry = useSummaryRetry({
    conversationId,
    projectId,
    activeModel,
    activeModelId,
    refreshConversations,
    appendAssistantMessage: (message) => setMessages((current) => [...current, message]),
  });

  // BLOCK-154 波次 3 — 冷却计时采样：retryTick 变化时刷新采样点，行组件以
  // cooldownNow 计算「冷却中 Ns」。tick 调度点（minUntil）不变，标签刷新精度等价；
  // 四个 retry record 的身份不因 tick 变化，行 memo 不被冷却期 tick 击穿。
  const { retryTick } = summaryRetry;
  const cooldownNow = useMemo(() => new Date().getTime(), [retryTick]);

  // Error formatter hook for user-friendly error display
  const { formatError, getTechnicalDetails } = useErrorFormatter();

  // UI-AGENTWB-004 A4 bridge: opt-in switch for routing
  // assistant messages that carry `meta.resultNodes` through the
  // ResultCard pipeline. Defaults to false so existing users see
  // no change; flip via `localStorage.petri.simplechat.extraRenderers='true'`.
  const extraRenderersFlag = useExtraRenderersFlag();

  // Resolve file references only after a message is fully settled —
  // streaming deltas would otherwise hammer the resolver and we never want
  // to surface a clickable artifact on half-rendered text. We snapshot the
  // latest Copilot context once per settled message and let CopilotMarkdown
  // drive the resolution effect.
  const [settledContext, setSettledContext] = useState<ExtractContext | null>(null);
  const [resolveNonce, setResolveNonce] = useState(0);
  const settledConvRef = useRef<string | null>(conversationId);
  useEffect(() => {
    // Conv switch: clear until the new history finishes loading.
    if (settledConvRef.current !== conversationId) {
      settledConvRef.current = conversationId;
      setSettledContext(null);
    }
  }, [conversationId]);
  useEffect(() => {
    if (loading) return;
    // A page-level active job can belong to another conversation. Settled
    // history therefore resolves only against this project's workspace;
    // explicit petri artifact URIs still carry and verify their own job ID.
    setSettledContext({ projectId });
  }, [loading, projectId]);

  // UI-305 P0.4 — 会话恢复/对账簇（原 609-668 三个 effect：消息重载、
  // 隐藏期完结对账、T82 resumable 重连）整簇抽入 useConversationResume，
  // 零行为变化。
  const { reconciledRunRef, older, compaction } = useConversationResume({
    conversationId,
    projectId,
    activeRun,
    refreshConversations,
    setMessages,
    setLoading,
  });

  // BLOCK-92 Wave A-3 / 95 A2 / 107 P1c / 154 波次3 — 消息展示派生链（含 WeakMap
  // 身份缓存）整簇外迁至 ./SimpleChat/hooks/useDisplayMessagesModel.ts；调用点原位
  // 保持 hook 顺序，语义与拆分前逐行一致。
  const { displayMessages, timelineSegmentsByMessage, standaloneDurableLoop } = useDisplayMessagesModel({
    activeRun,
    liveUsage,
    conversationId,
    messages,
    durableLoop,
  });

  // T83: does the latest AI reply contain any file references? Drives the
  // fade of the file-reference refresh button when there's nothing to refresh.

  // BLOCK-95 A3 — 自动滚底守卫：用户上翻离开底部后不再强制跟随，浮标一键回底；
  // 发送消息 / 切换会话视为「回到底部」意图，恢复跟随。
  const atBottomRef = useRef(true);
  // BLOCK-95 A1+A3 — 滚动守卫簇（591-642 连续段）抽入 useScrollGuard：
  // 调用点原位保持 hook 顺序；atBottomRef 仍由组件持有（send 路径也写它），
  // prependAnchorRef/olderRef 为簇内私有随簇迁移。
  const { showJumpToBottom, setShowJumpToBottom, scrollToBottom, handleMessagesScroll } = useScrollGuard({
    scrollRef,
    atBottomRef,
    older,
    activeRun,
    durableLoop,
    messages,
    conversationId,
  });

  // BLOCK-95 A4 — 话题转移小节分隔：持久真值=DB last_topic_shift_at（会话列表行），
  // 运行中 SSE onTopicShift 经事件总线即时补充并触发 refreshConversations 固化。
  const [liveTopicShift, setLiveTopicShift] = useState<{ at: string; reason: string } | null>(null);
  useEffect(() => {
    setLiveTopicShift(null);
  }, [conversationId]);
  useEffect(() => {
    return subscribePetriEvent(petriEvents.conversationTopicShift, (detail) => {
      if (detail.conversationId !== conversationId) return;
      setLiveTopicShift({ at: detail.at, reason: detail.reason });
      void refreshConversations();
    });
  }, [conversationId, refreshConversations]);

  // BLOCK-264（C-39）— 待审批通知深定位（./SimpleChat/hooks/useApprovalCardFocus.ts）
  useApprovalCardFocus(conversationId);

  // 消息区外围动作 / 斜杠命令 / 附件 / 行级动作的连续调用簇外迁。
  const { messageChrome, slash, attachments, messageActions } = useMessageSurface({
    projectId, conversationId, conversationList, displayMessages, liveTopicShift, scrollRef,
    input, setInput, taRef, historyNavRef, resizeTextarea, setMessages, setQueuedPrompts,
    onConversationChange, setModelMenuOpen, scheduleComposerOpen: scheduleComposer.open,
    composerContext, setSteerNotice, ownsCopilotAsk,
  });

  // 切会话载入草稿。BLOCK-511 S1.4 — 队列清空移入 usePromptQueue 的「仅会话/项目变化时」守卫。
  // 注意：此 effect 同步 setInput，承载 react-hooks/set-state-in-effect 抑制（L0-6 台账），
  // 必须保留在主文件，不随 composer 拆分外迁。
  useEffect(() => {
    setInput(loadConversationDraft(projectId, conversationId) || '');
    historyNavRef.current = INITIAL_NAV_STATE;
    // BLOCK-511 S1.4 — 队列清空移入 usePromptQueue 的「仅会话/项目变化时」守卫。
  }, [conversationId, projectId, setInput, historyNavRef]);

  const onInputChange = useOnInputChange({
    projectId, conversationId, setInput, historyNavRef, resizeTextarea, mention, slash,
  });

  // BLOCK-9.2 PHASE 4: extracted the 5 stream-related callbacks
  // (send / stop / regenerate / queue / runInBackground) plus the
  // `starting` state, `messagesRef` / `sendRef` indirection, the
  // `copilotAsk` event subscription, and the queue drain effect
  // into useChatStream(). The hook owns the same hooks in the
  // same order they appeared inline here before — see the comment
  // block at the top of useChatStream.ts for the canonical hook
  // sequence. The parent must still surface `streaming` for the
  // JSX rendering (send/stop buttons, copy/regenerate disabled
  // gates, CopilotMarkdown resolveContext) and for the
  // approve/reject/auto-approve callbacks that wrap `send`.
  const {
    send,
    regenerate,
    streaming,
    // BLOCK-171 CP-1 — Stop 复出（hook 内已接后端级联取消）
    stop,
    // BLOCK-178 — 队列一等化操作面
    removeQueuedById,
    withdrawQueued,
    moveQueued,
    sendNowQueued,
    steerQueuedPrompt,
    steerText,
  } = useChatStream({
    projectId,
    conversationId,
    onConversationChange,
    ownsCopilotAsk,
    taRef,
    historyNavRef,
    copilotCtxRef,
    reconciledRunRef,
    setMessages,
    setInput,
    setQueuedPrompts,
    input,
    messages,
    queuedPrompts,
    autoDrain,
    displayMessages,
    activeRun,
    activeModel,
    activeModelId,
    autoModel,
    modelPresets,
    modelCatalog,
    roleBindings,
    hasImages: composerContext.hasImageItems,
    accessMode,
    planMode,
    createConversationForRun,
    thinkingLevel,
    // UI-373 — 未选项目等宿主侧发送拦截（欢迎页）
    sendGuard,
    // CK-01 — 运行中发送自动 steer 回执（行内轻提示 + 自动消退）
    onSteer: (info) => {
      if (info.ok) {
        const preview = info.text.length > 24 ? info.text.slice(0, 24) + '…' : info.text;
        setSteerNotice('已插话' + (typeof info.depth === 'number' && info.depth > 1 ? '（队列第 ' + info.depth + ' 位）' : '') + '：将在当前任务的下一个安全边界交给 Agent · ' + preview);
      } else {
        setSteerNotice('插话未受理：' + (info.error || '未知原因') + '（输入已保留）');
      }
    },
  });

  // BLOCK-178 P2 / BLOCK-171 CP-4 — 失焦完成通知 + steer 4s 消退
  // （./SimpleChat/hooks/useStreamNoticeEffects.ts）。
  useStreamNoticeEffects({ streaming, steerNotice, setSteerNotice });

  // BLOCK-171 CP-2 确认通道卡簇（状态/派生/批准拒绝上送）——W5b 第一刀（BLOCK-414）
  // 平移至 SimpleChat/hooks/useGuardAck.ts（逻辑逐行保持，仅容器变更）。
  const guardAck = useGuardAck(conversationId, activeRun);

  // BLOCK-244 Q1-REM — 审批控制面收尾簇（完全访问确认/结构化提问/编辑重发 checkpoint）。
  const approvalSurfaces = useApprovalSurfaces({ conversationId, projectId, activeRun, messages, setMessages, setInput, taRef, streaming, setAccessMode });

  // UI-COLLAPSE-2 — 折叠时机：本轮 run 内产生的全部消息保持展开，run 结束（streaming
  // 转 false）后统一折叠；替代「每条消息各自 pending 结束时立即折叠」的逐轮跳动。
  // 边界计算抽为纯函数（SimpleChat/activeRunWindow.ts），便于契约测试。
  const activeRunStartIndex = resolveActiveRunStartIndex(displayMessages, streaming);

  // 发送/排队/插话/GenUI 追问与队列动作簇外迁。
  const sendApi = useComposerSend({
    projectId,
    conversationId,
    attachments,
    composerContext,
    send,
    streaming,
    steerText,
    queuedPrompts,
    setQueuedPrompts,
    setInput,
    taRef,
    historyNavRef,
    atBottomRef,
    setShowJumpToBottom,
    setSteerNotice,
    withdrawQueued,
    sendNowQueued,
    moveQueued,
    steerQueuedPrompt,
  });

  // BLOCK-92 Wave A-3 — 审批流状态簇外迁（参数草稿同步/harness 修复/自动批准门，
  // 见 ./SimpleChat/hooks/useApprovalFlow.ts）+ 计划批准状态簇外迁（BLOCK-55，
  // 见 ./SimpleChat/hooks/usePlanApprovalFlow.ts）。调用点依赖 send/streaming，
  // 故置于 useChatStream 之后。
  const {
    approvalRepair,
    approvePending,
    rejectPending,
  } = useApprovalFlow({
    pendingApproval,
    streaming,
    accessMode,
    copilotCtxRef,
    projectId,
    conversationId,
    send,
  });
  const {
    pendingPlan,
    setPendingPlan,
    pendingRevision,
    planCardBusy,
    handlePlanApprove,
    handleRevisionApprove,
  } = usePlanApprovalFlow({
    conversationId,
    streaming,
    send,
    setAccessMode,
    prePlanAccessModeRef,
  });

  // 发送/引用组装/附件上传/GenUI follow-up/prompt 历史已迁至 useComposerSend。
  // BLOCK-68 / UI-317 —— 「刷新文件链接」入口删除后改自动化（hook 外迁可单测）：
  // 订阅 agent 写档/数据导入信号，debounce 后清解析缓存并 bump resolveNonce。
  useAutoFileReferenceRefresh(() => setResolveNonce((value) => value + 1));

  // BLOCK-92 Wave A-3 — fork 状态簇（./SimpleChat/hooks/useForkConversation.ts）
  // 与 token 预算事件状态（./SimpleChat/hooks/useTokenBudgetState.ts）外迁。
  const { forkingAtIndex, handleForkAt } = useForkConversation({
    conversationId,
    projectId,
    refreshConversations,
    onConversationChange,
  });
  const onKeyDown = useComposerKeyDown({
    mention, slash, messages, sendApi, historyNavRef, input, setInput,
  });

  return (
    <div className={`sc-outer${composerOnly ? ' sc-outer-composer-only' : ''}`} data-rail-body>
      <div className={`sc-root${composerOnly ? ' sc-root-composer-only' : ''}`}>
        <div className="sc-body">
          <div className="sc-messages" ref={scrollRef} onScroll={handleMessagesScroll}>
            {reconnectPhase !== 'hidden' && (
              <StreamReconnectBanner statusMessage={activeRun?.statusMessage} attempt={reconnectAttempt} />
            )}
            <SimpleChatTimeline
              olderLoadingMore={older.loadingMore}
              compaction={compaction}
              composerOnly={composerOnly}
              loading={loading}
              displayMessages={displayMessages}
              messageActions={messageActions}
              messages={messages}
              topicShiftIndex={messageChrome.topicShiftIndex}
              topicShiftReason={messageChrome.topicShiftReason}
              activeRunStartIndex={activeRunStartIndex}
              timelineSegmentsByMessage={timelineSegmentsByMessage}
              streaming={streaming}
              handleCancelTools={messageChrome.handleCancelTools}
              settledContext={settledContext}
              resolveNonce={resolveNonce}
              extraRenderersFlag={extraRenderersFlag}
              conversationId={conversationId}
              projectId={projectId}
              copiedMessageKey={messageChrome.copiedMessageKey}
              forkingAtIndex={forkingAtIndex}
              forkOffset={older.windowOffset}
              summaryRetry={summaryRetry}
              cooldownNow={cooldownNow}
              formatError={formatError}
              getTechnicalDetails={getTechnicalDetails}
              handleFileReferenceClick={messageChrome.handleFileReferenceClick}
              copyMessage={messageChrome.copyMessage}
              regenerate={regenerate}
              approvalSurfaces={approvalSurfaces}
              handleForkAt={handleForkAt}
              handleGenUiFollowUp={sendApi.handleGenUiFollowUp}
              activeRun={activeRun}
              standaloneDurableLoop={standaloneDurableLoop}
              pendingApproval={pendingApproval}
              approvalRepair={approvalRepair}
              approvePending={approvePending}
              rejectPending={rejectPending}
              handleInsertComposerText={handleInsertComposerText}
            />
          </div>

          {/* BLOCK-55 P1/P3 — 计划批准卡 + 修订批准条（仅在有待批准内容时渲染） */}
          <PlanApprovalSection
            pendingPlan={pendingPlan}
            planCardBusy={planCardBusy}
            handlePlanApprove={handlePlanApprove}
            setPendingPlan={setPendingPlan}
            pendingRevision={pendingRevision}
            handleRevisionApprove={handleRevisionApprove}
          />

          {/* UI-386 — 聊天区子智能体聚合条退役：聚合/历史图标化进摘要卡「智能体」节，
              实时状态由时间线内联卡 + 右栏「智能体」tab 承载 */}
          <SimpleChatComposer
            composerOnly={composerOnly}
            slimComposer={slimComposer}
            compact={compact}
            composerWidth={composerWidth}
            showJumpToBottom={showJumpToBottom}
            scrollToBottom={scrollToBottom}
            composerBarRef={composerBarRef}
            composerNarrow={composerNarrow}
            lockedAccessMode={lockedAccessMode}
            projectId={projectId}
            conversationId={conversationId}
            draft={draft}
            onInputChange={onInputChange}
            onKeyDown={onKeyDown}
            slash={slash}
            mention={mention}
            attachments={attachments}
            composerContext={composerContext}
            approvalSurfaces={approvalSurfaces}
            guardAck={guardAck}
            steerNotice={steerNotice}
            autoDrain={autoDrain}
            setAutoDrain={setAutoDrain}
            sendApi={sendApi}
            removeQueuedById={removeQueuedById}
            modelAccess={modelAccess}
            knowledgeSpace={knowledgeSpace}
            thinking={thinking}
            reasoningSupported={reasoningSupported}
            effectiveThinkingLevel={effectiveThinkingLevel}
            autoModel={autoModel}
            autoModelError={autoModelError}
            autoPreview={autoPreview}
            activeModel={activeModel}
            activeModelId={activeModelId}
            setAutoModel={setAutoModel}
            updateModelConfig={updateModelConfig}
            quickSaveNotice={quickSaveNotice}
            streaming={streaming}
            stop={stop}
            activeRun={activeRun}
          />
        </div>
      </div>

      {/* UI-262 — 聊天区左缘用户消息导航条：锚定 sc-outer（会话栏最左边界），
          会话内容卡片（sc-root）固定宽度居中时 rail 仍贴列缘；悬浮预览、点击跳转对应消息。
          UI-448 加映 v5 — 悬挂面（slimComposer）不渲染：300px 面板内刻度条挤占正文宽度 */}
      {!slimComposer && messageChrome.railItems.length > 0 && <MessageRail items={messageChrome.railItems} onJump={messageChrome.handleRailJump} />}

      {/* UI-269 — 右缘自定义滚动条：锚定 sc-outer（会话栏最右边界），与 rail 左右对称；
          隐藏系统原生 thumb，常驻纤细 thumb + 轨道线 */}
      {!composerOnly && <ChatScrollbar containerRef={scrollRef} />}

      {/* Image Preview Modal（C11：同批图片一起传入，多图导航在模态内部推进） */}
      {attachments.previewImage && (
        <ImagePreviewModal attachment={attachments.previewImage} items={attachments.attachments.filter((att) => att.previewUrl)} onClose={attachments.closePreview} />
      )}
      <ScheduleDialog
        open={scheduleComposer.isOpen}
        prompt={scheduleComposer.prompt}
        projectId={projectId}
        onClose={scheduleComposer.close}
        onCreated={() => { scheduleComposer.close(); attachments.setAttachmentNotice('定时计划已创建'); }}
      />
    </div>
  );
}

// ImagePreviewModal (and ImagePreviewModalProps) moved to ./SimpleChat/ImagePreviewModal.tsx (BLOCK-9.2 PHASE 4).
// The canonical component is imported at the top of this file and re-exported from
// the header for any consumer reaching it via the SimpleChat path.

