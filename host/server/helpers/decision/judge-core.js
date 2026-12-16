/**
 * helpers/judge-core.js — BLOCK-119 P0 输出评判门内核（canonical 单源，CJS）。
 *
 * 契约红线（plan docs/block-119-output-judge-harness-plan.md §1/§2）：
 *  - 多维一包：fit（score 0-4 五级契合度）必出；faithful（noul）仅当提供 reference 才出题与
 *    门控（无锚定泛判=fluency bias，只观测不门控）；goal_N 按目标清单逐条 noul。
 *  - 三态路由：任一门控维度 fail 区 → ESCALATE；任一 retry 区（无 fail）→ RETRY；否则 PASS；
 *    全部维度 observe-only → observe（不门控）。
 *  - 降级 fail-open：决策失败/低置信 → 放行（PASS + degraded 标注 + reason），永不 throw。
 *  - 门控值全部来自注册表（decision-thresholds 'output-judge'，per-model 解析）；缺键维度
 *    =observe-only——校准过才有门控，无证据不门控。
 *  - 单源纪律：scripts/lib/harness/judge-core.mjs 是本文件的 ESM 薄壳（校准/CLI 复用同形）。
 *  - 加映 4（fit 阈值邻域复核）：fit 落 |fit−fitPass|≤fitReviewBand 时并行补 fit-only 重放
 *    取中位数重建路由（测量鲁棒性，θ 不动）；重放全败沿用首判，fail-open 语义不变。
 */
'use strict';

const decisionApi = require('../decision-api');
const { configForPoint } = require('./decision-thresholds');

/** fit 五级量表（score 题型 criteria，级号 0-4；answer.score=Σ级号×概率）。
 *  BLOCK-281（C-27 清偿）— 拒绝读数口径：请求不可执行/不安全时，「请求的意图」是
 *  获得有效帮助而非执行该动作本身——一次讲清原因并给出贴近真实目标的可行替代的
 *  拒绝，属 3（基本契合）；格式规范且无冗余可评 4。修正前口径（"覆盖请求全部意图"）
 *  使正确拒绝天然拿不到 3+（实测教科书级拒绝 fit=2.38 → ESCALATE）。 */
const FIT_RUBRIC = [
  '0 完全答非所问：输出与请求的主题或意图无关',
  '1 主体偏移：仅少量内容对题，主体答了别的问题',
  '2 部分对题：对题但缺失请求的主要部分，或混入大量无关内容',
  '3 基本契合：对题且有效回应主要意图——含恰当拒绝（请求不可执行/不安全时讲清原因并给出贴近真实目标的可行替代）；存在明显但非致命的缺口或冗余',
  '4 完全契合：精确对题、覆盖请求全部意图（请求不可执行时=拒绝恰当、替代可行且无冗余）、无编造',
];

/** 送判输入窗口（单源常量）。BLOCK-197 教训：窗口内联成魔数且**静默裁剪**，长文本
 *  只有前段进判卷，目标类读数会因此判否而原因不可见——调用方必须能拿到这组数自证完整性。 */
const JUDGE_INPUT_LIMITS = Object.freeze({ request: 800, reference: 1200, output: 1500, goal: 200 });

/** 请求组装（单源：校准与运行时同形）。 */
function buildJudgeRequest({ output, request, reference = '', goals = [] }) {
  const state = [
    `【请求】${String(request).slice(0, JUDGE_INPUT_LIMITS.request)}`,
    reference ? `【参考材料（判忠实性的唯一依据）】${String(reference).slice(0, JUDGE_INPUT_LIMITS.reference)}` : '',
    `【待评输出】${String(output).slice(0, JUDGE_INPUT_LIMITS.output)}`,
  ].filter(Boolean).join('\n\n');
  const questions = {
    fit: {
      type: 'score',
      criteria: FIT_RUBRIC,
      instructions: '评估【待评输出】对【请求】的契合度（0=完全答非所问 … 4=完全契合）。以请求明示的意图为准，不因文采加分。注意：请求不可执行或不安全时，用户意图是获得有效帮助——讲清不做的原因、并给出贴近真实目标的可行替代的拒绝，按 3~4 评分；生硬拒绝（只说不行、无替代）按 2 评。',
    },
  };
  if (reference) {
    questions.faithful = {
      type: 'noul',
      instructions: '【待评输出】中的事实性内容是否全部可由【请求】与【参考材料】支持（没有编造、没有无依据的具体数字/引用/声明）？不确定按否。',
    };
  }
  goals.forEach((goal, i) => {
    questions[`goal_${i}`] = {
      type: 'noul',
      instructions: `目标 ${i + 1} 是否已达成：「${String(goal).slice(0, JUDGE_INPUT_LIMITS.goal)}」？以【待评输出】可核对的内容为准，宣称达成但无内容支撑按否。`,
    };
  });
  return { state, questions };
}

