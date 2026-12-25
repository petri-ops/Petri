'use strict';

/**
 * local-asr.js — BLOCK-519 + 实时语音第 1 步包 C：SenseVoice 本地转写 wrapper（native 依赖唯一边界）。
 *
 * `sherpa-onnx-node` 是 native addon：macOS 需要 DYLD_LIBRARY_PATH 指向包内 lib，
 * 运行中的后端进程已启动，改 env 不会影响 dlopen 搜索路径。故推理隔离在 worker 子进程中，
 * spawn 时注入 env——不污染 owner dev 进程，也不要求主进程重启。
 *
 * 包 C 升级：默认复用单个常驻 worker（--serve，闲置 5 分钟自动退出回收内存，崩溃重试 1 次），
 * 省掉每句话 ~500-620ms 的子进程启动与模型冷加载开销；显式传 `spawnFn` 或 `resident: false`
 * 时保留原有一次性 spawnSync 路径，契约 100% 向后兼容。
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const readline = require('readline');
const { spawn, spawnSync } = require('child_process');

const WORKER_PATH = path.join(__dirname, 'local-asr-worker.js');
const MODEL_FILE = 'model.int8.onnx';
const TOKENS_FILE = 'tokens.txt';
const RESIDENT_IDLE_MS = 5 * 60 * 1000;
const REQUEST_TIMEOUT_MS = 120 * 1000;

function buildLocalRecognizeConfig(input = {}) {
  const modelDir = String(input.modelDir || '');
  return {
    featConfig: { sampleRate: 16000, featureDim: 80 },
    modelConfig: {
      senseVoice: {
        model: path.join(modelDir, MODEL_FILE),
        useInverseTextNormalization: 1,
      },
      tokens: path.join(modelDir, TOKENS_FILE),
      numThreads: 2,
      provider: 'cpu',
      debug: 0,
    },
  };
}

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
  // 逐一探测 optional dep（仅当前宿主平台的包能 resolve），不散落宿主分支。
  for (const pkg of SHERPA_PLATFORM_PACKAGES) {
    try {
      return path.dirname(require.resolve(pkg));
    } catch { /* 该平台包未安装：继续探测下一个候选，native 不可用时由 worker 诚实报错 */ }
  }
  try {
    return path.join(path.dirname(require.resolve('sherpa-onnx-node')), 'lib');
  } catch {
    return '';
  }
}

function buildWorkerEnv(extraEnv) {
  const libDir = sherpaLibDir();
  const baseEnv = { ...process.env, ...(extraEnv || {}) };
  if (libDir) {
    baseEnv.DYLD_LIBRARY_PATH = `${libDir}${baseEnv.DYLD_LIBRARY_PATH ? `:${baseEnv.DYLD_LIBRARY_PATH}` : ''}`;
  }
  return baseEnv;
}

function defaultSpawn(command, args, options) {
  const result = spawnSync(command, args, { ...options, encoding: 'utf8', timeout: REQUEST_TIMEOUT_MS });
  return { status: result.status, stdout: result.stdout || '', stderr: result.stderr || '', error: result.error };
}

// —— 常驻单 worker 状态（闲置自动回收，串行排队，崩溃最多重试 1 次） ——
const residentState = {
  child: null,
  rl: null,
  idleTimer: null,
  nextId: 1,
  queue: Promise.resolve(),
  pending: new Map(),
};

function clearIdleTimer() {
  if (residentState.idleTimer) {
    clearTimeout(residentState.idleTimer);
    residentState.idleTimer = null;
  }
}

function rejectAllPending(reason) {
  const entries = [...residentState.pending.values()];
  residentState.pending.clear();
  for (const entry of entries) {
    clearTimeout(entry.timer);
    entry.reject(reason);
  }
}

function shutdownLocalAsrWorker() {
  clearIdleTimer();
  const child = residentState.child;
  const rl = residentState.rl;
  residentState.child = null;
  residentState.rl = null;
  if (rl) {
    try { rl.close(); } catch { /* ignore */ }
  }
  if (child && !child.killed) {
    try { child.kill('SIGTERM'); } catch { /* ignore */ }
  }
  rejectAllPending(new Error('local_asr_worker_closed'));
}

