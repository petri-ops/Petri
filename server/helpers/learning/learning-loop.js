'use strict';

/**
 * helpers/learning/learning-loop.js — UPG-P2-03 Learning loop 编排（本地、opt-in）。
 *
 * 把既有本地审计资产串成闭环：
 *   incidents（真实失败）→ lesson-distiller 提炼 lessons（lesson-store 落库）→
 *   improvement candidates（prompt/skill/tool 候选，必须人工批准）→ publish（仅已批准）→
 *   versioned eval reports（逐版本分数可对比）。
 * 隐私承诺：轨迹采集默认关闭（captureOptIn=false），未显式 opt-in 时 captureSample 拒写；
 * 样本只写本地数据目录、经 redactSensitiveValue 脱敏；本模块零网络调用（verifyPrivacyPromise 可验证）。
 */

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { redactSensitiveValue } = require('../../../vendor/kernel/lib/redaction.js');

const LEARNING_LOOP_VERSION = 1;
const DEFAULT_PRIVACY = Object.freeze({ captureOptIn: false, localOnly: true, redactSecrets: true });
const CANDIDATE_STATUSES = Object.freeze(['pending_approval', 'approved', 'published', 'rejected']);
const CANDIDATE_ID_RE = /^cand_[a-z0-9_-]{4,48}$/;

function defaultDataDir() {
  try { return require('../../../libs/libcore/data-paths').resolveDataDir(); } catch {
    return process.env.PETRI_LOCAL_DATA_DIR || process.cwd();
  }
}

function loopRoot(dataDir) {
  return path.join(path.resolve(String(dataDir || defaultDataDir())), 'learning-loop');
}

function readJson(file, fallback) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return fallback; }
}

