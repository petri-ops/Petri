/**
 * 实时语音第 2A 步（macOS 本机离线朗读）单元测试与实机 WAV 验证。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(import.meta.dirname, '..');
const { synthesizeLocalSpeech } = require(path.join(ROOT, 'server/helpers/media/local-tts.js'));

test('2A：非法音色名、空文本、超长文本与非 macOS 平台均诚实拒绝', async () => {
  const empty = await synthesizeLocalSpeech({ text: '   ' });
  assert.equal(empty.ok, false);
  assert.equal(empty.code, 'tts_text_missing');

  const badVoice = await synthesizeLocalSpeech({ text: '你好', voice: 'Tingting; rm -rf /' });
  assert.equal(badVoice.ok, false);
  assert.equal(badVoice.code, 'tts_voice_invalid');

  const tooLong = await synthesizeLocalSpeech({ text: '字'.repeat(601) });
  assert.equal(tooLong.ok, false);
  assert.equal(tooLong.code, 'tts_text_too_long');

  const win = await synthesizeLocalSpeech({ text: '你好', platform: 'win32' });
  assert.equal(win.ok, false);
  assert.equal(win.code, 'local_tts_unsupported');
});

test('2A：macOS 本机 Tingting 真实生成 RIFF WAVE 音频', async () => {
  if (process.platform !== 'darwin') return;
  const res = await synthesizeLocalSpeech({ text: '你好，我在听。', voice: 'Tingting' });
  assert.equal(res.ok, true);
  assert.equal(res.provider, 'local-say');
  assert.equal(res.format, 'wav');
  assert.equal(res.audio.toString('ascii', 0, 4), 'RIFF');
  assert.equal(res.audio.toString('ascii', 8, 12), 'WAVE');
  assert.ok(res.audio.length > 1000);
});
