/**
 * test/upg-p1-04-model-routing-cost.test.mjs — UPG-P1-04 模型路由与成本账本 HK-01 门禁。
 *
 * 覆盖：任务响应缓存（命中/未命中/错误不缓存/禁用透传）、taskKind→角色路由
 * （plan 强模型、execute/summary 便宜模型）、主失败→回退成功、成本估算（含缓存读价）、
 * 任务账本聚合（taskId 归因/成本口径/listRecentTaskUsage）、Golden 证据门禁。
 */
import { describe, it, after } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'petri-upg-p104-'));
process.env.PETRI_DB_PATH = path.join(tmpRoot, 'petri.db');
process.env.PETRI_LOCAL_DATA_DIR = path.join(tmpRoot, 'data');
const Database = require(path.join(ROOT, 'node_modules', 'better-sqlite3'));
const boot = new Database(process.env.PETRI_DB_PATH);
const migrationsDir = path.join(ROOT, 'src', 'migrations');
for (const f of fs.readdirSync(migrationsDir).filter((x) => x.endsWith('.sql')).sort()) {
  boot.exec(fs.readFileSync(path.join(migrationsDir, f), 'utf8'));
}
boot.close();

const { ModelGateway } = require(path.join(ROOT, 'core/shared-backend/llm-providers/model-gateway.js'));
const { callModelTask, roleForTaskKind, getModelTaskCacheStats, clearModelTaskCache } = require(path.join(ROOT, 'core/petri-server/helpers/model/model-tasks.js'));
const { resolveTaskRoute, describeTaskRoutes } = require(path.join(ROOT, 'core/petri-server/helpers/model/task-routing.js'));
const { estimateCostCNY, recordAiUsage, summarizeTaskUsage, listRecentTaskUsage } = require(path.join(ROOT, 'core/petri-server/helpers/ai-usage.js'));

after(() => {
  try { fs.rmSync(tmpRoot, { recursive: true, force: true }); } catch { /* Windows handle delay */ }
});

describe('任务响应缓存（callModelTask）', () => {
  it('相同 role/messages/参数命中缓存；不同输入透传；禁用缓存绕过', async () => {
    clearModelTaskCache();
    let calls = 0;
    const gateway = { async chat() { calls += 1; return { choices: [{ message: { role: 'assistant', content: `reply-${calls}` } }] }; } };
    const base = { role: 'summary', messages: [{ role: 'user', content: '同一段摘要输入' }], temperature: 0.2, maxTokens: 200, telemetry: { userId: 'u-cache' }, gateway };
    const first = await callModelTask(base);
    const second = await callModelTask(base);
    assert.equal(calls, 1, '第二次命中缓存不外呼');
    assert.equal(first.cached, false);
    assert.equal(second.cached, true);
    assert.equal(second.text, first.text);

    const other = await callModelTask({ ...base, messages: [{ role: 'user', content: '另一段摘要输入' }] });
    assert.equal(calls, 2, '不同输入不命中');
    assert.equal(other.cached, false);

    const noCache = await callModelTask({ ...base, telemetry: { userId: 'u-cache', cache: false } });
    assert.equal(calls, 3, 'cache:false 必须透传');
    assert.equal(noCache.cached, false);
    const stats = getModelTaskCacheStats();
    assert.equal(stats.hits, 1);
    assert.ok(stats.entries >= 2);
  });

  it('错误响应不缓存（下一次仍外呼并可恢复）', async () => {
    clearModelTaskCache();
    let calls = 0;
    const gateway = {
      async chat() {
        calls += 1;
        if (calls === 1) return { error: 'http_error', message: 'busy' };
        return { choices: [{ message: { role: 'assistant', content: 'recovered' } }] };
      },
    };
    const base = { role: 'summary', messages: [{ role: 'user', content: '错误重试输入' }], telemetry: { userId: 'u-err' }, gateway };
    const err = await callModelTask(base);
    assert.equal(err.error, 'http_error');
    const ok = await callModelTask(base);
    assert.equal(calls, 2, '错误不写入缓存');
    assert.equal(ok.error, undefined);
    assert.equal(ok.text, 'recovered');
    assert.equal(ok.cached, false);
  });
});