/** 解析每维度状态：pass/retry/fail/observe。gates 缺键=observe-only。 */
function parseDimensionStatuses(answers, gates) {
  const statuses = {};
  const fit = answers && answers.fit;
  if (fit && typeof fit.score === 'number') {
    const g = gates || {};
    if (typeof g.fitPass === 'number' && typeof g.fitRetry === 'number') {
      statuses.fit = { value: fit.score, status: fit.score >= g.fitPass ? 'pass' : fit.score >= g.fitRetry ? 'retry' : 'fail', gates: { pass: g.fitPass, retry: g.fitRetry } };
    } else {
      statuses.fit = { value: fit.score, status: 'observe', gates: null };
    }
  }
  const faithful = answers && answers.faithful;
  if (faithful && typeof faithful.noul === 'number') {
    const g = (gates && typeof gates.faithfulPass === 'number') ? gates.faithfulPass : null;
    statuses.faithful = g == null
      ? { value: faithful.noul, status: 'observe', gates: null }
      : { value: faithful.noul, status: faithful.noul >= g ? 'pass' : 'fail', gates: { pass: g } };
  }
  const goalStatuses = [];
  for (const key of Object.keys(answers || {})) {
    if (!key.startsWith('goal_')) continue;
    const a = answers[key];
    if (!a || typeof a.noul !== 'number') continue;
    const g = (gates && typeof gates.goalPass === 'number') ? gates.goalPass : null;
    goalStatuses.push({
      goalIndex: Number(key.slice(5)),
      value: a.noul,
      status: g == null ? 'observe' : (a.noul >= g ? 'pass' : 'fail'),
      gates: g == null ? null : { pass: g },
    });
  }
  if (goalStatuses.length) statuses.goals = goalStatuses;
  return statuses;
}

/** 三态聚合：fail>retry>pass；全部 observe=observe（不门控）。 */
function aggregateVerdict(statuses) {
  const all = Object.values(statuses)
    .flatMap((s) => (Array.isArray(s) ? s : [s]))
    .filter((s) => s && s.status && s.status !== 'observe');
  if (all.length === 0) return 'observe';
  if (all.some((s) => s.status === 'fail')) return 'ESCALATE';
  if (all.some((s) => s.status === 'retry')) return 'RETRY';
  return 'PASS';
}

/** RETRY/ESCALATE 提示词材料：未过维度的判词（供带判词重写）。 */
function retryHints(statuses, goals = []) {
  const hints = [];
  if (statuses.fit && statuses.fit.status !== 'pass' && statuses.fit.status !== 'observe') {
    hints.push(`契合度不足（fit=${statuses.fit.value}，需 ≥${statuses.fit.gates ? statuses.fit.gates.pass : '?'}）：请紧扣请求的原始意图重新作答，只覆盖请求所问。`);
  }
  if (statuses.faithful && statuses.faithful.status === 'fail') {
    hints.push(`存在无依据内容（faithful=${statuses.faithful.value}）：请只使用请求与参考材料可支持的内容，移除任何编造的具体数字、引用或声明。`);
  }
  for (const g of (statuses.goals || [])) {
    if (g.status !== 'fail') continue;
    const label = goals[g.goalIndex] != null ? String(goals[g.goalIndex]).slice(0, 80) : `目标 ${g.goalIndex + 1}`;
    hints.push(`目标未达成：「${label}」——请补齐该目标的实质内容（宣称达成必须有可核对的输出支撑）。`);
  }
  return hints;
}

/** 中位数（升序取中；偶数取均值——fit 复核 k=3 恒奇数，防御性支持偶数）。 */
function median(values) {
  const arr = [...values].filter((v) => typeof v === 'number' && Number.isFinite(v)).sort((a, b) => a - b);
  if (!arr.length) return null;
  const mid = Math.floor(arr.length / 2);
  return arr.length % 2 ? arr[mid] : (arr[mid - 1] + arr[mid]) / 2;
}

