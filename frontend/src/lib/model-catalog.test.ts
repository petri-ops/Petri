import { describe, expect, it } from 'vitest';
import {
  EMPTY_MODEL_CATALOG,
  buildModelGroups,
  catalogSummary,
  formatContextWindow,
  isSelectableRow,
  modelAvailability,
  preferredRowForGroup,
} from './model-catalog';
import type { ChatModelPreset } from '@/hooks/useAiSettings';

function preset(overrides: Partial<ChatModelPreset> = {}): ChatModelPreset {
  return {
    id: 'profile-a::model-a',
    label: 'DeepSeek',
    provider: 'anthropic',
    model: 'model-a',
    endpointProfileId: 'profile-a',
    ...overrides,
  };
}

describe('modelAvailability', () => {
  it('缺密钥的已知 provider 标记为 missing_credential（不可选）', () => {
    const result = modelAvailability(preset(), {
      ...EMPTY_MODEL_CATALOG,
      credentialStatus: { anthropic: false },
    });
    expect(result.availability).toBe('missing_credential');
    expect(result.reason).toBe('未配置密钥');
    expect(isSelectableRow({ preset: preset(), ...result })).toBe(false);
  });

  it('自定义 provider 不受凭据布尔门控（本地端点可能无需 Key）', () => {
    const result = modelAvailability(preset({ provider: 'openai-compatible' }), {
      ...EMPTY_MODEL_CATALOG,
      credentialStatus: { 'openai-compatible': false },
    });
    expect(result.availability).toBe('ready');
  });

  it('发现失败标记为 discovery_failed 但仍可选（回退到默认模型）', () => {
    const result = modelAvailability(preset(), {
      ...EMPTY_MODEL_CATALOG,
      discoveryErrors: { 'profile-a': 'HTTP 500' },
    });
    expect(result.availability).toBe('discovery_failed');
    expect(isSelectableRow({ preset: preset(), ...result })).toBe(true);
  });
});

describe('buildModelGroups', () => {
  it('隐藏模型不进选择器；其余按供应商分组并保留顺序', () => {
    const groups = buildModelGroups(
      [
        preset({ id: 'a1', model: 'a1' }),
        preset({ id: 'a2', model: 'a2', visible: false }),
        preset({ id: 'b1', model: 'b1', endpointProfileId: 'profile-b', label: 'Other' }),
      ],
      EMPTY_MODEL_CATALOG
    );
    expect(groups).toHaveLength(2);
    expect(groups[0].rows.map((row) => row.preset.model)).toEqual(['a1']);
    expect(groups[1].supplier).toBe('Other');
  });

  it('preferredRowForGroup 跳过禁用行，优先当前/上次/默认', () => {
    const group = buildModelGroups(
      [preset({ id: 'ready', model: 'ready' }), preset({ id: 'locked', model: 'locked' })],
      { ...EMPTY_MODEL_CATALOG, credentialStatus: { anthropic: false } }
    )[0];
    // 两条都因缺密钥被禁用 → 无首选
    expect(preferredRowForGroup(group, 'ready')).toBeUndefined();
  });
});

describe('catalogSummary', () => {
  it('加载中 / 发现失败降级 / 空态 / 就绪四态', () => {
    expect(catalogSummary({ ...EMPTY_MODEL_CATALOG, loading: true }, []).level).toBe('loading');
    const groups = buildModelGroups([preset()], EMPTY_MODEL_CATALOG);
    expect(
      catalogSummary({ ...EMPTY_MODEL_CATALOG, discoveryErrors: { 'profile-a': 'x' } }, groups)
    ).toEqual({ level: 'degraded', text: '1 个渠道的模型列表加载失败（已回退到默认模型）' });
    expect(catalogSummary(EMPTY_MODEL_CATALOG, []).level).toBe('empty');
    expect(catalogSummary(EMPTY_MODEL_CATALOG, groups).level).toBe('ok');
  });

  it('隐藏导致的空集合给出可读空态', () => {
    const groups = buildModelGroups([preset({ visible: false })], EMPTY_MODEL_CATALOG);
    expect(groups).toHaveLength(0);
    expect(catalogSummary(EMPTY_MODEL_CATALOG, groups).text).toContain('没有可用模型');
  });
});

