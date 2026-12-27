import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const ROOT = path.resolve('.');
const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'petri-voice-iso-'));
process.env.PETRI_LOCAL_DATA_DIR = tmpDir;
process.env.LOCAL_DATA_DIR = tmpDir;
process.env.PETRI_DB_PATH = path.join(tmpDir, 'petri.db');

const Database = require('better-sqlite3');
const bootDb = new Database(process.env.PETRI_DB_PATH);
for (const file of fs.readdirSync(path.join(ROOT, 'src', 'migrations')).filter((n) => n.endsWith('.sql')).sort()) {
  bootDb.exec(fs.readFileSync(path.join(ROOT, 'src', 'migrations', file), 'utf8'));
}
bootDb.close();

const dbMod = require('../server/db');
const { getOrCreateActiveConversation } = require('../server/helpers/storage/conversations');
const sqlite = dbMod.getDatabase();

test.after(() => {
  try { sqlite.close(); } catch { /* ignore */ }
  fs.rmSync(tmpDir, { recursive: true, force: true });
});

test('UI-799: voice-panel conversation is isolated from main lookup/fallback unless allowVoicePanel=true', () => {
  const nowMain = '2026-12-25T15:00:00.000Z';
  const nowVoice = '2026-12-25T15:10:00.000Z';

  sqlite.prepare(
    'INSERT INTO copilot_conversations(id, user_id, title, status, last_page, project_id, origin, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?)'
  ).run('conv_main', 'u1', '主对话', 'active', 'desktop-project', 'p1', null, nowMain, nowMain);

  sqlite.prepare(
    'INSERT INTO copilot_conversations(id, user_id, title, status, last_page, project_id, origin, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?)'
  ).run('conv_voice', 'u1', '语音对话', 'active', 'desktop-project', 'p1', 'voice-panel', nowVoice, nowVoice);

  // 主会话回退 lookup（即使语音会话 updated_at 更新）绝不得选中 voice-panel
  const fallback = getOrCreateActiveConversation('u1', { projectId: 'p1' });
  assert.equal(fallback.id, 'conv_main');

  // 主路径显式传 voice-panel id 但未置 allowVoicePanel → 拒绝复用，回退主对话
  const blockedExplicit = getOrCreateActiveConversation('u1', {
    projectId: 'p1',
    conversationId: 'conv_voice',
  });
  assert.equal(blockedExplicit.id, 'conv_main');

  // 语音通道显式传 voice-panel id 且 allowVoicePanel=true → 精确定位 voice-panel
  const allowedVoice = getOrCreateActiveConversation('u1', {
    projectId: 'p1',
    conversationId: 'conv_voice',
    allowVoicePanel: true,
  });
  assert.equal(allowedVoice.id, 'conv_voice');
  assert.equal(allowedVoice.origin, 'voice-panel');
});

test('UI-799 / UI-813: ai-conversations route allowlists origin=voice-panel, isolates default GET list, and supports explicit ?origin=voice-panel reload', () => {
  const src = fs.readFileSync(path.resolve('server/routes/ai-conversations.js'), 'utf8');
  assert.match(src, /NOT IN \('federation-delegation', 'voice-panel'\)/);
  assert.match(src, /req\.body\.origin === 'voice-panel'/);
  assert.match(src, /req\.query\.origin === 'voice-panel'/);
  assert.match(src, /if \(voiceOnly\) where\.push\("origin='voice-panel'"\)/);
  const chatSrc = fs.readFileSync(path.resolve('server/routes/ai-agent/chat.js'), 'utf8');
  assert.match(chatSrc, /allowVoicePanel:\s*Boolean\(context && context\.voiceReplyMode === true\)/);
});
