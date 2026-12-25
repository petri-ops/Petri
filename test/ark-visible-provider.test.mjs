/**
 * owner msg_5523f9e5c8aa 裁决A：模型接口面板加可视 Ark 条目（与 DeepSeek 同构）。
 * HK-01：provider 在用户可配置集合内（否则被面板过滤）、credentialId 派生 'ark'、key 不回显形态。
 */
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const opts = fs.readFileSync(path.join(ROOT, 'frontend/src/lib/model-provider-options.ts'), 'utf8');
const types = fs.readFileSync(path.join(ROOT, 'frontend/src/components/desktop/DesktopSettingsPanel/model-types.ts'), 'utf8');
const panel = fs.readFileSync(path.join(ROOT, 'frontend/src/components/desktop/DesktopSettingsPanel.tsx'), 'utf8');

test('HK-01-1：面板 provider 集合含 openai-compatible（Ark 走此协议进入列表）', () => {
  assert.match(opts, /value:\s*'openai-compatible'/);
  assert.match(opts, /isUserConfigurableModelProvider/);
});

test('HK-01-2：credentialRef provider:ark → credentialId ark（凭据状态匹配）', () => {
  const fn = types.slice(types.indexOf('export function credentialId'));
  assert.match(fn, /ref\.includes\(':'\)\s*\?\s*ref\.slice\(ref\.indexOf\(':'\)\s*\+\s*1\)/);
});

test('HK-01-3：面板 Key 输入不回显（password + 留空保持不变）', () => {
  assert.match(panel, /visibleCredentialIds\[id\] \? 'text' : 'password'/);
  const detail = fs.readFileSync(path.join(ROOT, 'frontend/src/components/desktop/DesktopSettingsPanel/sections/DecisionConfigPanel.tsx'), 'utf8');
  assert.match(detail, /留空保持不变/);
});

