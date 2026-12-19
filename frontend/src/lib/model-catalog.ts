/**
 * modelCatalog — BLOCK-224 模型选择器的纯决策层（可单测）。
 *
 * 输入=预设列表 + 目录状态（加载/发现失败/凭据），输出=分组行 + 可用性 + 摘要。
 * 规则：
 *  - `visible === false` 的预设不进选择器（不影响已绑定/正在使用的解析）；
 *  - 已知需要密钥的 provider 且 `credential_status[provider] === false` → 禁用行；
 *  - 模型发现失败 → 行标黄但**仍可选**（回退到 profile 默认模型，不改变可用集合）。
 */

import { modelProviderRequiresCredential } from '@/lib/model-provider-options';

// ChatModelPreset type — 从 hooks/useAiSettings 外迁至此（纯类型/纯决策层），
// 打破 model-catalog ↔ useAiSettings 环；useAiSettings 继续 re-export 兼容旧导入。
// Plan 1.6 §4.5 [HIGH] — type dedup.
//
// Credentials are referenced by id and never enter renderer snapshots.
export interface ChatModelPreset {
  id: string;
  label: string;
  provider: string;
  model: string;
  /** Configured supplier default used when no prior selection exists. */
  defaultModel?: string;
  /** Persisted most-recent model for the backing Endpoint profile. */
  lastSelectedModel?: string;
  baseUrl?: string;
  credentialRef?: string;
  protocol?: string;
  capabilities?: string[];
  /** BLOCK-455 — 模型级能力覆写（显式条目优先于渠道 capabilities；发现时推断预填）。 */
  modelCapabilities?: Record<string, string[]>;
  /** BLOCK-456 — 模型级上下文/思考默认档覆写（显式条目优先于渠道 fallback）。 */
  modelPreferences?: Record<string, { contextWindow?: number; thinkingLevel?: 'off' | 'standard' | 'high' }>;
  roles?: string[];
  parameters?: Record<string, unknown>;
  /**
   * User-configured context window override (in tokens). When set and > 0,
   * it takes priority over the hard-coded model list / OpenRouter lookup.
   */
  contextWindow?: number;
  /** BLOCK-224 — 是否出现在聊天模型选择器（缺省 true；false=仅保留配置/绑定）。 */
  visible?: boolean;
  /** BLOCK-224 — 切到该模型时带入的默认思考档（缺省=不覆盖当前档位）。 */
  defaultThinkingLevel?: 'off' | 'standard' | 'high';
  /** Persisted Endpoint profile backing a transient provider/model choice. */
  endpointProfileId?: string;
  /** item106 — 内置厂商预设引用。老 profile 无此字段，读/写语义零变化。 */
  presetId?: string;
}

export type ModelAvailability = 'ready' | 'missing_credential' | 'discovery_failed';

export interface ModelCatalogState {
  loading: boolean;
  discoveryErrors: Record<string, string>;
  credentialStatus: Record<string, boolean>;
}

export const EMPTY_MODEL_CATALOG: ModelCatalogState = Object.freeze({
  loading: false,
  discoveryErrors: {},
  credentialStatus: {},
});

export interface ModelCatalogRow {
  preset: ChatModelPreset;
  availability: ModelAvailability;
  reason: string | null;
}

export interface ModelCatalogGroup {
  key: string;
  supplier: string;
  defaultModel: string;
  lastSelectedModel: string;
  rows: ModelCatalogRow[];
}

export function modelAvailability(
  preset: ChatModelPreset,
  catalog: ModelCatalogState | null | undefined
): { availability: ModelAvailability; reason: string | null } {
  const state = catalog || EMPTY_MODEL_CATALOG;
  if (modelProviderRequiresCredential(preset.provider) && state.credentialStatus[preset.provider] === false) {
    return { availability: 'missing_credential', reason: '未配置密钥' };
  }
  const scope = preset.endpointProfileId || preset.id;
  if (state.discoveryErrors && state.discoveryErrors[scope]) {
    return { availability: 'discovery_failed', reason: '模型列表加载失败，已回退到默认模型' };
  }
  return { availability: 'ready', reason: null };
}

