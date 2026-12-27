/**
 * M4-ECOSYSTEM-CLOSEOUT-2026-12-27 — 里程碑 4 HK-01 回归与隔离行为测试：
 *  1) 插件生命周期 Hook（TurnEnded / Interrupt）声明式同步、路径穿越拦截、有界超时与审计环
 *  2) `.skill` 归档与目录安全安装：合法 tar.gz/.skill 解压、单子目录自动识别、绝对路径与 `..` 穿越硬拒
 *  3) 设置独立窗 `/window/settings`：_window-manager 单例白名单、section query 透传、App 路由
 *  4) 自动化 heartbeat 固定节奏（不叠加退避）与 failed_runs_only / silent 通知策略端到端
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const hooks = require(path.join(ROOT, 'server/domain/plugin-lifecycle-hooks.js'));
const skillArchive = require(path.join(ROOT, 'server/helpers/skills/skill-archive-install.js'));
const windowCore = require(path.join(ROOT, 'src/main/_window-manager.js'));

test('M4-1: 插件生命周期 Hook 支持声明式同步、路径穿越拦截、有界超时与审计记录', async () => {
  hooks.clearPluginLifecycleHooks();
  hooks.resetLifecycleHookAuditLog();
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'petri-m4-hooks-'));
  try {
    const pluginDir = path.join(tmpDir, 'demo-plugin');
    fs.mkdirSync(pluginDir, { recursive: true });
    const markerFile = path.join(tmpDir, 'hook-fired.json');
    fs.writeFileSync(
      path.join(pluginDir, 'on-turn-end.js'),
      `const fs = require('node:fs'); fs.writeFileSync(${JSON.stringify(markerFile)}, JSON.stringify({ event: process.env.PETRI_HOOK_EVENT, payload: JSON.parse(process.env.PETRI_HOOK_PAYLOAD || '{}') }));\n`,
      'utf8',
    );

    // 路径穿越必须拒绝
    assert.equal(hooks.resolvePluginHookScript(pluginDir, '../escape.js').ok, false);
    assert.equal(hooks.resolvePluginHookScript(pluginDir, '/etc/passwd').ok, false);
    assert.equal(hooks.resolvePluginHookScript(pluginDir, 'on-turn-end.js').ok, true);

    const syncRes = hooks.syncDeclarativePluginHooks([
      {
        id: 'demo-plugin',
        pluginDir,
        hooks: {
          TurnEnded: { script: 'on-turn-end.js', timeoutMs: 3000 },
          Interrupt: { script: '../evil.js', timeoutMs: 1000 },
        },
      },
    ]);
    assert.equal(syncRes.registered, 1);
    assert.equal(syncRes.rejected, 1);

    // 注册一个慢速 handler 验证超时不抛错并落审计
    hooks.registerPluginLifecycleHook({
      pluginId: 'slow-plugin',
      event: 'TurnEnded',
      timeoutMs: 60,
      handler: () => new Promise((resolve) => setTimeout(resolve, 400)),
    });

    const dispatched = await hooks.dispatchPluginLifecycleHooks('TurnEnded', { taskId: 't-m4', status: 'completed' });
    assert.equal(dispatched.invoked, 2);
    assert.equal(fs.existsSync(markerFile), true);
    const written = JSON.parse(fs.readFileSync(markerFile, 'utf8'));
    assert.equal(written.event, 'TurnEnded');
    assert.equal(written.payload.taskId, 't-m4');

    const slowEntry = dispatched.results.find((r) => r.pluginId === 'slow-plugin');
    assert.equal(slowEntry.status, 'timeout');
    assert.ok(hooks.getLifecycleHookAuditLog(10).length >= 2);
  } finally {
    hooks.clearPluginLifecycleHooks();
    hooks.resetLifecycleHookAuditLog();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('M4-2: .skill 归档与目录安全安装：支持正常归档与单子目录，硬拒穿越与非法格式', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'petri-m4-skill-'));
  try {
    // 1) 路径穿越判定
    assert.equal(skillArchive.isSafeArchiveEntry('skill.json'), true);
    assert.equal(skillArchive.isSafeArchiveEntry('my-skill/scripts/run.sh'), true);
    assert.equal(skillArchive.isSafeArchiveEntry('../evil.js'), false);
    assert.equal(skillArchive.isSafeArchiveEntry('/abs/evil.js'), false);
    assert.equal(skillArchive.isSafeArchiveEntry('C:\\Windows\\System32\\x.dll'), false);

    // 2) 目录直通 installDirFn
    const dirSkill = path.join(tmpDir, 'dir-skill');
    fs.mkdirSync(dirSkill, { recursive: true });
    fs.writeFileSync(path.join(dirSkill, 'skill.json'), JSON.stringify({ id: 'dir-skill', name: 'Dir Skill' }), 'utf8');
    let installedFrom = '';
    const dirRes = skillArchive.installSkillFromPath(dirSkill, {
      installDirFn: (d) => {
        installedFrom = d;
        return { ok: true, skillId: 'dir-skill' };
      },
    });
    assert.equal(dirRes.ok, true);
    assert.equal(installedFrom, dirSkill);

    // 3) 非 .skill 文件拒收
    const badTxt = path.join(tmpDir, 'notes.txt');
    fs.writeFileSync(badTxt, 'nope', 'utf8');
    assert.equal(skillArchive.installSkillFromPath(badTxt, { installDirFn: () => ({ ok: true }) }).error, 'unsupported_skill_format');

    // 4) 合法单子目录 .skill（tar.gz 形态）解包后自动识别子目录并清理临时目录
    const srcRoot = path.join(tmpDir, 'pack-src');
    const innerDir = path.join(srcRoot, 'demo-drop-skill');
    fs.mkdirSync(innerDir, { recursive: true });
    fs.writeFileSync(path.join(innerDir, 'skill.json'), JSON.stringify({ id: 'demo-drop-skill', name: 'Drop' }), 'utf8');
    const archivePath = path.join(tmpDir, 'demo-drop-skill.skill');
    execFileSync('tar', ['-czf', archivePath, '-C', srcRoot, 'demo-drop-skill']);

    let extractedManifestExists = false;
    let seenTempDir = '';
    const arcRes = skillArchive.installSkillFromPath(archivePath, {
      installDirFn: (d) => {
        seenTempDir = d;
        extractedManifestExists = fs.existsSync(path.join(d, 'skill.json'));
        return { ok: true, skillId: 'demo-drop-skill' };
      },
    });
    assert.equal(arcRes.ok, true);
    assert.equal(extractedManifestExists, true);
    assert.equal(fs.existsSync(seenTempDir), false, '临时解包目录应在 finally 清理');
  } finally {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});

test('M4-3: 设置独立窗单例注册、section query 白名单与路由在场', () => {
  const valid = windowCore.validateContent({ type: 'settings' });
  assert.equal(valid.ok, true);
  assert.equal(valid.id, 'settings:');
  assert.equal(valid.spec.singleton, true);
  assert.equal(windowCore.buildRouteForId('settings:'), '/window/settings');

  const winMgrSrc = fs.readFileSync(path.join(ROOT, 'src/ipc/window-manager.js'), 'utf8');
  assert.match(winMgrSrc, /POP_OUT_QUERY_KEYS\s*=\s*\["projectId",\s*"convId",\s*"section"\]/);

  const appSrc = fs.readFileSync(path.join(ROOT, 'frontend/src/App.tsx'), 'utf8');
  assert.match(appSrc, /path="\/window\/settings"/);
});

test('M4-4: 自动化 heartbeat 固定节奏（不叠加退避）与 failed_runs_only / silent 策略', async () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'petri-m4-auto-'));
  const dbPath = path.join(tmpDir, 'auto.db');
  const prevDb = process.env.PETRI_DB_PATH;
  const prevData = process.env.PETRI_LOCAL_DATA_DIR;
  process.env.PETRI_DB_PATH = dbPath;
  process.env.PETRI_LOCAL_DATA_DIR = tmpDir;

  const connPath = require.resolve(path.join(ROOT, 'server/db/connection.js'));
  const dbIndexPath = require.resolve(path.join(ROOT, 'server/db.js'));
  const storePath = require.resolve(path.join(ROOT, 'server/helpers/automation/automation-store.js'));
  const runnerPath = require.resolve(path.join(ROOT, 'server/helpers/automation/automation-runner.js'));

  const Database = require(path.join(ROOT, 'server/node_modules/better-sqlite3'));
  const boot = new Database(dbPath);
  const migrationsDir = path.join(ROOT, 'src/migrations');
  for (const f of fs.readdirSync(migrationsDir).filter((n) => n.endsWith('.sql')).sort()) {
    boot.exec(fs.readFileSync(path.join(migrationsDir, f), 'utf8'));
  }
  boot.close();

  Reflect.deleteProperty(require.cache, connPath);
  Reflect.deleteProperty(require.cache, dbIndexPath);
  Reflect.deleteProperty(require.cache, storePath);
  Reflect.deleteProperty(require.cache, runnerPath);

  try {
    const store = require(storePath);
    const runner = require(runnerPath);

    // heartbeat 与 cron 互斥
    const conflict = store.createSchedule({
      projectId: 'p1',
      title: '冲突心跳',
      prompt: 'ping',
      scheduleMode: 'heartbeat',
      cronExpr: '0 * * * *',
    });
    assert.equal(conflict.ok, false);
    assert.equal(conflict.error, 'heartbeat_cron_conflict');

    // 创建 heartbeat（缺省 15min + failed_runs_only）
    const created = store.createSchedule({
      projectId: 'p1',
      title: '健康巡检',
      prompt: 'check',
      scheduleMode: 'heartbeat',
      retryBackoff: 'exponential',
    });
    assert.equal(created.ok, true);
    assert.equal(created.schedule.scheduleMode, 'heartbeat');
    assert.equal(created.schedule.interval_minutes, 15);
    assert.equal(created.schedule.notifyPolicy, 'failed_runs_only');

    // 连续失败后 heartbeat 仍按固定 15min 推进，不叠加指数退避
    const schId = created.schedule.id;
    store.createRun({ scheduleId: schId, status: 'failed', error: 'err1' });
    store.createRun({ scheduleId: schId, status: 'failed', error: 'err2' });
    const baseMs = Date.UTC(2026, 11, 27, 12, 0, 0);
    const adv = store.advanceSchedule(schId, baseMs);
    assert.equal(Date.parse(adv.next_run_at) - baseMs, 15 * 60_000);

    // reconcileOpenRuns：completed 不通知，failed 写失败提醒
    const okRun = store.createRun({ scheduleId: schId, taskId: 'task-ok', status: 'running' });
    const failRun = store.createRun({ scheduleId: schId, taskId: 'task-fail', status: 'running' });
    const rec = await runner.reconcileOpenRuns({
      getTask: (id) => (id === 'task-ok' ? { status: 'completed' } : { status: 'failed', error: 'boom' }),
    });
    const okOut = rec.find((r) => r.runId === okRun.id);
    const failOut = rec.find((r) => r.runId === failRun.id);
    assert.equal(okOut.notified, false);
    assert.equal(failOut.notified, true);
    const reminders = store.listReminders({ projectId: 'p1', unacknowledged: true });
    assert.equal(reminders.length, 1);
    assert.match(reminders[0].message, /自动化失败/);

    // 切为 silent 后不再提醒
    const silentRes = store.setScheduleNotifyPolicy({ id: schId, notifyPolicy: 'silent' });
    assert.equal(silentRes.ok, true);
    assert.equal(runner.shouldNotifyScheduleRun(silentRes.schedule, 'failed'), false);

    // route 面曝光 notify-policy
    const routeSrc = fs.readFileSync(path.join(ROOT, 'server/routes/automation.js'), 'utf8');
    assert.match(routeSrc, /\/api\/schedules\/:id\/notify-policy/);
  } finally {
    try { require(connPath).closeDatabase(); } catch { /* 清理失败忽略 */ }
    Reflect.deleteProperty(require.cache, connPath);
    Reflect.deleteProperty(require.cache, dbIndexPath);
    Reflect.deleteProperty(require.cache, storePath);
    Reflect.deleteProperty(require.cache, runnerPath);
    if (prevDb === undefined) delete process.env.PETRI_DB_PATH;
    else process.env.PETRI_DB_PATH = prevDb;
    if (prevData === undefined) delete process.env.PETRI_LOCAL_DATA_DIR;
    else process.env.PETRI_LOCAL_DATA_DIR = prevData;
    fs.rmSync(tmpDir, { recursive: true, force: true });
  }
});
