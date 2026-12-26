import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { StreamChatOptions } from '../copilotClient';

const createConversationMock = vi.fn();
const streamChatMock = vi.fn();

vi.mock('../copilotConversationsClient', () => ({
  createConversation: (...args: unknown[]) => createConversationMock(...args) as Promise<unknown>,
}));

vi.mock('../copilotClient', () => ({
  streamChat: (opts: StreamChatOptions) => streamChatMock(opts) as Promise<void>,
}));

import { useComposerVoice } from './useComposerVoice';

afterEach(() => {
  vi.useRealTimers();
  createConversationMock.mockReset();
  streamChatMock.mockReset();
});

describe('useComposerVoice（UI-799 独立语音会话与草稿隔离）', () => {
  it('懒创建 origin=voice-panel 独立会话，草稿与消息全程走 streamChat 不触碰主对话', async () => {
    vi.useFakeTimers();
    createConversationMock.mockResolvedValue({ id: 'conv_voice_1' });
    streamChatMock.mockImplementation(async (opts: StreamChatOptions) => {
      opts.onDelta('我在，当前项目正常。');
      opts.onDone?.();
      await Promise.resolve();
    });

    const { result } = renderHook(() => useComposerVoice({
      projectId: 'proj_123',
      modelPresetId: 'preset_a',
      modelName: 'deepseek-chat',
    }));

    act(() => {
      result.current.handleHandsFreeChange(true);
      result.current.handleHandsFreeTranscript('你好，现在项目怎么样？');
    });

    expect(result.current.draftText).toBe('你好，现在项目怎么样？');
    expect(result.current.pendingSend).toBe(true);

    // 1.2s VAD 停顿后仅再留 400ms 防抖即发送（UI-804 砍掉多余 1.1s 空等）
    await act(async () => {
      await vi.advanceTimersByTimeAsync(400);
    });

    expect(createConversationMock).toHaveBeenCalledTimes(1);
    expect(createConversationMock).toHaveBeenCalledWith('语音对话', 'desktop-project', 'proj_123', 'voice-panel');
    expect(streamChatMock).toHaveBeenCalledTimes(1);

    const call = streamChatMock.mock.calls[0]?.[0] as StreamChatOptions;
    expect(call.conversationId).toBe('conv_voice_1');
    expect(call.messages).toEqual([{ role: 'user', content: '你好，现在项目怎么样？' }]);
    expect(call.context).toMatchObject({
      page: 'desktop-project',
      projectId: 'proj_123',
      accessMode: 'read',
      voiceReplyMode: true,
    });
    expect(result.current.draftText).toBe('');
    expect(result.current.pendingSend).toBe(false);
    expect(result.current.streaming).toBe(false);
    expect(result.current.turns).toEqual([
      { id: 'voice-u-1', role: 'user', text: '你好，现在项目怎么样？' },
      { id: 'voice-a-1', role: 'assistant', text: '我在，当前项目正常。', error: false },
    ]);

    // 同一语音会话内第二轮复用 conv_voice_1，仅携带语音自身历史
    await act(async () => {
      result.current.handleHandsFreeTranscript('那下一步呢？');
      await vi.advanceTimersByTimeAsync(400);
    });
    expect(createConversationMock).toHaveBeenCalledTimes(1);
    const secondCall = streamChatMock.mock.calls[1]?.[0] as StreamChatOptions;
    expect(secondCall.messages).toEqual([
      { role: 'user', content: '你好，现在项目怎么样？' },
      { role: 'assistant', content: '我在，当前项目正常。' },
      { role: 'user', content: '那下一步呢？' },
    ]);

    // 清空记录后重置独立会话 id
    act(() => {
      result.current.handleClearTurns();
    });
    expect(result.current.turns).toEqual([]);
    await act(async () => {
      result.current.handleHandsFreeTranscript('重新开始聊吧。');
      await vi.advanceTimersByTimeAsync(400);
    });
    expect(createConversationMock).toHaveBeenCalledTimes(2);
  });

  it('独立语音会话创建失败时诚实报错，绝不回落写入主对话', async () => {
    createConversationMock.mockResolvedValue(null);
    const { result } = renderHook(() => useComposerVoice({ projectId: 'proj_123' }));

    await act(async () => {
      result.current.handleHandsFreeChange(true);
      result.current.handleHandsFreeTranscript('帮我看看状态。');
      result.current.handleSendPending();
      await Promise.resolve();
      await Promise.resolve();
    });

    expect(streamChatMock).not.toHaveBeenCalled();
    expect(result.current.error).toContain('未写入主对话框');
    expect(result.current.streaming).toBe(false);
    expect(result.current.turns.at(-1)?.error).toBe(true);
  });
});
