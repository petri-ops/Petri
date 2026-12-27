// 消息区外围动作/斜杠命令/附件/行级动作的连续调用簇：自 SimpleChat.tsx 原样平移，
// 四个 hook 在簇内的相对顺序与参数逐项保持，调用点原位替换，零行为变化、不建第二真相。
import { useMessageChrome } from './useMessageChrome';
import { useSlashComposer } from './useSlashComposer';
import { useComposerAttachments } from './useComposerAttachments';
import { useMessageActions } from './useMessageActions';

type Options =
  & Parameters<typeof useMessageChrome>[0]
  & Parameters<typeof useSlashComposer>[0]
  & Parameters<typeof useComposerAttachments>[0]
  // addItem/onNotice/insertComposerText 在簇内由 composerContext/attachments/setInput 派生，不对外暴露。
  & Omit<Parameters<typeof useMessageActions>[0], 'addItem' | 'onNotice' | 'insertComposerText'>;

export function useMessageSurface(options: Options) {
  // 消息区外围动作/派生（rail、话题分隔、复制、取消工具、文件引用跳转）外迁。
  const messageChrome = useMessageChrome({
    projectId: options.projectId,
    conversationId: options.conversationId,
    conversationList: options.conversationList,
    displayMessages: options.displayMessages,
    liveTopicShift: options.liveTopicShift,
    scrollRef: options.scrollRef,
  });

  // 斜杠命令状态/键盘/执行簇外迁。
  const slash = useSlashComposer({
    projectId: options.projectId,
    conversationId: options.conversationId,
    input: options.input,
    setInput: options.setInput,
    taRef: options.taRef,
    historyNavRef: options.historyNavRef,
    resizeTextarea: options.resizeTextarea,
    displayMessages: options.displayMessages,
    setMessages: options.setMessages,
    setQueuedPrompts: options.setQueuedPrompts,
    onConversationChange: options.onConversationChange,
    setModelMenuOpen: options.setModelMenuOpen,
    scheduleComposerOpen: options.scheduleComposerOpen,
    composerContext: options.composerContext,
    setSteerNotice: options.setSteerNotice,
  });

  // 附件状态/拖放/粘贴/预览/上传簇外迁；行级消息动作复用附件提示条。
  const attachments = useComposerAttachments({
    projectId: options.projectId,
    conversationId: options.conversationId,
    ownsCopilotAsk: options.ownsCopilotAsk,
    composerContext: options.composerContext,
    setInput: options.setInput,
    taRef: options.taRef,
  });
  const messageActions = useMessageActions({
    conversationId: options.conversationId,
    projectId: options.projectId,
    addItem: options.composerContext.addItem,
    onNotice: attachments.setAttachmentNotice,
    insertComposerText: options.setInput,
  });

  return { messageChrome, slash, attachments, messageActions };
}
