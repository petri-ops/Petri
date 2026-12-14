#!/usr/bin/env node
/**
 * UPG-P0-01 — 项目体量仪表（2026-12-14 基线，可复现，纯只读）。
 *
 * 输出三组基线读数（JSON）：
 *   1) code / tests / giant files（排除 node_modules）
 *   2) docs / acceptance / .git / instructions / UI 台账体量
 *   3) docs-touch 提交占比（近 30 天）、workspace 状态、Golden Path 占位
 *
 * 用法：
 *   node scripts/project-health-metrics.mjs
 *   node scripts/project-health-metrics.mjs --out acceptance/upgrade-2026-12-14/baseline.json
 *   node scripts/project-health-metrics.mjs --date 2026-12-14
 *
 * 口径说明：行数=换行符计数（与 `wc -l` 一致）；字符数=JS string length；
 * 目录体积=`du -sk`（1024 字节块）；UI 台账状态为标题级启发式（首个/加粗 in_progress
 * 仅作基线读数，精确状态以台账正文为准）；Golden Path 计时在 UPG-P0-05 接入。
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(HERE, '..');
const CODE_ROOTS = ['src', 'core/petri-server', 'frontend/src'];
const CODE_EXTS = new Set(['.js', '.ts', '.tsx', '.css']);

function walkFiles(dir, predicate, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name === '.git') continue;
    const abs = path.join(dir, entry.name);
    if (entry.isDirectory()) walkFiles(abs, predicate, out);
    else if (entry.isFile() && predicate(abs)) out.push(abs);
  }
  return out;
}

function countLines(text) {
  let n = 0;
  for (let i = 0; i < text.length; i += 1) if (text.charCodeAt(i) === 10) n += 1;
  return n;
}

function toPosix(rel) {
  return rel.split(path.sep).join('/');
}

function dirSizeBytes(rootDir, rel) {
  const abs = path.join(rootDir, rel);
  if (!fs.existsSync(abs)) return 0;
  try {
    const out = execFileSync('du', ['-sk', abs], { encoding: 'utf8' });
    const kb = Number(String(out).trim().split(/\s+/)[0]);
    return Number.isFinite(kb) ? kb * 1024 : 0;
  } catch {
    let total = 0;
    const stack = [abs];
    while (stack.length) {
      const current = stack.pop();
      let st;
      try { st = fs.lstatSync(current); } catch { continue; }
      if (st.isDirectory()) {
        let entries = [];
        try { entries = fs.readdirSync(current); } catch {}
        for (const e of entries) stack.push(path.join(current, e));
      } else if (st.isFile()) {
        total += st.size;
      }
    }
    return total;
  }
}

function runGit(rootDir, args) {
  return execFileSync('git', args, { cwd: rootDir, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024, stdio: ['ignore', 'pipe', 'ignore'] });
}

function measureCode(rootDir) {
  const files = [];
  const byRoot = [];
  for (const relRoot of CODE_ROOTS) {
    const found = walkFiles(path.join(rootDir, relRoot), (abs) => CODE_EXTS.has(path.extname(abs)));
    let lines = 0;
    for (const abs of found) lines += countLines(fs.readFileSync(abs, 'utf8'));
    byRoot.push({ root: relRoot, files: found.length, lines });
    files.push(...found);
  }
  const perFile = files.map((abs) => ({
    path: toPosix(path.relative(rootDir, abs)),
    lines: countLines(fs.readFileSync(abs, 'utf8')),
  }));
  perFile.sort((a, b) => b.lines - a.lines || a.path.localeCompare(b.path));
  return {
    files: files.length,
    lines: perFile.reduce((sum, f) => sum + f.lines, 0),
    byRoot,
    giantFilesTop10: perFile.slice(0, 10),
    giantFilesOver1500: perFile.filter((f) => f.lines > 1500).length,
  };
}

function measureTests(rootDir) {
  const testFiles = walkFiles(path.join(rootDir, 'test'), (abs) => /\.test\./.test(path.basename(abs)));
  const frontendTests = walkFiles(path.join(rootDir, 'frontend/src'), (abs) => /\.test\./.test(path.basename(abs)));
  return { count: testFiles.length + frontendTests.length, nodeTests: testFiles.length, frontendTests: frontendTests.length };
}

function measureInstructions(rootDir) {
  const files = [];
  const agents = path.join(rootDir, 'AGENTS.md');
  if (fs.existsSync(agents)) files.push(agents);
  files.push(...walkFiles(path.join(rootDir, '.agents/skills'), (abs) => abs.endsWith('.md')));
  let chars = 0;
  let lines = 0;
  let redLineWordCount = 0;
  for (const abs of files) {
    const text = fs.readFileSync(abs, 'utf8');
    chars += text.length;
    lines += countLines(text);
    redLineWordCount += (text.match(/必须|不得|禁止|红线/g) || []).length;
  }
  return { files: files.length, lines, chars, redLineWordCount };
}

function measureDocs(rootDir) {
  const registryPath = path.join(rootDir, 'docs/DOC-REGISTRY.json');
  let registryDocuments = 0;
  let activeCanonical = 0;
  if (fs.existsSync(registryPath)) {
    try {
      const reg = JSON.parse(fs.readFileSync(registryPath, 'utf8'));
      const docs = Array.isArray(reg.documents) ? reg.documents : [];
      registryDocuments = docs.length;
      activeCanonical = docs.filter((d) => d && d.status === 'active' && d.canonical === true).length;
    } catch {}
  }
  let docsTopLevelMdFiles = 0;
  const docsDir = path.join(rootDir, 'docs');
  if (fs.existsSync(docsDir)) {
    docsTopLevelMdFiles = fs.readdirSync(docsDir).filter((name) => name.endsWith('.md')).length;
  }
  return { registryDocuments, activeCanonical, docsTopLevelMdFiles };
}

function measureUiAudit(rootDir) {
  const p = path.join(rootDir, 'docs/ui-productization-audit.md');
  if (!fs.existsSync(p)) return { entries: 0, inProgressBoldHeadings: 0, method: 'heading-bold-token-heuristic' };
  const headings = fs.readFileSync(p, 'utf8').split('\n').filter((line) => line.startsWith('## UI-'));
  return {
    entries: headings.length,
    inProgressBoldHeadings: headings.filter((line) => line.includes('**in_progress')).length,
    method: 'heading-bold-token-heuristic',
  };
}

function measureWorkspace(rootDir, date) {
  const workspace = { head: null, branch: null, untrackedCount: null };
  let docsTouch = null;
  try {
    workspace.head = runGit(rootDir, ['rev-parse', '--short', 'HEAD']).trim();
    workspace.branch = runGit(rootDir, ['rev-parse', '--abbrev-ref', 'HEAD']).trim();
    const statusOut = runGit(rootDir, ['status', '--porcelain']);
    workspace.untrackedCount = statusOut.split(/\r?\n/).filter((line) => line.startsWith('?? ')).length;
  } catch {
    return { workspace, docsTouch };
  }
  try {
    const since = new Date(Date.parse(`${date}T00:00:00Z`) - 30 * 86400000).toISOString().slice(0, 10);
    const log = runGit(rootDir, ['log', `--since=${since} 00:00:00`, '--format=__COMMIT__%H', '--name-only']);
    let totalCommits = 0;
    let docsTouchCommits = 0;
    let currentTouchesDocs = false;
    const flush = () => {
      if (totalCommits > 0 && currentTouchesDocs) docsTouchCommits += 1;
    };
    for (const rawLine of log.split(/\r?\n/)) {
      const line = rawLine.trim();
      if (line.startsWith('__COMMIT__')) {
        if (totalCommits > 0) flush();
        totalCommits += 1;
        currentTouchesDocs = false;
      } else if (line.startsWith('docs/')) {
        currentTouchesDocs = true;
      }
    }
    if (totalCommits > 0) flush();
    docsTouch = {
      windowDays: 30,
      since,
      totalCommits,
      docsTouchCommits,
      ratio: totalCommits > 0 ? Number((docsTouchCommits / totalCommits).toFixed(4)) : null,
    };
  } catch {
    docsTouch = null;
  }
  return { workspace, docsTouch };
}

export function measureProjectHealth(rootDir = REPO_ROOT, options = {}) {
  const date = options.date || new Date().toISOString().slice(0, 10);
  const { workspace, docsTouch } = measureWorkspace(rootDir, date);
  return {
    schemaVersion: 1,
    kind: 'upg-p0-01-project-health-metrics',
    date,
    code: measureCode(rootDir),
    tests: measureTests(rootDir),
    sizes: {
      docsBytes: dirSizeBytes(rootDir, 'docs'),
      acceptanceBytes: dirSizeBytes(rootDir, 'acceptance'),
      gitBytes: dirSizeBytes(rootDir, '.git'),
      coreBytes: dirSizeBytes(rootDir, 'core'),
      frontendSrcBytes: dirSizeBytes(rootDir, 'frontend/src'),
      srcBytes: dirSizeBytes(rootDir, 'src'),
      testBytes: dirSizeBytes(rootDir, 'test'),
    },
    instructions: measureInstructions(rootDir),
    docs: measureDocs(rootDir),
    uiAudit: measureUiAudit(rootDir),
    docsTouch,
    workspace,
    goldenPath: {
      status: 'unmeasured',
      measuredBy: 'UPG-P0-05',
      note: 'TTFR 计时在 UPG-P0-05 定义并实测',
    },
  };
}

function parseArgs(argv) {
  let out = null;
  let date = null;
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv.at(i);
    if (arg === '--out') out = argv.at(i + 1) ?? null;
    else if (arg === '--date') date = argv.at(i + 1) ?? null;
  }
  return { out, date };
}

function main() {
  const args = parseArgs(process.argv.slice(2));
  const metrics = measureProjectHealth(REPO_ROOT, args.date ? { date: args.date } : {});
  const text = `${JSON.stringify(metrics, null, 2)}\n`;
  if (args.out) {
    const abs = path.resolve(process.cwd(), args.out);
    fs.mkdirSync(path.dirname(abs), { recursive: true });
    fs.writeFileSync(abs, text);
    console.log(`[project-health-metrics] wrote ${args.out}`);
  } else {
    process.stdout.write(text);
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main();
}
