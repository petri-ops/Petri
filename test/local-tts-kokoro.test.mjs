import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const ROOT = path.resolve('.');
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'petri-kokoro-tts-'));
process.env.PETRI_LOCAL_DATA_DIR = tmpDir;

const ttsCfg = require('../server/helpers/media/local-tts-config');
const ttsModel = require('../server/helpers/media/local-tts-model');
const { speedToSayRate, synthesizeKokoroSpeech, shutdownLocalTtsWorker } = require('../server/helpers/media/local-tts');

test.after(() => {
  shutdownLocalTtsWorker();
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

test('UI-803: local-tts-config clamps speed/speakerId and persists live updates', () => {
  const def = ttsCfg.readLocalTtsConfig();
  assert.equal(def.engine, 'system');
  assert.equal(def.speed, 1.05);

  const saved = ttsCfg.saveLocalTtsConfig({
    engine: 'kokoro',
    speakerId: 999, // clamped fallback to default 3
    speed: 2.8, // clamped to 1.5
    systemVoice: 'bad;voice', // rejected fallback
  });
  assert.equal(saved.engine, 'kokoro');
  assert.equal(saved.speakerId, 3);
  assert.equal(saved.speed, 1.5);
  assert.equal(saved.systemVoice, 'Tingting');
  assert.equal(speedToSayRate(1.0), 185);
  assert.equal(speedToSayRate(1.5), 278);
});

test('UI-803: downloadLocalTtsModel fails closed on sha256 mismatch', async () => {
  const res = await ttsModel.downloadLocalTtsModel(ttsModel.DEFAULT_LOCAL_TTS_MODEL_ID, {
    modelsDir: path.join(tmpDir, 'bad-models'),
    downloadFn: async (_url, target) => {
      fs.writeFileSync(target, Buffer.from('not-the-real-model'));
    },
  });
  assert.equal(res.ok, false);
  assert.equal(res.code, 'sha256_mismatch');
});

test('UI-803: real Kokoro v1.1 int8 resident worker synthesizes 24kHz WAV cold then warm', async () => {
  const devModelDir = path.join(ROOT, '.petri-dev-user-data/data/local-tts-models/kokoro-int8-multi-lang-v1_1');
  if (!fs.existsSync(path.join(devModelDir, 'model.int8.onnx'))) return;

  const cold = await synthesizeKokoroSpeech({
    text: '你好，这是第一句本地神经人声测试。',
    modelDir: devModelDir,
    sid: 3,
    speed: 1.05,
  });
  assert.equal(cold.ok, true);
  assert.equal(cold.provider, 'kokoro');
  assert.equal(cold.warm, false);
  assert.equal(cold.audio.subarray(0, 4).toString('ascii'), 'RIFF');
  assert.equal(cold.audio.subarray(8, 12).toString('ascii'), 'WAVE');
  assert.equal(cold.audio.readUInt32LE(24), 24000);

  const warm = await synthesizeKokoroSpeech({
    text: '第二句复用常驻模型。',
    modelDir: devModelDir,
    sid: 58,
    speed: 1.2,
  });
  assert.equal(warm.ok, true);
  assert.equal(warm.warm, true);
  assert.ok(warm.audio.length > 4000);
});
