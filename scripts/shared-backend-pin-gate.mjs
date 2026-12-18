#!/usr/bin/env node
/**
 * gate:shared-backend — 校验 Petri 对本地独立仓 petri-shared-backend 的 pin 与单源挂载。
 * 与 kernel/pack-kit/skill-kit pin gate 同构：
 * - pin schema/HEAD/工作区干净/tag；
 * - host/shared-backend 为符号链接指向 <repo>/shared-backend；
 * - <repo>/packages/ 下 8 条跨仓软链可达；
 * - 真源冻结面 sha256 == pin.sourceFreezeSha256。
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const PIN_FILE = 'petri-shared-backend.pin.json';
const failures = [];
const fail = (msg) => failures.push(msg);
const sha256 = (buf) => crypto.createHash('sha256').update(buf).digest('hex');

function listFiles(dir, base = dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const abs = path.join(dir, e.name);
    if (e.isDirectory()) listFiles(abs, base, out);
    else if (e.isFile()) out.push(path.relative(base, abs).split(path.sep).join('/'));
  }
  return out;
}
function computeFreeze(src) {
  const files = listFiles(src).sort();
  const lines = files.map((rel) => {
    const buf = fs.readFileSync(path.join(src, rel));
    return `${rel}\0${sha256(buf)}\0${buf.length}\n`;
  });
  return { files: files.length, sha256: sha256(Buffer.from(lines.join(''), 'utf8')) };
}

let pin = null;
try {
  pin = JSON.parse(fs.readFileSync(path.join(ROOT, PIN_FILE), 'utf8'));
  if (pin.schemaVersion !== 1 || pin.kind !== 'petri-shared-backend-repo-pin') fail(`${PIN_FILE} schema/kind 非法`);
} catch (e) { fail(`无法读取 ${PIN_FILE}: ${e.message}`); }

if (pin) {
  const repo = path.resolve(ROOT, pin.repo || '');
  if (!fs.existsSync(repo)) {
    fail(`repo 不存在: ${pin.repo}`);
  } else {
    try {
      const head = execFileSync('git', ['-C', repo, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
      if (head !== pin.commit) fail(`HEAD=${head} != pin.commit=${pin.commit}`);
      const dirty = execFileSync('git', ['-C', repo, 'status', '--porcelain'], { encoding: 'utf8' }).trim();
      if (dirty) fail('独立仓工作区不干净');
      const tags = execFileSync('git', ['-C', repo, 'tag', '--points-at', 'HEAD'], { encoding: 'utf8' }).trim().split('\n').filter(Boolean);
      if (!tags.includes(pin.tag)) fail(`HEAD 缺 tag ${pin.tag}（现有 ${tags.join(',')}）`);
    } catch (e) { fail(`读取 git 状态失败: ${e.message}`); }

    // 符号链接挂载
    const link = path.join(ROOT, pin.sourceRoot);
    let st = null;
    try { st = fs.lstatSync(link); } catch { /* missing */ }
    if (!st || !st.isSymbolicLink()) fail(`${pin.sourceRoot} 不是符号链接`);
    else {
      const target = fs.readlinkSync(link);
      const expected = path.relative(path.dirname(link), path.join(pin.repo, 'shared-backend')).split(path.sep).join('/');
      if (target.split(path.sep).join('/') !== expected) fail(`链接指向 ${target} != ${expected}`);
      if (!fs.existsSync(path.join(link, 'index.js'))) fail('符号链接目标不可达（index.js 缺失）');
    }

    // 跨仓软链
    for (const p of ['kernel', 'std', 'kernel-adapters', 'shared-config', 'pack-sdk', 'skill-sdk', 'host-executors', 'electron-backend']) {
      if (!fs.existsSync(path.join(repo, 'packages', p))) fail(`独立仓 packages/${p} 软链不可达`);
    }

    // 真源冻结面
    try {
      const d = computeFreeze(path.join(repo, 'shared-backend'));
      if (d.sha256 !== pin.sourceFreezeSha256) fail(`真源冻结面漂移: ${d.sha256} != ${pin.sourceFreezeSha256}`);
    } catch (e) { fail(`计算冻结面失败: ${e.message}`); }
  }
}

if (failures.length) {
  console.error('[shared-backend-pin] FAIL');
  for (const f of failures) console.error('  - ' + f);
  process.exitCode = 1;
} else {
  console.log('[shared-backend-pin] PASS（HEAD/tag 对齐 · 符号链接挂载 · 8 跨仓软链可达 · 真源冻结面一致）');
}
