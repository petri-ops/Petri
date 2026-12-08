#!/usr/bin/env node
// W6-02/W6-03（repair-roadmap-2026-12-07）— package-lock 供应链完整性门。
//
// 三条断言（任一红即 exit 1）：
//  1) 生产条目（非 dev/optional 标记）必须带 resolved + integrity —— 缺失 =
//     重装不可复现（v0.0.5 实案：83 条只按版本号钉住，npm 无法校验来源）；
//  2) resolved 必须指向 registry.npmjs.org —— 此前混用 npmjs(387)/npmmirror(243)
//     两个源，锁文件随机器漂移（.npmrc 仓库级钉死 npmjs 单源后归一）；
//  3) 同名包（跨嵌套层级）版本冲突清单 —— 仅报告不红（dedupe 残留属正常 npm
//     行为，透明化供供应链审计）。
//
// 用法：node scripts/gate-lock-integrity.mjs [--update]
//   --update = 把「生产条目缺 integrity」自动修（从 npmjs registry 拉精确版本
//   元数据回填，零版本漂移）；默认 check 只读。
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const LOCK = path.join(ROOT, 'package-lock.json');
const NPMJS = 'https://registry.npmjs.org/';

async function fetchMeta(name, version) {
  const url = `${NPMJS}${name.replace('/', '%2f')}/${version}`;
  const r = await fetch(url, { signal: AbortSignal.timeout(20000) });
  if (!r.ok) throw new Error(`${name}@${version} → HTTP ${r.status}`);
  return (await r.json()).dist;
}

async function main() {
  const update = process.argv.includes('--update');
  if (!fs.existsSync(LOCK)) {
    console.error('[lock-integrity] FAIL：package-lock.json 缺席');
    process.exitCode = 1;
    return;
  }
  const lock = JSON.parse(fs.readFileSync(LOCK, 'utf8'));
  const missing = [];
  const wrongRegistry = [];
  const versionConflicts = new Map(); // name → Set(versions)

  for (const [k, v] of Object.entries(lock.packages || {})) {
    if (!k) continue; // 根条目无元数据
    const isProd = !v.dev && !v.optional;
    if (isProd && (!v.resolved || !v.integrity)) missing.push(k);
    if (v.resolved && !v.resolved.startsWith(NPMJS)) wrongRegistry.push(`${k} → ${v.resolved.slice(0, 60)}`);
    const segs = k.split('node_modules/');
    const name = segs[segs.length - 1];
    if (name && v.version) {
      if (!versionConflicts.has(name)) versionConflicts.set(name, new Set());
      versionConflicts.get(name).add(v.version);
    }
  }

  if (update && missing.length > 0) {
    console.log(`[lock-integrity] --update：回填 ${missing.length} 条生产条目元数据…`);
    const queue = missing.map((k) => [k, lock.packages[k]]);
    let fixed = 0;
    const failed = [];
    let idx = 0;
    const CONC = 8;
    async function worker() {
      while (idx < queue.length) {
        const [k, v] = queue[idx++];
        const segs = k.split('node_modules/');
        const name = segs[segs.length - 1];
        try {
          const dist = await fetchMeta(name, v.version);
          v.resolved = dist.tarball;
          v.integrity = dist.integrity;
          fixed += 1;
        } catch (e) {
          failed.push(`${k}: ${e.message}`);
        }
      }
    }
    await Promise.all(Array.from({ length: CONC }, worker));
    fs.writeFileSync(LOCK, JSON.stringify(lock, null, 2) + '\n');
    console.log(`[lock-integrity] --update 回填 ${fixed} 条${failed.length ? `，失败 ${failed.length} 条` : ''}`);
    if (failed.length) {
      console.error('[lock-integrity] FAIL --update 有失败条目（重跑处理）');
      process.exitCode = 1;
      return;
    }
  }

  const conflicts = [...versionConflicts.entries()]
    .filter(([, versions]) => versions.size > 1)
    .map(([name, versions]) => `${name}: ${[...versions].join(' / ')}`);

  const problems = [];
  if (!update || missing.length > 0) {
    if (missing.length > 0) problems.push(`生产条目缺 resolved/integrity（${missing.length} 条）：${missing.slice(0, 5).join(', ')}${missing.length > 5 ? ' …' : ''}`);
  }
  if (wrongRegistry.length > 0) problems.push(`resolved 非 npmjs（${wrongRegistry.length} 条）：${wrongRegistry.slice(0, 3).join('; ')}`);

  if (problems.length > 0) {
    console.error('[lock-integrity] FAIL 门禁违规：');
    for (const p of problems) console.error('  - ' + p);
    console.error('  修复：node scripts/gate-lock-integrity.mjs --update（registry 精确版本回填，零漂移）');
    process.exitCode = 1;
    return;
  }
  console.log(`[lock-integrity] PASS（${npmjsCount(lock)} 条生产+开发条目全量 npmjs+integrity；版本冲突 ${conflicts.length} 组仅报告）`);
  if (conflicts.length > 0) {
    for (const c of conflicts.slice(0, 8)) console.log('  [report] ' + c);
  }
}

function npmjsCount(lock) {
  let n = 0;
  for (const [k, v] of Object.entries(lock.packages || {})) {
    if (k && v.resolved && v.integrity) n += 1;
  }
  return n;
}

main().catch((e) => { console.error('[lock-integrity]', e); process.exit(1); });
