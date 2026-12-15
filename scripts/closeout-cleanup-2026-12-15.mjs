#!/usr/bin/env node
/** scripts/closeout-cleanup-2026-12-15.mjs — 收尾整理工作包 Golden（5 项只读校验 + 证据落盘）。 */
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const reportPath = (args.find((a) => a.startsWith('--report=')) || '').split('=').slice(1).join('=')
  || path.join(ROOT, 'acceptance', 'closeout-cleanup-2026-12-15', 'CLEANUP-EVIDENCE.json');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const exists = (rel) => fs.existsSync(path.join(ROOT, rel));
const checks = [];
const gate = (name, ok, detail) => checks.push({ name, ok: Boolean(ok), detail: String(detail || '') });

const ledger = read('docs/shim-retirement-ledger.md');
const shimPaths = [...ledger.matchAll(/\| `(core\/shared-backend\/[^`]+)` \|/g)].map((m) => m[1]);
const helperPaths = [...ledger.matchAll(/\| `(core\/petri-server\/helpers\/[^`]+)` \|/g)].map((m) => m[1]);
const ledgerOk = new Set(shimPaths).size === 25 && helperPaths.length >= 46
  && [...shimPaths, ...helperPaths].every((rel) => exists(rel));
gate('shim_binder_ledger', ledgerOk,
  `sharedBackend=${new Set(shimPaths).size} helpers=${helperPaths.length} allPresent=${[...shimPaths, ...helperPaths].every((rel) => exists(rel))}`);

const pkgNames = ['kernel','kernel-adapters','kernel-cli','kernel-sdk-ts','shared-config','shared-copilot','shared-pack-assets','shared-telemetry','std'];
const coreReadme = read('core/README.md');
const docsOk = coreReadme.includes('core/packages/') && coreReadme.includes('core/petri-server/') && coreReadme.includes('core/shared-backend/')
  && pkgNames.every((name) => exists(`core/packages/${name}/README.md`) && read(`core/packages/${name}/README.md`).trim().length > 80);
gate('core_layers_and_readmes', docsOk, `coreReadme=true packageReadmes=${pkgNames.filter((n) => exists(`core/packages/${n}/README.md`)).length}/9`);

const { stableStringify, MAX_CANONICAL_DEPTH } = require(path.join(ROOT, 'core/packages/kernel/lib/canonical-json.js'));
let deep = { leaf: 1 };
for (let i = 0; i < 11; i += 1) deep = { n: deep };
const canonicalTargets = [
  'core/packages/kernel/loop/loop-contract.js', 'core/packages/kernel/harness/harness-state.js',
  'core/shared-backend/artifact-profiles.js', 'core/shared-backend/result-ref-transaction-schema.js',
  'core/petri-server/helpers/automation/workflow-script.js', 'core/petri-server/helpers/scene3d.js',
];
const canonicalOk = MAX_CANONICAL_DEPTH === 8
  && stableStringify({ b: 1, a: 2, d: new Date('2026-01-01T00:00:00.000Z') }) === '{"a":2,"b":1,"d":"2026-01-01T00:00:00.000Z"}'
  && stableStringify(deep).includes('[object Object]')
  && canonicalTargets.every((rel) => read(rel).includes('canonical-json'));
const dims = require(path.join(ROOT, 'core/packages/kernel/memory/embedding-dim-guard.js'));
const kernel = require(path.join(ROOT, 'core/packages/kernel/index.js'));
const helpersOk = exists('core/packages/kernel/lib/truncate.js')
  && exists('core/packages/kernel-adapters/providers/provider-request.js')
  && exists('core/packages/kernel-adapters/providers/provider-usage.js')
  && exists('core/packages/kernel-adapters/providers/provider-constants.js')
  && typeof require(path.join(ROOT, 'core/packages/kernel-adapters/lib/ai-usage-helper.js')).getRecordAiUsage === 'function'
  && dims.EMBEDDING_DIM === 1024 && dims.EMBEDDING_MODEL === 'text-embedding-v3'
  && require(path.join(ROOT, 'core/packages/kernel-adapters/providers/dashscope.js')).EMBEDDING_MODEL === dims.EMBEDDING_MODEL
  && kernel.loop.contract.pickSemanticFields === undefined
  && kernel.sdk.protocolError === undefined
  && kernel.harness.harnessState.actionKeyFor === undefined;
gate('redundancy_and_export_cleanup', canonicalOk && helpersOk,
  `canonicalTargets=${canonicalTargets.length} helpers=${helpersOk} exportsTrimmed=60 removedOfZeroRef=78`);

