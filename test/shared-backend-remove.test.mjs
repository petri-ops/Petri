/**
 * SHARED-BACKEND-REMOVE-2026-12-18 — shared-backend 层彻底移除终态契约（HK-01）。
 *
 * 锁定：host/shared-backend 旧路径软链与 libs/ 全部退场；core + barrel 归位
 * host/server/libcore，domain/governance/compat 为 host/server 实体子域；
 * 全部模块加载零断链；旧 shared-backend 路径不再可达、src/host 无旧 require 残留。
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SRV = path.join(ROOT, 'host/server');
const countJs = (d) => {
  let n = 0;
  const walk = (x) => { for (const e of fs.readdirSync(x, { withFileTypes: true })) {
    const a = path.join(x, e.name);
    if (e.isDirectory()) { if (!e.isSymbolicLink()) walk(a); } else if (e.name.endsWith('.js')) n++;
  } };
  walk(path.join(SRV, d));
  return n;
};

test('shared-backend 层与 libs/ 彻底退场', () => {
  for (const rel of ['host/shared-backend', 'libs/shared-backend', 'libs/packages', 'libs']) {
    assert.equal(fs.existsSync(path.join(ROOT, rel)), false, `${rel} 必须不存在`);
  }
  for (const rel of [
    'host/server/libcore/index.js',
    'host/server/libcore/init.js',
    'host/server/domain/pack-registry.js',
    'host/server/governance/g0-baseline.js',
    'host/server/compat/skill-registry.js',
    'host/packages/std/is-plain-object.js',
  ]) {
    assert.ok(fs.existsSync(path.join(ROOT, rel)), `${rel} 在场`);
  }
});

test('core 22 JS + barrel 归位 host/server/libcore 实体目录', () => {
  const libcore = path.join(SRV, 'libcore');
  assert.equal(fs.lstatSync(libcore).isSymbolicLink(), false, 'libcore 不得是软链');
  assert.ok(countJs('libcore') >= 22, `libcore JS ${countJs('libcore')} >= 22`);
  assert.ok(fs.existsSync(path.join(libcore, 'index.js')), 'barrel index.js 在场');
  for (const z of ['domain', 'governance', 'compat']) {
    assert.equal(fs.lstatSync(path.join(SRV, z)).isSymbolicLink(), false, `${z} 不得是软链`);
    assert.ok(countJs(z) > 0, `${z} 非空`);
  }
});

test('2 个零引用治理 JS 仍删除，对应 JSON 治理数据保留', () => {
  assert.ok(!fs.existsSync(path.join(SRV, 'governance/g0-capability-supply-chain.js')));
  assert.ok(!fs.existsSync(path.join(SRV, 'governance/g0-security-permission.js')));
  assert.ok(fs.existsSync(path.join(SRV, 'governance/g0/capability-supply-chain.json')));
  assert.ok(fs.existsSync(path.join(SRV, 'governance/g0/security-permission-matrix.json')));
});

test('全部宿主子域模块加载零断链', () => {
  let loaded = 0;
  for (const d of ['libcore', 'domain', 'governance', 'compat']) {
    const walk = (x) => {
      for (const e of fs.readdirSync(x, { withFileTypes: true })) {
        const a = path.join(x, e.name);
        if (e.isDirectory()) { if (!e.isSymbolicLink()) walk(a); }
        else if (e.name.endsWith('.js')) { assert.doesNotThrow(() => require(a), `${d}/${e.name} 可加载`); loaded++; }
      }
    };
    walk(path.join(SRV, d));
  }
  assert.ok(loaded >= 160, `加载模块数 ${loaded} >= 160`);
});

test('旧路径不可达、无 shared-backend/lib  依赖残留', () => {
  for (const old of [
    'host/shared-backend',
    'host/shared-backend/domain/pack-registry.js',
    'host/shared-backend/core/data-paths.js',
    'libs/shared-backend/index.js',
  ]) assert.equal(fs.existsSync(path.join(ROOT, old)), false, `${old} 不可达`);
  const hits = [];
  const walk = (d) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const p = path.join(d, e.name);
      if (e.isDirectory()) { if (e.name !== 'node_modules' && !e.isSymbolicLink()) walk(p); continue; }
      if (!/\.(js|mjs|cjs|ts|tsx)$/.test(e.name)) continue;
      const text = fs.readFileSync(p, 'utf8');
      if (/require\(['"][^'"]*shared-backend/.test(text)) hits.push(`${path.relative(ROOT, p)}:require`);
      if (text.includes('libs/packages')) hits.push(`${path.relative(ROOT, p)}:libs/packages`);
    }
  };
  for (const d of ['src', 'host']) walk(path.join(ROOT, d));
  assert.deepEqual(hits, [], `旧依赖残留：${hits.join(', ')}`);
});

test('barrel 导出面冻结为 configure + initSharedBackend', () => {
  const keys = Object.keys(require(path.join(SRV, 'libcore/index.js'))).sort();
  assert.deepEqual(keys, ['configure', 'initSharedBackend']);
});
