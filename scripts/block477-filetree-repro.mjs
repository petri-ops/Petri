#!/usr/bin/env node
/**
 * BLOCK-477 / C-47 — 文件树连翻页「惰性 / 回弹」源码锚定 + 分页时序状态机 + 三态结论。
 *
 * 与 BLOCK-358 的差别：358 只回放 349 的两段独立观察（200→400 / 200→200）并列静态候选点，
 * 明确「未复现、未归因」。本模块对**真实源码语义**做确定性建模：
 *   - loadMoreRoot 以 rootMore.done 续拉并 append（useRightFileTreeData.ts）
 *   - 本地项目 2s 轮询 refreshFiles()（:268-270）
 *   - refreshFiles 以 fetchDirPage('', 0) 覆盖整树并把 rootMore.done 重置回第一页（:180-185）
 * 三处构成「加载第 2 页后 ≤2s 内被拉回第一页」的确定性因果链，可复算、可负测。
 *
 * 诚实边界：状态机是源码语义抽象，不冒充 GUI 真值；GUI 复现证据由 block477-filetree-live.cjs
 * 在 9223 离屏实例（若环境允许）产出。本模块 triState 依据两类证据给出，并声明 evidenceLevel。
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SOURCE_FILE = 'frontend/src/pages/project-workspace/useRightFileTreeData.ts'; // W2C-2 拆分后锚点归位

/** 从源码机械提取因果模式；任一缺失即判缺失（fail-closed）。 */
export function scanSourceAnchors(root) {
  const file = path.join(root, SOURCE_FILE);
  let src = '';
  try { src = fs.readFileSync(file, 'utf8'); } catch { src = ''; }
  const compact = src.replace(/\s+/g, ' ');
  const loadMoreAppend = /setTree\(\s*\(prev\)\s*=>\s*\[\.\.\.prev,\s*\.\.\.page\.entries\]\)/.test(compact)
    && /fetchDirPage\('',\s*rootMore\.done\)/.test(compact);
  const refreshResetsToOffsetZero = /const\s+rootPage\s*=\s*await\s+fetchDirPage\('',\s*0\)/.test(compact)
    && /setTree\(rootPage\.entries\)/.test(compact)
    && /setRootMore\(rootPage\.truncated/.test(compact);
  // W3-REM（2026-12-07）重锚——C-47 方向 A 已在产品落地（轮询改 reconcileActiveFile 签名对账，
  // 不再全量重建树）：本包从「钉 bug 形态」演进为「钉修复后形态」。
  //   pollEvery2s = 2000ms 轮询在场且走对账路径（修复后契约）；
  //   pollCallsRefreshFiles = bug 因果链（轮询调 refreshFiles 全量重拉）在场检测，修复后必须为 false。
  const pollEvery2s = /setInterval\(\s*\(\)\s*=>\s*\{[^}]*reconcileActiveFile\(\)[^}]*\},\s*2000\s*\)/.test(compact);
  const pollCallsRefreshFiles = /setInterval\(\s*\(\)\s*=>\s*\{[^}]*refreshFiles\(\)[^}]*\},\s*2000\s*\)/.test(compact);
  return {
    loadMoreAppend,
    refreshResetsToOffsetZero,
    pollEvery2s,
    pollCallsRefreshFiles,
    allPresent: loadMoreAppend && refreshResetsToOffsetZero && pollEvery2s && !pollCallsRefreshFiles,
    source: SOURCE_FILE,
  };
}

/**
 * 分页时序状态机。默认 pollResets=true 复刻当前源码；传 false 模拟"轮询不重置"的修复版做负测。
 * 返回首击 / 轮询后行数与游标，以及是否观测到回弹与惰性。
 */
