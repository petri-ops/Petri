#!/usr/bin/env node
import process from 'node:process';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const here = path.dirname(fileURLToPath(import.meta.url));
const kernel = require(path.join(here, '..', 'index.js'));

const result = await kernel.runtime.runAgentTask({
  task: { id: 'quickstart', goal: 'hello quickstart', tools: [] },
  modelProvider: {
    id: 'quickstart-mock',
    getCapabilities: () => ({ models: ['mock'], tools: false, streaming: false }),
    complete: async () => ({ content: 'quickstart-ok', toolCalls: [], usage: { inputTokens: 2, outputTokens: 1, costCNY: 0 } }),
  },
  toolRegistry: { listTools: () => [], getTool: () => null, execute: async () => ({ ok: false, error: 'tool_not_found' }) },
  policy: { evaluate: () => ({ decision: 'allow', reason: 'quickstart' }) },
  events: { emit() {} },
  config: { maxSteps: 2 },
});
process.stdout.write(`${JSON.stringify({ status: result.status, output: result.output, kernelVersion: kernel.KERNEL_VERSION })}\n`);
