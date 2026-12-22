#!/usr/bin/env node
/**
 * scripts/handoff-auto.mjs — 收口自动交接（HANDOFF-AUTO-2026-12-22）。
 *
 * 挂在 `npm run closeout` 末尾（无需人工提示）：每次收口通过后自动重写
 * `docs/handoff-current.md`（稳定路径，机器生成，勿手改）：
 *   - 最近完成（来自 AUDIT-LOG 的 ✅/📌 行）
 *   - 活跃计划与未完成项（来自 DOC-REGISTRY active 计划文档：未完成段/未勾选 checkbox）
 *   - 最近提交 / HEAD / 工作树状态
 * 幂等：内容未变不重写（保留 mtime）。只做机械聚合，不编造语义结论。
 *
 * 用法：node scripts/handoff-auto.mjs [--out <path>] [--dry-run] [--date YYYY-MM-DD]
 */
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const DEFAULT_OUT = path.join(ROOT, 'docs', 'handoff-current.md');

const stripMd = (s) => String(s || '').replace(/\*\*/g, '').replace(/`/g, '').replace(/\s+/g, ' ').trim();
const clip = (s, n) => { const t = stripMd(s); return t.length > n ? `${t.slice(0, n - 1)}…` : t; };

/** 解析 AUDIT-LOG 最近完成/落档行（✅/📌）。 */
export function parseCompletedRows(auditLogText, limit = 8) {
  const rows = [];
  for (const line of String(auditLogText || '').split(/\r?\n/)) {
    if (!line.startsWith('|')) continue;
    const cells = line.split('|').map((c) => c.trim());
    if (cells.length < 7) continue;
    const status = cells[1];
    if (status !== '✅' && status !== '📌') continue;
    const date = cells[2];
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) continue;
    const title = clip(cells[3], 180);
    const idCell = cells[cells.length - 2];
    const id = idCell.split('/')[0].trim();
    rows.push({ date, id, title });
    if (rows.length >= limit) break;
  }
  return rows;
}

/** 从计划/交接文档提取未完成项：未完成/剩余/下一步 段的列表/表格行 + 任意未勾选 checkbox。 */
export function extractOpenItems(mdText, limit = 12) {
  const lines = String(mdText || '').split(/\r?\n/);
  const out = [];
  const push = (text) => {
    const t = stripMd(text);
    if (!t || t.length < 4) return;
    if (/~~|已执行|已清偿|已收口|已归位|已完成|已处置|已裁决|维持不清理|维持登记|维持观察|维持候选池|维持 deferred|先不做|暂不立项|不做（|不批（|\bcompleted\b|\bverified\b|\bruled\b|\bclosed\b|\bdeferred\b/i.test(t)) return;
    if (!out.includes(t)) out.push(t);
  };
  let inOpen = false;
  let openLevel = 0;
  for (const raw of lines) {
    const line = raw.trim();
    const hm = /^(#{1,6})\s+(.*)$/.exec(line);
    if (hm) {
      const level = hm[1].length;
      if (inOpen && level > openLevel) continue;
      const heading = hm[2];
      inOpen = /未完成|剩余|下一步|待办|后续|TODO|Remaining|Next/i.test(heading) && !/已完成|completed/i.test(heading);
      openLevel = inOpen ? level : 0;
      continue;
    }
    if (/^[-*]\s*\[ \]\s+/.test(line)) {
      push(line.replace(/^[-*]\s*\[ \]\s+/, ''));
      continue;
    }
    if (!inOpen) continue;
    if (/^[-*]\s+\[[xX]\]\s+/.test(line)) continue;
    if (/^[-*]\s+/.test(line)) { push(line.replace(/^[-*]\s+/, '')); continue; }
    if (/^\d+[.)]\s+/.test(line)) { push(line.replace(/^\d+[.)]\s+/, '')); continue; }
    if (line.startsWith('|')) {
      if (/^\|[\s:|-]+\|?$/.test(line)) continue;
      const cells = line.split('|').map((c) => c.trim()).filter(Boolean);
      if (!cells.length) continue;
      if (/^(行数|文件|状态|日期|阶段|候选|编号|项)$/.test(cells[0])) continue;
      push(cells.join(' · '));
      continue;
    }
    if (out.length >= limit) break;
  }
  return out.slice(0, limit);
}

export function renderHandoff({ generatedAt, head, branch, dirtyCount, commits, completed, activePlans }) {
  const L = [];
  L.push('# 当前交接（自动生成）');
  L.push('');
  L.push('> 本文件由 `scripts/handoff-auto.mjs` 在每次 `npm run closeout` 末尾自动生成（勿手改）；深度说明见 [`handoff-2026-12-22.md`](./handoff-2026-12-22.md)。');
  L.push(`> 生成时间：${generatedAt} · HEAD：\`${head}\` · 分支：\`${branch}\` · 工作树：${dirtyCount > 0 ? `有 ${dirtyCount} 个未提交改动（closeout 后提交）` : 'clean'}`);
  L.push('');
  L.push('## 最近完成（来自 AUDIT-LOG）');
  if (!completed.length) L.push('- （未解析到完成行）');
  else for (const r of completed) L.push(`- **${r.date} · ${r.id}** — ${r.title}`);
  L.push('');
  L.push('## 活跃计划与未完成项（来自 DOC-REGISTRY active 计划）');
  const withItems = (activePlans || []).filter((p) => p.items && p.items.length);
  const emptyPlans = (activePlans || []).filter((p) => !p.items || !p.items.length);
  for (const p of withItems) {
    const rel = p.path.replace(/^docs\//, './');
    L.push(`### [${p.id}](${rel})`);
    for (const it of p.items) L.push(`- ${it}`);
    L.push('');
  }
  if (emptyPlans.length) {
    L.push(`其他 active 文档（无自动提取项，按需阅读）：${emptyPlans.map((p) => `\`${p.path}\``).join('、')}`);
    L.push('');
  }
  L.push('## 最近提交');
  if (!commits.length) L.push('- （无提交）');
  else for (const c of commits) L.push(`- ${c}`);
  L.push('');
  return L.join('\n');
}

function git(args) {
  try { return execFileSync('git', args, { cwd: ROOT, encoding: 'utf8' }).trim(); } catch { return ''; }
}

function build(nowDate) {
  const audit = fs.existsSync(path.join(ROOT, 'docs/AUDIT-LOG.md')) ? fs.readFileSync(path.join(ROOT, 'docs/AUDIT-LOG.md'), 'utf8') : '';
  const reg = JSON.parse(fs.readFileSync(path.join(ROOT, 'docs/DOC-REGISTRY.json'), 'utf8'));
  const active = (reg.documents || []).filter((d) => d.status === 'active'
    && ['work-package', 'plan', 'roadmap', 'living-plan', 'handoff'].includes(d.kind)
    && d.path !== 'docs/handoff-current.md' && d.path !== 'docs/project-workspace-handoff.md');
  const activePlans = [];
  for (const d of active) {
    let text = '';
    try { text = fs.readFileSync(path.join(ROOT, d.path), 'utf8'); } catch { continue; }
    activePlans.push({ id: d.id, path: d.path, items: extractOpenItems(text, 12) });
  }
  activePlans.sort((a, b) => {
    const ah = /handoff-/.test(a.path) ? 0 : 1, bh = /handoff-/.test(b.path) ? 0 : 1;
    return ah - bh || b.items.length - a.items.length;
  });
  const dirtyCount = git(['status', '--porcelain']).split('\n').filter(Boolean).length;
  return renderHandoff({
    generatedAt: nowDate,
    head: git(['rev-parse', '--short', 'HEAD']) || 'unknown',
    branch: git(['rev-parse', '--abbrev-ref', 'HEAD']) || 'unknown',
    dirtyCount,
    commits: git(['log', '-4', '--oneline']).split('\n').filter(Boolean),
    completed: parseCompletedRows(audit, 8),
    activePlans,
  });
}

const isDirectRun = Boolean(process.argv[1]) && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (isDirectRun) {
  const args = process.argv.slice(2);
  const outIdx = args.indexOf('--out');
  const out = outIdx >= 0 && args[outIdx + 1] ? path.resolve(ROOT, args[outIdx + 1]) : DEFAULT_OUT;
  const dateIdx = args.indexOf('--date');
  const date = dateIdx >= 0 && args[dateIdx + 1] ? args[dateIdx + 1] : new Date().toISOString().slice(0, 10);
  const next = build(date);
  if (args.includes('--dry-run')) {
    process.stdout.write(next);
    process.exit(0);
  }
  const prev = fs.existsSync(out) ? fs.readFileSync(out, 'utf8') : '';
  if (prev === next) {
    console.log('[handoff:auto] 内容未变，不改写 docs/handoff-current.md');
    process.exit(0);
  }
  fs.writeFileSync(out, next);
  console.log(`[handoff:auto] 已更新 ${path.relative(ROOT, out)}（${next.split('\n').length} 行）`);
}
