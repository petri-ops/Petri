/**
 * helpers/conversations.js — CONVERSATIONS_v1 + AUTO_TITLE_v1 + TOPIC_SHIFT_v1
 *
 * Extracted from server.js. Pure module: depends on ../db, uuid, and
 * process.env.DEEPSEEK_API_KEY (for auto-title and topic-shift).
 *
 * Public API:
 *   getOrCreateActiveConversation(userId, hint)
 *   appendMessageToConversation(conversationId, role, content, meta)
 *   _maybeAutoTitleConversation(conversationId, userId)  (async fire-and-forget)
 *   _maybeDetectTopicShift(conversationId, userId)       (async, returns null|{shifted, reason})
 */

const dbMod = require('../../db');
const sqlite = dbMod.getDatabase();
const {v4: uuidv4} = require('uuid');
const logger = require('../../../vendor/kernel-adapters/lib/logger.js');

// One-time table create + migrations (idempotent)
sqlite.exec(`
  CREATE TABLE IF NOT EXISTS copilot_conversations (
    id TEXT PRIMARY KEY,
    user_id TEXT NOT NULL,
    title TEXT NOT NULL DEFAULT '新对话',
    status TEXT NOT NULL DEFAULT 'active',
    last_page TEXT,
    project_id TEXT,
    message_count INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_conv_user ON copilot_conversations(user_id, status, updated_at DESC);
  CREATE INDEX IF NOT EXISTS idx_conv_project ON copilot_conversations(user_id, project_id, status, updated_at DESC);

  CREATE TABLE IF NOT EXISTS copilot_messages (
    id TEXT PRIMARY KEY,
    conversation_id TEXT NOT NULL,
    role TEXT NOT NULL,
    content TEXT NOT NULL,
    meta_json TEXT,
    ts TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_msg_conv_ts ON copilot_messages(conversation_id, ts ASC);
  -- post-H9 K2 / K-12：会话消息复合索引 (conversation_id, ts, id)。
  -- 原只有 (conversation_id, ts ASC)：同 ts 的 fork 场景（全部消息同一时间戳）
  -- 需回表排序，补 id 作稳定 tiebreaker，与游标分页顺序一致。
  -- 注意：SQLite 不允许把伪列 rowid 写进 CREATE INDEX（实测 "no such column: rowid"），
  -- 故用真实主键 id。幂等 IF NOT EXISTS；本文件仍是 copilot_* 唯一 DDL 通道。
  -- 注：task_events(task_id, seq) 复合索引已由 BLOCK-106 P2 在 agent-task-store.js:302 建立，
  -- 不在此重复创建（该文件不建 task_events 表，越通道 CREATE INDEX 会在表缺席时抛错）。
  CREATE INDEX IF NOT EXISTS idx_msg_conv_ts_id ON copilot_messages(conversation_id, ts ASC, id);
`);
try { sqlite.exec('ALTER TABLE copilot_messages ADD COLUMN task_id TEXT'); } catch { /* W4-17 重复列幂等：存量库已加列即跳过 */ }
try { sqlite.exec('ALTER TABLE memory_vectors ADD COLUMN conversation_id TEXT'); } catch { /* W4-17 重复列幂等 */ }
try { sqlite.exec('ALTER TABLE memory_vectors ADD COLUMN project_id TEXT'); } catch { /* W4-17 重复列幂等 */ }
try { sqlite.exec('ALTER TABLE copilot_conversations ADD COLUMN project_id TEXT'); } catch { /* W4-17 重复列幂等 */ }
try { sqlite.exec('CREATE INDEX IF NOT EXISTS idx_conv_project ON copilot_conversations(user_id, project_id, status, updated_at DESC)'); } catch { /* W4-17 幂等索引：IF NOT EXISTS 双保险，失败仅限瞬时锁，下次 boot 重试 */ }
try { sqlite.exec('CREATE INDEX IF NOT EXISTS idx_memvec_project ON memory_vectors(user_id, project_id, ts DESC)'); } catch { /* W4-17 幂等索引 */ }
try {
  sqlite.exec(`
    UPDATE memory_vectors
    SET project_id = (
      SELECT c.project_id FROM copilot_conversations c
      WHERE c.id = memory_vectors.conversation_id
    )
    WHERE project_id IS NULL
      AND conversation_id IS NOT NULL
      AND EXISTS (
        SELECT 1 FROM copilot_conversations c
        WHERE c.id = memory_vectors.conversation_id
          AND c.project_id IS NOT NULL
      )
  `);
} catch { /* W4-17 回填幂等：按 project_id IS NULL 过滤，重跑安全 */ }
try { sqlite.exec('ALTER TABLE copilot_conversations ADD COLUMN last_topic_shift_at TEXT'); } catch { /* W4-17 重复列幂等 */ }
try { sqlite.exec('ALTER TABLE copilot_conversations ADD COLUMN last_topic_shift_reason TEXT'); } catch { /* W4-17 重复列幂等 */ }
try { sqlite.exec('ALTER TABLE copilot_conversations ADD COLUMN parent_id TEXT'); } catch { /* W4-17 重复列幂等 */ }
try { sqlite.exec('ALTER TABLE copilot_conversations ADD COLUMN branch_color TEXT'); } catch { /* W4-17 重复列幂等 */ }
// BLOCK-88 P2（D3）— 会话来源标记：'federation-delegation'=访客工程师委托专用会话
//（默认视图隔离的判定列；additive 零迁移，宿主本地会话恒 NULL）。
try { sqlite.exec('ALTER TABLE copilot_conversations ADD COLUMN origin TEXT'); } catch { /* W4-17 重复列幂等 */ }

