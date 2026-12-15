#!/usr/bin/env node
'use strict';

/**
 * @petri/kernel-cli — KERNEL-SDK-S2 第二宿主（最小 CLI，无 Express/Electron/Petri DB）。
 * 仅 require 内核包 + Node 内置；用于证明新宿主「只写界面 + 内容」即可复用内核。
 */
const fs = require('fs');
const path = require('path');
const kernel = require('../kernel/index.js');
const { createOpenAICompatibleProvider } = require('./adapters/openai-compatible.js');

const BOOLEAN_FLAGS = new Set(['auto-approve', 'auto-plan', 'json', 'no-orchestrator', 'protocol', 'trace', 'help']);

function parseArgs(argv) {
  const positional = [];
  const values = new Map();
  let pendingName = null;
  const flushPending = () => {
    if (pendingName) {
      values.set(pendingName, true);
      pendingName = null;
    }
  };
  for (const arg of argv) {
    if (!arg.startsWith('--')) {
      if (pendingName) {
        values.set(pendingName, arg);
        pendingName = null;
      } else {
        positional.push(arg);
      }
      continue;
    }
    flushPending();
    const eq = arg.indexOf('=');
    if (eq > 0) {
      values.set(arg.slice(2, eq), arg.slice(eq + 1));
      continue;
    }
    const name = arg.slice(2);
    if (BOOLEAN_FLAGS.has(name)) {
      values.set(name, true);
      continue;
    }
    pendingName = name;
  }
  flushPending();
  return {
    _: positional,
    goal: values.get('goal'),
    tools: values.get('tools'),
    id: values.get('id'),
    project: values.get('project'),
    conversation: values.get('conversation'),
    permissions: values.get('permissions'),
    store: values.get('store'),
    'state-out': values.get('state-out'),
    orchestration: values.get('orchestration'),
    provider: values.get('provider'),
    'max-steps': values.get('max-steps'),
    'auto-approve': values.get('auto-approve') === true,
    'auto-plan': values.get('auto-plan') === true,
    json: values.get('json') === true,
    'no-orchestrator': values.get('no-orchestrator') === true,
    trace: values.get('trace') === true,
    protocol: values.get('protocol') === true,
    help: values.get('help') === true,
  };
}

function writeOut(payload) {
  process.stdout.write(`${JSON.stringify(payload)}\n`);
}

function loadData(storePath) {
  try {
    const parsed = JSON.parse(fs.readFileSync(storePath, 'utf8'));
    if (parsed && typeof parsed === 'object' && Array.isArray(parsed.tasks)) return kernel.state.normalizeStateData(parsed);
  } catch (error) {
    if (!error || error.code !== 'ENOENT') {
      // 损坏/不可读的本地 store 按空状态起点继续（CLI 宿主边界，不阻断任务运行）
    }
  }
  return kernel.state.normalizeStateData({});
}

function saveData(storePath, data) {
  fs.mkdirSync(path.dirname(storePath), { recursive: true });
  const tmp = `${storePath}.tmp`;
  fs.writeFileSync(tmp, `${JSON.stringify(data, null, 2)}\n`);
  fs.renameSync(tmp, storePath);
}

function createMockModelProvider() {
  return {
    id: 'kernel-cli-mock',
    getCapabilities: () => ({ models: ['mock-1'], streaming: false, tools: true, vision: false, contextWindow: 8192, costProfile: { unit: 'mock' } }),
    complete: async ({ messages, tools, metadata }) => {
      const last = messages[messages.length - 1] || {};
      const goalMessage = messages.filter((m) => m.role === 'user').slice(-1)[0];
      const goal = goalMessage ? String(goalMessage.content || '') : '';
      if (metadata && metadata.purpose === 'orchestration_plan') {
        return {
          content: JSON.stringify({ mode: 'parallel', subtasks: [{ id: 'planned-1', goal }] }),
          toolCalls: [],
          usage: { inputTokens: 10, outputTokens: 5, costCNY: 0.001 },
        };
      }
      if (last.role === 'tool') {
        let parsed = null;
        try { parsed = JSON.parse(String(last.content || '{}')); } catch { parsed = null; }
        if (parsed && parsed.ok === true && parsed.data && typeof parsed.data.echoed === 'string') {
          return { content: `echo:${parsed.data.echoed}`, toolCalls: [], usage: { inputTokens: 10, outputTokens: 5, costCNY: 0.001 } };
        }
        if (parsed && parsed.ok === false) {
          return { content: `denied:${goal}`, toolCalls: [], usage: { inputTokens: 10, outputTokens: 5, costCNY: 0.001 } };
        }
        return { content: `done:${goal}`, toolCalls: [], usage: { inputTokens: 10, outputTokens: 5, costCNY: 0.001 } };
      }
      const available = Array.isArray(tools) ? tools.map((tool) => tool.name) : [];
      if (available.length > 0) {
        const toolName = available.includes('echo') ? 'echo' : available[0];
        const toolIndex = messages.filter((m) => m.role === 'tool').length + 1;
        return {
          content: '',
          toolCalls: [{ id: `call_${toolIndex}_${metadata && metadata.step ? metadata.step : 1}`, name: toolName, arguments: { text: goal } }],
          usage: { inputTokens: 10, outputTokens: 5, costCNY: 0.001 },
        };
      }
      return { content: `done:${goal}`, toolCalls: [], usage: { inputTokens: 10, outputTokens: 5, costCNY: 0.001 } };
    },
  };
}

