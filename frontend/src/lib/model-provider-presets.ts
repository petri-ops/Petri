/**
 * item106 —— 内置厂商预设库（Petri 自有厂商清单 + zcode 通用接入信息起点）。
 *
 * 两层结构与 zcode 同构，但预设内容用 Petri 自己的厂商清单：
 *   - 本文件 = 随代码发布的只读内置模板库（schemaVersion/revision）；
 *   - 用户 profile = 模板引用（presetId）+ 凭据引用（credentialRef）+ 少量覆写。
 *
 * 红线：本文件只有通用接入信息（协议 / baseUrl / key 管理页 / 模型名），
 * 绝不硬编码任何 apiKey / 令牌。新增厂商只改本文件并递增 revision。
 *
 * 模板的 protocol 取 Petri 已支持的协议值；provider 取 USER_MODEL_PROVIDER_OPTIONS
 * 允许的两个值（否则 profile 不会出现在聊天选择器）。zcode 的 openai-responses /
 * openai-chat-completions 统一归到 openai-compatible，anthropic-messages 归到 anthropic。
 */
import { modelProviderCredentialRef, modelSupplierName } from '@/lib/model-provider-options';

type PresetAuthType = 'api-key' | 'coding-plan' | 'none';
type PresetProtocol = 'openai-compatible' | 'anthropic-messages' | 'dashscope-native' | 'ollama';
type PresetProvider = 'openai-compatible' | 'anthropic';

export interface ModelProviderPreset {
  id: string;
  name: string;
  /** 凭据形态：api-key / 订阅制 coding-plan / 本地无需 key。 */
  authType: PresetAuthType;
  /** 官方 API Key 管理页（本地模板为空串）。 */
  keyManagementUrl: string;
  protocol: PresetProtocol;
  provider: PresetProvider;
  baseUrl: string;
  models: string[];
  defaultModel: string;
  /** BLOCK-518 — 声明位只有 tools / embedding；聊天模板统一 tools。 */
  defaultCapabilities: string[];
  defaultRoles: string[];
  defaultContextWindow: number;
  /** 展示用标识键（渲染首字徽标，不依赖外部图片资源）。 */
  logoKey: string;
}

export interface ProviderPresetLibrary {
  schemaVersion: 1;
  revision: number;
  presets: readonly ModelProviderPreset[];
}

const CHAT_ROLES = ['chat', 'agent', 'planner', 'summary', 'report', 'explanation'];