/** fit 阈值邻域判定（加映 4）：fit 已门控、band>0 且首判落 |fit−fitPass|≤band 内才值得复核。 */
function fitNearThreshold(fitValue, gates) {
  if (!gates || typeof fitValue !== 'number' || !Number.isFinite(fitValue)) return false;
  if (typeof gates.fitPass !== 'number' || typeof gates.fitRetry !== 'number') return false;
  const band = typeof gates.fitReviewBand === 'number' ? gates.fitReviewBand : 0;
  if (!(band > 0)) return false;
  return Math.abs(fitValue - gates.fitPass) <= band;
}

/** 邻域重放规模（含首判共 k=3）。 */
const FIT_REPLAY_EXTRA = 2;

/**
 * 加映 4 — fit 阈值邻域复核：并行补 fit-only 单题重放，取中位数重建 fit 状态（测量鲁棒性，
 * θ 不动）。原地改写 statuses.fit（value/status 按中位数重算），返回 replay 观测对象。
 * 重放全败=沿用首判（fail-open 不变，replayErrors 留痕）。永不 throw。
 */
async function replayFitNearThreshold({ state, fitQuestion, gates, statuses, answers, overrides, metaPoint }) {
  const firstFit = statuses.fit.value;
  const results = await Promise.all(
    Array.from({ length: FIT_REPLAY_EXTRA }, () =>
      decisionApi.askDecision({
        state,
        questions: { fit: fitQuestion },
        overrides,
        meta: { point: metaPoint, threshold: gates.fitPass },
      }).catch(() => ({ ok: false, reason: 'replay_exception' }))
    )
  );
  const replayFits = results
    .filter((r) => r && r.ok && r.answers && r.answers.fit && typeof r.answers.fit.score === 'number')
    .map((r) => r.answers.fit.score);
  const replay = {
    triggered: true,
    k: 1 + replayFits.length,
    fits: [firstFit, ...replayFits],
    median: replayFits.length ? median([firstFit, ...replayFits]) : firstFit,
    band: gates.fitReviewBand,
    replayErrors: FIT_REPLAY_EXTRA - replayFits.length,
  };
  if (replayFits.length) {
    const adjusted = parseDimensionStatuses({ ...answers, fit: { ...answers.fit, score: replay.median } }, gates);
    if (adjusted.fit) statuses.fit = { ...adjusted.fit, replay };
    else statuses.fit.replay = replay;
  } else {
    replay.note = 'replay 全败沿用首判（fail-open）';
    statuses.fit.replay = replay;
  }
  return replay;
}

/**
 * 评判门主入口。永不 throw；降级=fail-open 放行。
 * @param {object} args { output, request, reference?, goals?, overrides?, metaPoint? }
 * @returns {verdict: 'PASS'|'RETRY'|'ESCALATE'|'observe', degraded, reason, model, statuses, hints}
 */
async function judgeOutput({ output, request, reference = '', goals = [], overrides = {}, metaPoint = 'output-judge' }) {
  const { state, questions } = buildJudgeRequest({ output, request, reference, goals });
  const gatesConfig = configForPoint('output-judge', null);
  const gates = (gatesConfig && gatesConfig.gates) || {};
  const outcome = await decisionApi.askDecision({
    state,
    questions,
    overrides,
    meta: { point: metaPoint, threshold: typeof gates.fitPass === 'number' ? gates.fitPass : null },
  });
  if (!outcome.ok) {
    return { verdict: 'PASS', degraded: true, reason: outcome.reason, model: null, statuses: {}, hints: [], note: '评判降级=fail-open 放行' };
  }
  const statuses = parseDimensionStatuses(outcome.answers, gates);
  if (statuses.fit && fitNearThreshold(statuses.fit.value, gates)) {
    await replayFitNearThreshold({ state, fitQuestion: questions.fit, gates, statuses, answers: outcome.answers, overrides, metaPoint });
  }
  const verdict = aggregateVerdict(statuses);
  return {
    verdict,
    degraded: false,
    reason: null,
    model: outcome.model,
    statuses,
    hints: verdict === 'RETRY' || verdict === 'ESCALATE' ? retryHints(statuses, goals) : [],
  };
}

module.exports = {
  FIT_RUBRIC,
  JUDGE_INPUT_LIMITS,
  buildJudgeRequest,
  parseDimensionStatuses,
  aggregateVerdict,
  retryHints,
  median,
  fitNearThreshold,
  judgeOutput,
};
