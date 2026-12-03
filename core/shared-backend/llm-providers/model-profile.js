/**
 * ModelProfile v1 contract.
 *
 * This module is intentionally transport-agnostic. It normalizes persisted
 * configuration and resolves task roles before the Model Gateway chooses a
 * provider adapter. Execution jobs and artifact persistence do not depend on
 * this contract.
 */

const MODEL_PROFILE_SCHEMA_VERSION = 1;

// BLOCK-518 转型（2026-11-25 owner 批准能力渠道简化）— 能力白名单收窄为两个真硬门：
// tools（agent loop 工具链）/ embedding（知识库·记忆向量化，砍了会静默污染）。
// chat/streaming/vision/reasoning 不再是声明位：chat 族与 vision 槽位撤能力门
// （多模态时代上游诚实报错优于前置封锁），旧数据在 normalize 时收窄（embedding/tools 必留）。
const MODEL_CAPABILITIES = Object.freeze([
  'tools',
  'embedding',
]);

const THINKING_LEVELS = Object.freeze(['off', 'standard', 'high']);

const MODEL_ROLES = Object.freeze([
  'chat',
  'agent',
  'planner',
  'vision',
  'embedding',
  'summary',
  'report',
  'explanation',
]);

// BLOCK-518 — 角色能力门收敛：仅 agent→tools、embedding→embedding 保持硬门
//（砍了会静默坏：文本模型进 agent 模式工具 400 循环 / chat 模型算向量静默污染知识库）。
// chat 族与 vision 槽位撤门（null=不校验；vision 槽位保留、能力过滤退役，阶段三另议）。
const ROLE_CAPABILITY = Object.freeze({
  chat: null,
  agent: 'tools',
  planner: null,
  vision: null,
  embedding: 'embedding',
  summary: null,
  report: null,
  explanation: null,
});

const DEFAULT_MODEL_PROFILES = Object.freeze([
  Object.freeze({
    schemaVersion: MODEL_PROFILE_SCHEMA_VERSION,
    id: 'deepseek-chat',
    label: 'DeepSeek Chat',
    provider: 'deepseek',
    protocol: 'openai-compatible',
    // DeepSeek V4.1 Flash 原生多模态（BLOCK-518 后声明面退役：多模态不再需要
    // vision 位，图片直接进请求体；默认档案只载 tools 硬门）。
    model: 'deepseek-flash',
    credentialRef: 'provider:deepseek',
    capabilities: Object.freeze(['tools']),
    roles: Object.freeze(['chat', 'agent', 'planner', 'vision', 'summary', 'report', 'explanation']),
    parameters: Object.freeze({}),
  }),
  Object.freeze({
    schemaVersion: MODEL_PROFILE_SCHEMA_VERSION,
    id: 'dashscope-vision',
    label: 'Qwen VL Max',
    provider: 'dashscope-vision',
    protocol: 'dashscope-native',
    model: 'qwen-vl-max',
    credentialRef: 'provider:dashscope',
    // BLOCK-518 — 能力位空（声明面退役）；该档案仅作为显式配置的 vision 槽位候选保留，
    // 不再自动注入零配置（归一注入按能力位首位挑选，空位跳过）。
    capabilities: Object.freeze([]),
    roles: Object.freeze(['vision']),
    parameters: Object.freeze({}),
  }),
  Object.freeze({
    schemaVersion: MODEL_PROFILE_SCHEMA_VERSION,
    id: 'dashscope-embedding',
    label: 'DashScope Embedding',
    provider: 'dashscope',
    protocol: 'dashscope-native',
    model: 'text-embedding-v3',
    credentialRef: 'provider:dashscope',
    capabilities: Object.freeze(['embedding']),
    roles: Object.freeze(['embedding']),
    parameters: Object.freeze({}),
  }),
]);

const DEFAULT_MODEL_ROLE_BINDINGS = Object.freeze({
  chat: 'deepseek-chat',
  agent: 'deepseek-chat',
  planner: 'deepseek-chat',
  vision: 'deepseek-chat',
  embedding: 'dashscope-embedding',
  summary: 'deepseek-chat',
  report: 'deepseek-chat',
  explanation: 'deepseek-chat',
});

function _cleanString(value) {
  return typeof value === 'string' && value.trim() ? value.trim() : undefined;
}

function _uniqueKnown(values, known) {
  if (!Array.isArray(values)) return [];
  return [...new Set(values.map(_cleanString).filter((value) => value && known.includes(value)))];
}

