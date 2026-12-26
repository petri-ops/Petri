import { act, renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { StreamChatOptions } from '../copilotClient';

const createConversationMock = vi.fn();
const listConversationsMock = vi.fn().mockResolvedValue([]);
const getConversationMessagesMock = vi.fn().mockResolvedValue([]);
const streamChatMock = vi.fn();
const cancelAgentTaskMock = vi.fn().mockResolvedValue(undefined);

vi.mock('../copilotConversationsClient', () => ({
  createConversation: (...args: unknown[]) => createConversationMock(...args) as Promise<unknown>,
  listConversations: (...args: unknown[]) => listConversationsMock(...args) as Promise<unknown>,
  getConversationMessages: (...args: unknown[]) => getConversationMessagesMock(...args) as Promise<unknown>,
}));

vi.mock('../copilotClient', () => ({
  streamChat: (opts: StreamChatOptions) => streamChatMock(opts) as Promise<void>,
  cancelAgentTask: (taskId: string) => cancelAgentTaskMock(taskId) as Promise<void>,
}));

import { useComposerVoice } from './useComposerVoice';

afterEach(() => {
  vi.useRealTimers();
  createConversationMock.mockReset();
  listConversationsMock.mockReset().mockResolvedValue([]);
  getConversationMessagesMock.mockReset().mockResolvedValue([]);
  streamChatMock.mockReset();
  cancelAgentTaskMock.mockReset().mockResolvedValue(undefined);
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

    // UI-812：1.0s VAD 停顿后默认留 400ms 提交缓冲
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
      accessMode: 'full',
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

  it('UI-808：后台检索超过 1.8s 无首字时播报轻量提示且不污染 turns 记录，收到首块即取消', async () => {
    vi.useFakeTimers();
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      headers: new Headers({ 'X-Petri-Tts-Provider': 'kokoro' }),
      blob: () => Promise.resolve(new Blob([new Uint8Array(128)], { type: 'audio/wav' })),
    });
    vi.stubGlobal('fetch', fetchMock);
    const pause = vi.fn();
    vi.stubGlobal('Audio', class {
      currentTime = 0;
      onended: (() => void) | null = null;
      onerror: (() => void) | null = null;
      play = vi.fn().mockResolvedValue(undefined);
      pause = pause;
    });
    vi.stubGlobal('URL', { createObjectURL: vi.fn(() => 'blob:filler'), revokeObjectURL: vi.fn() });

    let capturedOpts: StreamChatOptions | null = null;
    createConversationMock.mockResolvedValue({ id: 'conv_voice_slow' });
    streamChatMock.mockImplementation((opts: StreamChatOptions) => new Promise<void>(() => {
      capturedOpts = opts;
    }));

    const { result } = renderHook(() => useComposerVoice({ projectId: 'proj_123' }));
    act(() => {
      result.current.handleHandsFreeChange(true);
      result.current.handleHandsFreeTranscript('帮我了解这个项目。');
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(400);
    });
    expect(fetchMock).not.toHaveBeenCalled();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(1800);
    });
    // UI-809：1.8s 尚不触发（避开 ~2s 正常回复撞车），满 3.0s 才播报等待提示
    expect(fetchMock).not.toHaveBeenCalled();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(1200);
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(String(fetchMock.mock.calls[0]?.[0])).toContain('/speech/speak-local');
    const rawBody = (fetchMock.mock.calls[0]?.[1] as RequestInit | undefined)?.body;
    expect(JSON.parse(typeof rawBody === 'string' ? rawBody : '{}')).toEqual({ text: '稍等，我查一下。' });
    // 不污染可见对话 turns
    expect(result.current.turns).toEqual([{ id: 'voice-u-1', role: 'user', text: '帮我了解这个项目。' }]);

    // 真实首字到达 → 立刻停播提示音
    act(() => {
      capturedOpts?.onDelta('这个项目是格物桌面版。');
    });
    expect(pause).toHaveBeenCalledTimes(1);
    vi.unstubAllGlobals();
  });

  it('UI-809：追问打断时调用 cancelAgentTask 取消旧后台任务，且多轮历史只带口语总结段', async () => {
    vi.useFakeTimers();
    const firstOptsRef: { current: StreamChatOptions | null } = { current: null };
    createConversationMock.mockResolvedValue({ id: 'conv_voice_dedup' });
    streamChatMock
      .mockImplementationOnce((opts: StreamChatOptions) => {
        firstOptsRef.current = opts;
        opts.onTaskStarted?.('task_old_1');
        return new Promise<void>(() => {});
      })
      .mockImplementationOnce(async (opts: StreamChatOptions) => {
        opts.onDelta('我在，聊什么都行。\n\n---\n这里是冗余屏幕细节。');
        opts.onDone?.();
        await Promise.resolve();
      })
      .mockImplementationOnce(async (opts: StreamChatOptions) => {
        opts.onDelta('好的。');
        opts.onDone?.();
        await Promise.resolve();
      });

    const { result } = renderHook(() => useComposerVoice({ projectId: 'proj_123' }));
    act(() => {
      result.current.handleHandsFreeChange(true);
      result.current.handleHandsFreeTranscript('进度怎么样？');
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(400);
    });
    expect(firstOptsRef.current).toBeTruthy();

    // 用户追问打断 → 取消 task_old_1
    act(() => {
      result.current.handleHandsFreeTranscript('我们今天先随便聊聊吧。');
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(400);
    });
    expect(cancelAgentTaskMock).toHaveBeenCalledWith('task_old_1');

    // 第三轮历史只携带 --- 之前的口语总结
    act(() => {
      result.current.handleHandsFreeTranscript('继续。');
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(400);
    });
    const thirdCall = streamChatMock.mock.calls[2]?.[0] as StreamChatOptions;
    const assistantMsg = thirdCall.messages.find((m) => m.role === 'assistant');
    expect(assistantMsg?.content).toBe('我在，聊什么都行。');
  });

  it('UI-812：上一句刚提交尚未出首字时紧接着补说会自动合并为一整句，不遗忘前半句', async () => {
    vi.useFakeTimers();
    createConversationMock.mockResolvedValue({ id: 'conv_voice_merge' });
    streamChatMock
      .mockImplementationOnce((opts: StreamChatOptions) => {
        opts.onTaskStarted?.('task_half_1');
        return new Promise<void>(() => {});
      })
      .mockImplementationOnce(async (opts: StreamChatOptions) => {
        opts.onDelta('收到完整问题。');
        opts.onDone?.();
        await Promise.resolve();
      });

    const { result } = renderHook(() => useComposerVoice({ projectId: 'proj_123' }));
    act(() => {
      result.current.handleHandsFreeChange(true);
      result.current.handleHandsFreeTranscript('帮我检查一下登录模块，');
    });
    act(() => {
      result.current.handleSendPending();
    });
    await act(async () => { await Promise.resolve(); await Promise.resolve(); });

    // 未出首字时补说下半句 → 合并发送且取消上一半残请求
    act(() => {
      result.current.handleHandsFreeTranscript('顺便看看报错日志。');
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(400);
    });
    expect(cancelAgentTaskMock).toHaveBeenCalledWith('task_half_1');
    const mergedCall = streamChatMock.mock.calls[1]?.[0] as StreamChatOptions;
    expect(mergedCall.messages.at(-1)?.content).toBe('帮我检查一下登录模块，顺便看看报错日志。');
    expect(result.current.turns.filter((t) => t.role === 'user')).toHaveLength(1);
  });

  it('UI-813：默认完全访问，项目内三档切换、全局两档切换；支持自动回载历史与语音清空会话', async () => {
    vi.useFakeTimers();
    listConversationsMock.mockResolvedValue([{ id: 'conv_prev_voice', origin: 'voice-panel' }]);
    getConversationMessagesMock.mockResolvedValue([
      { id: 'm1', role: 'user', content: '上一句问题', ts: '2026-12-26T00:00:00Z' },
      { id: 'm2', role: 'assistant', content: '上一句答复', ts: '2026-12-26T00:00:01Z' },
    ]);
    createConversationMock.mockResolvedValue({ id: 'conv_voice_perm' });
    streamChatMock.mockImplementation(async (opts: StreamChatOptions) => {
      opts.onDelta('好。');
      opts.onDone?.();
      await Promise.resolve();
    });

    const { result, rerender } = renderHook(
      ({ pid }) => useComposerVoice({ projectId: pid }),
      { initialProps: { pid: 'proj_123' } },
    );
    expect(result.current.accessMode).toBe('full');
    expect(result.current.canToggleWrite).toBe(true);

    await act(async () => {
      result.current.handleHandsFreeChange(true);
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(listConversationsMock).toHaveBeenCalledWith('active', 'proj_123', { origin: 'voice-panel' });
    expect(result.current.turns).toEqual([
      { id: 'm1', role: 'user', text: '上一句问题' },
      { id: 'm2', role: 'assistant', text: '上一句答复' },
    ]);

    // 语音指令「清空会话」直接重置，无需手动点垃圾桶
    act(() => {
      result.current.handleHandsFreeTranscript('清空会话');
    });
    expect(result.current.turns).toEqual([]);

    act(() => {
      result.current.toggleAccessMode();
    });
    expect(result.current.accessMode).toBe('workspace-write');

    act(() => {
      result.current.handleHandsFreeTranscript('帮我看看状态。');
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(400);
    });
    const writeCall = streamChatMock.mock.calls[0]?.[0] as StreamChatOptions;
    expect(writeCall.context?.accessMode).toBe('workspace-write');

    act(() => {
      result.current.toggleAccessMode();
    });
    expect(result.current.accessMode).toBe('read');

    act(() => {
      result.current.toggleAccessMode();
    });
    expect(result.current.accessMode).toBe('full');

    // 切到无项目全局页 → 保留 full 并支持 full <-> read 两档
    rerender({ pid: '' });
    expect(result.current.accessMode).toBe('full');
    act(() => {
      result.current.toggleAccessMode();
    });
    expect(result.current.accessMode).toBe('read');
  });

  it('UI-813：full 模式下命中 require-ack 动态防护时透出 pendingGuardAck（不静默绕过）', async () => {
    vi.useFakeTimers();
    createConversationMock.mockResolvedValue({ id: 'conv_voice_guard' });
    streamChatMock.mockImplementation(async (opts: StreamChatOptions) => {
      opts.onTaskStarted?.('task_guard_1');
      opts.onToolResult?.({
        name: 'workspace_exec',
        summary: '被动态防护拦截',
        toolResult: {
          contractVersion: '1',
          traceId: 't1',
          callId: 'c1',
          tool: 'workspace_exec',
          status: 'denied',
          terminationReason: 'approval_required',
          durationMs: 10,
          truncated: false,
          sideEffects: { type: 'execution', riskTier: 'R2', resources: ['local.process'] },
          data: { error: 'dynamic_guard_triggered', guardKey: 'exec:rm', message: '检测到高危删除命令' },
        },
      });
      opts.onDone?.();
      await Promise.resolve();
    });

    const { result } = renderHook(() => useComposerVoice({ projectId: 'proj_123' }));
    act(() => {
      result.current.handleHandsFreeChange(true);
      result.current.handleHandsFreeTranscript('帮我清理临时目录。');
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(400);
    });
    expect(result.current.pendingGuardAck?.guardKey).toBe('exec:rm');
    expect(result.current.pendingGuardAck?.toolName).toBe('workspace_exec');
  });
});
