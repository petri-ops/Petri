#!/usr/bin/env node
/**
 * scripts/test-all-shards.mjs — 全量测试三段分片有界执行（BLOCK-359 · 蓝图 W0-8）。
 *
 * 背景：`test:all:workspace`（Node + 前端一次性跑完）2026-11-05 实测 ~40 分钟后被
 * task-runner SIGTERM（exit 143），无完成证据、不可归因。本脚本把它拆成三段有界分片：
 *
 *   node-core   test/*.test.{mjs,cjs} 中非「长时/实机」全部文件（node --test，120s 用例超时）
 *   frontend    frontend `npm run test:all`（vitest 全量）
 *   node-long   名称命中 /live|e2e|soak|perf-probe|startup-perf/ 的 Node 测试
 *               （会 spawn 真实进程/后端/浏览器，单独一段便于定位与豁免）
 *
 * 有界语义（禁盲等）：
 *   - 每分片经 dev-task-runner（BLOCK-231）跑：`task:run` 启动 → `task:wait --timeout-ms`；
 *     wait 退出 124 = 超时（结论=「未知/未完成」，**不得写 PASS**）；125 = runner 丢失（未知）。
 *   - 汇总 JSON 落 acceptance/nso-2026-11-06/wave-0/full-test-shards/summary-<ts>.json：
 *     每分片 { id, label, exitCode, state, logPath, verdict }，verdict ∈ passed/failed/unknown。
 *
 * 用法：
 *   node scripts/test-all-shards.mjs --plan                 # 打印三段清单与计数（确定性）
 *   node scripts/test-all-shards.mjs --shard=node-core      # 单跑一段（前台，退出码=分片退出码）
 *   node scripts/test-all-shards.mjs --all [--timeout-ms N] # 三段串行经 task:run 有界执行并汇总
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { execFileSync, spawnSync } from 'node:child_process';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const RUNNER = path.join(ROOT, '.agents', 'skills', 'petri-dev-infra', 'scripts', 'dev-task-runner.cjs');
const TEST_DIR = path.join(ROOT, 'test');
const EVIDENCE_DIR = path.join(ROOT, 'acceptance', 'nso-2026-11-06', 'wave-0', 'full-test-shards');
const LONG_RE = /(^|[-.])(live|e2e|soak)([-.])|perf-probe|startup-perf/;

const SHARDS = ['node-core', 'frontend', 'node-long'];

function listNodeTests(dir = TEST_DIR) {
  // BLOCK-511 S2.2 — 递归覆盖 test/ 下 *.test.mjs/.test.cjs/.test.js（此前仅顶层 mjs/cjs，
  // test/scripts/ 子目录与 .test.js 永不执行）。返回相对 test/ 的 POSIX 路径。
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...listNodeTests(full));
    else if (entry.isFile() && /\.test\.(mjs|cjs|js)$/.test(entry.name)) {
      out.push(path.relative(TEST_DIR, full).split(path.sep).join('/'));
    }
  }
  return out.sort();
}

export function buildShardPlan() {
  const all = listNodeTests();
  const nodeLong = all.filter((f) => LONG_RE.test(f));
  const nodeLongSet = new Set(nodeLong);
  const nodeCore = all.filter((f) => !nodeLongSet.has(f));
  return {
    'node-core': { kind: 'node-batch', files: nodeCore, cmd: null },
    'frontend': { kind: 'vitest', files: [], cmd: 'npm --prefix frontend run test:all' },
    'node-long': { kind: 'node-batch', files: nodeLong, cmd: null },
  };
}

// BLOCK-359 实测注记：node --test 默认并行（~cores worker）在 627 文件单命令规模下三次确定性
// 挂起（父进程 100% CPU、零子进程、零文件句柄、输出停在同一点；run-1 完整跑完为唯一例外）。
// BLOCK-368 二分定位（2026-11-06）：同一 638 文件按 200/命令分四个象限并行跑全部完整完成——
// 挂起是调度层「单命令文件数 × 并行」规模形态，与具体测试无关。node-core 分片默认
// --test-concurrency=1（逐文件进程隔离，必然完成），--concurrency=N 可显式放宽。
//
// W3-10（repair-roadmap-2026-12-07）：分批跑器根修——929 文件拼单命令 = 58,067 字符，
// 超 Windows 32K 命令行上限（`--all` 实跑 task:run 未返回 id 即此因）。改为 200 文件/批
//（实测最长批命令 12,928 字符，余量充足）顺序执行；失败批逐文件重跑定位归属
//（批内用例平铺无文件归属——node 24 test runner 形态），文件级结果进汇总。
const BATCH_SIZE = 200;
const BATCH_ARG_BUDGET = 30_000; // 防御上限：批命令长度超预算即缩小批次（fail-loud 不静默）

function chunkFiles(files, size = BATCH_SIZE) {
  const chunks = [];
  for (let i = 0; i < files.length; i += size) chunks.push(files.slice(i, i + size));
  return chunks;
}

function batchCommand(files, concurrency = 1) {
  const args = files.map((f) => path.join(TEST_DIR, f)).map((p) => JSON.stringify(p)).join(' ');
  const cmd = `node --test --test-force-exit --test-timeout=120000 --test-concurrency=${concurrency} ${args}`;
  if (cmd.length > BATCH_ARG_BUDGET) {
    throw new Error(`批命令长度 ${cmd.length} 超预算 ${BATCH_ARG_BUDGET}（批大小 ${files.length}）——缩小 BATCH_SIZE`);
  }
  return cmd;
}

/** 分片条目静态键查找（W3-10：SHARDS 封闭词表，避免动态 plan[shard] 注入面告警）。 */
function shardEntry(plan, shard) {
  switch (shard) {
    case 'node-core': return plan['node-core'];
    case 'frontend': return plan['frontend'];
    case 'node-long': return plan['node-long'];
    default: throw new Error(`未知分片 ${shard}（可选 ${SHARDS.join('/')}）`);
  }
}

