/**
 * ModelMenu — item105 重做：按厂商分组 + 去重 + 单面板下钻 + 行内配置。
 *
 * 两段：供应商 → 模型。每行带可用性（缺密钥禁用 / 发现失败标黄 / 就绪）、
 * 上下文窗口与默认思考档；隐藏模型已由 `buildModelGroups` 过滤，不会出现。
 * 加载中/零可用模型给出可读空态，而不是一张空菜单。
 *
 * 单面板下钻取代 UI-619 双卡 portal：mode='all' 只有一个面板，两态切换——
 * 供应商列表页 ↔（点击供应商）→ 该供应商模型页（返回行）。UI-707 hover 飞层
 * 一并退役，改为点击模型行尾齿轮就地展开模型级配置（上下文 / 思考档）。
 * mode='supplier' / 'model' 分支保留兼容其它调用方。
 */

import React, { useCallback, useEffect, useState } from 'react';
import { revalidateAiSettings, type ChatModelPreset } from '@/hooks/useAiSettings';
import { Icon } from '@/components/icons/Icon';
import { ContextWindowScale, ThinkingEffortSlider } from './ModelPreferenceControls';
import { THINKING_LEVEL_LABELS, THINKING_LEVELS } from '@/components/copilot/thinkingLevel';
import { CONTEXT_WINDOW_OPTIONS } from '@/lib/context-window-options';
import styles from './ModelPreferenceControls.module.css';
import { getApiPrefix } from '@/lib/env';
import {
  formatContextWindow,
  groupSelectableRows,
  isSelectableRow,
  type CatalogSummary,
  type ModelCatalogGroup,
} from '@/lib/model-catalog';

interface ModelMenuProps {
  mode: 'supplier' | 'model' | 'all';
  groups: ModelCatalogGroup[];
  selectedGroup: ModelCatalogGroup | undefined;
  activeModelId: string;
  summary: CatalogSummary;
  autoModel?: boolean;
  autoPreview?: string;
  autoError?: string | null;
  onToggleAuto?: () => void;
  onClose: () => void;
  onPickSupplier: (group: ModelCatalogGroup) => void;
  onPickModel: (preset: ChatModelPreset) => void;
  /**
   * item105 — 点击模型行尾齿轮就地展开的模型级配置（上下文窗口 + 思考默认档），
   * 写回该模型的 modelPreferences（模型级覆写，渠道 fallback 不污染）。
   */
  contextWindowOptions?: readonly number[];
  onModelConfigChange?: (presetId: string, patch: { contextWindow?: number; defaultThinkingLevel?: string }) => void;
  /** 快捷写回结果提示，替代静默失败。 */
  quickNotice?: { text: string; tone: 'ok' | 'error' } | null;
}

interface ModelPrice { input: number; output: number }
type PricingTable = Record<string, ModelPrice>;

/**
 * 模型行：选择按钮 + 行尾齿轮。齿轮点击后配置块在该行下方就地展开（同一面板内），
 * 再次点击收起；hover 不再触发任何配置层。
 */
