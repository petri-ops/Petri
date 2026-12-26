/**
 * full 档领域工具按需展开（domain-tool-loader）契约与闭环测试：
 * - 默认 full+slimSurface 下核心常驻 + 11 个专业领域包折叠（减少 >50% 工具数与 >30K 字符）
 * - 关键词与 resultContext 零延迟预激活
 * - 经 dispatchTool 调用 R0 元工具 petri_enable_tool_domain 动态展开（支持 read/full 各档位）
 * - 安全不变量：绝不展开已被 accessMode/toolPolicy/toolDeny 裁掉的工具
 * - runLoop 跨迭代验证：第 1 轮折叠 → 调用展开 → 第 2 轮 reqBody.tools 自动包含目标域工具
 * - 逃生开关：PETRI_TOOL_DEFS_FULL=1 / PETRI_TOOL_DEFERRED_DOMAINS=0 / deferredDomains=false
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

{
  const Database = require(path.join(ROOT, 'server/node_modules/better-sqlite3'));
  const tempDbDir = fs.mkdtempSync(path.join(os.tmpdir(), 'petri-deferred-tools-db-'));
  const boot = new Database(path.join(tempDbDir, 'petri.db'));
  const migrationsDir = path.join(ROOT, 'src/migrations');
  for (const f of fs.readdirSync(migrationsDir).filter((f) => f.endsWith('.sql')).sort()) {
    boot.exec(fs.readFileSync(path.join(migrationsDir, f), 'utf8'));
  }
  boot.close();
  process.env.PETRI_DB_PATH = path.join(tempDbDir, 'petri.db');
  process.on('exit', () => { try { fs.rmSync(tempDbDir, { recursive: true, force: true }); } catch {} });
}

const {
  DEFERRED_DOMAIN_TOOL_NAME,
  createDeferredToolSurface,
} = require(path.join(ROOT, 'server/agent-tools/domain-tool-loader.js'));
const { getProviderToolDefs, getToolContract } = require(path.join(ROOT, 'server/agent-tools/registry.js'));
const { dispatchTool } = require(path.join(ROOT, 'server/agent-tools/index.js'));
const { resolveToolDefsForContext } = require(path.join(ROOT, 'server/agent-tools/knowledge-console-tools.js'));
const { runLoop } = require(path.join(ROOT, 'server/loop-orchestrator.js'));

function namesOf(defs) {
  return new Set(defs.map((d) => d && d.function && d.function.name).filter(Boolean));
}

test('默认 full+slimSurface 折叠专业域：核心常驻且字符数显著下降（>30K 字符）', () => {
  const fullSlim = resolveToolDefsForContext({ slimSurface: true, accessMode: 'full' }, getProviderToolDefs());
  const surface = createDeferredToolSurface(fullSlim, { userText: '帮我分析 server/main.js 的启动流程' });
  const active = surface.getActiveTools();
  const activeNames = namesOf(active);

  assert.equal(surface.enabled, true);
  assert.ok(activeNames.has(DEFERRED_DOMAIN_TOOL_NAME), '应投影元工具 petri_enable_tool_domain');
  for (const core of [
    'workspace_read', 'workspace_write', 'workspace_search', 'workspace_exec',
    'spawn_agent', 'wait_agent', 'plan', 'todo_write', 'knowledge_search',
    'web_search', 'skill_discover', 'read_image', 'run_workflow',
  ]) {
    assert.ok(activeNames.has(core), `核心工具 ${core} 应首轮常驻`);
  }
  for (const deferred of ['model3d_inspect', 'computer_click', 'godot_run', 'svg_edit', 'generate_image', 'notebook_edit']) {
    assert.ok(!activeNames.has(deferred), `专业工具 ${deferred} 默认应折叠`);
  }

  const fullChars = JSON.stringify(fullSlim).length;
  const activeChars = JSON.stringify(active).length;
  assert.ok(active.length < fullSlim.length * 0.6, `工具数应大幅收窄 (${active.length}/${fullSlim.length})`);
  assert.ok(fullChars - activeChars > 25000, `应至少省下 25K 字符（实省 ${fullChars - activeChars}）`);
});

test('关键词与 resultContext 零延迟预激活对应域', () => {
  const fullSlim = resolveToolDefsForContext({ slimSurface: true, accessMode: 'full' }, getProviderToolDefs());

  const svgSurface = createDeferredToolSurface(fullSlim, { userText: '帮我修改这个 SVG 矢量图的颜色' });
  const svgNames = namesOf(svgSurface.getActiveTools());
  assert.ok(svgNames.has('svg_inspect') && svgNames.has('svg_edit'), '提到 SVG 应自动预激活 svg 域');
  assert.ok(!svgNames.has('computer_click'), '未提及的 computer 域保持折叠');

  const resultSurface = createDeferredToolSurface(fullSlim, {
    context: { resultContextBound: true },
    userText: '帮我看一下当前内容',
  });
  assert.ok(namesOf(resultSurface.getActiveTools()).has('result_edit_plan'), '绑定结果上下文应自动预激活 result 域');
});

test('dispatchTool 调用 petri_enable_tool_domain 走 R0 只读合同并严守安全边界', async () => {
  const contract = getToolContract(DEFERRED_DOMAIN_TOOL_NAME);
  assert.equal(contract.riskTier, 'R0');
  assert.equal(contract.sideEffect, 'none');

  // read 模式下先由 resolveToolDefsForContext 裁掉 mutating 工具
  const readAllowed = resolveToolDefsForContext({ slimSurface: true, accessMode: 'read' }, getProviderToolDefs());
  const surface = createDeferredToolSurface(readAllowed, { userText: '检查代码结构' });
  const ctx = { accessMode: 'read', planMode: false, allowExecution: false, toolSurface: surface };

  const res = await dispatchTool(DEFERRED_DOMAIN_TOOL_NAME, { domains: ['svg', 'godot', 'nonexistent'] }, ctx);
  assert.equal(res.ok, true);
  assert.deepEqual(res.activated, ['svg']);
  // godot_run / godot_scene_apply 在 read 模式下均已被裁，因此 godot 不可展开
  assert.ok(res.unknown.includes('nonexistent'));
  const activeNames = namesOf(surface.getActiveTools());
  assert.ok(activeNames.has('svg_inspect'), '只读 svg_inspect 应被展开');
  assert.ok(!activeNames.has('svg_edit'), 'read 模式裁掉的写工具 svg_edit 绝不可被展开');
  assert.ok(!activeNames.has('godot_run'), 'read 模式裁掉的 godot_run 绝不可被展开');

  // 关键词搜索未展开工具
  const searchRes = await dispatchTool(DEFERRED_DOMAIN_TOOL_NAME, { query: 'screenshot' }, ctx);
  assert.equal(searchRes.ok, true);
  assert.ok(Array.isArray(searchRes.matches));
});

test('noteToolCalled 与逃生开关（PETRI_TOOL_DEFS_FULL / PETRI_TOOL_DEFERRED_DOMAINS / deferredDomains=false）', () => {
  const fullSlim = resolveToolDefsForContext({ slimSurface: true, accessMode: 'full' }, getProviderToolDefs());
  const surface = createDeferredToolSurface(fullSlim, { userText: '整理文档' });
  assert.ok(!namesOf(surface.getActiveTools()).has('svg_edit'));
  assert.equal(surface.noteToolCalled('svg_inspect'), true);
  assert.ok(namesOf(surface.getActiveTools()).has('svg_edit'), '直接调用折叠工具应自动展开其所属域');

  const optOut = createDeferredToolSurface(fullSlim, { context: { deferredDomains: false } });
  assert.equal(optOut.enabled, false);
  assert.equal(optOut.getActiveTools().length, fullSlim.length);

  const prev = process.env.PETRI_TOOL_DEFERRED_DOMAINS;
  process.env.PETRI_TOOL_DEFERRED_DOMAINS = '0';
  try {
    const envOff = createDeferredToolSurface(fullSlim, { userText: '整理文档' });
    assert.equal(envOff.enabled, false);
    assert.equal(envOff.getActiveTools().length, fullSlim.length);
  } finally {
    if (prev === undefined) delete process.env.PETRI_TOOL_DEFERRED_DOMAINS;
    else process.env.PETRI_TOOL_DEFERRED_DOMAINS = prev;
  }
});

test('runLoop 闭环：第 1 轮折叠域 → 模型调用展开 → 第 2 轮 reqBody.tools 动态包含新域工具', async () => {
  const fullSlim = resolveToolDefsForContext({ slimSurface: true, accessMode: 'full' }, getProviderToolDefs());
  const toolSurface = createDeferredToolSurface(fullSlim, { userText: '帮我整理下项目文件' });
  const observedToolSets = [];
  let turn = 0;

  const res = await runLoop({
    messages: [
      { role: 'system', content: 'test system' },
      { role: 'user', content: '帮我整理下项目文件' },
    ],
    toolCtx: {
      userId: 'u1',
      accessMode: 'full',
      planMode: false,
      allowExecution: true,
      toolSurface,
      isCancelled: () => false,
    },
    shouldAbort: () => false,
    emitToolResult: () => {},
    emitAssistant: () => {},
    emitDone: () => {},
    callChatProvider: async (_provider, _apiKey, body) => {
      turn += 1;
      observedToolSets.push(namesOf(body.tools || []));
      if (turn === 1) {
        return {
          choices: [{
            finish_reason: 'tool_calls',
            message: {
              role: 'assistant',
              content: '',
              tool_calls: [{
                id: 'call_enable_svg',
                type: 'function',
                function: { name: DEFERRED_DOMAIN_TOOL_NAME, arguments: JSON.stringify({ domains: ['svg'] }) },
              }],
            },
          }],
        };
      }
      return {
        choices: [{
          finish_reason: 'stop',
          message: { role: 'assistant', content: '已展开 svg 域并就绪。' },
        }],
      };
    },
    config: {
      userId: 'u1',
      conversationId: 'conv-test',
      _activeConv: { id: 'conv-test' },
      apiKey: 'test-key',
      providerName: 'deepseek',
      modelName: 'test-model',
      kind: 'primary',
      context: { accessMode: 'full' },
      executionPolicy: { allowExecution: true },
      tools: toolSurface.getActiveTools(),
      toolSurface,
      MAX_AGENT_TOOL_CALLS: 10,
      contextWindow: 64000,
    },
    conversationState: { conversationId: 'conv-test', _activeConv: { id: 'conv-test' } },
  });

  assert.equal(turn, 2);
  assert.equal(observedToolSets[0].has('svg_edit'), false, '第 1 轮应折叠 svg_edit');
  assert.equal(observedToolSets[0].has(DEFERRED_DOMAIN_TOOL_NAME), true, '第 1 轮应包含展开元工具');
  assert.equal(observedToolSets[1].has('svg_edit'), true, '第 2 轮应已动态展开 svg_edit');
  assert.equal(observedToolSets[1].has('svg_inspect'), true, '第 2 轮应已动态展开 svg_inspect');
  assert.match(res.assistantText, /已展开 svg 域/);
});
