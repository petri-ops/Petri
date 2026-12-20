#!/usr/bin/env node
/**
 * .agents/skills/petri-dev-infra/scripts/workspace-state.mjs — `npm run state`：Agent 会话状态一键恢复（BLOCK-71）
 *
 * canonical 家在 petri-dev-infra skill 内；位置无关：向上查找 package.json 定位仓库根。
 * AUDIT-LOG / DOC-REGISTRY 路径为格物仓库约定，目标仓库缺失时对应区块诚实降级。
 *
 * 把治理纪律规定的冷启动阅读顺序（AUDIT-LOG → Git 证据 → canonical registry）
 * 的机械部分压成一条命令，输出单一报告：
 *   1. 分支 / 同步状态 / 最近提交
 *   2. 工作区变更（已知 WIP 列出；临时命名残留单独标 ⚠）
 *   3. AUDIT-LOG 头部摘要 + 「当前待处理项」中未解决（🔴/🟢）条目
 *   4. DOC-REGISTRY 中 status=active 的工作包（canonical 机器真相）
 *
 * 只读：不读 docs/archive/（治理纪律），不改任何文件。
 * 状态类事实以 canonical 文档为准，本脚本只是把这些事实聚合呈现，不是第二真相源。
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = (() => {
  let dir = path.dirname(fileURLToPath(import.meta.url));
  for (let i = 0; i < 10; i++) {
    if (fs.existsSync(path.join(dir, 'package.json'))) return dir;
    dir = path.dirname(dir);
  }
  console.error('[state] 找不到仓库根（向上无 package.json）');
  process.exit(2);
})();

function runGit(args) {
  try {
    return execFileSync('git', args, { cwd: ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });
  } catch {
    return '';
  }
}

const TEMP_RE = /(?:-tmp\.[a-z0-9]+|\.tmp|\.bak|\.orig|\.rej|~)$/i;

function section(title) {
  console.log(`\n── ${title} ${'─'.repeat(Math.max(3, 58 - title.length * 2))}`);
}

function gitState() {
  section('Git');
  const branchLine = runGit(['--no-optional-locks', 'status', '--short', '--branch']).split('\n')[0] || '(unknown)';
  console.log(branchLine);
  const log = runGit(['log', '--oneline', '-5']).trim();
  if (log) console.log(log.split('\n').map((l) => `  ${l}`).join('\n'));

  // L0-5（蓝图 L-86）：--no-optional-locks 读态 + diff 兜底——实测案例（2026-11-10）：
  // 普通 `git status` 因 index stat 缓存陈旧漏报真实 M（project-workspace.module.css
  // 11+/9−），`git diff --name-only HEAD` 却能检出；漏报会让恢复者误判「树干净」后跑
  // 聚合门/提交/取证，比红门本身更危险。两路并集 + 不一致时显式标注。
  const statusRows = runGit(['--no-optional-locks', 'status', '--porcelain']).split('\n').filter(Boolean);
  const statusFiles = new Set(statusRows.map((r) => r.slice(3).trim()));
  const diffHead = runGit(['--no-optional-locks', 'diff', '--name-only', 'HEAD']).split('\n').map((s) => s.trim()).filter(Boolean);
  const ghostFiles = diffHead.filter((f) => !statusFiles.has(f));
  const rows = [...statusRows];
  for (const f of ghostFiles) rows.push(` M ${f}   ⚠ stat 缓存陈旧（仅 diff 检出）`);
  if (ghostFiles.length) {
    console.log(`⚠ stat 缓存可能陈旧：${ghostFiles.length} 个文件被 git diff --name-only HEAD 检出而 status 未列出（已并入下方清单）`);
  }
  const modified = rows.filter((r) => r.startsWith(' M') || r.startsWith('M ') || r.startsWith('MM'));
  const untracked = rows.filter((r) => r.startsWith('??')).map((r) => r.slice(3));
  if (modified.length) {
    console.log(`已修改（跟踪文件）${modified.length} 项:`);
    for (const r of modified.slice(0, 20)) console.log(`  ${r}`);
    if (modified.length > 20) console.log(`  …另外 ${modified.length - 20} 项`);
  }
  if (untracked.length) {
    const susp = untracked.filter((f) => TEMP_RE.test(path.basename(f)));
    console.log(`untracked ${untracked.length} 项${susp.length ? `（其中 ${susp.length} 项命中临时命名，疑似残留 ⚠）` : ''}:`);
    for (const f of untracked.slice(0, 20)) console.log(`  ?? ${f}${susp.includes(f) ? '   ⚠ 疑似残留' : ''}`);
    if (untracked.length > 20) console.log(`  …另外 ${untracked.length - 20} 项`);
  }
  if (!modified.length && !untracked.length) console.log('工作区干净（无跟踪修改、无 untracked）');
}

function auditLogState() {
  section('AUDIT-LOG（活跃广播）');
  const file = path.join(ROOT, 'docs', 'AUDIT-LOG.md');
  let text = '';
  try {
    text = fs.readFileSync(file, 'utf8');
  } catch {
    console.log('（docs/AUDIT-LOG.md 读取失败）');
    return;
  }
  const summary = text.split('\n').find((l) => l.startsWith('最后更新：'));
  if (summary) console.log(`${summary.slice(0, 600)}${summary.length > 600 ? ' …' : ''}`);

  const lines = text.split('\n');
  const unresolved = collectUnresolved(lines);
  if (!unresolved.length) {
    console.log('当前待处理项：无未解决（🔴/🟢）条目');
    return;
  }
  console.log(`未解决条目 ${unresolved.length} 条（🔴 阻塞须先处理；🟢 评估合并）:`);
  for (const u of unresolved.slice(0, 10)) {
    console.log(`  ${u.marker} [${u.date}] ${u.title.slice(0, 110)}`);
  }
  if (unresolved.length > 10) console.log(`  …另外 ${unresolved.length - 10} 条`);
}

/**
 * 「当前待处理项」未解决条目（纯函数）。
 * FORMAT-RHYTHM-REMEDIATION-2026-12-19 S-06：表格行只看状态格——旧逻辑整行找 🔴/🟢，
 * 正文里的「无 🔴」被当成阻塞项（2026-12-18 落档行实抓）。非表格行（总结句等）沿用旧规则。
 */
