/**
 * HK-01 / item106 —— 后端 profile 归一化对 presetId 的可选透传（红→绿先行）。
 * 红线：老 profile 零变化；未知字段不借机泛滥；presetId 合法字符串才落盘。
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { normalizeModelProfile, normalizeModelConfig } = require('../core/shared-backend/llm-providers/model-profile.js');

test('带 presetId 的 profile 归一化后保留模板引用', () => {
  const profile = normalizeModelProfile({
    id: 'preset-deepseek-1',
    presetId: 'deepseek',
    provider: 'openai-compatible',
    model: 'deepseek-chat',
    credentialRef: 'credential:preset-deepseek-1-openai-compatible',
    capabilities: ['tools'],
  });
  assert.equal(profile.presetId, 'deepseek');
  assert.equal(profile.id, 'preset-deepseek-1');
  assert.equal(profile.provider, 'openai-compatible');
});

test('老 profile（无 presetId）归一化零变化：不凭空生成 presetId', () => {
  const profile = normalizeModelProfile({
    id: 'legacy-1',
    provider: 'openai-compatible',
    model: 'legacy-model',
    baseUrl: 'https://legacy.example.com/v1/',
    capabilities: ['tools'],
  });
  assert.equal(Object.hasOwn(profile, 'presetId'), false);
  assert.equal(profile.baseUrl, 'https://legacy.example.com/v1');
});

test('非法 presetId（非字符串/空串）不落盘；其它字段不受影响', () => {
  const bad = normalizeModelProfile({
    id: 'bad-1', presetId: 123, provider: 'openai-compatible', model: 'm',
  });
  assert.equal(Object.hasOwn(bad, 'presetId'), false);
  const empty = normalizeModelProfile({
    id: 'empty-1', presetId: '   ', provider: 'openai-compatible', model: 'm',
  });
  assert.equal(Object.hasOwn(empty, 'presetId'), false);
});

test('normalizeModelConfig 整链保留 presetId，且不引入 apiKey 字段', () => {
  const config = normalizeModelConfig({
    model_profiles: [{
      id: 'ark-1', presetId: 'volcengine-ark', provider: 'openai-compatible',
      model: 'doubao-seed-1-6', baseUrl: 'https://ark.cn-beijing.volces.com/api/v3',
      credentialRef: 'credential:ark-1-openai-compatible', capabilities: ['tools'],
      apiKey: 'should-not-survive',
    }],
  });
  const profile = config.profiles.find((p) => p.id === 'ark-1');
  assert.equal(profile.presetId, 'volcengine-ark');
  assert.equal(Object.hasOwn(profile, 'apiKey'), false);
});