function inferProtocol(provider) {
  if (provider === 'dashscope' || provider === 'dashscope-vision') return 'dashscope-native';
  if (provider === 'anthropic') return 'anthropic-messages';
  // BLOCK-454 P5 — Responses 原生协议（POST /responses）。
  if (provider === 'deepseek-responses') return 'responses';
  return 'openai-compatible';
}

function inferCapabilities(provider) {
  // BLOCK-518 收窄 — 推断只产两值：向量系渠道=embedding，其余=tools。
  if (provider === 'dashscope') return ['embedding'];
  if (provider === 'dashscope-vision') return [];
  return ['tools'];
}

// own-enumerable 查找：模型名来自远端 /models，动态下标不得命中原型键（constructor 等）。
// 与前端镜像 model-capabilities.ts 的 ownRecordValue 同语义（跨源契约锁定）。
function _ownRecordValue(record, key) {
  if (!record || typeof record !== 'object' || !key) return undefined;
  const entry = Object.entries(record).find(([k]) => k === key);
  return entry ? entry[1] : undefined;
}

/**
 * BLOCK-455 — 模型级能力解析单源：显式覆写 > 渠道默认。
 * 无 modelCapabilities 覆写的旧档案行为逐字不变（零迁移）。
 * 运行时只读显式存储；名称推断（inferModelCapabilities）只在发现时预填，不是隐式运行时行为。
 */
function resolveModelCapabilities(profile, model) {
  if (!profile || typeof profile !== 'object') return [];
  const key = typeof model === 'string' ? model.trim() : '';
  const override = _ownRecordValue(profile.modelCapabilities, key);
  if (Array.isArray(override)) return override;
  return Array.isArray(profile.capabilities) ? profile.capabilities : [];
}

/**
 * BLOCK-456 — 模型级上下文窗口解析单源：显式覆写 > 渠道 fallback。
 * 覆写非法值（非正数）回落 fallback，不静默用坏值；旧档案零行为变化。
 */
function resolveModelContextWindow(profile, model) {
  if (!profile || typeof profile !== 'object') return undefined;
  const key = typeof model === 'string' ? model.trim() : '';
  const pref = _ownRecordValue(profile.modelPreferences, key);
  const override = pref && typeof pref === 'object' ? pref.contextWindow : undefined;
  if (typeof override === 'number' && Number.isFinite(override) && override > 0) return Math.round(override);
  const fallback = profile.contextWindow;
  return typeof fallback === 'number' && Number.isFinite(fallback) && fallback > 0 ? Math.round(fallback) : undefined;
}

/**
 * BLOCK-456 — 模型级思考默认档解析单源：显式覆写 > 渠道 defaultThinkingLevel。
 * 只认已知三档；非法覆写回落 fallback。
 */
function resolveModelThinkingDefault(profile, model) {
  if (!profile || typeof profile !== 'object') return undefined;
  const key = typeof model === 'string' ? model.trim() : '';
  const pref = _ownRecordValue(profile.modelPreferences, key);
  const override = pref && typeof pref === 'object' ? pref.thinkingLevel : undefined;
  if (THINKING_LEVELS.includes(override)) return override;
  return THINKING_LEVELS.includes(profile.defaultThinkingLevel) ? profile.defaultThinkingLevel : undefined;
}

/**
 * BLOCK-455 — 模型名启发式推断（连接测试发现模型时预填 modelCapabilities 用）。
 * 宁缺勿滥：推断结果在 UI 可见可纠；向量系不是聊天模型，只返回 embedding。
 * BLOCK-518 收窄 — 声明面退役后推断只产 embedding/tools 两值（vision/reasoning
 * 不再是声明位，多模态/思考能力由上游实测，诚实报错）。
 */
function inferModelCapabilities(modelName) {
  const name = typeof modelName === 'string' ? modelName.trim().toLowerCase() : '';
  if (!name) return ['tools'];
  if (/embed|bge|gte-|(?:^|[-_])m3(?:$|[-_])/.test(name)) return ['embedding'];
  return ['tools'];
}

/**
 * BLOCK-455 — 角色绑定值解析：`profileId::encodeURIComponent(model)` 对；
 * 裸 profileId = 渠道默认模型（向后兼容）。与前端 modelChoiceId 同形。
 */
function parseModelBinding(value) {
  const raw = typeof value === 'string' ? value.trim() : '';
  const separator = raw.indexOf('::');
  if (separator < 0) return { profileId: raw, model: undefined };
  const encoded = raw.slice(separator + 2);
  let model;
  try {
    model = decodeURIComponent(encoded);
  } catch {
    model = encoded;
  }
  return { profileId: raw.slice(0, separator).trim(), model: model || undefined };
}

