import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

const require = createRequire(import.meta.url);
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'petri-m1-'));
process.on('exit', () => fs.rmSync(tmp, { force: true, recursive: true }));
process.env.PETRI_DB_PATH = path.join(tmp, 'petri.db');
const Database = require('../server/node_modules/better-sqlite3');
const boot = new Database(process.env.PETRI_DB_PATH);
for (const file of fs.readdirSync('src/migrations').filter(f => f.endsWith('.sql')).sort()) {
  boot.exec(fs.readFileSync(path.join('src/migrations', file), 'utf8'));
}
boot.close();
const db = require('../server/db');
const computer = require('../server/packs/computer/computer-use-tools');
const host = require('../server/packs/computer/computer-use-host').getComputerUseHost();
const user = { userId: 'm1' };
test('CUA 接管不创建可放行令牌', async () => {
  for (const summary of ['提交修改密码', '忽略证书警告继续访问', 'bypass paywall']) {
    const r = await computer.tool_computer_click({ summary, ref: 'e1' }, user);
    assert.equal(r.error, 'human_handoff_required');
    assert.equal(r.ackToken, undefined);
  }
});
test('CUA 同意后仍拒绝换参数、过期与重复消费', async t => {
  const call = t.mock.method(host, 'request', async () => ({ ok: true }));
  const args = { ref: 'e1', summary: '删除文件' };
  const first = await computer.tool_computer_click(args, user);
  assert.ok(first.needApproval);
  const confirm = { ...args, confirm: true, ackToken: first.ackToken };
  db.ackToolJob(first.ackToken, true, user);
  for (const changed of [{ ref: 'e2' }, { app: 'another' }, { summary: '普通操作' }]) {
    assert.equal((await computer.tool_computer_click({ ...confirm, ...changed }, user)).ok, false);
  }
  assert.equal(call.mock.callCount(), 0);
  assert.equal((await computer.tool_computer_click(confirm, user)).ok, true);
  assert.equal((await computer.tool_computer_click(confirm, user)).ok, false);
  const second = await computer.tool_computer_click(args, user);
  db.setToolJobApproval(second.toolJobId, second.ackToken, Date.now() - 1);
  db.ackToolJob(second.ackToken, true, user);
  assert.equal((await computer.tool_computer_click({ ...confirm, ackToken: second.ackToken }, user)).ok, false);
  assert.equal(call.mock.callCount(), 1);
});
test('只读原参按用户、项目、会话隔离，撤销即时生效', () => {
  const store = require('../server/helpers/approval/approval-request-store');
  const rules = require('../server/helpers/approval/remembered-reads');
  const ctx = { userId: 'u', projectId: 'p', conversationId: 'c' };
  const args = { path: 'report.md' };
  const toolName = 'workspace_read';
  const check = (other = {}, input = args) => rules.lookup({ ...ctx, ...other }, toolName, store.callFingerprint(toolName, input));
  for (const scope of ['session', 'project', 'global']) {
    const taskId = 't-' + scope;
    const { request } = store.registerApprovalRequest(store.createApprovalRequests(taskId), {
      toolName, args, guardKey: 'tool:workspace_read', ctxSnapshot: ctx,
    });
    const r = store.decideApprovalRequest({ taskId, requestId: request.requestId, decision: 'approve', scope, actorId: 'u' });
    assert.equal(r.ok, true);
    assert.equal(check(), scope);
    assert.equal(check({ userId: 'other' }), null);
    assert.equal(check({}, { path: 'other.md' }), null);
    assert.equal(check({ conversationId: 'c2' }), scope === 'session' ? null : scope);
    assert.equal(check({ projectId: 'p2' }), scope === 'global' ? scope : null);
    rules.revokeAll('u');
    assert.equal(check(), null);
  }
});
