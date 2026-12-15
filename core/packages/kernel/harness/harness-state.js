'use strict';

/**
 * helpers/harness/harness-state.js — Harness v2 运行态（验证/回滚/幂等/检查点/决策投票）。
 *
 * 设计要点：
 *  - 每次主链任务运行一份内存态；每轮迭代经 loop checkpoint 的 `harnessState` 字段持久化，
 *    崩溃/重启 resume 后从最新 checkpoint 回填（已校验产物 + 已完成动作 + 契约）。
 *  - 恢复后的重复副作用调用按动作键幂等重放（workspace_write/replace/exec），不重复执行。
 *  - 变更类工具执行后跑产物验证；失败回滚 pre-image 并按重试上限自动重试一次；
 *    验证契约（context.verification）作为决策投票门，模型自报完成须验收条件全过。
 *  - 失败解释统一走 explainHarnessFailure（结构化 code/title/summary/nextAction）。
 *  - 不新建第二套执行器/账本；状态仅作为既有 loop checkpoint 的扩展字段。
 */

const crypto = require('crypto');
const {
  capturePreImage,
  restorePreImage,
  verifyMutation,
  verifyTaskContract,
  normalizeVerificationContract,
  summarizeChecks,
} = require('./artifact-verify');

const CHECKPOINT_VERSION = 1;
const MAX_VERIFY_RETRIES_PER_ACTION = 1;
const IDEMPOTENT_REPLAY_TOOLS = new Set(['workspace_write', 'workspace_replace', 'workspace_exec']);
const REPLAY_TEXT_LIMIT = 900;
const MAX_CHECKPOINT_ARTIFACTS = 50;
const MAX_CHECKPOINT_ACTIONS = 80;
const MAX_CHECKPOINT_FAILURES = 10;

