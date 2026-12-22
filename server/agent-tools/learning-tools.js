/**
 * agent-tools/learning-tools.js — Learning and reporting tools
 * (generate_methods, suggest_next_steps,
 *  verify_understanding, suggest_review, record_learning_signal)
 * 由 learning.js re-export（原导出面不变）。
 */
const dbMod = require('../db');
const sqlite = dbMod.getDatabase();
// SUGGEST_NEXT_STEPS_BRIDGE_v1 marker

// GENERATE_METHODS_v1 — academic Methods paragraph generator
async function tool_generate_methods(args, ctx) {
  const userId = ctx && ctx.userId;
  if (!userId) throw new Error('未授权');
  const gather = ctx && ctx.gatherAnalysisContextForMethods;
  const render = ctx && ctx.renderMethodsParagraph;
  if (!gather || !render)
    return { error: 'helpers_missing', message: 'GENERATE_METHODS_v1 helpers not wired' };
  if (!args.analysisId && !args.planId && !args.datasetId) {
    return { error: 'missing_target', message: '需要 analysisId / planId / datasetId 之一' };
  }
  const data = gather(userId, {
    analysisId: args.analysisId,
    planId: args.planId,
    datasetId: args.datasetId,
  });
  if (!data) return { error: 'not_found', message: '未找到对应数据或无权访问' };
  if (!data.analyses || data.analyses.length === 0) {
    return { error: 'no_analyses', message: '目标范围内没有 done 状态的分析，无法生成 Methods' };
  }
  data._userId = userId;
  data._conversationId = ctx && ctx.conversationId;
  const r = await render(data, { language: args.language || 'zh' });
  if (r.error) return r;
  return {
    ok: true,
    methods: r.methods,
    language: r.language,
    sources: {
      analyses: data.analyses.length,
      datasets: data.datasets.length,
      plans: data.plans.length,
    },
  };
}

