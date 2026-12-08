/**
 * W7-05 — 决策模型 apiKey 不得明文落盘，走 credential-store。
 * HK-01 红绿先行：本文件先于实现写；实现前红，实现后绿。
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const decisionConfig = require('../core/petri-server/helpers/decision-config.js');

const ENV_KEYS = ['PETRI_DECISION_CONFIG_PATH', 'PETRI_LOCAL_DATA_DIR', 'LOCAL_DATA_DIR', 'TYPESAFE_API_KEY', 'TYPESAFE_BASE_URL', 'TYPESAFE_MODEL'];

function sandbox(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'w7-05-decision-'));
  const saved = Object.fromEntries(ENV_KEYS.map((k) => [k, process.env[k]]));
  const cfg = path.join(dir, 'decision-config.json');
  process.env.PETRI_DECISION_CONFIG_PATH = cfg;
  process.env.PETRI_LOCAL_DATA_DIR = dir;
  for (const k of ['LOCAL_DATA_DIR', 'TYPESAFE_API_KEY', 'TYPESAFE_BASE_URL', 'TYPESAFE_MODEL']) delete process.env[k];
  t.after(() => {
    for (const k of ENV_KEYS) {
      if (saved[k] === undefined) delete process.env[k];
      else process.env[k] = saved[k];
    }
    fs.rmSync(dir, { recursive: true, force: true });
  });
  return { dir, cfg };
}

test('W7-05 setProvider：apiKey 不进 decision-config.json，凭据库落密文', (t) => {
  const { cfg } = sandbox(t);
  const key = 'sk-w705-secret-0123456789';
  const masked = decisionConfig.setProvider({ baseUrl: 'https://decision.example', apiKey: key, model: 'decision-m' });
  assert.equal(masked.hasKey, true);
  assert.equal(masked.baseUrl, 'https://decision.example');
  const raw = fs.readFileSync(cfg, 'utf8');
  assert.ok(!raw.includes(key), 'decision-config.json 不得含 apiKey 明文');
  assert.equal(JSON.parse(raw).provider.apiKey, undefined, 'provider 不得保留 apiKey 字段');
  const credRaw = fs.readFileSync(path.join(path.dirname(cfg), 'ai-credentials.json'), 'utf8');
  assert.ok(credRaw.includes('enc:v1:'), 'credential-store 必须写密文');
  assert.ok(!credRaw.includes(key), 'credential-store 不得含明文');
  assert.equal(decisionConfig.getProvider().apiKey, key, '读侧仍须拿到可用 key');
});

test('W7-05 存量明文迁移：getProvider 自动收编到凭据库并擦除明文', (t) => {
  const { cfg } = sandbox(t);
  const key = 'legacy-plain-key-xyz';
  fs.writeFileSync(cfg, JSON.stringify({
    version: 1,
    points: {},
    provider: { baseUrl: 'https://legacy.example', apiKey: key, model: 'old-m' },
  }));
  const p = decisionConfig.getProvider();
  assert.equal(p.apiKey, key, '迁移后读侧 key 不变');
  assert.equal(p.baseUrl, 'https://legacy.example');
  const raw = fs.readFileSync(cfg, 'utf8');
  assert.ok(!raw.includes(key), '迁移后 decision-config.json 不得残留明文');
  assert.equal(JSON.parse(raw).provider.apiKey, undefined);
});

test('W7-05 env 种子：TYPESAFE_API_KEY 只进凭据库，不回写明文', (t) => {
  const { cfg } = sandbox(t);
  process.env.TYPESAFE_API_KEY = 'env-key-w705';
  const p = decisionConfig.getProvider();
  assert.equal(p.apiKey, 'env-key-w705');
  assert.ok(!fs.existsSync(cfg) || !fs.readFileSync(cfg, 'utf8').includes('env-key-w705'), 'env 种子不得明文落盘');
  assert.ok(fs.readFileSync(path.join(path.dirname(cfg), 'ai-credentials.json'), 'utf8').includes('enc:v1:'));
});

test('W7-05 clearPointOverrides：清接点覆盖不得丢 provider（key 已外置，元数据仍需保留）', (t) => {
  const { cfg } = sandbox(t);
  decisionConfig.setProvider({ baseUrl: 'https://keep.example', apiKey: 'keep-key', model: 'keep-m' });
  decisionConfig.clearPointOverrides();
  const masked = decisionConfig.getProviderMasked();
  assert.ok(masked, 'provider 元数据须保留');
  assert.equal(masked.baseUrl, 'https://keep.example');
  assert.equal(masked.hasKey, true);
  assert.ok(!fs.readFileSync(cfg, 'utf8').includes('keep-key'));
});
