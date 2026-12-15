/**
 * HA-1 active-passive 主备状态卷协调（Q8：主备 + 独占状态卷；不引入 Postgres/Redis）。
 *
 * 责任：
 *  - 独占状态卷（volume）上的单写者租约/隔离：lease.json 保存 owner/epoch/fencingToken/expiresAt；
 *    每次写入前校验当前租约，旧主（fenced）写入返回 fenced_out，不能覆盖新主状态；
 *  - 状态抽象：state.json 保留 protocol server 既有 { schemaVersion, data, events } 形状，附加
 *    可选 ha 元数据（revision/epoch/fencingToken/toolCalls 幂等台账）；旧 state 文件可读；
 *  - 审批一次性消费台账：approvals.json 与 state 同卷、同租约/fencing 保护，跨实例只允许消费一次；
 *  - 仅使用 Node 内建模块与仓内 atomicWriteJson；0 新依赖。
 *
 * 边界：不实现分布式任务执行/活动任务热迁移；新主接管时由 protocol server 对遗留 running 任务
 * 做显式终态对账（见 server recoverHaInterruptedTasks），在途工具结果按幂等台账收敛而非重放。
 */
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { atomicWriteJson } from '../core/packages/std/atomic-file.js';

export const HA_FEATURE = 'ha_active_passive';
export const HA_STATE_FILE = 'state.json';
export const HA_LEASE_FILE = 'lease.json';
export const HA_APPROVALS_FILE = 'approvals.json';
export const HA_DEFAULT_LEASE_TTL_MS = 15000;
export const HA_DEFAULT_LOCK_TIMEOUT_MS = 5000;
export const HA_DEFAULT_STALE_LOCK_MS = 5000;
export const HA_DEFAULT_APPROVAL_TTL_MS = 45000;
const MIN_LEASE_TTL_MS = 20;
const MIN_APPROVAL_TTL_MS = 50;

function haError(code, message, details = {}) {
  const error = new Error(message || code);
  error.code = code;
  error.details = details;
  return error;
}

function clockMs(now) {
  const value = Number(now());
  return Number.isFinite(value) ? value : Date.now();
}

function iso(ms) {
  return new Date(ms).toISOString();
}

function cloneJson(value) {
  if (value === undefined) return undefined;
  return JSON.parse(JSON.stringify(value));
}

function normalizeHa(raw) {
  const source = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  const revision = Number.isInteger(source.revision) && source.revision >= 0 ? source.revision : 0;
  const epoch = Number.isInteger(source.epoch) && source.epoch >= 0 ? source.epoch : 0;
  const fencingToken = Number.isInteger(source.fencingToken) && source.fencingToken >= 0 ? source.fencingToken : 0;
  const toolCalls = Array.isArray(source.toolCalls)
    ? source.toolCalls.filter((entry) => entry && typeof entry === 'object' && !Array.isArray(entry)).map((entry) => ({ ...entry }))
    : [];
  return {
    schemaVersion: 1,
    revision,
    epoch,
    fencingToken,
    updatedAt: typeof source.updatedAt === 'string' ? source.updatedAt : null,
    updatedBy: typeof source.updatedBy === 'string' ? source.updatedBy : null,
    toolCalls,
  };
}

function normalizeLease(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    throw haError('invalid_lease', 'lease file must be an object');
  }
  const ownerId = typeof raw.ownerId === 'string' ? raw.ownerId : '';
  const epoch = Number(raw.epoch);
  const fencingToken = Number(raw.fencingToken);
  const acquiredAt = Number(raw.acquiredAt);
  const renewedAt = Number(raw.renewedAt);
  const expiresAt = Number(raw.expiresAt);
  if (
    !ownerId
    || !Number.isInteger(epoch) || epoch <= 0
    || !Number.isInteger(fencingToken) || fencingToken <= 0
    || !Number.isFinite(acquiredAt) || !Number.isFinite(renewedAt) || !Number.isFinite(expiresAt)
  ) {
    throw haError('invalid_lease', 'lease file is missing required fields');
  }
  return { schemaVersion: 1, ownerId, epoch, fencingToken, acquiredAt, renewedAt, expiresAt };
}