/** 分片 → 批命令清单（node 分片）；vitest 原样单命令。 */
function shardBatches(plan, shard, concurrency = 1) {
  const entry = shardEntry(plan, shard);
  if (entry.kind === 'vitest') return [entry.cmd];
  return chunkFiles(entry.files).map((files) => batchCommand(files, concurrency));
}

function runner(args, { timeoutMs } = {}) {
  return execFileSync(process.execPath, [RUNNER, ...args], {
    encoding: 'utf8',
    timeout: timeoutMs,
    cwd: ROOT,
    maxBuffer: 256 * 1024 * 1024,
  });
}

async function runAll({ timeoutMsPerShard, concurrency }) {
  const plan = buildShardPlan();
  fs.mkdirSync(EVIDENCE_DIR, { recursive: true });
  const results = [];
  for (const shard of SHARDS) {
    const batches = shardBatches(plan, shard, concurrency);
    console.log(`[shards] 启动 ${shard}（${shardEntry(plan, shard).kind}，${shardEntry(plan, shard).files.length || 'vitest'} 项 → ${batches.length} 批，并发=${concurrency}，每批有界 ${timeoutMsPerShard}ms）…`);
    const shardResult = {
      shard,
      batches: [],
      failedFiles: [],
      verdict: 'passed',
      logPaths: [],
    };
    for (let b = 0; b < batches.length; b += 1) {
      // eslint-disable-next-line security/detect-object-injection -- 键来自 SHARDS 封闭词表/本地常量 Map，启发式误报；BLOCK-493 先例行级豁免（W3-10 批）
      const cmd = batches[b];
      const label = `nso-w0-shard-${shard}-b${b + 1}of${batches.length}`;
      // dev-task-runner 的 run 模式即阻塞语义：tee 子进程输出、子进程退出码=runner 退出码、
      // SIGTERM 级联杀子进程并落 status。因此直接以 execFileSync timeout 做有界等待，
      // 超时（killed）→ verdict=unknown（结论=未知，不得写 PASS）。
      let runErr = null;
      let runOut = '';
      try {
        runOut = runner(['run', '--label', label, '--cmd', cmd], { timeoutMs: timeoutMsPerShard });
      } catch (err) {
        runErr = err;
        runOut = String(err.stdout || '');
      }
      const id = (runOut.match(/\[task\] started (\S+)/) || [])[1];
      if (!id) throw new Error(`task:run 未返回 id（批 ${b + 1}）：${runOut.slice(0, 200)}`);
      const status = JSON.parse(fs.readFileSync(path.join(ROOT, '.petri-dev-user-data', 'task-runs', `${id}.status.json`), 'utf8'));
      let verdict;
      if (runErr && runErr.killed) verdict = 'unknown';
      else if (status.state === 'ended' && status.exitCode === 0 && !status.signal) verdict = 'passed';
      else if (status.state === 'ended' && status.exitCode === 0 && status.signal) verdict = 'unknown';
      else if (status.state === 'ended') verdict = 'failed';
      else verdict = 'unknown';
      shardResult.batches.push({ batch: b + 1, id, exitCode: status.exitCode ?? null, signal: status.signal ?? null, verdict });
      shardResult.logPaths.push(status.logPath);
      console.log(`[shards] ${shard} 批 ${b + 1}/${batches.length} → ${verdict}（exit=${status.exitCode}）`);
      // W3-10 文件级归属：失败批逐文件重跑（spawnSync 直跑，不经 runner），结果进汇总
      if (verdict === 'failed' && shardEntry(plan, shard).kind === 'node-batch') {
        // eslint-disable-next-line security/detect-object-injection -- b 为批循环索引、数组为本地 chunkFiles 产物，启发式误报；BLOCK-493 先例行级豁免（W3-10 批）
        const files = chunkFiles(shardEntry(plan, shard).files, BATCH_SIZE)[b];
        for (const rel of files) {
          const single = spawnSync(process.execPath, [
            '--test', '--test-force-exit', '--test-timeout=120000', path.join(TEST_DIR, rel),
          ], { encoding: 'utf8', timeout: 180_000, cwd: ROOT, maxBuffer: 64 * 1024 * 1024 });
          if (single.status !== 0) {
            shardResult.failedFiles.push({ file: rel, exitCode: single.status, timedOut: Boolean(single.error && single.error.killed) });
            console.log(`[shards]   RED ${rel}（exit=${single.status}）`);
          }
        }
        console.log(`[shards] 批 ${b + 1} 文件级归属完成：${shardResult.failedFiles.length} 个红文件`);
      }
      if (verdict !== 'passed' && shardResult.verdict === 'passed') shardResult.verdict = verdict;
    }
    results.push({
      shard,
      verdict: shardResult.verdict,
      batchCount: shardResult.batches.length,
      batches: shardResult.batches,
      failedFiles: shardResult.failedFiles,
      logPaths: shardResult.logPaths,
      timedOut: shardResult.batches.some((x) => x.verdict === 'unknown'),
    });
    console.log(`[shards] ${shard} → ${shardResult.verdict}（${shardResult.batches.length} 批，红文件 ${shardResult.failedFiles.length}）`);
  }
  const summary = {
    schemaVersion: 2,
    kind: 'nso-wave0-full-test-shards',
    generatedAt: new Date().toISOString(),
    timeoutMsPerShard,
    batchSize: BATCH_SIZE,
    shards: results,
    allPassed: results.every((r) => r.verdict === 'passed'),
    note: 'verdict=unknown 表示超时或 runner 丢失——结论为未知，不得写 PASS（BLOCK-359 有界语义）。',
  };
  const out = path.join(EVIDENCE_DIR, `summary-${Date.now()}.json`);
  fs.writeFileSync(out, JSON.stringify(summary, null, 2));
  console.log(`[shards] 汇总 → ${out}（allPassed=${summary.allPassed}）`);
  return summary;
}

