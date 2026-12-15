/**
 * PETRI-SERVER-KERNEL-TOOLS-EXTEND HK-01：云端工具目录与 petri-server 工具对齐、
 * 只读 workspace 宿主回调、权限/幂等/超时/取消/结构化错误。
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import assert from 'node:assert/strict';
import test from 'node:test';
import { createRequire } from 'node:module';

const require_ = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), '..');
const Database = require_(path.join(ROOT, 'core/petri-server/node_modules/better-sqlite3'));

const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'petri-host-tools-'));
const dataDir = path.join(tempRoot, 'data');
const workspaceDir = path.join(tempRoot, 'workspace');
fs.mkdirSync(dataDir, { recursive: true });
fs.mkdirSync(path.join(workspaceDir, 'scripts'), { recursive: true });
fs.writeFileSync(path.join(workspaceDir, 'notes.md'), '# Project\nTP53 is important.\nEGFR follows.\n');
fs.writeFileSync(path.join(workspaceDir, 'scripts', 'analysis.R'), 'print("hello")\n');
const dbPath = path.join(tempRoot, 'petri.db');
const boot = new Database(dbPath);
for (const file of fs.readdirSync(path.join(ROOT, 'src/migrations')).filter((f) => f.endsWith('.sql')).sort()) {
  boot.exec(fs.readFileSync(path.join(ROOT, 'src/migrations', file), 'utf8'));
}
boot.close();
process.env.PETRI_DB_PATH = dbPath;
process.env.PETRI_LOCAL_DATA_DIR = dataDir;
process.on('exit', () => { try { fs.rmSync(tempRoot, { recursive: true, force: true }); } catch { /* ignore */ } });

const dbMod = require_(path.join(ROOT, 'core/petri-server/db.js'));
const project = dbMod.createProject({ name: 'host-tools-test', description: '', modality: 'general', workspacePath: workspaceDir });
const catalog = require_(path.join(ROOT, 'core/shared-backend/kernel-protocol-tools.js'));
const { createHostToolRegistry } = require_(path.join(ROOT, 'core/petri-server/kernel-protocol/host-tools.js'));
const { createKernelProtocolService } = require_(path.join(ROOT, 'core/petri-server/kernel-protocol/service.js'));
const { executeToolCall } = require_(path.join(ROOT, 'core/petri-server/agent-tools/tool-execution.js'));
const toolDefs = require_(path.join(ROOT, 'core/petri-server/agent-tools/tool-defs.js'));

const HOST_CTX = { projectId: project.id, userId: 'local-user' };
const READ_META = { taskId: 't-host', callId: 'call_host_1', idempotencyKey: 'idem-host-1', permissions: { granted: ['read'], required: 'read' }, timeoutMs: 5000 };

test('tools-catalog：云端目录与 petri-server 工具 schema 对齐，危险工具不在暴露清单', () => {
  assert.deepEqual([...catalog.PROTOCOL_TOOL_NAMES].sort(), ['echo', 'workspace_find', 'workspace_list', 'workspace_read', 'workspace_search']);
  const descriptors = catalog.listProtocolToolDescriptors();
  assert.equal(descriptors.length, 5);
  for (const descriptor of descriptors) {
    assert.equal(descriptor.contract.capability, 'read');
    assert.equal(descriptor.contract.idempotency, 'pure');
    assert.equal(descriptor.contract.errorModel, 'structured');
  }
  const defsByName = new Map(toolDefs.TOOL_DEFS.map((item) => [item.function.name, item.function]));
  for (const name of ['workspace_list', 'workspace_find', 'workspace_search', 'workspace_read']) {
    const entry = catalog.getProtocolToolCatalogEntry(name);
    const def = defsByName.get(name);
    assert.ok(entry, `catalog missing ${name}`);
    assert.ok(def, `petri-server def missing ${name}`);
    assert.equal(entry.description, def.description, `${name} description drift`);
    assert.deepEqual(entry.schema, def.parameters, `${name} schema drift`);
  }
  for (const dangerous of ['workspace_write', 'workspace_replace', 'workspace_exec', 'workspace_exec_background', 'process_stop', 'process_status', 'resident_task_create']) {
    assert.equal(catalog.getProtocolToolCatalogEntry(dangerous), null, `${dangerous} 不应进入云端最小只读目录`);
    assert.equal(catalog.PROTOCOL_TOOL_NAMES.includes(dangerous), false);
  }
});

