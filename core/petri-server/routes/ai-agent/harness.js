'use strict';

/**
 * routes/ai-agent/harness.js — Harness v2 后台任务可观测只读端点。
 *
 * GET /api/ai/agent/task/:taskId/harness
 *   投影 task_events + loop 账本 + harness checkpoint + plan：阶段/迭代/产物验证/
 *   审批分级/失败解释/是否可续跑。仅归属用户可读；无副作用。
 */

const agentTaskStore = require('../../agent-task-store');
const { buildHarnessRunSummary } = require('../../helpers/harness/run-summary');

module.exports = {
  register(app) {
    app.get('/api/ai/agent/task/:taskId/harness', (req, res) => {
      const userId = req.user && req.user.id;
      if (!userId) return res.status(401).json({ ok: false, error: 'unauthorized' });
      let task;
      try {
        task = agentTaskStore.getAgentTask(req.params.taskId);
      } catch (error) {
        return res.status(500).json({ ok: false, error: String((error && error.message) || error) });
      }
      if (!task) return res.status(404).json({ ok: false, error: 'not_found' });
      if (task.user_id && task.user_id !== userId) return res.status(403).json({ ok: false, error: 'forbidden' });
      try {
        return res.json(buildHarnessRunSummary({ task }));
      } catch (error) {
        return res.status(500).json({ ok: false, error: String((error && error.message) || error) });
      }
    });
  },
};