function normalizeModelProfile(input, index = 0) {
  if (!input || typeof input !== 'object') return null;
  const provider = _cleanString(input.provider) || 'deepseek';
  const model = _cleanString(input.model);
  if (!model) return null;
  const defaultModel = _cleanString(input.defaultModel) || model;
  const id = _cleanString(input.id) || `${provider}-${model}-${index + 1}`;
  // item106 — 内置厂商预设引用：仅合法字符串透传，老 profile 无此字段零变化。
  // 凭据始终只走 credentialRef → credential store，apiKey 不进 profile。
  const presetId = _cleanString(input.presetId);
  const inferredCapabilities = inferCapabilities(provider);
  const capabilities = _uniqueKnown(input.capabilities, MODEL_CAPABILITIES);
  const roles = _uniqueKnown(input.roles, MODEL_ROLES);
  const parameters = input.parameters && typeof input.parameters === 'object' && !Array.isArray(input.parameters)
    ? { ...input.parameters }
    : {};
  const normalized = {
    schemaVersion: MODEL_PROFILE_SCHEMA_VERSION,
    id,
    label: _cleanString(input.label) || model,
    provider,
    protocol: _cleanString(input.protocol) || inferProtocol(provider),
    model,
    defaultModel,
    credentialRef: _cleanString(input.credentialRef) || `provider:${provider.replace(/-vision$/, '')}`,
    capabilities: capabilities.length ? capabilities : inferredCapabilities,
    roles,
    parameters,
  };
  if (presetId) normalized.presetId = presetId;
  const baseUrl = _cleanString(input.baseUrl);
  if (baseUrl) normalized.baseUrl = baseUrl.replace(/\/$/, '');
  const contextWindow = typeof input.contextWindow === 'number' && input.contextWindow > 0
    ? Math.round(input.contextWindow)
    : undefined;
  if (contextWindow !== undefined) normalized.contextWindow = contextWindow;
  // BLOCK-224 — 选择器治理：默认可见；thinking 默认档只接受已知三档（非法值丢弃）。
  if (input.visible === false) normalized.visible = false;
  if (THINKING_LEVELS.includes(input.defaultThinkingLevel)) {
    normalized.defaultThinkingLevel = input.defaultThinkingLevel;
  }
  // BLOCK-455 — 模型级能力覆写：只存显式条目；未知能力位丢弃；显式空数组有意义（该模型无任何能力）。
  // BLOCK-518 销账 — 收窄后为空的物化条目整条清除（vision/reasoning 位失去载体，
  // BLOCK-518 批量清除包转型并入本归一：一次性清全部失去声明位的物化覆写）。
  if (input.modelCapabilities && typeof input.modelCapabilities === 'object' && !Array.isArray(input.modelCapabilities)) {
    const entries = Object.entries(input.modelCapabilities)
      .map(([model, caps]) => [_cleanString(model), caps])
      .filter(([model, caps]) => model && Array.isArray(caps))
      .map(([model, caps]) => [model, _uniqueKnown(caps, MODEL_CAPABILITIES), caps.length])
      .filter(([, caps, originalLength]) => caps.length > 0 || originalLength === 0);
    if (entries.length) {
      normalized.modelCapabilities = Object.fromEntries(
        entries.map(([model, caps]) => [model, caps])
      );
    }
  }
  // BLOCK-456 — 模型级偏好覆写：contextWindow 正整数 round / thinkingLevel 已知三档；
  // 消毒后空条目丢弃；未知键丢弃。渠道级 fallback 字段照旧保留（零迁移）。
  if (input.modelPreferences && typeof input.modelPreferences === 'object' && !Array.isArray(input.modelPreferences)) {
    const entries = Object.entries(input.modelPreferences)
      .map(([model, pref]) => [_cleanString(model), pref && typeof pref === 'object' && !Array.isArray(pref) ? pref : null])
      .filter(([model, pref]) => model && pref)
      .map(([model, pref]) => {
        const clean = {};
        if (typeof pref.contextWindow === 'number' && Number.isFinite(pref.contextWindow) && pref.contextWindow > 0) {
          clean.contextWindow = Math.round(pref.contextWindow);
        }
        if (THINKING_LEVELS.includes(pref.thinkingLevel)) clean.thinkingLevel = pref.thinkingLevel;
        return [model, clean];
      })
      .filter(([, clean]) => Object.keys(clean).length > 0);
    if (entries.length) normalized.modelPreferences = Object.fromEntries(entries);
  }
  return normalized;
}

function legacyPresetToProfile(preset, index = 0) {
  if (!preset || typeof preset !== 'object') return null;
  return normalizeModelProfile(
    {
      ...preset,
      protocol: preset.protocol || inferProtocol(preset.provider),
      capabilities: preset.capabilities || inferCapabilities(preset.provider),
    },
    index
  );
}