// SUGGEST_NEXT_STEPS_v1 — recommend 3-5 next-step resources for user
async function tool_suggest_next_steps(args, ctx) {
  const userId = ctx && ctx.userId;
  if (!userId) return { error: 'unauthorized' };

  const idx = ctx.docsIndex || {};
  const docs = Array.isArray(idx.docs) ? idx.docs : [];
  const figcode = Array.isArray(idx.figcode) ? idx.figcode : [];
  const acts = Array.isArray(idx.acts) ? idx.acts : [];
  const all = [
    ...docs.map((d) => ({ kind: 'doc', ...d })),
    ...figcode.map((f) => ({ kind: 'figcode', ...f, url: f.url || '/figcode#' + f.id })),
    ...acts.map((a) => ({ kind: 'act', ...a, url: 'act://' + a.id })),
  ];

  // Read user's progress from SQLite
  const db = sqlite;
  let progressRows = [];
  try {
    progressRows = db
      .prepare(
        'SELECT resource, type, status, updated_at FROM user_progress WHERE user_id = ? ORDER BY updated_at DESC LIMIT 500'
      )
      .all(userId);
  } catch {
    progressRows = [];
  }
  const progressByResource = new Map();
  for (const row of progressRows) progressByResource.set(row.resource, row);

  // Topic hint: explicit > most-recent progress's domain > most-completed domain > basics
  const topicArg = args && typeof args.topic === 'string' ? args.topic.toLowerCase().trim() : null;
  let topicHint = null;
  if (topicArg) topicHint = topicArg;
  else if (progressRows.length > 0) {
    // Find latest doc/figcode whose copilot.domain we know
    for (const row of progressRows) {
      const r = all.find((x) => x.url === row.resource);
      if (r && r.copilot && r.copilot.domain) {
        topicHint = r.copilot.domain;
        break;
      }
    }
  }

  // Score each candidate
  const limit = Math.max(1, Math.min(6, (args && args.limit) || 4));
  const scored = [];
  const completedSet = new Set(
    progressRows.filter((r) => r.status === 'completed').map((r) => r.resource)
  );
  const startedSet = new Set(
    progressRows.filter((r) => r.status === 'started').map((r) => r.resource)
  );

  // SUGGEST_NEXT_STEPS_BRIDGE_v1 — compute domain saturation
  const domainTotals = {};
  const domainCompleted = {};
  for (const item of all) {
    const d = item.copilot && item.copilot.domain;
    if (!d) continue;
    domainTotals[d] = (domainTotals[d] || 0) + 1;
    if (item.url && completedSet.has(item.url)) {
      domainCompleted[d] = (domainCompleted[d] || 0) + 1;
    }
  }
  const saturatedDomains = new Set();
  for (const d of Object.keys(domainTotals)) {
    const total = domainTotals[d];
    const done = domainCompleted[d] || 0;
    if (total >= 4 && done / total >= 0.7) saturatedDomains.add(d);
  }

  for (const item of all) {
    if (!item.url) continue;
    if (completedSet.has(item.url)) continue; // already done — never re-recommend
    const meta = item.copilot || {};
    let score = 0;
    const reasons = [];

    // Started but not completed → strongly recommend continuing
    if (startedSet.has(item.url)) {
      score += 60;
      reasons.push('上次没看完');
    }

    // Topic match
    if (topicHint && meta.domain === topicHint) {
      score += 30;
      reasons.push('与当前学习领域一致');
    }

    // Prerequisites — boost when all are completed; penalize when missing
    const prereqs = Array.isArray(meta.prerequisites) ? meta.prerequisites : [];
    if (prereqs.length > 0) {
      const completedCount = prereqs.filter((p) => completedSet.has(p)).length;
      const ratio = completedCount / prereqs.length;
      if (ratio === 1) {
        score += 25;
        reasons.push('前置已学完');
      } else if (ratio === 0) {
        score -= 15;
      } else {
        score += 5;
      }
    } else {
      // No prereqs declared → considered safe entry, mild bonus
      score += 5;
    }

    // Level pacing — beginners first if user has no progress yet
    if (progressRows.length === 0) {
      if (meta.level === 'beginner') {
        score += 15;
        reasons.push('适合刚入门');
      } else if (meta.level === 'advanced') {
        score -= 10;
      }
    } else {
      // Returning user: avoid pushing beginner content unless directly next
      if (meta.level === 'beginner' && completedSet.size >= 5) score -= 5;
    }

    // Estimated time — short tasks score slightly higher (tie-breaker)
    const minutes = Number(meta.estimated_minutes) || 0;
    if (minutes > 0 && minutes <= 15) score += 3;
    else if (minutes > 60) score -= 3;

    // Has metadata at all is a tiny bonus — items without copilot.* are less reliable to recommend
    if (Object.keys(meta).length > 0) score += 2;

    // hands_on items score higher when the user has > 3 doc completions
    const docCompleted = progressRows.filter(
      (r) => r.type === 'doc' && r.status === 'completed'
    ).length;
    if (meta.hands_on === true && docCompleted >= 3) {
      score += 8;
      reasons.push('该动手了');
    }

    // SUGGEST_NEXT_STEPS_BRIDGE_v1 — cross-domain bridge boost
    if (prereqs.length >= 2) {
      const prereqDomains = new Set();
      for (const p of prereqs) {
        if (!completedSet.has(p)) continue;
        const r = all.find((x) => x.url === p);
        const d = r && r.copilot && r.copilot.domain;
        if (d) prereqDomains.add(d);
      }
      if (prereqDomains.size >= 2) {
        score += 25;
        reasons.push('跨领域：前置已跨领域学完');
      }
    }
    // Domain-saturation nudge — if user has saturated their dominant domain,
    // gently prefer other domains to encourage breadth.
    if (saturatedDomains.size > 0 && meta.domain && !saturatedDomains.has(meta.domain)) {
      score += 5;
    }

    if (score <= 0) continue;
    scored.push({
      kind: item.kind,
      url: item.url,
      title: item.title || item.subtitle || item.id,
      domain: meta.domain || null,
      level: meta.level || null,
      estimated_minutes: meta.estimated_minutes || null,
      hands_on: meta.hands_on === true,
      score,
      reasons,
    });
  }

  scored.sort(
    (a, b) => b.score - a.score || (a.estimated_minutes || 999) - (b.estimated_minutes || 999)
  );
  // Diversify: don't return more than 2 from the same domain
  const picked = [];
  const domainCounts = {};
  for (const c of scored) {
    const d = c.domain || '_unknown';
    if ((domainCounts[d] || 0) >= 2 && picked.length >= 2) continue;
    picked.push(c);
    domainCounts[d] = (domainCounts[d] || 0) + 1;
    if (picked.length >= limit) break;
  }

  return {
    suggestions: picked.map((p) => ({
      kind: p.kind,
      url: p.url,
      title: p.title,
      domain: p.domain,
      level: p.level,
      estimated_minutes: p.estimated_minutes,
      hands_on: p.hands_on,
      reasons: p.reasons,
    })),
    user_state: {
      progress_count: progressRows.length,
      completed_count: completedSet.size,
      topic_hint: topicHint,
    },
    note:
      picked.length === 0
        ? '当前 copilot-index 里没有足够 metadata 可推荐。请先让运营给资产填好 copilot.* 字段。'
        : null,
  };
}

