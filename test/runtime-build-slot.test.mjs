/**
 * SELF-EVOLVE-RUNTIME S1 定向测试：运行时槽构建器（源码树→槽/feed 包）。
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import * as builder from '../src/main/runtime-slot-builder.js';
import * as slots from '../src/main/runtime-slots.js';
import * as feed from '../src/main/runtime-feed.js';

function write(file, content) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content, 'utf8');
}

function makeSource() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'petri-build-src-'));
  write(path.join(root, 'package.json'), JSON.stringify({ name: 'petri-desktop', version: '0.0.7' }));
  write(path.join(root, 'host/server/server.js'), '// server v1\n');
  write(path.join(root, 'host/server/package.json'), JSON.stringify({ name: 'petri-server', version: '0.0.7' }));
  write(path.join(root, 'host/server/skip.map'), 'sourcemap');
  write(path.join(root, 'host/server/test-helper.js'), '// excluded');
  write(path.join(root, 'host/server/node_modules/fake-dep/package.json'), JSON.stringify({ name: 'fake-dep', version: '1.0.0' }));
  write(path.join(root, 'host/server/node_modules/fake-dep/index.js'), 'module.exports = 1;\n');
  write(path.join(root, 'host/shared-backend/index.js'), 'module.exports = {};\n');
  write(path.join(root, 'host/shared-packages/shared-pack-assets/index.js'), 'module.exports = {};\n');
  write(path.join(root, 'host/packages/kernel-sdk-ts/protocol.js'), 'module.exports = { PROTOCOL_VERSION: 1 };\n');
  write(path.join(root, 'host/packages/kernel/index.js'), 'module.exports = {};\n');
  const realPkg = fs.mkdtempSync(path.join(os.tmpdir(), 'petri-build-linked-'));
  write(path.join(realPkg, 'package.json'), JSON.stringify({ name: 'linked-pkg', version: '0.1.0' }));
  write(path.join(realPkg, 'index.js'), 'module.exports = "linked";\n');
  fs.symlinkSync(realPkg, path.join(root, 'host/packages/linked-pkg'), 'dir');
  write(path.join(root, 'src/main/env-coordinator.js'), 'module.exports = {};\n');
  write(path.join(root, 'frontend/dist/index.html'), '<html>spa</html>');
  return root;
}

test('buildSlot：源码树 → manifest/槽/依赖链接，可激活解析；排除 test/map', () => {
  const sourceRoot = makeSource();
  const runtimeRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'petri-build-store-'));
  const built = builder.buildSlot({
    sourceRoot,
    runtimeRoot,
    version: '0.0.8',
    commit: 'abcdef1',
    builtAt: '2026-12-17T00:00:00.000Z',
  });
  assert.equal(built.ok, true, JSON.stringify(built.errors));
  assert.equal(slots.validateManifest(built.manifest).ok, true);
  const paths = built.manifest.files.map((f) => f.path);
  assert.equal(paths.includes('host/server/server.js'), true);
  assert.equal(paths.includes('src/main/env-coordinator.js'), true);
  assert.equal(paths.includes('frontend/dist/index.html'), true);
  assert.equal(paths.includes('host/packages/linked-pkg/package.json'), true, 'symlinked package should be dereferenced');
  assert.equal(paths.some((p) => p.endsWith('.map') || p.includes('test-helper')), false);
  assert.equal(paths.some((p) => p.includes('node_modules')), false, 'node_modules must not be listed in manifest');
  assert.equal(fs.existsSync(path.join(built.slotDir, 'host/server/node_modules')), true);
  assert.equal(fs.existsSync(path.join(runtimeRoot, 'node_modules')), true);
  const activated = slots.activateSlot(runtimeRoot, '0.0.8', { digest: built.digest });
  assert.equal(activated.ok, true, JSON.stringify(activated.errors));
  const active = slots.resolveActiveSlot(runtimeRoot);
  assert.equal(active.ok, true);
  assert.equal(active.version, '0.0.8');
});

test('buildSlot：同源同 builtAt 幂等复用；源变化后同版本拒绝覆盖', () => {
  const sourceRoot = makeSource();
  const runtimeRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'petri-build-store-'));
  const opts = {
    sourceRoot,
    runtimeRoot,
    version: '0.0.9',
    commit: 'abcdef2',
    builtAt: '2026-12-17T00:00:00.000Z',
  };
  const first = builder.buildSlot(opts);
  assert.equal(first.ok, true);
  assert.equal(first.reused, false);
  const second = builder.buildSlot(opts);
  assert.equal(second.ok, true);
  assert.equal(second.reused, true);
  assert.equal(second.digest, first.digest);
  write(path.join(sourceRoot, 'host/server/server.js'), '// server v2\n');
  const third = builder.buildSlot(opts);
  assert.equal(third.ok, false);
  assert.equal(third.errors.some((e) => e.includes('slot_exists_different_digest')), true, JSON.stringify(third.errors));
});

test('packageSlotFeed：产出 manifest/tar.gz/feed.json，可经 installFromFeed 安装', async () => {
  const sourceRoot = makeSource();
  const outDir = fs.mkdtempSync(path.join(os.tmpdir(), 'petri-build-out-'));
  const server = http.createServer((req, res) => {
    const rel = decodeURIComponent((req.url || '/').split('?')[0]).replace(/^\/+/, '');
    const file = path.join(outDir, rel);
    if (!fs.existsSync(file)) {
      res.writeHead(404);
      res.end('not found');
      return;
    }
    res.writeHead(200, { 'content-type': file.endsWith('.json') ? 'application/json' : 'application/octet-stream' });
    res.end(fs.readFileSync(file));
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  try {
    const { port } = server.address();
    const base = `http://127.0.0.1:${port}`;
    const packaged = builder.packageSlotFeed({
      sourceRoot,
      outDir,
      version: '0.0.10',
      commit: 'abcdef3',
      builtAt: '2026-12-17T00:00:00.000Z',
      feedBaseUrl: base,
    });
    assert.equal(packaged.ok, true, JSON.stringify(packaged.errors));
    assert.equal(feed.validateFeed(packaged.feed).ok, true);
    assert.equal(fs.existsSync(packaged.artifactPath), true);
    const storeRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'petri-build-install-'));
    const installed = await feed.installFromFeed({ storeRoot, feedUrl: `${base}/0.0.10/feed.json` });
    assert.equal(installed.ok, true, JSON.stringify(installed.errors));
    assert.equal(installed.version, '0.0.10');
    const activated = slots.activateSlot(storeRoot, '0.0.10', { digest: installed.digest });
    assert.equal(activated.ok, true);
    assert.equal(slots.resolveActiveSlot(storeRoot).ok, true);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test('buildSlot：缺少 server 入口诚实失败', () => {
  const sourceRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'petri-build-bad-'));
  write(path.join(sourceRoot, 'frontend/dist/index.html'), '<html></html>');
  const runtimeRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'petri-build-store-'));
  const built = builder.buildSlot({ sourceRoot, runtimeRoot, version: '0.0.8' });
  assert.equal(built.ok, false);
  assert.equal(built.errors.some((e) => e.includes('host/server/server.js')), true);
});
