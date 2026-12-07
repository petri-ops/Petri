/**
 * item98 Wave 0B HK-01 — 纯死代码清理：routes/_helpers 5 死文件、RS background/lineage 残留、
 * 重复 /api/health 注册。红测先行：先钉「应删文件仍存在 / 重复注册仍在」，删除后转绿。
 */
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const exists = (rel) => fs.existsSync(path.join(ROOT, rel));

const DEAD_HELPERS = [
  'core/petri-server/routes/_helpers/context.js',
  'core/petri-server/routes/_helpers/format.js',
  'core/petri-server/routes/_helpers/repository.js',
  'core/petri-server/routes/_helpers/storage.js',
  'core/petri-server/routes/_helpers/workflow.js',
];

const RS_REMNANTS = [
  'core/shared-backend/result-studio-background.js',
  'core/shared-backend/result-studio-background-child.js',
  'core/shared-backend/result-studio-lineage.js',
  'test/result-studio-background.test.mjs',
  'test/block127-lineage.test.mjs',
];

test('HK-98-clean-1：routes/_helpers 5 个无引用死文件已删除，存活 helper 保留', () => {
  for (const rel of DEAD_HELPERS) assert.equal(exists(rel), false, `${rel} 应删除`);
  for (const rel of [
    'core/petri-server/routes/_helpers/validate.js',
    'core/petri-server/routes/_helpers/harness-shared.js',
    'core/petri-server/routes/_helpers/workspace-file-index.js',
  ]) assert.equal(exists(rel), true, `${rel} 仍在用，不得误删`);
});

test('HK-98-clean-2：RS background/lineage 残留（含专属测试）已删除', () => {
  for (const rel of RS_REMNANTS) assert.equal(exists(rel), false, `${rel} 应删除`);
});

test('HK-98-clean-3：/api/health 只在 modular registry 注册一次，权限门字段不丢', () => {
  const registry = read('core/petri-server/routes/index.js');
  const main = read('core/petri-server/server-main.js');
  assert.equal((registry.match(/app\.get\(['"]\/api\/health['"]/g) || []).length, 1);
  assert.equal((main.match(/app\.get\(['"]\/api\/health['"]/g) || []).length, 0, 'server-main 的 legacy 重复注册须删除');
  assert.match(registry, /permissionGateDegraded/, '被删 legacy 面的字段须并入 modular handler');
});

test('HK-98-clean-4：删除文件在源码/测试/脚本/package.json 中无残留引用', () => {
  const escaped = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const exactPaths = [...DEAD_HELPERS, ...RS_REMNANTS];
  const needles = [
    ...DEAD_HELPERS.map((rel) => `_helpers/${path.basename(rel, '.js')}`),
    'result-studio-background', 'result-studio-background-child', 'result-studio-lineage',
  ];
  const pkg = read('package.json');
  for (const rel of exactPaths) assert.doesNotMatch(pkg, new RegExp(escaped(rel)), `package.json 仍引用 ${rel}`);
  for (const root of ['core', 'src', 'scripts', 'test']) {
    const walk = (current) => {
      for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
        if (entry.name === 'node_modules' || entry.name === '.git') continue;
        const full = path.join(current, entry.name);
        if (entry.isDirectory()) { walk(full); continue; }
        if (!/\.(js|mjs|cjs|ts|tsx|json)$/.test(entry.name)) continue;
        const body = fs.readFileSync(full, 'utf8');
        const rel = path.relative(ROOT, full);
        if (RS_REMNANTS.includes(rel) || rel.endsWith('item98-dead-code-cleanup.test.mjs')) continue;
        for (const needle of needles) {
          assert.ok(!body.includes(needle), `${rel} 仍引用 ${needle}`);
        }
      }
    };
    walk(path.join(ROOT, root));
  }
});