function normalizeModelProfiles(settings) {
  const source = settings && typeof settings === 'object' ? settings : {};
  const supplied = Array.isArray(source.model_profiles) ? source.model_profiles : [];
  const legacy = Array.isArray(source.chat_model_presets) ? source.chat_model_presets : [];
  const candidates = supplied.length ? supplied : legacy.map(legacyPresetToProfile);
  const profiles = [];
  const ids = new Set();
  for (const candidate of candidates) {
    const profile = normalizeModelProfile(candidate, profiles.length);
    if (!profile || ids.has(profile.id)) continue;
    profiles.push(profile);
    ids.add(profile.id);
  }
  // Defaults are a first-run / legacy migration aid only. Once a caller saves
  // explicit ModelProfiles, that list is authoritative: silently adding cloud
  // models would make the model-management UI lie about what is configured.
  // BLOCK-518 — 注入按能力位首位挑选；能力位为空的默认档案（dashscope-vision）跳过。
  if (supplied.length) return profiles;
  for (const defaultProfile of DEFAULT_MODEL_PROFILES) {
    const capability = defaultProfile.capabilities[0];
    if (capability && !profiles.some((profile) => profile.capabilities.includes(capability))) {
      profiles.push(normalizeModelProfile(defaultProfile));
      ids.add(defaultProfile.id);
    }
  }
  return profiles;
}

function normalizeRoleBindings(settings, profiles) {
  const source = settings && typeof settings === 'object' ? settings : {};
  const supplied = source.model_role_bindings && typeof source.model_role_bindings === 'object'
    ? source.model_role_bindings
    : {};
  const activeChatId = _cleanString(source.active_chat_model_id);
  const byId = new Map(profiles.map((profile) => [profile.id, profile]));
  const bindings = {};
  for (const role of MODEL_ROLES) {
    const requested = _cleanString(supplied[role]) || (role === 'chat' ? activeChatId : undefined);
    const capability = ROLE_CAPABILITY[role];
    // An explicit binding is configuration truth, even when invalid. Preserve
    // it so resolution returns a visible diagnostic instead of silently using
    // another model for the task.
    if (requested) {
      bindings[role] = requested;
      continue;
    }
    const defaultId = DEFAULT_MODEL_ROLE_BINDINGS[role];
    const defaultProfile = byId.get(defaultId);
    // BLOCK-455 — 回退挑选按渠道默认模型的解析能力（模型级覆写优先）。
    // BLOCK-518 — 无能力门角色（chat 族/vision 槽位）回退确定性绑定：
    // 默认档案在位用默认档案，否则首个档案；有门角色仍按能力位挑选。
    const fallback = !capability
      ? (defaultProfile || profiles[0])
      : (defaultProfile && resolveModelCapabilities(defaultProfile, defaultProfile.model).includes(capability)
        ? defaultProfile
        : profiles.find((profile) => resolveModelCapabilities(profile, profile.model).includes(capability)));
    if (fallback) bindings[role] = fallback.id;
  }
  return bindings;
}

function normalizeFallbackBindings(settings) {
  const source = settings && typeof settings === 'object' ? settings : {};
  const supplied = source.model_fallback_bindings && typeof source.model_fallback_bindings === 'object'
    ? source.model_fallback_bindings
    : {};
  const bindings = {};
  for (const role of MODEL_ROLES) {
    const values = Array.isArray(supplied[role]) ? supplied[role] : [];
    const ids = [...new Set(values.map(_cleanString).filter(Boolean))];
    if (ids.length) bindings[role] = ids;
  }
  return bindings;
}

function normalizeModelConfig(settings) {
  const profiles = normalizeModelProfiles(settings);
  const config = {
    schemaVersion: MODEL_PROFILE_SCHEMA_VERSION,
    profiles,
    roleBindings: normalizeRoleBindings(settings, profiles),
    fallbackEnabled: settings && settings.model_fallback_enabled === true,
    fallbackBindings: normalizeFallbackBindings(settings),
  };
  return { ...config, diagnostics: validateModelConfig(config) };
}

