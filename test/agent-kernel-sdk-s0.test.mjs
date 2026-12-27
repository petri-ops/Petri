/**
 * KERNEL-SDK-S0 HK-01 — 边界测绘只读产物契约测试。
 * 校验：脚本可复现产出 inventory schema；统计自洽；报告关键章节在场；S1 清单非空。
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { readEvidenceText } from '../scripts/asset-archive.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SCRIPT = path.join(ROOT, 'scripts/agent-kernel-sdk-s0.mjs');
const REPORT_REL = 'acceptance/agent-kernel-sdk-s0/S0-REPORT.md';

test('S0 script 只读可复现：输出 KERNEL-INVENTORY.json 且 schema 自洽', () => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'petri-ksdk-s0-'));
  try {
    // script 将 --out 按 ROOT 解析，绝对路径会 path.resolve(ROOT, abs) 仍为 abs
    const res = spawnSync(process.execPath, [SCRIPT, `--out=${tmp}`], { cwd: ROOT, encoding: 'utf8' });
    assert.equal(res.status, 0, res.stderr || res.stdout);
    const inv = JSON.parse(fs.readFileSync(path.join(tmp, 'KERNEL-INVENTORY.json'), 'utf8'));
    assert.equal(inv.schemaVersion, 1);
    assert.equal(inv.workPackage, 'KERNEL-SDK-S0');
    assert.equal(inv.readOnly, true);
    assert.ok(inv.totals.files > 0 && inv.totals.lines > 0);
    const catLines = Object.values(inv.categories).reduce((s, c) => s + c.lines, 0);
    const catFiles = Object.values(inv.categories).reduce((s, c) => s + c.files, 0);
    assert.equal(catLines, inv.totals.lines, '分类行数之和=总行数');
    assert.equal(catFiles, inv.totals.files, '分类文件数之和=总文件数');
    assert.equal(inv.totals.kernelReadyLines + inv.totals.needsAdapterLines + inv.totals.hostOnlyLines, inv.totals.lines);
    assert.ok(inv.files.every((f) => Array.isArray(f.coupling) && typeof f.recommendation === 'string'));
    assert.ok(inv.couplingAudit.db.files > 0, '宿主耦合审计覆盖 db 耦合');
    assert.ok(inv.couplingAudit['private-prompts'].files > 0, '私有提示词耦合纳入审计');
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('S0 端口/协议/门禁/抽取清单齐备且与报告一致', () => {
  const inv = JSON.parse(readEvidenceText('acceptance/agent-kernel-sdk-s0/KERNEL-INVENTORY.json'));
  const portNames = inv.portsDraft.map((p) => p.port);
  for (const expected of ['ModelProvider', 'ToolRegistry', 'Policy', 'Storage', 'Event', 'Memory', 'Orchestrator']) {
    assert.ok(portNames.some((name) => name.includes(expected)), `portsDraft 缺 ${expected}`);
  }
  assert.equal(inv.protocolDraft.stateSchemaVersion, 1);
  assert.ok(inv.gateDesign.zeroHostDependencyLint && inv.gateDesign.adapterContractTests && inv.gateDesign.packagePathRegression);
  assert.ok(inv.s1Batch.length >= 12 && inv.s1BatchTotals.lines > 5000);
  assert.ok(inv.s1Batch.every((f) => f.recommendation === 'kernel-ready' || f.coupling.every((c) => c === 'filesystem')));
  assert.ok(inv.risks.length >= 5);
});

test('S0 报告关键章节在场且标明只读与口径对账', () => {
  const report = readEvidenceText(REPORT_REL);
  for (const heading of ['基线实测与口径对账', '宿主耦合审计', '边界冻结', 'ports 草案', '协议与状态 schema 草案', '机械门禁设计', 'S1 抽取清单', '风险与裁决点']) {
    assert.ok(report.includes(heading), `报告缺章节：${heading}`);
  }
  assert.match(report, /只读盘点，不改运行时代码/);
  assert.match(report, /121 文件 \/ 24,208 行/);
});