export function simulatePaging({
  total = 520,
  pageSize = 200,
  clicks = 2,
  pollAfterEachClickMs = 2000,
  pollResets = true,
} = {}) {
  // 起始：首次加载第 1 页（B0/B1：200 行 + 「加载更多（剩余 320）」）
  let rows = Math.min(pageSize, total);
  let cursorDone = rows;
  const firstPage = { rows, cursorDone };
  const truncated = () => cursorDone < total;

  // 首击「加载更多」（B2）：从 cursorDone 续拉一页 → 200→400
  if (truncated()) {
    const added = Math.min(pageSize, total - cursorDone);
    rows += added;
    cursorDone += added;
  }
  const afterFirstClick = { rows, cursorDone };

  // 2s 轮询 refreshFiles()：当前源码以 offset=0 覆盖整树，游标回第一页 → 400→200
  const afterPoll = pollResets
    ? { rows: Math.min(pageSize, total), cursorDone: Math.min(pageSize, total) }
    : { rows, cursorDone };

  // 回弹 = 已增长后出现行数回落；惰性 = 回弹后再次点击只回到第一页量级（B3 的 200→200 grew=false）
  const reboundObserved = afterPoll.rows < afterFirstClick.rows;
  const inertObserved = reboundObserved && afterPoll.rows <= firstPage.rows;

  return {
    input: { total, pageSize, clicks, pollAfterEachClickMs, pollResets },
    initialPage: firstPage,
    afterFirstClick,
    afterPoll,
    reboundObserved,
    inertObserved,
    rootCauseChain: pollResets
      ? 'loadMoreRoot append → 2s poll refreshFiles → fetchDirPage(\'\',0) 覆盖 setTree + 重置 rootMore.done'
      : 'pollResets=false：轮询不重置，因果链断开',
  };
}

/** 三态结论。bug 因果链在场（轮询调 refreshFiles）且状态机复现回弹 → reproduced_and_attributed。 */
export function buildConclusion(root) {
  const anchors = scanSourceAnchors(root);
  const replay = simulatePaging();
  // W3-REM（2026-12-07）：复现判据收紧为「bug 因果链在当前源码在场」——C-47 方向 A 修复落地后
  // （轮询走 reconcileActiveFile 对账），当前源码不再含该链，历史归因证据以
  // acceptance/block477-filetree-attribution/ 归档为准；本包如实转 observed_not_reproduced，
  // 不冒充「仍可复现」，也不代写 fixApplied=true（归因包纪律）。
  const bugChainPresent = anchors.pollCallsRefreshFiles === true;
  const reproduced = bugChainPresent && replay.reboundObserved && replay.inertObserved;
  const triState = reproduced ? 'reproduced_and_attributed' : 'observed_not_reproduced';
  return {
    package: 'BLOCK-477',
    source: SOURCE_FILE,
    triState,
    statement: reproduced
      ? '源码三处因果模式在场，状态机确定性复现「加载第 2 页后 2s 轮询拉回第一页」→ B3 惰性/回弹根因可归因。'
      : bugChainPresent
        ? '源码锚点未全部在场或状态机未复现回弹，保持 observed_not_reproduced，不硬归因。'
        : '当前源码已无「2s 轮询调 refreshFiles 全量重拉」因果链（C-47 方向 A 签名对账修复在场）；'
          + '历史归因证据见 acceptance/block477-filetree-attribution/，本包对当前源码如实判 observed_not_reproduced。',
    sourceAnchors: anchors,
    replay,
    rootCauseAttributed: reproduced,
    fixApplied: false,
    ticketStatus: 'kept-open',
    ticketStatusNote: 'C-47 归因成立仅立修复票，不销票；修复实施属独立票，需用户显式发令。'
      + '修复（方向 A）已在产品落地，销票动作仍归票主，本包不代写。',
    evidenceLevel: 'source-anchored deterministic state machine（GUI 实机证据见 acceptance/block477-filetree-attribution/ 若在场）',
    nextStep: reproduced
      ? '立 C-47 修复票（轮询不重置已加载分页 / 或只增量对账），用户发令后实施；GUI 实机腿佐证。'
      : bugChainPresent
        ? '保持 kept-open，补 GUI 实机腿再判，不猜测性修复。'
        : '保持 kept-open（销票归票主）；如需回归盯防，另立「轮询不得调 refreshFiles 全量重拉」契约面。',
    honestBoundary: '状态机为源码语义抽象，非 GUI 真值；triState 不表述为「已修复」（fixApplied 恒 false，修复事实以产品代码与票务为准）。',
  };
}

const isMain = process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url));
if (isMain) {
  const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
  const c = buildConclusion(root);
  console.log(`[block477] triState=${c.triState} rootCause=${c.rootCauseAttributed} fix=${c.fixApplied}`);
  console.log(`[block477] anchors=${JSON.stringify(c.sourceAnchors)}`);
  console.log(`[block477] replay rebound=${c.replay.reboundObserved} inert=${c.replay.inertObserved}`);
}