describe('任务级路由与回退', () => {
  function makeGateway() {
    const calls = [];
    const strong = { async chat(_k, body) { calls.push({ provider: 'strong', model: body.model }); return { choices: [{ message: { role: 'assistant', content: 'strong-reply' } }] }; } };
    const cheap = { async chat(_k, body) { calls.push({ provider: 'cheap', model: body.model }); return { choices: [{ message: { role: 'assistant', content: 'cheap-reply' } }] }; } };
    const settings = {
      model_profiles: [
        { id: 'strong-p', label: 'Strong', provider: 'strong', model: 'strong-model', capabilities: ['tools'] },
        { id: 'cheap-p', label: 'Cheap', provider: 'cheap', model: 'cheap-model', capabilities: ['tools'] },
      ],
      model_role_bindings: { chat: 'strong-p', planner: 'strong-p', agent: 'cheap-p', summary: 'cheap-p', report: 'strong-p', explanation: 'cheap-p', vision: 'cheap-p', embedding: 'cheap-p' },
      model_fallback_enabled: true,
      model_fallback_bindings: { summary: ['strong-p'] },
    };
    const gateway = new ModelGateway({ getSettings: () => settings, getCredential: () => 'k', getProvider: (n) => (n === 'strong' ? strong : cheap) });
    return { gateway, calls };
  }

  it('taskKind 映射：plan→planner 强模型；execute/summary→agent/summary 便宜模型', async () => {
    assert.equal(roleForTaskKind('plan'), 'planner');
    assert.equal(roleForTaskKind('execute'), 'agent');
    assert.equal(roleForTaskKind('summary'), 'summary');
    const { gateway, calls } = makeGateway();
    const plan = resolveTaskRoute('plan', { gateway });
    const exec = resolveTaskRoute('execute', { gateway });
    const sum = resolveTaskRoute('summary', { gateway });
    assert.equal(plan.ok, true);
    assert.equal(plan.primary.model, 'strong-model');
    assert.equal(exec.primary.model, 'cheap-model');
    assert.equal(sum.primary.model, 'cheap-model');
    assert.equal(sum.fallbacks[0].model, 'strong-model');
    assert.equal(describeTaskRoutes({ gateway }).explanation.primary.model, 'cheap-model');

    const p = await callModelTask({ taskKind: 'plan', messages: [{ role: 'user', content: 'p' }], telemetry: { userId: 'u', cache: false }, gateway });
    const s = await callModelTask({ taskKind: 'summary', messages: [{ role: 'user', content: 's' }], telemetry: { userId: 'u', cache: false }, gateway });
    assert.equal(p.text, 'strong-reply');
    assert.equal(s.text, 'cheap-reply');
    assert.deepEqual(calls, [{ provider: 'strong', model: 'strong-model' }, { provider: 'cheap', model: 'cheap-model' }]);
  });

  it('路由失败可回退：主 503 → 备用成功并带 modelRouting 溯源', async () => {
    const seq = [];
    const failing = { async chat() { seq.push('fail'); return { error: 'http_error', message: 'busy', status: 503 }; } };
    const ok = { async chat() { seq.push('ok'); return { choices: [{ message: { role: 'assistant', content: 'fallback-reply' } }] }; } };
    const gateway = new ModelGateway({
      getSettings: () => ({
        model_profiles: [
          { id: 'fail-p', label: 'Fail', provider: 'failing', model: 'expensive', capabilities: ['tools'] },
          { id: 'ok-p', label: 'Backup', provider: 'ok', model: 'cheap-backup', capabilities: ['tools'] },
        ],
        model_role_bindings: { summary: 'fail-p' },
        model_fallback_enabled: true,
        model_fallback_bindings: { summary: ['ok-p'] },
      }),
      getCredential: () => 'k',
      getProvider: (n) => (n === 'failing' ? failing : ok),
    });
    const result = await callModelTask({ taskKind: 'summary', messages: [{ role: 'user', content: 'fallback' }], telemetry: { userId: 'u', cache: false }, gateway });
    assert.deepEqual(seq, ['fail', 'ok']);
    assert.equal(result.error, undefined);
    assert.equal(result.text, 'fallback-reply');
    assert.equal(result.response.modelRouting.fallbackFrom, 'fail-p');
    assert.equal(result.response.modelRouting.profileId, 'ok-p');
    assert.equal(result.response.modelRouting.role, 'summary');
  });
});

