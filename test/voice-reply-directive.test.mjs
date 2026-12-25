/**
 * UI-797：实时语音回合动态口语约束（保留项目上下文 + 不污染 staticPrefix 缓存）。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(import.meta.dirname, '..');
const { appendVoiceReplyDirective } = require(path.join(ROOT, 'server/helpers/agent/voice-reply-directive.js'));

test('UI-797：非语音回合原样返回，语音回合追加短口语约束且保留项目上下文声明', () => {
  const base = '项目上下文：demo';
  assert.equal(appendVoiceReplyDirective(base, undefined), base);
  assert.equal(appendVoiceReplyDirective(base, { voiceReplyMode: false }), base);

  const voiced = appendVoiceReplyDirective(base, { voiceReplyMode: true });
  assert.ok(voiced.startsWith(base));
  assert.match(voiced, /1 到 2 句短话/);
  assert.match(voiced, /---/);
  assert.match(voiced, /保留完整项目上下文/);
  assert.match(voiced, /安全审批边界/);
});

test('UI-797：agent-runner 将语音约束放进 dynamicContext 而非 staticPrefix', () => {
  const src = fs.readFileSync(path.join(ROOT, 'server/agent-runner.js'), 'utf8');
  assert.match(src, /const dynamicContext = require\('\.\/helpers\/agent\/voice-reply-directive'\)\.appendVoiceReplyDirective\(systemPrompt, context\);/);
  assert.doesNotMatch(src, /staticPrefix\s*=\s*.*appendVoiceReplyDirective/);
});
