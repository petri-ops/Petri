/**
 * UPG-P0-01 — 项目体量仪表测试（HK-01）。
 * 锚定 scripts/project-health-metrics.mjs 的纯文件指标口径与稳定输出契约。
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { pathToFileURL } from 'node:url';

const ROOT = path.resolve(import.meta.dirname, '..');
const MODULE = path.join(ROOT, 'scripts/project-health-metrics.mjs');

async function loadModule() {
  return import(pathToFileURL(MODULE).href);
}

function write(file, content) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content);
}

test('measureProjectHealth：文件指标从目录现读（无 git 环境优雅降级）', async () => {
  const mod = await loadModule();
  assert.equal(typeof mod.measureProjectHealth, 'function');
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'petri-health-metrics-'));
  try {
    write(path.join(tmp, 'src/a.js'), 'const a = 1;\nconst b = 2;\n');
    write(path.join(tmp, 'core/petri-server/node_modules/skip/ignored.js'), 'x\n');
    write(path.join(tmp, 'core/petri-server/x.js'), 'export const x = 1;\n');
    write(path.join(tmp, 'frontend/src/b.tsx'), 'export {};\n');
    write(path.join(tmp, 'frontend/src/b.module.css'), '.a { color: red; }\n');
    write(path.join(tmp, 'test/a.test.mjs'), '// test\n');
    write(path.join(tmp, 'AGENTS.md'), '必须 不得 禁止 红线\n');
    write(path.join(tmp, '.agents/skills/demo/SKILL.md'), '必须\n');
    write(path.join(tmp, 'docs/DOC-REGISTRY.json'), JSON.stringify({
      documents: [
        { id: 'A', status: 'active', canonical: true },
        { id: 'B', status: 'completed', canonical: true },
        { id: 'C', status: 'active', canonical: false },
      ],
    }));
    write(path.join(tmp, 'docs/ui-productization-audit.md'), [
      '## UI-1: a (**verified** ok)',
      '## UI-2: b (**in_progress** x)',
      '## UI-3: c (**in_progress** → **verified** y)',
      '',
    ].join('\n'));

    const m = mod.measureProjectHealth(tmp, { date: '2026-12-14' });
    assert.equal(m.code.files, 4, '排除 node_modules 后应有 4 个代码文件');
    assert.equal(m.code.lines, 5, '行数按换行计数');
    assert.equal(m.tests.count, 1);
    assert.equal(m.instructions.files, 2);
    assert.equal(m.instructions.redLineWordCount, 5);
    assert.equal(m.docs.registryDocuments, 3);
    assert.equal(m.docs.activeCanonical, 1);
    assert.equal(m.uiAudit.entries, 3);
    assert.equal(m.uiAudit.inProgressBoldHeadings, 2);
    assert.equal(m.docsTouch, null, '非 git 目录应优雅降级为 null');
    assert.equal(m.goldenPath.status, 'unmeasured');
    assert.equal(m.date, '2026-12-14');
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
});

test('measureProjectHealth：当前仓库可测量且体积字段有界', async () => {
  const mod = await loadModule();
  const m = mod.measureProjectHealth(ROOT, { date: '2026-12-14' });
  assert.ok(m.code.lines > 100000, `当前 product 代码行数异常: ${m.code.lines}`);
  assert.ok(m.docs.registryDocuments > 600, `registry 文档数异常: ${m.docs.registryDocuments}`);
  assert.ok(m.acceptanceBytes !== undefined || m.sizes, '应包含体积字段');
  assert.equal(typeof m.workspace.head, 'string');
  assert.ok(m.workspace.head.length >= 7);
});
