import { resolveModelCapabilities } from '@/lib/model-capabilities';

export const USER_MODEL_PROVIDER_OPTIONS = [
  { value: 'openai-compatible', label: 'OpenAI' },
  { value: 'anthropic', label: 'Anthropic' },
] as const;

export type UserModelProvider = (typeof USER_MODEL_PROVIDER_OPTIONS)[number]['value'];

const LEGACY_DEEPSEEK_BASE_URL = 'https://api.deepseek.com';

const USER_MODEL_PROVIDERS = new Set<string>(
  USER_MODEL_PROVIDER_OPTIONS.map((option) => option.value)
);

export const USER_MODEL_ROLE_IDS = [
  'chat',
  'agent',
  'planner',
  'summary',
  'report',
  'explanation',
] as const;

export function isUserConfigurableModelProvider(provider: string): boolean {
  return USER_MODEL_PROVIDERS.has(provider);
}

export function endpointBaseUrl(profile: {
  provider: string;
  baseUrl?: string;
}): string {
  if (profile.baseUrl) return profile.baseUrl;
  if (profile.provider === 'deepseek') return LEGACY_DEEPSEEK_BASE_URL;
  return '';
}

export function modelSupplierName(profile: {
  provider: string;
  label?: string;
  baseUrl?: string;
}): string {
  if (profile.provider === 'deepseek') return 'DeepSeek';
  if (profile.label?.trim()) return profile.label.trim();
  try {
    return profile.baseUrl ? new URL(profile.baseUrl).hostname : '自定义 API';
  } catch {
    return '自定义 API';
  }
}

export function modelChoiceId(profileId: string, model: string): string {
  return `${profileId}::${encodeURIComponent(model)}`;
}

/** Infer the protocol adapter only when an imported profile omits it. */
export function inferUserModelProvider(profile: {
  label?: string;
  baseUrl?: string;
}): UserModelProvider {
  try {
    const hostname = profile.baseUrl ? new URL(profile.baseUrl).hostname.toLowerCase() : '';
    if (hostname === 'api.anthropic.com' || hostname.endsWith('.anthropic.com')) return 'anthropic';
  } catch {
    // Validation reports malformed URLs separately; keep the generic adapter here.
  }
  return 'openai-compatible';
}

export function modelProviderProtocol(provider: string): 'anthropic-messages' | 'openai-compatible' {
  return provider === 'anthropic' ? 'anthropic-messages' : 'openai-compatible';
}

export function modelProviderRequiresCredential(provider: string): boolean {
  return provider === 'deepseek' || provider === 'anthropic';
}

function credentialScope(profileId: string): string {
  const normalized = profileId.trim().toLowerCase().replace(/[^a-z0-9._-]+/g, '-').slice(0, 64);
  return normalized || 'model';
}

export function modelProviderCredentialRef(
  provider: UserModelProvider,
  profileId: string
): string {
  return `credential:${credentialScope(profileId)}-${provider}`;
}

export function normalizeLegacyUserModelProfile<
  T extends {
    provider: string;
    label?: string;
    baseUrl?: string;
    protocol?: string;
  }
>(profile: T): T {
  if (profile.provider !== 'deepseek') return profile;
  return {
    ...profile,
    provider: 'openai-compatible',
    protocol: 'openai-compatible',
    baseUrl: profile.baseUrl || LEGACY_DEEPSEEK_BASE_URL,
    label: 'DeepSeek',
  };
}

export interface UserModelProfileLike {
  id?: string;
  provider?: string;
  model?: string;
  defaultModel?: string;
  baseUrl?: string;
  capabilities?: string[];
  modelCapabilities?: Record<string, string[]>;
  /** item106 — 预设引用。有此字段时聊天可选性按 BLOCK-518 新口径判定。 */
  presetId?: string;
}

/**
 * item106 / BLOCK-518 — 聊天可选性判定单源。
 *
 * vendor/kernel/model/model-profile.js 在 BLOCK-518 已将能力位收窄为 tools/embedding，
 * 'chat' 不再是声明位（旧数据归一化后也会被剥离）。因此对所有档案统一按以下口径判定：
 * 显式含 'chat' 放行；仅「含 embedding 且不含 tools/chat」的纯向量模型或渠道排除。
 */
export function allowsChatModel(profile: UserModelProfileLike, model: string): boolean {
  const caps = resolveModelCapabilities(profile, model);
  if (caps.includes('chat')) return true;
  return !(caps.includes('embedding') && !caps.includes('tools'));
}

export function isChatSelectableProfile(profile: UserModelProfileLike): boolean {
  return Boolean(
    profile.id?.trim() &&
      (profile.model || '').trim() &&
      profile.provider &&
      isUserConfigurableModelProvider(profile.provider) &&
      allowsChatModel(profile, profile.model || '')
  );
}

export function validateUserModelProfile(
  profile: UserModelProfileLike
): string | null {
  if (!profile.model?.trim()) return '请先从 API 获取并选择模型，保存后才能在聊天中选择。';
  if (profile.provider && isUserConfigurableModelProvider(profile.provider)) {
    const baseUrl = endpointBaseUrl({ provider: profile.provider, baseUrl: profile.baseUrl });
    if (!baseUrl.trim()) return '自定义 API 必须填写 Base URL。';
    try {
      const url = new URL(baseUrl);
      if (!['http:', 'https:'].includes(url.protocol)) {
        return 'Base URL 必须使用 http 或 https。';
      }
    } catch {
      return 'Base URL 格式不正确。';
    }
  }
  return null;
}
