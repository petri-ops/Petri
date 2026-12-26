import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useNavigate } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';

const toggleMock = vi.fn();
const stopMock = vi.fn();

vi.mock('@/components/copilot/SimpleChat/useHandsFreeVoice', () => ({
  useHandsFreeVoice: () => ({
    listening: false,
    speaking: false,
    busy: false,
    error: null,
    supported: true,
    toggle: toggleMock,
    stop: stopMock,
  }),
}));

import { GlobalVoiceProvider } from './GlobalVoiceContext';
import { GlobalVoiceButton } from './titlebar/GlobalVoiceButton';

afterEach(() => {
  cleanup();
  toggleMock.mockReset();
  stopMock.mockReset();
});

function NavControls() {
  const navigate = useNavigate();
  return (
    <div>
      <button type="button" onClick={() => void navigate('/')}>home</button>
      <button type="button" onClick={() => void navigate('/project/p1/chat')}>p1</button>
      <button type="button" onClick={() => void navigate('/settings')}>settings</button>
      <button type="button" onClick={() => void navigate('/project/p2/chat')}>p2</button>
    </div>
  );
}

describe('GlobalVoiceProvider（UI-810 顶栏常驻与跨路由不中断）', () => {
  it('在主页/项目/设置间切换均保持浮窗打开，进 /settings 保留上一项目上下文，回主页切全局视角', () => {
    render(
      <MemoryRouter initialEntries={['/project/p1/chat']}>
        <GlobalVoiceProvider>
          <GlobalVoiceButton />
          <NavControls />
          <Routes>
            <Route path="*" element={<div>view</div>} />
          </Routes>
        </GlobalVoiceProvider>
      </MemoryRouter>,
    );

    const btn = screen.getByTestId('global-voice-toggle');
    fireEvent.click(btn);
    expect(toggleMock).toHaveBeenCalledTimes(1);

    const panel = screen.getByTestId('voice-conversation-panel');
    expect(panel.getAttribute('data-placement')).toBe('global');

    // 展开面板以查看底部作用域文案（UI-813：默认完全访问，与主聊天 runtime-policy 同源）
    fireEvent.click(screen.getByTestId('voice-panel-collapse'));
    expect(screen.getByTestId('voice-panel-scope').textContent).toBe('当前项目 · 完全访问');

    // 跳设置页 → 面板不断、仍保留 p1 项目上下文
    fireEvent.click(screen.getByText('settings'));
    expect(screen.getByTestId('voice-conversation-panel')).toBeTruthy();
    expect(screen.getByTestId('voice-panel-scope').textContent).toBe('当前项目 · 完全访问');

    // 回到主页 → 面板不断、切为全局视角
    fireEvent.click(screen.getByText('home'));
    expect(screen.getByTestId('voice-conversation-panel')).toBeTruthy();
    expect(screen.getByTestId('voice-panel-scope').textContent).toBe('全局 · 完全访问');

    // 切项目 p2 → 面板不断、切回当前项目
    fireEvent.click(screen.getByText('p2'));
    expect(screen.getByTestId('voice-conversation-panel')).toBeTruthy();
    expect(screen.getByTestId('voice-panel-scope').textContent).toBe('当前项目 · 完全访问');
  });
});
