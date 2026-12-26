import React from 'react';
import { Icon } from '@/components/icons/Icon';
import type { ChatModelPreset } from '@/hooks/useAiSettings';
import {
  endpointBaseUrl,
  isChatSelectableProfile,
  modelProviderRequiresCredential,
  USER_MODEL_PROVIDER_OPTIONS,
  type UserModelProvider,
  validateUserModelProfile,
} from '@/lib/model-provider-options';
import { inferProviderPresetIdByBaseUrl, PROVIDER_PRESETS, resolveEndpointSupplierLabel } from '@/lib/model-provider-presets';
import { credentialId } from './model-types';
import { EndpointRowDetail } from './EndpointRowDetail';
import styles from './EndpointCards.module.css';

interface ConnectionResult {
  ok: boolean;
  message?: string;
}

interface EndpointCardProps {
  profile: ChatModelPreset;
  configured: boolean;
  discoveredModels: string[];
  discovering: boolean;
  profileError?: string;
  connectionResult?: ConnectionResult;
  credentialInput: string;
  credentialVisible: boolean;
  credentialCopied: boolean;
  expanded: boolean;
  onToggleExpand: () => void;
  onProviderChange: (provider: UserModelProvider) => void;
  onApplyPreset: (presetId: string) => void;
  onBaseUrlChange: (url: string | undefined) => void;
  onCredentialChange: (value: string) => void;
  onRevealCredential: () => void;
  onCopyCredential: () => void;
  onDefaultModelChange: (model: string) => void;
  onTest: () => void;
  onDelete: () => void;
  onUpdateProfile: (id: string, patch: Partial<ChatModelPreset>) => void;
}

function monogramOf(title: string): string {
  const clean = title.trim();
  if (!clean) return 'AI';
  const ascii = clean.match(/^[A-Za-z0-9]+/);
  if (ascii) return ascii[0].slice(0, 2).toUpperCase();
  return clean.slice(0, 1);
}

