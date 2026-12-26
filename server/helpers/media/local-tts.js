'use strict';

/**
 * local-tts.js — 实时语音第 2A / 2B 步：本地离线朗读（Kokoro 常驻 worker + macOS /usr/bin/say）。
 *
 * 诚实边界：
 *  - `synthesizeLocalSpeech`：macOS 原生 `/usr/bin/say` 无 shell 调用，支持语速（-r wpm）与音色白名单；
 *  - `synthesizeKokoroSpeech`：复用单实例常驻 worker（闲置 5 分钟自动卸载、崩溃重试 1 次），
 *    24kHz 自然中英人声，zero main-process native pollution；
 *  - `synthesizeSpeechAuto`：现读 `local-tts-config.json`；选中 Kokoro 且模型落盘则走 Kokoro，
 *    否则诚实回落系统朗读（标 `fallback: true`）；零新依赖。
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const readline = require('readline');
const { spawn } = require('child_process');
const { clampSpeed, readLocalTtsConfig } = require('./local-tts-config');
const { resolveLocalTtsModel } = require('./local-tts-model');

const DEFAULT_LOCAL_TTS_VOICE = 'Tingting';
const MAX_LOCAL_TTS_CHARS = 600;
const VOICE_NAME_RE = /^[A-Za-z0-9 ()_\-.]{1,64}$/;
const SAY_BIN = '/usr/bin/say';
const SAY_TIMEOUT_MS = 20_000;
const WORKER_PATH = path.join(__dirname, 'local-tts-worker.js');
const WORKER_TIMEOUT_MS = 30_000;
const RESIDENT_IDLE_MS = 5 * 60 * 1000;

const SHERPA_PLATFORM_PACKAGES = Object.freeze([
  'sherpa-onnx-darwin-arm64',
  'sherpa-onnx-darwin-x64',
  'sherpa-onnx-linux-arm64',
  'sherpa-onnx-linux-x64',
  'sherpa-onnx-win-x64',
  'sherpa-onnx-win-ia32',
  'sherpa-onnx-win-arm64',
]);

function sherpaLibDir() {
  for (const pkg of SHERPA_PLATFORM_PACKAGES) {
    try {
      return path.dirname(require.resolve(pkg));
    } catch { /* probe next */ }
  }
  return '';
}

function buildWorkerEnv() {
  const libDir = sherpaLibDir();
  const baseEnv = { ...process.env };
  if (libDir) {
    baseEnv.DYLD_LIBRARY_PATH = `${libDir}${baseEnv.DYLD_LIBRARY_PATH ? `:${baseEnv.DYLD_LIBRARY_PATH}` : ''}`;
  }
  return baseEnv;
}

function speedToSayRate(speed) {
  return Math.round(clampSpeed(speed) * 185);
}

/**
 * @param {{text?:string, voice?:string, speed?:number, tmpDir?:string, platform?:string, spawnFn?:Function}} [input]
 * @returns {Promise<{ok:true, provider:'local-say', voice:string, format:'wav', audio:Buffer}|{ok:false, code:string, message:string}>}
 */
async function synthesizeLocalSpeech(input = {}) {
  const platform = input.platform || process.platform;
  if (platform !== 'darwin') {
    return {
      ok: false,
      code: 'local_tts_unsupported',
      message: '当前系统暂不支持内置离线朗读（仅 macOS 原生可用）',
    };
  }
  const text = String(input.text == null ? '' : input.text).trim();
  if (!text) {
    return { ok: false, code: 'tts_text_missing', message: '缺少待朗读文本' };
  }
  if (text.length > MAX_LOCAL_TTS_CHARS) {
    return {
      ok: false,
      code: 'tts_text_too_long',
      message: `单句朗读文本过长（上限 ${MAX_LOCAL_TTS_CHARS} 字）`,
    };
  }
  const voice = String(input.voice || DEFAULT_LOCAL_TTS_VOICE).trim();
  if (!VOICE_NAME_RE.test(voice)) {
    return { ok: false, code: 'tts_voice_invalid', message: '朗读音色名称不合法' };
  }
  const rate = speedToSayRate(input.speed);

  const baseDir = path.join(input.tmpDir || os.tmpdir(), 'petri-local-tts');
  fs.mkdirSync(baseDir, { recursive: true });
  const wavPath = path.join(baseDir, `tts-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.wav`);
  const args = ['-v', voice, '-r', String(rate), '-o', wavPath, '--data-format=LEI16@16000', text];

  try {
    await new Promise((resolve, reject) => {
      const spawnImpl = typeof input.spawnFn === 'function' ? input.spawnFn : spawn;
      const child = spawnImpl(SAY_BIN, args, { stdio: ['ignore', 'ignore', 'pipe'], shell: false });
      let stderr = '';
      const timer = setTimeout(() => {
        try { child.kill('SIGTERM'); } catch { /* ignore */ }
        reject(new Error('local_tts_timeout'));
      }, SAY_TIMEOUT_MS);
      if (child.stderr && typeof child.stderr.on === 'function') {
        child.stderr.on('data', (chunk) => { stderr += String(chunk); });
      }
      child.on('error', (err) => {
        clearTimeout(timer);
        reject(err);
      });
      child.on('close', (code) => {
        clearTimeout(timer);
        if (code === 0) resolve(undefined);
        else reject(new Error(stderr.trim() || `say exit ${code}`));
      });
    });

    if (!fs.existsSync(wavPath)) {
      return { ok: false, code: 'local_tts_failed', message: '未生成朗读音频文件' };
    }
    const audio = fs.readFileSync(wavPath);
    if (audio.length <= 44) {
      return { ok: false, code: 'local_tts_failed', message: '生成朗读音频为空' };
    }
    return { ok: true, provider: 'local-say', voice, format: 'wav', audio };
  } catch (error) {
    return {
      ok: false,
      code: 'local_tts_failed',
      message: error && error.message ? error.message : '本机朗读失败',
    };
  } finally {
    try { fs.rmSync(wavPath, { force: true }); } catch { /* 临时文件清理失败不掩盖结果 */ }
  }
}

