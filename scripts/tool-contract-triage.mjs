#!/usr/bin/env node
/**
 * scripts/tool-contract-triage.mjs — UPG-P0-04 工具契约逐条归类 / 依据产出。
 *
 * 不删工具、不改模型可见 schema：只把 124 个工具按 tier（golden-core / domain-pack /
 * compat-legacy）与 pack 归属标注成单一真源，并产出逐条证据 JSON。
 *
 * 用法：
 *   node scripts/tool-contract-triage.mjs --check            # 机械校验：124 全覆盖、tier/pack 合法、列表无漂移
 *   node scripts/tool-contract-triage.mjs --write <out>      # 写逐条证据 JSON（含 dev DB 调用计数，若无 DB 如实 null）
 */
import fs from 'node:fs';
import path from 'node:path';
import cp from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(import.meta.url);
const { TOOL_DEFS, DOMAIN_TOOL_DEFS } = require(path.join(ROOT, 'core/petri-server/agent-tools/tool-defs.js'));
const { TOOL_METADATA } = require(path.join(ROOT, 'core/petri-server/agent-tools/tool-metadata.js'));
const tiers = require(path.join(ROOT, 'core/petri-server/agent-tools/tool-surface-tiers.js'));

const PROMPT_FILES = [
  'core/petri-server/agent-runner.js',
  'core/petri-server/helpers/system-prompt.js',
  'core/petri-server/helpers/desktop-agent-prompt.js',
];
const DEV_DB = path.join(ROOT, '.petri-dev-user-data', 'data', 'petri.db');

function domainByName() {
  const map = new Map();
  for (const [domain, defs] of Object.entries(DOMAIN_TOOL_DEFS)) for (const d of defs) map.set(d.function.name, domain);
  return map;
}

function promptMentionedSet(names) {
  let corpus = '';
  for (const f of PROMPT_FILES) { try { corpus += fs.readFileSync(path.join(ROOT, f), 'utf8'); } catch { /* ignore */ } }
  const esc = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new Set(names.filter((n) => new RegExp(`(^|[^A-Za-z0-9_.-])${esc(n)}($|[^A-Za-z0-9_.-])`).test(corpus)));
}

function devCallCounts() {
  if (!fs.existsSync(DEV_DB)) return { available: false, counts: new Map(), total: 0, firstAt: null, lastAt: null, reason: 'dev DB absent' };
  try {
    const sql = "SELECT json_extract(payload,'$.name') AS name, COUNT(*) AS n, MIN(created_at) AS first, MAX(created_at) AS last FROM task_events WHERE event_type='tool_call' GROUP BY name ORDER BY n DESC;";
    const out = cp.execFileSync('sqlite3', ['-readonly', DEV_DB, sql], { encoding: 'utf8', maxBuffer: 8 * 1024 * 1024 });
    const counts = new Map();
    let total = 0;
    let firstAt = null;
    let lastAt = null;
    for (const line of out.split('\n').filter(Boolean)) {
      const [name, n, first, last] = line.split('|');
      if (!name) continue;
      counts.set(name, Number(n));
      total += Number(n);
      if (first && (!firstAt || first < firstAt)) firstAt = first;
      if (last && (!lastAt || last > lastAt)) lastAt = last;
    }
    return { available: true, counts, total, firstAt, lastAt, window: 'task_events event_type=tool_call（全量本地开发 DB 窗）' };
  } catch (e) {
    return { available: false, counts: new Map(), total: 0, firstAt: null, lastAt: null, reason: String(e.message || e) };
  }
}

function validate() {
  const issues = [];
  const names = TOOL_DEFS.map((t) => t.function.name);
  const nameSet = new Set(names);
  if (nameSet.size !== names.length) issues.push('TOOL_DEFS 存在重名');
  const byDomain = domainByName();
  if (byDomain.size !== names.length) issues.push(`DOMAIN_TOOL_DEFS 并集 ${byDomain.size} ≠ TOOL_DEFS ${names.length}`);
  for (const t of TOOL_DEFS) {
    if (!byDomain.has(t.function.name)) issues.push(`工具未归属域：${t.function.name}`);
    if (!Object.values(tiers.TIERS).includes(tiers.tierOf(t.function.name))) issues.push(`非法 tier：${t.function.name}`);
    if (!byDomain.has(t.function.name) || !tiers.packOf(byDomain.get(t.function.name))) issues.push(`缺 pack：${t.function.name}`);
  }
  for (const [label, list] of [['PROMPT_NAMED', tiers.PROMPT_NAMED], ['DEV_CALLED', tiers.DEV_CALLED], ['EVAL_USED', tiers.EVAL_USED], ['CORE_EXTRA', tiers.CORE_EXTRA], ['GOLDEN_CORE', tiers.GOLDEN_CORE_TOOLS], ['COMPAT_LEGACY', tiers.COMPAT_LEGACY_TOOLS]]) {
    for (const n of list) if (!nameSet.has(n)) issues.push(`${label} 含未注册工具：${n}`);
  }
  for (const d of tiers.DELETION_CANDIDATES) if (!nameSet.has(d.tool)) issues.push(`删除候选不在契约：${d.tool}`);
  return { ok: issues.length === 0, issues, names, byDomain };
}

