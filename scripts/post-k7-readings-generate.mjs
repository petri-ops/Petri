#!/usr/bin/env node
/**
 * scripts/post-k7-readings-generate.mjs — L0-8（蓝图 L-45/L-76/L-81/L-84）：数字口径单源生成器。
 *
 * 产出 docs/post-k7-readings-single-source.json：全部易漂移读数（impact-map 规则数/未映射数、
 * DOC-REGISTRY 计数、测试文件三口径、证据元数据门读数、perf 基线、用户资产对账）当场实测
 * 生成，并登记「已作废的历史读数」（第四轮蓝图原件为未跟踪用户资产零触碰，旧读数在此
 * 作废而非回写）。文档引用一律指向本 JSON，不再手抄数字。
 *
 * 用法：node scripts/post-k7-readings-generate.mjs [--out <file>]   # 生成 + 打印摘要
 *
 * FORMAT-RHYTHM-REMEDIATION-2026-12-19 S-08（hermetic 写入）：读数（剔除 generatedAt / sourceCommit
 * 两个易漂字段）与已落盘文件逐值相等时不改写——此前每跑一次都刷新时间戳与 HEAD，门禁跑完工作树就脏。
 * `--out` 供契约测试落盘到临时文件（不碰受跟踪的正式读数）。
 */
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const OUT = path.join(ROOT, 'docs', 'post-k7-readings-single-source.json');
const VOLATILE_FIELDS = ['generatedAt', 'sourceCommit'];

const readJson = (rel) => JSON.parse(fs.readFileSync(path.join(ROOT, rel), 'utf8'));
const countFiles = (dir, re) => {
  let n = 0;
  const walk = (d) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      if (e.isDirectory()) walk(path.join(d, e.name));
      else if (re.test(e.name)) n += 1;
    }
  };
  walk(dir);
  return n;
};

/**
 * 纯函数：读数未变则不写（沿用已落盘文件的 generatedAt / sourceCommit）。
 * 无已落盘文件或不可解析 → 写；剔除易漂字段后逐值相等 → 不写。
 */
export function decideReadingsWrite({ existing, next }) {
  if (!existing || typeof existing !== 'object' || Array.isArray(existing)) return { write: true, readings: next };
  const stable = (r) => JSON.stringify(Object.fromEntries(Object.entries(r).filter(([k]) => !VOLATILE_FIELDS.includes(k))));
  return stable(existing) === stable(next) ? { write: false, readings: existing } : { write: true, readings: next };
}

