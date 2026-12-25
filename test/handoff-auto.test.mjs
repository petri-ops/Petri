import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');

test('解析 AUDIT-LOG 最近完成行（✅/📌 → 日期/标题/工作包 ID）', async () => {
  const { parseCompletedRows } = await import('../scripts/handoff-auto.mjs');
  const sample = [
    '| 状态 | 日期 | 事项 | 处置边界 |',
    '| --- | --- | --- | --- |',
    '| ✅ | 2026-12-22 | **LARGE-FILE-OPT W2A 续波**：svg-ops 800→461；methods-export 730→71 | plan=本条目 | LARGE-FILE-OPT-W2A-2026-12-22 / COMPLETED |',
    '| 📌 | 2026-12-22 | **HANDOFF-2026-12-22 交接文档落档**：说明 | plan=本条目 | HANDOFF-2026-12-22 / ACTIVE |',
  ].join('\n');
  const rows = parseCompletedRows(sample, 5);
  assert.equal(rows.length, 2);
  assert.equal(rows[0].date, '2026-12-22');
  assert.equal(rows[0].id, 'LARGE-FILE-OPT-W2A-2026-12-22');
  assert.match(rows[0].title, /LARGE-FILE-OPT W2A/);
  assert.equal(rows[1].id, 'HANDOFF-2026-12-22');
});

test('解析 AUDIT-LOG 最近处理记录表 3 格 🏁 行（含正文竖线）', async () => {
  const { parseCompletedRows } = await import('../scripts/handoff-auto.mjs');
  const sample = [
    '| 记录 | 日期 | 票号 |',
    '| 🏁 **FORMAT-RHYTHM 收口**：门禁全绿 | 2026-12-20 | FORMAT-RHYTHM-2026-12-19 / COMPLETED |',
    '| 🏁 **带竖线**：|x|≤1 | 2026-12-19 | PIPE-TEST-1 / COMPLETED |',
  ].join('\n');
  const rows = parseCompletedRows(sample, 5);
  assert.equal(rows.length, 2);
  assert.equal(rows[0].date, '2026-12-20');
  assert.equal(rows[0].id, 'FORMAT-RHYTHM-2026-12-19');
  assert.match(rows[0].title, /^FORMAT-RHYTHM 收口/);
  assert.equal(rows[1].date, '2026-12-19');
  assert.equal(rows[1].id, 'PIPE-TEST-1');
  assert.match(rows[1].title, /\|\s*x\s*\|\s*≤1/);
});

test('提取活跃计划未完成项（未完成段 + 未勾选 checkbox）', async () => {
  const { extractOpenItems } = await import('../scripts/handoff-auto.mjs');
  const md = [
    '# 计划',
    '## 已完成',
    '- 做完 A',
    '## 未完成：剩余 2 个',
    '- 剩余文件 a.js 1000 行',
    '- 剩余文件 b.js 800 行',
    '## 其他',
    '- [ ] 待办 C',
  ].join('\n');
  const items = extractOpenItems(md, 10);
  assert.ok(items.some((x) => x.includes('a.js')));
  assert.ok(items.some((x) => x.includes('b.js')));
  assert.ok(items.some((x) => x.includes('待办 C')));
  assert.ok(!items.some((x) => x.includes('做完 A')));
});

test('提取活跃计划未完成项跳过已处置/维持/不做/已完成终态行', async () => {
  const { extractOpenItems } = await import('../scripts/handoff-auto.mjs');
  const md = [
    '## 剩余工作',
    '| 编号 | 项 | 建议 |',
    '| --- | --- | --- |',
    '| P1-5a | petri.db 历史对象 | 裁决（2026-12-21）：维持不清理 |',
    '| P1-5b | Windows CI 腿 | 裁决（2026-12-21）：先不做，维持登记 |',
    '| P3-5 | 设置 B1b | 暂不立项，维持登记 |',
    '| P3-6 | BIO-7 候选池 | 维持候选池，等方向 |',
    '| P9-1 | 真正未做的事项 | 待开工 |',
    '- C-50 跨机调度 · 不做（维持候选登记）',
    '- Qoder 全量语法 · 已关闭（不再复提）',
    '- D-04 i18n · 暂不做',
    '- D-01 Result Studio requalification',
    '- C-26 judge 预算 · 不批（维持 deferred）',
    '- 跨设备同步 · G1+ 出籍',
    '- 真未决 · 等待实现',
  ].join('\n');
  const items = extractOpenItems(md, 12);
  assert.ok(items.some((x) => x.includes('P9-1')), '真未做表行应保留');
  assert.ok(items.some((x) => x.includes('真未决')), '真未决列表行应保留');
  for (const dropped of ['P1-5a', 'P1-5b', 'P3-5', 'P3-6', 'C-50', 'Qoder', 'D-04', 'D-01', 'C-26', '跨设备']) {
    assert.ok(!items.some((x) => x.includes(dropped)), `已处置/维持/不做/关闭项不应进入未完成列表: ${dropped}`);
  }
});