test('tools-host：真实 workspace_list/find/search/read 经宿主回调执行（只读）', async () => {
  const tools = createHostToolRegistry();
  assert.equal(typeof tools.get('echo'), 'function');
  assert.equal(typeof tools.get('workspace_list'), 'function');
  assert.equal(tools.get('workspace_write'), undefined);
  assert.equal(tools.get('workspace_exec'), undefined);

  const listed = await tools.get('workspace_list')({}, READ_META, HOST_CTX);
  assert.equal(listed.ok, true);
  assert.ok(listed.data.entries.some((entry) => entry.path === 'notes.md'));
  assert.ok(listed.data.entries.some((entry) => entry.path === 'scripts'));

  const found = await tools.get('workspace_find')({ pattern: '*.md' }, { ...READ_META, idempotencyKey: 'idem-find' }, HOST_CTX);
  assert.equal(found.ok, true);
  assert.deepEqual(found.data.matches.map((item) => item.path), ['notes.md']);

  const searched = await tools.get('workspace_search')({ query: 'TP53' }, { ...READ_META, idempotencyKey: 'idem-search' }, HOST_CTX);
  assert.equal(searched.ok, true);
  assert.equal(searched.data.matches[0].path, 'notes.md');
  assert.equal(searched.data.matches[0].line, 2);

  const read = await tools.get('workspace_read')({ path: 'notes.md' }, { ...READ_META, idempotencyKey: 'idem-read' }, HOST_CTX);
  assert.equal(read.ok, true);
  assert.match(read.data.content, /TP53 is important/);
  assert.match(read.data.sha256, /^[0-9a-f]{64}$/);
  assert.equal(read.data.path, 'notes.md');

  const echo = await tools.get('echo')({ text: 'hi' }, { ...READ_META, idempotencyKey: 'idem-echo' }, HOST_CTX);
  assert.deepEqual(echo, { ok: true, data: { echoed: 'hi' } });
});

test('tools-host：结构化错误（文件缺失/项目缺失/权限拒绝/异常）', async () => {
  const tools = createHostToolRegistry();
  const missing = await tools.get('workspace_read')({ path: 'missing.md' }, { ...READ_META, idempotencyKey: 'idem-missing' }, HOST_CTX);
  assert.equal(missing.ok, false);
  assert.equal(missing.error, 'file_not_found');
  assert.equal(String(missing.message).includes(workspaceDir), false, '结构化错误不泄漏绝对工作区路径');

  const noProject = await tools.get('workspace_read')({ path: 'notes.md' }, { ...READ_META, idempotencyKey: 'idem-noproj' }, {});
  assert.equal(noProject.ok, false);
  assert.equal(noProject.error, 'project_required');

  const denied = await tools.get('workspace_read')({ path: 'notes.md' }, { ...READ_META, idempotencyKey: 'idem-denied', permissions: { granted: ['write'], required: 'read' } }, HOST_CTX);
  assert.equal(denied.ok, false);
  assert.equal(denied.error, 'tool_permission_denied');

  const unknownProject = await tools.get('workspace_list')({}, { ...READ_META, idempotencyKey: 'idem-badproj' }, { projectId: 'p_missing', userId: 'local-user' });
  assert.equal(unknownProject.ok, false);
  assert.ok(['project_not_found', 'project_required'].includes(unknownProject.error));
});

