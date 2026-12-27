/**
 * A1 静默吞错扩面 — 全量存量清零契约（HK-01 · 2026-12-21）。
 *
 * 承接 acceptance/harness-invisible-issues/A1-EVIDENCE.md「扩面（其余存量）未发令」与
 * CLOSING-PLAN-2026-12-21 §3 Phase 3 P3-1：剩余 60 处裸 catch（18 文件）逐处分级——
 * A 类 fail-soft 补注释留因（不改行为），B 类（用户可见失败）留痕；
 * 基线 60 → 0；gate:silent-catch PASS。
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { hasEvidence, readEvidenceText } from '../scripts/asset-archive.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const read = (rel) => (rel.startsWith('acceptance/') ? readEvidenceText(rel) : fs.readFileSync(path.join(ROOT, rel), 'utf8'));
const exists = (rel) => (rel.startsWith('acceptance/') ? hasEvidence(rel) : fs.existsSync(path.join(ROOT, rel)));

test('A1 扩面：静默 catch 基线清零（60 → 0）且 gate PASS', () => {
  const baseline = JSON.parse(read('test/silent-catch-baseline.json'));
  assert.equal(baseline.total, 0, '基线 total = 0');
  assert.deepEqual(baseline.files, {}, '基线 files = {}');
  const gate = spawnSync(process.execPath, ['scripts/silent-catch-ratchet.mjs', '--check'], { cwd: ROOT, encoding: 'utf8' });
  assert.equal(gate.status, 0, `${gate.stdout}\n${gate.stderr}`);
  assert.match(gate.stdout, /PASS（0 文件 \/ 0 处；基线 0）/);
});

test('A1 扩面：18 文件无裸 catch，A 类 fail-soft 注释留因在场', () => {
  const files = [
    'src/ipc/data-management.js', 'src/ipc/diagnostic.js', 'src/ipc/ssh-host.js', 'src/ipc/terminal.js',
    'src/ipc/window-manager.js', 'src/main/_skills-runtime.js', 'src/main/_window-manager.js', 'src/main/brand.js',
    'src/main/crash-guard.js', 'src/main/desktop-shell.js', 'src/main/env-coordinator.js',
    'src/plugin/content-plugin.js', 'src/plugin/installed.js', 'src/plugin/io.js', 'src/plugin-manager.js',
    'src/preload.js', 'src/telemetry.js', 'libs/libcore/runtime-paths.js',
  ];
  for (const rel of files) {
    const text = read(rel);
    assert.equal(/catch\s*\{\s*\}/.test(text), false, `${rel} 仍有裸 catch`);
    assert.match(text, /catch \{ \/\* fail-soft: /, `${rel} 含 fail-soft 留因注释`);
  }
  assert.match(read('src/ipc/window-manager.js'), /fail-soft: 窗口状态落盘尽力而为（下次启动重建）/);
});

test('A1 扩面：台账回写 + 证据落盘', () => {
  const archiveDir = path.join(ROOT, 'docs/archive/checkpoints');
  const audit = [
    read('docs/AUDIT-LOG.md'),
    ...fs.readdirSync(archiveDir).filter((f) => f.endsWith('.md')).map((f) => read(`docs/archive/checkpoints/${f}`)),
  ].join('\n');
  assert.match(audit, /\| ✅ \| 2026-12-21 \| \*\*PHASE3-A1-SILENT-CATCH/, 'AUDIT-LOG（含压缩归档）收口行在场');
  for (const f of ['REPORT.md', 'silent-catch-gate.txt']) {
    assert.ok(exists(`acceptance/a1-silent-catch-expansion-2026-12-21/${f}`), `证据 ${f} 在场`);
  }
  const plan = read('docs/remaining-work-plan-2026-11-23.md');
  assert.match(plan, /A1 静默吞错扩面[\s\S]*2026-12-21 收口/, 'living plan A1 扩面行已标收口');
});
