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

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const require = createRequire(import.meta.url);
const read = (rel) => fs.readFileSync(path.join(ROOT, rel), 'utf8');
const exists = (rel) => fs.existsSync(path.join(ROOT, rel));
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
    path.join(resourcesPath, 'host', 'packages', 'std', 'redaction.js'),
  );
  const devPath = resolveDiagnosticRedactionModule({ isPackaged: false });
  assert.equal(devPath, path.join(ROOT, 'host', 'packages', 'std', 'redaction.js'));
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
    .update(fs.readFileSync(path.join(ROOT, 'host', 'packages', 'kernel-sdk-ts', 'protocol.js')))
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
  assert.match(read('docs/AUDIT-LOG.md'), /CROSS-LAYER-STABILITY-2026-12-19/);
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