function ModelRow({
  row,
  activeModelId,
  accessDenied,
  pricing,
  onPickModel,
  configOpen,
  canConfigure,
  contextWindowOptions,
  onToggleConfig,
  onModelConfigChange,
}: {
  row: ModelCatalogGroup['rows'][number];
  activeModelId: string;
  accessDenied: (model: string) => string | null;
  pricing: PricingTable;
  onPickModel: (preset: ChatModelPreset) => void;
  configOpen: boolean;
  canConfigure: boolean;
  contextWindowOptions: readonly number[];
  onToggleConfig: (id: string) => void;
  onModelConfigChange?: (presetId: string, patch: { contextWindow?: number; defaultThinkingLevel?: string }) => void;
}): React.ReactElement {
  const preset = row.preset;
  const active = preset.id === activeModelId;
  const accessReason = accessDenied(preset.model);
  const effectiveReason = row.reason || accessReason;
  const disabled = !isSelectableRow(row) || accessReason !== null;
  const price = formatPrice(pricing[preset.model]);
  const meta = effectiveReason
    ? effectiveReason + (price ? ` · ${price}` : '')
    : presetMeta(preset, active, pricing);
  const showConfig = canConfigure && !disabled;
  return (
    <div className="sc-model-row" data-testid={`model-row-${preset.id}`}>
      <div className="sc-model-row-main">
        <button
          type="button"
          className={`sc-model-option ${active ? 'sc-model-option-active' : ''} ${disabled ? 'sc-model-option-disabled' : ''}`}
          disabled={disabled}
          title={effectiveReason || preset.model}
          onClick={() => onPickModel(preset)}
        >
          <span className="sc-model-option-title">{preset.model}</span>
          <span className={`sc-model-option-meta ${effectiveReason ? 'sc-model-option-warning' : ''}`}>
            {meta}
          </span>
        </button>
        {showConfig && (
          <button
            type="button"
            className="sc-model-row-gear"
            data-testid={`model-config-toggle-${preset.id}`}
            aria-label="配置模型上下文与思考档"
            aria-expanded={configOpen}
            title="配置上下文与思考档"
            onClick={() => onToggleConfig(preset.id)}
          >
            <Icon name="settings" size={14} />
          </button>
        )}
      </div>
      {configOpen && showConfig && (
        <div className="sc-model-row-config" data-testid={`model-row-config-${preset.id}`}>
          <ContextWindowScale
            compact
            value={preset.contextWindow}
            options={contextWindowOptions}
            testId={`model-row-context-${preset.id}`}
            onChange={(next) => onModelConfigChange?.(preset.id, { contextWindow: next })}
          />
          <ThinkingEffortSlider
            compact
            value={preset.defaultThinkingLevel ?? 'standard'}
            options={THINKING_LEVELS}
            disabled={!Array.isArray(preset.capabilities) || !preset.capabilities.includes('reasoning')}
            disabledReason="该模型未声明思考能力，档位不会发送上游"
            testId={`model-row-thinking-${preset.id}`}
            onChange={(next) => onModelConfigChange?.(preset.id, { defaultThinkingLevel: next })}
          />
          <div className={styles.quickHint}>上下文窗口用于本机预算与裁剪，不扩展上游模型能力</div>
        </div>
      )}
    </div>
  );
}

function renderGroupModelRows(opts: {
  group: ModelCatalogGroup;
  activeModelId: string;
  accessDenied: (model: string) => string | null;
  pricing: PricingTable;
  onPickModel: (preset: ChatModelPreset) => void;
  expandedConfigId: string | null;
  canConfigure: boolean;
  contextWindowOptions: readonly number[];
  onToggleConfig: (id: string) => void;
  onModelConfigChange?: (presetId: string, patch: { contextWindow?: number; defaultThinkingLevel?: string }) => void;
}): React.ReactElement[] {
  const { group, expandedConfigId, ...rest } = opts;
  // 与 model 分支同源：全部行都渲染（缺密钥/白名单禁行带理由），不只渲染可选行
  return group.rows.map((row) => (
    <ModelRow
      key={row.preset.id}
      row={row}
      {...rest}
      configOpen={expandedConfigId === row.preset.id}
    />
  ));
}

/** BLOCK-259 D1 — 价格来自后端单一源 /api/ai/pricing；取不到就不显示，不猜价。 */
function useModelPricing(): PricingTable {
  const [pricing, setPricing] = useState<PricingTable>({});
  useEffect(() => {
    let alive = true;
    const load = async () => {
      try {
        const response = await fetch(`${getApiPrefix()}/ai/pricing`);
        const data = await response.json() as { pricing?: PricingTable };
        if (alive && data && data.pricing && typeof data.pricing === 'object') setPricing(data.pricing);
      } catch {
        // 价格不可用不影响选择器
      }
    };
    void load();
    return () => { alive = false; };
  }, []);
  return pricing;
}

function formatPrice(price: ModelPrice | undefined): string | null {
  if (!price || typeof price.input !== 'number') return null;
  const output = typeof price.output === 'number' ? price.output : 0;
  return `¥${price.input}/¥${output} 每 1M`;
}