// BLOCK-95 B2 — 会话级 rolling compaction 存储（视图层投影；copilot_messages 原文永不动）。
// covers_rowid：已折叠为摘要的最大 copilot_messages.rowid；其余消息原样参与 LLM 视图。
try {
  sqlite.exec(`
    CREATE TABLE IF NOT EXISTS conversation_compaction (
      conversation_id TEXT PRIMARY KEY,
      user_id TEXT NOT NULL,
      summary TEXT NOT NULL,
      covers_rowid INTEGER NOT NULL,
      covers_count INTEGER NOT NULL,
      source_tokens INTEGER NOT NULL DEFAULT 0,
      model TEXT,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
  `);
} catch { /* W4-17 幂等建表：IF NOT EXISTS，失败仅限瞬时锁，下次 boot 重试 */ }

/** UI-404 — 会话标题查询（智能体详情面板「父会话」标注数据源）。 */
function getConversationTitle(conversationId) {
  if (!conversationId) return null;
  try {
    const row = sqlite.prepare('SELECT title FROM copilot_conversations WHERE id=?').get(String(conversationId));
    return row ? String(row.title || '') : null;
  } catch {
    return null;
  }
}

function _newConvId() { return 'conv_' + uuidv4().slice(0, 12); }
function _newMsgId() { return 'msg_' + uuidv4().slice(0, 12); }

function getOrCreateActiveConversation(userId, hint) {
  // BLOCK-88 P2（D3）— 复用路径恒排除联邦委托会话（origin 标记）；
  // UI-799 — 同时排除语音独立面板会话（origin='voice-panel'），仅当调用方显式传
  // conversationId 且 allowVoicePanel=true 时才允许定位到该语音会话，杜绝主↔语音互窜。
  const notFed = "(origin IS NULL OR origin != 'federation-delegation')";
  const notIsolated = "(origin IS NULL OR origin NOT IN ('federation-delegation', 'voice-panel'))";
  const allowVoicePanel = Boolean(hint && hint.allowVoicePanel === true);
  const projectId = hint && hint.projectId ? String(hint.projectId) : null;
  if (hint && hint.conversationId) {
    const explicitFilter = allowVoicePanel ? notFed : notIsolated;
    const row = projectId
      ? sqlite.prepare("SELECT * FROM copilot_conversations WHERE id=? AND user_id=? AND status='active' AND project_id=? AND " + explicitFilter).get(hint.conversationId, userId, projectId)
      : sqlite.prepare("SELECT * FROM copilot_conversations WHERE id=? AND user_id=? AND status='active' AND COALESCE(project_id, '')='' AND " + explicitFilter).get(hint.conversationId, userId);
    if (row) return row;
  }
  const recent = projectId
    ? sqlite.prepare("SELECT * FROM copilot_conversations WHERE user_id=? AND status='active' AND project_id=? AND " + notIsolated + " ORDER BY updated_at DESC LIMIT 1").get(userId, projectId)
    : sqlite.prepare("SELECT * FROM copilot_conversations WHERE user_id=? AND status='active' AND COALESCE(project_id, '')='' AND " + notIsolated + " ORDER BY updated_at DESC LIMIT 1").get(userId);
  if (recent) return recent;

  const id = _newConvId();
  const now = new Date().toISOString();
  const title = (hint && hint.titleHint) || '新对话';
  sqlite.prepare('INSERT INTO copilot_conversations(id, user_id, title, status, last_page, project_id, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?)')
    .run(id, userId, title, 'active', (hint && hint.page) || null, projectId, now, now);
  return sqlite.prepare('SELECT * FROM copilot_conversations WHERE id=?').get(id);
}