function stableStringify(value, depth = 0) {
  if (depth > 8) return JSON.stringify(String(value));
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map((item) => stableStringify(item, depth + 1)).join(',')}]`;
  const entries = Object.entries(value).sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
  return `{${entries.map(([key, item]) => `${JSON.stringify(key)}:${stableStringify(item, depth + 1)}`).join(',')}}`;
}

function actionKeyFor(name, args) {
  let serialized;
  try {
    serialized = stableStringify({ name, args: args || {} });
  } catch {
    serialized = JSON.stringify({ name, args: String(args) });
  }
  return `${name}:${crypto.createHash('sha256').update(serialized, 'utf8').digest('hex').slice(0, 24)}`;
}

function clipText(value, limit = REPLAY_TEXT_LIMIT) {
  const text = String(value == null ? '' : value);
  return text.length > limit ? `${text.slice(0, limit)}…` : text;
}

function buildReplayResult(name, result) {
  if (!result || typeof result !== 'object' || result.ok === false || result.error) return null;
  if (name === 'workspace_write' || name === 'workspace_replace') {
    const { path, sha256, sizeBytes, created, previousSha256, replacements, dryRun } = result;
    const picked = { ok: true };
    if (path !== undefined) picked.path = path;
    if (sha256 !== undefined) picked.sha256 = sha256;
    if (sizeBytes !== undefined) picked.sizeBytes = sizeBytes;
    if (created !== undefined) picked.created = created;
    if (previousSha256 !== undefined) picked.previousSha256 = previousSha256;
    if (replacements !== undefined) picked.replacements = replacements;
    if (dryRun !== undefined) picked.dryRun = dryRun;
    return picked;
  }
  if (name === 'workspace_exec' || name === 'workspace_exec_background') {
    const { exitCode, code, timedOut, backgroundProcessId, stdout, stderr } = result;
    const picked = { ok: true };
    if (exitCode !== undefined) picked.exitCode = exitCode;
    if (code !== undefined) picked.code = code;
    if (timedOut !== undefined) picked.timedOut = timedOut;
    if (backgroundProcessId !== undefined) picked.backgroundProcessId = backgroundProcessId;
    if (typeof stdout === 'string') picked.stdout = clipText(stdout);
    if (typeof stderr === 'string') picked.stderr = clipText(stderr, 400);
    return picked;
  }
  return null;
}

function explainHarnessFailure(input = {}) {
  const { source = 'harness', toolName = '', verification = null, contractResult = null, diagnosis = null, error = '', detail = '' } = input;
  const at = new Date().toISOString();
  if (verification && verification.verified === false) {
    const checksDetail = summarizeChecks(verification.checks || []) || '校验失败';
    const rolledBack = verification.rolledBack ? '已回滚到变更前状态' : '未回滚';
    return {
      code: 'artifact_verification_failed',
      title: '产物验证未通过',
      tool: toolName || null,
      summary: `产物验证未通过（${checksDetail}）；${rolledBack}`,
      detail: checksDetail,
      recoverable: true,
      nextAction: '修正产物内容或路径后重试',
      source: 'artifact-verify',
      at,
    };
  }
  if (contractResult && contractResult.configured && contractResult.ok === false) {
    const detailStr = summarizeChecks(contractResult.failures || contractResult.checks || []) || detail || '未通过';
    return {
      code: 'verification_contract_failed',
      title: '验收条件未满足',
      tool: toolName || null,
      summary: `任务验收条件未满足：${detailStr}`,
      detail: detailStr,
      recoverable: true,
      nextAction: '补齐未通过的验收项后重试',
      source: 'verification-contract',
      at,
    };
  }
  if (diagnosis) {
    const strategies = Array.isArray(diagnosis.strategies) ? diagnosis.strategies : [];
    return {
      code: `diagnosis:${diagnosis.faultType || 'unknown'}`,
      title: '工具执行失败',
      tool: toolName || null,
      summary: String(diagnosis.message || diagnosis.faultType || '执行失败'),
      detail: strategies.join(',') || '',
      recoverable: diagnosis.defaultBehavior !== 'require_user',
      nextAction: strategies[0] || '人工检查失败原因',
      source: 'diagnosis',
      faultType: diagnosis.faultType || null,
      at,
    };
  }
  return {
    code: String(error || 'harness_failure'),
    title: '执行失败',
    tool: toolName || null,
    summary: String(detail || error || '任务执行失败'),
    detail: String(detail || ''),
    recoverable: true,
    nextAction: '根据错误信息修正后重试',
    source,
    at,
  };
}

function makeHarnessDecisionVerifier(harnessState) {
  if (!harnessState) return null;
  return async function harnessDecisionVerifier() {
    let contractResult = null;
    try {
      contractResult = harnessState.verifyContract();
    } catch {
      contractResult = null;
    }
    if (harnessState.hasPendingFailure()) {
      return { verdict: 'blocked', detail: `产物验证失败未恢复：${harnessState.pendingFailureSummary()}`, source: 'harness' };
    }
    if (contractResult && contractResult.configured) {
      if (contractResult.ok) {
        return { verdict: 'ready', detail: `验收条件 ${contractResult.checks.length}/${contractResult.checks.length} 通过`, source: 'harness' };
      }
      return { verdict: 'blocked', detail: `验收条件未满足：${summarizeChecks(contractResult.failures)}`, source: 'harness' };
    }
    return { verdict: 'unavailable', detail: 'no_verification_contract', source: 'harness' };
  };
}

function createHarnessRunState({
  loopRunId = null,
  taskId = null,
  projectId = null,
  conversationId = null,
  workspaceRoot = null,
  verificationContract = null,
  restored = null,
  resumed = false,
} = {}) {
  const artifacts = new Map();
  const completedActions = new Map();
  const pendingFailures = [];
  const retryCounters = new Map();
  const verificationLog = [];
  const tierCounts = { read: 0, write: 0, destructive: 0 };
  let contract = normalizeVerificationContract(verificationContract);
  let dedupeCompletedActions = resumed === true || Boolean(restored);

  function recordVerificationLog(entry) {
    verificationLog.push({ at: new Date().toISOString(), ...entry });
    if (verificationLog.length > 60) verificationLog.splice(0, verificationLog.length - 60);
  }

  function restoreFromCheckpoint(snapshot) {
    if (!snapshot || typeof snapshot !== 'object') return;
    if (Array.isArray(snapshot.artifacts)) {
      for (const item of snapshot.artifacts) {
        if (item && typeof item.path === 'string') artifacts.set(item.path, { ...item });
      }
    }
    if (Array.isArray(snapshot.completedActions)) {
      for (const item of snapshot.completedActions) {
        if (item && typeof item.key === 'string') completedActions.set(item.key, { ...item });
      }
    }
    if (Array.isArray(snapshot.pendingFailures)) {
      for (const item of snapshot.pendingFailures) {
        if (item && typeof item.code === 'string') pendingFailures.push({ ...item });
      }
    }
    if (snapshot.contract && contract.length === 0) contract = normalizeVerificationContract(snapshot.contract);
    if (snapshot.tierCounts && typeof snapshot.tierCounts === 'object') {
      const readCount = Number(snapshot.tierCounts.read);
      const writeCount = Number(snapshot.tierCounts.write);
      const destructiveCount = Number(snapshot.tierCounts.destructive);
      if (Number.isFinite(readCount)) tierCounts.read = readCount;
      if (Number.isFinite(writeCount)) tierCounts.write = writeCount;
      if (Number.isFinite(destructiveCount)) tierCounts.destructive = destructiveCount;
    }
    dedupeCompletedActions = true;
  }

  if (restored) restoreFromCheckpoint(restored);

  function clearFailuresForPath(relPath) {
    if (!relPath) return;
    const remaining = pendingFailures.filter((item) => !item || item.path !== relPath);
    pendingFailures.length = 0;
    pendingFailures.push(...remaining);
  }

  function recordArtifact(artifact, toolName, checks) {
    if (!artifact || !artifact.path) return null;
    const record = {
      path: artifact.path,
      sha256: artifact.sha256 || null,
      bytes: Number(artifact.bytes) || 0,
      verified: true,
      tool: toolName || null,
      checks: (checks || []).map((check) => ({ name: check.name, ok: check.ok === true })),
      at: new Date().toISOString(),
    };
    artifacts.set(record.path, record);
    clearFailuresForPath(record.path);
    return record;
  }

  function recordCompletedAction(name, args, result, extra = {}) {
    const key = actionKeyFor(name, args);
    const replay = buildReplayResult(name, result);
    const entry = {
      key,
      tool: name,
      ok: Boolean(result && result.ok !== false && !result.error),
      replay: replay || null,
      verified: extra.verified === true,
      at: new Date().toISOString(),
    };
    if (!entry.replay && !IDEMPOTENT_REPLAY_TOOLS.has(name)) return entry;
    completedActions.set(key, entry);
    if (completedActions.size > MAX_CHECKPOINT_ACTIONS) {
      const firstKey = completedActions.keys().next().value;
      completedActions.delete(firstKey);
    }
    return entry;
  }

  function lookupReplay(name, args) {
    if (!dedupeCompletedActions) return null;
    if (!IDEMPOTENT_REPLAY_TOOLS.has(name)) return null;
    const entry = completedActions.get(actionKeyFor(name, args));
    if (!entry || entry.ok !== true || !entry.replay) return null;
    return entry;
  }

  function preImageFor(name, args) {
    try {
      return capturePreImage({ workspaceRoot, toolName: name, args });
    } catch {
      return null;
    }
  }

  function restore(statePreImage) {
    try {
      return restorePreImage(statePreImage);
    } catch {
      return { ok: false, error: 'restore_failed' };
    }
  }

  /**
   * 工具执行后登记：变更类工具跑产物验证；验证失败自动重试一次（调用方在 needsRetry 时
   * 先 restore(preImage) 再重放同一调用），仍失败则回滚并返回失败结果与解释。
   */
  function completeAction({ name, args = {}, result = null, preImage = null } = {}) {
    if (!name) return { finalResult: result };
    const verification = verifyMutation({ workspaceRoot, toolName: name, args, result });
    if (!verification.required) {
      recordCompletedAction(name, args, result);
      return { verification, finalResult: result, verified: null };
    }
    if (verification.skipped === true) {
      recordCompletedAction(name, args, result);
      return { verification, finalResult: result, verified: null, skipped: true };
    }
    if (verification.verified) {
      const artifact = recordArtifact(verification.artifact, name, verification.checks);
      recordVerificationLog({ kind: 'mutation', tool: name, path: artifact && artifact.path, ok: true });
      recordCompletedAction(name, args, result, { verified: true });
      return { verification, finalResult: result, verified: true, artifact };
    }
    const handlerOk = Boolean(result && result.ok !== false && !result.error);
    if (handlerOk) {
      const key = actionKeyFor(name, args);
      const used = retryCounters.get(key) || 0;
      if (used < MAX_VERIFY_RETRIES_PER_ACTION) {
        retryCounters.set(key, used + 1);
        recordVerificationLog({ kind: 'mutation', tool: name, path: verification.artifact && verification.artifact.path, ok: false, retry: used + 1 });
        return { verification, finalResult: result, verified: false, needsRetry: true, retryUsed: used + 1 };
      }
      const rollback = restore(preImage);
      const enrichedVerification = { ...verification, rolledBack: rollback.ok === true, rollback };
      const failure = {
        id: `hf_${crypto.randomBytes(4).toString('hex')}`,
        ...explainHarnessFailure({ source: 'artifact-verify', toolName: name, verification: enrichedVerification }),
        path: verification.artifact ? verification.artifact.path : null,
      };
      pendingFailures.push(failure);
      if (pendingFailures.length > MAX_CHECKPOINT_FAILURES) pendingFailures.splice(0, pendingFailures.length - MAX_CHECKPOINT_FAILURES);
      recordVerificationLog({ kind: 'mutation', tool: name, path: failure.path, ok: false, rolledBack: rollback.ok === true });
      const checkpoint = { ...result, ok: false, error: 'artifact_verification_failed', message: failure.summary, verification: { verified: false, rolledBack: rollback.ok === true, checks: enrichedVerification.checks } };
      recordCompletedAction(name, args, checkpoint);
      return { verification: enrichedVerification, finalResult: checkpoint, verified: false, rolledBack: rollback.ok === true, failure };
    }
    recordVerificationLog({ kind: 'mutation', tool: name, path: verification.artifact && verification.artifact.path, ok: false, handlerFailed: true });
    recordCompletedAction(name, args, result);
    return { verification, finalResult: result, verified: false, handlerFailed: true };
  }

  function recordTier(tier) {
    if (tier === 'read') tierCounts.read += 1;
    else if (tier === 'write') tierCounts.write += 1;
    else if (tier === 'destructive') tierCounts.destructive += 1;
  }

  function verifyContract() {
    return verifyTaskContract(contract, { workspaceRoot });
  }

  function hasPendingFailure() {
    return pendingFailures.length > 0;
  }

  function pendingFailureSummary() {
    return pendingFailures.map((failure) => failure.summary).filter(Boolean).join('；').slice(0, 300);
  }

  function verificationSummary() {
    let contractInfo = { configured: false, ok: true, checks: 0, failures: 0 };
    try {
      const result = verifyContract();
      contractInfo = { configured: result.configured, ok: result.ok, checks: result.checks.length, failures: result.failures.length };
    } catch {
      contractInfo = { configured: contract.length > 0, ok: false, checks: 0, failures: 1 };
    }
    return {
      verifiedArtifacts: [...artifacts.values()].filter((item) => item.verified).length,
      pendingFailures: pendingFailures.length,
      contract: { configured: contractInfo.configured, items: contract.length, ok: contractInfo.ok },
    };
  }

  function toCheckpoint() {
    const snapshot = {
      version: CHECKPOINT_VERSION,
      loopRunId,
      taskId,
      projectId: projectId || null,
      conversationId: conversationId || null,
      contract,
      artifacts: [...artifacts.values()].slice(-MAX_CHECKPOINT_ARTIFACTS),
      completedActions: [...completedActions.values()].slice(-MAX_CHECKPOINT_ACTIONS),
      pendingFailures: pendingFailures.slice(-MAX_CHECKPOINT_FAILURES),
      tierCounts: { ...tierCounts },
      verificationLog: verificationLog.slice(-20),
      at: new Date().toISOString(),
    };
    try {
      if (JSON.stringify(snapshot).length > 14000) {
        snapshot.verificationLog = snapshot.verificationLog.slice(-5);
        snapshot.completedActions = snapshot.completedActions.slice(-24);
      }
    } catch { /* serialize failure falls back to snapshot as-is */ }
    return snapshot;
  }

  function summaryForResume() {
    const verifiedArtifacts = [...artifacts.values()]
      .filter((item) => item.verified)
      .map((item) => ({ path: item.path, sha256: item.sha256, bytes: item.bytes, tool: item.tool }));
    return {
      verifiedArtifacts,
      completedActions: [...completedActions.values()].filter((item) => item.ok && item.replay).length,
      pendingFailures: pendingFailures.map((failure) => ({ code: failure.code, summary: failure.summary })),
      verificationContract: contract,
      tierCounts: { ...tierCounts },
    };
  }

  return {
    get loopRunId() { return loopRunId; },
    get workspaceRoot() { return workspaceRoot; },
    hasContract: () => contract.length > 0,
    contractItems: () => contract.slice(),
    hasPendingFailure,
    pendingFailureSummary,
    verifyContract,
    verificationSummary,
    actionKey: actionKeyFor,
    lookupReplay,
    preImageFor,
    restore,
    completeAction,
    recordTier,
    tierCounts: () => ({ ...tierCounts }),
    pendingFailures: () => pendingFailures.map((failure) => ({ ...failure })),
    verifiedArtifacts: () => [...artifacts.values()].filter((item) => item.verified).map((item) => ({ ...item })),
    toCheckpoint,
    summaryForResume,
    _verificationLog: () => verificationLog.slice(),
  };
}

module.exports = {
  CHECKPOINT_VERSION,
  IDEMPOTENT_REPLAY_TOOLS,
  actionKeyFor,
  explainHarnessFailure,
  makeHarnessDecisionVerifier,
  createHarnessRunState,
  buildReplayResult,
};
