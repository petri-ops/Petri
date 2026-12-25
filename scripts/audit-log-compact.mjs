#!/usr/bin/env node
'use strict';
/**
 * audit-log-compact.mjs — AUDIT-LOG 自稳（BLOCK-170 · 用户裁决
 * 「需要有个更稳定且优秀的设计 靠手动来优化 AUDIT-LOG 是不合理的」；
 * v1 基座=BLOCK-105 增量 · 用户裁决「AUDIT-LOG 的规范和精简应该是自动化的过程，仅保留必要的内容」）
 *
 * v2 全量自稳（v1 只管「最近处理记录」表；铁律=**搬移不改写**——台账原文只能被整行
 * 搬进归档，永不被工具截断或改写；超长行的收敛责任在写入方，由 docs:check 建议级提示）：
 *   保留（活跃台）：
 *     - 头部（含入口直链行，永不剪切）+ 「最后更新」链最近 CHAIN_KEEP 条
 *     - 「当前待处理项」未决行全量（🔴/🟡/🟢 是活跃广播）；终态行按日分诊归档
 *     - 「最近处理记录」表最新 ROWS_KEEP 条（表结构行与段内说明原样保留）
 *     - 「广播规则」全量
 *   剪切（归档台，原文追加）：
 *     - 链淘汰行 → archive/checkpoints/audit-log-through-<被剪行最新日期>.md
 *     - 表淘汰行 → archive/checkpoints/audit-log-compact-<运行日>.md（v1 约定延续）
 *   待处理项分诊：W4-01（2026-12-07）✅/🏁 完成行超 AUDIT_LOG_PENDING_KEEP_DAYS 天归档；
 *   FORMAT-RHYTHM-REMEDIATION-2026-12-19 S-06 扩到非 ✅ 终态行——🔵/🚀 等行若自述完成，或其
 *   引用格内的 plan/prompt 文档在 DOC-REGISTRY 已是 completed/superseded/archived，同样整行
 *   搬移归档；引用了未登记文档的行只列入 pendingAdvisory 提示，不动。
 *   `--dry-run` 只预演不写文件：有淘汰行则退出码 1（供契约断言「台账已自稳」）。
 *   幂等：无淘汰行输出「already compact」且不改文件。
 *   接线：npm run closeout 首步自动执行；docs:check 对 >50KB 出建议级提示、
 *   >120KB（单读工具安全阈）硬红（AUDIT_LOG_OVERSIZE）。
 * 归档后必须跑 `npm run docs:check`（registry entrypoint 直链不得随旧记录进归档）。
 *
 * 用法：node scripts/audit-log-compact.mjs   （npm run audit:compact）
 */
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

export const CHAIN_KEEP = Number(process.env.AUDIT_LOG_CHAIN_KEEP ?? 8);
export const ROWS_KEEP = Number(process.env.AUDIT_LOG_ROWS_KEEP ?? 10);

const SCRIPT_PATH = fileURLToPath(import.meta.url);
const ROOT = path.resolve(path.dirname(SCRIPT_PATH), '..');
const LEDGER = path.join(ROOT, 'docs', 'AUDIT-LOG.md');
const ARCHIVE_DIR = path.join(ROOT, 'docs', 'archive', 'checkpoints');