function presetMeta(preset: ChatModelPreset, active: boolean, pricing: PricingTable): string {
  const parts: string[] = [];
  if (active) parts.push('当前使用');
  const context = formatContextWindow(preset.contextWindow);
  if (context) parts.push(context);
  if (preset.defaultThinkingLevel) {
    const label = THINKING_LEVEL_LABELS[preset.defaultThinkingLevel] || preset.defaultThinkingLevel;
    parts.push(`${label}思考`);
  }
  const price = formatPrice(pricing[preset.model]);
  if (price) parts.push(price);
  return parts.length > 0 ? parts.join(' · ') : active ? '当前使用' : '点击切换';
}

/** BLOCK-264（C-37）— 模型白名单单一源 /api/ai/model-access；取不到=open 全放行。 */
interface ModelAccessState { mode: 'open' | 'allowlist'; allowedModels: string[]; reasonNotes: Record<string, string> }
const OPEN_ACCESS: ModelAccessState = { mode: 'open', allowedModels: [], reasonNotes: {} };
function useModelAccess(): ModelAccessState {
  const [access, setAccess] = useState<ModelAccessState>(OPEN_ACCESS);
  useEffect(() => {
    let alive = true;
    const load = async () => {
      try {
        const response = await fetch(`${getApiPrefix()}/ai/model-access`);
        const data = await response.json() as { mode?: 'open' | 'allowlist'; allowedModels?: string[]; reasonNotes?: Record<string, string> };
        if (alive && data) {
          setAccess({
            mode: data.mode === 'allowlist' ? 'allowlist' : 'open',
            allowedModels: Array.isArray(data.allowedModels) ? data.allowedModels : [],
            reasonNotes: data.reasonNotes || {},
          });
        }
      } catch {
        // 权限面不可用不拦截选择（open 语义）
      }
    };
    void load();
    return () => { alive = false; };
  }, []);
  return access;
}

function QuickNotice({ notice }: { notice: { text: string; tone: 'ok' | 'error' } }): React.ReactElement {
  return (
    <div
      className={styles.quickNotice}
      data-tone={notice.tone === 'error' ? 'error' : undefined}
      role="status"
      data-testid="model-menu-quick-notice"
    >
      {notice.text}
    </div>
  );
}

