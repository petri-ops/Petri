/**
 * P1-3 — 工具原语升级（流式大文件读、正则/上下文/.gitignore 搜索、原子多处 replace、
 * 描述诚实度）与 schema 瘦身（slimSurface + accessMode 裁剪 + 核心通用工具常驻）契约测试。
 */
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const { createFileTools } = require(path.join(ROOT, 'server/agent-tools/workspace-tools/file-tools.js'));
const { TOOL_DEFS, DOMAIN_TOOL_DEFS } = require(path.join(ROOT, 'server/agent-tools/tool-defs.js'));
const { createToolRouterAdapter } = require(path.join(ROOT, 'vendor/kernel-adapters/routing/tool-router.js'));

function makeTempFileTools() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'petri-p1-3-'));
  const tools = createFileTools({
    withWorkspace: async (_ctx, fn) => fn({ root: dir }),
    withTargetLock: async (_t, fn) => fn(),
  });
  return { dir, tools, cleanup: () => fs.rmSync(dir, { recursive: true, force: true }) };
}

test('P1-3① workspace_search 支持 regex、contextLines、.gitignore 过滤与 >2 MiB 大文件流式扫描', async () => {
  const { dir, tools, cleanup } = makeTempFileTools();
  try {
    fs.writeFileSync(path.join(dir, '.gitignore'), 'ignored_dir/\n*.log\n');
    fs.mkdirSync(path.join(dir, 'ignored_dir'));
    fs.writeFileSync(path.join(dir, 'ignored_dir', 'secret.txt'), 'MATCH_ME\n');
    fs.writeFileSync(path.join(dir, 'noise.log'), 'MATCH_ME\n');
    fs.writeFileSync(path.join(dir, 'app.js'), 'line1\nconst alpha_42 = 1;\nline3\n');

    const res = await tools.searchText({ query: 'alpha_\\d+', regex: true, contextLines: 1 });
    assert.equal(res.ok, true);
    assert.equal(res.matches.length, 1);
    assert.equal(res.matches[0].path, 'app.js');
    assert.deepEqual(res.matches[0].before, ['line1']);
    assert.deepEqual(res.matches[0].after, ['line3']);

    const ignored = await tools.searchText({ query: 'MATCH_ME' });
    assert.equal(ignored.matches.length, 0, '.gitignore 应跳过 ignored_dir/ 和 *.log');

    const badRe = await tools.searchText({ query: '[unclosed', regex: true });
    assert.equal(badRe.ok, false);
    assert.equal(badRe.error, 'invalid_regex');

    // >2 MiB 大文件流式检索
    const bigLine = 'a'.repeat(1024) + '\n';
    fs.writeFileSync(path.join(dir, 'big.txt'), bigLine.repeat(2200) + 'NEEDLE_AT_END\n');
    const bigRes = await tools.searchText({ query: 'NEEDLE_AT_END', path: 'big.txt' });
    assert.equal(bigRes.ok, true);
    assert.equal(bigRes.matches.length, 1);
    assert.equal(bigRes.matches[0].line, 2201);
  } finally {
    cleanup();
  }
});

test('P1-3② workspace_read 对 >2 MiB 文本文件走流式按行读取（不再直接拒读）', async () => {
  const { dir, tools, cleanup } = makeTempFileTools();
  try {
    const pad = 'x'.repeat(1000);
    const lines = Array.from({ length: 2300 }, (_, i) => `L${i + 1}:${pad}`).join('\n') + '\n';
    fs.writeFileSync(path.join(dir, 'huge.txt'), lines);
    const res = await tools.readFile({ path: 'huge.txt', startLine: 2299, maxLines: 2 });
    assert.equal(res.ok, true);
    assert.equal(res.largeFileStreamed, true);
    assert.equal(res.sha256, null);
    assert.equal(res.startLine, 2299);
    assert.equal(res.endLine, 2300);
    assert.ok(res.content.startsWith('L2299:'));
    assert.ok(res.content.includes('\nL2300:'));
  } finally {
    cleanup();
  }
});