export function isSelectableRow(row: ModelCatalogRow): boolean {
  return row.availability !== 'missing_credential';
}

/**
 * item105 — 厂商 inferred from the model name, not from the endpoint profile.
 * 多厂商模型挂同一中转端点时，label/provider 都是端点级属性，无法区分厂商；
 * 模型名前缀才是稳定的厂商信号（doubao-* 不再混进 DeepSeek 组）。
 */
interface ModelVendorDef {
  id: string;
  name: string;
  prefixes: string[];
}

const MODEL_VENDOR_DEFS: readonly ModelVendorDef[] = [
  { id: 'doubao', name: '豆包', prefixes: ['doubao', 'seedance', 'seedream'] },
  { id: 'deepseek', name: 'DeepSeek', prefixes: ['deepseek'] },
  { id: 'openai', name: 'OpenAI', prefixes: ['gpt', 'o1', 'o3', 'o4'] },
  { id: 'anthropic', name: 'Anthropic', prefixes: ['claude'] },
  { id: 'zhipu', name: '智谱', prefixes: ['glm'] },
  { id: 'qwen', name: '通义千问', prefixes: ['qwen', 'qwq'] },
  { id: 'moonshot', name: '月之暗面', prefixes: ['kimi', 'moonshot'] },
  { id: 'google', name: 'Google', prefixes: ['gemini'] },
  { id: 'baidu', name: '文心一言', prefixes: ['ernie'] },
  { id: 'meta', name: 'Meta', prefixes: ['llama'] },
  { id: 'mistral', name: 'Mistral', prefixes: ['mistral'] },
];

/** 已知厂商返回展示名；未知模型返回 null，交由调用方用端点 label 兜底。 */
function modelVendorName(model: string): string | null {
  const name = (model || '').trim().toLowerCase();
  if (!name) return null;
  for (const def of MODEL_VENDOR_DEFS) {
    for (const prefix of def.prefixes) {
      if (
        name === prefix ||
        name.startsWith(`${prefix}-`) ||
        name.startsWith(`${prefix}_`) ||
        name.startsWith(`${prefix}/`)
      ) return def.name;
    }
  }
  return null;
}

/** 稳定的分组 key：与端点 id 解耦，同一厂商跨端点得到同一个 key。 */
function modelSupplierKey(supplier: string): string {
  const known = MODEL_VENDOR_DEFS.find(
    (def) => def.name === supplier || def.id.toLowerCase() === supplier.toLowerCase(),
  );
  if (known) return known.id;
  const ascii = supplier.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
  if (ascii) return ascii;
  // 非拉丁展示名（自定义供应商）：按字符稳定散列，避免空 key 把不同供应商合并。
  let hash = 0;
  for (let i = 0; i < supplier.length; i += 1) hash = (hash * 31 + supplier.charCodeAt(i)) >>> 0;
  return `s${hash.toString(36)}`;
}

function resolveSupplier(preset: ChatModelPreset): { supplier: string; key: string } {
  const supplier = modelVendorName(preset.model) || preset.label || preset.provider || '自定义';
  return { supplier, key: modelSupplierKey(supplier) };
}

/** 去重打分：保留信息最全的 preset；activeModelId 命中优先，不丢当前选择。 */
function rowCompleteness(row: ModelCatalogRow, activeModelId: string | undefined): number {
  const preset = row.preset;
  let score = 0;
  if (activeModelId && preset.id === activeModelId) score += 100;
  if (row.availability === 'ready') score += 8;
  else if (row.availability === 'discovery_failed') score += 2;
  if (typeof preset.contextWindow === 'number' && preset.contextWindow > 0) score += 4;
  if (preset.defaultThinkingLevel) score += 2;
  if (Array.isArray(preset.capabilities) && preset.capabilities.length > 0) score += 2;
  if (preset.modelPreferences && Object.keys(preset.modelPreferences).length > 0) score += 2;
  if (preset.endpointProfileId) score += 1;
  if (preset.defaultModel) score += 1;
  if (preset.lastSelectedModel) score += 1;
  return score;
}