function normalizeApprovalsEnvelope(raw) {
  const source = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : {};
  return {
    schemaVersion: 1,
    revision: Number.isInteger(source.revision) && source.revision >= 0 ? source.revision : 0,
    epoch: Number.isInteger(source.epoch) && source.epoch >= 0 ? source.epoch : 0,
    fencingToken: Number.isInteger(source.fencingToken) && source.fencingToken >= 0 ? source.fencingToken : 0,
    updatedAt: typeof source.updatedAt === 'string' ? source.updatedAt : null,
    updatedBy: typeof source.updatedBy === 'string' ? source.updatedBy : null,
    approvals: Array.isArray(source.approvals)
      ? source.approvals.filter((entry) => entry && typeof entry === 'object' && !Array.isArray(entry)).map((entry) => ({ ...entry }))
      : [],
  };
}

function createVolumeLock({ volumeDir, now, lockTimeoutMs, staleLockMs }) {
  const lockDir = path.join(volumeDir, '.ha-volume-lock');
  const sleeper = new Int32Array(new SharedArrayBuffer(4));

  function withLock(fn) {
    const started = clockMs(now);
    for (;;) {
      try {
        fs.mkdirSync(lockDir, { mode: 0o700 });
        break;
      } catch (error) {
        if (!error || error.code !== 'EEXIST') throw error;
        try {
          const stat = fs.statSync(lockDir);
          if (clockMs(now) - stat.mtimeMs > staleLockMs) {
            fs.rmSync(lockDir, { recursive: true, force: true });
            continue;
          }
        } catch {
          /* lock removed concurrently; retry */
        }
        if (clockMs(now) - started >= lockTimeoutMs) {
          throw haError('state_volume_locked', 'HA state volume lock acquisition timeout');
        }
        Atomics.wait(sleeper, 0, 0, 2);
      }
    }
    try {
      return fn();
    } finally {
      try { fs.rmSync(lockDir, { recursive: true, force: true }); } catch { /* best effort */ }
    }
  }

  return { withLock };
}