async function main() {
  const args = process.argv.slice(2);
  if (args.includes('--plan')) {
    const plan = buildShardPlan();
    for (const shard of SHARDS) {
      console.log(`${shard}: ${shardEntry(plan, shard).files.length || 'vitest 全量'} 项`);
    }
    console.log(`node-long 命中：${plan['node-long'].files.join(', ') || '（无）'}`);
    return;
  }
  const shardIdx = args.findIndex((a) => a.startsWith('--shard='));
  if (shardIdx !== -1) {
    // eslint-disable-next-line security/detect-object-injection -- shardIdx 来自本进程 argv 的封闭前缀 findIndex，启发式误报；BLOCK-493 先例行级豁免（W3-10 批）
    const shard = args[shardIdx].split('=')[1];
    if (!SHARDS.includes(shard)) throw new Error(`未知分片 ${shard}（可选 ${SHARDS.join('/')}）`);
    const plan = buildShardPlan();
    const batches = shardBatches(plan, shard);
    let worst = 0;
    for (let b = 0; b < batches.length; b += 1) {
      console.log(`[shards] ${shard} 批 ${b + 1}/${batches.length} …`);
      // eslint-disable-next-line security/detect-object-injection -- b 为批循环索引、数组为本地 shardBatches 产物，启发式误报；BLOCK-493 先例行级豁免（W3-10 批）
      const res = spawnSync(batches[b], { shell: true, stdio: 'inherit', cwd: ROOT, timeout: 6 * 60 * 60 * 1000 });
      const code = res.status ?? (res.signal ? 124 : 1);
      if (code > worst) worst = code;
    }
    process.exitCode = worst;
    return;
  }
  if (args.includes('--all')) {
    const tIdx = args.findIndex((a) => a.startsWith('--timeout-ms='));
    // eslint-disable-next-line security/detect-object-injection -- tIdx 来自封闭前缀 findIndex，启发式误报；BLOCK-493 先例行级豁免（W3-10 批）
    const timeoutMsPerShard = tIdx !== -1 ? Number(args[tIdx].split('=')[1]) : 45 * 60 * 1000;
    const cIdx = args.findIndex((a) => a.startsWith('--concurrency='));
    // eslint-disable-next-line security/detect-object-injection -- cIdx 同上（封闭前缀 findIndex），启发式误报；BLOCK-493 先例行级豁免（W3-10 批）
    const concurrency = cIdx !== -1 ? Math.max(1, Number(args[cIdx].split('=')[1]) || 1) : 1;
    const summary = await runAll({ timeoutMsPerShard, concurrency });
    process.exitCode = summary.allPassed ? 0 : 1;
    return;
  }
  console.error('用法：--plan | --shard=<node-core|frontend|node-long> | --all [--timeout-ms=N]');
  process.exitCode = 2;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await main();
}
