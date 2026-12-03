/**
 * HK-01 / item106 —— 内置厂商预设库契约（红→绿先行）。
 *
 * 覆盖：①预设库结构合法（revision / 必填字段 / baseUrl 合法 / 厂商覆盖 / 无 key 泄露）；
 * ②presetId 解析（模板默认值合并、用户覆写优先、老 profile 零变化）；
 * ③解析结果不含任何 apiKey 字段。
 */
import { describe, expect, it } from 'vitest';
import {
  PROVIDER_PRESETS,
  buildProfileFromPreset,
  findProviderPreset,
  resolvePresetProfile,
  type ModelProviderPreset,
} from './model-provider-presets';

const SECRET_PATTERN = /(sk-[a-z0-9]{16,}|api[_-]?key\s*[:=]\s*['"][^'"]+|bearer\s+[a-z0-9._-]{20,})/i;

describe('item106 预设库结构', () => {
  it('带 schemaVersion / revision，且 revision 为正整数', () => {
    expect(PROVIDER_PRESETS.schemaVersion).toBe(1);
    expect(Number.isInteger(PROVIDER_PRESETS.revision)).toBe(true);
    expect(PROVIDER_PRESETS.revision).toBeGreaterThan(0);
  });

  it('每个模板必填字段齐全且合法', () => {
    const ids = new Set<string>();
    for (const preset of PROVIDER_PRESETS.presets) {
      expect(preset.id, 'id 必填').toBeTruthy();
      expect(ids.has(preset.id), `id 唯一: ${preset.id}`).toBe(false);
      ids.add(preset.id);
      expect(preset.name, `${preset.id} name 必填`).toBeTruthy();
      expect(['api-key', 'coding-plan', 'none']).toContain(preset.authType);
      expect(['openai-compatible', 'anthropic']).toContain(preset.provider);
      expect(['openai-compatible', 'anthropic-messages', 'dashscope-native', 'ollama']).toContain(preset.protocol);
      expect(preset.baseUrl, `${preset.id} baseUrl 必填`).toBeTruthy();
      const url = new URL(preset.baseUrl);
      expect(['http:', 'https:']).toContain(url.protocol);
      if (preset.keyManagementUrl) {
        expect(new URL(preset.keyManagementUrl).protocol).toBe('https:');
      }
      expect(preset.models.length, `${preset.id} models 非空`).toBeGreaterThan(0);
      expect(preset.models.includes(preset.defaultModel), `${preset.id} defaultModel 在 models 内`).toBe(true);
      expect(preset.logoKey, `${preset.id} logoKey 必填`).toBeTruthy();
      expect(Array.isArray(preset.defaultRoles)).toBe(true);
      expect(preset.defaultContextWindow).toBeGreaterThan(0);
    }
  });

  it('覆盖 Petri 主流厂商（DeepSeek / 火山方舟 / 智谱 / 千问 / OpenAI / Anthropic / Ollama / Kimi / MiniMax / OpenRouter）', () => {
    const ids = PROVIDER_PRESETS.presets.map((preset) => preset.id);
    for (const required of [
      'deepseek', 'volcengine-ark', 'zhipu', 'qwen', 'openai', 'anthropic',
      'ollama-local', 'moonshot-kimi', 'minimax', 'openrouter',
    ]) {
      expect(ids, `缺预设 ${required}`).toContain(required);
    }
  });

  it('预设库不硬编码任何 apiKey（无 sk-* / Bearer / key= 字面量）', () => {
    const serialized = JSON.stringify(PROVIDER_PRESETS);
    expect(SECRET_PATTERN.test(serialized)).toBe(false);
    expect(Object.keys(PROVIDER_PRESETS).some((key) => /apikey|secret|token/i.test(key))).toBe(false);
    for (const preset of PROVIDER_PRESETS.presets) {
      expect(Object.keys(preset).some((key) => /^(apiKey|secret|token)$/i.test(key))).toBe(false);
    }
  });
});

describe('item106 presetId 解析（模板继承 + 覆写优先 + 老 profile 兼容）', () => {
  const deepseek = findProviderPreset('deepseek') as ModelProviderPreset;

  it('findProviderPreset 命中/未命中', () => {
    expect(findProviderPreset('deepseek')?.id).toBe('deepseek');
    expect(findProviderPreset('not-a-real-preset')).toBeUndefined();
  });

  it('选模板即生成完整可用 profile：继承 baseUrl/protocol/model/能力/角色/上下文，并记录 presetId', () => {
    const profile = buildProfileFromPreset('deepseek', { id: 'preset-deepseek-1' });
    expect(profile).not.toBeNull();
    expect(profile?.presetId).toBe('deepseek');
    expect(profile?.id).toBe('preset-deepseek-1');
    expect(profile?.provider).toBe(deepseek.provider);
    expect(profile?.protocol).toBe(deepseek.protocol);
    expect(profile?.baseUrl).toBe(deepseek.baseUrl);
    expect(profile?.model).toBe(deepseek.defaultModel);
    expect(profile?.defaultModel).toBe(deepseek.defaultModel);
    expect(profile?.capabilities).toEqual(deepseek.defaultCapabilities);
    expect(profile?.roles).toEqual(deepseek.defaultRoles);
    expect(profile?.contextWindow).toBe(deepseek.defaultContextWindow);
    expect(profile?.credentialRef).toContain('credential:');
    expect(Object.keys(profile || {}).some((key) => /apikey/i.test(key))).toBe(false);
  });

  it('用户覆写优先：model / baseUrl / capabilities / roles / contextWindow 不被模板覆盖', () => {
    const profile = buildProfileFromPreset('deepseek', {
      id: 'preset-deepseek-2',
      model: 'my-custom-model',
      baseUrl: 'http://localhost:1234/v1',
      capabilities: ['tools', 'embedding'],
      roles: ['embedding'],
      contextWindow: 999999,
    });
    expect(profile?.model).toBe('my-custom-model');
    expect(profile?.baseUrl).toBe('http://localhost:1234/v1');
    expect(profile?.capabilities).toEqual(['tools', 'embedding']);
    expect(profile?.roles).toEqual(['embedding']);
    expect(profile?.contextWindow).toBe(999999);
    // 未覆写字段仍继承模板
    expect(profile?.provider).toBe(deepseek.provider);
    expect(profile?.protocol).toBe(deepseek.protocol);
  });

  it('未知 presetId 返回 null，不生成半残 profile', () => {
    expect(buildProfileFromPreset('not-a-real-preset', { id: 'p3' })).toBeNull();
  });

  it('老 profile（无 presetId）原样返回，引用不变', () => {
    const legacy = {
      id: 'old-1', label: 'Old API', provider: 'openai-compatible', model: 'legacy-model',
      baseUrl: 'https://old.example.com/v1', capabilities: ['tools'],
    };
    expect(resolvePresetProfile(legacy)).toBe(legacy);
  });

  it('带 presetId 的瘦 profile 由模板补齐缺省，显式字段优先', () => {
    const slim = {
      id: 'preset-deepseek-3', presetId: 'deepseek', provider: 'openai-compatible',
      model: 'user-picked-model', baseUrl: 'https://user.example.com/v1',
    } as Parameters<typeof resolvePresetProfile>[0] & { presetId: string };
    const resolved = resolvePresetProfile(slim) as Record<string, unknown>;
    // 显式字段优先
    expect(resolved.model).toBe('user-picked-model');
    expect(resolved.baseUrl).toBe('https://user.example.com/v1');
    // 模板补齐
    expect(resolved.protocol).toBe(deepseek.protocol);
    expect(resolved.label).toBe(deepseek.name);
    expect(resolved.contextWindow).toBe(deepseek.defaultContextWindow);
    expect(resolved.presetId).toBe('deepseek');
  });

  it('未知 presetId 的 profile 原样返回（fail-open，不破坏老数据）', () => {
    const unknown = { id: 'p4', presetId: 'gone-preset', model: 'm', provider: 'openai-compatible' };
    expect(resolvePresetProfile(unknown)).toBe(unknown);
  });
});