describe('任务级成本账本与成本估算', () => {
  it('estimateCostCNY：缓存读按 cacheHit 价计', () => {
    assert.equal(estimateCostCNY('deepseek-chat', 1_000_000, 1_000_000, 0), 8.5);
    assert.equal(estimateCostCNY('deepseek-chat', 1_000_000, 1_000_000, 500_000), 8.3);
    assert.equal(estimateCostCNY('unknown-model', 1_000_000, 0), 0.5);
  });

  it('summarizeTaskUsage / listRecentTaskUsage：taskId 归因、缓存/成本口径、partial 诚实标注', () => {
    recordAiUsage({ userId: 'u-task', taskId: 'task-ledger-a', kind: 'agent_iter', model: 'deepseek-chat', provider: 'deepseek', promptTokens: 1000, completionTokens: 500, cacheReadTokens: 400, latencyMs: 1200, costCny: 0.01, costStatus: 'estimated' });
    recordAiUsage({ userId: 'u-task', taskId: 'task-ledger-a', kind: 'summary', model: 'deepseek-flash', provider: 'deepseek', promptTokens: 200, completionTokens: 100, latencyMs: 300 });
    recordAiUsage({ userId: 'u-task', taskId: 'task-ledger-b', kind: 'agent_iter', model: 'deepseek-chat', provider: 'deepseek', promptTokens: 50, completionTokens: 10, latencyMs: 100, costCny: 0.001, costStatus: 'estimated' });
    recordAiUsage({ userId: 'someone-else', taskId: 'task-other', kind: 'agent_iter', model: 'deepseek-chat', provider: 'deepseek', promptTokens: 999, completionTokens: 999, latencyMs: 100, costCny: 5, costStatus: 'estimated' });

    const a = summarizeTaskUsage({ taskId: 'task-ledger-a', userId: 'u-task' });
    assert.equal(a.calls, 2);
    assert.equal(a.inputTokens, 1200);
    assert.equal(a.outputTokens, 600);
    assert.equal(a.totalTokens, 1800);
    assert.equal(a.cacheReadTokens, 400);
    assert.ok(Math.abs(a.cacheHitRate - 400 / 1200) < 1e-9);
    assert.equal(a.unknownCostCalls, 1);
    assert.equal(a.costStatus, 'partial');
    assert.ok(a.models.length >= 2);

    const recent = listRecentTaskUsage({ userId: 'u-task', limit: 5 });
    assert.deepEqual(recent.map((r) => r.taskId).sort(), ['task-ledger-a', 'task-ledger-b']);
    const rowA = recent.find((r) => r.taskId === 'task-ledger-a');
    assert.equal(rowA.totalTokens, 1800);
    assert.equal(rowA.costStatus, 'partial');
    assert.equal(recent.some((r) => r.taskId === 'task-other'), false, '用户隔离');
  });
});

describe('UPG-P1-04 Golden 路由与成本证据门禁', () => {
  it('证据 JSON：7/7 门禁全绿 + 缓存降本 ≥50% + 任务成本可见为正', () => {
    const file = path.join(ROOT, 'acceptance', 'upgrade-2026-12-14', 'UPG-P1-04-MODEL-ROUTING-COST.json');
    assert.ok(fs.existsSync(file), '缺少 UPG-P1-04-MODEL-ROUTING-COST.json');
    const ev = JSON.parse(fs.readFileSync(file, 'utf8'));
    assert.equal(ev.gates.allPass, true, `门禁失败：${JSON.stringify(ev.gates.failed)}`);
    assert.ok(ev.metrics.cacheReductionPct >= 50);
    assert.ok(ev.metrics.cacheCallsV2 < ev.metrics.cacheCallsBaseline);
    assert.ok(ev.metrics.taskEstimatedCostCny > 0);
    assert.equal(ev.routing.checks.fallbackRecovered, true);
    assert.equal(ev.taskLedger.checks.listedInMine, true);
  });
});
