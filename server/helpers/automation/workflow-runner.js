'use strict';

/**
 * helpers/workflow-runner.js — BLOCK-262（Q4b）工作流执行 runner。
 *
 * 定位：把沙箱脚本（workflow-sandbox.js 装载出的 run 函数）驱动成一次可审计的
 * 多代理运行。**agent() 唯一执行路径 = 注入的 deps.launchSubAgent**（生产侧 =
 * spawn-agent-tools.js 导出的 launchSubAgent），绝不旁路新写 agent 循环（红线）。
 *
 * 依赖全部经 deps 注入（launchSubAgent / waitAgentTerminal / requestCancellation），
 * 本模块加载期零 require db/agent-store —— 测试可全 mock 驱动（block262 测试形态）。
 *
 * 确定性：stepKey 由「phase 路径 + 原语调用序/slot」派生（AsyncLocalStorage 传递
 * parallel slot），同脚本同 args 产生同键序列——resume 前缀复用的身份基础。
 */

const { AsyncLocalStorage } = require('node:async_hooks');
const { hashWorkflowSource, hashWorkflowArgs } = require('./workflow-script');
const { loadWorkflowModule } = require('./workflow-sandbox');
const journal = require('./workflow-journal');

const MAX_PROMPT_CHARS = 16 * 1024;
const MAX_LOG_CHARS = 2 * 1024;
const MAX_PHASE_NAME = 80;

function makeSemaphore(limit) {
  let active = 0;
  const queue = [];
  return {
    async acquire() {
      if (active < limit) {
        active += 1;
        return;
      }
      await new Promise((resolve) => queue.push(resolve));
      active += 1;
    },
    release() {
      active -= 1;
      const next = queue.shift();
      if (next) next();
    },
  };
}