test('tools-host：幂等键缓存不重复执行、超时与取消结构化返回', async () => {
  let executions = 0;
  const countingRegistry = createHostToolRegistry({
    executeToolCall: async () => {
      executions += 1;
      return { status: 'success', data: { ok: true, path: 'notes.md', content: `call-${executions}`, sha256: 'a'.repeat(64) }, terminationReason: 'success' };
    },
  });
  const first = await countingRegistry.get('workspace_read')({ path: 'notes.md' }, { ...READ_META, idempotencyKey: 'idem-same' }, HOST_CTX);
  const second = await countingRegistry.get('workspace_read')({ path: 'notes.md' }, { ...READ_META, idempotencyKey: 'idem-same' }, HOST_CTX);
  const third = await countingRegistry.get('workspace_read')({ path: 'notes.md' }, { ...READ_META, idempotencyKey: 'idem-other' }, HOST_CTX);
  assert.equal(first.ok, true);
  assert.deepEqual(second, first);
  assert.equal(executions, 2, '相同 taskId:idempotencyKey 命中宿主缓存，不重复执行');
  assert.notEqual(third.data.content, first.data.content);

  const controlRegistry = createHostToolRegistry({
    extraTools: {
      hang: () => new Promise(() => {}),
      slowAbort: (args, meta) => new Promise((_, reject) => {
        meta.signal.addEventListener('abort', () => {
          const error = new Error('tool_cancel_requested');
          error.name = 'AbortError';
          reject(error);
        });
      }),
      boom: () => { throw new Error('boom'); },
    },
  });
  const timedOut = await controlRegistry.get('hang')({}, { ...READ_META, idempotencyKey: 'idem-timeout', timeoutMs: 40 }, HOST_CTX);
  assert.equal(timedOut.ok, false);
  assert.equal(timedOut.error, 'tool_timeout');

  const controller = new AbortController();
  const cancelPromise = controlRegistry.get('slowAbort')({}, { ...READ_META, idempotencyKey: 'idem-cancel', timeoutMs: 5000, signal: controller.signal }, HOST_CTX);
  setTimeout(() => controller.abort(), 20);
  const cancelled = await cancelPromise;
  assert.equal(cancelled.ok, false);
  assert.equal(cancelled.error, 'tool_cancelled');

  const preAborted = await controlRegistry.get('slowAbort')({}, { ...READ_META, idempotencyKey: 'idem-preabort', signal: AbortSignal.abort() }, HOST_CTX);
  assert.equal(preAborted.error, 'tool_cancelled');

  const thrown = await controlRegistry.get('boom')({}, { ...READ_META, idempotencyKey: 'idem-boom' }, HOST_CTX);
  assert.equal(thrown.ok, false);
  assert.equal(thrown.error, 'tool_failed');
  assert.match(thrown.message, /boom/);
});

test('tools-service：service.runTask 把 context.projectId 绑定到宿主回调并回传结构化错误', async () => {
  const env = {
    PETRI_KERNEL_EXECUTION_BACKEND: 'protocol',
    KERNEL_PROTOCOL_HOST: '127.0.0.1',
    KERNEL_PROTOCOL_PORT: '1',
    KERNEL_PROTOCOL_TOKEN: 'fake-token-host-tools-test',
  };
  let capturedContext = null;
  const fakeClient = {
    runTaskWithEvents: async (task, options) => {
      const meta = { taskId: task.id, callId: 'call_svc_1', idempotencyKey: 'idem-svc-1', permissions: { granted: ['read'], required: 'read' }, timeoutMs: 5000 };
      const ok = await options.tools.workspace_read({ path: 'notes.md' }, meta);
      const missing = await options.tools.workspace_read({ path: 'missing.md' }, { ...meta, idempotencyKey: 'idem-svc-2' });
      capturedContext = { events: task.id };
      return {
        taskId: task.id,
        status: 'completed',
        output: 'OK',
        error: null,
        events: [{ type: 'task_started' }, { type: 'tool_call' }, { type: 'tool_result' }, { type: 'task_completed' }],
        lastSeq: 4,
        reconnectAttempts: 0,
        toolResults: { ok, missing },
      };
    },
  };
  const service = createKernelProtocolService({ env, clientFactory: () => fakeClient, hostToolRegistry: createHostToolRegistry({ executeToolCall }) });
  const run = await service.runTask({
    task: { id: 't_svc_real', goal: 'read', tools: ['workspace_read'], permissions: ['read'] },
    context: { projectId: project.id, conversationId: 'c_svc' },
  });
  assert.equal(run.status, 'completed');
  assert.equal(run.hostToolCallbacks.includes('workspace_read'), true);
  assert.ok(capturedContext);
  assert.equal(run.toolResults.ok.ok, true);
  assert.match(run.toolResults.ok.data.content, /TP53/);
  assert.equal(run.toolResults.missing.ok, false);
  assert.equal(run.toolResults.missing.error, 'file_not_found');
});