function writeJsonAtomic(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp-${process.pid}-${Date.now()}`;
  fs.writeFileSync(tmp, JSON.stringify(value, null, 2) + '\n', 'utf8');
  fs.renameSync(tmp, file);
}

function stateFile(dataDir) { return path.join(loopRoot(dataDir), 'state.json'); }
function candidatesFile(dataDir) { return path.join(loopRoot(dataDir), 'candidates.json'); }
function evalsDir(dataDir) { return path.join(loopRoot(dataDir), 'evals'); }

function readPrivacyState(dataDir) {
  const stored = readJson(stateFile(dataDir), {});
  return {
    captureOptIn: stored && stored.captureOptIn === true,
    updatedAt: stored && typeof stored.updatedAt === 'string' ? stored.updatedAt : null,
    localOnly: DEFAULT_PRIVACY.localOnly,
    redactSecrets: DEFAULT_PRIVACY.redactSecrets,
  };
}

function setCaptureOptIn(dataDir, optIn) {
  const next = { captureOptIn: optIn === true, updatedAt: new Date().toISOString() };
  writeJsonAtomic(stateFile(dataDir), next);
  return { ok: true, captureOptIn: next.captureOptIn, updatedAt: next.updatedAt };
}

/**
 * 本地轨迹样本采集（opt-in 强制；未开启零写入）。样本只含结构化摘要+脱敏备注，不含原始消息正文。
 */
function captureSample(dataDir, input = {}) {
  const state = readPrivacyState(dataDir);
  if (state.captureOptIn !== true) {
    return { ok: false, skipped: 'opt_in_required', message: '学习循环轨迹采集默认关闭；需显式 opt-in 后才写本地样本' };
  }
  const now = new Date();
  const safeNote = input.note === undefined || input.note === null
    ? null
    : String(redactSensitiveValue(input.note)).slice(0, 500);
  const sample = {
    schemaVersion: LEARNING_LOOP_VERSION,
    at: now.toISOString(),
    taskId: input.taskId ? String(input.taskId).slice(0, 120) : null,
    userId: input.userId ? String(input.userId).slice(0, 120) : null,
    kind: input.kind ? String(input.kind).slice(0, 60) : 'trajectory',
    status: input.status ? String(input.status).slice(0, 40) : null,
    errorCode: input.errorCode ? String(input.errorCode).slice(0, 120) : null,
    promptTokens: Number.isFinite(Number(input.promptTokens)) ? Number(input.promptTokens) : 0,
    completionTokens: Number.isFinite(Number(input.completionTokens)) ? Number(input.completionTokens) : 0,
    note: safeNote,
    localOnly: true,
  };
  const file = path.join(loopRoot(dataDir), 'samples', `${now.toISOString().slice(0, 10)}.jsonl`);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.appendFileSync(file, `${JSON.stringify(sample)}\n`, 'utf8');
  return { ok: true, file, sample };
}

function listSamples(dataDir, limit = 100) {
  const dir = path.join(loopRoot(dataDir), 'samples');
  let entries = [];
  try { entries = fs.readdirSync(dir).filter((f) => f.endsWith('.jsonl')).sort(); } catch { return []; }
  const rows = [];
  for (const name of entries) {
    let raw = '';
    try { raw = fs.readFileSync(path.join(dir, name), 'utf8'); } catch { continue; }
    for (const line of raw.split('\n')) {
      if (!line.trim()) continue;
      try { rows.push(JSON.parse(line)); } catch { /* 坏行忽略 */ }
    }
  }
  return rows.slice(-Math.max(1, Math.min(Number(limit) || 100, 1000)));
}

/**
 * 隐私承诺可验证：模块源码零网络调用 + 默认 opt-in 关闭 + 未 opt-in 拒写 + 写入根在 dataDir。
 */
function verifyPrivacyPromise({ dataDir = null } = {}) {
  const checks = [];
  const push = (name, ok, detail) => checks.push({ name, ok: Boolean(ok), detail: String(detail || '') });
  let source = '';
  try { source = fs.readFileSync(__filename, 'utf8'); } catch { source = ''; }
  const networkImports = source.split('\n').filter((line) => /require\s*\(/.test(line) && /['"](?:node:)?(?:http|https|net|tls|dgram|dns)['"]/.test(line));
  const networkCalls = source.split('\n').filter((line) => /\bfetch\s*\(|\bhttps?\.request\s*\(/.test(line));
  push('no_network_in_learning_loop', networkImports.length === 0 && networkCalls.length === 0, networkImports.concat(networkCalls).join(' | ') || 'no network imports/calls');
  push('default_opt_in_off', DEFAULT_PRIVACY.captureOptIn === false, `default=${DEFAULT_PRIVACY.captureOptIn}`);
  push('local_only', DEFAULT_PRIVACY.localOnly === true && /path\.join\(loopRoot\(dataDir\)/.test(source), 'samples/candidates/evals under dataDir/learning-loop');
  push('secret_redaction', /redactSensitiveValue/.test(source), 'sample note redacted');
  if (dataDir) {
    const prev = readPrivacyState(dataDir);
    const probeDir = path.join(String(dataDir), 'learning-loop-probe');
    let optInBlocked = false;
    if (prev.captureOptIn !== true) {
      const probe = captureSample(dataDir, { kind: 'privacy_probe', note: 'probe' });
      optInBlocked = probe.ok === false && probe.skipped === 'opt_in_required';
    } else {
      optInBlocked = true;
    }
    push('capture_requires_opt_in', optInBlocked, prev.captureOptIn ? 'opt-in currently enabled by user' : 'un-opted capture refused');
    void probeDir;
  }
  return { ok: checks.every((c) => c.ok), checks };
}

// ---------- 失败 → lesson → 改进候选 ----------

function readIncidents(sqlite, limit = 500) {
  try {
    return sqlite.prepare(
      `SELECT fingerprint, source, error_code, tool, phase, normalized, conversation_id, created_at
       FROM incidents ORDER BY created_at DESC LIMIT ?`
    ).all(Math.max(1, Math.min(Number(limit) || 500, 2000))) || [];
  } catch {
    return [];
  }
}

/**
 * incidents → lessons（distill 纯函数 + lesson-store 落库；显式传递 sqlite 句柄，落库失败如实上报）。
 * @param {{sqlite?: any, limit?: number}} [options]
 */
function distillIncidentsToLessons({ sqlite, limit = 500 } = {}) {
  if (!sqlite) return { ok: false, error: 'sqlite_required', incidents: 0, lessons: [], stored: 0, storeErrors: 0 };
  const incidents = readIncidents(sqlite, limit);
  const distiller = require('../../domain/lesson-distiller');
  const lessons = distiller.distillLessons(incidents);
  let stored = 0;
  let storeErrors = 0;
  const storeErrorSamples = [];
  try {
    const store = require('./lesson-store');
    for (const lesson of lessons) {
      const r = store.upsertLesson(lesson, { db: sqlite });
      if (r && r.ok) {
        stored += 1;
      } else {
        storeErrors += 1;
        if (storeErrorSamples.length < 3 && r && r.error) storeErrorSamples.push(String(r.error).slice(0, 120));
      }
    }
  } catch (err) {
    storeErrors += Math.max(1, lessons.length - stored);
    if (storeErrorSamples.length < 3) storeErrorSamples.push(String((err && err.message) || err).slice(0, 120));
  }
  return {
    ok: storeErrors === 0,
    incidents: incidents.length,
    lessons,
    stored,
    storeErrors,
    ...(storeErrorSamples.length ? { storeErrorSamples } : {}),
  };
}

function candidateKindFor(lesson) {
  const family = String(lesson && lesson.faultFamily || '');
  if (family === 'invalid_arguments' || family === 'transient_provider') return 'prompt';
  if (family === 'method_not_applicable') return 'skill';
  return 'tool';
}

function readCandidates(dataDir) {
  const parsed = readJson(candidatesFile(dataDir), []);
  return Array.isArray(parsed) ? parsed : [];
}

function writeCandidates(dataDir, candidates) {
  writeJsonAtomic(candidatesFile(dataDir), candidates);
}

/**
 * 从 lessons 生成改进候选（人工批准前不可发布；同 fingerprint 幂等更新保留审批/发布状态）。
 * @param {{dataDir?: string, lessons?: Array<any>}} [options]
 */
function createImprovementCandidates({ dataDir, lessons = [] } = {}) {
  const existing = readCandidates(dataDir);
  const byId = new Map(existing.map((c) => [c.id, c]));
  const created = [];
  for (const lesson of Array.isArray(lessons) ? lessons : []) {
    if (!lesson || !lesson.sourceFingerprint) continue;
    const suffix = crypto.createHash('sha256').update(String(lesson.sourceFingerprint)).digest('hex').slice(0, 12);
    const id = `cand_${suffix}`;
    const current = byId.get(id);
    if (current) {
      const updated = {
        ...current,
        title: lesson.title || current.title,
        change: lesson.action || current.change,
        evidence: Array.isArray(lesson.evidence) ? lesson.evidence : current.evidence,
        confidence: lesson.confidence,
        updatedAt: new Date().toISOString(),
      };
      byId.set(id, updated);
      created.push(updated);
      continue;
    }
    const candidate = {
      id,
      kind: candidateKindFor(lesson),
      title: lesson.title || `lesson ${suffix}`,
      change: lesson.action || '',
      sourceFingerprint: lesson.sourceFingerprint,
      faultFamily: lesson.faultFamily || 'unknown_failure',
      evidence: Array.isArray(lesson.evidence) ? lesson.evidence.slice(0, 5) : [],
      confidence: Number.isFinite(lesson.confidence) ? lesson.confidence : 0,
      status: 'pending_approval',
      requiresHumanApproval: true,
      autoPublish: false,
      approvedBy: null,
      approvedAt: null,
      publishedAt: null,
      publishedPath: null,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    byId.set(id, candidate);
    created.push(candidate);
  }
  const next = [...byId.values()];
  writeCandidates(dataDir, next);
  return { ok: true, candidates: created, all: next };
}

function listCandidates(dataDir) {
  return readCandidates(dataDir);
}

/** 人工批准：仅 pending_approval 可批准；记录批准人与时间。 */
function approveCandidate(dataDir, candidateId, { approvedBy = 'owner' } = {}) {
  if (!CANDIDATE_ID_RE.test(String(candidateId || ''))) return { ok: false, error: 'invalid_candidate_id' };
  const candidates = readCandidates(dataDir);
  const current = candidates.find((c) => c.id === candidateId);
  if (!current) return { ok: false, error: 'candidate_not_found' };
  if (current.status === 'published') return { ok: true, candidate: current, alreadyPublished: true };
  if (current.status !== 'pending_approval' && current.status !== 'approved') {
    return { ok: false, error: 'candidate_not_pending' };
  }
  const approved = {
    ...current,
    status: 'approved',
    approvedBy: String(approvedBy || 'owner').slice(0, 120),
    approvedAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  };
  writeCandidates(dataDir, candidates.map((c) => (c.id === candidateId ? approved : c)));
  return { ok: true, candidate: approved };
}

/** 人工驳回：已发布候选不可追溯驳回；驳回原因脱敏留痕，驳回后禁止直接发布或重新自动激活。 */
function rejectCandidate(dataDir, candidateId, { rejectedBy = 'owner', reason = '' } = {}) {
  if (!CANDIDATE_ID_RE.test(String(candidateId || ''))) return { ok: false, error: 'invalid_candidate_id' };
  const candidates = readCandidates(dataDir);
  const current = candidates.find((c) => c.id === candidateId);
  if (!current) return { ok: false, error: 'candidate_not_found' };
  if (current.status === 'published') return { ok: false, error: 'candidate_already_published' };
  const safeReason = reason ? String(redactSensitiveValue(String(reason))).slice(0, 300) : '';
  const rejected = {
    ...current,
    status: 'rejected',
    rejectedBy: String(rejectedBy || 'owner').slice(0, 120),
    rejectedAt: new Date().toISOString(),
    rejectReason: safeReason,
    updatedAt: new Date().toISOString(),
  };
  writeCandidates(dataDir, candidates.map((c) => (c.id === candidateId ? rejected : c)));
  return { ok: true, candidate: rejected };
}

/**
 * 发布：必须已人工批准。默认写入 dataDir/learning-loop/published/<id>.md；
 * 若提供 targetFile，必须落在 dataDir/learning-loop 内（不越界写系统文件）。
 */
function publishCandidate(dataDir, candidateId, { content = null, targetFile = null } = {}) {
  if (!CANDIDATE_ID_RE.test(String(candidateId || ''))) return { ok: false, error: 'invalid_candidate_id' };
  const candidates = readCandidates(dataDir);
  const current = candidates.find((c) => c.id === candidateId);
  if (!current) return { ok: false, error: 'candidate_not_found' };
  if (current.status !== 'approved' && current.status !== 'published') {
    return { ok: false, error: 'human_approval_required' };
  }
  const root = loopRoot(dataDir);
  const target = targetFile
    ? path.resolve(String(targetFile))
    : path.join(root, 'published', `${candidateId}.md`);
  if (target !== root && !target.startsWith(`${root}${path.sep}`)) {
    return { ok: false, error: 'publish_target_outside_learning_loop' };
  }
  const body = typeof content === 'string' && content
    ? content
    : `# ${current.title}\n\n${current.change}\n\n---\nsourceFingerprint: ${current.sourceFingerprint}\nkind: ${current.kind}\napprovedBy: ${current.approvedBy}\n`;
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, body.endsWith('\n') ? body : `${body}\n`, 'utf8');
  const sha256 = crypto.createHash('sha256').update(body).digest('hex');
  const published = {
    ...current,
    status: 'published',
    publishedAt: new Date().toISOString(),
    publishedPath: target,
    publishedSha256: sha256,
    updatedAt: new Date().toISOString(),
  };
  writeCandidates(dataDir, candidates.map((c) => (c.id === candidateId ? published : c)));
  return { ok: true, candidate: published, publishedPath: target, sha256 };
}

