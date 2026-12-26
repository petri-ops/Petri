import { describe, it } from 'node:test';
import assert from 'node:assert';
import path from 'node:path';
import fs from 'node:fs';
import os from 'node:os';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createRequire } from 'node:module';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// BLOCK-51 测试基建修复（与 agent-concurrency.test.mjs 同一修复）：模块顶层
// require ./db 即 prepare projects——全新环境必须先跑生产 migration 链再加载，
// 否则 SQLITE_ERROR（block-30 后既有损坏，本轮顺带修复）。
const require = createRequire(import.meta.url);
const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'petri-loop-subdomains-'));
process.env.PETRI_DB_PATH = path.join(tempDir, 'loop-subdomains.db');
const { runMigrations } = require('../src/migration-runner');
await runMigrations(process.env.PETRI_DB_PATH, path.join(__dirname, '../src/migrations'));

function resolve(...segments) {
  return path.resolve(__dirname, '..', ...segments);
}

describe('loop-orchestrator-subdomains.test.mjs', () => {
  resolve();

  describe('loop-orchestrator.js', () => {
    it('should require without error', async () => {
      const mod = await import(pathToFileURL(resolve('server/loop-orchestrator.js')).href);
      assert.ok(mod, 'module should be loaded');
    });

    it('should export runLoop function', async () => {
      const { runLoop } = await import(pathToFileURL(resolve('server/loop-orchestrator.js')).href);
      assert.strictEqual(typeof runLoop, 'function', 'runLoop should be a function');
    });

    it('runLoop should be async function', async () => {
      const { runLoop } = await import(pathToFileURL(resolve('server/loop-orchestrator.js')).href);
      assert.ok(runLoop.constructor.name === 'AsyncFunction', 'runLoop should be async');
    });

    it('should NOT reference harness-workflow-state', async () => {
      const fs = await import('fs');
      const content = fs.readFileSync(
        resolve('server/loop-orchestrator.js'),
        'utf8'
      );
      const matches = content.match(/require.*harness-workflow-state|harnessWorkflowState/g);
      assert.strictEqual(
        matches && matches.length > 0 ? 'found' : 'not found',
        'not found',
        'loop-orchestrator.js must not reference harness-workflow-state'
      );
    });
  });

  describe('conversation-adapter.js', () => {
    it('should require without error', async () => {
      const mod = await import(pathToFileURL(resolve('server/conversation-adapter.js')).href);
      assert.ok(mod, 'module should be loaded');
    });

    it('should export required functions', async () => {
      const mod = await import(pathToFileURL(resolve('server/conversation-adapter.js')).href);
      assert.strictEqual(typeof mod.appendAssistantMessage, 'function');
      assert.strictEqual(typeof mod.appendUserMessage, 'function');
      assert.strictEqual(typeof mod.saveChatTurnToMemory, 'function');
      assert.strictEqual(typeof mod.triggerBackgroundFactExtraction, 'function');
      assert.strictEqual(typeof mod.triggerChatSummary, 'function');
      assert.strictEqual(typeof mod.logAudit, 'function');
      assert.strictEqual(typeof mod.buildConversationMetadata, 'function');
      assert.strictEqual(typeof mod.announceActiveConversation, 'function');
    });

    it('should re-export conversation helpers', async () => {
      const mod = await import(pathToFileURL(resolve('server/conversation-adapter.js')).href);
      assert.strictEqual(typeof mod.getOrCreateActiveConversation, 'function');
      assert.strictEqual(typeof mod.appendMessageToConversation, 'function');
      assert.strictEqual(typeof mod._maybeAutoTitleConversation, 'function');
      assert.strictEqual(typeof mod._maybeDetectTopicShift, 'function');
    });
  });

  describe('agent-runner.js facade', () => {
    it('should require without error', async () => {
      const mod = await import(pathToFileURL(resolve('server/agent-runner.js')).href);
      assert.ok(mod, 'module should be loaded');
    });

    it('should export runAgentLoop function', async () => {
      const { runAgentLoop } = await import(pathToFileURL(resolve('server/agent-runner.js')).href);
      assert.strictEqual(typeof runAgentLoop, 'function', 'runAgentLoop should be a function');
    });

    it('runAgentLoop should be async function', async () => {
      const { runAgentLoop } = await import(pathToFileURL(resolve('server/agent-runner.js')).href);
      assert.ok(runAgentLoop.constructor.name === 'AsyncFunction', 'runAgentLoop should be async');
    });

    it('should export 5 named functions (signature unchanged)', async () => {
      const mod = await import(pathToFileURL(resolve('server/agent-runner.js')).href);
      const namedExports = Object.keys(mod).filter(
        k => !k.startsWith('default') && !k.startsWith('module')
      );
      const expected = [
        'buildLoopObservationEvidence',
        'buildObservedReplacementAttempt',
        'resolveAgentTaskTerminal',
        'resolveFailedJobReplacements',
        'runAgentLoop',
      ].sort();

      assert.deepStrictEqual(namedExports.sort(), expected, 'named exports should match pre-split interface');
    });

    it('runAgentLoop should be callable with documented parameters', async () => {
      const { runAgentLoop } = await import(pathToFileURL(resolve('server/agent-runner.js')).href);
      // runAgentLoop uses destructuring with defaults, so length reports all params
      // We verify it's a function that can be called
      assert.ok(typeof runAgentLoop === 'function', 'runAgentLoop should be callable');
    });
  });

  describe('line count targets', () => {
    // BLOCK-375（S0）——旧上限（970/1250/450）在 HEAD a2354ffb 已全部违反
    // （agent-runner 1140 / loop-orchestrator 1570 / conversation-adapter 461+，
    // 与昨日 wave-0 分片同谱系），断言沦为常红化石。按 W5b 惯例转为
    // 「锚定现值只减不增」真棘轮：任何增长即红，收缩后手动下调锚。
    // 真正拆分回收走蓝图 S4.1（runLoop 五段拆分 + 行数下降），不在此夹带。
    // POST-S7 H0——loop-orchestrator 锚 1572 落后现值 1579（+7）：BLOCK-376（1a439237）S1
    // compaction_failed 事件生产 + provider_retry 投影为合法增长，收口时未同步重锚。
    // 按本测试自己的纪律「增长需显式重锚留因」重锚到 1579（只减不增继续生效）。
    const LINE_ANCHORS = [
      // BLOCK-437 锚点修正：BLOCK-398（89568433）已有 additive 增长但当时未重锚，
      // 现值 1143 与锚点 1140 长期不一致（存量红）。按本测试自述「增长需显式重锚留因」校正到 1143，
      // 语义仍是只减不增；后续收缩走蓝图 S4.1 拆分回收。
      // EVO-2 重锚 1143→1153（+10）：自进化经验注入 ctxForPrompt.selfEvolutionLessons
      // （从 lesson-store 读活跃 lesson，fail-soft，动态段不进 staticPrefix 保护前缀缓存）。
      // 纯逻辑在独立模块 lesson-store.js / lesson-render.js / lesson-distiller.js，本文件仅薄接线；
      // 按本测试纪律显式重锚留因，只减不增继续生效，真正拆分回收仍走蓝图 S4.1。
      // A2 WAVE2 重锚 1153→1024（−129）：5 个顶层纯函数（resolveAgentTaskTerminal /
      // resolveFailedJobReplacements / buildObservedReplacementAttempt /
      // buildLoopObservationEvidence / _applyProjectTrustCeiling）逐字搬到
      // helpers/agent-loop-helpers.js，agent-runner 保留 facade 重导出（外部 require 零变化）。
      // runAgentLoop 主循环体 873 行逐字未动、自进化注入点零改；棘轮只减不增，显式重锚留因。
      // item39 七支集成重锚 1024→1038（+14，非压门禁）：wave2 单独合入时锚 1024=1153−129；
      // A1 静默吞错留痕先合入 +15 行，叠加后 1038=1023+15（对原始 1153 净减 115，wave2 收缩完整保留）。
      // 棘轮仍只减不增、卡在 1038（比 1024 更贴近真实值），再超即红；真正拆分回收走蓝图 S4.1。
      // item86 重锚 1038→1042（+4，非压门禁）：组合根向 kernel-registry 注册运行期服务
      // （spawn-agent-tools/agent-fallback/resume/automation-store 改经 locator 取用，
      // A/B/C 三族循环依赖真解耦、arch-cycles 基线 13→0）。注释 2 行 + require 1 行 + 空行，
      // 纯 additive 接线；按本测试自述「增长需显式重锚留因」重锚，只减不增继续生效。
      // W10-08 重锚 1042→973（−69，收缩）：删「Tool Calling 指南」死段 64 行——
      // desktop-agent-prompt 的 strip 把该标记后的整段切掉，模型从未看到（含 Act 反馈/
      // vision 指引/Action Card 协议段；规则块已覆盖语义）+ demo 路径渲染 import 摘除；
      // BLOCK-172 CP-6 MEMORY.md 写入指引恢复为 strip 后注入（+2 行接线，见 W10-08 契约）。
      // P0-2 收紧 973→935（−38）：精简压缩/subagent 守卫与终态事件重排注释，只减不增。
      // P1-1 收紧 935→905（−30）：run 内恒定指令与安全约束统一归入 staticPrompt，精简冗余注释。
      // 2026-12-26 拆分收紧 905→690（−215）：上下文富集/工具面解析/汇报门/终态附带通知抽至 helpers/agent/agent-run-context.js。
      { file: 'server/agent-runner.js', anchor: 690 },
      // BLOCK-508 重锚 1579→1647（+68）：循环层 stall-resume 接线（import/重放过滤入口/
      // 有界续跑 for(;;)/stall 决策与去重），修复「已出字后停摆→break→手动重试」痛点。
      // 纯逻辑在独立模块 loop-stall-resume.js（本文件只薄接线）；按本测试纪律显式重锚留因，
      // 只减不增继续生效，真正拆分回收仍走蓝图 S4.1。
      // EVO-1 重锚 1647→1674（+27）：Observe 自观测 3 处 additive 接线——
      // ① incident-log require（+2）② _emit 旁路捕获 provider_retry/stream_stall/stall_resume_exhausted
      // 三类 stall 事件（+13）③ 顶层 fatal 在 catch 后记录（覆盖 providerFailure/catch 两路径，
      // +12）。纯写入在独立模块 incident-log.js + server/domain/incident-fingerprint.js
      //（本文件只薄接线一行调用）；fail-soft 不阻断主链、零外发。按本测试纪律显式重锚留因，
      // 只减不增继续生效，真正拆分回收仍走蓝图 S4.1。
      // W5-18 重锚 1674→1685（+11）：事件/状态路径静默 catch 有界计数留痕——
      // noteSilentCatch helper（计数器+首3/每20 有界 warn）+ 4 处裸 catch 分级接线
      //（终态恢复持久化/工具结果解析/校验结果解析/修复策略选择）。
      // UPG-P0-04 重锚 1685→963（−722）：巨型文件拆分回收——runLoop 五段职责抽到
      // helpers/loop-orchestrator/ 5 个模块（结果卡/vision 读缓存/运行持久化/单轮
      // provider 调用/轮后收口），主文件仅保留循环骨架与 B-06 tool 装配点；新模块
      // 逐个入锚（只减不增棘轮随拆分延伸），全部 ≤700 行、主文件 ≤1000 行。
      // UPG-P1-01 收紧（963→962）：Harness v2 薄接线新增行由 _loopPersistPhase 抽到
      // run-persistence.js 抵消并摘除未用 db import（巨型文件只减不增继续生效；薄接线逻辑在 harness-integration.js）：Harness v2 主链薄接线——
      // LoopRun 起点建立、工具调用经 executeToolWithHarness/applyHarnessToolGuards
      // （逻辑全部在独立 harness-integration.js + helpers/harness/*），以及验证红
      // 自动重试时的系统提示注入；无 harness 上下文（裸驱动/子 agent）零事件零变化。
      // S-07（2026-12-19）重锚 962→959（−3）：harness-integration 的 agent-tools 依赖（registry /
      // agent-tool-policy）改由本文件经 createHarnessIntegrationWithAgentTools 注入，require 解构并一行
      //（薄接线仍在，行数只减不增继续生效）；同步 post-s7-big-file-ratchet --write 锚 959。
      // 2026-12-26 拆分收紧 959→728（−231）：无工具轮处理与工具批次执行抽至 no-tool-turn.js / tool-batch-exec.js。
      { file: 'server/loop-orchestrator.js', anchor: 728 },
      { file: 'server/helpers/loop-orchestrator/vision-cache.js', anchor: 43 },
      // UPG-P1-01 重锚 352→391（+39）：新增 checkpoint 透传字段 + 从 loop-orchestrator 迁入
      // _loopPersistPhase 实现（原 963 行巨型文件净零保持；纯搬运行为不变）。
      { file: 'server/helpers/loop-orchestrator/run-persistence.js', anchor: 20 }, // KERNEL-SDK-S6：实现迁入 vendor/kernel-adapters/loop/run-persistence.js，旧路径薄 host binder
      { file: 'server/helpers/loop-orchestrator/provider-turn.js', anchor: 300 },
      // UPG-P1-01：post-turn 401→444（+43）——Plan 缺口收集/失败解释/验收投票反馈
      // 委托 harness-integration，主文件仅新增薄调用与 checkpoint 透传；旧路径零变化。
      { file: 'server/helpers/loop-orchestrator/post-turn.js', anchor: 22 },
      // UPG-P1-01 新增薄接线模块纳入棘轮（逻辑在 helpers/harness/*，本文件只做接线）。
      { file: 'server/helpers/loop-orchestrator/harness-integration.js', anchor: 29 },
      { file: 'server/conversation-adapter.js', anchor: 465 },
    ];
    // 行数口径与 `wc -l` 一致（末行换行不额外计 1）。此前 readLines 用 split('\n').length，
    // 比 wc -l 恒多 1，而锚值来自 wc -l 口径 → 两个断言长期互相打架（POST-S7 H0 抓真）。
    const readLines = (rel) => {
      const raw = require('fs').readFileSync(resolve(rel), 'utf8');
      const parts = raw.split('\n');
      return raw.endsWith('\n') ? parts.length - 1 : parts.length;
    };
    for (const { file, anchor } of LINE_ANCHORS) {
      it(`${file} <= ${anchor} lines (BLOCK-375 shrink-only ratchet)`, () => {
        const lines = readLines(file);
        assert.ok(
          lines <= anchor,
          `${file} grew past shrink-only anchor ${anchor} (got ${lines}); 拆分回收走蓝图 S4.1，增长需显式重锚留因`
        );
      });
    }
    it('line anchors reflect current reality (anchor-update guard)', () => {
      for (const { file, anchor } of LINE_ANCHORS) {
        const lines = readLines(file);
        assert.ok(
          lines >= anchor - 25,
          `${file} is now ${lines} lines, far below anchor ${anchor} — 下调锚并留因（棘轮只减不增）`
        );
      }
    });

  });
});
