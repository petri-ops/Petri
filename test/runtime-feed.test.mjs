/**
 * RUNTIME-HOTSWAP P5 定向测试：运行时 feed 安装（sha256 钉值 + tar 解包 + 入槽校验）与自动回滚策略。
 */
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { spawnSync } from 'node:child_process';
import * as slots from '../src/main/runtime-slots.js';
import * as feedMod from '../src/main/runtime-feed.js';

function sha256(buf) {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

function buildArtifact(version) {
  const src = fs.mkdtempSync(path.join(os.tmpdir(), 'petri-feed-src-'));
  const files = {
    'host/server/server.js': `// server ${version}\n`,
    'frontend/dist/index.html': `<html>${version}</html>`,
    'host/packages/kernel/package.json': '{"name":"@petri/kernel"}\n',
  };
  const entries = [];
  for (const [rel, content] of Object.entries(files)) {
    const abs = path.join(src, rel);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, content);
    entries.push({ path: rel, sha256: sha256(Buffer.from(content)), size: Buffer.byteLength(content) });
  }
  const manifest = {
    schemaVersion: 1,
    kind: 'petri-runtime-manifest',
    runtimeVersion: version,
    protocolSchemaSha256: 'a'.repeat(64),
    minShellVersion: '0.0.7',
    ipcContractVersion: 1,
    depsDigest: 'b'.repeat(64),
    entrypoints: { server: 'host/server/server.js', frontendDist: 'frontend/dist', packagesDir: 'host/packages' },
    channel: 'stable',
    commit: 'abcdef1',
    builtAt: '2026-12-16T00:00:00.000Z',
    files: entries,
  };
  const artifactPath = path.join(src, 'runtime.tar.gz');
  const tar = spawnSync('tar', ['-czf', artifactPath, '-C', src, '.']);
  assert.equal(tar.status, 0, String(tar.stderr));
  return { manifest, artifactBuf: fs.readFileSync(artifactPath) };
}

function startFeedServer(routes) {
  const state = { routes: routes || {} };
  return new Promise((resolve) => {
    const server = http.createServer((req, res) => {
      const entry = state.routes[req.url];
      if (!entry) {
        res.writeHead(404);
        res.end('nope');
        return;
      }
      res.writeHead(200, { 'content-type': entry.type });
      res.end(entry.body);
    });
    server.listen(0, '127.0.0.1', () => {
      const base = `http://127.0.0.1:${server.address().port}`;
      resolve({ server, base, setRoutes: (next) => { state.routes = next; } });
    });
  });
}

test('installFromFeed：钉值校验通过后解包入槽并标记 verified', async () => {
  const { manifest, artifactBuf } = buildArtifact('1.2.0');
  const manifestBuf = Buffer.from(JSON.stringify(manifest), 'utf8');
  const storeRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'petri-feed-store-'));
  const srv = await startFeedServer({});
  const base = srv.base;
  const feed = {
    schemaVersion: 1,
    kind: 'petri-runtime-feed',
    runtimeVersion: '1.2.0',
    channel: 'stable',
    manifestUrl: `${base}/manifest.json`,
    manifestSha256: sha256(manifestBuf),
    artifactUrl: `${base}/runtime.tar.gz`,
    artifactSha256: sha256(artifactBuf),
    artifactSize: artifactBuf.length,
  };
  srv.setRoutes({
    '/feed.json': { type: 'application/json', body: Buffer.from(JSON.stringify(feed)) },
    '/manifest.json': { type: 'application/json', body: manifestBuf },
    '/runtime.tar.gz': { type: 'application/gzip', body: artifactBuf },
  });
  try {
    const res = await feedMod.installFromFeed({ storeRoot, feedUrl: `${base}/feed.json` });
    assert.equal(res.ok, true, JSON.stringify(res));
    assert.equal(res.version, '1.2.0');
    const listed = slots.listSlots(storeRoot);
    assert.equal(listed.length, 1);
    assert.equal(listed[0].version, '1.2.0');
    assert.equal(listed[0].verified, true);
    assert.equal(listed[0].digest, res.digest);
    assert.equal(slots.verifySlotFiles(res.slotDir, manifest).ok, true);
  } finally {
    srv.server.close();
  }
});