export function EndpointCard({
  profile,
  configured,
  discoveredModels,
  discovering,
  profileError,
  connectionResult,
  credentialInput,
  credentialVisible,
  credentialCopied,
  expanded,
  onToggleExpand,
  onProviderChange,
  onApplyPreset,
  onBaseUrlChange,
  onCredentialChange,
  onRevealCredential,
  onCopyCredential,
  onDefaultModelChange,
  onTest,
  onDelete,
  onUpdateProfile,
}: EndpointCardProps): React.ReactElement {
  const id = credentialId(profile);
  const configuredDefault = profile.defaultModel || profile.model;
  const modelOptions = configuredDefault && !discoveredModels.includes(configuredDefault)
    ? [configuredDefault, ...discoveredModels]
    : discoveredModels;
  const supplierLabel = resolveEndpointSupplierLabel(profile) || '自定义渠道';
  const protocolLabel = USER_MODEL_PROVIDER_OPTIONS.find((opt) => opt.value === profile.provider)?.label || profile.provider;
  const chatReady =
    isChatSelectableProfile(profile) &&
    validateUserModelProfile(profile) === null &&
    connectionResult?.ok === true;
  const statusLabel = discovering
    ? '测试中'
    : profileError
      ? '需补全'
      : connectionResult?.ok
        ? '已连接'
        : connectionResult
          ? '连接失败'
          : '未测试';
  const statusTitle = profileError
    || connectionResult?.message
    || (chatReady ? '连接正常，可在聊天窗口选择' : '测试接口并获取模型列表');
  const testDisabled =
    discovering ||
    !endpointBaseUrl(profile).trim() ||
    (modelProviderRequiresCredential(profile.provider) && !configured && !credentialInput);

  return (
    <article className={styles.card} role="group" aria-label={`${profile.label || '自定义'} 模型渠道`} data-testid={`endpoint-card-${profile.id}`}>
      <header className={styles.header}>
        <div className={styles.identity}>
          <span className={styles.monogram} aria-hidden="true">{monogramOf(supplierLabel)}</span>
          <div className={styles.titleGroup}>
            <span className={styles.supplierTitle}>{supplierLabel}</span>
            <span className={styles.protocolTag}>{protocolLabel}</span>
            <span
              className={`${styles.statusPill}${connectionResult?.ok ? ` ${styles.statusOk}` : connectionResult || profileError ? ` ${styles.statusErr}` : ''}`}
              title={statusTitle}
            >
              {connectionResult?.ok && <Icon name="check" size={11} />}
              {statusLabel}
            </span>
          </div>
        </div>
        <div className={styles.actions}>
          <button
            type="button"
            className={styles.cardAction}
            onClick={onTest}
            disabled={testDisabled}
            title={statusTitle}
          >
            {discovering ? '测试中…' : connectionResult?.ok ? '重新测试' : '测试连接'}
          </button>
          <button
            type="button"
            className={styles.iconAction}
            onClick={onToggleExpand}
            aria-expanded={expanded}
            aria-label={`${profile.label || '自定义渠道'} 能力与选择器详情`}
            title="展开/收起渠道名称、向量能力与思考探测"
          >
            <Icon name={expanded ? 'chevron-down' : 'chevron-right'} size={15} />
          </button>
          <button
            type="button"
            className={`${styles.iconAction} ${styles.dangerAction}`}
            onClick={onDelete}
            aria-label={`删除 ${profile.label || '该渠道'}`}
            title="删除渠道"
          >
            <Icon name="trash" size={14} />
          </button>
        </div>
      </header>

      <div className={styles.fieldsGrid}>
        <label className={styles.fieldCell}>
          <span className={styles.fieldLabel}>供应商</span>
          <select
            className="petri-select"
            data-testid={`supplier-select-${profile.id}`}
            value={profile.presetId || inferProviderPresetIdByBaseUrl(endpointBaseUrl(profile)) || '__custom__'}
            onChange={(event) => {
              const next = event.target.value;
              if (next === '__custom__') return;
              onApplyPreset(next);
            }}
            aria-label="供应商"
            title="选厂商自动填充协议/Base URL/模型，之后仍可逐项修改"
          >
            <option value="__custom__">自定义</option>
            {PROVIDER_PRESETS.presets.map((preset) => (
              <option key={preset.id} value={preset.id}>{preset.name}</option>
            ))}
          </select>
        </label>

        <label className={styles.fieldCell}>
          <span className={styles.fieldLabel}>协议</span>
          <select
            className="petri-select"
            value={profile.provider}
            onChange={(event) => onProviderChange(event.target.value as UserModelProvider)}
            aria-label={`${profile.label || '自定义渠道'} 接口协议`}
          >
            {USER_MODEL_PROVIDER_OPTIONS.map((option) => (
              <option key={option.value} value={option.value}>{option.label}</option>
            ))}
          </select>
        </label>

        <label className={`${styles.fieldCell} ${styles.fieldFull}`}>
          <span className={styles.fieldLabel}>Base URL</span>
          <input
            type="text"
            className={`petri-input ${styles.monoInput}`}
            value={endpointBaseUrl(profile)}
            onChange={(e) => onBaseUrlChange(e.target.value || undefined)}
            placeholder="https://api.example.com/v1"
            aria-label="Base URL"
            title={endpointBaseUrl(profile)}
          />
        </label>

        <label className={styles.fieldCell}>
          <span className={styles.fieldLabel}>默认模型</span>
          <select
            className="petri-select"
            value={configuredDefault}
            onChange={(e) => onDefaultModelChange(e.target.value)}
            disabled={discovering || modelOptions.length === 0}
            aria-label="默认模型"
            title={configuredDefault || '测试连接后选择模型'}
          >
            {modelOptions.length === 0 && (
              <option value="">{discovering ? '获取中…' : '先测试连接'}</option>
            )}
            {modelOptions.map((model) => <option key={model} value={model}>{model}</option>)}
          </select>
        </label>

        <div className={styles.fieldCell}>
          <span className={styles.fieldLabel}>API Key</span>
          <div className={styles.keyWrap}>
            <input
              type={credentialVisible ? 'text' : 'password'}
              className={`petri-input ${styles.monoInput}`}
              value={credentialInput}
              onChange={(e) => onCredentialChange(e.target.value)}
              placeholder={configured ? '已配置，输入新 Key 可覆盖' : '填入 API Key'}
              aria-label={configured ? 'API Key 已配置，输入新 Key 可覆盖' : 'API Key'}
              data-credential-id={id}
            />
            <div className={styles.keyTools}>
              <button
                type="button"
                className={styles.keyTool}
                onClick={onRevealCredential}
                aria-label="显示 API Key"
                title="显示 API Key"
              >
                <Icon name={credentialVisible ? 'eye-off' : 'eye'} size={13} />
              </button>
              <button
                type="button"
                className={styles.keyTool}
                onClick={onCopyCredential}
                aria-label="复制 API Key"
                title="复制 API Key"
              >
                {credentialCopied ? <Icon name="check" size={13} /> : <Icon name="copy" size={13} />}
              </button>
            </div>
          </div>
        </div>
      </div>

      {profileError && <p className={styles.errorHint} role="alert">{profileError}</p>}

      {expanded && (
        <div className={styles.detailDrawer}>
          <EndpointRowDetail
            profile={profile}
            models={discoveredModels}
            onUpdate={onUpdateProfile}
          />
        </div>
      )}
    </article>
  );
}
