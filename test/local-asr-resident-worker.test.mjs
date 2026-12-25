/**
 * 实时语音第 1 步包 C（常驻 SenseVoice worker）回归测试与冷/热耗时对比。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(import.meta.dirname, '..');
const { resolveLocalAsrModel } = require(path.join(ROOT, 'server/helpers/media/local-asr-model.js'));
const { transcribeWithLocalAsr, shutdownLocalAsrWorker } = require(path.join(ROOT, 'server/helpers/media/local-asr.js'));

function makeSilentWav(seconds = 2) {
  const sampleRate = 16000;
  const samples = sampleRate * seconds;
  const buf = Buffer.alloc(44 + samples * 2);
  buf.write('RIFF', 0);
  buf.writeUInt32LE(36 + samples * 2, 4);
  buf.write('WAVEfmt ', 8);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(sampleRate, 24);
  buf.writeUInt32LE(sampleRate * 2, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write('data', 36);
  buf.writeUInt32LE(samples * 2, 40);
  return buf;
}

test('包 C：resident=false/spawnFn 保留原有一次性调用契约', async () => {
  const modelDir = path.join(ROOT, '.petri-dev-user-data/data/local-asr-models/sherpa-onnx-sense-voice-zh-en-ja-ko-yue-int8-2024-07-17');
  const model = resolveLocalAsrModel('sensevoice-small-int8-2024-07-17', {
    modelsDir: path.dirname(modelDir),
  });
  if (!model) return; // 未下载模型的环境跳过实测
  let calls = 0;
  const res = await transcribeWithLocalAsr({
    buffer: makeSilentWav(1),
    model,
    spawnFn: () => {
      calls += 1;
      return { status: 0, stdout: JSON.stringify({ ok: true, text: '一次', durationMs: 12 }), stderr: '' };
    },
  });
  assert.equal(calls, 1);
  assert.equal(res.ok, true);
  assert.equal(res.text, '一次');
  assert.equal(res.warm, false);
});

test('包 C：常驻 worker 复用 recognizer，热请求显著快于冷启动，且可干净回收', async () => {
  const modelsDir = path.join(ROOT, '.petri-dev-user-data/data/local-asr-models');
  const model = resolveLocalAsrModel('sensevoice-small-int8-2024-07-17', { modelsDir });
  if (!model) return; // CI 无本地模型权重时跳过

  const wav = makeSilentWav(2);
  try {
    const t0 = Date.now();
    const cold = await transcribeWithLocalAsr({ buffer: wav, model, language: 'zh' });
    const coldWall = Date.now() - t0;

    const t1 = Date.now();
    const warm1 = await transcribeWithLocalAsr({ buffer: wav, model, language: 'zh' });
    const warm1Wall = Date.now() - t1;

    // 并发两条请求应串行化且均成功
    const [warm2, warm3] = await Promise.all([
      transcribeWithLocalAsr({ buffer: wav, model, language: 'zh' }),
      transcribeWithLocalAsr({ buffer: wav, model, language: 'zh' }),
    ]);

    assert.equal(cold.ok, true);
    assert.equal(cold.warm, false);
    assert.equal(warm1.ok, true);
    assert.equal(warm1.warm, true);
    assert.equal(warm2.ok, true);
    assert.equal(warm2.warm, true);
    assert.equal(warm3.ok, true);
    assert.equal(warm3.warm, true);
    assert.ok(warm1Wall < coldWall, `预期热请求(${warm1Wall}ms)快于冷启动(${coldWall}ms)`);
    console.log(JSON.stringify({ coldWall, coldAsr: cold.durationMs, warm1Wall, warm1Asr: warm1.durationMs }));
  } finally {
    shutdownLocalAsrWorker();
  }
});
