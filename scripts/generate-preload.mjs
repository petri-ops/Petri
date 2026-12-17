#!/usr/bin/env node
/**
 * scripts/generate-preload.mjs — 壳层 IPC preload 单一来源生成（HOST-REFACTOR-BF E）。
 *
 * 真源：`src/ipc/channels.js`（通道名唯一注册表）+ `src/preload.template`（桥接逻辑模板，
 * 用 `__IPC_CHANNEL__('group','key')__` 引用通道，不手写通道字符串）。
 * 产物：`src/preload.js`（自包含字面量，sandbox preload 可运行；文件头标注 GENERATED，不手改）。
 *
 * 用法：node scripts/generate-preload.mjs         写回 src/preload.js
 *       node scripts/generate-preload.mjs --check 校验生成物与源一致（漂移即 FAIL）
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TEMPLATE = path.join(ROOT, 'src/preload.template');
const OUTPUT = path.join(ROOT, 'src/preload.js');
const HEADER = '// GENERATED FILE — 真源 src/preload.template + src/ipc/channels.js；由 scripts/generate-preload.mjs 生成，请勿手改。\n';
const MARKER = /__IPC_CHANNEL__\('([^']+)','([^']+)'\)__/g;

function generate() {
  const channels = require(path.join(ROOT, 'src/ipc/channels.js'));
  const template = fs.readFileSync(TEMPLATE, 'utf8');
  const out = template.replace(MARKER, (_m, group, key) => {
    const value = channels && channels[group] && channels[group][key];
    if (typeof value !== 'string' || !value) throw new Error(`unknown channel ${group}.${key}`);
    return `'${value.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}'`;
  });
  if (out.includes('__IPC_CHANNEL__(')) throw new Error('unresolved __IPC_CHANNEL__ marker remains');
  return `${HEADER}${out}`;
}

const expected = generate();
if (process.argv.includes('--check')) {
  const actual = fs.existsSync(OUTPUT) ? fs.readFileSync(OUTPUT, 'utf8') : '';
  if (actual !== expected) {
    console.error('[generate-preload] FAIL: src/preload.js 与 src/preload.template + src/ipc/channels.js 不一致——运行 npm run generate:preload 重生成');
    process.exit(1);
  }
  console.log(`[generate-preload] PASS（src/preload.js 与模板+channels 一致；${(expected.match(/__IPC_CHANNEL__/g) || []).length === 0 ? 'markers 全部解析' : 'markers 未解析'}）`);
} else {
  fs.writeFileSync(OUTPUT, expected);
  console.log('[generate-preload] wrote src/preload.js');
}
