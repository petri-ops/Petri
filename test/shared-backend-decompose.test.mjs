/**
 * SHARED-BACKEND-DECOMPOSE-2026-12-18 — 拆分终态契约。
 * 锁定：libs 只剩 core 共享内核 + 3 条回指软链；domain/governance/compat 归位 server；
 * 内部引用零断链；2 个零引用治理 JS 已删；外部旧路径经软链零改动可达。
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SB = path.join(ROOT, 'libs/shared-backend');
const SRV = path.join(ROOT, 'host/server');

test('libs/shared-backend 物理上只剩 core + 根文件 + 3 条回指软链', () => {
  const entries = fs.readdirSync(SB).sort();
  assert.deepEqual(entries, ['CHANGELOG.md', 'compat', 'core', 'domain', 'governance', 'index.js', 'package.json']);
  for (const l of ['domain', 'governance', 'compat']) {
    assert.equal(fs.lstatSync(path.join(SB, l)).isSymbolicLink(), true, `${l} 应为软链`);
  }
  assert.equal(fs.statSync(path.join(SB, 'core')).isDirectory(), true, 'core 为实体目录');
});

test('domain/governance/compat 实体归位 host/server', () => {
  const countJs = (d) => {
    let n = 0;
    const walk = (x) => { for (const e of fs.readdirSync(x, { withFileTypes: true })) {
      const a = path.join(x, e.name);
      if (e.isDirectory()) walk(a); else if (e.name.endsWith('.js')) n++;
    } };
    walk(path.join(SRV, d)); return n;
  };
  assert.ok(countJs('domain') >= 110, `domain JS ${countJs('domain')}`);
  assert.ok(countJs('governance') >= 15, `governance JS ${countJs('governance')}`);
  assert.ok(countJs('compat') >= 10, `compat JS ${countJs('compat')}`);
});

test('2 个零引用治理 JS 已删除，对应 JSON 治理数据仍在', () => {
  assert.ok(!fs.existsSync(path.join(SRV, 'governance/g0-capability-supply-chain.js')));
  assert.ok(!fs.existsSync(path.join(SRV, 'governance/g0-security-permission.js')));
  assert.ok(fs.existsSync(path.join(SRV, 'governance/g0/capability-supply-chain.json')));
  assert.ok(fs.existsSync(path.join(SRV, 'governance/g0/security-permission-matrix.json')));
});

test('全部搬迁模块加载零断链（含软链回指）', () => {
  let loaded = 0;
  for (const d of ['libs/shared-backend/core', 'host/server/domain', 'host/server/governance', 'host/server/compat']) {
    const abs = path.join(ROOT, d);
    const walk = (x) => {
      for (const e of fs.readdirSync(x, { withFileTypes: true })) {
        const a = path.join(x, e.name);
        if (e.isDirectory()) { if (!e.isSymbolicLink()) walk(a); }
        else if (e.name.endsWith('.js')) { assert.doesNotThrow(() => require(a), `${d}/${e.name} 可加载`); loaded++; }
      }
    };
    walk(abs);
  }
  assert.ok(loaded >= 160, `加载模块数 ${loaded} >= 160`);
});

test('外部旧路径经软链零改动可达', () => {
  const check = (rel) => {
    const p = path.join(ROOT, 'host/shared-backend', rel);
    assert.ok(fs.existsSync(p), `host/shared-backend/${rel} 经软链可达`);
  };
  check('domain/pack-registry.js');
  check('domain/git-adapter.js');
  check('governance/g0-baseline.js');
  check('compat/skill-registry.js');
  check('core/data-paths.js');
});

test('barrel 导出面仍冻结为 configure + initSharedBackend', () => {
  const keys = Object.keys(require(path.join(SB, 'index.js'))).sort();
  assert.deepEqual(keys, ['configure', 'initSharedBackend']);
});
