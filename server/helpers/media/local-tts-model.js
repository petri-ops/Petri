'use strict';

/**
 * local-tts-model.js — 实时语音第 2B 步：本地神经朗读模型管理（Kokoro v1.1 int8 / sherpa-onnx）。
 *
 * 与 local-asr-model.js 同构：复用 resolveFinalUrl / defaultDownload / streamingSha256；
 * SHA-256 为 2026-12-26 macOS arm64 官方 k2-fsa/sherpa-onnx release 真实下载实测基线，
 * 校验不符 fail-closed；所有「已下载」状态一律以真实落盘文件为准。
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const {
  defaultDownload,
  streamingSha256,
} = require('../../domain/capability-provisioning.js');
const { resolveFinalUrl } = require('./local-asr-model');

const DEFAULT_LOCAL_TTS_MODEL_ID = 'kokoro-int8-multi-lang-v1_1';

const LOCAL_TTS_MODELS = Object.freeze([
  Object.freeze({
    id: DEFAULT_LOCAL_TTS_MODEL_ID,
    label: 'Kokoro v1.1（中英 103 音色 · int8 · 约 140 MB）',
    url: 'https://github.com/k2-fsa/sherpa-onnx/releases/download/tts-models/kokoro-int8-multi-lang-v1_1.tar.bz2',
    dirName: 'kokoro-int8-multi-lang-v1_1',
    modelFile: 'model.int8.onnx',
    voicesFile: 'voices.bin',
    tokensFile: 'tokens.txt',
    lexiconZhFile: 'lexicon-zh.txt',
    lexiconEnFile: 'lexicon-us-en.txt',
    bytes: 147052523,
    sha256: '259c9c8bc906d6078e4e0570421885dabb68b539c2f970fcbb890a58eeaf3e9c',
  }),
]);

function descriptorFor(id) {
  return LOCAL_TTS_MODELS.find((item) => item.id === String(id || '').trim());
}

function resolveTtsModelsDir(options = {}) {
  if (options.modelsDir) return String(options.modelsDir);
  const root = process.env.PETRI_LOCAL_DATA_DIR || path.join(os.homedir(), 'Documents', 'Petri-Local');
  return path.join(root, 'local-tts-models');
}

function modelInstallDir(descriptor, options = {}) {
  return path.join(resolveTtsModelsDir(options), descriptor.dirName);
}

function hasRequiredFiles(dir, descriptor) {
  return [
    descriptor.modelFile,
    descriptor.voicesFile,
    descriptor.tokensFile,
    descriptor.lexiconZhFile,
    descriptor.lexiconEnFile,
  ].every((name) => fs.existsSync(path.join(dir, name)));
}

function readManifestSha(dir) {
  try {
    const parsed = JSON.parse(fs.readFileSync(path.join(dir, 'manifest.json'), 'utf8'));
    return parsed && typeof parsed.sha256 === 'string' ? parsed.sha256 : null;
  } catch {
    return null;
  }
}

function listLocalTtsModels(options = {}) {
  return LOCAL_TTS_MODELS.map((descriptor) => {
    const installDir = modelInstallDir(descriptor, options);
    const installed = hasRequiredFiles(installDir, descriptor);
    return {
      id: descriptor.id,
      label: descriptor.label,
      installed,
      bytes: descriptor.bytes,
      sha256: installed ? (readManifestSha(installDir) || descriptor.sha256) : null,
    };
  });
}

function resolveLocalTtsModel(id, options = {}) {
  const descriptor = descriptorFor(id || DEFAULT_LOCAL_TTS_MODEL_ID);
  if (!descriptor) return null;
  const installDir = modelInstallDir(descriptor, options);
  if (!hasRequiredFiles(installDir, descriptor)) return null;
  return {
    modelId: descriptor.id,
    modelDir: installDir,
    descriptor,
  };
}

function defaultExtract(archivePath, targetDir) {
  const result = spawnSync('tar', ['-xjf', archivePath, '-C', targetDir], { encoding: 'utf8', shell: false });
  if (result.status !== 0) {
    throw new Error(`解压失败：${(result.stderr || '').trim() || `exit ${result.status}`}`);
  }
}

async function downloadLocalTtsModel(id, options = {}) {
  const descriptor = descriptorFor(id || DEFAULT_LOCAL_TTS_MODEL_ID);
  if (!descriptor) return { ok: false, code: 'model_not_found', message: '未知的本地朗读模型' };

  const modelsDir = resolveTtsModelsDir(options);
  fs.mkdirSync(modelsDir, { recursive: true });
  const installDir = modelInstallDir(descriptor, options);
  const tmpFile = path.join(modelsDir, `.${descriptor.id}-${Date.now()}.tar.bz2.part`);
  const stageDir = path.join(modelsDir, `.stage-${descriptor.id}-${Date.now()}`);

  try {
    const downloadFn = typeof options.downloadFn === 'function' ? options.downloadFn : defaultDownload;
    const downloadUrl = typeof options.downloadFn === 'function' ? descriptor.url : await resolveFinalUrl(descriptor.url);
    await downloadFn(downloadUrl, tmpFile, { timeoutMs: 10 * 60 * 1000 });
    const actualSha = await streamingSha256(tmpFile);
    if (actualSha !== descriptor.sha256) {
      return {
        ok: false,
        code: 'sha256_mismatch',
        message: `模型校验失败（期望 ${descriptor.sha256.slice(0, 12)}…，实际 ${actualSha.slice(0, 12)}…）`,
      };
    }

    fs.mkdirSync(stageDir, { recursive: true });
    const extractFn = typeof options.extractFn === 'function' ? options.extractFn : defaultExtract;
    extractFn(tmpFile, stageDir);
    const extracted = path.join(stageDir, descriptor.dirName);
    if (!hasRequiredFiles(extracted, descriptor)) {
      return { ok: false, code: 'model_incomplete', message: '解压后缺少必要模型文件' };
    }

    fs.writeFileSync(
      path.join(extracted, 'manifest.json'),
      `${JSON.stringify({ id: descriptor.id, sha256: actualSha, installedAt: new Date().toISOString() }, null, 2)}\n`,
      'utf8',
    );
    fs.rmSync(installDir, { recursive: true, force: true });
    fs.renameSync(extracted, installDir);
    return { ok: true, modelId: descriptor.id, sha256: actualSha, installed: true };
  } catch (error) {
    return {
      ok: false,
      code: 'download_failed',
      message: error && error.message ? error.message : '下载失败',
    };
  } finally {
    try { fs.rmSync(tmpFile, { force: true }); } catch { /* ignore */ }
    try { fs.rmSync(stageDir, { recursive: true, force: true }); } catch { /* ignore */ }
  }
}

function deleteLocalTtsModel(id, options = {}) {
  const descriptor = descriptorFor(id || DEFAULT_LOCAL_TTS_MODEL_ID);
  if (!descriptor) return { ok: false, code: 'model_not_found' };
  const installDir = modelInstallDir(descriptor, options);
  if (!fs.existsSync(installDir)) return { ok: false, code: 'not_installed' };
  fs.rmSync(installDir, { recursive: true, force: true });
  return { ok: true, removed: true };
}

module.exports = {
  DEFAULT_LOCAL_TTS_MODEL_ID,
  LOCAL_TTS_MODELS,
  resolveTtsModelsDir,
  listLocalTtsModels,
  resolveLocalTtsModel,
  downloadLocalTtsModel,
  deleteLocalTtsModel,
};