// ---------- 版本化评测报告 ----------

function recordEvalReport(dataDir, { version, suite = 'learning-loop', provider = 'mock', tasks = [], meta = {} } = {}) {
  const label = String(version || '').trim();
  if (!/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,63}$/.test(label)) return { ok: false, error: 'invalid_eval_version' };
  const rows = (Array.isArray(tasks) ? tasks : []).map((t) => ({
    id: String(t.id || ''),
    passed: t.passed === true,
    criteria: Array.isArray(t.criteriaResults) ? t.criteriaResults.map((c) => ({ kind: c.kind || null, passed: c.passed === true })) : [],
    ...(t.detail ? { detail: String(t.detail).slice(0, 240) } : {}),
  }));
  const passed = rows.filter((r) => r.passed).length;
  const total = rows.length;
  const report = {
    schemaVersion: LEARNING_LOOP_VERSION,
    version: label,
    suite: String(suite || 'learning-loop').slice(0, 80),
    provider: String(provider || 'mock').slice(0, 40),
    recordedAt: new Date().toISOString(),
    tasks: rows,
    passed,
    total,
    score: total > 0 ? Math.round((passed / total) * 1000) / 1000 : 0,
    ...meta,
  };
  writeJsonAtomic(path.join(evalsDir(dataDir), `${label}.json`), report);
  return { ok: true, report };
}