function scheduleIdleShutdown() {
  clearIdleTimer();
  residentState.idleTimer = setTimeout(() => {
    if (residentState.pending.size === 0) shutdownLocalAsrWorker();
  }, RESIDENT_IDLE_MS);
  if (typeof residentState.idleTimer.unref === 'function') {
    residentState.idleTimer.unref();
  }
}

function ensureResidentWorker(env) {
  if (residentState.child && residentState.child.exitCode === null && !residentState.child.killed) {
    return residentState.child;
  }
  shutdownLocalAsrWorker();
  const child = spawn(process.execPath, [WORKER_PATH, '--serve'], {
    env,
    stdio: ['pipe', 'pipe', 'pipe'],
  });
  const rl = readline.createInterface({ input: child.stdout, crlfDelay: Infinity });
  residentState.child = child;
  residentState.rl = rl;

  rl.on('line', (line) => {
    let payload;
    try {
      payload = JSON.parse(String(line || '').trim());
    } catch {
      return;
    }
    if (!payload || payload.id == null) return;
    const entry = residentState.pending.get(payload.id);
    if (!entry) return;
    residentState.pending.delete(payload.id);
    clearTimeout(entry.timer);
    entry.resolve(payload);
  });

  const handleExit = (err) => {
    if (residentState.child !== child) return;
    clearIdleTimer();
    residentState.child = null;
    residentState.rl = null;
    try { rl.close(); } catch { /* ignore */ }
    rejectAllPending(err || new Error('local_asr_worker_exited'));
  };

  child.on('error', (err) => handleExit(err));
  child.on('exit', (code, signal) => {
    handleExit(new Error(`local_asr_worker_exited (${signal || code})`));
  });

  return child;
}

function callResidentWorkerOnce(request, env) {
  return new Promise((resolve, reject) => {
    let child;
    try {
      child = ensureResidentWorker(env);
    } catch (error) {
      reject(error);
      return;
    }
    const id = residentState.nextId++;
    const timer = setTimeout(() => {
      residentState.pending.delete(id);
      shutdownLocalAsrWorker();
      reject(new Error('local_asr_worker_timeout'));
    }, REQUEST_TIMEOUT_MS);
    residentState.pending.set(id, { resolve, reject, timer });
    try {
      child.stdin.write(`${JSON.stringify({ id, ...request })}\n`);
    } catch (error) {
      residentState.pending.delete(id);
      clearTimeout(timer);
      reject(error);
    }
  });
}

function runViaResidentWorker(request, env) {
  const task = residentState.queue.then(async () => {
    clearIdleTimer();
    try {
      try {
        return await callResidentWorkerOnce(request, env);
      } catch {
        // 崩溃或异常退出最多自动重启重试 1 次；再失败诚实上报。
        shutdownLocalAsrWorker();
        return await callResidentWorkerOnce(request, env);
      }
    } finally {
      scheduleIdleShutdown();
    }
  });
  residentState.queue = task.catch(() => {});
  return task;
}

/**
 * @param {{buffer?:Buffer, filename?:string, model?:{modelId?:string, modelDir?:string, engine?:string}, language?:string,
 *   engine?:string, spawnFn?:Function, env?:object, tmpDir?:string, resident?:boolean}} [input]
 */
