'use strict';

/**
 * local-asr-worker.js — BLOCK-519 + 实时语音第 1 步包 C：native 隔离推理子进程。
 *
 * 两种模式（DYLD_LIBRARY_PATH 均在 spawn 时注入，主进程 env 零污染）：
 *  - 默认一次性模式（--model <dir> --wav <file>）：输出单条 JSON 信封后退出；
 *  - 常驻服务模式（--serve）：按 stdin JSONL 收请求、复用 OfflineRecognizer 实例，
 *    省去每次 ~500-620ms 冷加载开销；stdin 关闭即自然退出。
 */
const readline = require('readline');
const { buildLocalRecognizeConfig } = require('./local-asr');

function parseArgs(argv) {
  const pairs = [];
  for (let i = 0; i < argv.length; i += 2) {
    const key = String(argv.at(i) || '').replace(/^--/, '');
    if (key) pairs.push([key, argv.at(i + 1)]);
  }
  return Object.fromEntries(pairs);
}

function loadSherpa() {
  try {
    return { sherpa: require('sherpa-onnx-node'), error: null };
  } catch (error) {
    return { sherpa: null, error };
  }
}

function decodeOnce(sherpa, recognizer, wavPath, language) {
  const wave = sherpa.readWave(wavPath);
  const stream = recognizer.createStream();
  stream.acceptWaveform({ sampleRate: wave.sampleRate, samples: wave.samples });
  recognizer.decode(stream);
  const text = recognizer.getResult(stream).text;
  if (typeof text !== 'string') throw new Error('recognizer 未返回文本');
  return { text, language: language || 'auto' };
}

function runServe() {
  const { sherpa, error } = loadSherpa();
  if (!sherpa) {
    process.stdout.write(`${JSON.stringify({ ready: false, code: 'local_asr_unavailable', message: `sherpa-onnx-node 不可用：${error.message}` })}\n`);
    process.exitCode = 1;
    return;
  }

  let cachedModelDir = '';
  let cachedRecognizer = null;
  const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });

  rl.on('line', (line) => {
    const raw = String(line || '').trim();
    if (!raw) return;
    let req;
    try {
      req = JSON.parse(raw);
    } catch {
      process.stdout.write(`${JSON.stringify({ id: null, ok: false, code: 'local_asr_bad_request', message: '请求不是合法 JSON' })}\n`);
      return;
    }
    const id = req && req.id != null ? req.id : null;
    const modelDir = String((req && req.modelDir) || '');
    const wavPath = String((req && req.wavPath) || '');
    const language = String((req && req.language) || 'auto');
    if (!modelDir || !wavPath) {
      process.stdout.write(`${JSON.stringify({ id, ok: false, code: 'local_asr_invalid_args', message: 'worker 参数缺失' })}\n`);
      return;
    }
    try {
      const startedAt = Date.now();
      const warm = Boolean(cachedRecognizer && cachedModelDir === modelDir);
      if (!warm) {
        cachedRecognizer = new sherpa.OfflineRecognizer(buildLocalRecognizeConfig({ modelDir, language }));
        cachedModelDir = modelDir;
      }
      const result = decodeOnce(sherpa, cachedRecognizer, wavPath, language);
      process.stdout.write(`${JSON.stringify({
        id,
        ok: true,
        text: result.text,
        durationMs: Date.now() - startedAt,
        language: result.language,
        warm,
      })}\n`);
    } catch (err) {
      process.stdout.write(`${JSON.stringify({
        id,
        ok: false,
        code: 'local_asr_failed',
        message: err && err.message ? err.message : 'unknown',
      })}\n`);
    }
  });

  rl.on('close', () => {
    cachedRecognizer = null;
    cachedModelDir = '';
  });
}

function main() {
  if (process.argv.includes('--serve')) {
    runServe();
    return;
  }
  const args = parseArgs(process.argv.slice(2));
  const modelDir = String(args.model || '');
  const wavPath = String(args.wav || '');
  if (!modelDir || !wavPath) {
    process.stdout.write(JSON.stringify({ ok: false, code: 'local_asr_invalid_args', message: 'worker 参数缺失' }));
    process.exitCode = 1;
    return;
  }
  const { sherpa, error } = loadSherpa();
  if (!sherpa) {
    process.stdout.write(JSON.stringify({ ok: false, code: 'local_asr_unavailable', message: `sherpa-onnx-node 不可用：${error.message}` }));
    process.exitCode = 1;
    return;
  }
  try {
    const startedAt = Date.now();
    const recognizer = new sherpa.OfflineRecognizer(buildLocalRecognizeConfig({ modelDir, language: args.language || 'auto' }));
    const result = decodeOnce(sherpa, recognizer, wavPath, args.language || 'auto');
    process.stdout.write(JSON.stringify({
      ok: true,
      text: result.text,
      durationMs: Date.now() - startedAt,
      language: result.language,
    }));
  } catch (err) {
    process.stdout.write(JSON.stringify({ ok: false, code: 'local_asr_failed', message: err && err.message ? err.message : 'unknown' }));
    process.exitCode = 1;
  }
}

if (require.main === module) main();

module.exports = { parseArgs };
