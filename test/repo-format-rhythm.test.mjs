/**
 * FORMAT-RHYTHM-REMEDIATION-2026-12-19 — 项目格式与开发节奏整改契约（HK-01）。
 *
 * 用户发令 2026-12-19「行 你设计一下 直接把所有待做的任务一次性推完 中间不要暂停」：
 * 承接同日只读「项目格式与开发节奏全景审查」12 项发现，逐切片红绿先行。
 *  S-01 仓库漂移修复：源码树零已跟踪运行产物、server/petri.db* 被 ignore 覆盖、
 *       AGENTS.md 目录图与独立仓协作条目同现读一致、过期配置注释归位。
 * （后续切片的契约在同一文件追加。）
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { hasEvidence, listEvidenceFiles, readEvidenceBuffer, readEvidenceText } from '../scripts/asset-archive.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, '..');
const read = (rel) => (rel.startsWith('acceptance/') ? readEvidenceText(rel) : fs.readFileSync(path.join(ROOT, rel), 'utf8'));
const cleanEnv = { ...process.env };
delete cleanEnv.NODE_TEST_CONTEXT;
const git = (args) => spawnSync('git', args, { cwd: ROOT, encoding: 'utf8', env: cleanEnv });
const spawnNode = (cmd, args, opts = {}) =>
  spawnSync(cmd, args, { cwd: ROOT, encoding: 'utf8', timeout: 180000, maxBuffer: 64 * 1024 * 1024, env: cleanEnv, ...opts });
const runNode = (args, opts) => spawnNode(process.execPath, args, opts);

const SOURCE_ROOTS = ['src', 'server', 'libs', 'frontend/src', 'vendor', 'build', 'resources'];
const RUNTIME_ARTIFACT = /\.(db|db-wal|db-shm|log|bak)$/;

test('S-01 源码树零已跟踪运行产物（*.db / -wal / -shm / *.log / *.bak）', () => {
  const out = git(['ls-files', '--', ...SOURCE_ROOTS]);
  assert.equal(out.status, 0, out.stderr);
  const tracked = out.stdout.split('\n').filter((f) => RUNTIME_ARTIFACT.test(f));
  assert.deepEqual(tracked, [], `运行产物不得入库：${tracked.join(', ')}`);
});

test('S-01 后端默认库及其旁文件被仓内 .gitignore 覆盖（server/petri.db*）', () => {
  for (const f of ['server/petri.db', 'server/petri.db-wal', 'server/petri.db-shm']) {
    const probe = git(['check-ignore', '-v', f]);
    assert.equal(probe.status, 0, `${f} 未被 .gitignore 覆盖（目录迁移后旧规则 host/server/petri.db* 失配）`);
    assert.match(probe.stdout, /^\.gitignore:\d+:/, `${f} 的 ignore 规则须落在仓内 .gitignore`);
  }
});

test('S-01 AGENTS.md 目录图与独立仓协作条目同现读一致', () => {
  const agents = read('AGENTS.md');
  assert.equal(agents.includes('host/server'), false, 'AGENTS.md 不得再引用已迁移的 host/server（2026-12-18 提升为根级 server/）');
  assert.ok(agents.includes('`server/`'), 'AGENTS.md 目录图须列出后端 server/');
  assert.ok(agents.includes('`libs/`'), 'AGENTS.md 目录图须列出 libs/');

  const mountDir = path.join(ROOT, 'vendor');
  const links = fs.readdirSync(mountDir).filter((n) => fs.lstatSync(path.join(mountDir, n)).isSymbolicLink());
  assert.ok(agents.includes(`${links.length} 个包级符号链接`), `AGENTS.md 须写明 vendor 现读链接数（${links.length}）`);
  const repos = new Set(links.map((n) => path.basename(fs.readlinkSync(path.join(mountDir, n)).split('/packages/')[0])));
  assert.equal(repos.size, 7, `现读应为 7 个独立仓（${[...repos].join(', ')}）`);
  for (const repo of repos) {
    assert.ok(agents.includes(repo.replace(/^petri-/, '')), `AGENTS.md 须列出独立仓 ${repo}`);
  }
  const pins = fs.readdirSync(ROOT).filter((n) => n.endsWith('-repo.pin.json'));
  for (const pin of pins) {
    assert.ok(agents.includes(pin.replace('-repo.pin.json', '')), `AGENTS.md 须列出 pin ${pin} 对应的仓`);
  }
});

test('S-01 过期配置注释归位（eslint / electron-builder / ci）', () => {
  const eslintComments = read('eslint.config.mjs')
    .split('\n')
    .filter((l) => l.trim().startsWith('//'))
    .join('\n');
  assert.equal(/(^|[^a-z-])core\//.test(eslintComments), false, 'eslint.config.mjs 注释不得再引用已删除的 core/ 目录');
  assert.equal(read('electron-builder.yml').includes('是 gitignored 开发数据库'), false, 'electron-builder.yml 不得再称 server/petri.db 是 gitignored（须与 ignore 规则同真）');
  assert.equal(read('.github/workflows/ci.yml').includes('releases are macOS-only'), false, 'ci.yml 的 macOS-only 注释已过期（存在 release-windows.yml）');
});

// ---------------------------------------------------------------------------
// S-02 门禁补位：gate:tracked-consistency 扩面 + CI 与 closeout 门对齐
// ---------------------------------------------------------------------------
const { analyze, instructionAnchors } = await import(pathToFileURL(path.join(ROOT, 'scripts/gate-tracked-consistency.mjs')).href);
const EMPTY = { map: { rules: [] }, pkg: { scripts: {} }, exemptions: { items: [] } };

test('S-02 tracked-consistency：源码树内已跟踪运行产物即违规（analyze 夹具）', () => {
  const r = analyze({ ...EMPTY, tracked: ['server/petri.db', 'src/main.js', 'server/petri.db-wal', 'docs/x.md', 'acceptance/evidence.db'] });
  assert.deepEqual(r.violations.map((v) => v.path).sort(), ['server/petri.db', 'server/petri.db-wal']);
  assert.ok(r.violations.every((v) => v.reason === 'runtime artifact tracked'));
});

test('S-02 tracked-consistency：AGENTS.md 路径锚与挂载计数（analyze 夹具）', () => {
  const tracked = ['src/ipc/channels.js', 'docs/README.md', 'vendor/kernel', 'server/mcp/registry.js'];
  const links = [{ name: 'kernel', repo: 'kernel' }, { name: 'host-sdk', repo: 'host-sdk' }];
  const ok = analyze({
    ...EMPTY,
    tracked,
    agents: '见 `src/ipc/channels.js`、`docs/`、`server/mcp/registry.js`；`vendor/<pkg>`（2 个包级符号链接：kernel、host-sdk）',
    mountLinks: links,
  });
  assert.deepEqual(ok.violations, []);
  const stale = analyze({
    ...EMPTY,
    tracked,
    agents: '漂移由 `test/ipc-channels-registry.test.mjs` 守护；`host/server/x.js`；`vendor/`（13 个包级符号链接：kernel、host-sdk）',
    mountLinks: links,
  });
  assert.deepEqual(
    stale.violations.map((v) => v.path).sort(),
    ['host/server/x.js', 'test/ipc-channels-registry.test.mjs', 'vendor/'],
  );
  const repoMissing = analyze({ ...EMPTY, tracked, agents: '`vendor/`（2 个包级符号链接：kernel）', mountLinks: links });
  assert.deepEqual(repoMissing.violations, [{ source: 'AGENTS.md', path: 'vendor/', reason: 'repo host-sdk not listed' }]);
  assert.deepEqual(instructionAnchors('`src/{a,b}.js` `vendor/<pkg>` `npm run x` `docs/README.md` `*.pin.json`'), ['docs/README.md']);
});

test('S-02 真实树：gate:tracked-consistency 绿（运行产物 0 · AGENTS.md 锚全部可解析 · 挂载计数一致）', () => {
  const res = runNode(['scripts/gate-tracked-consistency.mjs']);
  assert.equal(res.status, 0, `${res.stdout}\n${res.stderr}`);
  assert.match(res.stdout, /AGENTS\.md 锚 \d+ 个全部可解析；挂载计数一致/);
});

// CI 以镜像供给 7 仓 packages、无兄弟仓 git 元数据，pin 门在 CI 不可判；逐条写明理由，CI 可行后移出。
const CI_GATE_ALLOWLIST = {
  'gate:kernel-repo': 'pin 门：需兄弟仓 HEAD/干净度（CI 仅镜像供给 packages）',
  'gate:runtime-kit': 'pin 门：需兄弟仓 git 元数据',
  'gate:pack-kit': 'pin 门：需兄弟仓 git 元数据',
  'gate:shell-kit': 'pin 门：需兄弟仓 git 元数据',
  'gate:skill-kit': 'pin 门：需兄弟仓 git 元数据',
  'gate:copilot-ui': 'pin 门：需兄弟仓 git 元数据',
};

test('S-02 closeout 门与 CI 差集：缺席 CI 的门必须在白名单内并写明理由（白名单项不得同时已在 CI）', () => {
  const gates = [...JSON.parse(read('package.json')).scripts.closeout.matchAll(/--gate (\S+)/g)].map((m) => m[1]);
  assert.ok(gates.length >= 30, `closeout 门数异常：${gates.length}`);
  const ciLines = new Set(read('.github/workflows/ci.yml').split(/\r?\n/).map((l) => l.trim()));
  const missing = gates.filter((g) => !ciLines.has(`npm run ${g}`));
  const unjustified = missing.filter((g) => !(g in CI_GATE_ALLOWLIST));
  assert.deepEqual(unjustified, [], `以下 closeout 门未进 CI 且无白名单理由：${unjustified.join(', ')}`);
  const staleAllow = Object.keys(CI_GATE_ALLOWLIST).filter((g) => ciLines.has(`npm run ${g}`));
  assert.deepEqual(staleAllow, [], `以下门已进 CI，应移出白名单：${staleAllow.join(', ')}`);
  const ghost = Object.keys(CI_GATE_ALLOWLIST).filter((g) => !gates.includes(g));
  assert.deepEqual(ghost, [], `白名单引用了不存在的门：${ghost.join(', ')}`);
});

// ---------------------------------------------------------------------------
// S-04 checkJs 扩面：计数口径（本仓文件）+ 扩面留因通道 + 高变更率模块入册
// ---------------------------------------------------------------------------
const { collectErrors: collectCheckJsErrors, decideWrite: decideCheckJsWrite } = await import(
  pathToFileURL(path.join(ROOT, 'scripts/checkjs-ratchet.mjs')).href
);

test('S-04 checkJs 棘轮：计数只含本仓文件（collectErrors）', () => {
  const out = [
    'server/db.js(10,5): error TS2345: x',
    'vendor/kernel/loop/loop-contract.js(1,1): error TS7006: y',
    'server/db.js(20,9): error TS2322: z',
    'not an error line',
  ].join('\n');
  assert.deepEqual(collectCheckJsErrors(out), { total: 2, files: { 'server/db.js': 2 } });
});

test('S-04 checkJs 棘轮：上调须「新增模块 + 留因 + 既有模块闭包未涨」（decideWrite）', () => {
  const baseline = { total: 92, targets: ['a.js'] };
  const current = { total: 300, files: {} };
  assert.equal(decideCheckJsWrite({ baseline, current, previousTargetsCurrent: current, targets: ['a.js', 'b.js'], reason: '' }).ok, false, '无留因拒绝上调');
  assert.equal(decideCheckJsWrite({ baseline, current, previousTargetsCurrent: current, targets: ['a.js'], reason: '扩面' }).ok, false, '无新增模块拒绝上调');
  assert.equal(decideCheckJsWrite({ baseline, current, previousTargetsCurrent: { total: 95 }, targets: ['a.js', 'b.js'], reason: '扩面' }).ok, false, '既有模块闭包上涨不豁免');
  assert.deepEqual(decideCheckJsWrite({ baseline, current, previousTargetsCurrent: { total: 92 }, targets: ['a.js', 'b.js'], reason: '扩面' }), { ok: true, added: ['b.js'] });
  assert.deepEqual(decideCheckJsWrite({ baseline, current: { total: 10 }, previousTargetsCurrent: { total: 10 }, targets: ['a.js'], reason: '' }), { ok: true, added: [] }, '下调恒可');
});

test('S-04 checkJs 扩面：高变更率模块入册，基线按文件留痕且合计一致', () => {
  const b = JSON.parse(read('test/checkjs-baseline.json'));
  for (const t of ['server/mcp/registry.js', 'server/agent-runner.js', 'server/loop-orchestrator.js', 'server/db/connection.js']) {
    assert.ok(b.targets.includes(t), `checkJs 棘轮 TARGETS 须含 ${t}`);
  }
  assert.equal(Object.values(b.files).reduce((a, n) => a + n, 0), b.total, '按文件读数合计须等于 total');
  assert.ok(Array.isArray(b.expansions) && b.expansions.some((e) => e.added.includes('server/agent-runner.js') && e.reason), '扩面须留因');
  const res = runNode(['scripts/checkjs-ratchet.mjs']);
  assert.equal(res.status, 0, `${res.stdout}\n${res.stderr}`);
});

// ---------------------------------------------------------------------------
// S-05 依赖卫生：三树同名依赖逐值对账门接入 closeout 与 CI · knip schema · 安装钩子 lock 戳
// ---------------------------------------------------------------------------
const { evaluateDependencyParity } = await import(
  pathToFileURL(path.join(ROOT, 'scripts/post-s7-dependency-parity-gate.mjs')).href
);
const { lockStamp, needsCoreInstall } = await import(pathToFileURL(path.join(ROOT, 'scripts/install-core-deps.mjs')).href);

test('S-05 依赖对账门：同名 dependencies 与 devDependencies 逐值对账，单树声明不比（夹具）', () => {
  const pkg = (deps, dev) => ({ dependencies: deps, devDependencies: dev });
  const readFile = (files) => {
    const byPath = new Map(Object.entries(files));
    return (p) => byPath.get(p);
  };
  const ok = evaluateDependencyParity(readFile({
    'package.json': pkg({ 'better-sqlite3': '^12.11.1' }, { typescript: '^5.9.3', eslint: '^9.39.5' }),
    'server/package.json': pkg({ 'better-sqlite3': '^12.11.1' }, {}),
    'frontend/package.json': pkg({}, { typescript: '^5.9.3', vitest: '^5.0.1' }),
  }));
  assert.equal(ok.ok, true, ok.issues.join(' / '), '同名同范围 + 各树独有构建工具 = 绿');
  const drifted = evaluateDependencyParity(readFile({
    'package.json': pkg({ 'better-sqlite3': '^12.11.1' }, { typescript: '^5.9.3' }),
    'server/package.json': pkg({ 'better-sqlite3': '^12.11.1' }, {}),
    'frontend/package.json': pkg({}, { typescript: '^5.5.4' }),
  }));
  assert.equal(drifted.ok, false, '同名 devDependencies 漂移必须判红');
  assert.deepEqual(drifted.drift.map((d) => d.name), ['typescript']);
});

test('S-05 gate:dep-parity 真实树绿且三树 typescript 范围一致', () => {
  const pkg = JSON.parse(read('package.json'));
  assert.ok(pkg.scripts['gate:dep-parity'], 'package.json 须登记 gate:dep-parity');
  const root = read('package.json');
  const front = read('frontend/package.json');
  const pick = (src) => {
    const p = JSON.parse(src);
    return (p.dependencies || {}).typescript || (p.devDependencies || {}).typescript || null;
  };
  assert.equal(pick(root), pick(front), 'root 与 frontend 的 typescript 范围须一致');
  const res = runNode(['scripts/post-s7-dependency-parity-gate.mjs']);
  assert.equal(res.status, 0, `${res.stdout}\n${res.stderr}`);
});

test('S-05 knip.json schema 指向已安装的 knip 主版本', () => {
  const schema = JSON.parse(read('knip.json')).$schema;
  const installed = JSON.parse(read('node_modules/knip/package.json')).version;
  assert.equal(schema, `https://unpkg.com/knip@${installed.split('.')[0]}/schema.json`);
});

test('S-05 install-core-deps：lock 指纹戳决定是否重装（纯函数）', () => {
  const a = lockStamp('{"name":"x"}');
  assert.match(a, /^[0-9a-f]{64}$/);
  assert.notEqual(a, lockStamp('{"name":"y"}'), 'lock 内容变化 → 指纹变化');
  assert.equal(needsCoreInstall({ hasNodeModules: false, force: false, stampMatches: false }), true, '缺 node_modules 必装');
  assert.equal(needsCoreInstall({ hasNodeModules: true, force: false, stampMatches: true }), false, '指纹一致跳过');
  assert.equal(needsCoreInstall({ hasNodeModules: true, force: false, stampMatches: false }), true, 'lock 变更或无戳 → 重装');
  assert.equal(needsCoreInstall({ hasNodeModules: true, force: true, stampMatches: true }), true, '强制重装');
});

// ---------------------------------------------------------------------------
// S-06 台账归位与收缩：audit:compact 非 ✅ 终态行分诊 · workspace-state 只看状态格 ·
// backlog 推进队列只留未决行 · 真实台账自稳
// ---------------------------------------------------------------------------
const { compactLedgerLines } = await import(pathToFileURL(path.join(ROOT, 'scripts/audit-log-compact.mjs')).href);
const { collectUnresolved } = await import(
  pathToFileURL(path.join(ROOT, '.agents/skills/petri-dev-infra/scripts/workspace-state.mjs')).href
);
const LEDGER_ROW = (mark, date, title, ref, status) => `| ${mark} | ${date} | **${title}**：正文 | ${ref} | ${status} |`;
const REGISTRY_FIXTURE = new Map([['docs/done-plan.md', 'completed'], ['docs/live-plan.md', 'active']]);

test('S-06 audit:compact：非 ✅ 终态行分诊（自述完成 / 引用 plan 在注册表已终态），未决行与在办行保留，未登记引用只提示', () => {
  const rows = [
    LEDGER_ROW('🔵', '2026-12-10', '旧包启动登记', 'plan=docs/done-plan.md', 'X / ACTIVE'),
    LEDGER_ROW('🚀', '2026-12-10', '已完成转入记录', '证据=acceptance/x/', 'Y / DONE'),
    LEDGER_ROW('🔵', '2026-12-18', '落档提示词', 'prompt=docs/done-plan.md', 'Z / LANDED'),
    LEDGER_ROW('🔵', '2026-12-19', '在办包启动', 'plan=docs/live-plan.md', 'W / ACTIVE'),
    LEDGER_ROW('🔴', '2026-12-10', '阻塞行', 'plan=docs/done-plan.md', 'B / OPEN'),
    LEDGER_ROW('🟡', '2026-12-10', '待评估行', '', 'S / OPEN'),
    LEDGER_ROW('🗃', '2026-12-10', '未登记引用', 'plan=docs/ghost-plan.md', 'U / PENDING'),
    LEDGER_ROW('🔵', '2026-12-20', '今日新鲜启动', 'plan=docs/done-plan.md', 'F / ACTIVE'),
  ];
  const r = compactLedgerLines(['最后更新：2026-12-20（x）', '', '## 当前待处理项', ...rows, '', '## 最近处理记录', '', '## 广播规则', '', '> 规则'], {
    pendingKeepDays: 1,
    today: '2026-12-20',
    registryStatus: REGISTRY_FIXTURE,
  });
  assert.deepEqual(r.pendingCutLines, [rows[0], rows[1], rows[2]]);
  for (const kept of [rows[3], rows[4], rows[5], rows[6], rows[7]]) assert.ok(r.outLines.includes(kept), `应保留：${kept}`);
  assert.deepEqual(r.pendingAdvisory.map((a) => a.title), ['未登记引用']);
});

test('S-06 workspace-state：未解决项只看状态格，正文里的「无 🔴」不算阻塞', () => {
  const lines = [
    '## 当前待处理项',
    '',
    '| 状态 | 日期 | 事项 | 处置边界 |',
    '| --- | --- | --- | --- |',
    '| 🔵 | 2026-12-18 | **落档（只落档不发令）**：§1 现读槽位空/无 🔴、Jev 超时 | p | X / LANDED |',
    '| 🔴 | 2026-12-19 | **真阻塞**：正文 | p | B |',
    '| 🟢 | 2026-12-19 | **可合并**：正文 | p | M |',
    '',
    '## 最近处理记录',
    '| 🔴 | 2026-12-19 | **表外行不算** | p | B |',
  ];
  assert.deepEqual(collectUnresolved(lines).map((u) => u.title), ['真阻塞', '可合并']);
});

// 终态 = 状态格以终态词起头；正文提到 completed 不算（QODER-REM 行状态 planned 却含 completed 字样）。
const isBacklogRow = (l) => /^\|/.test(l) && !/^\| *-{3,}/.test(l) && !/^\| 序 \|/.test(l);
const isTerminalBacklogRow = (row) => {
  const status = (row.split('|')[5] || '').replace(/^[\s*]+/, '');
  return /^(completed|completed-closable|verified|superseded)(?![a-z])/.test(status);
};

test('S-06 backlog「推进队列」只留未决行：终态行（completed / verified / superseded）整行搬入已完成区', () => {
  const lines = read('docs/pending-work-backlog.md').split('\n');
  const start = lines.findIndex((l) => l.startsWith('## 推进队列'));
  const end = lines.findIndex((l) => l.startsWith('## 已完成'));
  const userItems = lines.findIndex((l) => l.startsWith('## 👤 用户事项'));
  const queue = lines.slice(start + 1, end).filter(isBacklogRow);
  const terminal = queue.filter(isTerminalBacklogRow);
  assert.deepEqual(terminal, [], `推进队列滞留终态行 ${terminal.length} 行——应整行搬入「已完成」区`);
  assert.ok(queue.length >= 5 && queue.length <= 20, `推进队列应只剩未决行（现 ${queue.length} 行）`);
  const done = lines.slice(end, userItems);
  assert.match(done.join('\n'), /### [0-9-]+ 队列归位/, '搬入的终态行应在「已完成」区可发现');
  assert.ok(done.filter(isBacklogRow).filter(isTerminalBacklogRow).length >= 60, '已搬入的终态行应仍在册（整行搬移，不删行）');
});

test('S-06 真实台账自稳：audit:compact 预演零淘汰行，state 无未解决项，已消费的交接提示词不再是 active', () => {
  const dry = runNode(['scripts/audit-log-compact.mjs', '--dry-run']);
  assert.equal(dry.status, 0, `${dry.stdout}\n${dry.stderr}`);
  const state = runNode(['.agents/skills/petri-dev-infra/scripts/workspace-state.mjs']);
  assert.equal(state.status, 0, state.stderr);
  assert.equal(/\n未解决条目 [1-9]/.test(state.stdout), false, `state 不应报未解决项：\n${state.stdout}`);
  const prompt = JSON.parse(read('docs/DOC-REGISTRY.json')).documents.find((d) => d.id === 'NEXT-PHASE-PROMPT-2026-12-18');
  assert.notEqual(prompt.status, 'active', '两候选均已收口的交接提示词不应仍为 active');
});

// ---------------------------------------------------------------------------
// S-07 协作规范回写：COLLABORATION.md 与现读一致 · 文件命名按能力不按工作包代号（棘轮）
// ---------------------------------------------------------------------------
test('S-07 COLLABORATION.md 与现读一致：过期条款清零，现行做法与命令在册，文内相对链接可解析', () => {
  const doc = read('docs/COLLABORATION.md');
  const stale = [
    '禁止在 `main` 上直接提交', // 近 500 次提交约 400 次为 main 直提；现行=单工作包串行直提
    '当前 43 篇', '当前 102 个编号', // 规模数字必腐，改指向命令现读
    'Electron 仍是 30', 'Node 24 已声明未落地', // 已随 Electron 44 落地
    'core/r-server', 'core/py-server', // 目录早已不存在
    '`parallel-dev-coordination` 技能', // 该 skill 不存在
  ];
  for (const s of stale) assert.equal(doc.includes(s), false, `COLLABORATION.md 仍含过期表述：${s}`);
  for (const s of ['单工作包串行', 'TYPE: 工作包代号 — 摘要', '按能力，不按工作包代号', 'in_progress', 'verified']) {
    assert.ok(doc.includes(s), `COLLABORATION.md 缺现行约定：${s}`);
  }
  for (const cmd of ['test:changed:list', 'test:changed', 'docs:check', 'ui:audit:check', 'hygiene:check', 'skills:check', 'closeout']) {
    assert.ok(doc.includes(`npm run ${cmd}`), `COLLABORATION.md 门禁清单缺 npm run ${cmd}`);
  }
  for (const m of doc.matchAll(/\]\(\.\/([^)#\s]+)\)/g)) {
    assert.ok(fs.existsSync(path.join(ROOT, 'docs', m[1])), `COLLABORATION.md 相对链接失效：${m[1]}`);
  }
});

// 工作包代号：文件名按 - _ . 分段后命中「block123 / item88 / evo0 / pkg1 / ui452 / upg」或
// 「单字母 + ≤2 位数字」（s7 / h9 / k4 / w9 / g0 …），以及文件名带完整日期的批次名。
// 技术缩写（e2e / i18n / a11y / p2p / b2b）不算。只升不降：存量不改名，新增不得再带代号。
const CODE_SEGMENT = /^(?:block|item|evo|pkg)\d+[a-z]?$|^ui\d{3,}$|^upg$|^[a-z]\d{1,2}[a-z]?$/;
const TECH_TOKEN = new Set(['e2e', 'i18n', 'a11y', 'p2p', 'b2b', 'w3c']);
const isCodeNamed = (file) => {
  const base = path.basename(file).replace(/\.[^.]+$/, '');
  if (/20\d\d-\d\d-\d\d/.test(base)) return true;
  return base.toLowerCase().split(/[-_.]/).some((s) => CODE_SEGMENT.test(s) && !TECH_TOKEN.has(s));
};
const codeNamedFiles = (dir) =>
  (git(['ls-files', dir]).stdout || '').split('\n').filter(Boolean).filter((f) => !/\/fixtures\/|__fixtures__/.test(f)).filter(isCodeNamed);

test('S-07 文件命名棘轮：scripts/ 与 test/ 中带工作包代号的文件数只降不升', () => {
  assert.deepEqual(isCodeNamed('scripts/post-s7-dependency-parity-gate.mjs'), true);
  assert.deepEqual(isCodeNamed('test/repo-format-rhythm.test.mjs'), false);
  assert.deepEqual(isCodeNamed('test/e2e-smoke.mjs'), false);
  const CODE_NAMED_BASELINE = { scripts: 127, test: 332 };
  for (const [dir, max] of Object.entries(CODE_NAMED_BASELINE)) {
    const hit = codeNamedFiles(dir);
    assert.ok(hit.length <= max, `${dir}/ 带工作包代号的文件 ${hit.length} 个 > 基线 ${max}（新增文件按能力命名，见 docs/COLLABORATION.md §8）`);
  }
});

// ---------------------------------------------------------------------------
// S-08 副产物治理：验证链零写盘（closeout 的 audit-compact 门只预演）· 读数生成器 hermetic 写入 ·
// 本包证据资产化（证据目录由测试校验 → 进 EAR 分子；教训=S-06 取红时真跑了一次 compact）
// ---------------------------------------------------------------------------
const treeState = () => `${git(['status', '--porcelain']).stdout}|${fs.statSync(path.join(ROOT, 'docs', 'AUDIT-LOG.md')).mtimeMs}`;
const CLOSEOUT_RUNNER = '.agents/skills/petri-dev-infra/scripts/closeout-gates.mjs';

test('S-08 验证链零写盘：audit:compact 预演与 closeout 的 audit-compact 门都不写盘，显式写步在 closeout 脚本首步', () => {
  const runner = read(CLOSEOUT_RUNNER);
  assert.match(runner, /repoGate\('audit-compact',[^\n]*\['--dry-run'\]\)/, 'closeout 的 audit-compact 门必须只预演（--dry-run）');
  assert.match(read('package.json'), /"closeout": "npm run audit:compact && node /, '显式写步（audit:compact）应在 closeout 脚本首步，门禁链内不再夹写操作');
  const before = treeState();
  const dry = runNode(['scripts/audit-log-compact.mjs', '--dry-run']);
  assert.equal(dry.status, 0, `${dry.stdout}\n${dry.stderr}`);
  const only = runNode([CLOSEOUT_RUNNER, '--no_tests', '--skip=hygiene', '--skip=docs', '--skip=ui-audit']);
  assert.equal(only.status, 0, `${only.stdout}\n${only.stderr}`);
  assert.match(only.stdout, /audit-compact/);
  assert.equal(treeState(), before, '预演与门禁链跑完后工作树 / 台账 mtime 不得变化');
});

const { decideReadingsWrite } = await import(pathToFileURL(path.join(ROOT, 'scripts/post-k7-readings-generate.mjs')).href);

test('S-08 读数生成器 hermetic：读数不变则不改写已落盘文件（generatedAt / sourceCommit 不漂）', () => {
  const base = { rules: 501, generatedAt: 't1', sourceCommit: 'c1' };
  assert.deepEqual(decideReadingsWrite({ existing: null, next: base }), { write: true, readings: base }, '无已落盘文件 → 写');
  assert.equal(decideReadingsWrite({ existing: base, next: { rules: 501, generatedAt: 't2', sourceCommit: 'c2' } }).write, false, '仅易漂字段变 → 不写');
  assert.equal(decideReadingsWrite({ existing: base, next: { rules: 502, generatedAt: 't2', sourceCommit: 'c2' } }).write, true, '读数变 → 写');
  const out = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'fr-readings-')), 'readings.json');
  const first = runNode(['scripts/post-k7-readings-generate.mjs', '--out', out]);
  assert.equal(first.status, 0, `${first.stdout}\n${first.stderr}`);
  assert.ok(fs.existsSync(out), '--out 指向的落盘文件应存在');
  const bytes1 = fs.readFileSync(out, 'utf8');
  const mtime1 = fs.statSync(out).mtimeMs;
  const parsed = JSON.parse(bytes1);
  assert.ok(parsed.generatedAt && /^[0-9a-f]{40}$/.test(parsed.sourceCommit), '读数文件带 generatedAt 与 sourceCommit');
  const second = runNode(['scripts/post-k7-readings-generate.mjs', '--out', out]);
  assert.equal(second.status, 0, `${second.stdout}\n${second.stderr}`);
  assert.equal(fs.readFileSync(out, 'utf8'), bytes1, '读数未变时第二次生成不得改写文件');
  assert.equal(fs.statSync(out).mtimeMs, mtime1, '读数未变时不得重写（mtime 不变）');
  assert.match(second.stdout, /读数未变/);
});

// 证据目录完整性 = 资产化（BLOCK-351 口径：证据被测试引用并校验）。每个带 HK 契约的切片红绿成对：
// 红=确有失败且失败的是本切片契约；绿=零失败。防「只留绿不留红」或空壳证据。
// 最新切片的绿证据正是由本次运行产出，故允许恰缺 1 片（取绿时输出先落盘外再移入）。
const EVIDENCE_DIR = 'acceptance/format-rhythm-remediation-2026-12-19';
const HK_SLICES = ['01', '02', '04', '05', '06', '07', '08', '09'];

test('S-08 证据资产化：本包证据目录完整（每切片红绿成对 · 红有失败 · 绿零失败 · 无空文件）', () => {
  const files = listEvidenceFiles(EVIDENCE_DIR);
  assert.ok(files.length >= 20, `证据目录文件数异常：${files.length}`);
  for (const rel of files) {
    const buf = readEvidenceBuffer(rel);
    if (buf === null) continue;
    assert.ok(buf.length > 0, `证据空文件：${rel}`);
    assert.doesNotThrow(() => new TextDecoder('utf-8', { fatal: true }).decode(buf), `证据非 UTF-8：${rel}`);
  }
  const greenMissing = [];
  for (const s of HK_SLICES) {
    const red = read(`${EVIDENCE_DIR}/s${s}-hk01-red.txt`);
    assert.match(red, /^ℹ fail [1-9]\d*$/m, `S-${s} 红证据须含失败`);
    assert.match(red, new RegExp(`^✖ .*S-${s}`, 'm'), `S-${s} 红证据失败的须是本切片契约`);
    if (!hasEvidence(`${EVIDENCE_DIR}/s${s}-hk01-green.txt`)) { greenMissing.push(s); continue; }
    const green = read(`${EVIDENCE_DIR}/s${s}-hk01-green.txt`);
    assert.match(green, /^ℹ fail 0$/m, `S-${s} 绿证据须零失败`);
    assert.match(green, new RegExp(`^✔ .*S-${s}`, 'm'), `S-${s} 绿证据须含本切片契约`);
  }
  assert.ok(greenMissing.length <= 1, `绿证据缺席的切片过多：${greenMissing.join(', ')}`);
});

// ---------------------------------------------------------------------------
// S-09 发现面：审查提示词入 docs 参考（注册 + 入口，不往 skills 加 .md）· 状态映射模块按能力归位
// ---------------------------------------------------------------------------
const PROMPT_DOC = 'docs/format-rhythm-review-prompt.md';
// 旧模块名拆开写，免得本文件自身被「旧名零引用」断言命中。
const OLD_MODULE_NAME = ['_map', 'SkillRuntimeStatus'].join('');

test('S-09 审查提示词落 docs 参考：在册、有入口、覆盖全部审查维度与输出要素，不往 skills 里加 .md', () => {
  const doc = read(PROMPT_DOC);
  for (const dim of ['代码结构', '目录组织', '命名规范', '文件与模块划分', '代码风格一致性', '依赖与配置', '文档完整性', '测试与构建流程', '可维护性', '开发节奏']) {
    assert.ok(doc.includes(dim), `审查提示词缺维度：${dim}`);
  }
  for (const s of ['检查项', '判断标准', '优先级', '问题类型', '影响范围', '严重程度', '短期修复重点', '中期优化顺序', '长期维护安排']) {
    assert.ok(doc.includes(s), `审查提示词缺要素：${s}`);
  }
  const entry = JSON.parse(read('docs/DOC-REGISTRY.json')).documents.find((d) => d.path === PROMPT_DOC);
  assert.ok(entry, '审查提示词须在 DOC-REGISTRY 登记');
  assert.equal(entry.kind, 'reference');
  assert.ok(read('docs/README.md').includes('format-rhythm-review-prompt.md'), '审查提示词须有 docs/README.md 入口');
  assert.equal(fs.existsSync(path.join(ROOT, '.agents/skills/format-rhythm-review-prompt.md')), false, '提示词是文档参考，不是 skill');
});

test('S-09 状态映射模块按能力归位：旧名零引用，调用方全部改用新导出，影响图覆盖新路径', () => {
  assert.equal(fs.existsSync(path.join(ROOT, 'src', `${OLD_MODULE_NAME}.js`)), false, '旧模块文件应已归位');
  assert.equal(fs.existsSync(path.join(ROOT, 'src/_skill-runtime-status.js')), true);
  const stale = git(['grep', '-n', OLD_MODULE_NAME, '--', 'src', 'test', 'server', 'libs', 'frontend/src']).stdout;
  assert.equal(stale, '', `旧名仍被引用：\n${stale}`);
  for (const f of ['src/main.js', 'src/main/_skills-runtime.js']) assert.ok(read(f).includes('mapSkillRuntimeStatus('), `${f} 应改用 mapSkillRuntimeStatus`);
  const rules = JSON.parse(read('test/impact-map.json')).rules;
  assert.ok(rules.some((r) => (r.patterns || []).includes('src/_skill-runtime-status.js')), '影响图须覆盖归位后的模块路径');
});
