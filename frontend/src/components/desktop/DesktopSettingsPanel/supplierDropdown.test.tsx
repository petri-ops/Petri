/**
 * HK-01 / item107 — 供应商下拉集成预设（红→绿先行）。
 * 供应商字段应为下拉（非自由 input），含全部内置预设 + 自定义；
 * 选预设由 buildProfileFromPreset 自动填充（协议/baseUrl/模型），字段可覆写。
 */
import { describe, expect, it } from 'vitest';
import {
  PROVIDER_PRESETS,
  buildProfileFromPreset,
  inferProviderPresetIdByBaseUrl,
  resolveEndpointSupplierLabel,
} from '@/lib/model-provider-presets';

describe('item107 供应商下拉集成预设', () => {
  it('预设库提供全部厂商下拉选项（自定义哨兵由 UI 层追加）', () => {
    const names = PROVIDER_PRESETS.presets.map((preset) => preset.name);
    expect(names.length).toBeGreaterThanOrEqual(16);
    expect(names).toContain('DeepSeek');
    expect(names).toContain('火山方舟（豆包）');
    expect(names).not.toContain('自定义'); // 自定义是 UI 选项，不污染预设库
  });

  it('选预设生成 profile：协议/baseUrl/模型自动填充，presetId 写入', () => {
    const profile = buildProfileFromPreset('deepseek', { id: 'test-1' });
    expect(profile).not.toBeNull();
    expect(profile?.presetId).toBe('deepseek');
    expect(profile?.provider).toBe('openai-compatible');
    expect(profile?.baseUrl).toBeTruthy();
    expect(profile?.model).toBeTruthy();
  });

  it('baseUrl 可覆写：用户传入值优先于模板默认（多 API URL 场景）', () => {
    const custom = 'https://custom.deepseek-proxy.local/v1';
    const profile = buildProfileFromPreset('deepseek', { id: 'test-2', baseUrl: custom });
    expect(profile?.baseUrl).toBe(custom);
  });

  it('自定义哨兵不套预设：buildProfileFromPreset 对未知 id 返回 null', () => {
    expect(buildProfileFromPreset('__custom__')).toBeNull();
  });

  it('旧档案无 presetId 时按 Base URL 匹配预设，保证设置页与聊天选择器展示一致', () => {
    expect(inferProviderPresetIdByBaseUrl('https://api.deepseek.com/')).toBe('deepseek');
    expect(inferProviderPresetIdByBaseUrl('https://ark.cn-beijing.volces.com/api/v3')).toBe('volcengine-ark');
    expect(inferProviderPresetIdByBaseUrl('http://127.0.0.1:3425/v1')).toBeUndefined();
    expect(resolveEndpointSupplierLabel({
      provider: 'openai-compatible',
      label: 'Ark（创作生成：图/视频/3D）',
      baseUrl: 'https://ark.cn-beijing.volces.com/api/v3',
    })).toBe('火山方舟（豆包）');
    expect(resolveEndpointSupplierLabel({
      provider: 'openai-compatible',
      label: 'Magpie',
      baseUrl: 'http://127.0.0.1:3425/v1',
    })).toBe('Magpie');
  });
});
