/**
 * DECISIONS-EXECUTION-2026-12-18 — 裁决与可执行项推进契约（HK-01）。
 *
 * 契约：
 *  1) 工作包登记 + plan 含 29 项裁决表；
 *  2) A1：v0.0.7 本地发布候选冻结段在场，且明确不打 tag/不上传、候选清单与证据对账；
 *  3) D3：vision/charter/remaining-work-plan/backlog/stage-34/handoff 口径修订落地；
 *  4) 外部项与工程遗留按裁决销号（不做/维持现状/knownLimits 登记）；
 *  5) C1 WIP 清单失效有基线实证（GONE），证据 REPORT 落盘。
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { readEvidenceText } from '../scripts/asset-archive.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const EVIDENCE_REL = 'acceptance/decisions-execution-2026-12-18';
const read = (rel) => (rel.startsWith('acceptance/') ? readEvidenceText(rel) : fs.readFileSync(path.join(ROOT, rel), 'utf8'));
const regDoc = (id) => JSON.parse(read('docs/DOC-REGISTRY.json')).documents.find((d) => d.id === id);

test('工作包登记：DECISIONS-EXECUTION-2026-12-18 与 29 项裁决表在场', () => {
  const d = regDoc('DECISIONS-EXECUTION-2026-12-18');
  assert.ok(d, 'registry 条目存在');
  assert.equal(d.kind, 'work-package');
  assert.equal(d.path, 'docs/decisions-execution-plan-2026-12-18.md');
  assert.ok(fs.existsSync(path.join(ROOT, d.path)));
  const plan = read(d.path);
  assert.match(plan, /29 项裁决一次性给出|全部由执行方按推荐默认裁定/);
  const rows = plan.split('\n').filter((l) => /^\| [A-F]\d/.test(l));
  assert.ok(rows.length >= 25, `裁决表 ${rows.length} 行 >= 25`);
  assert.match(read('docs/README.md'), /decisions-execution-plan-2026-12-18\.md/);
});

test('A1：v0.0.7 本地发布候选冻结段含变更说明/候选清单/不打 tag 与 knownLimits', () => {
  const t = read('docs/releases/v0.0.7.md');
  assert.match(t, /## 本地发布候选冻结（2026-12-18/);
  assert.match(t, /不打 tag、不上传 GitHub Release/);
  assert.match(t, /224,745,196 B/);
  assert.match(t, /6Y\+PV8DjnjFQGQLKDD61BoSw9MpsddObhXtZhHDJ1wM1Phh9j6qZS2gm61SCLZEMegRUoh9Zmu38DCvjOaFmng==/);
  assert.match(t, /5137764b5787a802fae1a4947a0493812927829c/);
  assert.match(t, /SUS 真人样本投放[\s\S]*打包六格真机矩阵[\s\S]*隧道\/真实 provider/);
  assert.match(t, /acceptance\/pkg-rebuild-smoke-2026-12-17\//);
});

test('D3：蓝图二批清理与指针同步落地', () => {
  const vision = read('docs/scientific-intelligence-os-vision.md');
  assert.match(vision, /状态：`NOW（2026-12-18 口径/);
  assert.match(vision, /已销号（12-04 BLOCK-522）/);
  assert.match(vision, /Pack SDK \+ 3 标杆领域包已由 UPG-P2-01\/02 提前交付/);
  assert.match(vision, /L3 进程级 kill\/restart 已终裁撤销/);
  assert.match(vision, /当前阶梯归属（2026-12-18 口径）/);

  assert.equal(regDoc('PENDING-WORK-BACKLOG').status, 'reference');
  assert.match(read('docs/stage-3-4-execution-runlist.md'), /2026-12-18 注（DECISIONS-EXECUTION-2026-12-18）/);
  assert.match(read('docs/petri-master-charter.md'), /产品阶段：docs\/remaining-work-plan-2026-11-23\.md/);
  assert.match(read('docs/remaining-work-plan-2026-11-23.md'), /2026-12-18 裁决台账/);
  assert.match(read('docs/blueprint-review-handoff-2026-12-17.md'), /六、执行裁决附录（2026-12-18/);
});

test('裁决落点：外部项销号与工程遗留不做均有文字落点', () => {
  const ledger = read('docs/remaining-work-plan-2026-11-23.md');
  for (const s of ['SUS 真人样本投放 → **裁决不做**', '签名/公证 → **不做**', '打包六格真机', 'SEC-1 公网证书/域名', 'UI-468/UI-650', '18 项 WIP 清单**已失效**', '工具契约 2 条删除候选**不删**', '工具按需加载扩展**不做**', '17 个大版本依赖**不升级**', 'accessMode 维度**不启用**', '主路径 4 入口**维持现状**', 'E1 G2 领域包组合验收 / E2 Evidence Graph v1 **不做**']) {
    assert.ok(ledger.includes(s), `裁决落点存在: ${s}`);
  }
  const plan = read('docs/decisions-execution-plan-2026-12-18.md');
  assert.match(plan, /既有裁决红线，不重开/);
});

test('证据契约：C1 失效实证 + REPORT 落盘', () => {
  const base = readEvidenceText(`${EVIDENCE_REL}/p0-baseline.txt`);
  assert.match(base, /GONE tmp-block342-live/);
  assert.match(base, /GONE petri-logo-concepts_assets/);
  const report = readEvidenceText(`${EVIDENCE_REL}/REPORT.md`);
  assert.match(report, /29 项需裁决事项全部按推荐默认裁定并落档/);
  assert.match(report, /W1 · v0.0.7 本地发布候选冻结/);
  assert.match(report, /W2 · 旧蓝图二批清理/);
});