// —— 常驻 Kokoro TTS worker 管理 ——
const resident = {
  child: null,
  rl: null,
  idleTimer: null,
  nextId: 1,
  queue: Promise.resolve(),
  pending: new Map(),
};

function clearIdle() {
  if (resident.idleTimer) {
    clearTimeout(resident.idleTimer);
    resident.idleTimer = null;
  }
}

function rejectPending(reason) {
  const entries = [...resident.pending.values()];
  resident.pending.clear();
  for (const entry of entries) {
    clearTimeout(entry.timer);
    entry.reject(reason);
  }
}

function shutdownLocalTtsWorker() {
  clearIdle();
  const child = resident.child;
  const rl = resident.rl;
  resident.child = null;
  resident.rl = null;
  if (rl) {
    try { rl.close(); } catch { /* ignore */ }
  }
  if (child && !child.killed) {
    try { child.kill('SIGTERM'); } catch { /* ignore */ }
  }
  rejectPending(new Error('local_tts_worker_closed'));
}

function scheduleIdle() {
  clearIdle();
  resident.idleTimer = setTimeout(() => {
    if (resident.pending.size === 0) shutdownLocalTtsWorker();
  }, RESIDENT_IDLE_MS);
  if (typeof resident.idleTimer.unref === 'function') resident.idleTimer.unref();
}

function ensureWorker() {
  if (resident.child && resident.child.exitCode === null && !resident.child.killed) {
    return resident.child;
  }
  shutdownLocalTtsWorker();
  const child = spawn(process.execPath, [WORKER_PATH], {
    env: buildWorkerEnv(),
    stdio: ['pipe', 'pipe', 'pipe'],
  });
  const rl = readline.createInterface({ input: child.stdout, crlfDelay: Infinity });
  rl.on('line', (line) => {
    let msg;
    try { msg = JSON.parse(String(line || '').trim()); } catch { return; }
    if (msg && msg.id != null && resident.pending.has(msg.id)) {
      const entry = resident.pending.get(msg.id);
      resident.pending.delete(msg.id);
      clearTimeout(entry.timer);
      entry.resolve(msg);
      scheduleIdle();
    }
  });
  child.on('exit', () => {
    if (resident.child === child) {
      resident.child = null;
      resident.rl = null;
      rejectPending(new Error('local_tts_worker_exited'));
    }
  });
  child.on('error', (err) => {
    if (resident.child === child) {
      resident.child = null;
      resident.rl = null;
      rejectPending(err);
    }
  });
  resident.child = child;
  resident.rl = rl;
  return child;
}

function sendWorkerRequest(payload) {
  const runOnce = () => new Promise((resolve, reject) => {
    const child = ensureWorker();
    const id = resident.nextId;
    resident.nextId += 1;
    clearIdle();
    const timer = setTimeout(() => {
      resident.pending.delete(id);
      shutdownLocalTtsWorker();
      reject(new Error('local_tts_worker_timeout'));
    }, WORKER_TIMEOUT_MS);
    resident.pending.set(id, { resolve, reject, timer });
    try {
      child.stdin.write(`${JSON.stringify({ ...payload, id })}\n`);
    } catch (err) {
      clearTimeout(timer);
      resident.pending.delete(id);
      reject(err);
    }
  });
  const task = resident.queue.then(async () => {
    try {
      return await runOnce();
    } catch {
      return runOnce();
    }
  });
  resident.queue = task.then(() => undefined, () => undefined);
  return task;
}

