/**
 * RELEASE-PACK-CORE-DEPS / HK-01：v0.0.5 Windows 包后端缺依赖根因修复。
 *
 * 实机抓真（2026-12-03，装好的 v0.0.5 x64 包）：`GET /api/workspaces/:id/tree`
 * 404 Cannot GET、后端日志 `[routes] Files failed: Cannot find module 'multer'`
 * ——项目能建但工作区文件树/上传/知识库整域死。根因链两条：
 * ①scripts/install-core-deps.mjs 在 Windows 上 spawnSync('npm.cmd', …) 不带 shell，
 *   Node ≥18.20（CVE-2024-27980 收紧）直接 EINVAL（status=null）→ CI 日志
 *   「npm ci exited null」fail-open 继续 → core/petri-server/node_modules 整包缺席；
 * ②afterPack 的 core 依赖合并块（BLOCK-353/C-48）无输入可合并且无完整性兜底 →
 *   坏包静默出厂。
 *
 * 修法：①npm 统一改「node + npm-cli.js」直调（跨平台确定性；回退形态 Windows 补
 * shell:true）；②afterPack 打包末尾对 core/petri-server/package.json 声明的每个
 * 依赖做存在性断言（fail-closed，缺任一即构建红）；③CI 上安装失败不再 fail-open。
 *
 * 红阶段：resolveNpmInvocation / assertPackagedCoreDeps 均未导出，断言即红。
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { pathToFileURL, fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);

// 副作用守卫：install-core-deps.mjs 被 import 时不得执行安装主流程
// （直跑判定 import.meta.url === pathToFileURL(process.argv[1]).href）
const coreDepsUrl = pathToFileURL(path.join(ROOT, 'scripts', 'install-core-deps.mjs')).href;
const coreDeps = await import(coreDepsUrl);

test('HK-01-R1a：win32 + npm-cli 在场 → node 直调 npm-cli.js（不依赖 .cmd spawn）', () => {
  const execPath = path.join('X:', 'bin', 'node.exe');
  const inv = coreDeps.resolveNpmInvocation({
    platform: 'win32',
    execPath,
    existsSync: (p) => p === path.join(path.dirname(execPath), 'node_modules', 'npm', 'bin', 'npm-cli.js'),
  });
  assert.equal(inv.cmd, execPath);
  assert.deepEqual(inv.baseArgs, [path.join(path.dirname(execPath), 'node_modules', 'npm', 'bin', 'npm-cli.js')]);
  assert.equal(inv.shell, false);
});

test('HK-01-R1b：win32 + npm-cli 缺席 → 回退 npm.cmd 且必须带 shell（EINVAL 根因面）', () => {
  const inv = coreDeps.resolveNpmInvocation({ platform: 'win32', execPath: path.join('X:', 'node.exe'), existsSync: () => false });
  assert.equal(inv.cmd, 'npm.cmd');
  assert.equal(inv.shell, true);
});

test('HK-01-R1c：posix 平台 → npm 直调无 shell（行为与修复前一致）', () => {
  const inv = coreDeps.resolveNpmInvocation({ platform: 'darwin', execPath: '/usr/node', existsSync: () => false });
  assert.equal(inv.cmd, 'npm');
  assert.equal(inv.shell, false);
});

test('HK-01-R1d：真实仓库树上解析出可执行形态（execPath + 真实 npm-cli.js）', () => {
  const inv = coreDeps.resolveNpmInvocation({});
  assert.ok(fs.existsSync(inv.cmd), `cmd 应存在：${inv.cmd}`);
  assert.ok(fs.existsSync(inv.baseArgs[0]), `npm-cli.js 应存在：${inv.baseArgs[0]}`);
  assert.equal(inv.shell, false);
});

// W6-01（2026-12-07）：解析点从「根树回落」收紧到「嵌套树单源」+ semver 满足。
// helper：在嵌套 node_modules 写一个有 package.json（含 version）的 mock 包。
function writeNestedPkg(resourcesDir, name, version) {
  const dir = path.join(resourcesDir, 'core', 'petri-server', 'node_modules', name);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name, version }));
}

test('HK-01-R2a：包内依赖完整性门——core 声明的依赖全在嵌套解析点 → 通过', () => {
  const { assertPackagedCoreDeps } = require(path.join(ROOT, 'build', 'afterPack.js'));
  const resourcesDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rpcd-res-'));
  const projectDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rpcd-proj-'));
  try {
    fs.mkdirSync(path.join(projectDir, 'core', 'petri-server'), { recursive: true });
    const deps = { express: '^4', multer: '^2', 'pdfjs-dist': '4' };
    fs.writeFileSync(path.join(projectDir, 'core', 'petri-server', 'package.json'), JSON.stringify({ dependencies: deps }));
    for (const [name, range] of Object.entries(deps)) {
      const ver = range.replace(/[^0-9.]/g, '') || '1.0.0';
      writeNestedPkg(resourcesDir, name, ver);
    }
    fs.writeFileSync(path.join(resourcesDir, 'core', 'petri-server', 'server.js'), '// entry stub');
    fs.mkdirSync(path.join(resourcesDir, 'core', 'shared-backend'), { recursive: true });
    fs.writeFileSync(path.join(resourcesDir, 'core', 'shared-backend', 'index.js'), '// entry stub');
    assert.doesNotThrow(() => assertPackagedCoreDeps({ resourcesDir, projectDir }));
  } finally {
    fs.rmSync(resourcesDir, { recursive: true, force: true });
    fs.rmSync(projectDir, { recursive: true, force: true });
  }
});

test('HK-01-R2b：缺任一声明依赖（multer 缺席=v0.0.5 实况）→ 构建红且点名缺失', () => {
  const { assertPackagedCoreDeps } = require(path.join(ROOT, 'build', 'afterPack.js'));
  const resourcesDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rpcd-res-'));
  const projectDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rpcd-proj-'));
  try {
    fs.mkdirSync(path.join(projectDir, 'core', 'petri-server'), { recursive: true });
    fs.writeFileSync(
      path.join(projectDir, 'core', 'petri-server', 'package.json'),
      JSON.stringify({ dependencies: { express: '^4', multer: '^2' } }),
    );
    // express 在嵌套树（有 package.json + version），multer 整包缺席（v0.0.5 实况）
    writeNestedPkg(resourcesDir, 'express', '4.22.2');
    assert.throws(
      () => assertPackagedCoreDeps({ resourcesDir, projectDir }),
      (e) => /multer/.test(e.message) && /fail-closed/.test(e.message),
    );
  } finally {
    fs.rmSync(resourcesDir, { recursive: true, force: true });
    fs.rmSync(projectDir, { recursive: true, force: true });
  }
});

test('HK-01-R2c：resources/core/petri-server/node_modules 是唯一合法解析点（W6-01 收紧后根树不再兜底）', () => {
  const { assertPackagedCoreDeps } = require(path.join(ROOT, 'build', 'afterPack.js'));
  const resourcesDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rpcd-res-'));
  const projectDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rpcd-proj-'));
  try {
    fs.mkdirSync(path.join(projectDir, 'core', 'petri-server'), { recursive: true });
    fs.writeFileSync(
      path.join(projectDir, 'core', 'petri-server', 'package.json'),
      JSON.stringify({ dependencies: { 'better-sqlite3': '^12' } }),
    );
    fs.mkdirSync(path.join(resourcesDir, 'core', 'petri-server', 'node_modules', 'better-sqlite3'), { recursive: true });
    writeNestedPkg(resourcesDir, 'better-sqlite3', '12.11.1');
    fs.writeFileSync(path.join(resourcesDir, 'core', 'petri-server', 'server.js'), '// entry stub');
    fs.mkdirSync(path.join(resourcesDir, 'core', 'shared-backend'), { recursive: true });
    fs.writeFileSync(path.join(resourcesDir, 'core', 'shared-backend', 'index.js'), '// entry stub');
    assert.doesNotThrow(() => assertPackagedCoreDeps({ resourcesDir, projectDir }));
  } finally {
    fs.rmSync(resourcesDir, { recursive: true, force: true });
    fs.rmSync(projectDir, { recursive: true, force: true });
  }
});

test('HK-01-R2d（W6-01 新增）：嵌套树版本不满足声明 semver → 构建红（express 5 vs ^4 实案防回归）', () => {
  const { assertPackagedCoreDeps } = require(path.join(ROOT, 'build', 'afterPack.js'));
  const resourcesDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rpcd-res-'));
  const projectDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rpcd-proj-'));
  try {
    fs.mkdirSync(path.join(projectDir, 'core', 'petri-server'), { recursive: true });
    fs.writeFileSync(
      path.join(projectDir, 'core', 'petri-server', 'package.json'),
      JSON.stringify({ dependencies: { express: '^4.18.0' } }),
    );
    // 嵌套树在场但装的是 express 5（根树 MCP SDK 要的大版本——W6-01 前旧代码放行这个错误）
    writeNestedPkg(resourcesDir, 'express', '5.2.1');
    assert.throws(
      () => assertPackagedCoreDeps({ resourcesDir, projectDir }),
      (e) => /不满足声明/.test(e.message) && /fail-closed/.test(e.message),
    );
  } finally {
    fs.rmSync(resourcesDir, { recursive: true, force: true });
    fs.rmSync(projectDir, { recursive: true, force: true });
  }
});

test('HK-01-R3：真实仓库树自检——core/petri-server 声明的依赖本地全部可解析', () => {
  // 双重语义：修后本仓 dev 树必须自洽；同时钉住「声明了但没装上」的漂移
  //（CI postinstall 静默失败再发会先在这类树上红）。
  const { assertPackagedCoreDeps } = require(path.join(ROOT, 'build', 'afterPack.js'));
  assert.doesNotThrow(() => assertPackagedCoreDeps({ resourcesDir: ROOT, projectDir: ROOT }));
});

test('HK-01-R4：afterPack 默认导出链内实际调用了完整性门（源码锚，防调用点被删）', () => {
  const src = fs.readFileSync(path.join(ROOT, 'build', 'afterPack.js'), 'utf8');
  assert.match(src, /assertPackagedCoreDeps\(\s*\{\s*resourcesDir,\s*projectDir\s*\}\s*\)/);
});

test('HK-01-R5：install-core-deps CI 失败不再 fail-open（CI 严格退出语义在脚本内）', () => {
  // 不留测试后门：CI=true 的严格退出是 4 行内联决策，真正的打包级红线由 R2 的
  // afterPack 完整性门兜住（postinstall 即使静默失败，打包末尾必红）。此锚只防
  // 「CI 严格语义被删回 fail-open」的回归。
  const src = fs.readFileSync(path.join(ROOT, 'scripts', 'install-core-deps.mjs'), 'utf8');
  assert.match(src, /process\.env\.CI\s*===\s*'true'/, '应有 CI 严格判定');
  assert.match(src, /PETRI_CORE_DEPS_STRICT/, '应有显式严格开关（本地复现用）');
  assert.match(src, /process\.exit\(1\)/, '严格模式下失败应非零退出');
});

// W7-OUTBOX — 打包根修：extractAll 必须先于 app.asar.unpacked 清理，
// 否则 asar 头部指向已删目录 → extractAll ENOENT（CI build:win 实案）。
test('W7-OUTBOX afterPack：extractAll 先于 unpacked 清理（asar 头部依赖 unpacked 文件）', () => {
  const src = fs.readFileSync(path.join(ROOT, 'build', 'afterPack.js'), 'utf8');
  const extractAt = src.indexOf('asarMod.extractAll(');
  const cleanupAt = src.indexOf("fs.rmSync(unpackedDir");
  assert.ok(extractAt > 0 && cleanupAt > 0, 'extractAll 与 unpacked 清理都必须在场');
  assert.ok(extractAt < cleanupAt, 'extractAll 必须先于 rmSync(unpackedDir)');
});