function buildEvidence({ names, byDomain }) {
  const promptSet = promptMentionedSet(names);
  const dev = devCallCounts();
  const metaByName = new Map(Object.entries(TOOL_METADATA));
  const handlerPackOverrides = new Map(Object.entries(tiers.HANDLER_PACK_OVERRIDES));
  const rows = names.map((name) => {
    const domain = byDomain.get(name);
    const pack = tiers.packOf(domain);
    const tier = tiers.tierOf(name);
    const meta = metaByName.get(name) || {};
    const devCallCount = dev.counts.get(name) || 0;
    let tierBasis;
    if (tier === tiers.TIERS.COMPAT_LEGACY) tierBasis = 'legacy:0调用/0工具测试/0 prompt/0 eval';
    else if (tier === tiers.TIERS.GOLDEN_CORE) {
      const parts = [];
      if (promptSet.has(name)) parts.push('prompt');
      if (devCallCount > 0) parts.push(`dev:${devCallCount}`);
      if (tiers.EVAL_USED.includes(name)) parts.push('eval');
      if (tiers.CORE_EXTRA.includes(name)) parts.push('core-extra');
      tierBasis = parts.join('+') || 'golden';
    } else tierBasis = 'domain-pack（非核心集；按域/包归属）';
    return {
      name,
      domain,
      pack,
      handlerPack: handlerPackOverrides.get(name) || pack,
      tier,
      readOnly: Boolean(meta.readOnly),
      riskLevel: meta.riskLevel || null,
      sideEffect: meta.sideEffect || null,
      promptMentioned: promptSet.has(name),
      evalUsed: tiers.EVAL_USED.includes(name),
      devCalls: dev.available ? devCallCount : null,
      tierBasis,
      deletionCandidate: tiers.DELETION_CANDIDATES.some((d) => d.tool === name),
    };
  });
  const countBy = (pick) => {
    const m = new Map();
    for (const r of rows) { const v = pick(r); m.set(v, (m.get(v) || 0) + 1); }
    return Object.fromEntries(m);
  };
  return {
    schemaVersion: 1,
    kind: 'upg-p0-04-tool-contract-triage',
    generatedAt: new Date().toISOString(),
    baselineCommit: cp.execFileSync('git', ['rev-parse', '--short', 'HEAD'], { cwd: ROOT, encoding: 'utf8' }).trim(),
    note: 'UPG-P0-04 仅做逐条分层/归属标注与证据；不删工具、不改模型可见 schema；删除须 owner 裁决。',
    policy: {
      tiers: tiers.TIERS,
      goldenCoreRule: 'prompt 点名 ∪ dev DB 调用 ∪ eval tool_used ∪ agent 编排/目标/技能/提问内核',
      compatLegacyRule: 'dev 0 调用 + 无工具层测试 + 无 eval/prompt 消费 + 依赖 legacy 表/无包提供能力',
      domainPackRule: '其余工具，按域/pack 归属；不默认下发裁剪，按需加载后续由 owner 裁决扩展',
      packMapping: tiers.PACK_BY_DOMAIN,
      defaultPack: tiers.DEFAULT_PACK,
    },
    counts: {
      total: rows.length,
      byTier: countBy((r) => r.tier),
      byPack: countBy((r) => r.pack),
      byDomain: countBy((r) => r.domain),
      promptMentioned: rows.filter((r) => r.promptMentioned).length,
      evalUsed: rows.filter((r) => r.evalUsed).length,
      devCalled: rows.filter((r) => (r.devCalls || 0) > 0).length,
    },
    devDb: { available: dev.available, total: dev.total, firstAt: dev.firstAt, lastAt: dev.lastAt, reason: dev.reason || null, window: dev.window || null },
    deletionCandidates: tiers.DELETION_CANDIDATES,
    ownerDecisionsPending: [
      '是否允许以「tier + pack 标注 + 按需加载」替代硬编码 3 域裁剪（不改 124 工具与策略语义）',
      '是否批准 generate_methods / verify_state 进入观察/退役流程（删减须逐条裁决）',
      '大版本依赖维持只评估不升级；同 major 26 项是否排维护批',
    ],
    tools: rows,
  };
}

const args = process.argv.slice(2);
const v = validate();
if (args.includes('--write')) {
  if (!v.ok) { console.error(`[tool-triage] 校验失败：\n  ${v.issues.join('\n  ')}`); process.exit(1); }
  const out = args[args.indexOf('--write') + 1];
  if (!out) { console.error('用法：--write <path>'); process.exit(2); }
  const abs = path.resolve(ROOT, out);
  fs.mkdirSync(path.dirname(abs), { recursive: true });
  const evidence = buildEvidence(v);
  fs.writeFileSync(abs, `${JSON.stringify(evidence, null, 2)}\n`);
  console.log(`[tool-triage] wrote ${out}（${evidence.counts.total} 工具：${JSON.stringify(evidence.counts.byTier)}）`);
  process.exit(0);
}
if (!v.ok) { console.error(`[tool-triage] FAIL：\n  ${v.issues.join('\n  ')}`); process.exit(1); }
const countMap = new Map();
for (const n of v.names) { const t = tiers.tierOf(n); countMap.set(t, (countMap.get(t) || 0) + 1); }
const counts = Object.fromEntries(countMap);
console.log(`[tool-triage] PASS — ${v.names.length} 工具全覆盖；tier=${JSON.stringify(counts)}；pack 归属与删除候选见 ${'acceptance/upgrade-2026-12-14/UPG-P0-04-TOOL-TRIAGE.json'}`);
process.exit(0);