export function ModelMenu({
  mode,
  groups,
  selectedGroup,
  activeModelId,
  summary,
  autoModel = false,
  autoPreview = '',
  autoError = null,
  onToggleAuto,
  onClose,
  onPickSupplier,
  onPickModel,
  contextWindowOptions = CONTEXT_WINDOW_OPTIONS,
  onModelConfigChange,
  quickNotice,
}: ModelMenuProps): React.ReactElement {
  const pricing = useModelPricing();
  const access = useModelAccess();
  // 打开模型菜单即静默重拉，避免外部直改 ai-settings.json 后停留在启动旧缓存。
  useEffect(() => {
    void revalidateAiSettings();
  }, []);
  // item105 — 单面板两态：null=供应商列表页；否则=该 key 供应商的模型页。
  const [drilledSupplierKey, setDrilledSupplierKey] = useState<string | null>(null);
  // item105 — 行内配置一次只展开一个模型行，点击齿轮切换（非 hover）。
  const [expandedConfigId, setExpandedConfigId] = useState<string | null>(null);
  const toggleConfig = useCallback((id: string) => {
    setExpandedConfigId((current) => (current === id ? null : id));
  }, []);

  const accessDenied = (model: string): string | null => {
    if (access.mode !== 'allowlist') return null;
    if (access.allowedModels.includes(model)) return null;
    const note = access.reasonNotes[model];
    return note ? `未列入本机允许清单（${note}）` : '未列入本机允许清单';
  };

  const canConfigure = typeof onModelConfigChange === 'function';
  const drilledGroup = mode === 'all'
    ? groups.find((group) => group.key === drilledSupplierKey)
    : undefined;

  return (
    <>
      <div className="sc-model-overlay" onClick={onClose} />
      <div className="sc-model-menu" role="menu" aria-label="模型选择" data-testid="model-menu">
        {summary.text && (
          <div
            className={`sc-model-menu-status sc-model-menu-status-${summary.level}`}
            role="status"
            data-testid="model-menu-status"
          >
            {summary.text}
          </div>
        )}
        {onToggleAuto && (
          <button
            type="button"
            className={`sc-model-option ${autoModel ? 'sc-model-option-active' : ''}`}
            onClick={onToggleAuto}
            data-testid="model-menu-auto"
            title="开启后每轮按任务与附件解析模型（不改变手动选择）"
          >
            <span className="sc-model-option-title">自动（按任务选择）</span>
            <span className="sc-model-option-meta">
              {autoModel ? `开启 · ${autoPreview || '暂无可用模型'}` : '关闭'}
            </span>
          </button>
        )}
        {autoError && (
          <div className="sc-model-menu-status sc-model-menu-status-degraded" role="alert">
            {autoError}
          </div>
        )}
        {summary.level === 'empty' && groups.length === 0 ? null : mode === 'all' ? (
          drilledGroup ? (
            /* item105 模型页：标题 + 返回行 + 该供应商模型列表，整页替换供应商页。 */
            <>
              <div className="sc-model-models-head" data-testid="model-menu-models-head">
                <button
                  type="button"
                  className="sc-model-drill-back"
                  data-testid="model-menu-drill-back"
                  onClick={() => setDrilledSupplierKey(null)}
                >
                  ‹ 返回供应商
                </button>
                <span className="sc-model-option-title">{drilledGroup.supplier}</span>
                <span className="sc-model-option-meta">{groupSelectableRows(drilledGroup).length} 个模型</span>
              </div>
              <div className="sc-model-section-label">模型</div>
              {renderGroupModelRows({
                group: drilledGroup,
                activeModelId,
                accessDenied,
                pricing,
                onPickModel,
                expandedConfigId,
                canConfigure,
                contextWindowOptions,
                onToggleConfig: toggleConfig,
                onModelConfigChange,
              })}
            </>
          ) : (
            /* item105 供应商页：只列供应商行，模型行不在此页。 */
            <div className="sc-model-menu-suppliers" data-testid="model-menu-suppliers">
              <div className="sc-model-section-label">供应商</div>
              {groups.map((group) => {
                const selectable = groupSelectableRows(group);
                const current = group.rows.some((row) => row.preset.id === activeModelId);
                return (
                  <button
                    type="button"
                    key={group.key}
                    className={`sc-model-supplier${current ? ' sc-model-supplier-selected' : ''}`}
                    title={`查看 ${group.supplier} 的模型`}
                    data-active={current ? 'true' : 'false'}
                    data-testid={`model-menu-supplier-${group.key}`}
                    onClick={() => setDrilledSupplierKey(group.key)}
                  >
                    <span className="sc-model-supplier-main">
                      <span className="sc-model-option-title">{group.supplier}</span>
                      <span className="sc-model-option-meta">
                        {current ? '当前使用 · ' : ''}
                        {selectable.length === 0 ? '无可用模型' : `${selectable.length} 个模型`}
                      </span>
                    </span>
                    {current && <Icon name="check" size={14} />}
                  </button>
                );
              })}
            </div>
          )
        ) : mode === 'supplier' ? (
          /* 兼容旧调用方：供应商选择即回调。 */
          groups.map((group) => {
            const selectable = groupSelectableRows(group);
            const disabled = selectable.length === 0;
            return (
              <button
                type="button"
                key={group.key}
                className={`sc-model-option ${group.key === selectedGroup?.key ? 'sc-model-option-active' : ''} ${disabled ? 'sc-model-option-disabled' : ''}`}
                disabled={disabled}
                title={disabled ? '该渠道没有可用模型' : group.supplier}
                onClick={() => onPickSupplier(group)}
              >
                <span className="sc-model-option-title">{group.supplier}</span>
                <span className="sc-model-option-meta">
                  {disabled ? '无可用模型' : `${selectable.length}/${group.rows.length} 个模型`}
                </span>
              </button>
            );
          })
        ) : (
          <>
            {selectedGroup && renderGroupModelRows({
              group: selectedGroup,
              activeModelId,
              accessDenied,
              pricing,
              onPickModel,
              expandedConfigId,
              canConfigure,
              contextWindowOptions,
              onToggleConfig: toggleConfig,
              onModelConfigChange,
            })}
          </>
        )}
        {quickNotice && <QuickNotice notice={quickNotice} />}
      </div>
    </>
  );
}
