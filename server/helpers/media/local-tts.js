'use strict';

/**
 * local-tts.js — 实时语音第 2A 步：零下载本机离线朗读（macOS 原生 /usr/bin/say）。
 *
 * 诚实边界：
 *  - 当前仅在 macOS 宿主可用（其他平台诚实返回 local_tts_unsupported）；
 *  - 固定走 /usr/bin/say 无 shell 参数数组（防命令注入），音色名经严格白名单正则校验；
 *  - 输出 16kHz 单声道 16bit PCM WAV（RIFF WAVE），临时文件在 finally 清理；
 *  - 零新依赖，后续第 2B/2C 步可在同一路由后无缝扩展 Kokoro/Matcha-TTS 或 DeepSeek 云端。
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');

const DEFAULT_LOCAL_TTS_VOICE = 'Tingting';
const MAX_LOCAL_TTS_CHARS = 600;
const VOICE_NAME_RE = /^[A-Za-z0-9 ()_\-.]{1,64}$/;
const SAY_BIN = '/usr/bin/say';
const SAY_TIMEOUT_MS = 20_000;

/**
 * @param {{text?:string, voice?:string, tmpDir?:string, platform?:string, spawnFn?:Function}} [input]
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

  const baseDir = path.join(input.tmpDir || os.tmpdir(), 'petri-local-tts');
  fs.mkdirSync(baseDir, { recursive: true });
  const wavPath = path.join(baseDir, `tts-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.wav`);
  const args = ['-v', voice, '-o', wavPath, '--data-format=LEI16@16000', text];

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
      message: `本地朗读失败：${error && error.message ? error.message : 'unknown'}`,
    };
  } finally {
    try { fs.rmSync(wavPath, { force: true }); } catch { /* 清理失败不影响主流程 */ }
  }
}

module.exports = {
  DEFAULT_LOCAL_TTS_VOICE,
  MAX_LOCAL_TTS_CHARS,
  synthesizeLocalSpeech,
};
