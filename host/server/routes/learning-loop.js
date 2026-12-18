'use strict';

/**
 * routes/learning-loop.js — UPG-P2-03 Learning loop 本地 API（opt-in / 人工批准 / 版本评测）。
 *
 * GET  /api/harness/learning-loop              状态：隐私 opt-in、候选、评测版本、incidents/lessons 计数
 * POST /api/harness/learning-loop/opt-in       显式开启/关闭本地轨迹采集（默认关）
 * POST /api/harness/learning-loop/candidates/:id/approve  人工批准候选
 * POST /api/harness/learning-loop/candidates/:id/publish  发布（仅已批准；写 dataDir/learning-loop/published）
 */

const express = require('express');
const dbMod = require('../db');
const loop = require('../helpers/learning/learning-loop');

function dataDir() {
  try { return require('../../shared-backend/core/data-paths').resolveDataDir(); } catch {
    return process.env.PETRI_LOCAL_DATA_DIR || process.cwd();
  }
}

module.exports = function registerLearningLoopRoutes(app) {
  app.get('/api/harness/learning-loop', (_req, res) => {
    try {
      const dir = dataDir();
      let incidents = 0;
      let lessons = 0;
      try {
        const sqlite = dbMod.getDatabase();
        incidents = (sqlite.prepare('SELECT COUNT(*) AS n FROM incidents').get() || {}).n || 0;
        lessons = (sqlite.prepare('SELECT COUNT(*) AS n FROM lessons').get() || {}).n || 0;
      } catch { /* 表未建时计数保持 0 */ }
      const reports = loop.listEvalReports(dir);
      return res.json({
        ok: true,
        privacy: loop.readPrivacyState(dir),
        privacyPromise: loop.verifyPrivacyPromise({ dataDir: dir }),
        candidates: loop.listCandidates(dir),
        evalReports: reports.map((r) => ({ version: r.version, suite: r.suite, score: r.score, passed: r.passed, total: r.total, recordedAt: r.recordedAt })),
        incidents,
        lessons,
      });
    } catch (error) {
      return res.status(500).json({ ok: false, error: String((error && error.message) || error) });
    }
  });

  app.post('/api/harness/learning-loop/opt-in', express.json({ limit: '8kb' }), (req, res) => {
    const optIn = req.body && req.body.optIn === true;
    try {
      return res.json({ ok: true, ...loop.setCaptureOptIn(dataDir(), optIn) });
    } catch (error) {
      return res.status(500).json({ ok: false, error: String((error && error.message) || error) });
    }
  });

  app.post('/api/harness/learning-loop/candidates/:id/approve', express.json({ limit: '8kb' }), (req, res) => {
    const approvedBy = (req.user && req.user.id) || (req.body && req.body.approvedBy) || 'owner';
    const result = loop.approveCandidate(dataDir(), req.params.id, { approvedBy });
    if (!result.ok) {
      const status = result.error === 'candidate_not_found' ? 404 : 400;
      return res.status(status).json(result);
    }
    return res.json(result);
  });

  app.post('/api/harness/learning-loop/candidates/:id/publish', express.json({ limit: '64kb' }), (req, res) => {
    const content = req.body && typeof req.body.content === 'string' ? req.body.content : null;
    const result = loop.publishCandidate(dataDir(), req.params.id, { content });
    if (!result.ok) {
      const status = result.error === 'candidate_not_found' ? 404 : (result.error === 'human_approval_required' ? 409 : 400);
      return res.status(status).json(result);
    }
    return res.json(result);
  });
};
