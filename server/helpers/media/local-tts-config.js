'use strict';

/**
 * local-tts-config.js — 实时语音第 2B 步：本地朗读引擎/音色/语速配置。
 *
 * 独立落盘 `local-tts-config.json`（不改动跨仓 petri-kernel shared-config 契约）：
 * - 全部即时生效（每次 /api/speech/speak-local 现读，零重启）；
 * - 默认 `engine: 'system'`（零下载 macOS `say`）；用户在设置页切换 `kokoro`
 *   且模型真实落盘后生效，缺模型时由 local-tts.js 诚实回落系统朗读并标注。
 */
const fs = require('fs');
const os = require('os');
const path = require('path');

const STORE_FILENAME = 'local-tts-config.json';
const DEFAULT_SYSTEM_VOICE = 'Tingting';
const DEFAULT_KOKORO_MODEL_ID = 'kokoro-int8-multi-lang-v1_1';
const VOICE_NAME_RE = /^[A-Za-z0-9 ()_\-.]{1,64}$/;
const ENGINES = Object.freeze(['system', 'kokoro', 'deepseek']);

const SYSTEM_VOICES = Object.freeze([
  Object.freeze({ id: 'Tingting', label: 'Tingting（中文普通话）' }),
  Object.freeze({ id: 'Meijia', label: 'Meijia（中文台湾）' }),
  Object.freeze({ id: 'Sinji', label: 'Sinji（粤语）' }),
]);

const DEEPSEEK_VOICES = Object.freeze([
  Object.freeze({ id: 'stella', label: 'stella（女声）' }),
  Object.freeze({ id: 'tide', label: 'tide（男声）' }),
]);

// kokoro-int8-multi-lang-v1_1：sid 3..57 为中文女声（zf_*），58..102 为中文男声（zm_*）
const KOKORO_SPEAKERS = Object.freeze([
  Object.freeze({ id: 3, label: '中文女声 · zf_001（默认）' }),
  Object.freeze({ id: 4, label: '中文女声 · zf_002' }),
  Object.freeze({ id: 18, label: '中文女声 · 柔和' }),
  Object.freeze({ id: 28, label: '中文女声 · 明亮' }),
  Object.freeze({ id: 58, label: '中文男声 · zm_009' }),
  Object.freeze({ id: 60, label: '中文男声 · 沉稳' }),
]);

const DEFAULTS = Object.freeze({
  engine: 'system',
  modelId: DEFAULT_KOKORO_MODEL_ID,
  speakerId: 3,
  speed: 1.05,
  systemVoice: DEFAULT_SYSTEM_VOICE,
  deepseekVoice: 'stella',
});

function storePath() {
  const root = process.env.PETRI_LOCAL_DATA_DIR || path.join(os.homedir(), 'Documents', 'Petri-Local');
  return path.join(root, STORE_FILENAME);
}

function clampSpeed(value) {
  const num = Number(value);
  if (!Number.isFinite(num)) return DEFAULTS.speed;
  return Math.round(Math.min(1.5, Math.max(0.7, num)) * 100) / 100;
}

function clampSpeakerId(value) {
  const num = Number(value);
  if (!Number.isInteger(num) || num < 0 || num > 102) return DEFAULTS.speakerId;
  return num;
}

function cleanSystemVoice(value) {
  const str = typeof value === 'string' ? value.trim() : '';
  return VOICE_NAME_RE.test(str) ? str : DEFAULTS.systemVoice;
}

function cleanDeepseekVoice(value) {
  return value === 'tide' ? 'tide' : 'stella';
}

function readLocalTtsConfig() {
  try {
    const parsed = JSON.parse(fs.readFileSync(storePath(), 'utf8'));
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return { ...DEFAULTS };
    return {
      engine: ENGINES.includes(parsed.engine) ? parsed.engine : DEFAULTS.engine,
      modelId: typeof parsed.modelId === 'string' && parsed.modelId.trim() ? parsed.modelId.trim() : DEFAULTS.modelId,
      speakerId: clampSpeakerId(parsed.speakerId),
      speed: clampSpeed(parsed.speed),
      systemVoice: cleanSystemVoice(parsed.systemVoice),
      deepseekVoice: cleanDeepseekVoice(parsed.deepseekVoice),
    };
  } catch {
    return { ...DEFAULTS };
  }
}

function saveLocalTtsConfig(patch) {
  const current = readLocalTtsConfig();
  const src = patch && typeof patch === 'object' && !Array.isArray(patch) ? patch : {};
  const next = {
    engine: src.engine !== undefined && ENGINES.includes(src.engine) ? src.engine : current.engine,
    modelId: typeof src.modelId === 'string' && src.modelId.trim() ? src.modelId.trim() : current.modelId,
    speakerId: src.speakerId !== undefined ? clampSpeakerId(src.speakerId) : current.speakerId,
    speed: src.speed !== undefined ? clampSpeed(src.speed) : current.speed,
    systemVoice: src.systemVoice !== undefined ? cleanSystemVoice(src.systemVoice) : current.systemVoice,
    deepseekVoice: src.deepseekVoice !== undefined ? cleanDeepseekVoice(src.deepseekVoice) : current.deepseekVoice,
  };
  const dir = path.dirname(storePath());
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(
    storePath(),
    `${JSON.stringify({ ...next, updatedAt: new Date().toISOString() }, null, 2)}\n`,
    'utf8',
  );
  return next;
}

module.exports = {
  DEFAULTS,
  DEFAULT_KOKORO_MODEL_ID,
  DEFAULT_SYSTEM_VOICE,
  SYSTEM_VOICES,
  DEEPSEEK_VOICES,
  KOKORO_SPEAKERS,
  clampSpeed,
  readLocalTtsConfig,
  saveLocalTtsConfig,
};