/**
 * 隐藏模型被过滤；按厂商分组（同厂商多端点合并），组内按 model 去重。
 * activeModelId 仅用于去重时保留当前选择，不改变选择/持久化语义。
 */
export function buildModelGroups(
  presets: ChatModelPreset[],
  catalog: ModelCatalogState | null | undefined,
  activeModelId?: string
): ModelCatalogGroup[] {
  const groups: ModelCatalogGroup[] = [];
  const groupByKey = new Map<string, ModelCatalogGroup>();
  const rowByModel = new Map<string, Map<string, ModelCatalogRow>>();
  for (const preset of presets || []) {
    if (preset.visible === false) continue;
    const { supplier, key } = resolveSupplier(preset);
    const availability = modelAvailability(preset, catalog);
    const row: ModelCatalogRow = { preset, ...availability };
    let group = groupByKey.get(key);
    if (!group) {
      group = {
        key,
        supplier,
        defaultModel: preset.defaultModel || preset.model,
        lastSelectedModel: preset.lastSelectedModel || preset.model,
        rows: [],
      };
      groupByKey.set(key, group);
      rowByModel.set(key, new Map());
      groups.push(group);
    }
    const seen = rowByModel.get(key)!;
    const existing = seen.get(preset.model);
    if (!existing) {
      seen.set(preset.model, row);
      group.rows.push(row);
    } else if (rowCompleteness(row, activeModelId) > rowCompleteness(existing, activeModelId)) {
      group.rows[group.rows.indexOf(existing)] = row;
      seen.set(preset.model, row);
    }
  }
  return groups;
}

export function groupSelectableRows(group: ModelCatalogGroup | undefined): ModelCatalogRow[] {
  return (group?.rows || []).filter(isSelectableRow);
}

export function preferredRowForGroup(
  group: ModelCatalogGroup | undefined,
  activeModelId: string | undefined
): ModelCatalogRow | undefined {
  const selectable = groupSelectableRows(group);
  if (selectable.length === 0) return undefined;
  return selectable.find((row) => row.preset.id === activeModelId)
    || selectable.find((row) => row.preset.model === group?.lastSelectedModel)
    || selectable.find((row) => row.preset.model === group?.defaultModel)
    || selectable[0];
}

export interface CatalogSummary {
  level: 'ok' | 'loading' | 'degraded' | 'empty';
  text: string;
}

export function catalogSummary(
  catalog: ModelCatalogState | null | undefined,
  groups: ModelCatalogGroup[]
): CatalogSummary {
  const state = catalog || EMPTY_MODEL_CATALOG;
  if (state.loading) return { level: 'loading', text: '正在加载模型目录…' };
  const selectable = (groups || []).reduce((sum, group) => sum + groupSelectableRows(group).length, 0);
  if (selectable === 0) {
    return {
      level: 'empty',
      text: (groups || []).length === 0 ? '没有可用模型，请先在设置中配置渠道' : '所有模型均不可用，请检查密钥或连接',
    };
  }
  const failedProfiles = Object.keys(state.discoveryErrors || {}).length;
  if (failedProfiles > 0) {
    return { level: 'degraded', text: `${failedProfiles} 个渠道的模型列表加载失败（已回退到默认模型）` };
  }
  return { level: 'ok', text: '' };
}

export function formatContextWindow(contextWindow: number | undefined): string {
  if (!contextWindow || contextWindow <= 0) return '';
  if (contextWindow >= 1_000_000) return `${Math.round(contextWindow / 100_000) / 10}M 上下文`;
  if (contextWindow >= 1_000) return `${Math.round(contextWindow / 1_000)}K 上下文`;
  return `${contextWindow} 上下文`;
}