/**
 * BLOCK-88 P2（D3）— 联邦委托专用会话：访客工程师的每次委托开全新会话，
 * 永不复用宿主活跃会话（85 双真机验收登记缺口「委托未开独立会话」的修复面）。
 * origin='federation-delegation' 供会话列表默认视图隔离（ai-conversations 路由）。
 */
function createFederatedDelegationConversation(userId, identity, titleHint, projectId) {
  const id = _newConvId();
  const now = new Date().toISOString();
  const name = (identity && identity.displayName) || '协作工程师';
  const excerpt = String(titleHint || '').replace(/\s+/g, ' ').trim().slice(0, 30);
  const title = `来自${name}的委托${excerpt ? '：' + excerpt : ''}`.slice(0, 100);
  // BLOCK-88 P3（D4）：授权项目的委托落项目绑定（workspace_* project_required 自此可达）
  const pid = projectId ? String(projectId) : null;
  sqlite.prepare('INSERT INTO copilot_conversations(id, user_id, title, status, last_page, project_id, origin, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?)')
    .run(id, userId, title, 'active', null, pid, 'federation-delegation', now, now);
  return sqlite.prepare('SELECT * FROM copilot_conversations WHERE id=?').get(id);
}

function appendMessageToConversation(conversationId, role, content, meta, taskId) {
  if (!conversationId || !content) return null;
  const id = _newMsgId();
  const ts = new Date().toISOString();
  sqlite.prepare('INSERT INTO copilot_messages(id, conversation_id, role, content, meta_json, task_id, ts) VALUES (?,?,?,?,?,?,?)')
    .run(id, conversationId, role, String(content).slice(0, 30000), JSON.stringify(meta || {}), taskId || null, ts);
  sqlite.prepare('UPDATE copilot_conversations SET message_count = message_count + 1, updated_at=?, last_page=COALESCE(?, last_page) WHERE id=?')
    .run(ts, (meta && meta.page) || null, conversationId);
  return id;
}

// ============================================================
// AUTO_TITLE_v1
// ============================================================
async function _maybeAutoTitleConversation(conversationId, userId) {
  if (!conversationId || !userId) return;
  try {
    const conv = sqlite.prepare('SELECT id, title, message_count, origin FROM copilot_conversations WHERE id=? AND user_id=?').get(conversationId, userId);
    if (!conv) return;
    // BLOCK-88 P2（D3）— 联邦委托会话标题即归属展示面（「来自工程师 X 的委托」），
    // 自动改名会把它洗成普通模型标题（实机 P3b 抓真）→ 直接跳过。
    if (conv.origin === 'federation-delegation') return;
    const isDefaultTitle = !conv.title
      || conv.title === '新对话'
      || /^\[[^\]]+\]/.test(conv.title)
      || conv.title.length > 24;
    if (!isDefaultTitle) return;
    if ((conv.message_count || 0) < 2) return;
    const msgs = sqlite.prepare('SELECT role, content FROM copilot_messages WHERE conversation_id=? ORDER BY ts ASC LIMIT 4').all(conversationId);
    if (!msgs || msgs.length < 2) return;
    const userBits = msgs.filter(m => m.role === 'user').map(m => String(m.content || '').slice(0, 200)).join(' / ');
    const assistantBits = msgs.filter(m => m.role === 'assistant').map(m => String(m.content || '').replace(/```[\s\S]*?```/g, '').slice(0, 300)).join(' / ');
    if (!userBits) return;

    const prompt = '基于以下用户提问和助手回答，生成一个 6 到 12 个字的中文短标题，概括对话核心。不要标点，不要引号，直接输出标题文本。\n\n用户：' + userBits + '\n助手：' + assistantBits;
    const { callModelTask } = require('../model/model-tasks');
    const result = await callModelTask({
      role: 'summary',
      messages: [
        {role:'system', content:'你只输出标题文本，不超过 12 个汉字，不带任何标点。'},
        {role:'user', content: prompt},
      ],
      temperature: 0.3,
      maxTokens: 32,
      telemetry: { userId, conversationId, kind: 'conversation_title' },
    });
    let title = result.text;
    title = title.replace(/^[\s"\u201c\u201d''\u300c\u300d]+|[\s"\u201c\u201d''\u300c\u300d]+$/g, '');
    title = title.replace(/[\r\n]/g, ' ').slice(0, 18);
    if (!title) return;

    const conv2 = sqlite.prepare('SELECT title FROM copilot_conversations WHERE id=?').get(conversationId);
    if (!conv2) return;
    const stillDefault = !conv2.title
      || conv2.title === '新对话'
      || /^\[[^\]]+\]/.test(conv2.title)
      || conv2.title.length > 24;
    if (!stillDefault) return;
    sqlite.prepare('UPDATE copilot_conversations SET title=?, updated_at=? WHERE id=?').run(title, new Date().toISOString(), conversationId);
    logger.info('[auto-title] conv=' + conversationId + ' → ' + title);
  } catch (e) {
    logger.warn('[auto-title] failed:', e && e.message || e);
  }
}

