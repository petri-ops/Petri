/**
 * test/upg-p1-03-tool-contract.test.mjs — UPG-P1-03 工具契约 2.0 HK-01 门禁。
 *
 * 覆盖：核心工具 schema/权限/幂等 100% 标记、124 内置契约完整性、统一调用协议
 * （合法/非法参数/未知工具/投影别名）、外部 MCP/skill/pack 契约保守缺省、
 * 结构化错误语义、审计脱敏与回放计划、旧工具兼容分层不变量、Golden 证据门禁。
 */
import { describe, it, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'petri-upg-p103-'));
process.env.PETRI_DB_PATH = path.join(tmpDir, 'petri.db');
const Database = require(path.join(ROOT, 'node_modules', 'better-sqlite3'));
const db = new Database(process.env.PETRI_DB_PATH);
const migrationsDir = path.join(ROOT, 'src', 'migrations');
for (const file of fs.readdirSync(migrationsDir).filter((f) => f.endsWith('.sql')).sort()) {
  db.exec(fs.readFileSync(path.join(migrationsDir, file), 'utf8'));
}
db.close();

const contractV2 = require(path.join(ROOT, 'core/petri-server/agent-tools/tool-contract-v2.js'));
const tiers = require(path.join(ROOT, 'core/petri-server/agent-tools/tool-surface-tiers.js'));
const registry = require(path.join(ROOT, 'core/petri-server/agent-tools/registry.js'));
const { TOOL_DEFS } = require(path.join(ROOT, 'core/petri-server/agent-tools/tool-defs.js'));
const { createToolTraceStore } = require(path.join(ROOT, 'core/petri-server/agent-tools/tool-trace-store.js'));

after(() => {
  try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch { /* Windows handle delay */ }
});

describe('工具契约 2.0：核心工具 100% 标记与全量完整性', () => {
  it('golden-core 53/53 同时带 schema / 权限声明 / 幂等标记', () => {
    assert.equal(tiers.GOLDEN_CORE_TOOLS.length, 53);
    for (const name of tiers.GOLDEN_CORE_TOOLS) {
      const c = contractV2.getToolContractV2(name);
      assert.ok(c, `缺少契约：${name}`);
      assert.equal(c.schema.ok, true, `${name} schema 缺失`);
      assert.ok(c.permission.capability, `${name} capability 缺失`);
      assert.ok(['R0', 'R1', 'R2', 'R3'].includes(c.permission.riskTier), `${name} riskTier 非法`);
      assert.ok(['pure', 'keyed', 'idempotent', 'non-idempotent'].includes(c.idempotency.mode), `${name} idempotency 非法`);
      assert.deepEqual(contractV2.validateContractCompleteness(name), []);
    }
  });

  it('124 内置工具全覆盖且无缺失/无一致性冲突', () => {
    assert.equal(TOOL_DEFS.length, 124);
    assert.equal(tiers.COMPAT_LEGACY_TOOLS.length, 2);
    for (const def of TOOL_DEFS) {
      const name = def.function.name;
      const c = contractV2.getToolContractV2(name);
      assert.ok(c, `契约缺失：${name}`);
      assert.deepEqual(contractV2.validateContractCompleteness(name), [], `${name} 契约不完整`);
      if (c.permission.readOnly) assert.equal(c.idempotency.mode, 'pure', `${name} 只读应为 pure`);
      if (c.permission.destructive) assert.notEqual(c.idempotency.mode, 'pure', `${name} 破坏性不得 pure`);
    }
    assert.equal(contractV2.getToolContractV2('workspace_write').idempotency.mode, 'keyed');
    assert.equal(contractV2.getToolContractV2('workspace_read').idempotency.mode, 'pure');
    assert.equal(contractV2.getToolContractV2('spawn_agent').idempotency.mode, 'non-idempotent');
  });
});