test('渲染交接文档纯净：无完成行/无未完成项时不渲染占位噪声', async () => {
  const { renderHandoff } = await import('../scripts/handoff-auto.mjs');
  const empty = renderHandoff({
    generatedAt: '2026-12-25',
    head: 'abc1234',
    branch: 'main',
    dirtyCount: 0,
    commits: ['abc1234 FIX: X'],
    completed: [],
    activePlans: [],
  });
  assert.doesNotMatch(empty, /未解析到完成行|其他 active 文档|handoff-2026-12-22/);
  assert.match(empty, /abc1234 FIX: X/);
});

test('渲染交接文档包含最近完成/活跃计划/剩余项/最近提交', async () => {
  const { renderHandoff } = await import('../scripts/handoff-auto.mjs');
  const out = renderHandoff({
    generatedAt: '2026-12-22T14:30:00.000Z',
    head: 'abc1234',
    branch: 'main',
    dirtyCount: 2,
    commits: ['abc1234 FIX: X'],
    completed: [{ date: '2026-12-22', id: 'PKG-1', title: 'PKG-1 收口' }],
    activePlans: [{ id: 'PLAN-1', path: 'docs/plan.md', items: ['剩余 a.js'] }],
  });
  assert.match(out, /当前交接/);
  assert.match(out, /PKG-1/);
  assert.match(out, /PLAN-1/);
  assert.match(out, /剩余 a\.js/);
  assert.match(out, /abc1234 FIX: X/);
  assert.match(out, /自动生成/);
});

test('CLI 幂等：--out 两次运行第二次不改写（mtime/bytes 不变）', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'handoff-auto-'));
  const out = path.join(dir, 'handoff-current.md');
  const run = () => execFileSync(process.execPath, ['scripts/handoff-auto.mjs', '--out', out], { cwd: ROOT, encoding: 'utf8' });
  run();
  const b1 = fs.readFileSync(out, 'utf8');
  const m1 = fs.statSync(out).mtimeMs;
  run();
  assert.equal(fs.readFileSync(out, 'utf8'), b1, '第二次内容一致');
  assert.equal(fs.statSync(out).mtimeMs, m1, '第二次不重写');
});

test('接入契约：closeout 末尾自动运行 handoff:auto，文档已登记且有入口', () => {
  const pkg = JSON.parse(read('package.json'));
  assert.equal(pkg.scripts['handoff:auto'], 'node scripts/handoff-auto.mjs');
  assert.match(pkg.scripts.closeout, /&& npm run handoff:auto$/);
  const reg = JSON.parse(read('docs/DOC-REGISTRY.json'));
  const doc = reg.documents.find((d) => d.path === 'docs/handoff-current.md');
  assert.ok(doc, 'handoff-current.md 应登记 DOC-REGISTRY');
  assert.equal(doc.status, 'active');
  assert.ok(read('docs/README.md').includes('handoff-current.md'), 'README 应有入口');
  assert.ok(read('.agents/skills/petri-project-governance/SKILL.md').includes('handoff:auto'), 'skill 应记录自动交接');
  assert.ok(read('.agents/skills/petri-project-governance/references/STAGE-CLOSEOUT-CHECKLIST.md').includes('handoff:auto'), 'checklist 应记录自动交接');
});

test('模块 import 零副作用：不改写 docs/handoff-current.md', () => {
  const target = path.join(ROOT, 'docs', 'handoff-current.md');
  const before = fs.existsSync(target) ? fs.readFileSync(target, 'utf8') : null;
  const script = "import('./scripts/handoff-auto.mjs').then((m) => { console.log(typeof m.parseCompletedRows); });";
  const out = execFileSync(process.execPath, ['-e', script], { cwd: ROOT, encoding: 'utf8' });
  assert.equal(out.trim(), 'function');
  const after = fs.existsSync(target) ? fs.readFileSync(target, 'utf8') : null;
  assert.equal(after, before, 'import handoff-auto.mjs 不得产生写盘副作用');
});