function createHostTools() {
  const tools = new Map([
    ['echo', {
      name: 'echo',
      description: 'Echo text back to the caller (CLI demo tool)',
      contract: { idempotency: 'pure', capability: 'read', schema: { type: 'object', properties: { text: { type: 'string' } } }, errorModel: 'structured', audit: true, replay: 'auto' },
      execute: async (args) => ({ ok: true, data: { echoed: String(args && args.text !== undefined ? args.text : '') }, artifacts: [] }),
    }],
  ]);
  return {
    listTools: () => [...tools.values()].map((tool) => ({ name: tool.name, description: tool.description, contract: tool.contract })),
    getTool: (name) => {
      const tool = tools.get(name) || null;
      if (!tool) return null;
      return { name: tool.name, description: tool.description, contract: tool.contract };
    },
    execute: async (name, args) => {
      const tool = tools.get(name);
      if (!tool) return { ok: false, error: 'tool_not_found' };
      return tool.execute(args || {});
    },
  };
}

function createFileStorage(storePath) {
  const data = loadData(storePath);
  return {
    data,
    get(key) {
      const found = Object.entries(data).find(([entryKey]) => entryKey === key);
      return found ? found[1] : null;
    },
    set(key, value) {
      Object.defineProperty(data, key, { value, writable: true, enumerable: true, configurable: true });
      saveData(storePath, data);
      return true;
    },
    delete(key) {
      Reflect.deleteProperty(data, key);
      saveData(storePath, data);
      return true;
    },
    list() { return Object.keys(data); },
  };
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));
  if (opts.help) {
    writeOut({ host: 'kernel-cli', usage: 'node cli.js --goal "<text>" [--tools echo] [--auto-approve] [--json] [--store <file>] [--state-out <file>] [--orchestration <json>] [--auto-plan] [--provider mock|openai-compatible] [--no-orchestrator] [--protocol] [--max-steps N]' });
    return 0;
  }
  const tools = typeof opts.tools === 'string' && opts.tools.trim()
    ? opts.tools.split(',').map((item) => item.trim()).filter(Boolean)
    : ['echo'];
  const storePath = path.resolve(typeof opts.store === 'string' && opts.store ? opts.store : path.join(process.cwd(), '.petri-kernel-cli-state.json'));
  const storage = createFileStorage(storePath);
  const provider = opts.provider === 'openai-compatible'
    ? createOpenAICompatibleProvider({
      apiKey: process.env.KERNEL_CLI_API_KEY,
      baseUrl: process.env.KERNEL_CLI_BASE_URL,
      model: process.env.KERNEL_CLI_MODEL,
    })
    : createMockModelProvider();
  const toolRegistry = createHostTools();
  const autoApprove = opts['auto-approve'] === true;
  const policy = {
    evaluate: () => ({ decision: 'approval', reason: 'cli_confirmation_required' }),
  };
  const approval = {
    requestApproval: async () => ({
      approved: autoApprove,
      reason: autoApprove ? 'auto_approve_flag' : 'cli_not_approved',
    }),
  };
  const taskApi = kernel.orchestration.createTaskApi({
    runAgentTask: kernel.runtime.runAgentTask,
    orchestratorConfig: opts['no-orchestrator'] === true ? false : true,
  });
  if (opts.protocol === true) {
    const server = kernel.sdk.createKernelServer({
      kernel,
      runTask: async ({ task: protocolTask }) => taskApi.runTask(protocolTask, {
        modelProvider: provider,
        toolRegistry,
        policy,
        approval,
        events: { emit() {} },
        config: {
          host: 'kernel-cli',
          traceId: `trace_${protocolTask.id || 'protocol'}`,
          maxSteps: Number.parseInt(opts['max-steps'], 10) > 0 ? Number.parseInt(opts['max-steps'], 10) : 8,
        },
      }),
    });
    const input = fs.readFileSync(0, 'utf8');
    const lines = input.split('\n').map((line) => line.trim()).filter(Boolean);
    for (const line of lines) {
      const response = await server.handle(line);
      process.stdout.write(`${JSON.stringify(response)}\n`);
    }
    return 0;
  }
  const events = [];
  const task = {
    id: typeof opts.id === 'string' && opts.id ? opts.id : `cli-${Date.now().toString(36)}`,
    goal: typeof opts.goal === 'string' ? opts.goal : '',
    projectId: typeof opts.project === 'string' && opts.project ? opts.project : 'kernel-cli',
    conversationId: typeof opts.conversation === 'string' && opts.conversation ? opts.conversation : 'kernel-cli',
    tools,
    permissions: typeof opts.permissions === 'string' && opts.permissions
      ? opts.permissions.split(',').map((item) => item.trim()).filter(Boolean)
      : ['read', 'write'],
  };
  if (opts.orchestration !== undefined) {
    if (typeof opts.orchestration !== 'string') throw new Error('--orchestration requires JSON string');
    task.orchestration = JSON.parse(opts.orchestration);
  }
  if (opts['auto-plan'] === true && !task.orchestration) {
    const planned = await kernel.orchestration.planTaskOrchestration({ modelProvider: provider, task });
    task.orchestration = planned.plan;
  }
  const result = await taskApi.runTask(task, {
    modelProvider: provider,
    toolRegistry,
    policy,
    approval,
    events: { emit: (event) => events.push(event) },
    config: {
      host: 'kernel-cli',
      traceId: `trace_${task.id}`,
      maxSteps: Number.parseInt(opts['max-steps'], 10) > 0 ? Number.parseInt(opts['max-steps'], 10) : 8,
    },
  });
  const traceTypes = Array.isArray(result.trace) && result.trace.length
    ? result.trace.map((event) => event.type)
    : events.map((event) => event.type);
  const toolCalls = Array.isArray(result.subtasks)
    ? result.subtasks.reduce((sum, sub) => sum + (Array.isArray(sub.traceTypes) ? sub.traceTypes.filter((type) => type === 'tool_result').length : 0), 0)
    : (Array.isArray(result.trace) ? result.trace.filter((event) => event.type === 'tool_result').length : 0);
  const now = new Date().toISOString();
  const stored = storage.data;
  stored.tasks.push({
    id: task.id,
    goal: task.goal,
    status: result.status,
    output: result.output,
    steps: result.steps,
    usage: result.usage,
    updatedAt: now,
  });
  stored.sessions.push({ id: task.conversationId, taskId: task.id, updatedAt: now });
  stored.metadata = { ...stored.metadata, host: 'kernel-cli', lastRunAt: now };
  saveData(storePath, stored);
  if (typeof opts['state-out'] === 'string' && opts['state-out']) {
    const stateOutPath = path.resolve(opts['state-out']);
    fs.mkdirSync(path.dirname(stateOutPath), { recursive: true });
    fs.writeFileSync(stateOutPath, `${kernel.state.serializeKernelState(kernel.state.exportKernelState(stored))}\n`);
  }
  const out = {
    host: 'kernel-cli',
    kernelVersion: kernel.KERNEL_VERSION,
    status: result.status,
    output: result.output,
    steps: result.steps,
    toolCalls,
    usage: result.usage,
    traceTypes,
    artifacts: result.artifacts || [],
    error: result.error || null,
    ...(result.orchestration ? { orchestration: result.orchestration } : {}),
    ...(result.traceTree ? { traceTree: result.traceTree } : {}),
    ...(result.subtasks ? { subtasks: result.subtasks } : {}),
    ...(result.conflicts ? { conflicts: result.conflicts } : {}),
  };
  writeOut(out);
  if (opts.trace === true) {
    process.stderr.write(`${JSON.stringify({ events: events.length, traceTypes })}\n`);
  }
  return result.status === 'completed' ? 0 : 1;
}

main().then((code) => {
  process.exitCode = code;
}).catch((error) => {
  process.stderr.write(`${error && error.code ? `${error.code}: ` : ''}${error && error.message ? error.message : String(error)}\n`);
  process.exitCode = 1;
});