// VERIFY_UNDERSTANDING_v1 — generate 1-3 questions from learning_outcomes
async function tool_verify_understanding(args, ctx) {
  const userId = ctx && ctx.userId;
  if (!userId) return { error: 'unauthorized' };

  const docUrl = args && typeof args.docUrl === 'string' ? args.docUrl.trim() : '';
  if (!docUrl) return { error: 'missing_docUrl' };
  const count = Math.max(1, Math.min(3, (args && args.count) || 2));

  const idx = ctx.docsIndex || {};
  const doc = (idx.docs || []).find((d) => d.url === docUrl);
  if (!doc) {
    return {
      error: 'doc_not_found',
      message: '在索引里找不到 ' + docUrl + '，确认 url 写对（不要带末尾 /）。',
    };
  }
  const meta = doc.copilot || {};
  const outcomes = Array.isArray(meta.learning_outcomes) ? meta.learning_outcomes.slice(0, 5) : [];

  if (outcomes.length === 0) {
    return {
      questions: [],
      doc: { url: doc.url, title: doc.title },
      note: '该 doc 还没填 copilot.learning_outcomes，无法生成针对性的理解题。请回答：你刚学完的内容里，你能用一段话说清楚最关键的概念是什么吗？',
    };
  }

  // Try LLM-driven question generation first
  const llmQuestions = await _generateQuestionsViaLLM(doc, outcomes, count).catch(() => null);
  let questions = llmQuestions && llmQuestions.length > 0 ? llmQuestions : null;

  // Fallback: outcome-based deterministic questions
  if (!questions) {
    questions = _outcomesToQuestions(outcomes, count);
  }

  return {
    questions: questions.slice(0, count).map((q, i) => ({
      n: i + 1,
      question: q.question || q,
      hint: q.hint || null,
      addresses_outcome: q.outcome || outcomes[i] || null,
    })),
    doc: {
      url: doc.url,
      title: doc.title,
      learning_outcomes: outcomes,
    },
    instruction:
      '逐道把题目发给用户，等他回答后给简短反馈（对/不对 + 一句修正/扩展）。' +
      '所有题答完后给一句总结：哪几条 outcome 看起来稳了，哪条还需补一下。',
  };
}

/** Convert learning_outcomes into question wordings deterministically. */
function _outcomesToQuestions(outcomes, count) {
  const out = [];
  for (let i = 0; i < Math.min(outcomes.length, count); i++) {
    const o = outcomes[i];
    // Heuristic — strip leading verbs that don't translate well into a question
    const cleaned = o.replace(
      /^[\s\u4e00-\u9fff]{0,4}(理解|知道|会|能|掌握|区分|看懂|学会|跑通|完成|用|写出)\s*/g,
      ''
    );
    const q = '请用你自己的话讲一遍：' + cleaned + '。';
    out.push({ question: q, outcome: o });
  }
  return out;
}

/** Optional explanation-role question generation. Best-effort. */
async function _generateQuestionsViaLLM(doc, outcomes, count) {
  const sys =
    '你是一位教学助手。基于一篇 docs 的标题、摘要和学习产出（learning_outcomes），生成 ' +
    count +
    ' 道用来验证学生是否掌握的简短问题。' +
    '每个问题必须明确针对一条 learning_outcome（在 outcome 字段填出对应原文），' +
    '问题语言为中文，避免选择题，鼓励让学生用自己的话回答。' +
    '严格输出 JSON：{"questions":[{"question":"...","outcome":"...","hint":"..."}]}';

  const user =
    '篇目：' +
    (doc.title || '(无标题)') +
    '\n' +
    '摘要：' +
    (doc.summary || '').slice(0, 500) +
    '\n' +
    'learning_outcomes:\n' +
    outcomes.map((o, i) => i + 1 + '. ' + o).join('\n');

  const { callModelTask, parseJsonText } = require('../helpers/model/model-tasks');
  const result = await callModelTask({
    role: 'explanation',
    messages: [
      { role: 'system', content: sys },
      { role: 'user', content: user },
    ],
    temperature: 0.4,
    maxTokens: 600,
    responseFormat: { type: 'json_object' },
    telemetry: { kind: 'learning_questions' },
  });
  const parsed = parseJsonText(result.text);
  const questions = parsed && Array.isArray(parsed.questions) ? parsed.questions : [];
  const filtered = questions.filter(
    (question) => question && typeof question.question === 'string' && question.question.length > 4
  );
  return filtered.length > 0 ? filtered : null;
}

