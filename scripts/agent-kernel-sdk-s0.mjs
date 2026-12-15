#!/usr/bin/env node
/**
 * scripts/agent-kernel-sdk-s0.mjs — KERNEL-SDK-S0 边界测绘（只读盘点）。
 *
 * 只读扫描候选模块：行数/依赖/宿主耦合/边界分类/端口草案/S1 抽取清单。
 * 产物：acceptance/agent-kernel-sdk-s0/KERNEL-INVENTORY.json（可用 --out 改目录）。
 * 约束：不改运行时代码、不写库、不联网、0 新依赖。
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const outDirArg = (args.find((a) => a.startsWith('--out=')) || '').slice('--out='.length);
const outDir = outDirArg ? path.resolve(ROOT, outDirArg) : path.join(ROOT, 'acceptance', 'agent-kernel-sdk-s0');

const CANDIDATE_ROOTS = [
  'core/shared-backend/llm-providers',
  'core/petri-server/helpers/model',
  'core/petri-server/helpers/harness',
  'core/petri-server/helpers/loop-orchestrator',
  'core/petri-server/helpers/memory',
  'core/petri-server/helpers/observability',
  'core/petri-server/helpers/task',
  'core/petri-server/helpers/agent',
  'core/petri-server/helpers/approval',
  'core/petri-server/helpers/tools',
  'core/petri-server/helpers/tools-executor',
];
const CANDIDATE_FILES = [
  'core/shared-backend/loop-contract.js',
  'core/shared-backend/loop-controller.js',
  'core/shared-backend/loop-validators.js',
  'core/shared-backend/loop-validator-registry.js',
  'core/shared-backend/loop-failure-diagnoser.js',
  'core/shared-backend/loop-repair-strategy.js',
  'core/shared-backend/loop-checkpoint.js',
  'core/shared-backend/loop-stall-resume.js',
  'core/shared-backend/redaction.js',
  'core/shared-backend/canonical-json.js',
  'core/shared-backend/budget-constants.js',
  'core/petri-server/helpers/agent-resilience.js',
  'core/petri-server/helpers/agent-loop-helpers.js',
  'core/petri-server/helpers/conversation-compaction.js',
  'core/petri-server/helpers/message-trimmer.js',
  'core/petri-server/helpers/token-estimator.js',
  'core/petri-server/helpers/tools-executor.js',
  'core/petri-server/agent-tools/tool-contract-v2.js',
];

const S1_BATCH = [
  'core/shared-backend/loop-contract.js',
  'core/shared-backend/loop-controller.js',
  'core/shared-backend/loop-validators.js',
  'core/shared-backend/loop-validator-registry.js',
  'core/shared-backend/loop-failure-diagnoser.js',
  'core/shared-backend/loop-repair-strategy.js',
  'core/shared-backend/loop-checkpoint.js',
  'core/shared-backend/loop-stall-resume.js',
  'core/shared-backend/redaction.js',
  'core/petri-server/helpers/harness/approval-tiers.js',
  'core/petri-server/helpers/harness/artifact-verify.js',
  'core/petri-server/helpers/harness/harness-state.js',
];

function walkJs(dirRel, out) {
  const abs = path.join(ROOT, dirRel);
  if (!fs.existsSync(abs)) return;
  for (const entry of fs.readdirSync(abs, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name.startsWith('.')) continue;
    const rel = path.join(dirRel, entry.name).split(path.sep).join('/');
    if (entry.isDirectory()) walkJs(rel, out);
    else if (/\.(js|cjs|mjs)$/.test(entry.name) && !/\.test\./.test(entry.name)) out.add(rel);
  }
}

function collectCandidatePaths() {
  const out = new Set();
  for (const root of CANDIDATE_ROOTS) walkJs(root, out);
  for (const file of CANDIDATE_FILES) if (fs.existsSync(path.join(ROOT, file))) out.add(file);
  return [...out].sort();
}

function categoryFor(rel) {
  if (rel.includes('/llm-providers/') || rel.includes('/helpers/model/') || /model-gateway\.js$|llm-client\.js$|token-estimator\.js$/.test(rel)) return 'model-interaction';
  if (/\/loop-[a-z-]+\.js$/.test(rel) || rel.includes('/helpers/harness/') || rel.includes('/helpers/loop-orchestrator/') || /agent-resilience\.js$|agent-loop-helpers\.js$/.test(rel)) return 'loop-harness';
  if (rel.includes('/helpers/approval/') || rel.includes('/helpers/tools/') || rel.includes('/helpers/tools-executor') || rel.includes('/tool-contract-v2.js')) return 'tools-policy';
  if (rel.includes('/helpers/memory/') || /conversation-compaction\.js$|message-trimmer\.js$/.test(rel)) return 'context-memory';
  if (rel.includes('/helpers/observability/') || rel.includes('/helpers/task/')) return 'observability-task';
  if (rel.includes('/helpers/agent/')) return 'agent-orchestration';
  if (/redaction\.js$|canonical-json\.js$|budget-constants\.js$/.test(rel)) return 'shared-primitives';
  return 'other-candidate';
}

const COUPLING_RULES = [
  { name: 'db', re: /require\(['"][^'"]*(?:\/db(?:\.js)?|db\/schema|agent-task-store)['"]\)|getDatabase\(/ },
  { name: 'express-routes', re: /require\(['"]express['"]\)|require\(['"][^'"]*\/routes\/[^'"]*['"]\)|\bres\.json\(|\brouter\.(?:get|post|put|delete|use)\(/ },
  { name: 'electron', re: /require\(['"]electron['"]\)|shell\.openPath|app\.getPath/ },
  { name: 'host-config', re: /ai-settings|data-paths|credential-store|keychain|config-transfer|feature-flags/ },
  { name: 'filesystem', re: /require\(['"](?:node:)?fs['"]\)|writeFileSync|readFileSync|createReadStream|createWriteStream/ },
  { name: 'env', re: /process\.env/ },
  { name: 'network', re: /\bfetch\(|require\(['"](?:node:)?https?['"]\)/ },
  { name: 'private-prompts', re: /格物|Petri Desktop|BLOCK-339|desktop-agent-prompt|system-prompt/ },
];

function couplingFor(src) {
  return COUPLING_RULES.filter((rule) => rule.re.test(src)).map((rule) => rule.name);
}

function countLines(src) {
  const lines = src.split('\n');
  if (lines.length && lines[lines.length - 1] === '') lines.pop();
  return lines.length;
}

function scanProductionLines() {
  const roots = ['src', 'core', 'frontend/src'];
  const skip = new Set(['node_modules', 'dist', 'build', '.git', 'coverage', '__pycache__']);
  let files = 0;
  let lines = 0;
  const walk = (dir) => {
    if (!fs.existsSync(dir)) return;
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (skip.has(entry.name)) continue;
      const abs = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(abs);
        continue;
      }
      if (!/\.(js|cjs|mjs|ts|tsx|jsx|css)$/.test(entry.name)) continue;
      if (/\.test\.(mjs|cjs|js|ts|tsx|jsx)$/.test(entry.name) || abs.includes(`${path.sep}__tests__${path.sep}`)) continue;
      files += 1;
      lines += countLines(fs.readFileSync(abs, 'utf8'));
    }
  };
  for (const root of roots) walk(path.join(ROOT, root));
  return { files, lines, roots, excludes: 'tests, node_modules, dist, build, non-code assets' };
}

function hasRelativeDependency(filesMap, rel) {
  const src = filesMap.get(rel) || '';
  const reqs = [...src.matchAll(/require\(['"](\.[^'"]+)['"]\)/g)].map((m) => m[1]);
  return reqs.length;
}

function main() {
  const paths = collectCandidatePaths();
  const files = [];
  const filesMap = new Map();
  for (const rel of paths) {
    const src = fs.readFileSync(path.join(ROOT, rel), 'utf8');
    filesMap.set(rel, src);
    const coupling = couplingFor(src);
    const lines = countLines(src);
    const requires = [...new Set([...src.matchAll(/require\(['"]([^'"]+)['"]\)/g)].map((m) => m[1]))];
    const recommendation = coupling.includes('private-prompts') || coupling.includes('electron')
      ? 'host-only'
      : coupling.length === 0
        ? 'kernel-ready'
        : 'needs-adapter';
    files.push({
      path: rel,
      lines,
      category: categoryFor(rel),
      coupling,
      recommendation,
      requireCount: hasRelativeDependency(filesMap, rel),
      internalRequires: requires.filter((r) => r.startsWith('.')).slice(0, 30),
    });
  }
  const categories = {};
  for (const f of files) {
    const bucket = categories[f.category] || { files: 0, lines: 0, kernelReady: 0, needsAdapter: 0, hostOnly: 0 };
    bucket.files += 1;
    bucket.lines += f.lines;
    if (f.recommendation === 'kernel-ready') bucket.kernelReady += 1;
    else if (f.recommendation === 'needs-adapter') bucket.needsAdapter += 1;
    else bucket.hostOnly += 1;
    categories[f.category] = bucket;
  }
  const totals = {
    files: files.length,
    lines: files.reduce((sum, f) => sum + f.lines, 0),
    kernelReadyFiles: files.filter((f) => f.recommendation === 'kernel-ready').length,
    kernelReadyLines: files.filter((f) => f.recommendation === 'kernel-ready').reduce((sum, f) => sum + f.lines, 0),
    needsAdapterFiles: files.filter((f) => f.recommendation === 'needs-adapter').length,
    needsAdapterLines: files.filter((f) => f.recommendation === 'needs-adapter').reduce((sum, f) => sum + f.lines, 0),
    hostOnlyFiles: files.filter((f) => f.recommendation === 'host-only').length,
    hostOnlyLines: files.filter((f) => f.recommendation === 'host-only').reduce((sum, f) => sum + f.lines, 0),
  };
  const couplingAudit = {};
  for (const rule of COUPLING_RULES) {
    const hit = files.filter((f) => f.coupling.includes(rule.name));
    couplingAudit[rule.name] = { files: hit.length, lines: hit.reduce((sum, f) => sum + f.lines, 0), top: hit.sort((a, b) => b.lines - a.lines).slice(0, 5).map((f) => f.path) };
  }
  const s1Batch = S1_BATCH.map((rel) => {
    const entry = files.find((f) => f.path === rel);
    return {
      path: rel,
      lines: entry ? entry.lines : 0,
      recommendation: entry ? entry.recommendation : 'missing',
      coupling: entry ? entry.coupling : [],
      target: rel.startsWith('core/shared-backend/loop-') ? `core/packages/kernel/loop/${path.basename(rel)}`
        : rel.endsWith('/redaction.js') ? 'core/packages/kernel/lib/redaction.js'
        : `core/packages/kernel/harness/${path.basename(rel)}`,
    };
  });
  const s1BatchTotals = { files: s1Batch.length, lines: s1Batch.reduce((sum, f) => sum + f.lines, 0) };
  const production = scanProductionLines();
  const result = {
    schemaVersion: 1,
    workPackage: 'KERNEL-SDK-S0',
    generatedAt: new Date().toISOString(),
    readOnly: true,
    scope: {
      candidateRoots: CANDIDATE_ROOTS,
      candidateFiles: CANDIDATE_FILES,
      s1Batch: S1_BATCH,
    },
    baselineReconciliation: {
      measured: production,
      planClaim: { productLines: 325915, candidateLines: 19961, sharedBackendAddon: '约 2.7 万行合计', source: 'docs/agent-kernel-sdk-plan-2026-12-15.md §2 (2026-12-15)' },
      notesClaim: { files: 1702, lines: 322798, tests: 1411, source: '2026-12-15 通用 Agent SDK 讨论纪要 §10' },
      reconciliation: 'S0 实测口径=src+core+frontend/src 非测试生产代码；与计划/纪要差异源于统计范围（是否含注释/样式/生成文件）与时间点，后续以 S0 实测口径为准。',
    },
    totals,
    categories,
    couplingAudit,
    files,
    s1Batch,
    s1BatchTotals,
    portsDraft: [
      { port: 'ModelProvider', version: 1, required: ['id', 'getCapabilities', 'complete | stream'], capabilities: ['models', 'streaming', 'tools', 'vision', 'contextWindow', 'costProfile'], errors: ['capability_missing', 'provider_error', 'rate_limited'] },
      { port: 'ToolRegistry / ToolExecutor', version: 1, required: ['listTools', 'getTool', 'execute'], contractFields: ['schema', 'capability', 'idempotency(pure|keyed|idempotent|non-idempotent)', 'errorModel', 'audit', 'replay'], errors: ['tool_not_found', 'invalid_arguments', 'permission_denied', 'execution_failed'] },
      { port: 'Policy / Approval', version: 1, required: ['evaluate', 'requestApproval'], tiers: ['read:auto', 'write:approval', 'destructive:confirm'], childPermission: 'inherits <= parent' },
      { port: 'Storage / State', version: 1, required: ['get', 'set', 'delete', 'list'], stateSchema: 'kernel-state schemaVersion=1 + migrations', exportImport: ['exportKernelState', 'importKernelState'] },
      { port: 'Event / Trace / Usage', version: 1, required: ['emit'], eventFields: ['type', 'taskId', 'traceId', 'timestamp', 'redactedPayload'], traceTree: 'root/subtask spans + cost rollup' },
      { port: 'Memory / Retrieval', version: 1, required: ['search', 'writeFact', 'forget'], scope: 'namespace-isolated' },
      { port: 'Orchestrator', version: 1, required: ['runTask'], defaultEnabled: true, configurable: 'on|off|replace', modes: ['chain', 'route', 'parallel', 'orchestrator-workers', 'evaluator-optimizer'] },
    ],
    protocolDraft: {
      contractSemver: '1.0.0 (S0 草案；S1 以 0.x 预览实现，破坏性改动只进大版本)',
      capabilityNegotiation: '缺失能力必须明确降级或抛 capability_missing，不静默',
      adapterContractTests: '每个 adapter 以 ports 契约测试模板验证',
      stateSchemaVersion: 1,
      migrationPolicy: '只向前迁移；未知大版本拒绝导入',
      evalGateMetrics: ['golden_success_rate', 'cost_per_task', 'p95_latency_ms', 'false_positive_rate'],
    },
    gateDesign: {
      zeroHostDependencyLint: '扫描 core/packages/kernel/**：仅允许 node:*、包内相对路径、纯共享包（core/packages/std）',
      adapterContractTests: 'test/agent-kernel-sdk-s0/... 或 S1 单测模板，每个 port 正/负例',
      goldenRegressionGate: '既有 Golden Task 集（6/6）+ 内核 runtime golden 作为跨宿主回归门禁',
      packagePathRegression: 'packaged extraResources core/packages/kernel 与 std 可解析（afterPack 覆盖）',
    },
    risks: [
      { id: 'R1', risk: '隐式宿主耦合导致抽包行为漂移', mitigation: 'S0 耦合清单 + 零宿主依赖 lint + 同套 Golden 回归 + 旧路径薄 shim 过渡' },
      { id: 'R2', risk: 'state schema 漂移/迁移失败', mitigation: 'schemaVersion + 迁移表 + 导出导入往返测试' },
      { id: 'R3', risk: '私有提示词/凭据/审批边界泄漏', mitigation: '参数化进宿主 adapter；内核禁止引用宿主 prompts/credential/store' },
      { id: 'R4', risk: '打包路径解析断裂', mitigation: 'core/packages 已随 extraResources + asar 注入；S1 增加路径回归测试' },
      { id: 'R5', risk: '真实 Provider 验证依赖外部凭据/网络', mitigation: 'S2 默认 mock golden，真实 Provider 条件到位再测并如实登记' },
      { id: 'R6', risk: 'S3 对外发布范围膨胀', mitigation: '独立仓/npm 发布保持待 owner 发令' },
    ],
    extractionOrder: [
      'S0 冻结边界/术语/ports/schema/lint 设计',
      'S1 抽包：loop + harness 纯模块 + redaction + ports/state/runtime；旧路径薄 shim；Petri 第一宿主消费；零宿主依赖门禁',
      'S1 验证：同套 HK-01 + Golden Task 全绿；state 导出导入往返；packaged 路径回归',
      'S2 第二宿主 CLI + 编排 Task API，跨宿主跑通 Golden/契约测试',
      'S3 对外 SDK 面（版本化/文档/TS client/协议）——发布/独立仓待 owner 单独裁决',
    ],
  };
  fs.mkdirSync(outDir, { recursive: true });
  const outFile = path.join(outDir, 'KERNEL-INVENTORY.json');
  fs.writeFileSync(outFile, `${JSON.stringify(result, null, 2)}\n`);
  console.log(JSON.stringify({ outFile, totals, categories, couplingAudit, s1BatchTotals }, null, 2));
}

main();