test('P1-3③ workspace_replace 支持原子多处 edits（任一 hunk 失败则整批不落盘）', async () => {
  const { dir, tools, cleanup } = makeTempFileTools();
  try {
    const orig = 'alpha = 1\nbeta = 2\ngamma = 3\n';
    const file = path.join(dir, 'cfg.txt');
    fs.writeFileSync(file, orig);
    const sha = crypto.createHash('sha256').update(orig).digest('hex');

    const fail = await tools.replaceText({
      path: 'cfg.txt',
      expectedSha256: sha,
      edits: [
        { oldText: 'alpha = 1', newText: 'alpha = 10' },
        { oldText: 'missing = 9', newText: 'missing = 90' },
      ],
    });
    assert.equal(fail.ok, false);
    assert.equal(fail.error, 'text_not_found');
    assert.equal(fs.readFileSync(file, 'utf8'), orig, '任一 hunk 失败不得部分写入');

    const ok = await tools.replaceText({
      path: 'cfg.txt',
      expectedSha256: sha,
      edits: [
        { oldText: 'alpha = 1', newText: 'alpha = 10' },
        { oldText: 'gamma = 3', newText: 'gamma = 30' },
      ],
    });
    assert.equal(ok.ok, true);
    assert.equal(ok.replacements, 2);
    assert.equal(fs.readFileSync(file, 'utf8'), 'alpha = 10\nbeta = 2\ngamma = 30\n');
  } finally {
    cleanup();
  }
});

test('P1-3④ workspace_replace schema required 含 expectedSha256，workspace_exec 描述诚实无 cdp 泄漏', () => {
  const wsDefs = require(path.join(ROOT, 'server/agent-tools/tool-defs/workspace.js'));
  const rep = wsDefs.find((t) => t.function.name === 'workspace_replace');
  assert.ok(rep.function.parameters.required.includes('expectedSha256'));
  assert.ok(rep.function.parameters.properties.edits);
  const exec = wsDefs.find((t) => t.function.name === 'workspace_exec');
  assert.match(exec.function.description, /PETRI_EXEC_STRICT_DENYLIST=1/);
  assert.ok(!exec.function.description.includes('cdp'));
});

