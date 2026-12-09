/**
 * item98 Wave 0B HK-01 — speech/video 工具补齐 AI 计量与 commonData 错误投影。
 *
 * 红测先行：speech-tools / video-tools 只把 cost 带在结果里，从不写 ai_usage；
 * 且错误返回值只有 code 字段，而 tool-execution.commonData 白名单只保留 error，
 * 模型面拿不到失败原因码。
 */
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const require_ = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const { bootstrapTestDb } = require_(path.join(ROOT, 'test', 'helpers', 'bootstrap-db.mjs'));
const dbPath = bootstrapTestDb('item98-ai-tools-');
process.env.PETRI_DB_PATH = dbPath;

const workspace = fs.mkdtempSync(path.join(os.tmpdir(), 'item98-ai-ws-'));
process.on('exit', () => { try { fs.rmSync(workspace, { recursive: true, force: true }); } catch {} });

// 工具模块 require 时由 db.js 补齐 workspace_path 等运行期列。
const { tool_transcribe_audio, tool_speak_text } = require_(path.join(ROOT, 'core/petri-server/packs/media/speech-tools.js'));
const { tool_compose_video } = require_(path.join(ROOT, 'core/petri-server/packs/media/video-tools.js'));
const Database = require_(path.join(ROOT, 'core', 'petri-server', 'node_modules', 'better-sqlite3'));
const db = new Database(dbPath);
db.prepare('INSERT INTO projects (id, name, created_at, updated_at, workspace_path) VALUES (?,?,?,?,?)')
  .run('p_item98', 'item98 计量夹具', Date.now(), Date.now(), workspace);
db.close();
const { serializeToolResultForModel } = require_(path.join(ROOT, 'core/petri-server/agent-tools/tool-execution.js'));

const CTX = { projectId: 'p_item98', userId: 'u98', taskId: 't98', conversationId: 'c98' };

function usageSink() {
  const calls = [];
  return { calls, recordAiUsage: (entry) => calls.push(entry) };
}

test('HK-98-use-1：ASR 成功/失败均写 ai_usage（kind/provider/errorCode 不丢）', async () => {
  const wav = path.join(workspace, 'a.wav');
  fs.writeFileSync(wav, Buffer.from('RIFFfake'));
  const sink = usageSink();
  const deps = {
    resolveWorkspaceFn: () => ({ workspaceRoot: workspace, target: wav }),
    speechConfig: { enabled: true, provider: 'deepseek' },
    asrFn: async () => ({ ok: true, text: 'ok', durationMs: 12, cost: { requests: 1 } }),
    recordAiUsage: sink.recordAiUsage,
  };
  const ok = await tool_transcribe_audio({ filePath: 'a.wav' }, CTX, deps);
  assert.equal(ok.ok, true);
  assert.equal(sink.calls.length, 1, '成功路径必须计量');
  assert.equal(sink.calls[0].kind, 'tool_transcribe_audio');
  assert.equal(sink.calls[0].provider, 'deepseek');
  assert.equal(sink.calls[0].errorCode, null);

  deps.asrFn = async () => ({ ok: false, code: 'asr_bad', message: '转写失败' });
  const bad = await tool_transcribe_audio({ filePath: 'a.wav' }, CTX, deps);
  assert.equal(bad.ok, false);
  assert.equal(bad.error, 'asr_bad', '错误码必须投影到 error（commonData 白名单键）');
  assert.equal(sink.calls.length, 2, '失败路径也必须计量');
  assert.equal(sink.calls[1].errorCode, 'asr_bad');
});

test('HK-98-use-2：TTS 成功/失败均写 ai_usage，错误码投影 error', async () => {
  const sink = usageSink();
  const deps = {
    speechConfig: { enabled: true, provider: 'deepseek', ttsVoice: 'stella', ttsFormat: 'wav' },
    ttsFn: async () => ({ ok: true, audio: Buffer.from('RIFFout'), format: 'wav', voiceId: 'stella', provider: 'deepseek', cost: { requests: 1 } }),
    recordAiUsage: sink.recordAiUsage,
  };
  const ok = await tool_speak_text({ text: '朗读测试' }, CTX, deps);
  assert.equal(ok.ok, true);
  assert.equal(sink.calls.length, 1);
  assert.equal(sink.calls[0].kind, 'tool_speak_text');

  deps.ttsFn = async () => ({ ok: false, code: 'tts_quota', message: '配额不足' });
  const bad = await tool_speak_text({ text: '朗读测试' }, CTX, deps);
  assert.equal(bad.error, 'tts_quota');
  assert.equal(sink.calls.length, 2);
  assert.equal(sink.calls[1].errorCode, 'tts_quota');
});

test('HK-98-use-3：视频成片成功/失败均写 ai_usage，compose_failed 投影 error', async () => {
  const sink = usageSink();
  const deps = {
    composeFn: async () => ({ ok: true, products: [], qa: { status: 'pass', timeline: { totalMs: 1, scenes: [] } }, manifest: { bundleSha256: 'abc' } }),
    recordAiUsage: sink.recordAiUsage,
  };
  const ok = await tool_compose_video({ spec: { scenes: [] }, runId: 'r1' }, CTX, deps);
  assert.equal(ok.ok, true);
  assert.equal(sink.calls.length, 1);
  assert.equal(sink.calls[0].kind, 'tool_compose_video');

  deps.composeFn = async () => { throw new Error('ffmpeg_missing'); };
  const bad = await tool_compose_video({ spec: { scenes: [] }, runId: 'r2' }, CTX, deps);
  assert.equal(bad.ok, false);
  assert.equal(bad.error, 'compose_failed');
  assert.equal(sink.calls.length, 2);
  assert.equal(sink.calls[1].errorCode, 'compose_failed');
});

test('HK-98-use-4：commonData 投影保留 error、剥掉 code（模型面可见失败原因）', () => {
  const envelope = {
    tool: 'tool_transcribe_audio',
    status: 'error',
    data: { ok: false, code: 'file_not_found', error: 'file_not_found', message: '没找到' },
  };
  const serialized = JSON.parse(serializeToolResultForModel(envelope, 4000, {}));
  assert.equal(serialized.data.error, 'file_not_found');
  assert.equal(serialized.data.code, undefined, 'commonData 白名单不含 code');
});
