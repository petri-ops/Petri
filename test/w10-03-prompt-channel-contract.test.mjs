/**
 * W10-03 — 提示词承诺面与实现面一致（删声明与指令 + 清服务器残留）：
 * - read_page schema 不再承诺 /plugin/<id>/<slug>（实现无插件教程片段数据源）
 * - search scope enum 与实现真实支持值对齐（all/memories/docs/figcode），不再含 plugins
 * - agent-runner / desktop-agent-prompt 不再指示模型调 /plugin 通道
 * - query-tools 不再含服务器时代路径（/root/Petri、/opt/*）
 * - 行为锚：/plugin 路径调 read_page 仍返回 unsupported url（承诺面收缩不改变实现面）
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

// 统一临时 DB 自举（PETRI_DB_PATH 须在 require db.js 前生效；agent-query-result.test 同款）
{
  const osx = require('node:os');
  const hereDir = path.dirname(fileURLToPath(import.meta.url));
  const Database = require(path.resolve(hereDir, '..', 'server', 'node_modules', 'better-sqlite3'));
  const tempDbDir = fs.mkdtempSync(path.join(osx.tmpdir(), 'petri-w1003-db-'));
  const boot = new Database(path.join(tempDbDir, 'petri.db'));
  const migrationsDir = path.resolve(hereDir, '..', 'src', 'migrations');
  for (const f of fs.readdirSync(migrationsDir).filter((f) => f.endsWith('.sql')).sort()) {
    boot.exec(fs.readFileSync(path.join(migrationsDir, f), 'utf8'));
  }
  boot.close();
  process.env.PETRI_DB_PATH = path.join(tempDbDir, 'petri.db');
  process.on('exit', () => { try { fs.rmSync(tempDbDir, { recursive: true, force: true }); } catch {} });
}

test('W10-03 read_page schema 不再承诺插件教程通道', () => {
  const defs = require(path.join(ROOT, 'server/agent-tools/tool-defs/browser.js'));
  const readPage = defs.find(
    (d) => d.type === 'function' && d.function && d.function.name === 'read_page'
  );
  assert.ok(readPage, 'read_page 定义存在');
  const text = JSON.stringify(readPage);
  assert.ok(!text.includes('/plugin'), 'schema 不承诺 /plugin/<id>/<slug> 通道');
  assert.ok(!text.includes('插件教程'), '描述不再引用插件教程片段');
  // 工具本身保留：docs/blog/figcode 通道仍可用
  assert.ok(/docs|blog|figcode|页面|网页|教程|内容/.test(readPage.function.description),
    'read_page 描述仍指向真实存在的通道');
});

test('W10-03 search scope enum 与实现支持值严格一致', () => {
  const defs = require(path.join(ROOT, 'server/agent-tools/tool-defs/browser.js'));
  const search = defs.find(
    (d) => d.type === 'function' && d.function && d.function.name === 'search'
  );
  assert.ok(search, 'search 定义存在');
  const scopeEnum = search.function.parameters.properties.scope.enum;
  // 承诺面 = 实现真实分支的通用子集（figcode 为退役域词，按 BLOCK-325 纪律不进核心承诺面；
  // 实现 scope='figcode' 分支保留作向后兼容，属「宽容实现、严格承诺」）
  assert.deepEqual([...scopeEnum].sort(), ['all', 'docs', 'memories']);
  const text = JSON.stringify(search);
  assert.ok(!text.includes('plugins'), 'schema 不再含 plugins scope（实现无此分支）');
  assert.ok(!text.includes('figcode'), 'schema 承诺面不含退役域词');
  assert.ok(!text.includes('已安装内容插件'), '描述不再引用内容插件');
});

test('W10-03 query-tools 无服务器时代路径残留', () => {
  const src = read('server/agent-tools/query-tools.js');
  for (const remnant of ['/root/Petri', '/opt/petri-content', '/opt/Petri', '/opt/petri-tutorial']) {
    assert.ok(!src.includes(remnant), `不再含服务器路径 ${remnant}`);
  }
});

test('W10-03 桌面规则块（模型真实可见提示）不再指示模型调 /plugin 通道', async () => {
  // 注：agent-runner.js 的旧「Tool Calling 指南」段在桌面路径被 desktop-agent-prompt strip
  // 切掉（W10-08 死段删除目标），模型真实可见的规则块是 desktop-agent-prompt 的输出。
  const { appendDesktopAgentInstructions } = require(
    path.join(ROOT, 'server/helpers/agent/desktop-agent-prompt.js')
  );
  const out = appendDesktopAgentInstructions('BASE');
  assert.ok(!out.includes('/plugin/'), '桌面规则块不含 /plugin 指令');
  assert.ok(!out.includes('scope="plugins"'), '桌面规则块不含 scope="plugins" 指令');
  assert.ok(out.includes('自然简洁、直接说结果'), '桌面规则块包含自然简洁、结果优先指引');
  assert.ok(out.includes('不要套固定模板或小标题格式'), '桌面规则块明确禁止生硬模板格式');
});

test('W10-03 行为锚：/plugin 路径与 plugins scope 仍如实报错/不支持', async () => {
  const { tool_read_page, tool_search } = require(
    path.join(ROOT, 'server/agent-tools/query-tools.js')
  );
  const ctx = { docsIndex: {}, userId: null };
  const page = await tool_read_page({ url: '/plugin/foo/bar' }, ctx);
  assert.ok(page && page.error, '/plugin 路径如实返回 error');
  const results = await tool_search({ q: 'test', scope: 'plugins' }, ctx);
  assert.ok(Array.isArray(results) && results.length === 0, 'plugins scope 无分支（返回空集）');
});