test('installFromFeed：manifest/artifact 钉值不符与版本不符均拒绝且不落槽', async () => {
  const { manifest, artifactBuf } = buildArtifact('1.3.0');
  const manifestBuf = Buffer.from(JSON.stringify(manifest), 'utf8');
  const cases = [
    [{ manifestSha256: 'c'.repeat(64) }, 'manifest_sha_mismatch'],
    [{ artifactSha256: 'c'.repeat(64) }, 'artifact_sha_mismatch'],
    [{ runtimeVersion: '1.4.0' }, 'feed_version_mismatch'],
    [{ artifactSize: artifactBuf.length + 1 }, 'artifact_size_mismatch'],
  ];
  for (const [override, expected] of cases) {
    const storeRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'petri-feed-bad-'));
    const srv = await startFeedServer({});
    const feed = {
      schemaVersion: 1,
      kind: 'petri-runtime-feed',
      runtimeVersion: '1.3.0',
      channel: 'stable',
      manifestUrl: `${srv.base}/manifest.json`,
      manifestSha256: sha256(manifestBuf),
      artifactUrl: `${srv.base}/runtime.tar.gz`,
      artifactSha256: sha256(artifactBuf),
      artifactSize: artifactBuf.length,
      ...override,
    };
    srv.setRoutes({
      '/feed.json': { type: 'application/json', body: Buffer.from(JSON.stringify(feed)) },
      '/manifest.json': { type: 'application/json', body: manifestBuf },
      '/runtime.tar.gz': { type: 'application/gzip', body: artifactBuf },
    });
    const res = await feedMod.installFromFeed({ storeRoot, feedUrl: `${srv.base}/feed.json` });
    srv.server.close();
    assert.equal(res.ok, false, `expected fail for ${expected}`);
    assert.ok(res.errors.some((e) => e.startsWith(expected)), `${expected} not in ${JSON.stringify(res.errors)}`);
    assert.deepEqual(slots.listSlots(storeRoot), []);
  }
});

test('validateFeed：结构校验', () => {
  assert.equal(feedMod.validateFeed(null).ok, false);
  const okFeed = {
    schemaVersion: 1,
    kind: 'petri-runtime-feed',
    runtimeVersion: '1.0.0',
    manifestUrl: 'u',
    manifestSha256: 'a'.repeat(64),
    artifactUrl: 'u',
    artifactSha256: 'b'.repeat(64),
    artifactSize: 10,
  };
  assert.deepEqual(feedMod.validateFeed(okFeed), { ok: true, errors: [] });
  assert.equal(feedMod.validateFeed({ ...okFeed, kind: 'x' }).ok, false);
  assert.equal(feedMod.validateFeed({ ...okFeed, artifactSize: 0 }).ok, false);
});

test('evaluateRollbackPolicy：健康保留 / 异常回滚并隔离 / 预算耗尽升级', () => {
  assert.equal(feedMod.evaluateRollbackPolicy({ observation: { healthy: true, errorCount: 0, runFailures: 0 } }).action, 'keep');
  assert.equal(feedMod.evaluateRollbackPolicy({ observation: { healthy: false }, autoRollbackCount: 0 }).action, 'rollback_and_quarantine');
  assert.equal(feedMod.evaluateRollbackPolicy({ observation: { healthy: true, errorCount: 6 } }).action, 'rollback_and_quarantine');
  assert.equal(feedMod.evaluateRollbackPolicy({ observation: { healthy: true, runFailures: 1 } }).action, 'rollback_and_quarantine');
  const exhausted = feedMod.evaluateRollbackPolicy({ observation: { healthy: false }, autoRollbackCount: 1 });
  assert.equal(exhausted.action, 'none');
  assert.equal(exhausted.escalate, true);
  assert.equal(exhausted.reason, 'rollback_budget_exhausted');
  assert.equal(feedMod.evaluateRollbackPolicy({ observation: { healthy: true, errorCount: 5 } }).action, 'keep');
});