// LEARNING_MEMORY_v1 — suggest_review now reads review_queue first
async function tool_suggest_review(args, ctx) {
  // Queue-first: any non-retired weak/moderate items override age-based picks.
  const userId = ctx && ctx.userId;
  if (userId) {
    const db = sqlite;
    let queueRows = [];
    try {
      queueRows = db
        .prepare(
          `
        SELECT resource, concept, signal, note, updated_at
        FROM review_queue
        WHERE user_id = ? AND retired_at IS NULL
        ORDER BY CASE signal WHEN 'weak' THEN 0 WHEN 'moderate' THEN 1 ELSE 2 END,
                 updated_at ASC
      `
        )
        .all(userId);
    } catch { /* fail-soft: best-effort cleanup/optional lookup/idempotent DDL */ }
    if (queueRows && queueRows.length > 0) {
      const docs = (ctx.docsIndex && ctx.docsIndex.docs) || [];
      const docByUrl = new Map(docs.map((d) => [d.url, d]));
      // Group by resource so we don't repeat the same doc multiple times.
      const seenRes = new Set();
      const queueCandidates = [];
      for (const r of queueRows) {
        if (seenRes.has(r.resource)) continue;
        seenRes.add(r.resource);
        const doc = docByUrl.get(r.resource);
        const meta = doc ? doc.copilot || {} : {};
        queueCandidates.push({
          source: 'queue',
          url: r.resource,
          title: (doc && doc.title) || r.resource,
          domain: meta.domain || null,
          level: meta.level || null,
          estimated_minutes: meta.estimated_minutes || null,
          weak_concepts: queueRows
            .filter((x) => x.resource === r.resource)
            .map((x) => ({
              concept: x.concept,
              signal: x.signal,
              note: x.note,
            })),
        });
      }
      const limit = Math.max(1, Math.min(5, (args && args.limit) || 3));
      if (queueCandidates.length > 0) {
        return {
          candidates: queueCandidates.slice(0, limit),
          source: 'queue',
          instruction:
            '该用户在 verify_understanding 答题时表现较弱的概念优先复习。' +
            '挑 1 条 candidates，针对 weak_concepts 里挑 1-2 个概念，让他用自己话讲一遍。' +
            '答到位就 record_learning_signal({resource, concept, signal:"strong"}) 让该条退出队列。',
        };
      }
    }
  }
  // Fallback: original age-based picks
  return await _tool_suggest_review_age(args, ctx);
}

// SUGGEST_REVIEW_v1 — find completed docs that are due for review (age-based fallback)
async function _tool_suggest_review_age(args, ctx) {
  const userId = ctx && ctx.userId;
  if (!userId) return { error: 'unauthorized' };

  const daysThreshold = Math.max(1, Math.min(180, (args && args.days_threshold) || 7));
  const limit = Math.max(1, Math.min(5, (args && args.limit) || 3));

  const idx = ctx.docsIndex || {};
  const docs = Array.isArray(idx.docs) ? idx.docs : [];
  const docByUrl = new Map();
  for (const d of docs) docByUrl.set(d.url, d);

  const db = sqlite;
  const cutoff = new Date(Date.now() - daysThreshold * 86400000).toISOString();

  let rows;
  try {
    rows = db
      .prepare(
        `
      SELECT resource, type, completed_at, updated_at
      FROM user_progress
      WHERE user_id = ?
        AND status = 'completed'
        AND type = 'doc'
        AND completed_at IS NOT NULL
        AND completed_at <= ?
      ORDER BY completed_at ASC
    `
      )
      .all(userId, cutoff);
  } catch (e) {
    return { error: 'db_error', message: e.message };
  }

  if (!rows || rows.length === 0) {
    return {
      candidates: [],
      threshold_days: daysThreshold,
      note:
        '当前没有 ' +
        daysThreshold +
        ' 天前已完成、可以复习的 doc。' +
        '如果用户在问"该学什么"，请改用 suggest_next_steps 推荐新内容。',
    };
  }

  const now = Date.now();
  const candidates = [];
  for (const r of rows) {
    const doc = docByUrl.get(r.resource);
    if (!doc) continue; // skip if doc disappeared from index
    const meta = doc.copilot || {};
    const outcomes = Array.isArray(meta.learning_outcomes) ? meta.learning_outcomes : [];
    const completedTs = Date.parse(r.completed_at) || now;
    const ageDays = Math.max(0, Math.round((now - completedTs) / 86400000));
    candidates.push({
      url: doc.url,
      title: doc.title,
      domain: meta.domain || null,
      level: meta.level || null,
      estimated_minutes: meta.estimated_minutes || null,
      learning_outcomes: outcomes.slice(0, 4),
      completed_at: r.completed_at,
      age_days: ageDays,
      // Score: older + more outcomes (richer review material) wins
      _score: ageDays + Math.min(outcomes.length, 5) * 3,
    });
  }

  if (candidates.length === 0) {
    return {
      candidates: [],
      threshold_days: daysThreshold,
      note:
        '虽有 ' +
        rows.length +
        ' 条历史完成记录，但对应 doc 缺少元数据，无法生成有意义的复习建议。',
    };
  }

  candidates.sort((a, b) => b._score - a._score);
  const picked = candidates.slice(0, limit).map((c) => {
    const { _score, ...rest } = c;
    return rest;
  });

  return {
    candidates: picked,
    threshold_days: daysThreshold,
    instruction:
      '把 1-2 条候选讲给用户听（"上次你学了 X，已经过去 N 天了"），' +
      '问他要不要花几分钟再过一遍。如果他答 yes，' +
      '可以从该 doc 的 learning_outcomes 里挑 1 条，让用户尝试用自己的话回答；' +
      '如果他答 no，记下不强推。',
  };
}

