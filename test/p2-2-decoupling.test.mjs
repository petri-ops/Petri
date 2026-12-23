/**
 * P2-2 — 死扩展加载器清除与 server → src/main/env-coordinator 反向依赖消除契约测试。
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

test('P2-2① 零调用死文件 server/agent-tools/plugin-loader.js 已删除', () => {
  assert.equal(fs.existsSync(path.join(ROOT, 'server/agent-tools/plugin-loader.js')), false);
});

test('P2-2② libs/libcore/backend-ports.js 单源解析且 server/* 不再反向 require src/main/env-coordinator', () => {
  const { getBackendPort, getBackendPorts } = require(path.join(ROOT, 'libs/libcore/backend-ports.js'));
  const prev = process.env.R_SERVER_PORT;
  try {
    delete process.env.R_SERVER_PORT;
    assert.equal(getBackendPort('r'), 3001);
    assert.deepEqual(getBackendPorts(), { r: 3001 });
    process.env.R_SERVER_PORT = '4123';
    assert.equal(getBackendPort('r'), 4123);
    assert.throws(() => getBackendPort('unknown'), /unknown role/);
  } finally {
    if (prev === undefined) delete process.env.R_SERVER_PORT;
    else process.env.R_SERVER_PORT = prev;
  }

  for (const rel of ['server/config.js', 'server/server.js', 'server/server-main.js', 'server/mcp/oauth-provider.js']) {
    const src = fs.readFileSync(path.join(ROOT, rel), 'utf8');
    assert.doesNotMatch(src, /src\/main\/env-coordinator/, `${rel} 不得再反向 require src/main/env-coordinator`);
    assert.match(src, /libs\/libcore\/backend-ports/, `${rel} 应消费 libs/libcore/backend-ports`);
  }
});