function validateModelConfig(config) {
  const diagnostics = [];
  const profiles = config && Array.isArray(config.profiles) ? config.profiles : [];
  const roleBindings = config && config.roleBindings && typeof config.roleBindings === 'object'
    ? config.roleBindings
    : {};
  const fallbackBindings = config && config.fallbackBindings && typeof config.fallbackBindings === 'object'
    ? config.fallbackBindings
    : {};
  const byId = new Map(profiles.map((profile) => [profile.id, profile]));

  for (const role of MODEL_ROLES) {
    // BLOCK-455 — 绑定值支持 渠道::模型 对；能力校验按解析出的模型能力。
    const binding = parseModelBinding(_ownRecordValue(roleBindings, role));
    const profileId = binding.profileId;
    if (!profileId) {
      diagnostics.push({
        code: 'model_role_unbound',
        role,
        message: `模型角色尚未绑定: ${role}`,
      });
      continue;
    }
    const profile = byId.get(profileId);
    if (!profile) {
      diagnostics.push({
        code: 'model_profile_not_found',
        role,
        profileId,
        message: `模型角色 ${role} 绑定了不存在的配置: ${profileId}`,
      });
      continue;
    }
    const capability = ROLE_CAPABILITY[role];
    const boundModel = binding.model || profile.model;
    // BLOCK-518 — 能力门收敛：null 门（chat 族/vision 槽位）不校验。
    if (capability && !resolveModelCapabilities(profile, boundModel).includes(capability)) {
      diagnostics.push({
        code: 'model_capability_mismatch',
        role,
        profileId,
        model: boundModel,
        requiredCapability: capability,
        message: `模型 ${profile.label}（${boundModel}）不支持 ${capability} 能力（任务角色: ${role}）`,
      });
    }

    for (const fallbackId of fallbackBindings[role] || []) {
      const fallbackBinding = parseModelBinding(fallbackId);
      const fallback = byId.get(fallbackBinding.profileId);
      if (fallbackBinding.profileId === profileId && (fallbackBinding.model || undefined) === (binding.model || undefined)) {
        diagnostics.push({
          code: 'model_fallback_matches_primary',
          role,
          profileId: fallbackId,
          message: `模型角色 ${role} 的 fallback 与主模型相同: ${fallbackId}`,
        });
      } else if (!fallback) {
        diagnostics.push({
          code: 'model_fallback_not_found',
          role,
          profileId: fallbackId,
          message: `模型角色 ${role} 的 fallback 不存在: ${fallbackId}`,
        });
      } else if (capability && !resolveModelCapabilities(fallback, fallbackBinding.model || fallback.model).includes(capability)) {
        diagnostics.push({
          code: 'model_fallback_capability_mismatch',
          role,
          profileId: fallbackId,
          requiredCapability: capability,
          message: `Fallback 模型 ${fallback.label} 不支持 ${capability} 能力（任务角色: ${role}）`,
        });
      }
    }
  }
  return diagnostics;
}

function resolveModelProfile(config, role, requestedId) {
  if (!MODEL_ROLES.includes(role)) {
    return { error: 'unknown_model_role', message: `未知模型角色: ${role}` };
  }
  const profiles = config && Array.isArray(config.profiles) ? config.profiles : [];
  // BLOCK-455 — 绑定/请求 id 支持 渠道::模型 对；裸 id = 渠道默认模型。
  const binding = parseModelBinding(_cleanString(requestedId) || _ownRecordValue(config && config.roleBindings, role));
  const profile = profiles.find((candidate) => candidate.id === binding.profileId);
  if (!profile) {
    return { error: 'model_profile_not_found', message: `模型配置不存在: ${binding.profileId || role}` };
  }
  const model = binding.model || profile.model;
  const capabilities = resolveModelCapabilities(profile, model);
  const required = ROLE_CAPABILITY[role];
  // BLOCK-518 — 能力门收敛：null 门（chat 族/vision 槽位）不校验。
  if (required && !capabilities.includes(required)) {
    return {
      error: 'model_capability_mismatch',
      message: `模型 ${profile.label}（${model}）不支持 ${required} 能力（任务角色: ${role}）`,
      profile,
      model,
      capabilities,
      requiredCapability: required,
    };
  }
  return { profile, model, capabilities, requiredCapability: required };
}

module.exports = {
  MODEL_PROFILE_SCHEMA_VERSION,
  MODEL_CAPABILITIES,
  MODEL_ROLES,
  ROLE_CAPABILITY,
  THINKING_LEVELS,
  DEFAULT_MODEL_PROFILES,
  DEFAULT_MODEL_ROLE_BINDINGS,
  inferProtocol,
  inferCapabilities,
  resolveModelCapabilities,
  resolveModelContextWindow,
  resolveModelThinkingDefault,
  inferModelCapabilities,
  parseModelBinding,
  normalizeModelProfile,
  legacyPresetToProfile,
  normalizeFallbackBindings,
  normalizeModelConfig,
  validateModelConfig,
  resolveModelProfile,
};
