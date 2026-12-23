/**
 * K6 安全纵深契约（P0 红绿先行的负测 + U 类边界不代答）。
 *
 * 红绿证据：test/electron-security-assertions.test.mjs 先加 PiP 名单 → 红
 * （缺 sandbox: true），补配置 → 3/3 绿；日志留存 k6-red-green.json。
 */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  collectSecurityTruth, adjudicateSecurity, adjudicateWindowSafety,
  adjudicateWindowCoverage, windowCreationBlocks, WINDOW_FILES,
} from '../scripts/lib/post-h9-k6-security.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const truth = collectSecurityTruth(ROOT);
const tamper = (patch) => adjudicateSecurity({ ...truth, ...patch });
const mustRed = (v, prefix) => {
  assert.equal(v.ok, false, `${prefix} 篡改后必须判红`);
  assert.ok(v.issues.some((i) => i.startsWith(prefix)), `应产生 ${prefix} 归因: ${v.issues.join(' / ')}`);
};

test('K6 三类结论在真实源码下成立，U 类边界保持未裁决', () => {
  const v = adjudicateSecurity(truth);
  assert.equal(v.ok, true, v.issues.join(' / '));
  assert.deepEqual(v.conclusions, {
    'K-27': 'pip-four-baselines-verified',
    'K-29': 'pending_user_ruling',
    'K-28': 'boundaries-recorded-schema-deferred',
  });
});

// ---- K-27 P0：四项基线与名单覆盖 ----
test('K-27：4 个 BrowserWindow 创建点四项配置全部显式达标', () => {
  assert.equal(truth.windows.safety.ok, true, truth.windows.safety.issues.join(' / '));
  assert.equal(truth.windows.safety.total >= 4, true);
  assert.equal(truth.windows.safety.verdict, 'all-window-creations-safe');
  assert.equal(truth.windows.pipInList, true);
  assert.equal(truth.windows.totalWindowsAssert, true);
  assert.equal(truth.windows.pipPreloadSelfContained, true);
});

test('K-27：名单与实际创建点集合相等（无漏登记/无陈旧项）', () => {
  assert.equal(truth.windows.coverage.ok, true, JSON.stringify(truth.windows.coverage));
  assert.deepEqual(truth.windows.coverage.missing, []);
  assert.deepEqual(truth.windows.coverage.stale, []);
  assert.deepEqual([...truth.windows.actualFiles].sort(), [...WINDOW_FILES].sort());
});

test('负测：删掉 PiP 的 sandbox 或 webSecurity → 安全断言必红', () => {
  const read = (rel) => {
    const src = fs.readFileSync(path.join(ROOT, rel), 'utf8');
    if (rel === 'src/main/computer-use-pip.js') return src.replace(/\s*sandbox: true,/, '');
    return src;
  };
  const a = adjudicateWindowSafety(WINDOW_FILES, read);
  assert.equal(a.ok, false);
  assert.ok(a.issues.some((i) => i.includes('sandbox')));
  const read2 = (rel) => {
    const src = fs.readFileSync(path.join(ROOT, rel), 'utf8');
    if (rel === 'src/main/computer-use-pip.js') return src.replace(/\s*webSecurity: true,/, '');
    return src;
  };
  const b = adjudicateWindowSafety(WINDOW_FILES, read2);
  assert.equal(b.ok, false);
  assert.ok(b.issues.some((i) => i.includes('webSecurity')));
});

test('负测：名单漏登记新增 BrowserWindow 创建点 → 判红', () => {
  const v = adjudicateWindowCoverage([...truth.windows.actualFiles, 'src/main/new-window.js'], truth.windows.listedFiles);
  assert.equal(v.ok, false);
  assert.ok(v.missing.includes('src/main/new-window.js'));
});

test('负测：名单含陈旧路径 / 创建点少于 4 → 判红', () => {
  assert.equal(adjudicateWindowCoverage(truth.windows.actualFiles, [...WINDOW_FILES, 'src/main/gone.js']).ok, false);
  const one = 'new BrowserWindow({ contextIsolation: true, nodeIntegration: false, sandbox: true, webSecurity: true })';
  assert.equal(adjudicateWindowSafety(['src/main/_window-create.js'], () => one).ok, false);
});

test('windowCreationBlocks 行为：大括号配对正确抓取完整构造块', () => {
  const src = 'const a = new BrowserWindow({ width: 1, webPreferences: { sandbox: true } });';
  const blocks = windowCreationBlocks(src);
  assert.equal(blocks.length, 1);
  assert.match(blocks[0], /webPreferences/);
});

