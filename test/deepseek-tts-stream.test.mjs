import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { TTS_WS_ENDPOINT, TTS_WS_SAMPLE_RATE, synthesizeSpeechStream } = require('../server/helpers/media/tts-provider.js');

function createFakeWsClass(behavior) {
  return class FakeWs {
    constructor(url, protocols) {
      this.url = url;
      this.protocols = protocols;
      this.readyState = 0;
      this.sent = [];
      this.listeners = new Map();
      this.binaryType = 'blob';
      queueMicrotask(() => behavior(this));
    }
    addEventListener(name, fn) {
      const list = this.listeners.get(name) || [];
      list.push(fn);
      this.listeners.set(name, list);
    }
    removeEventListener(name, fn) {
      const list = this.listeners.get(name) || [];
      this.listeners.set(name, list.filter((x) => x !== fn));
    }
    emit(name, ev) {
      for (const fn of this.listeners.get(name) || []) fn(ev);
    }
    send(payload) {
      this.sent.push(payload);
    }
    close() {
      if (this.readyState === 3) return;
      this.readyState = 3;
      this.emit('close', { code: 1000 });
    }
  };
}

test('UI-807: synthesizeSpeechStream connects with bearer subprotocol and streams 24kHz PCM chunks', async () => {
  assert.equal(TTS_WS_ENDPOINT, 'wss://api.deepseek.com/v1/tools/tts');
  assert.equal(TTS_WS_SAMPLE_RATE, 24000);
  const chunks = [];
  let seenUrl = '';
  let seenProtocols = [];
  let seenSent = [];
  const FakeWs = createFakeWsClass((ws) => {
    seenUrl = ws.url;
    seenProtocols = ws.protocols;
    ws.readyState = 1;
    ws.emit('open', {});
    seenSent = ws.sent;
    const pcm = new Uint8Array([1, 2, 3, 4]).buffer;
    ws.emit('message', { data: pcm });
    ws.emit('message', { data: JSON.stringify({ event: 'finish', code: 'success', message: 'completed' }) });
  });

  const res = await synthesizeSpeechStream({
    text: '流式语音测试',
    voiceId: 'stella',
    config: { enabled: true, provider: 'deepseek', filterMarkdown: true, timeoutMs: 5000 },
    getApiKeyFn: () => 'sk-test-key',
    WebSocketImpl: FakeWs,
    onChunk: (chunk) => chunks.push(chunk.byteLength),
  });

  assert.equal(res.ok, true);
  assert.equal(res.sampleRate, 24000);
  assert.equal(res.cost.bytes, 4);
  assert.deepEqual(chunks, [4]);
  assert.match(seenUrl, /^wss:\/\/api\.deepseek\.com\/v1\/tools\/tts\?voice_id=stella&format=pcm/);
  assert.deepEqual(seenProtocols, ['tts', 'bearer.sk-test-key']);
  assert.equal(JSON.parse(seenSent[0]).event, 'text');
  assert.equal(JSON.parse(seenSent[1]).event, 'finish_text');
});

test('UI-807: synthesizeSpeechStream cancels cleanly on abort and fails honestly on WS error', async () => {
  const ctrl = new AbortController();
  let closedOnAbort = false;
  const AbortWs = createFakeWsClass((ws) => {
    ws.readyState = 1;
    ws.emit('open', {});
    const origClose = ws.close.bind(ws);
    ws.close = () => {
      closedOnAbort = true;
      origClose();
    };
    ctrl.abort();
  });
  const aborted = await synthesizeSpeechStream({
    text: '会被中断',
    config: { enabled: true, provider: 'deepseek', timeoutMs: 5000 },
    signal: ctrl.signal,
    getApiKeyFn: () => 'sk-test-key',
    WebSocketImpl: AbortWs,
  });
  assert.equal(aborted.ok, false);
  assert.equal(aborted.code, 'tts_aborted');
  assert.equal(closedOnAbort, true);

  const ErrWs = createFakeWsClass((ws) => {
    ws.emit('error', new Error('boom'));
  });
  const failed = await synthesizeSpeechStream({
    text: '失败测试',
    config: { enabled: true, provider: 'deepseek', timeoutMs: 5000 },
    getApiKeyFn: () => 'sk-test-key',
    WebSocketImpl: ErrWs,
  });
  assert.equal(failed.ok, false);
  assert.equal(failed.code, 'tts_ws_error');
});
