/**
 * FORMAT-RHYTHM-REMEDIATION-2026-12-19 — 项目格式与开发节奏整改契约（HK-01）。
 *
 * 用户发令 2026-12-19「行 你设计一下 直接把所有待做的任务一次性推完 中间不要暂停」：
 * 承接同日只读「项目格式与开发节奏全景审查」12 项发现，逐切片红绿先行。
 *  S-01 仓库漂移修复：源码树零已跟踪运行产物、server/petri.db* 被 ignore 覆盖、
 *       AGENTS.md 目录图与独立仓协作条目同现读一致、过期配置注释归位。
 * （后续切片的契约在同一文件追加。）
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const cleanEnv = { ...process.env };
delete cleanEnv.NODE_TEST_CONTEXT;
const git = (args) => spawnSync('git', args, { cwd: ROOT, encoding: 'utf8', env: cleanEnv });

const SOURCE_ROOTS = ['src', 'server', 'libs', 'frontend/src', 'host', 'build', 'resources'];
const RUNTIME_ARTIFACT = /\.(db|db-wal|db-shm|log|bak)$/;

test('S-01 源码树零已跟踪运行产物（*.db / -wal / -shm / *.log / *.bak）', () => {
  const out = git(['ls-files', '--', ...SOURCE_ROOTS]);
  assert.equal(out.status, 0, out.stderr);
  const tracked = out.stdout.split('\n').filter((f) => RUNTIME_ARTIFACT.test(f));
  assert.deepEqual(tracked, [], `运行产物不得入库：${tracked.join(', ')}`);
});

test('S-01 后端默认库及其旁文件被仓内 .gitignore 覆盖（server/petri.db*）', () => {
  for (const f of ['server/petri.db', 'server/petri.db-wal', 'server/petri.db-shm']) {
    const probe = git(['check-ignore', '-v', f]);
    assert.equal(probe.status, 0, `${f} 未被 .gitignore 覆盖（目录迁移后旧规则 host/server/petri.db* 失配）`);
    assert.match(probe.stdout, /^\.gitignore:\d+:/, `${f} 的 ignore 规则须落在仓内 .gitignore`);
  }
});

test('S-01 AGENTS.md 目录图与独立仓协作条目同现读一致', () => {
  const agents = read('AGENTS.md');
  assert.equal(agents.includes('host/server'), false, 'AGENTS.md 不得再引用已迁移的 host/server（2026-12-18 提升为根级 server/）');
  assert.ok(agents.includes('`server/`'), 'AGENTS.md 目录图须列出后端 server/');
  assert.ok(agents.includes('`libs/`'), 'AGENTS.md 目录图须列出 libs/');

  const mountDir = path.join(ROOT, 'host/packages');
  const links = fs.readdirSync(mountDir).filter((n) => fs.lstatSync(path.join(mountDir, n)).isSymbolicLink());
  assert.ok(agents.includes(`${links.length} 个包级符号链接`), `AGENTS.md 须写明 host/packages 现读链接数（${links.length}）`);
  const repos = new Set(links.map((n) => path.basename(fs.readlinkSync(path.join(mountDir, n)).split('/packages/')[0])));
  assert.equal(repos.size, 7, `现读应为 7 个独立仓（${[...repos].join(', ')}）`);
  for (const repo of repos) {
    assert.ok(agents.includes(repo.replace(/^petri-/, '')), `AGENTS.md 须列出独立仓 ${repo}`);
  }
  const pins = fs.readdirSync(ROOT).filter((n) => n.endsWith('-repo.pin.json'));
  for (const pin of pins) {
    assert.ok(agents.includes(pin.replace('-repo.pin.json', '')), `AGENTS.md 须列出 pin ${pin} 对应的仓`);
  }
});

test('S-01 过期配置注释归位（eslint / electron-builder / ci）', () => {
  const eslintComments = read('eslint.config.mjs')
    .split('\n')
    .filter((l) => l.trim().startsWith('//'))
    .join('\n');
  assert.equal(/(^|[^a-z-])core\//.test(eslintComments), false, 'eslint.config.mjs 注释不得再引用已删除的 core/ 目录');
  assert.equal(read('electron-builder.yml').includes('是 gitignored 开发数据库'), false, 'electron-builder.yml 不得再称 server/petri.db 是 gitignored（须与 ignore 规则同真）');
  assert.equal(read('.github/workflows/ci.yml').includes('releases are macOS-only'), false, 'ci.yml 的 macOS-only 注释已过期（存在 release-windows.yml）');
});
