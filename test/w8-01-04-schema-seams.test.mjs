/**
 * W8-01/04 — 运行时 DDL 门 + db.js DDL seam：
 * ① verify-schema 含 runtime-only 表门；② db/connection 与 db.js 暴露显式 DDL seam。
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

test('W8-01 verify-schema 含 runtime-only DDL 门与冻结基线', () => {
  const src = read('scripts/verify-schema.js');
  assert.match(src, /runtimeDdlBaseline/);
  assert.match(src, /scanRuntimeOnlyTables/);
  assert.match(src, /runtime-only DDL 门通过/);
  const baseline = JSON.parse(read('test/runtime-ddl-baseline.json'));
  assert.ok(baseline.tables.length >= 40);
  assert.ok(baseline.tables.includes('task_events'));
});

test('W8-04 db.js / connection 暴露显式 DDL seam，加载期调用保留', () => {
  const conn = read('core/petri-server/db/connection.js');
  assert.match(conn, /function initializeRuntimeSchema\(\)/);
  assert.match(conn, /initializeRuntimeSchema\(\);/);
  assert.match(conn, /module\.exports\.initializeRuntimeSchema/);
  const db = read('core/petri-server/db.js');
  assert.match(db, /function ensureLegacySchemaSelfHeal\(\)/);
  assert.match(db, /ensureLegacySchemaSelfHeal\(\);/);
  assert.match(db, /initializeRuntimeSchema,/);
  assert.match(db, /ensureLegacySchemaSelfHeal,/);
});

// W8-05/06/13 — 结构 seam 与巨型文件 sha 门
test('W8-05 agent-task-store 暴露 readModel 命名空间 seam', () => {
  const src = read('core/petri-server/agent-task-store.js');
  assert.match(src, /readModel: \{/);
  assert.match(src, /getAgentTaskTrajectoryStats,/);
  assert.match(src, /coalesceTaskDeltas,/);
});

test('W8-06 tools-executor 五簇子模块在场且被消费', () => {
  // KERNEL-SDK-S9：实现迁入 kernel-adapters；宿主 binder 装配四簇，tool-result-misc 直连 kernel/lib 单源。
  const binder = read('core/petri-server/helpers/tools-executor.js');
  const adapter = read('core/packages/kernel-adapters/tools/tools-executor.js');
  for (const m of ['job-provenance','active-job','result-files','preflight']) {
    assert.match(binder, new RegExp(`tools-executor/${m}`), `${m} 未被消费`);
  }
  assert.match(adapter, /kernel\/lib\/tool-result-misc\.js/, 'tool-result-misc 未被消费');
});

test('W8-13 big-file 契约比较内容指纹（不只行数）', () => {
  const src = read('scripts/post-s7-structural-gates.mjs');
  assert.match(src, /anchorRow\.sha256 !== sha/);
  assert.match(src, /createHash\('sha256'\)/);
});
