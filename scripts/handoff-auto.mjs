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

/** 解析 AUDIT-LOG 最近完成/落档行（兼容 4+ 格 ✅/📌 行与「最近处理记录」3 格 🏁/✅/📌 行）。 */
export function parseCompletedRows(auditLogText, limit = 8) {
  const rows = [];
  for (const line of String(auditLogText || '').split(/\r?\n/)) {
    if (!line.startsWith('|')) continue;
    const cells = line.split('|').map((c) => c.trim());
    if (cells.length >= 7 && (cells[1] === '✅' || cells[1] === '📌') && /^\d{4}-\d{2}-\d{2}$/.test(cells[2])) {
      const date = cells[2];
      const title = clip(cells[3], 180);
      const id = cells[cells.length - 2].split('/')[0].trim();
      rows.push({ date, id, title });
    } else if (cells.length >= 5 && /^(?:🏁|✅|📌)\s+/.test(cells[1]) && /^\d{4}-\d{2}-\d{2}$/.test(cells[cells.length - 3])) {
      const date = cells[cells.length - 3];
      const body = cells.slice(1, -3).join(' | ').replace(/^(?:🏁|✅|📌)\s+/, '');
      const title = clip(body, 180);
      const id = cells[cells.length - 2].split('/')[0].trim();
      rows.push({ date, id, title });
    } else {
      continue;
    }
    if (rows.length >= limit) break;
  }
  return rows;
}

const OPEN_TERMINAL_RE = /~~|已执行|已清偿|已收口|已归位|已完成|已处置|已裁决|已关闭|不再复提|已交付|已退役|已销号|已落|维持不清理|维持登记|维持观察|维持候选池|维持\s*deferred|先不做|暂不做|暂不立项|不立项|不做|不批|出籍|等.{0,8}(?:证书|硬件|条件|场景)|requalification|pending_user_ruling|\bcompleted\b|\bverified\b|\bruled\b|\bclosed\b|\bdeferred\b|\bsuperseded\b/i;

/** 从计划/交接文档提取未完成项：未完成/剩余/下一步 段的列表/表格行 + 任意未勾选 checkbox。 */
export function extractOpenItems(mdText, limit = 12) {
  const lines = String(mdText || '').split(/\r?\n/);
  const out = [];
  const push = (text) => {
    const t = stripMd(text);
    if (!t || t.length < 4) return;
    if (OPEN_TERMINAL_RE.test(t)) return;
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
  L.push('> 本文件由 `scripts/handoff-auto.mjs` 在每次 `npm run closeout` 末尾自动生成（勿手改），仅保留最新工作交接状态。');
  L.push(`> 生成时间：${generatedAt} · HEAD：\`${head}\` · 分支：\`${branch}\` · 工作树：${dirtyCount > 0 ? `有 ${dirtyCount} 个未提交改动（closeout 后提交）` : 'clean'}`);
  L.push('');
  L.push('## 最近提交');
  if (!commits.length) L.push('- （无提交）');
  else for (const c of commits) L.push(`- ${c}`);
  L.push('');
  if (completed && completed.length) {
    L.push('## 最近完成（来自 AUDIT-LOG）');
    for (const r of completed) L.push(`- **${r.date} · ${r.id}** — ${r.title}`);
    L.push('');
  }
  const withItems = (activePlans || []).filter((p) => p.items && p.items.length);
  if (withItems.length) {
    L.push('## 活跃未完成项');
    for (const p of withItems) {
      const rel = p.path.replace(/^docs\//, './');
      L.push(`### [${p.id}](${rel})`);
      for (const it of p.items) L.push(`- ${it}`);
      L.push('');
    }
  }
  return L.join('\n');
}

function git(args) {
  try { return execFileSync('git', args, { cwd: ROOT, encoding: 'utf8' }).trim(); } catch { return ''; }
}

function build(nowDate) {
  const audit = fs.existsSync(path.join(ROOT, 'docs/AUDIT-LOG.md')) ? fs.readFileSync(path.join(ROOT, 'docs/AUDIT-LOG.md'), 'utf8') : '';
  const reg = JSON.parse(fs.readFileSync(path.join(ROOT, 'docs/DOC-REGISTRY.json'), 'utf8'));
  // 2026-12-25 纯净原则：仅抓取真实在制 work-package 的未完成项，
  // 不再从历史 living-plan / 候选池表反复捞出已裁决或已关闭旧账。
  const active = (reg.documents || []).filter((d) => d.status === 'active'
    && d.kind === 'work-package'
    && d.path !== 'docs/handoff-current.md' && d.path !== 'docs/project-workspace-handoff.md');
  const activePlans = [];
  for (const d of active) {
    let text = '';
    try { text = fs.readFileSync(path.join(ROOT, d.path), 'utf8'); } catch { continue; }
    const items = extractOpenItems(text, 6);
    if (items.length) activePlans.push({ id: d.id, path: d.path, items });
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
    commits: git(['log', '-6', '--oneline']).split('\n').filter(Boolean),
    completed: parseCompletedRows(audit, 5),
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
