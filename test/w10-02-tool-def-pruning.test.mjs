/**
 * W10-02 — 工具契约下发裁剪（按域可用性，fail-open + 可审计开关）：
 * - domain-availability 注册表：只登记有真实未装态的域（model3d=blender、godot、
 *   generate=内置包），内核内置域（result-studio/svg 等）恒可用不登记
 * - resolveToolDefsForContext 叠加域过滤（toolSubset 白名单之后）
 * - fail-open：探测异常/映射不可用/裁剪器缺失=全量下发
 * - env PETRI_TOOL_DEFS_FULL=1 强制全量（审计/调试开关）
 * - accessMode 维度：签名预留未启用（现架构 policy 拒绝制，BLOCK-31），如实登记
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

// 统一临时 DB 自举（barrel/registry 链引 db；agent-query-result.test 同款）
{
  const osx = require('node:os');
  const hereDir = path.dirname(fileURLToPath(import.meta.url));
  const Database = require(path.resolve(hereDir, '..', 'core', 'petri-server', 'node_modules', 'better-sqlite3'));
  const tempDbDir = fs.mkdtempSync(path.join(osx.tmpdir(), 'petri-w1002-db-'));
  const boot = new Database(path.join(tempDbDir, 'petri.db'));
  const migrationsDir = path.resolve(hereDir, '..', 'src', 'migrations');
  for (const f of fs.readdirSync(migrationsDir).filter((f) => f.endsWith('.sql')).sort()) {
    boot.exec(fs.readFileSync(path.join(migrationsDir, f), 'utf8'));
  }
  boot.close();
  process.env.PETRI_DB_PATH = path.join(tempDbDir, 'petri.db');
  process.on('exit', () => { try { fs.rmSync(tempDbDir, { recursive: true, force: true }); } catch {} });
}

const AV = require(path.join(ROOT, 'core/petri-server/packs/domain-availability.js'));
const { DOMAIN_TOOL_DEFS } = require(path.join(ROOT, 'core/petri-server/agent-tools/tool-defs.js'));

const ALL_DEFS = Object.values(DOMAIN_TOOL_DEFS).flat();
const names = (defs) => defs.map((d) => d.function.name);

test('W10-02 可用性注册表只登记有真实未装态的域', () => {
  assert.deepEqual(Object.keys(AV.DOMAIN_AVAILABILITY).sort(), ['generate', 'godot', 'model3d']);
  // 内核内置域不登记（恒可用）
  assert.ok(!('result-studio' in AV.DOMAIN_AVAILABILITY));
  assert.ok(!('svg' in AV.DOMAIN_AVAILABILITY));
});

test('W10-02 未登记域/核心域工具永不被裁', () => {
  const { defs, pruned } = AV.filterToolDefsByAvailability(ALL_DEFS, {
    model3d: false, godot: false, generate: false,
  });
  const keep = names(defs);
  for (const core of ['workspace_write', 'plan', 'knowledge_search', 'query']) {
    if (names(ALL_DEFS).includes(core)) assert.ok(keep.includes(core), `核心工具 ${core} 不得被裁`);
  }
  // result-studio/svg 域（未登记）即使探针全 false 也保留
  assert.ok(keep.includes('result_studio_context'), '内核内置域工具不裁');
  assert.ok(pruned.every((p) => ['model3d', 'godot', 'generate'].includes(p.domain)), '只裁登记域');
});

test('W10-02 明确不可用域被裁（fail-closed 探测成功路径）', () => {
  const { defs, pruned } = AV.filterToolDefsByAvailability(ALL_DEFS, { model3d: false, godot: false });
  const keep = names(defs);
  assert.ok(!keep.some((n) => n.startsWith('model3d_')), 'blender 未装时 model3d_* 全裁');
  assert.ok(!keep.some((n) => n.startsWith('godot_')), 'godot 未装时 godot_* 全裁');
  assert.ok(pruned.length >= 14, `裁剪明细在册（现 ${pruned.length}）`);
  const prunedChars = ALL_DEFS
    .filter((d) => pruned.some((p) => p.tool === d.function.name))
    .reduce((acc, d) => acc + JSON.stringify(d).length, 0);
  assert.ok(prunedChars > 8000, `省下的请求体积 >8K 字符（实测 ${prunedChars}）`);
});

test('W10-02 fail-open：探测异常=可用（不因探测 bug 砍能力）', () => {
  const { defs } = AV.filterToolDefsByAvailability(ALL_DEFS, { model3d: null, godot: undefined });
  const keep = names(defs);
  // null/undefined 探针：override 键在但值非 boolean false → available() 走 probe()!==false
  // ——override 值 null → null !== false → true（保留）。语义=「不确定即发」。
  assert.ok(keep.some((n) => n.startsWith('model3d_')), 'null 探针不裁');
});

test('W10-02 PETRI_TOOL_DEFS_FULL=1 强制全量（审计开关）', () => {
  process.env.PETRI_TOOL_DEFS_FULL = '1';
  try {
    const { defs, pruned } = AV.filterToolDefsByAvailability(ALL_DEFS, { model3d: false, godot: false });
    assert.equal(defs.length, ALL_DEFS.length);
    assert.equal(pruned.length, 0);
  } finally {
    delete process.env.PETRI_TOOL_DEFS_FULL;
  }
});

test('W10-02 resolveToolDefsForContext 叠加域过滤且 knowledge-console 白名单优先生效', () => {
  const { resolveToolDefsForContext } = require(
    path.join(ROOT, 'core/petri-server/agent-tools/knowledge-console-tools.js')
  );
  // 两种合法结果：本机探测可用→全量保留（fail-open）；探测不可用→域过滤生效。
  // 断言只锁「不会比全量多」与子集语义——不锁本机 blender/godot 安装状态。
  const filtered = resolveToolDefsForContext({}, ALL_DEFS.map((d) => ({ ...d })));
  assert.ok(filtered.length <= ALL_DEFS.length);
  // knowledge-console 子集：白名单交集（子集后域过滤不再裁 knowledge_*）
  const subset = resolveToolDefsForContext({ toolSubset: 'knowledge-console' }, ALL_DEFS);
  assert.ok(names(subset).every((n) => n.startsWith('knowledge_')), '会话台子集只含 knowledge_*');
});