test('负测 K-27：PiP 从名单移除或计数断言退回 3 → 判红', () => {
  mustRed(tamper({ windows: { ...truth.windows, pipInList: false } }), 'K-27');
  mustRed(tamper({ windows: { ...truth.windows, totalWindowsAssert: false } }), 'K-27');
  mustRed(tamper({ windows: { ...truth.windows, pipPreloadSelfContained: false } }), 'K-27');
});

// ---- K-29 U 类：ADMISSION（2026-12-23 已裁默认 enforce） / FK（仍维持 OFF 待裁决） ----
test('K-29/W8-02：ADMISSION 默认 enforce（已留用户裁决）、FK 三 opener 统一 OFF，决策材料在册', () => {
  assert.equal(truth.admission.defaultEnforce, true);
  assert.equal(truth.admission.admissionRulingRecorded, true);
  assert.equal(truth.admission.backendForeignKeysOff, true);
  assert.equal(truth.admission.desktopForeignKeysOn, false, 'W8-02: 桌面 ON 分歧已消除');
  assert.equal(truth.admission.decisionMaterialExists, true);
  assert.equal(truth.admission.cascadeScanTracked, true);
});

test('负测 K-29：回退 ADMISSION 默认 enforce 或擅自切 FK → 判红', () => {
  mustRed(tamper({ admission: { ...truth.admission, defaultEnforce: false } }), 'K-29');
  mustRed(tamper({ admission: { ...truth.admission, backendForeignKeysOff: false } }), 'K-29');
});

test('负测 K-29：伪造 FK 用户裁决记录 → 判红（Agent 不代答）', () => {
  mustRed(tamper({ admission: { ...truth.admission, fkRulingRecorded: true } }), 'K-29');
});

// ---- K-28 IPC 边界（L0-1：豁免口改读数型记录，删除不再判红） ----
test('K-28：豁免口读数在场（布尔读数不裁决）、静默 catch 412 冻结（L3-18 扩面留因在档）、dev 双后端归属在册', () => {
  assert.equal(typeof truth.ipc.exemptEnvExists, 'boolean');
  assert.equal(typeof truth.ipc.exemptPinnedByContract, 'boolean');
  // L3-4（L-18/BLOCK-407）：SCAN_ROOTS 纳入 frontend/src，基线 395→412（_about 带扩面留因）
  // BLOCK-437：基线由 412 收紧到 406（ai-memory 迁移 DDL 接单源后该文件静默 catch 9→3）。
  // 断言改为「不超过历史冻结上限」+「等于当前基线文件复算值」——只减不增，避免每次合法收紧误红。
  assert.ok(Number(truth.ipc.silentCatchTotal) <= 412, `静默 catch 总数不得反弹（now ${truth.ipc.silentCatchTotal}）`);
  const silentCatchBaseline = JSON.parse(
    fs.readFileSync(path.join(ROOT, 'test', 'silent-catch-baseline.json'), 'utf8'),
  );
  const silentCatchBaselineSum = Object.values(silentCatchBaseline.files || {})
    .reduce((acc, n) => acc + Number(n || 0), 0);
  assert.equal(truth.ipc.silentCatchTotal, silentCatchBaselineSum, '读数须与基线文件一致');
  assert.equal(truth.ipc.silentCatchRootsExtended, true);
  assert.equal(truth.ipc.silentCatchRootsDocumented, true);
  assert.equal(truth.ipc.devDualBackendInAudit, true);
});

test('L0-1 解除负测：从契约测试移除豁免口字样（L1 行为收敛前置）不再判红', () => {
  const v = adjudicateSecurity({ ...truth, ipc: { ...truth.ipc, exemptEnvExists: false, exemptPinnedByContract: false } });
  assert.equal(v.ok, true, v.issues.join(' / '));
  assert.equal(v.conclusions['K-28'], 'boundaries-recorded-schema-deferred');
});

test('负测 K-28：豁免口读数缺席（非布尔）/ 重打静默 catch 基线 / 扩面无留因 → 判红（L3-4 新语义：扩面+留因=绿）', () => {
  mustRed(tamper({ ipc: { ...truth.ipc, exemptEnvExists: undefined } }), 'K-28');
  // BLOCK-437 语义调整：基线只减不增 —— 判红方向是「上调/非数值」，下调（合法收紧）不再判红，
  // 因此这里注入一个高于冻结上限的值，而不是 0。
  mustRed(tamper({ ipc: { ...truth.ipc, silentCatchTotal: 999 } }), 'K-28');
  mustRed(tamper({ ipc: { ...truth.ipc, silentCatchTotal: undefined } }), 'K-28');
  mustRed(tamper({ ipc: { ...truth.ipc, silentCatchRootsExtended: true, silentCatchRootsDocumented: false } }), 'K-28');
});

test('负测：事实整体缺席 → fail-closed 判红', () => {
  assert.equal(adjudicateSecurity({}).ok, false);
});
