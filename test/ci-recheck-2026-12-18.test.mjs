/**
 * CI-RECHECK-2026-12-18 — CI 复核契约（HK-01）。
 *
 * 契约（CI-RECHECK §2 完成标准第二分支：provision 转绿 + 绿后披露新红按归属另立包）：
 *  1) provision 转绿证据在场：run 692(579d149af) provision 失败 404；
 *     run 50333798512(d549b9086, 上传后新 push) provision success；
 *  2) 新红归属：hygiene:check 5 条 vendor 死链（指向 CI 未 provision 的 4 个 sibling 仓），
 *     本地 hygiene:check PASS → CI-only，归属 MAIN-REPO-EXTRACT 后 7 仓 vs provision 仅 3 仓；
 *  3) 另立包：docs/ci-provision-hygiene-plan-2026-12-18.md 存在且 status=planned、
 *     明确 owner 发令门槛 + 外部镜像上传、未开工；
 *  4) 六件套回写：plan/roadmap/handoff/AUDIT-LOG/DOC-REGISTRY/README 在场，UI 台账 N/A 声明在场；
 *  5) 红线守住：未 gh run rerun、未改 provision action（仍仅 3 仓）、未改已收口代码；G0 用语恰一次。
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { hasEvidence, readEvidenceText } from '../scripts/asset-archive.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const read = (rel) => (rel.startsWith('acceptance/') ? readEvidenceText(rel) : fs.readFileSync(path.join(ROOT, rel), 'utf8'));
const exists = (rel) => (rel.startsWith('acceptance/') ? hasEvidence(rel) : fs.existsSync(path.join(ROOT, rel)));
const reg = (id) => JSON.parse(read('docs/DOC-REGISTRY.json')).documents.find((d) => d.id === id);

test('provision 转绿证据在场（run 692 失败 / run 50333798512 provision success）', () => {
  const report = read('acceptance/ci-recheck-2026-12-18/REPORT.md');
  assert.match(report, /50315048693/, 'run 692 全 ID 在场');
  assert.match(report, /579d149af/, 'run 692 headSha 在场');
  assert.match(report, /50333798512/, '上传后新 run 全 ID 在场');
  assert.match(report, /d549b9086/, '新 run headSha 在场');
  assert.match(report, /curl: \(22\).*404|404.*curl: \(22\)/s, 'run 692 provision 404 根因在场');
  assert.match(report, /provision[^\n]*success|success[^\n]*provision/i, '新 run provision success 在场');
  assert.ok(exists('acceptance/ci-recheck-2026-12-18/ci-run-692.json'));
  assert.ok(exists('acceptance/ci-recheck-2026-12-18/ci-run-latest.json'));
  const oldRun = JSON.parse(read('acceptance/ci-recheck-2026-12-18/ci-run-692.json'));
  const newRun = JSON.parse(read('acceptance/ci-recheck-2026-12-18/ci-run-latest.json'));
  assert.equal(oldRun.conclusion, 'failure');
  assert.equal(oldRun.provisionStep, 'failure');
  assert.equal(newRun.provisionStep, 'success');
  assert.equal(newRun.staticGatesStep, 'failure');
});

test('新红归属：5 条死链 + 本地 PASS → CI-only，归属 7 仓 vs provision 3 仓', () => {
  const report = read('acceptance/ci-recheck-2026-12-18/REPORT.md');
  for (const link of ['copilot-ui', 'electron-backend', 'electron-security', 'pack-sdk', 'skill-sdk']) {
    assert.match(report, new RegExp(`(?:host[\\/]packages|vendor)/${link}`), `死链 ${link} 在场`);
  }
  assert.match(report, /petri-copilot-ui/, '未 provision 仓 copilot-ui 在场');
  assert.match(report, /petri-shell-kit/, '未 provision 仓 shell-kit 在场');
  assert.match(report, /petri-pack-kit/, '未 provision 仓 pack-kit 在场');
  assert.match(report, /petri-skill-kit/, '未 provision 仓 skill-kit 在场');
  assert.match(report, /本地 hygiene:check PASS|hygiene:check[^\n]*PASS/, '本地卫生门 PASS 在场');
  assert.match(report, /7 仓/, '7 仓口径在场');
  assert.match(report, /[仅]?\s*3 仓/, 'provision 仅 3 仓在场');
});

test('另立包：CI-PROVISION-HYGIENE plan 已登记（镜像外部动作边界在场）', () => {
  const d = reg('CI-PROVISION-HYGIENE-2026-12-18');
  assert.ok(d, 'registry 条目存在');
  assert.equal(d.kind, 'work-package');
  assert.equal(d.path, 'docs/ci-provision-hygiene-plan-2026-12-18.md');
  assert.equal(d.truthDomain, 'ci-provision-hygiene');
  assert.ok(exists(d.path));
  const plan = read(d.path);
  assert.match(plan, /镜像/, '外部镜像上传动作在场');
  assert.match(plan, /外部动作/, '外部动作边界在场');
});

test('六件套回写：plan/roadmap/handoff/AUDIT-LOG/DOC-REGISTRY/README 在场，UI 台账 N/A', () => {
  const d = reg('CI-RECHECK-2026-12-18');
  assert.ok(d, 'CI-RECHECK registry 条目存在');
  assert.equal(d.kind, 'work-package');
  assert.equal(d.status, 'completed');
  assert.equal(d.path, 'docs/ci-recheck-plan-2026-12-18.md');
  assert.ok(exists(d.path));
  assert.match(read('docs/README.md'), /ci-recheck-plan-2026-12-18\.md/);
  assert.match(read('docs/README.md'), /ci-provision-hygiene-plan-2026-12-18\.md/);
  assert.match(read('docs/next-steps-roadmap.md'), /CI-RECHECK-2026-12-18/);
  assert.match(read('docs/project-workspace-handoff.md'), /CI-RECHECK-2026-12-18/);
  const auditCorpus = [read('docs/AUDIT-LOG.md'), ...fs.readdirSync(path.join(ROOT, 'docs/archive/checkpoints')).filter((f) => f.endsWith('.md')).map((f) => read(`docs/archive/checkpoints/${f}`))].join('\n');
  assert.match(auditCorpus, /CI-RECHECK-2026-12-18/);
  const report = read('acceptance/ci-recheck-2026-12-18/REPORT.md');
  assert.match(report, /UI 台账 N\/A|UI 台账不涉及/, 'UI 台账 N/A 声明在场');
  assert.ok(exists('acceptance/ci-recheck-2026-12-18/hk01-red.txt'));
  assert.ok(exists('acceptance/ci-recheck-2026-12-18/hk01-green.txt'));
});

test('红线守住：未 rerun、零产品代码、G0 用语恰一次（provision action 后由 CI-PROVISION-HYGIENE 扩 7 仓）', () => {
  // 本包红线以证据文本为准（provision action 的 3→7 仓扩写属后续已发令包 CI-PROVISION-HYGIENE-2026-12-18）。
  const report = read('acceptance/ci-recheck-2026-12-18/REPORT.md');
  assert.match(report, /未调用 gh run rerun|未强制 re-run/, '未 rerun 声明在场');
  assert.match(report, /零产品代码/, '零产品代码声明在场');
  assert.match(read('docs/ci-recheck-plan-2026-12-18.md'), /不改 provision action（仍仅 3 仓）|不改 provision action/, 'CI-RECHECK plan 记录不改 provision action 红线');
  const g0 = 'G0 永久 maintained · G1 进行中（六序按令推进）';
  assert.equal(report.split(g0).length - 1, 1, 'G0 用语在 REPORT 恰一次');
});