export const PROVIDER_PRESETS: ProviderPresetLibrary = {
  schemaVersion: 1,
  revision: 1,
  presets: [
    {
      id: 'deepseek',
      name: 'DeepSeek',
      authType: 'api-key',
      keyManagementUrl: 'https://platform.deepseek.com/api_keys',
      protocol: 'openai-compatible',
      provider: 'openai-compatible',
      baseUrl: 'https://api.deepseek.com',
      models: ['deepseek-chat', 'deepseek-reasoner', 'deepseek-coder'],
      defaultModel: 'deepseek-chat',
      defaultCapabilities: ['tools'],
      defaultRoles: [...CHAT_ROLES],
      defaultContextWindow: 65536,
      logoKey: 'deepseek',
    },
    {
      id: 'volcengine-ark',
      name: '火山方舟（豆包）',
      authType: 'api-key',
      keyManagementUrl: 'https://ark.volcengine.com/region:cn-beijing/apikey',
      protocol: 'openai-compatible',
      provider: 'openai-compatible',
      baseUrl: 'https://ark.cn-beijing.volces.com/api/v3',
      models: ['doubao-seed-1-6-250615', 'doubao-seed-1-6-flash-250715', 'doubao-seed-1-6-thinking-250715'],
      defaultModel: 'doubao-seed-1-6-250615',
      defaultCapabilities: ['tools'],
      defaultRoles: [...CHAT_ROLES],
      defaultContextWindow: 128000,
      logoKey: 'volcengine',
    },
    {
      id: 'volcengine-coding-plan',
      name: '火山方舟 Coding Plan',
      authType: 'coding-plan',
      keyManagementUrl: 'https://ark.volcengine.com/region:cn-beijing',
      protocol: 'anthropic-messages',
      provider: 'anthropic',
      baseUrl: 'https://ark.cn-beijing.volces.com/api/coding',
      models: ['doubao-seed-2-1-pro', 'doubao-seed-2-1-lite'],
      defaultModel: 'doubao-seed-2-1-pro',
      defaultCapabilities: ['tools'],
      defaultRoles: [...CHAT_ROLES],
      defaultContextWindow: 128000,
      logoKey: 'volcengine',
    },
    {
      id: 'zhipu',
      name: '智谱 GLM',
      authType: 'api-key',
      keyManagementUrl: 'https://bigmodel.cn/usercenter/proj-mgmt/apikeys',
      protocol: 'openai-compatible',
      provider: 'openai-compatible',
      baseUrl: 'https://open.bigmodel.cn/api/paas/v4',
      models: ['glm-4.6', 'glm-4.5-air', 'glm-4.5-flash'],
      defaultModel: 'glm-4.6',
      defaultCapabilities: ['tools'],
      defaultRoles: [...CHAT_ROLES],
      defaultContextWindow: 200000,
      logoKey: 'zhipu',
    },
    {
      id: 'zhipu-coding-plan',
      name: '智谱 GLM Coding Plan',
      authType: 'coding-plan',
      keyManagementUrl: 'https://bigmodel.cn/coding-plan/personal/overview',
      protocol: 'anthropic-messages',
      provider: 'anthropic',
      baseUrl: 'https://open.bigmodel.cn/api/anthropic',
      models: ['glm-4.6', 'glm-4.5-air'],
      defaultModel: 'glm-4.6',
      defaultCapabilities: ['tools'],
      defaultRoles: [...CHAT_ROLES],
      defaultContextWindow: 200000,
      logoKey: 'zhipu',
    },
    {
      id: 'qwen',
      name: '通义千问（百炼）',
      authType: 'api-key',
      keyManagementUrl: 'https://bailian.console.aliyun.com/cn-beijing?tab=model',
      protocol: 'openai-compatible',
      provider: 'openai-compatible',
      baseUrl: 'https://dashscope.aliyuncs.com/compatible-mode/v1',
      models: ['qwen3-max', 'qwen3-plus', 'qwen3-flash', 'qwen-vl-max'],
      defaultModel: 'qwen3-max',
      defaultCapabilities: ['tools'],
      defaultRoles: [...CHAT_ROLES],
      defaultContextWindow: 131072,
      logoKey: 'qwen',
    },
    {
      id: 'qwen-intl',
      name: '通义千问（国际）',
      authType: 'api-key',
      keyManagementUrl: 'https://modelstudio.console.aliyun.com/ap-southeast-1?tab=dashboard',
      protocol: 'openai-compatible',
      provider: 'openai-compatible',
      baseUrl: 'https://dashscope-intl.aliyuncs.com/compatible-mode/v1',
      models: ['qwen3-max', 'qwen3-plus', 'qwen3-flash'],
      defaultModel: 'qwen3-max',
      defaultCapabilities: ['tools'],
      defaultRoles: [...CHAT_ROLES],
      defaultContextWindow: 131072,
      logoKey: 'qwen',
    },
    {
      id: 'openai',
      name: 'OpenAI',
      authType: 'api-key',
      keyManagementUrl: 'https://platform.openai.com/api-keys',
      protocol: 'openai-compatible',
      provider: 'openai-compatible',
      baseUrl: 'https://api.openai.com/v1',
      models: ['gpt-5', 'gpt-5-mini', 'gpt-4.1', 'gpt-4o'],
      defaultModel: 'gpt-5',
      defaultCapabilities: ['tools'],
      defaultRoles: [...CHAT_ROLES],
      defaultContextWindow: 128000,
      logoKey: 'openai',
    },
    {
      id: 'anthropic',
      name: 'Anthropic',
      authType: 'api-key',
      keyManagementUrl: 'https://console.anthropic.com/settings/keys',
      protocol: 'anthropic-messages',
      provider: 'anthropic',
      baseUrl: 'https://api.anthropic.com/v1',
      models: ['claude-sonnet-4-5', 'claude-opus-4-1', 'claude-haiku-4-5'],
      defaultModel: 'claude-sonnet-4-5',
      defaultCapabilities: ['tools'],
      defaultRoles: [...CHAT_ROLES],
      defaultContextWindow: 200000,
      logoKey: 'anthropic',
    },
    {
      id: 'ollama-local',
      name: 'Ollama 本地',
      authType: 'none',
      keyManagementUrl: '',
      protocol: 'ollama',
      provider: 'openai-compatible',
      baseUrl: 'http://127.0.0.1:11434/v1',
      models: ['qwen2.5:7b', 'llama3.1:8b', 'deepseek-r1:7b'],
      defaultModel: 'qwen2.5:7b',
      defaultCapabilities: ['tools'],
      defaultRoles: [...CHAT_ROLES],
      defaultContextWindow: 32768,
      logoKey: 'ollama',
    },
    {
      id: 'moonshot-kimi',
      name: 'Kimi（月之暗面）',
      authType: 'api-key',
      keyManagementUrl: 'https://platform.kimi.com/console/api-keys',
      protocol: 'anthropic-messages',
      provider: 'anthropic',
      baseUrl: 'https://api.moonshot.cn/anthropic',
      models: ['kimi-k2', 'kimi-k2-thinking', 'kimi-k1.5'],
      defaultModel: 'kimi-k2',
      defaultCapabilities: ['tools'],
      defaultRoles: [...CHAT_ROLES],
      defaultContextWindow: 200000,
      logoKey: 'kimi',
    },
    {
      id: 'minimax',
      name: 'MiniMax',
      authType: 'api-key',
      keyManagementUrl: 'https://platform.minimaxi.com/console/access?tab=api-keys',
      protocol: 'anthropic-messages',
      provider: 'anthropic',
      baseUrl: 'https://api.minimaxi.com/anthropic',
      models: ['MiniMax-M2', 'MiniMax-M2-still', 'MiniMax-M1'],
      defaultModel: 'MiniMax-M2',
      defaultCapabilities: ['tools'],
      defaultRoles: [...CHAT_ROLES],
      defaultContextWindow: 200000,
      logoKey: 'minimax',
    },
    {
      id: 'openrouter',
      name: 'OpenRouter',
      authType: 'api-key',
      keyManagementUrl: 'https://openrouter.ai/keys',
      protocol: 'openai-compatible',
      provider: 'openai-compatible',
      baseUrl: 'https://openrouter.ai/api/v1',
      models: ['anthropic/claude-sonnet-4.5', 'openai/gpt-5', 'deepseek/deepseek-chat'],
      defaultModel: 'anthropic/claude-sonnet-4.5',
      defaultCapabilities: ['tools'],
      defaultRoles: [...CHAT_ROLES],
      defaultContextWindow: 200000,
      logoKey: 'openrouter',
    },
    {
      id: 'siliconflow',
      name: '硅基流动',
      authType: 'api-key',
      keyManagementUrl: 'https://cloud.siliconflow.cn/account/ak',
      protocol: 'openai-compatible',
      provider: 'openai-compatible',
      baseUrl: 'https://api.siliconflow.cn/v1',
      models: ['deepseek-ai/DeepSeek-V3', 'Qwen/Qwen3-8B', 'THUDM/GLM-4-9B-0414'],
      defaultModel: 'deepseek-ai/DeepSeek-V3',
      defaultCapabilities: ['tools'],
      defaultRoles: [...CHAT_ROLES],
      defaultContextWindow: 65536,
      logoKey: 'siliconflow',
    },
    {
      id: 'stepfun',
      name: '阶跃星辰',
      authType: 'api-key',
      keyManagementUrl: 'https://platform.stepfun.com/interface-key',
      protocol: 'anthropic-messages',
      provider: 'anthropic',
      baseUrl: 'https://api.stepfun.com',
      models: ['step-3.5-flash', 'step-3.5-pro'],
      defaultModel: 'step-3.5-flash',
      defaultCapabilities: ['tools'],
      defaultRoles: [...CHAT_ROLES],
      defaultContextWindow: 128000,
      logoKey: 'stepfun',
    },
    {
      id: 'xai',
      name: 'xAI',
      authType: 'api-key',
      keyManagementUrl: 'https://console.x.ai',
      protocol: 'openai-compatible',
      provider: 'openai-compatible',
      baseUrl: 'https://api.x.ai/v1',
      models: ['grok-4', 'grok-3', 'grok-3-mini'],
      defaultModel: 'grok-4',
      defaultCapabilities: ['tools'],
      defaultRoles: [...CHAT_ROLES],
      defaultContextWindow: 128000,
      logoKey: 'xai',
    },
  ],
};

