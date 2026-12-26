/**
 * Freefall-style speculative early ASR localOnly gate unit tests.
 */
import assert from 'node:assert/strict';
import path from 'node:path';
import test from 'node:test';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(import.meta.dirname, '..');
const { transcribeAudio } = require(path.join(ROOT, 'server/helpers/media/asr-provider.js'));

function makeDummyWav() {
  const buf = Buffer.alloc(64);
  buf.write('RIFF', 0, 'ascii');
  buf.writeUInt32LE(56, 4);
  buf.write('WAVE', 8, 'ascii');
  return buf;
}

test('localOnly=true with provider=deepseek skips without calling fetchImpl', async () => {
  let fetchCalled = false;
  const res = await transcribeAudio({
    buffer: makeDummyWav(),
    filename: 'handsfree-early.wav',
    config: { enabled: true, provider: 'deepseek' },
    localOnly: true,
    getApiKeyFn: () => 'sk-test-key',
    fetchImpl: async () => {
      fetchCalled = true;
      throw new Error('fetch should not be called');
    },
  });
  assert.equal(res.ok, false);
  assert.equal(res.code, 'local_asr_only_skipped');
  assert.equal(fetchCalled, false);
});

test('localOnly=true with provider=chain and failing localFn never falls back to cloud fetchImpl', async () => {
  let fetchCalled = false;
  let localCalled = false;
  const res = await transcribeAudio({
    buffer: makeDummyWav(),
    filename: 'handsfree-early.wav',
    config: { enabled: true, provider: 'chain', provider_chain: ['local', 'deepseek'] },
    localOnly: true,
    localFn: async () => {
      localCalled = true;
      return { ok: false, provider: 'local', code: 'local_asr_unavailable', message: 'model missing' };
    },
    getApiKeyFn: () => 'sk-test-key',
    fetchImpl: async () => {
      fetchCalled = true;
      throw new Error('cloud fallback must be blocked');
    },
  });
  assert.equal(localCalled, true);
  assert.equal(fetchCalled, false);
  assert.equal(res.ok, false);
  assert.equal(res.code, 'local_asr_unavailable');
  assert.equal(res.provider, 'local');
});

test('localOnly=true with working localFn returns local transcription', async () => {
  const res = await transcribeAudio({
    buffer: makeDummyWav(),
    filename: 'handsfree-early.wav',
    config: { enabled: true, provider: 'chain', provider_chain: ['local', 'deepseek'] },
    localOnly: true,
    localFn: async () => ({
      ok: true,
      provider: 'local',
      text: '抢跑转写成功',
      durationMs: 42,
      cost: { requests: 1, bytes: 64 },
    }),
  });
  assert.equal(res.ok, true);
  assert.equal(res.provider, 'local');
  assert.equal(res.text, '抢跑转写成功');
});