export function createHaVolumeStore(options = {}) {
  const volumeDirRaw = String(options.volumeDir || '').trim();
  if (!volumeDirRaw) throw haError('invalid_ha_volume', 'HA volumeDir is required');
  const volumeDir = path.resolve(volumeDirRaw);
  const stateFile = path.resolve(String(options.stateFile || path.join(volumeDir, HA_STATE_FILE)));
  const leaseFile = path.resolve(String(options.leaseFile || path.join(volumeDir, HA_LEASE_FILE)));
  const approvalsFile = path.resolve(String(options.approvalsFile || path.join(volumeDir, HA_APPROVALS_FILE)));
  const instanceId = String(options.instanceId || `instance_${crypto.randomBytes(6).toString('hex')}`);
  const leaseTtlMsRaw = Number(options.leaseTtlMs);
  const leaseTtlMs = Number.isInteger(leaseTtlMsRaw) && leaseTtlMsRaw >= MIN_LEASE_TTL_MS ? leaseTtlMsRaw : HA_DEFAULT_LEASE_TTL_MS;
  const now = typeof options.now === 'function' ? options.now : (() => Date.now());
  const lockTimeoutMsRaw = Number(options.lockTimeoutMs);
  const lockTimeoutMs = Number.isInteger(lockTimeoutMsRaw) && lockTimeoutMsRaw >= MIN_LEASE_TTL_MS ? lockTimeoutMsRaw : HA_DEFAULT_LOCK_TIMEOUT_MS;
  const staleLockMsRaw = Number(options.staleLockMs);
  const staleLockMs = Number.isInteger(staleLockMsRaw) && staleLockMsRaw >= MIN_LEASE_TTL_MS ? staleLockMsRaw : HA_DEFAULT_STALE_LOCK_MS;
  fs.mkdirSync(volumeDir, { recursive: true, mode: 0o750 });
  const lock = createVolumeLock({ volumeDir, now, lockTimeoutMs, staleLockMs });

  function readLeaseFile() {
    if (!fs.existsSync(leaseFile)) return null;
    let parsed;
    try { parsed = JSON.parse(fs.readFileSync(leaseFile, 'utf8')); } catch { throw haError('invalid_lease', 'lease file is not valid JSON'); }
    return normalizeLease(parsed);
  }

  function writeLeaseFile(lease) {
    atomicWriteJson(leaseFile, lease, { mode: 0o600 });
  }

  function readStateEnvelope() {
    if (!fs.existsSync(stateFile)) {
      return { schemaVersion: 1, data: null, events: {}, ha: normalizeHa(null), exists: false };
    }
    let raw;
    try { raw = JSON.parse(fs.readFileSync(stateFile, 'utf8')); } catch { throw haError('invalid_state_file', 'state file is not valid JSON'); }
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw haError('invalid_state_file', 'state file must be an object');
    const dataSource = raw.data && typeof raw.data === 'object' && !Array.isArray(raw.data) ? raw.data : raw;
    const looksLikeStateData = Array.isArray(dataSource.tasks)
      || Array.isArray(dataSource.sessions)
      || Object.keys(dataSource).length === 0;
    const events = raw.events && typeof raw.events === 'object' && !Array.isArray(raw.events) ? raw.events : {};
    return {
      schemaVersion: 1,
      data: looksLikeStateData ? cloneJson(dataSource) : null,
      events: cloneJson(events) || {},
      ha: normalizeHa(raw.ha),
      exists: true,
    };
  }

  function readApprovalsEnvelope() {
    if (!fs.existsSync(approvalsFile)) {
      return { schemaVersion: 1, revision: 0, epoch: 0, fencingToken: 0, updatedAt: null, updatedBy: null, approvals: [] };
    }
    let raw;
    try { raw = JSON.parse(fs.readFileSync(approvalsFile, 'utf8')); } catch { throw haError('invalid_approvals_file', 'approvals file is not valid JSON'); }
    return normalizeApprovalsEnvelope(raw);
  }

  function assertActiveLease(lease) {
    if (!lease || typeof lease !== 'object' || lease.ownerId !== instanceId) {
      throw haError('invalid_lease', 'lease does not belong to this instance');
    }
    const current = readLeaseFile();
    if (!current) throw haError('fenced_out', 'HA lease is missing; instance fenced out');
    if (current.ownerId !== lease.ownerId || current.epoch !== lease.epoch || current.fencingToken !== lease.fencingToken) {
      throw haError('fenced_out', 'HA lease ownership changed; stale writer fenced out');
    }
    if (current.expiresAt <= clockMs(now)) {
      throw haError('fenced_out', 'HA lease expired; instance fenced out');
    }
    return current;
  }

  function writeStateEnvelope(lease, data, events, toolCalls, ts) {
    const current = readStateEnvelope();
    if ((current.ha.fencingToken || 0) > lease.fencingToken) {
      throw haError('fenced_out', 'state volume has a newer fencing token');
    }
    const nextHa = {
      schemaVersion: 1,
      revision: (current.ha.revision || 0) + 1,
      epoch: lease.epoch,
      fencingToken: lease.fencingToken,
      updatedAt: iso(ts),
      updatedBy: instanceId,
      toolCalls: Array.isArray(toolCalls) ? toolCalls.map((entry) => ({ ...entry })) : current.ha.toolCalls,
    };
    const envelope = {
      schemaVersion: 1,
      data: data && typeof data === 'object' ? data : current.data || { sessions: [], tasks: [], checkpoints: [], memories: [], metadata: {} },
      events: events && typeof events === 'object' && !Array.isArray(events) ? events : {},
      ha: nextHa,
    };
    atomicWriteJson(stateFile, envelope, { mode: 0o600 });
    return nextHa;
  }

  function writeApprovalsEnvelope(lease, current, approvals, ts) {
    if ((current.fencingToken || 0) > lease.fencingToken) {
      throw haError('fenced_out', 'approvals volume has a newer fencing token');
    }
    const next = {
      schemaVersion: 1,
      revision: (current.revision || 0) + 1,
      epoch: lease.epoch,
      fencingToken: lease.fencingToken,
      updatedAt: iso(ts),
      updatedBy: instanceId,
      approvals,
    };
    atomicWriteJson(approvalsFile, next, { mode: 0o600 });
    return next;
  }

  function withApprovalSweep(approvals, ts) {
    let changed = false;
    const next = approvals.map((request) => {
      if (request && request.status === 'pending' && Number(request.expiresAt) <= ts) {
        changed = true;
        return {
          ...request,
          status: 'expired',
          decidedAt: ts,
          decidedBy: 'system',
          decisionReason: 'approval_timeout',
        };
      }
      return request;
    });
    return { approvals: next, changed };
  }

  return {
    paths: { volumeDir, stateFile, leaseFile, approvalsFile },
    instanceId,
    leaseTtlMs,

    readLease: () => readLeaseFile(),

    readState: () => readStateEnvelope(),

    tryAcquireLease() {
      return lock.withLock(() => {
        const current = readLeaseFile();
        const ts = clockMs(now);
        if (current && current.ownerId !== instanceId && current.expiresAt > ts) {
          return { ok: false, code: 'lease_held', lease: current };
        }
        if (current && current.ownerId === instanceId && current.expiresAt > ts) {
          const renewed = { ...current, renewedAt: ts, expiresAt: ts + leaseTtlMs };
          writeLeaseFile(renewed);
          return { ok: true, lease: renewed, reused: true };
        }
        const snapshot = readStateEnvelope();
        const lastEpoch = Math.max(current ? current.epoch : 0, snapshot.ha.epoch || 0);
        const epoch = lastEpoch + 1;
        const next = {
          schemaVersion: 1,
          ownerId: instanceId,
          epoch,
          fencingToken: epoch,
          acquiredAt: ts,
          renewedAt: ts,
          expiresAt: ts + leaseTtlMs,
        };
        writeLeaseFile(next);
        return { ok: true, lease: next };
      });
    },

    renewLease(lease) {
      return lock.withLock(() => {
        const current = readLeaseFile();
        if (!lease || !current
          || current.ownerId !== lease.ownerId
          || current.epoch !== lease.epoch
          || current.fencingToken !== lease.fencingToken) {
          return { ok: false, code: 'fenced_out', lease: current };
        }
        const ts = clockMs(now);
        if (current.expiresAt <= ts) {
          return { ok: false, code: 'fenced_out', lease: current };
        }
        const next = { ...current, renewedAt: ts, expiresAt: ts + leaseTtlMs };
        writeLeaseFile(next);
        return { ok: true, lease: next };
      });
    },

    releaseLease(lease) {
      return lock.withLock(() => {
        const current = readLeaseFile();
        if (!current) return { ok: true, released: false };
        if (!lease || current.ownerId !== lease.ownerId || current.epoch !== lease.epoch || current.fencingToken !== lease.fencingToken) {
          return { ok: false, code: 'fenced_out' };
        }
        fs.rmSync(leaseFile, { force: true });
        return { ok: true, released: true };
      });
    },

    persistState({ lease, data, events, ha } = {}) {
      return lock.withLock(() => {
        assertActiveLease(lease);
        const ts = clockMs(now);
        const toolCalls = ha && Array.isArray(ha.toolCalls) ? ha.toolCalls : null;
        const nextHa = writeStateEnvelope(lease, data, events, toolCalls, ts);
        return {
          ok: true,
          revision: nextHa.revision,
          epoch: nextHa.epoch,
          fencingToken: nextHa.fencingToken,
          updatedAt: nextHa.updatedAt,
        };
      });
    },

    approvalCreate(lease, input = {}) {
      return lock.withLock(() => {
        assertActiveLease(lease);
        const current = readApprovalsEnvelope();
        const ts = clockMs(now);
        const swept = withApprovalSweep(current.approvals, ts);
        const taskId = String(input.taskId || '').trim();
        const toolName = String(input.toolName || '').trim();
        if (!taskId || !toolName) return { ok: false, error: 'approval_request_invalid' };
        const fingerprint = String(input.fingerprint || '');
        const guardKey = String(input.guardKey || `tool:${toolName}`);
        const existing = swept.approvals.find((request) => request
          && request.status === 'pending'
          && request.taskId === taskId
          && request.fingerprint === fingerprint
          && request.guardKey === guardKey);
        if (existing) {
          if (swept.changed) writeApprovalsEnvelope(lease, current, swept.approvals, ts);
          return { ok: true, created: false, request: existing };
        }
        const ttlRaw = Number(input.ttlMs);
        const ttlMs = Number.isInteger(ttlRaw) && ttlRaw >= MIN_APPROVAL_TTL_MS ? ttlRaw : HA_DEFAULT_APPROVAL_TTL_MS;
        const request = {
          requestId: String(input.requestId || `apr_${crypto.randomBytes(9).toString('hex')}`),
          taskId,
          toolName,
          fingerprint,
          guardKey,
          status: 'pending',
          capability: String(input.capability || 'write'),
          riskTier: String(input.riskTier || 'R2'),
          scope: 'once',
          createdAt: ts,
          expiresAt: ts + ttlMs,
          decidedAt: null,
          decidedBy: null,
          decisionReason: null,
          consumedAt: null,
          consumedEpoch: null,
          consumedFencingToken: null,
        };
        const approvals = swept.approvals.concat([request]);
        writeApprovalsEnvelope(lease, current, approvals, ts);
        return { ok: true, created: true, request };
      });
    },

    approvalGet(approvalId) {
      const current = readApprovalsEnvelope();
      const request = current.approvals.find((entry) => entry && entry.requestId === String(approvalId || ''));
      return request ? { ...request } : null;
    },

    approvalList({ taskId = null, status = 'pending' } = {}) {
      const current = readApprovalsEnvelope();
      const swept = withApprovalSweep(current.approvals, clockMs(now));
      return swept.approvals
        .filter((request) => request
          && (!taskId || request.taskId === String(taskId))
          && (!status || status === 'all' || request.status === String(status)))
        .map((request) => ({ ...request }));
    },

    approvalDecide(lease, input = {}) {
      return lock.withLock(() => {
        assertActiveLease(lease);
        const current = readApprovalsEnvelope();
        const ts = clockMs(now);
        const swept = withApprovalSweep(current.approvals, ts);
        const request = swept.approvals.find((entry) => entry && entry.requestId === String(input.requestId || ''));
        if (!request) return { ok: false, error: 'approval_not_found' };
        if (request.status === 'expired') {
          if (swept.changed) writeApprovalsEnvelope(lease, current, swept.approvals, ts);
          return { ok: false, error: 'approval_expired', request: { ...request } };
        }
        if (request.status !== 'pending') {
          if (swept.changed) writeApprovalsEnvelope(lease, current, swept.approvals, ts);
          return { ok: false, error: 'approval_already_decided', status: request.status, request: { ...request } };
        }
        const normalized = input.decision === 'approve' ? 'approved' : input.decision === 'deny' ? 'denied' : input.decision;
        if (!['approved', 'denied'].includes(normalized)) return { ok: false, error: 'invalid_decision' };
        request.status = normalized;
        request.decidedAt = ts;
        request.decidedBy = String(input.actor || 'local-user').slice(0, 100);
        request.decisionReason = input.reason === null || input.reason === undefined ? null : String(input.reason).slice(0, 500);
        writeApprovalsEnvelope(lease, current, swept.approvals, ts);
        return { ok: true, request: { ...request } };
      });
    },

    approvalConsume(lease, input = {}) {
      return lock.withLock(() => {
        assertActiveLease(lease);
        const current = readApprovalsEnvelope();
        const ts = clockMs(now);
        const swept = withApprovalSweep(current.approvals, ts);
        const request = swept.approvals.find((entry) => entry && entry.requestId === String(input.requestId || ''));
        if (!request) return { approved: false, requestId: null, status: 'cancelled', reason: 'approval_not_found', errorCode: 'approval_not_found' };
        if (request.status === 'pending' && Number(request.expiresAt) <= ts) {
          request.status = 'expired';
          request.decidedAt = ts;
          request.decidedBy = 'system';
          request.decisionReason = 'approval_timeout';
          writeApprovalsEnvelope(lease, current, swept.approvals, ts);
          return { approved: false, requestId: request.requestId, status: 'expired', reason: 'approval_timeout', errorCode: 'approval_timeout' };
        }
        if (request.status !== 'approved') {
          const errorCode = request.status === 'expired'
            ? 'approval_timeout'
            : request.status === 'cancelled'
              ? 'approval_cancelled'
              : request.status === 'denied'
                ? 'approval_denied'
                : 'approval_failed';
          if (swept.changed) writeApprovalsEnvelope(lease, current, swept.approvals, ts);
          return {
            approved: false,
            requestId: request.requestId,
            status: request.status,
            reason: request.decisionReason || request.status,
            errorCode,
          };
        }
        if (input.fingerprint !== undefined && String(input.fingerprint) !== request.fingerprint) {
          return {
            approved: false,
            requestId: request.requestId,
            status: 'denied',
            reason: 'approval_fingerprint_mismatch',
            errorCode: 'approval_fingerprint_mismatch',
          };
        }
        if (request.consumedAt) {
          return {
            approved: false,
            requestId: request.requestId,
            status: 'consumed',
            reason: 'approval_already_used',
            errorCode: 'approval_already_used',
          };
        }
        request.consumedAt = ts;
        request.consumedEpoch = lease.epoch;
        request.consumedFencingToken = lease.fencingToken;
        writeApprovalsEnvelope(lease, current, swept.approvals, ts);
        return {
          approved: true,
          requestId: request.requestId,
          status: 'approved',
          effectiveFingerprint: request.fingerprint,
          consumedEpoch: lease.epoch,
          consumedFencingToken: lease.fencingToken,
        };
      });
    },
  };
}