async function transcribeWithLocalAsr(input = {}) {
  const buffer = input.buffer;
  const model = input.model || {};
  const language = String(input.language || 'auto');
  if (!Buffer.isBuffer(buffer) || buffer.length === 0) {
    return { ok: false, code: 'asr_file_missing', message: '缺少待转写音频内容', provider: 'local' };
  }
  // BLOCK-519 阶段二 — 按 engine 分派：whisper 走独立 native worker（模型单 .bin），
  // 默认（未声明 engine）= SenseVoice 原路径逐字保留，回退链零变化。
  const engine = String(model.engine || input.engine || 'sensevoice');
  if (engine === 'whisper') {
    const tmpDir = input.tmpDir || os.tmpdir();
    fs.mkdirSync(path.join(tmpDir, 'petri-whisper-asr'), { recursive: true });
    const wavPath = path.join(tmpDir, 'petri-whisper-asr', `asr-${process.pid}-${Date.now()}.wav`);
    fs.writeFileSync(wavPath, buffer);
    try {
      const { transcribeWithWhisper } = require('./whisper-asr');
      const result = await transcribeWithWhisper({ ...input, model, wavPath, language });
      if (!result || !result.ok) return { ...(result || {}), ok: false, provider: 'local' };
      return { ...result, ok: true, provider: 'local', engine: 'whisper', cost: { requests: 0, bytes: buffer.length } };
    } finally {
      try { fs.rmSync(wavPath, { force: true }); } catch { /* 临时 wav 清理失败不影响结果回报 */ }
    }
  }
  const modelDir = String(model.modelDir || '');
  if (!modelDir || !fs.existsSync(path.join(modelDir, MODEL_FILE)) || !fs.existsSync(path.join(modelDir, TOKENS_FILE))) {
    return {
      ok: false,
      code: 'local_asr_unavailable',
      message: '本地模型未落盘（请在 设置 → 能力 → 语音 下载 SenseVoice-small 后再用本地转写）。',
      provider: 'local',
    };
  }

  const tmpDir = input.tmpDir || os.tmpdir();
  fs.mkdirSync(path.join(tmpDir, 'petri-local-asr'), { recursive: true });
  const wavPath = path.join(tmpDir, 'petri-local-asr', `asr-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.wav`);
  fs.writeFileSync(wavPath, buffer);
  try {
    const baseEnv = buildWorkerEnv(input.env);
    const useOneShot = typeof input.spawnFn === 'function' || input.resident === false;

    if (!useOneShot) {
      let payload;
      try {
        payload = await runViaResidentWorker({ modelDir, wavPath, language }, baseEnv);
      } catch (error) {
        return {
          ok: false,
          code: 'local_asr_failed',
          message: `本地转写失败：${error && error.message ? error.message : 'worker unavailable'}`,
          provider: 'local',
          modelId: model.modelId,
        };
      }
      if (!payload || !payload.ok || typeof payload.text !== 'string') {
        return {
          ok: false,
          code: (payload && payload.code) || 'local_asr_failed',
          message: (payload && payload.message) || '本地转写无结果',
          provider: 'local',
        };
      }
      return {
        ok: true,
        provider: 'local',
        text: payload.text,
        durationMs: Number.isFinite(Number(payload.durationMs)) ? Number(payload.durationMs) : null,
        warm: payload.warm === true,
        modelId: model.modelId,
        language,
        cost: { requests: 0, bytes: buffer.length },
      };
    }

    const spawnFn = typeof input.spawnFn === 'function' ? input.spawnFn : defaultSpawn;
    const result = spawnFn(process.execPath, [WORKER_PATH, '--model', modelDir, '--wav', wavPath, '--language', language], { env: baseEnv });
    if (result.error || result.status !== 0) {
      return {
        ok: false,
        code: 'local_asr_failed',
        message: `本地转写失败：${result.error ? result.error.message : (result.stderr || `worker exit ${result.status}`)}`,
        provider: 'local',
        modelId: model.modelId,
      };
    }
    let payload;
    try {
      payload = JSON.parse(String(result.stdout || '').trim());
    } catch {
      return { ok: false, code: 'local_asr_bad_response', message: '本地转写 worker 输出不是 JSON', provider: 'local' };
    }
    if (!payload || !payload.ok || typeof payload.text !== 'string') {
      return { ok: false, code: (payload && payload.code) || 'local_asr_failed', message: (payload && payload.message) || '本地转写无结果', provider: 'local' };
    }
    return {
      ok: true,
      provider: 'local',
      text: payload.text,
      durationMs: Number.isFinite(Number(payload.durationMs)) ? Number(payload.durationMs) : null,
      warm: false,
      modelId: model.modelId,
      language,
      cost: { requests: 0, bytes: buffer.length },
    };
  } finally {
    try { fs.rmSync(wavPath, { force: true }); } catch { /* 临时 wav 清理失败不影响转写结果回报 */ }
  }
}

module.exports = {
  WORKER_PATH,
  buildLocalRecognizeConfig,
  transcribeWithLocalAsr,
  shutdownLocalAsrWorker,
};
