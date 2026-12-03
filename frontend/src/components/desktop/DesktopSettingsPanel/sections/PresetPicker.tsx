/**
 * item106 —— 设置页「从预设添加」入口。
 *
 * 选内置厂商模板 → 填 apiKey（本地模板免填）→ 确认，产出 PresetProfileSelection。
 * 模板信息（协议/baseUrl/key 管理页/内置模型）全部来自只读预设库，零硬编码 key。
 * 高级覆写默认展示模板值，用户改多少覆写多少；revision 随软件更新带入。
 */
import React, { useState } from 'react';
import {
  PROVIDER_PRESETS,
  findProviderPreset,
  type PresetProfileSelection,
} from '@/lib/model-provider-presets';

export type { PresetProfileSelection } from '@/lib/model-provider-presets';

export interface PresetPickerProps {
  onConfirm: (selection: PresetProfileSelection) => void;
  onCancel?: () => void;
}

export function PresetPicker({ onConfirm, onCancel }: PresetPickerProps): React.ReactElement {
  const [presetId, setPresetId] = useState(PROVIDER_PRESETS.presets[0].id);
  const preset = findProviderPreset(presetId) || PROVIDER_PRESETS.presets[0];
  const [apiKey, setApiKey] = useState('');
  const [modelOverride, setModelOverride] = useState(preset.defaultModel);
  const [baseUrlOverride, setBaseUrlOverride] = useState(preset.baseUrl);
  const [contextWindowText, setContextWindowText] = useState(String(preset.defaultContextWindow));

  const keyRequired = preset.authType !== 'none';
  const needsKey = keyRequired && !apiKey.trim();

  function changePreset(nextId: string) {
    const next = findProviderPreset(nextId);
    if (!next) return;
    setPresetId(nextId);
    setApiKey('');
    setModelOverride(next.defaultModel);
    setBaseUrlOverride(next.baseUrl);
    setContextWindowText(String(next.defaultContextWindow));
  }

  function confirm() {
    if (needsKey) return;
    const parsedWindow = Number(contextWindowText);
    onConfirm({
      presetId: preset.id,
      apiKey: keyRequired ? apiKey.trim() : '',
      model: modelOverride.trim() || preset.defaultModel,
      baseUrl: baseUrlOverride.trim() || preset.baseUrl,
      contextWindow: Number.isFinite(parsedWindow) && parsedWindow > 0
        ? Math.round(parsedWindow)
        : preset.defaultContextWindow,
    });
  }

  const authLabel = preset.authType === 'none'
    ? '本地运行 · 无需 Key'
    : preset.authType === 'coding-plan'
    ? '订阅制 Coding Plan Key'
    : 'API Key';

  return (
    <div className="petri-field" data-testid="preset-picker">
      <label className="petri-field__label" htmlFor="preset-select">选择厂商预设</label>
      <select
        id="preset-select"
        className="petri-input"
        data-testid="preset-select"
        value={presetId}
        onChange={(event) => changePreset(event.target.value)}
      >
        {PROVIDER_PRESETS.presets.map((item) => (
          <option key={item.id} value={item.id}>{item.name}</option>
        ))}
      </select>
      <p className="petri-field__hint">
        内置预设库 revision {PROVIDER_PRESETS.revision} · 随软件更新自动带入新模板，无需手动检查。
      </p>

      <div className="petri-preset-summary" data-testid="preset-summary">
        <span className="petri-preset-logo" data-testid="preset-logo" data-logo-key={preset.logoKey}>
          {preset.name.charAt(0)}
        </span>
        <span>{preset.name} · {authLabel}</span>
        {preset.keyManagementUrl && (
          <a
            data-testid="preset-key-url"
            href={preset.keyManagementUrl}
            target="_blank"
            rel="noreferrer"
          >
            获取 Key
          </a>
        )}
      </div>
      <p className="petri-field__hint">
        协议 <code>{preset.protocol}</code> · Base URL <code data-testid="preset-base-url">{preset.baseUrl}</code>
      </p>

      <fieldset className="petri-preset-models">
        <legend>内置模型（确认后可在渠道详情里改）</legend>
        {preset.models.map((model) => (
          <label key={model}>
            <input
              type="radio"
              name="preset-model"
              checked={modelOverride === model}
              onChange={() => setModelOverride(model)}
            />
            <span>{model}</span>
          </label>
        ))}
      </fieldset>

      {keyRequired && (
        <div className="petri-field">
          <label className="petri-field__label" htmlFor="preset-api-key">API Key</label>
          <input
            id="preset-api-key"
            className="petri-input"
            data-testid="preset-api-key"
            type="password"
            autoComplete="off"
            spellCheck={false}
            placeholder={`粘贴 ${preset.name} 的 Key（只存本机凭据库）`}
            value={apiKey}
            onChange={(event) => setApiKey(event.target.value)}
          />
        </div>
      )}

      <details className="petri-field" data-testid="preset-advanced">
        <summary>高级覆写（可留模板默认）</summary>
        <label className="petri-field__label" htmlFor="preset-model-override">默认模型</label>
        <input
          id="preset-model-override"
          className="petri-input"
          data-testid="preset-model-override"
          value={modelOverride}
          onChange={(event) => setModelOverride(event.target.value)}
        />
        <label className="petri-field__label" htmlFor="preset-base-url-override">Base URL</label>
        <input
          id="preset-base-url-override"
          className="petri-input"
          data-testid="preset-base-url-override"
          value={baseUrlOverride}
          onChange={(event) => setBaseUrlOverride(event.target.value)}
        />
        <label className="petri-field__label" htmlFor="preset-context-window">上下文窗口（tokens）</label>
        <input
          id="preset-context-window"
          className="petri-input"
          data-testid="preset-context-window"
          type="number"
          min={1}
          value={contextWindowText}
          onChange={(event) => setContextWindowText(event.target.value)}
        />
      </details>

      <div className="petri-endpoint-list-actions">
        <button
          type="button"
          className="petri-btn petri-btn--primary petri-btn--sm"
          data-testid="preset-confirm"
          disabled={needsKey}
          title={needsKey ? '请先填写 API Key' : undefined}
          onClick={confirm}
        >
          确认添加
        </button>
        {onCancel && (
          <button
            type="button"
            className="petri-btn petri-btn--ghost petri-btn--sm"
            data-testid="preset-cancel"
            onClick={onCancel}
          >
            取消
          </button>
        )}
      </div>
    </div>
  );
}
