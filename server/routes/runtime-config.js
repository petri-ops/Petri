'use strict';

/**
 * routes/runtime-config.js — 网络代理与运行时策略 REST 面（BLOCK-202 W3）。
 *
 *  GET  /api/network        → 已配置/已应用/生效 NO_PROXY/是否需重启
 *  PUT  /api/network        → 写代理四项（未知键/非法形状 400 + diagnostics；**需重启生效**）
 *  GET  /api/runtime-policy → 审批默认档位/并发/深度/工具黑名单（含 env 遮蔽报告）
 *  PUT  /api/runtime-policy → 写策略（审批与黑名单即时生效；并发/深度下一轮派生生效）
 *  GET  /api/web-access    → 联网检索授权/预算快照（BLOCK-247 Q2b；默认关）
 *  PUT  /api/web-access    → 写联网授权（**即时生效**，无 restartRequired 语义）
 *  GET  /api/ocr-access    → 扫描件 OCR 授权快照（BLOCK-454 P3；默认关）
 *  PUT  /api/ocr-access    → 写 OCR 授权（**即时生效**；key 走凭据族不在本面）
 *  GET  /api/speech-access → 语音（ASR/TTS）授权快照（BLOCK-454 P6；默认关）
 *  PUT  /api/speech-access → 写语音授权（**即时生效**；key 走凭据族不在本面）
 *
 *  GET/POST/DELETE /api/speech/local-models[:/id/download] → BLOCK-519 本地 ASR 模型管理
 * 拒绝形状与 keymap/generation/config-transfer 同构：400 + 结构化 diagnostics。
 * 代理与 CA 只在进程启动时被 Node 读取，因此 PUT 只做持久化与「需重启」标记，不谎称已生效。
 */

const express = require('express');
const network = require('../helpers/web/network-config');
const runtime = require('../helpers/runtime/runtime-policy');
// BLOCK-247（Q2b）— 联网检索授权面（默认关；即时生效，无"需重启"语义）
const webSearch = require('../helpers/web/web-search-config');
// BLOCK-454（P3）— 扫描件 OCR 授权面（默认关；即时生效；key 走凭据族）
const ocrConfig = require('../helpers/media/ocr-config');
// BLOCK-454（P6）— 语音（ASR/TTS）授权面（默认关；即时生效；key 走凭据族）
const speechConfig = require('../helpers/media/speech-config');
const localAsrModel = require('../helpers/media/local-asr-model');

function sendRejection(res, error) {
  if (error && error.message === 'config_value_rejected') {
    return res.status(400).json({ status: 'error', error: error.message, diagnostics: error.diagnostics || [] });
  }
  return res.status(500).json({ status: 'error', error: error.message });
}

