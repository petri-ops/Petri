/**
 * SELF-EVOLVE-RUNTIME S4 定向测试：信任链 v2（Ed25519 签名 + 公钥 pin + 撤销 + feed 接入）。
 */
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { spawnSync } from 'node:child_process';
import * as trust from '../src/main/runtime-trust.js';
import * as feedMod from '../src/main/runtime-feed.js';
import * as slots from '../src/main/runtime-slots.js';

function sha256(buf) {
  return crypto.createHash('sha256').update(buf).digest('hex');
}

function sampleManifest(version = '1.2.0') {
  const files = [
    { path: 'host/server/server.js', sha256: sha256(Buffer.from('// server\n')), size: 10 },
    { path: 'frontend/dist/index.html', sha256: sha256(Buffer.from('<html></html>')), size: 13 },
    { path: 'host/packages/kernel/package.json', sha256: sha256(Buffer.from('{"name":"@petri/kernel"}\n')), size: 25 },
  ];
  return {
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
    builtAt: '2026-12-17T00:00:00.000Z',
    files,
  };
}

function makeTrust() {
  const kp = trust.generateKeyPair();
  const store = trust.createTrustStore({ keys: [{ keyId: kp.keyId, publicKeyPem: kp.publicKeyPem }] });
  return { kp, store };
}

test('manifest 签名：正例通过，篡改文件清单/签名值/未签名均拒绝', () => {
  const { kp, store } = makeTrust();
  assert.equal(trust.validateTrustStore(store).ok, true);
  const manifest = sampleManifest();
  const signed = trust.signManifest({ manifest, privateKeyPem: kp.privateKeyPem, keyId: kp.keyId });
  const okRes = trust.verifyManifestSignature({ manifest: signed, trustStore: store });
  assert.equal(okRes.ok, true, JSON.stringify(okRes));
  assert.equal(okRes.keyId, kp.keyId);

  // 篡改文件 sha
  const tampered = {
    ...signed,
    files: signed.files.map((f, i) => (i === 0 ? { ...f, sha256: 'c'.repeat(64) } : f)),
  };
  const tamperedRes = trust.verifyManifestSignature({ manifest: tampered, trustStore: store });
  assert.equal(tamperedRes.ok, false);
  assert.ok(tamperedRes.errors.includes('signature_invalid'));

  // 篡改签名值
  const badSig = { ...signed, signature: { ...signed.signature, value: Buffer.alloc(64, 1).toString('base64') } };
  assert.equal(trust.verifyManifestSignature({ manifest: badSig, trustStore: store }).ok, false);

  // 缺签名
  const missing = trust.verifyManifestSignature({ manifest, trustStore: store });
  assert.equal(missing.ok, false);
  assert.ok(missing.errors.includes('signature_missing'));
});

test('公钥 pin：未知密钥 / 撤销 / 过期 / 非法信任库 fail-closed', () => {
  const { kp, store } = makeTrust();
  const other = trust.generateKeyPair();
  const signed = trust.signManifest({ manifest: sampleManifest(), privateKeyPem: kp.privateKeyPem, keyId: kp.keyId });

  const unknown = trust.verifyManifestSignature({ manifest: signed, trustStore: trust.createTrustStore({ keys: [{ keyId: other.keyId, publicKeyPem: other.publicKeyPem }] }) });
  assert.equal(unknown.ok, false);
  assert.ok(unknown.errors.some((e) => e.startsWith('signature_key_unknown')));

  const revokedStore = trust.revokeKey(store, kp.keyId, '2026-12-17T00:00:00.000Z', 'compromised');
  const revoked = trust.verifyManifestSignature({ manifest: signed, trustStore: revokedStore });
  assert.equal(revoked.ok, false);
  assert.ok(revoked.errors.some((e) => e.startsWith('signature_key_revoked')));

  const expiredStore = trust.createTrustStore({
    keys: [{ keyId: kp.keyId, publicKeyPem: kp.publicKeyPem, notAfter: '2020-01-01T00:00:00.000Z' }],
  });
  const expired = trust.verifyManifestSignature({ manifest: signed, trustStore: expiredStore });
  assert.equal(expired.ok, false);
  assert.ok(expired.errors.some((e) => e.startsWith('signature_key_expired')));

  // 非法信任库（kind 错）
  const badStore = trust.verifyManifestSignature({ manifest: signed, trustStore: { ...store, kind: 'x' } });
  assert.equal(badStore.ok, false);
  assert.ok(badStore.errors.includes('trust_store_invalid'));
});