const PENDING_HEAD = '## 当前待处理项';
const RECORDS_HEAD = '## 最近处理记录';
const RULES_HEAD = '## 广播规则';
const CHAIN_ENTRY = /^(?:此前 )?最后更新：/;
const PENDING_DATA_ROW = /^\|\s*[^|]+\|\s*\d{4}-\d{2}-\d{2}\s/;
const PENDING_DONE_ROW = /^\| (?:✅|🏁) \|/;
const PENDING_UNRESOLVED_ROW = /^\| *(?:🔴|🟢|🟡)/;
const PENDING_SELF_DONE = /已完成|已收口|COMPLETED|RECONCILED|LANDED/;
const TERMINAL_DOC_STATUS = new Set(['completed', 'superseded', 'archived']);
const DOC_REF = /docs\/[^\s|；;）)`]+\.md/g;
const PLAN_OR_PROMPT_REF = /(?:plan|prompt)=`?(docs\/[^\s|；;）)`]+\.md)`?/g;

/** 从一条台账行提取 YYYY-MM-DD 日期（无则 null）。 */
function entryDate(line) {
  const match = line.match(/\d{4}-\d{2}-\d{2}/);
  return match ? match[0] : null;
}

/**
 * 纯函数核心：给定台账行数组，返回保留/剪切划分。不触碰文件系统，便于契约直测。
 * 结构不变量（fail-closed）：三段标题必须存在且按 链→待处理项→记录表→规则 排列。
 */
export function compactLedgerLines(lines, { chainKeep = CHAIN_KEEP, rowsKeep = ROWS_KEEP, pendingKeepDays = null, today = null, registryStatus = null } = {}) {
  const idxPending = lines.findIndex((l) => l.trim() === PENDING_HEAD);
  const idxRecords = lines.findIndex((l) => l.trim() === RECORDS_HEAD);
  const idxRules = lines.findIndex((l) => l.trim() === RULES_HEAD);
  if (idxPending < 0 || idxRecords < 0 || idxRules < 0) {
    throw new Error('未找到「当前待处理项」/「最近处理记录」/「广播规则」段——文件结构变更，人工核查。');
  }
  if (!(idxPending < idxRecords && idxRecords < idxRules)) {
    throw new Error('段序异常（应为 链→当前待处理项→最近处理记录→广播规则）——人工核查。');
  }

  // 「最后更新」链：文件按最新在前，保留前 chainKeep 条，其余淘汰。
  // 头部引用行（> 开头，含入口直链）与空行不是链条目，永不剪切。
  const chainCutIdx = new Set();
  let chainSeen = 0;
  for (let i = 0; i < idxPending; i += 1) {
    if (CHAIN_ENTRY.test(lines[i])) {
      chainSeen += 1;
      if (chainSeen > chainKeep) chainCutIdx.add(i);
    }
  }

  // 处理记录表：数据行按表序（新→旧）只留前 rowsKeep 条；窗口外即使是
  // 其包唯一行也淘汰（包状态真相在 roadmap/plan/registry，台账只承载「最近处理记录」）。
  // L0-8（蓝图 L-77 / K-07 残留）：旧逻辑只数 ✅ 行，历史 🔵 启动登记行在表内永久堆积
  //（实测 45+ 行 / ~55KB），台账长期压不回保留阈——改为数据行统一入窗。
  // W4-01（2026-12-07）：旧正则只认 ✅/🔵/🟡/🔴/🟢 五种符号，表内实际用了 🚀/🏁/⚖️/🧹/
  // 📦/🗃/🖼/🖌/🎨/🔧/📋/🧱 等 20+ 种——所有非表头/非分隔符行都是数据行，统一入窗
  // （用日期字段形态识别，不依赖符号枚举——符号可自由新增，日期格式是表格结构约定）。
  const rowsCutIdx = new Set();
  let rowSeen = 0;
  for (let i = idxRecords + 1; i < idxRules; i += 1) {
    // W3-REM（2026-12-07）：状态格可为多词（「✅ 收口」「🚀 W3-REM」），\S+ 单词形态漏检
    // → 窗口淘汰恒 0。按 W4-01 设计原意（日期字段形态识别，不依赖符号枚举）改为：
    // 第二格以 YYYY-MM-DD 开头的行即数据行（表头「日期」与分隔行「---」天然不命中）。
    const isDataRow = /^\|\s*[^|]+\|\s*\d{4}-\d{2}-\d{2}\s/.test(lines[i]);
    if (isDataRow) {
      rowSeen += 1;
      if (rowSeen > rowsKeep) rowsCutIdx.add(i);
    }
  }

  // 「当前待处理项」✅ 行分诊（治理归位包 2026-11-21）：BLOCK-170 全量保留语义针对活跃广播
  // （🔴/🟡/🟢/📋 等）；✅/COMPLETED 完成行不是活跃广播，堆积致台账压不回阈值。演进：开启
  // pendingKeepDays 时，日期早于 keepDays 天的 ✅ 行整行剪切归档（搬移不改写）；🔴/🟡/🟢/📋
  // 未决行与无日期行保守保留（fail-closed），新鲜完成行保留。默认 null=关闭。
  // W4-01（2026-12-07）：①完成符号从 ✅ 扩为 ✅/🏁（同义完成态，W3 收口行用 🏁）；
  // ②pendingKeepDays 缺省从 null 改 7（旧 ✅/🏁 行 7 天后自动归档——未决行永不剪），
  // 消除「41 行已完成清不掉」的堆积（审查角度 9 实测）。 AUDIT_LOG_PENDING_KEEP 环境变量可覆写。
  const pendingCutIdx = new Set();
  const pendingAdvisory = [];
  const pendingKeep = pendingKeepDays ?? Number(process.env.AUDIT_LOG_PENDING_KEEP ?? 7);
  if (Number.isFinite(Number(pendingKeep)) && pendingKeep >= 0) {
    const nowMs = Date.parse(`${today || new Date().toISOString().slice(0, 10)}T00:00:00Z`);
    const cutoffMs = nowMs - Number(pendingKeep) * 86_400_000;
    for (let i = idxPending + 1; i < idxRecords; i += 1) {
 // eslint-disable-next-line security/detect-object-injection -- 键来自 DRIFT_KEYS 封闭词表/本地常量 Map，可信读数面；R2 清偿批清退票依 BLOCK-493 先例行级豁免
      if (!PENDING_DONE_ROW.test(lines[i])) continue; // 只分诊完成行（✅/🏁），未决行（🚀/🟡/🔴 等）永不剪
 // eslint-disable-next-line security/detect-object-injection -- 键来自 DRIFT_KEYS 封闭词表/本地常量 Map，可信读数面；R2 清偿批清退票依 BLOCK-493 先例行级豁免
      const d = entryDate(lines[i]);
      if (!d) continue; // 无日期保守保留
      if (Date.parse(`${d}T00:00:00Z`) < cutoffMs) pendingCutIdx.add(i);
    }

    // 非 ✅ 终态行分诊（FORMAT-RHYTHM-REMEDIATION-2026-12-19 S-06）：W4-01 只管 ✅/🏁 行，
    // 🔵 启动登记等行在其包收口后无收缩机制（实测 41 行 🔵 引用的 plan 在注册表已 completed）。
    //   T2 自述完成：行文含「已完成 / 已收口 / COMPLETED / RECONCILED / LANDED」；
    //   T3 台账终态：引用格（第 4 格）内的全部 docs/*.md 在 DOC-REGISTRY 为终态。
    // 未决行（🔴/🟢/🟡）永不剪；引用了未登记文档且未命中的行只进 pendingAdvisory（提示，不动）。
    for (const [i, line] of lines.entries()) {
      if (i <= idxPending || i >= idxRecords) continue;
      if (!PENDING_DATA_ROW.test(line) || PENDING_UNRESOLVED_ROW.test(line) || pendingCutIdx.has(i)) continue;
      const cols = line.split('|');
      const refCell = cols.length >= 6 ? cols[cols.length - 3] : (cols[4] || '');
      const refCellDocs = [...refCell.matchAll(DOC_REF)].map((m) => m[0]);
      const refs = refCellDocs.length > 0
        ? refCellDocs
        : [...line.matchAll(PLAN_OR_PROMPT_REF)].map((m) => m[1]);
      const statuses = refs.map((p) => (registryStatus instanceof Map ? registryStatus.get(p) : undefined));
      const refTerminal = refs.length > 0 && statuses.every((s) => TERMINAL_DOC_STATUS.has(s));
      if (!PENDING_SELF_DONE.test(line) && !refTerminal) {
        if (registryStatus instanceof Map && statuses.some((s) => s === undefined)) {
          pendingAdvisory.push({ line, title: (line.match(/\*\*(.+?)\*\*/) || [])[1] || line.slice(0, 60), reason: '引用的 plan/prompt 文档未在 DOC-REGISTRY 登记' });
        }
        continue;
      }
      const d = entryDate(line);
      if (d && Date.parse(`${d}T00:00:00Z`) < cutoffMs) pendingCutIdx.add(i);
    }
  }

  const rawOutLines = lines.filter((_, i) => !chainCutIdx.has(i) && !rowsCutIdx.has(i) && !pendingCutIdx.has(i));
  // 折叠连续空行（>=2 行连续空行压为 1 行，保留全部非空行与段间单空行）。
  const outLines = [];
  let prevBlank = false;
  let blankCollapsed = 0;
  for (const line of rawOutLines) {
    const isBlank = line.trim() === '';
    if (isBlank && prevBlank) {
      blankCollapsed += 1;
      continue;
    }
    outLines.push(line);
    prevBlank = isBlank;
  }
 // eslint-disable-next-line security/detect-object-injection -- 键来自 DRIFT_KEYS 封闭词表/本地常量 Map，可信读数面；R2 清偿批清退票依 BLOCK-493 先例行级豁免
  const chainCutLines = [...chainCutIdx].map((i) => lines[i]);
 // eslint-disable-next-line security/detect-object-injection -- 键来自 DRIFT_KEYS 封闭词表/本地常量 Map，可信读数面；R2 清偿批清退票依 BLOCK-493 先例行级豁免
  const rowsCutLines = [...rowsCutIdx].map((i) => lines[i]);
 // eslint-disable-next-line security/detect-object-injection -- 键来自 DRIFT_KEYS 封闭词表/本地常量 Map，可信读数面；R2 清偿批清退票依 BLOCK-493 先例行级豁免
  const pendingCutLines = [...pendingCutIdx].map((i) => lines[i]);
  const dates = chainCutLines.map(entryDate).filter(Boolean).sort();
  return { outLines, chainCutLines, rowsCutLines, pendingCutLines, pendingAdvisory, throughDate: dates[dates.length - 1] ?? null, blankCollapsed };
}

/**
 * BLOCK-362（NSO-W7a-1）归档目标选择（纯函数）：永不追加进带未提交改动的归档文件。
 * 背景：链淘汰行写 audit-log-through-<最新日期>.md；该文件若带他方未提交改动，追加即覆盖他人
 * 在制（NSO 程序 W0/W2/W4 三次复发，均人工逐字迁回）→ 同类第三次出现，转机械规则：
 *   不存在 → 新建标准名；存在且干净 → 追加标准名（既有行为）；存在且脏或 git 不可读（dirty=null）
 *   → 写 `<stem>.r<UTC 时间戳>.md` 新文件（fail-safe）。
 * @returns {{ path: string, redirected: boolean }}
 */
export function chooseArchiveTarget({ archiveDir, baseName, exists, dirty, nowIso }) {
  const standard = path.join(archiveDir, baseName);
  if (!exists || dirty === false) return { path: standard, redirected: false };
  const stamp = String(nowIso || new Date().toISOString()).replace(/[-:]/g, '').replace(/\.\d+Z$/, 'Z');
  const stem = baseName.replace(/\.md$/, '');
  return { path: path.join(archiveDir, `${stem}.r${stamp}.md`), redirected: true };
}

/** 归档文件是否带未提交改动；git 不可读返回 null（调用方按脏处理）。 */
function archiveFileDirty(absPath) {
  try {
    const rel = path.relative(ROOT, absPath);
    const out = execFileSync('git', ['status', '--porcelain', '--', rel], { cwd: ROOT, encoding: 'utf8' });
    return out.trim().length > 0;
  } catch {
    return null;
  }
}

function resolveArchiveTarget(baseName) {
  const standard = path.join(ARCHIVE_DIR, baseName);
  const exists = fs.existsSync(standard);
  return chooseArchiveTarget({
    archiveDir: ARCHIVE_DIR,
    baseName,
    exists,
    dirty: exists ? archiveFileDirty(standard) : false,
    nowIso: new Date().toISOString(),
  });
}

function main() {
  const lines = fs.readFileSync(LEDGER, 'utf8').split('\n');
  const pendingKeepDays = Number(process.env.AUDIT_LOG_PENDING_KEEP_DAYS ?? 1);
  const registryStatus = new Map(
    JSON.parse(fs.readFileSync(path.join(ROOT, 'docs', 'DOC-REGISTRY.json'), 'utf8')).documents.map((d) => [d.path, d.status])
  );
  const result = compactLedgerLines(lines, { pendingKeepDays, today: new Date().toISOString().slice(0, 10), registryStatus });

  if (process.argv.includes('--dry-run')) {
    const total = result.chainCutLines.length + result.rowsCutLines.length + result.pendingCutLines.length + result.blankCollapsed;
    console.log(
      `[audit-compact] dry-run：链淘汰 ${result.chainCutLines.length} 行 + 记录表淘汰 ${result.rowsCutLines.length} 行 + 待处理项分诊 ${result.pendingCutLines.length} 行 + 折叠空行 ${result.blankCollapsed} 行` +
        `（台账 ${fs.statSync(LEDGER).size} 字节）；登记滞后提示 ${result.pendingAdvisory.length} 条`
    );
    for (const a of result.pendingAdvisory.slice(0, 20)) console.log(`  - ${a.title}：${a.reason}`);
    process.exitCode = total > 0 ? 1 : 0;
    return;
  }
  if (result.chainCutLines.length === 0 && result.rowsCutLines.length === 0 && result.pendingCutLines.length === 0 && result.blankCollapsed === 0) {
    console.log('[audit-compact] already compact——无淘汰行，文件未改动。');
    return;
  }

  fs.mkdirSync(ARCHIVE_DIR, { recursive: true });
  const stamp = new Date().toISOString().slice(0, 10);

  if (result.chainCutLines.length > 0) {
    const throughDate = result.throughDate ?? stamp;
    const throughTarget = resolveArchiveTarget(`audit-log-through-${throughDate}.md`);
    const throughPath = throughTarget.path;
    if (throughTarget.redirected) {
      console.log(`[audit-compact] 标准归档 audit-log-through-${throughDate}.md 带未提交改动（或 git 不可读）→ 改写 ${path.basename(throughPath)}（不触碰他方在制）`);
    }
    const note = fs.existsSync(throughPath)
      ? `\n<!-- audit-log-compact.mjs 追加 @ ${new Date().toISOString()} -->\n`
      : [
          `# 审计广播台历史归档 · through ${throughDate}`,
          '',
          `> 来源声明：本档由 scripts/audit-log-compact.mjs 自动剪切生成（BLOCK-170 自稳设计；`,
          `> 活跃台只留「最后更新」链最近 ${CHAIN_KEEP} 条，本档=被淘汰链行原文追加，搬移不改写）。`,
          `> 状态与完成语义以 canonical 文档（roadmap/plan/DOC-REGISTRY）为准，本档仅作广播历史追溯。`,
          '',
          '',
        ].join('\n');
    fs.appendFileSync(throughPath, `${note}${result.chainCutLines.join('\n')}\n`, 'utf8');
  }

  if (result.rowsCutLines.length > 0) {
    const compactTarget = resolveArchiveTarget(`audit-log-compact-${stamp}.md`);
    const compactPath = compactTarget.path;
    if (compactTarget.redirected) {
      console.log(`[audit-compact] 标准归档 audit-log-compact-${stamp}.md 带未提交改动（或 git 不可读）→ 改写 ${path.basename(compactPath)}`);
    }
    const note = fs.existsSync(compactPath)
      ? `\n<!-- audit-log-compact.mjs 追加 @ ${new Date().toISOString()} -->\n`
      : [
          `# AUDIT-LOG 自动精简归档 · ${stamp}（audit-log-compact.mjs）`,
          '',
          `> 来源声明：本档由 scripts/audit-log-compact.mjs 自动剪切生成（用户裁决「AUDIT-LOG 的规范和精简`,
          `> 应该是自动化的过程，仅保留必要的内容」）。内容=「最近处理记录」表窗口外淘汰行原文（搬移不改写）。`,
          `> canonical 状态以 roadmap/plan/DOC-REGISTRY 为准，本档仅作广播历史追溯。`,
          '',
          '',
        ].join('\n');
    fs.appendFileSync(compactPath, `${note}${result.rowsCutLines.join('\n')}\n`, 'utf8');
  }

  if (result.pendingCutLines.length > 0) {
    const pendingTarget = resolveArchiveTarget(`audit-log-compact-${stamp}.md`);
    const pendingPath = pendingTarget.path;
    if (pendingTarget.redirected) {
      console.log(`[audit-compact] 标准归档 audit-log-compact-${stamp}.md 带未提交改动（或 git 不可读）→ 改写 ${path.basename(pendingPath)}`);
    }
    const note = fs.existsSync(pendingPath)
      ? `\n<!-- audit-log-compact.mjs 追加 @ ${new Date().toISOString()} -->\n`
      : [
          `# AUDIT-LOG 自动精简归档 · ${stamp}（audit-log-compact.mjs）`,
          '',
          `> 来源声明：本档由 scripts/audit-log-compact.mjs 自动剪切生成。内容=「当前待处理项」过期`,
          `> 终态行原文整行搬移，搬移不改写（✅/🏁 完成行超 AUDIT_LOG_PENDING_KEEP_DAYS 天；以及自述完成、`,
          `> 或引用的 plan/prompt 文档在 DOC-REGISTRY 已终态的非未决行）；未决行（🔴/🟢/🟡）与无日期行保守保留。`,
          `> canonical 状态以 roadmap/plan/DOC-REGISTRY 为准。`,
          '',
          '',
        ].join('\n');
    fs.appendFileSync(pendingPath, `${note}${result.pendingCutLines.join('\n')}\n`, 'utf8');
  }

  fs.writeFileSync(LEDGER, `${result.outLines.join('\n')}`, 'utf8');
  console.log(
    `[audit-compact] 链淘汰 ${result.chainCutLines.length} 行 + 记录表淘汰 ${result.rowsCutLines.length} 行 + 待处理项终态分诊 ${result.pendingCutLines.length} 行 + 折叠空行 ${result.blankCollapsed} 行 → ${path.relative(ROOT, ARCHIVE_DIR)}/`,
  );
  for (const a of result.pendingAdvisory.slice(0, 20)) console.log(`[audit-compact] 登记滞后提示：${a.title}——${a.reason}`);
  console.log(`[audit-compact] 活跃台现在 ${fs.statSync(LEDGER).size} 字节。请跑 npm run docs:check 验证直链完整性。`);
}

if (path.resolve(process.argv[1] ?? '') === SCRIPT_PATH) {
  main();
}