export function findProviderPreset(presetId: string): ModelProviderPreset | undefined {
  return PROVIDER_PRESETS.presets.find((preset) => preset.id === presetId);
}

function normalizeBaseUrlForMatch(baseUrl?: string): string {
  return (baseUrl || '').trim().replace(/\/+$/, '').toLowerCase();
}

/** 按 Base URL 精确匹配内置预设 id（仅用于对齐未显式写 presetId 的旧档案展示）。 */
export function inferProviderPresetIdByBaseUrl(baseUrl?: string): string | undefined {
  const normalized = normalizeBaseUrlForMatch(baseUrl);
  if (!normalized) return undefined;
  return PROVIDER_PRESETS.presets.find(
    (preset) => normalizeBaseUrlForMatch(preset.baseUrl) === normalized
  )?.id;
}

/** 渠道展示名单一真源：预设命中时取预设名（与设置页下拉一致），否则回落渠道 label/host。 */
export function resolveEndpointSupplierLabel(profile: {
  provider: string;
  presetId?: string;
  label?: string;
  baseUrl?: string;
}): string {
  const presetId = profile.presetId || inferProviderPresetIdByBaseUrl(profile.baseUrl);
  const preset = presetId ? findProviderPreset(presetId) : undefined;
  if (preset) return preset.name;
  return modelSupplierName(profile);
}

