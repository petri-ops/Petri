/**
 * CROSS-LAYER-STABILITY-2026-12-19 — S-01 壳层对 kernel 边角引用收口契约（HK-01）。
 *
 * 契约：
 *  1) 壳层 src/ 对 kernel 包 0 引用（kernel / kernel-adapters / kernel-sdk-ts / kernel-cli）；
 *  2) diagnostic-redaction 直引 @petri/std/redaction（dev + packaged 路径）；
 *  3) mcp-server 错误日志走壳层本地 logger（不 require kernel-adapters/lib/logger）；
 *  4) runtime-hotswap-wiring 协议摘要取自 runtime-kit layout.protocolFile（不硬编码 kernel-sdk-ts）；
 *  5) 六件套回写 + 证据落盘。
 */
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { computeProtocolDigest } from '../src/main/runtime-hotswap-wiring.js';
import { hasEvidence, readEvidenceText } from '../scripts/asset-archive.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const require = createRequire(import.meta.url);
const read = (rel) => (rel.startsWith('acceptance/') ? readEvidenceText(rel) : fs.readFileSync(path.join(ROOT, rel), 'utf8'));
const exists = (rel) => (rel.startsWith('acceptance/') ? hasEvidence(rel) : fs.existsSync(path.join(ROOT, rel)));
const reg = (id) => JSON.parse(read('docs/DOC-REGISTRY.json')).documents.find((d) => d.id === id);

function walkJs(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walkJs(full, out);
    else if (entry.name.endsWith('.js')) out.push(full);
  }
  return out;
}