function listEvalReports(dataDir) {
  const dir = evalsDir(dataDir);
  let entries = [];
  try { entries = fs.readdirSync(dir).filter((f) => f.endsWith('.json')).sort(); } catch { return []; }
  return entries.map((name) => readJson(path.join(dir, name), null)).filter(Boolean);
}

/** 逐版本对比：总分 delta + 逐任务变化（improved/regressed/unchanged/new）。 */
function compareEvalReports(dataDir, versionA, versionB) {
  const reports = new Map(listEvalReports(dataDir).map((r) => [r.version, r]));
  const a = reports.get(String(versionA));
  const b = reports.get(String(versionB));
  if (!a || !b) return { ok: false, error: 'eval_report_missing' };
  const aTasks = new Map(a.tasks.map((t) => [t.id, t]));
  const bTasks = new Map(b.tasks.map((t) => [t.id, t]));
  const ids = [...new Set([...aTasks.keys(), ...bTasks.keys()])];
  const deltas = ids.map((id) => {
    const before = aTasks.get(id) || null;
    const after = bTasks.get(id) || null;
    let status = 'unchanged';
    if (!before) status = 'new';
    else if (!after) status = 'removed';
    else if (!before.passed && after.passed) status = 'improved';
    else if (before.passed && !after.passed) status = 'regressed';
    return { id, before: before ? before.passed : null, after: after ? after.passed : null, status };
  });
  return {
    ok: true,
    from: a.version,
    to: b.version,
    scoreBefore: a.score,
    scoreAfter: b.score,
    scoreDelta: Math.round((b.score - a.score) * 1000) / 1000,
    passedBefore: a.passed,
    passedAfter: b.passed,
    totalBefore: a.total,
    totalAfter: b.total,
    improved: deltas.filter((d) => d.status === 'improved').map((d) => d.id),
    regressed: deltas.filter((d) => d.status === 'regressed').map((d) => d.id),
    deltas,
  };
}

