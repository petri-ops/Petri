#!/usr/bin/env node
/**
 * scripts/lib/upg-p1-04-cache-probe.mjs — 响应缓存成本探针（v2 vs 基线同脚本）。
 *
 * 用法：node scripts/lib/upg-p1-04-cache-probe.mjs --root=<repoRoot>
 * 纯进程内：monkey-patch 该 root 的 modelGateway.chat 为确定性假 provider，
 * 以 4 个不同摘要输入 × 3 轮（12 次 callModelTask）测真实外呼次数与 token；
 * v2 命中进程内响应缓存，基线无缓存。不写仓库数据。
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const argRoot = process.argv.find((a) => a.startsWith('--root='));
const ROOT = argRoot ? path.resolve(argRoot.split('=').slice(1).join('=')) : path.resolve(process.cwd());
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'petri-p104-probe-'));
process.env.PETRI_DB_PATH = path.join(tmp, 'petri.db');
process.env.PETRI_LOCAL_DATA_DIR = path.join(tmp, 'data');

const { modelGateway } = require(path.join(ROOT, 'core/petri-server/helpers/model-gateway.js'));
const tasks = require(path.join(ROOT, 'core/petri-server/helpers/model/model-tasks.js'));

const usage = { calls: 0, promptTokens: 0, completionTokens: 0 };
modelGateway.chat = async ({ body }) => {
  const prompt = Math.ceil(JSON.stringify((body && body.messages) || []).length / 4);
  usage.calls += 1;
  usage.promptTokens += prompt;
  usage.completionTokens += 40;
  return {
    choices: [{ message: { role: 'assistant', content: JSON.stringify({ summary: `摘要-${usage.calls}` }) } }],
    usage: { prompt_tokens: prompt, completion_tokens: 40 },
  };
};

const prompts = [
  `会话历史 A：${'甲乙丙丁'.repeat(80)}`,
  `会话历史 B：${'子丑寅卯'.repeat(90)}`,
  `会话历史 C：${'春夏秋冬'.repeat(100)}`,
  `会话历史 D：${'东西南北'.repeat(110)}`,
];
for (let round = 0; round < 3; round += 1) {
  for (const p of prompts) {
    await tasks.callModelTask({
      role: 'summary',
      messages: [
        { role: 'system', content: '你是会话压缩器，输出事实性摘要。' },
        { role: 'user', content: p },
      ],
      temperature: 0.2,
      maxTokens: 200,
      telemetry: { userId: 'u-p104-golden', kind: 'session_compaction' },
    });
  }
}

const cacheStats = typeof tasks.getModelTaskCacheStats === 'function' ? tasks.getModelTaskCacheStats() : null;
console.log(JSON.stringify({ root: ROOT, ...usage, totalTokens: usage.promptTokens + usage.completionTokens, cacheStats }));
try { fs.rmSync(tmp, { recursive: true, force: true }); } catch { /* handle delay */ }
