#!/usr/bin/env node
/**
 * scripts/upg-p1-03-tool-contract.mjs — UPG-P1-03 工具契约 2.0 实测证据。
 *
 * 纯本地只读校验（临时 DB 自举仅为 registry 模块加载；无网络/无 UI/无模型）：
 *   ① 核心工具（golden-core 53）100% 带 schema / 权限声明 / 幂等标记；
 *   ② 124 内置工具契约完整性 + 一致性（readOnly⇒pure 等）；
 *   ③ 统一调用协议（合法/非法参数、未知工具、投影别名、MCP/skill/pack 外部契约）；
 *   ④ 结构化错误语义、审计记录脱敏、回放计划（幂等可回放 / 非幂等需确认）；
 *   ⑤ 旧工具兼容迁移说明（无删除无改名、别名归一、保守缺省）。
 * 证据：acceptance/upgrade-2026-12-14/UPG-P1-03-TOOL-CONTRACT.json。
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import cp from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const reportPath = path.join(ROOT, 'acceptance', 'upgrade-2026-12-14', 'UPG-P1-03-TOOL-CONTRACT.json');

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'petri-p103-contract-'));
process.env.PETRI_DB_PATH = path.join(tmpDir, 'petri.db');
const Database = require(path.join(ROOT, 'node_modules', 'better-sqlite3'));
const db = new Database(process.env.PETRI_DB_PATH);
const migrationsDir = path.join(ROOT, 'src', 'migrations');
for (const file of fs.readdirSync(migrationsDir).filter((f) => f.endsWith('.sql')).sort()) {
  db.exec(fs.readFileSync(path.join(migrationsDir, file), 'utf8'));
}
db.close();

const tiers = require(path.join(ROOT, 'core/petri-server/agent-tools/tool-surface-tiers.js'));
const contractV2 = require(path.join(ROOT, 'core/petri-server/agent-tools/tool-contract-v2.js'));
const registry = require(path.join(ROOT, 'core/petri-server/agent-tools/registry.js'));
const { TOOL_DEFS } = require(path.join(ROOT, 'core/petri-server/agent-tools/tool-defs.js'));

const builtinNames = TOOL_DEFS.map((t) => t.function.name);
const goldenCore = tiers.GOLDEN_CORE_TOOLS;
const checks = [];
const gate = (name, ok, detail) => checks.push({ name, ok: Boolean(ok), detail: String(detail || '') });

// —— ① 覆盖与完整性 ——
const contracts = builtinNames.map((name) => contractV2.getToolContractV2(name)).filter(Boolean);
const incomplete = builtinNames.map((name) => ({ name, issues: contractV2.validateContractCompleteness(name) })).filter((r) => r.issues.length > 0);
const coreContracts = goldenCore.map((name) => contractV2.getToolContractV2(name)).filter(Boolean);
const coreSchema = coreContracts.filter((c) => c.schema.ok === true);
const corePermission = coreContracts.filter((c) => c.permission.capability && ['R0', 'R1', 'R2', 'R3'].includes(c.permission.riskTier) && typeof c.permission.readOnly === 'boolean');
const coreIdempotency = coreContracts.filter((c) => c.idempotency && ['pure', 'keyed', 'idempotent', 'non-idempotent'].includes(c.idempotency.mode));

const byIdempotency = {};
const byCapability = {};
for (const c of contracts) {
  byIdempotency[c.idempotency.mode] = (byIdempotency[c.idempotency.mode] || 0) + 1;
  byCapability[c.permission.capability] = (byCapability[c.permission.capability] || 0) + 1;
}

const consistencyViolations = [];
for (const c of contracts) {
  if (c.permission.readOnly && c.idempotency.mode !== 'pure') consistencyViolations.push(`${c.name}: readOnly 但 idempotency=${c.idempotency.mode}`);
  if (c.permission.destructive && c.idempotency.mode === 'pure') consistencyViolations.push(`${c.name}: destructive 但 idempotency=pure`);
  if (c.permission.readOnly && c.permission.sideEffect !== 'none' && c.permission.sideEffect !== 'external-request') {
    consistencyViolations.push(`${c.name}: readOnly 但 sideEffect=${c.permission.sideEffect}`);
  }
}

gate('golden_core_schema_100pct', coreSchema.length === goldenCore.length, `${coreSchema.length}/${goldenCore.length}`);
gate('golden_core_permission_100pct', corePermission.length === goldenCore.length, `${corePermission.length}/${goldenCore.length}`);
gate('golden_core_idempotency_100pct', coreIdempotency.length === goldenCore.length, `${coreIdempotency.length}/${goldenCore.length}`);
gate('all_builtin_contract_complete', contracts.length === builtinNames.length && incomplete.length === 0, `${contracts.length}/${builtinNames.length}, incomplete=${incomplete.length}`);
gate('contract_consistency', consistencyViolations.length === 0, consistencyViolations.join('; ') || 'readOnly⇒pure / destructive⇒!pure / readOnly⇒sideEffect 合法');
gate('layering_preserved', tiers.GOLDEN_CORE_TOOLS.length === 53 && tiers.COMPAT_LEGACY_TOOLS.length === 2 && builtinNames.length === 124, `${goldenCore.length}/${builtinNames.length - goldenCore.length - tiers.COMPAT_LEGACY_TOOLS.length}/${tiers.COMPAT_LEGACY_TOOLS.length}`);

// —— ② 统一调用协议 + 结构化错误 ——
const validRead = contractV2.normalizeToolInvocation({ name: 'workspace_read', arguments: { path: 'notes.md' }, callId: 'c1' });
const validJsonString = contractV2.normalizeToolInvocation({ name: 'workspace_read', arguments: '{"path":"a.txt"}' });
const missingRequired = contractV2.normalizeToolInvocation({ name: 'workspace_read', arguments: {} });
const badType = contractV2.normalizeToolInvocation({ name: 'workspace_read', arguments: { path: 123 } });
const badJson = contractV2.normalizeToolInvocation({ name: 'workspace_read', arguments: '{bad json' });
const unknown = contractV2.normalizeToolInvocation({ name: 'definitely_missing_tool', arguments: {} });

const alias = registry.toProviderToolName('generate.image');
const aliasContract = contractV2.getToolContractV2(alias);
const aliasNormalized = contractV2.normalizeToolInvocation({ name: alias, arguments: { prompt: '山水', size: '1024x1024' } });

const protocolOk = validRead.ok === true
  && validRead.contract.permission.capability === 'workspace.read'
  && validRead.contract.idempotency.mode === 'pure'
  && validJsonString.ok === true
  && missingRequired.ok === false && missingRequired.error.code === 'invalid_arguments' && missingRequired.error.retryable === false
  && badType.ok === false && badType.error.code === 'invalid_arguments'
  && badJson.ok === false && badJson.error.code === 'invalid_arguments' && Array.isArray(badJson.error.details)
  && unknown.ok === false && unknown.error.code === 'unknown_tool'
  && alias !== 'generate.image' && aliasContract && aliasContract.name === 'generate.image'
  && aliasNormalized.ok === true && aliasNormalized.name === 'generate.image';

gate('invocation_protocol_and_alias', protocolOk, `valid=${validRead.ok} missing=${missingRequired.error?.code} badJson=${badJson.error?.code} unknown=${unknown.error?.code} alias=${alias}→${aliasContract?.name}`);

// —— ③ 外部契约（MCP / skills / packs 兼容） ——
const mcpSchema = { type: 'object', properties: { q: { type: 'string' } }, required: ['q'] };
const mcpContract = contractV2.describeExternalToolContract({ name: 'mcp_demo_search', kind: 'mcp', schema: mcpSchema, permission: { readOnly: true } });
const mcpInvocation = contractV2.normalizeToolInvocation(
  { name: 'mcp_demo_search', arguments: { q: 'hello' } },
  { schema: mcpSchema, describeExternal: { kind: 'mcp', schema: mcpSchema, permission: { readOnly: true } } },
);
const skillSchema = { type: 'object', properties: { id: { type: 'string' } }, required: ['id'] };
const skillContract = contractV2.describeExternalToolContract({ name: 'skill_execute', kind: 'skill', schema: skillSchema });
const skillInvocation = contractV2.normalizeToolInvocation(
  { name: 'skill_execute', arguments: { id: 'demo-skill' } },
  { schema: skillSchema, describeExternal: { kind: 'skill', schema: skillSchema } },
);
const packContract = contractV2.describeExternalToolContract({ name: 'pack_demo_tool', kind: 'pack' });
const externalOk = mcpContract.permission.capability === 'mcp.call'
  && mcpContract.permission.needsApproval === true
  && mcpContract.idempotency.mode === 'pure'
  && mcpInvocation.ok === true
  && skillContract.permission.capability === 'skill.invoke'
  && skillContract.idempotency.mode === 'non-idempotent'
  && skillInvocation.ok === true
  && packContract.permission.capability === 'pack.invoke'
  && packContract.idempotency.replayable === false;

gate('external_mcp_skill_pack_contracts', externalOk, `mcp=${mcpContract.permission.capability}/${mcpContract.idempotency.mode} skill=${skillContract.permission.capability}/${skillContract.idempotency.mode} pack=${packContract.idempotency.mode}`);

// —— ④ 审计与回放 ——
const audit = contractV2.buildToolAuditRecord({
  name: 'workspace_write',
  args: { path: 'out.txt', content: 'hello', apiKey: 'super-secret-value' },
  result: { status: 'success', terminationReason: 'success', durationMs: 12.5 },
  traceId: 'trace_p103', callId: 'call_p103',
});
const audit2 = contractV2.buildToolAuditRecord({
  name: 'workspace_write',
  args: { path: 'out.txt', content: 'hello', apiKey: 'super-secret-value' },
  result: { status: 'success', terminationReason: 'success', durationMs: 3 },
  traceId: 'trace_p103', callId: 'call_p104',
});
const plan = contractV2.buildReplayPlan([
  { tool: 'workspace_read', args: { path: 'a.txt' } },
  { tool: 'workspace_write', args: { path: 'out.txt', content: 'hello', apiKey: 'super-secret-value' } },
  { tool: 'spawn_agent', args: { prompt: 'x' } },
  { tool: 'missing_tool', args: {} },
]);
const auditOk = audit.capability === 'workspace.write'
  && audit.idempotency === 'keyed'
  && typeof audit.replayKey === 'string'
  && audit.replayKey === audit2.replayKey
  && audit.argsSummary.includes('[REDACTED]')
  && audit.argsSummary.includes('super-secret-value') === false
  && plan.replayableCount === 2
  && plan.confirmationCount === 1
  && plan.blockedCount === 1
  && plan.requiresConfirmation === true
  && plan.steps.some((s) => s.tool === 'workspace_write' && s.action === 'replay' && s.replayKey === audit.replayKey)
  && plan.steps.some((s) => s.tool === 'spawn_agent' && s.action === 'require_confirmation');

gate('audit_redaction_and_replay_plan', auditOk, `replayable=${plan.replayableCount} confirm=${plan.confirmationCount} blocked=${plan.blockedCount} keyedKeyStable=${audit.replayKey === audit2.replayKey}`);

const gateItems = checks;
const evidence = {
  schemaVersion: 1,
  kind: 'upg-p1-03-tool-contract-evidence',
  generatedAt: new Date().toISOString(),
  baselineCommit: (() => { try { return cp.execFileSync('git', ['rev-parse', '--short', 'HEAD'], { cwd: ROOT, encoding: 'utf8' }).trim(); } catch { return null; } })(),
  classification: 'static_contract_and_pure_protocol_check_no_live_provider',
  counts: {
    builtinTools: builtinNames.length,
    goldenCore: goldenCore.length,
    goldenCoreSchema: coreSchema.length,
    goldenCorePermission: corePermission.length,
    goldenCoreIdempotency: coreIdempotency.length,
    domainPack: builtinNames.length - goldenCore.length - tiers.COMPAT_LEGACY_TOOLS.length,
    compatLegacy: tiers.COMPAT_LEGACY_TOOLS.length,
    contractsComplete: contracts.length - incomplete.length,
    byIdempotency,
    byCapability,
    incomplete,
  },
  protocol: {
    valid: validRead.ok,
    missingRequired: missingRequired.error || null,
    badType: badType.error || null,
    badJson: badJson.error || null,
    unknown: unknown.error || null,
    alias: { projected: alias, canonical: aliasContract ? aliasContract.name : null, normalized: aliasNormalized.ok },
    external: {
      mcp: { capability: mcpContract.permission.capability, idempotency: mcpContract.idempotency.mode, needsApproval: mcpContract.permission.needsApproval, invocationOk: mcpInvocation.ok },
      skill: { capability: skillContract.permission.capability, idempotency: skillContract.idempotency.mode, invocationOk: skillInvocation.ok },
      pack: { capability: packContract.permission.capability, idempotency: packContract.idempotency.mode },
    },
  },
  auditReplay: {
    auditRecord: audit,
    replayPlan: plan,
  },
  legacyCompatibility: {
    removedTools: 0,
    renamedTools: 0,
    providerAliases: 'generate.* 与 generate_* 经 provider-tool-names 自动双向归一（normalizeToolInvocation 接受投影名）',
    compatLegacyTools: tiers.COMPAT_LEGACY_TOOLS.slice(),
    note: 'compat-legacy 两件保留（删除仍须 owner 裁决）；外部 MCP/skill/pack 工具无静态 TOOL_DEFS 时使用 describeExternalToolContract 保守缺省（串行/需审批/non-idempotent，readOnly 显式声明才 pure）。旧调用路径（interceptAgentToolCall / executeToolCall）语义零改动，新契约/幂等/审计为侧车与 trace 附加字段。',
  },
  gates: {
    allPass: gateItems.every((g) => g.ok),
    passed: gateItems.filter((g) => g.ok).length,
    total: gateItems.length,
    failed: gateItems.filter((g) => !g.ok).map((g) => g.name),
    items: gateItems,
  },
  honestGaps: [
    '静态契约与纯协议校验，不代表真实 MCP/skill 外部执行；skill_execute 不在 TOOL_DEFS，外部契约以提供 schema 校验路径验证。',
    '幂等标记为保守声明（readOnly⇒pure，workspace_write/replace/exec=keyed，其余写类 non-idempotent）；actual replay 仍走既有 loop/harness 恢复链。',
    '未改模型可见 schema/prompt（TOOL_DEFS 124 不变），未新增 UI 入口。',
  ],
};
fs.mkdirSync(path.dirname(reportPath), { recursive: true });
fs.writeFileSync(reportPath, JSON.stringify(evidence, null, 2) + '\n');
console.log(JSON.stringify({ counts: evidence.counts, gates: evidence.gates, report: reportPath }, null, 2));
try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch { /* handle delay */ }
if (!evidence.gates.allPass) process.exitCode = 1;
