/**
 * W5 包 b 实机集成验证（repair-roadmap-2026-12-07 §W5 收官欠账清偿 · 真进程回归）。
 *
 * 三链路（此前均为实机欠账）：
 *  1) W5-16 打包态触发：resourcesPath 在场 + 缺 PETRI_DB_PATH → config 显式抛错
 *    （子进程模拟 Electron 运行时树，不真打包）；
 *  2) W5-12 排水真进程：真起 server.js → POST /api/_internal/shutdown（带本机 token）
 *     → 优雅 exit 0 + WAL 收敛（checkpoint TRUNCATE 后 0 字节/缺席）；
 *  3) W5-10 health 真载荷：同一真后端断言 readiness/db_ok/write_probe_ok/disk_ok/
 *     route_load_failures 全部在册且就绪态为 true。
 *
 * 形态：spawnSync/fetch 真进程（不经 Electron）；每用例独立临时 dataDir/DB。
 */
import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const require_ = createRequire(import.meta.url);

function makeTempEnv(label) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `w5-pb-${label}-`));
  const dataDir = path.join(dir, 'data');
  fs.mkdirSync(dataDir, { recursive: true });
  const dbPath = path.join(dataDir, 'petri.db');
  const token = require_('node:crypto').randomBytes(32).toString('hex');
  const port = 20_000 + Math.floor(Math.random() * 20_000);
  return { dir, dataDir, dbPath, token, port };
}

test('W5-16 打包态触发：resourcesPath 在场 + 缺 PETRI_DB_PATH → config 显式抛错', () => {
  const { dir } = makeTempEnv('packaged');
  try {
    const childScript = [
      `process.resourcesPath = ${JSON.stringify(path.join(dir, 'resources'))};`,
      `delete process.env.PETRI_DB_PATH;`,
      `delete process.env.PETRI_LOCAL_DATA_DIR;`,
      `try {`,
      `  require(${JSON.stringify(path.join(ROOT, 'core/petri-server/config.js'))});`,
      `  console.log('NO_THROW');`,
      `} catch (e) {`,
      `  console.log('THREW:' + String(e.message).slice(0, 80));`,
      `}`,
    ].join('\n');
    const scriptPath = path.join(dir, 'probe.cjs');
    fs.writeFileSync(scriptPath, childScript);
    const r = spawnSync(process.execPath, [scriptPath], { encoding: 'utf8', timeout: 30_000 });
    assert.equal(r.status, 0, `probe 子进程应正常退出（stderr=${String(r.stderr).slice(0, 200)}）`);
    assert.match(r.stdout, /THREW:.*出厂库/, '打包态缺 PETRI_DB_PATH 必须显式抛错（不回退出厂库）');
  } finally {
    try { fs.rmSync(dir, { recursive: true, force: true }); } catch { /* Windows 句柄延迟 */ }
  }
});

test('W5-12+W5-10 真后端：排水优雅退出（exit 0 + WAL 收敛）+ health 真载荷', async () => {
  const env = makeTempEnv('drain');
  process.env.PETRI_LOCAL_REQUEST_TOKEN = env.token;
  // 生产契约：迁移先于后端（main.js 迁移子进程先行）——独立起 server.js 前先应用
  // src/migrations（projects 等表在此，运行时 DDL 不含它们）。
  const Database = require_(path.join(ROOT, 'core/petri-server/node_modules/better-sqlite3'));
  {
    const db0 = new Database(env.dbPath);
    const migDir = path.join(ROOT, 'src', 'migrations');
    for (const f of fs.readdirSync(migDir).filter((x) => x.endsWith('.sql')).sort()) {
      db0.exec(fs.readFileSync(path.join(migDir, f), 'utf8'));
    }
    db0.close();
  }
  const child = spawn(process.execPath, [path.join(ROOT, 'core/petri-server/server.js')], {
    cwd: ROOT,
    env: {
      ...process.env,
      PETRI_DB_PATH: env.dbPath,
      PETRI_LOCAL_DATA_DIR: env.dataDir,
      PETRI_LOCAL_REQUEST_TOKEN: env.token,
      R_SERVER_PORT: String(env.port),
      NODE_ENV: 'test',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  child.stderr.resume(); // 防管道背压
  child.stdout.resume();
  try {
    // 等 health 真就绪（最长 30s）
    const base = `http://127.0.0.1:${env.port}`;
    let payload = null;
    const deadline = Date.now() + 30_000;
    while (Date.now() < deadline) {
      try {
        const r = await fetch(`${base}/api/health`, { signal: AbortSignal.timeout(2000) });
        if (r.ok) {
          payload = await r.json();
          if (payload.db_ok === true) break;
        }
      } catch { /* 未就绪继续轮询 */ }
      await new Promise((resolve) => setTimeout(resolve, 300));
    }
    assert.ok(payload, '30s 内 health 应真就绪');
    // W5-10：真载荷字段全在册
    assert.equal(payload.db_ok, true);
    assert.equal(payload.readiness, true);
    assert.equal(payload.write_probe_ok, true);
    assert.ok(Array.isArray(payload.route_load_failures), 'route_load_failures 数组必须在册');
    assert.ok('disk_ok' in payload, 'disk_ok 必须在册');
    assert.ok(Number.isFinite(payload.disk_free_bytes), 'disk_free_bytes 必须在册');

    // W5-12：带 token 排水 → 优雅 exit 0
    const drained = await fetch(`${base}/api/_internal/shutdown`, {
      method: 'POST',
      headers: { 'x-petri-local-request-token': env.token },
      signal: AbortSignal.timeout(2000),
    });
    assert.equal(drained.status, 200, '排水端点应 200');
    const exitCode = await new Promise((resolve) => {
      const t = setTimeout(() => resolve('timeout'), 10_000);
      child.once('exit', (code) => { clearTimeout(t); resolve(code); });
    });
    assert.equal(exitCode, 0, `排水后应优雅退出 exit 0（实读 ${exitCode}）`);
    // WAL 收敛：checkpoint(TRUNCATE) 后 -wal 为 0 字节或缺席
    const wal = `${env.dbPath}-wal`;
    if (fs.existsSync(wal)) {
      assert.equal(fs.statSync(wal).size, 0, '收敛后 WAL 应为 0 字节');
    }
  } finally {
    if (!child.killed) {
      try { child.kill(); } catch { /* 已退出 */ }
    }
    try { fs.rmSync(env.dir, { recursive: true, force: true }); } catch { /* Windows 句柄延迟 */ }
    delete process.env.PETRI_LOCAL_REQUEST_TOKEN;
  }
});
