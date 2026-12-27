/**
 * 试用反馈⑨（owner msg_91d38f2e2664）：composer 麦克风按钮图标修正（play→mic）
 * + 与速记板（ScratchpadDock）位置对换。HK-01 静态契约。
 */
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const mic = read('frontend/src/components/copilot/SimpleChat/ComposerMicButton.tsx');
const chat = read('frontend/src/components/copilot/SimpleChat/SimpleChatComposer.tsx');

test('HK-01-1：空闲态麦克风图标为 mic（不再是 play 三角）', () => {
  assert.match(mic, /mic\.recording \? 'square' : 'mic'/);
  assert.doesNotMatch(mic, /'square' : 'play'/);
});

test('HK-01-2：录音中仍为 square 停止图标（状态语义不变）', () => {
  assert.match(mic, /mic\.recording \? 'square'/);
});

test('HK-01-3：UI-829 已移除速记板与输入框左侧知识空间开关', () => {
  assert.equal(chat.includes('<ScratchpadDock'), false, 'ScratchpadDock 不应再挂载');
  assert.equal(chat.includes('knowledge-composer-toggle'), false, 'knowledge-composer-toggle 不应再挂载');
});

test('HK-01-4：麦克风按钮仍保留 onTranscript 语义', () => {
  assert.match(chat, /<ComposerMicButton[\s\S]{0,200}onTranscript/);
});
