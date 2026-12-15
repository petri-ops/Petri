'use strict';

/**
 * agent-task-lifecycle.js — W5-02/W5-04（repair-roadmap-2026-12-07）。
 *
 * 进程内 agent 任务 owner 登记表：loop 启动点 register，终态/finally unregister。
 * 两个消费方：
 *  ① stale-running 对账器扩扫 tasks 时，本进程有 owner 的行一律不动（活循环保护，
 *     与 tool-job-lifecycle-registry 的 activeToolJobs 同语义）；
 *  ② 启动清扫（sweepInterruptedRunningTasks）已按 owner_instance 过滤，本表为其
 *     进程内补充面——同进程内 loop 泄漏（catch 吞错滞留 running）由对账器兜底。
 * Map 形态便于诊断（taskId → startedAt）；零依赖、永不 throw。
 */

/** @type {Map<string, number>} */
const activeAgentTasks = new Map();

function registerAgentTaskOwner(taskId) {
  if (taskId) activeAgentTasks.set(String(taskId), Date.now());
}

function unregisterAgentTaskOwner(taskId) {
  if (taskId) activeAgentTasks.delete(String(taskId));
}

function hasActiveAgentTaskOwner(taskId) {
  return taskId ? activeAgentTasks.has(String(taskId)) : false;
}

function activeAgentTaskCount() {
  return activeAgentTasks.size;
}

module.exports = {
  activeAgentTasks,
  registerAgentTaskOwner,
  unregisterAgentTaskOwner,
  hasActiveAgentTaskOwner,
  activeAgentTaskCount,
};