const KERNEL_REF_RE = /packages['"]?\s*,\s*['"]kernel|host\/packages\/kernel|kernel-adapters|kernel-sdk-ts|kernel-cli|@petri\/kernel/;

test('壳层 src/ 对 kernel 包 0 引用', () => {
  const offenders = [];
  for (const file of walkJs(path.join(ROOT, 'src'))) {
    const text = fs.readFileSync(file, 'utf8');
    if (KERNEL_REF_RE.test(text)) offenders.push(path.relative(ROOT, file));
  }
  assert.deepEqual(offenders, [], `壳层残留 kernel 引用: ${offenders.join(', ')}`);
});

test('diagnostic-redaction 直引 @petri/std/redaction（dev + packaged）', () => {
  const { resolveDiagnosticRedactionModule, redactSensitiveText } = require(path.join(ROOT, 'src/diagnostic-redaction.js'));
  const resourcesPath = '/Applications/Petri.app/Contents/Resources';
  assert.equal(
    resolveDiagnosticRedactionModule({ isPackaged: true, resourcesPath }),
    path.join(resourcesPath, 'vendor', 'std', 'redaction.js'),
  );
  const devPath = resolveDiagnosticRedactionModule({ isPackaged: false });
  assert.equal(devPath, path.join(ROOT, 'vendor', 'std', 'redaction.js'));
  assert.ok(fs.existsSync(devPath), 'std/redaction.js 存在');
  assert.ok(redactSensitiveText('Authorization: Bearer top-secret').includes('[REDACTED]'), '脱敏行为保持');
});

test('mcp-server 错误日志走壳层本地 logger（不引 kernel-adapters）', () => {
  const text = read('src/mcp-server.js');
  assert.ok(!/kernel-adapters/.test(text), 'mcp-server 不得引用 kernel-adapters');
  assert.match(text, /process\.stderr\.write/, '本地 logger 写 stderr');
  assert.match(text, /mcp_tool_error/, '工具错误事件保留');
  assert.match(text, /mcp_resource_error/, '资源错误事件保留');
});

test('runtime-hotswap-wiring 协议摘要取自 runtime-kit layout.protocolFile', () => {
  const text = read('src/main/runtime-hotswap-wiring.js');
  assert.ok(!/kernel-sdk-ts/.test(text), 'wiring 不得硬编码 kernel-sdk-ts');
  assert.match(text, /protocolFile/, '从 layout.protocolFile 取协议契约文件');
  assert.equal(typeof computeProtocolDigest, 'function', 'computeProtocolDigest 可测');
  const expected = crypto
    .createHash('sha256')
    .update(fs.readFileSync(path.join(ROOT, 'vendor', 'kernel-sdk-ts', 'protocol.js')))
    .digest('hex');
  assert.equal(computeProtocolDigest(), expected, '摘要值与协议文件 sha256 一致');
});

test('六件套回写 + 证据落盘', () => {
  const d = reg('CROSS-LAYER-STABILITY-2026-12-19');
  assert.ok(d, 'registry 条目存在');
  assert.equal(d.kind, 'work-package');
  assert.equal(d.path, 'docs/cross-layer-stability-plan-2026-12-19.md');
  assert.equal(d.truthDomain, 'cross-layer-stability');
  const plan = read(d.path);
  assert.match(plan, /S-01[^\n]*已收口/, 'plan 台账 S-01 已收口');
  assert.match(read('docs/README.md'), /cross-layer-stability-plan-2026-12-19\.md/);
  // audit:compact 会把旧链行轮转进 archive/checkpoints：活跃台 + 归档台合起来查（轮转不改写历史）。
  const auditCorpus = [
    read('docs/AUDIT-LOG.md'),
    ...fs.readdirSync(path.join(ROOT, 'docs', 'archive', 'checkpoints'))
      .filter((f) => f.endsWith('.md'))
      .map((f) => read(`docs/archive/checkpoints/${f}`)),
  ].join('\n');
  assert.match(auditCorpus, /CROSS-LAYER-STABILITY-2026-12-19/, 'AUDIT-LOG（活跃或归档）记录 CROSS-LAYER-STABILITY');
  assert.match(read('docs/next-steps-roadmap.md'), /CROSS-LAYER-STABILITY-2026-12-19/);
  assert.match(read('docs/project-workspace-handoff.md'), /CROSS-LAYER-STABILITY-2026-12-19/);
  for (const f of ['REPORT.md', 'hk01-red.txt', 'hk01-green.txt', 'targeted-tests.txt']) {
    assert.ok(exists(`acceptance/cross-layer-stability-2026-12-19/${f}`), `证据 ${f} 在场`);
  }
});

// ── S-09 启动时 plugin load failed：src/plugin/paths.js resolveProjectRoot 仍指向 host/（SERVER-PROMOTE 遗留）──

test('S-09 plugin 路径：dev PROJECT_ROOT = 仓根，server 装配文件可解析', () => {
  const script = [
    "const path = require('path');",
    "const p = require('./src/plugin/paths.js');",
    "process.stdout.write('S09_JSON:' + JSON.stringify({",
    "  projectRoot: p.PROJECT_ROOT,",
    "  pluginLoader: path.join(p.PROJECT_ROOT, 'server', 'plugin-loader.js'),",
    "  config: path.join(p.PROJECT_ROOT, 'server', 'config.js'),",
    "}) + '\\n');",
  ].join('\n');
  const r = spawnSync(process.execPath, ['-e', script], {
    cwd: ROOT,
    env: { ...process.env, PETRI_LOCAL_DATA_DIR: '/tmp/petri-s09-test' },
    encoding: 'utf8',
  });
  assert.equal(r.status, 0, r.stderr);
  const line = r.stdout.split('\n').find((l) => l.startsWith('S09_JSON:'));
  assert.ok(line, '子进程输出 S09_JSON');
  const out = JSON.parse(line.slice('S09_JSON:'.length));
  assert.equal(out.projectRoot, ROOT, 'dev PROJECT_ROOT 应为仓根（不再指向 host/）');
  assert.ok(fs.existsSync(out.pluginLoader), 'server/plugin-loader.js 可解析');
  assert.ok(fs.existsSync(out.config), 'server/config.js 可解析');
});

test('S-09 plugin 路径：packaged PROJECT_ROOT = process.resourcesPath（无 host 后缀）', () => {
  const script = [
    "const electronId = require.resolve('electron');",
    "require.cache[electronId] = { id: electronId, filename: electronId, loaded: true, exports: { app: { isPackaged: true, getPath: () => '/tmp' } } };",
    "process.resourcesPath = '/Applications/Petri.app/Contents/Resources';",
    "const p = require('./src/plugin/paths.js');",
    "process.stdout.write('S09_JSON:' + JSON.stringify({ projectRoot: p.PROJECT_ROOT }) + '\\n');",
  ].join('\n');
  const r = spawnSync(process.execPath, ['-e', script], { cwd: ROOT, encoding: 'utf8' });
  assert.equal(r.status, 0, r.stderr);
  const line = r.stdout.split('\n').find((l) => l.startsWith('S09_JSON:'));
  assert.ok(line, '子进程输出 S09_JSON');
  assert.equal(
    JSON.parse(line.slice('S09_JSON:'.length)).projectRoot,
    '/Applications/Petri.app/Contents/Resources',
    'packaged PROJECT_ROOT 应为 resourcesPath（server/ 在 Resources/server）',
  );
});

test('S-09 plugin 路径：plugin-manager 顶层 require 不再断链（MODULE_NOT_FOUND 消除）', () => {
  const script = [
    "const p = require('./src/plugin-manager.js');",
    "process.stdout.write('S09_JSON:' + JSON.stringify({ loadAllPlugins: typeof p.loadAllPlugins }) + '\\n');",
  ].join('\n');
  const r = spawnSync(process.execPath, ['-e', script], {
    cwd: ROOT,
    env: { ...process.env, PETRI_LOCAL_DATA_DIR: '/tmp/petri-s09-test' },
    encoding: 'utf8',
  });
  assert.equal(r.status, 0, r.stderr);
  const line = r.stdout.split('\n').find((l) => l.startsWith('S09_JSON:'));
  assert.ok(line, '子进程输出 S09_JSON');
  assert.equal(JSON.parse(line.slice('S09_JSON:'.length)).loadAllPlugins, 'function', 'plugin-manager 导出 loadAllPlugins');
});

test('S-09 台账回写 + 证据落盘', () => {
  const plan = read('docs/cross-layer-stability-plan-2026-12-19.md');
  assert.match(plan, /S-09[^\n]*已收口/, 'plan 台账 S-09 已收口');
  for (const f of ['S09-REPORT.md', 's09-hk01-red.txt', 's09-hk01-green.txt', 's09-targeted-tests.txt']) {
    assert.ok(exists(`acceptance/cross-layer-stability-2026-12-19/${f}`), `证据 ${f} 在场`);
  }
});

// ── S-02 shell-kit 边界复核：维持独立仓 + 冻结新增（2 包 0.1.0）──

test('S-02 shell-kit 边界：维持独立 + 冻结新增落档（2 包 0.1.0）', () => {
  const plan = read('docs/cross-layer-stability-plan-2026-12-19.md');
  assert.match(plan, /S-02[^\n]*已收口/, 'plan 台账 S-02 已收口');
  const overview = read('docs/architecture/petri-architecture-overview-2026-12-17.md');
  assert.match(overview, /维护边界（2026-12-19，S-02 复核）/, '架构总览 §7 维护边界段');
  assert.match(overview, /冻结新增/, '维护边界=冻结新增');
  const pin = JSON.parse(read('shell-kit-repo.pin.json'));
  assert.deepEqual(Object.keys(pin.packages).sort(), ['@petri/electron-backend', '@petri/electron-security'], 'shell-kit 包集合冻结 2 包');
  assert.ok(Object.values(pin.packages).every((v) => v === '0.1.0'), 'shell-kit 版本冻结 0.1.0');
  for (const f of ['S02-REPORT.md', 's02-hk01-red.txt', 's02-hk01-green.txt', 's02-closeout.txt']) {
    assert.ok(exists(`acceptance/cross-layer-stability-2026-12-19/${f}`), `证据 ${f} 在场`);
  }
});

// ── S-05 frontend 3 环 + pages/project-workspace 公共 barrel 归位 ──

function listFrontendTs(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) listFrontendTs(full, out);
    else if (/\.(ts|tsx)$/.test(entry.name) && !/\.test\.(ts|tsx)$/.test(entry.name)) out.push(full);
  }
  return out;
}

