// agent-task retry policy/stats — extracted from agent-task-store.js (2026-12-22 LARGE-FILE-OPT)
'use strict';

// Retry policy configuration by error type
const RETRY_POLICY = {
  network_timeout: { maxRetries: 3, backoff: 'exponential', baseDelay: 1000 },
  rate_limit: { maxRetries: 5, backoff: 'linear', delay: 5000 },
  model_overloaded: { maxRetries: 3, backoff: 'exponential', baseDelay: 2000 },
  internal_error: { maxRetries: 2, backoff: 'constant', delay: 1000 },
};

// Retry statistics — per-task isolation (BLOCK-10 S-006).
// Previously a module-level singleton that mixed every concurrent task's
// retry counters; now keyed by task_id so each agent loop carries its own
// counters and `resetRetryStats(taskId)` can scope the reset.
const retryStats = new Map();

function _ensureRetryStatsOrphaned(taskId) {
  let entry = retryStats.get(taskId);
  if (!entry) {
    entry = {
      totalRetries: 0,
      successfulRetries: 0,
      failedRetries: 0,
      byErrorType: {
        network_timeout: { attempts: 0, successes: 0 },
        rate_limit: { attempts: 0, successes: 0 },
        model_overloaded: { attempts: 0, successes: 0 },
        internal_error: { attempts: 0, successes: 0 },
      },
    };
    retryStats.set(taskId, entry);
  }
  return entry;
}

/**
 * Detect error type from error message
 * @param {string|Error} error
 * @returns {string|null}
 */
function detectErrorType(error) {
  const message = String((error && typeof error === 'object' && error.message) || error || '').toLowerCase();
  if (message.includes('timeout') || message.includes('timed out') || message.includes('network')) {
    return 'network_timeout';
  }
  if (message.includes('rate limit') || message.includes('rate_limit') || message.includes('too many requests')) {
    return 'rate_limit';
  }
  if (message.includes('overloaded') || message.includes('model busy') || message.includes('server busy')) {
    return 'model_overloaded';
  }
  if (message.includes('internal') || message.includes('500') || message.includes('server error')) {
    return 'internal_error';
  }
  return null;
}

/**
 * Calculate delay with exponential backoff and jitter
 * @param {number} attempt - Current attempt number (0-indexed)
 * @param {object} policy - Retry policy for this error type
 * @returns {number} Delay in milliseconds
 */
function calculateBackoffDelay(attempt, policy) {
  let baseDelay;

  if (policy.backoff === 'exponential') {
    baseDelay = policy.baseDelay * Math.pow(2, attempt);
  } else if (policy.backoff === 'linear') {
    baseDelay = policy.delay;
  } else {
    baseDelay = policy.delay || policy.baseDelay || 1000;
  }

  // Add jitter (±25%) to prevent thundering herd
  const jitter = baseDelay * 0.25 * (Math.random() * 2 - 1);
  return Math.floor(baseDelay + jitter);
}

/**
 * Check if an error is retryable
 * @param {string|Error} error
 * @returns {boolean}
 */
function isRetryableError(error) {
  return detectErrorType(error) !== null;
}

/**
 * Get retry policy for an error
 * @param {string|Error} error
 * @returns {object|null}
 */
function getRetryPolicy(error) {
  const errorType = detectErrorType(error);
  return errorType ? RETRY_POLICY[errorType] : null;
}

/**
 * Check if more retries are allowed for an error
 * @param {number} currentRetryCount
 * @param {string|Error} error
 * @returns {boolean}
 */
function canRetry(currentRetryCount, error) {
  const policy = getRetryPolicy(error);
  return policy !== null && currentRetryCount < policy.maxRetries;
}

/**
 * Get next retry delay in milliseconds
 * @param {number} currentRetryCount
 * @param {string|Error} error
 * @returns {number}
 */
function getNextRetryDelay(currentRetryCount, error) {
  const policy = getRetryPolicy(error);
  if (!policy) return 0;
  return calculateBackoffDelay(currentRetryCount, policy);
}

/**
 * Calculate next retry timestamp
 * @param {number} currentRetryCount
 * @param {string|Error} error
 * @returns {Date}
 */
function getNextRetryTime(currentRetryCount, error) {
  const delay = getNextRetryDelay(currentRetryCount, error);
  return new Date(Date.now() + delay);
}

// W5-08（2026-12-07）：recordRetryAttempt 随 scheduleAgentTaskRetry 死入口移除（唯一调用方）；
// 读取面 getRetryStats 保留（导出消费面不回退）。

/**
 * Get retry statistics for a specific task. If taskId is omitted, returns
 * aggregated stats across all known tasks (back-compat for any external
 * caller that had been relying on the pre-S-006 singleton).
 * @param {string} [taskId]
 * @returns {object}
 */
function getRetryStats(taskId) {
  if (taskId) {
    const stats = retryStats.get(taskId);
    if (!stats) {
      return {
        totalRetries: 0,
        successfulRetries: 0,
        failedRetries: 0,
        byErrorType: {
          network_timeout: { attempts: 0, successes: 0 },
          rate_limit: { attempts: 0, successes: 0 },
          model_overloaded: { attempts: 0, successes: 0 },
          internal_error: { attempts: 0, successes: 0 },
        },
        retrySuccessRate: 0,
      };
    }
    return {
      ...stats,
      retrySuccessRate:
        stats.totalRetries > 0
          ? (stats.successfulRetries / stats.totalRetries) * 100
          : 0,
    };
  }
  // aggregate over all known tasks
  const agg = {
    totalRetries: 0,
    successfulRetries: 0,
    failedRetries: 0,
    byErrorType: {
      network_timeout: { attempts: 0, successes: 0 },
      rate_limit: { attempts: 0, successes: 0 },
      model_overloaded: { attempts: 0, successes: 0 },
      internal_error: { attempts: 0, successes: 0 },
    },
  };
  for (const stats of retryStats.values()) {
    agg.totalRetries += stats.totalRetries;
    agg.successfulRetries += stats.successfulRetries;
    agg.failedRetries += stats.failedRetries;
    for (const errorType of Object.keys(stats.byErrorType)) {
      agg.byErrorType[errorType].attempts += stats.byErrorType[errorType].attempts;
      agg.byErrorType[errorType].successes += stats.byErrorType[errorType].successes;
    }
  }
  return {
    ...agg,
    retrySuccessRate:
      agg.totalRetries > 0
        ? (agg.successfulRetries / agg.totalRetries) * 100
        : 0,
  };
}

/**
 * Reset retry statistics for a specific task (or all tasks if taskId is omitted).
 * @param {string} [taskId]
 */
function resetRetryStats(taskId) {
  if (taskId) {
    retryStats.delete(taskId);
    return;
  }
  retryStats.clear();
}


module.exports = {
  RETRY_POLICY,
  retryStats,
  _ensureRetryStatsOrphaned,
  detectErrorType,
  calculateBackoffDelay,
  isRetryableError,
  getRetryPolicy,
  canRetry,
  getNextRetryDelay,
  getNextRetryTime,
  getRetryStats,
  resetRetryStats
};
