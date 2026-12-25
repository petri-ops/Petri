import { act, renderHook } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { useVoiceConversationTurns } from './useVoiceConversationTurns';

describe('useVoiceConversationTurns（UI-798 独立语音会话投影）', () => {
  it('打开时不混入历史回复；发送语音回合后仅绑定并更新对应的新回复流', () => {
    const { result, rerender } = renderHook(
      (props: Parameters<typeof useVoiceConversationTurns>[0]) => useVoiceConversationTurns(props),
      {
        initialProps: {
          enabled: true,
          replyRunKey: 'conv-1:old-ts',
          assistantContent: '这是历史旧消息，不应出现在语音面板里。',
          streaming: false,
          assistantError: false,
        },
      },
    );

    expect(result.current.turns).toEqual([]);

    act(() => {
      result.current.recordUserTurn('帮我看下现在状态');
    });
    expect(result.current.turns).toHaveLength(1);
    expect(result.current.turns[0]).toMatchObject({ role: 'user', text: '帮我看下现在状态' });

    // 旧 runKey 尚未切走前不得误绑历史文本
    rerender({
      enabled: true,
      replyRunKey: 'conv-1:old-ts',
      assistantContent: '这是历史旧消息，不应出现在语音面板里。',
      streaming: false,
      assistantError: false,
    });
    expect(result.current.turns).toHaveLength(1);

    // 新回合流式输出到达 → 绑定并实时更新同一条 assistant 回合
    rerender({
      enabled: true,
      replyRunKey: 'conv-1:new-ts',
      assistantContent: '目前运行正常。',
      streaming: true,
      assistantError: false,
    });
    expect(result.current.turns).toHaveLength(2);
    expect(result.current.turns[1]).toMatchObject({ role: 'assistant', text: '目前运行正常。' });

    rerender({
      enabled: true,
      replyRunKey: 'conv-1:new-ts',
      assistantContent: '目前运行正常，三端都在。',
      streaming: false,
      assistantError: false,
    });
    expect(result.current.turns).toHaveLength(2);
    expect(result.current.turns[1].text).toBe('目前运行正常，三端都在。');

    // 关闭语音模式 → 清空当前语音面板会话视图
    rerender({
      enabled: false,
      replyRunKey: 'conv-1:new-ts',
      assistantContent: '目前运行正常，三端都在。',
      streaming: false,
      assistantError: false,
    });
    expect(result.current.turns).toEqual([]);
  });

  it('清空记录会移除当前回合且不会再重复回灌旧回合', () => {
    const { result, rerender } = renderHook(
      (props: Parameters<typeof useVoiceConversationTurns>[0]) => useVoiceConversationTurns(props),
      {
        initialProps: {
          enabled: true,
          replyRunKey: 'conv-1:ts-1',
          assistantContent: '',
          streaming: false,
          assistantError: false,
        },
      },
    );

    act(() => {
      result.current.recordUserTurn('测试清空');
    });
    rerender({
      enabled: true,
      replyRunKey: 'conv-1:ts-2',
      assistantContent: '收到。',
      streaming: false,
      assistantError: false,
    });
    expect(result.current.turns).toHaveLength(2);

    act(() => {
      result.current.clearTurns();
    });
    expect(result.current.turns).toEqual([]);

    rerender({
      enabled: true,
      replyRunKey: 'conv-1:ts-2',
      assistantContent: '收到。',
      streaming: false,
      assistantError: false,
    });
    expect(result.current.turns).toEqual([]);
  });
});