/**
 * @param {{text?:string, modelDir:string, sid?:number, speed?:number, tmpDir?:string}} input
 */
async function synthesizeKokoroSpeech(input) {
  const text = String(input.text == null ? '' : input.text).trim();
  if (!text) return { ok: false, code: 'tts_text_missing', message: '缺少待朗读文本' };
  if (text.length > MAX_LOCAL_TTS_CHARS) {
    return { ok: false, code: 'tts_text_too_long', message: `单句朗读文本过长（上限 ${MAX_LOCAL_TTS_CHARS} 字）` };
  }
  const baseDir = path.join(input.tmpDir || os.tmpdir(), 'petri-local-tts');
  fs.mkdirSync(baseDir, { recursive: true });
  const wavPath = path.join(baseDir, `kokoro-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.wav`);
  try {
    const payload = await sendWorkerRequest({
      modelDir: input.modelDir,
      text,
      wavPath,
      sid: Number.isInteger(Number(input.sid)) ? Number(input.sid) : 3,
      speed: clampSpeed(input.speed),
    });
    if (!payload || !payload.ok || !fs.existsSync(wavPath)) {
      return { ok: false, code: (payload && payload.code) || 'local_tts_failed', message: (payload && payload.message) || 'Kokoro 合成失败' };
    }
    const audio = fs.readFileSync(wavPath);
    if (audio.length <= 44) return { ok: false, code: 'local_tts_failed', message: 'Kokoro 生成音频为空' };
    return { ok: true, provider: 'kokoro', format: 'wav', audio, durationMs: payload.durationMs, warm: Boolean(payload.warm) };
  } catch (error) {
    return { ok: false, code: 'local_tts_failed', message: error && error.message ? error.message : 'Kokoro worker 失败' };
  } finally {
    try { fs.rmSync(wavPath, { force: true }); } catch { /* ignore */ }
  }
}

/**
 * 统一入口：按 local-tts-config.json 分派 DeepSeek 云端 / Kokoro / 系统朗读。
 * - DeepSeek 显式失败时诚实返回错误（不静默冒充）；
 * - Kokoro 缺模型时诚实回落系统朗读（标 fallback: true）。
 * @param {{text?:string, voice?:string, sid?:number, speed?:number, deepseekVoice?:string, synthesizeSpeechFn?:Function}} [input]
 */
async function synthesizeSpeechAuto(input = {}) {
  const cfg = readLocalTtsConfig();
  const speed = input.speed !== undefined ? clampSpeed(input.speed) : cfg.speed;
  const sid = input.sid !== undefined ? Number(input.sid) : cfg.speakerId;
  const systemVoice = input.voice || cfg.systemVoice;
  const deepseekVoice = input.deepseekVoice === 'tide' || input.deepseekVoice === 'stella'
    ? input.deepseekVoice
    : (cfg.deepseekVoice || 'stella');
  if (cfg.engine === 'deepseek') {
    const synthFn = typeof input.synthesizeSpeechFn === 'function'
      ? input.synthesizeSpeechFn
      : require('./tts-provider').synthesizeSpeech;
    const result = await synthFn({
      text: input.text,
      voiceId: deepseekVoice,
      format: 'wav',
      config: {
        enabled: true,
        provider: 'deepseek',
        ttsVoice: deepseekVoice,
        ttsFormat: 'wav',
        filterMarkdown: true,
        timeoutMs: 25_000,
      },
    });
    return result && result.ok ? { ...result, speed } : result;
  }
  if (cfg.engine === 'kokoro') {
    const resolved = resolveLocalTtsModel(cfg.modelId);
    if (resolved) {
      const result = await synthesizeKokoroSpeech({ text: input.text, modelDir: resolved.modelDir, sid, speed });
      if (result.ok) return result;
    }
    const fallback = await synthesizeLocalSpeech({ text: input.text, voice: systemVoice, speed });
    return fallback.ok ? { ...fallback, fallback: true } : fallback;
  }
  return synthesizeLocalSpeech({ text: input.text, voice: systemVoice, speed });
}

module.exports = {
  DEFAULT_LOCAL_TTS_VOICE,
  MAX_LOCAL_TTS_CHARS,
  speedToSayRate,
  synthesizeLocalSpeech,
  synthesizeKokoroSpeech,
  synthesizeSpeechAuto,
  shutdownLocalTtsWorker,
};