function newRunId() {
  // runId 只作目录名/追溯，不进确定性路径（执行序列只由 scriptHash+argsHash+seed 决定）
  return `wf-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;
}

/**
 * 启动一次工作流运行。
 * @param {object} params
 *   source：脚本源码；args：入参（进 argsHash）；userId；deps：{launchSubAgent,
 *   waitAgentTerminal, requestCancellation}；root：workflows 目录；
 *   resumeFromRunId：可选，前缀复用来源。
 * @returns {{ runId, promise: Promise<{status, returned?, error?, runId}>, cancel: () => Promise<void> }}
 */
function startWorkflowRun({ source, args, userId, deps, root, resumeFromRunId = null, extraRunMeta = null }) {
  const scriptHash = hashWorkflowSource(source);
  const argsHash = hashWorkflowArgs(args);
  const runId = newRunId();
  const seed = parseInt(argsHash.slice(0, 8), 16) ^ 0x9e3779b9;

  const state = {
    status: 'running',
    cancelled: false,
    startedAgents: 0,
    doneSteps: 0,
    activeAgentIds: new Set(),
    seq: 0,
    phaseCounters: new Map(), // `${phasePath}/${kind}` -> next seq
  };
  const als = new AsyncLocalStorage();
  const abortController = new AbortController();
  const semaphore = makeSemaphore(1); // 占位，装载 meta 后按 concurrency 重建
  let concurrencySemaphore = semaphore;

  let timeoutHandle = null;

  const nextSeq = () => {
    state.seq += 1;
    return state.seq;
  };

  function phasePathNow() {
    const store = als.getStore() || {};
    return store.phasePath || '';
  }

  function stepKeyFor(kind) {
    const store = als.getStore() || {};
    const base = store.phasePath || '';
    const slot = store.slots && store.slots[kind] !== undefined ? `@${store.slots[kind]}` : null;
    const counterKey = `${base}/${kind}`;
    let counter;
    if (slot !== null) {
      counter = slot;
    } else {
      counter = (state.phaseCounters.get(counterKey) || 0) + 1;
      state.phaseCounters.set(counterKey, counter);
    }
    return `${base}/${kind}${slot !== null ? '' : ':'}${slot !== null ? '' : counter}`.replace('//', '/');
  }

  function record(kind, fields) {
    const entry = {
      seq: nextSeq(),
      stepKey: fields.stepKey || '',
      kind,
      scriptHash,
      argsHash,
      at: entryNow(),
      ...fields,
    };
    delete entry.at; // at 由 seq 承担（虚拟时序），避免再引时钟
    const res = journal.appendJournalLine(root, runId, entry);
    if (!res.ok) {
      // journal 是 resume 的唯一血缘源：写失败不允许静默继续
      state.cancelled = true;
      state.status = 'failed';
      state.error = 'journal_write_failed';
    }
    return entry;
  }

  // 虚拟时钟（journal 不用；保留给 sandbox determinism 的宿主注入形态一致）
  function entryNow() {
    return 0;
  }

  async function agentImpl(opts = {}) {
    const stepKey = stepKeyFor('agent');
    if (state.cancelled) return { ok: false, error: 'workflow_cancelled' };

    const prompt = String(opts.prompt || '');
    if (prompt.length > MAX_PROMPT_CHARS) {
      record('agent', { stepKey, status: 'rejected', errorHead: 'prompt_too_long' });
      return { ok: false, error: 'prompt_too_long' };
    }

    // resume 前缀命中：复用旧结果，不启动
    if (resumeTable.has(stepKey)) {
      const hit = resumeTable.get(stepKey);
      record('agent', { stepKey, status: hit.status, agentId: hit.agentId, summaryHead: hit.summary, reusedFrom: resumeFromRunId });
      return { ok: hit.status === 'completed', status: hit.status, summary: hit.summary, agentId: hit.agentId };
    }

    if (state.startedAgents >= meta.budget.maxAgents) {
      record('agent', { stepKey, status: 'rejected', errorHead: 'budget_exhausted' });
      return { ok: false, error: 'budget_exhausted' };
    }
    if (state.doneSteps >= meta.budget.maxSteps) {
      record('agent', { stepKey, status: 'rejected', errorHead: 'budget_exhausted' });
      return { ok: false, error: 'budget_exhausted' };
    }

    await concurrencySemaphore.acquire();
    try {
      if (state.cancelled) return { ok: false, error: 'workflow_cancelled' };
      state.startedAgents += 1;
      state.doneSteps += 1;

      const spawn = deps.launchSubAgent({
        userContent: prompt,
        role: opts.role || undefined,
        goals: Array.isArray(opts.goals) ? opts.goals : undefined,
        // BLOCK-335 P2 — verify spec 随 agent 原语进子 loop（模型自报 complete 需验证背书）
        verify: opts.verify && typeof opts.verify === 'object' ? opts.verify : undefined,
        // BLOCK-335 P2 — 上下文（projectId 等）随 agent 原语进子 loop（workspace 工具解析）
        context: opts.context && typeof opts.context === 'object' ? opts.context : undefined,
      });
      if (!spawn || spawn.ok === false) {
        record('agent', { stepKey, status: 'failed', errorHead: (spawn && spawn.error) || 'spawn_failed' });
        return { ok: false, error: (spawn && spawn.error) || 'spawn_failed' };
      }
      const agentId = spawn.agentId;
      state.activeAgentIds.add(agentId);

      let terminal;
      try {
        terminal = await deps.waitAgentTerminal(agentId);
      } catch (e) {
        terminal = { status: 'failed', summary: e && e.message ? e.message : String(e) };
      }
      state.activeAgentIds.delete(agentId);
      const status = String((terminal && terminal.status) || 'completed');
      // 每步骤一行（plan §2.4）：settle 时写终态行（running 过程态不落 journal）
      record('agent', {
        stepKey,
        status,
        agentId,
        summaryHead: String((terminal && terminal.summary) || '').slice(0, 400),
      });
      return { ok: status === 'completed', status, summary: (terminal && terminal.summary) || '', agentId };
    } finally {
      concurrencySemaphore.release();
    }
  }

  async function parallelImpl(fns) {
    const list = Array.isArray(fns) ? fns : [];
    const slotKind = 'agent';
    return Promise.all(
      list.map((fn, index) =>
        als.run({ ...(als.getStore() || {}), slots: { ...(als.getStore() || {}).slots, [slotKind]: index } }, () =>
          Promise.resolve().then(() => fn())
        )
      )
    );
  }

  async function pipelineImpl(fns) {
    const list = Array.isArray(fns) ? fns : [];
    let value;
    for (const fn of list) {
      value = await Promise.resolve(fn(value));
    }
    return value;
  }

  async function phaseImpl(name, fn) {
    const label = String(name || '').slice(0, MAX_PHASE_NAME);
    const parent = als.getStore() || {};
    const phasePath = parent.phasePath ? `${parent.phasePath}/${label}` : label;
    // phase 结果进 resume 前缀：仅缓存有界 JSON（≤8KB），超界如实重跑。
    const cached = resumeTable.get(phasePath);
    if (cached && cached.status === 'completed' && cached.result !== undefined) {
      record('phase', { stepKey: phasePath, label, status: 'completed', summaryHead: 'reused', result: cached.result, reusedFrom: resumeFromRunId });
      return cached.result;
    }
    try {
      const out = await als.run({ ...parent, phasePath, slots: {} }, () => fn());
      let journalResult;
      try {
        const text = JSON.stringify(out);
        if (typeof text === 'string' && text.length <= 8192) journalResult = JSON.parse(text);
      } catch { /* non-serializable result is not cached */ }
      record('phase', { stepKey: `${phasePath}`, label, status: 'completed', ...(journalResult === undefined ? {} : { result: journalResult }) });
      return out;
    } catch (e) {
      record('phase', { stepKey: `${phasePath}`, label, status: 'failed', errorHead: String(e && e.message ? e.message : e).slice(0, 200) });
      throw e;
    }
  }

  function logImpl(...parts) {
    const text = parts
      .map((p) => {
        if (typeof p === 'string') return p;
        try {
          return JSON.stringify(p);
        } catch {
          return String(p);
        }
      })
      .join(' ')
      .slice(0, MAX_LOG_CHARS);
    record('log', { stepKey: `${phasePathNow()}/log:${nextSeq()}`, text });
  }

  const budgetView = {
    get maxAgents() {
      return meta.budget.maxAgents;
    },
    get startedAgents() {
      return state.startedAgents;
    },
    get maxSteps() {
      return meta.budget.maxSteps;
    },
    get doneSteps() {
      return state.doneSteps;
    },
    get cancelled() {
      return state.cancelled;
    },
  };

  // ── 装载（沙箱）───────────────────────────────────────────
  const host = {
    agent: agentImpl,
    parallel: parallelImpl,
    pipeline: pipelineImpl,
    phase: phaseImpl,
    log: logImpl,
    // NEXT-05 — 领域原语：recipe 只走宿主注入的同一 runner（不建第二执行器）。
    recipe: async (recipeId, params, options = {}) => {
      if (typeof deps?.recipe !== 'function') return { ok: false, error: 'recipe_host_unavailable' };
      return deps.recipe({ recipeId, params, ...(options || {}), signal: abortController.signal });
    },
    // BLOCK-337 P4 — 收口判定原语：completed 声明必须附 closeout 全绿（verdict='ready'）
    // + 台账回写草稿；不绿即 blocked，不可宣称。唯一执行路径 = deps.closeout（生产侧
    // closeout-host.js 经子进程跑同一 closeout-gates.mjs），不建第二套门禁判定。
    // 判定结果不进 resume 前缀表（verdict 必须每次运行现算，缓存=伪造收口）。
    closeout: async (options = {}) => {
      const stepKey = stepKeyFor('closeout');
      if (typeof deps?.closeout !== 'function') {
        record('closeout', { stepKey, status: 'unavailable', errorHead: 'closeout_host_unavailable' });
        return { ok: false, verdict: 'unavailable', error: 'closeout_host_unavailable' };
      }
      if (state.cancelled) {
        record('closeout', { stepKey, status: 'cancelled', errorHead: 'workflow_cancelled' });
        return { ok: false, verdict: 'cancelled', error: 'workflow_cancelled' };
      }
      const payload = {
        gates: Array.isArray(options.gates) ? options.gates.filter((g) => typeof g === 'string' && g.trim()).slice(0, 16) : undefined,
        noTests: options.noTests === true,
        forceFull: options.forceFull === true,
        ledger: options.ledger && typeof options.ledger === 'object' ? options.ledger : null,
        signal: abortController.signal,
      };
      let result;
      try {
        result = await deps.closeout(payload);
      } catch (error) {
        result = { ok: false, verdict: 'failed', error: String((error && error.message) || error).slice(0, 200) };
      }
      const verdict = String((result && result.verdict) || (result && result.ok ? 'ready' : 'blocked'));
      record('closeout', {
        stepKey,
        status: verdict,
        ok: Boolean(result && result.ok),
        exitCode: result && result.exitCode !== undefined ? result.exitCode : undefined,
        durationMs: result && result.durationMs,
        errorHead: result && result.error ? String(result.error).slice(0, 200) : undefined,
        hasLedgerDraft: Boolean(result && result.ledgerDraft),
      });
      return result && typeof result === 'object' ? result : { ok: false, verdict: 'blocked' };
    },
    // BLOCK-335 P1 — 验证原语：结构化验证投票（kind ∈ test-affected|evals-gate），消费
    // 既有门禁的 report JSON，不建第二验证器。cwd 由宿主按 projectId 解析，不开放给脚本。
    verify: async (options = {}) => {
      const stepKey = stepKeyFor('verify');
      if (typeof deps?.verify !== 'function') {
        record('verify', { stepKey, status: 'unavailable', errorHead: 'verify_host_unavailable' });
        return { ok: false, verdict: 'unavailable', error: 'verify_host_unavailable' };
      }
      if (state.cancelled) {
        record('verify', { stepKey, status: 'cancelled', errorHead: 'workflow_cancelled' });
        return { ok: false, verdict: 'cancelled', error: 'workflow_cancelled' };
      }
      const verifierKind = ['test-affected', 'evals-gate'].includes(options.kind) ? options.kind : 'test-affected';
      const payload = {
        kind: verifierKind,
        projectId: options.projectId ? String(options.projectId).slice(0, 80) : '',
        timeoutMs: Number(options.timeoutMs) > 0 ? Math.min(Number(options.timeoutMs), 30 * 60 * 1000) : undefined,
        signal: abortController.signal,
      };
      let result;
      try {
        result = await deps.verify(payload);
      } catch (error) {
        result = { ok: false, verdict: 'blocked', errorHead: String((error && error.message) || error).slice(0, 200) };
      }
      const verdict = String((result && result.verdict) || (result && result.ok ? 'ready' : 'blocked'));
      record('verify', {
        stepKey,
        status: verdict,
        // 命名注意：journal 行的 kind 字段是行类型（'verify'），验证器种类用 verifierKind
        verifierKind,
        exitCode: result && result.exitCode !== undefined ? result.exitCode : undefined,
        durationMs: result && result.durationMs,
        restartRequired: Boolean(result && result.restartRequired),
        errorHead: result && (result.errorHead || result.error) ? String(result.errorHead || result.error).slice(0, 200) : undefined,
      });
      return result && typeof result === 'object' ? result : { ok: false, verdict: 'blocked' };
    },
    // BLOCK-335 P1 — checkpoint 原语：复用 shared workspace-checkpoint（无副作用 git 快照），
    // 回滚显式传 ref；ref 经 journal 持久化（进程内登记表缺席时 fail-closed）。
    checkpoint: async (options = {}) => {
      const stepKey = stepKeyFor('checkpoint');
      if (typeof deps?.checkpoint !== 'function') {
        record('checkpoint', { stepKey, status: 'unavailable', errorHead: 'checkpoint_host_unavailable' });
        return { ok: false, error: 'checkpoint_host_unavailable' };
      }
      if (state.cancelled) {
        record('checkpoint', { stepKey, status: 'cancelled', errorHead: 'workflow_cancelled' });
        return { ok: false, error: 'workflow_cancelled' };
      }
      const action = ['create', 'rollback', 'list'].includes(options.action) ? options.action : 'create';
      const payload = {
        action,
        projectId: options.projectId ? String(options.projectId).slice(0, 80) : '',
        ref: options.ref ? String(options.ref).slice(0, 80) : undefined,
        userId,
      };
      let result;
      try {
        result = await deps.checkpoint(payload);
      } catch (error) {
        result = { ok: false, error: String((error && error.message) || error).slice(0, 200) };
      }
      record('checkpoint', {
        stepKey,
        status: result && result.ok ? 'ok' : 'failed',
        action,
        ref: result && result.ref ? String(result.ref).slice(0, 80) : undefined,
        errorHead: result && result.error ? String(result.error).slice(0, 200) : undefined,
      });
      return result && typeof result === 'object' ? result : { ok: false, error: 'checkpoint_failed' };
    },
    get budget() {
      return budgetView;
    },
    console: { log: logImpl },
  };

  const loaded = loadWorkflowModule(source, { host, seed });
  let meta;
  if (!loaded.ok) {
    const result = { status: 'failed', error: `${loaded.error}: ${loaded.message || (loaded.diagnostics || []).join('; ')}`, runId };
    return {
      runId,
      promise: Promise.resolve(result),
      cancel: async () => {},
      _loadError: loaded,
    };
  }
  meta = loaded.meta;
  concurrencySemaphore = makeSemaphore(meta.concurrency);

  // ── resume 前缀表 ─────────────────────────────────────────
  let resumeTable = new Map();
  if (resumeFromRunId) {
    resumeTable = journal.buildResumeTable(root, resumeFromRunId, { scriptHash, argsHash });
  }

  // ── run.json 初始落盘 ─────────────────────────────────────
  journal.writeRunMeta(root, runId, {
    runId,
    userId,
    ...(extraRunMeta || {}),
    status: 'running',
    meta,
    scriptHash,
    argsHash,
    args: args === undefined ? null : args,
    scriptSource: String(source),
    resumeFromRunId,
    createdAt: new Date().toISOString(),
  });

  // ── 执行 ─────────────────────────────────────────────────
  const promise = (async () => {
    timeoutHandle = setTimeout(() => {
      state.cancelled = true;
      state.status = 'cancelled';
      abortController.abort();
      for (const agentId of state.activeAgentIds) {
        try {
          deps.requestCancellation(agentId);
        } catch { /* fail-soft: best-effort cleanup/optional lookup/idempotent DDL */ }
      }
    }, meta.budget.timeoutMs);
    if (typeof timeoutHandle.unref === 'function') timeoutHandle.unref();

    let returned;
    try {
      returned = await loaded.run(args === undefined ? {} : args);
    } catch (e) {
      if (timeoutHandle) clearTimeout(timeoutHandle);
      const errorText = e && e.message ? e.message : String(e);
      const finalStatus = state.cancelled ? 'cancelled' : 'failed';
      journal.writeRunMeta(root, runId, {
        runId,
        userId,
        ...(extraRunMeta || {}),
        status: finalStatus,
        meta,
        scriptHash,
        argsHash,
        args: args === undefined ? null : args,
        scriptSource: String(source),
        resumeFromRunId,
        error: errorText,
        finishedAt: new Date().toISOString(),
      });
      return { status: finalStatus, error: errorText, runId };
    }
    if (timeoutHandle) clearTimeout(timeoutHandle);

    // 取消在脚本 settle 后仍以 cancelled 终态优先呈现（计划 §2.3）
    const finalStatus = state.cancelled ? 'cancelled' : 'completed';
    journal.writeRunMeta(root, runId, {
      runId,
      userId,
      ...(extraRunMeta || {}),
      status: finalStatus,
      meta,
      scriptHash,
      argsHash,
      args: args === undefined ? null : args,
      scriptSource: String(source),
      resumeFromRunId,
      finishedAt: new Date().toISOString(),
    });
    return { status: finalStatus, returned, runId };
  })();

  return {
    runId,
    promise,
    cancel: async () => {
      state.cancelled = true;
      abortController.abort();
      for (const agentId of Array.from(state.activeAgentIds)) {
        try {
          const requested = deps.requestCancellation(agentId);
          if (requested && typeof requested.then === 'function') await requested;
        } catch { /* fail-soft: best-effort cleanup/optional lookup/idempotent DDL */ }
      }
    },
  };
}

module.exports = {
  startWorkflowRun,
  makeSemaphore,
};