function collectReadings() {
  const impactMap = readJson('test/impact-map.json');
  const coverage = readJson('test/impact-map-coverage-baseline.json');
  const registry = readJson('docs/DOC-REGISTRY.json');
  const perf = readJson('test/perf-baseline.json');
  let evidenceGate = null;
  try { evidenceGate = readJson('acceptance/post-h9-2026-11-10/k5/k5-evidence-metadata-gate.json'); } catch { /* 如实留空 */ }
  let userAssets = null;
  try { userAssets = readJson('test/user-asset-guard-baseline.json'); } catch { /* 如实留空 */ }
  let head = '';
  try { head = execFileSync('git', ['rev-parse', 'HEAD'], { cwd: ROOT, encoding: 'utf8' }).trim(); } catch { /* 非 git */ }

  return {
    _about: '第五轮 L0-8 数字口径单源（蓝图 L-45/L-76/L-81/L-84）：文档引用读数一律以本 JSON 为准；由 scripts/post-k7-readings-generate.mjs 当场实测生成，禁止手抄/手改。generatedAt / sourceCommit 记读数最后一次变化的时间与提交（读数未变不重写）。',
    schemaVersion: 1,
    generatedAt: new Date().toISOString(),
    sourceCommit: head,
    generator: 'node scripts/post-k7-readings-generate.mjs',
    impactMap: {
      rules: (impactMap.rules || []).length,
      unmappedTests: (coverage.unmappedTests || []).length,
      coverageBaselineUpdatedAt: coverage.updatedAt || null,
      source: ['test/impact-map.json', 'test/impact-map-coverage-baseline.json'],
    },
    docRegistry: {
      documentCount: registry.coverage?.documentCount ?? null,
      managedMarkdown: registry.coverage?.managedMarkdown ?? null,
      registryLastUpdated: registry.coverage?.lastUpdated ?? null,
      source: 'docs/DOC-REGISTRY.json',
    },
    tests: {
      nodePhysicalTestFiles: countFiles(path.join(ROOT, 'test'), /\.test\.(mjs|cjs|js)$/),
      frontendTestFiles: countFiles(path.join(ROOT, 'frontend', 'src'), /\.test\.(ts|tsx)$/),
      unmappedTests: (coverage.unmappedTests || []).length,
      denominatorNote: '628 是三段分片清单读数（test:all:sharded 的清单长度口径），700 是物理 test/*.test.mjs 文件数——两个分母不得混用（L-84）。',
      source: ['test/', 'frontend/src/'],
    },
    evidenceMetadataGate: {
      fileCount: evidenceGate?.fileCount ?? null,
      negativeTests: evidenceGate?.negativeTests ?? null,
      generatedAt: evidenceGate?.generatedAt ?? null,
      authority: 'k5-evidence-metadata-gate.json（机械门读数）',
      supersededReadings: [
        { claim: '33 份 + 8 负测', source: 'docs/README.md 口径行（L-81）', status: 'voided-by-this-json' },
        { claim: '38 份 + 11 负测', source: 'docs/DOC-REGISTRY.json notes（L-81）', status: 'voided-by-this-json' },
      ],
    },
    perfBaseline: {
      generatedAt: perf.generatedAt || null,
      coreSha: perf.coreSha || null,
      host: perf.host || null,
      scenarios: Object.fromEntries(Object.entries(perf.scenarios || {}).map(([k, v]) => [k, {
        medianMs: v.medianMs ?? null, tolerancePct: v.tolerancePct ?? null, skipped: Boolean(v.skipped),
      }])),
      coldStartTrueLeg: perf.coldStartTrueLeg?.script || null,
      source: 'test/perf-baseline.json',
    },
    userAssets: {
      protectedPaths: (userAssets?.paths || []).length,
      paths: userAssets?.paths || [],
      incidents: (userAssets?.incidents || []).length,
      source: 'test/user-asset-guard-baseline.json',
      reconcileNote: 'L-83 对账：2026-11-10 审计登记 9 项可见条目，缺第四轮蓝图 docs/post-h9-optimization-blueprint-2026-11-10.md（registry 已 planned 的用户资产原件）；2026-11-11 补入保护清单至 10 项。',
    },
    staleReadings: [
      { claim: 'impact-map 365 规则 / 120 未映射', source: 'docs/post-h9-optimization-blueprint-2026-11-10.md（第四轮蓝图，未跟踪用户资产，不改原件）', status: 'voided-by-this-json', note: '以 impactMap.rules/unmappedTests 当次读数为准（L-45）' },
      { claim: 'DOC-REGISTRY 528/511', source: 'docs/post-h9-optimization-blueprint-2026-11-10.md', status: 'voided-by-this-json', note: '以 docRegistry 当次读数为准（L-45）' },
      { claim: '「约 700 个 .mjs（628 文件 / 5081 测试）」分母混用', source: 'docs/post-h9-optimization-blueprint-2026-11-10.md', status: 'voided-by-this-json', note: '628=分片清单、700=物理文件数，见 tests.denominatorNote（L-84）' },
      { claim: 'K-07「audit:compact 压回 50KB」', source: 'docs/post-h9-2026-11-10-final-report.md', status: 'recorded-as-partial', note: 'L-77：如未压回阈内，K-07 终态如实标注未完成（不抬阈值不改历史）' },
    ],
  };
}

function main(argv) {
  const outIdx = argv.indexOf('--out');
  const out = outIdx >= 0 && argv[outIdx + 1] ? path.resolve(argv[outIdx + 1]) : OUT;
  const next = collectReadings();
  let existing = null;
  try { existing = JSON.parse(fs.readFileSync(out, 'utf8')); } catch { /* 首次生成或不可解析 → 重写 */ }
  const { write, readings } = decideReadingsWrite({ existing, next });
  const label = out === OUT ? path.relative(ROOT, out) : out;
  if (write) {
    fs.mkdirSync(path.dirname(out), { recursive: true });
    fs.writeFileSync(out, JSON.stringify(readings, null, 2) + '\n');
    console.log(`[post-k7-readings] 单源 JSON 已生成 ${label}`);
  } else {
    console.log(`[post-k7-readings] 读数未变，不改写 ${label}（generatedAt ${existing.generatedAt}）`);
  }
  console.log(`  impact-map ${readings.impactMap.rules} 规则 / ${readings.impactMap.unmappedTests} 未映射；registry ${readings.docRegistry.documentCount}/${readings.docRegistry.managedMarkdown}；tests node=${readings.tests.nodePhysicalTestFiles} fe=${readings.tests.frontendTestFiles}；evidence ${readings.evidenceMetadataGate.fileCount} 份/${readings.evidenceMetadataGate.negativeTests} 负测；用户资产 ${readings.userAssets.protectedPaths} 项`);
}

// 副作用守卫：仅直接执行时跑主流程；被测试 import 时只暴露纯函数。
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main(process.argv.slice(2));
