import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { hasEvidence, readEvidenceText } from '../scripts/asset-archive.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const exists = (rel) => (rel.startsWith('acceptance/') ? hasEvidence(rel) : fs.existsSync(path.join(ROOT, rel)));
const read = (rel) => (rel.startsWith('acceptance/') ? readEvidenceText(rel) : fs.readFileSync(path.join(ROOT, rel), 'utf8'));

test('P0：根 model3d/ 与 data/ 消失，样本与归档就位', () => {
  assert.equal(exists('model3d'), false, '根 model3d/ 应移除');
  assert.equal(exists('data'), false, '根 data/ 应移除');
  for (const f of ['abs-enclosure-120x80x30.scene3d.json', 'enclosure-120x80x30-wall2p5.scene3d.json']) {
    assert.ok(exists(`resources/model3d/samples/${f}`), `样本应迁至 resources/model3d/samples/${f}`);
  }
  assert.ok(exists('acceptance/root-layout-2026-12-22/archive/decision-config.json'), 'decision-config 应归档留证');
  assert.ok(exists('acceptance/root-layout-2026-12-22/MIGRATION-MANIFEST.json'));
});

test('P0：decision-config 默认落 .petri-dev-user-data/data，脚本无根 data 回落', () => {
  const dc = read('server/helpers/decision/decision-config.js');
  assert.match(dc, /\.petri-dev-user-data/);
  assert.doesNotMatch(dc, /process\.cwd\(\), ['"]data['"]\)/);
  const s = read('scripts/block118-dev-suggest-run.mjs');
  assert.equal(s.includes("path.join(root, 'data', 'decision-config.json')"), false);
});

test('P1：icons/ 迁至 build/icons/ 且打包/主进程引用同步', () => {
  assert.equal(exists('icons'), false, '根 icons/ 应移除');
  for (const f of ['icon.icns', 'icon.ico', 'icon.png', 'icon-tray-template.png', 'icon-tray.png']) {
    assert.ok(exists(`build/icons/${f}`), `build/icons/${f} 应在场`);
  }
  const builder = read('electron-builder.yml');
  assert.match(builder, /icon:\s*build\/icons\/icon\.icns/);
  assert.match(builder, /icon:\s*build\/icons\/icon\.ico/);
  const afterPack = read('build/afterPack.js');
  assert.match(afterPack, /path\.join\(__dirname, ['"]icons['"]\)/);
  const shell = read('src/main/desktop-shell.js');
  assert.match(shell, /'build', 'icons'/);
  const wc = read('src/main/_window-create.js');
  assert.match(wc, /"build", "icons"/);
});

test('影响图登记 root-layout 规则并覆盖迁移面', () => {
  const map = JSON.parse(read('test/impact-map.json'));
  const rule = map.rules.find((r) => r.id === 'root-layout-2026-12-22');
  assert.ok(rule, '缺 root-layout-2026-12-22 规则');
  assert.ok(rule.patterns.includes('build/icons/**'));
  assert.ok(rule.patterns.includes('resources/model3d/samples/**'));
  assert.ok(rule.tests.includes('test/root-layout.test.mjs'));
  assert.ok(!map.rules.some((r) => (r.patterns || []).includes('icons/**')), '旧 icons/** 模式应已迁至 build/icons/**');
});