describe('formatContextWindow', () => {
  it('按 K/M 量级格式化', () => {
    expect(formatContextWindow(128000)).toBe('128K 上下文');
    expect(formatContextWindow(1000000)).toBe('1M 上下文');
    expect(formatContextWindow(undefined)).toBe('');
  });
});

// item105 HK-01 — 按厂商分组 + 去重：根因是原 buildModelGroups 按 endpointProfileId
// 分组，多厂商模型挂同一中转端点被塞进以端点 label 命名的同一组（豆包混进 DeepSeek）。
describe('item105 按厂商分组 + 去重', () => {
  it('豆包模型不再混入 DeepSeek 组；同厂商多端点合并为一组', () => {
    const groups = buildModelGroups(
      [
        preset({ id: 'p1::deepseek-chat', model: 'deepseek-chat', endpointProfileId: 'p1', label: 'DeepSeek' }),
        preset({ id: 'p1::doubao-seedance-2-5-flash', model: 'doubao-seedance-2-5-flash', endpointProfileId: 'p1', label: 'DeepSeek' }),
        preset({ id: 'p2::deepseek-reasoner', model: 'deepseek-reasoner', endpointProfileId: 'p2', label: '中转端点' }),
      ],
      EMPTY_MODEL_CATALOG,
    );
    expect(groups.map((group) => group.supplier)).toEqual(['DeepSeek', '豆包']);
    expect(groups[0].rows.map((row) => row.preset.model)).toEqual(['deepseek-chat', 'deepseek-reasoner']);
    expect(groups[1].rows.map((row) => row.preset.model)).toEqual(['doubao-seedance-2-5-flash']);
  });

  it('同一 model 名只留一条，保留信息最全的 preset', () => {
    const groups = buildModelGroups(
      [
        preset({ id: 'p1::deepseek-chat', model: 'deepseek-chat', endpointProfileId: 'p1', label: 'DeepSeek' }),
        preset({
          id: 'p2::deepseek-chat',
          model: 'deepseek-chat',
          endpointProfileId: 'p2',
          label: 'DeepSeek',
          contextWindow: 65536,
          defaultThinkingLevel: 'high',
          capabilities: ['chat', 'reasoning'],
          lastSelectedModel: 'deepseek-chat',
        }),
      ],
      EMPTY_MODEL_CATALOG,
    );
    expect(groups).toHaveLength(1);
    expect(groups[0].rows).toHaveLength(1);
    expect(groups[0].rows[0].preset.id).toBe('p2::deepseek-chat');
    expect(groups[0].rows[0].preset.contextWindow).toBe(65536);
  });

  it('activeModelId 命中的重复项优先保留，不丢当前选择', () => {
    const groups = buildModelGroups(
      [
        preset({ id: 'p1::deepseek-chat', model: 'deepseek-chat', endpointProfileId: 'p1', label: 'DeepSeek', contextWindow: 65536 }),
        preset({ id: 'p2::deepseek-chat', model: 'deepseek-chat', endpointProfileId: 'p2', label: 'DeepSeek' }),
      ],
      EMPTY_MODEL_CATALOG,
      'p2::deepseek-chat',
    );
    expect(groups[0].rows[0].preset.id).toBe('p2::deepseek-chat');
  });

  it('group.key 按厂商稳定派生，与端点 id 解耦', () => {
    const byEndpoint = buildModelGroups(
      [preset({ id: 'x', model: 'deepseek-chat', endpointProfileId: 'endpoint-a', label: 'DeepSeek' })],
      EMPTY_MODEL_CATALOG,
    );
    const byOtherEndpoint = buildModelGroups(
      [preset({ id: 'y', model: 'deepseek-chat', endpointProfileId: 'endpoint-b', label: 'DeepSeek' })],
      EMPTY_MODEL_CATALOG,
    );
    expect(byEndpoint[0].key).toBe('deepseek');
    expect(byOtherEndpoint[0].key).toBe(byEndpoint[0].key);
  });
});
