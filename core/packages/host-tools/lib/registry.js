'use strict';

const { toolError, isPlainObject, validateToolManifest, normalizeToolResult, structuredToolError } = require('./manifest.js');

function createToolRegistry(toolsInput, options = {}) {
  const validate = options.validate !== false;
  const list = Array.isArray(toolsInput) ? toolsInput : [];
  const map = new Map();
  for (const tool of list) {
    if (!isPlainObject(tool) || typeof tool.execute !== 'function' || !isPlainObject(tool.manifest)) {
      throw toolError('invalid_tool_manifest', 'Registry tools must be { manifest, execute }');
    }
    let manifest = tool.manifest;
    if (validate) {
      const checked = validateToolManifest(manifest);
      if (!checked.ok) {
        throw toolError('invalid_tool_manifest', `Invalid tool manifest${manifest && manifest.name ? `: ${manifest.name}` : ''}`, { errors: checked.errors, tool: manifest && manifest.name });
      }
      manifest = checked.manifest;
    }
    if (map.has(manifest.name)) throw toolError('invalid_tool_manifest', `Duplicate tool name: ${manifest.name}`, { tool: manifest.name });
    map.set(manifest.name, { manifest, execute: tool.execute });
  }

  function getTool(name) {
    const found = map.get(String(name || ''));
    return found ? { manifest: found.manifest, execute: found.execute } : null;
  }

  async function execute(name, args = {}, context = {}) {
    const found = map.get(String(name || ''));
    if (!found) {
      return {
        ok: false,
        data: null,
        error: structuredToolError({ code: 'unknown_tool', message: `Unknown tool: ${String(name || '')}` }),
        artifacts: [],
      };
    }
    const safeArgs = isPlainObject(args) ? args : {};
    const ctx = {
      taskId: String(context.taskId || 'kernel'),
      ...(context.callId ? { callId: String(context.callId) } : {}),
      ...(context.idempotencyKey ? { idempotencyKey: String(context.idempotencyKey) } : {}),
      ...(context.step !== undefined ? { step: context.step } : {}),
      ...(context.traceId ? { traceId: context.traceId } : {}),
      ...(context.workspaceId ? { workspaceId: context.workspaceId } : {}),
      ...(context.workspaceRoot ? { workspaceRoot: context.workspaceRoot } : {}),
      ...(context.signal ? { signal: context.signal } : {}),
      ...(context.timeoutMs !== undefined ? { timeoutMs: context.timeoutMs } : {}),
      ...(Array.isArray(context.grantedPermissions) ? { grantedPermissions: context.grantedPermissions.slice() } : {}),
      ...(isPlainObject(context.metadata) ? { metadata: { ...context.metadata } } : {}),
      ...(isPlainObject(context.approval) ? { approval: { ...context.approval } } : {}),
    };
    try {
      return normalizeToolResult(await found.execute(safeArgs, ctx));
    } catch (error) {
      if (error && (error.name === 'AbortError' || error.code === 'tool_cancelled')) {
        return { ok: false, data: null, error: structuredToolError({ code: 'tool_cancelled', message: 'Tool execution cancelled', retryable: false }), artifacts: [] };
      }
      const code = error && error.code === 'timeout' ? 'timeout' : 'tool_failed';
      return { ok: false, data: null, error: structuredToolError({ code, message: error && error.message ? error.message : String(error), retryable: code === 'tool_failed' || code === 'timeout' }), artifacts: [] };
    }
  }

  return {
    apiVersion: 1,
    listTools: () => [...map.values()].map((item) => item.manifest),
    getTool,
    getManifest: (name) => {
      const found = map.get(String(name || ''));
      return found ? found.manifest : null;
    },
    execute,
  };
}

function toKernelToolRegistry(registry) {
  if (!registry || typeof registry.listTools !== 'function' || typeof registry.getTool !== 'function' || typeof registry.execute !== 'function') {
    throw toolError('invalid_tool_registry', 'toKernelToolRegistry requires a HostToolRegistry');
  }
  const toDescriptor = (manifest) => {
    const idempotency = manifest.idempotency && manifest.idempotency.mode ? manifest.idempotency.mode : 'non-idempotent';
    const capability = manifest.permission && manifest.permission.capability ? manifest.permission.capability : 'read';
    return {
      name: manifest.name,
      description: manifest.description || '',
      contract: {
        schema: manifest.inputSchema || { type: 'object' },
        capability,
        idempotency,
        errorModel: 'structured',
        audit: manifest.audit ? manifest.audit.replayable !== false : true,
        replay: idempotency === 'non-idempotent' ? 'confirm' : 'auto',
      },
    };
  };
  return {
    listTools: () => registry.listTools().map(toDescriptor),
    getTool: (name) => {
      const manifest = typeof registry.getManifest === 'function' ? registry.getManifest(name) : null;
      return manifest ? toDescriptor(manifest) : null;
    },
    execute: async (name, args, meta = {}) => registry.execute(name, args, {
      taskId: meta.taskId || 'kernel',
      ...(meta.callId ? { callId: meta.callId } : {}),
      ...(meta.idempotencyKey ? { idempotencyKey: meta.idempotencyKey } : {}),
      ...(meta.step !== undefined ? { step: meta.step } : {}),
      ...(meta.traceId ? { traceId: meta.traceId } : {}),
      ...(meta.signal ? { signal: meta.signal } : {}),
      ...(meta.timeoutMs !== undefined ? { timeoutMs: meta.timeoutMs } : {}),
      ...(Array.isArray(meta.grantedPermissions) ? { grantedPermissions: meta.grantedPermissions } : {}),
      ...(isPlainObject(meta.metadata) ? { metadata: meta.metadata } : {}),
    }),
  };
}

module.exports = { createToolRegistry, toKernelToolRegistry };