const AUTO_DISTILL_MIN_INTERVAL_MS = 30_000;
let _lastAutoDistillAt = 0;
let _autoDistillPending = false;

/**
 * 任务终态异步节流蒸馏（零自动发布：只更新 lessons 与 pending_approval 候选；fail-soft）。
 * @param {{sqlite?: any, dataDir?: string, minIntervalMs?: number, limit?: number}} [options]
 */
function scheduleAutoDistill({ sqlite, dataDir, minIntervalMs = AUTO_DISTILL_MIN_INTERVAL_MS, limit = 500 } = {}) {
  if (!sqlite || _autoDistillPending) return false;
  const now = Date.now();
  if (now - _lastAutoDistillAt < minIntervalMs) return false;
  _autoDistillPending = true;
  const timer = setTimeout(() => {
    try {
      _lastAutoDistillAt = Date.now();
      const distilled = distillIncidentsToLessons({ sqlite, limit });
      if (dataDir && Array.isArray(distilled.lessons) && distilled.lessons.length > 0) {
        createImprovementCandidates({ dataDir, lessons: distilled.lessons });
      }
    } catch { /* fail-soft: 自动蒸馏失败不影响任务终态 */ } finally {
      _autoDistillPending = false;
    }
  }, 0);
  if (timer && typeof timer.unref === 'function') timer.unref();
  return true;
}

module.exports = {
  LEARNING_LOOP_VERSION,
  DEFAULT_PRIVACY,
  CANDIDATE_STATUSES,
  loopRoot,
  readPrivacyState,
  setCaptureOptIn,
  captureSample,
  listSamples,
  verifyPrivacyPromise,
  readIncidents,
  distillIncidentsToLessons,
  scheduleAutoDistill,
  createImprovementCandidates,
  listCandidates,
  approveCandidate,
  rejectCandidate,
  publishCandidate,
  recordEvalReport,
  listEvalReports,
  compareEvalReports,
};
