/**
 * DesktopSettingsPanel — 设置浮动面板（从左下角 dock 弹出）
 *
 * 内容与原 DesktopSettingsModal 相同，但渲染为浮动面板而非全屏遮罩模态。
 */
import React, { useState } from 'react';
import { Icon } from '@/components/icons/Icon';
import { SettingsNav } from './DesktopSettingsPanel/SettingsNav';
// BLOCK-424 — 信息架构拆分：外观 / 通知与桌面 / 联网与代理 各自独立分区
import { AppearanceSection } from './DesktopSettingsPanel/sections/AppearanceSection';
import { AboutSection } from './DesktopSettingsPanel/sections/AboutSection';
import { RuntimeEvolutionPanel } from './DesktopSettingsPanel/sections/RuntimeEvolutionPanel';
import { DesktopSection } from './DesktopSettingsPanel/sections/DesktopSection';
import { NetworkSection } from './DesktopSettingsPanel/sections/NetworkSection';
import { ExternalImportPanel } from '@/components/settings/ExternalImportPanel'; // BLOCK-264（C-35）
// BLOCK-455 D6 — 能力位/选择器控件移入行详情（主表 8 列）
import { EndpointRowDetail } from './DesktopSettingsPanel/EndpointRowDetail';
// item107 — 供应商下拉集成预设（预设库提供下拉选项，不要再开独立面板）
import { PROVIDER_PRESETS } from '@/lib/model-provider-presets';
import { resolveModelCapabilities } from '@/lib/model-capabilities';
// BLOCK-247（Q2b）— 联网检索与抓取的授权面（默认关；即时生效）
import { RuntimePolicyPanel } from './DesktopSettingsPanel/sections/RuntimePolicyPanel';
import { MaintenanceSection } from './DesktopSettingsPanel/MaintenanceSection';
import { UsageSection } from './DesktopSettingsPanel/UsageSection';
import { useSettingsTransferState } from './DesktopSettingsPanel/useSettingsTransferState';
import { SettingsToolbar } from './DesktopSettingsPanel/SettingsToolbar';
import {
  endpointBaseUrl,
  isChatSelectableProfile,
  modelProviderRequiresCredential,
  USER_MODEL_PROVIDER_OPTIONS,
  type UserModelProvider,
  validateUserModelProfile,
} from '@/lib/model-provider-options';
import prefStyles from '@/components/copilot/SimpleChat/ModelPreferenceControls.module.css';
import { getBridge } from '@/lib/desktopBridge';
// UI-704 — models「能力渠道」折叠块（BLOCK-454 渠道槽位：检索后端/OCR 渠道）
import { ChannelPreferencePanel } from './DesktopSettingsPanel/sections/ChannelPreferencePanel';
import { ExperimentalFeaturesSection } from '@/components/settings/ExperimentalFeaturesSection';
// UI-393 — 返回按钮样式单一真源（与 Skills/知识空间页头同款 backBtn）
import backStyles from '@/pages/global-page.module.css';
// ── BLOCK-9.2 PHASE 1: types + helpers + section subcomponents ──
import { Props, SettingsSection, SETTINGS_SECTIONS, normalizeInitialSection } from './DesktopSettingsPanel/types';
// BLOCK-92 Wave B-4 — API Endpoint 编辑器状态簇外迁（渠道/角色/凭据/连通性/导入导出）。
import { useEndpointProfilesEditor } from './DesktopSettingsPanel/useEndpointProfilesEditor';
// BLOCK-163 W3 P9（MDL-4）— 按模型成本/用量面板（usage-mine models 聚合）
// BLOCK-163 W3 P10（KNW-5）— 记忆治理面板（facts 单条遗忘+摘要清除）
import { MemoryPanel } from './DesktopSettingsPanel/sections/MemoryPanel';
// UI-704 加映四 — 治理审计两块面板的纯呈现页签
import { AuditTabs } from './DesktopSettingsPanel/sections/AuditTabs';
// UI-704 加映五 — 诊断面板归位维护页折叠块
import { DiagnosticsFold } from './DesktopSettingsPanel/sections/DiagnosticsFold';
// BLOCK-160 W2 P2（ORC-1）— Agent 用户规则面板（rules.json CRUD 读面）
import { AgentRulesPanel } from './DesktopSettingsPanel/sections/AgentRulesPanel';
import { ToolApprovalPanel } from './DesktopSettingsPanel/sections/ToolApprovalPanel';
import { DecisionConfigPanel } from './DesktopSettingsPanel/sections/DecisionConfigPanel';
import { KeymapPanel } from './DesktopSettingsPanel/sections/KeymapPanel';
import { ReasoningDefaultsPanel } from './DesktopSettingsPanel/sections/ReasoningDefaultsPanel';
import { GuardAckHistoryPanel } from '@/components/copilot/SimpleChat/GuardAckCard';
import { DataManagement } from './DesktopSettingsPanel/sections/DataManagement';
import { RemoteTargets } from './DesktopSettingsPanel/sections/RemoteTargets';
import { TrashManagement } from './DesktopSettingsPanel/sections/TrashManagement';
import { HarnessEnvironment } from './DesktopSettingsPanel/sections/HarnessEnvironment';
// UI-366 — 原全局「后端」页诊断面板并入「运行时与诊断」分区
import { useBackendStatus } from '@/components/backend/BackendStatusProvider';
import { TerminalPanel } from '@/pages/project-workspace';
import { credentialId } from './DesktopSettingsPanel/model-types';
export function DesktopSettingsPanel({ onClose, initialSection, initialDiagnosticsOpen = false }: Props): React.ReactElement {
  // BLOCK-171 CP-3 — 深链初始节（?section= 经设置页透传）。
  // UI-704 — 深链归一：general（配置迁移并入 maintenance）→ maintenance；非法值落默认。
  const [activeSection, setActiveSection] = useState<SettingsSection>(
    normalizeInitialSection(initialSection) ?? 'appearance',
  );
  const activeSectionMeta = SETTINGS_SECTIONS.find((item) => item.id === activeSection) || SETTINGS_SECTIONS[0];
  // 试用反馈⑪（owner msg_e5dee7523be8）：左右分区可拖拽调宽（200-480px，不持久化——简单优先）
  const [sidebarWidth, setSidebarWidth] = useState(264);
  const resizeSidebar = React.useCallback((event: React.PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
  }, []);
  const resizeSidebarMove = React.useCallback((event: React.PointerEvent<HTMLDivElement>) => {
    if (!event.currentTarget.hasPointerCapture(event.pointerId)) return;
    setSidebarWidth(Math.max(200, Math.min(480, event.clientX)));
  }, []);
  // BLOCK-201 W2 — 搜索/分区过滤/按区重置（状态机外置：面板已贴 code-size 预算，见钩子注释）
  const {
    query: settingsQuery,
    setQuery: setSettingsQuery,
    visibleSectionIds,
    resetFamilies,
    resetBusy,
    notice: settingsNotice,
    settingsVersion,
    bumpVersion,
    resetActiveSection,
  } = useSettingsTransferState({ activeSection, activeLabel: activeSectionMeta.label });
  const backendStatus = useBackendStatus();
  // BLOCK-455 D6 — 渠道行详情展开态（能力位/选择器控件在详情里）
  const [expandedEndpoints, setExpandedEndpoints] = useState<Record<string, boolean>>({});
  // BLOCK-92 Wave B-4 — API Endpoint 编辑器状态簇外迁
  // （./useEndpointProfilesEditor.ts：渠道/角色绑定/凭据/连通性/导入导出，纯搬运零行为变化）。
  const {
    settings,
    setSettings,
    loadingModels,
    availableModels,
    testResult,
    saving,
    saved,
    modelProfiles,
    roleBindings,
    fallbackEnabled,
    setFallbackEnabled,
    fallbackBindings,
    setFallbackBindings,
    credentialInputs,
    setCredentialInputs,
    credentialStatus,
    visibleCredentialIds,
    copiedCredentialId,
    profileErrors,
    credentialBackend,
    endpointTransferMessage,
    endpointImportRef,
    userModelProfiles,
    telemetryEnabled,
    setTelemetryEnabled,
    handleSave,
    discoverModels,
    clearProfileRuntimeState,
    updateProfile,
    updateProfileBaseUrl,
    updateProfileProvider,
    addProfile,
    applyPresetToProfile,
    removeProfile,
    revealCredential,
    copyCredential,
    exportEndpoints,
    importEndpoints,
  } = useEndpointProfilesEditor();

  // M2-3：遥测开关即时保存（无需点"保存"按钮，切了立即生效）
  async function handleToggleTelemetry(next: boolean) {
    setTelemetryEnabled(next);
    // BLOCK-87 L4-2 收尾：走 getBridge（投影下切 HTTP 桥，桌面同 IPC 面）。
    const settingsBridge = getBridge('aiSettings');
    if (!settingsBridge) return;
    try {
      await settingsBridge.save({
        ...settings,
        telemetry_enabled: next,
      });
      // 同步本地 settings 缓存
      setSettings((prev) => ({ ...prev, telemetry_enabled: next }));
    } catch {
      // 保存失败回滚 UI 状态
      setTelemetryEnabled(!next);
    }
  }

  const showAiSave = activeSection === 'models';

  const agentPrimaryProfileId = roleBindings.agent || roleBindings.chat;
  const agentFallbackProfileIds = fallbackBindings.agent || [];
  const agentFallbackCandidates = modelProfiles.filter((profile) => {
    if (profile.id === agentPrimaryProfileId) return false;
    // BLOCK-455 — 按实际请求模型（profile.model）的解析能力判定；未声明 legacy 保持旧宽松语义。
    const model = profile.model || '';
    const declared = Array.isArray(profile.capabilities)
      || Array.isArray(profile.modelCapabilities?.[model]);
    const caps = declared ? resolveModelCapabilities(profile, model) : ['chat', 'streaming', 'tools'];
    return caps.includes('chat') && caps.includes('tools');
  });

  return (
    <div className="petri-desktop-panel" role="dialog" aria-label="设置">
      <div className="petri-desktop-panel__header">
        {/* UI-393 — × 关闭按钮退役，左侧「← 返回」对齐 Skills/知识空间页头形态
            （backBtn 样式单一真源=global-page.module.css，onClose 语义即离开设置） */}
        <button
          type="button"
          className={backStyles.backBtn}
          onClick={onClose}
          aria-label="返回"
          title="返回"
        >
          <Icon name="arrow-left" size={16} />
          <span>返回</span>
        </button>
        <span className="petri-desktop-panel__icon">
          <Icon name="settings" size={18} />
        </span>
        <div className="petri-desktop-panel__titles">
          <h2 className="petri-desktop-panel__title petri-settings-seal">设置</h2>
          <p className="petri-desktop-panel__subtitle">{activeSectionMeta.description}</p>
        </div>
      </div>

      <div className="petri-settings-layout">
        <div className="petri-settings-sidebar" style={{ flexBasis: sidebarWidth, width: sidebarWidth }}>
          <SettingsToolbar
            query={settingsQuery}
            onQueryChange={setSettingsQuery}
            resultCount={visibleSectionIds.size}
            totalCount={SETTINGS_SECTIONS.length}
            resetLabel={resetFamilies.length > 0 ? `恢复「${activeSectionMeta.label}」默认` : undefined}
            onReset={resetFamilies.length > 0 ? () => void resetActiveSection() : undefined}
            busy={resetBusy}
          />
          {settingsNotice && (<p className="petri-field__hint" data-testid="settings-reset-notice" role="status">{settingsNotice}</p>)}
          <SettingsNav
            visibleSectionIds={visibleSectionIds}
            activeSection={activeSection}
            onSelect={setActiveSection}
          />
        </div>
        <div
          className="settings-resize-handle"
          data-testid="settings-resize-handle"
          role="separator"
          aria-orientation="vertical"
          aria-label="调整设置导航区宽度"
          title="拖拽调整导航区宽度"
          onPointerDown={resizeSidebar}
          onPointerMove={resizeSidebarMove}
        />
        <div className="petri-desktop-panel__body petri-settings-content">
        {activeSection === 'appearance' && <AppearanceSection />}
        {activeSection === 'desktop' && <DesktopSection />}
        {activeSection === 'speech' && <ChannelPreferencePanel />}

        {activeSection === 'models' && (
          <section className="petri-settings-section petri-settings-section--models">
            <div className="petri-settings-section__heading">
              <h3>API Endpoint</h3>
              <p
                title="Key 默认隐藏，可点击眼睛显示或复制；导出前会确认是否把 Key 写入文件，请仅保存到安全位置。"
              >
                配置渠道的协议、供应商、Base URL、Key 和默认模型；能力按模型声明——展开行详情编辑，
                测试连通性发现模型时按名称自动预填（可纠正）。Key 保存在
                {credentialBackend === 'keychain' ? ' macOS Keychain' : ' 本地凭据存储'}，默认隐藏。
              </p>
            </div>
            {/* 试用反馈②（owner msg_5526ae23113c）：识图角色选择器退役（BLOCK-518 vision 门已撤），
                向量模型配置迁至 /knowledge 知识空间设置区；设置页只留通用渠道/模型能力管理。 */}
            <div className="petri-model-list">
              {userModelProfiles.length > 0 && (
                <div className="petri-endpoint-list-header" aria-hidden="true">
                  <span />
                  <span>协议</span>
                  <span>供应商</span>
                  <span>Base URL</span>
                  <span>Key</span>
                  <span>默认模型</span>
                  <span>连通性</span>
                  <span />
                </div>
              )}
              {userModelProfiles.map((profile) => {
                const id = credentialId(profile);
                const configured = !!credentialStatus[id];
                const discoveredModels = availableModels[profile.id] || [];
                const configuredDefault = profile.defaultModel || profile.model;
                const modelOptions = configuredDefault && !discoveredModels.includes(configuredDefault)
                  ? [configuredDefault, ...discoveredModels]
                  : discoveredModels;
                const discovering = loadingModels[profile.id] === true;
                const profileError = profileErrors[profile.id];
                const connectionResult = testResult[profile.id];
                const chatReady =
                  isChatSelectableProfile(profile) &&
                  validateUserModelProfile(profile) === null &&
                  connectionResult?.ok === true;
                const connectionLabel = discovering
                  ? '测试中'
                  : profileError
                    ? '需补全'
                    : connectionResult?.ok
                      ? '已连接'
                      : connectionResult
                        ? '重试'
                        : '测试';
                const connectionTitle = profileError
                  || connectionResult?.message
                  || (chatReady ? '连接正常，可在聊天窗口选择' : '测试接口并获取模型列表');
                return (
                <div key={profile.id} className="petri-model-preset petri-endpoint-card">
                  <div className="petri-endpoint-card__grid" role="group" aria-label={`${profile.label || '自定义'} 模型渠道`}>
                    <span className="petri-endpoint-field-label" aria-hidden="true">详情</span>
                    <button
                      type="button"
                      className="petri-endpoint-card__expand"
                      onClick={() => setExpandedEndpoints((current) => ({ ...current, [profile.id]: !current[profile.id] }))}
                      aria-expanded={!!expandedEndpoints[profile.id]}
                      aria-label={`${profile.label || '自定义渠道'} 能力与选择器详情`}
                      title="展开/收起：模型能力声明（视觉/思考/向量）、选择器显示与默认思考档"
                    >
                      <Icon name={expandedEndpoints[profile.id] ? 'chevron-down' : 'chevron-right'} size={14} />
                    </button>
                    <span className="petri-endpoint-field-label" aria-hidden="true">协议</span>
                    <select
                      className="petri-select"
                      value={profile.provider}
                      onChange={(event) => updateProfileProvider(
                        profile,
                        event.target.value as UserModelProvider
                      )}
                      aria-label={`${profile.label || '自定义渠道'} 接口协议`}
                    >
                      {USER_MODEL_PROVIDER_OPTIONS.map((option) => (
                        <option key={option.value} value={option.value}>{option.label}</option>
                      ))}
                    </select>
                    <span className="petri-endpoint-field-label" aria-hidden="true">供应商</span>
                    <select
                      className="petri-select"
                      data-testid={`supplier-select-${profile.id}`}
                      value={profile.presetId || '__custom__'}
                      onChange={(event) => {
                        const next = event.target.value;
                        if (next === '__custom__') return; // 自定义：保留当前字段，行内逐项改
                        applyPresetToProfile(profile.id, next);
                      }}
                      aria-label="供应商"
                      title="选厂商自动填充协议/Base URL/模型，之后仍可逐项修改"
                    >
                      <option value="__custom__">自定义</option>
                      {PROVIDER_PRESETS.presets.map((preset) => (
                        <option key={preset.id} value={preset.id}>{preset.name}</option>
                      ))}
                    </select>
                    <span className="petri-endpoint-field-label" aria-hidden="true">Base URL</span>
                    <input
                      className="petri-input"
                      value={endpointBaseUrl(profile)}
                      onChange={(e) => {
                        updateProfileBaseUrl(profile, e.target.value || undefined);
                      }}
                      placeholder="Base URL"
                      aria-label="Base URL"
                      title={endpointBaseUrl(profile)}
                    />
                    <span className="petri-endpoint-field-label" aria-hidden="true">Key</span>
                    <div className="petri-endpoint-key-field">
                      <input
                        type={visibleCredentialIds[id] ? 'text' : 'password'}
                        className="petri-input"
                        value={credentialInputs[id] || ''}
                        onChange={(e) => {
                          setCredentialInputs((current) => ({ ...current, [id]: e.target.value }));
                          clearProfileRuntimeState(profile.id);
                        }}
                        placeholder={configured ? 'Key 已配置' : 'API Key'}
                        aria-label={configured ? 'API Key 已配置，输入新 Key 可覆盖' : 'API Key'}
                      />
                      <button
                        type="button"
                        className="petri-endpoint-key-action"
                        onClick={() => void revealCredential(id)}
                        aria-label="显示 API Key"
                        title="显示 API Key"
                      >
                        <Icon name={visibleCredentialIds[id] ? 'eye-off' : 'eye'} size={13} />
                      </button>
                      <button
                        type="button"
                        className="petri-endpoint-key-action"
                        onClick={() => void copyCredential(id)}
                        aria-label="复制 API Key"
                        title="复制 API Key"
                      >
                        {copiedCredentialId === id ? <Icon name="check" size={13} /> : <Icon name="copy" size={13} />}
                      </button>
                    </div>
                    <span className="petri-endpoint-field-label" aria-hidden="true">默认模型</span>
                    <select
                      className="petri-select"
                      value={configuredDefault}
                      onChange={(e) => updateProfile(profile.id, { defaultModel: e.target.value, model: e.target.value })}
                      disabled={discovering || modelOptions.length === 0}
                      aria-label="默认模型"
                      title={configuredDefault || '测试连接后选择模型'}
                    >
                      {modelOptions.length === 0 && (
                        <option value="">{discovering ? '获取中…' : '先测试'}</option>
                      )}
                      {modelOptions.map((model) => <option key={model} value={model}>{model}</option>)}
                    </select>
                    <span className="petri-endpoint-field-label" aria-hidden="true">连通性</span>
                    <button
                      type="button"
                      className={`petri-btn petri-btn--ghost petri-btn--sm petri-endpoint-card__test${connectionResult?.ok ? ' is-ok' : connectionResult || profileError ? ' is-error' : ''}`}
                      onClick={() => void discoverModels(profile, credentialInputs[id] || '')}
                      disabled={
                        discovering ||
                        !endpointBaseUrl(profile).trim() ||
                        (modelProviderRequiresCredential(profile.provider) && !configured && !credentialInputs[id])
                      }
                      title={connectionTitle}
                    >
                      {connectionResult?.ok && <Icon name="check" size={12} />}
                      {connectionLabel}
                    </button>
                    <span className="petri-endpoint-field-label" aria-hidden="true">删除</span>
                    <button
                      type="button"
                      className="petri-endpoint-card__delete"
                      onClick={() => {
                        const label = profile.label?.trim() || '该渠道';
                        if (!window.confirm(`删除「${label}」？已保存的 URL、Key 与默认模型都会从面板移除，回收站不可恢复。`)) return;
                        removeProfile(profile.id);
                      }}
                      aria-label={`删除 ${profile.label || '该渠道'}`}
                      title="删除渠道"
                    >
                      <Icon name="trash" size={14} />
                    </button>
                  </div>
                  {expandedEndpoints[profile.id] && (
                    <EndpointRowDetail
                      profile={profile}
                      models={discoveredModels}
                      onUpdate={updateProfile}
                    />
                  )}
                </div>
              );
              })}
              {userModelProfiles.length === 0 && <p className="petri-field__hint">尚未配置模型。请添加 API 渠道并填写连接信息。</p>}
            </div>
            <div className="petri-model-fallback" aria-label="Agent 模型自动容错">
              <label className="petri-model-fallback__toggle">
                <input
                  type="checkbox"
                  checked={fallbackEnabled}
                  onChange={(event) => setFallbackEnabled(event.target.checked)}
                />
                <span>
                  <strong>Agent 自动容错</strong>
                  <small>主模型遇到限流、服务异常或最终整理协议失败时，按顺序尝试已选备用模型。</small>
                </span>
              </label>
              <div className="petri-model-fallback__choices" aria-label="Agent 备用模型">
                {agentFallbackCandidates.map((profile) => {
                  const selected = agentFallbackProfileIds.includes(profile.id);
                  return (
                    <label key={profile.id} className={selected ? 'is-selected' : ''}>
                      <input
                        type="checkbox"
                        checked={selected}
                        onChange={(event) => setFallbackBindings((current) => {
                          const existing = current.agent || [];
                          const nextAgent = event.target.checked
                            ? [...existing.filter((id) => id !== profile.id), profile.id]
                            : existing.filter((id) => id !== profile.id);
                          return { ...current, agent: nextAgent };
                        })}
                      />
                      <span>{profile.label || profile.model}</span>
                    </label>
                  );
                })}
                {agentFallbackCandidates.length === 0 && (
                  <span className="petri-field__hint">还没有其他支持工具调用的模型渠道。</span>
                )}
              </div>
            </div>
            <div className="petri-endpoint-list-actions">
              <button type="button" className="petri-btn petri-btn--ghost petri-btn--sm" onClick={addProfile}>
                添加 API 渠道
              </button>
              {userModelProfiles.length > 0 && (
                <div className="petri-endpoint-transfer-actions">
                  <button type="button" className="petri-btn petri-btn--ghost petri-btn--sm" onClick={() => void exportEndpoints('json')}>
                    导出 JSON
                  </button>
                  <button type="button" className="petri-btn petri-btn--ghost petri-btn--sm" onClick={() => void exportEndpoints('csv')}>
                    导出 CSV
                  </button>
                  <button type="button" className="petri-btn petri-btn--ghost petri-btn--sm" onClick={() => endpointImportRef.current?.click()}>
                    导入配置
                  </button>
                  <input
                    ref={endpointImportRef}
                    type="file"
                    accept=".json,.csv,application/json,text/csv"
                    style={{ display: 'none' }}
                    onChange={(event) => {
                      const file = event.target.files?.[0];
                      if (file) void importEndpoints(file);
                    }}
                  />
                  {endpointTransferMessage && <span className="petri-field__hint">{endpointTransferMessage}</span>}
                </div>
              )}
            </div>

          </section>
        )}

        {activeSection === 'compute' && (
          <section className="petri-settings-section">
            <div className="petri-settings-section__heading">
              <h3>网络与计算</h3>
              <p>联网代理/证书/检索与执行目标：本机、SSH 或联邦节点（原「联网与代理」并入本区）。数据目录、运行时与回收站已归位到「数据与维护」。</p>
            </div>
        {/* UI-355 — 「计算执行」遗留卡移除（PETRI_COMPUTE_MODE 零读者，BLOCK-30 解耦后即死面）；
            远程执行目标（SSH）为 BLOCK-57/67 活功能，保留 */}

        <RemoteTargets />

        <hr className="petri-section-divider" />
        <div className="petri-settings-section__heading">
          <h3>联网与代理</h3>
          <p>代理、证书与检索（原「联网与代理」分区并入网络与计算）。</p>
        </div>
        <NetworkSection />

          </section>
        )}

        {activeSection === 'usage' && <UsageSection versionKey={settingsVersion} />}

        {/* BLOCK-160 W2 P2（ORC-1）— Agent 用户规则节；BLOCK-244 逐工具审批策略（allow/ask/deny） */}
        {activeSection === 'decisions' && (
          <section className="petri-settings-section">
            <AgentRulesPanel />
            <ToolApprovalPanel />
          </section>
        )}

        {/* BLOCK-116 P4 — 决策原语配置节（与观测节相邻：配置+观测同位） */}
        {activeSection === 'decisions' && (
          <section className="petri-settings-section">
            <div className="petri-settings-section__heading">
              <h3>决策原语</h3>
              <p>各智能决策接点的启用与阈值（校准默认预填，可调整并自动保存；每次调用记录实际生效阈值）。</p>
            </div>
            <DecisionConfigPanel key={`decision-config-${settingsVersion}`} />
            {/* BLOCK-202 W3 — 全局审批默认档位 + 并发/深度 + 工具曝光黑名单 */}
            <RuntimePolicyPanel key={`runtime-policy-${settingsVersion}`} />
          </section>
        )}

        {/* UI-708 — 审批记录 + 记忆治理折叠为审计区（功能零删，默认不占主屏） */}
        {activeSection === 'decisions' && (
          <section className="petri-settings-section">
            <details className="petri-settings-advanced-details" data-testid="governance-audit-fold">
              <summary>治理审计：审批记录 / 记忆变更（按需展开）</summary>
              <AuditTabs tabs={[
                { id: 'ack', label: '审批记录', content: <GuardAckHistoryPanel /> },
                { id: 'memory', label: '记忆变更', content: <MemoryPanel /> },
              ]} />
            </details>
          </section>
        )}

        {activeSection === 'desktop' && (
          <section className="petri-settings-section">
            <div className="petri-settings-section__heading">
              <h3>快捷键</h3>
              <p>命令键位与冲突（原「快捷键」分区并入通知与桌面）。</p>
            </div>
            <KeymapPanel key={`keymap-${settingsVersion}`} />
          </section>
        )}
        {activeSection === 'models' && (
          <section className="petri-settings-section">
            <div className="petri-settings-section__heading">
              <h3>推理档位</h3>
              <p>思考档位与协议映射（原「推理档位」分区并入模型接口）。</p>
            </div>
            <ReasoningDefaultsPanel key={`reasoning-${settingsVersion}`} />
          </section>
        )}

        {activeSection === 'about' && <AboutSection />}
        {activeSection === 'about' && <RuntimeEvolutionPanel />}

        {activeSection === 'maintenance' && (
          <>
            <MaintenanceSection
              telemetryEnabled={telemetryEnabled}
              onToggleTelemetry={(next) => void handleToggleTelemetry(next)}
              onConfigChanged={bumpVersion}
            />
            {/* UI-708 — 数据目录 / 运行环境 / 回收站从「远程与计算」归位到这里（功能零删） */}
            <section className="petri-settings-section">
              <div className="petri-settings-section__heading">
                <h3>本地数据与回收站</h3>
                <p>查看数据占用与已安装运行时；恢复或永久清理项目与会话记录。</p>
              </div>
              <DataManagement />
              <hr className="petri-section-divider" />
              <HarnessEnvironment />
              <hr className="petri-section-divider" />
              <TrashManagement />
            </section>
            {/* UI-704 加映五 — 原独立「运行时与诊断」归位到这里（功能零删，默认折叠） */}
            <section className="petri-settings-section">
              <DiagnosticsFold open={initialDiagnosticsOpen}>
                <TerminalPanel backendStatus={backendStatus} />
              </DiagnosticsFold>
            </section>
            {/* UI-704 — 原 general「配置迁移」并入数据与维护（深链 ?section=general 归一到这里） */}
            <section className="petri-settings-section">
              <div className="petri-settings-section__heading">
                <h3>配置迁移</h3>
                <p>从其他 Agent 工具导入配置：只读预览 → 勾选确认 → 应用（可回滚），凭据永不导入。</p>
              </div>
              <ExternalImportPanel />
            </section>
          </>
        )}

        {activeSection === 'maintenance' && (
          <section className="petri-settings-section">
            <div className="petri-settings-section__heading">
              <h3>实验特性</h3>
              <p>长会话与长任务开关已实机验证并默认开启（2026-09-18 裁决）；其余实验开关默认关闭，打开前请确认你的使用场景（原「实验特性」分区并入数据与维护）。</p>
            </div>
            <ExperimentalFeaturesSection key={`experimental-${settingsVersion}`} bridge={window.petriAgentFlags?.agentWorkbenchFlags} />
          </section>
        )}
        </div>
      </div>

      {showAiSave && <div className="petri-desktop-panel__footer petri-settings-footer">
        <span className={prefStyles.saveHint}>运行中的回复保持当前设置，下一轮开始使用新设置</span>
        {saved && (
          <span className="petri-saved-toast">
            <Icon name="check" size={14} /> 已保存
          </span>
        )}
        <button
          type="button"
          className="petri-btn petri-btn--primary petri-btn--sm"
          onClick={() => void handleSave()}
          disabled={saving}
        >
          {saving ? '保存中…' : '保存'}
        </button>
      </div>}
    </div>
  );
}