function buildFrontendGraph() {
  const srcRoot = path.join(ROOT, 'frontend', 'src');
  const files = listFrontendTs(srcRoot);
  const relSet = new Set(files.map((f) => path.relative(srcRoot, f).split(path.sep).join('/')));
  const resolveSpec = (fromRel, spec) => {
    if (!spec.startsWith('./') && !spec.startsWith('../') && !spec.startsWith('@/')) return null;
    const base = spec.startsWith('@/')
      ? spec.slice(2)
      : path.posix.normalize(path.posix.join(path.posix.dirname(fromRel), spec));
    if (/\.(css|json|svg|png|jpg|jpeg|webp|woff2?)$/.test(base)) return null;
    for (const cand of [base, `${base}.ts`, `${base}.tsx`, `${base}/index.ts`, `${base}/index.tsx`]) {
      if (relSet.has(cand)) return cand;
    }
    return null;
  };
  const graph = new Map();
  const importRe = /(?:from\s+|import\s*\(\s*)['"]([^'"]+)['"]/g;
  for (const file of files) {
    const rel = path.relative(srcRoot, file).split(path.sep).join('/');
    const text = fs.readFileSync(file, 'utf8');
    const deps = new Set();
    let m;
    while ((m = importRe.exec(text))) {
      const target = resolveSpec(rel, m[1]);
      if (target && target !== rel) deps.add(target);
    }
    graph.set(rel, [...deps]);
  }
  return graph;
}

function tarjanCycles(graph) {
  let index = 0;
  const idx = new Map();
  const low = new Map();
  const onStack = new Set();
  const stack = [];
  const cycles = [];
  const strong = (v) => {
    idx.set(v, index);
    low.set(v, index);
    index += 1;
    stack.push(v);
    onStack.add(v);
    for (const w of graph.get(v) || []) {
      if (!idx.has(w)) {
        strong(w);
        low.set(v, Math.min(low.get(v), low.get(w)));
      } else if (onStack.has(w)) {
        low.set(v, Math.min(low.get(v), idx.get(w)));
      }
    }
    if (low.get(v) === idx.get(v)) {
      const comp = [];
      let w;
      do {
        w = stack.pop();
        onStack.delete(w);
        comp.push(w);
      } while (w !== v);
      if (comp.length > 1) cycles.push(comp.sort().join(' | '));
    }
  };
  for (const v of graph.keys()) if (!idx.has(v)) strong(v);
  return cycles.sort();
}

test('S-05 frontend 无环（@/ 别名解析 + Tarjan SCC）', () => {
  const cycles = tarjanCycles(buildFrontendGraph());
  assert.deepEqual(cycles, [], `前端存在环：\n${cycles.join('\n')}`);
});

test('S-05 pages/project-workspace 不再被当公共 barrel', () => {
  const srcRoot = path.join(ROOT, 'frontend', 'src');
  const offenders = [];
  for (const file of listFrontendTs(srcRoot)) {
    const rel = path.relative(srcRoot, file).split(path.sep).join('/');
    if (rel === 'App.tsx' || rel.startsWith('pages/project-workspace')) continue;
    const text = fs.readFileSync(file, 'utf8');
    if (/from ['"]@\/pages\/project-workspace['"]/.test(text)) offenders.push(rel);
  }
  assert.deepEqual(offenders, [], `仍从页面 barrel 导入：${offenders.join(', ')}`);
  const page = read('frontend/src/pages/project-workspace.tsx');
  assert.ok(!/^export \{/m.test(page), '页面不再 re-export 子组件');
  assert.ok(!/from '@\/lib\/selectionBus'/.test(read('frontend/src/lib/events.ts')), 'events 不 import selectionBus');
  assert.ok(!/from '@\/hooks\/useAiSettings'/.test(read('frontend/src/lib/model-catalog.ts')), 'model-catalog 不 import useAiSettings');
});

test('S-05 台账回写 + 证据落盘', () => {
  const plan = read('docs/cross-layer-stability-plan-2026-12-19.md');
  assert.match(plan, /S-05[^\n]*已收口/, 'plan 台账 S-05 已收口');
  for (const f of ['S05-REPORT.md', 's05-hk01-red.txt', 's05-hk01-green.txt', 's05-closeout.txt']) {
    assert.ok(exists(`acceptance/cross-layer-stability-2026-12-19/${f}`), `证据 ${f} 在场`);
  }
});

// ── S-04 架构门禁修复：CRUISE_TARGETS 补 server + R3/R4 ^server + @/ 解析 ──

test('S-04 架构门禁：cruise 覆盖 server、R3/R4 指向 server、@/ 可解析（0 违规 0 环）', async () => {
  const cruiseSrc = read('scripts/lib/arch-cruise.mjs');
  assert.match(cruiseSrc, /CRUISE_TARGETS = \['src', 'server', 'frontend\/src'\]/, 'CRUISE_TARGETS 含 server（不含 host）');
  const dc = read('.dependency-cruiser.cjs');
  assert.match(dc, /from: \{ path: '\^server' \}/, 'R3 from ^server');
  assert.match(dc, /to: \{ path: '\^server' \}/, 'R4 to ^server');
  assert.match(
    dc,
    /tsConfig: \{ fileName: path\.join\(path\.dirname\(module\.filename\), 'frontend', 'tsconfig\.json'\) \}/,
    'tsConfig 指向前端 tsconfig（@/ 别名可解析）',
  );
  const { runSharedCruise } = await import('../scripts/lib/arch-cruise.mjs');
  const { violations, totalCruised } = runSharedCruise();
  const rHits = violations.filter((v) => /^R\d-/.test(v.rule?.name || ''));
  const cycles = violations.filter((v) => /cycle/i.test(v.rule?.name || ''));
  assert.deepEqual(rHits.map((v) => `${v.rule.name}:${v.from?.name}->${v.to?.name}`), [], 'R1-R6 0 违规');
  assert.deepEqual(
    cycles.map((v) => (v.cycle || []).map((m) => (typeof m === 'string' ? m : m.name)).join(' -> ')),
    [],
    '0 环',
  );
  assert.ok(totalCruised >= 2000, `cruise 模块数应覆盖 server+src+frontend/src（实测 ${totalCruised}）`);
});

test('S-04 台账回写 + 证据落盘', () => {
  const plan = read('docs/cross-layer-stability-plan-2026-12-19.md');
  assert.match(plan, /S-04[^\n]*已收口/, 'plan 台账 S-04 已收口');
  for (const f of ['S04-REPORT.md', 's04-hk01-red.txt', 's04-hk01-green.txt', 's04-closeout.txt']) {
    assert.ok(exists(`acceptance/cross-layer-stability-2026-12-19/${f}`), `证据 ${f} 在场`);
  }
});

// ── S-06 libs→server 5 条反向依赖收编 + 方向门禁 ──

test('S-06 libs 纯共享层：零 server 反向依赖（方向门禁）', () => {
  const libsRoot = path.join(ROOT, 'libs');
  const offenders = [];
  const walk = (dir) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, e.name);
      if (e.isDirectory()) { walk(full); continue; }
      if (!e.name.endsWith('.js')) continue;
      const text = fs.readFileSync(full, 'utf8');
      const rel = path.relative(ROOT, full).split(path.sep).join('/');
      if (/require\(\s*['"][^'"]*server\//.test(text) || /require\(\s*path\.join\([^)]*['"]server['"]/.test(text)) offenders.push(rel);
    }
  };
  walk(libsRoot);
  assert.deepEqual(offenders, [], `libs 仍反向依赖 server：${offenders.join(', ')}`);
  assert.ok(fs.existsSync(path.join(ROOT, 'server/boot/init-shared-backend.js')), 'init 迁入 server/boot');
  assert.ok(fs.existsSync(path.join(ROOT, 'server/domain/project-run-layout.js')), 'project-run-layout 迁入 server/domain');
  assert.ok(!fs.existsSync(path.join(ROOT, 'libs/libcore/init.js')), 'libs/libcore/init.js 已移除');
  assert.ok(!fs.existsSync(path.join(ROOT, 'libs/libcore/project-run-layout.js')), 'libs/libcore/project-run-layout.js 已移除');
  const barrel = require(path.join(ROOT, 'libs/libcore/index.js'));
  assert.deepEqual(Object.keys(barrel).sort(), ['configure'], 'barrel 仅导出 configure');
  assert.match(read('server/agent-runner.js'), /require\('\.\/domain\/agent-workflow'\)/, 'agent-workflow 注入改由 server 直调');
});

test('S-06 台账回写 + 证据落盘', () => {
  const plan = read('docs/cross-layer-stability-plan-2026-12-19.md');
  assert.match(plan, /S-06[^\n]*已收口/, 'plan 台账 S-06 已收口');
  for (const f of ['S06-REPORT.md', 's06-hk01-red.txt', 's06-hk01-green.txt', 's06-closeout.txt']) {
    assert.ok(exists(`acceptance/cross-layer-stability-2026-12-19/${f}`), `证据 ${f} 在场`);
  }
});

// ── S-07 server 子域双向边收编 + 死代码/断链 shim 清理 + port-guard 本地化 ──

const SERVER_SUBDOMAINS = ['routes', 'helpers', 'agent-tools', 'packs', 'mcp', 'domain', 'governance', 'compat', 'db', 'boot', 'jobs', 'mobile-gateway'];
// 唯一登记留存的双向对：helpers ↔ packs（helpers/tools-executor/job-run-finalizer.js 注入
// packs/result/result-archive；result-archive 归 packs/result 是 W10-01 领域桶契约，不可回迁）。
const ALLOWED_BIDIR_PAIRS = new Set(['helpers <> packs']);

function collectServerSubdomainEdges() {
  const srv = path.join(ROOT, 'server');
  const subOf = (rel) => {
    const p = rel.split('/');
    return SERVER_SUBDOMAINS.includes(p[1]) ? p[1] : null;
  };
  const files = [];
  const walk = (d) => {
    for (const e of fs.readdirSync(d, { withFileTypes: true })) {
      const full = path.join(d, e.name);
      if (e.isDirectory()) { if (e.name !== 'node_modules') walk(full); }
      else if (e.name.endsWith('.js')) files.push(full);
    }
  };
  walk(srv);
  const edges = new Map();
  for (const f of files) {
    const rel = path.relative(ROOT, f).split(path.sep).join('/');
    const from = subOf(rel);
    if (!from) continue;
    const text = fs.readFileSync(f, 'utf8');
    const re = /require\(\s*['"]([^'"]+)['"]/g;
    let m;
    while ((m = re.exec(text))) {
      const spec = m[1];
      if (!spec.startsWith('.')) continue;
      const target = path.normalize(path.join(path.dirname(rel), spec)).split(path.sep).join('/');
      if (!target.startsWith('server/')) continue;
      const to = subOf(target);
      if (!to || to === from) continue;
      const key = `${from} -> ${to}`;
      if (!edges.has(key)) edges.set(key, new Set());
      edges.get(key).add(`${rel} => ${target}`);
    }
  }
  return edges;
}

test('S-07 server 子域：无新增双向边（唯一登记留存 helpers→packs）', () => {
  const edges = collectServerSubdomainEdges();
  const dirsByPair = new Map();
  for (const [key, files] of edges) {
    const [a, b] = key.split(' -> ');
    const pk = [a, b].sort().join(' <> ');
    const dir = dirsByPair.get(pk) || {};
    dir[key] = files.size;
    dirsByPair.set(pk, dir);
  }
  const offenders = [];
  for (const [pk, dir] of dirsByPair) {
    if (Object.keys(dir).length > 1 && !ALLOWED_BIDIR_PAIRS.has(pk)) {
      for (const k of Object.keys(dir)) offenders.push(`${k} (${dir[k]})`);
    }
  }
  assert.deepEqual(offenders, [], `出现未登记的双向边：${offenders.join(', ')}`);
  // 已收编方向归零（逐对断言，防回退）
  for (const key of ['helpers -> agent-tools', 'packs -> agent-tools', 'mcp -> agent-tools', 'governance -> domain', 'mobile-gateway -> routes', 'packs -> routes', 'packs -> mcp', 'helpers -> routes']) {
    assert.equal(edges.has(key) ? edges.get(key).size : 0, 0, `${key} 应已归零`);
  }
  const allowed = edges.get('helpers -> packs');
  assert.equal(allowed ? allowed.size : 0, 1, 'helpers→packs 仅余 job-run-finalizer 1 条登记边');
});

test('S-07 死代码/断链 shim 清理 + port-guard 本地化 + 迁移落位', () => {
  assert.ok(!exists('server/mcp/branch-context.js'), '死代码 branch-context.js 已删除');
  assert.ok(!exists('src/owned-backend-supervisor.js'), '断链 shim owned-backend-supervisor.js 已删除');
  const pg = read('server/port-guard.js');
  assert.ok(!/require\([^)]*electron-backend/.test(pg), 'server/port-guard 不再 require 壳层包');
  assert.match(pg, /PORT_IN_USE_EXIT_CODE = 77/, 'port-guard 本地实现保留退出码 77');
  for (const f of [
    'server/helpers/agent/vision-image-io.js',
    'server/helpers/agent/workspace-tools-internals.js',
    'server/helpers/agent/security-boundaries.js',
    'server/helpers/agent/tool-metadata.js',
    'server/helpers/agent/agent-loop-control.js',
    'server/helpers/agent/agent-progress-digest.js',
    'server/agent-tools/domain-availability.js',
    'server/agent-tools/approval-input-revalidation.js',
    'server/agent-tools/trust-overview.js',
    'server/agent-tools/trajectory-events.js',
  ]) {
    assert.ok(exists(f), `收编落位 ${f} 在场`);
  }
  const sv = read('libs/libcore/schema-versions.js');
  assert.match(sv, /SCIENTIFIC_TASK_SPEC_VERSION/, '域契约版本号收编 schema-versions');
  assert.match(read('server/governance/g0-baseline.js'), /libs\/libcore\/schema-versions/, 'g0-baseline 版本取自 schema-versions（governance 不 require domain）');
});

test('S-07 台账回写 + 证据落盘', () => {
  const plan = read('docs/cross-layer-stability-plan-2026-12-19.md');
  assert.match(plan, /S-07[^\n]*已收口/, 'plan 台账 S-07 已收口');
  for (const f of ['S07-REPORT.md', 's07-hk01-red.txt', 's07-hk01-green.txt', 's07-closeout.txt']) {
    assert.ok(exists(`acceptance/cross-layer-stability-2026-12-19/${f}`), `证据 ${f} 在场`);
  }
});

// ── S-03 七仓 19 包真实消费矩阵机械核对 ─────────────────────────────────────
// 七仓 = 平级独立仓；vendor 挂载 19 个包级软链（6+7+1+1+2+1+1）。
// 生产层口径：frontend/src / src / server / libs（不含 test/ 与 scripts/）。
const REPO_PACKAGES = {
  'petri-kernel': ['kernel', 'kernel-adapters', 'kernel-cli', 'kernel-sdk-ts', 'shared-config', 'std'],
  'petri-host-sdk': ['host-executors', 'host-policy', 'host-protocol', 'host-run-state', 'host-runtime', 'host-sdk', 'host-tools'],
  'petri-runtime-kit': ['runtime-kit'],
  'petri-pack-kit': ['pack-sdk'],
  'petri-shell-kit': ['electron-backend', 'electron-security'],
  'petri-skill-kit': ['skill-sdk'],
  'petri-copilot-ui': ['copilot-ui'],
};
const ALL_PACKAGES = Object.values(REPO_PACKAGES).flat().sort();
const CONSUMPTION_LAYERS = ['frontend/src', 'src', 'server', 'libs'];
// 冻结矩阵（每个包在哪些生产层有多少个消费文件）；消费面变化必须同批更新本表。
// server 列含 server/runtime-probe.js 探针清单（12 包）对应消费。
const EXPECTED_CONSUMPTION = {
  'copilot-ui': { 'frontend/src': 3 },
  'electron-backend': { src: 3, libs: 1 },
  'electron-security': { src: 6 },
  'host-executors': { server: 4 },
  'host-policy': { server: 2 },
  'host-protocol': { server: 2 },
  'host-run-state': { server: 1 },
  'host-runtime': { server: 1 },
  'host-sdk': { server: 1 },
  'host-tools': { server: 2 },
  // LARGE-FILE-OPT W2B（2026-12-22）：result-contracts-selection.js（canonical-json）+ knowledge-space-search.js（embedding-dim-guard）拆出后各 +1 消费文件 → kernel server 80→82。
  // domain-tool-loader.js 复用 kernel/agent/provider-tool-names.js 投影工具名，新增一个消费文件。
  kernel: { 'frontend/src': 2, server: 83 },
  'kernel-adapters': { server: 48, libs: 3 },
  'kernel-cli': { server: 1 },
  'kernel-sdk-ts': { server: 1 },
  'pack-sdk': { server: 4, libs: 1 },
  'runtime-kit': { src: 1 },
  'shared-config': { 'frontend/src': 5, server: 22 },
  'skill-sdk': { server: 1 },
  std: { src: 1, server: 36 },
};
// 七仓→消费层归属（由上面逐包矩阵归并；防「kernel → 壳层」类凭印象误判）。
const EXPECTED_REPO_LAYERS = {
  'petri-kernel': ['frontend/src', 'src', 'server', 'libs'],
  'petri-host-sdk': ['server'],
  'petri-runtime-kit': ['src'],
  'petri-pack-kit': ['server', 'libs'],
  'petri-shell-kit': ['src', 'libs'],
  'petri-skill-kit': ['server'],
  'petri-copilot-ui': ['frontend/src'],
};
const CODE_EXTS = /\.(js|mjs|cjs|ts|tsx)$/;
function walkCode(dir, out = []) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name === 'dist') continue;
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) walkCode(full, out);
    else if (CODE_EXTS.test(entry.name)) out.push(full);
  }
  return out;
}
const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
function runtimeProbePackages() {
  const probe = read('server/runtime-probe.js');
  const m = probe.match(/PACKAGE_DIRS\s*=\s*\[([\s\S]*?)\]/);
  return m ? [...m[1].matchAll(/['"]([A-Za-z0-9_-]+)['"]/g)].map((x) => x[1]) : [];
}
function packageMatchers(pkg, pkgName) {
  const e = escapeRe(pkg);
  return [
    new RegExp(`(?:require\\(\\s*|from\\s+|import\\(\\s*|require\\.resolve\\(\\s*)['"][^'"]*vendor/${e}(?![A-Za-z0-9_-])`),
    new RegExp(`require\\([^\\n;]*vendor/${e}(?![A-Za-z0-9_-])`),
    new RegExp(`['"]host['"]\\s*,\\s*['"]packages['"]\\s*,\\s*['"]${e}['"]`),
    new RegExp(`['"]vendor['"]\\s*,\\s*['"]${e}['"]`),
    new RegExp(`['"]packages['"]\\s*,\\s*['"]${e}['"]`),
    new RegExp(`['"]\\.\\.?[^'"]*vendor/${e}(?![A-Za-z0-9_-])`),
    new RegExp(`(?:require\\(\\s*|from\\s+|import\\(\\s*|require\\.resolve\\(\\s*)['"]${escapeRe(pkgName)}(?:/[^'"]*)?['"]`),
  ];
}
function collectConsumption() {
  const probeList = runtimeProbePackages();
  const packageNames = Object.fromEntries(ALL_PACKAGES.map((pkg) => [pkg, JSON.parse(read(`vendor/${pkg}/package.json`)).name]));
  const matchers = Object.fromEntries(ALL_PACKAGES.map((pkg) => [pkg, packageMatchers(pkg, packageNames[pkg])]));
  const consumers = Object.fromEntries(ALL_PACKAGES.map((pkg) => [pkg, Object.fromEntries(CONSUMPTION_LAYERS.map((layer) => [layer, []]))]));
  for (const layer of CONSUMPTION_LAYERS) {
    for (const file of walkCode(path.join(ROOT, layer))) {
      const rel = path.relative(ROOT, file).split(path.sep).join('/');
      const text = fs.readFileSync(file, 'utf8');
      const maybe = /vendor\/|['"]vendor['"]|['"]packages['"]|['"]host['"]|@petri\//.test(text);
      const isProbe = layer === 'server' && rel === 'server/runtime-probe.js';
      if (!maybe && !isProbe) continue;
      for (const pkg of ALL_PACKAGES) {
        let hit = maybe && matchers[pkg].some((re) => re.test(text));
        if (!hit && isProbe && probeList.includes(pkg)) hit = true;
        if (hit) consumers[pkg][layer].push(rel);
      }
    }
  }
  const matrix = {};
  for (const pkg of ALL_PACKAGES) {
    matrix[pkg] = {};
    for (const layer of CONSUMPTION_LAYERS) {
      if (consumers[pkg][layer].length) matrix[pkg][layer] = consumers[pkg][layer].length;
    }
  }
  return { matrix, consumers, probeList };
}

test('S-03 七仓 19 包挂载矩阵：7 仓 19 链接与 pin 版本一致', () => {
  const mounts = fs.readdirSync(path.join(ROOT, 'vendor'), { withFileTypes: true }).filter((e) => e.isSymbolicLink()).map((e) => e.name).sort();
  assert.equal(ALL_PACKAGES.length, 19, '七仓 19 包');
  assert.deepEqual(mounts, ALL_PACKAGES, 'vendor 挂载集合 = 七仓 19 包');
  const counts = {};
  for (const [repo, packages] of Object.entries(REPO_PACKAGES)) {
    counts[repo] = packages.length;
    const pin = JSON.parse(read(`${repo.replace(/^petri-/, '')}-repo.pin.json`));
    assert.equal(pin.repo, `../${repo}`, `${repo} pin 指向`);
    const names = [];
    for (const pkg of packages) {
      const link = path.join(ROOT, 'vendor', pkg);
      assert.ok(fs.lstatSync(link).isSymbolicLink(), `${pkg} 应为包级软链`);
      assert.equal(fs.readlinkSync(link), `../../${repo}/packages/${pkg}`, `${pkg} 软链目标`);
      const pj = JSON.parse(read(`vendor/${pkg}/package.json`));
      names.push(pj.name);
      assert.equal(pin.packages[pj.name], pj.version, `${pj.name} 版本与 ${repo} pin 一致`);
    }
    assert.deepEqual(Object.keys(pin.packages).sort(), names.sort(), `${repo} pin 包集合 = 挂载包集合`);
  }
  assert.deepEqual(counts, {
    'petri-kernel': 6,
    'petri-host-sdk': 7,
    'petri-runtime-kit': 1,
    'petri-pack-kit': 1,
    'petri-shell-kit': 2,
    'petri-skill-kit': 1,
    'petri-copilot-ui': 1,
  }, '七仓包数 6/7/1/1/2/1/1');
});

test('S-03 消费矩阵：四生产层 × 19 包冻结（实际 = 台账）', () => {
  const { matrix, consumers, probeList } = collectConsumption();
  assert.deepEqual(matrix, EXPECTED_CONSUMPTION, `消费矩阵漂移（需同批更新 EXPECTED_CONSUMPTION）：\n实际=${JSON.stringify(matrix, null, 2)}`);
  assert.deepEqual(probeList, ['kernel', 'kernel-adapters', 'kernel-cli', 'kernel-sdk-ts', 'shared-config', 'std', 'host-policy', 'host-protocol', 'host-run-state', 'host-runtime', 'host-sdk', 'host-tools'], 'runtime-probe 12 包探针清单');
  for (const [repo, layers] of Object.entries(EXPECTED_REPO_LAYERS)) {
    const derived = [...new Set(REPO_PACKAGES[repo].flatMap((pkg) => Object.keys(matrix[pkg] || {})))].sort();
    assert.deepEqual(derived, [...layers].sort(), `${repo} 消费层归属`);
  }
  for (const pkg of ['kernel', 'kernel-adapters', 'kernel-cli', 'kernel-sdk-ts']) {
    assert.equal(matrix[pkg].src, undefined, `${pkg} 不被壳层 src 消费`);
    assert.equal(consumers[pkg]['frontend/src'].filter((f) => !f.endsWith('.test.ts')).length, 0, `${pkg} 前端仅允许 drift 测试`);
  }
  assert.ok(consumers.kernel['frontend/src'].every((f) => f.endsWith('.test.ts')), 'kernel 前端消费者仅 drift 测试');
  assert.equal(matrix['runtime-kit'].server, undefined, 'runtime-kit 只被壳层消费（server 0）');
  assert.equal(matrix['electron-backend'].server, undefined, 'electron-backend 不被 server 消费');
  assert.equal(matrix['electron-security'].server, undefined, 'electron-security 不被 server 消费');
  assert.deepEqual(Object.keys(matrix['copilot-ui']), ['frontend/src'], 'copilot-ui 只被前端消费');
  assert.deepEqual(Object.keys(matrix['skill-sdk']), ['server'], 'skill-sdk 只被后端消费');
  assert.deepEqual(Object.keys(matrix['runtime-kit']), ['src'], 'runtime-kit 只被壳层消费');
});

test('S-03 台账回写 + 证据落盘', () => {
  const plan = read('docs/cross-layer-stability-plan-2026-12-19.md');
  assert.match(plan, /S-03[^\n]*已收口/, 'plan 台账 S-03 已收口');
  assert.match(plan, /S-03 七仓 19 包消费矩阵/, 'plan §6 S-03 执行记录含消费矩阵');
  for (const f of ['S03-REPORT.md', 's03-hk01-red.txt', 's03-hk01-green.txt', 's03-closeout.txt']) {
    assert.ok(exists(`acceptance/cross-layer-stability-2026-12-19/${f}`), `证据 ${f} 在场`);
  }
});

// ── S-08 七仓隔离门禁 + host-sdk vendor 快照裁决（R1 选 c） ─────────────────
test('S-08 七仓隔离门禁：7 仓零跨仓依赖 + host-sdk vendor.lock 白名单（gate:repo-isolation）', async () => {
  const { scanRepoIsolation, findSourceViolations } = await import('../scripts/repo-isolation-gate.mjs');
  const result = scanRepoIsolation();
  assert.equal(result.ok, true, `隔离门禁违规：\n${result.violations.join('\n')}`);
  assert.deepEqual(result.violations, []);
  assert.equal(result.reposScanned.length, 7, '扫描 7 独立仓');
  assert.equal(result.vendorLockFiles, 115, 'host-sdk vendor.lock 声明 115 文件');
  assert.equal(result.verifiedSnapshotFiles + result.uncomparableSnapshotFiles, 115, '快照 115 文件逐文件与 kernel pin 对齐');
  assert.deepEqual(result.whitelistedSiblingRefFiles, ['petri-host-sdk/scripts/vendor-sync.mjs'], '源码 sibling 引用唯一例外=vendor-sync 同步工具');
  const own = new Set(['@petri/runtime-kit']);
  assert.ok(findSourceViolations('petri-runtime-kit', 'x.js', "require('../petri-kernel/index.js')", own).length > 0, 'sibling 路径被拦截');
  assert.ok(findSourceViolations('petri-runtime-kit', 'x.js', "import { x } from '@petri/host-sdk';", own).length > 0, '跨仓 @petri import 被拦截');
  assert.equal(findSourceViolations('petri-runtime-kit', 'x.js', "// ../petri-kernel 注释\nconst t = 'petri-runtime-kit-tmp';\nmodule.exports = t;", own).length, 0, '注释与自有仓名放行');
  const pkg = JSON.parse(read('package.json'));
  assert.equal(pkg.scripts['gate:repo-isolation'], 'node scripts/repo-isolation-gate.mjs');
  assert.match(pkg.scripts.closeout, /--gate gate:repo-isolation/, 'closeout 纳入 gate:repo-isolation');
});

test('S-08 host-sdk vendor 快照裁决（R1 选 c）+ 同步规则落档', async () => {
  const arch = read('docs/architecture/petri-architecture-overview-2026-12-17.md');
  assert.match(arch, /仅快照范围文件变更才需同步/, '架构总览记录 R1-c 同步规则');
  assert.match(arch, /gate:repo-isolation/, '架构总览记录隔离门禁');
  const plan = read('docs/cross-layer-stability-plan-2026-12-19.md');
  assert.match(plan, /R1 选 c/, 'plan 记录 R1 裁决选 c');
  assert.match(plan, /仅快照范围文件变更才需同步/, 'plan 记录同步规则');
  const { scanRepoIsolation } = await import('../scripts/repo-isolation-gate.mjs');
  const result = scanRepoIsolation();
  assert.equal(result.ok, true, '隔离门禁通过（含快照 vs kernel pin 内容一致）');
  assert.equal(result.vendorLockFiles, 115);
});

test('S-08 台账回写 + 证据落盘', () => {
  const plan = read('docs/cross-layer-stability-plan-2026-12-19.md');
  assert.match(plan, /S-08[^\n]*已收口/, 'plan 台账 S-08 已收口');
  assert.match(plan, /状态：`completed`/, '动态包全部清账 → completed');
  for (const f of ['S08-REPORT.md', 's08-hk01-red.txt', 's08-hk01-green.txt', 's08-closeout.txt']) {
    assert.ok(exists(`acceptance/cross-layer-stability-2026-12-19/${f}`), `证据 ${f} 在场`);
  }
  const doc = JSON.parse(read('docs/DOC-REGISTRY.json')).documents.find((d) => d.path === 'docs/cross-layer-stability-plan-2026-12-19.md');
  assert.equal(doc.status, 'completed', 'DOC-REGISTRY 动态包 completed');
});