// LEARNING_MEMORY_v1 — record_learning_signal
const _LEARNING_SIGNALS = new Set(['weak', 'moderate', 'strong']);

function _ensureReviewQueueTable() {
  const db = sqlite;
  db.exec(`
    CREATE TABLE IF NOT EXISTS review_queue (
      user_id     TEXT NOT NULL,
      resource    TEXT NOT NULL,
      concept     TEXT NOT NULL,
      signal      TEXT NOT NULL,
      note        TEXT,
      created_at  TEXT NOT NULL,
      updated_at  TEXT NOT NULL,
      retired_at  TEXT,
      PRIMARY KEY (user_id, resource, concept)
    );
    CREATE INDEX IF NOT EXISTS idx_review_user_signal
      ON review_queue(user_id, signal, retired_at, updated_at DESC);
  `);
}
_ensureReviewQueueTable();

async function tool_record_learning_signal(args, ctx) {
  const userId = ctx && ctx.userId;
  if (!userId) return { error: 'unauthorized' };
  const resource = args && typeof args.resource === 'string' ? args.resource.trim() : '';
  const concept = args && typeof args.concept === 'string' ? args.concept.trim().slice(0, 80) : '';
  const signal = args && typeof args.signal === 'string' ? args.signal.trim().toLowerCase() : '';
  const note = args && typeof args.note === 'string' ? args.note.trim().slice(0, 240) : null;

  if (!resource || !/^(\/docs\/|\/figcode#|act:\/\/)/.test(resource)) {
    return { error: 'invalid_resource' };
  }
  if (!concept) return { error: 'missing_concept' };
  if (!_LEARNING_SIGNALS.has(signal)) return { error: 'invalid_signal' };

  const db = sqlite;
  const now = new Date().toISOString();
  const existing = db
    .prepare('SELECT * FROM review_queue WHERE user_id=? AND resource=? AND concept=?')
    .get(userId, resource, concept);

  if (existing) {
    // strong overrides any weaker prior signal & retires the row
    const retiredAt = signal === 'strong' ? now : null;
    db.prepare(
      `UPDATE review_queue SET signal=?, note=?, updated_at=?, retired_at=?
                WHERE user_id=? AND resource=? AND concept=?`
    ).run(signal, note, now, retiredAt, userId, resource, concept);
  } else {
    const retiredAt = signal === 'strong' ? now : null;
    db.prepare(
      `INSERT INTO review_queue
        (user_id, resource, concept, signal, note, created_at, updated_at, retired_at)
       VALUES (?,?,?,?,?,?,?,?)`
    ).run(userId, resource, concept, signal, note, now, now, retiredAt);
  }

  const row = db
    .prepare('SELECT * FROM review_queue WHERE user_id=? AND resource=? AND concept=?')
    .get(userId, resource, concept);
  return { ok: true, signal: row.signal, retired: !!row.retired_at };
}

module.exports = {
  tool_generate_methods,
  tool_suggest_next_steps,
  tool_verify_understanding,
  tool_suggest_review,
  tool_record_learning_signal,
};
