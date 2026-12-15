#!/usr/bin/env node
/**
 * UPG-P0-05 Golden Path — 本地确定性 OpenAI-compatible 脚本网关（仅验收用，不代表真实 Provider）。
 *
 * 只做协议级最小响应：create_goal → workspace_write(.petri/MEMORY.md，触发审批) →
 * 审批通过后重试写入 → workspace_write(golden-deliverable.md) → 终句。
 * 不联网、不仿真推理；后端仍走真实审批/工具/审计链。
 */
import { createServer } from 'node:http';

const MEMORY_PATH = '.petri/MEMORY.md';
const DELIVERABLE_PATH = 'golden-deliverable.md';
const GOAL_TITLE = 'UPG-P0-05 黄金路径交付';
const GOAL_DESCRIPTION = '创建持久目标、写项目记忆（经审批）、交付 golden-deliverable.md。';
const MEMORY_CONTENT = '# 项目记忆\n\n黄金路径验收记录：目标已创建，审批已通过，交付物已生成。\n';
const DELIVERABLE_CONTENT = '# Golden Path 交付物\n\n- 目标：UPG-P0-05 黄金路径交付\n- 审批：写入项目记忆已获用户放行\n- 结论：从首启到审计复现全链走通。\n';
const FINAL_TEXT = '黄金路径完成：已创建目标、写入项目记忆（经审批）并交付 golden-deliverable.md。';

function parseEnvelope(message) {
  if (!message || message.role !== 'tool' || typeof message.content !== 'string') return null;
  try {
    const parsed = JSON.parse(message.content);
    return parsed && typeof parsed === 'object' ? parsed : null;
  } catch {
    return null;
  }
}

function toolEnvelopes(messages) {
  const out = [];
  for (const message of messages || []) {
    const env = parseEnvelope(message);
    if (env && typeof env.tool === 'string') out.push(env);
  }
  return out;
}

function toolCall(name, args, callId) {
  return {
    role: 'assistant',
    content: '',
    tool_calls: [{ id: callId, type: 'function', function: { name, arguments: JSON.stringify(args) } }],
  };
}

function completion(message, finishReason = 'stop') {
  return {
    id: 'upg-p0-05-golden-gateway',
    object: 'chat.completion',
    created: 0,
    model: 'golden-stub-model',
    choices: [{ index: 0, finish_reason: finishReason, message }],
    usage: { prompt_tokens: 0, completion_tokens: 0, total_tokens: 0 },
  };
}

function pathOfSuccess(env) {
  const data = env && env.data && typeof env.data === 'object' ? env.data : {};
  return String(data.path || '');
}

function messageDigest(messages = []) {
  return (messages || []).map((m) => {
    if (!m || typeof m !== 'object') return '?';
    if (m.role === 'tool') {
      const env = parseEnvelope(m);
      const data = env && env.data && typeof env.data === 'object' ? env.data : {};
      return `tool:${env ? `${env.tool || '?'}:${env.status || '?'}${data.path ? `:${data.path}` : ''}` : 'unparsed'}`;
    }
    if (m.role === 'assistant' && Array.isArray(m.tool_calls)) {
      return `assistant:calls(${m.tool_calls.map((c) => (c && c.function && c.function.name) || '?').join('|')})`;
    }
    return `${m.role || '?'}`;
  }).join(',');
}

export function planGoldenGatewayStep(messages = []) {
  const envelopes = toolEnvelopes(messages);
  const successes = envelopes.filter((env) => env.status === 'success');
  const goalOk = successes.some((env) => env.tool === 'create_goal' && env.data && env.data.ok !== false);
  const memoryOk = successes.some((env) => env.tool === 'workspace_write' && pathOfSuccess(env) === MEMORY_PATH);
  const deliverableOk = successes.some((env) => env.tool === 'workspace_write' && pathOfSuccess(env) === DELIVERABLE_PATH);
  const memoryAttempted = envelopes.some((env) => env.tool === 'workspace_write'
    && (pathOfSuccess(env) === MEMORY_PATH || env.callId === 'gp_mem_1' || env.callId === 'gp_mem_2'));
  const memoryDenied = memoryAttempted && !memoryOk;
  const deliverableAttempted = envelopes.some((env) => env.tool === 'workspace_write'
    && (pathOfSuccess(env) === DELIVERABLE_PATH || env.callId === 'gp_deliver_1'));

  if (!goalOk) {
    return {
      phase: 'goal',
      response: completion(toolCall('create_goal', { title: GOAL_TITLE, description: GOAL_DESCRIPTION }, 'gp_goal_1'), 'tool_calls'),
    };
  }
  if (!memoryOk) {
    if (!memoryAttempted) {
      return {
        phase: 'memory_write',
        response: completion(toolCall('workspace_write', { path: MEMORY_PATH, content: MEMORY_CONTENT }, 'gp_mem_1'), 'tool_calls'),
      };
    }
    return { phase: 'wait_approval', memoryDenied, response: null };
  }
  if (!deliverableOk) {
    if (!deliverableAttempted) {
      return {
        phase: 'deliverable_write',
        response: completion(toolCall('workspace_write', { path: DELIVERABLE_PATH, content: DELIVERABLE_CONTENT }, 'gp_deliver_1'), 'tool_calls'),
      };
    }
    return { phase: 'blocked_deliverable', response: completion({ role: 'assistant', content: '交付物写入未完成，已停止。' }) };
  }
  return { phase: 'final', response: completion({ role: 'assistant', content: FINAL_TEXT }) };
}

