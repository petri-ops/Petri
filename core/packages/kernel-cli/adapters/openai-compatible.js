'use strict';

/**
 * OpenAI-compatible 参考 ModelProvider adapter（宿主侧，零第三方依赖）。
 * - 仅通过注入的 fetchImpl 发起 chat/completions；默认不联网。
 * - 凭据只来自宿主配置（apiKey 闭包持有），错误消息不回显 apiKey。
 */
function adapterError(code, message) {
  const error = new Error(message || code);
  error.code = code;
  return error;
}

function normalizeKernelMessages(messages) {
  if (!Array.isArray(messages)) return [];
  return messages.map((message) => {
    const role = String(message && message.role ? message.role : 'user');
    const content = message && message.content !== undefined ? message.content : '';
    if (role === 'assistant' && Array.isArray(message.toolCalls) && message.toolCalls.length) {
      return {
        role: 'assistant',
        content: content === '' ? null : content,
        tool_calls: message.toolCalls.map((call) => ({
          id: String(call.id || ''),
          type: 'function',
          function: {
            name: String(call.name || ''),
            arguments: JSON.stringify(call.arguments && typeof call.arguments === 'object' ? call.arguments : {}),
          },
        })),
      };
    }
    if (role === 'tool') {
      return {
        role: 'tool',
        tool_call_id: String(message.toolCallId || ''),
        content: typeof content === 'string' ? content : JSON.stringify(content),
      };
    }
    return { role, content };
  });
}

function normalizeOpenAITools(tools) {
  if (!Array.isArray(tools)) return [];
  return tools.filter((tool) => tool && typeof tool.name === 'string').map((tool) => ({
    type: 'function',
    function: {
      name: tool.name,
      description: typeof tool.description === 'string' ? tool.description : '',
      parameters: tool.schema && typeof tool.schema === 'object' ? tool.schema : { type: 'object' },
    },
  }));
}

function parseToolArguments(raw) {
  if (raw && typeof raw === 'object' && !Array.isArray(raw)) return raw;
  if (typeof raw !== 'string' || !raw.trim()) return {};
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return { _raw: raw };
  }
}

function createOpenAICompatibleProvider({
  id = 'openai-compatible',
  apiKey,
  baseUrl,
  model,
  fetchImpl = globalThis.fetch,
  contextWindow = null,
} = {}) {
  if (typeof apiKey !== 'string' || !apiKey.trim()) throw adapterError('provider_config_missing', 'apiKey is required');
  if (typeof baseUrl !== 'string' || !/^https?:\/\//i.test(baseUrl.trim())) throw adapterError('provider_config_missing', 'baseUrl must be http(s) URL');
  if (typeof model !== 'string' || !model.trim()) throw adapterError('provider_config_missing', 'model is required');
  if (typeof fetchImpl !== 'function') throw adapterError('provider_config_missing', 'fetchImpl function is required');
  const key = apiKey.trim();
  const endpoint = `${baseUrl.trim().replace(/\/+$/, '')}/chat/completions`;
  const modelName = model.trim();
  return {
    id,
    getCapabilities: () => ({
      models: [modelName],
      streaming: false,
      tools: true,
      vision: false,
      contextWindow: Number.isFinite(contextWindow) && contextWindow > 0 ? contextWindow : null,
      costProfile: { unit: 'openai-compatible' },
    }),
    complete: async ({ messages, tools, signal } = {}) => {
      const body = {
        model: modelName,
        messages: normalizeKernelMessages(messages),
        stream: false,
      };
      const openaiTools = normalizeOpenAITools(tools);
      if (openaiTools.length) body.tools = openaiTools;
      let response;
      try {
        response = await fetchImpl(endpoint, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${key}`,
          },
          body: JSON.stringify(body),
          signal,
        });
      } catch {
        throw adapterError('provider_error', 'OpenAI-compatible request failed');
      }
      if (!response || !response.ok) {
        const status = response && response.status ? response.status : 'network';
        throw adapterError('provider_error', `OpenAI-compatible request failed: HTTP ${status}`);
      }
      let payload;
      try {
        payload = await response.json();
      } catch {
        throw adapterError('invalid_provider_response', 'OpenAI-compatible response is not valid JSON');
      }
      const choice = payload && Array.isArray(payload.choices) ? payload.choices[0] : null;
      if (!choice || !choice.message) throw adapterError('invalid_provider_response', 'OpenAI-compatible response missing choices[0].message');
      const message = choice.message;
      const toolCalls = Array.isArray(message.tool_calls)
        ? message.tool_calls.map((call) => ({
          id: typeof call.id === 'string' && call.id ? call.id : `call_${String(call.function && call.function.name ? call.function.name : 'tool')}`,
          name: String(call.function && call.function.name ? call.function.name : ''),
          arguments: parseToolArguments(call.function && call.function.arguments),
        })).filter((call) => call.name)
        : [];
      const usage = payload && payload.usage && typeof payload.usage === 'object'
        ? {
          inputTokens: Number.isFinite(Number(payload.usage.prompt_tokens)) ? Number(payload.usage.prompt_tokens) : 0,
          outputTokens: Number.isFinite(Number(payload.usage.completion_tokens)) ? Number(payload.usage.completion_tokens) : 0,
          costCNY: 0,
        }
        : { inputTokens: 0, outputTokens: 0, costCNY: 0 };
      return {
        content: typeof message.content === 'string' ? message.content : '',
        toolCalls,
        usage,
        finishReason: typeof choice.finish_reason === 'string' ? choice.finish_reason : null,
      };
    },
  };
}

module.exports = {
  createOpenAICompatibleProvider,
  normalizeKernelMessages,
  normalizeOpenAITools,
};
