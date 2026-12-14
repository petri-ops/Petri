#!/usr/bin/env node
/**
 * UPG-P0-02 — 六件套回写自动化：从当前仓库真值生成「单一 ledger 摘要」（纯只读计算 + 落盘一份 JSON）。
 *
 * 取代人工在多份台账间反复搬运机械字段：head / branch / date / 指令体量 / docs-touch 占比 / 证据清单，
 * 并给出 roadmap / handoff / AUDIT-LOG 三份 canonical 的机械字段回写块（writeback）。
 * 只产出机械字段，不替代人（或 Agent）对语义结论的回写。
 *
 * 用法：
 *   node scripts/ledger-write.mjs                       # 写 acceptance/upgrade-2026-12-14/ledger-summary.json
 *   node scripts/ledger-write.mjs --out <path>          # 写到指定路径（测试用）
 *   node scripts/ledger-write.mjs --check               # 校验落盘摘要与现读一致（收口门禁用）
 *   node scripts/ledger-write.mjs --markdown            # 额外把回写块打印到 stdout
 *
 * 口径：字符数=JS string.length；范围=AGENTS.md + .agents/skills/**\/*.md（与 scripts/project-health-metrics.mjs 一致）。
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(HERE, '..');
const DEFAULT_OUT = 'acceptance/upgrade-2026-12-14/ledger-summary.json';
const EVIDENCE_DIR = 'acceptance/upgrade-2026-12-14';
const TARGET_DOCS_TOUCH = 0.3;

function arg(name, fallback = null) {
  const i = process.argv.indexOf(name);
  if (i === -1) return fallback;
  const next = process.argv[i + 1];
  return next && !next.startsWith('--') ? next : true;
}

function git(args) {
  return execFileSync('git', args, { cwd: ROOT, encoding: 'utf8' });
}

function walkMd(dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const abs = path.join(dir, entry.name);
    if (entry.isDirectory()) walkMd(abs, out);
    else if (entry.name.endsWith('.md')) out.push(abs);
  }
  return out;
}

function measureInstructions() {
  const files = [path.join(ROOT, 'AGENTS.md'), ...walkMd(path.join(ROOT, '.agents/skills'))];
  let chars = 0;
  let lines = 0;
  let redLineWordCount = 0;
  for (const abs of files) {
    const text = fs.readFileSync(abs, 'utf8');
    chars += text.length;
    for (let i = 0; i < text.length; i += 1) if (text.charCodeAt(i) === 10) lines += 1;
    redLineWordCount += (text.match(/必须|不得|禁止|红线/g) || []).length;
  }
  return { files: files.length, lines, chars, redLineWordCount };
}

function measureDocsTouch(date) {
  const since = new Date(Date.parse(`${date}T00:00:00Z`) - 30 * 86400000).toISOString().slice(0, 10);
  const log = git(['log', `--since=${since} 00:00:00`, '--format=__COMMIT__%H', '--name-only']);
  let totalCommits = 0;
  let docsTouchCommits = 0;
  let touchesDocs = false;
  const flush = () => {
    if (totalCommits > 0 && touchesDocs) docsTouchCommits += 1;
  };
  for (const rawLine of log.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (line.startsWith('__COMMIT__')) {
      if (totalCommits > 0) flush();
      totalCommits += 1;
      touchesDocs = false;
    } else if (line.startsWith('docs/')) {
      touchesDocs = true;
    }
  }
  if (totalCommits > 0) flush();
  return {
    windowDays: 30,
    since,
    totalCommits,
    docsTouchCommits,
    ratio: totalCommits > 0 ? Number((docsTouchCommits / totalCommits).toFixed(4)) : null,
    target: TARGET_DOCS_TOUCH,
  };
}

function listEvidence(excludeAbs) {
  const dir = path.join(ROOT, EVIDENCE_DIR);
  if (!fs.existsSync(dir)) return [];
  return fs
    .readdirSync(dir, { withFileTypes: true })
    .filter((e) => e.isFile())
    .map((e) => `${EVIDENCE_DIR}/${e.name}`)
    .filter((rel) => path.join(ROOT, rel) !== excludeAbs)
    .sort();
}

export function buildLedgerSummary({ outAbs }) {
  const date = String(arg('--date', process.env.LEDGER_DATE || new Date().toISOString().slice(0, 10)));
  const head = git(['rev-parse', '--short', 'HEAD']).trim();
  const branch = git(['rev-parse', '--abbrev-ref', 'HEAD']).trim();
  const instructions = measureInstructions();
  const docsTouch = measureDocsTouch(date);
  return {
    schemaVersion: 1,
    kind: 'upg-p0-02-ledger-summary',
    date,
    head,
    branch,
    instructions,
    docsTouch,
    evidence: listEvidence(outAbs),
    writeback: {
      roadmap: {
        canonical: 'docs/next-steps-roadmap.md',
        field: '最新「最后更新」行',
        value: `${date} · ${head} · 指令体量 ${instructions.chars} 字符 / ${instructions.files} 文件 / 红线词 ${instructions.redLineWordCount} · docs-touch ${docsTouch.ratio === null ? 'n/a' : `${(docsTouch.ratio * 100).toFixed(1)}%`}`,
      },
      handoff: {
        canonical: 'docs/project-workspace-handoff.md',
        field: '恢复要点 · 当前 head',
        value: `${branch}@${head} · 证据 ${EVIDENCE_DIR}/ledger-summary.json`,
      },
      auditLog: {
        canonical: 'docs/AUDIT-LOG.md',
        field: '「最后更新」链首行 + 处理记录',
        value: `${date} · UPG-P0-02 收口摘要以 ${EVIDENCE_DIR}/ledger-summary.json 为准（head ${head}）`,
      },
    },
  };
}

function main() {
  const outRel = String(arg('--out', DEFAULT_OUT));
  const outAbs = path.resolve(ROOT, outRel);
  const summary = buildLedgerSummary({ outAbs });
  const json = `${JSON.stringify(summary, null, 2)}\n`;

  if (process.argv.includes('--check')) {
    if (!fs.existsSync(outAbs)) {
      console.error(`ledger:write --check FAIL：缺 ${outRel}（先跑 npm run ledger:write）`);
      process.exit(1);
    }
    const onDisk = fs.readFileSync(outAbs, 'utf8');
    if (onDisk !== json) {
      console.error(`ledger:write --check FAIL：${outRel} 与现读不一致（机械字段过期，重跑 npm run ledger:write）`);
      process.exit(1);
    }
    console.log(`ledger:write --check PASS（${outRel} 与现读一致）`);
    return;
  }

  fs.mkdirSync(path.dirname(outAbs), { recursive: true });
  fs.writeFileSync(outAbs, json, 'utf8');
  console.log(`ledger:write → ${outRel}（head ${summary.head} · chars ${summary.instructions.chars} · docsTouch ${summary.docsTouch.ratio}）`);
  if (process.argv.includes('--markdown')) {
    for (const [key, block] of Object.entries(summary.writeback)) {
      console.log(`- [${key}] ${block.canonical}｜${block.field}：${block.value}`);
    }
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main();
}
