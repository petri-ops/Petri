'use strict';

// HOST-REFACTOR-F3 — 上下文检查点与 HLE-1 loop ledger DAO 群（原样外迁，零行为变化）。
// 只依赖注入的 db 连接实例，不创建第二份数据库/状态真相。
function createLoopLedger({ db }) {
function saveContextCheckpoint(checkpoint) {
  if (!checkpoint?.checkpointId || !checkpoint.projectId || !checkpoint.conversationId || !checkpoint.sourceDigest || !checkpoint.createdAt) {
    throw new Error('context_checkpoint_persistence_fields_required');
  }
  const tx = db.transaction(() => {
    const existing = getContextCheckpoint(checkpoint.checkpointId);
    if (
      existing && (
        existing.sourceDigest !== checkpoint.sourceDigest
        || existing.projectId !== checkpoint.projectId
        || existing.conversationId !== checkpoint.conversationId
      )
    ) {
      throw new Error('context_checkpoint_immutable');
    }
    db.prepare(`
      INSERT INTO context_checkpoints(
        checkpoint_id, project_id, conversation_id, source_digest,
        checkpoint_json, supersedes, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(project_id, conversation_id, source_digest) DO UPDATE SET
        checkpoint_json = excluded.checkpoint_json,
        supersedes = excluded.supersedes,
        created_at = excluded.created_at
    `).run(
      checkpoint.checkpointId,
      checkpoint.projectId,
      checkpoint.conversationId,
      checkpoint.sourceDigest,
      JSON.stringify(checkpoint),
      checkpoint.supersedes || null,
      checkpoint.createdAt
    );
    return parseContextCheckpointRow(db.prepare(`
      SELECT * FROM context_checkpoints
      WHERE project_id=? AND conversation_id=? AND source_digest=?
    `).get(checkpoint.projectId, checkpoint.conversationId, checkpoint.sourceDigest));
  });
  return tx.immediate();
}

function parseContextCheckpointRow(row) {
  if (!row) return null;
  return JSON.parse(row.checkpoint_json);
}

function getContextCheckpoint(checkpointId) {
  return parseContextCheckpointRow(db.prepare('SELECT * FROM context_checkpoints WHERE checkpoint_id=?').get(checkpointId));
}

function listContextCheckpoints(projectId, conversationId) {
  return db.prepare(`
    SELECT * FROM context_checkpoints
    WHERE project_id=? AND conversation_id=?
    ORDER BY created_at DESC, rowid DESC
  `).all(projectId, conversationId).map(parseContextCheckpointRow);
}

function getLatestContextCheckpoint(projectId, conversationId) {
  return parseContextCheckpointRow(db.prepare(`
    SELECT * FROM context_checkpoints
    WHERE project_id=? AND conversation_id=?
    ORDER BY created_at DESC, rowid DESC LIMIT 1
  `).get(projectId, conversationId));
}

// HLE-1: LoopRun / Iteration / Action / Evidence / Decision / Snapshot repository.
// Persistence layer for host/shared-backend/loop-contract.js. Idempotent on
// action_key (UNIQUE) and on (loop_run_id, sequence) for iterations. Legacy
// conversations without a loop_run row fall back to projectLoopRunPartial()
// in loop-contract.js and must NOT be fabricated here.

function persistLoopRun(loopRun) {
  if (!loopRun?.loopRunId || !loopRun?.projectId || !loopRun?.conversationId || !loopRun?.hash) {
    throw new Error('loop_run_persistence_fields_required');
  }
  const tx = db.transaction(() => {
    const existing = db.prepare('SELECT loop_status_hash AS hash FROM loop_runs WHERE loop_run_id=?').get(loopRun.loopRunId);
    if (existing && existing.hash !== loopRun.hash) {
      throw new Error('loop_run_immutable');
    }
    db.prepare(`
      INSERT INTO loop_runs(
        loop_run_id, project_id, conversation_id, task_spec_ref, automation_mode,
        loop_status, loop_status_hash, loop_status_json,
        is_partial, partial_reason, kind, parent_loop_run_id, task_id,
        created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(loop_run_id) DO NOTHING
    `).run(
      loopRun.loopRunId,
      loopRun.projectId,
      loopRun.conversationId,
      loopRun.taskSpecRef || null,
      loopRun.automationMode || null,
      loopRun.loopStatus,
      loopRun.hash,
      JSON.stringify(loopRun),
      loopRun.isPartial ? 1 : 0,
      loopRun.partialReason || null,
      loopRun.kind || 'primary',
      loopRun.parentLoopRunId || null,
      loopRun.taskId || null,
      loopRun.createdAt || new Date().toISOString(),
      loopRun.updatedAt || loopRun.createdAt || new Date().toISOString(),
    );
    return getLoopRun(loopRun.loopRunId);
  });
  return tx();
}

function updateLoopRunStatus(loopRunId, { loopStatus, hash, json, updatedAt }) {
  if (!loopRunId || !loopStatus || !hash) {
    throw new Error('loop_run_status_fields_required');
  }
  const tx = db.transaction(() => {
    const existingRow = db.prepare('SELECT loop_status FROM loop_runs WHERE loop_run_id=?').get(loopRunId);
    if (!existingRow) throw new Error('loop_run_not_found');
    const transition = require('../../vendor/kernel/loop/loop-contract.js').checkLoopStatusTransition(
      existingRow.loop_status,
      loopStatus,
    );
    if (transition instanceof Error) throw transition;
    db.prepare(`
      UPDATE loop_runs SET loop_status=?, loop_status_hash=?, loop_status_json=?, updated_at=?
      WHERE loop_run_id=?
    `).run(loopStatus, hash, json || null, updatedAt || new Date().toISOString(), loopRunId);
    return getLoopRun(loopRunId);
  });
  return tx();
}

function getLoopRun(loopRunId) {
  if (!loopRunId) return null;
  const row = db.prepare('SELECT * FROM loop_runs WHERE loop_run_id=?').get(loopRunId);
  if (!row) return null;
  const record = safeParseJson(row.loop_status_json);
  const {
    normalizeLoopAutomationMode,
    normalizeLoopExecutionIntent,
  } = require('../../vendor/kernel/loop/loop-contract.js');
  return {
    loopRunId: row.loop_run_id,
    projectId: row.project_id,
    conversationId: row.conversation_id,
    taskSpecRef: row.task_spec_ref,
    automationMode: normalizeLoopAutomationMode(row.automation_mode),
    executionIntent: normalizeLoopExecutionIntent(
      record?.executionIntent,
      row.automation_mode,
    ),
    loopStatus: row.loop_status,
    hash: row.loop_status_hash,
    kind: row.kind || 'primary',
    parentLoopRunId: row.parent_loop_run_id || null,
    taskId: row.task_id || null,
    isPartial: !!row.is_partial,
    partialReason: row.partial_reason,
    record,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

// AGENT-CONCURRENCY: resolve a LoopRun by its owning task_id (sub-agent spawn
// needs the parent task's loopRunId; cancel cascade enumerates children).
function getLoopRunByTaskId(taskId) {
  if (!taskId) return null;
  const row = db.prepare('SELECT loop_run_id FROM loop_runs WHERE task_id=? ORDER BY updated_at DESC LIMIT 1').get(taskId);
  if (!row) return null;
  return getLoopRun(row.loop_run_id);
}

// AGENT-CONCURRENCY: enumerate child sub-agent LoopRuns for a parent primary
// LoopRun (used by the cancel cascade).
function getLoopRunsByParentLoopRunId(parentLoopRunId) {
  if (!parentLoopRunId) return [];
  const rows = db
    .prepare(
      `SELECT loop_run_id FROM loop_runs
       WHERE parent_loop_run_id=? AND (kind = 'subagent')
       ORDER BY updated_at ASC`
    )
    .all(parentLoopRunId);
  return rows.map((r) => getLoopRun(r.loop_run_id)).filter(Boolean);
}

function listLoopRunsForConversation(projectId, conversationId, { limit = 50 } = {}) {
  if (!projectId && !conversationId) return [];
  const clauses = [];
  const params = [];
  if (projectId) { clauses.push('project_id=?'); params.push(projectId); }
  if (conversationId) { clauses.push('conversation_id=?'); params.push(conversationId); }
  const rows = db.prepare(`
    SELECT loop_run_id FROM loop_runs
    WHERE ${clauses.join(' AND ')}
    ORDER BY updated_at DESC LIMIT ?
  `).all(...params, limit);
  return rows.map((row) => getLoopRun(row.loop_run_id));
}

function listRunningLoopRuns() {
  return db.prepare(`
    SELECT * FROM loop_runs
    WHERE loop_status = 'running'
    ORDER BY updated_at ASC
  `).all().map((row) => {
    const run = getLoopRun(row.loop_run_id);
    return {
      ...run,
      loopStatusHash: run.hash,
      loopStatusJson: row.loop_status_json,
    };
  });
}

// HLE-C3R: Durable resume resolver. Returns the latest NON-TERMINAL LoopRun
// for a conversation so a multi-turn task reuses one run instead of minting a
// new run every turn. Terminal runs (completed/failed/cancelled) are excluded,
// so a run that a server restart marked failed(recovery_required) is NOT
// silently resumed here — recovery is surfaced through the recovery API.
//
// Resolution is by (projectId, conversationId) only. automationMode is
// deliberately NOT a filter: the closure-plan uniqueness key is
// projectId+conversationId+taskSpecHash, and a task_draft(planned) run must be
// resumable+advanceable by a later task_execute turn (draft -> execute is one
// logical run). 'planned' is included so that first-execution resume can
// advance it to 'running'.
function getActiveLoopRunForConversation(projectId, conversationId) {
  if (!projectId || !conversationId) return null;
  const row = db.prepare(`
    SELECT loop_run_id FROM loop_runs
    WHERE project_id=? AND conversation_id=?
      AND loop_status IN ('planned','running')
      AND (kind IS NULL OR kind = 'primary')
    ORDER BY updated_at DESC LIMIT 1
  `).get(projectId, conversationId);
  if (!row) return null;
  return getLoopRun(row.loop_run_id);
}

function listLoopActions(loopRunId, { limit = 200 } = {}) {
  if (!loopRunId) return [];
  return db.prepare(`
    SELECT * FROM loop_actions
    WHERE loop_run_id=?
    ORDER BY sequence DESC LIMIT ?
  `).all(loopRunId, limit).map(parseLoopActionRow);
}

function isLoopIterationSequenceConflict(err) {
  const msg = String(err && err.message || '');
  return msg.includes('UNIQUE constraint failed')
    && msg.includes('loop_iterations')
    && msg.includes('sequence');
}

function persistLoopIteration(iteration) {
  if (!iteration?.iterationId || !iteration?.loopRunId || !iteration?.hash) {
    throw new Error('loop_iteration_persistence_fields_required');
  }
  if (!Number.isInteger(iteration.sequence) || iteration.sequence < 1) {
    throw new Error('loop_iteration_sequence_invalid');
  }
  const tx = db.transaction(() => {
    const existing = db.prepare('SELECT hash, sequence FROM loop_iterations WHERE iteration_id=?').get(iteration.iterationId);
    if (existing) {
      if (existing.hash !== iteration.hash) {
        throw new Error('loop_iteration_immutable');
      }
      return existing.sequence;
    }
    let effectiveSequence = iteration.sequence;
    const seqOwner = db.prepare(
      'SELECT iteration_id FROM loop_iterations WHERE loop_run_id=? AND sequence=?'
    ).get(iteration.loopRunId, effectiveSequence);
    if (seqOwner && seqOwner.iteration_id !== iteration.iterationId) {
      const nextRow = db.prepare(
        'SELECT COALESCE(MAX(sequence), 0) + 1 AS next_seq FROM loop_iterations WHERE loop_run_id=?'
      ).get(iteration.loopRunId);
      effectiveSequence = nextRow.next_seq;
    }
    db.prepare(`
      INSERT INTO loop_iterations(
        iteration_id, loop_run_id, sequence,
        observed_state_digest, goal_gap_ids_json,
        decision, decision_reason_code, confidence, notes,
        public_conclusion, status, hash, parent_iteration_hash, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(iteration_id) DO NOTHING
    `).run(
      iteration.iterationId,
      iteration.loopRunId,
      effectiveSequence,
      iteration.observedStateDigest || null,
      JSON.stringify(iteration.goalGapIds || []),
      iteration.decision,
      iteration.decisionReasonCode,
      iteration.confidence,
      iteration.notes || null,
      iteration.publicConclusion || null,
      iteration.status,
      iteration.hash,
      iteration.parentIterationHash || null,
      iteration.createdAt,
    );
    if (iteration.proposedAction && iteration.proposedAction.actionId) {
      persistLoopAction({
        ...iteration.proposedAction,
        loopRunId: iteration.loopRunId,
        sequence: effectiveSequence,
        iterationId: iteration.iterationId,
      });
    }
    if (iteration.decision || iteration.decisionReasonCode) {
      const decisionHash = require('../../vendor/kernel/loop/loop-contract.js').stableHash({
        decision: iteration.decision,
        decisionReasonCode: iteration.decisionReasonCode,
        confidence: iteration.confidence,
        notes: iteration.notes,
      });
      persistLoopDecision({
        loopRunId: iteration.loopRunId,
        iterationId: iteration.iterationId,
        decision: iteration.decision,
        decisionReasonCode: iteration.decisionReasonCode,
        confidence: iteration.confidence,
        notes: iteration.notes,
        hash: decisionHash,
      });
    }
    return effectiveSequence;
  });
  // 跨进程 WAL 并发兜底（与 BLOCK-450 task_events 同形）：最多重试 3 次
  for (let attempt = 0; attempt < 3; attempt += 1) {
    try {
      tx();
      break;
    } catch (err) {
      if (isLoopIterationSequenceConflict(err) && attempt < 2) continue;
      throw err;
    }
  }
  return getLoopIteration(iteration.iterationId);
}

function getLoopIteration(iterationId) {
  if (!iterationId) return null;
  const row = db.prepare('SELECT * FROM loop_iterations WHERE iteration_id=?').get(iterationId);
  if (!row) return null;
  return {
    iterationId: row.iteration_id,
    loopRunId: row.loop_run_id,
    sequence: row.sequence,
    observedStateDigest: row.observed_state_digest,
    goalGapIds: safeParseJson(row.goal_gap_ids_json) || [],
    decision: row.decision,
    decisionReasonCode: row.decision_reason_code,
    confidence: row.confidence,
    notes: row.notes,
    publicConclusion: row.public_conclusion,
    status: row.status,
    hash: row.hash,
    parentIterationHash: row.parent_iteration_hash,
    createdAt: row.created_at,
  };
}

function listLoopIterations(loopRunId, { limit = 200 } = {}) {
  if (!loopRunId) return [];
  return db.prepare(`
    SELECT * FROM loop_iterations
    WHERE loop_run_id=?
    ORDER BY sequence DESC LIMIT ?
  `).all(loopRunId, limit).map((row) => ({
    iterationId: row.iteration_id,
    loopRunId: row.loop_run_id,
    sequence: row.sequence,
    observedStateDigest: row.observed_state_digest,
    goalGapIds: safeParseJson(row.goal_gap_ids_json) || [],
    decision: row.decision,
    decisionReasonCode: row.decision_reason_code,
    confidence: row.confidence,
    notes: row.notes,
    publicConclusion: row.public_conclusion,
    status: row.status,
    hash: row.hash,
    parentIterationHash: row.parent_iteration_hash,
    createdAt: row.created_at,
  }));
}

function findLoopIterationByActionKey(actionKey) {
  if (!actionKey) return null;
  const row = db.prepare(`
    SELECT li.* FROM loop_iterations li
    JOIN loop_actions la ON la.iteration_id = li.iteration_id
    WHERE la.action_key=?
    ORDER BY li.sequence DESC LIMIT 1
  `).get(actionKey);
  if (!row) return null;
  return getLoopIteration(row.iteration_id);
}

function persistLoopAction(action) {
  if (!action?.actionId || !action?.actionKey || !action?.hash) {
    throw new Error('loop_action_persistence_fields_required');
  }
  const tx = db.transaction(() => {
    const existing = db.prepare('SELECT action_id FROM loop_actions WHERE action_key=?').get(action.actionKey);
    if (existing && existing.action_id !== action.actionId) {
      throw new Error('loop_action_duplicate_action_key');
    }
    const existingById = db.prepare('SELECT action_key, hash FROM loop_actions WHERE action_id=?').get(action.actionId);
    if (existingById && (existingById.action_key !== action.actionKey || existingById.hash !== action.hash)) {
      throw new Error('loop_action_immutable');
    }
    db.prepare(`
      INSERT INTO loop_actions(
        action_id, action_key, iteration_id, loop_run_id, sequence,
        action_type, tool_id, inputs_json, params_json,
        expected_artifact_kinds_json, attempt, hash, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(action_id) DO NOTHING
    `).run(
      action.actionId,
      action.actionKey,
      action.iterationId || null,
      action.loopRunId,
      action.sequence,
      action.actionType,
      action.toolId || null,
      JSON.stringify(action.inputs || null),
      JSON.stringify(action.params || null),
      JSON.stringify(action.expectedArtifactKinds || []),
      action.attempt || 1,
      action.hash,
      action.createdAt || new Date().toISOString(),
    );
    return getLoopAction(action.actionId);
  });
  return tx.immediate();
}

function getLoopAction(actionId) {
  if (!actionId) return null;
  const row = db.prepare('SELECT * FROM loop_actions WHERE action_id=?').get(actionId);
  if (!row) return null;
  return parseLoopActionRow(row);
}

function getLoopActionByKey(actionKey) {
  if (!actionKey) return null;
  const row = db.prepare('SELECT * FROM loop_actions WHERE action_key=?').get(actionKey);
  if (!row) return null;
  return parseLoopActionRow(row);
}

function parseLoopActionRow(row) {
  return {
    actionId: row.action_id,
    actionKey: row.action_key,
    iterationId: row.iteration_id,
    loopRunId: row.loop_run_id,
    sequence: row.sequence,
    actionType: row.action_type,
    toolId: row.tool_id,
    inputs: safeParseJson(row.inputs_json),
    params: safeParseJson(row.params_json),
    expectedArtifactKinds: safeParseJson(row.expected_artifact_kinds_json) || [],
    attempt: row.attempt,
    hash: row.hash,
    createdAt: row.created_at,
  };
}

function persistLoopEvidence(evidence) {
  if (!evidence?.evidenceId || !evidence?.hash || !evidence?.loopRunId) {
    throw new Error('loop_evidence_persistence_fields_required');
  }
  const tx = db.transaction(() => {
    db.prepare(`
      INSERT INTO loop_evidence(
        evidence_id, loop_run_id, iteration_id, kind, ref,
        summary_digest, parent_evidence_hash, hash, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(evidence_id) DO NOTHING
    `).run(
      evidence.evidenceId,
      evidence.loopRunId,
      evidence.iterationId || null,
      evidence.kind,
      evidence.ref,
      evidence.summaryDigest || null,
      evidence.parentEvidenceHash || null,
      evidence.hash,
      evidence.createdAt || new Date().toISOString(),
    );
    return getLoopEvidence(evidence.evidenceId);
  });
  return tx.immediate();
}

function getLoopEvidence(evidenceId) {
  if (!evidenceId) return null;
  const row = db.prepare('SELECT * FROM loop_evidence WHERE evidence_id=?').get(evidenceId);
  if (!row) return null;
  return {
    evidenceId: row.evidence_id,
    loopRunId: row.loop_run_id,
    iterationId: row.iteration_id,
    kind: row.kind,
    ref: row.ref,
    summaryDigest: row.summary_digest,
    parentEvidenceHash: row.parent_evidence_hash,
    hash: row.hash,
    createdAt: row.created_at,
  };
}

function listLoopEvidence(loopRunId, { limit = 100 } = {}) {
  if (!loopRunId) return [];
  return db.prepare(`
    SELECT * FROM loop_evidence WHERE loop_run_id=?
    ORDER BY created_at DESC LIMIT ?
  `).all(loopRunId, limit).map((row) => ({
    evidenceId: row.evidence_id,
    loopRunId: row.loop_run_id,
    iterationId: row.iteration_id,
    kind: row.kind,
    ref: row.ref,
    summaryDigest: row.summary_digest,
    parentEvidenceHash: row.parent_evidence_hash,
    hash: row.hash,
    createdAt: row.created_at,
  }));
}

function persistLoopDecision(decision) {
  if (!decision?.iterationId || !decision?.loopRunId || !decision?.decision || !decision?.decisionReasonCode) {
    throw new Error('loop_decision_persistence_fields_required');
  }
  const decisionId = decision.decisionId || `dec_${decision.iterationId}`;
  const decisionHash = decision.hash || require('../../vendor/kernel/loop/loop-contract.js').stableHash({
    decision: decision.decision,
    decisionReasonCode: decision.decisionReasonCode,
    confidence: decision.confidence ?? null,
    notes: decision.notes || null,
  });
  const tx = db.transaction(() => {
    db.prepare(`
      INSERT INTO loop_decisions(
        decision_id, iteration_id, loop_run_id, decision,
        decision_reason_code, confidence, notes, hash, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(decision_id) DO NOTHING
    `).run(
      decisionId,
      decision.iterationId,
      decision.loopRunId,
      decision.decision,
      decision.decisionReasonCode,
      decision.confidence ?? null,
      decision.notes || null,
      decisionHash,
      decision.createdAt || new Date().toISOString(),
    );
    return getLoopDecision(decisionId);
  });
  return tx.immediate();
}

function getLoopDecision(decisionId) {
  if (!decisionId) return null;
  const row = db.prepare('SELECT * FROM loop_decisions WHERE decision_id=?').get(decisionId);
  if (!row) return null;
  return {
    decisionId: row.decision_id,
    iterationId: row.iteration_id,
    loopRunId: row.loop_run_id,
    decision: row.decision,
    decisionReasonCode: row.decision_reason_code,
    confidence: row.confidence,
    notes: row.notes,
    hash: row.hash,
    createdAt: row.created_at,
  };
}

function persistLoopSnapshot(snapshot) {
  if (!snapshot?.snapshotId || !snapshot?.loopRunId || !snapshot?.sourceHash) {
    throw new Error('loop_snapshot_persistence_fields_required');
  }
  const tx = db.transaction(() => {
    db.prepare(`
      INSERT INTO loop_state_snapshots(
        snapshot_id, loop_run_id, sequence_at, snapshot_json, source_hash, created_at
      ) VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT(snapshot_id) DO NOTHING
    `).run(
      snapshot.snapshotId,
      snapshot.loopRunId,
      snapshot.sequenceAt,
      JSON.stringify(snapshot.payload || {}),
      snapshot.sourceHash,
      snapshot.createdAt || new Date().toISOString(),
    );
    return getLoopSnapshot(snapshot.snapshotId);
  });
  return tx.immediate();
}

function getLoopSnapshot(snapshotId) {
  if (!snapshotId) return null;
  const row = db.prepare('SELECT * FROM loop_state_snapshots WHERE snapshot_id=?').get(snapshotId);
  if (!row) return null;
  return {
    snapshotId: row.snapshot_id,
    loopRunId: row.loop_run_id,
    sequenceAt: row.sequence_at,
    payload: safeParseJson(row.snapshot_json) || {},
    sourceHash: row.source_hash,
    createdAt: row.created_at,
  };
}

function getLatestLoopSnapshot(loopRunId) {
  if (!loopRunId) return null;
  const row = db.prepare(`
    SELECT * FROM loop_state_snapshots
    WHERE loop_run_id=?
    ORDER BY sequence_at DESC LIMIT 1
  `).get(loopRunId);
  if (!row) return null;
  return getLoopSnapshot(row.snapshot_id);
}

function safeParseJson(value) {
  if (value === null || value === undefined || value === '') return null;
  try {
    return JSON.parse(value);
  } catch {
    return null;
  }
}


  return {
    saveContextCheckpoint,
    getContextCheckpoint,
    listContextCheckpoints,
    getLatestContextCheckpoint,
    persistLoopRun,
    updateLoopRunStatus,
    getLoopRun,
    getLoopRunByTaskId,
    getLoopRunsByParentLoopRunId,
    listLoopRunsForConversation,
    listRunningLoopRuns,
    getActiveLoopRunForConversation,
    listLoopActions,
    persistLoopIteration,
    getLoopIteration,
    listLoopIterations,
    findLoopIterationByActionKey,
    persistLoopAction,
    getLoopAction,
    getLoopActionByKey,
    persistLoopEvidence,
    getLoopEvidence,
    listLoopEvidence,
    persistLoopDecision,
    getLoopDecision,
    persistLoopSnapshot,
    getLoopSnapshot,
    getLatestLoopSnapshot,
  };
}

module.exports = { createLoopLedger };

