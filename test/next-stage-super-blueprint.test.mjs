import assert from 'node:assert/strict';
import test from 'node:test';
import { readdirSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { readEvidenceText } from '../scripts/asset-archive.mjs';

const ROOT = resolve(import.meta.dirname, '..');
const read = (rel) => (rel.startsWith('acceptance/') ? readEvidenceText(rel) : readFileSync(resolve(ROOT, rel), 'utf8'));

const BLUEPRINT = 'acceptance/next-stage-super-blueprint-2026-11-17/SUPER-BLUEPRINT.md';

test('C-54 超级总蓝图落档：索引文件存在且自称 projection/index', () => {
  const doc = read(BLUEPRINT);
  assert.match(doc, /^# Petri 下一阶段超级总蓝图/);
  assert.match(doc, /Projection \/ Index/);
  assert.match(doc, /非第二真相自检/);
  assert.match(doc, /权威边界矩阵/);
});

test('C-54 不是 second canonical：无 plan frontmatter / 不授权启动', () => {
  const doc = read(BLUEPRINT);
  assert.doesNotMatch(doc, /^---\r?\nkind: (living-plan|work-package)/m);
  assert.doesNotMatch(doc, /^status: active\r?\n/m);
  assert.match(doc, /不启动工作包/);
  assert.match(doc, /不授权/);
});

test('C-54 未进入 DOC-REGISTRY canonical 文档集合', () => {
  const registry = JSON.parse(read('docs/DOC-REGISTRY.json'));
  const docs = Array.isArray(registry.documents) ? registry.documents : [];
  assert.equal(
    docs.some((row) => String(row.path || '').includes('next-stage-super-blueprint')),
    false,
    'super blueprint must remain outside DOC-REGISTRY',
  );
});

test('C-54 在 AUDIT-LOG（活跃台或归档）与 pending-work-backlog 有索引行', () => {
  // W3-REM（2026-12-07）重锚：BLOCK-170 自稳后 AUDIT-LOG 活跃台只承载「最近窗口」
  //（链 8 条/记录表 10 行/待处理项未决行），索引行随窗口滚动进 archive/checkpoints/
  // 归档（搬移不改写）——可发现性契约=活跃台**或**归档内有索引行；backlog 行常驻。
  const ledger = read('docs/AUDIT-LOG.md');
  let archiveText = '';
  try {
    for (const f of readdirSync(resolve(ROOT, 'docs/archive/checkpoints'))) {
      if (/^audit-log-(compact|through)-/.test(f)) {
        archiveText += readFileSync(resolve(ROOT, 'docs/archive/checkpoints', f), 'utf8');
      }
    }
  } catch { /* 归档目录缺席时只查活跃台 */ }
  assert.match(
    `${ledger}\n${archiveText}`,
    /C-54 超级总蓝图落档/,
    'C-54 索引行必须在活跃台或自稳归档内在场（发现路径不得切断）',
  );
  assert.match(read('docs/pending-work-backlog.md'), /C-54/);
});