module.exports = function mountRuntimeConfig(app) {
  app.get('/api/network', (req, res) => {
    try {
      return res.json({ status: 'ok', network: network.getNetworkSnapshot() });
    } catch (error) {
      return res.status(500).json({ status: 'error', error: error.message });
    }
  });

  app.put('/api/network', express.json({ limit: '16kb' }), (req, res) => {
    try {
      const snapshot = network.saveNetworkConfig(req.body || {});
      // 写侧只落盘；生效要重启后端（Node 只在启动时读 proxy/CA env）
      return res.json({ status: 'ok', network: snapshot, restartRequired: true });
    } catch (error) {
      return sendRejection(res, error);
    }
  });

  app.get('/api/runtime-policy', (req, res) => {
    try {
      return res.json({ status: 'ok', runtime: runtime.getRuntimeSnapshot() });
    } catch (error) {
      return res.status(500).json({ status: 'error', error: error.message });
    }
  });

  app.put('/api/runtime-policy', express.json({ limit: '16kb' }), (req, res) => {
    try {
      const snapshot = runtime.saveRuntimePolicy(req.body || {});
      return res.json({ status: 'ok', runtime: snapshot });
    } catch (error) {
      return sendRejection(res, error);
    }
  });

  // —— BLOCK-247（Q2b）联网检索授权与预算 ——
  // 与 /api/network 的差别要说清：这里**即时生效**（每次出网现读），不返回 restartRequired。
  app.get('/api/web-access', (req, res) => {
    try {
      return res.json({ status: 'ok', webAccess: webSearch.getSnapshot() });
    } catch (error) {
      return res.status(500).json({ status: 'error', error: error.message });
    }
  });

  app.put('/api/web-access', express.json({ limit: '16kb' }), (req, res) => {
    try {
      const snapshot = webSearch.saveWebSearchConfig(req.body || {});
      return res.json({ status: 'ok', webAccess: snapshot });
    } catch (error) {
      return sendRejection(res, error);
    }
  });

  // —— BLOCK-454（P3）扫描件 OCR 授权与参数 ——
  // 与 /api/web-access 同构：即时生效、400 + diagnostics、默认关（云调用=付费副作用）。
  app.get('/api/ocr-access', (req, res) => {
    try {
      return res.json({ status: 'ok', ocrAccess: ocrConfig.getSnapshot() });
    } catch (error) {
      return res.status(500).json({ status: 'error', error: error.message });
    }
  });

  app.put('/api/ocr-access', express.json({ limit: '16kb' }), (req, res) => {
    try {
      const snapshot = ocrConfig.saveOcrConfig(req.body || {});
      return res.json({ status: 'ok', ocrAccess: snapshot });
    } catch (error) {
      return sendRejection(res, error);
    }
  });

  // —— BLOCK-454（P6）语音（ASR/TTS）授权与参数 ——
  // 与 /api/ocr-access 同构：即时生效、400 + diagnostics、默认关（云调用=付费副作用）。
  app.get('/api/speech-access', (req, res) => {
    try {
      return res.json({ status: 'ok', speechAccess: speechConfig.getSnapshot() });
    } catch (error) {
      return res.status(500).json({ status: 'error', error: error.message });
    }
  });

  app.put('/api/speech-access', express.json({ limit: '16kb' }), (req, res) => {
    try {
      const snapshot = speechConfig.saveSpeechConfig(req.body || {});
      return res.json({ status: 'ok', speechAccess: snapshot });
    } catch (error) {
      return sendRejection(res, error);
    }
  });

  // —— BLOCK-519 本地 ASR 模型管理（不挂 capability ledger；落盘真值） ——
  app.get('/api/speech/local-models', (_req, res) => {
    try {
      return res.json({ status: 'ok', models: localAsrModel.listLocalAsrModels() });
    } catch (error) {
      return res.status(500).json({ status: 'error', error: error.message });
    }
  });

  app.post('/api/speech/local-models/:id/download', async (req, res) => {
    try {
      const result = await localAsrModel.downloadLocalAsrModel(req.params.id);
      if (!result.ok) {
        return res.status(400).json({ status: 'error', error: result.code, message: result.message });
      }
      return res.json({ status: 'ok', ...result });
    } catch (error) {
      return res.status(500).json({ status: 'error', error: error.message });
    }
  });

  app.delete('/api/speech/local-models/:id', (req, res) => {
    try {
      const result = localAsrModel.deleteLocalAsrModel(req.params.id);
      if (!result.ok) return res.status(400).json({ status: 'error', error: result.code });
      return res.json({ status: 'ok', ...result });
    } catch (error) {
      return res.status(500).json({ status: 'error', error: error.message });
    }
  });

  // BLOCK-519 阶段二 — whisper 并列模型管理（与 SenseVoice local-models 并存，二选一下载）。
  app.get('/api/speech/whisper-models', (_req, res) => {
    try {
      const whisperModel = require('../helpers/media/whisper-model');
      return res.json({ status: 'ok', models: whisperModel.listWhisperModels() });
    } catch (error) {
      return res.status(500).json({ status: 'error', error: error.message });
    }
  });

  app.post('/api/speech/whisper-models/:id/download', async (req, res) => {
    try {
      const whisperModel = require('../helpers/media/whisper-model');
      const result = await whisperModel.downloadWhisperModel(req.params.id);
      if (!result.ok) return res.status(400).json({ status: 'error', error: result.code, message: result.message });
      return res.json({ status: 'ok', ...result });
    } catch (error) {
      return res.status(500).json({ status: 'error', error: error.message });
    }
  });

  app.delete('/api/speech/whisper-models/:id', (req, res) => {
    try {
      const whisperModel = require('../helpers/media/whisper-model');
      const result = whisperModel.deleteWhisperModel(req.params.id);
      if (!result.ok) return res.status(400).json({ status: 'error', error: result.code });
      return res.json({ status: 'ok', ...result });
    } catch (error) {
      return res.status(500).json({ status: 'error', error: error.message });
    }
  });

  // BLOCK-519 阶段二 — composer 麦克风：音频 → 文本（复用 asr-provider 链，零新识别逻辑）。
  // 默认关不发请求（付费知情）；失败诚实 400 + 结构化 code，不伪造文本。
  app.post('/api/speech/transcribe', express.raw({ type: 'audio/*', limit: '8mb' }), async (req, res) => {
    try {
      const buffer = Buffer.isBuffer(req.body) ? req.body : null;
      if (!buffer || buffer.length === 0) {
        return res.status(400).json({ status: 'error', error: 'mic_audio_empty', message: '麦克风音频为空' });
      }
      const { transcribeMicAudio } = require('../helpers/media/composer-mic-transcribe');
      const localOnly = req.query.localOnly === '1' || req.query.localOnly === 'true';
      const result = await transcribeMicAudio({
        buffer,
        filename: String(req.query.filename || 'mic.wav'),
        config: speechConfig.getEffectiveConfig(),
        ...(localOnly ? { localOnly: true } : {}),
      });
      if (!result.ok) {
        if (localOnly && (
          result.code === 'local_asr_only_skipped'
          || result.code === 'local_asr_unavailable'
          || result.code === 'asr_access_disabled'
          || result.code === 'asr_not_configured'
        )) {
          return res.status(200).json({ status: 'skipped', reason: result.code });
        }
        return res.status(400).json({ status: 'error', error: result.code, message: result.message });
      }
      return res.json({ status: 'ok', ...result });
    } catch (error) {
      return res.status(500).json({ status: 'error', error: error.message });
    }
  });

  // 实时语音第 2A / 2B 步 — 本地离线朗读（Kokoro 常驻 worker 或 macOS /usr/bin/say）。
  // 返回 raw audio/wav 供前端 HTMLAudioElement 即时播放与 stopVoicePlayback() 瞬断。
  app.get('/api/speech/local-tts-config', (_req, res) => {
    try {
      const ttsCfg = require('../helpers/media/local-tts-config');
      const ttsModel = require('../helpers/media/local-tts-model');
      return res.json({
        status: 'ok',
        config: ttsCfg.readLocalTtsConfig(),
        models: ttsModel.listLocalTtsModels(),
        systemVoices: ttsCfg.SYSTEM_VOICES,
        deepseekVoices: ttsCfg.DEEPSEEK_VOICES,
        kokoroSpeakers: ttsCfg.KOKORO_SPEAKERS,
      });
    } catch (error) {
      return res.status(500).json({ status: 'error', error: error.message });
    }
  });

  app.put('/api/speech/local-tts-config', express.json({ limit: '8kb' }), (req, res) => {
    try {
      const ttsCfg = require('../helpers/media/local-tts-config');
      const next = ttsCfg.saveLocalTtsConfig(req.body || {});
      return res.json({ status: 'ok', config: next });
    } catch (error) {
      return res.status(400).json({ status: 'error', error: error.message });
    }
  });

  app.post('/api/speech/local-tts-models/:id/download', async (req, res) => {
    try {
      const ttsModel = require('../helpers/media/local-tts-model');
      const result = await ttsModel.downloadLocalTtsModel(req.params.id);
      if (!result.ok) {
        return res.status(400).json({ status: 'error', error: result.code, message: result.message });
      }
      return res.json({ status: 'ok', ...result });
    } catch (error) {
      return res.status(500).json({ status: 'error', error: error.message });
    }
  });

  app.delete('/api/speech/local-tts-models/:id', (req, res) => {
    try {
      const ttsModel = require('../helpers/media/local-tts-model');
      const result = ttsModel.deleteLocalTtsModel(req.params.id);
      if (!result.ok) return res.status(400).json({ status: 'error', error: result.code });
      return res.json({ status: 'ok', ...result });
    } catch (error) {
      return res.status(500).json({ status: 'error', error: error.message });
    }
  });

  app.post('/api/speech/speak-local', express.json({ limit: '16kb' }), async (req, res) => {
    try {
      const { synthesizeSpeechAuto } = require('../helpers/media/local-tts');
      const result = await synthesizeSpeechAuto({
        text: req.body && req.body.text,
        voice: req.body && req.body.voice,
        sid: req.body && req.body.sid,
        speed: req.body && req.body.speed,
        deepseekVoice: req.body && req.body.deepseekVoice,
      });
      if (!result.ok) {
        return res.status(400).json({ status: 'error', error: result.code, message: result.message });
      }
      res.setHeader('Content-Type', 'audio/wav');
      res.setHeader('X-Petri-Tts-Provider', result.provider);
      if (result.speed != null && Number.isFinite(Number(result.speed))) {
        res.setHeader('X-Petri-Tts-Speed', String(result.speed));
      }
      res.setHeader('Cache-Control', 'no-store');
      return res.send(result.audio);
    } catch (error) {
      return res.status(500).json({ status: 'error', error: error.message });
    }
  });

  // UI-807：流式语音输出——DeepSeek 走 wss://.../v1/tools/tts 边收 PCM 边回传，
  // 本地引擎（Kokoro / macOS say）仍走 synthesizeSpeechAuto 回传 WAV。
  app.post('/api/speech/speak-stream', express.json({ limit: '16kb' }), async (req, res) => {
    try {
      const ttsCfg = require('../helpers/media/local-tts-config');
      const cfg = ttsCfg.readLocalTtsConfig();
      const speed = req.body && req.body.speed !== undefined ? ttsCfg.clampSpeed(req.body.speed) : cfg.speed;
      if (cfg.engine !== 'deepseek') {
        const { synthesizeSpeechAuto } = require('../helpers/media/local-tts');
        const result = await synthesizeSpeechAuto({
          text: req.body && req.body.text,
          voice: req.body && req.body.voice,
          sid: req.body && req.body.sid,
          speed,
        });
        if (!result.ok) {
          return res.status(400).json({ status: 'error', error: result.code, message: result.message });
        }
        res.setHeader('Content-Type', 'audio/wav');
        res.setHeader('X-Petri-Tts-Provider', result.provider);
        res.setHeader('Cache-Control', 'no-store');
        return res.send(result.audio);
      }

      const { synthesizeSpeechStream, TTS_WS_SAMPLE_RATE } = require('../helpers/media/tts-provider');
      const deepseekVoice = req.body && (req.body.deepseekVoice === 'tide' || req.body.deepseekVoice === 'stella')
        ? req.body.deepseekVoice
        : (cfg.deepseekVoice || 'stella');
      const abortCtrl = new AbortController();
      const onClose = () => {
        if (!res.writableEnded) abortCtrl.abort();
      };
      res.on('close', onClose);
      let headersSent = false;
      const result = await synthesizeSpeechStream({
        text: req.body && req.body.text,
        voiceId: deepseekVoice,
        config: {
          enabled: true,
          provider: 'deepseek',
          ttsVoice: deepseekVoice,
          filterMarkdown: true,
          timeoutMs: 25_000,
        },
        signal: abortCtrl.signal,
        onChunk: (chunk) => {
          if (abortCtrl.signal.aborted || res.writableEnded) return;
          if (!headersSent) {
            headersSent = true;
            res.setHeader('Content-Type', 'audio/pcm');
            res.setHeader('X-Petri-Tts-Provider', 'deepseek');
            res.setHeader('X-Petri-Tts-Sample-Rate', String(TTS_WS_SAMPLE_RATE));
            res.setHeader('X-Petri-Tts-Speed', String(speed));
            res.setHeader('Cache-Control', 'no-store');
            if (typeof res.flushHeaders === 'function') res.flushHeaders();
          }
          res.write(Buffer.from(chunk.buffer, chunk.byteOffset, chunk.byteLength));
        },
      });
      res.removeListener('close', onClose);
      if (abortCtrl.signal.aborted || res.writableEnded) return undefined;
      if (!result.ok) {
        if (!headersSent) {
          return res.status(400).json({ status: 'error', error: result.code, message: result.message });
        }
        return res.end();
      }
      return res.end();
    } catch (error) {
      if (!res.headersSent) {
        return res.status(500).json({ status: 'error', error: error.message });
      }
      return res.end();
    }
  });
};