export function collectUnresolved(lines) {
  const headingIdx = lines.findIndex((l) => /^#{1,6}\s.*当前待处理项/.test(l));
  if (headingIdx === -1) return [];
  const unresolved = [];
  for (const line of lines.slice(headingIdx + 1)) {
    if (line.startsWith('## ')) break;
    if (line.trimStart().startsWith('>')) continue; // 区段纪律等 blockquote 说明行不是条目
    let marker = null;
    if (/^\|/.test(line)) {
      const statusCell = line.split('|')[1] || '';
      if (statusCell.includes('🔴')) marker = '🔴';
      else if (statusCell.includes('🟢')) marker = '🟢';
    } else if (!line.includes('✅') && !line.includes('无 🔴 阻塞项') && /(🔴|🟢)/.test(line)) {
      marker = line.includes('🔴') ? '🔴' : '🟢';
    }
    if (!marker) continue;
    const dateMatch = line.match(/\d{4}-\d{2}-\d{2}/);
    const title = (line.match(/\*\*(.+?)\*\*/) || [])[1] || line.slice(0, 80);
    unresolved.push({ marker, date: dateMatch ? dateMatch[0] : '????-??-??', title });
  }
  return unresolved;
}

function registryState() {
  section('Active 工作包（DOC-REGISTRY canonical 真相 · 两层语义）');
  const file = path.join(ROOT, 'docs', 'DOC-REGISTRY.json');
  let reg;
  try {
    reg = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    console.log('（docs/DOC-REGISTRY.json 解析失败）');
    return;
  }
  const docs = Array.isArray(reg.documents) ? reg.documents : [];
  const active = docs.filter((d) => d.status === 'active');
  // BLOCK-359（W0 canonical 对账）：active 槽位唯一语义拆两档——
  //   work-package = 串行工作包（单包串行纪律的占槽者，🔴）；
  //   living-plan  = 常驻能力纲/基础层（如 G0-LF 永久计划、BLOCK-322 能力纲），
  //                  保持可见（BLOCK-326 🟡 抓真教训：不可静默漏出）但不占串行槽位（🔵）。
  const activeWps = active.filter((d) => d.kind === 'work-package');
  const standingPlans = active.filter((d) => d.kind === 'living-plan');
  const activeOthers = active.filter((d) => d.kind !== 'work-package' && d.kind !== 'living-plan');
  const planned = docs.filter((d) => d.status === 'planned');
  // POST-S7 H0/B-01：两层语义显式标注。恢复者常见误判是「registry 说没占槽 ⇒ 可以随便开新包」，
  // 或反之把 living-plan 当成占槽者而误以为串行被占。两层含义不同，任何一层都不得静默。
  console.log('  层 1 串行槽位（kind=work-package + status=active）：' +
    (activeWps.length ? activeWps.map((d) => d.id).join(', ') : '空——新开串行包需用户裁决'));
  console.log('  层 2 常驻计划（kind=living-plan + status=active，不占串行槽位）：' +
    (standingPlans.length ? standingPlans.map((d) => d.id).join(', ') : '无'));
  // BLOCK-326 不变量：存在 active living-plan 时不得报「无 active 工作包」（常驻计划不得被静默漏出）。
  if (!activeWps.length && !standingPlans.length) console.log('当前无 active 工作包（启动需用户裁决）。');
  else if (!activeWps.length) console.log('串行槽位空闲（新包启动需用户裁决）；常驻/能力纲计划在册，见下方 🔵 行。');
  for (const d of activeWps) {
    console.log(`🔴active  ${d.id}  →  ${d.path}${d.truthDomain ? `  [truthDomain: ${d.truthDomain}]` : ''}`);
  }
  for (const d of standingPlans) {
    console.log(`🔵standing ${d.id}  →  ${d.path}  [常驻·不占单包串行槽位]`);
  }
  if (activeOthers.length) {
    console.log(`其他 active canonical 文档: ${activeOthers.map((d) => d.id).join(', ')}`);
  }
  // 同一 truthDomain 出现两个 active 的「当前工作」canonical 文档 = 「两个当前状态真相」；必须当场可见。
  // 只比 work-package / living-plan 两档：历史长尾（BLOCK-10 系列阶段档等 kind 未分类条目）共享
  // truthDomain 属已知存量，不在本行制造噪声；它们的对账归 canonical 对账批次。
  const domainCount = new Map();
  for (const d of [...activeWps, ...standingPlans]) {
    if (!d.truthDomain) continue;
    domainCount.set(d.truthDomain, [...(domainCount.get(d.truthDomain) || []), d.id]);
  }
  const dupDomains = [...domainCount].filter(([, ids]) => ids.length > 1);
  if (dupDomains.length) {
    console.log(`⚠ truthDomain 冲突 ${dupDomains.length} 组（应只有一个 active canonical）: ${dupDomains.map(([t, ids]) => `${t}←${ids.join('/')}`).join(', ')}`);
  }
  console.log('  注：AUDIT-LOG 的 🔵 行是「阶段广播」，与本区块不是同一层——恢复者须两处都读，不得二选一。');
  if (planned.length) {
    console.log(`排队候选（planned）${planned.length} 项: ${planned.map((d) => d.id).join(', ')}`);
  }
}

function main() {
  console.log('== Petri 工作区状态 ==');
  gitState();
  auditLogState();
  registryState();
  section('后台任务（dev-task-runner）');
  try {
    const runsDir = process.env.PETRI_TASK_RUNS_DIR || path.join(ROOT, '.petri-dev-user-data', 'task-runs');
    const rows = fs.readdirSync(runsDir)
      .filter((name) => name.endsWith('.status.json'))
      .map((name) => {
        try { return JSON.parse(fs.readFileSync(path.join(runsDir, name), 'utf8')); } catch { return null; }
      })
      .filter(Boolean)
      .sort((a, b) => String(b.startedAt).localeCompare(String(a.startedAt)));
    const open = rows.filter((row) => row.state !== 'ended' || row.exitCode !== 0);
    // L0-8（蓝图 L-82）：区分「当前 running」与「历史残响」——state==="running" 但
    // startedAt 超 24h 的记录是陈旧状态文件（非活进程），单独分档不得混入运行数。
    const STALE_MS = 24 * 60 * 60 * 1000;
    const now = Date.now();
    const isStale = (row) => row.state !== 'ended' && (() => { const t = Date.parse(row.startedAt || ''); return Number.isFinite(t) && now - t > STALE_MS; })();
    const active = open.filter((row) => !isStale(row));
    const stale = open.filter(isStale);
    if (rows.length === 0) {
      console.log('无任务记录。');
    } else {
      const parts = [];
      if (active.length) parts.push(`运行/失败 ${active.length} 条`);
      if (stale.length) parts.push(`历史残响 ${stale.length} 条（running 但 startedAt 超 24h，非活进程——按 L-82 归档或 acknowledgedAt 后消亡）`);
      console.log(`${parts.join('；') || '全部已收口'}（共 ${rows.length} 条）——用 npm run task:wait -- --latest 或 --id <id> 收口`);
      for (const row of active.slice(0, 8)) {
        const detail = row.state === 'ended'
          ? `exit=${row.exitCode}${row.signal ? ` signal=${row.signal}` : ''}`
          : `running pid=${row.pid}`;
        console.log(`  ${row.label}  ${row.id}  ${detail}  ${row.logPath || ''}`);
      }
      for (const row of stale.slice(0, 4)) {
        console.log(`  [stale] ${row.label}  ${row.id}  startedAt=${row.startedAt}（非活进程）`);
      }
    }
  } catch {
    console.log('无任务记录。');
  }

  section('下一步提示');
  console.log('治理顺序：🔴/🟢 未决项先处理 → 核对 active 包与手头任务一致 → 开工。');
  console.log('常用：npm run closeout（收口门禁）· npm run hygiene:check（卫生检查）· npm run test:changed:list（影响范围预览）');
}

// 副作用守卫：仅直接执行时跑主流程；被测试 import 时只暴露纯函数（不打印、不扫描）。
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
