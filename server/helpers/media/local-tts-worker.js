'use strict';

/**
 * local-tts-worker.js — 实时语音第 2B 步：Kokoro OfflineTts 常驻隔离子进程。
 *
 * 与 local-asr-worker.js 同构：
 * - DYLD_LIBRARY_PATH 仅在子进程 spawn 时注入，不污染主进程；
 * - `--serve` 模式按 stdin JSONL 复用 OfflineTts 实例，省去每句 ~680ms 冷加载；
 * - 生成 24kHz 单声道 16bit PCM WAV 写入调用方指定的临时 wavPath（零额外依赖）。
 */
const fs = require('fs');
const path = require('path');
const readline = require('readline');

function buildKokoroTtsConfig(modelDir) {
  return {
    model: {
      kokoro: {
        model: path.join(modelDir, 'model.int8.onnx'),
        voices: path.join(modelDir, 'voices.bin'),
        tokens: path.join(modelDir, 'tokens.txt'),
        lexicon: [
          path.join(modelDir, 'lexicon-us-en.txt'),
          path.join(modelDir, 'lexicon-zh.txt'),
        ].join(','),
      },
      numThreads: 2,
      provider: 'cpu',
      debug: 0,
    },
    ruleFsts: [
      path.join(modelDir, 'phone-zh.fst'),
      path.join(modelDir, 'date-zh.fst'),
      path.join(modelDir, 'number-zh.fst'),
    ].join(','),
  };
}

function encodePcm16WavBuffer(samples, sampleRate) {
  const numSamples = samples.length;
  const dataSize = numSamples * 2;
  const buf = Buffer.alloc(44 + dataSize);
  buf.write('RIFF', 0);
  buf.writeUInt32LE(36 + dataSize, 4);
  buf.write('WAVE', 8);
  buf.write('fmt ', 12);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(sampleRate, 24);
  buf.writeUInt32LE(sampleRate * 2, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write('data', 36);
  buf.writeUInt32LE(dataSize, 40);
  for (let i = 0; i < numSamples; i += 1) {
    const s = Math.max(-1, Math.min(1, samples[i]));
    buf.writeInt16LE(s < 0 ? Math.round(s * 0x8000) : Math.round(s * 0x7fff), 44 + i * 2);
  }
  return buf;
}

function loadSherpa() {
  try {
    return { sherpa: require('sherpa-onnx-node'), error: null };
  } catch (error) {
    return { sherpa: null, error };
  }
}

function runServe() {
  const { sherpa, error } = loadSherpa();
  if (!sherpa || typeof sherpa.OfflineTts !== 'function') {
    process.stdout.write(`${JSON.stringify({
      ready: false,
      code: 'local_tts_unavailable',
      message: `sherpa-onnx-node OfflineTts 不可用：${error ? error.message : 'missing'}`,
    })}\n`);
    process.exitCode = 1;
    return;
  }

  let cachedModelDir = '';
  let cachedTts = null;
  const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });

  rl.on('line', (line) => {
    const raw = String(line || '').trim();
    if (!raw) return;
    let req;
    try {
      req = JSON.parse(raw);
    } catch {
      process.stdout.write(`${JSON.stringify({ id: null, ok: false, code: 'local_tts_bad_request', message: '请求不是合法 JSON' })}\n`);
      return;
    }
    const id = req && req.id != null ? req.id : null;
    const modelDir = String((req && req.modelDir) || '');
    const text = String((req && req.text) || '').trim();
    const wavPath = String((req && req.wavPath) || '');
    const sid = Number.isInteger(Number(req && req.sid)) ? Number(req.sid) : 3;
    const speed = Number.isFinite(Number(req && req.speed)) ? Math.min(1.5, Math.max(0.7, Number(req.speed))) : 1.05;
    if (!modelDir || !text || !wavPath) {
      process.stdout.write(`${JSON.stringify({ id, ok: false, code: 'local_tts_invalid_args', message: 'worker 参数缺失' })}\n`);
      return;
    }
    try {
      const startedAt = Date.now();
      const warm = Boolean(cachedTts && cachedModelDir === modelDir);
      if (!warm) {
        cachedTts = new sherpa.OfflineTts(buildKokoroTtsConfig(modelDir));
        cachedModelDir = modelDir;
      }
      const audio = cachedTts.generate({ text, sid, speed });
      if (!audio || !audio.samples || audio.samples.length === 0) {
        throw new Error('OfflineTts 未生成音频样本');
      }
      const wavBuf = encodePcm16WavBuffer(audio.samples, audio.sampleRate || 24000);
      fs.writeFileSync(wavPath, wavBuf);
      process.stdout.write(`${JSON.stringify({
        id,
        ok: true,
        wavPath,
        sampleRate: audio.sampleRate || 24000,
        bytes: wavBuf.length,
        durationMs: Date.now() - startedAt,
        warm,
      })}\n`);
    } catch (err) {
      process.stdout.write(`${JSON.stringify({
        id,
        ok: false,
        code: 'local_tts_failed',
        message: err && err.message ? err.message : 'unknown',
      })}\n`);
    }
  });

  rl.on('close', () => {
    cachedTts = null;
    cachedModelDir = '';
  });
}

runServe();