/** 设置页「从预设添加」的确认入参：用户只需选模板 + 填 key，其余可选。 */
export interface PresetProfileSelection {
  presetId: string;
  apiKey: string;
  model: string;
  baseUrl: string;
  contextWindow?: number;
}

/** 创建 profile 时用户可覆写的字段（其余一律继承模板）。 */
export interface PresetProfileOptions {
  id?: string;
  label?: string;
  provider?: string;
  protocol?: string;
  model?: string;
  baseUrl?: string;
  credentialRef?: string;
  capabilities?: string[];
  roles?: string[];
  contextWindow?: number;
  parameters?: Record<string, unknown>;
}

/** 解析结果：完整 profile + presetId 溯源；无 apiKey 字段。 */
export interface PresetResolvedProfile {
  id: string;
  presetId: string;
  label: string;
  provider: string;
  protocol: string;
  model: string;
  defaultModel: string;
  baseUrl: string;
  credentialRef: string;
  capabilities: string[];
  roles: string[];
  contextWindow: number;
  parameters: Record<string, unknown>;
}

/**
 * 模板 + 覆写 → 完整 profile。未知 presetId 返回 null（fail-closed，不生成半残档案）。
 * 凭据只写 credentialRef（指向 credential store），apiKey 永不进 profile。
 */
export function buildProfileFromPreset(
  presetId: string,
  options: PresetProfileOptions = {}
): PresetResolvedProfile | null {
  const preset = findProviderPreset(presetId);
  if (!preset) return null;
  const id = options.id || `model-${Date.now()}`;
  const model = options.model || preset.defaultModel;
  return {
    id,
    presetId: preset.id,
    label: options.label || preset.name,
    provider: options.provider || preset.provider,
    protocol: options.protocol || preset.protocol,
    model,
    defaultModel: model,
    baseUrl: options.baseUrl || preset.baseUrl,
    credentialRef: options.credentialRef || modelProviderCredentialRef(
      (options.provider || preset.provider) as 'openai-compatible' | 'anthropic',
      id
    ),
    capabilities: options.capabilities || [...preset.defaultCapabilities],
    roles: options.roles || [...preset.defaultRoles],
    contextWindow: options.contextWindow || preset.defaultContextWindow,
    parameters: options.parameters || {},
  };
}

/**
 * profile 读取时按 presetId 补模板缺省；显式字段（含空串）优先。
 * 老 profile 无 presetId 或 presetId 已下架 → 原样返回（引用不变，零迁移）。
 */
export function resolvePresetProfile<T extends object>(profile: T): T {
  const presetId = (profile as { presetId?: string }).presetId;
  if (!presetId) return profile;
  const preset = findProviderPreset(presetId);
  if (!preset) return profile;
  const defaults = buildProfileFromPreset(
    preset.id,
    { id: (profile as { id?: string }).id || `model-${Date.now()}` }
  );
  if (!defaults) return profile;
  const merged: Record<string, unknown> = { ...defaults };
  for (const [key, value] of Object.entries(profile as Record<string, unknown>)) {
    if (value !== undefined) merged[key] = value;
  }
  return merged as T;
}