function readBody(request, maxBytes = 1_000_000) {
  return new Promise((resolve, reject) => {
    let bytes = 0;
    const chunks = [];
    request.on('data', (chunk) => {
      bytes += chunk.length;
      if (bytes > maxBytes) { reject(new Error('request_too_large')); request.destroy(); return; }
      chunks.push(chunk);
    });
    request.on('end', () => {
      try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}')); } catch (error) { reject(error); }
    });
    request.on('error', reject);
  });
}

function sendJson(res, status, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': Buffer.byteLength(body) });
  res.end(body);
}

function sendSse(res, payload, includeDone = true) {
  res.writeHead(200, { 'Content-Type': 'text/event-stream; charset=utf-8', 'Cache-Control': 'no-cache' });
  const message = payload.choices[0].message;
  if (message.tool_calls) {
    const calls = message.tool_calls.map((call, index) => ({ index, id: call.id, type: 'function', function: call.function }));
    res.write(`data: ${JSON.stringify({ choices: [{ delta: { tool_calls: calls } }] })}\n\n`);
    res.write(`data: ${JSON.stringify({ choices: [{ delta: {}, finish_reason: 'tool_calls' }] })}\n\n`);
  } else {
    res.write(`data: ${JSON.stringify({ choices: [{ delta: { content: message.content } }] })}\n\n`);
    res.write(`data: ${JSON.stringify({ choices: [{ delta: {}, finish_reason: 'stop' }] })}\n\n`);
  }
  if (includeDone) res.write('data: [DONE]\n\n');
  res.end();
}

export async function startGoldenGateway({ host = '127.0.0.1', port = 0, approvalTimeoutMs = 90_000 } = {}) {
  const trace = [];
  let requestIndex = 0;
  let releaseGate = null;
  const approvalGate = new Promise((resolve) => { releaseGate = resolve; });
  let approvalReleased = false;

  const server = createServer(async (request, response) => {
    const pathname = new URL(request.url || '/', `http://${host}`).pathname;
    if (request.method === 'GET' && pathname === '/v1/models') {
      sendJson(response, 200, { object: 'list', data: [{ id: 'golden-stub-model', object: 'model' }] });
      return;
    }
    if (request.method !== 'POST' || pathname !== '/v1/chat/completions') {
      sendJson(response, 404, { error: { message: 'not_found' } });
      return;
    }
    try {
      const body = await readBody(request);
      requestIndex += 1;
      const messages = Array.isArray(body.messages) ? body.messages : [];
      if (requestIndex > 60) {
        // 防失控：异常循环时诚实收尾（evidence 保留 trace 前 60 条供定位）
        sendSse(response, completion({ role: 'assistant', content: '黄金路径脚本网关：检测到异常重放循环，已停止。' }));
        return;
      }
      let step = planGoldenGatewayStep(messages);
      if (requestIndex <= 12) trace.push({ requestIndex, phase: 'inspect', digest: messageDigest(messages).slice(0, 500) });
      if (step.phase === 'wait_approval') {
        trace.push({ requestIndex, phase: 'wait_approval', memoryDenied: step.memoryDenied });
        await Promise.race([approvalGate, new Promise((resolve) => setTimeout(resolve, approvalTimeoutMs))]);
        if (!approvalReleased) trace.push({ requestIndex, phase: 'approval_timeout' });
        // 批准后按原参数重试（放行一次走同一指纹）
        step = {
          phase: 'memory_retry',
          response: completion(toolCall('workspace_write', { path: MEMORY_PATH, content: MEMORY_CONTENT }, 'gp_mem_2'), 'tool_calls'),
        };
      }
      if (step.response) {
        trace.push({ requestIndex, phase: step.phase });
        const wantsStream = body && body.stream !== false;
        if (wantsStream) sendSse(response, step.response);
        else sendJson(response, 200, step.response);
      } else {
        sendJson(response, 500, { error: { message: 'golden_gateway_empty_step' } });
      }
    } catch (error) {
      sendJson(response, 500, { error: { message: error && error.message ? error.message : String(error) } });
    }
  });

  await new Promise((resolve) => server.listen(port, host, resolve));
  const address = server.address();
  return {
    port: address.port,
    baseUrl: `http://${host}:${address.port}/v1`,
    trace,
    requestCount: () => requestIndex,
    lastUserText: () => '',
    releaseApproval: () => { if (!approvalReleased) { approvalReleased = true; releaseGate(); } },
    close: () => new Promise((resolve) => server.close(() => resolve())),
  };
}

export const GOLDEN_PATH_FIXTURE = Object.freeze({
  MEMORY_PATH,
  DELIVERABLE_PATH,
  GOAL_TITLE,
  GOAL_DESCRIPTION,
  MEMORY_CONTENT,
  DELIVERABLE_CONTENT,
  FINAL_TEXT,
});
