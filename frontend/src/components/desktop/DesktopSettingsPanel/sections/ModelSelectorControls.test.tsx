import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { ModelSelectorControls } from './ModelSelectorControls';
import type { ChatModelPreset } from '@/hooks/useAiSettings';

afterEach(cleanup);

// BLOCK-518 声明面退役：思考合并下拉（reasoning 能力位 × 默认思考档）已随声明位一并移除，
// 本组件只剩「选择器显示」一个契约；原 7 条下拉用例随退役面退场（档位控制面在 composer）。
const hidden: ChatModelPreset = {
  id: 'p1',
  label: 'DeepSeek',
  provider: 'anthropic',
  model: 'm1',
  visible: false,
};

describe('ModelSelectorControls（BLOCK-224 D2：选择器可见性）', () => {
  it('显示当前隐藏状态，勾选后写回 undefined（恢复默认可见）', () => {
    const onUpdate = vi.fn();
    render(<ModelSelectorControls profile={hidden} onUpdate={onUpdate} />);
    const checkbox = screen.getByLabelText<HTMLInputElement>('DeepSeek 在选择器中显示');
    expect(checkbox.checked).toBe(false);
    fireEvent.click(checkbox);
    expect(onUpdate).toHaveBeenCalledWith('p1', { visible: undefined });
  });

  it('未显式隐藏即默认可见；取消勾选写回 visible:false', () => {
    const onUpdate = vi.fn();
    const shown: ChatModelPreset = { id: 'p2', label: '自定义渠道', provider: 'openai-compatible', model: 'm2' };
    render(<ModelSelectorControls profile={shown} onUpdate={onUpdate} />);
    const checkbox = screen.getByLabelText<HTMLInputElement>('自定义渠道 在选择器中显示');
    expect(checkbox.checked).toBe(true);
    fireEvent.click(checkbox);
    expect(onUpdate).toHaveBeenCalledWith('p2', { visible: false });
  });

  it('思考能力/默认档下拉不随本组件回潮（BLOCK-518 声明面退役）', () => {
    const { container } = render(<ModelSelectorControls profile={hidden} onUpdate={() => {}} />);
    expect(container.querySelector('select')).toBeNull();
    expect(screen.queryByLabelText(/思考/)).toBeNull();
  });
});
