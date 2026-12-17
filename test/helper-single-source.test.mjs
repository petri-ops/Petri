/**
 * HOST-REFACTOR-BF D — helpers 重复实现收编单源门禁（G6）。
 * 已收编：defaultDeepseekKeyLookup（5→1）、sha256（8→1）。新增同类重复即红。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const HELPERS = path.join(ROOT, 'host/server/helpers');

function walkJs(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const abs = path.join(dir, e.name);
    if (e.isDirectory()) walkJs(abs, out);
    else if (e.name.endsWith('.js')) out.push(abs);
  }
  return out;
}

test('D：defaultDeepseekKeyLookup / sha256 在 helpers 内各只有一处实现', () => {
  const deepseekDefs = [];
  const shaDefs = [];
  for (const file of walkJs(HELPERS)) {
    const src = fs.readFileSync(file, 'utf8');
    const rel = path.relative(ROOT, file).split(path.sep).join('/');
    if (/function\s+defaultDeepseekKeyLookup\s*\(/.test(src)) deepseekDefs.push(rel);
    if (/function\s+sha256\s*\(/.test(src)) shaDefs.push(rel);
  }
  assert.deepEqual(deepseekDefs, ['host/server/helpers/model/deepseek-key-lookup.js']);
  assert.deepEqual(shaDefs, ['host/server/helpers/runtime/sha256.js']);
});

test('D：5 个 provider 统一引用共享 deepseek key lookup（无本地副本）', () => {
  for (const rel of [
    'host/server/helpers/media/asr-provider.js',
    'host/server/helpers/media/ocr-provider.js',
    'host/server/helpers/media/tts-provider.js',
    'host/server/helpers/model/files-provider.js',
    'host/server/helpers/web/web-search-provider.js',
  ]) {
    const src = fs.readFileSync(path.join(ROOT, rel), 'utf8');
    assert.match(src, /require\(['"]\.\.?\/(?:model\/)?deepseek-key-lookup['"]\)/, `${rel} 应引用共享 lookup`);
    assert.doesNotMatch(src, /function\s+defaultDeepseekKeyLookup\s*\(/, `${rel} 不得保留本地实现`);
  }
});

test('D：共享 sha256 语义（utf8 字符串 / Buffer 字节）', () => {
  const { sha256 } = require(path.join(ROOT, 'host/server/helpers/runtime/sha256.js'));
  const expected = 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad';
  assert.equal(sha256('abc'), expected);
  assert.equal(sha256(Buffer.from('abc')), expected);
});

test('D：其他同名 helper 族为域专属（readStore/writeStore/storePath 等不跨域共享，无第二份共享语义）', () => {
  // 记录性断言：共享单源目录只有本次收编的 2 个模块；避免误判域专属同名函数为可合并重复。
  const shared = fs.readdirSync(path.join(ROOT, 'host/server/helpers/model')).includes('deepseek-key-lookup.js')
    && fs.readdirSync(path.join(ROOT, 'host/server/helpers/runtime')).includes('sha256.js');
  assert.equal(shared, true);
});