describe('统一调用协议、结构化错误与外部 MCP/skill/pack 兼容', () => {
  it('合法参数 / 缺必填 / 类型错 / 非法 JSON / 未知工具 → 结构化错误', () => {
    const ok = contractV2.normalizeToolInvocation({ name: 'workspace_read', arguments: { path: 'a.md' }, callId: 'c1' });
    assert.equal(ok.ok, true);
    assert.equal(ok.protocol, 'tool-contract-v2');
    assert.equal(ok.name, 'workspace_read');
    assert.equal(ok.contract.permission.capability, 'workspace.read');

    const okJson = contractV2.normalizeToolInvocation({ name: 'workspace_read', arguments: '{"path":"a.txt"}' });
    assert.equal(okJson.ok, true);

    const missing = contractV2.normalizeToolInvocation({ name: 'workspace_read', arguments: {} });
    assert.equal(missing.ok, false);
    assert.equal(missing.error.code, 'invalid_arguments');
    assert.equal(missing.error.retryable, false);
    assert.ok(Array.isArray(missing.error.details) && missing.error.details.length > 0);

    const wrongType = contractV2.normalizeToolInvocation({ name: 'workspace_read', arguments: { path: 123 } });
    assert.equal(wrongType.ok, false);
    assert.equal(wrongType.error.code, 'invalid_arguments');

    const badJson = contractV2.normalizeToolInvocation({ name: 'workspace_read', arguments: '{oops' });
    assert.equal(badJson.ok, false);
    assert.equal(badJson.error.code, 'invalid_arguments');
    assert.equal(badJson.error.details[0].code, 'invalid_json');

    const unknown = contractV2.normalizeToolInvocation({ name: 'nope_tool', arguments: {} });
    assert.equal(unknown.ok, false);
    assert.equal(unknown.error.code, 'unknown_tool');
  });

  it('provider 投影别名归一动到规范名（generate_image → generate.image）', () => {
    const projected = registry.toProviderToolName('generate.image');
    assert.notEqual(projected, 'generate.image');
    const c = contractV2.getToolContractV2(projected);
    assert.equal(c.name, 'generate.image');
    const normalized = contractV2.normalizeToolInvocation({ name: projected, arguments: { prompt: '山水', size: '1024x1024' } });
    assert.equal(normalized.ok, true);
    assert.equal(normalized.name, 'generate.image');
  });

  it('MCP/skill/pack 外部工具用同一契约形状，保守缺省需审批/非幂等', () => {
    const schema = { type: 'object', properties: { q: { type: 'string' } }, required: ['q'] };
    const mcp = contractV2.describeExternalToolContract({ name: 'mcp_demo_search', kind: 'mcp', schema, permission: { readOnly: true } });
    assert.equal(mcp.kind, 'mcp');
    assert.equal(mcp.permission.capability, 'mcp.call');
    assert.equal(mcp.permission.needsApproval, true);
    assert.equal(mcp.idempotency.mode, 'pure');
    assert.equal(mcp.schema.required[0], 'q');
    const inv = contractV2.normalizeToolInvocation({ name: 'mcp_demo_search', arguments: { q: 'x' } }, { schema, describeExternal: { kind: 'mcp', schema, permission: { readOnly: true } } });
    assert.equal(inv.ok, true);

    const skill = contractV2.describeExternalToolContract({ name: 'skill_execute', kind: 'skill', schema: { type: 'object', properties: { id: { type: 'string' } }, required: ['id'] } });
    assert.equal(skill.permission.capability, 'skill.invoke');
    assert.equal(skill.idempotency.mode, 'non-idempotent');
    assert.equal(skill.audit.replayable, false);

    const pack = contractV2.describeExternalToolContract({ name: 'pack_demo', kind: 'pack' });
    assert.equal(pack.permission.capability, 'pack.invoke');
    assert.equal(pack.permission.needsApproval, true);
  });
});

describe('调用审计与回放计划', () => {
  it('审计记录脱敏且带 capability/idempotency；keyed 回放键稳定', () => {
    const args = { path: 'out.txt', content: 'hello', apiKey: 'super-secret-value' };
    const a = contractV2.buildToolAuditRecord({ name: 'workspace_write', args, result: { status: 'success', terminationReason: 'success', durationMs: 1 }, traceId: 't1', callId: 'c1' });
    const b = contractV2.buildToolAuditRecord({ name: 'workspace_write', args, result: { status: 'success', terminationReason: 'success', durationMs: 2 }, traceId: 't1', callId: 'c2' });
    assert.equal(a.capability, 'workspace.write');
    assert.equal(a.idempotency, 'keyed');
    assert.equal(typeof a.replayKey, 'string');
    assert.equal(a.replayKey, b.replayKey);
    assert.match(a.argsSummary, /\[REDACTED\]/);
    assert.equal(a.argsSummary.includes('super-secret-value'), false);
  });

  it('回放计划：pure/keyed 可回放、non-idempotent 需确认、未知工具阻断', () => {
    const plan = contractV2.buildReplayPlan([
      { tool: 'workspace_read', args: { path: 'a.txt' } },
      { tool: 'workspace_write', args: { path: 'out.txt', content: 'x' } },
      { tool: 'workspace_exec', args: { command: 'ls' } },
      { tool: 'spawn_agent', args: {} },
      { tool: 'mystery', args: {} },
    ]);
    assert.equal(plan.replayableCount, 3);
    assert.equal(plan.confirmationCount, 1);
    assert.equal(plan.blockedCount, 1);
    assert.equal(plan.requiresConfirmation, true);
    assert.ok(plan.steps.some((s) => s.tool === 'workspace_exec' && s.action === 'replay' && s.replayKey));
    assert.ok(plan.steps.some((s) => s.tool === 'spawn_agent' && s.action === 'require_confirmation'));
    assert.ok(plan.steps.some((s) => s.tool === 'mystery' && s.action === 'blocked'));
  });

  it('trace store 保留契约摘要字段（审计面携带 capability/idempotency）', () => {
    const store = createToolTraceStore();
    store.append({
      traceId: 'trace_p103', projectId: 'p1', callId: 'call1', tool: 'workspace_write',
      status: 'success', terminationReason: 'success', durationMs: 3, args: { path: 'a' }, result: { ok: true },
      contract: contractV2.summarizeToolContract('workspace_write'),
    });
    const [entry] = store.getTrace('trace_p103', 'p1');
    assert.equal(entry.contract.capability, 'workspace.write');
    assert.equal(entry.contract.idempotencyMode, 'keyed');
    assert.equal(entry.contract.replayable, true);
  });
});

describe('UPG-P1-03 Golden 契约证据门禁', () => {
  it('证据 JSON：9/9 门禁全绿 + 53/53 核心工具标记 + 兼容说明在场', () => {
    const file = path.join(ROOT, 'acceptance', 'upgrade-2026-12-14', 'UPG-P1-03-TOOL-CONTRACT.json');
    assert.ok(fs.existsSync(file), '缺少 UPG-P1-03-TOOL-CONTRACT.json');
    const ev = JSON.parse(fs.readFileSync(file, 'utf8'));
    assert.equal(ev.gates.allPass, true, `门禁失败：${JSON.stringify(ev.gates.failed)}`);
    assert.equal(ev.counts.goldenCoreSchema, 53);
    assert.equal(ev.counts.goldenCorePermission, 53);
    assert.equal(ev.counts.goldenCoreIdempotency, 53);
    assert.equal(ev.counts.contractsComplete, 124);
    assert.deepEqual(ev.counts.incomplete, []);
    assert.equal(ev.legacyCompatibility.removedTools, 0);
  });
});
