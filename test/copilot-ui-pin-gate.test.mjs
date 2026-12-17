/**
 * MAIN-REPO-EXTRACT E5 定向测试：copilot-ui pin / 符号链接 / 门禁脚本与前端消费面。
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

test('copilot-ui-repo.pin.json 与 host/packages/copilot-ui 包级符号链接一致', () => {
  const pin = JSON.parse(read('copilot-ui-repo.pin.json'));
  assert.equal(pin.schemaVersion, 1);
  assert.equal(pin.kind, 'copilot-ui-repo-pin');
  assert.equal(pin.repo, '../petri-copilot-ui');
  assert.equal(pin.packagesDir, 'host/packages');
  assert.equal(pin.packages['@petri/copilot-ui'], '0.1.0');
  assert.match(pin.copilotUiFreezeSha256, /^[0-9a-f]{64}$/);
  const link = path.join(ROOT, pin.packagesDir, 'copilot-ui');
  assert.equal(fs.lstatSync(link).isSymbolicLink(), true);
  assert.equal(fs.realpathSync(link), fs.realpathSync(path.join(ROOT, pin.repo, 'packages', 'copilot-ui')));
});

test('gate:copilot-ui 脚本通过', () => {
  const res = spawnSync(process.execPath, [path.join(ROOT, 'scripts/copilot-ui-pin-gate.mjs')], { encoding: 'utf8' });
  assert.equal(res.status, 0, res.stderr || res.stdout);
  assert.match(res.stdout, /\[copilot-ui-pin\] PASS/);
});

test('shared-copilot 已退场：旧目录不存在，三个前端消费点指向 host/packages/copilot-ui/src', () => {
  assert.equal(fs.existsSync(path.join(ROOT, 'host/shared-packages/shared-copilot')), false);
  assert.match(read('frontend/src/App.tsx'), /from '\.\.\/\.\.\/host\/packages\/copilot-ui\/src\/api-inject'/);
  assert.match(read('frontend/src/components/copilot/copilotMarkdown.tsx'), /host\/packages\/copilot-ui\/src\/copilotMarkdown/);
  const lib = read('frontend/src/lib/chat-file-references.ts');
  assert.match(lib, /host\/packages\/copilot-ui\/src\/chat-file-references/);
  assert.match(lib, /host\/packages\/copilot-ui\/src\/copilotMarkdown/);
  assert.doesNotMatch(lib, /host\/shared-packages\/shared-copilot/);
});

test('prebuild/closeout 已接入 gate:copilot-ui；exports 7 子路径在 kit 真源可解析', () => {
  const pkg = JSON.parse(read('package.json'));
  assert.match(pkg.scripts.prebuild, /node scripts\/copilot-ui-pin-gate\.mjs/);
  assert.match(pkg.scripts.closeout, /--gate gate:copilot-ui/);
  assert.equal(pkg.scripts['gate:copilot-ui'], 'node scripts/copilot-ui-pin-gate.mjs');
  const kitPkg = JSON.parse(read('host/packages/copilot-ui/package.json'));
  assert.equal(Object.keys(kitPkg.exports).length, 7);
  for (const target of Object.values(kitPkg.exports)) {
    assert.equal(fs.existsSync(path.join(ROOT, 'host/packages/copilot-ui', target)), true, target);
  }
});
