import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { VoiceConversationPanel, type VoiceTurn } from './VoiceConversationPanel';

afterEach(() => {
  cleanup();
});

function renderPanel(overrides: Partial<Parameters<typeof VoiceConversationPanel>[0]> = {}) {
  const props = {
    open: true,
    turns: [] as VoiceTurn[],
    draftText: '',
    pendingSend: false,
    userSpeaking: false,
    transcribing: false,
    streaming: false,
    replySpeaking: false,
    error: null,
    onStopPlayback: vi.fn(),
    onSendPending: vi.fn(),
    onCancelPending: vi.fn(),
    onClearTurns: vi.fn(),
    onClose: vi.fn(),
    ...overrides,
  };
  return { ...render(<VoiceConversationPanel {...props} />), props };
}

describe('VoiceConversationPanel（UI-798 / UI-802 独立语音对话浮层）', () => {
  it('关闭时不渲染任何节点；开启默认收起为胶囊，展开后展示极简空态并锚定宿主输入区', () => {
    const { rerender, props, container } = renderPanel({ open: false });
    expect(screen.queryByTestId('voice-conversation-panel')).toBeNull();

    rerender(<VoiceConversationPanel {...props} open />);
    const panel = screen.getByTestId('voice-conversation-panel');
    expect(panel.parentElement).toBe(container);
    expect(panel.getAttribute('data-collapsed')).toBe('true');
    expect(screen.getByText('语音对话')).toBeTruthy();
    expect(screen.getByTestId('voice-panel-phase').textContent).toBe('待命');
    expect(screen.queryByTestId('voice-panel-messages')).toBeNull();

    fireEvent.click(screen.getByTestId('voice-panel-collapse'));
    expect(panel.getAttribute('data-collapsed')).toBe('false');
    expect(screen.getByText('直接说话即可开始')).toBeTruthy();
    expect(screen.queryByTestId('voice-panel-clear')).toBeNull();
    expect(screen.queryByTestId('voice-panel-stop-playback')).toBeNull();
  });

  it('展开后展示独立会话回合、待发草稿操作、播报中停播按钮及收起/关闭动作', () => {
    const { props } = renderPanel({
      turns: [
        { id: 'u1', role: 'user', text: '现在进度如何' },
        { id: 'a1', role: 'assistant', text: '刚推完上一步，现在准备建面板。' },
      ],
      draftText: '顺便把按钮放右边',
      pendingSend: true,
      replySpeaking: true,
    });

    fireEvent.click(screen.getByTestId('voice-panel-collapse'));
    expect(screen.getByTestId('voice-panel-phase').textContent).toBe('播报中');
    expect(screen.getByTestId('voice-turn-user').textContent).toContain('现在进度如何');
    expect(screen.getByTestId('voice-turn-assistant').textContent).toContain('刚推完上一步');
    expect(screen.getByTestId('voice-panel-draft').textContent).toContain('即将发送');

    fireEvent.click(screen.getByTestId('voice-draft-send'));
    expect(props.onSendPending).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByTestId('voice-draft-cancel'));
    expect(props.onCancelPending).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByTestId('voice-panel-stop-playback'));
    expect(props.onStopPlayback).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByTestId('voice-panel-clear'));
    expect(props.onClearTurns).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByTestId('voice-panel-collapse'));
    expect(screen.getByTestId('voice-conversation-panel').getAttribute('data-collapsed')).toBe('true');
    expect(screen.queryByTestId('voice-panel-messages')).toBeNull();

    fireEvent.click(screen.getByTestId('voice-panel-close'));
    expect(props.onClose).toHaveBeenCalledTimes(1);
  });

  it('展开后错误提示如实呈现在浮层内，不静默吞掉', () => {
    renderPanel({ error: '音频输入设备已断开' });
    fireEvent.click(screen.getByTestId('voice-panel-collapse'));
    expect(screen.getByTestId('voice-panel-error').textContent).toContain('音频输入设备已断开');
  });

  it('UI-811 / UI-813：仅在 canToggleWrite=true 时显示访问档位切换钮并支持完全访问', () => {
    const onToggleAccessMode = vi.fn();
    const { rerender, props } = renderPanel({ canToggleWrite: false, accessMode: 'read', onToggleAccessMode });
    fireEvent.click(screen.getByTestId('voice-panel-collapse'));
    expect(screen.queryByTestId('voice-access-toggle')).toBeNull();

    rerender(<VoiceConversationPanel {...props} canToggleWrite accessMode="workspace-write" onToggleAccessMode={onToggleAccessMode} />);
    const toggle = screen.getByTestId('voice-access-toggle');
    expect(toggle.textContent).toBe('项目可写');
    expect(toggle.getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(toggle);
    expect(onToggleAccessMode).toHaveBeenCalledTimes(1);

    rerender(<VoiceConversationPanel {...props} canToggleWrite accessMode="full" onToggleAccessMode={onToggleAccessMode} />);
    expect(screen.getByTestId('voice-access-toggle').textContent).toBe('完全访问');
  });

  it('UI-813：出现 pendingGuardAck 时自动展开浮窗并渲染确认卡', () => {
    const onGuardAck = vi.fn();
    const onGuardDismiss = vi.fn();
    renderPanel({
      pendingGuardAck: {
        guardKey: 'exec:rm',
        toolName: 'workspace_exec',
        message: '高危删除需确认',
        command: 'rm -rf tmp',
        spans: null,
        variant: 'danger',
        intent: null,
        argsPreview: null,
        inputEditable: false,
        pendingRequestCount: 1,
        duplicatePending: false,
        mcpServerId: null,
        canAlways: false,
      },
      onGuardAck,
      onGuardDismiss,
    });
    expect(screen.getByTestId('voice-conversation-panel').getAttribute('data-collapsed')).toBe('false');
    expect(screen.getByTestId('voice-panel-guard-ack')).toBeTruthy();
  });

  it('UI-812：点击齿轮展开浮窗快捷设置，可直接调语速、收句停顿与提交缓冲', () => {
    const onTtsSpeedChange = vi.fn();
    const onEndSilenceMsChange = vi.fn();
    const onSubmitDebounceMsChange = vi.fn();
    const onOpenQuickSettings = vi.fn();
    renderPanel({
      ttsSpeed: 1.05,
      onTtsSpeedChange,
      endSilenceMs: 1000,
      onEndSilenceMsChange,
      submitDebounceMs: 400,
      onSubmitDebounceMsChange,
      onOpenQuickSettings,
    });
    expect(screen.queryByTestId('voice-panel-quick-settings')).toBeNull();
    fireEvent.click(screen.getByTestId('voice-panel-settings-toggle'));
    expect(onOpenQuickSettings).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId('voice-panel-quick-settings')).toBeTruthy();

    fireEvent.change(screen.getByTestId('voice-quick-speed'), { target: { value: '1.2' } });
    expect(onTtsSpeedChange).toHaveBeenCalledWith(1.2);
    fireEvent.click(screen.getByTestId('voice-quick-silence-1400'));
    expect(onEndSilenceMsChange).toHaveBeenCalledWith(1400);
    fireEvent.click(screen.getByTestId('voice-quick-debounce-800'));
    expect(onSubmitDebounceMsChange).toHaveBeenCalledWith(800);
  });
});
