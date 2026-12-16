/**
 * RUNTIME-HOTSWAP P2 定向测试：PETRI_RUNTIME_ROOT 加载路径解析（core-utils + _spa-server）。
 * 未设/无效环境变量时全部回落原有路径（零行为变化）。
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import coreUtils from '../src/main/core-utils.js';
import spaServer from '../src/main/_spa-server.js';

const { startSpaServer } = spaServer;
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

function withRuntimeRoot(value, fn) {
  const previous = process.env.PETRI_RUNTIME_ROOT;
  if (value === undefined) delete process.env.PETRI_RUNTIME_ROOT;
  else process.env.PETRI_RUNTIME_ROOT = value;
  const restore = () => {
    if (previous === undefined) delete process.env.PETRI_RUNTIME_ROOT;
    else process.env.PETRI_RUNTIME_ROOT = previous;
  };
  let result;
  try {
    result = fn();
  } catch (error) {
    restore();
    throw error;
  }
  if (result && typeof result.then === 'function') return result.finally(restore);
  restore();
  return result;
}

function makeSlot({ withHost = true, withFrontend = true } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'petri-runtime-root-'));
  if (withHost) {
    fs.mkdirSync(path.join(dir, 'host', 'server'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'host', 'server', 'server.js'), '// slot server\n');
  }
  if (withFrontend) {
    fs.mkdirSync(path.join(dir, 'frontend', 'dist'), { recursive: true });
    fs.writeFileSync(path.join(dir, 'frontend', 'dist', 'index.html'), '<html>slot</html>');
  }
  return dir;
}

test('未设 PETRI_RUNTIME_ROOT：全部回落原有路径', () => {
  withRuntimeRoot(undefined, () => {
    assert.equal(coreUtils.resolveCoreRoot(), path.join(ROOT, 'host'));
    assert.equal(coreUtils.resolveCore('server', 'server.js'), path.join(ROOT, 'host', 'server', 'server.js'));
    assert.equal(coreUtils.resolveFrontendDist(), path.join(ROOT, 'frontend', 'dist'));
  });
  withRuntimeRoot('   ', () => {
  });
});

test('有效槽：resolveCore 与前端产物根切到槽内（host/ 镜像树 + frontend/dist）', () => {
  const slot = makeSlot();
  withRuntimeRoot(slot, () => {
    assert.equal(coreUtils.resolveCoreRoot(), path.join(path.resolve(slot), 'host'));
    assert.equal(
      coreUtils.resolveCore('server', 'server.js'),
      path.join(path.resolve(slot), 'host', 'server', 'server.js'),
    );
    assert.equal(coreUtils.resolveCore('packages', 'kernel', 'package.json'), path.join(path.resolve(slot), 'host', 'packages', 'kernel', 'package.json'));
    assert.equal(coreUtils.resolveFrontendDist(), path.join(path.resolve(slot), 'frontend', 'dist'));
  });
});

test('无效槽（目录不存在/缺 host/缺前端产物）：fail-closed 回落', () => {
  const missing = path.join(os.tmpdir(), 'petri-runtime-root-not-exist-xyz');
  withRuntimeRoot(missing, () => {
    assert.equal(coreUtils.resolveCoreRoot(), path.join(ROOT, 'host'));
    assert.equal(coreUtils.resolveFrontendDist(), path.join(ROOT, 'frontend', 'dist'));
  });

  const noHost = makeSlot({ withHost: false });
  withRuntimeRoot(noHost, () => {
    assert.equal(coreUtils.resolveCoreRoot(), path.join(ROOT, 'host'));
  });

  const noFrontend = makeSlot({ withFrontend: false });
  withRuntimeRoot(noFrontend, () => {
    assert.equal(coreUtils.resolveCoreRoot(), path.join(path.resolve(noFrontend), 'host'));
    assert.equal(coreUtils.resolveFrontendDist(), path.join(ROOT, 'frontend', 'dist'));
  });
});

test('_spa-server：注入 resolveFrontendDist 时用槽内产物，缺省回落 resolveResource', async () => {
  const slot = makeSlot();
  const resolveResource = (...parts) => path.join('/bundled', ...parts);
  await withRuntimeRoot(slot, async () => {
    const viaSlot = await startSpaServer({
      resolveResource,
      resolveFrontendDist: coreUtils.resolveFrontendDist,
      isDevMode: true,
      rendererDevUrl: 'http://localhost:3000',
      process: { env: {} },
    });
    assert.equal(viaSlot.spaIndexPath, path.join(path.resolve(slot), 'frontend', 'dist', 'index.html'));

    const fallback = await startSpaServer({
      resolveResource,
      isDevMode: true,
      rendererDevUrl: 'http://localhost:3000',
      process: { env: {} },
    });
    assert.equal(fallback.spaIndexPath, path.join('/bundled', 'frontend', 'dist', 'index.html'));
  });
});