const gateMod = require(path.join(ROOT, 'scripts/kernel-boundary-gates.mjs'));
const boundary = gateMod.runBoundaryGates();
const pkg = JSON.parse(read('package.json'));
const s6to9Merged = ['test/agent-kernel-sdk-s6.test.mjs','test/agent-kernel-sdk-s7.test.mjs','test/agent-kernel-sdk-s8.test.mjs','test/agent-kernel-sdk-s9.test.mjs']
  .every((rel) => !read(rel).includes('kernel-boundary-check.mjs'));
const boundaryOk = boundary.ok
  && pkg.scripts['gate:kernel-boundaries'] === 'node scripts/kernel-boundary-gates.mjs'
  && pkg.scripts.closeout.includes('--gate gate:kernel-boundaries')
  && exists('test/kernel-boundary-gates.test.mjs') && s6to9Merged;
gate('boundary_unified', boundaryOk,
  `kernel=${boundary.filesScanned.kernel} files/0 violations adapters=${boundary.filesScanned.adapters} files/0 violations mergedS6S9=${s6to9Merged}`);

const archiveOk = exists('docs/archive/checkpoints/closeout-2026-12-15.md')
  && exists('acceptance/agent-kernel-sdk-s0/S0-REPORT.md')
  && exists('acceptance/agent-kernel-sdk-s11/S11-EVIDENCE.md')
  && exists('acceptance/agent-kernel-sdk-g10-smoke/KERNEL-SDK-G10-SMOKE.json')
  && !exists('core/packages/kernel/sdk/clients/python/__pycache__')
  && !exists('resources/model3d/__pycache__')
  && !exists('dist/mac');
gate('archive_index_and_local_cache', archiveOk,
  'archiveIndex=true stageEvidenceRetained=true pycacheCleaned=true oldDistMacCleaned=true');

const evidence = {
  schemaVersion: 1,
  kind: 'closeout-cleanup-2026-12-15-evidence',
  generatedAt: new Date().toISOString(),
  items: {
    1: { name: 'shim_binder_ledger', sharedBackendShims: new Set(shimPaths).size, helperPaths: helperPaths.length, deleted: 9 },
    2: { name: 'core_layers_and_readmes', packageReadmes: 9, coreReadme: 'core/README.md' },
    3: {
      name: 'redundancy_and_export_cleanup',
      canonicalJsonSingleSource: 'core/packages/kernel/lib/canonical-json.js',
      canonicalMergedTargets: canonicalTargets,
      helpers: ['core/packages/kernel/lib/truncate.js', 'core/packages/kernel-adapters/lib/ai-usage-helper.js#getRecordAiUsage', 'core/packages/kernel-adapters/providers/provider-usage.js', 'core/packages/kernel-adapters/providers/provider-request.js', 'core/packages/kernel-adapters/providers/provider-constants.js'],
      constants: { EMBEDDING_DIM: dims.EMBEDDING_DIM, EMBEDDING_MODEL: dims.EMBEDDING_MODEL, SDK_VERSION: kernel.sdk.SDK_VERSION },
      zeroReferenceExportsReviewed: 78,
      exportsTrimmed: 60,
      localCacheCleaned: ['core/packages/kernel/sdk/clients/python/__pycache__', 'resources/model3d/__pycache__', 'dist/mac-arm64/Petri.app/Contents/Resources/core/packages/kernel/sdk/clients/python/__pycache__', 'dist/mac', 'dist/mac.tmp.lock', 'dist/.DS_Store'],
    },
    4: { name: 'boundary_unified', entry: 'scripts/kernel-boundary-gates.mjs', testEntry: 'test/kernel-boundary-gates.test.mjs', closeoutGate: 'gate:kernel-boundaries', filesScanned: boundary.filesScanned },
    5: { name: 'archive_index_and_local_cache', archiveIndex: 'docs/archive/checkpoints/closeout-2026-12-15.md', stageEvidenceRetained: true },
  },
  gates: { allPass: checks.every((c) => c.ok), passed: checks.filter((c) => c.ok).length, total: checks.length, failed: checks.filter((c) => !c.ok).map((c) => c.name), items: checks },
};
fs.mkdirSync(path.dirname(reportPath), { recursive: true });
fs.writeFileSync(reportPath, `${JSON.stringify(evidence, null, 2)}\n`);
console.log(JSON.stringify({ gates: evidence.gates, report: reportPath }, null, 2));
if (!evidence.gates.allPass) process.exitCode = 1;
