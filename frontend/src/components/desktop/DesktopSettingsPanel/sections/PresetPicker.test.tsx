/**
 * HK-01 / item106 —— 设置页「从预设添加」组件契约（红→绿先行）。
 * 选模板 + 填 key → 确认回调产出正确 profile 入参；本地模板无需 key。
 */
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { PresetPicker, type PresetProfileSelection } from './PresetPicker';

afterEach(() => {
  cleanup();
});

describe('item106 PresetPicker 从预设添加', () => {
  it('选厂商模板 + 填 key → 确认回调携带 presetId / key / 默认模型', () => {
    const onConfirm = vi.fn<(selection: PresetProfileSelection) => void>();
    render(<PresetPicker onConfirm={onConfirm} />);

    fireEvent.change(screen.getByTestId('preset-select'), { target: { value: 'deepseek' } });
    expect(screen.getByTestId('preset-key-url').getAttribute('href')).toContain('platform.deepseek.com');
    expect(screen.getByTestId('preset-base-url').textContent).toContain('https://');

    fireEvent.change(screen.getByTestId('preset-api-key'), { target: { value: 'sk-test-placeholder' } });
    fireEvent.click(screen.getByTestId('preset-confirm'));

    expect(onConfirm).toHaveBeenCalledTimes(1);
    const selection = onConfirm.mock.calls[0][0];
    expect(selection.presetId).toBe('deepseek');
    expect(selection.apiKey).toBe('sk-test-placeholder');
    expect(selection.model).toBeTruthy();
    expect(Object.keys(selection).some((key) => /secret/i.test(key))).toBe(false);
  });

  it('本地模板（authType=none）不渲染 key 输入框，确认时 key 为空串', () => {
    const onConfirm = vi.fn<(selection: PresetProfileSelection) => void>();
    render(<PresetPicker onConfirm={onConfirm} />);

    fireEvent.change(screen.getByTestId('preset-select'), { target: { value: 'ollama-local' } });
    expect(screen.queryByTestId('preset-api-key')).toBeNull();
    expect(screen.getByTestId('preset-base-url').textContent).toContain('127.0.0.1');

    fireEvent.click(screen.getByTestId('preset-confirm'));
    expect(onConfirm.mock.calls[0][0].presetId).toBe('ollama-local');
    expect(onConfirm.mock.calls[0][0].apiKey).toBe('');
  });

  it('高级覆写（自定义模型 / Base URL / 上下文窗口）随选择回传', () => {
    const onConfirm = vi.fn<(selection: PresetProfileSelection) => void>();
    render(<PresetPicker onConfirm={onConfirm} />);

    fireEvent.change(screen.getByTestId('preset-select'), { target: { value: 'openai' } });
    fireEvent.change(screen.getByTestId('preset-api-key'), { target: { value: 'test-key' } });
    fireEvent.change(screen.getByTestId('preset-model-override'), { target: { value: 'my-model' } });
    fireEvent.change(screen.getByTestId('preset-base-url-override'), { target: { value: 'https://proxy.example.com/v1' } });
    fireEvent.change(screen.getByTestId('preset-context-window'), { target: { value: '200000' } });
    fireEvent.click(screen.getByTestId('preset-confirm'));

    const selection = onConfirm.mock.calls[0][0];
    expect(selection.model).toBe('my-model');
    expect(selection.baseUrl).toBe('https://proxy.example.com/v1');
    expect(selection.contextWindow).toBe(200000);
  });

  it('切换模板时高级覆写回到该模板默认值；取消仅触发 onCancel', () => {
    const onConfirm = vi.fn<(selection: PresetProfileSelection) => void>();
    const onCancel = vi.fn();
    render(<PresetPicker onConfirm={onConfirm} onCancel={onCancel} />);

    fireEvent.change(screen.getByTestId('preset-select'), { target: { value: 'deepseek' } });
    fireEvent.change(screen.getByTestId('preset-model-override'), { target: { value: 'temp' } });
    fireEvent.change(screen.getByTestId('preset-select'), { target: { value: 'anthropic' } });
    expect(screen.queryByDisplayValue('temp')).toBeNull();

    fireEvent.click(screen.getByTestId('preset-cancel'));
    expect(onCancel).toHaveBeenCalledTimes(1);
    expect(onConfirm).not.toHaveBeenCalled();
  });
});
