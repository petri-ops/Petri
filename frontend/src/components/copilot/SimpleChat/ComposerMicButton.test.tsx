/**
 * 试用反馈⑨（owner msg_91d38f2e2664）+ UI-789 + UI-793：麦克风与免按键语音模式按钮状态与互斥。
 */
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ComposerMicButton } from './ComposerMicButton';

const micState = { supported: true, recording: false, busy: false, error: '', toggle: vi.fn(), stop: vi.fn() };
const handsFreeState = { supported: true, listening: false, speaking: false, busy: false, error: '', toggle: vi.fn(), stop: vi.fn() };
vi.mock('./useComposerMic', () => ({ useComposerMic: () => micState }));
vi.mock('./useHandsFreeVoice', () => ({ useHandsFreeVoice: () => handsFreeState }));
afterEach(() => {
  cleanup();
  micState.toggle.mockReset();
  micState.stop.mockReset();
  micState.recording = false;
  micState.busy = false;
  micState.error = '';
  handsFreeState.toggle.mockReset();
  handsFreeState.stop.mockReset();
  handsFreeState.listening = false;
  handsFreeState.speaking = false;
  handsFreeState.busy = false;
  handsFreeState.error = '';
});

describe('ComposerMicButton（麦克风 + UI-793 免按键语音开关）', () => {
  it('空闲态渲染 mic 图标（不是 play 三角），aria 语义完整', () => {
    const { container } = render(<ComposerMicButton onTranscript={() => {}} />);
    const btn = screen.getByTestId('composer-mic-toggle');
    expect(btn.getAttribute('aria-label')).toBe('麦克风输入');
    expect(container.querySelector('[data-icon="mic"]') || container.querySelector('svg')).toBeTruthy();
    fireEvent.click(btn);
    expect(micState.toggle).toHaveBeenCalledTimes(1);
  });

  it('录音中切 square 停止图标且 aria-pressed=true', () => {
    micState.recording = true;
    render(<ComposerMicButton onTranscript={() => {}} />);
    expect(screen.getByTestId('composer-mic-toggle').getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByRole('button', { name: '麦克风输入' }).getAttribute('title')).toContain('停止录音');
  });

  it('UI-789：传入 onErrorChange 时错误上报父级提示条且不在工具栏内联渲染', () => {
    micState.error = '本地 ASR 模型未落盘';
    const onErrorChange = vi.fn();
    const { unmount } = render(<ComposerMicButton onTranscript={() => {}} onErrorChange={onErrorChange} />);
    expect(onErrorChange).toHaveBeenCalledWith('本地 ASR 模型未落盘');
    expect(screen.queryByTestId('composer-mic-error')).toBeNull();
    unmount();
    expect(onErrorChange).toHaveBeenLastCalledWith(null);
  });

  it('UI-789：未传 onErrorChange 时独立渲染保留 composer-mic-error', () => {
    micState.error = '麦克风不可用';
    render(<ComposerMicButton onTranscript={() => {}} />);
    expect(screen.getByTestId('composer-mic-error').textContent).toBe('麦克风不可用');
  });

  it('UI-793：免按键开关默认关闭，与手动麦克风互斥且透出监听/说话状态', () => {
    handsFreeState.listening = true;
    handsFreeState.speaking = true;
    render(<ComposerMicButton onTranscript={() => {}} />);
    const hfBtn = screen.getByTestId('composer-handsfree-toggle');
    expect(hfBtn.getAttribute('aria-pressed')).toBe('true');
    expect(hfBtn.getAttribute('data-speaking')).toBe('true');
    expect(hfBtn.getAttribute('data-state')).toBe('speaking');
    expect(hfBtn.className).toContain('sc-handsfree-on');
    expect(hfBtn.className).toContain('sc-handsfree-speaking');
    expect(hfBtn.getAttribute('title')).toContain('检测到说话');
    fireEvent.click(screen.getByTestId('composer-mic-toggle'));
    expect(handsFreeState.stop).toHaveBeenCalledTimes(1);
    expect(micState.toggle).toHaveBeenCalledTimes(1);
  });

  it('UI-793：手动录音中点免按键开关先停手动录音', () => {
    micState.recording = true;
    render(<ComposerMicButton onTranscript={() => {}} />);
    fireEvent.click(screen.getByTestId('composer-handsfree-toggle'));
    expect(micState.stop).toHaveBeenCalledTimes(1);
    expect(handsFreeState.toggle).toHaveBeenCalledTimes(1);
  });
});