// ============================================================
// TOPIC_SHIFT_v1
// ============================================================
const _TOPIC_CHECK_EVERY = 5;
const _TOPIC_COOLDOWN_MS = 60 * 60 * 1000;
// BLOCK-110 P1 — Jev 直替双闸门：校准初值在注册表 decision-thresholds('topic-shift')，
// 运行时经 getPointRuntime('topic-shift').gates 解析（配置文件 gates patch 可热调，
// BLOCK-116 W2/BK-05）；校准默认不再以本地常量第二真相存在。

async function _maybeDetectTopicShift(conversationId, userId) {
  if (!conversationId || !userId) return null;
  try {
    const conv = sqlite.prepare('SELECT id, message_count, last_topic_shift_at FROM copilot_conversations WHERE id=? AND user_id=?').get(conversationId, userId);
    if (!conv) return null;
    if ((conv.message_count || 0) < _TOPIC_CHECK_EVERY * 2) return null;
    if ((conv.message_count || 0) % _TOPIC_CHECK_EVERY !== 0) return null;
    if (conv.last_topic_shift_at) {
      const ts = Date.parse(conv.last_topic_shift_at);
      if (Date.now() - ts < _TOPIC_COOLDOWN_MS) return null;
    }

    // BLOCK-110 P1 — Jev noul 直替（PoC，双阈值三区间；D-A：state 仅最近 6 条对话）。
    // 阈值初值来自中文校准（acceptance/block-110/calibration.json，gate.passed）：
    //   noul ≥0.85 → 切换；≤0.50 → 未切换（直替成立，不再走大模型）；
    //   中间带 → 回退大模型路径复核（三区间回退语义）。
    // Jev 降级（缺 key/网络/校验失败）一律回退大模型路径——决策 API 不做单点故障。
    // 杀开关：PETRI_JEV_TOPIC_SHIFT=0 整体停用（回退现行为）。
    if (process.env.PETRI_JEV_TOPIC_SHIFT !== '0') {
      try {
        const jevGates = require('../decision/decision-config').getPointRuntime('topic-shift').gates
          || { yes: 0.85, no: 0.5 }; // 防御兜底（注册表缺键时维持校准初值）
        const { askDecision } = require('../decision/decision-api');
        const jevRecent = sqlite.prepare('SELECT role, content FROM copilot_messages WHERE conversation_id=? ORDER BY ts DESC LIMIT 6').all(conversationId);
        if (jevRecent && jevRecent.length >= 4) {
          jevRecent.reverse();
          const jEarlier = jevRecent.slice(0, jevRecent.length - 3).map(m => m.role + ': ' + String(m.content || '').slice(0, 200)).join('\n');
          const jLatest = jevRecent.slice(-3).map(m => m.role + ': ' + String(m.content || '').slice(0, 200)).join('\n');
          const outcome = await askDecision({
            meta: { point: 'topic-shift' },
            state: `之前的对话：\n${jEarlier}\n\n刚刚的对话：\n${jLatest}`,
            questions: {
              topic_shift: {
                type: 'noul',
                instructions: '「刚刚的对话」是否明显切换到了与「之前的对话」完全不同的新话题？同一话题的延续、追问或细节扩展不算切换。模糊不清按否。',
              },
            },
          });
          if (outcome.ok) {
            const noul = outcome.answers.topic_shift && outcome.answers.topic_shift.noul;
            if (typeof noul === 'number' && noul >= jevGates.yes) {
              const reason = `Jev 判定话题切换（noul=${noul.toFixed(2)}）`.slice(0, 60);
              sqlite.prepare('UPDATE copilot_conversations SET last_topic_shift_at=?, last_topic_shift_reason=? WHERE id=?')
                .run(new Date().toISOString(), reason, conversationId);
              logger.info('[topic-shift][jev] conv=' + conversationId + ' → ' + reason);
              return { shifted: true, reason };
            }
            if (typeof noul === 'number' && noul <= jevGates.no) {
              return null; // Jev 明确判「未切换」——直替成立，不再走大模型
            }
            // 中间带 (NO, YES)：落入下方大模型路径复核
          }
          // Jev 降级（!ok）：落入下方大模型路径
        }
      } catch (e) {
        logger.warn('[topic-shift][jev] failed → 大模型路径:', e && e.message || e);
      }
    }

    const recent = sqlite.prepare('SELECT role, content FROM copilot_messages WHERE conversation_id=? ORDER BY ts DESC LIMIT 12').all(conversationId);
    if (!recent || recent.length < 6) return null;
    recent.reverse();
    const earlier = recent.slice(0, recent.length - 4).map(m => m.role + ': ' + String(m.content || '').slice(0, 200)).join('\n');
    const latest = recent.slice(-4).map(m => m.role + ': ' + String(m.content || '').slice(0, 200)).join('\n');
    if (!earlier || !latest) return null;

    const { callModelTask, parseJsonText } = require('../model/model-tasks');
    const result = await callModelTask({
      role: 'summary',
      messages: [
        {role:'system', content:'你判断对话是否换了主题。只回答 JSON：{"shifted":true|false,"reason":"≤30字"}。如果近期对话明显在讨论一个**与之前完全不同**的新话题（不是同主题的延伸），shifted=true；否则 false。模糊不清就 false。'},
        {role:'user', content:'之前的对话：\n' + earlier + '\n\n刚刚的对话：\n' + latest},
      ],
      temperature: 0.1,
      maxTokens: 100,
      responseFormat: {type: 'json_object'},
      telemetry: { userId, conversationId, kind: 'topic_shift' },
    });
    const parsed = parseJsonText(result.text);
    if (!parsed || !parsed.shifted) return null;
    const reason = String(parsed.reason || '话题已切换').slice(0, 60);
    sqlite.prepare('UPDATE copilot_conversations SET last_topic_shift_at=?, last_topic_shift_reason=? WHERE id=?')
      .run(new Date().toISOString(), reason, conversationId);
    logger.info('[topic-shift] conv=' + conversationId + ' → ' + reason);
    return {shifted: true, reason};
  } catch (e) {
    logger.warn('[topic-shift] failed:', e && e.message || e);
    return null;
  }
}

// BLOCK-49: 按 taskId 读取最近一条 assistant 消息——wait_agent 终态摘要数据源
//（agent-runner 会话持久化时把 taskId 写入 copilot_messages.task_id）
function getAssistantMessageByTaskId(taskId) {
  if (!taskId) return null;
  try {
    return sqlite.prepare(
      "SELECT content, ts FROM copilot_messages WHERE task_id = ? AND role = 'assistant' ORDER BY ts DESC, id DESC LIMIT 1"
    ).get(String(taskId)) || null;
  } catch {
    return null;
  }
}

module.exports = {
  getOrCreateActiveConversation,
  createFederatedDelegationConversation,
  appendMessageToConversation,
  getAssistantMessageByTaskId,
  getConversationTitle,
  _maybeAutoTitleConversation,
  _maybeDetectTopicShift,
};
