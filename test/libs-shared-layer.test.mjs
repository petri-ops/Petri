/**
 * LIBS-SHARED-LAYER-2026-12-18 — Petri 自有共享库归位 libs/ 终态契约（HK-01）。
 *
 * 锁定：libs/ 只含 libcore + shared-pack-assets + shared-telemetry；
 * host/server 只留 domain/governance/compat 后端子域（无 libcore、无 host/shared-packages、
 * 无 host/shared-backend）；barrel 仍在 libs/libcore/index.js；全部模块加载零断链；
 * src/host 无 shared-backend 旧 require 残留。
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const LIBS = path.join(ROOT, 'libs');
const SRV = path.join(ROOT, 'host/server');
const exists = (rel) => fs.existsSync(path.join(ROOT, rel));
const countJs = (dir) => {
  let n = 0;
  const walk = (x) => { for (const e of fs.readdirSync(x, { withFileTypes: true })) {
    const a = path.join(x, e.name);
    if (e.isDirectory()) { if (!e.isSymbolicLink()) walk(a); } else if (e.name.endsWith('.js')) n++;
  } };
  walk(path.join(ROOT, dir));
  return n;
};

test('libs/ 只含 Petri 自有共享库：libcore + shared-pack-assets + shared-telemetry', () => {
  assert.deepEqual(fs.readdirSync(LIBS).sort(), ['libcore', 'shared-pack-assets', 'shared-telemetry']);
  for (const d of ['libcore', 'shared-pack-assets', 'shared-telemetry']) {
    assert.equal(fs.lstatSync(path.join(LIBS, d)).isSymbolicLink(), false, `${d} 应为实体目录`);
  }
  for (const rel of ['libs/packages', 'libs/shared-backend', 'host/shared-backend', 'host/shared-packages', 'host/server/libcore']) {
    assert.equal(exists(rel), false, `${rel} 必须不存在`);
  }
});

test('libcore 22 JS + barrel 在 libs/libcore；host/server 只留 domain/governance/compat 后端子域', () => {
  const libcore = path.join(LIBS, 'libcore');
  assert.ok(countJs('libs/libcore') >= 22, `libcore JS ${countJs('libs/libcore')} >= 22`);
  assert.ok(fs.existsSync(path.join(libcore, 'index.js')), 'barrel index.js 在场');
  for (const z of ['domain', 'governance', 'compat']) {
    const p = path.join(SRV, z);
    assert.ok(fs.existsSync(p), `${z} 在场`);
    assert.equal(fs.lstatSync(p).isSymbolicLink(), false, `${z} 不得是软链`);
    assert.ok(fs.readdirSync(p).length > 0, `${z} 非空`);
  }
});

test('shared-pack-assets / shared-telemetry 文件与 README 在场', () => {
  for (const rel of [
    'libs/shared-pack-assets/README.md',
    'libs/shared-pack-assets/index.js',
    'libs/shared-telemetry/README.md',
    'libs/shared-telemetry/funnel-events.js',
    'host/packages/std/is-plain-object.js',
  ]) assert.ok(exists(rel), `${rel} 在场`);
});

test('2 个零引用治理 JS 仍删除，对应 JSON 治理数据保留', () => {
  assert.ok(!fs.existsSync(path.join(SRV, 'governance/g0-capability-supply-chain.js')));
  assert.ok(!fs.existsSync(path.join(SRV, 'governance/g0-security-permission.js')));
  assert.ok(fs.existsSync(path.join(SRV, 'governance/g0/capability-supply-chain.json')));
  assert.ok(fs.existsSync(path.join(SRV, 'governance/g0/security-permission-matrix.json')));
});

test('全部共享库与后端子域模块加载零断链', () => {
  let loaded = 0;
  for (const d of ['libs/libcore', 'libs/shared-pack-assets', 'libs/shared-telemetry', 'host/server/domain', 'host/server/governance', 'host/server/compat']) {
    const walk = (x) => {
      for (const e of fs.readdirSync(x, { withFileTypes: true })) {
        const a = path.join(x, e.name);
        if (e.isDirectory()) { if (!e.isSymbolicLink()) walk(a); }
        else if (e.name.endsWith('.js')) { assert.doesNotThrow(() => require(a), `${d}/${e.name} 可加载`); loaded++; }
      }
    };
    walk(path.join(ROOT, d));
  }
  assert.ok(loaded >= 160, `加载模块数 ${loaded} >= 160`);
});

test('src/host 无 shared-backend 旧 require 残留，libs/packages 依赖已清零', () => {
  const hits = [];
  const walk = (d) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) { if (e.name !== 'node_modules' && !e.isSymbolicLink()) walk(p); continue; }
      if (!/\.(js|mjs|cjs|ts|tsx)$/.test(e.name)) continue;
      const text = fs.readFileSync(p, 'utf8');
      if (/require\(['"][^'"]*shared-backend/.test(text)) hits.push(`${path.relative(ROOT, p)}:shared-backend`);
      if (/require\(['"][^'"]*libs\/packages/.test(text)) hits.push(`${path.relative(ROOT, p)}:libs/packages`);
      if (/require\(['"][^'"]*host\/server\/libcore/.test(text)) hits.push(`${path.relative(ROOT, p)}:host/server/libcore`);
    }
  };
  for (const d of ['src', 'host']) walk(path.join(ROOT, d));
  assert.deepEqual(hits, [], `旧依赖残留：${hits.join(', ')}`);
});

test('barrel 导出面冻结为 configure + initSharedBackend', () => {
  const keys = Object.keys(require(path.join(LIBS, 'libcore/index.js'))).sort();
  assert.deepEqual(keys, ['configure', 'initSharedBackend']);
});