test('trust store 落盘读取与密钥指纹校验', () => {
  const { kp, store } = makeTrust();
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'petri-trust-'));
  const file = path.join(dir, 'runtime-trust.json');
  assert.equal(trust.saveTrustStore(file, store).ok, true);
  const loaded = trust.loadTrustStore(file);
  assert.equal(loaded.ok, true);
  assert.equal(trust.validateTrustStore(loaded.store).ok, true);
  // 篡改公钥（指纹不符）
  const forged = trust.createTrustStore({ keys: [{ keyId: kp.keyId, publicKeyPem: trust.generateKeyPair().publicKeyPem }] });
  const checked = trust.validateTrustStore(forged);
  assert.equal(checked.ok, false);
  assert.ok(checked.errors.some((e) => e.startsWith('trust_key_fingerprint_mismatch')));
});

function buildArtifact(version) {
  const src = fs.mkdtempSync(path.join(os.tmpdir(), 'petri-trust-feed-src-'));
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
    builtAt: '2026-12-17T00:00:00.000Z',
    files: entries,
  };
  const artifactPath = path.join(src, 'runtime.tar.gz');
  const tar = spawnSync('tar', ['-czf', artifactPath, '-C', src, '.']);
  assert.equal(tar.status, 0, String(tar.stderr));
  return { manifest, artifactBuf: fs.readFileSync(artifactPath) };
}

function startServer(routes) {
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
    server.listen(0, '127.0.0.1', () =>
      resolve({
        server,
        base: `http://127.0.0.1:${server.address().port}`,
        setRoutes: (next) => {
          state.routes = next;
        },
      }),
    );
  });
}

test('installFromFeed + trustStore：已签名 feed/manifest 通过；缺签名/篡改 manifest 拒绝且不落槽', async () => {
  const { kp, store } = makeTrust();
  const { manifest, artifactBuf } = buildArtifact('1.5.0');
  const signedManifest = trust.signManifest({ manifest, privateKeyPem: kp.privateKeyPem, keyId: kp.keyId });
  const manifestBuf = Buffer.from(JSON.stringify(signedManifest), 'utf8');
  const srv = await startServer({});
  const unsignedFeed = {
    schemaVersion: 1,
    kind: 'petri-runtime-feed',
    runtimeVersion: '1.5.0',
    channel: 'stable',
    manifestUrl: `${srv.base}/manifest.json`,
    manifestSha256: sha256(manifestBuf),
    artifactUrl: `${srv.base}/runtime.tar.gz`,
    artifactSha256: sha256(artifactBuf),
    artifactSize: artifactBuf.length,
  };
  const signedFeed = trust.signFeed({ feed: unsignedFeed, privateKeyPem: kp.privateKeyPem, keyId: kp.keyId });
  const routesFor = (feedBody, manifestBody) => ({
    '/feed.json': { type: 'application/json', body: Buffer.from(JSON.stringify(feedBody)) },
    '/manifest.json': { type: 'application/json', body: manifestBody },
    '/runtime.tar.gz': { type: 'application/gzip', body: artifactBuf },
  });
  try {
    // 正例
    srv.setRoutes(routesFor(signedFeed, manifestBuf));
    const storeRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'petri-trust-feed-store-'));
    const res = await feedMod.installFromFeed({ storeRoot, feedUrl: `${srv.base}/feed.json`, trustStore: store });
    assert.equal(res.ok, true, JSON.stringify(res));
    assert.equal(slots.listSlots(storeRoot)[0].verified, true);

    // 负例 1：feed 未签名
    srv.setRoutes(routesFor(unsignedFeed, manifestBuf));
    const storeRoot2 = fs.mkdtempSync(path.join(os.tmpdir(), 'petri-trust-feed-bad1-'));
    const resUnsigned = await feedMod.installFromFeed({ storeRoot: storeRoot2, feedUrl: `${srv.base}/feed.json`, trustStore: store });
    assert.equal(resUnsigned.ok, false);
    assert.ok(resUnsigned.errors.some((e) => e.startsWith('feed_signature_invalid:signature_missing')));
    assert.deepEqual(slots.listSlots(storeRoot2), []);

    // 负例 2：feed 已签名但 manifest 被篡改（未重签）
    const tamperedManifest = { ...manifest, commit: 'deadbee' };
    const tamperedBuf = Buffer.from(JSON.stringify(tamperedManifest), 'utf8');
    const feed2 = trust.signFeed({
      feed: { ...unsignedFeed, manifestSha256: sha256(tamperedBuf) },
      privateKeyPem: kp.privateKeyPem,
      keyId: kp.keyId,
    });
    srv.setRoutes(routesFor(feed2, tamperedBuf));
    const storeRoot3 = fs.mkdtempSync(path.join(os.tmpdir(), 'petri-trust-feed-bad2-'));
    const resTampered = await feedMod.installFromFeed({ storeRoot: storeRoot3, feedUrl: `${srv.base}/feed.json`, trustStore: store });
    assert.equal(resTampered.ok, false);
    assert.ok(resTampered.errors.some((e) => e.startsWith('manifest_signature_invalid:signature_missing')));
    assert.deepEqual(slots.listSlots(storeRoot3), []);
  } finally {
    srv.server.close();
  }
});