test('P1-3⑤ slimSurface 与 accessMode 真实瘦身 schema；tool-router 永不剥离只读文件与子智能体委托原语', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'petri-p1-3-db-'));
  const prevDb = process.env.PETRI_DB_PATH;
  try {
    const dbPath = path.join(tmpDir, 'petri.db');
    process.env.PETRI_DB_PATH = dbPath;
    const { runMigrations } = require(path.join(ROOT, 'src/migration-runner.js'));
    await runMigrations(dbPath, path.join(ROOT, 'src/migrations'));
    const router = createToolRouterAdapter({
      askDecision: async () => ({ ok: false, reason: 'disabled' }),
      thresholdForPoint: () => 0.7,
      getPointRuntime: () => ({ enabled: false }),
    });
    const narrowed = router.narrowToolDefsByFamily(TOOL_DEFS, 'knowledge', DOMAIN_TOOL_DEFS);
    const names = new Set(narrowed.map((t) => t.function && t.function.name));
    for (const core of ['workspace_list', 'workspace_find', 'workspace_search', 'workspace_read', 'spawn_agent', 'list_agents', 'wait_agent']) {
      assert.ok(names.has(core), `窄域路由不得剥离核心通用原语 ${core}`);
    }
    assert.ok(!names.has('computer_click'), '非核心域工具仍被收窄剔除');

    const { resolveToolDefsForContext } = require(path.join(ROOT, 'server/agent-tools/knowledge-console-tools.js'));
    const slim = resolveToolDefsForContext({ slimSurface: true }, TOOL_DEFS);
    const slimNames = new Set(slim.map((t) => t.function.name));
    assert.ok(!slimNames.has('generate_methods'));
    assert.ok(!slimNames.has('verify_state'));
    assert.ok(!slimNames.has('knowledge_space_delete'));
    assert.ok(!slimNames.has('result_edit_plan_in_context'));
    assert.ok(slimNames.has('knowledge_search'));
    assert.ok(JSON.stringify(slim).length < JSON.stringify(TOOL_DEFS).length - 6500);

    const readSlim = resolveToolDefsForContext({ slimSurface: true, accessMode: 'read' }, TOOL_DEFS);
    const readNames = new Set(readSlim.map((t) => t.function.name));
    assert.ok(!readNames.has('workspace_write'));
    assert.ok(!readNames.has('workspace_replace'));
    assert.ok(!readNames.has('workspace_exec'));
    assert.ok(!readNames.has('generate.html'));
    assert.ok(!readNames.has('speak_text'));
    assert.ok(!readNames.has('workspace_worktree_merge_request'));
    assert.ok(readNames.has('workspace_read'));

    // P1（2026-12-26）：workspace-write 模式同步裁剪非白名单 mutating schema，且白名单与 registry.js 同源。
    const wsSlim = resolveToolDefsForContext({ slimSurface: true, accessMode: 'workspace-write' }, TOOL_DEFS);
    const wsNames = new Set(wsSlim.map((t) => t.function.name));
    assert.ok(wsNames.has('workspace_read'));
    assert.ok(wsNames.has('workspace_write'));
    assert.ok(wsNames.has('workspace_replace'));
    assert.ok(wsNames.has('workspace_exec'));
    assert.ok(wsNames.has('plan'));
    assert.ok(wsNames.has('ask_user_question'));
    assert.ok(!wsNames.has('spawn_agent'));
    assert.ok(!wsNames.has('workspace_exec_background'));
    assert.ok(!wsNames.has('generate.html'));
    assert.ok(JSON.stringify(wsSlim).length < JSON.stringify(slim).length - 12000);
    const regSrc = fs.readFileSync(path.join(ROOT, 'server/agent-tools/registry.js'), 'utf8');
    const regWsWrites = [...regSrc.matchAll(/^\s*['"]?([\w.]+)['"]?\s*:\s*contract\([^)]*'workspace-write'/gm)].map((m) => m[1]);
    for (const toolName of regWsWrites) {
      assert.ok(wsNames.has(toolName) || !slimNames.has(toolName), `workspace-write schema 不得遗漏 registry 登记工具 ${toolName}`);
    }
  } finally {
    if (prevDb === undefined) delete process.env.PETRI_DB_PATH;
    else process.env.PETRI_DB_PATH = prevDb;
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('P2 workspace_search 优先走 rg 快路径，支持敏感路径屏蔽、回溯正则自动回落 JS、禁用开关回落 JS', async () => {
  const { dir, tools, cleanup } = makeTempFileTools();
  const prevDisable = process.env.PETRI_SEARCH_DISABLE_RG;
  try {
    fs.mkdirSync(path.join(dir, '.ssh'));
    fs.writeFileSync(path.join(dir, '.ssh', 'id_rsa'), 'TARGET_TOKEN\n');
    fs.writeFileSync(path.join(dir, 'sample.txt'), 'before\nTARGET_TOKEN\nafter\n');
    delete process.env.PETRI_SEARCH_DISABLE_RG;

    // 1. rg 快路径命中且不泄漏 .ssh/id_rsa
    const rgRes = await tools.searchText({ query: 'TARGET_TOKEN', contextLines: 1 });
    assert.equal(rgRes.ok, true);
    assert.equal(rgRes.engine, 'rg');
    assert.equal(rgRes.matches.length, 1);
    assert.equal(rgRes.matches[0].path, 'sample.txt');
    assert.deepEqual(rgRes.matches[0].before, ['before']);
    assert.deepEqual(rgRes.matches[0].after, ['after']);

    // 2. Rust regex 不支持的 lookahead 自动回落 JS 遍历
    const laRes = await tools.searchText({ query: 'TARGET_(?=TOKEN)', regex: true });
    assert.equal(laRes.ok, true);
    assert.equal(laRes.matches.length, 1);
    assert.equal(laRes.matches[0].path, 'sample.txt');

    // 3. PETRI_SEARCH_DISABLE_RG=1 走 JS 回落结果一致
    process.env.PETRI_SEARCH_DISABLE_RG = '1';
    const jsRes = await tools.searchText({ query: 'TARGET_TOKEN', contextLines: 1 });
    assert.equal(jsRes.ok, true);
    assert.equal(jsRes.engine, undefined);
    assert.equal(jsRes.matches.length, 1);
    assert.equal(jsRes.matches[0].path, 'sample.txt');
  } finally {
    if (prevDisable === undefined) delete process.env.PETRI_SEARCH_DISABLE_RG;
    else process.env.PETRI_SEARCH_DISABLE_RG = prevDisable;
    cleanup();
  }
});
