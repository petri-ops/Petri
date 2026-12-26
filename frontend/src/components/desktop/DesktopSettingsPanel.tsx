/** DesktopSettingsPanel — 设置浮动面板（从左下角 dock 弹出），非全屏遮罩模态。 */
import React, { useState } from 'react';
import { Icon } from '@/components/icons/Icon';
import { getAgentWorkbenchFlagsBridge } from '@/lib/desktopBridge';
import { SettingsNav } from './DesktopSettingsPanel/SettingsNav';
import { AppearanceSection } from './DesktopSettingsPanel/sections/AppearanceSection';
import { AboutSection } from './DesktopSettingsPanel/sections/AboutSection';
import { DesktopSection } from './DesktopSettingsPanel/sections/DesktopSection';
import { AgentGovernanceSection } from './DesktopSettingsPanel/sections/AgentGovernanceSection';
import { DeveloperSection } from './DesktopSettingsPanel/sections/DeveloperSection';
import { EndpointCard } from './DesktopSettingsPanel/EndpointCard';
import cardStyles from './DesktopSettingsPanel/EndpointCards.module.css';
import { EndpointFallbackBlock } from './DesktopSettingsPanel/EndpointFallbackBlock';
import { resolveModelCapabilities } from '@/lib/model-capabilities';
import { MaintenanceSection } from './DesktopSettingsPanel/MaintenanceSection';
import { useSettingsTransferState } from './DesktopSettingsPanel/useSettingsTransferState';
import { SettingsToolbar } from './DesktopSettingsPanel/SettingsToolbar';
import prefStyles from '@/components/copilot/SimpleChat/ModelPreferenceControls.module.css';
import { ChannelPreferencePanel } from './DesktopSettingsPanel/sections/ChannelPreferencePanel';
import backStyles from '@/pages/global-page.module.css';
import { Props, SettingsSection, SETTINGS_SECTIONS, normalizeInitialSection } from './DesktopSettingsPanel/types';
import { useEndpointProfilesEditor } from './DesktopSettingsPanel/useEndpointProfilesEditor';
import { KeymapPanel } from './DesktopSettingsPanel/sections/KeymapPanel';
import { ReasoningDefaultsPanel } from './DesktopSettingsPanel/sections/ReasoningDefaultsPanel';
import { useBackendStatus } from '@/components/backend/BackendStatusProvider';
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
  const [diagnosticsOpen, setDiagnosticsOpen] = useState(initialDiagnosticsOpen);
  // BLOCK-455 D6 — 渠道行详情展开态（能力位/选择器控件在详情里）
  const [expandedEndpoints, setExpandedEndpoints] = useState<Record<string, boolean>>({});
  // BLOCK-92 Wave B-4 — API Endpoint 编辑器状态簇外迁
  // （./useEndpointProfilesEditor.ts：渠道/角色绑定/凭据/连通性/导入导出，纯搬运零行为变化）。
  const {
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

  const showAiSave = activeSection === 'models';
  const [modelsBaseline, setModelsBaseline] = useState<string | null>(null);
  const currentModelsSnapshot = React.useMemo(() => JSON.stringify({
    modelProfiles,
    roleBindings,
    fallbackEnabled,
    fallbackBindings,
    credentialInputs,
  }), [modelProfiles, roleBindings, fallbackEnabled, fallbackBindings, credentialInputs]);
  if (modelsBaseline === null && modelProfiles.length > 0) {
    setModelsBaseline(currentModelsSnapshot);
  }
  const isModelsDirty = modelsBaseline !== null && currentModelsSnapshot !== modelsBaseline;

  const handleModelsSave = async () => {
    await handleSave();
    setModelsBaseline(null);
  };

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
        {activeSection === 'appearance' && (
          <>
            <AppearanceSection />
            <DesktopSection />
            <section className="petri-settings-section">
              <details className="petri-settings-advanced-details">
                <summary>快捷键</summary>
                <KeymapPanel key={`keymap-${settingsVersion}`} />
              </details>
            </section>
          </>
        )}
        {activeSection === 'speech' && <ChannelPreferencePanel />}

        {activeSection === 'models' && (
          <section className="petri-settings-section petri-settings-section--models">
            <div className="petri-settings-section__heading">
              <h3>API Endpoint</h3>
              <p title="Key 默认隐藏，可点击眼睛显示或复制；导出前会确认是否把 Key 写入文件，请仅保存到安全位置。">
                管理 API 渠道、凭据与默认模型；Key 保存在{credentialBackend === 'keychain' ? ' macOS Keychain' : '本地凭据存储'}。
              </p>
            </div>
            {/* 试用反馈②（owner msg_5526ae23113c）：识图角色选择器退役（BLOCK-518 vision 门已撤），
                向量模型配置迁至 /knowledge 知识空间设置区；设置页只留通用渠道/模型能力管理。 */}
            <div className="petri-model-list">
              <div className={cardStyles.stack}>
                {userModelProfiles.map((profile) => {
                  const id = credentialId(profile);
                  return (
                    <EndpointCard
                      key={profile.id}
                      profile={profile}
                      configured={!!credentialStatus[id]}
                      discoveredModels={availableModels[profile.id] || []}
                      discovering={loadingModels[profile.id] === true}
                      profileError={profileErrors[profile.id]}
                      connectionResult={testResult[profile.id]}
                      credentialInput={credentialInputs[id] || ''}
                      credentialVisible={!!visibleCredentialIds[id]}
                      credentialCopied={copiedCredentialId === id}
                      expanded={!!expandedEndpoints[profile.id]}
                      onToggleExpand={() => setExpandedEndpoints((current) => ({ ...current, [profile.id]: !current[profile.id] }))}
                      onProviderChange={(provider) => updateProfileProvider(profile, provider)}
                      onApplyPreset={(presetId) => applyPresetToProfile(profile.id, presetId)}
                      onBaseUrlChange={(url) => updateProfileBaseUrl(profile, url)}
                      onCredentialChange={(value) => {
                        setCredentialInputs((current) => ({ ...current, [id]: value }));
                        clearProfileRuntimeState(profile.id);
                      }}
                      onRevealCredential={() => void revealCredential(id)}
                      onCopyCredential={() => void copyCredential(id)}
                      onDefaultModelChange={(model) => updateProfile(profile.id, { defaultModel: model, model })}
                      onTest={() => void discoverModels(profile, credentialInputs[id] || '')}
                      onDelete={() => {
                        const label = profile.label?.trim() || '该渠道';
                        if (!window.confirm(`删除「${label}」？已保存的 URL、Key 与默认模型都会从面板移除，回收站不可恢复。`)) return;
                        removeProfile(profile.id);
                      }}
                      onUpdateProfile={updateProfile}
                    />
                  );
                })}
                {userModelProfiles.length === 0 && (
                  <p className={cardStyles.emptyCard}>尚未配置模型。请添加 API 渠道并填写连接信息。</p>
                )}
              </div>
            </div>
            <EndpointFallbackBlock
              fallbackEnabled={fallbackEnabled}
              onToggleEnabled={setFallbackEnabled}
              candidates={agentFallbackCandidates}
              selectedIds={agentFallbackProfileIds}
              onToggleCandidate={(profileId, checked) => setFallbackBindings((current) => {
                const existing = current.agent || [];
                const nextAgent = checked
                  ? [...existing.filter((id) => id !== profileId), profileId]
                  : existing.filter((id) => id !== profileId);
                return { ...current, agent: nextAgent };
              })}
            />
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

        {activeSection === 'decisions' && <AgentGovernanceSection versionKey={settingsVersion} />}
        {activeSection === 'models' && <ReasoningDefaultsPanel key={`reasoning-${settingsVersion}`} />}
        {activeSection === 'about' && <AboutSection />}
        {activeSection === 'maintenance' && (
          <MaintenanceSection versionKey={settingsVersion} onConfigChanged={bumpVersion} />
        )}
        {activeSection === 'compute' && (
          <DeveloperSection
            versionKey={settingsVersion}
            backendStatus={backendStatus}
            diagnosticsOpen={diagnosticsOpen}
            onToggleDiagnostics={setDiagnosticsOpen}
            agentWorkbenchFlagsBridge={getAgentWorkbenchFlagsBridge() ?? undefined}
          />
        )}
        </div>
      </div>

      {showAiSave && <div className={`petri-desktop-panel__footer petri-settings-footer${isModelsDirty ? ' is-dirty' : ''}`}>
        <span className={prefStyles.saveHint}>
          {isModelsDirty ? '有未保存更改 · 保存后下一轮对话生效' : '运行中的回复保持当前设置，下一轮开始使用新设置'}
        </span>
        {saved && (
          <span className="petri-saved-toast">
            <Icon name="check" size={14} /> 已保存
          </span>
        )}
        <button
          type="button"
          className="petri-btn petri-btn--primary petri-btn--sm"
          onClick={() => void handleModelsSave()}
          disabled={saving}
        >
          {saving ? '保存中…' : '保存更改'}
        </button>
      </div>}
    </div>
  );
}