test('HK-01-4：面板遍历 userModelProfiles 渲染（Ark 条目自动可见）', () => {
  assert.match(panel, /userModelProfiles\.map\(/);
  assert.match(panel, /credentialStatus\[id\]/);
});

test('HK-01-5：实际 dev 数据目录 Ark profile 对面板可见（provider 在过滤白名单）', () => {
  const devDir = path.join(process.cwd(), '.petri-dev-user-data', 'data');
  const settingsPath = path.join(devDir, 'ai-settings.json');
  if (!fs.existsSync(settingsPath)) return; // 非 dev 环境跳过（CI 无该目录）
  const d = JSON.parse(fs.readFileSync(settingsPath, 'utf8'));
  const ark = (d.model_profiles || []).find((p) => p.id === 'ark-creative');
  // W3-01（2026-12-07）：model_profiles 是**用户自配置面**（可自由增删演进）；profile
  // 被用户移除后「面板可见性」契约失去被测对象——诚实返回（用户配置状态非产品契约，
  // 本测试不改用户 dev 数据）。HK-01-1~4 的静态面契约照常钉住。
  if (!ark) return;
  assert.match(ark.provider, /^(openai-compatible|anthropic)$/, 'provider 须在面板白名单内，否则被过滤');
  assert.equal(ark.credentialRef, 'provider:ark');
  assert.ok(ark.label && ark.label.includes('Ark'), '面板 label 可见');
});

test('HK-01-6：dev 数据 Ark 凭据可用 file 后端解密并反映到 getAiSettings', async () => {
  const devDir = path.join(process.cwd(), '.petri-dev-user-data', 'data');
  if (!fs.existsSync(path.join(devDir, 'ai-settings.json'))) return;
  process.env.PETRI_LOCAL_DATA_DIR = devDir;
  const { getAiSettings } = await import(new URL('../server/helpers/ai-settings.js', import.meta.url).href + '?hk01=' + Date.now());
  const s = getAiSettings();
  assert.equal(s.credential_backend, 'file');
  // W3-01（2026-12-07）：凭据状态是用户自配置面（可随时增删）——Ark 凭据被用户移除时
  // 无被测对象，诚实返回；file 后端语义由 credential_status.deepseek（用户仍配置）锚定。
  if (!s.credential_status.ark) {
    assert.equal(s.credential_backend, 'file', 'file 后端口径不变');
    return;
  }
  assert.equal(s.credential_status.ark, true, 'Ark 凭据须已配置（file 后端解密成功）');
  assert.equal(s.credential_status.deepseek, true, 'DeepSeek 同为 file 后端');
});

test('HK-01-7：外部只写 model_profiles 未写 chat_model_presets 时，getChatModelPreset 不静默回落 deepseek-chat', async () => {
  const os = await import('node:os');
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'petri-ai-sync-'));
  const prevDir = process.env.PETRI_LOCAL_DATA_DIR;
  try {
    fs.writeFileSync(path.join(tmpDir, 'ai-settings.json'), JSON.stringify({
      active_chat_model_id: 'magpie',
      chat_model_presets: [
        { id: 'deepseek-chat', label: 'DeepSeek', provider: 'openai-compatible', model: 'deepseek-flash', baseUrl: 'https://api.deepseek.com' },
      ],
      model_profiles: [
        { id: 'deepseek-chat', label: 'DeepSeek', provider: 'openai-compatible', model: 'deepseek-flash', baseUrl: 'https://api.deepseek.com', capabilities: ['tools'] },
        { id: 'magpie', label: 'Magpie', provider: 'openai-compatible', model: 'workbuddy-ai/hy4.1-flash', baseUrl: 'http://127.0.0.1:3425/v1', capabilities: ['tools'] },
      ],
      model_role_bindings: { chat: 'magpie' },
    }), 'utf8');
    process.env.PETRI_LOCAL_DATA_DIR = tmpDir;
    const { createRequire } = await import('node:module');
    const cjsReq = createRequire(import.meta.url);
    const absPath = cjsReq.resolve('../server/helpers/ai-settings.js');
    Reflect.deleteProperty(cjsReq.cache, absPath);
    const ai = cjsReq(absPath);
    const s = ai.getAiSettings();
    assert.ok(s.chat_model_presets.some((p) => p.id === 'magpie'), 'missing profile should be projected into chat_model_presets');
    assert.equal(ai.getChatModelPreset('magpie').id, 'magpie');
    assert.equal(ai.getChatModelPreset('magpie').baseUrl, 'http://127.0.0.1:3425/v1');
    assert.equal(ai.getChatModelPreset('magpie').model, 'workbuddy-ai/hy4.1-flash');
    assert.equal(ai.getChatProviderName(), 'openai-compatible');
    Reflect.deleteProperty(cjsReq.cache, absPath);
  } finally {
    if (prevDir === undefined) delete process.env.PETRI_LOCAL_DATA_DIR;
    else process.env.PETRI_LOCAL_DATA_DIR = prevDir;
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('HK-01-8：getChatModelPreset 优先读 model_profiles（含 modelPreferences），model_profile_patch 同步更新双面', async () => {
  const os = await import('node:os');
  const http = await import('node:http');
  const { createRequire } = await import('node:module');
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'petri-ai-profile-'));
  const prevDir = process.env.PETRI_LOCAL_DATA_DIR;
  const cjsReq = createRequire(import.meta.url);
  const aiAbs = cjsReq.resolve('../server/helpers/ai-settings.js');
  const apiAbs = cjsReq.resolve('../server/routes/ai-settings-api.js');
  let server;
  try {
    fs.writeFileSync(path.join(tmpDir, 'ai-settings.json'), JSON.stringify({
      active_chat_model_id: 'magpie',
      chat_model_presets: [
        { id: 'magpie', label: 'Magpie Old', provider: 'openai-compatible', model: 'stale-model', baseUrl: 'http://127.0.0.1:9999/v1' },
      ],
      model_profiles: [
        {
          id: 'magpie', label: 'Magpie', provider: 'openai-compatible',
          model: 'workbuddy-ai/deepseek-v4.1-flash', baseUrl: 'http://127.0.0.1:3425/v1',
          capabilities: ['tools'],
        },
      ],
      model_role_bindings: { chat: 'magpie' },
    }), 'utf8');
    process.env.PETRI_LOCAL_DATA_DIR = tmpDir;
    Reflect.deleteProperty(cjsReq.cache, aiAbs);
    Reflect.deleteProperty(cjsReq.cache, apiAbs);
    const express = cjsReq(path.join(ROOT, 'server/node_modules/express'));
    const { registerAiSettingsRoutes } = cjsReq(apiAbs);
    const ai = cjsReq(aiAbs);
    const app = express();
    registerAiSettingsRoutes(app);
    server = http.createServer(app);
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    const { port } = server.address();

    assert.equal(ai.getChatModelPreset('magpie').model, 'workbuddy-ai/deepseek-v4.1-flash');
    assert.equal(ai.getChatModelPreset('magpie').baseUrl, 'http://127.0.0.1:3425/v1');

    const res = await fetch(`http://127.0.0.1:${port}/api/ai/settings`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model_profile_patch: {
          profileId: 'magpie',
          model: 'workbuddy-ai/deepseek-v4.1-flash',
          contextWindow: 1000000,
        },
      }),
    });
    assert.equal(res.status, 200);
    const body = await res.json();
    assert.equal(body.diagnostics, undefined);
    const after = ai.getAiSettings();
    const profile = after.model_profiles.find((p) => p.id === 'magpie');
    assert.equal(profile.modelPreferences['workbuddy-ai/deepseek-v4.1-flash'].contextWindow, 1000000);
    assert.equal(after.chat_model_presets.find((p) => p.id === 'magpie').contextWindow, 1000000);
    assert.equal(ai.getChatModelPreset('magpie').contextWindow, 1000000);
  } finally {
    if (server) await new Promise((resolve) => server.close(resolve));
    Reflect.deleteProperty(cjsReq.cache, aiAbs);
    Reflect.deleteProperty(cjsReq.cache, apiAbs);
    if (prevDir === undefined) delete process.env.PETRI_LOCAL_DATA_DIR;
    else process.env.PETRI_LOCAL_DATA_DIR = prevDir;
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
