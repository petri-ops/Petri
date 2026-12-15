/**
 * W2-02（HK-01）— IP 归属地查询默认关（不设 PETRI_IP_GEO=1 就零出网）。
 *
 * 红：修复前打开反馈列表即向 http://ip-api.com/batch 发明文请求（无条件出网）。
 * 本文件钉住三件事：
 *  ① 默认（PETRI_IP_GEO 未设）attachGeoToRows 不发起任何 fetch，geo 列如实「未知」；
 *  ② 显式 PETRI_IP_GEO=1 才出网，且仅公网 IP（内网/本地仍不发请求）；
 *  ③ 请求地址仍为 ip-api batch（免费档 HTTP-only 的知情选择，见 helper 注释）。
 */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { resolve, dirname } from 'node:path';

const require = createRequire(import.meta.url);
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const ipGeo = require(resolve(root, 'core/petri-server/helpers/web/ip-geo.js'));

function withFetchStub(fn) {
  const calls = [];
  const original = globalThis.fetch;
  globalThis.fetch = async (url, init) => {
    calls.push({ url: String(url), init });
    return {
      ok: true,
      json: async () => (JSON.parse(init.body)).map((q) => ({ status: 'success', query: q.query, country: '测试国', regionName: '测试省', city: '测试市', isp: '测试ISP' })),
    };
  };
  return Promise.resolve(fn(calls)).finally(() => { globalThis.fetch = original; });
}

function withEnv(value, fn) {
  const saved = process.env.PETRI_IP_GEO;
  if (value === undefined) delete process.env.PETRI_IP_GEO;
  else process.env.PETRI_IP_GEO = value;
  return Promise.resolve(fn()).finally(() => {
    if (saved === undefined) delete process.env.PETRI_IP_GEO;
    else process.env.PETRI_IP_GEO = saved;
  });
}

test('W2-02 默认关：不设 PETRI_IP_GEO 时零出网，geo 列如实未知', async () => {
  await withEnv(undefined, () => withFetchStub(async (calls) => {
    const rows = [{ id: 1, ip: '8.8.8.8' }, { id: 2, ip: '203.0.113.9' }];
    const out = await ipGeo.attachGeoToRows(rows, 'ip');
    assert.equal(calls.length, 0, '默认必须零 fetch（此前打开反馈列表即出网=静默失效的出网点）');
    assert.equal(out[0].geo.location, '-', '关态=诚实降级显示（不冒充已解析）');
    assert.equal(out[1].geo.location, '-');
  }));
});

test('W2-02 显式开启：PETRI_IP_GEO=1 才出网，仅公网 IP，命中 batch 端点', async () => {
  await withEnv('1', () => withFetchStub(async (calls) => {
    const rows = [{ id: 1, ip: '8.8.8.8' }, { id: 2, ip: '192.168.1.10' }, { id: 3, ip: '127.0.0.1' }];
    await ipGeo.attachGeoToRows(rows, 'ip');
    assert.equal(calls.length, 1, '显式开启后按批出网一次');
    assert.match(calls[0].url, /^http:\/\/ip-api\.com\/batch/, '端点=ip-api batch（免费档 HTTP-only 的知情选择）');
    const sent = JSON.parse(calls[0].init.body);
    assert.deepEqual(sent.map((x) => x.query), ['8.8.8.8'], '内网/本地 IP 不得进入请求体');
  }));
});
